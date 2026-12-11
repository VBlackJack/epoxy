/*
 * Copyright 2026 Julien Bombled
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * CC2 engine: what an actor refused on a force floor does. Every room is written out cell by cell and every value was read from a run
 * in Lexy's Labyrinth (steam-strict), after each tic.
 * - A monster refused on a force floor in frame 0 decides again in frame 1 (game.js:869-888).
 * - A player refused on a force floor takes the item under him (game.js:1127-1162, 2308-2369).
 * - A push onto a block loaded and jammed on a fixed force floor is queued as a pending push (game.js:1980-1996).
 * - A rover wearing the boots of a floor is not carried by it (tiletypes.js:2972-3007).
 * - A monster of the frame pre-pass that runs into an ice block melts it ahead, and a rover does not shove a block there (tiletypes.js:1386-1395).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { cellOfPlayer, cellOfType, loadLexyRoom, playRoom, type HeldKeys } from '../../test/cc2LexyRoom';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import type { Direction } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const BUG = 'bug';
const PARAMECIUM = 'paramecium';
const FIREBALL = 'fireball';
const ROVER = 'rover';
const DIRT_BLOCK = 'dirt_block';
const ICE_BLOCK = 'ice_block';

/** `count` tics holding `key`. */
const hold = (key: Direction | null, count: number): HeldKeys => Array.from({ length: count }, () => key);

describe('CC2 engine: a monster refused on a force floor in frame 0 decides again in frame 1', () => {
  // A paramecium on a force floor that carries it north into a bug standing on ice: refused in frame 0, it tries again in frame 1.
  const PARAMECIUM_CELLS = [
    '7,6', '7,6', '7,5', '7,5', '7,6', '7,6', '7,5', '7,5', '7,6', '7,6', '7,6', '7,5', '7,5', '7,6', '7,6', '7,5', '7,5', '7,6', '7,6',
    '7,5', '7,5'
  ];

  it('follows the paramecium of Lexy tic by tic', () => {
    const engine = loadLexyRoom({
      terrain: { '6,5': 'force_e', '7,5': 'ice_ne', '6,6': 'force_e', '7,6': 'force_n' },
      entities: [
        { type: BUG, x: 7, y: 5, dir: 'E' },
        { type: PARAMECIUM, x: 6, y: 6, dir: 'S' }
      ],
      player: { x: 2, y: 8, dir: 'N' }
    });
    expect(playRoom(engine, [], PARAMECIUM_CELLS.length, (e) => cellOfType(e, PARAMECIUM))).toEqual(PARAMECIUM_CELLS);
  });
});

describe('CC2 engine: a player refused on a force floor takes the item under him', () => {
  // He bonks west against the wall on a force floor that holds speed boots, then walks east: the boots speed his steps from the second one.
  const PLAYER_CELLS = ['1,1', '1,1', '1,1', '1,1', '1,1', '2,1', '2,1', '3,1', '3,1', '4,1'];
  const IDLE_TICS = 4;

  it('walks east at the speed of the boots he took while refused', () => {
    const engine = loadLexyRoom({
      terrain: { '1,1': 'force_w' },
      items: { '1,1': 'boots_speed' },
      entities: [],
      player: { x: 1, y: 1, dir: 'N' }
    });
    const keys: HeldKeys = [...hold(null, IDLE_TICS), 'W', ...hold('E', PLAYER_CELLS.length)];
    expect(playRoom(engine, keys, PLAYER_CELLS.length, cellOfPlayer)).toEqual(PLAYER_CELLS);
  });
});

describe('CC2 engine: a push onto a block jammed on a fixed force floor is queued', () => {
  // The block rests on a force floor that points at a wall. The player pushes it north at once: it goes at its own move of the tic and he
  // walks in behind it a tic later.
  const PLAYER_CELLS = ['8,6', '8,5', '8,5', '8,5', '8,4', '8,4'];
  const BLOCK_CELLS = ['8,4', '8,4', '8,4', '8,4', '8,3', '8,3'];

  it('holds the player behind the block for one tic', () => {
    const engine = loadLexyRoom({
      terrain: { '8,5': 'force_e', '9,5': 'wall' },
      entities: [{ type: DIRT_BLOCK, x: 8, y: 5, dir: 'N' }],
      player: { x: 8, y: 6, dir: 'N' }
    });
    const keys = hold('N', PLAYER_CELLS.length);
    const seen = playRoom(engine, keys, PLAYER_CELLS.length, (e) => `${cellOfPlayer(e)}/${cellOfType(e, DIRT_BLOCK)}`);
    expect(seen).toEqual(PLAYER_CELLS.map((cell, i) => `${cell}/${BLOCK_CELLS[i]}`));
  });
});

describe('CC2 engine: a rover wearing the boots of a force floor is not carried by it', () => {
  // The rover takes the force boots at 8,6, slides west over the ice and stops on the force floor at 6,6, which does not carry it.
  const ROVER_CELLS = [
    '8,6', '8,6', '8,6', '8,6', '8,6', '8,6', '8,6', '8,6', '8,6', '8,6', '8,6', '7,6', '7,6', '7,6', '7,6', '6,6', '6,6', '6,6', '6,6', '6,6',
    '6,6', '6,6', '6,6', '6,6', '6,6'
  ];

  it('stays on the floor it is immune to until its next step', () => {
    const engine = loadLexyRoom({
      terrain: { '8,5': 'force_s', '6,6': 'force_w', '7,6': 'ice' },
      items: { '8,6': 'boots_force' },
      entities: [{ type: ROVER, x: 8, y: 5, dir: 'E' }],
      player: { x: 1, y: 4, dir: 'N' }
    });
    expect(playRoom(engine, [], ROVER_CELLS.length, (e) => cellOfType(e, ROVER))).toEqual(ROVER_CELLS);
  });
});

describe('CC2 engine: a try of the pre-pass bumps what it runs into', () => {
  it('a fireball carried by a force floor into an ice block melts it and takes its cell in the first tic', () => {
    const engine = loadLexyRoom({
      terrain: { '6,8': 'force_n' },
      entities: [
        { type: FIREBALL, x: 6, y: 8, dir: 'N' },
        { type: ICE_BLOCK, x: 6, y: 7, dir: 'N' }
      ],
      player: { x: 2, y: 2, dir: 'N' }
    });
    const seen = playRoom(engine, [], 4, (e) => `${cellOfType(e, FIREBALL)}/${cellOfType(e, ICE_BLOCK)}`);
    expect(seen).toEqual(['6,7/-', '6,7/-', '6,7/-', '6,7/-']);
  });

  it('a rover carried by a force floor into an ice block does not shove it in the pre-pass', () => {
    // The block is pushed by the step itself, onto the force floor west of the cell below: it is there at the end of the first tic.
    const engine = loadLexyRoom({
      terrain: { '10,1': 'force_s', '10,3': 'force_w' },
      entities: [
        { type: ROVER, x: 10, y: 1, dir: 'S' },
        { type: ICE_BLOCK, x: 10, y: 2, dir: 'S' }
      ],
      player: { x: 2, y: 2, dir: 'N' }
    });
    const seen = playRoom(engine, [], 6, (e) => `${cellOfType(e, ROVER)}/${cellOfType(e, ICE_BLOCK)}`);
    expect(seen).toEqual(['10,2/10,3', '10,2/10,3', '10,2/9,3', '10,2/9,3', '10,2/9,3', '10,2/9,3']);
  });
});

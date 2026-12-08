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
 * CC2 rules 45: an ice or frame block enters the exit and an open socket, which it opens (Lexy blocks_collision lists only the
 * dirt block, socket.on_arrive; CC2LP1 76, 122, 134); a push that turns a swivel door's wall into the player's way refuses his step
 * (Lexy judges the move again after the decision push; CC2LP1 200); a player holding the hook cannot step away from an actor behind
 * him that is still in motion (Lexy legacy hooking; CC2LP1 185).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room } from '../../test/cc2Room';
import type { RoomMode, RoomOptions } from '../../test/cc2Room';
import { playHeld } from '../../test/cc2Play';
import { GameEngine } from '../GameEngine';
import type { RuntimeEntity } from '../types';

const SEED = 145;
const ICE_BLOCK = 'ice_block';
const DIRT_BLOCK = 'dirt_block';
const EXIT = 'exit';
const SOCKET = 'socket';
const CHIP = 'chip';
const GHOST = 'ghost';
const HOOK = 'boots_pull';
const RED_DOOR = 'door_red';
const RED_KEY = 'key_red';
const SWIVEL_NE = 'swivel_door_cc2_ne';
const SWIVEL_NW = 'swivel_door_cc2_nw';
/** The player's start cell; the block lies east of him, the tile under test east of the block. */
const START_X = 5;
const BLOCK_X = START_X + 1;
const TARGET_X = BLOCK_X + 1;
/** Where he starts the carry that brings him onto the force floor west of the block. */
const CARRY_START_X = START_X - 3;
const FORCE_EAST = 'force_e';
const FORCE_WEST = 'force_w';
const ICE = 'ice';
/** Ticks he holds east in the swivel test: the carry, the push, and the step the door refuses or he would have taken. */
const SWIVEL_TICKS = 10;
/** Enough ticks for any step of these tests to end. */
const PLAY_TICKS = 40;

beforeEach(() => {
  loadTestConfigs();
});

function load(opts: Omit<RoomOptions, 'mode'>, mode: RoomMode = 'cc2'): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(room({ ...opts, mode }), SEED);
  return engine;
}

const find = (engine: GameEngine, type: string): RuntimeEntity | undefined => engine.getEntities().find((e) => e.type === type);

function settle(engine: GameEngine): void {
  for (let t = 0; t < PLAY_TICKS; t++) engine.tick();
}

/** The player pushes `block` east once onto `target`; returns where the block ends and what the target cell turned into. */
function pushOnto(block: string, target: string, opts: Partial<RoomOptions> = {}, mode: RoomMode = 'cc2'): { x: number; tile: string } {
  const engine = load(
    {
      startX: START_X,
      ...opts,
      terrain: { [`${TARGET_X},${ROOM_ROW}`]: target, ...opts.terrain },
      entities: [{ type: block, x: BLOCK_X, y: ROOM_ROW, dir: 'N' }]
    },
    mode
  );
  engine.attemptPlayerMove('E');
  settle(engine);
  return { x: find(engine, block)?.x ?? -1, tile: engine.getTerrain()[ROOM_ROW][TARGET_X] };
}

describe('CC2 rules 45: a block onto the exit', () => {
  it('lets an ice block in on the CC2 engine', () => {
    expect(pushOnto(ICE_BLOCK, EXIT).x).toBe(TARGET_X);
  });

  it('still bars the dirt block, and any block off the CC2 engine', () => {
    expect(pushOnto(DIRT_BLOCK, EXIT).x).toBe(BLOCK_X);
    expect(pushOnto(ICE_BLOCK, EXIT, {}, 'cc').x).toBe(BLOCK_X);
  });
});

describe('CC2 rules 45: a block onto a socket', () => {
  it('opens a socket with no chip left when an ice block enters it', () => {
    const { x, tile } = pushOnto(ICE_BLOCK, SOCKET);
    expect(x).toBe(TARGET_X);
    expect(tile).not.toBe(SOCKET);
  });

  it('is barred by a socket while a chip is left', () => {
    const { x, tile } = pushOnto(ICE_BLOCK, SOCKET, { chipsRequired: 1, items: { [`2,${ROOM_ROW + 3}`]: CHIP } });
    expect(x).toBe(BLOCK_X);
    expect(tile).toBe(SOCKET);
  });
});

describe('CC2 rules 45: a push that turns a swivel door into the player', () => {
  it('moves the block but refuses the step the turned door walls off', () => {
    // A force floor carries him onto ice (which grants him the choice on the next force floor), the ice onto a force floor going
    // west, where he overrides it east into the block on the swivel door, as on CC2LP1 200.
    const engine = load({
      startX: CARRY_START_X,
      terrain: {
        [`${CARRY_START_X},${ROOM_ROW}`]: FORCE_EAST,
        [`${CARRY_START_X + 1},${ROOM_ROW}`]: ICE,
        [`${CARRY_START_X + 2},${ROOM_ROW}`]: ICE,
        [`${START_X},${ROOM_ROW}`]: FORCE_WEST,
        [`${BLOCK_X},${ROOM_ROW}`]: SWIVEL_NE
      },
      entities: [{ type: ICE_BLOCK, x: BLOCK_X, y: ROOM_ROW, dir: 'N' }]
    });
    for (let t = 0; t < SWIVEL_TICKS; t++) playHeld(engine, ['E']);
    expect(engine.getPlayer().alive).toBe(true);
    // The block leaves through the closed east side, which turns the door to close its west side, the one he comes by.
    expect(find(engine, ICE_BLOCK)?.x).toBe(TARGET_X);
    expect(engine.getTerrain()[ROOM_ROW][BLOCK_X]).toBe(SWIVEL_NW);
    expect(engine.getPlayer().x).toBeLessThan(BLOCK_X);
  });
});

describe('CC2 rules 45: the player holding the hook', () => {
  /** A ghost walks south down the column behind the player; once it has just stepped in behind him, he tries to walk east. */
  function stepsAway(hook: boolean, mode: RoomMode = 'cc2'): boolean {
    const engine = load({ startX: START_X, entities: [{ type: GHOST, x: START_X - 1, y: ROOM_ROW - 2, dir: 'S' }] }, mode);
    if (hook) engine.getPlayer().boots.add(HOOK);
    for (let t = 0; t < PLAY_TICKS && find(engine, GHOST)?.y !== ROOM_ROW; t++) engine.tick();
    const ghost = find(engine, GHOST) as RuntimeEntity;
    expect(ghost.y).toBe(ROOM_ROW);
    expect(ghost.cooldownTicks).toBeGreaterThan(0);
    engine.attemptPlayerMove('E');
    settle(engine);
    expect(engine.getPlayer().alive).toBe(true);
    return engine.getPlayer().x !== START_X;
  }

  it('cannot step away from a monster behind him that is still moving in', () => {
    expect(stepsAway(true)).toBe(false);
  });

  it('steps away without the hook, or off the CC2 engine', () => {
    expect(stepsAway(false)).toBe(true);
    expect(stepsAway(true, 'cc')).toBe(true);
  });

  it('keeps the door ahead shut and its key when he is held back', () => {
    const engine = load({
      startX: START_X,
      terrain: { [`${BLOCK_X},${ROOM_ROW}`]: RED_DOOR },
      entities: [{ type: GHOST, x: START_X - 1, y: ROOM_ROW - 2, dir: 'S' }]
    });
    const player = engine.getPlayer();
    player.boots.add(HOOK);
    player.keys[RED_KEY] = 1;
    for (let t = 0; t < PLAY_TICKS && find(engine, GHOST)?.y !== ROOM_ROW; t++) engine.tick();
    expect((find(engine, GHOST) as RuntimeEntity).cooldownTicks).toBeGreaterThan(0);
    engine.attemptPlayerMove('E');
    engine.tick();
    expect(player.x).toBe(START_X);
    expect(engine.getTerrain()[ROOM_ROW][BLOCK_X]).toBe(RED_DOOR);
    expect(player.keys[RED_KEY]).toBe(1);
  });

  it('keeps the push of a refused step, with its undo step, off actor order', () => {
    const engine = load({
      startX: START_X,
      entities: [
        { type: GHOST, x: START_X - 1, y: ROOM_ROW - 2, dir: 'S' },
        { type: DIRT_BLOCK, x: BLOCK_X, y: ROOM_ROW, dir: 'N' }
      ]
    });
    // A level with several players steps at the input, with no decision push.
    (engine as unknown as { w: { cc2ActorOrder?: true } }).w.cc2ActorOrder = undefined;
    engine.getPlayer().boots.add(HOOK);
    for (let t = 0; t < PLAY_TICKS && find(engine, GHOST)?.y !== ROOM_ROW; t++) engine.tick();
    expect((find(engine, GHOST) as RuntimeEntity).cooldownTicks).toBeGreaterThan(0);
    engine.attemptPlayerMove('E');
    expect(find(engine, DIRT_BLOCK)?.x).toBe(TARGET_X);
    expect(engine.getPlayer().x).toBe(START_X);
    expect(engine.undo()).toBe(true);
    expect(find(engine, DIRT_BLOCK)?.x).toBe(BLOCK_X);
  });
});

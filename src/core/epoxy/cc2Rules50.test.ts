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
 * CC2 rules 50: a CC2 monster that pushes blocks, the rover, pushes a chain of blocks as the player does (Lexy's rover pushes
 * COMMON_PUSHES, tiletypes.js:2979, and can_push is recursive, game.js:111-143). A chain a block cannot yield, such as a dirt block
 * behind an ice block, refuses the whole push. Off the CC2 engine the rover still pushes one block and never a chain.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';

beforeEach(() => {
  loadTestConfigs();
});

const ROVER = 'rover';
const ICE_BLOCK = 'ice_block';
const DIRT_BLOCK = 'dirt_block';
const WALKER_EMULATEE = 7;
const ROVER_X = 5;
const FIRST_BLOCK_X = 6;
const SECOND_BLOCK_X = 7;
const START_X = 1;
const RUN_TICKS = 30;
/** The rover is shut in a corridor of one row with a wall behind it, so it can only go east. */
const CORRIDOR: Record<string, string> = {
  [`${ROVER_X - 1},${ROOM_ROW}`]: 'wall',
  ...Object.fromEntries(
    Array.from({ length: 11 }, (_, i) => i + 1).flatMap((x) => [
      [`${x},${ROOM_ROW - 1}`, 'wall'],
      [`${x},${ROOM_ROW + 1}`, 'wall']
    ])
  )
};

interface Result {
  roverX: number;
  blockXs: number[];
}

function run(mode: RoomMode, second: string | null): Result {
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode,
      startX: START_X,
      terrain: CORRIDOR,
      entities: [
        { type: ROVER, x: ROVER_X, y: ROOM_ROW, dir: 'E' },
        { type: ICE_BLOCK, x: FIRST_BLOCK_X, y: ROOM_ROW, dir: 'E' },
        ...(second === null ? [] : [{ type: second, x: SECOND_BLOCK_X, y: ROOM_ROW, dir: 'E' as const }])
      ]
    })
  );
  const rover = engine.getEntities().find((e) => e.type === ROVER);
  if (rover === undefined) throw new Error('the rover is missing');
  rover.emulatee = WALKER_EMULATEE;
  rover.emulationMoves = 0;
  for (let tick = 0; tick < RUN_TICKS; tick++) engine.tick();
  const entities = engine.getEntities();
  return {
    roverX: entities.find((e) => e.type === ROVER)?.x ?? -1,
    blockXs: entities.filter((e) => e.type === ICE_BLOCK || e.type === DIRT_BLOCK).map((e) => e.x).sort((a, b) => a - b)
  };
}

describe('a rover pushing a chain of blocks (rules 50)', () => {
  it('pushes two ice blocks in a line on a CC2 level', () => {
    const result = run('cc2', ICE_BLOCK);
    expect(result.roverX).toBeGreaterThan(ROVER_X);
    expect(result.blockXs[0]).toBeGreaterThan(FIRST_BLOCK_X);
    expect(result.blockXs[1]).toBeGreaterThan(SECOND_BLOCK_X);
  });

  it('refuses a chain of an ice block and a dirt block, which an ice block cannot push', () => {
    const result = run('cc2', DIRT_BLOCK);
    expect(result.roverX).toBe(ROVER_X);
    expect(result.blockXs).toEqual([FIRST_BLOCK_X, SECOND_BLOCK_X]);
  });

  it('keeps a native rover to one block and never a chain', () => {
    const result = run('native', ICE_BLOCK);
    expect(result.blockXs[1]).toBe(SECOND_BLOCK_X);
  });

  it('positive control: a native rover pushes a single ice block one cell', () => {
    const result = run('native', null);
    expect(result.blockXs[0]).toBeGreaterThan(FIRST_BLOCK_X);
    expect(result.roverX).toBeGreaterThan(ROVER_X);
  });
});

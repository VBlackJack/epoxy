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

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction } from '../types';

const SIZE = 11;
const ROW = 5;
const PLAYER_X = 2;
const PLATE_X = 5;
const DOOR_CELL = { x: 9, y: 2 };
const TIME_LIMIT_SECONDS = 100;
const MAX_WAIT_TICKS = 40;
const PLATE = 'pressure_plate_red';
const DOOR_CLOSED = 'hold_door_red_closed';
const DOOR_OPEN = 'hold_door_red_open';

/** A chain of two blocks whose near one stands on a recessed wall (the push stops partway), the far one landing on a plate. */
function chainRoom(): CompiledLevel {
  const terrain: string[][] = Array.from({ length: SIZE }, (_, y) =>
    Array.from({ length: SIZE }, (_, x) => (x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1 ? 'wall' : 'floor'))
  );
  terrain[ROW][4] = 'recessed_wall';
  terrain[ROW][PLATE_X] = PLATE;
  terrain[DOOR_CELL.y][DOOR_CELL.x] = DOOR_CLOSED;
  return {
    id: 'chain_settle_room',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: TIME_LIMIT_SECONDS,
    chipsRequired: 0,
    playerStart: { x: PLAYER_X, y: ROW, dir: 'E' },
    terrain,
    items: Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => null)),
    entities: [
      { type: 'ice_block', x: 3, y: ROW, dir: 'E' },
      { type: 'ice_block', x: 4, y: ROW, dir: 'E' }
    ],
    trapLinks: [],
    cloneLinks: []
  };
}

/** Ticks until the player may move, then moves. */
function step(engine: GameEngine, dir: Direction): boolean {
  for (let waited = 0; waited <= MAX_WAIT_TICKS; waited++) {
    if (engine.getPlayer().moveCooldown === 0) return engine.attemptPlayerMove(dir);
    engine.tick();
  }
  throw new Error('the player never became able to move');
}

beforeEach(() => {
  loadTestConfigs();
});

describe('a partial chain push settles like an accepted move', () => {
  it('opens a hold door on the same move when a moved block lands on its plate', () => {
    const engine = new GameEngine();
    engine.loadLevel(chainRoom());
    expect(engine.getTerrain()[DOOR_CELL.y][DOOR_CELL.x]).toBe(DOOR_CLOSED);
    expect(step(engine, 'E')).toBe(false);
    expect(engine.getEntities().some((e) => e.x === PLATE_X && e.y === ROW)).toBe(true);
    expect(engine.getTerrain()[DOOR_CELL.y][DOOR_CELL.x]).toBe(DOOR_OPEN);
  });
});

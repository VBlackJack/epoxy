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

/** The undo stack at its cap: a refused move must not cost the oldest step, and a refused chain push that moved blocks keeps its own. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { ConfigRegistry } from '../config/ConfigRegistry';
import { ROOM_ROW, room } from '../test/cc2Room';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { GameEngine } from './GameEngine';
import type { CompiledLevel, Direction } from './types';

const UNDO_CAP = 3;
const CAMPAIGN_LEVEL_ID = 'epoxy_c_8';
const CAMPAIGN_SEED = 1;
const SETTLE_TICKS = 4;
const MAX_REFUSALS = 5;
/** Accepted moves that fill the stack of the campaign level, then the wall they run into (the shrunk repro of the finding). */
const FILLING_MOVES: Direction[] = ['N', 'N', 'W'];
const WALL_BUMP: Direction = 'W';

/** Room layout: a block rests on a recessed wall the player cannot enter; pushing it off leaves the cell closed to him. */
const ROOM_START_X = 6;
const ROOM_FIRST_STEP_X = 5;
const RECESSED_X = 4;
const BLOCK_DEST_X = 3;
const RECESSED_TILE = 'recessed_wall';
const ROOM_FILLING_MOVES: Direction[] = ['N', 'W', 'S'];

let savedCap = 0;

beforeEach(() => {
  loadTestConfigs();
  savedCap = ConfigRegistry.getGame().timing.maxUndoSnapshots;
  ConfigRegistry.getGame().timing.maxUndoSnapshots = UNDO_CAP;
});

afterEach(() => {
  ConfigRegistry.getGame().timing.maxUndoSnapshots = savedCap;
});

function settle(engine: GameEngine): void {
  for (let i = 0; i < SETTLE_TICKS; i++) engine.tick();
}

function play(engine: GameEngine, dir: Direction): boolean {
  const moved = engine.attemptPlayerMove(dir);
  settle(engine);
  return moved;
}

function cell(engine: GameEngine): string {
  const { x, y } = engine.getPlayer();
  return `${x},${y}`;
}

/** Takes every step back; the number of undos that succeeded. */
function undoAll(engine: GameEngine): number {
  let count = 0;
  while (engine.undo()) count++;
  return count;
}

function campaignEngine(): GameEngine {
  const level = ConfigRegistry.getLevels().find((candidate) => candidate.id === CAMPAIGN_LEVEL_ID) as CompiledLevel;
  const engine = new GameEngine();
  engine.loadLevel(level, CAMPAIGN_SEED);
  return engine;
}

function recessedRoomEngine(): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode: 'native',
      startX: ROOM_START_X,
      terrain: { [`${RECESSED_X},${ROOM_ROW}`]: RECESSED_TILE },
      entities: [{ type: 'dirt_block', x: RECESSED_X, y: ROOM_ROW, dir: 'N' }]
    })
  );
  settle(engine);
  return engine;
}

describe('undo stack at its cap', () => {
  it('keeps all three steps after a move into a wall', () => {
    const engine = campaignEngine();
    settle(engine);
    const startCell = cell(engine);
    for (const dir of FILLING_MOVES) expect(play(engine, dir)).toBe(true);
    expect(play(engine, WALL_BUMP)).toBe(false);
    expect(undoAll(engine)).toBe(UNDO_CAP);
    expect(cell(engine)).toBe(startCell);
    expect(engine.getStepsCount()).toBe(0);
  });

  it('keeps the depth at the cap through repeated refusals', () => {
    const engine = campaignEngine();
    settle(engine);
    const startCell = cell(engine);
    for (const dir of FILLING_MOVES) expect(play(engine, dir)).toBe(true);
    for (let i = 0; i < MAX_REFUSALS; i++) expect(play(engine, WALL_BUMP)).toBe(false);
    expect(undoAll(engine)).toBe(UNDO_CAP);
    expect(cell(engine)).toBe(startCell);
  });

  it('keeps its own step for a refused push that moved a block, and evicts the oldest', () => {
    const engine = recessedRoomEngine();
    for (const dir of ROOM_FILLING_MOVES) expect(play(engine, dir)).toBe(true);
    expect(cell(engine)).toBe(`${ROOM_FIRST_STEP_X},${ROOM_ROW}`);
    // The push moves the block off the recessed wall, and the player stays: refused, yet the world changed.
    expect(play(engine, 'W')).toBe(false);
    expect(engine.getEntities().find((e) => e.type === 'dirt_block')?.x).toBe(BLOCK_DEST_X);
    expect(undoAll(engine)).toBe(UNDO_CAP);
    // The first filling step (north) was evicted by the push step; the other two and the push are undone.
    expect(cell(engine)).toBe(`${ROOM_START_X},${ROOM_ROW - 1}`);
    expect(engine.getEntities().find((e) => e.type === 'dirt_block')?.x).toBe(RECESSED_X);
  });
});

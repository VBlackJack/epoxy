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

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { ConfigRegistry } from '../config/ConfigRegistry';
import { GameEngine } from '../core/GameEngine';
import { untimedCopyOf } from '../core/timeLimitOption';
import type { CompiledLevel, TimedMove } from '../core/types';
import { idleTicks, playMove } from '../test/cc2Play';
import { room, ROOM_ROW } from '../test/cc2Room';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { HighScoreStore } from './highScoreStore';
import { hasNoTimedWin, sanitizeHighScores } from './persistedState';

const ID = 'lvl';
const TIMED: TimedMove[] = [{ tick: 1, dir: 'N' }];
const UNTIMED: TimedMove[] = [{ tick: 1, dir: 'S' }];
const LATER: TimedMove[] = [{ tick: 1, dir: 'W' }];

function level(): CompiledLevel {
  return {
    id: ID,
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 100,
    chipsRequired: 0,
    playerStart: { x: 1, y: 1, dir: 'S' },
    terrain: [['floor']],
    items: [[null]],
    entities: [],
    trapLinks: [],
    cloneLinks: []
  };
}

function timed(store: HighScoreStore, time: number, steps: number, score: number, moves = TIMED): void {
  store.record(ID, time, steps, score, moves, level(), false);
}

function untimed(store: HighScoreStore, steps: number, score: number, moves = UNTIMED): void {
  store.record(ID, 0, steps, score, moves, untimedCopyOf(level()), true);
}

beforeAll(async () => {
  await loadTestConfigs();
});

beforeEach(() => {
  const data = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    clear: () => data.clear()
  } as Storage;
});

describe('records of wins without the time limit', () => {
  it('marks a first win without the limit, and a timed win clears the mark, even with 0 seconds left', () => {
    const store = new HighScoreStore();
    untimed(store, 50, 500);
    expect(store.records[ID]).toMatchObject({ noTimedWin: true, replayUntimed: true, bestTimeRemaining: 0 });
    expect(hasNoTimedWin(store.records[ID])).toBe(true);
    timed(store, 0, 60, 500);
    expect(store.records[ID].noTimedWin).toBeUndefined();
    expect(store.records[ID].replayUntimed).toBeUndefined();
    untimed(store, 70, 500);
    expect(store.records[ID].noTimedWin).toBeUndefined();
  });

  it('clears the mark on a timed win that is the stored replay plus one move, and keeps the replay mark', () => {
    const store = new HighScoreStore();
    untimed(store, 50, 500);
    timed(store, 40, 51, 900, [...UNTIMED, { tick: 2, dir: 'S' }]);
    expect(store.records[ID]).toMatchObject({ bestTimeRemaining: 40, replayUntimed: true, replayTimedMoves: UNTIMED });
    expect(store.records[ID].noTimedWin).toBeUndefined();
  });

  it('replaces a timed replay only with strictly fewer steps, and never lowers a record', () => {
    const store = new HighScoreStore();
    timed(store, 40, 50, 900);
    untimed(store, 50, 2000);
    expect(store.records[ID].replayTimedMoves).toEqual(TIMED);
    expect(store.records[ID].replayUntimed).toBeUndefined();
    untimed(store, 49, 500);
    expect(store.records[ID]).toMatchObject({ replayTimedMoves: UNTIMED, replayUntimed: true, minSteps: 49, bestTimeRemaining: 40, bestScore: 2000 });
    expect(store.records[ID].noTimedWin).toBeUndefined();
  });

  it('keeps the mark of an untimed replay when the old replay is kept', () => {
    const store = new HighScoreStore();
    untimed(store, 50, 500);
    untimed(store, 80, 100, LATER);
    expect(store.records[ID]).toMatchObject({ replayTimedMoves: UNTIMED, replayUntimed: true });
  });

  it('reads old records without the fields, and keeps the fields only when exactly true', () => {
    const base = { bestTimeRemaining: 0, minSteps: 1, bestScore: 1 };
    const table = sanitizeHighScores({
      old: base,
      marked: { ...base, noTimedWin: true, replayUntimed: true },
      odd: { ...base, noTimedWin: 1, replayUntimed: 'true' },
      timedSince: { ...base, bestTimeRemaining: 5, noTimedWin: true }
    });
    expect(table.old).not.toHaveProperty('noTimedWin');
    expect(table.marked).toMatchObject({ noTimedWin: true, replayUntimed: true });
    expect(table.odd).not.toHaveProperty('noTimedWin');
    expect(table.odd).not.toHaveProperty('replayUntimed');
    expect(table.timedSince).not.toHaveProperty('noTimedWin');
  });

  it('repairs an untimed replay longer than the limit on the level without its limit', () => {
    const source = { ...room({ mode: 'native', terrain: { [`5,${ROOM_ROW}`]: 'exit' } }), timeLimitSeconds: 1 };
    const copy = untimedCopyOf(source);
    const engine = new GameEngine();
    engine.loadLevel(copy);
    // Waits past the limit, then walks the three cells to the exit.
    idleTicks(engine, 2 * ConfigRegistry.getGame().timing.ticksPerSecond);
    for (let i = 0; i < 3; i++) {
      playMove(engine, 'E');
      idleTicks(engine, 12);
    }
    expect(engine.isLevelCompleted()).toBe(true);
    const full = engine.getTimedMoveHistory();
    const store = new HighScoreStore();
    store.record(source.id, 0, engine.getStepsCount() - 1, 500, full.slice(0, -1), copy, true);
    expect(store.repairedReplayFor(source)).toHaveLength(full.length);
  });

  it('writes the marks to storage', () => {
    const store = new HighScoreStore();
    untimed(store, 50, 500);
    const written = localStorage.getItem(ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.highScoresKey));
    expect(sanitizeHighScores(JSON.parse(written ?? '{}'))[ID]).toMatchObject({ noTimedWin: true, replayUntimed: true });
  });
});

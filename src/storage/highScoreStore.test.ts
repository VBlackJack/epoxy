// @vitest-environment happy-dom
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
import { ConfigRegistry } from '../config/ConfigRegistry';
import type { CompiledLevel, TimedMove } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { HighScoreStore } from './highScoreStore';
import { replaySignature } from './replaySignature';

const LEVEL_ID = 'lvl';
const OTHER_LEVEL_ID = 'other';

const FIRST = { time: 100, steps: 50, score: 1000 };
const FEWER_STEPS = { time: 90, steps: 40, score: 900 };
const HIGHER_SCORE = { time: 80, steps: 60, score: 1500 };
const LOWER_SCORE_MORE_TIME = { time: 200, steps: 70, score: 500 };

const MOVES_FIRST: TimedMove[] = [{ tick: 1, dir: 'N' }];
const MOVES_FEWER_STEPS: TimedMove[] = [{ tick: 1, dir: 'E' }];
const MOVES_HIGHER_SCORE: TimedMove[] = [{ tick: 1, dir: 'S' }];
const MOVES_WORSE: TimedMove[] = [{ tick: 1, dir: 'W' }];

function level(id: string = LEVEL_ID): CompiledLevel {
  return {
    id,
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { x: 1, y: 1, dir: 'S' },
    terrain: [['floor']],
    items: [[null]],
    entities: [],
    trapLinks: [],
    cloneLinks: []
  };
}

function storageKey(): string {
  return ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.highScoresKey);
}

function record(store: HighScoreStore, run: { time: number; steps: number; score: number }, moves: TimedMove[], id = LEVEL_ID): void {
  store.record(id, run.time, run.steps, run.score, moves, level(id));
}

describe('HighScoreStore', () => {
  beforeAll(async () => {
    await loadTestConfigs();
  });

  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('records a first result with its replay and signature', () => {
    const store = new HighScoreStore();
    record(store, FIRST, MOVES_FIRST);
    expect(store.records[LEVEL_ID]).toEqual({
      bestTimeRemaining: FIRST.time,
      minSteps: FIRST.steps,
      bestScore: FIRST.score,
      replayTimedMoves: MOVES_FIRST,
      replaySignature: replaySignature(level())
    });
  });

  it('replaces the replay when the run takes fewer steps', () => {
    const store = new HighScoreStore();
    record(store, FIRST, MOVES_FIRST);
    record(store, FEWER_STEPS, MOVES_FEWER_STEPS);
    expect(store.records[LEVEL_ID].minSteps).toBe(FEWER_STEPS.steps);
    expect(store.records[LEVEL_ID].replayTimedMoves).toEqual(MOVES_FEWER_STEPS);
  });

  it('replaces the replay when the run scores higher', () => {
    const store = new HighScoreStore();
    record(store, FIRST, MOVES_FIRST);
    record(store, HIGHER_SCORE, MOVES_HIGHER_SCORE);
    expect(store.records[LEVEL_ID].bestScore).toBe(HIGHER_SCORE.score);
    expect(store.records[LEVEL_ID].replayTimedMoves).toEqual(MOVES_HIGHER_SCORE);
  });

  it('keeps the records and the replay of a worse run', () => {
    const store = new HighScoreStore();
    record(store, FIRST, MOVES_FIRST);
    record(store, LOWER_SCORE_MORE_TIME, MOVES_WORSE);
    // The check of the stored replay leaves its marker; the figures and the replay are what is kept.
    expect({ ...store.records[LEVEL_ID], checkedFingerprint: undefined }).toEqual({
      checkedFingerprint: undefined,
      bestTimeRemaining: LOWER_SCORE_MORE_TIME.time,
      minSteps: FIRST.steps,
      bestScore: FIRST.score,
      replayTimedMoves: MOVES_FIRST,
      replaySignature: replaySignature(level())
    });
  });

  it('keeps each best figure on its own across runs', () => {
    const store = new HighScoreStore();
    record(store, FIRST, MOVES_FIRST);
    record(store, FEWER_STEPS, MOVES_FEWER_STEPS);
    record(store, HIGHER_SCORE, MOVES_HIGHER_SCORE);
    const rec = store.records[LEVEL_ID];
    expect(rec.bestTimeRemaining).toBe(FIRST.time);
    expect(rec.minSteps).toBe(FEWER_STEPS.steps);
    expect(rec.bestScore).toBe(HIGHER_SCORE.score);
  });

  it('keeps levels apart', () => {
    const store = new HighScoreStore();
    record(store, FIRST, MOVES_FIRST);
    record(store, LOWER_SCORE_MORE_TIME, MOVES_WORSE, OTHER_LEVEL_ID);
    expect(store.records[LEVEL_ID].bestScore).toBe(FIRST.score);
    expect(store.records[OTHER_LEVEL_ID].bestScore).toBe(LOWER_SCORE_MORE_TIME.score);
  });

  it('gives the stored replay of a level only when it plays on the current rules', () => {
    const store = new HighScoreStore();
    record(store, FIRST, MOVES_FIRST);
    expect(store.storedReplayFor(level())).toEqual(MOVES_FIRST);
    store.records[LEVEL_ID].replaySignature = 'lynx:0';
    expect(store.storedReplayFor(level())).toBeNull();
    expect(store.storedReplayFor(level('unknown'))).toBeNull();
  });

  it('replaces an unplayable replay even with a worse run', () => {
    const store = new HighScoreStore();
    record(store, FIRST, MOVES_FIRST);
    store.records[LEVEL_ID].replaySignature = 'lynx:0';
    // The stored table is the truth: the old signature is written there, as another build would have left it.
    localStorage.setItem(storageKey(), JSON.stringify(store.records));
    record(store, LOWER_SCORE_MORE_TIME, MOVES_WORSE);
    expect(store.records[LEVEL_ID].replayTimedMoves).toEqual(MOVES_WORSE);
    expect(store.records[LEVEL_ID].replaySignature).toBe(replaySignature(level()));
  });

  it('writes to local storage and reads back the same records', () => {
    const store = new HighScoreStore();
    record(store, FIRST, MOVES_FIRST);
    record(store, FEWER_STEPS, MOVES_FEWER_STEPS);
    expect(localStorage.getItem(storageKey())).not.toBeNull();
    const reloaded = new HighScoreStore();
    reloaded.load();
    expect({ ...reloaded.records }).toEqual({ ...store.records });
    expect(reloaded.storedReplayFor(level())).toEqual(MOVES_FEWER_STEPS);
  });

  it('forgets a level and persists the removal', () => {
    const store = new HighScoreStore();
    record(store, FIRST, MOVES_FIRST);
    record(store, FIRST, MOVES_FIRST, OTHER_LEVEL_ID);
    store.clear(LEVEL_ID);
    const reloaded = new HighScoreStore();
    reloaded.load();
    expect(Object.keys(reloaded.records)).toEqual([OTHER_LEVEL_ID]);
  });

  it('starts empty when nothing is stored', () => {
    const store = new HighScoreStore();
    store.load();
    expect(Object.keys(store.records)).toEqual([]);
  });

  it('ignores a stored value that is not JSON and keeps the current records', () => {
    const store = new HighScoreStore();
    record(store, FIRST, MOVES_FIRST);
    localStorage.setItem(storageKey(), '{not json');
    store.load();
    expect(store.records[LEVEL_ID].bestScore).toBe(FIRST.score);
  });

  it('drops only the invalid records of a stored table', () => {
    localStorage.setItem(
      storageKey(),
      JSON.stringify({
        good: { bestTimeRemaining: 1, minSteps: 2, bestScore: 3 },
        bad: { bestTimeRemaining: 'x', minSteps: 2, bestScore: 3 }
      })
    );
    const store = new HighScoreStore();
    store.load();
    expect(Object.keys(store.records)).toEqual(['good']);
  });

  it('flags the scores as unsaved when storage refuses the write, and clears the flag on the next success', () => {
    const store = new HighScoreStore();
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    record(store, FIRST, MOVES_FIRST);
    expect(store.isUnsaved).toBe(true);
    expect(store.records[LEVEL_ID].bestScore).toBe(FIRST.score);
    spy.mockRestore();
    record(store, FIRST, MOVES_FIRST);
    expect(store.isUnsaved).toBe(false);
  });
});

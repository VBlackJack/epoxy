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

import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ConfigRegistry } from '../config/ConfigRegistry';
import type { CompiledLevel, TimedMove } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { room, ROOM_ROW } from '../test/cc2Room';
import { HighScoreStore } from './highScoreStore';
import { mergeRecords } from './highScoreMerge';
import type { StoredHighScore } from './persistedState';
import { replaySignature } from './replaySignature';

const MOVES: TimedMove[] = [
  { tick: 0, dir: 'E' },
  { tick: 12, dir: 'E' }
];

function rec(over: Partial<StoredHighScore> = {}): StoredHighScore {
  return { bestTimeRemaining: 50, minSteps: 10, bestScore: 500, replayTimedMoves: MOVES, replaySignature: 'epoxy:1', ...over };
}

function level(id: string): CompiledLevel {
  return { ...room({ mode: 'native', terrain: { [`5,${ROOM_ROW}`]: 'exit' } }), id };
}

describe('merging the records of two tabs', () => {
  beforeAll(async () => {
    await loadTestConfigs();
  });

  beforeEach(() => {
    localStorage.clear();
  });

  it('keeps the best time and score of each, and the steps with their replay', () => {
    const merged = mergeRecords(rec({ bestTimeRemaining: 90, minSteps: 8, bestScore: 100 }), rec({ bestTimeRemaining: 20, minSteps: 12, bestScore: 900 }));
    expect(merged.bestTimeRemaining).toBe(90);
    expect(merged.bestScore).toBe(900);
    expect(merged.minSteps).toBe(8);
  });

  it('does not take a repair back: the replay with its end put back wins over its truncated copy', () => {
    const repaired = rec({ minSteps: 54, countedSteps: 54, replayTimedMoves: [...MOVES, { tick: 24, dir: 'E' }] });
    const stale = rec({ minSteps: 53 });
    expect(mergeRecords(stale, repaired).minSteps).toBe(54);
    expect(mergeRecords(repaired, stale).replayTimedMoves).toHaveLength(3);
  });

  it('keeps the record another tab saved when this stale tab saves a level', () => {
    const a = new HighScoreStore();
    const b = new HighScoreStore();
    a.load();
    b.load();
    a.record('lvl_a', 40, 5, 700, MOVES, level('lvl_a'));
    // Tab B still has an empty table in memory.
    b.record('lvl_b', 30, 6, 600, MOVES, level('lvl_b'));
    const stored = new HighScoreStore();
    stored.load();
    expect(Object.keys(stored.records).sort()).toEqual(['lvl_a', 'lvl_b']);
    expect(b.records.lvl_a.bestScore).toBe(700);
  });

  it('keeps the other tab\'s record when a stale tab repairs a replay', () => {
    const key = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.highScoresKey);
    const target = level('lvl_repair');
    const stale = new HighScoreStore();
    stale.load();
    const writer = new HighScoreStore();
    writer.load();
    writer.record('lvl_other', 40, 5, 700, MOVES, level('lvl_other'));
    const table = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, StoredHighScore>;
    table.lvl_repair = rec({ minSteps: 3, replayTimedMoves: [{ tick: 0, dir: 'E' }, { tick: 12, dir: 'E' }], replaySignature: replaySignature(target) });
    localStorage.setItem(key, JSON.stringify(table));
    stale.repairRecord(target);
    const stored = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, StoredHighScore>;
    expect(Object.keys(stored).sort()).toEqual(['lvl_other', 'lvl_repair']);
  });

  it('keeps a forgotten level forgotten', () => {
    const store = new HighScoreStore();
    store.load();
    store.record('lvl_a', 40, 5, 700, MOVES, level('lvl_a'));
    store.record('lvl_b', 30, 6, 600, MOVES, level('lvl_b'));
    store.clear('lvl_a');
    const stored = new HighScoreStore();
    stored.load();
    expect(Object.keys(stored.records)).toEqual(['lvl_b']);
  });
});

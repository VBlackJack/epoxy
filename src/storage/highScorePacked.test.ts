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
import { HighScoreStore } from './highScoreStore';
import type { StoredHighScore } from './persistedState';
import { packReplay } from './replayPacking';

const LEVEL_ID = 'lvl';
const MOVES: TimedMove[] = [
  { tick: 2, dir: 'N' },
  { tick: 9, dir: 'E', alt: 'N' }
];
const OLDER_TAB_MOVES: TimedMove[] = [{ tick: 4, dir: 'S' }];

function level(): CompiledLevel {
  return {
    id: LEVEL_ID,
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

function stored(): Record<string, StoredHighScore> {
  return JSON.parse(localStorage.getItem(storageKey()) ?? '{}') as Record<string, StoredHighScore>;
}

describe('HighScoreStore packed replays', () => {
  beforeAll(async () => {
    await loadTestConfigs();
  });

  beforeEach(() => {
    localStorage.clear();
  });

  it('writes the replay packed and plays it back from a fresh store', () => {
    const store = new HighScoreStore();
    store.record(LEVEL_ID, 100, 50, 1000, MOVES, level());
    const raw = stored()[LEVEL_ID];
    expect(raw.replayTimedMoves).toBeUndefined();
    expect(raw.replayPacked).toBe(packReplay(MOVES));
    const fresh = new HighScoreStore();
    fresh.load();
    expect(fresh.records[LEVEL_ID].replayTimedMoves).toEqual(MOVES);
    expect(fresh.storedReplayFor(level())).toEqual(MOVES);
  });

  it('re-encodes a record of the old format on the next write, scores untouched', () => {
    localStorage.setItem(
      storageKey(),
      JSON.stringify({ old: { bestTimeRemaining: 10, minSteps: 3, bestScore: 77, replayTimedMoves: MOVES, replaySignature: 'sig' } })
    );
    const store = new HighScoreStore();
    store.load();
    expect(store.records.old.replayTimedMoves).toEqual(MOVES);
    store.record(LEVEL_ID, 100, 50, 1000, MOVES, level());
    const raw = stored();
    expect(raw.old.replayTimedMoves).toBeUndefined();
    expect(raw.old.replayPacked).toBe(packReplay(MOVES));
    expect(raw.old.bestScore).toBe(77);
    expect(raw.old.replaySignature).toBe('sig');
  });

  it('prefers the plain array an older tab wrote after the packed text', () => {
    new HighScoreStore().record(LEVEL_ID, 100, 50, 1000, MOVES, level());
    const raw = stored();
    raw[LEVEL_ID].replayTimedMoves = OLDER_TAB_MOVES;
    localStorage.setItem(storageKey(), JSON.stringify(raw));
    const fresh = new HighScoreStore();
    fresh.load();
    expect(fresh.records[LEVEL_ID].replayTimedMoves).toEqual(OLDER_TAB_MOVES);
  });

  it('keeps the score when the packed text is corrupt', () => {
    localStorage.setItem(storageKey(), JSON.stringify({ [LEVEL_ID]: { bestTimeRemaining: 10, minSteps: 3, bestScore: 77, replayPacked: '1??' } }));
    const store = new HighScoreStore();
    store.load();
    expect(store.records[LEVEL_ID].bestScore).toBe(77);
    expect(store.storedReplayFor(level())).toBeNull();
  });

  it('keeps the packed text of a newer version through the write of another level', () => {
    const FUTURE = '2abc';
    localStorage.setItem(storageKey(), JSON.stringify({ future: { bestTimeRemaining: 10, minSteps: 3, bestScore: 77, replayPacked: FUTURE } }));
    const store = new HighScoreStore();
    store.load();
    expect(store.records.future.replayTimedMoves).toBeUndefined();
    expect(store.records.future.bestScore).toBe(77);
    store.record(LEVEL_ID, 100, 50, 1000, MOVES, level());
    expect(stored().future.replayPacked).toBe(FUTURE);
    expect(stored().future.bestScore).toBe(77);
  });
});

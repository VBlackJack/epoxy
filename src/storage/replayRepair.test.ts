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

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { ConfigRegistry } from '../config/ConfigRegistry';
import { GameEngine } from '../core/GameEngine';
import type { CompiledLevel, Direction, TimedMove } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { idleTicks, playMove } from '../test/cc2Play';
import { room, ROOM_ROW } from '../test/cc2Room';
import { HighScoreStore, REPAIR_BUDGET_MS } from './highScoreStore';
import { replayFingerprint } from './replayRepair';
import type { StoredHighScore } from './persistedState';
import { replaySignature } from './replaySignature';

/** Ticks run between two inputs so that the step wait has elapsed. */
const STEP_WAIT_TICKS = 12;
/** Ticks run after the last input so that a slide ends. */
const SETTLE_TICKS = 60;
/** A check that refuses a replay beyond the tick cap must be quick. */
const MAX_CAP_CHECK_MS = 500;
const BEST_TIME = 77;
const BEST_SCORE = 4321;

/** Three cells east of the start, then the exit. */
function walkLevel(): CompiledLevel {
  return room({ mode: 'native', terrain: { [`5,${ROOM_ROW}`]: 'exit' } });
}

/** Two cells of ice, then the exit: one move slides to the win. */
function slideLevel(): CompiledLevel {
  return room({ mode: 'native', terrain: { [`3,${ROOM_ROW}`]: 'ice', [`4,${ROOM_ROW}`]: 'ice', [`5,${ROOM_ROW}`]: 'exit' } });
}

/** A level whose exit is out of reach of one more move after two steps. */
function farLevel(): CompiledLevel {
  return room({ mode: 'native', terrain: { [`10,${ROOM_ROW}`]: 'exit' } });
}

/** The complete timed moves and step count of a run on the engine as it is now. */
function play(level: CompiledLevel, dirs: readonly Direction[]): { moves: TimedMove[]; steps: number; won: boolean } {
  const engine = new GameEngine();
  engine.loadLevel(level);
  for (const dir of dirs) {
    playMove(engine, dir);
    idleTicks(engine, STEP_WAIT_TICKS);
  }
  idleTicks(engine, SETTLE_TICKS);
  return { moves: engine.getTimedMoveHistory(), steps: engine.getStepsCount(), won: engine.isLevelCompleted() };
}

function won(level: CompiledLevel, moves: readonly TimedMove[]): boolean {
  const engine = new GameEngine();
  engine.loadLevel(level);
  let index = 0;
  for (let i = 0; i < 2000 && !engine.isLevelCompleted(); i++) {
    while (index < moves.length && moves[index].tick <= engine.getTick()) {
      engine.attemptPlayerMove(moves[index].dir);
      index++;
    }
    engine.tick();
  }
  return engine.isLevelCompleted();
}

function seed(level: CompiledLevel, record: Partial<StoredHighScore> & Pick<StoredHighScore, 'minSteps' | 'replayTimedMoves'>): void {
  const stored: StoredHighScore = { bestTimeRemaining: BEST_TIME, bestScore: BEST_SCORE, replaySignature: replaySignature(level), ...record };
  const key = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.highScoresKey);
  localStorage.setItem(key, JSON.stringify({ [level.id]: stored }));
}

/** A record without the marker of its check, as a string: what the scores, the steps and the replay are. */
function figures(record: StoredHighScore): string {
  const { checkedFingerprint: _marker, ...rest } = record;
  return JSON.stringify(rest);
}

function loaded(): HighScoreStore {
  const store = new HighScoreStore();
  store.load();
  return store;
}

describe('repair of a record that misses its last move', () => {
  beforeAll(async () => {
    await loadTestConfigs();
  });

  beforeEach(() => {
    localStorage.clear();
  });

  it('puts the last move back and raises the steps it counted, keeping time and score', () => {
    const level = walkLevel();
    const full = play(level, ['E', 'E', 'E']);
    expect(full.won).toBe(true);
    const truncated = full.moves.slice(0, -1);
    expect(won(level, truncated)).toBe(false);
    seed(level, { minSteps: full.steps - 1, replayTimedMoves: truncated });
    const store = loaded();
    expect(store.repairRecord(level)).toBe(true);
    const rec = store.records[level.id];
    expect(rec.minSteps).toBe(full.steps);
    expect(rec.bestTimeRemaining).toBe(BEST_TIME);
    expect(rec.bestScore).toBe(BEST_SCORE);
    expect(rec.replayTimedMoves).toHaveLength(full.moves.length);
    expect(won(level, rec.replayTimedMoves ?? [])).toBe(true);
    // The repair is stored.
    expect(loaded().records[level.id].minSteps).toBe(full.steps);
  });

  it('leaves the steps alone when the replay and the minimum come from different runs', () => {
    const level = walkLevel();
    const full = play(level, ['E', 'E', 'E']);
    const lowerSteps = full.steps - 2;
    seed(level, { minSteps: lowerSteps, replayTimedMoves: full.moves.slice(0, -1) });
    const store = loaded();
    expect(store.repairRecord(level)).toBe(true);
    expect(store.records[level.id].minSteps).toBe(lowerSteps);
    expect(store.records[level.id].replayTimedMoves).toHaveLength(full.moves.length);
  });

  it('leaves an honest slide record untouched', () => {
    const level = slideLevel();
    const full = play(level, ['E']);
    expect(full.won).toBe(true);
    seed(level, { minSteps: full.steps, replayTimedMoves: full.moves });
    const store = loaded();
    const before = figures(store.records[level.id]);
    expect(store.repairRecord(level)).toBe(false);
    expect(figures(store.records[level.id])).toBe(before);
  });

  it('leaves a record it cannot prove untouched', () => {
    const level = farLevel();
    const partial = play(level, ['E', 'E']);
    seed(level, { minSteps: partial.steps, replayTimedMoves: partial.moves });
    const store = loaded();
    const before = figures(store.records[level.id]);
    expect(store.repairRecord(level)).toBe(false);
    expect(figures(store.records[level.id])).toBe(before);
  });

  it('checks a record again when an older build rewrote its steps lower', () => {
    const level = walkLevel();
    const full = play(level, ['E', 'E', 'E']);
    seed(level, { minSteps: full.steps - 1, replayTimedMoves: full.moves.slice(0, -1) });
    const first = loaded();
    first.repairRecord(level);
    expect(first.records[level.id].checkedFingerprint).toBeDefined();
    // An older build keeps the marker, writes a lower count and a truncated replay.
    const key = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.highScoresKey);
    const table = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, StoredHighScore>;
    table[level.id].minSteps = full.steps - 1;
    table[level.id].replayTimedMoves = full.moves.slice(0, -1);
    localStorage.setItem(key, JSON.stringify(table));
    const second = loaded();
    expect(second.repairRecord(level)).toBe(true);
    expect(second.records[level.id].minSteps).toBe(full.steps);
  });

  it('trusts a marker that still matches the steps', () => {
    const level = walkLevel();
    const full = play(level, ['E', 'E', 'E']);
    const truncated = full.moves.slice(0, -1);
    seed(level, { minSteps: full.steps - 1, replayTimedMoves: truncated, checkedFingerprint: replayFingerprint(replaySignature(level), full.steps - 1, truncated) });
    expect(loaded().repairRecord(level)).toBe(false);
  });

  it('leaves a stored 53 as it is for a new run of 54 on the same route, and "Revoir" then ties them', () => {
    const level = walkLevel();
    const full = play(level, ['E', 'E', 'E']);
    seed(level, { minSteps: full.steps - 1, replayTimedMoves: full.moves.slice(0, -1) });
    const store = loaded();
    store.record(level.id, BEST_TIME - 5, full.steps, BEST_SCORE - 100, full.moves, level);
    // A win one move longer than the stored replay cannot say whether the record was short: it is left as it is.
    expect(store.records[level.id].minSteps).toBe(full.steps - 1);
    expect(store.records[level.id].replayTimedMoves).toHaveLength(full.moves.length - 1);
    store.repairedReplayFor(level);
    const rec = store.records[level.id];
    expect(rec.minSteps).toBe(full.steps);
    expect(rec.bestTimeRemaining).toBe(BEST_TIME);
    expect(rec.bestScore).toBe(BEST_SCORE);
    expect(won(level, rec.replayTimedMoves ?? [])).toBe(true);
  });

  it('leaves a replay that no longer plays as it is', () => {
    const level = walkLevel();
    const walls: TimedMove[] = [
      { tick: 1, dir: 'N' },
      { tick: 20, dir: 'N' },
      { tick: 40, dir: 'N' },
      { tick: 60, dir: 'N' },
      { tick: 80, dir: 'N' }
    ];
    // The moves run into the wall of the room and the exit stays far from where they end.
    seed(level, { minSteps: 4, replayTimedMoves: walls });
    const store = loaded();
    const before = figures(store.records[level.id]);
    expect(store.repairRecord(level)).toBe(false);
    expect(figures(store.records[level.id])).toBe(before);
  });

  it('keeps the scores of a record whose replay is corrupt, and leaves it alone', () => {
    const level = walkLevel();
    const key = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.highScoresKey);
    localStorage.setItem(
      key,
      JSON.stringify({
        [level.id]: { bestTimeRemaining: BEST_TIME, minSteps: 3, bestScore: BEST_SCORE, replayTimedMoves: [{ tick: 'x', dir: 'Z' }], checkedFingerprint: 7 }
      })
    );
    const store = loaded();
    expect(store.repairRecord(level)).toBe(false);
    const rec = store.records[level.id];
    expect(rec.minSteps).toBe(3);
    expect(rec.bestScore).toBe(BEST_SCORE);
    expect(rec.checkedFingerprint).toBeUndefined();
  });

  it('does not repair a record of a replay signature the level no longer plays', () => {
    const level = walkLevel();
    const full = play(level, ['E', 'E', 'E']);
    seed(level, { minSteps: full.steps - 1, replayTimedMoves: full.moves.slice(0, -1), replaySignature: 'epoxy:0' });
    expect(loaded().repairRecord(level)).toBe(false);
  });

  it('checks a replay once: the marker holds until a build rewrites the replay or the steps', () => {
    const level = slideLevel();
    const full = play(level, ['E']);
    seed(level, { minSteps: full.steps, replayTimedMoves: full.moves });
    const first = loaded();
    expect(first.repairRecord(level)).toBe(false);
    const marker = first.records[level.id].checkedFingerprint;
    expect(marker).toBeDefined();
    // Stored and read back, the record is not simulated again: a level that cannot be played at all shows it.
    const second = loaded();
    expect(second.records[level.id].checkedFingerprint).toBe(marker);
    const key = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.highScoresKey);
    const table = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, StoredHighScore>;
    table[level.id].minSteps = full.steps - 1;
    localStorage.setItem(key, JSON.stringify(table));
    const third = loaded();
    third.repairRecord(level);
    expect(third.records[level.id].checkedFingerprint).not.toBe(marker);
  });

  it('leaves a replay with a stored tick of a million as it is, without running it', () => {
    const level = walkLevel();
    const startedAt = performance.now();
    seed(level, { minSteps: 2, replayTimedMoves: [{ tick: 0, dir: 'E' }, { tick: 1_000_000, dir: 'E' }] });
    const store = loaded();
    expect(store.repairRecord(level)).toBe(false);
    expect(store.records[level.id].minSteps).toBe(2);
    expect(performance.now() - startedAt).toBeLessThan(MAX_CAP_CHECK_MS);
  });

  it('gives up a check that runs past its budget, leaves the record and marks nothing', () => {
    const level = walkLevel();
    const full = play(level, ['E', 'E', 'E']);
    seed(level, { minSteps: full.steps - 1, replayTimedMoves: full.moves.slice(0, -1) });
    const store = loaded();
    // The clock jumps past the budget at every look.
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += REPAIR_BUDGET_MS + 1));
    expect(store.repairRecord(level)).toBe(false);
    clock.mockRestore();
    expect(store.records[level.id].checkedFingerprint).toBeUndefined();
    expect(store.records[level.id].minSteps).toBe(full.steps - 1);
    expect(store.records[level.id].replayTimedMoves).toHaveLength(full.moves.length - 1);
    // Unmarked, so the next "Revoir" tries again, and succeeds within the budget.
    expect(store.repairRecord(level)).toBe(true);
  });
});

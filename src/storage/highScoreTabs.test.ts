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

import { sanitizeHighScores } from './persistedState';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));
vi.mock('./replayRepair', async (importOriginal) => {
  const original = await importOriginal<typeof import('./replayRepair')>();
  return { ...original, checkReplay: vi.fn(original.checkReplay) };
});

import { ConfigRegistry } from '../config/ConfigRegistry';
import type { CompiledLevel, Direction, TimedMove } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { room, ROOM_ROW, type RoomMode } from '../test/cc2Room';
import { HighScoreStore } from './highScoreStore';
import { checkReplay } from './replayRepair';
import type { StoredHighScore } from './persistedState';
import { replaySignature } from './replaySignature';

/** Ticks between two recorded moves. */
const MOVE_GAP_TICKS = 12;
const TIME = 60;
const SCORE = 800;

function movesOf(dirs: readonly Direction[]): TimedMove[] {
  return dirs.map((dir, i) => ({ tick: i * MOVE_GAP_TICKS, dir }));
}

function levelFor(mode: RoomMode, id: string, exitX = 5): CompiledLevel {
  return { ...room({ mode, terrain: { [`${exitX},${ROOM_ROW}`]: 'exit' } }), id };
}

function table(): Record<string, StoredHighScore> {
  const key = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.highScoresKey);
  const raw = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, StoredHighScore>;
  // The raw records stay visible (a remnant such as a corrupt replayPacked is not hidden); only the replay is decoded for comparison.
  const decoded = sanitizeHighScores(raw);
  for (const id of Object.keys(raw)) {
    const replay = decoded[id]?.replayTimedMoves;
    if (replay !== undefined) raw[id] = { ...raw[id], replayTimedMoves: replay };
  }
  return raw;
}

function tab(): HighScoreStore {
  const store = new HighScoreStore();
  store.load();
  return store;
}

describe('the records of a level', () => {
  beforeAll(async () => {
    await loadTestConfigs();
  });

  beforeEach(() => {
    localStorage.clear();
    vi.mocked(checkReplay).mockClear();
  });

  for (const mode of ['native', 'cc', 'cc2'] as RoomMode[]) {
    describe(`on a ${mode} level`, () => {
      const level = levelFor(mode, `lvl_${mode}`);

      it('keeps a better win after a longer one, in one tab and in two', () => {
        const long = movesOf(['E', 'N', 'S', 'E']);
        const short = movesOf(['E']);
        const one = tab();
        one.record(level.id, TIME, 4, SCORE, long, level);
        one.record(level.id, TIME, 1, SCORE, short, level);
        expect(table()[level.id].minSteps).toBe(1);
        expect(table()[level.id].replayTimedMoves).toEqual(short);
        localStorage.clear();
        tab().record(level.id, TIME, 4, SCORE, long, level);
        const other = new HighScoreStore();
        other.record(level.id, TIME, 1, SCORE, short, level);
        expect(table()[level.id].minSteps).toBe(1);
        expect(table()[level.id].replayTimedMoves).toEqual(short);
      });

      it('keeps a short win when a longer one with fewer points follows', () => {
        const short = movesOf(['E']);
        const store = tab();
        store.record(level.id, TIME, 1, SCORE, short, level);
        store.record(level.id, TIME, 4, SCORE - 100, movesOf(['E', 'N', 'S', 'E']), level);
        expect(table()[level.id].minSteps).toBe(1);
        expect(table()[level.id].replayTimedMoves).toEqual(short);
      });
    });
  }

  it('keeps the stored steps and replay for a win one move longer, raises time and score, and "Revoir" repairs a truncated record (native and cc)', () => {
    for (const mode of ['native', 'cc'] as RoomMode[]) {
      localStorage.clear();
      const level = levelFor(mode, `lvl_${mode}`);
      const truncated = movesOf(['E', 'E']);
      const full = movesOf(['E', 'E', 'E']);
      localStorage.setItem(
        ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.highScoresKey),
        JSON.stringify({ [level.id]: { bestTimeRemaining: TIME, minSteps: 2, bestScore: SCORE, replayTimedMoves: truncated, replaySignature: replaySignature(level) } })
      );
      const store = new HighScoreStore();
      store.record(level.id, TIME + 5, 3, SCORE + 10, full, level);
      expect(table()[level.id].minSteps).toBe(2);
      expect(table()[level.id].replayTimedMoves).toEqual(truncated);
      expect(table()[level.id].bestTimeRemaining).toBe(TIME + 5);
      expect(table()[level.id].bestScore).toBe(SCORE + 10);
      // No engine ran at the win; "Revoir" plays the record and puts its last move back.
      expect(checkReplay).not.toHaveBeenCalled();
      expect(store.repairedReplayFor(level)).toHaveLength(3);
      expect(table()[level.id].minSteps).toBe(3);
      vi.mocked(checkReplay).mockClear();
    }
  });

  it('never worsens a sound record with a win one press longer (a belt on the way), native and cc', () => {
    for (const mode of ['native', 'cc'] as RoomMode[]) {
      localStorage.clear();
      const level = levelFor(mode, `lvl_belt_${mode}`, 3);
      const store = tab();
      const direct = movesOf(['E']);
      store.record(level.id, TIME, 1, SCORE, direct, level);
      store.record(level.id, TIME + 5, 2, SCORE + 50, movesOf(['E', 'E']), level);
      expect(table()[level.id].minSteps).toBe(1);
      expect(table()[level.id].replayTimedMoves).toEqual(direct);
      expect(table()[level.id].bestTimeRemaining).toBe(TIME + 5);
      expect(table()[level.id].bestScore).toBe(SCORE + 50);
    }
  });

  it('leaves the steps of a record whose replay is not the win\'s route, even at one move more', () => {
    const level = levelFor('native', 'lvl_other_route');
    const stored = movesOf(['E', 'E']);
    const other = movesOf(['N', 'E', 'S']);
    localStorage.setItem(
      ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.highScoresKey),
      JSON.stringify({ [level.id]: { bestTimeRemaining: TIME, minSteps: 2, bestScore: SCORE, replayTimedMoves: stored } })
    );
    tab().record(level.id, TIME, 3, SCORE - 1, other, level);
    expect(table()[level.id].minSteps).toBe(2);
    expect(table()[level.id].replayTimedMoves).toEqual(stored);
  });

  it('does not treat a longer win as a repair on a CC2 level', () => {
    const level = levelFor('cc2', 'lvl_cc2_plus_one');
    const stored = movesOf(['E', 'E']);
    localStorage.setItem(
      ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.highScoresKey),
      JSON.stringify({ [level.id]: { bestTimeRemaining: TIME, minSteps: 2, bestScore: SCORE, replayTimedMoves: stored, replaySignature: replaySignature(level) } })
    );
    tab().record(level.id, TIME, 3, SCORE - 1, movesOf(['E', 'E', 'E']), level);
    expect(table()[level.id].minSteps).toBe(2);
  });

  describe('opened at "Revoir"', () => {
    /** A level that one step slides into the exit: its record is sound. */
    function slide(): CompiledLevel {
      return { ...room({ mode: 'native', terrain: { [`3,${ROOM_ROW}`]: 'ice', [`4,${ROOM_ROW}`]: 'ice', [`5,${ROOM_ROW}`]: 'exit' } }), id: 'lvl_slide' };
    }

    it('plays a sound record once, however many times it is opened', () => {
      const level = slide();
      const store = tab();
      store.record(level.id, TIME, 1, SCORE, movesOf(['E']), level);
      expect(store.repairedReplayFor(level)).not.toBeNull();
      expect(tab().repairedReplayFor(level)).not.toBeNull();
      expect(tab().repairedReplayFor(level)).not.toBeNull();
      expect(checkReplay).toHaveBeenCalledTimes(1);
    });
  });

  describe('in two tabs', () => {
    const a = levelFor('native', 'lvl_a');
    const b = levelFor('native', 'lvl_b');

    it('keeps both when A wins one level and B, loaded earlier, wins another', () => {
      const tabA = tab();
      const tabB = tab();
      tabA.record(a.id, TIME, 3, SCORE, movesOf(['E', 'E', 'E']), a);
      tabB.record(b.id, TIME, 3, SCORE, movesOf(['E', 'E', 'E']), b);
      expect(Object.keys(table()).sort()).toEqual([a.id, b.id]);
      expect(Object.keys(tabB.records).sort()).toEqual([a.id, b.id]);
    });

    it('keeps what B won when A, loaded earlier, repairs another record', () => {
      const truncated = movesOf(['E', 'E']);
      localStorage.setItem(
        ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.highScoresKey),
        JSON.stringify({ [a.id]: { bestTimeRemaining: TIME, minSteps: 2, bestScore: SCORE, replayTimedMoves: truncated } })
      );
      const tabA = tab();
      const tabB = tab();
      tabB.record(b.id, TIME, 3, SCORE, movesOf(['E', 'E', 'E']), b);
      // A is repairing a record: its own check (the real one, below) is long enough for B to write.
      expect(tabA.repairedReplayFor(a)).not.toBeNull();
      expect(Object.keys(table()).sort()).toEqual([a.id, b.id]);
      expect(table()[a.id].minSteps).toBe(3);
    });

    it('drops A\'s repair of a record that B won again while A was checking it', () => {
      const truncated = movesOf(['E', 'E']);
      localStorage.setItem(
        ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.highScoresKey),
        JSON.stringify({ [a.id]: { bestTimeRemaining: TIME, minSteps: 2, bestScore: SCORE, replayTimedMoves: truncated } })
      );
      const tabA = tab();
      const tabB = tab();
      const real = vi.mocked(checkReplay).getMockImplementation();
      vi.mocked(checkReplay).mockImplementationOnce((...args) => {
        // B wins the level with another route and a better score while A checks.
        tabB.record(a.id, TIME, 1, SCORE + 500, movesOf(['N']), a);
        return real!(...args);
      });
      tabA.repairRecord(a);
      expect(table()[a.id].bestScore).toBe(SCORE + 500);
      expect(table()[a.id].replayTimedMoves).toEqual(movesOf(['N']));
    });

    it('keeps a level cleared by A cleared, and keeps what B wins after', () => {
      const tabA = tab();
      const tabB = tab();
      tabA.record(a.id, TIME, 3, SCORE, movesOf(['E', 'E', 'E']), a);
      tabB.load();
      tabA.clear(a.id);
      tabB.record(b.id, TIME, 3, SCORE, movesOf(['E', 'E', 'E']), b);
      expect(Object.keys(table())).toEqual([b.id]);
      tabB.record(a.id, TIME, 3, SCORE, movesOf(['E', 'E', 'E']), a);
      expect(Object.keys(table()).sort()).toEqual([a.id, b.id]);
    });
  });

  describe('when storage is full', () => {
    it('keeps the win in memory, tells it was not saved, and writes it with the next win that can be saved', () => {
      const a = levelFor('native', 'lvl_a');
      const b = levelFor('native', 'lvl_b');
      const store = tab();
      const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
        throw new Error('quota');
      });
      store.record(a.id, TIME, 3, SCORE, movesOf(['E', 'E', 'E']), a);
      expect(store.isUnsaved).toBe(true);
      expect(store.records[a.id].bestScore).toBe(SCORE);
      full.mockRestore();
      store.record(b.id, TIME, 3, SCORE, movesOf(['E', 'E', 'E']), b);
      expect(store.isUnsaved).toBe(false);
      expect(Object.keys(table()).sort()).toEqual([a.id, b.id]);
    });
  });

  it('is never worse than the 2.73.0 comparison, over random wins on several levels', () => {
    const SEQUENCES = 300;
    const WINS_PER_SEQUENCE = 8;
    const modes: RoomMode[] = ['native', 'cc', 'cc2'];
    const dirs: Direction[] = ['N', 'E', 'S', 'W'];
    // A small seeded generator: the same sequences at every run.
    let state = 20241211;
    const next = (): number => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = (n: number): number => Math.floor(next() * n);
    for (let sequence = 0; sequence < SEQUENCES; sequence++) {
      localStorage.clear();
      const mode = modes[pick(modes.length)];
      const level = levelFor(mode, `lvl_fuzz_${sequence}`);
      const store = new HighScoreStore();
      // What 2.73.0 kept: the best of each figure, the minimum of the steps.
      let ref: { time: number; steps: number; score: number } | null = null;
      let previous: TimedMove[] | null = null;
      for (let win = 0; win < WINS_PER_SEQUENCE; win++) {
        // A new route, or the previous one with a move more or one fewer (the cases the repair rule looks at).
        let route: Direction[];
        const base = previous === null ? [] : previous.map((m) => m.dir);
        const kind = pick(3);
        if (previous !== null && kind === 0) route = [...base, dirs[pick(4)]];
        else if (previous !== null && kind === 1 && base.length > 1) route = base.slice(0, -1);
        else route = Array.from({ length: 1 + pick(6) }, () => dirs[pick(4)]);
        const moves = movesOf(route);
        const steps = route.length + (pick(4) === 0 ? 1 : 0);
        const time = pick(100);
        const score = pick(1000);
        store.record(level.id, time, steps, score, moves, level);
        ref = ref === null ? { time, steps, score } : { time: Math.max(ref.time, time), steps: Math.min(ref.steps, steps), score: Math.max(ref.score, score) };
        previous = moves;
        const kept = table()[level.id];
        expect(kept.minSteps).toBeLessThanOrEqual(ref.steps);
        expect(kept.bestTimeRemaining).toBeGreaterThanOrEqual(ref.time);
        expect(kept.bestScore).toBeGreaterThanOrEqual(ref.score);
      }
    }
  });
});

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

import { describe, expect, it } from 'vitest';
import type { Direction, TimedMove } from '../core/types';
import { emptyHighScores, sanitizeHighScores, serializeHighScores, type StoredHighScore } from './persistedState';
import { PACK_ALPHABET, PACK_VERSION, packReplay, unpackReplay } from './replayPacking';
import { replayFingerprint } from './replayRepair';

const SCORES = { bestTimeRemaining: 50, minSteps: 12, bestScore: 900 };
const DIRS: Direction[] = ['N', 'E', 'S', 'W'];
const MAX_CHARS_PER_MOVE = 5;
const SEED = 20261217;

/** Small deterministic generator (mulberry32) so the random moves are the same on every run. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomMoves(count: number, seed: number, maxGap: number): TimedMove[] {
  const next = rng(seed);
  const moves: TimedMove[] = [];
  let tick = 0;
  for (let i = 0; i < count; i += 1) {
    tick += Math.floor(next() * maxGap);
    const dir = DIRS[Math.floor(next() * 4)];
    const kind = Math.floor(next() * 7);
    const orthogonal = DIRS.filter((d) => (d === 'E' || d === 'W') !== (dir === 'E' || dir === 'W'));
    if (kind === 0) moves.push({ tick, dir, drop: ['bomb', '', 'blue key', 'éè"\\'][Math.floor(next() * 4)] });
    else if (kind === 1) moves.push({ tick, dir, swap: true });
    else if (kind === 2) moves.push({ tick, dir, turn: true });
    else if (kind === 3) moves.push({ tick, dir, cycle: true });
    else if (kind === 4) moves.push({ tick, dir, alt: orthogonal[Math.floor(next() * 2)] });
    else moves.push({ tick, dir });
  }
  return moves;
}

describe('replayPacking', () => {
  it('round trips every kind of move, including tick 0 and 5 digit ticks', () => {
    const moves: TimedMove[] = [
      { tick: 0, dir: 'N' },
      { tick: 3, dir: 'E', alt: 'N' },
      { tick: 4, dir: 'W', alt: 'S' },
      { tick: 4, dir: 'S', alt: 'E' },
      { tick: 9, dir: 'N', alt: 'W' },
      { tick: 10, dir: 'S', drop: 'dynamite' },
      { tick: 11, dir: 'E', swap: true },
      { tick: 12, dir: 'W', turn: true },
      { tick: 13, dir: 'N', cycle: true },
      { tick: 12345, dir: 'S' },
      { tick: 99999, dir: 'W' }
    ];
    const packed = packReplay(moves);
    expect(packed).not.toBeNull();
    expect(unpackReplay(packed)).toEqual(moves);
  });

  it('round trips random moves with a fixed seed', () => {
    for (const [count, gap] of [[500, 12], [500, 400], [200, 3000000]]) {
      const moves = randomMoves(count, SEED + count + gap, gap);
      expect(unpackReplay(packReplay(moves))).toEqual(moves);
    }
  });

  it('round trips huge ticks up to the largest safe integer', () => {
    const moves: TimedMove[] = [
      { tick: 2 ** 32, dir: 'N' },
      { tick: 2 ** 40 + 7, dir: 'E' },
      { tick: Number.MAX_SAFE_INTEGER, dir: 'S' }
    ];
    expect(unpackReplay(packReplay(moves))).toEqual(moves);
  });

  it('refuses to pack what it cannot hold, so the plain array is kept', () => {
    expect(packReplay([])).toBeNull();
    expect(packReplay(undefined)).toBeNull();
    expect(packReplay([{ tick: 1.5, dir: 'N' }])).toBeNull();
    expect(packReplay([{ tick: -1, dir: 'N' }])).toBeNull();
    expect(packReplay([{ tick: 5, dir: 'N' }, { tick: 4, dir: 'N' }])).toBeNull();
    expect(packReplay([{ tick: Number.MAX_SAFE_INTEGER + 2, dir: 'N' }])).toBeNull();
    expect(packReplay([{ tick: 1, dir: 'N', alt: 'S' }])).toBeNull();
    expect(packReplay([{ tick: 1, dir: 'N', swap: true, turn: true }])).toBeNull();
    expect(packReplay([{ tick: 1, dir: 'X' as Direction }])).toBeNull();
  });

  it('reads corrupt text as no replay and never throws', () => {
    const good = packReplay([{ tick: 1, dir: 'N' }, { tick: 400, dir: 'E', drop: 'bomb' }]) as string;
    const corrupt: unknown[] = [
      '',
      PACK_VERSION,
      '2' + good.slice(1),
      good.slice(0, -1),
      good.slice(0, 2),
      good + '!',
      good + '#',
      PACK_VERSION + 'Z',
      PACK_VERSION + PACK_ALPHABET[63],
      PACK_VERSION + 'A' + PACK_ALPHABET[63].repeat(20),
      PACK_VERSION + 'A' + 'A' + 'Z',
      PACK_VERSION + PACK_ALPHABET[4 * 4] + 'A' + 'Z',
      null,
      undefined,
      42,
      { a: 1 },
      ['N']
    ];
    for (const text of corrupt) expect(unpackReplay(text)).toBeUndefined();
  });

  it('reads random garbage without throwing', () => {
    const next = rng(SEED);
    for (let i = 0; i < 300; i += 1) {
      let text = PACK_VERSION;
      const length = Math.floor(next() * 40);
      for (let c = 0; c < length; c += 1) text += String.fromCharCode(32 + Math.floor(next() * 95));
      expect(() => unpackReplay(text)).not.toThrow();
    }
  });

  it('is at most 5 characters per move on a realistic replay', () => {
    const moves = randomMoves(300, SEED, 25);
    const packed = packReplay(moves) as string;
    expect(packed.length / moves.length).toBeLessThanOrEqual(MAX_CHARS_PER_MOVE);
    expect(packed.length).toBeLessThan(1500);
    expect(packed.length).toBeLessThan(JSON.stringify(moves).length / 4);
  });

  it('stores only characters that JSON does not escape', () => {
    const packed = packReplay(randomMoves(300, SEED, 400).filter((m) => m.drop === undefined)) as string;
    expect(JSON.stringify(packed)).toBe(`"${packed}"`);
  });
});

describe('packed high scores', () => {
  const MOVES: TimedMove[] = [
    { tick: 0, dir: 'N' },
    { tick: 20, dir: 'E', alt: 'N' },
    { tick: 31, dir: 'S', drop: 'bomb' }
  ];

  it('writes replayPacked in place of replayTimedMoves and reads it back', () => {
    const table = emptyHighScores();
    table.a = { ...SCORES, replayTimedMoves: MOVES, replaySignature: 'sig' };
    const written = JSON.parse(serializeHighScores(table)) as Record<string, StoredHighScore>;
    expect(written.a.replayTimedMoves).toBeUndefined();
    expect(typeof written.a.replayPacked).toBe('string');
    const read = sanitizeHighScores(written);
    expect(read.a.replayTimedMoves).toEqual(MOVES);
    expect(read.a.replayPacked).toBeUndefined();
    expect(read.a.replaySignature).toBe('sig');
  });

  it('reads a table of the old format as it was', () => {
    const read = sanitizeHighScores({ a: { ...SCORES, replayMoves: ['N'], replayTimedMoves: MOVES, replaySignature: 'sig' } });
    expect(read.a.replayTimedMoves).toEqual(MOVES);
    expect(read.a.replayMoves).toEqual(['N']);
  });

  it('lets a non-empty replayTimedMoves win over replayPacked (a tab of an older version wrote after)', () => {
    const newer = packReplay([{ tick: 0, dir: 'W' }]);
    const read = sanitizeHighScores({ a: { ...SCORES, replayPacked: newer, replayTimedMoves: MOVES } });
    expect(read.a.replayTimedMoves).toEqual(MOVES);
    const emptyPlain = sanitizeHighScores({ a: { ...SCORES, replayPacked: newer, replayTimedMoves: [] } });
    expect(emptyPlain.a.replayTimedMoves).toEqual([{ tick: 0, dir: 'W' }]);
  });

  it('keeps the score and drops only the replay when the packed text is corrupt', () => {
    const read = sanitizeHighScores({ a: { ...SCORES, replayPacked: '1!!', replaySignature: 'sig' }, b: { ...SCORES, replayPacked: 12 } });
    expect(read.a.bestScore).toBe(SCORES.bestScore);
    expect(read.a.replayTimedMoves).toBeUndefined();
    expect(read.a.replayPacked).toBeUndefined();
    expect(read.b.minSteps).toBe(SCORES.minSteps);
    expect(read.b.replayTimedMoves).toBeUndefined();
  });

  it('keeps an empty or unpackable replay as a plain array', () => {
    const table = emptyHighScores();
    table.empty = { ...SCORES, replayTimedMoves: [] };
    table.none = { ...SCORES };
    table.odd = { ...SCORES, replayTimedMoves: [{ tick: 1.5, dir: 'N' }] };
    const written = JSON.parse(serializeHighScores(table)) as Record<string, StoredHighScore>;
    expect(written.empty.replayTimedMoves).toEqual([]);
    expect(written.empty.replayPacked).toBeUndefined();
    expect(written.none.replayPacked).toBeUndefined();
    expect(written.odd.replayTimedMoves).toEqual([{ tick: 1.5, dir: 'N' }]);
  });

  it('does not change the fingerprint or the signature of a replay that goes through storage', () => {
    const table = emptyHighScores();
    table.a = { ...SCORES, replaySignature: 'sig', replayTimedMoves: MOVES };
    const before = replayFingerprint('sig', SCORES.minSteps, MOVES);
    const read = sanitizeHighScores(JSON.parse(serializeHighScores(table)));
    expect(read.a.replaySignature).toBe('sig');
    expect(replayFingerprint(read.a.replaySignature, read.a.minSteps, read.a.replayTimedMoves ?? [])).toBe(before);
  });

  it('keeps a level id such as __proto__ as a plain key', () => {
    const table = emptyHighScores();
    table['__proto__'] = { ...SCORES, replayTimedMoves: MOVES };
    const read = sanitizeHighScores(JSON.parse(serializeHighScores(table)));
    expect(Object.keys(read)).toEqual(['__proto__']);
    expect(read['__proto__'].replayTimedMoves).toEqual(MOVES);
  });
});

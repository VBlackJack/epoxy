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
import { RENDER_STYLES } from '../render/styles/renderStyles';
import { emptyHighScores, parseGraphicsStyle, resolveSavedLevel, resolveSavedLevelIndex, resumeLevelIndex, resumeTotalScore, sanitizeHighScores, totalScoreAtStart, levelIndexAfterWin } from './persistedState';
import { formatMegabytes, isImportSizeAllowed } from '../ui/importLimits';

const GOOD = { bestTimeRemaining: 50, minSteps: 12, bestScore: 900 };

describe('sanitizeHighScores', () => {
  it('drops only the invalid records', () => {
    const result = sanitizeHighScores({
      a: GOOD,
      b: null,
      c: 'text',
      d: { ...GOOD, minSteps: 'x' },
      e: { ...GOOD, bestScore: Number.NaN }
    });
    expect(Object.keys(result)).toEqual(['a']);
  });

  it('returns an empty table for anything that is not an object', () => {
    expect(sanitizeHighScores(null)).toEqual({});
    expect(sanitizeHighScores([GOOD])).toEqual({});
    expect(sanitizeHighScores('x')).toEqual({});
  });

  it('keeps legacy fields and drops a malformed timed replay', () => {
    const result = sanitizeHighScores({
      a: { ...GOOD, replayMoves: ['N', 'E'], replayTimedMoves: [{ tick: 1, dir: 'bogus' }] },
      b: { ...GOOD, replayTimedMoves: [{ tick: 1, dir: 'N' }] }
    });
    expect(result.a.replayMoves).toEqual(['N', 'E']);
    expect(result.a.replayTimedMoves).toBeUndefined();
    expect(result.b.replayTimedMoves).toEqual([{ tick: 1, dir: 'N' }]);
  });

  it('accepts records written without replayMoves', () => {
    const result = sanitizeHighScores({ a: { ...GOOD, replayTimedMoves: [{ tick: 0, dir: 'S' }] } });
    expect('replayMoves' in result.a).toBe(false);
    expect(result.a.replayTimedMoves).toHaveLength(1);
  });
});

describe('resolveSavedLevelIndex', () => {
  it('restores an integer index inside the pack', () => {
    expect(resolveSavedLevelIndex({ packId: 'p', levelIndex: 3 }, 'p', 10)).toBe(3);
    expect(resolveSavedLevelIndex({ packId: 'p', levelIndex: 0 }, 'p', 10)).toBe(0);
  });

  it('rejects fractions, out of range values and other packs', () => {
    expect(resolveSavedLevelIndex({ packId: 'p', levelIndex: 1.5 }, 'p', 10)).toBeNull();
    expect(resolveSavedLevelIndex({ packId: 'p', levelIndex: -1 }, 'p', 10)).toBeNull();
    expect(resolveSavedLevelIndex({ packId: 'p', levelIndex: 10 }, 'p', 10)).toBeNull();
    expect(resolveSavedLevelIndex({ packId: 'p', levelIndex: Number.NaN }, 'p', 10)).toBeNull();
    expect(resolveSavedLevelIndex({ packId: 'q', levelIndex: 2 }, 'p', 10)).toBeNull();
    expect(resolveSavedLevelIndex(null, 'p', 10)).toBeNull();
    expect(resolveSavedLevelIndex({ packId: 'p', levelIndex: '2' }, 'p', 10)).toBeNull();
  });
});

describe('resolveSavedLevel', () => {
  const levels = (...ids: string[]) => ids.map((id) => ({ id }));

  it('follows the saved level id after a reorder', () => {
    const saved = { packId: 'p', levelIndex: 1, levelId: 'b' };
    expect(resolveSavedLevel(saved, 'p', levels('a', 'b', 'c'))).toBe(1);
    expect(resolveSavedLevel(saved, 'p', levels('c', 'a', 'b'))).toBe(2);
    expect(resolveSavedLevel(saved, 'p', levels('b', 'c'))).toBe(0);
  });

  it('falls back to the index for a save without an id', () => {
    expect(resolveSavedLevel({ packId: 'p', levelIndex: 2 }, 'p', levels('a', 'b', 'c'))).toBe(2);
    expect(resolveSavedLevel({ packId: 'p', levelIndex: 5 }, 'p', levels('a', 'b', 'c'))).toBeNull();
  });

  it('falls back to the index when the saved level left the pack', () => {
    expect(resolveSavedLevel({ packId: 'p', levelIndex: 1, levelId: 'gone' }, 'p', levels('a', 'b'))).toBe(1);
    expect(resolveSavedLevel({ packId: 'p', levelIndex: 9, levelId: 'gone' }, 'p', levels('a', 'b'))).toBeNull();
  });

  it('ignores a save of another pack and a non-string id', () => {
    expect(resolveSavedLevel({ packId: 'q', levelIndex: 0, levelId: 'a' }, 'p', levels('a'))).toBeNull();
    expect(resolveSavedLevel({ packId: 'p', levelIndex: 0, levelId: 4 }, 'p', levels('a'))).toBe(0);
    expect(resolveSavedLevel(null, 'p', levels('a'))).toBeNull();
  });
});

describe('resumeLevelIndex', () => {
  const levels = (...ids: string[]) => ids.map((id) => ({ id }));
  const save = (packId: string, levelId: string, levelIndex: number) => JSON.stringify({ packId, levelId, levelIndex });

  it('resumes from the own slot by level id', () => {
    expect(resumeLevelIndex('b', levels('b1', 'b2', 'b3'), save('b', 'b2', 0), null)).toBe(1);
  });

  it('returns null when nothing is saved', () => {
    expect(resumeLevelIndex('b', levels('b1', 'b2'), null, null)).toBeNull();
  });

  it('ignores a base slot that names another pack', () => {
    expect(resumeLevelIndex('b', levels('b1', 'b2'), null, save('a', 'a2', 1))).toBeNull();
  });

  it('falls back to the base slot when it names the pack', () => {
    expect(resumeLevelIndex('b', levels('b1', 'b2'), null, save('b', 'b2', 1))).toBe(1);
  });

  it('returns null for an unknown id with an out of range index', () => {
    expect(resumeLevelIndex('b', levels('b1', 'b2'), save('b', 'gone', 9), null)).toBeNull();
  });

  it('returns null for corrupt JSON', () => {
    expect(resumeLevelIndex('b', levels('b1', 'b2'), '{oops', null)).toBeNull();
  });

  it('finds an endless-style level id', () => {
    const id = 'endless_1_12345_3';
    expect(resumeLevelIndex('e', levels('endless_1_12345_2', id), save('e', id, 0), null)).toBe(1);
  });
});

describe('parseGraphicsStyle', () => {
  it('accepts the known styles only', () => {
    expect(parseGraphicsStyle('modern')).toBe('modern');
    expect(parseGraphicsStyle('retro')).toBe('retro');
    expect(parseGraphicsStyle('retro32')).toBe('retro32');
    expect(parseGraphicsStyle('Retro32')).toBeUndefined();
    expect(parseGraphicsStyle('neon')).toBeUndefined();
    expect(parseGraphicsStyle(3)).toBeUndefined();
    expect(parseGraphicsStyle(undefined)).toBeUndefined();
  });

  it('round-trips every registered style through JSON settings', () => {
    for (const style of RENDER_STYLES) {
      const stored = JSON.parse(JSON.stringify({ graphicsStyle: style.id })) as { graphicsStyle: unknown };
      expect(parseGraphicsStyle(stored.graphicsStyle)).toBe(style.id);
    }
  });
});

describe('import size check', () => {
  const LIMIT = 1000;

  it('allows a file up to the limit', () => {
    expect(isImportSizeAllowed(0, LIMIT)).toBe(true);
    expect(isImportSizeAllowed(LIMIT, LIMIT)).toBe(true);
  });

  it('rejects a file over the limit and invalid sizes', () => {
    expect(isImportSizeAllowed(LIMIT + 1, LIMIT)).toBe(false);
    expect(isImportSizeAllowed(-1, LIMIT)).toBe(false);
    expect(isImportSizeAllowed(Number.NaN, LIMIT)).toBe(false);
  });

  it('formats the limit in megabytes', () => {
    expect(formatMegabytes(4 * 1024 * 1024)).toBe('4');
    expect(formatMegabytes(1.5 * 1024 * 1024)).toBe('1.5');
  });
});

describe('high score table without a prototype', () => {
  const RECORD = { bestTimeRemaining: 1, minSteps: 2, bestScore: 3 };

  it('keeps "__proto__" and "constructor" level ids as ordinary own keys', () => {
    const parsed = JSON.parse('{"__proto__":' + JSON.stringify(RECORD) + ',"constructor":' + JSON.stringify(RECORD) + '}');
    const result = sanitizeHighScores(parsed);
    expect(Object.keys(result).sort()).toEqual(['__proto__', 'constructor']);
    expect(Object.getPrototypeOf(result)).toBeNull();
    expect(JSON.parse(JSON.stringify(result))).toMatchObject({ constructor: RECORD });
  });

  it('reads no inherited key from an empty table', () => {
    expect('constructor' in emptyHighScores()).toBe(false);
    expect('constructor' in sanitizeHighScores({})).toBe(false);
  });
});

describe('resumeTotalScore', () => {
  const save = (fields: Record<string, unknown>) => JSON.stringify({ packId: 'p', levelIndex: 1, ...fields });

  it('reads the total of the own slot first', () => {
    expect(resumeTotalScore('p', save({ totalScore: 1200 }), save({ totalScore: 5 }))).toBe(1200);
  });

  it('reads the legacy base slot only when it names the pack', () => {
    expect(resumeTotalScore('p', null, save({ totalScore: 700 }))).toBe(700);
    expect(resumeTotalScore('p', null, save({ packId: 'q', totalScore: 700 }))).toBeNull();
    expect(resumeTotalScore('p', save({ packId: 'q', totalScore: 700 }), null)).toBeNull();
  });

  it('gives nothing for a missing or damaged save', () => {
    for (const raw of [null, '', '{', 'null', '7', '[]']) {
      expect(resumeTotalScore('p', raw, null)).toBeNull();
      expect(resumeTotalScore('p', null, raw)).toBeNull();
    }
  });

  it('refuses a total that is not a finite number of zero or more', () => {
    for (const totalScore of [-1, Number.NaN, '900', null, undefined]) {
      expect(resumeTotalScore('p', save({ totalScore }), null)).toBeNull();
    }
    // Too large for a number: JSON reads it as infinity.
    expect(resumeTotalScore('p', '{"packId":"p","totalScore":1e999}', null)).toBeNull();
  });

  it('floors a fraction and caps a huge total', () => {
    expect(resumeTotalScore('p', save({ totalScore: 12.9 }), null)).toBe(12);
    expect(resumeTotalScore('p', save({ totalScore: 1e300 }), null)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('keeps the total when the saved level left the pack', () => {
    const raw = save({ levelIndex: 40, levelId: 'gone', totalScore: 300 });
    expect(resumeLevelIndex('p', [{ id: 'a' }], raw, null)).toBeNull();
    expect(resumeTotalScore('p', raw, null)).toBe(300);
  });
});

describe('totalScoreAtStart', () => {
  it('takes the stored endless run over the save slot', () => {
    expect(totalScoreAtStart(50, 900)).toBe(50);
    expect(totalScoreAtStart(0, 900)).toBe(0);
  });

  it('takes the save slot without an endless run, else zero', () => {
    expect(totalScoreAtStart(null, 900)).toBe(900);
    expect(totalScoreAtStart(null, null)).toBe(0);
  });
});

describe('levelIndexAfterWin', () => {
  const levels = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const screen = (currentIndex: number, list: { id: string; missingStart?: boolean }[] = levels) => ({
    levels: list,
    currentIndex,
    levelId: list[currentIndex].id,
    playedPackId: 'p',
    activePackId: 'p'
  });

  it('goes to the next level', () => {
    expect(levelIndexAfterWin(screen(1), null)).toBe(2);
  });

  it('wraps from the last level to the first', () => {
    expect(levelIndexAfterWin(screen(2), null)).toBe(0);
  });

  it('skips a level without a start', () => {
    const list = [{ id: 'a' }, { id: 'b', missingStart: true }, { id: 'c' }];
    expect(levelIndexAfterWin(screen(0, list), null)).toBe(2);
  });

  it('writes nothing for a one-level pack', () => {
    expect(levelIndexAfterWin(screen(0, [{ id: 'a' }]), null)).toBeNull();
  });

  it('writes nothing when no other level can be played', () => {
    const list = [{ id: 'a' }, { id: 'b', missingStart: true }];
    expect(levelIndexAfterWin(screen(0, list), null)).toBeNull();
  });

  it('goes to the remaining unsolved level when there is one', () => {
    expect(levelIndexAfterWin(screen(2), 1)).toBe(1);
    expect(levelIndexAfterWin(screen(2), 2)).toBeNull();
  });

  it('writes nothing when the active pack is not the one on screen', () => {
    expect(levelIndexAfterWin({ ...screen(1), activePackId: 'other' }, null)).toBeNull();
  });

  it('writes nothing when the level at the index is not the won one', () => {
    expect(levelIndexAfterWin({ ...screen(1), levelId: 'z' }, null)).toBeNull();
    expect(levelIndexAfterWin({ ...screen(1), currentIndex: 7 }, 0)).toBeNull();
  });

  it('gives a slot that resumes at the next level with the total after the win', () => {
    const index = levelIndexAfterWin(screen(1), null) as number;
    const slot = JSON.stringify({ packId: 'p', levelIndex: index, levelId: levels[index].id, totalScore: 2400 });
    expect(resumeLevelIndex('p', levels, slot, null)).toBe(2);
    expect(resumeTotalScore('p', slot, null)).toBe(2400);
  });
});

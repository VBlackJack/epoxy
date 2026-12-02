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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompiledLevel } from '../core/types';
import { createLazyLevels, decodeLazyLevels, isLazyLevelsDecoded } from './lazyLevels';

const LEVEL_COUNT = 3;
const LEVEL_ID_PREFIX = 'lvl_';

function fakeLevels(count: number): CompiledLevel[] {
  return Array.from({ length: count }, (_, i) => ({ id: `${LEVEL_ID_PREFIX}${i}` }) as unknown as CompiledLevel);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createLazyLevels', () => {
  it('reads the length without decoding', () => {
    const decode = vi.fn(() => fakeLevels(LEVEL_COUNT));
    const levels = createLazyLevels(LEVEL_COUNT, decode);
    expect(levels.length).toBe(LEVEL_COUNT);
    expect(decode).not.toHaveBeenCalled();
    expect(isLazyLevelsDecoded(levels)).toBe(false);
  });

  it('decodes exactly once on the first element access', () => {
    const decode = vi.fn(() => fakeLevels(LEVEL_COUNT));
    const levels = createLazyLevels(LEVEL_COUNT, decode);
    expect(levels[0].id).toBe(`${LEVEL_ID_PREFIX}0`);
    expect(levels[1].id).toBe(`${LEVEL_ID_PREFIX}1`);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(isLazyLevelsDecoded(levels)).toBe(true);
  });

  it('behaves as an array', () => {
    const levels = createLazyLevels(LEVEL_COUNT, () => fakeLevels(LEVEL_COUNT));
    expect(Array.isArray(levels)).toBe(true);
    expect([...levels].map((l) => l.id)).toEqual(fakeLevels(LEVEL_COUNT).map((l) => l.id));
    const seen: string[] = [];
    for (const level of levels) seen.push(level.id);
    expect(seen).toHaveLength(LEVEL_COUNT);
    expect(levels.map((l) => l.id)).toEqual(seen);
    expect(JSON.parse(JSON.stringify(levels))).toEqual(fakeLevels(LEVEL_COUNT));
    expect(levels.find((l) => l.id === `${LEVEL_ID_PREFIX}2`)).toBeDefined();
    expect(levels.some((l) => l.id === 'missing')).toBe(false);
  });

  it('keeps element identity stable', () => {
    const levels = createLazyLevels(LEVEL_COUNT, () => fakeLevels(LEVEL_COUNT));
    expect(levels[0]).toBe(levels[0]);
    expect(levels.map((l) => l)[1]).toBe(levels[1]);
  });

  it('stays empty and warns when the decode throws', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const decode = vi.fn((): CompiledLevel[] => {
      throw new Error('corrupt');
    });
    const levels = createLazyLevels(LEVEL_COUNT, decode);
    expect(levels.length).toBe(LEVEL_COUNT);
    expect(levels[0]).toBeUndefined();
    expect(levels.length).toBe(0);
    expect([...levels]).toEqual([]);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('warns on a count mismatch and the decoded length wins', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const levels = createLazyLevels(LEVEL_COUNT, () => fakeLevels(LEVEL_COUNT - 1));
    expect(levels.length).toBe(LEVEL_COUNT);
    expect(levels.map((l) => l.id)).toHaveLength(LEVEL_COUNT - 1);
    expect(levels.length).toBe(LEVEL_COUNT - 1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('decodes on write and on decodeLazyLevels, and ignores plain arrays', () => {
    const decode = vi.fn(() => fakeLevels(LEVEL_COUNT));
    const levels = createLazyLevels(LEVEL_COUNT, decode);
    levels.push(fakeLevels(1)[0]);
    expect(levels.length).toBe(LEVEL_COUNT + 1);
    expect(decode).toHaveBeenCalledTimes(1);

    const other = createLazyLevels(LEVEL_COUNT, decode);
    decodeLazyLevels(other);
    expect(isLazyLevelsDecoded(other)).toBe(true);
    expect(() => decodeLazyLevels([])).not.toThrow();
    expect(isLazyLevelsDecoded([])).toBe(true);
  });
});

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

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { BUILTIN_PACK_IDS } from '../config/constants';
import { DEFAULT_RULESET } from '../core/coreConstants';
import { CompiledLevel, UltimatePackDescriptor } from '../core/types';
import { DatCodec } from '../formats/DatCodec';
import { loadTestConfigs } from '../test/loadTestConfigs';
vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { applyRulesProfile } from './rulesProfile';
import { isLazyLevelsDecoded } from './lazyLevels';

const PUBLIC_DIR = resolve(__dirname, '..', '..', 'public');
const EXPECTED_PACK_COUNT = 7;
const DAT_EXTENSION = '.DAT';
const TW_INTRO_PACK_ID = 'ccup_tw_intro';
const CCLP1_PACK_ID = 'ccup_cclp1';
const TW_INTRO_LEVEL_COUNT = 9;
const CCLP1_LEVEL_COUNT = 149;
const TEST_PREFIX = 'tst';
const PACK_HEADER_BYTES = 6;
const BYTE_MASK = 0xff;
const BYTE_BITS = 8;
const SYNTHETIC_LEVEL_COUNT = 4;
const GOOD_LEVEL_NUMBER = 5;
const MALFORMED_COMPRESSED_LENGTH = 4000;
const COMPRESSED_LAYER = [1, 2, 3];

type Fetched = { descriptor: UltimatePackDescriptor; buffer: ArrayBuffer };
type Registry = {
  decodeUltimatePacks(fetched: Fetched[]): { id: string; levels: CompiledLevel[] }[];
};

function bundledFetched(): Fetched[] {
  return (ConfigRegistry.getGame().ultimatePacks ?? []).map((descriptor) => {
    const file = readFileSync(resolve(PUBLIC_DIR, descriptor.url));
    return { descriptor, buffer: file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) };
  });
}

function u16(value: number): number[] {
  return [value & BYTE_MASK, (value >> BYTE_BITS) & BYTE_MASK];
}

/** A level record: header words, two tiny layers and an empty optional block; or one whose first layer overruns it. */
function record(levelNumber: number, truncated = false): number[] {
  if (truncated) return [...u16(levelNumber), ...u16(0), ...u16(0), ...u16(1), ...u16(MALFORMED_COMPRESSED_LENGTH), 1, 2];
  const layer = [...u16(COMPRESSED_LAYER.length), ...COMPRESSED_LAYER];
  return [...u16(levelNumber), ...u16(0), ...u16(0), ...u16(1), ...layer, ...layer, ...u16(0)];
}

function syntheticPack(records: number[][], magic: number): ArrayBuffer {
  const bytes: number[] = [...u16(magic), ...u16(magic >>> (2 * BYTE_BITS)), ...u16(records.length)];
  for (const rec of records) bytes.push(...u16(rec.length), ...rec);
  return new Uint8Array(bytes).buffer;
}

describe('indexBuffer', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('gives the decoded ids for every bundled pack', () => {
    const fetched = bundledFetched();
    expect(fetched).toHaveLength(EXPECTED_PACK_COUNT);
    for (const { descriptor, buffer } of fetched) {
      const ruleset = descriptor.ruleset ?? DEFAULT_RULESET;
      const decoded = DatCodec.decodeBuffer(buffer, descriptor.prefix, ruleset);
      expect(DatCodec.indexBuffer(buffer, descriptor.prefix), descriptor.id).toEqual(decoded.map((l) => l.id));
    }
  });

  it('matches the decode on a repeated level number and a malformed record', () => {
    const magic = ConfigRegistry.getDatFormat().magicHeaders[0];
    const buffer = syntheticPack(
      [record(GOOD_LEVEL_NUMBER), record(GOOD_LEVEL_NUMBER), record(GOOD_LEVEL_NUMBER, true), record(0)],
      magic
    );
    const decoded = DatCodec.decodeBuffer(buffer, TEST_PREFIX, DEFAULT_RULESET);
    const indexed = DatCodec.indexBuffer(buffer, TEST_PREFIX);
    expect(indexed).toEqual(decoded.map((l) => l.id));
    expect(indexed.length).toBeGreaterThan(0);
    expect(indexed.length).toBeLessThan(SYNTHETIC_LEVEL_COUNT);
    expect(new Set(indexed).size).toBe(indexed.length);
  });

  it('throws on a bad header like the decode', () => {
    expect(() => DatCodec.indexBuffer(new ArrayBuffer(1), TEST_PREFIX)).toThrow();
    expect(() => DatCodec.indexBuffer(new ArrayBuffer(PACK_HEADER_BYTES), TEST_PREFIX)).toThrow();
  });
});

describe('lazy bundled packs', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports lengths and taken ids without decoding, and decodes to the eager levels', () => {
    const fetched = bundledFetched();
    const eager = fetched.map(({ descriptor, buffer }) => {
      const levels = DatCodec.decodeBuffer(buffer, descriptor.prefix, descriptor.ruleset ?? DEFAULT_RULESET);
      applyRulesProfile(levels, descriptor.rulesProfile);
      return levels;
    });

    const spy = vi.spyOn(DatCodec, 'decodeBuffer');
    const packs = (ConfigRegistry as unknown as Registry).decodeUltimatePacks(fetched);
    expect(packs).toHaveLength(EXPECTED_PACK_COUNT);
    for (const pack of packs) {
      const index = fetched.findIndex((f) => f.descriptor.id === pack.id);
      expect(pack.levels.length, pack.id).toBe(eager[index].length);
      expect(isLazyLevelsDecoded(pack.levels), pack.id).toBe(false);
    }
    expect(spy).not.toHaveBeenCalled();

    for (const pack of packs) {
      const index = fetched.findIndex((f) => f.descriptor.id === pack.id);
      expect([...pack.levels]).toEqual(eager[index]);
      expect(isLazyLevelsDecoded(pack.levels), pack.id).toBe(true);
    }
    expect(spy).toHaveBeenCalledTimes(EXPECTED_PACK_COUNT);
  });

  it('answers getTakenLevelIds without decoding a bundled pack', () => {
    const fetched = bundledFetched();
    const registry = ConfigRegistry as unknown as Registry & { ultimatePacks: { id: string; levels: CompiledLevel[] }[] };
    const spy = vi.spyOn(DatCodec, 'decodeBuffer');
    const previous = registry.ultimatePacks;
    try {
      registry.ultimatePacks = registry.decodeUltimatePacks(fetched) as typeof registry.ultimatePacks;
      const taken = ConfigRegistry.getTakenLevelIds();
      for (const { descriptor, buffer } of fetched) {
        const ids = DatCodec.indexBuffer(buffer, descriptor.prefix);
        expect(ids.every((id) => taken.has(id)), descriptor.id).toBe(true);
      }
      expect(spy).not.toHaveBeenCalled();
    } finally {
      registry.ultimatePacks = previous;
    }
  });

  it('decodes every bundled pack in full', () => {
    for (const { descriptor, buffer } of bundledFetched()) {
      const ruleset = descriptor.ruleset ?? DEFAULT_RULESET;
      expect(DatCodec.decodeBuffer(buffer, descriptor.prefix, ruleset).length, descriptor.id).toBe(
        DatCodec.indexBuffer(buffer, descriptor.prefix).length
      );
    }
  });
});

describe('loadAll with lazy bundled packs', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Serves the shipped configs and .DAT packs from disk; localStorage is seeded with `stored`. */
  function stubFetch(stored: Record<string, string>): void {
    const store = new Map(Object.entries(stored));
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key)
    });
    vi.stubGlobal('fetch', async (url: string) => {
      const file = url.split('/').pop() ?? '';
      if (file.toUpperCase().endsWith(DAT_EXTENSION)) {
        const bytes = readFileSync(resolve(PUBLIC_DIR, 'packs', file));
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        return { ok: true, status: 200, arrayBuffer: async () => buffer };
      }
      const path = resolve(PUBLIC_DIR, 'configs', file);
      return { ok: true, status: 200, json: async () => JSON.parse(readFileSync(path, 'utf-8')) };
    });
  }

  it('never decodes a .DAT pack while loading when the saved pack is not one', async () => {
    loadTestConfigs();
    const activeKey = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.activePackKey);
    stubFetch({ [activeKey]: BUILTIN_PACK_IDS.CAMPAIGN });
    const spy = vi.spyOn(DatCodec, 'decodeBuffer');
    await ConfigRegistry.loadAll();
    expect(ConfigRegistry.getActivePackId()).toBe(BUILTIN_PACK_IDS.CAMPAIGN);
    ConfigRegistry.getTakenLevelIds();
    const lengths = new Map(ConfigRegistry.getAllPacks().map((p) => [p.id, p.levels.length]));
    expect(lengths.get(TW_INTRO_PACK_ID)).toBe(TW_INTRO_LEVEL_COUNT);
    expect(lengths.get(CCLP1_PACK_ID)).toBe(CCLP1_LEVEL_COUNT);
    expect(spy).not.toHaveBeenCalled();
  });
});

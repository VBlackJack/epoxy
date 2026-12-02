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

/**
 * Imported levels carry a seed hashed from their content, so the same file plays the same on every import, whatever id
 * the import scopes it to; a level without a seed still seeds from its id.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { EngineSelector } from '../core/EngineSelector';
import { GameEngine } from '../core/GameEngine';
import { defaultLevelSeed, isLevelSeed, LEVEL_SEED_MAX } from '../core/levelSeed';
import { SeededRandom } from '../core/Random';
import type { CompiledLevel, Direction, LevelPack } from '../core/types';
import { actorTile, c2mFileBytes, makeMap, player, put } from '../formats/cc2TestMaps';
import { DatCodec } from '../formats/DatCodec';
import { decodeDiggyJson } from '../formats/DiggyCodec';
import { encodeShareLink, readSharedPack } from '../packs/shareLink';
import { LevelPackStorage } from '../storage/LevelPackStorage';
import { FakeIndexedDb } from '../test/FakeIndexedDb';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { makeLevel } from '../test/packFixtures';
import { importCc2Selection } from '../ui/cc2Import';
import { ConfigRegistry } from './ConfigRegistry';
import { isCompiledLevelShape, sanitizeStoredLevels } from './ConfigValidation';

const BLOB_CODE = 0x36;
const MAX_BYTES = 1 << 20;
const TRACE_TICKS = 120;
const DAT_PREFIX = 'seedtest';
const DAT_BLOB = { x: 7, y: 3 };
const DAT_EXIT = { x: 12, y: 2 };
const WALK_DIRECTION: Direction = 'E';
const MAX_WAIT_TICKS = 80;
const MAX_WALK_TICKS = 400;
const SHARE_BASE = 'https://example.test/epoxy/';
const FIXED_NOW = (): number => 7000;

const fake = new FakeIndexedDb();

beforeEach(() => {
  loadTestConfigs();
  fake.records.clear();
  vi.stubGlobal('indexedDB', fake);
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await LevelPackStorage.closeConnection();
});

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer as ArrayBuffer;
}

/** The bytes of a DAT pack holding one room with a blob next to the way to the exit. */
function datBytes(): Uint8Array {
  const { mapWidth, mapHeight } = ConfigRegistry.getGame().grid;
  const terrain: string[][] = Array.from({ length: mapHeight }, (_, y) =>
    Array.from({ length: mapWidth }, (_, x) =>
      x === 0 || y === 0 || x === mapWidth - 1 || y === mapHeight - 1 ? 'wall' : 'floor'
    )
  );
  terrain[DAT_EXIT.y][DAT_EXIT.x] = 'exit';
  const level: CompiledLevel = {
    id: `${DAT_PREFIX}_1`,
    number: 1,
    password: 'ABCD',
    timeLimitSeconds: 300,
    chipsRequired: 0,
    playerStart: { x: 2, y: 2, dir: 'E' },
    terrain,
    items: terrain.map((row) => row.map(() => null)),
    entities: [{ x: DAT_BLOB.x, y: DAT_BLOB.y, type: 'blob', dir: 'N' }],
    trapLinks: [],
    cloneLinks: []
  };
  return DatCodec.encodeLevels([level]);
}

function decodeDat(): CompiledLevel[] {
  return DatCodec.decodeBuffer(toBuffer(datBytes()), DAT_PREFIX, 'lynx');
}

async function decodeC2m(): Promise<CompiledLevel[]> {
  const map = makeMap(11, 11, [player(1, 1), put(5, 5, actorTile(BLOB_CODE, 0))]);
  const bytes = c2mFileBytes(map, 'Seed room');
  const file = { name: 'seed.c2m', size: bytes.length, webkitRelativePath: '', arrayBuffer: async () => toBuffer(bytes) };
  return (await importCc2Selection([file], MAX_BYTES, String)).levels;
}

const DIGGY_PAYLOAD = {
  floor: [
    {
      def_id: 1,
      floor_id: 101,
      name: 'Seed Mine',
      rows: 7,
      columns: 9,
      bg_id: 5,
      backgrounds: {
        background: {
          id: 118,
          tiles:
            '1,1;1,2;1,3;1,4;1,5;1,6;1,7;2,1;2,2;2,3;2,4;2,5;2,6;2,7;3,1;3,2;3,3;3,4;3,5;3,6;3,7;' +
            '4,1;4,2;4,3;4,4;4,5;4,6;4,7;5,1;5,2;5,3;5,4;5,5;5,6;5,7'
        }
      },
      blocked: '1_4;2_4;4_4;5_4',
      loot_areas: {
        loot_area: [
          { area_id: 1, type: 'token', min: 1, max: 1, tiles: '2,6;4,6' },
          { area_id: 3, type: 'system', min: 9999, max: 9999, tiles: '0,0' }
        ]
      }
    }
  ]
};

function decodeDiggy(): CompiledLevel[] {
  return decodeDiggyJson(DIGGY_PAYLOAD, 'seedmine').levels;
}

/** Imports the same levels as a pack twice, the way two imports do; each import scopes its own ids. */
async function importTwice(levels: readonly CompiledLevel[]): Promise<[CompiledLevel, CompiledLevel]> {
  const first = await ConfigRegistry.registerImportedPack('Seed pack', levels.map((l) => ({ ...l })));
  const second = await ConfigRegistry.registerImportedPack('Seed pack', levels.map((l) => ({ ...l })));
  return [first.pack.levels[0], second.pack.levels[0]];
}

/** What a play of the level looks like from outside: every entity cell for a stretch of ticks. */
function traceOf(level: CompiledLevel): string {
  const engine = new EngineSelector().forLevel(level);
  engine.loadLevel(level);
  const frames: string[] = [];
  for (let i = 0; i < TRACE_TICKS; i++) {
    engine.tick();
    frames.push(engine.getEntities().map((e) => `${e.type}@${e.x},${e.y}`).join(' '));
  }
  return frames.join('|');
}

function rngStateOf(level: CompiledLevel): number {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return (engine as unknown as { w: { rng: SeededRandom } }).w.rng.getState();
}

/** True when waiting `wait` ticks and then pressing east on every tick wins the level. */
function winsAfterWaiting(level: CompiledLevel, wait: number): boolean {
  const engine = new EngineSelector().forLevel(level);
  engine.loadLevel(level);
  for (let i = 0; i < wait; i++) engine.tick();
  for (let i = 0; i < MAX_WALK_TICKS && engine.getPlayer().alive && !engine.isLevelCompleted(); i++) {
    engine.attemptPlayerMove(WALK_DIRECTION);
    engine.tick();
  }
  return engine.isLevelCompleted();
}

describe('the seed of an imported level', () => {
  it.each([
    ['DAT', async () => decodeDat()],
    ['CC2', decodeC2m],
    ['Diggy', async () => decodeDiggy()]
  ])('is equal for the same %s bytes imported twice, under different ids', async (_name, decode) => {
    const [first, second] = await importTwice(await decode());
    expect(first.id).not.toBe(second.id);
    expect(isLevelSeed(first.seed)).toBe(true);
    expect(first.seed).toBe(second.seed);
  });

  it('gives the engine the same random state after each import of the same file', async () => {
    const [first, second] = await importTwice(await decodeC2m());
    expect(first.id).not.toBe(second.id);
    expect(rngStateOf(first)).toBe(rngStateOf(second));
    // Without the seed the two ids would seed differently.
    const { seed: _a, ...bareFirst } = first;
    const { seed: _b, ...bareSecond } = second;
    expect(rngStateOf(bareFirst as CompiledLevel)).not.toBe(rngStateOf(bareSecond as CompiledLevel));
  });

  it('moves the monsters of a DAT level the same way after each import', async () => {
    const [first, second] = await importTwice(decodeDat());
    expect(first.id).not.toBe(second.id);
    const trace = traceOf(first);
    expect(new Set(trace.split('|')).size).toBeGreaterThan(1);
    expect(traceOf(second)).toBe(trace);
  });

  it('keeps a stored solution with a random monster winning after a second import', async () => {
    const [first, second] = await importTwice(decodeDat());
    const wins = Array.from({ length: MAX_WAIT_TICKS }, (_, wait) => wait).filter((wait) => winsAfterWaiting(first, wait));
    expect(wins.length).toBeGreaterThan(0);
    for (let wait = 0; wait < MAX_WAIT_TICKS; wait++) {
      expect(winsAfterWaiting(second, wait)).toBe(winsAfterWaiting(first, wait));
    }
  });

  it('survives the pack JSON round trip, the share link round trip and the storage sanitize', async () => {
    const { pack } = await ConfigRegistry.registerImportedPack('Round trip', decodeDat());
    const seed = pack.levels[0].seed;
    expect(isLevelSeed(seed)).toBe(true);
    const bounds = ConfigRegistry.getLevelSizeBounds();

    const text = ConfigRegistry.exportPackJson(pack.id, 'Round trip') as string;
    expect(sanitizeStoredLevels(JSON.parse(text).levels, bounds, ConfigRegistry.getLevelTextLimits())[0].seed).toBe(seed);
    const reimported = await ConfigRegistry.importPackJson(text);
    expect(reimported.ok && reimported.pack.levels[0].seed).toBe(seed);

    const compact = ConfigRegistry.exportPackJson(pack.id, 'Round trip', true) as string;
    const link = await encodeShareLink(compact, SHARE_BASE, Number.MAX_SAFE_INTEGER);
    expect(link.ok).toBe(true);
    if (!link.ok) return;
    const shared = await readSharedPack(new URL(link.url).hash, {
      bounds,
      takenLevelIds: new Set(),
      metadataLimits: ConfigRegistry.getPackMetadataLimits(),
      textLimits: ConfigRegistry.getLevelTextLimits(),
      share: ConfigRegistry.getGame().share,
      now: FIXED_NOW
    });
    expect(shared.ok && shared.pack.levels[0].seed).toBe(seed);

    const stored = fake.records.get(pack.id) as LevelPack;
    expect(stored.levels[0].seed).toBe(seed);
    expect(sanitizeStoredLevels(stored.levels, bounds)[0].seed).toBe(seed);
  });

  it('drops a seed that is not an unsigned 32-bit integer and accepts a level without one', () => {
    const bounds = ConfigRegistry.getLevelSizeBounds();
    const base = makeLevel('plain');
    for (const strict of [false, true]) expect(isCompiledLevelShape(base, bounds, strict)).toBe(true);
    for (const bad of [-1, 1.5, Number.NaN, LEVEL_SEED_MAX + 1, '7', null]) {
      const kept = sanitizeStoredLevels([{ ...base, seed: bad }], bounds);
      expect(kept).toHaveLength(1);
      expect('seed' in kept[0]).toBe(false);
    }
    expect(sanitizeStoredLevels([{ ...base, seed: 42 }], bounds)[0].seed).toBe(42);
    expect(sanitizeStoredLevels([base], bounds)[0].seed).toBeUndefined();
  });

  it('leaves a level without a seed on the generator of its id', () => {
    const level = makeLevel('no_seed_level');
    expect(level.seed).toBeUndefined();
    const fromId = SeededRandom.seedFromString('no_seed_level');
    expect(defaultLevelSeed(level)).toBe(fromId);
    expect(rngStateOf(level)).toBe(new SeededRandom(fromId).getState());
    expect(rngStateOf({ ...level, seed: 1234 })).toBe(new SeededRandom(1234).getState());
  });
});

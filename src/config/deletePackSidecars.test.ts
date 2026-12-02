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
 * A pack whose deletion was not stored comes back at the next start, so its CC2 source sidecar and its stored .tws file
 * must stay; a deletion that was stored releases both.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { c2mFileBytes, makeMap, player, put } from '../formats/cc2TestMaps';
import { serializePack } from '../packs/packJson';
import { Cc2SourceStorage } from '../storage/Cc2SourceStorage';
import { bytesToBase64 } from '../storage/cc2Sources';
import { LevelPackStorage } from '../storage/LevelPackStorage';
import { TwsStorage } from '../storage/TwsStorage';
import { FakeIndexedDb } from '../test/FakeIndexedDb';
import { FakeKeyedIndexedDb } from '../test/FakeKeyedIndexedDb';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { twsFileBytes, twsSolutionRecord } from '../test/twsTestBytes';
import { importCc2Selection } from '../ui/cc2Import';
import { CC2_SOURCE_DB_NAME, TWS_DB_NAME } from './constants';
import { ConfigRegistry } from './ConfigRegistry';

const PURPLE_WALL = 0x73;
const MAX_BYTES = 1 << 20;

/** Routes each database to its own fake. */
class RoutingIndexedDb {
  public readonly sources = new FakeKeyedIndexedDb();
  public readonly tws = new FakeKeyedIndexedDb();
  public readonly packs = new FakeIndexedDb();
  public open(name: string) {
    if (name === CC2_SOURCE_DB_NAME) return this.sources.open();
    if (name === TWS_DB_NAME) return this.tws.open();
    return this.packs.open();
  }
}

const fake = new RoutingIndexedDb();
const bytes = c2mFileBytes(makeMap(4, 3, [player(1, 1), put(2, 1, { code: PURPLE_WALL })]), 'Lost');

/** Imports a pack that names a CC2 source, and stores a .tws file for it. */
async function importedPackWithSidecars(): Promise<{ packId: string; hash: string }> {
  const file = { name: 'a.c2m', size: bytes.length, arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer };
  const result = await importCc2Selection([file], MAX_BYTES, String);
  const hash = result.levels[0].cc2?.sha256 as string;
  const text = serializePack('Sidecars', result.levels, {}, false, { [hash]: bytesToBase64(bytes) });
  const imported = await ConfigRegistry.importPackJson(text);
  if (!imported.ok) throw new Error('import failed');
  const tws = twsFileBytes(1, [twsSolutionRecord({ number: 1, moves: [] })]);
  const stored = await TwsStorage.put({
    packId: imported.pack.id,
    fileName: 'mine.tws',
    bytes: tws.buffer.slice(tws.byteOffset, tws.byteOffset + tws.byteLength) as ArrayBuffer,
    loadedAt: 1
  });
  expect(stored).toBe(true);
  return { packId: imported.pack.id, hash };
}

beforeAll(() => {
  (globalThis as { indexedDB?: unknown }).indexedDB = fake;
});

afterAll(() => {
  delete (globalThis as { indexedDB?: unknown }).indexedDB;
});

beforeEach(async () => {
  loadTestConfigs();
  fake.sources.records.clear();
  fake.tws.records.clear();
  fake.packs.records.clear();
  fake.packs.abortWrites = false;
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined
  });
  await LevelPackStorage.closeConnection();
});

describe('deleting a pack with sidecars', () => {
  it('keeps the CC2 sources and the .tws file when the deletion was not stored', async () => {
    const { packId, hash } = await importedPackWithSidecars();
    fake.packs.abortWrites = true;
    const result = await ConfigRegistry.deletePack(packId);
    expect(result).toEqual({ ok: true, persisted: false });
    expect(await Cc2SourceStorage.getMany([hash])).toHaveLength(1);
    expect(await TwsStorage.get(packId)).not.toBeNull();
  });

  it('releases the CC2 sources and the .tws file when the deletion was stored', async () => {
    const { packId, hash } = await importedPackWithSidecars();
    const result = await ConfigRegistry.deletePack(packId);
    expect(result).toEqual({ ok: true, persisted: true });
    expect(await Cc2SourceStorage.getMany([hash])).toEqual([]);
    expect(await TwsStorage.get(packId)).toBeNull();
  });
});

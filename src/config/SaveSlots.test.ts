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

/** Every pack but the campaign keeps its resume point in a slot of its own. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serializePack } from '../packs/packJson';
import { pickSavedRaw } from '../storage/persistedState';
import { LevelPackStorage } from '../storage/LevelPackStorage';
import { FakeIndexedDb } from '../test/FakeIndexedDb';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { makeLevel } from '../test/packFixtures';
import { BUILTIN_PACK_IDS, SAVE_SLOT_PACK_SEPARATOR } from './constants';
import { ConfigRegistry } from './ConfigRegistry';
import { RETIRED_PILOT_PACK_ID } from '../test/pilotCorpus';

const IMPORTED_PACK_ID = 'pack_sample_1700000000000';
const fake = new FakeIndexedDb();
let store: Map<string, string>;

beforeEach(() => {
  loadTestConfigs();
  fake.records.clear();
  store = new Map();
  vi.stubGlobal('indexedDB', fake);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key)
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await LevelPackStorage.closeConnection();
});

function baseKey(): string {
  return ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.saveSlotKey);
}

describe('getSaveSlotKey', () => {
  it('keeps the base key for the campaign', () => {
    expect(ConfigRegistry.getSaveSlotKey(BUILTIN_PACK_IDS.CAMPAIGN)).toBe(baseKey());
  });

  it('gives custom, imported and procedural packs slots that differ from the campaign and from each other', () => {
    const keys = [
      BUILTIN_PACK_IDS.CAMPAIGN,
      BUILTIN_PACK_IDS.CUSTOM,
      BUILTIN_PACK_IDS.PROCEDURAL,
      IMPORTED_PACK_ID
    ].map((id) => ConfigRegistry.getSaveSlotKey(id));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('keeps the existing keys of the isolated packs', () => {
    for (const id of [
      RETIRED_PILOT_PACK_ID,
      BUILTIN_PACK_IDS.EXCAVATION,
      BUILTIN_PACK_IDS.CITADEL,
      BUILTIN_PACK_IDS.TUTORIAL,
      BUILTIN_PACK_IDS.IDEAS,
      BUILTIN_PACK_IDS.DUNGEON,
      BUILTIN_PACK_IDS.ICEFIELD,
      BUILTIN_PACK_IDS.OBSERVATORY,
      BUILTIN_PACK_IDS.WORKS,
      BUILTIN_PACK_IDS.VOLCANO,
      BUILTIN_PACK_IDS.MARSH,
      BUILTIN_PACK_IDS.STATION,
      BUILTIN_PACK_IDS.POWER,
      BUILTIN_PACK_IDS.LABORATORY,
      BUILTIN_PACK_IDS.TREASURE
    ]) {
      expect(ConfigRegistry.getSaveSlotKey(id)).toBe(
        ConfigRegistry.getStorageKey(`${ConfigRegistry.getGame().storage.saveSlotKey}${SAVE_SLOT_PACK_SEPARATOR}${id}`)
      );
    }
  });
});

describe('deleting a pack', () => {
  it('removes its resume point and leaves the campaign one', async () => {
    const text = serializePack('Sample', [makeLevel('sample_1')]);
    const imported = await ConfigRegistry.importPackJson(text);
    if (!imported.ok) throw new Error('import failed');
    const campaignSave = JSON.stringify({ packId: BUILTIN_PACK_IDS.CAMPAIGN, levelIndex: 3 });
    store.set(baseKey(), campaignSave);
    store.set(ConfigRegistry.getSaveSlotKey(imported.pack.id), JSON.stringify({ packId: imported.pack.id, levelIndex: 0 }));
    const result = await ConfigRegistry.deletePack(imported.pack.id);
    expect(result).toEqual({ ok: true, persisted: true });
    expect(store.has(ConfigRegistry.getSaveSlotKey(imported.pack.id))).toBe(false);
    expect(store.get(baseKey())).toBe(campaignSave);
  });
});

describe('pickSavedRaw', () => {
  const own = JSON.stringify({ packId: 'p', levelIndex: 2 });
  const legacy = JSON.stringify({ packId: 'p', levelIndex: 5 });
  const other = JSON.stringify({ packId: 'q', levelIndex: 1 });

  it('prefers the own slot', () => {
    expect(pickSavedRaw(own, legacy, 'p')).toBe(own);
  });

  it('falls back to the shared slot when it names the pack', () => {
    expect(pickSavedRaw(null, legacy, 'p')).toBe(legacy);
  });

  it('ignores a shared slot that names another pack or is corrupt', () => {
    expect(pickSavedRaw(null, other, 'p')).toBeNull();
    expect(pickSavedRaw(null, '{oops', 'p')).toBeNull();
    expect(pickSavedRaw(null, null, 'p')).toBeNull();
  });
});

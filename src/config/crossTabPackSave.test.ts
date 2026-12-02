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
 * A level save is a read-transform-write on the stored pack, so a level another tab added since this tab loaded
 * survives. The other tab is simulated by writing the stored record directly between load and save.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LevelPack } from '../core/types';
import { LevelPackStorage } from '../storage/LevelPackStorage';
import { FakeIndexedDb } from '../test/FakeIndexedDb';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { makeLevel, makeUserPack } from '../test/packFixtures';
import { ConfigRegistry } from './ConfigRegistry';

const fake = new FakeIndexedDb();
const PACK_ID = 'user_cross_tab';

const storedIds = () => (fake.records.get(PACK_ID) as LevelPack | undefined)?.levels.map((l) => l.id);
const memoryIds = () => ConfigRegistry.getAllPacks().find((p) => p.id === PACK_ID)?.levels.map((l) => l.id);

/** Another tab saved a pack holding these levels. */
function otherTabWrites(ids: string[]): void {
  fake.records.set(PACK_ID, { ...makeUserPack(PACK_ID, ids), levels: ids.map((id) => makeLevel(id)) });
}

beforeEach(async () => {
  loadTestConfigs();
  fake.records.clear();
  fake.abortWrites = false;
  fake.abortReads = false;
  vi.stubGlobal('indexedDB', fake);
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined
  });
  otherTabWrites(['l1']);
  await ConfigRegistry.loadStoredPacks();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await LevelPackStorage.closeConnection();
});

describe('level saves across tabs', () => {
  it('keeps a level the other tab added when this tab saves an edit', async () => {
    otherTabWrites(['l1', 'l2']);
    const result = await ConfigRegistry.saveLevelToPack(PACK_ID, { ...makeLevel('l1'), customTitle: 'Edited' });

    expect(result.persisted).toBe(true);
    expect(storedIds()).toEqual(['l1', 'l2']);
    expect(memoryIds()).toEqual(['l1', 'l2']);
    expect((fake.records.get(PACK_ID) as LevelPack).levels[0].customTitle).toBe('Edited');
    expect(result.index).toBe(0);
  });

  it('keeps a level the other tab added when this tab removes one', async () => {
    otherTabWrites(['l1', 'l2', 'l3']);
    const result = await ConfigRegistry.removeLevelFromPack(PACK_ID, 'l1');

    expect(result.persisted).toBe(true);
    expect(storedIds()).toEqual(['l2', 'l3']);
    expect(memoryIds()).toEqual(['l2', 'l3']);
  });

  it('keeps a level the other tab added when this tab duplicates one', async () => {
    otherTabWrites(['l1', 'l2']);
    const result = await ConfigRegistry.duplicateLevelInPack(PACK_ID, 'l1');

    expect(result.ok).toBe(true);
    expect(storedIds()).toHaveLength(3);
    expect(storedIds()).toContain('l2');
    expect(storedIds()?.[1]).toBe(result.ok ? result.level?.id : undefined);
  });

  it('does not bring back a pack deleted while a merged save is queued', async () => {
    const saving = ConfigRegistry.saveLevelToPack(PACK_ID, makeLevel('l7'));
    const deleting = ConfigRegistry.deletePack(PACK_ID);
    await Promise.all([saving, deleting]);

    expect(memoryIds()).toBeUndefined();
    expect(fake.records.has(PACK_ID)).toBe(false);
  });

  it('does not insert a copy twice when the pack holding it was already written', async () => {
    const duplicating = ConfigRegistry.duplicateLevelInPack(PACK_ID, 'l1');
    const memoryPack = ConfigRegistry.getAllPacks().find((p) => p.id === PACK_ID) as LevelPack;
    await LevelPackStorage.savePack(memoryPack);
    await duplicating;
    expect(new Set(storedIds()).size).toBe(storedIds()?.length);
    expect(storedIds()).toHaveLength(2);
  });

  it('applies the load-time id dedupe to the stored pack before merging', async () => {
    const builtInId = ConfigRegistry.getAllPacks().find((p) => p.builtIn === true)?.levels[0].id ?? '';
    otherTabWrites(['l1', builtInId]);
    await ConfigRegistry.saveLevelToPack(PACK_ID, makeLevel('l1'));
    expect(storedIds()).not.toContain(builtInId);
    expect(storedIds()).toHaveLength(2);
  });

  it('falls back to writing the pack from memory when the transaction cannot commit', async () => {
    fake.abortWrites = true;
    const result = await ConfigRegistry.saveLevelToPack(PACK_ID, makeLevel('l9'));
    expect(result.persisted).toBe(false);
    expect(memoryIds()).toEqual(['l1', 'l9']);
  });
});

describe('table lookups with prototype member names', () => {
  it('resolves an inherited id to the fallback, not to Object.prototype', () => {
    expect(ConfigRegistry.getTile('constructor')).toBe(ConfigRegistry.getTile('floor'));
    expect(ConfigRegistry.getTile('toString')).toBe(ConfigRegistry.getTile('floor'));
    expect(ConfigRegistry.getEntityDef('constructor')).toBeUndefined();
    expect(ConfigRegistry.getEntityDef('__proto__')).toBeUndefined();
  });
});

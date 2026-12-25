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

/** A converted CC3D level stays converted under every new id and through a pack file. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { CONVERTED_ID_SUFFIX, isConvertedCc3dLevel } from '../core/cc3d/cc3dConstants';
import { cc3dLevel } from '../core/cc3d/cc3dTestMaps';
import type { CompiledLevel, LevelPack } from '../core/types';
import { SaveFlow, type SaveFlowHost } from '../editor/editorSaveFlow';
import { LevelPackStorage } from '../storage/LevelPackStorage';
import { replaySignature } from '../storage/replaySignature';
import { FakeIndexedDb } from '../test/FakeIndexedDb';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { makeLevel } from '../test/packFixtures';
import { CUSTOM_LEVEL_ID_PREFIX } from '../ui/uiConstants';
import { askSaveInto } from '../ui/saveIntoDialog';
import { migrateCc3dPack } from './cc3dMigration';
import { generateLevelId } from './userPacks';

vi.mock('../ui/saveIntoDialog', () => ({ askSaveInto: vi.fn() }));

const ROWS = ['#####', '#@..#', '#####'];
const OLD_ID = 'cc3d_old';
const PLAIN_ID = new RegExp(`^${CUSTOM_LEVEL_ID_PREFIX}\\d+$`);
const fake = new FakeIndexedDb();

beforeEach(() => {
  loadTestConfigs();
  fake.records.clear();
  const store = new Map<string, string>();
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

/** A level migrated from CC3D: it keeps its old id, so only `cc3dSource` marks it as converted. */
function migratedLevel(): CompiledLevel {
  const source = cc3dLevel(ROWS, { id: OLD_ID });
  const pack: LevelPack = { id: 'p', name: 'p', builtIn: false, userCreated: true, levels: [source] };
  return migrateCc3dPack(pack).pack.levels[0];
}

const packOf = (id: string): LevelPack => ConfigRegistry.getAllPacks().find((p) => p.id === id) as LevelPack;

function expectConverted(level: CompiledLevel): void {
  expect(isConvertedCc3dLevel(level)).toBe(true);
  expect(replaySignature(level).startsWith('epoxy-3d:')).toBe(true);
}

async function packWith(...levels: CompiledLevel[]): Promise<string> {
  return (await ConfigRegistry.registerImportedPack('Set', levels, { scopeIds: false })).pack.id;
}

describe('ids of converted levels', () => {
  it('skips a taken suffixed id, testing the whole id', () => {
    const taken = new Set([`${CUSTOM_LEVEL_ID_PREFIX}50${CONVERTED_ID_SUFFIX}`]);
    expect(generateLevelId(taken, () => 50, CONVERTED_ID_SUFFIX)).toBe(`${CUSTOM_LEVEL_ID_PREFIX}51${CONVERTED_ID_SUFFIX}`);
  });

  it('gives a suffixed id to a converted level only', () => {
    expect(ConfigRegistry.newLevelId(migratedLevel()).endsWith(CONVERTED_ID_SUFFIX)).toBe(true);
    expect(ConfigRegistry.newLevelId(makeLevel('plain'))).toMatch(PLAIN_ID);
    expect(ConfigRegistry.newLevelId()).toMatch(PLAIN_ID);
  });

  it('keeps a duplicated level converted, and a plain one plain', async () => {
    const packId = await packWith(makeLevel(`a${CONVERTED_ID_SUFFIX}`), makeLevel('plain'));
    const copy = (await ConfigRegistry.duplicateLevelInPack(packId, `a${CONVERTED_ID_SUFFIX}`)).level as CompiledLevel;
    expectConverted(copy);
    expect((await ConfigRegistry.duplicateLevelInPack(packId, 'plain')).level?.id).toMatch(PLAIN_ID);
    expect((await ConfigRegistry.duplicateLevelInPack(packId, 'gone')).ok).toBe(false);
  });

  it('keeps a level copied to another pack converted', async () => {
    const packId = await packWith(makeLevel(`a${CONVERTED_ID_SUFFIX}`));
    const destination = ((await ConfigRegistry.createUserPack('Mine')).pack as LevelPack).id;
    const result = await ConfigRegistry.copyLevelToPack(packId, `a${CONVERTED_ID_SUFFIX}`, destination);
    expectConverted(result.level as CompiledLevel);
    expect((await ConfigRegistry.copyLevelToPack(packId, 'gone', destination)).ok).toBe(false);
  });

  it('keeps a migrated level converted through the file, on every import, without touching the stored id', async () => {
    const packId = await packWith(migratedLevel());
    for (const compact of [false, true]) {
      const text = ConfigRegistry.exportPackJson(packId, 'Set', compact) as string;
      expect(text).not.toContain('cc3dSource');
      expect(JSON.parse(text).levels[0].id).toBe(`${OLD_ID}${CONVERTED_ID_SUFFIX}`);
    }
    expect(packOf(packId).levels[0].id).toBe(OLD_ID);

    const text = ConfigRegistry.exportPackJson(packId) as string;
    const first = await ConfigRegistry.importPackJson(text);
    const second = await ConfigRegistry.importPackJson(text);
    if (!first.ok || !second.ok) throw new Error('import failed');
    expectConverted(first.pack.levels[0]);
    expectConverted(second.pack.levels[0]);
    expect(second.pack.levels[0].id).not.toBe(first.pack.levels[0].id);
  });

  it('exports an id that already says converted, and a plain id, as they are', async () => {
    const suffixed = `a${CONVERTED_ID_SUFFIX}`;
    const packId = await packWith({ ...migratedLevel(), id: suffixed }, makeLevel('plain'));
    const levels = JSON.parse(ConfigRegistry.exportPackJson(packId) as string).levels as CompiledLevel[];
    expect(levels.map((l) => l.id)).toEqual([suffixed, 'plain']);
  });

  it.each([
    ['converted', `a${CONVERTED_ID_SUFFIX}`],
    ['plain', 'a']
  ])('saves a %s draft as a new level of the editor with the matching id', async (kind, sourceId) => {
    const created = await ConfigRegistry.createUserPack('Mine');
    const packId = (created.pack as LevelPack).id;
    vi.mocked(askSaveInto).mockResolvedValue({ kind: 'existing', packId } as never);
    const host: SaveFlowHost = {
      isCc3d: () => false,
      exportCompiledLevel: () => makeLevel(sourceId),
      formatIssues: () => '',
      setStatusText: vi.fn(),
      loadGeneration: () => 0,
      source: () => ({ packId: null, levelId: null }),
      password: () => '',
      originalLevel: () => null,
      loadedTexts: () => null,
      packLabel: (pack) => pack.name,
      rebindAfterSave: vi.fn(),
      editRevision: () => 0,
      refreshContext: vi.fn(),
      onLevelSaved: vi.fn()
    };
    await new SaveFlow(host).run(true);
    const saved = packOf(packId).levels[0];
    expect(saved.id).not.toBe(sourceId);
    if (kind === 'converted') expectConverted(saved);
    else expect(saved.id).toMatch(PLAIN_ID);
  });
});

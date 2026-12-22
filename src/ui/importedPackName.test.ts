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

/** The name of an imported pack is held to the pack name limit and is never empty; stored packs are left as they are. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { PACK_NAME_MAX_LENGTH } from '../config/constants';
import type { LevelPack } from '../core/types';
import { c2mFileBytes, makeMap, player } from '../formats/cc2TestMaps';
import { DatCodec } from '../formats/DatCodec';
import { normalizePackName } from '../packs/userPacks';
import { LevelPackStorage } from '../storage/LevelPackStorage';
import { buildTestLevel } from '../test/buildTestLevel';
import { FakeIndexedDb } from '../test/FakeIndexedDb';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { makeLevel, makeUserPack } from '../test/packFixtures';
import { i18n, t } from '../i18n/I18nManager';
import { handleImportedFiles, importedPackName, type PackImportHost } from './packImport';
import { PackFlows } from './packFlows';

const LONG_NAME = `  ${'Long Name '.repeat(10)}  `;
/** One high surrogate at the last place kept: the cut must not leave it alone. */
const SPLIT_NAME = `${'a'.repeat(PACK_NAME_MAX_LENGTH - 1)}\u{1F600}b`;
const OLD_PACK_NAME = 'Old '.repeat(30);
const OLD_PACK_ID = `pack_${'old_'.repeat(30)}1700000000000`;

const fake = new FakeIndexedDb();

beforeEach(() => {
  loadTestConfigs();
  i18n.setLocale('en');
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

vi.mock('./choiceDialog', () => ({ choiceDialog: vi.fn(() => Promise.resolve(null)) }));

describe('the name of an imported pack', () => {
  it('is trimmed and cut in the name and the id of the registered pack', async () => {
    const { pack } = await ConfigRegistry.registerImportedPack(LONG_NAME, [makeLevel('a')]);
    const expected = normalizePackName(LONG_NAME);
    expect(pack.name).toBe(expected);
    expect(pack.name.length).toBeLessThanOrEqual(PACK_NAME_MAX_LENGTH);
    expect(pack.id.startsWith(`pack_${expected.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_`)).toBe(true);
  });

  it('is never cut inside a character', () => {
    expect(normalizePackName(SPLIT_NAME)).toBe('a'.repeat(PACK_NAME_MAX_LENGTH - 1));
  });

  it('falls back to a translated name when nothing is left', async () => {
    const host = {
      showStatus: vi.fn<(message: string) => void>(),
      finishPackImport: vi.fn<PackImportHost['finishPackImport']>(() => Promise.resolve()),
      tryImportPackFile: vi.fn<PackImportHost['tryImportPackFile']>(() => Promise.resolve(false))
    } satisfies PackImportHost;
    const bytes = DatCodec.encodeLevels([{ ...buildTestLevel(['#####', '#@..#', '#####']), number: 1 }]);
    await handleImportedFiles(host, [new File([bytes.slice().buffer as ArrayBuffer], '.dat')]);
    expect(host.finishPackImport.mock.calls[0][0]).toBe(t('app.packs.cc3d_default_name.label'));
    expect(importedPackName('   ')).toBe(t('app.packs.cc3d_default_name.label'));
  });

  it('is the folder name when the title of a CC2 script is blank', async () => {
    const host = {
      showStatus: vi.fn<(message: string) => void>(),
      finishPackImport: vi.fn<PackImportHost['finishPackImport']>(() => Promise.resolve()),
      tryImportPackFile: vi.fn<PackImportHost['tryImportPackFile']>(() => Promise.resolve(false))
    } satisfies PackImportHost;
    const inFolder = (name: string, bytes: Uint8Array): File => {
      const made = new File([bytes.slice().buffer as ArrayBuffer], name);
      Object.defineProperty(made, 'webkitRelativePath', { value: `My Levels/${name}` });
      return made;
    };
    await handleImportedFiles(
      host,
      [
        inFolder('g.c2g', new TextEncoder().encode('game "   "\nmap "one.c2m"\n')),
        inFolder('one.c2m', c2mFileBytes(makeMap(3, 3, [player(1, 1)])))
      ],
      { folder: true }
    );
    expect(host.finishPackImport.mock.calls[0][0]).toBe('My Levels');
  });

  it('is the translated fallback when the editor imports levels as a pack with no name', async () => {
    const announced: string[] = [];
    const flows = new PackFlows({
      announceImportedPack: (pack: LevelPack) => void announced.push(pack.name),
      showStatus: vi.fn(),
      importErrorMessage: () => ''
    } as unknown as ConstructorParameters<typeof PackFlows>[0]);
    await flows.importLevelsAsPack('  ', [makeLevel('a')], 0);
    expect(announced).toEqual([t('app.packs.cc3d_default_name.label')]);
  });

  it('leaves a pack stored before the limit with its name and id, and opens it', async () => {
    const old: LevelPack = { ...makeUserPack(OLD_PACK_ID, ['old_level']), name: OLD_PACK_NAME };
    fake.records.set(OLD_PACK_ID, old);
    await ConfigRegistry.loadStoredPacks();

    ConfigRegistry.setActivePackId(OLD_PACK_ID);
    expect(ConfigRegistry.getActivePackId()).toBe(OLD_PACK_ID);
    expect(ConfigRegistry.getAllPacks().find((p) => p.id === OLD_PACK_ID)?.name).toBe(OLD_PACK_NAME);
    expect(ConfigRegistry.getLevels().map((level) => level.id)).toEqual(['old_level']);
  });
});

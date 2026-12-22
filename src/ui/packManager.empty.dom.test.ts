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

// @vitest-environment happy-dom
// DOM tests opt in with the line above; the default environment stays node (see vitest.config.ts).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LevelPackStorage as LevelPackStorageType } from '../storage/LevelPackStorage';
import { FakeIndexedDb } from '../test/FakeIndexedDb';
import { mountModals, resetWindowListeners, stubLayout, trackWindowListeners } from '../test/domFixture';
import type { PackManager as PackManagerType, PackManagerHost } from './packManager';

const fake = new FakeIndexedDb();
const MODULE_RESET_HOOK_TIMEOUT_MS = 30_000;
let storage: typeof LevelPackStorageType;
let importFile: PackManagerHost['importFile'];
let manager: PackManagerType;

function element(id: string): HTMLElement {
  return document.getElementById(id) as HTMLElement;
}

beforeEach(async () => {
  trackWindowListeners();
  vi.resetModules();
  stubLayout();
  document.body.innerHTML = '';
  mountModals('packs-modal', 'choice-modal', 'confirm-modal', 'save-into-modal');
  fake.records.clear();
  vi.stubGlobal('indexedDB', fake);
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key)
  });
  const { i18n } = await import('../i18n/I18nManager');
  i18n.setLocale('en');
  ({ LevelPackStorage: storage } = await import('../storage/LevelPackStorage'));
  const { loadTestConfigs } = await import('../test/loadTestConfigs');
  loadTestConfigs();
  const { PackManager } = await import('./packManager');
  const host: PackManagerHost = {
    playPack: vi.fn(),
    editLevel: vi.fn(async () => true),
    newLevelInPack: vi.fn(async () => true),
    importFile: vi.fn(),
    deleteImportedPacks: vi.fn(async () => undefined),
    exportCcl: vi.fn(),
    notify: vi.fn(),
    libraryChanged: vi.fn(),
    packDisplayName: (p) => p.name,
    levelTitle: (l) => l.customTitle ?? l.id,
    records: () => ({}),
    medalTier: () => null
  };
  importFile = host.importFile;
  manager = new PackManager(host);
  manager.open();
}, MODULE_RESET_HOOK_TIMEOUT_MS);

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetWindowListeners();
  await storage.closeConnection();
});

/** A player with no pack is offered to import one, not only to create one. */
describe('empty "My packs"', () => {
  it('has an import button beside the create button, which opens the file picker', () => {
    const create = element('packs-first-pack-btn');
    const button = document.getElementById('packs-first-import-btn');
    expect(button?.parentElement).toBe(create.parentElement);
    expect(element('packs-empty-library').classList.contains('hidden')).toBe(false);
    button?.click();
    expect(importFile).toHaveBeenCalledTimes(1);
  });

  it('moves focus to the play button once the import from the empty library filled it', async () => {
    const { ConfigRegistry } = await import('../config/ConfigRegistry');
    element('packs-first-import-btn').focus();
    const { makeLevel } = await import('../test/packFixtures');
    const { pack } = await ConfigRegistry.registerImportedPack('Imported', [makeLevel('a')]);
    manager.refresh(pack.id);
    expect(document.activeElement).toBe(element('packs-play-btn'));
  });

  it('names that action as the import button of the window does', () => {
    expect(element('packs-first-import-btn').dataset.i18n).toBe(element('packs-import-btn').dataset.i18n);
  });
});

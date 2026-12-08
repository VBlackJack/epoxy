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
import type { PackResult } from '../config/ConfigRegistry';
import type { LevelPackStorage as LevelPackStorageType } from '../storage/LevelPackStorage';
import { FakeIndexedDb } from '../test/FakeIndexedDb';
import { mountModals, resetWindowListeners, settleAsync, stubLayout, trackWindowListeners } from '../test/domFixture';
import type { PackManagerHost } from './packManager';

const fake = new FakeIndexedDb();
const MODULE_RESET_HOOK_TIMEOUT_MS = 30_000;
let registry: (typeof import('../config/ConfigRegistry'))['ConfigRegistry'];
let storage: typeof LevelPackStorageType;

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
  ({ ConfigRegistry: registry } = await import('../config/ConfigRegistry'));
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
  new PackManager(host).open();
}, MODULE_RESET_HOOK_TIMEOUT_MS);

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetWindowListeners();
  await storage.closeConnection();
});

describe('Create pack (DOM)', () => {
  it('creates one pack when the form is submitted twice while the first creation is pending', async () => {
    let release: (value: PackResult) => void = () => undefined;
    const pending = new Promise<PackResult>((resolve) => {
      release = resolve;
    });
    const spy = vi.spyOn(registry, 'createUserPack').mockReturnValue(pending);
    (element('packs-new-input') as HTMLInputElement).value = 'Twice';
    const form = element('packs-new-form') as HTMLFormElement;
    form.requestSubmit();
    form.requestSubmit();
    await settleAsync();
    expect(spy).toHaveBeenCalledTimes(1);
    expect((element('packs-new-create-btn') as HTMLButtonElement).disabled).toBe(true);
    release({ ok: false } as PackResult);
    await settleAsync();
    expect((element('packs-new-create-btn') as HTMLButtonElement).disabled).toBe(false);
  });
});

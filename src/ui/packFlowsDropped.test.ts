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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { PACK_JSON_FORMAT, PACK_JSON_VERSION } from '../config/constants';
import { LevelPackStorage } from '../storage/LevelPackStorage';
import { FakeIndexedDb } from '../test/FakeIndexedDb';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { makeLevel } from '../test/packFixtures';
import { PackFlows, PackFlowsHost } from './packFlows';

const SKIPPED_TOAST_KEY = 'app.packs.imported_skipped_toast.label';
const PACK_NAME = 'Dropped';
const DROPPED_BY_FILE = 1;
const PASSED_SKIPPED = 2;

const fake = new FakeIndexedDb();
let store: Map<string, string>;

function fileWith(levels: unknown[]): string {
  return JSON.stringify({ format: PACK_JSON_FORMAT, version: PACK_JSON_VERSION, name: PACK_NAME, levels });
}

function makeHost() {
  const announceImportedPack = vi.fn();
  const host = { announceImportedPack, showStatus: vi.fn(), importErrorMessage: () => 'error' } as unknown as PackFlowsHost;
  return { host, announceImportedPack };
}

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

describe('ConfigRegistry.importPackJson dropped count', () => {
  it('forwards the count of dropped levels', async () => {
    const result = await ConfigRegistry.importPackJson(fileWith([makeLevel('good'), { id: 'bad' }]));
    expect(result.ok && result.dropped).toBe(DROPPED_BY_FILE);
  });

  it('leaves the field out when nothing was dropped', async () => {
    const result = await ConfigRegistry.importPackJson(fileWith([makeLevel('good')]));
    expect(result.ok).toBe(true);
    expect('dropped' in result).toBe(false);
  });
});

describe('PackFlows dropped levels', () => {
  it('tryImportPackFile announces the levels dropped from the file', async () => {
    const { host, announceImportedPack } = makeHost();
    expect(await new PackFlows(host).tryImportPackFile(fileWith([makeLevel('good'), { id: 'bad' }]))).toBe(true);
    expect(announceImportedPack).toHaveBeenCalledWith(
      expect.objectContaining({ name: PACK_NAME }),
      true,
      DROPPED_BY_FILE,
      SKIPPED_TOAST_KEY
    );
  });

  it('tryImportPackFile announces zero when nothing was dropped', async () => {
    const { host, announceImportedPack } = makeHost();
    await new PackFlows(host).tryImportPackFile(fileWith([makeLevel('good')]));
    expect(announceImportedPack).toHaveBeenCalledWith(expect.anything(), true, 0, SKIPPED_TOAST_KEY);
  });

  it('importLevelsAsPack adds the passed skipped count to any drop', async () => {
    const { host, announceImportedPack } = makeHost();
    // A level that fails validation after serialization is dropped by the pack file path.
    const broken = { ...makeLevel('bad'), terrain: [] };
    await new PackFlows(host).importLevelsAsPack(PACK_NAME, [makeLevel('good'), broken], PASSED_SKIPPED);
    const call = announceImportedPack.mock.calls[0];
    expect(call[2]).toBe(PASSED_SKIPPED + DROPPED_BY_FILE);
    expect(call[3]).toBe(SKIPPED_TOAST_KEY);
  });
});

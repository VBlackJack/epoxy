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

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { BUILTIN_PACK_IDS } from '../config/constants';
import { GENERATOR_VERSION, ProceduralGenerator } from '../core/ProceduralGenerator';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { EndlessRunFlow, EndlessRunFlowHost } from './endlessRunFlow';
import { contentKeyOf, SavedEndlessRun } from './endlessSavedRun';

const SEED = 42;
const LEVEL = 2;
const TIMEOUT_MS = 60000;

function memoryStorage(failWrites = false): Storage {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (failWrites) throw new Error('full');
      values.set(key, value);
    },
    removeItem: (key: string) => void values.delete(key)
  } as unknown as Storage;
}

function fakeHost() {
  const calls = { status: [] as string[], started: [] as number[], restored: [] as number[], storageFailures: 0 };
  const host: EndlessRunFlowHost = {
    currentLevelIndex: () => 0,
    showStatus: (message) => void calls.status.push(message),
    noteStorageFailure: () => void calls.storageFailures++,
    openModal: () => undefined,
    closeModal: () => undefined,
    bindBackdropClose: () => undefined,
    refreshPackSelector: () => undefined,
    refreshEditorContext: () => undefined,
    switchMode: () => undefined,
    startLevelByIndex: (index) => void calls.started.push(index),
    captureConfigBundle: () => {
      throw new Error('no worker in this test');
    },
    totalScore: () => 900,
    restoreTotalScore: (total) => void calls.restored.push(total)
  };
  return { host, calls };
}

describe('resuming the endless run', () => {
  let saved: SavedEndlessRun;

  beforeAll(() => {
    loadTestConfigs();
    saved = {
      seed: SEED,
      levelNumber: LEVEL,
      totalScore: 1234,
      generatorVersion: GENERATOR_VERSION,
      contentKey: contentKeyOf(ProceduralGenerator.generateEndlessLevel(LEVEL, SEED).level.id)
    };
  }, TIMEOUT_MS);

  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.CAMPAIGN);
  });

  it('builds the same level of the same seed with the score, and keeps it stored', async () => {
    const { host, calls } = fakeHost();
    const flow = new EndlessRunFlow(host);
    const resuming = flow.resumeSavedRun(saved);
    expect(flow.loadSavedRun()).toEqual(saved);
    await resuming;
    expect(calls.restored).toEqual([saved.totalScore]);
    expect(calls.started).toEqual([0]);
    expect(ConfigRegistry.getLevels()[0].number).toBe(LEVEL);
    expect(contentKeyOf(ConfigRegistry.getLevels()[0].id)).toBe(saved.contentKey);
  }, TIMEOUT_MS);

  it('stores the next level on a win, and forgets the run when told to', async () => {
    const { host } = fakeHost();
    const flow = new EndlessRunFlow(host);
    await flow.resumeSavedRun(saved);
    flow.noteEndlessLevelWon(ConfigRegistry.getLevels()[0]);
    expect(flow.loadSavedRun()).toEqual({ ...saved, levelNumber: LEVEL + 1, totalScore: 900 });
    flow.forgetSavedRun();
    expect(flow.loadSavedRun()).toBeNull();
  }, TIMEOUT_MS);

  it('keeps the highest level reached when a lower level is resumed', async () => {
    const key = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.lastEndlessKey);
    const best = JSON.stringify({ seed: SEED, reachedLevel: 9 });
    localStorage.setItem(key, best);
    const flow = new EndlessRunFlow(fakeHost().host);
    await flow.resumeSavedRun(saved);
    flow.noteEndlessLevelReached(ConfigRegistry.getLevels()[0]);
    expect(localStorage.getItem(key)).toBe(best);
  }, TIMEOUT_MS);

  it('does not resume a run of another generator version', async () => {
    const { host, calls } = fakeHost();
    const flow = new EndlessRunFlow(host);
    await flow.resumeSavedRun({ ...saved, generatorVersion: GENERATOR_VERSION + 1 });
    expect(calls.started).toEqual([]);
    expect(calls.restored).toEqual([]);
    expect(calls.status).toHaveLength(1);
    expect(flow.loadSavedRun()).toBeNull();
  });

  it('does not resume a run whose seed now builds other levels', async () => {
    const { host, calls } = fakeHost();
    const flow = new EndlessRunFlow(host);
    await flow.resumeSavedRun({ ...saved, contentKey: 'endless_other_42' });
    expect(calls.started).toEqual([]);
    expect(calls.restored).toEqual([]);
    expect(flow.loadSavedRun()).toBeNull();
  }, TIMEOUT_MS);

  it('plays on when storage refuses writes', async () => {
    vi.stubGlobal('localStorage', memoryStorage(true));
    const { host, calls } = fakeHost();
    await new EndlessRunFlow(host).resumeSavedRun(saved);
    expect(calls.started).toEqual([0]);
    expect(calls.storageFailures).toBeGreaterThan(0);
  }, TIMEOUT_MS);
});

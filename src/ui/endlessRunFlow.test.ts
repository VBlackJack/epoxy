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
import { closeDialog, openDialog } from './dialog';
import { EndlessRunFlow, EndlessRunFlowHost } from './endlessRunFlow';
import { contentKeyOf, SavedEndlessRun } from './endlessSavedRun';

const SEED = 42;
const LEVEL = 2;
const TIMEOUT_MS = 60000;

/** Just enough of an element for the dialog stack, which these tests run without a DOM. */
function fakeDialog(): HTMLElement {
  return {
    classList: { add: () => undefined, remove: () => undefined },
    focus: () => undefined,
    hasAttribute: () => true
  } as unknown as HTMLElement;
}

/** Lets a build that started finish: its promise stays pending while the resume waits. */
async function levelBuilt(build: { mock: { calls: unknown[] } }): Promise<void> {
  await vi.waitFor(() => expect(build.mock.calls.length).toBeGreaterThan(0), { timeout: TIMEOUT_MS });
  await new Promise((resolve) => setTimeout(resolve));
}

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
  const view = { play: true };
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
    isPlayMode: () => view.play,
    captureConfigBundle: () => {
      throw new Error('no worker in this test');
    },
    totalScore: () => 900,
    restoreTotalScore: (total) => void calls.restored.push(total)
  };
  return { host, calls, view };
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

  it('installs the run only once no dialog is open', async () => {
    vi.stubGlobal('window', { addEventListener: () => undefined });
    const build = vi.spyOn(ProceduralGenerator, 'generateEndlessLevel');
    const dialog = fakeDialog();
    openDialog(dialog, null, { initialFocus: dialog });
    const { host, calls } = fakeHost();
    const resuming = new EndlessRunFlow(host).resumeSavedRun(saved);
    await levelBuilt(build);
    expect(calls.started).toEqual([]);
    expect(calls.restored).toEqual([]);
    closeDialog(dialog);
    await resuming;
    expect(calls.started).toEqual([0]);
    build.mockRestore();
  }, TIMEOUT_MS);

  it('drops the resume when another level is picked in the open dialog', async () => {
    vi.stubGlobal('window', { addEventListener: () => undefined });
    const build = vi.spyOn(ProceduralGenerator, 'generateEndlessLevel');
    const dialog = fakeDialog();
    openDialog(dialog, null, { initialFocus: dialog });
    const { host, calls } = fakeHost();
    const flow = new EndlessRunFlow(host);
    const resuming = flow.resumeSavedRun(saved);
    await levelBuilt(build);
    // The level list closes, then starts the level picked, in the same click.
    closeDialog(dialog);
    flow.cancelEndlessPrefetch();
    await resuming;
    expect(calls.started).toEqual([]);
    expect(calls.restored).toEqual([]);
    build.mockRestore();
  }, TIMEOUT_MS);

  it('leaves the editor alone and keeps the run stored', async () => {
    const { host, calls, view } = fakeHost();
    const switched: string[] = [];
    host.switchMode = (mode) => void switched.push(mode);
    const flow = new EndlessRunFlow(host);
    const resuming = flow.resumeSavedRun(saved);
    view.play = false;
    await resuming;
    expect(switched).toEqual([]);
    expect(calls.started).toEqual([]);
    expect(calls.restored).toEqual([]);
    expect(flow.loadSavedRun()).toEqual(saved);
  }, TIMEOUT_MS);

  it.each([true, false])('starts the resumed level paused only when the game was on hold: %s', async (onHold) => {
    const { host, calls } = fakeHost();
    const order: string[] = [];
    await new EndlessRunFlow({
      ...host,
      isOnHold: () => onHold,
      pause: () => void order.push('pause'),
      startLevelByIndex: (index) => {
        host.startLevelByIndex(index);
        order.push('start');
      }
    }).resumeSavedRun(saved);
    expect(calls.started).toEqual([0]);
    expect(order).toEqual(onHold ? ['start', 'pause'] : ['start']);
  }, TIMEOUT_MS);

  it('plays on when storage refuses writes', async () => {
    vi.stubGlobal('localStorage', memoryStorage(true));
    const { host, calls } = fakeHost();
    await new EndlessRunFlow(host).resumeSavedRun(saved);
    expect(calls.started).toEqual([0]);
    expect(calls.storageFailures).toBeGreaterThan(0);
  }, TIMEOUT_MS);
});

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


import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { makeLevel } from '../test/packFixtures';
import type { LevelEditor } from '../editor/LevelEditor';
import { PackFlows, PackFlowsHost } from './packFlows';

const PLAYED_PACK_ID = 'played-pack';

function makeHost(editor: LevelEditor | null) {
  const level = makeLevel('engine-level');
  const calls = {
    refreshLibraryViews: vi.fn(),
    markEditorSynced: vi.fn(),
    switchMode: vi.fn(),
    restartFromFirstLevel: vi.fn(),
    setCurrentLevelIndex: vi.fn()
  };
  const host = {
    editor: () => editor,
    engineLevel: () => level,
    playedPackId: () => PLAYED_PACK_ID,
    ...calls
  } as unknown as PackFlowsHost;
  return { host, calls, level };
}

beforeEach(() => {
  loadTestConfigs();
});

describe('PackFlows before the editor is built', () => {
  it('handleLibraryChange does not throw and still refreshes the views', () => {
    const { host, calls } = makeHost(null);
    expect(() => new PackFlows(host).handleLibraryChange([])).not.toThrow();
    expect(calls.refreshLibraryViews).toHaveBeenCalledTimes(1);
    expect(ConfigRegistry.getActivePackId()).toBeTruthy();
  });

  it('handleLibraryChange reconciles the editor source once the editor exists', () => {
    const reconcileSourceWithLibrary = vi.fn();
    const { host } = makeHost({ reconcileSourceWithLibrary } as unknown as LevelEditor);
    new PackFlows(host).handleLibraryChange([]);
    expect(reconcileSourceWithLibrary).toHaveBeenCalledTimes(1);
  });

  it('openInEditor still opens the level and shows the editor', async () => {
    const { host, calls, level } = makeHost(null);
    const open = vi.fn().mockResolvedValue(true);
    expect(await new PackFlows(host).openInEditor(open)).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
    expect(calls.markEditorSynced).toHaveBeenCalledWith(level);
    expect(calls.switchMode).toHaveBeenCalledWith('editor');
  });

  it('openInEditor shows nothing when the opening is refused', async () => {
    const { host, calls } = makeHost(null);
    expect(await new PackFlows(host).openInEditor(async () => false)).toBe(false);
    expect(calls.switchMode).not.toHaveBeenCalled();
  });
});

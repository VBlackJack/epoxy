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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n, t } from '../i18n/I18nManager';
import { LevelPackStorage } from '../storage/LevelPackStorage';
import { FakeIndexedDb } from '../test/FakeIndexedDb';
import { mountModals } from '../test/domFixture';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { LevelEditor } from './LevelEditor';

const STATUS_ID = 'editor-status-bar';
const CHIPS_FIELD_ID = 'editor-meta-chips';
const COARSE_QUERY = '(pointer: coarse)';

const fake = new FakeIndexedDb();
let editor: LevelEditor;

const noopContext = (): CanvasRenderingContext2D =>
  new Proxy(() => undefined, { get: () => noopContext(), set: () => true, apply: () => undefined }) as unknown as CanvasRenderingContext2D;

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element ${id}`);
  return el as T;
}

const status = (): string => byId(STATUS_ID).textContent ?? '';

/** Answers every media query with `coarse` for the pointer query and false for the others. */
function stubPointer(coarse: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === COARSE_QUERY && coarse, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
}

function mountEditor(): void {
  const canvas = byId<HTMLCanvasElement>('editor-canvas');
  const renderer = {
    getAppearanceKey: vi.fn(() => 'look'),
    renderIconToDataUrl: vi.fn((kind: string, id: string) => `data:,${kind}-${id}`),
    drawTile: vi.fn(),
    drawItem: vi.fn(),
    drawEntity: vi.fn(),
    drawPlayer: vi.fn(),
    drawCellOverlay: vi.fn(),
    setHiddenLayerMarkers: vi.fn()
  };
  const hooks = { onTestPlay: vi.fn(), onLevelSaved: vi.fn(), onNotify: vi.fn(), openManager: vi.fn(), importAsPack: vi.fn(), getConfigBundle: vi.fn() };
  editor = new LevelEditor(canvas, renderer as never, hooks as never);
  editor.buildUI();
}

beforeEach(() => {
  loadTestConfigs();
  i18n.setLocale('en');
  fake.records.clear();
  const store = new Map<string, string>();
  vi.stubGlobal('indexedDB', fake);
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => store.get(name) ?? null,
    setItem: (name: string, value: string) => void store.set(name, value),
    removeItem: (name: string) => void store.delete(name)
  });
  mountModals('editor-view');
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => noopContext()) as unknown as HTMLCanvasElement['getContext']);
});

afterEach(async () => {
  editor.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await LevelPackStorage.closeConnection();
});

describe('Editor status line', () => {
  it('opens a new empty room asking for no chip', () => {
    stubPointer(false);
    mountEditor();
    editor.initBlankMap();
    expect(byId<HTMLInputElement>(CHIPS_FIELD_ID).value).toBe('0');
  });

  it('starts with the mouse gestures for a fine pointer and with its own text for a touch screen', () => {
    stubPointer(false);
    mountEditor();
    editor.initBlankMap();
    expect(status()).toBe(t('editor.palette.status.ready.label'));
    editor.dispose();
    vi.unstubAllGlobals();
    vi.stubGlobal('indexedDB', fake);
    stubPointer(true);
    mountModals('editor-view');
    mountEditor();
    editor.initBlankMap();
    expect(status()).toBe(t('editor.palette.status.ready_touch.label'));
    expect(status()).not.toMatch(/Right|Alt|Left/);
  });

  it('clears the errors it still lists once the level is valid, and leaves any other text alone', () => {
    stubPointer(false);
    mountEditor();
    editor.initBlankMap();
    const internals = editor as unknown as {
      setStatusText(text: string): void;
      setCheck(summary: { state: string; count: number }, issues: unknown[]): void;
      formatIssues(issues: unknown[]): string;
    };
    const issue = { severity: 'error', i18nKey: 'validator.issues.no_exit.label' };
    internals.setCheck({ state: 'errors', count: 1 }, [issue]);
    const listed = internals.formatIssues([issue]);
    internals.setStatusText(listed);
    internals.setCheck({ state: 'valid', count: 0 }, []);
    expect(status()).toBe(t('editor.palette.status.ready.label'));
    // Another message is the player's to read: a later valid check keeps it.
    internals.setCheck({ state: 'errors', count: 1 }, [issue]);
    internals.setStatusText('Copied');
    internals.setCheck({ state: 'valid', count: 0 }, []);
    expect(status()).toBe('Copied');
  });
});

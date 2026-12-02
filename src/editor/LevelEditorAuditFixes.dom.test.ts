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

/** Editor audit fixes: the cell hint box committed on save, the focus kept across palette rebuilds, a stroke ended by a release outside the window. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../ui/confirmDialog', () => ({ confirmDialog: vi.fn(async () => false) }));
vi.mock('../ui/saveIntoDialog', () => ({ askSaveInto: vi.fn() }));

import type { CompiledLevel } from '../core/types';
import { i18n } from '../i18n/I18nManager';
import { LevelPackStorage } from '../storage/LevelPackStorage';
import { FakeIndexedDb } from '../test/FakeIndexedDb';
import { mountModals } from '../test/domFixture';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { cc3dEntriesOf, CC3D_CATEGORIES } from './cc3dPalette';
import { smallCc3dLevel } from './cc3dEditorFixtures';
import { LevelEditor } from './LevelEditor';

const WIDTH = 8;
const HEIGHT = 6;
const CELL_PX = 10;

const fake = new FakeIndexedDb();
let editor: LevelEditor;
let canvas: HTMLCanvasElement;

const noopContext = (): CanvasRenderingContext2D =>
  new Proxy(() => undefined, { get: () => noopContext(), set: () => true, apply: () => undefined }) as unknown as CanvasRenderingContext2D;

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element ${id}`);
  return el as T;
}

function room(): CompiledLevel {
  const terrain: string[][] = Array.from({ length: HEIGHT }, (_, y) =>
    Array.from({ length: WIDTH }, (_, x) => (x === 0 || y === 0 || x === WIDTH - 1 || y === HEIGHT - 1 ? 'wall' : 'floor'))
  );
  return {
    id: 'lvl_rails_dom',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    customTitle: 'Rails room',
    playerStart: { x: 1, y: 1, dir: 'S' },
    terrain,
    items: terrain.map((row) => row.map(() => null as string | null)),
    entities: [],
    trapLinks: [],
    cloneLinks: []
  };
}

function pointerAt(type: string, x: number, y: number): void {
  canvas.dispatchEvent(
    new MouseEvent(type, { bubbles: true, cancelable: true, clientX: (x + 0.5) * CELL_PX, clientY: (y + 0.5) * CELL_PX })
  );
}

/** One click on a cell of the map with the tool in hand. */
function clickCell(x: number, y: number): void {
  pointerAt('pointerdown', x, y);
  window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
}

function selectBrush(id: string): void {
  (editor as unknown as { selectBrush(b: unknown): void }).selectBrush({ kind: 'terrain', id });
}

const HINT_X = 3;
const HINT_Y = 2;
const TYPED = 'typed but not blurred';

function typeHint(text: string): HTMLTextAreaElement {
  const area = document.querySelector<HTMLTextAreaElement>('#editor-cell-section .editor-cell-hint-text');
  if (!area) throw new Error('The hint box is not shown');
  area.value = text;
  return area;
}

/** A level with a hint tile painted at the test cell, the cell picked and the hint box shown. */
function placeHint(): void {
  editor.loadCompiledLevel(room());
  canvas.focus();
  selectBrush('hint');
  clickCell(HINT_X, HINT_Y);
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
  canvas = byId<HTMLCanvasElement>('editor-canvas');
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => noopContext()) as unknown as HTMLCanvasElement['getContext']);
  canvas.setPointerCapture = () => undefined;
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: WIDTH * CELL_PX, bottom: HEIGHT * CELL_PX, width: WIDTH * CELL_PX, height: HEIGHT * CELL_PX, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  const renderer = {
    getAppearanceKey: vi.fn(() => 'look'),
    renderIconToDataUrl: vi.fn(() => 'data:,'),
    drawTile: vi.fn(),
    drawTrackCell: vi.fn(),
    drawItem: vi.fn(),
    drawEntity: vi.fn(),
    drawPlayer: vi.fn(),
    drawCellOverlay: vi.fn(),
    setHiddenLayerMarkers: vi.fn()
  };
  const hooks = { onTestPlay: vi.fn(), onLevelSaved: vi.fn(), onNotify: vi.fn(), openManager: vi.fn(), importAsPack: vi.fn(), getConfigBundle: vi.fn() };
  editor = new LevelEditor(canvas, renderer as never, hooks as never);
  editor.buildUI();
});

afterEach(async () => {
  editor.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await LevelPackStorage.closeConnection();
  i18n.setLocale('en');
});


describe('the cell hint box', () => {
  it('is committed by save without a blur', () => {
    placeHint();
    typeHint(TYPED);
    void editor.save();
    expect(editor.exportCompiledLevel().cellHints).toEqual([{ x: HINT_X, y: HINT_Y, text: TYPED }]);
  });

  it('counts as an unsaved change while text is pending, without making a history step', () => {
    placeHint();
    const area = typeHint(TYPED);
    expect(editor.hasUnsavedChanges()).toBe(true);
    expect(editor.hasUnsavedChanges()).toBe(true);
    expect(editor.exportCompiledLevel().cellHints).toBeUndefined();
    area.value = '';
    editor.undo();
    expect(editor.exportCompiledLevel().cellHints).toBeUndefined();
  });
});

describe('focus across palette rebuilds', () => {
  it('stays on the category tab that was activated', () => {
    editor.loadCompiledLevel(room());
    const tabs = (): HTMLButtonElement[] => Array.from(document.querySelectorAll<HTMLButtonElement>('#editor-category-tabs button'));
    const target = tabs()[1];
    target.focus();
    target.click();
    const now = tabs()[1];
    expect(now).not.toBe(target);
    expect(document.activeElement).toBe(now);
  });

  it('stays on a CC3D attribute button that was activated', () => {
    editor.loadCompiledLevel(smallCc3dLevel());
    const category = CC3D_CATEGORIES.find((cat) => cc3dEntriesOf(cat.id).some((entry) => entry.attributes.includes('color')));
    if (!category) throw new Error('No colored entry');
    const entry = cc3dEntriesOf(category.id).find((e) => e.attributes.includes('color'))!;
    const tabButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#editor-category-tabs button'));
    tabButtons[CC3D_CATEGORIES.indexOf(category)].click();
    const index = cc3dEntriesOf(category.id).indexOf(entry);
    document.querySelectorAll<HTMLButtonElement>('#editor-palette-grid button')[index].click();
    const colours = (): HTMLButtonElement[] => Array.from(document.querySelectorAll<HTMLButtonElement>('#editor-cc3d-attrs button[data-attr-key^="color:"]'));
    expect(colours().length).toBeGreaterThan(1);
    const target = colours()[1];
    target.focus();
    target.click();
    const now = colours()[1];
    expect(now).not.toBe(target);
    expect(document.activeElement).toBe(now);
  });
});

describe('a mouse stroke whose release was missed', () => {
  const strokeOpen = (): boolean => (editor as unknown as { stroke: unknown }).stroke !== null;

  it('ends when the window loses focus', () => {
    editor.loadCompiledLevel(room());
    selectBrush('wall');
    pointerAt('pointerdown', 2, 2);
    expect(strokeOpen()).toBe(true);
    window.dispatchEvent(new Event('blur'));
    expect(strokeOpen()).toBe(false);
  });
});

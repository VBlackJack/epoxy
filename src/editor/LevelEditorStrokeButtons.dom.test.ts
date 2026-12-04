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
import type { CompiledLevel } from '../core/types';
import { i18n, t } from '../i18n/I18nManager';
import { LevelPackStorage } from '../storage/LevelPackStorage';
import { FakeIndexedDb } from '../test/FakeIndexedDb';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { mountModals } from '../test/domFixture';
import { LevelEditor } from './LevelEditor';

const WIDTH = 8;
const HEIGHT = 6;
const CELL_PX = 10;
const ROW = 2;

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
    id: 'lvl_stroke_buttons',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    customTitle: 'Stroke room',
    playerStart: { x: 1, y: 1, dir: 'S' },
    terrain,
    items: terrain.map((row) => row.map(() => null as string | null)),
    entities: [],
    trapLinks: [],
    cloneLinks: []
  };
}

function pointerAt(type: string, x: number, buttons: number): void {
  canvas.dispatchEvent(
    new MouseEvent(type, { bubbles: true, cancelable: true, clientX: (x + 0.5) * CELL_PX, clientY: (ROW + 0.5) * CELL_PX, buttons })
  );
}

function canopyButton(): HTMLButtonElement | undefined {
  const label = t('editor.palette.tools.canopy');
  return Array.from(document.querySelectorAll<HTMLButtonElement>('#editor-palette-grid button')).find(
    (btn) => btn.querySelector('.palette-item-label')?.textContent === label
  );
}

const canopyCells = (): string[] =>
  (editor.exportCompiledLevel().cellEdges ?? []).filter((e) => e.canopy === true).map((e) => `${e.x},${e.y}`);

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
    drawItem: vi.fn(),
    drawEntity: vi.fn(),
    drawPlayer: vi.fn(),
    drawCellOverlay: vi.fn(),
    drawCanopy: vi.fn(),
    setHiddenLayerMarkers: vi.fn()
  };
  const hooks = { onTestPlay: vi.fn(), onLevelSaved: vi.fn(), onNotify: vi.fn(), openManager: vi.fn(), importAsPack: vi.fn(), getConfigBundle: vi.fn() };
  editor = new LevelEditor(canvas, renderer as never, hooks as never);
  editor.buildUI();
  editor.loadCompiledLevel(room());
  canopyButton()?.click();
});

afterEach(async () => {
  editor.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await LevelPackStorage.closeConnection();
});

describe('a paint stroke and the mouse button', () => {
  it('ends on a move that reports no button held, with one undo step and no later painting', () => {
    pointerAt('pointerdown', 2, 1);
    pointerAt('pointermove', 3, 1);
    pointerAt('pointermove', 4, 0);
    pointerAt('pointermove', 5, 1);
    pointerAt('pointermove', 6, 0);
    expect(canopyCells()).toEqual(['2,2', '3,2']);
    editor.undo();
    expect(canopyCells()).toEqual([]);
    editor.undo();
    expect(canopyCells()).toEqual([]);
  });

  it('ends when the canvas loses the pointer capture during a mouse stroke', () => {
    pointerAt('pointerdown', 2, 1);
    pointerAt('pointermove', 3, 1);
    canvas.dispatchEvent(new MouseEvent('lostpointercapture', { bubbles: true }));
    pointerAt('pointermove', 4, 1);
    expect(canopyCells()).toEqual(['2,2', '3,2']);
    editor.undo();
    expect(canopyCells()).toEqual([]);
  });

  it('still paints every cell of a drag that holds the primary button', () => {
    pointerAt('pointerdown', 2, 1);
    for (const x of [3, 4, 5, 6]) pointerAt('pointermove', x, 1);
    window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    expect(canopyCells()).toEqual(['2,2', '3,2', '4,2', '5,2', '6,2']);
    editor.undo();
    expect(canopyCells()).toEqual([]);
  });
});

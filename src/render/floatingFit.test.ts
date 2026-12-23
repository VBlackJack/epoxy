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

vi.mock('../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn() }
}));

import { GameEngine } from '../core/GameEngine';
import type { CompiledLevel } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { PixelRenderer } from './PixelRenderer';
import {
  FLOATING_FIT_MIN_TILE_CSS_PX,
  LEVEL_FIT_MAX_ZOOM,
  LEVEL_FIT_MIN_TILES_SHORT_SIDE,
  floatingFitTilePixelSize
} from './viewMapping';

const DEFAULT_ROWS = 13;
const CLOSE_ROWS = 9;
const PORTRAIT = { width: 390, height: 844 };
const LANDSCAPE = { width: 844, height: 390 };
const PORTRAIT_RESERVE = { left: 0, right: 0, top: 0.08, bottom: 0.16 };
const LANDSCAPE_RESERVE = { left: 0, right: 0.12, top: 0.14, bottom: 0 };

function fit(
  canvas: typeof PORTRAIT,
  mapW: number,
  mapH: number,
  reserve: typeof PORTRAIT_RESERVE,
  rows = DEFAULT_ROWS
): number {
  return floatingFitTilePixelSize(
    canvas.width,
    canvas.height,
    mapW,
    mapH,
    rows,
    reserve,
    FLOATING_FIT_MIN_TILE_CSS_PX,
    LEVEL_FIT_MAX_ZOOM,
    LEVEL_FIT_MIN_TILES_SHORT_SIDE
  );
}

describe('floatingFitTilePixelSize', () => {
  it('shows the whole map in the area the strip and the buttons leave free', () => {
    expect(fit(PORTRAIT, 15, 13, PORTRAIT_RESERVE)).toBeCloseTo(390 / 15, 6);
    expect(fit(LANDSCAPE, 15, 13, LANDSCAPE_RESERVE)).toBeCloseTo((390 * 0.86) / 13, 6);
  });

  it('never enlarges a small map past the level fit cap', () => {
    expect(fit(PORTRAIT, 5, 5, PORTRAIT_RESERVE)).toBeCloseTo((390 / DEFAULT_ROWS) * LEVEL_FIT_MAX_ZOOM, 6);
  });

  it('keeps the base size when the whole map would need tiles under the minimum', () => {
    expect(fit(PORTRAIT, 32, 32, PORTRAIT_RESERVE)).toBeCloseTo(390 / DEFAULT_ROWS, 6);
  });

  it('never shrinks the tiles under the whole map size when the base is smaller than it', () => {
    const rows = 32;
    const base = 390 / rows;
    // 20.5 px shows the 19 columns: under the minimum, so the zoom cap applies and the base does not.
    expect(fit(PORTRAIT, 19, 15, PORTRAIT_RESERVE, rows)).toBeCloseTo(base * LEVEL_FIT_MAX_ZOOM, 6);
    expect(fit(PORTRAIT, 32, 32, PORTRAIT_RESERVE, rows)).toBeCloseTo(base, 6);
  });
});

interface FakeCanvas {
  width: number;
  height: number;
  clientWidth: number;
  getContext(kind: string): CanvasRenderingContext2D;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
}

function createCanvas(width: number, height: number, ratio = 1): FakeCanvas {
  const props: Record<string, unknown> = {};
  const canvas: FakeCanvas = {
    width: width * ratio,
    height: height * ratio,
    clientWidth: width,
    getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height })
  };
  const ctx = new Proxy(props, {
    get(target, prop: string) {
      if (prop === 'canvas') return canvas;
      if (prop in target) return target[prop];
      return (...args: unknown[]): unknown => {
        if (prop === 'createImageData') return { data: new Uint8ClampedArray(Number(args[0]) * Number(args[1]) * 4) };
        if (prop === 'createPattern') return {};
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return { addColorStop: () => undefined };
        return undefined;
      };
    },
    set(target, prop: string, value: unknown) {
      target[prop] = value;
      return true;
    }
  }) as unknown as CanvasRenderingContext2D;
  return canvas;
}

function level(width: number, height: number): CompiledLevel {
  return {
    id: 'floating-fit',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { x: 1, y: 1, dir: 'S' },
    terrain: Array.from({ length: height }, () => Array.from({ length: width }, () => 'floor')),
    items: Array.from({ length: height }, () => Array.from({ length: width }, () => null)),
    entities: [],
    trapLinks: [],
    cloneLinks: []
  };
}

describe('whole level in the floating joystick layout', () => {
  beforeEach(() => {
    loadTestConfigs();
    vi.stubGlobal('document', { createElement: (): FakeCanvas => createCanvas(1, 1) });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function draw(canvas: FakeCanvas, mapW: number, mapH: number, rows: number, reserve: typeof PORTRAIT_RESERVE): PixelRenderer {
    const engine = new GameEngine();
    engine.loadLevel(level(mapW, mapH));
    const renderer = new PixelRenderer();
    renderer.setViewportTiles(rows);
    renderer.setFitMode('level');
    renderer.setFitReserve(reserve);
    // The camera insets carry half a tile of air more than the reserve.
    renderer.setCameraInsets({ ...reserve, right: reserve.right && reserve.right + 0.02, bottom: reserve.bottom && reserve.bottom + 0.02 });
    renderer.renderViewport(canvas.getContext('2d'), engine);
    return renderer;
  }

  for (const [name, size, reserve] of [
    ['portrait', PORTRAIT, PORTRAIT_RESERVE],
    ['landscape', LANDSCAPE, LANDSCAPE_RESERVE]
  ] as const) {
    it(`puts every corner of a 15x13 map in the free area in ${name}, at any pixel ratio`, () => {
      for (const ratio of [1, 2]) {
        const canvas = createCanvas(size.width, size.height, ratio);
        const renderer = draw(canvas, 15, 13, DEFAULT_ROWS, reserve);
        const tile = renderer.getFrameTileFraction() * size.width;
        const el = canvas as unknown as HTMLCanvasElement;
        const cells = new Set<string>();
        // Scan the free area only: the first and last column and row must be reachable in it.
        for (let x = reserve.left * size.width; x < (1 - reserve.right) * size.width; x += tile / 4) {
          for (let y = reserve.top * size.height + 0.5; y < (1 - reserve.bottom) * size.height; y += tile / 4) {
            const cell = renderer.screenToGrid(el, x + 0.5, y);
            if (cell) cells.add(`${cell.x},${cell.y}`);
          }
        }
        expect(cells.size, `ratio ${ratio}`).toBe(15 * 13);
      }
    });
  }

  it('keeps the large tiles of a closer row count', () => {
    const renderer = draw(createCanvas(PORTRAIT.width, PORTRAIT.height), 15, 13, CLOSE_ROWS, PORTRAIT_RESERVE);
    expect(renderer.getFrameTileFraction() * PORTRAIT.width).toBeGreaterThanOrEqual(PORTRAIT.width / CLOSE_ROWS);
  });

  it('leaves the fixed pad layout, which has no top strip, as it was', () => {
    const renderer = draw(createCanvas(PORTRAIT.width, PORTRAIT.height), 15, 13, DEFAULT_ROWS, { ...PORTRAIT_RESERVE, top: 0 });
    expect(renderer.getFrameTileFraction() * PORTRAIT.width).toBeCloseTo((PORTRAIT.width / DEFAULT_ROWS) * LEVEL_FIT_MAX_ZOOM, 6);
  });
});

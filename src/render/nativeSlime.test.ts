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

/**
 * The native slime, which swallows the block pushed in, never looks like the imported slimes, which keep
 * it: in every style the pictures differ, in shape as well as in colour, and the two imported slimes share one.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { NATIVE_SLIME_ART_ID, SPLASH_ACID_COLOR_KEY } from '../config/constants';
import { slimeSplashColorKey } from '../core/epoxy/epoxyWorld';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { PixelRenderer } from './PixelRenderer';
import terrainSheet from './retro/sprites/terrain.json';
import { composePaintedPainters } from './styles/painted/painters';
import { PAINTED_KITS } from './styles/painted/kits';
import type { RasterCells } from './styles/painted/atlasTypes';
import { SELECTABLE_RENDER_STYLES } from './styles/renderStyles';

const TILE_PX = 32;
const CANVAS_PX = 64;
const THEME_ID = 'cyber_neon';
const NATIVE = 'slime';
const IMPORTED = ['slime_cc2', 'slime_3d'];
const COLOUR_CALL = /^(set (fillStyle|strokeStyle|shadowColor)|addColorStop)$/;

interface FakeCanvas {
  width: number;
  height: number;
  readonly calls: [string, unknown[]][];
  getContext(): CanvasRenderingContext2D;
  toDataURL(): string;
}

function createCanvas(): FakeCanvas {
  const calls: [string, unknown[]][] = [];
  const props: Record<string, unknown> = {};
  const canvas: FakeCanvas = { width: CANVAS_PX, height: CANVAS_PX, calls, getContext: () => ctx, toDataURL: () => '' };
  const ctx: CanvasRenderingContext2D = new Proxy(props, {
    get(target, prop: string) {
      if (prop === 'canvas') return canvas;
      if (prop in target) return target[prop];
      return (...args: unknown[]): unknown => {
        calls.push([prop, args]);
        if (prop === 'createImageData') return { data: new Uint8ClampedArray(Number(args[0]) * Number(args[1]) * 4) };
        if (prop.endsWith('Gradient')) return { addColorStop: (...stop: unknown[]) => calls.push(['addColorStop', stop]) };
        return prop === 'createPattern' ? {} : undefined;
      };
    },
    set(target, prop: string, value: unknown) {
      target[prop] = value;
      calls.push([`set ${prop}`, [value]]);
      return true;
    }
  }) as unknown as CanvasRenderingContext2D;
  return canvas;
}

/** The calls made on the board for one tile, one line each. */
function picture(draw: (ctx: CanvasRenderingContext2D) => void): string[] {
  const canvas = createCanvas();
  draw(canvas.getContext());
  return canvas.calls.map((call) => JSON.stringify(call));
}

const shape = (lines: readonly string[]): string[] => lines.filter((line) => !COLOUR_CALL.test((JSON.parse(line) as [string])[0]));

interface ArtDrawer {
  drawTileArt(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, size: number, isEditor: boolean, isClosedTrap: boolean, pass: string, neighbours: unknown): void;
}

const NEIGHBOURS = { hash: 0, wallMask: 0, shadowMask: 0 };

describe('the slime that swallows blocks', () => {
  beforeEach(() => {
    loadTestConfigs();
    vi.stubGlobal('document', { createElement: createCanvas });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  for (const { id } of SELECTABLE_RENDER_STYLES) {
    for (const isEditor of [false, true]) {
      it(`${id}${isEditor ? ' editor' : ''}: has a picture of its own, the imported slimes share the green one`, () => {
        const renderer = (): PixelRenderer => {
          const made = new PixelRenderer();
          made.setStyle(id);
          made.setThemeId(THEME_ID);
          return made;
        };
        const draw = (tileId: string): string[] => {
          const drawer = renderer();
          return picture((ctx) => drawer.drawTile(ctx, tileId, 0, 0, TILE_PX, isEditor));
        };
        // The art of the model, which the look-alikes are drawn from before their badge.
        const drawer = renderer() as unknown as ArtDrawer;
        const model = picture((ctx) => drawer.drawTileArt(ctx, NATIVE, 0, 0, TILE_PX, isEditor, true, 'all', NEIGHBOURS));
        const native = draw(NATIVE);
        for (const imported of IMPORTED) {
          const drawn = draw(imported);
          expect(drawn.length, imported).toBeGreaterThan(model.length);
          expect(shape(native), imported).not.toEqual(shape(drawn.slice(0, model.length)));
        }
      });
    }
  }

  it('keeps a shape of its own in the sprite sheet, whatever the colours', () => {
    const partition = (rows: readonly string[]): string => {
      const seen: string[] = [];
      return [...rows.join('')].map((tone) => (seen.includes(tone) ? seen.indexOf(tone) : seen.push(tone) - 1)).join();
    };
    const sprites = terrainSheet.sprites as Record<string, { rows: string[] }>;
    expect(partition(sprites[NATIVE_SLIME_ART_ID].rows)).not.toEqual(partition(sprites[NATIVE].rows));
  });

  it('takes its own painted cell, and the imported slimes keep the slime cell', () => {
    const drawn: string[] = [];
    const cells: RasterCells = { version: 'slime', has: () => true, draw: (_ctx, name) => drawn.push(name) > 0 };
    const tiles = composePaintedPainters(cells, PAINTED_KITS.saga).tiles;
    const ctx = createCanvas().getContext();
    const env = { art: ConfigRegistry.getGame().runewardArt, hideLookAlikeMarks: true };
    for (const tileId of [NATIVE_SLIME_ART_ID, ...IMPORTED]) {
      tiles[tileId](ctx, 0, 0, TILE_PX, 'all', NEIGHBOURS as never, env as never, false, true);
    }
    expect(drawn).toEqual([NATIVE_SLIME_ART_ID, NATIVE, NATIVE]);
  });

  it('splashes violet for the native slime only', () => {
    expect(slimeSplashColorKey(ConfigRegistry.getTile(NATIVE))).toBe(SPLASH_ACID_COLOR_KEY);
    for (const imported of IMPORTED) expect(slimeSplashColorKey(ConfigRegistry.getTile(imported))).toBe('green');
  });
});

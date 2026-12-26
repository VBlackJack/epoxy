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
 * Readability of the drawings in HD Neon and the Retro HD styles: the bomb and the hero against
 * every floor, the boots against each other, the light styles under their own veil, and the item
 * icons of a panel that has its own background.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn() }
}));

import { GameEngine } from '../core/GameEngine';
import type { CompiledLevel, GraphicsStyle, ThemePalette } from '../core/types';
import { createTestBundle, loadTestConfigs } from '../test/loadTestConfigs';
import { LightingLayer } from './LightingLayer';
import { BOOT_COLOR_KEYS } from './paletteKeys';
import { PixelRenderer } from './PixelRenderer';
import { parseCssColour, createRetroHdRecolour, findStylePaletteErrors } from './styles/retroHdPalette';
import { RENDER_STYLES } from './styles/renderStyles';

const game = createTestBundle().game;
const themes = game.themes as Record<string, ThemePalette>;
const HD_STYLES = ['modern', ...RENDER_STYLES.filter((style) => style.finish !== null).map((style) => style.id)];
const BOOTS = ['boots_water', 'boots_fire', 'boots_ice', 'boots_force', 'boots_speed', 'boots_eye'];
const RIM_CONTRAST = 3;
const HAIR_CONTRAST = 2;
const MARK_CONTRAST = 3;
const CHANNEL_MAX = 255;

function coloursOf(styleId: string, themeId: string): { palette: Record<string, string>; theme: ThemePalette } {
  const config = game.renderStylePalettes![styleId];
  if (!config) return { palette: game.palette, theme: themes[themeId] };
  const recolour = createRetroHdRecolour(config, game.renderStyleFamilies!);
  return { palette: recolour.palette(game.palette), theme: recolour.theme(themes[themeId]) };
}

function luminance(colour: string): number {
  const [r, g, b] = parseCssColour(colour)!.rgb.map((channel) => {
    const c = channel / CHANNEL_MAX;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Every pair of a colour of `keys` against a floor colour that is under `minimum`. */
function tooClose(styleId: string, keys: readonly string[], minimum: number, editorFloor = false): string[] {
  return Object.keys(themes).flatMap((themeId) => {
    const { palette, theme } = coloursOf(styleId, themeId);
    // The level editor draws its own flat floor under the hero.
    const floors = [theme.floorTop, theme.floorBottom, ...(editorFloor ? [palette.floorBase] : [])];
    return keys.flatMap((key) =>
      floors
        .filter((floor) => contrast(palette[key], floor) < minimum)
        .map((floor) => `${themeId}: ${key} ${palette[key]} on ${floor} = ${contrast(palette[key], floor).toFixed(2)}`)
    );
  });
}

describe('bomb and hero against the floor', () => {
  for (const style of HD_STYLES) {
    it(`${style}: the bomb rim is at least ${RIM_CONTRAST}:1 and the hair ${HAIR_CONTRAST}:1 on every floor, the editor one too`, () => {
      expect(tooClose(style, ['bombRim'], RIM_CONTRAST)).toEqual([]);
      expect(tooClose(style, ['playerHair', 'modernJulienHair'], HAIR_CONTRAST, true)).toEqual([]);
    });
  }

  // The Runeward styles have their own characters; only Julien is drawn with the shared hero there.
  for (const [style, art] of [
    ['runeward', game.runewardArt],
    ['runeward_parchment', game.runewardArtVariants!.parchment],
    ['circuit', game.runewardArtVariants!.circuit],
    ['toy', game.runewardArtVariants!.toy],
    ['saga', game.runewardArtVariants!.saga]
  ] as const) {
    it(`${style}: the hair of Julien is at least ${HAIR_CONTRAST}:1 on its floor`, () => {
      const hair = coloursOf(style, 'cyber_neon').palette.modernJulienHair;
      const floor = (art as unknown as { floor: Record<string, string> }).floor;
      for (const shade of [floor.base, floor.light, floor.dark]) expect(contrast(hair, shade)).toBeGreaterThanOrEqual(HAIR_CONTRAST);
    });
  }

  it(`draws the boot marks at least ${MARK_CONTRAST}:1 on their boot in every style`, () => {
    for (const style of HD_STYLES) {
      const { palette } = coloursOf(style, 'cyber_neon');
      // The marks drawn on the boot; the others are in the colour of the boot, around it.
      for (const id of ['boots_water', 'boots_fire', 'boots_force']) {
        expect(contrast(palette.bootMark, palette[BOOT_COLOR_KEYS[id]]), `${style} ${id}`).toBeGreaterThanOrEqual(MARK_CONTRAST);
      }
    }
  });

  it('gives ice and water boots different colours in every Retro HD style', () => {
    for (const style of HD_STYLES) {
      const { palette } = coloursOf(style, 'cyber_neon');
      expect(palette.iceShine, style).not.toBe(palette.waterWave);
    }
  });
});

describe('thin ice cracks and outline against the ice', () => {
  for (const style of HD_STYLES) {
    it(`${style}: the dark colour is at least ${MARK_CONTRAST}:1 on every stop of the ice`, () => {
      const { palette } = coloursOf(style, 'cyber_neon');
      // The gradient of the vector drawing and the flat fill of the editor and icon drawing.
      for (const key of ['modernIceTop', 'modernIceMid', 'modernIceBottom', 'iceBase']) {
        expect(contrast(palette.glyphInk, palette[key]), key).toBeGreaterThanOrEqual(MARK_CONTRAST);
      }
    });
  }

  it(`draws it at least ${MARK_CONTRAST}:1 on the ice of every Runeward art`, () => {
    const arts = { runeward: game.runewardArt!, ...game.runewardArtVariants };
    for (const [name, art] of Object.entries(arts)) {
      for (const stop of [art.ice.base, art.ice.light]) {
        expect(contrast(art.block.ice.edge, stop), `${name} ${stop}`).toBeGreaterThanOrEqual(MARK_CONTRAST);
      }
    }
  });
});

const PATH_CALLS = new Set(['moveTo', 'lineTo', 'arc', 'rect', 'roundRect', 'quadraticCurveTo', 'bezierCurveTo', 'fillRect']);

/** A canvas that records the shapes drawn on it, colours left out. */
function recordingCanvas(shapes: string[]): HTMLCanvasElement {
  const props: Record<string, unknown> = {};
  const canvas = {
    width: 0,
    height: 0,
    getContext: (): unknown => ctx,
    toDataURL: (): string => shapes.join(' ')
  };
  const ctx: unknown = new Proxy(props, {
    get(target, prop: string) {
      if (prop === 'canvas') return canvas;
      if (prop in target) return target[prop];
      return (...args: unknown[]): unknown => {
        if (PATH_CALLS.has(prop)) shapes.push(`${prop}(${args.map((a) => (typeof a === 'number' ? a.toFixed(1) : a)).join(',')})`);
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return { addColorStop: () => undefined };
        if (prop === 'createPattern') return {};
        if (prop === 'createImageData') return { data: new Uint8ClampedArray(Number(args[0]) * Number(args[1]) * 4) };
        return undefined;
      };
    },
    set(target, prop: string, value: unknown) {
      target[prop] = value;
      return true;
    }
  });
  return canvas as unknown as HTMLCanvasElement;
}

function iconShapes(style: GraphicsStyle, itemId: string, plate: boolean): string {
  const shapes: string[] = [];
  // Shared by every canvas: an item may be painted into a sprite canvas first.
  vi.stubGlobal('document', { createElement: (): HTMLCanvasElement => recordingCanvas(shapes) });
  const renderer = new PixelRenderer();
  renderer.setStyle(style);
  renderer.setThemeId('cyber_neon');
  return renderer.renderIconToDataUrl('item', itemId, undefined, plate);
}

describe('boots, veil and icons', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('draws a different shape for each pair of boots', () => {
    const drawings = BOOTS.map((id) => iconShapes('modern', id, false));
    expect(new Set(drawings).size).toBe(BOOTS.length);
  });

  it('draws an item icon without the floor plate when asked to', () => {
    const bare = iconShapes('modern', 'boots_water', false);
    const plated = iconShapes('modern', 'boots_water', true);
    expect(plated.length).toBeGreaterThan(bare.length);
    expect(plated.endsWith(bare)).toBe(true);
  });

  it('lays a lighter veil on the light styles only', () => {
    const canvas = recordingCanvas([]);
    canvas.width = 200;
    canvas.height = 200;
    vi.stubGlobal('document', { createElement: (): HTMLCanvasElement => recordingCanvas([]) });
    const render = vi.spyOn(LightingLayer.prototype, 'render').mockImplementation(() => undefined);
    const level: CompiledLevel = {
      id: 'veil', number: 1, password: 'TEST', timeLimitSeconds: 0, chipsRequired: 0,
      playerStart: { x: 1, y: 1, dir: 'S' },
      terrain: Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => 'floor')),
      items: Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => null)),
      entities: [], trapLinks: [], cloneLinks: []
    };
    const engine = new GameEngine();
    engine.loadLevel(level);
    const veil = (style: GraphicsStyle): number => {
      const renderer = new PixelRenderer();
      renderer.setStyle(style);
      render.mockClear();
      renderer.renderViewport(canvas.getContext('2d')!, engine);
      return render.mock.calls[0][3].ambientAlpha;
    };
    expect(veil('pastel')).toBeCloseTo(0.1);
    expect(veil('sepia')).toBeCloseTo(0.12);
    expect(veil('runeward_parchment')).toBeCloseTo(0.12);
    for (const style of ['modern', 'pocket', 'blueprint', 'runeward', 'retro32'] as const) {
      expect(veil(style), style).toBe((game.graphics as unknown as { lightingAmbientAlpha: number }).lightingAmbientAlpha);
    }
  });

  it('rejects an unusable override or lighting of a style', () => {
    const table = game.renderStylePalettes!;
    expect(findStylePaletteErrors(table, Object.keys(table))).toEqual([]);
    const bad = { a: { ...table.sepia, overrides: { playerHair: 'brown' }, lighting: { ambientAlpha: 2 } } };
    expect(findStylePaletteErrors(bad, ['a'])).toHaveLength(2);
  });
});

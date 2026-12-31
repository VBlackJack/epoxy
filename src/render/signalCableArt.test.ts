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

/** The floor cable painter on hand-made routes, and the contrast of its colours in every style. */

import { describe, expect, it } from 'vitest';
import { createTestBundle } from '../test/loadTestConfigs';
import { parseHexColour, type Rgb } from './retro32/colour';
import {
  CABLE_STYLE,
  cableCells,
  cableRuns,
  paintCableEnds,
  paintCableGhost,
  paintCables,
  type CableBrush
} from './signalCableArt';
import { resolveRenderSettings } from './renderSettings';
import type { CableRoute } from './signalCableRoute';
import { PAINTED_KITS } from './styles/painted/kits';
import { RENDER_STYLES } from './styles/renderStyles';
import { createRetroHdRecolour, type StylePaletteData } from './styles/retroHdPalette';

const COLOURS = { sheath: 'sheath', idle: 'idle', live: 'live' };
const UNIT = 40;

interface Call {
  readonly name: string;
  readonly args: unknown[];
  readonly stroke: unknown;
  readonly fill: unknown;
  readonly width: number;
  readonly alpha: number;
}

function brush(unit = UNIT, pixel = false): { brush: CableBrush; calls: Call[] } {
  const calls: Call[] = [];
  const props: Record<string, unknown> = {};
  const ctx = new Proxy(props, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      return (...args: unknown[]) =>
        calls.push({
          name: prop,
          args,
          stroke: target.strokeStyle,
          fill: target.fillStyle,
          width: target.lineWidth as number,
          alpha: target.globalAlpha as number
        });
    }
  }) as unknown as CanvasRenderingContext2D;
  return { brush: { ctx, originX: 0, originY: 0, unit, pixel, colours: COLOURS }, calls };
}

function route(points: Array<[number, number]>, extra: Partial<CableRoute> = {}): CableRoute {
  const [from, to] = [points[0], points[points.length - 1]];
  return {
    link: { fromX: (from[0] - 1) / 2, fromY: (from[1] - 1) / 2, toX: (to[0] - 1) / 2, toY: (to[1] - 1) / 2 },
    points: points.map(([x, y]) => ({ x, y })),
    hops: [],
    branches: [],
    adjacent: false,
    ...extra
  };
}

/** From cell (0, 0) right to cell (3, 0), then down to cell (3, 2). */
const BENT = route([[1, 1], [7, 1], [7, 5]]);
const STRAIGHT = route([[1, 1], [9, 1]]);

/** The widest stroke of a colour that is not a translucent halo. */
const solidWidth = (calls: Call[], colour: string): number =>
  Math.max(0, ...calls.filter((c) => c.name === 'stroke' && c.stroke === colour && c.alpha === 1).map((c) => c.width));
const count = (calls: Call[], name: string): number => calls.filter((c) => c.name === name).length;

describe('signal cable painter', () => {
  it('draws a live cable thicker than a dead one, with a halo the dead one has not', () => {
    const dead = brush();
    paintCables(dead.brush, [{ route: BENT, lit: false }]);
    const live = brush();
    paintCables(live.brush, [{ route: BENT, lit: true }]);
    expect(solidWidth(live.calls, 'live')).toBeGreaterThan(solidWidth(dead.calls, 'idle'));
    expect(solidWidth(live.calls, 'sheath')).toBeGreaterThan(solidWidth(dead.calls, 'sheath'));
    const halo = (calls: Call[]) => calls.filter((c) => c.name === 'stroke' && c.stroke !== 'sheath' && c.alpha === CABLE_STYLE.haloAlpha);
    expect(halo(live.calls)).toHaveLength(1);
    expect(halo(dead.calls)).toEqual([]);
    expect(dead.calls.filter((c) => c.name === 'setLineDash').map((c) => c.args[0])).toEqual([[]]);
  });

  it('keeps the smallest widths on a phone sized cell', () => {
    const { brush: small, calls } = brush(28);
    paintCables(small, [{ route: BENT, lit: false }]);
    expect(solidWidth(calls, 'idle')).toBeGreaterThanOrEqual(CABLE_STYLE.minCorePx);
    expect(solidWidth(calls, 'sheath')).toBeGreaterThanOrEqual(CABLE_STYLE.minSheathPx);
  });

  it('gives a hovered cable a heavier core', () => {
    const idle = brush();
    paintCables(idle.brush, [{ route: BENT, lit: false }]);
    const hovered = brush();
    paintCables(hovered.brush, [{ route: BENT, lit: false, hovered: true }]);
    expect(solidWidth(hovered.calls, 'idle')).toBeGreaterThan(solidWidth(idle.calls, 'idle'));
  });

  it('starts at the border of the source cell and ends its chevron at the border of the target', () => {
    const { brush: b, calls } = brush();
    paintCables(b, [{ route: STRAIGHT, lit: false }]);
    const inset = CABLE_STYLE.endInset * UNIT;
    expect(calls.find((c) => c.name === 'moveTo')?.args).toEqual([UNIT / 2 + inset, UNIT / 2]);
    const xs = calls.filter((c) => c.name === 'lineTo').map((c) => c.args[0] as number);
    expect(Math.max(...xs)).toBeCloseTo(UNIT * 4.5 - inset);
  });

  it('has no stud between neighbouring cells', () => {
    const far = brush();
    paintCableEnds(far.brush, { route: STRAIGHT, lit: false }, true, false);
    expect(count(far.calls, 'arc')).toBeGreaterThan(0);
    const near = brush();
    paintCableEnds(near.brush, { route: route([[1, 1], [3, 1]], { adjacent: true }), lit: false }, true, true);
    expect(count(near.calls, 'arc')).toBe(0);
    expect(count(near.calls, 'stroke')).toBeGreaterThan(0);
  });

  it('bridges a crossing with a curve, and dots a branch', () => {
    const { brush: b, calls } = brush();
    paintCables(b, [{ route: route([[1, 1], [9, 1]], { hops: [{ x: 4, y: 1 }], branches: [{ x: 7, y: 1 }] }), lit: false }]);
    expect(count(calls, 'quadraticCurveTo')).toBe(2);
    expect(calls.filter((c) => c.name === 'arc' && c.args[0] === (7 * UNIT) / 2).length).toBeGreaterThan(0);
    // The straight line is interrupted under the curve.
    const half = CABLE_STYLE.bridgeHalf * UNIT;
    expect(calls.filter((c) => c.name === 'moveTo').map((c) => (c.args as number[])[0])).toContain(2 * UNIT + half);
  });

  it('draws the low resolution styles in whole pixels, with a gap for a crossing and no curve', () => {
    for (const unit of [16, 32]) {
      for (const lit of [false, true]) {
        const { brush: b, calls } = brush(unit, true);
        paintCables(b, [{ route: route([[1, 1], [7, 1], [7, 5]], { hops: [{ x: 4, y: 1 }], branches: [{ x: 7, y: 3 }] }), lit }]);
        const rects = calls.filter((c) => c.name === 'rect' || c.name === 'fillRect');
        expect(rects.length).toBeGreaterThan(0);
        for (const rect of rects) for (const value of rect.args as number[]) expect(Number.isInteger(value)).toBe(true);
        for (const name of ['stroke', 'arc', 'quadraticCurveTo']) expect(count(calls, name)).toBe(0);
        const hopX = 2 * unit;
        const across = calls.filter((c) => c.name === 'rect' && c.fill !== undefined).map((c) => c.args as number[]);
        expect(across.some(([x, y, w, h]) => x < hopX && x + w > hopX && y < unit / 2 && y + h > unit / 2)).toBe(false);
      }
    }
  });

  it('rounds each turn outside the low resolution styles, and no straight run', () => {
    const smooth = brush();
    paintCables(smooth.brush, [{ route: BENT, lit: false }]);
    expect(count(smooth.calls, 'quadraticCurveTo')).toBeGreaterThan(0);
    const straight = brush();
    paintCables(straight.brush, [{ route: STRAIGHT, lit: false }]);
    expect(count(straight.calls, 'quadraticCurveTo')).toBe(0);
    const square = brush(32, true);
    paintCables(square.brush, [{ route: BENT, lit: false }]);
    expect(count(square.calls, 'quadraticCurveTo')).toBe(0);
  });

  it('stops the chevron of a gate entered from above past the border of its cell', () => {
    const { brush: b, calls } = brush();
    paintCables(b, [{ route: route([[1, 1], [1, 5]], { tipOnBorder: true }), lit: false }]);
    const ys = calls.filter((c) => c.name === 'lineTo').map((c) => c.args[1] as number);
    expect(Math.max(...ys)).toBeCloseTo(UNIT * 2.5 - CABLE_STYLE.borderInset * UNIT);
    expect(CABLE_STYLE.borderInset).toBeGreaterThan(0.5);
  });

  it('paints the faint copy of a core inside the given cells only', () => {
    const { brush: b, calls } = brush();
    paintCableGhost(b, { route: STRAIGHT, lit: true }, [{ x: 2, y: 0 }]);
    expect(calls.filter((c) => c.name === 'rect').map((c) => c.args)).toEqual([[2 * UNIT, 0, UNIT, UNIT]]);
    expect(count(calls, 'clip')).toBe(1);
    expect(calls.filter((c) => c.name === 'stroke').map((c) => [c.stroke, c.alpha])).toEqual([['live', CABLE_STYLE.ghostAlpha]]);
    const none = brush();
    paintCableGhost(none.brush, { route: STRAIGHT, lit: true }, []);
    expect(none.calls).toEqual([]);
  });

  it('gives the cells of a route and its end runs', () => {
    expect(cableCells(BENT).map((c) => `${c.x},${c.y}`)).toEqual(['0,0', '1,0', '2,0', '3,0', '3,1', '3,2']);
    const runs = cableRuns(brush().brush, BENT);
    expect(runs.source).toEqual({ fromX: 20, fromY: 20, toX: 140, toY: 20 });
    expect(runs.target).toEqual({ fromX: 140, fromY: 20, toX: 140, toY: 100 });
  });
});

/** WCAG contrast of the cores against the sheath once the scene's dark veil is over both. */
describe('signal cable colours', () => {
  const MIN_CONTRAST = 3;
  const MIN_LIVE_OVER_IDLE = 1.25;
  const MIN_BETWEEN_CORES = 1.2;
  const PALE_FLOOR_STYLE = 'runeward_parchment';
  const MIN_PALE_BETWEEN_CORES = 2;
  const { game } = createTestBundle();

  const luminanceOf = (rgb: Rgb): number => {
    const [r, g, b] = rgb.map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  for (const style of RENDER_STYLES) {
    it(`${style.id}: both cores part from the sheath, and the live one is much brighter`, () => {
      const table = style.transformKey ? (game.renderStylePalettes![style.transformKey] as StylePaletteData) : undefined;
      const palette = table ? createRetroHdRecolour(table, game.renderStyleFamilies!).palette(game.palette) : game.palette;
      const casing = style.rasterAtlas === null ? undefined : PAINTED_KITS[style.rasterAtlas].marks.linkCasing;
      const veil = parseHexColour(table?.lighting?.ambient ?? palette.lightAmbient);
      const alpha = table?.lighting?.ambientAlpha ?? resolveRenderSettings(game.graphics).lightingAmbientAlpha;
      const seen = (colour: string): number =>
        luminanceOf(parseHexColour(colour).map((v, i) => v + (veil[i] - v) * alpha) as unknown as Rgb);
      const sheath = seen(casing?.color ?? palette.cableSheath ?? palette.glyphInk);
      const contrast = (colour: string): number => (seen(colour) + 0.05) / (sheath + 0.05);
      expect(contrast(palette.cableCoreIdle)).toBeGreaterThanOrEqual(MIN_CONTRAST);
      expect(contrast(palette.cableCoreLive)).toBeGreaterThanOrEqual(MIN_CONTRAST);
      expect(seen(palette.cableCoreLive)).toBeGreaterThan(seen(palette.cableCoreIdle) * MIN_LIVE_OVER_IDLE);
      // The two states part from each other too, far apart where the floor is as pale as a light core.
      const between = (seen(palette.cableCoreLive) + 0.05) / (seen(palette.cableCoreIdle) + 0.05);
      expect(between).toBeGreaterThanOrEqual(style.id === PALE_FLOOR_STYLE ? MIN_PALE_BETWEEN_CORES : MIN_BETWEEN_CORES);
    });
  }
});

describe('signal cable painter on the canvas', () => {
  const rich = route([[1, 1], [7, 1], [7, 5]], { branches: [{ x: 3, y: 1 }], hops: [{ x: 5, y: 1 }] });

  it('lists only the cells a route passes inside, once per route', () => {
    // Along the border between rows 0 and 1: neither side is passed inside.
    const along = route([[1, 1], [1, 2], [7, 2], [7, 3]]);
    expect(cableCells(along).map((c) => `${c.x},${c.y}`)).toEqual(['0,0', '3,1']);
    expect(cableCells(along)).toBe(cableCells(along));
  });

  it('paints a low resolution cable on whole pixels only', () => {
    const { brush: retro, calls } = brush(16, true);
    paintCables(retro, [
      { route: rich, lit: true, hovered: true },
      { route: STRAIGHT, lit: false }
    ]);
    const rectangles = calls.filter((c) => c.name === 'rect' || c.name === 'fillRect');
    expect(rectangles.length).toBeGreaterThan(0);
    for (const call of rectangles) expect((call.args as number[]).every(Number.isInteger), String(call.args)).toBe(true);
  });

  it('restores the canvas as often as it saves it', () => {
    for (const pixel of [false, true]) {
      const painted = brush(UNIT, pixel);
      paintCables(painted.brush, [{ route: rich, lit: true }]);
      paintCableGhost(painted.brush, { route: rich, lit: false }, [{ x: 1, y: 0 }]);
      expect(count(painted.calls, 'save')).toBe(2);
      expect(count(painted.calls, 'restore')).toBe(2);
    }
  });
});

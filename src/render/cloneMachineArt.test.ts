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

/** The clone machine rule (what it makes, by which side) against the engine, and the painter of its marks. */

import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn(), playStep: vi.fn() }
}));

import { GameEngine } from '../core/GameEngine';
import type { CloneLink, CompiledLevel, Direction, RuntimeEntity } from '../core/types';
import { createTestBundle, loadTestConfigs } from '../test/loadTestConfigs';
import { cloneProduct, paintCloneMachineMarks, showsCloneMachine } from './cloneMachineArt';
import { createRetroHdRecolour } from './styles/retroHdPalette';
import { SELECTABLE_RENDER_STYLES } from './styles/renderStyles';

const game = createTestBundle().game;

const MACHINE = { x: 3, y: 1 };
const BUTTON = { x: 2, y: 3 };
const MAP_W = 7;
const MAP_H = 5;
const MARK_CONTRAST = 3;
const CHANNEL_MAX = 255;
const SIZES = [16, 32] as const;
const CELL_ORIGIN = 48;
const STEPS: Readonly<Record<Direction, readonly [number, number]>> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };

function link(dir: Direction, templateType = 'dirt_block', buttonX = BUTTON.x): CloneLink {
  return { buttonX, buttonY: BUTTON.y, clonerX: MACHINE.x, clonerY: MACHINE.y, templateType, templateDir: dir } as CloneLink;
}

function fake(links: CloneLink[], extra: Partial<CompiledLevel> = {}): Parameters<typeof cloneProduct>[0] {
  return { getLevel: () => extra as CompiledLevel, getCloneLinks: () => links };
}

const occupant = { type: 'ice_block', dir: 'W' as Direction };

describe('clone machine product', () => {
  it('takes the link over the drawn piece', () => {
    expect(cloneProduct(fake([link('S')]), MACHINE.x, MACHINE.y, occupant)).toEqual({ type: 'dirt_block', dirs: ['S'] });
  });

  it('lists two ways and removes repeats', () => {
    const links = [link('S'), link('E'), link('S', 'dirt_block', 1)];
    expect(cloneProduct(fake(links), MACHINE.x, MACHINE.y, undefined)?.dirs).toEqual(['S', 'E']);
  });

  it('gives no type to an empty machine whose links make different things, else the piece that stands on it', () => {
    const links = [link('S'), link('E', 'ice_block')];
    expect(cloneProduct(fake(links), MACHINE.x, MACHINE.y, undefined)).toEqual({ type: null, dirs: ['S', 'E'] });
    expect(cloneProduct(fake(links), MACHINE.x, MACHINE.y, occupant)?.type).toBe('ice_block');
  });

  it('shows the link on an empty native or classic machine, and nothing on an empty CC2 or Lynx one', () => {
    for (const extra of [{}, { rulesFlavor: 'cc' as const }]) {
      expect(cloneProduct(fake([link('N')], extra), MACHINE.x, MACHINE.y, undefined)).toEqual({ type: 'dirt_block', dirs: ['N'] });
    }
    for (const extra of [{ cc2: {} as CompiledLevel['cc2'] }, { ruleset: 'lynx' as const }]) {
      expect(cloneProduct(fake([link('N')], extra), MACHINE.x, MACHINE.y, undefined)).toBeNull();
      expect(cloneProduct(fake([link('N')], extra), MACHINE.x, MACHINE.y, occupant)).toEqual({ type: 'ice_block', dirs: ['W'] });
    }
  });

  it('follows the occupant without a link', () => {
    expect(cloneProduct(fake([]), MACHINE.x, MACHINE.y, occupant)).toEqual({ type: 'ice_block', dirs: ['W'] });
    expect(cloneProduct(fake([]), MACHINE.x, MACHINE.y, undefined)).toBeNull();
  });

  it('shows no way out on an unlinked Lynx or classic machine', () => {
    for (const extra of [{ ruleset: 'lynx' as const }, { rulesFlavor: 'cc' as const }]) {
      expect(cloneProduct(fake([], extra), MACHINE.x, MACHINE.y, occupant)).toEqual({ type: 'ice_block', dirs: [] });
    }
  });

  it('shows the way of the occupant on a linked Lynx machine', () => {
    expect(cloneProduct(fake([link('N')], { ruleset: 'lynx' }), MACHINE.x, MACHINE.y, occupant)).toEqual({ type: 'ice_block', dirs: ['W'] });
  });

  it('counts only the first link of a button that ends on a machine, as the Lynx engine does', () => {
    loadTestConfigs();
    const other = { x: MACHINE.x + 1, y: MACHINE.y };
    const terrain: string[][] = Array.from({ length: MAP_H }, () => Array.from({ length: MAP_W }, () => 'floor'));
    terrain[MACHINE.y][MACHINE.x] = 'clone_machine';
    const earlier: CloneLink = { ...link('N'), clonerX: other.x, clonerY: other.y };
    const later = (): string[] | undefined =>
      cloneProduct(fake([earlier, link('N')], { ruleset: 'lynx', terrain }), MACHINE.x, MACHINE.y, occupant)?.dirs.slice();
    // The earlier link ends on floor, so it does not take the button.
    expect(later()).toEqual(['W']);
    terrain[other.y][other.x] = 'clone_machine';
    expect(later()).toEqual([]);
  });

  it('leaves the CC3D engine machines alone', () => {
    loadTestConfigs();
    expect(showsCloneMachine({}, 'clone_machine')).toBe(true);
    expect(showsCloneMachine({ ruleset: 'cc3d' }, 'clone_machine')).toBe(false);
    expect(showsCloneMachine({}, 'floor')).toBe(false);
    expect(showsCloneMachine({}, undefined)).toBe(false);
  });
});

describe('clone machine product against the engine', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  /** A room with the player above the button, which is linked to an east-facing dirt block template. */
  function level(withTemplate: boolean, extra: Partial<CompiledLevel>): CompiledLevel {
    const terrain: string[][] = Array.from({ length: MAP_H }, (_, y) =>
      Array.from({ length: MAP_W }, (_, x) => (x === 0 || y === 0 || x === MAP_W - 1 || y === MAP_H - 1 ? 'wall' : 'floor'))
    );
    terrain[MACHINE.y][MACHINE.x] = 'clone_machine';
    terrain[BUTTON.y][BUTTON.x] = 'button_red';
    const entities = withTemplate ? [{ type: 'dirt_block', x: MACHINE.x, y: MACHINE.y, dir: 'E' }] : [];
    return {
      id: 'clone-room',
      number: 1,
      password: 'TEST',
      timeLimitSeconds: 0,
      chipsRequired: 0,
      playerStart: { x: BUTTON.x, y: BUTTON.y - 1, dir: 'S' },
      terrain,
      items: Array.from({ length: MAP_H }, () => Array.from({ length: MAP_W }, () => null)),
      entities,
      trapLinks: [],
      cloneLinks: [link('E')],
      ...extra
    } as CompiledLevel;
  }

  for (const [name, withTemplate, extra] of [
    ['native', true, {}],
    ['classic with an empty machine', false, { rulesFlavor: 'cc' as const }]
  ] as const) {
    it(`${name}: the copy has the announced type and side`, () => {
      const engine = new GameEngine();
      engine.loadLevel(level(withTemplate, extra));
      const standing = engine.getEntities().find((e) => e.x === MACHINE.x && e.y === MACHINE.y);
      const product = cloneProduct(engine, MACHINE.x, MACHINE.y, standing);
      expect(product).toEqual({ type: 'dirt_block', dirs: ['E'] });
      const before = new Set(engine.getEntities().map((e: RuntimeEntity) => e.uid));
      engine.attemptPlayerMove('S');
      const copies = engine.getEntities().filter((e) => !before.has(e.uid));
      expect(copies).toHaveLength(1);
      expect(copies[0].type).toBe(product?.type);
      const [dx, dy] = STEPS[product!.dirs[0]];
      expect({ x: copies[0].x, y: copies[0].y }).toEqual({ x: MACHINE.x + dx, y: MACHINE.y + dy });
    });
  }
});

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Runs the painter on a recording context: the filled triangles and every coordinate it used. */
function paint(dir: Direction, size: number, snap: boolean): { triangles: Point[][]; values: number[] } {
  const triangles: Point[][] = [];
  const values: number[] = [];
  let current: Point[] = [];
  const ctx = {
    save: () => undefined,
    restore: () => undefined,
    closePath: () => undefined,
    beginPath: () => (current = []),
    moveTo: (x: number, y: number) => (current.push({ x, y }), values.push(x, y)),
    lineTo: (x: number, y: number) => (current.push({ x, y }), values.push(x, y)),
    fill: () => triangles.push(current),
    fillRect: (x: number, y: number, w: number, h: number) => values.push(x, y, w, h),
    fillStyle: ''
  } as unknown as CanvasRenderingContext2D;
  paintCloneMachineMarks(ctx, game.palette, CELL_ORIGIN, CELL_ORIGIN, size, [dir], snap);
  return { triangles, values };
}

function luminance(colour: string): number {
  const hex = colour.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / CHANNEL_MAX;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

describe('clone machine marks', () => {
  for (const dir of ['N', 'E', 'S', 'W'] as const) {
    it(`puts the ${dir} arrow tip on that side, inside the cell`, () => {
      const size = SIZES[1];
      const { triangles } = paint(dir, size, false);
      expect(triangles).toHaveLength(2);
      const centre = CELL_ORIGIN + size / 2;
      const [dx, dy] = STEPS[dir];
      for (const [tip, ...base] of triangles) {
        const along = (p: Point): number => (p.x - centre) * dx + (p.y - centre) * dy;
        expect(along(tip)).toBeGreaterThan(size * 0.4);
        expect(along(tip)).toBeLessThanOrEqual(size / 2);
        for (const p of base) expect(along(p)).toBeLessThan(along(tip));
      }
    });
  }

  it('uses whole coordinates when snapping', () => {
    for (const size of SIZES) {
      expect(paint('N', size, true).values.every((v) => Number.isInteger(v))).toBe(true);
    }
  });

  it('writes no colour literal', () => {
    const source = readFileSync(new URL('./cloneMachineArt.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });

  it(`keeps its two colours at least ${MARK_CONTRAST}:1 apart in every style`, () => {
    for (const style of SELECTABLE_RENDER_STYLES) {
      const config = game.renderStylePalettes?.[style.id];
      const palette: Record<string, string> = config
        ? createRetroHdRecolour(config, game.renderStyleFamilies!).palette(game.palette)
        : game.palette;
      expect(palette.glyphInk).toBeDefined();
      expect(palette.hintGlyph).toBeDefined();
      expect(contrast(palette.glyphInk, palette.hintGlyph), style.id).toBeGreaterThanOrEqual(MARK_CONTRAST);
    }
  });
});

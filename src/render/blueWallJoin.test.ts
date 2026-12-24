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

/** Blue walls join into one mass without telling a real one from a fake one, or what a block hides. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn() }
}));

import { GameEngine } from '../core/GameEngine';
import type { CompiledLevel, GraphicsStyle } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { countCalls, createRecordedContext } from '../test/runewardTestContext';
import { PixelRenderer } from './PixelRenderer';
import type { PaintedAtlas, RasterCells } from './styles/painted/atlasTypes';
import { NEIGHBOUR, tileNeighbours, type TileNeighbours } from './tileNeighbours';

const GREY: ReadonlySet<string> = new Set(['wall']);
const BLUE: ReadonlySet<string> = new Set(['blue_wall_real', 'blue_wall_fake']);
const CASTERS: ReadonlySet<string> = new Set();
const CANVAS_SIZE = 240;
const TILE = 48;
const FRAME_MS = 16;
const STYLES: readonly GraphicsStyle[] = ['modern', 'runeward', 'runeward_dungeon', 'saga'];
const ALL_NEIGHBOURS = 255;

/** `b` real blue wall, `f` fake, `#` grey wall. The shape has straight runs, outer, inner and diagonal corners. */
const MAP = [
  '#########',
  '#.......#',
  '#.bbf.b.#',
  '#.fbb..f#',
  '#.bfb#bb#',
  '#...b...#',
  '#..f.b..#',
  '#.......#',
  '#########'
];
const TILES: Readonly<Record<string, string>> = { '#': 'wall', '.': 'floor', b: 'blue_wall_real', f: 'blue_wall_fake', '~': 'water' };

const terrainOf = (rows: readonly string[]): string[][] => rows.map((row) => [...row].map((c) => TILES[c]));

const swapped = (rows: readonly string[]): string[] => rows.map((row) => row.replace(/[bf]/g, (c) => (c === 'b' ? 'f' : 'b')));

describe('blue wall neighbours', () => {
  const terrain = terrainOf(['...', 'bbf', '.#.']);
  const mask = (x: number, y: number, isCovered?: (cx: number, cy: number) => boolean): number =>
    tileNeighbours(terrain, x, y, GREY, CASTERS, { tileIds: BLUE, isCovered }).wallMask;

  it('joins a blue cell to the blue and the grey walls around it', () => {
    expect(mask(1, 1)).toBe(NEIGHBOUR.W | NEIGHBOUR.E | NEIGHBOUR.S);
  });

  it('leaves grey and floor cells as they were', () => {
    for (const [x, y] of [[1, 2], [1, 0], [0, 2]] as const) {
      expect(mask(x, y)).toBe(tileNeighbours(terrain, x, y, GREY, CASTERS).wallMask);
    }
  });

  it('does not count a blue wall a block hides, nor join from under one', () => {
    expect(mask(1, 1, (x, y) => x === 2 && y === 1)).toBe(NEIGHBOUR.W | NEIGHBOUR.S);
    expect(mask(1, 1, (x, y) => x === 1 && y === 1)).toBe(NEIGHBOUR.S);
  });

  it('gives a blue cell the same mask whatever a block stands on', () => {
    const covered = (x: number, y: number): boolean => x === 1 && y === 0;
    const around = (above: string) => {
      const map = terrainOf([`.${above}.`, '.b.', '...']);
      const join = { tileIds: BLUE, isCovered: covered };
      return tileNeighbours(map, 1, 1, GREY, CASTERS, join).wallMask;
    };
    expect(around('#')).toBe(around('.'));
    expect(around('b')).toBe(around('.'));
  });

  it('leaves the mask of a grey cell beside a covered wall as it was', () => {
    const map = terrainOf(['.#.', '.#.', '...']);
    const join = { tileIds: BLUE, isCovered: (x: number, y: number) => x === 1 && y === 0 };
    expect(tileNeighbours(map, 1, 1, GREY, CASTERS, join).wallMask).toBe(NEIGHBOUR.N);
  });
});

/** Painted cells that record their name in place of pixels. */
function stubAtlas(): PaintedAtlas {
  const cells: RasterCells = {
    version: '1',
    has: () => true,
    draw: (ctx, name, x, y, size) => {
      ctx.drawImage({ label: `cell:${name}` } as unknown as CanvasImageSource, x, y, size, size);
      return true;
    }
  };
  return {
    cells,
    ready: true,
    load: () => Promise.resolve(true),
    loadHeroes: () => Promise.resolve(true),
    releaseCells: () => undefined,
    setOnArrival: () => undefined
  };
}

function level(rows: readonly string[], blocks: readonly { x: number; y: number }[] = []): CompiledLevel {
  return {
    id: 'blue-scene',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { x: 1, y: 7, dir: 'S' },
    terrain: terrainOf(rows),
    items: rows.map((row) => [...row].map(() => null)),
    entities: blocks.map((at, index) => ({ id: `block_${index}`, type: 'dirt_block', x: at.x, y: at.y })),
    trapLinks: [],
    cloneLinks: []
  } as unknown as CompiledLevel;
}

describe('blue walls in a played scene', () => {
  let recorded: string[][] = [];
  let now = 0;

  const context = (): CanvasRenderingContext2D => {
    const { ctx, lines } = createRecordedContext();
    recorded.push(lines);
    return ctx;
  };
  const canvas = (): HTMLCanvasElement => {
    const ctx = context();
    const made = { width: CANVAS_SIZE, height: CANVAS_SIZE, getContext: () => ctx };
    (ctx as unknown as Record<string, unknown>).canvas = { width: CANVAS_SIZE, height: CANVAS_SIZE };
    return made as unknown as HTMLCanvasElement;
  };

  beforeEach(() => {
    loadTestConfigs();
    now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += FRAME_MS));
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    vi.stubGlobal('document', { createElement: canvas });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function play(style: GraphicsStyle, rows: readonly string[], blocks: readonly { x: number; y: number }[] = []) {
    recorded = [];
    now = 0;
    const engine = new GameEngine();
    engine.loadLevel(level(rows, blocks));
    const renderer = new PixelRenderer();
    renderer.setStyle(style);
    renderer.setThemeId('cyber_neon');
    renderer.setPaintedAtlases({ dungeon: stubAtlas(), saga: stubAtlas() });
    renderer.setViewportTiles(rows.length);
    const paint = renderer.drawTile.bind(renderer);
    const drawTile = vi.spyOn(renderer, 'drawTile');
    /** Wall and shadow masks of the animated pass, copied at call time: it hands the same object to every cell. */
    const animated = new Map<string, string>();
    drawTile.mockImplementation((...args) => {
      const nb = args[8];
      if (args[7] === 'animated' && nb) animated.set(`${nb.cx},${nb.cy}`, `${nb.wallMask}/${nb.shadowMask}`);
      paint(...args);
    });
    renderer.renderViewport(canvas().getContext('2d') as CanvasRenderingContext2D, engine);
    const blue = new Map<string, number>();
    /** Wall and shadow masks of every cell of the terrain pass that is not a blue wall. */
    const others = new Map<string, string>();
    for (const call of drawTile.mock.calls) {
      const nb = call[8] as TileNeighbours | undefined;
      if (!nb) continue;
      if (BLUE.has(call[1])) blue.set(`${nb.cx},${nb.cy}`, nb.wallMask);
      else if (call[7] === 'static' && nb.cx !== undefined) others.set(`${nb.cx},${nb.cy}`, `${nb.wallMask}/${nb.shadowMask}`);
    }
    return { lines: recorded.map((lines) => lines.join('\n')), blue, others, animated };
  }

  for (const style of STYLES) {
    it(`${style}: swapping real and fake changes no draw call`, () => {
      const real = play(style, MAP);
      const fake = play(style, swapped(MAP));
      const masks = [...real.blue.values()];
      expect(masks.length).toBeGreaterThan(0);
      expect(masks.some((mask) => (mask & (NEIGHBOUR.NE | NEIGHBOUR.SE | NEIGHBOUR.SW | NEIGHBOUR.NW)) !== 0)).toBe(true);
      expect(new Set(masks).size).toBeGreaterThan(3);
      // Surrounded by blue walls only: every bit of this mask comes from the blue join.
      expect(real.blue.get('3,3')).toBe(ALL_NEIGHBOURS);
      expect(fake.lines).toEqual(real.lines);
    });
  }

  it('does not join a blue wall to one hidden under a block', () => {
    const blocks = [{ x: 4, y: 3 }];
    const covered = play('modern', MAP, blocks).blue;
    const floored = play('modern', MAP.map((row, y) => (y === 3 ? `${row.slice(0, 4)}.${row.slice(5)}` : row)), blocks).blue;
    expect(covered.get('3,3')).toBe(floored.get('3,3'));
    expect(covered.get('3,3')).not.toBe(play('modern', MAP).blue.get('3,3'));
  });

  describe('a grey wall under a block', () => {
    // The grey wall inside the map, and the same map with floor in its place.
    const hidden = { x: 5, y: 4 };
    const bared = MAP.map((row, y) => (y === hidden.y ? `${row.slice(0, hidden.x)}.${row.slice(hidden.x + 1)}` : row));

    it('saga: gives every cell the neighbourhood that floor would give', () => {
      const covered = play('saga', MAP, [hidden]);
      const floored = play('saga', bared, [hidden]);
      expect(covered.others.size).toBeGreaterThan(0);
      expect(covered.others).toEqual(floored.others);
      expect(covered.blue).toEqual(floored.blue);
      expect(covered.others).not.toEqual(play('saga', MAP).others);
    });

    it('saga: gives the animated cells south and east of it the masks that floor would give', () => {
      const watered = (rows: readonly string[]): string[] => rows.map((row, y) => {
        if (y === hidden.y) return `${row.slice(0, hidden.x + 1)}~${row.slice(hidden.x + 2)}`;
        return y === hidden.y + 1 ? `${row.slice(0, hidden.x)}~${row.slice(hidden.x + 1)}` : row;
      });
      const cells = [`${hidden.x},${hidden.y + 1}`, `${hidden.x + 1},${hidden.y}`];
      const covered = play('saga', watered(MAP), [hidden]).animated;
      const floored = play('saga', watered(bared), [hidden]).animated;
      const open = play('saga', watered(MAP)).animated;
      for (const cell of cells) {
        expect(covered.get(cell), cell).toBeDefined();
        expect(covered.get(cell), cell).toBe(floored.get(cell));
        expect(covered.get(cell), cell).not.toBe(open.get(cell));
      }
    });

    it('runeward_dungeon: still counts it for the cells around', () => {
      const covered = play('runeward_dungeon', MAP, [hidden]).others;
      const bare = play('runeward_dungeon', MAP).others;
      for (const [cell, masks] of bare) expect(covered.get(cell), cell).toBe(masks);
      expect(covered).not.toEqual(play('runeward_dungeon', bared, [hidden]).others);
    });
  });

  it('modern: the blue drawing follows the mask, alike for real and fake', () => {
    const draw = (tileId: string, wallMask: number): string => {
      const renderer = new PixelRenderer();
      renderer.setStyle('modern');
      renderer.setThemeId('cyber_neon');
      const { ctx, lines } = createRecordedContext();
      renderer.drawTile(ctx, tileId, 0, 0, TILE, false, true, 'static', { wallMask, shadowMask: 0, hash: 0 });
      return lines.join('\n');
    };
    const masks = [0, NEIGHBOUR.E | NEIGHBOUR.W, ALL_NEIGHBOURS, ALL_NEIGHBOURS & ~NEIGHBOUR.NE];
    const drawings = masks.map((mask) => draw('blue_wall_real', mask));
    expect(new Set(drawings).size).toBe(masks.length);
    expect(masks.map((mask) => draw('blue_wall_fake', mask))).toEqual(drawings);
  });

  it('runeward: a lone cell keeps its one frame, a buried one keeps a faint frame and no edge', () => {
    const draw = (wallMask: number): string[] => {
      const renderer = new PixelRenderer();
      renderer.setStyle('runeward');
      const { ctx, lines } = createRecordedContext();
      renderer.drawTile(ctx, 'blue_wall_real', 0, 0, TILE, false, true, 'all', { wallMask, shadowMask: 0, hash: 0 });
      return lines;
    };
    expect(countCalls(draw(0), 'strokeRect')).toBe(1);
    const buried = draw(ALL_NEIGHBOURS);
    expect(countCalls(buried, 'strokeRect')).toBe(1);
    expect(countCalls(buried, 'moveTo')).toBe(countCalls(draw(ALL_NEIGHBOURS & ~NEIGHBOUR.NE), 'moveTo') - 1);
  });
});

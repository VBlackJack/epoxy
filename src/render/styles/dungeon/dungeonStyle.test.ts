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

/// <reference types="node" />

/** The painted ground of the dungeon style: its sheets, their loading, and where the renderer uses them. */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn() }
}));

import { ConfigRegistry } from '../../../config/ConfigRegistry';
import type { GraphicsStyle } from '../../../core/types';
import { loadTestConfigs } from '../../../test/loadTestConfigs';
import { countCalls, createRecordedContext } from '../../../test/runewardTestContext';
import { PixelRenderer } from '../../PixelRenderer';
import { CC2_ENTITY_ITEM_ART, CC2_ITEM_VARIANTS } from '../../cc2Variants';
import { addLight, type FxEnv } from '../../pixelFxArt';
import { resolveRenderSettings } from '../../renderSettings';
import { isRunewardArtValid } from '../runeward/runewardArtGuard';
import { RUNEWARD_PAINTERS, type RunewardPaintEnv, type RunewardPainters } from '../runeward/runewardTiles';
import { PAINTED_KITS } from '../painted/kits';
import { composePaintedPainters, IRON_BAR } from '../painted/painters';
import { DUNGEON_BIOMES, findGraphicsConfigErrors, resolveDungeonBiome } from '../../renderSettings';
import { NEIGHBOUR, neighbourMask, type TileNeighbours } from '../../tileNeighbours';
import type { AtlasManifest, PaintedAtlas, RasterCells } from '../painted/atlasTypes';
import biomes from './assets/biomes.json';
import heroes from './assets/heroes.json';
import slimes from './assets/slimes.json';
import extras from './assets/extras.json';
import terrain from './assets/terrain.json';
import { WALL_FRONT_SHARE, WALL_RELIEF, wallLift, wallLight } from '../painted/surface';
import { createPaintedAtlasFrom, RasterAtlasLoader, RasterCellCache, type AtlasImage, type PaintedSheets } from '../painted/rasterAtlas';

const DIR = dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = resolve(DIR, '../../..');
const WEIGHT_CAP = 900_000;
const GUTTER = 4;
const HERO_POSES = 12;
const TILE = 48;
const STYLE: GraphicsStyle = 'runeward_dungeon';
/** Mean colour of the painted liquids, read off the drawn tiles in a browser. */
const PAINTED_MEANS = { water: [10, 68, 77], lava: [139, 69, 29], forcePlate: [71, 68, 59] } as const;
const MIN_COLOUR_DISTANCE = 60;
const MIN_EDGE_CONTRAST = 3;
const MIN_TOP_CONTRAST = 1.6;
const MIN_NARROW_TOP_CONTRAST = 1.2;

const composeDungeonPainters = (cells: RasterCells): RunewardPainters => composePaintedPainters(cells, PAINTED_KITS.dungeon);

const SHEETS = {
  terrain: { url: 'sheets/terrain.webp', manifest: terrain },
  biomes: { url: 'sheets/biomes.webp', manifest: biomes },
  heroes: { url: 'sheets/heroes.webp', manifest: heroes }
} satisfies PaintedSheets;

function images(failing: () => readonly string[] = () => []): () => AtlasImage {
  return () => {
    const image: AtlasImage = {
      src: '',
      decode: () => (failing().includes(image.src) ? Promise.reject(new Error('bad')) : Promise.resolve())
    };
    return image;
  };
}

/** Cells that record their name in place of pixels, and an atlas over them that a test can switch and bump. */
function stubAtlas(): PaintedAtlas & { ready: boolean; bump(): void } {
  let version = 1;
  const cells: RasterCells = {
    get version() {
      return String(version);
    },
    has: () => true,
    draw: (ctx, name, x, y, size, options) => {
      ctx.drawImage({ label: `cell:${name}` } as unknown as CanvasImageSource, options?.column ?? 0, options?.row ?? 0, x, y, size, size, 0, 0);
      return true;
    }
  };
  return {
    cells,
    ready: true,
    bump: () => {
      version += 1;
    },
    load: () => Promise.resolve(true),
    loadHeroes: () => Promise.resolve(true),
    releaseCells: () => undefined,
    setOnArrival: () => undefined
  };
}

const PLAIN: TileNeighbours = { wallMask: 0, shadowMask: 0, hash: 7, cx: 2, cy: 3 };

function renderer(atlas: PaintedAtlas | null, theme = 'cyber_neon'): PixelRenderer {
  const made = new PixelRenderer();
  made.setStyle(STYLE);
  made.setThemeId(theme);
  if (atlas) made.setPaintedAtlases({ dungeon: atlas });
  return made;
}

function drawn(of: PixelRenderer, tileId: string, nb: TileNeighbours = PLAIN, pass: 'all' | 'static' | 'animated' = 'all'): string[] {
  const { ctx, lines } = createRecordedContext();
  of.drawTile(ctx, tileId, 0, 0, TILE, false, true, pass, nb);
  return lines;
}

const cellNames = (lines: readonly string[]): string[] => lines.flatMap((line) => /^drawImage\(cell:([a-zA-Z0-9_]+)/.exec(line)?.[1] ?? []);

function luminanceOf(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

const rgb = (hex: string): number[] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

describe('dungeon sheets', () => {
  const manifests: readonly AtlasManifest[] = [terrain, biomes, heroes];

  it('keeps every cell inside its sheet with a gutter between neighbours', () => {
    for (const manifest of manifests) {
      const boxes = Object.entries(manifest.cells).map(([name, [x, y, span = 1]]) => ({ name, x, y, side: span * manifest.cell }));
      expect(boxes.length).toBeGreaterThan(0);
      for (const box of boxes) {
        expect(box.x, box.name).toBeGreaterThanOrEqual(GUTTER);
        expect(box.y, box.name).toBeGreaterThanOrEqual(GUTTER);
        expect(box.x + box.side + GUTTER, box.name).toBeLessThanOrEqual(manifest.width);
        expect(box.y + box.side + GUTTER, box.name).toBeLessThanOrEqual(manifest.height);
      }
      for (const [at, a] of boxes.entries()) {
        for (const b of boxes.slice(at + 1)) {
          const apart = a.x + a.side + 2 * GUTTER <= b.x || b.x + b.side + 2 * GUTTER <= a.x || a.y + a.side + 2 * GUTTER <= b.y || b.y + b.side + 2 * GUTTER <= a.y;
          expect(apart, `${a.name} ${b.name}`).toBe(true);
        }
      }
    }
  });

  it('holds every cell the ground is painted with, and twelve poses per hero', () => {
    const shared = ['water', 'lava', 'ice', 'force_plate'];
    for (const name of shared) expect(Object.keys(terrain.cells)).toContain(name);
    for (const biome of DUNGEON_BIOMES) {
      const sheet = biome === 'crypt' ? terrain : biomes;
      for (const part of ['floor', 'wall_top', 'wall_front']) expect(Object.keys(sheet.cells)).toContain(`${biome}_${part}`);
    }
    const poses = new Map<string, number>();
    for (const name of Object.keys(heroes.cells)) {
      const hero = name.replace(/_[NSEW]\d$/, '');
      poses.set(hero, (poses.get(hero) ?? 0) + 1);
    }
    expect([...poses.values()].every((count) => count === HERO_POSES)).toBe(true);
  });

  it('stays under the weight cap', () => {
    const bytes = readdirSync(join(DIR, 'assets'))
      .filter((file) => file.endsWith('.webp'))
      .reduce((total, file) => total + statSync(join(DIR, 'assets', file)).size, 0);
    expect(bytes).toBeGreaterThan(0);
    expect(bytes).toBeLessThanOrEqual(WEIGHT_CAP);
  });
});

describe('dungeon loading', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reports a failed sheet and tries it again, announcing the arrival once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let failing: string[] = [SHEETS.terrain.url];
    const onReady = vi.fn();
    const loader = new RasterAtlasLoader(SHEETS.terrain.url, terrain, images(() => failing), onReady);
    await loader.load();
    expect([loader.ready, loader.version]).toEqual([false, 0]);
    expect(warn).toHaveBeenCalledTimes(1);
    failing = [];
    await loader.load();
    await loader.load();
    expect([loader.ready, loader.version]).toEqual([true, 1]);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('gives up where images do not exist', async () => {
    const factory = vi.fn(() => undefined);
    const loader = new RasterAtlasLoader(SHEETS.terrain.url, terrain, factory);
    await loader.load();
    await loader.load();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(loader.ready).toBe(false);
  });

  it('shows nothing until terrain and biomes have both settled', async () => {
    const arrived = vi.fn();
    const atlas = createPaintedAtlasFrom(SHEETS, images());
    atlas.setOnArrival(arrived);
    expect([atlas.ready, atlas.cells.has('crypt_floor')]).toEqual([false, false]);
    await expect(atlas.load()).resolves.toBe(true);
    await atlas.load();
    expect([atlas.ready, atlas.cells.has('frost_floor')]).toEqual([true, true]);
    expect(arrived).toHaveBeenCalledTimes(1);
  });

  it('plays on the crypt when only the biome sheet fails, and takes the biomes later', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let failing: string[] = [SHEETS.biomes.url];
    const arrived = vi.fn();
    const atlas = createPaintedAtlasFrom(SHEETS, images(() => failing));
    atlas.setOnArrival(arrived);
    await expect(atlas.load()).resolves.toBe(false);
    expect([atlas.ready, atlas.cells.has('crypt_floor'), atlas.cells.has('frost_floor')]).toEqual([true, true, false]);
    failing = [];
    await expect(atlas.load()).resolves.toBe(true);
    expect(atlas.cells.has('frost_floor')).toBe(true);
    expect(arrived).toHaveBeenCalledTimes(2);
  });

  it('reuses a scaled cell for the same part of a texture wherever the tile is', async () => {
    const loader = new RasterAtlasLoader(SHEETS.terrain.url, terrain, images());
    await loader.load();
    const made = vi.fn(() => ({ getContext: () => ({ drawImage: () => undefined }) }) as unknown as HTMLCanvasElement);
    const cache = new RasterCellCache([loader], made);
    const { ctx } = createRecordedContext();
    const span = terrain.cells.crypt_floor[2];
    for (let column = -span; column < span * 3; column += 1) cache.draw(ctx, 'crypt_floor', 0, 0, TILE, { column, row: 0 });
    expect(made).toHaveBeenCalledTimes(span);
  });
});

describe('dungeon style in the renderer', () => {
  beforeEach(() => loadTestConfigs());

  it('draws plainly, with its own colours, while the art is not there', () => {
    const waiting = stubAtlas();
    waiting.ready = false;
    for (const tileId of ['floor', 'wall', 'water', 'fire', 'ice', 'ice_nw', 'force_e', 'blue_wall_real']) {
      const lines = drawn(renderer(waiting), tileId);
      expect(cellNames(lines), tileId).toEqual([]);
      expect(lines, tileId).toEqual(drawn(renderer(null), tileId));
    }
  });

  it('paints the ground of the biome of the theme', () => {
    const atlas = stubAtlas();
    const themes = { cyber_neon: 'crypt', arctic_lab: 'frost', magma_core: 'forge', lynx_lcd: 'ruins' };
    for (const [theme, biome] of Object.entries(themes)) {
      const of = renderer(atlas, theme);
      expect(cellNames(drawn(of, 'floor'))).toContain(`${biome}_floor`);
      expect(cellNames(drawn(of, 'wall'))).toEqual(expect.arrayContaining([`${biome}_wall_top`, `${biome}_wall_front`]));
      expect(cellNames(drawn(of, 'wall', { ...PLAIN, wallMask: NEIGHBOUR.S }))).not.toContain(`${biome}_wall_front`);
    }
    expect(cellNames(drawn(renderer(atlas), 'water'))).toContain('water');
    expect(cellNames(drawn(renderer(atlas), 'fire'))).toContain('lava');
    expect(cellNames(drawn(renderer(atlas), 'ice'))).toContain('ice');
    expect(cellNames(drawn(renderer(atlas), 'force_e'))).toContain('force_plate');
  });

  it('gives no secret away', () => {
    const of = renderer(stubAtlas());
    for (const shadowMask of [0, NEIGHBOUR.N]) {
      const nb = { ...PLAIN, shadowMask };
      expect(drawn(of, 'invisible_wall', nb)).toEqual(drawn(of, 'floor', nb));
      expect(drawn(of, 'appearing_wall', nb)).toEqual(drawn(of, 'floor', nb));
      expect(drawn(of, 'blue_wall_real', nb)).toEqual(drawn(of, 'blue_wall_fake', nb));
    }
  });

  it('changes what it looks like when a sheet arrives', () => {
    const atlas = stubAtlas();
    atlas.ready = false;
    const of = renderer(atlas);
    const before = of.getAppearanceKey();
    atlas.ready = true;
    const arrived = of.getAppearanceKey();
    expect(arrived).not.toBe(before);
    atlas.bump();
    expect(of.getAppearanceKey()).not.toBe(arrived);
  });

  it('gives the editor the surroundings of a cell only for painted art', () => {
    const map = [
      ['wall', 'wall'],
      ['floor', 'wall']
    ];
    expect(renderer(stubAtlas()).editorNeighbours(map, 0, 1)).toMatchObject({ cx: 0, cy: 1, shadowMask: expect.any(Number) });
    const other = new PixelRenderer();
    other.setStyle('runeward');
    expect(other.editorNeighbours(map, 0, 1)).toBeUndefined();
  });

  it('casts one wall shadow over a moving liquid and opens it with an opaque base', () => {
    const of = renderer(stubAtlas());
    const nb = { ...PLAIN, shadowMask: NEIGHBOUR.N };
    const shade = `fillStyle = ${JSON.stringify(ConfigRegistry.getGame().runewardArtVariants!.dungeon.shadow.color)}`;
    for (const [tileId, cell] of [['water', 'water'], ['fire', 'lava']]) {
      const moving = drawn(of, tileId, nb, 'animated');
      expect(cellNames(moving).filter((name) => name === cell)).toHaveLength(2);
      const shadows = moving.filter((line) => line.startsWith('createLinearGradient') || line === shade).length;
      const still = drawn(of, tileId, nb, 'static').filter((line) => line.startsWith('createLinearGradient') || line === shade).length;
      expect(still).toBeGreaterThan(0);
      expect(shadows).toBe(still);
    }
  });

  it('keeps force floors apart from the painted liquids', () => {
    for (const liquid of [PAINTED_MEANS.water, PAINTED_MEANS.lava]) {
      const gap = Math.hypot(...liquid.map((value, at) => value - PAINTED_MEANS.forcePlate[at]));
      expect(gap).toBeGreaterThanOrEqual(MIN_COLOUR_DISTANCE);
      const arrow = rgb(ConfigRegistry.getGame().runewardArtVariants!.dungeon.force.arrow);
      expect(Math.hypot(...liquid.map((value, at) => value - arrow[at]))).toBeGreaterThanOrEqual(MIN_COLOUR_DISTANCE);
    }
  });

  it('keeps thin walls readable on the four floors', () => {
    const iron = luminanceOf(ConfigRegistry.getGame().runewardArtVariants!.dungeon.device.thinWall!.base);
    const floors = DUNGEON_BIOMES.map((biome) => (biome === 'crypt' ? terrain : biomes).luminance as Record<string, number>).map(
      (sheet, at) => sheet[`${DUNGEON_BIOMES[at]}_floor`]
    );
    for (const floor of floors) expect(contrast(iron, floor)).toBeGreaterThanOrEqual(MIN_EDGE_CONTRAST);
  });

  it('lights a lone wall apart from the four floors and leaves the inside of a mass darker than them', () => {
    const encode = (light: number): number => (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055);
    const decode = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    expect(WALL_RELIEF.blend).toBe('color-dodge');
    // The centre of the top of a lone wall, above its front, then the middle of a wall one cell wide running north-south.
    const lights = [wallLight(0, 0.5, (1 - WALL_FRONT_SHARE) / 2), wallLight(NEIGHBOUR.N | NEIGHBOUR.S, 0.5, 0.5)];
    for (const biome of DUNGEON_BIOMES) {
      const sheet = (biome === 'crypt' ? terrain : biomes).luminance as Record<string, number>;
      const floor = sheet[`${biome}_floor`];
      const grey = encode(sheet[`${biome}_wall_top`]);
      const channels = /\((\d+), (\d+), (\d+)\)/.exec(wallLift(biome))!.slice(1).map((part) => Number(part) / 255);
      const [lone, narrow] = lights.map((light) => {
        const [r, g, b] = channels.map((added) => decode((1 - light) * grey + light * Math.min(1, grey / (1 - added))));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      });
      expect(narrow, biome).toBeGreaterThan(floor);
      expect(contrast(narrow, floor), biome).toBeGreaterThanOrEqual(MIN_NARROW_TOP_CONTRAST);
      expect(lone, biome).toBeGreaterThan(floor);
      expect(contrast(lone, floor), biome).toBeGreaterThanOrEqual(MIN_TOP_CONTRAST);
      // Nothing is laid over a cell surrounded by walls: it keeps the painted tone.
      expect(sheet[`${biome}_wall_top`], biome).toBeLessThan(floor);
      expect(contrast(sheet[`${biome}_wall_top`], floor), biome).toBeGreaterThanOrEqual(MIN_TOP_CONTRAST);
    }
  });

  it('lights a wall from its open sides only, inner corners included', () => {
    const enclosed = 255;
    for (const [x, y] of [[0, 0], [0.5, 0.5], [1, 1]]) expect(wallLight(enclosed, x, y)).toBe(0);
    const corner = enclosed & ~NEIGHBOUR.NE;
    expect(wallLight(corner, 1, 0)).toBe(1);
    expect(wallLight(corner, 0, 1)).toBe(0);
    const west = enclosed & ~NEIGHBOUR.W;
    expect(wallLight(west, 0, 0.3)).toBe(1);
    expect(wallLight(west, 0.4, 0.3)).toBeGreaterThan(wallLight(west, 0.7, 0.3));
    expect(wallLight(west, 1, 0.3)).toBe(0);
  });

  it('shows no seam between two walls, whatever stands around them', () => {
    const size = 6;
    let seed = 1;
    const chance = (): boolean => (seed = (seed * 48271) % 2147483647) % 3 === 0;
    for (let round = 0; round < 40; round += 1) {
      const map = Array.from({ length: size }, () => Array.from({ length: size }, () => (chance() ? 'floor' : 'wall')));
      const mask = (x: number, y: number): number => neighbourMask(map, x, y, new Set(['wall']), true);
      for (let y = 0; y < size - 1; y += 1) {
        for (let x = 0; x < size - 1; x += 1) {
          if (map[y][x] !== 'wall') continue;
          for (const at of [0, 0.2, 0.45, 0.58, 0.8, 1]) {
            if (map[y][x + 1] === 'wall') expect(wallLight(mask(x, y), 1, at)).toBeCloseTo(wallLight(mask(x + 1, y), 0, at), 6);
            if (map[y + 1][x] === 'wall') expect(wallLight(mask(x, y), at, 1)).toBeCloseTo(wallLight(mask(x, y + 1), at, 0), 6);
          }
        }
      }
    }
  });

  it('draws thin walls as iron bars, readable and thinner than a wall', () => {
    const floors = DUNGEON_BIOMES.map((biome) => ((biome === 'crypt' ? terrain : biomes).luminance as Record<string, number>)[`${biome}_floor`]);
    for (const floor of floors) {
      expect(Math.max(contrast(luminanceOf(IRON_BAR.body), floor), contrast(luminanceOf(IRON_BAR.outline), floor))).toBeGreaterThanOrEqual(MIN_EDGE_CONTRAST);
    }
    expect(luminanceOf(IRON_BAR.body)).toBeLessThan(luminanceOf(dungeonArt().device.thinWall!.base));
    expect(IRON_BAR.thickness).toBeLessThanOrEqual(0.2);
    const lines = drawn(renderer(stubAtlas()), 'thin_wall_n');
    for (const colour of [IRON_BAR.outline, IRON_BAR.body, dungeonArt().device.thinWall!.base]) {
      expect(lines).toContain(`fillStyle = ${JSON.stringify(colour)}`);
    }
  });

  it('draws a thin wall kept as cell edges with the same iron as the thin wall tile', () => {
    const { ctx, lines } = createRecordedContext();
    renderer(stubAtlas()).drawPanelBars(ctx, ['N'], 0, 0, TILE);
    for (const colour of [IRON_BAR.outline, IRON_BAR.body, dungeonArt().device.thinWall!.base]) {
      expect(lines).toContain(`fillStyle = ${JSON.stringify(colour)}`);
    }
  });

  it('keeps thin walls as translucent as the caller asks', () => {
    const { ctx, lines } = createRecordedContext();
    ctx.globalAlpha = 0.5;
    renderer(stubAtlas()).drawTile(ctx, 'thin_wall_n', 0, 0, TILE, false, true, 'all', PLAIN);
    const alphas = lines.filter((line) => line.startsWith('globalAlpha = ')).map((line) => Number(line.slice('globalAlpha = '.length)));
    expect(alphas.length).toBeGreaterThan(0);
    expect(Math.max(...alphas)).toBeLessThanOrEqual(0.5);
  });

  it('moves the swirl of a teleporter and the light of the stairs, and freezes them under reduced motion', () => {
    for (const tileId of ['teleport', 'teleport_red', 'exit']) {
      const frame = (timeTick: number, reduced: boolean, pass: 'static' | 'animated' = 'animated'): string => {
        const of = renderer(stubAtlas());
        (of as unknown as { timeTick: number }).timeTick = timeTick;
        of.setReducedMotion(reduced);
        const { ctx, lines } = createRecordedContext();
        ctx.globalAlpha = 1;
        of.drawTile(ctx, tileId, 0, 0, TILE, false, true, pass, PLAIN);
        return lines.join();
      };
      expect(frame(400, false), tileId).not.toBe(frame(0, false));
      expect(frame(400, true), tileId).toBe(frame(0, true));
      expect(frame(400, false, 'static'), tileId).toBe(frame(0, false, 'static'));
    }
  });

  it('raises a lone wall and leaves no edge inside a wall mass', () => {
    const of = renderer(stubAtlas());
    const fills = (tileId: string, wallMask: number): string[] => drawn(of, tileId, { ...PLAIN, wallMask });
    const all = NEIGHBOUR.N | NEIGHBOUR.E | NEIGHBOUR.S | NEIGHBOUR.W;
    const set = (colour: string): string => `fillStyle = ${JSON.stringify(colour)}`;
    for (const tileId of ['wall', 'blue_wall_real']) {
      const lift = tileId === 'wall' ? WALL_RELIEF.lift : WALL_RELIEF.blueLift;
      for (const colour of [lift, WALL_RELIEF.light, WALL_RELIEF.side, WALL_RELIEF.front]) {
        expect(fills(tileId, 0), tileId).toContain(set(colour));
      }
      const inside = fills(tileId, all);
      expect(inside).toContain(set(lift));
      expect(inside).not.toContain(set(WALL_RELIEF.front));
      expect(inside.filter((line) => line.startsWith('fillRect(0, 0, 4.32'))).toEqual([]);
    }
  });

  it('casts the shadow of a west wall on the floor, and on the hidden walls alike', () => {
    const of = renderer(stubAtlas());
    const west = { ...PLAIN, shadowMask: NEIGHBOUR.W };
    expect(drawn(of, 'floor', west)).not.toEqual(drawn(of, 'floor'));
    expect(drawn(of, 'invisible_wall', west)).toEqual(drawn(of, 'floor', west));
    expect(drawn(of, 'appearing_wall', west)).toEqual(drawn(of, 'floor', west));
  });

  it('frees the scaled cells when the style is left', () => {
    const atlas = stubAtlas();
    const release = vi.spyOn(atlas, 'releaseCells');
    const of = renderer(atlas);
    of.setStyle(STYLE);
    expect(release).not.toHaveBeenCalled();
    of.setStyle('modern');
    expect(release).toHaveBeenCalledTimes(1);
    of.setStyle('runeward');
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('makes a scaled cell again after they are freed', async () => {
    const made = vi.fn(() => ({ getContext: () => ({ drawImage: () => undefined }) }) as unknown as HTMLCanvasElement);
    const atlas = createPaintedAtlasFrom(SHEETS, images(), made);
    await atlas.load();
    const { ctx } = createRecordedContext();
    atlas.cells.draw(ctx, 'ice', 0, 0, TILE);
    atlas.releaseCells();
    atlas.cells.draw(ctx, 'ice', 0, 0, TILE);
    expect(made).toHaveBeenCalledTimes(2);
  });

  it('draws no tile like the painted floor but the hidden walls', () => {
    const of = renderer(stubAtlas());
    const floor = drawn(of, 'floor');
    const alike = Object.keys(composeDungeonPainters(cellsThatHold(true)).tiles).filter(
      (id) => drawn(of, id).join() === floor.join()
    );
    expect(alike.sort()).toEqual(['appearing_wall', 'floor', 'invisible_wall']);
  });

  it('gives every theme a biome and falls back to the crypt', () => {
    const game = ConfigRegistry.getGame();
    for (const theme of Object.keys(game.themes ?? {})) expect(Object.keys(game.graphics!.dungeonBiomes!)).toContain(theme);
    expect(resolveDungeonBiome(game.graphics, 'no_such_theme')).toBe('crypt');
    const bad = { ...game.graphics!, dungeonBiomes: { cyber_neon: 'swamp' } };
    expect(findGraphicsConfigErrors(bad, game.palette, new Set(), new Set())).toContain('dungeonBiomes.cyber_neon: unknown biome swamp');
  });
});

/** Cells that all exist, or none of them, logging what is drawn like the atlas stub. */
function cellsThatHold(usable: boolean): RasterCells {
  const all = stubAtlas().cells;
  return {
    version: '1',
    has: () => usable,
    draw: (ctx, name, x, y, size, options) => usable && all.draw(ctx, name, x, y, size, options)
  };
}

const dungeonArt = () => ConfigRegistry.getGame().runewardArtVariants!.dungeon;
const paintEnv = (): RunewardPaintEnv => ({ timeTick: 0, signalPowered: false, reducedMotion: true, cache: new Map(), art: dungeonArt() });
const FACINGS = ['S', 'N', 'W', 'E'] as const;
const MIRRORS = ['mirror_chip', 'mirror_melinda'];
/** Optional cells the painters know but Dungeon has no picture for: each keeps its code drawing. */
const UNPAINTED_OPTIONAL_CELLS = [
  'sand', 'steel_wall',
  ...['skitter', 'rover'].flatMap((name) => ['S', 'N', 'W', 'E'].map((dir) => `${name}_${dir}`))
];

type Kind = 'tiles' | 'items' | 'entities';

/** The calls one painter of a table makes on the cell at the origin. */
function painted(tables: RunewardPainters, kind: Kind, id: string, dir: (typeof FACINGS)[number] = 'S'): string[] {
  const { ctx, lines } = createRecordedContext();
  if (kind === 'tiles') tables.tiles[id](ctx, 0, 0, TILE, 'all', PLAIN, paintEnv(), false, false);
  else if (kind === 'items') tables.items[id](ctx, 0, 0, TILE, paintEnv());
  else tables.entities[id](ctx, dir, 0, 0, TILE, paintEnv());
  return lines;
}

/** The cells drawn over the ground. */
const objectCells = (lines: readonly string[]): string[] => cellNames(lines).filter((name) => !name.startsWith('crypt_'));

describe('dungeon objects, items and creatures', () => {
  beforeEach(() => loadTestConfigs());

  const composed = (): RunewardPainters => composeDungeonPainters(cellsThatHold(true));

  it('is what the renderer draws with once the art is there', () => {
    const of = renderer(stubAtlas());
    const { ctx, lines } = createRecordedContext();
    of.drawItem(ctx, 'chip', 0, 0, TILE);
    of.drawEntity(ctx, 'glider', 'W', 0, 0, TILE);
    of.drawTile(ctx, 'door_red', 0, 0, TILE, false, true, 'all', PLAIN);
    expect(cellNames(lines)).toEqual(['chip', 'glider_W', 'door_red']);
  });

  it('keeps a painter for every Runeward id but the mirror players, which show the chosen hero', () => {
    const tables = composed();
    for (const kind of ['tiles', 'items', 'entities'] as const) {
      const expected = Object.keys(RUNEWARD_PAINTERS[kind]).filter((id) => !MIRRORS.includes(id));
      expect(Object.keys(tables[kind]).sort()).toEqual(expected.sort());
    }
    expect(tables.animatedTiles).toBe(RUNEWARD_PAINTERS.animatedTiles);
  });

  it('names only cells the terrain sheet holds, four for every creature', () => {
    const tables = composed();
    const names = new Set<string>();
    for (const kind of ['tiles', 'items', 'entities'] as const) {
      for (const id of Object.keys(tables[kind])) {
        for (const dir of FACINGS) for (const name of objectCells(painted(tables, kind, id, dir))) names.add(name);
      }
    }
    const known = [...Object.keys(terrain.cells), ...Object.keys(slimes.cells), ...Object.keys(extras.cells), ...UNPAINTED_OPTIONAL_CELLS];
    for (const name of names) expect(known).toContain(name);
    for (const name of Object.keys(terrain.cells)) {
      const facing = /^(.*)_[SNWE]$/.exec(name);
      if (facing) for (const dir of FACINGS) expect(names).toContain(`${facing[1]}_${dir}`);
    }
  });

  it('draws the thief of keys, the transmogrifier, the charges and the toll token from its sheet', () => {
    const tables = composed();
    for (const id of ['thief_keys', 'transmogrifier']) expect(objectCells(painted(tables, 'tiles', id)), id).toContain(id);
    for (const id of ['charge', 'charge_lit', 'toll_token']) expect(objectCells(painted(tables, 'items', id)), id).toContain(id);
  });

  it('draws no cell that its sheets do not hold', () => {
    const held = new Set([terrain, biomes, slimes, extras, heroes].flatMap((manifest) => Object.keys(manifest.cells)));
    const all = stubAtlas().cells;
    const absent = new Set<string>();
    const tables = composeDungeonPainters({
      version: '1',
      has: (name) => held.has(name),
      draw: (ctx, name, x, y, size, options) => {
        if (held.has(name)) return all.draw(ctx, name, x, y, size, options);
        absent.add(name);
        return false;
      }
    });
    for (const kind of ['tiles', 'items', 'entities'] as const) {
      for (const id of Object.keys(tables[kind])) {
        for (const dir of FACINGS) painted(tables, kind, id, dir);
      }
    }
    expect([...absent]).toEqual([]);
  });

  it('paints each id with its cell, look-alikes included', () => {
    const tables = composed();
    const tiles: Record<string, string> = {
      dirt: 'earth', gravel: 'gravel', exit: 'exit', door_red: 'door_red', door_blue: 'door_blue', door_yellow: 'door_yellow',
      door_green: 'door_green', blue_wall_real: 'blue_wall', toggle_wall_closed: 'gate_closed', toggle_wall_open: 'gate_open',
      recessed_wall: 'recessed_wall', trap: 'trap_open', clone_machine: 'clone_machine', thief: 'thief', hint: 'hint',
      socket: 'socket', button_green: 'button_green', button_blue: 'button_blue', button_red: 'button_red',
      button_brown: 'button_brown', flame_jet_off: 'grate', flame_jet_on: 'grate_lit', teleport: 'teleport',
      teleport_red: 'teleport', forbid_key_red: 'key_red', forbid_boots_ice: 'boots_ice'
    };
    for (const [id, cell] of Object.entries(tiles)) expect(objectCells(painted(tables, 'tiles', id)), id).toEqual([cell]);
    for (const id of ['key_red', 'key_green', 'chip', 'bomb', 'boots_water', 'boots_pull', 'hurl_stone', 'ward', 'pocket_gate']) {
      expect(objectCells(painted(tables, 'items', id)), id).toEqual([id]);
    }
    for (const [id, variant] of Object.entries(CC2_ITEM_VARIANTS)) {
      if (variant.base === null || !(id in tables.items)) continue;
      expect(objectCells(painted(tables, 'items', id)), id).toEqual(objectCells(painted(tables, 'items', variant.base)));
    }
    for (const id of Object.keys(CC2_ENTITY_ITEM_ART)) expect(cellNames(painted(tables, 'entities', id)), id).toHaveLength(1);
    for (const dir of FACINGS) {
      expect(objectCells(painted(tables, 'entities', 'glider', dir))).toEqual([`glider_${dir}`]);
      expect(objectCells(painted(tables, 'entities', 'golem_blue', dir))).toEqual([`tank_${dir}`]);
      expect(objectCells(painted(tables, 'entities', 'ghost', dir))).toEqual([`wisp_${dir}`]);
      expect(objectCells(painted(tables, 'entities', 'timid_teeth', dir))).toEqual([`teeth_shy_${dir}`]);
    }
    for (const id of ['dirt_block', 'ice_block']) expect(objectCells(painted(tables, 'entities', id))).toEqual([id]);
  });

  it('leaves every id to its Runeward painter while its cell is missing', () => {
    const tables = composeDungeonPainters(cellsThatHold(false));
    for (const kind of ['tiles', 'items', 'entities'] as const) {
      for (const id of Object.keys(tables[kind])) {
        expect(painted(tables, kind, id), id).toEqual(painted(RUNEWARD_PAINTERS, kind, id));
      }
    }
  });

  it('keeps the ghost apart from the wisp', () => {
    const tables = composed();
    const wisp = painted(tables, 'entities', 'wisp');
    const ghost = painted(tables, 'entities', 'ghost');
    expect(ghost).toContain('globalAlpha = 0.55');
    expect(wisp).not.toContain('globalAlpha = 0.55');
    expect(countCalls(ghost, 'arc')).toBeGreaterThan(countCalls(wisp, 'arc'));
  });

  it('marks the facing where the facing is a rule', () => {
    const tables = composed();
    const marked = (type: string, dir: (typeof FACINGS)[number]): string[] =>
      painted(tables, 'entities', type, dir).filter((line) => /^(moveTo|lineTo)\(/.test(line));
    for (const type of ['bug', 'paramecium', 'tank', 'lurker']) {
      expect(new Set(FACINGS.map((dir) => marked(type, dir).join())).size, type).toBe(FACINGS.length);
    }
    for (const type of ['walker', 'glider', 'fireball', 'pink_ball']) expect(marked(type, 'N'), type).toEqual([]);
  });

  it('shows the sleeping lurker as two embers in a crack, not as a creature', () => {
    const lines = painted(composed(), 'entities', 'lurker_dormant');
    expect(cellNames(lines)).toEqual([]);
    expect(countCalls(lines, 'ellipse')).toBe(2);
    const { monster, character } = dungeonArt();
    expect(lines).toContain(`fillStyle = ${JSON.stringify(monster.lurker.eye)}`);
    expect(contrast(luminanceOf(monster.lurker.eye), luminanceOf(character.outline))).toBeGreaterThanOrEqual(MIN_EDGE_CONTRAST);
  });

  it('gives each coloured teleporter its own ring and glyph, and keys no glyph', () => {
    const tables = composed();
    const rings = ['teleport', 'teleport_red', 'teleport_blue', 'teleport_yellow', 'teleport_green'].map((id) =>
      painted(tables, 'tiles', id).join()
    );
    expect(new Set(rings).size).toBe(rings.length);
    for (const id of ['key_red', 'key_blue', 'key_yellow', 'key_green']) {
      expect(countCalls(painted(tables, 'items', id), 'lineTo'), id).toBe(0);
    }
  });

  it('keeps the recessed wall edge readable on the four floors', () => {
    const light = luminanceOf(dungeonArt().mark.recessedWall.light);
    for (const biome of DUNGEON_BIOMES) {
      const floor = (biome === 'crypt' ? terrain : biomes).luminance as Record<string, number>;
      expect(contrast(light, floor[`${biome}_floor`]), biome).toBeGreaterThanOrEqual(MIN_EDGE_CONTRAST);
    }
  });

  it('puts a dark disc under the forbidden signs of this style only', () => {
    const { backing, ring } = dungeonArt().item.forbid;
    const disc = `fillStyle = ${JSON.stringify(backing)}`;
    expect(painted(composed(), 'tiles', 'forbid_key_blue')).toContain(disc);
    expect(ConfigRegistry.getGame().runewardArt!.item.forbid.backing).toBeUndefined();
    const [r, g, b] = /\((\d+), (\d+), (\d+)/.exec(backing!)!.slice(1).map((part) => Number(part).toString(16).padStart(2, '0'));
    expect(contrast(luminanceOf(ring), luminanceOf(`#${r}${g}${b}`))).toBeGreaterThanOrEqual(MIN_EDGE_CONTRAST);
    const broken = { ...dungeonArt(), item: { ...dungeonArt().item, forbid: { ring, slash: ring, backing: 'no colour' } } };
    expect(isRunewardArtValid(broken)).toBe(false);
  });

  it('lights the player and the exit warmly and leaves the hint dark', () => {
    const settings = resolveRenderSettings(ConfigRegistry.getGame().graphics);
    const art = dungeonArt();
    const lights: FxEnv['lights'] = [];
    const env = {
      lights,
      pal: () => new Proxy({}, { get: () => '#123456' }),
      runewardPainters: () => composed(),
      runewardArt: () => art,
      reducedMotion: () => true,
      timeTick: () => 0
    } as unknown as FxEnv;
    for (const id of ['hint', 'player', 'exit']) addLight(env, id, 0, 0, TILE, settings);
    expect(lights.map((light) => light.color)).toEqual([art.lights!.player!.color, art.lights!.exit!.color]);
    expect(isRunewardArtValid({ ...art, lights: { exit: { radiusTile: 0, color: '#ffffff' } } })).toBe(false);
  });
});

describe('workers and the painted art', () => {
  /** The value imports of each source file already read, so that every walk shares one reading. */
  const importsByFile = new Map<string, string[]>();

  /** The source files a module imports by value. */
  function importsOf(file: string): string[] {
    let imports = importsByFile.get(file);
    if (imports) return imports;
    imports = [];
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"](\.[^'"]+)['"]/gm)) {
      const base = resolve(dirname(file), match[1]);
      const found = [`${base}.ts`, join(base, 'index.ts'), base].find((path) => path.endsWith('.ts') && existsSync(path));
      if (found) imports.push(found);
    }
    importsByFile.set(file, imports);
    return imports;
  }

  /** Every source file a module reaches through value imports. */
  function reached(entry: string): string[] {
    const seen = new Set<string>();
    const queue = [resolve(SRC_ROOT, entry)];
    while (queue.length > 0) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      queue.push(...importsOf(file));
    }
    return [...seen].map((file) => relative(SRC_ROOT, file).replace(/\\/g, '/'));
  }

  it('never reaches the sheets from a worker, while the game does', () => {
    const workers = readdirSync(join(SRC_ROOT, 'workers')).filter((file) => file.endsWith('.worker.ts'));
    expect(workers.length).toBeGreaterThanOrEqual(3);
    for (const worker of workers) {
      const files = reached(`workers/${worker}`);
      expect(files.length, worker).toBeGreaterThan(1);
      expect(files.filter((file) => /styles\/(dungeon\/dungeonArt|circuit\/circuitArt|toy\/toyArt|saga\/sagaArt)/.test(file)), worker).toEqual([]);
    }
    const game = reached('main.ts');
    expect(game).toContain('render/styles/dungeon/dungeonArt.ts');
    expect(game).toContain('render/styles/circuit/circuitArt.ts');
    expect(game).toContain('render/styles/toy/toyArt.ts');
    expect(game).toContain('render/styles/saga/sagaArt.ts');
  });
});

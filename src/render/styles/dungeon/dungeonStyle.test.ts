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
import { createRecordedContext } from '../../../test/runewardTestContext';
import { PixelRenderer } from '../../PixelRenderer';
import { DUNGEON_BIOMES, findGraphicsConfigErrors, resolveDungeonBiome } from '../../renderSettings';
import { NEIGHBOUR, type TileNeighbours } from '../../tileNeighbours';
import type { AtlasManifest, DungeonAtlas, RasterCells } from './atlasTypes';
import biomes from './assets/biomes.json';
import heroes from './assets/heroes.json';
import terrain from './assets/terrain.json';
import { createDungeonAtlasFrom, RasterAtlasLoader, RasterCellCache, type AtlasImage, type DungeonSheets } from './rasterAtlas';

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

const SHEETS: DungeonSheets = {
  terrain: { url: 'sheets/terrain.webp', manifest: terrain },
  biomes: { url: 'sheets/biomes.webp', manifest: biomes },
  heroes: { url: 'sheets/heroes.webp', manifest: heroes }
};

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
function stubAtlas(): DungeonAtlas & { ready: boolean; bump(): void } {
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
    setOnArrival: () => undefined
  };
}

const PLAIN: TileNeighbours = { wallMask: 0, shadowMask: 0, hash: 7, cx: 2, cy: 3 };

function renderer(atlas: DungeonAtlas | null, theme = 'cyber_neon'): PixelRenderer {
  const made = new PixelRenderer();
  made.setStyle(STYLE);
  made.setThemeId(theme);
  if (atlas) made.setDungeonAtlas(atlas);
  return made;
}

function drawn(of: PixelRenderer, tileId: string, nb: TileNeighbours = PLAIN, pass: 'all' | 'static' | 'animated' = 'all'): string[] {
  const { ctx, lines } = createRecordedContext();
  of.drawTile(ctx, tileId, 0, 0, TILE, false, true, pass, nb);
  return lines;
}

const cellNames = (lines: readonly string[]): string[] => lines.flatMap((line) => /^drawImage\(cell:([a-z_]+)/.exec(line)?.[1] ?? []);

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
    const atlas = createDungeonAtlasFrom(SHEETS, images());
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
    const atlas = createDungeonAtlasFrom(SHEETS, images(() => failing));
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

  it('gives every theme a biome and falls back to the crypt', () => {
    const game = ConfigRegistry.getGame();
    for (const theme of Object.keys(game.themes ?? {})) expect(Object.keys(game.graphics!.dungeonBiomes!)).toContain(theme);
    expect(resolveDungeonBiome(game.graphics, 'no_such_theme')).toBe('crypt');
    const bad = { ...game.graphics!, dungeonBiomes: { cyber_neon: 'swamp' } };
    expect(findGraphicsConfigErrors(bad, game.palette, new Set(), new Set())).toContain('dungeonBiomes.cyber_neon: unknown biome swamp');
  });
});

describe('workers and the painted art', () => {
  /** Every source file a module reaches through value imports. */
  function reached(entry: string): string[] {
    const seen = new Set<string>();
    const queue = [resolve(SRC_ROOT, entry)];
    while (queue.length > 0) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"](\.[^'"]+)['"]/gm)) {
        const base = resolve(dirname(file), match[1]);
        const found = [`${base}.ts`, join(base, 'index.ts'), base].find((path) => path.endsWith('.ts') && existsSync(path));
        if (found) queue.push(found);
      }
    }
    return [...seen].map((file) => relative(SRC_ROOT, file).replace(/\\/g, '/'));
  }

  it('never reaches the sheets from a worker, while the game does', () => {
    const workers = readdirSync(join(SRC_ROOT, 'workers')).filter((file) => file.endsWith('.worker.ts'));
    expect(workers.length).toBeGreaterThanOrEqual(3);
    for (const worker of workers) {
      const files = reached(`workers/${worker}`);
      expect(files.length, worker).toBeGreaterThan(1);
      expect(files.filter((file) => file.includes('styles/dungeon/dungeonArt')), worker).toEqual([]);
    }
    expect(reached('main.ts')).toContain('render/styles/dungeon/dungeonArt.ts');
  });
});

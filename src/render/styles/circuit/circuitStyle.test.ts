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

/** The painted circuit board style: its sheets, its cells on the board, its marks and the loading of its art. */

import { readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn() }
}));

import { ConfigRegistry } from '../../../config/ConfigRegistry';
import type { GraphicsStyle } from '../../../core/types';
import { loadTestConfigs } from '../../../test/loadTestConfigs';
import { createRecordedContext } from '../../../test/runewardTestContext';
import { PixelRenderer } from '../../PixelRenderer';
import { NEIGHBOUR, type TileNeighbours } from '../../tileNeighbours';
import type { PaintedAtlas, RasterCells } from '../painted/atlasTypes';
import { PAINTED_KITS } from '../painted/kits';
import { composePaintedPainters, IRON_BAR } from '../painted/painters';
import { withPaintedSurface } from '../painted/surface';
import { createPaintedAtlasFrom, type AtlasImage } from '../painted/rasterAtlas';
import { validRunewardArt } from '../runeward/runewardArtGuard';
import { RUNEWARD_PAINTERS, type RunewardPaintEnv, type RunewardPainters } from '../runeward/runewardTiles';
import dungeonHeroes from '../dungeon/assets/heroes.json';
import dungeonTerrain from '../dungeon/assets/terrain.json';
import { CIRCUIT_SHEETS } from './circuitArt';
import heroes from './assets/heroes.json';
import terrain from './assets/terrain.json';

const DIR = dirname(fileURLToPath(import.meta.url));
const WEIGHT_CAP = 550_000;
const STYLE: GraphicsStyle = 'circuit';
const TILE = 48;
const MIN_MARK_CONTRAST = 3;
const MAX_MARK_LUMINANCE = 0.17;
const FACINGS = ['S', 'N', 'W', 'E'] as const;
const PLAIN: TileNeighbours = { wallMask: 0, shadowMask: 0, hash: 7, cx: 2, cy: 3 };
/** Cells the Dungeon sheet has no equivalent of, and the ids that draw them. */
const EXTRA_TILES: Readonly<Record<string, string>> = {
  slime: 'slime', sand: 'sand', transmogrifier: 'transmogrifier', thief_keys: 'thief_keys', steel_wall: 'steel_wall'
};
const EXTRA_ITEMS: readonly string[] = ['slow_time', 'boots_eye', 'charge', 'charge_lit', 'toll_token'];

interface Stub extends PaintedAtlas {
  readonly releaseCells: ReturnType<typeof vi.fn<() => void>>;
  readonly loadHeroes: ReturnType<typeof vi.fn<() => Promise<boolean>>>;
}

/** Cells that record their name in place of pixels, holding exactly what the manifests hold. */
function stubAtlas(version: string, ...manifests: readonly { readonly cells: object }[]): Stub {
  const names = new Set(manifests.flatMap((manifest) => Object.keys(manifest.cells)));
  const cells: RasterCells = {
    version,
    has: (name) => names.has(name),
    draw: (ctx, name, x, y, size) => {
      if (!names.has(name)) return false;
      ctx.drawImage({ label: `cell:${name}` } as unknown as CanvasImageSource, x, y, size, size);
      return true;
    }
  };
  return {
    cells,
    ready: true,
    load: () => Promise.resolve(true),
    loadHeroes: vi.fn(() => Promise.resolve(true)),
    releaseCells: vi.fn(),
    setOnArrival: () => undefined
  };
}

const circuitStub = (): Stub => stubAtlas('c1', terrain, heroes);
const dungeonStub = (): Stub => stubAtlas('d1', dungeonTerrain, dungeonHeroes);

function renderer(style: GraphicsStyle = STYLE, atlases = { dungeon: dungeonStub(), circuit: circuitStub() }): PixelRenderer {
  const made = new PixelRenderer();
  made.setStyle(style);
  made.setPaintedAtlases(atlases);
  return made;
}

function drawn(of: PixelRenderer, tileId: string, nb: TileNeighbours = PLAIN, pass: 'all' | 'static' | 'animated' = 'all', isEditor = false): string[] {
  const { ctx, lines } = createRecordedContext();
  of.drawTile(ctx, tileId, 0, 0, TILE, isEditor, false, pass, nb);
  return lines;
}

const cellNames = (lines: readonly string[]): string[] => lines.flatMap((line) => /^drawImage\(cell:([a-zA-Z0-9_]+)/.exec(line)?.[1] ?? []);

const art = () => ConfigRegistry.getGame().runewardArtVariants!.circuit;
const paintEnv = (): RunewardPaintEnv => ({ timeTick: 0, signalPowered: false, reducedMotion: true, cache: new Map(), art: withPaintedSurface(art(), circuitStub().cells, PAINTED_KITS.circuit, 'crypt') });
const composed = (): RunewardPainters => composePaintedPainters(circuitStub().cells, PAINTED_KITS.circuit);

function painted(tables: RunewardPainters, kind: 'tiles' | 'items' | 'entities', id: string, dir: (typeof FACINGS)[number] = 'S'): string[] {
  const { ctx, lines } = createRecordedContext();
  if (kind === 'tiles') tables.tiles[id](ctx, 0, 0, TILE, 'all', PLAIN, paintEnv(), false, false);
  else if (kind === 'items') tables.items[id](ctx, 0, 0, TILE, paintEnv());
  else tables.entities[id](ctx, dir, 0, 0, TILE, paintEnv());
  return lines;
}

function luminanceOf(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const onFloor = (mark: string): number => (terrain.luminance.floor + 0.05) / (luminanceOf(mark) + 0.05);

function expectReadable(colour: string, what: string): void {
  expect(luminanceOf(colour), what).toBeLessThanOrEqual(MAX_MARK_LUMINANCE);
  expect(onFloor(colour), what).toBeGreaterThanOrEqual(MIN_MARK_CONTRAST);
}

const strokes = (lines: readonly string[]): string[] => lines.flatMap((line) => /^strokeStyle = "(#[0-9a-f]{6})"/.exec(line)?.[1] ?? []);

describe('circuit sheets and config', () => {
  beforeEach(() => loadTestConfigs());

  it('stays under the weight cap', () => {
    const assets = join(DIR, 'assets');
    const bytes = readdirSync(assets)
      .filter((file) => file.endsWith('.webp'))
      .reduce((total, file) => total + statSync(join(assets, file)).size, 0);
    expect(bytes).toBeGreaterThan(0);
    expect(bytes).toBeLessThanOrEqual(WEIGHT_CAP);
  });

  it('gives every art variant usable colours and numbers', () => {
    const variants = Object.entries(ConfigRegistry.getGame().runewardArtVariants!);
    expect(variants.map(([name]) => name)).toContain('circuit');
    for (const [name, variant] of variants) expect(validRunewardArt(variant), name).not.toBeNull();
  });

  it('loads without a biome sheet', async () => {
    expect(CIRCUIT_SHEETS.biomes).toBeUndefined();
    const image = (): AtlasImage => ({ src: '', decode: () => Promise.resolve() });
    const atlas = createPaintedAtlasFrom(CIRCUIT_SHEETS, image);
    await expect(atlas.load()).resolves.toBe(true);
    expect([atlas.ready, atlas.cells.has('floor')]).toEqual([true, true]);
  });
});

describe('circuit board', () => {
  beforeEach(() => loadTestConfigs());

  it('paints walls as their cell alone, without relief', () => {
    const of = renderer();
    for (const wallMask of [0, NEIGHBOUR.S]) {
      const lines = drawn(of, 'wall', { ...PLAIN, wallMask });
      expect(cellNames(lines)).toEqual(['wall']);
      expect(lines.filter((line) => line.startsWith('fillRect'))).toEqual([]);
    }
    for (const id of ['blue_wall_real', 'blue_wall_fake']) {
      const lines = drawn(of, id);
      expect(cellNames(lines)).toEqual(['blue_wall']);
      expect(lines.filter((line) => line.startsWith('fillRect'))).toEqual([]);
    }
    expect(cellNames(drawn(of, 'ice_nw'))).toContain('wall');
  });

  it('paints the same board in every theme', () => {
    const of = renderer();
    const before = ['floor', 'wall', 'water'].map((id) => drawn(of, id).join());
    of.setThemeId('magma_core');
    expect(['floor', 'wall', 'water'].map((id) => drawn(of, id).join())).toEqual(before);
  });

  it('keeps the exit still', () => {
    const of = renderer();
    expect(cellNames(drawn(of, 'exit'))).toContain('exit');
    expect(drawn(of, 'exit', PLAIN, 'animated')).toEqual([]);
  });

  it('gives no secret away and draws nothing else like the floor', () => {
    const of = renderer();
    expect(drawn(of, 'invisible_wall')).toEqual(drawn(of, 'floor'));
    expect(drawn(of, 'appearing_wall')).toEqual(drawn(of, 'floor'));
    expect(drawn(of, 'blue_wall_real')).toEqual(drawn(of, 'blue_wall_fake'));
    const floor = drawn(of, 'floor').join();
    const alike = Object.keys(composed().tiles).filter((id) => drawn(of, id).join() === floor);
    expect(alike.sort()).toEqual(['appearing_wall', 'floor', 'invisible_wall']);
  });

  it('paints the cells of its own, look-alikes included', () => {
    const tables = composed();
    for (const [id, cell] of Object.entries(EXTRA_TILES)) expect(cellNames(painted(tables, 'tiles', id)), id).toContain(cell);
    for (const id of EXTRA_ITEMS) expect(cellNames(painted(tables, 'items', id)), id).toEqual([id]);
    for (const dir of FACINGS) {
      expect(cellNames(painted(tables, 'entities', 'skitter', dir))).toEqual([`skitter_${dir}`]);
      expect(cellNames(painted(tables, 'entities', 'rover', dir))).toEqual([`rover_${dir}`]);
    }
  });

  it('draws the water under the turtle in both passes', () => {
    const of = renderer();
    for (const pass of ['static', 'animated'] as const) {
      const names = cellNames(drawn(of, 'turtle', PLAIN, pass));
      expect(names[0], pass).toBe('water');
      expect(names.at(-1), pass).toBe('turtle');
    }
  });

  it('draws every cell of its sheet and names no other', () => {
    const tables = composed();
    const names = new Set<string>();
    for (const kind of ['tiles', 'items', 'entities'] as const) {
      for (const id of Object.keys(tables[kind])) {
        for (const dir of FACINGS) for (const name of cellNames(painted(tables, kind, id, dir))) names.add(name);
      }
    }
    const trapShut = createRecordedContext();
    tables.tiles.trap(trapShut.ctx, 0, 0, TILE, 'all', PLAIN, paintEnv(), false, true);
    for (const name of cellNames(trapShut.lines)) names.add(name);
    expect([...names].sort()).toEqual(Object.keys(terrain.cells).sort());
  });

  it('keeps a painter for every id the Runeward tables have, but the mirror players', () => {
    const tables = composed();
    for (const kind of ['tiles', 'items', 'entities'] as const) {
      const expected = Object.keys(RUNEWARD_PAINTERS[kind]).filter((id) => id !== 'mirror_chip' && id !== 'mirror_melinda');
      expect(Object.keys(tables[kind]).sort()).toEqual(expected.sort());
    }
  });
});

describe('circuit marks on the light floor', () => {
  beforeEach(() => loadTestConfigs());

  it('draws thin walls as dark bars with a light centre', () => {
    const bar = PAINTED_KITS.circuit.marks.ironBar;
    expectReadable(bar.body, 'bar body');
    expectReadable(art().device.thinWall!.base, 'thin wall colour');
    expect(luminanceOf(bar.line!)).toBeGreaterThan(luminanceOf(bar.body));
    const tile = drawn(renderer(), 'thin_wall_n');
    const panel = createRecordedContext();
    renderer().drawPanelBars(panel.ctx, ['N'], 0, 0, TILE);
    for (const lines of [tile, panel.lines]) {
      for (const colour of [bar.outline, bar.body, bar.line!]) expect(lines).toContain(`fillStyle = "${colour}"`);
      expect(lines).not.toContain(`fillStyle = "${IRON_BAR.body}"`);
    }
  });

  it('outlines a recessed wall', () => {
    const colours = strokes(drawn(renderer(), 'recessed_wall'));
    expect(colours).toEqual([art().mark.recessedWall.dark, art().mark.recessedWall.light]);
    for (const colour of colours) expectReadable(colour, 'recessed wall line');
  });

  it('marks the hidden walls for the eye boots', () => {
    const of = renderer();
    for (const id of ['invisible_wall', 'appearing_wall']) {
      const colours = strokes(drawn(of, id, PLAIN, 'all', true));
      expect(colours, id).toHaveLength(1);
      expectReadable(colours[0], id);
    }
  });

  it('dashes the ghost of an open coloured toggle wall', () => {
    const of = renderer();
    for (const colour of ['red', 'blue', 'yellow'] as const) {
      const ink = art().keys[colour].main;
      expect(strokes(drawn(of, `toggle_wall_${colour}_open`)), colour).toContain(ink);
      expectReadable(ink, colour);
    }
    expectReadable(art().keys.green.main, 'green');
  });
});

describe('painted sheets by style and hero', () => {
  beforeEach(() => loadTestConfigs());

  it('loads the sheets of the shown hero only', () => {
    const atlases = { dungeon: dungeonStub(), circuit: circuitStub() };
    const of = renderer('modern', atlases);
    expect(atlases.circuit.loadHeroes).not.toHaveBeenCalled();
    expect(atlases.dungeon.loadHeroes).not.toHaveBeenCalled();
    of.setPlayerSkin('hero_explorer');
    void of.ensureHeroArt();
    expect(atlases.circuit.loadHeroes).toHaveBeenCalled();
    expect(atlases.dungeon.loadHeroes).not.toHaveBeenCalled();
  });

  it('keys the appearance by the sheets of the shown hero', () => {
    const of = renderer();
    expect(of.getAppearanceKey()).toContain('heroc1');
    of.setPlayerSkin('hero_knight');
    expect(of.getAppearanceKey()).toContain('herod1');
  });

  it('frees the cells of a painted style left for another one', () => {
    const atlases = { dungeon: dungeonStub(), circuit: circuitStub() };
    const of = renderer(STYLE, atlases);
    of.setStyle('runeward_dungeon');
    expect(atlases.circuit.releaseCells).toHaveBeenCalledTimes(1);
    expect(atlases.dungeon.releaseCells).not.toHaveBeenCalled();
    of.setStyle(STYLE);
    expect(atlases.dungeon.releaseCells).toHaveBeenCalledTimes(1);
  });

  it('keeps the cells the shown hero still needs', () => {
    const atlases = { dungeon: dungeonStub(), circuit: circuitStub() };
    const of = renderer(STYLE, atlases);
    of.setPlayerSkin('hero_explorer');
    of.setStyle('modern');
    expect(atlases.circuit.releaseCells).not.toHaveBeenCalled();
  });
});

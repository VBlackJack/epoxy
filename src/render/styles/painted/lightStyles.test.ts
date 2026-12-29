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

/** The painted styles with a light floor: their sheets, their cells on the board, their marks and the loading of their art. */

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
import type { PlayEngine } from '../../../core/PlayEngine';
import { drawArrow, drawLinkLine } from '../../../editor/editorOverlayPaint';
import { drawMechanismLinksAndObjective, drawPlannedPath, type LinkOverlayEnv } from '../../pixelLinkOverlays';
import { PixelRenderer } from '../../PixelRenderer';
import { NEIGHBOUR, type TileNeighbours } from '../../tileNeighbours';
import type { PaintedAtlas, RasterCells } from './atlasTypes';
import { PAINTED_KITS } from './kits';
import type { PaintedKit } from './kitTypes';
import { composePaintedPainters, FITTING, IRON_BAR } from './painters';
import { withPaintedSurface } from './surface';
import { createPaintedAtlasFrom, type AtlasImage, type PaintedSheets } from './rasterAtlas';
import { validRunewardArt } from '../runeward/runewardArtGuard';
import { RUNEWARD_PAINTERS, type RunewardPaintEnv, type RunewardPainters } from '../runeward/runewardTiles';
import dungeonHeroes from '../dungeon/assets/heroes.json';
import dungeonTerrain from '../dungeon/assets/terrain.json';
import { CIRCUIT_SHEETS } from '../circuit/circuitArt';
import circuitHeroes from '../circuit/assets/heroes.json';
import circuitTerrain from '../circuit/assets/terrain.json';
import circuitWalls from '../circuit/assets/walls.json';
import { TOY_SHEETS } from '../toy/toyArt';
import toyHeroes from '../toy/assets/heroes.json';
import toyTerrain from '../toy/assets/terrain.json';
import toyWalls from '../toy/assets/walls.json';
import { SAGA_SHEETS } from '../saga/sagaArt';
import sagaHeroes from '../saga/assets/heroes.json';
import sagaTerrain from '../saga/assets/terrain.json';
import sagaWalls from '../saga/assets/walls.json';

const STYLES_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
const WEIGHT_CAP = 550_000;
/** One row per painted style with a light floor. */
const LIGHT_STYLES = [
  { id: 'circuit', name: 'Circuit', hero: 'hero_explorer', version: 'c1', sheets: CIRCUIT_SHEETS, terrain: circuitTerrain, walls: circuitWalls, heroes: circuitHeroes },
  { id: 'toy', name: 'Toy', hero: 'hero_astronaut', version: 't1', sheets: TOY_SHEETS, terrain: toyTerrain, walls: toyWalls, heroes: toyHeroes },
  { id: 'saga', name: 'Space Saga', hero: 'hero_pilgrim', version: 's1', sheets: SAGA_SHEETS, terrain: sagaTerrain, walls: sagaWalls, heroes: sagaHeroes }
] as const;
type LightStyle = (typeof LIGHT_STYLES)[number];
/** Terrain cells the wall sheets replaced: still packed with the terrain, drawn by no painter. */
const RETIRED_CELLS: Readonly<Record<LightStyle['id'], readonly string[]>> = {
  circuit: ['wall', 'blue_wall'],
  toy: ['wall', 'blue_wall'],
  saga: ['wall_top']
};
const TILE = 48;
const MIN_MARK_CONTRAST = 3;
const MAX_MARK_LUMINANCE = 0.17;
const MIN_SIGN_CONTRAST = 4.5;
/** Look-alikes whose mark took the colours of the walls. */
const BADGED = [
  ['tiles', 'dirt_cc2'], ['tiles', 'popup_wall_cc2'], ['tiles', 'block_barrier_floor'], ['tiles', 'transmogrifier_cc2_off'],
  ['tiles', 'signal_gate_and_cc2'], ['items', 'steel_foil'], ['items', 'railroad_sign']
] as const;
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

const lightStub = (row: LightStyle): Stub => stubAtlas(row.version, row.terrain, row.walls, row.heroes);
const dungeonStub = (): Stub => stubAtlas('d1', dungeonTerrain, dungeonHeroes);
const stubs = (): Record<'dungeon' | 'circuit' | 'toy' | 'saga', Stub> => ({ dungeon: dungeonStub(), circuit: lightStub(LIGHT_STYLES[0]), toy: lightStub(LIGHT_STYLES[1]), saga: lightStub(LIGHT_STYLES[2]) });

function renderer(style: GraphicsStyle, atlases = stubs()): PixelRenderer {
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

const artOf = (row: LightStyle) => ConfigRegistry.getGame().runewardArtVariants![row.id];
const paintEnv = (row: LightStyle): RunewardPaintEnv => ({ timeTick: 0, signalPowered: false, reducedMotion: true, cache: new Map(), art: withPaintedSurface(artOf(row), lightStub(row).cells, PAINTED_KITS[row.id], 'crypt') });
const composed = (row: LightStyle): RunewardPainters => composePaintedPainters(lightStub(row).cells, PAINTED_KITS[row.id]);

function painted(row: LightStyle, tables: RunewardPainters, kind: 'tiles' | 'items' | 'entities', id: string, dir: (typeof FACINGS)[number] = 'S'): string[] {
  const { ctx, lines } = createRecordedContext();
  if (kind === 'tiles') tables.tiles[id](ctx, 0, 0, TILE, 'all', PLAIN, paintEnv(row), false, false);
  else if (kind === 'items') tables.items[id](ctx, 0, 0, TILE, paintEnv(row));
  else tables.entities[id](ctx, dir, 0, 0, TILE, paintEnv(row));
  return lines;
}

function luminanceOf(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const onFloor = (row: LightStyle, mark: string): number => (row.terrain.luminance.floor + 0.05) / (luminanceOf(mark) + 0.05);

function expectReadable(row: LightStyle, colour: string, what: string): void {
  expect(luminanceOf(colour), what).toBeLessThanOrEqual(MAX_MARK_LUMINANCE);
  expect(onFloor(row, colour), what).toBeGreaterThanOrEqual(MIN_MARK_CONTRAST);
}

const strokes = (lines: readonly string[]): string[] => lines.flatMap((line) => /^strokeStyle = "(#[0-9a-f]{6})"/.exec(line)?.[1] ?? []);

describe.each(LIGHT_STYLES)('$id sheets and config', (row) => {
  beforeEach(() => loadTestConfigs());

  it('stays under the weight cap', () => {
    const assets = join(STYLES_DIR, row.id, 'assets');
    const bytes = readdirSync(assets)
      .filter((file) => file.endsWith('.webp'))
      .reduce((total, file) => total + statSync(join(assets, file)).size, 0);
    expect(bytes).toBeGreaterThan(0);
    expect(bytes).toBeLessThanOrEqual(WEIGHT_CAP);
  });

  it('gives every art variant usable colours and numbers', () => {
    const variants = Object.entries(ConfigRegistry.getGame().runewardArtVariants!);
    expect(variants.map(([name]) => name)).toContain(row.id);
    for (const [name, variant] of variants) expect(validRunewardArt(variant), name).not.toBeNull();
  });

  it('loads without a biome sheet', async () => {
    expect((row.sheets as PaintedSheets).biomes).toBeUndefined();
    const image = (): AtlasImage => ({ src: '', decode: () => Promise.resolve() });
    const atlas = createPaintedAtlasFrom(row.sheets, image);
    await expect(atlas.load()).resolves.toBe(true);
    expect([atlas.ready, atlas.cells.has('floor')]).toEqual([true, true]);
  });
});

describe.each(LIGHT_STYLES)('$id board', (row) => {
  beforeEach(() => loadTestConfigs());

  it('holds every wall cell its kit names', () => {
    const kit = PAINTED_KITS[row.id];
    const ground = kit.ground(lightStub(row).cells, 'crypt');
    const sheets = Object.keys({ ...row.terrain.cells, ...row.walls.cells });
    for (const name of [ground.wallTop, ground.wallFront, kit.blueWallTop ?? 'blue_wall', kit.blueWallFront!]) {
      expect(sheets).toContain(name);
    }
  });

  it('paints the same board in every theme', () => {
    const of = renderer(row.id);
    const before = ['floor', 'wall', 'water'].map((id) => drawn(of, id).join());
    of.setThemeId('magma_core');
    expect(['floor', 'wall', 'water'].map((id) => drawn(of, id).join())).toEqual(before);
  });

  it('keeps the exit still', () => {
    const of = renderer(row.id);
    expect(cellNames(drawn(of, 'exit'))).toContain('exit');
    expect(drawn(of, 'exit', PLAIN, 'animated')).toEqual([]);
  });

  it('gives no secret away and draws nothing else like the floor', () => {
    const of = renderer(row.id);
    expect(drawn(of, 'invisible_wall')).toEqual(drawn(of, 'floor'));
    expect(drawn(of, 'appearing_wall')).toEqual(drawn(of, 'floor'));
    expect(drawn(of, 'blue_wall_real')).toEqual(drawn(of, 'blue_wall_fake'));
    const floor = drawn(of, 'floor').join();
    const alike = Object.keys(composed(row).tiles).filter((id) => drawn(of, id).join() === floor);
    expect(alike.sort()).toEqual(['appearing_wall', 'floor', 'invisible_wall']);
  });

  it('paints the cells of its own, look-alikes included', () => {
    const tables = composed(row);
    for (const [id, cell] of Object.entries(EXTRA_TILES)) expect(cellNames(painted(row, tables, 'tiles', id)), id).toContain(cell);
    for (const id of EXTRA_ITEMS) expect(cellNames(painted(row, tables, 'items', id)), id).toEqual([id]);
    for (const dir of FACINGS) {
      expect(cellNames(painted(row, tables, 'entities', 'skitter', dir))).toEqual([`skitter_${dir}`]);
      expect(cellNames(painted(row, tables, 'entities', 'rover', dir))).toEqual([`rover_${dir}`]);
    }
  });

  it('draws the water under the turtle in both passes', () => {
    const of = renderer(row.id);
    for (const pass of ['static', 'animated'] as const) {
      const names = cellNames(drawn(of, 'turtle', PLAIN, pass));
      expect(names[0], pass).toBe('water');
      expect(names.at(-1), pass).toBe('turtle');
    }
  });

  it('draws thin ice from its own water and ice cells, the ice clipped to the floe', () => {
    const of = renderer(row.id);
    for (const pass of ['static', 'animated'] as const) {
      const lines = drawn(of, 'thin_ice', PLAIN, pass);
      const names = cellNames(lines);
      expect(names[0], pass).toBe('water');
      expect(names.at(-1), pass).toBe('ice');
      const clip = lines.indexOf('clip()');
      expect(clip, pass).toBeGreaterThan(0);
      expect(lines.findIndex((line) => line.startsWith('drawImage(cell:ice'))).toBeGreaterThan(clip);
    }
  });

  it('draws every cell of its sheet and names no other', () => {
    const tables = composed(row);
    const names = new Set<string>();
    for (const kind of ['tiles', 'items', 'entities'] as const) {
      for (const id of Object.keys(tables[kind])) {
        for (const dir of FACINGS) for (const name of cellNames(painted(row, tables, kind, id, dir))) names.add(name);
      }
    }
    // Decorations and front faces depend on the hash of a cell and on what stands south of it.
    for (let hash = 0; hash < FITTING.range; hash += 1) {
      for (const wallMask of [0, NEIGHBOUR.S]) {
        for (const id of ['wall', 'blue_wall_real']) {
          const { ctx, lines } = createRecordedContext();
          tables.tiles[id](ctx, 0, 0, TILE, 'all', { ...PLAIN, hash, wallMask }, paintEnv(row), false, false);
          for (const name of cellNames(lines)) names.add(name);
        }
      }
    }
    const trapShut = createRecordedContext();
    tables.tiles.trap(trapShut.ctx, 0, 0, TILE, 'all', PLAIN, paintEnv(row), false, true);
    for (const name of cellNames(trapShut.lines)) names.add(name);
    const retired = RETIRED_CELLS[row.id];
    const held = Object.keys({ ...row.terrain.cells, ...row.walls.cells });
    expect([...names].filter((name) => retired.includes(name))).toEqual([]);
    expect([...names].sort()).toEqual(held.filter((name) => !retired.includes(name)).sort());
  });

  it('keeps a painter for every id the Runeward tables have, but the mirror players', () => {
    const tables = composed(row);
    for (const kind of ['tiles', 'items', 'entities'] as const) {
      const expected = Object.keys(RUNEWARD_PAINTERS[kind]).filter((id) => id !== 'mirror_chip' && id !== 'mirror_melinda');
      expect(Object.keys(tables[kind]).sort()).toEqual(expected.sort());
    }
  });
});

describe('block walls', () => {
  const row = LIGHT_STYLES[1];
  // No shipped kit paints block walls, so the mode is held by a kit made for it.
  const kit: PaintedKit = {
    ...PAINTED_KITS.toy,
    walls: 'block',
    ground: () => ({ floor: 'floor', wallTop: 'wall', wallFront: 'wall' }),
    relief: undefined,
    blueWallTop: undefined,
    blueWallFront: undefined
  };

  beforeEach(() => loadTestConfigs());

  it('paints walls as their cell alone, without relief', () => {
    const { cells } = lightStub(row);
    const tables = composePaintedPainters(cells, kit);
    const env: RunewardPaintEnv = { ...paintEnv(row), art: withPaintedSurface(artOf(row), cells, kit, 'crypt') };
    const of = (id: string, wallMask = 0): string[] => {
      const { ctx, lines } = createRecordedContext();
      tables.tiles[id](ctx, 0, 0, TILE, 'all', { ...PLAIN, wallMask }, env, false, false);
      return lines;
    };
    for (const wallMask of [0, NEIGHBOUR.S]) {
      const lines = of('wall', wallMask);
      expect(cellNames(lines)).toEqual(['wall']);
      expect(lines.filter((line) => line.startsWith('fillRect'))).toEqual([]);
    }
    for (const id of ['blue_wall_real', 'blue_wall_fake']) {
      const lines = of(id);
      expect(cellNames(lines)).toEqual(['blue_wall']);
      expect(lines.filter((line) => line.startsWith('fillRect'))).toEqual([]);
    }
    expect(cellNames(of('ice_nw'))).toContain('wall');
  });
});

describe('saga raised walls', () => {
  const row = LIGHT_STYLES[2];
  const kit = PAINTED_KITS.saga;
  const DECORATING_HASHES = [FITTING.from, FITTING.from + 1, FITTING.from + 2, FITTING.from + 3, FITTING.range - 1];
  const fill = (colour: string): string => `fillStyle = "${colour}"`;
  const fittingsOf = (lines: readonly string[]): string[] => cellNames(lines).filter((name) => name.startsWith('fit_'));

  beforeEach(() => loadTestConfigs());

  it('paints a grey wall from its top and front cells, lifted and outlined in its own colours', () => {
    const of = renderer('saga');
    const open = drawn(of, 'wall');
    expect(cellNames(open)).toEqual(['hull_top', 'wall_front']);
    for (const colour of [kit.relief!.lift, kit.relief!.front, kit.relief!.edge!]) expect(open).toContain(fill(colour));
    const joined = drawn(of, 'wall', { ...PLAIN, wallMask: NEIGHBOUR.S });
    expect(cellNames(joined)).toEqual(['hull_top']);
    expect(joined).not.toContain(fill(kit.relief!.front));
    expect(cellNames(drawn(of, 'ice_nw'))).toContain('hull_top');
  });

  it('keeps the grey walls and the ice corners whatever the theme', () => {
    const of = renderer('saga');
    const before = ['wall', 'ice_nw'].map((id) => drawn(of, id).join());
    for (const theme of Object.keys(ConfigRegistry.getGame().themes!)) {
      of.setThemeId(theme);
      expect(['wall', 'ice_nw'].map((id) => drawn(of, id).join()), theme).toEqual(before);
    }
  });

  it('gives a blue wall its own front cell', () => {
    const of = renderer('saga');
    expect(cellNames(drawn(of, 'blue_wall_real'))).toEqual(['blue_wall', 'blue_wall_front']);
    expect(cellNames(drawn(of, 'blue_wall_real', { ...PLAIN, wallMask: NEIGHBOUR.S }))).toEqual(['blue_wall']);
    expect(drawn(of, 'blue_wall_real')).toContain(fill(kit.relief!.blueLift));
  });

  it('raises a steel wall like a lone wall, never with a fitting', () => {
    const of = renderer('saga');
    for (const hash of DECORATING_HASHES) {
      const lines = drawn(of, 'steel_wall', { ...PLAIN, hash });
      expect(cellNames(lines)).toEqual(['steel_wall']);
      expect(lines).toContain(fill(kit.relief!.front));
    }
    expect(drawn(of, 'steel_wall', { ...PLAIN, wallMask: NEIGHBOUR.S })).not.toContain(fill(kit.relief!.front));
  });

  it('draws real and fake blue walls alike for every surrounding', () => {
    const of = renderer('saga');
    for (let wallMask = 0; wallMask < 256; wallMask += 1) {
      const nb = { ...PLAIN, wallMask };
      expect(drawn(of, 'blue_wall_fake', nb), String(wallMask)).toEqual(drawn(of, 'blue_wall_real', nb));
    }
  });

  it('decorates few grey walls, by the hash of the cell alone, and never a swatch', () => {
    const of = renderer('saga');
    const chosen = Array.from({ length: FITTING.range }, (_, hash) => fittingsOf(drawn(of, 'wall', { ...PLAIN, hash })));
    expect(chosen.slice(0, FITTING.from).flat()).toEqual([]);
    expect(chosen.slice(FITTING.from).every((names) => names.length === 1)).toBe(true);
    expect([...new Set(chosen.flat())].sort()).toEqual([...kit.fittings!].sort());
    for (const hash of DECORATING_HASHES) {
      expect(fittingsOf(drawn(of, 'wall', { wallMask: 0, shadowMask: 0, hash }))).toEqual([]);
      expect(drawn(of, 'wall', { ...PLAIN, hash }, 'animated')).toEqual([]);
    }
  });

  it('draws no fitting for any other id', () => {
    const tables = composed(row);
    const of = renderer('saga');
    for (const hash of DECORATING_HASHES) {
      for (const wallMask of [0, NEIGHBOUR.S, 255]) {
        const nb = { ...PLAIN, hash, wallMask };
        for (const id of Object.keys(ConfigRegistry.getTiles().tiles).filter((tileId) => tileId !== 'wall')) {
          expect(fittingsOf(drawn(of, id, nb)), id).toEqual([]);
        }
        for (const id of Object.keys(tables.tiles).filter((tileId) => tileId !== 'wall')) {
          const { ctx, lines } = createRecordedContext();
          tables.tiles[id](ctx, 0, 0, TILE, 'all', nb, paintEnv(row), false, false);
          expect(fittingsOf(lines), id).toEqual([]);
        }
      }
      for (const kind of ['items', 'entities'] as const) {
        for (const id of Object.keys(tables[kind])) expect(fittingsOf(painted(row, tables, kind, id)), id).toEqual([]);
      }
    }
  });

  it('paints its ground from cells the sheet holds', () => {
    const ground = kit.ground(lightStub(row).cells, 'crypt');
    const held = Object.keys({ ...row.terrain.cells, ...row.walls.cells });
    for (const name of [ground.floor, ground.wallTop, ground.wallFront]) expect(held).toContain(name);
  });
});

describe.each(LIGHT_STYLES)('$id marks on the light floor', (row) => {
  beforeEach(() => loadTestConfigs());

  it('draws thin walls as dark bars with a light centre', () => {
    const bar = PAINTED_KITS[row.id].marks.ironBar;
    expectReadable(row, bar.body, 'bar body');
    expectReadable(row, artOf(row).device.thinWall!.base, 'thin wall colour');
    expect(luminanceOf(bar.line!)).toBeGreaterThan(luminanceOf(bar.body));
    const tile = drawn(renderer(row.id), 'thin_wall_n');
    const panel = createRecordedContext();
    renderer(row.id).drawPanelBars(panel.ctx, ['N'], 0, 0, TILE);
    for (const lines of [tile, panel.lines]) {
      for (const colour of [bar.outline, bar.body, bar.line!]) expect(lines).toContain(`fillStyle = "${colour}"`);
      expect(lines).not.toContain(`fillStyle = "${IRON_BAR.body}"`);
    }
  });

  it('draws the bars of a hold door dark enough for the floor', () => {
    expectReadable(row, artOf(row).gate.bar, 'hold door bar');
  });

  it('gives the wall coloured look-alike badges a dark disc with a light sign', () => {
    const badge = PAINTED_KITS[row.id].marks.lookAlikeBadge!;
    expect(contrastOf(rgbOf(badge.ink), rgbOf(badge.fill))).toBeGreaterThanOrEqual(MIN_SIGN_CONTRAST);
    expect(onFloor(row, badge.fill)).toBeGreaterThanOrEqual(MIN_MARK_CONTRAST);
    const tables = composed(row);
    const wall = artOf(row).wall;
    for (const [kind, id] of BADGED) {
      const lines = painted(row, tables, kind, id);
      expect(lines, id).toContain(`fillStyle = "${badge.fill}"`);
      expect(lines.join('\n'), id).toContain(`"${badge.ink}"`);
      expect(lines, id).not.toContain(`fillStyle = "${wall.topLight}"`);
    }
  });

  it('cases the floor wire so that lit and unpowered read and differ', () => {
    const { linkCasing, wireIdle } = PAINTED_KITS[row.id].marks;
    const casing = rgbOf(linkCasing!.color);
    const { lit } = artOf(row).signal;
    expect(contrastOf(casing, floorGrey(row))).toBeGreaterThanOrEqual(MIN_MARK_CONTRAST);
    expect(contrastOf(rgbOf(lit), casing)).toBeGreaterThanOrEqual(MIN_SIGN_CONTRAST);
    expect(contrastOf(rgbOf(wireIdle!), casing)).toBeGreaterThanOrEqual(2);
    expect(contrastOf(rgbOf(wireIdle!), casing)).toBeLessThanOrEqual(3);
    for (const [signalPowered, colour] of [[false, wireIdle!], [true, lit]] as const) {
      const { ctx, lines } = createRecordedContext();
      composed(row).tiles.signal_wire_floor(ctx, 0, 0, TILE, 'all', PLAIN, { ...paintEnv(row), signalPowered }, false, false);
      const made = strokedWith(lines);
      // The trace and the node, each cased: a wider dark stroke, then the colour of the state.
      expect(made.map((stroke) => stroke.color)).toEqual([linkCasing!.color, colour, linkCasing!.color, colour]);
      expect(made[0].width).toBeGreaterThan(made[1].width);
      expect(made[2].width).toBeGreaterThan(made[3].width);
    }
  });

  it('leaves the floor wire and the badges of the other styles as they were', () => {
    const dungeon = composePaintedPainters(dungeonStub().cells, PAINTED_KITS.dungeon);
    expect(dungeon.tiles.signal_wire_floor).toBe(RUNEWARD_PAINTERS.tiles.signal_wire_floor);
    for (const style of ['runeward', 'runeward_dungeon'] as const) {
      expect(drawn(renderer(style), 'signal_wire_floor').join()).not.toContain(PAINTED_KITS[row.id].marks.linkCasing!.color);
      expect(drawn(renderer(style), 'dirt_cc2').join()).not.toContain(PAINTED_KITS[row.id].marks.lookAlikeBadge!.ink);
    }
  });

  it('outlines a recessed wall', () => {
    const colours = strokes(drawn(renderer(row.id), 'recessed_wall'));
    expect(colours).toEqual([artOf(row).mark.recessedWall.dark, artOf(row).mark.recessedWall.light]);
    for (const colour of colours) expectReadable(row, colour, 'recessed wall line');
  });

  it('marks the hidden walls for the eye boots', () => {
    const of = renderer(row.id);
    for (const id of ['invisible_wall', 'appearing_wall']) {
      const colours = strokes(drawn(of, id, PLAIN, 'all', true));
      expect(colours, id).toHaveLength(1);
      expectReadable(row, colours[0], id);
    }
  });

  it('dashes the ghost of an open coloured toggle wall', () => {
    const of = renderer(row.id);
    for (const colour of ['red', 'blue', 'yellow'] as const) {
      const ink = artOf(row).keys[colour].main;
      expect(strokes(drawn(of, `toggle_wall_${colour}_open`)), colour).toContain(ink);
      expectReadable(row, ink, colour);
    }
    expectReadable(row, artOf(row).keys.green.main, 'green');
  });
});

describe.each(LIGHT_STYLES)('painted sheets by style and hero: $id', (row) => {
  beforeEach(() => loadTestConfigs());

  it('loads the sheets of the shown hero only', () => {
    const atlases = stubs();
    const of = renderer('modern', atlases);
    for (const atlas of Object.values(atlases)) expect(atlas.loadHeroes).not.toHaveBeenCalled();
    of.setPlayerSkin(row.hero);
    void of.ensureHeroArt();
    for (const [id, atlas] of Object.entries(atlases)) expect(atlas.loadHeroes.mock.calls.length > 0, id).toBe(id === row.id);
  });

  it('keys the appearance by the sheets of the shown hero', () => {
    const of = renderer(row.id);
    expect(of.getAppearanceKey()).toContain(`hero${row.version}`);
    of.setPlayerSkin('hero_knight');
    expect(of.getAppearanceKey()).toContain('herod1');
  });

  it('frees the cells of a painted style left for another one', () => {
    const atlases = stubs();
    const of = renderer(row.id, atlases);
    of.setStyle('runeward_dungeon');
    expect(atlases[row.id].releaseCells).toHaveBeenCalledTimes(1);
    expect(atlases.dungeon.releaseCells).not.toHaveBeenCalled();
    of.setStyle(row.id);
    expect(atlases.dungeon.releaseCells).toHaveBeenCalledTimes(1);
  });

  it('keeps the cells the shown hero still needs', () => {
    const atlases = stubs();
    const of = renderer(row.id, atlases);
    of.setPlayerSkin(row.hero);
    of.setStyle('modern');
    expect(atlases[row.id].releaseCells).not.toHaveBeenCalled();
  });
});

interface Stroked {
  readonly color: string;
  readonly alpha: number;
  readonly width: number;
}

/** Every stroke of a recorded drawing with the colour, opacity and width in force when it was made. */
function strokedWith(lines: readonly string[]): Stroked[] {
  const made: Stroked[] = [];
  let color = '';
  let alpha = 1;
  let width = 1;
  for (const line of lines) {
    const set = /^(strokeStyle|globalAlpha|lineWidth) = "?([^"]+)"?$/.exec(line);
    if (set?.[1] === 'strokeStyle') color = set[2];
    else if (set?.[1] === 'globalAlpha') alpha = Number(set[2]);
    else if (set?.[1] === 'lineWidth') width = Number(set[2]);
    else if (line === 'stroke()') made.push({ color, alpha, width });
  }
  return made;
}

/** The mechanism links, the objective and the planned path of a board that has one of each kind. */
function overlayLines(of: PixelRenderer, casing = true): string[] {
  const at = (x: number, y: number) => ({ x, y });
  const inner = (of as unknown as { linkEnv: LinkOverlayEnv }).linkEnv;
  const env: LinkOverlayEnv = {
    ...inner,
    ...(casing ? {} : { linkCasing: () => undefined }),
    plannedPath: () => [at(0, 0), at(1, 0), at(2, 0)],
    showMechanismLinks: () => true,
    hoveredGridPoint: () => null,
    objectivePoint: () => at(2, 2),
    isBlockCovered: () => false,
    terrainFeatures: () => ({
      toggleButtons: [at(0, 1)],
      toggleWalls: [at(1, 1)],
      channelButtons: new Map([['red', [at(0, 2)]]]),
      channelWalls: new Map([['red', [at(1, 2)]]]),
      flameButtons: [at(0, 3)],
      flameTargets: [at(1, 3)],
      teleporterGroups: new Map([['a', [at(0, 4), at(1, 4)]]])
    }) as unknown as ReturnType<LinkOverlayEnv['terrainFeatures']>
  };
  const engine = {
    getTerrain: () => [['floor', 'floor', 'floor']],
    getTrapLinks: () => [{ buttonX: 0, buttonY: 5, trapX: 1, trapY: 5 }],
    getCloneLinks: () => [{ buttonX: 0, buttonY: 6, clonerX: 1, clonerY: 6 }],
    getSignalLinks: () => [{ fromX: 0, fromY: 7, toX: 1, toY: 7 }]
  } as unknown as PlayEngine;
  const { ctx, lines } = createRecordedContext();
  (ctx as unknown as { canvas: object }).canvas = { width: TILE * 10, height: TILE * 10 };
  drawPlannedPath(env, ctx, 0, 0, TILE, env.settings());
  drawMechanismLinksAndObjective(env, ctx, engine, 0, 0, TILE);
  return lines.filter((line) => !line.startsWith('canvas ='));
}

type Rgb = readonly number[];
const rgbOf = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
const over = (top: Rgb, alpha: number, under: Rgb): Rgb => top.map((channel, i) => alpha * channel + (1 - alpha) * under[i]);
function contrastOf(a: Rgb, b: Rgb): number {
  const lum = (rgb: Rgb): number => luminanceOf(`#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`);
  const [high, low] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}
/** The grey of the floor's measured luminance. */
function floorGrey(row: LightStyle): Rgb {
  const channel = 255 * (1.055 * row.terrain.luminance.floor ** (1 / 2.4) - 0.055);
  return [channel, channel, channel];
}

describe.each(LIGHT_STYLES)('$id links and path on the light floor', (row) => {
  beforeEach(() => loadTestConfigs());

  it('cases every link, the path and the objective ring at 3:1 on both sides, in every theme', () => {
    const casingColour = PAINTED_KITS[row.id].marks.linkCasing!.color;
    const of = renderer(row.id);
    for (const theme of Object.keys(ConfigRegistry.getGame().themes!)) {
      of.setThemeId(theme);
      const made = strokedWith(overlayLines(of));
      const casings = made.flatMap((stroke, i) => (stroke.color === casingColour && made[i + 1]?.width < stroke.width ? [i] : []));
      // Path and ring; trap, cloner, toggle, channel, flame, two teleport wires, signal; objective ring.
      expect(casings, theme).toHaveLength(11);
      for (const at of casings) {
        const [dark, light] = [made[at], made[at + 1]];
        expect(light.alpha, theme).toBe(dark.alpha);
        const under = over(rgbOf(dark.color), dark.alpha, floorGrey(row));
        expect(contrastOf(under, floorGrey(row)), `casing ${theme} ${light.color}`).toBeGreaterThanOrEqual(MIN_MARK_CONTRAST);
        expect(contrastOf(over(rgbOf(light.color), light.alpha, under), under), `line ${theme} ${light.color}`).toBeGreaterThanOrEqual(MIN_MARK_CONTRAST);
      }
    }
  });

  it('adds the casing strokes and nothing else to the overlays', () => {
    const casing = PAINTED_KITS[row.id].marks.linkCasing!;
    const of = renderer(row.id);
    const plain = strokedWith(overlayLines(of, false));
    expect(plain.length).toBeGreaterThan(0);
    expect(strokedWith(overlayLines(of)).filter((stroke) => stroke.color !== casing.color || stroke.width < TILE * casing.extraWidthTile)).toEqual(plain);
  });

  it.each<GraphicsStyle>(['runeward_dungeon', 'modern', 'runeward'])('leaves the overlay calls of %s as they were', (style) => {
    const of = renderer(style);
    expect(of.linkCasing()).toBeUndefined();
    expect(overlayLines(of)).toEqual(overlayLines(of, false));
    expect(overlayLines(of).join('\n')).not.toContain(PAINTED_KITS[row.id].marks.linkCasing!.color);
  });

  it('keeps the objective halo dark and its ring light', () => {
    const palette = (renderer(row.id) as unknown as { pal(): Record<string, string> }).pal();
    expectReadable(row, palette.objectiveHalo, 'halo');
    expect(luminanceOf(palette.objectiveRing)).toBeGreaterThan(row.terrain.luminance.floor);
  });

  it('marks a fake blue wall of the editor in its own bright yellow', () => {
    const mark = PAINTED_KITS[row.id].marks.fakeWall!;
    expect((luminanceOf(mark) + 0.05) / (row.terrain.luminance.blue_wall + 0.05)).toBeGreaterThanOrEqual(MIN_MARK_CONTRAST);
    const of = renderer(row.id);
    expect(drawn(of, 'blue_wall_fake', PLAIN, 'all', true)).toContain(`fillStyle = "${mark}"`);
    expect(drawn(of, 'blue_wall_real', PLAIN, 'all', true)).not.toContain(`fillStyle = "${mark}"`);
    expect(drawn(of, 'blue_wall_fake')).toEqual(drawn(of, 'blue_wall_real'));
    expect(drawn(renderer('runeward_dungeon'), 'blue_wall_fake', PLAIN, 'all', true).join()).not.toContain(mark);
  });
});

describe.each(LIGHT_STYLES)('$id links of the editor', (row) => {
  beforeEach(() => loadTestConfigs());

  it('cases the link lines and arrows, and leaves them as they were without a casing', () => {
    const casing = renderer(row.id).linkCasing()!;
    expect(renderer('runeward_dungeon').linkCasing()).toBeUndefined();
    for (const draw of [
      (ctx: CanvasRenderingContext2D, made?: typeof casing) => drawLinkLine(ctx, '#ffb300', 0, 0, 1, 1, TILE, made),
      (ctx: CanvasRenderingContext2D, made?: typeof casing) => drawArrow(ctx, '#ffb300', { x: 0, y: 0 }, { x: 1, y: 1 }, TILE, made)
    ]) {
      const [plain, cased] = [undefined, casing].map((made) => {
        const { ctx, lines } = createRecordedContext();
        ctx.lineWidth = 2;
        draw(ctx, made);
        return lines;
      });
      expect(cased).toContain(`strokeStyle = "${casing.color}"`);
      expect(plain).not.toContain(`strokeStyle = "${casing.color}"`);
    }
  });
});

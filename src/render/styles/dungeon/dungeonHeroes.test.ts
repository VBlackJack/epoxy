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

/** The painted heroes: which styles draw them, how the shared states apply, and when their sheet loads. */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn(), playStep: vi.fn() }
}));

import { ConfigRegistry } from '../../../config/ConfigRegistry';
import { GameEngine } from '../../../core/GameEngine';
import type { CompiledLevel, Direction, GraphicsStyle } from '../../../core/types';
import { loadTestConfigs } from '../../../test/loadTestConfigs';
import { createRecordedContext } from '../../../test/runewardTestContext';
import { LightingLayer } from '../../LightingLayer';
import { PixelRenderer } from '../../PixelRenderer';
import type { PlayerSkinId } from '../../playerSkin';
import type { PlayerPoseExtras } from '../runeward/runewardCharacter';
import type { PaintedAtlas, RasterCells } from '../painted/atlasTypes';
import biomes from './assets/biomes.json';
import heroes from './assets/heroes.json';
import { PLAYER_RING } from '../painted/heroFigure';
import terrain from './assets/terrain.json';
import { createPaintedAtlasFrom, type AtlasImage, type PaintedSheets } from '../painted/rasterAtlas';

const TILE = 48;
const DIRECTIONS: readonly Direction[] = ['N', 'E', 'S', 'W'];
const MIRROR = 'scale(-1, 1)';

/** An atlas whose cells record their name and tint; `ready` stands for the hero sheet. */
function stubAtlas(ready = true) {
  const tints: unknown[] = [];
  const cells: RasterCells = {
    version: '1',
    has: () => ready,
    draw: (ctx, name, x, y, size, options) => {
      tints.push(options?.tint ?? null);
      ctx.drawImage({ label: `cell:${name}` } as unknown as CanvasImageSource, x, y, size, size);
      return true;
    }
  };
  const atlas: PaintedAtlas = {
    cells,
    ready,
    load: () => Promise.resolve(true),
    loadHeroes: vi.fn(() => Promise.resolve(true)),
    releaseCells: () => undefined,
    setOnArrival: () => undefined
  };
  return { atlas, tints };
}

function renderer(style: GraphicsStyle, skin: PlayerSkinId, atlas = stubAtlas().atlas): PixelRenderer {
  const made = new PixelRenderer();
  made.setStyle(style);
  made.setPlayerSkin(skin);
  made.setPaintedAtlases({ dungeon: atlas });
  return made;
}

interface Pose {
  readonly dir?: Direction;
  readonly frame?: number;
  readonly alive?: boolean;
  readonly extras?: PlayerPoseExtras;
}

function drawn(of: PixelRenderer, pose: Pose = {}): string[] {
  const { ctx, lines } = createRecordedContext();
  of.drawPlayer(ctx, 0, 0, TILE, pose.dir ?? 'S', false, pose.alive ?? true, pose.frame ?? 0, 0, pose.extras ?? {});
  return lines;
}

const cellNames = (lines: readonly string[]): string[] => lines.flatMap((line) => /^drawImage\(cell:([a-zA-Z0-9_]+)/.exec(line)?.[1] ?? []);
const mirrorsBeforeCell = (lines: readonly string[]): number =>
  lines.slice(0, lines.findIndex((line) => line.startsWith('drawImage(cell:'))).filter((line) => line === MIRROR).length;

describe('the painted heroes in the renderer', () => {
  beforeEach(() => loadTestConfigs());

  it('draws the knight for the default skin of the dungeon style, and the chosen hero in both hero styles', () => {
    expect(cellNames(drawn(renderer('runeward_dungeon', 'default')))).toEqual(['hero_knight_S0']);
    expect(cellNames(drawn(renderer('runeward_dungeon', 'runeward_scribe')))).toEqual(['hero_knight_S0']);
    for (const style of ['runeward_dungeon', 'modern'] as const) {
      expect(cellNames(drawn(renderer(style, 'hero_dwarf')))).toEqual(['hero_dwarf_S0']);
    }
    expect(cellNames(drawn(renderer('modern', 'default')))).toEqual([]);
  });

  it('takes the cell of the facing and the stride, the west one unmirrored', () => {
    const of = renderer('modern', 'hero_ranger');
    for (const dir of DIRECTIONS) {
      for (const frame of [0, 1, 2]) {
        const lines = drawn(of, { dir, frame });
        expect(cellNames(lines)).toEqual([`hero_ranger_${dir}${frame}`]);
        // The shared mirror of a west view is undone before the blit: an even number of them.
        expect(mirrorsBeforeCell(lines)).toBe(dir === 'W' ? 2 : 0);
      }
    }
    expect(cellNames(drawn(of, { dir: 'E', frame: 1, extras: { skating: true } }))).toEqual(['hero_ranger_E0']);
  });

  it('undoes the west mirror after the skating lean, right before the blit', () => {
    const lines = drawn(renderer('modern', 'hero_ranger'), { dir: 'W', extras: { skating: true } });
    const blit = lines.findIndex((line) => line.startsWith('drawImage(cell:'));
    const lean = lines.slice(0, blit).findIndex((line) => line.startsWith('rotate('));
    expect(lean).toBeGreaterThanOrEqual(0);
    expect(lines.slice(0, blit).lastIndexOf(MIRROR)).toBeGreaterThan(lean);
  });

  it('tints the painted figure only when dead, by the cause of death', () => {
    const art = ConfigRegistry.getGame().runewardArt!;
    const { atlas, tints } = stubAtlas();
    const of = renderer('modern', 'hero_cleric', atlas);
    drawn(of);
    for (const deathCause of ['fire', 'water', 'other'] as const) drawn(of, { alive: false, extras: { deathCause } });
    expect(tints).toEqual([
      null,
      { color: art.character.outline, amount: 0.62 },
      { color: art.water.deep, amount: 0.45 },
      { color: art.floor.light, amount: 0.35 }
    ]);
  });

  it('lays worn boots over the figure except from behind', () => {
    const of = renderer('modern', 'hero_rogue');
    const extras: PlayerPoseExtras = { boots: ['ice'] };
    expect(drawn(of, { extras }).length).toBeGreaterThan(drawn(of).length);
    expect(drawn(of, { dir: 'N', extras })).toEqual(drawn(of, { dir: 'N' }));
  });

  it('draws no hero in the other styles, nor over the Julien skin', () => {
    for (const style of ['runeward', 'runeward_parchment', 'retro', 'retro32', 'sepia'] as const) {
      expect(cellNames(drawn(renderer(style, 'hero_dwarf'))), style).toEqual([]);
      expect(renderer(style, 'hero_dwarf').characterFamily(), style).not.toBe('heroes');
    }
    for (const style of ['runeward_dungeon', 'modern'] as const) {
      expect(cellNames(drawn(renderer(style, 'julien'))), style).toEqual([]);
    }
  });

  it('keeps the vector hero of the style while the sheet is not there', () => {
    const waiting = stubAtlas(false).atlas;
    const plain = new PixelRenderer();
    plain.setStyle('modern');
    expect(drawn(renderer('modern', 'hero_dwarf', waiting))).toEqual(drawn(plain));
    expect(cellNames(drawn(renderer('runeward_dungeon', 'default', waiting)))).toEqual([]);
  });

  it('asks for the sheet only once a hero can be on screen', () => {
    const { atlas } = stubAtlas();
    const of = renderer('modern', 'default', atlas);
    expect(atlas.loadHeroes).not.toHaveBeenCalled();
    of.setPlayerSkin('hero_sorceress');
    expect(atlas.loadHeroes).toHaveBeenCalledTimes(1);
    of.setPlayerSkin('julien');
    of.setStyle('runeward_dungeon');
    expect(atlas.loadHeroes).toHaveBeenCalledTimes(2);
  });

  it('asks again for a sheet that failed, and draws the hero once it is there', async () => {
    let there = false;
    const stub = stubAtlas();
    const atlas: PaintedAtlas = {
      ...stub.atlas,
      cells: { ...stub.atlas.cells, has: () => there },
      loadHeroes: vi.fn().mockResolvedValueOnce(false).mockImplementation(() => Promise.resolve((there = true)))
    };
    const of = renderer('modern', 'default', atlas);
    await expect(of.ensureHeroArt()).resolves.toBe(true);
    expect(atlas.loadHeroes).not.toHaveBeenCalled();
    of.setPlayerSkin('hero_dwarf');
    expect(cellNames(drawn(of))).toEqual([]);
    await expect(of.ensureHeroArt()).resolves.toBe(true);
    expect(atlas.loadHeroes).toHaveBeenCalledTimes(2);
    expect(cellNames(drawn(of))).toEqual(['hero_dwarf_S0']);
  });

  it('reports a missing sheet only when a hero is on screen', async () => {
    const atlas: PaintedAtlas = { ...stubAtlas(false).atlas, loadHeroes: () => Promise.resolve(false) };
    await expect(renderer('modern', 'hero_dwarf', atlas).ensureHeroArt()).resolves.toBe(false);
    await expect(renderer('runeward_dungeon', 'default', atlas).ensureHeroArt()).resolves.toBe(false);
    await expect(renderer('runeward_dungeon', 'julien', atlas).ensureHeroArt()).resolves.toBe(true);
  });

  it('changes what it looks like when the sheet arrives on the neon board', () => {
    const { atlas } = stubAtlas(false);
    const of = renderer('modern', 'hero_knight', atlas);
    const before = of.getAppearanceKey();
    of.setPaintedAtlases({ dungeon: stubAtlas().atlas });
    expect(of.getAppearanceKey()).not.toBe(before);
  });
});

describe('the hero sheet on its own', () => {
  const sheets: PaintedSheets = {
    terrain: { url: 'terrain', manifest: terrain },
    biomes: { url: 'biomes', manifest: biomes },
    heroes: { url: 'heroes', manifest: heroes }
  };
  const images = (): AtlasImage => ({ src: '', decode: () => Promise.resolve() });

  it('is usable without the ground sheets and announces its arrival', async () => {
    const arrived = vi.fn();
    const atlas = createPaintedAtlasFrom(sheets, images);
    atlas.setOnArrival(arrived);
    await expect(atlas.loadHeroes()).resolves.toBe(true);
    expect([atlas.ready, atlas.cells.has('hero_knight_S0'), atlas.cells.has('crypt_floor')]).toEqual([false, true, false]);
    expect(arrived).toHaveBeenCalledTimes(1);
  });

  it('announces the ground again when the heroes arrived while it was settling', async () => {
    const readyAtEachArrival: boolean[] = [];
    const atlas = createPaintedAtlasFrom(sheets, images);
    atlas.setOnArrival(() => readyAtEachArrival.push(atlas.ready));
    await Promise.all([atlas.load(), atlas.loadHeroes()]);
    expect(readyAtEachArrival.at(-1)).toBe(true);
    const announced = readyAtEachArrival.length;
    await atlas.load();
    await atlas.loadHeroes();
    expect(readyAtEachArrival).toHaveLength(announced);
  });
});

const ROOM = 8;
const FRAME = 240;
/** Long enough for the gliding player to come to rest. */
const SETTLING_FRAMES = 200;
const FRAME_MS = 16;
const RING = `strokeStyle = ${JSON.stringify(PLAYER_RING.color)}`;

function room(canopyOverPlayer: boolean): CompiledLevel {
  const grid = <T>(cell: (x: number, y: number) => T): T[][] =>
    Array.from({ length: ROOM }, (_, y) => Array.from({ length: ROOM }, (_, x) => cell(x, y)));
  return {
    id: 'ring-room',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { x: 3, y: 3, dir: 'S' },
    terrain: grid((x, y) => (x === 0 || y === 0 || x === ROOM - 1 || y === ROOM - 1 ? 'wall' : 'floor')),
    items: grid(() => null),
    entities: [],
    trapLinks: [],
    cloneLinks: [],
    ...(canopyOverPlayer ? { canopies: [{ x: 3, y: 3 }] } : {})
  };
}

/** One frame of the game: its calls, with a line where the light is laid. */
function frameOf(style: GraphicsStyle, skin: PlayerSkinId, canopy = false, stepEast = false): string[] {
  const { ctx, lines } = createRecordedContext();
  (ctx as unknown as { canvas: object }).canvas = { width: FRAME, height: FRAME, clientWidth: 0 };
  vi.stubGlobal('document', {
    createElement: () => {
      const offscreen = createRecordedContext().ctx;
      const canvas = { width: FRAME, height: FRAME, getContext: () => offscreen };
      (offscreen as unknown as { canvas: object }).canvas = canvas;
      return canvas;
    }
  });
  vi.spyOn(LightingLayer.prototype, 'render').mockImplementation(() => void lines.push('light()'));
  const engine = new GameEngine();
  engine.loadLevel(room(canopy));
  if (canopy) vi.spyOn(engine as { getCanopyCells(): ReadonlySet<number> }, 'getCanopyCells').mockReturnValue(new Set([3 * ROOM + 3]));
  const board = renderer(style, skin);
  board.renderViewport(ctx, engine);
  if (stepEast) {
    expect(engine.attemptPlayerMove('E')).toBe(true);
    const start = performance.now();
    // The glide follows the clock of the frames, so each one comes a frame later than the last.
    const clock = vi.spyOn(performance, 'now');
    for (let frame = 0; frame < SETTLING_FRAMES; frame += 1) {
      clock.mockReturnValue(start + frame * FRAME_MS);
      lines.length = 0;
      board.renderViewport(ctx, engine);
    }
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  return lines;
}

describe('the player on the board', () => {
  beforeEach(() => loadTestConfigs());

  const lightAt = (lines: readonly string[]): number => lines.indexOf('light()');
  const heroAt = (lines: readonly string[]): number => lines.findIndex((line) => line.startsWith('drawImage(cell:hero_'));

  it('draws a painted hero over the light, in both styles that have one', () => {
    for (const style of ['runeward_dungeon', 'modern'] as const) {
      const lines = frameOf(style, 'hero_cleric');
      expect(lightAt(lines), style).toBeGreaterThanOrEqual(0);
      expect(heroAt(lines), style).toBeGreaterThan(lightAt(lines));
      expect(cellNames(lines).filter((name) => name.startsWith('hero_')), style).toHaveLength(1);
    }
  });

  it('keeps a painted hero under the light where a canopy covers him', () => {
    const lines = frameOf('runeward_dungeon', 'hero_cleric', true);
    expect(heroAt(lines)).toBeGreaterThanOrEqual(0);
    expect(heroAt(lines)).toBeLessThan(lightAt(lines));
  });

  it('draws him over the light again once he has stepped out from under the canopy', () => {
    const lines = frameOf('runeward_dungeon', 'hero_cleric', true, true);
    expect(heroAt(lines)).toBeGreaterThan(lightAt(lines));
  });

  it('marks the floor under the player of the dungeon style, before the figure, whoever it is', () => {
    const painted = frameOf('runeward_dungeon', 'default');
    expect(painted.indexOf(RING)).toBeGreaterThan(lightAt(painted));
    expect(painted.indexOf(RING)).toBeLessThan(heroAt(painted));
    const julien = frameOf('runeward_dungeon', 'julien');
    expect(julien.indexOf(RING)).toBeGreaterThanOrEqual(0);
    expect(julien.indexOf(RING)).toBeLessThan(lightAt(julien));
    for (const style of ['modern', 'runeward'] as const) expect(frameOf(style, 'default'), style).not.toContain(RING);
  });
});

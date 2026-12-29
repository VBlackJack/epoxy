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

/** A look-alike moves as its model does: its mark goes over the last pass that paints the cell. */

import { createHash } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn() }
}));

/** The marks are reduced to one line of the draw log each, so a log can be compared with that of the model. */
vi.mock('./cc2Variants', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./cc2Variants')>()),
  paintCc2Mark: (ctx: MarkedContext): void => ctx.lookAlikeMark()
}));

vi.mock('./cc3dPainters', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./cc3dPainters')>()),
  paintCc3dFloatingBlock: (ctx: MarkedContext): void => ctx.lookAlikeMark()
}));

import { ConfigRegistry } from '../config/ConfigRegistry';
import { GameEngine } from '../core/GameEngine';
import type { CompiledLevel, GraphicsStyle } from '../core/types';
import { createTestBundle } from '../test/loadTestConfigs';
import { createRecordedContext } from '../test/runewardTestContext';
import { CC2_TERRAIN_VARIANTS } from './cc2Variants';
import { FLOATING_BLOCK_COLORS, LOOK_ALIKE_MODELS, withLookAlikes } from './lookAlikeAnimation';
import { PixelRenderer } from './PixelRenderer';
import { RETRO_SPRITE_ANIMATED_TILES } from './retroCompose';
import type { PaintedAtlas, RasterCells } from './styles/painted/atlasTypes';
import { PAINTED_KITS } from './styles/painted/kits';
import { RENDER_STYLES } from './styles/renderStyles';
import { RUNEWARD_PAINTERS } from './styles/runeward/runewardTiles';
import { NATIVE_SLIME_TILE_ID } from '../config/constants';

/** The calls the test adds to the recording contexts. */
type MarkedContext = CanvasRenderingContext2D & {
  lookAlikeMark(): void;
  cellBegin(pass: string): void;
  cellEnd(): void;
};

const STYLES: readonly GraphicsStyle[] = RENDER_STYLES.filter((style) => style.painterSet === null).map((style) => style.id);
const MARK_LINE = 'lookAlikeMark()';
const CELL_BEGIN = 'cellBegin(';
const CELL_END = 'cellEnd()';
const ANIMATED_BEGIN = 'cellBegin("animated")';
const CANVAS_SIZE = 240;
const FRAME_MS = 16;
const FRAMES = 4;
/** Animation ticks between two drawn frames, more than one retro phase. */
const TICKS_PER_FRAME = 9;
const MAP_WIDTH = 7;
const MAP_HEIGHT = 5;
/** The cell under test, with a wall north of it so the floor shadow is redrawn too. */
const CELL = { x: 3, y: 2 };
const NATIVE_ID = 'look-alike-scene';
const IMPORTED_ID = `${NATIVE_ID}~epoxy`;
/**
 * Look-alikes whose neighbours are not drawn as those of their model, so only the cell itself is compared: a steel wall
 * is not in the wall join and shadow caster lists, so the wall and the floor around it do not take it for a wall.
 */
const OWN_SURROUNDINGS: ReadonlySet<string> = new Set(['steel_wall']);
/** A look-alike of the trap that stands open, where the trap of the model starts closed: the model is drawn open. */
const OPEN_TRAP = 'trap_open';

function level(tileId: string, id: string): CompiledLevel {
  const terrain = Array.from({ length: MAP_HEIGHT }, () => Array.from({ length: MAP_WIDTH }, () => 'floor'));
  terrain[CELL.y][CELL.x] = tileId;
  terrain[CELL.y - 1][CELL.x] = 'wall';
  return {
    id,
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { x: 1, y: 1, dir: 'S' },
    terrain,
    items: terrain.map((row) => row.map(() => null)),
    entities: [],
    trapLinks: [],
    cloneLinks: []
  } as unknown as CompiledLevel;
}

/** Styles with painters of their own: the Runeward ones, and the painted ones once their sheets have loaded. */
const PAINTER_STYLES = RENDER_STYLES.filter((style) => style.painterSet === 'runeward');
/** Look-alikes the Runeward set must hold, so the comparisons of the painter styles cannot be empty. */
const RUNEWARD_MOVING: readonly string[] = [
  'teleport_forward', 'teleport_turning', 'teleport_random', 'teleport_red_cc2', 'teleport_red_cc2_off', 'turtle_cc2',
  'flame_jet_cc2_on'
];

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

/** The draw log of each segment painting the cell: from its cellBegin line to its cellEnd line. */
function cellSegments(logs: readonly (readonly string[])[]): string[][] {
  return logs.flatMap((lines) =>
    lines.flatMap((line, start) => (line.startsWith(CELL_BEGIN) ? [lines.slice(start, lines.indexOf(CELL_END, start))] : []))
  );
}

/** `segment` with its gradients numbered from its own first one: what is drawn around the cell shifts their numbers. */
function ownGradients(segment: readonly string[]): string[] {
  const numbers = new Map<string, number>();
  return segment.map((line) => line.replace(/gradient#(\d+)/g, (_match, number: string) => {
    if (!numbers.has(number)) numbers.set(number, numbers.size + 1);
    return `gradient#${numbers.get(number)}`;
  }));
}

const unmarked = (logs: readonly (readonly string[])[]): string[][] => logs.map((lines) => lines.filter((line) => line !== MARK_LINE));
const markCount = (logs: readonly (readonly string[])[]): number => logs.flat().filter((line) => line === MARK_LINE).length;

describe('look-alikes of an animated tile', () => {
  let logs: string[][] = [];

  /**
   * A recording canvas. Its label in a draw log tells its content (the pixels put on it, else its own draw log without
   * the marks), since sprites cached by an earlier run make the creation order differ between two runs.
   */
  const canvas = (): HTMLCanvasElement => {
    const { ctx, lines } = createRecordedContext();
    logs.push(lines);
    let pixels = '';
    const made = {
      width: CANVAS_SIZE,
      height: CANVAS_SIZE,
      get label(): string {
        const content = pixels || lines.filter((line) => line !== MARK_LINE).join('\n');
        return `<canvas ${createHash('sha256').update(content).digest('hex')}>`;
      },
      getContext: () => ctx
    };
    Object.assign(ctx, {
      canvas: made,
      createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
      putImageData: (image: ImageData) => {
        pixels = Buffer.from(image.data).toString('base64');
      }
    });
    lines.length = 0;
    return made as unknown as HTMLCanvasElement;
  };

  beforeEach(() => {
    // Lights are chosen by tile id and are not part of this: a look-alike gives off none.
    // Switched off before the configs are applied: the renderer keeps the settings it resolved from them.
    const bundle = createTestBundle();
    Object.assign(bundle.game.graphics ?? {}, { lightingEnabled: false });
    ConfigRegistry.applyConfigs(bundle);
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    vi.stubGlobal('document', { createElement: canvas });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** The draw logs, over a few frames of a map holding `tileId`, of the board and of every canvas the cell is painted on. */
  function play(style: GraphicsStyle, tileId: string, levelId: string = NATIVE_ID, openTrap = false, modelArt = false): string[][] {
    logs = [];
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += FRAME_MS));
    const engine = new GameEngine();
    engine.loadLevel(level(tileId, levelId));
    if (openTrap) vi.spyOn(engine, 'isCellClosedTrap').mockReturnValue(false);
    const renderer = new PixelRenderer();
    renderer.setStyle(style);
    renderer.setThemeId('cyber_neon');
    renderer.setPaintedAtlases({ dungeon: stubAtlas(), circuit: stubAtlas(), toy: stubAtlas(), saga: stubAtlas() });
    renderer.setViewportTiles(MAP_WIDTH);
    const paint = renderer.drawTile.bind(renderer);
    let depth = 0;
    vi.spyOn(renderer, 'drawTile').mockImplementation((...args) => {
      // A look-alike draws its model through drawTile again: only the outer call bounds the cell.
      const ctx = args[0] as MarkedContext;
      const nb = args[8];
      const outer = depth === 0 && nb?.cx === CELL.x && nb?.cy === CELL.y;
      if (outer) ctx.cellBegin(args[7] ?? 'all');
      depth += 1;
      // The native slime has a look of its own: its look-alikes are held to the art of the id, not to the native tile.
      if (outer && modelArt) (renderer as unknown as { drawTileArt: typeof paint }).drawTileArt(...args);
      else paint(...args);
      depth -= 1;
      if (outer) ctx.cellEnd();
    });
    const main = canvas().getContext('2d') as CanvasRenderingContext2D;
    for (let frame = 0; frame < FRAMES; frame++) {
      renderer.renderViewport(main, engine);
      for (let tick = 0; tick < TICKS_PER_FRAME; tick++) renderer.incrementFrame();
    }
    return logs.filter((lines, index) => index === 0 || lines.some((line) => line.startsWith(CELL_BEGIN)));
  }

  /** The look-alike is drawn as its model, its mark ending the pass that paints last. */
  function expectModelWithMark(style: GraphicsStyle, tileId: string, model: string): void {
    const expected = play(style, model, NATIVE_ID, tileId === OPEN_TRAP, model === NATIVE_SLIME_TILE_ID);
    const actual = play(style, tileId);
    if (OWN_SURROUNDINGS.has(tileId)) {
      const cells = (logs: readonly (readonly string[])[]): string[][] =>
        STYLES.includes(style) ? cellSegments(logs) : cellSegments(logs).map(ownGradients);
      expect(cells(unmarked(actual))).toEqual(cells(expected));
    } else expect(unmarked(actual)).toEqual(expected);
    const segments = cellSegments(actual);
    const moves = segments.some((segment) => segment[0] === ANIMATED_BEGIN);
    const last = segments.filter((segment) => (segment[0] === ANIMATED_BEGIN) === moves);
    expect(last.length).toBeGreaterThan(0);
    // The mark ends every drawing of the pass that paints last, and is painted nowhere else.
    for (const segment of last) expect(segment[segment.length - 1]).toBe(MARK_LINE);
    expect(markCount(actual)).toBe(last.length);
  }

  it('extends a set with the look-alikes of its members only', () => {
    const extended = withLookAlikes(new Set(['water']));
    expect([...extended].sort()).toEqual(['water', ...Object.keys(FLOATING_BLOCK_COLORS)].sort());
  });

  it('maps every terrain variant and every floating block to its model', () => {
    expect(Object.keys(LOOK_ALIKE_MODELS).sort()).toEqual(
      [...Object.keys(CC2_TERRAIN_VARIANTS), ...Object.keys(FLOATING_BLOCK_COLORS)].sort()
    );
  });

  it('covers the look-alikes that move in 16-Bit Retro', () => {
    const moving = [...withLookAlikes(RETRO_SPRITE_ANIMATED_TILES)].filter((id) => id in LOOK_ALIKE_MODELS);
    expect(moving).toEqual(expect.arrayContaining([
      'teleport_forward', 'teleport_turning', 'teleport_random', 'teleport_red_cc2', 'teleport_red_cc2_off', 'turtle_cc2',
      'flame_jet_cc2_on', ...Object.keys(FLOATING_BLOCK_COLORS)
    ]));
  });

  for (const style of STYLES) {
    describe(style, () => {
      for (const [tileId, model] of Object.entries(LOOK_ALIKE_MODELS)) {
        it(`${tileId} is drawn as ${model} with its mark on top`, () => expectModelWithMark(style, tileId, model));
      }
    });
  }

  it('holds the moving look-alikes in the Runeward set', () => {
    expect([...RUNEWARD_PAINTERS.animatedTiles]).toEqual(expect.arrayContaining([...RUNEWARD_MOVING]));
  });

  for (const { id: style, rasterAtlas } of PAINTER_STYLES) {
    describe(style, () => {
      if (rasterAtlas !== null) {
        it('draws with its painted cells', () => {
          expect(play(style, 'floor').flat().some((line) => line.includes('cell:'))).toBe(true);
        });
      }

      const ownArt = rasterAtlas !== null && PAINTED_KITS[rasterAtlas].extraCells;
      for (const [tileId, model] of Object.entries(LOOK_ALIKE_MODELS)) {
        if (tileId in FLOATING_BLOCK_COLORS) {
          it(`${tileId} is painted once, by its own still painter`, () => {
            const actual = play(style, tileId);
            const segments = cellSegments(actual);
            const still = segments.filter((segment) => segment[0] !== ANIMATED_BEGIN);
            const animated = segments.filter((segment) => segment[0] === ANIMATED_BEGIN);
            expect(still.length).toBeGreaterThan(0);
            expect(animated.length).toBeGreaterThan(0);
            for (const segment of still) expect(segment.length).toBeGreaterThan(1);
            for (const segment of animated) expect(segment).toHaveLength(1);
            expect(markCount(actual)).toBe(0);
          });
        } else if (tileId === 'steel_wall' && ownArt) {
          it(`${tileId} has art of its own`, () => {
            const actual = play(style, tileId);
            expect(cellSegments(actual).flat().some((line) => line.includes('cell:steel_wall'))).toBe(true);
            expect(markCount(actual)).toBe(0);
          });
        } else {
          it(`${tileId} is drawn as ${model} with its mark on top`, () => expectModelWithMark(style, tileId, model));
        }
      }
    });
  }

  // A style with painters of its own visits only its own animated set, not those of the shared drawing.
  for (const { id: style } of PAINTER_STYLES) {
    it(`${style}: repaints the look-alike cells of its own animated set only`, () => {
      const lookAlikes = Object.keys(LOOK_ALIKE_MODELS);
      const repainted = lookAlikes.filter((id) => cellSegments(play(style, id)).some((segment) => segment[0] === ANIMATED_BEGIN));
      expect(repainted).toEqual(lookAlikes.filter((id) => RUNEWARD_PAINTERS.animatedTiles.has(id)));
    });
  }

  for (const style of ['retro', 'runeward', 'saga'] as const) {
    it(`${style}: leaves the badge out on an imported level and still moves the model`, () => {
      const actual = play(style, 'turtle_cc2', IMPORTED_ID);
      expect(markCount(actual)).toBe(0);
      expect(cellSegments(actual).filter((segment) => segment[0] === ANIMATED_BEGIN)).toHaveLength(FRAMES);
      expect(actual).toEqual(play(style, CC2_TERRAIN_VARIANTS.turtle_cc2.base, IMPORTED_ID));
    });
  }
});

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
 * How the signal tiles and signal links are drawn: every tile kind looks different powered and unpowered in
 * the flat, neon and sprite styles, and the links show on hover of either end or with the mechanism links on.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn(), playStep: vi.fn() }
}));

import { ConfigRegistry } from '../config/ConfigRegistry';
import { GameEngine } from '../core/GameEngine';
import type { CompiledLevel, GraphicsStyle, SignalLink } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { usesNativeRules } from './pixelLinkOverlays';
import { PixelRenderer } from './PixelRenderer';
import { CABLE_STYLE } from './signalCableArt';
import { SIGNAL_TILE_KINDS } from './signalTilePainter';

const SCENE_SIZE = 8;
const CANVAS_PX = 256;
const TILE_PX = 32;
const FRAME_MS = 16;
const THEME_ID = 'cyber_neon';
const CELL = { x: 3, y: 3 };
const SIGNAL_TILE_IDS = Object.keys(SIGNAL_TILE_KINDS);

type DrawStyle = 'flat' | 'neon' | 'retro' | 'retro32';
const DRAW_STYLES: ReadonlyArray<readonly [DrawStyle, GraphicsStyle]> = [
  ['flat', 'modern'],
  ['neon', 'modern'],
  ['retro', 'retro'],
  ['retro32', 'retro32']
];

interface Call {
  readonly name: string;
  readonly args: unknown[];
}

interface FakeCanvas {
  width: number;
  height: number;
  readonly calls: Call[];
  getContext(kind: string): CanvasRenderingContext2D;
  toDataURL(): string;
}

function createCanvas(width: number, height: number, registry?: FakeCanvas[]): FakeCanvas {
  const calls: Call[] = [];
  const props: Record<string, unknown> = {};
  const canvas: FakeCanvas = { width, height, calls, getContext: () => ctx, toDataURL: () => '' };
  registry?.push(canvas);
  const ctx = new Proxy(props, {
    get(target, prop: string) {
      if (prop === 'canvas') return canvas;
      if (prop in target) return target[prop];
      return (...args: unknown[]): unknown => {
        calls.push({ name: prop, args });
        if (prop === 'createImageData') return { data: new Uint8ClampedArray(Number(args[0]) * Number(args[1]) * 4) };
        if (prop === 'createPattern') return {};
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return { addColorStop: () => undefined };
        return undefined;
      };
    },
    set(target, prop: string, value: unknown) {
      target[prop] = value;
      calls.push({ name: `set ${prop}`, args: [value] });
      return true;
    }
  }) as unknown as CanvasRenderingContext2D;
  return canvas;
}

/** A level of floor with one tile of the given id, plus signal links when given. */
function levelWith(tileId: string | null, links?: SignalLink[], extra: Array<[number, number, string]> = []): CompiledLevel {
  const terrain = Array.from({ length: SCENE_SIZE }, () => Array.from({ length: SCENE_SIZE }, () => 'floor'));
  if (tileId !== null) terrain[CELL.y][CELL.x] = tileId;
  for (const [x, y, id] of extra) terrain[y][x] = id;
  const level: CompiledLevel = {
    id: 'signal-render',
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
  };
  if (links !== undefined) level.signalLinks = links;
  return level;
}

describe('signal tiles and links in the renderer', () => {
  let created: FakeCanvas[] = [];

  beforeEach(() => {
    loadTestConfigs();
    created = [];
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += FRAME_MS));
    vi.stubGlobal('document', {
      createElement: (): FakeCanvas => createCanvas(CANVAS_PX, CANVAS_PX, created)
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Every canvas call of one frame, flattened to text so two frames compare. */
  function serialise(canvases: readonly FakeCanvas[]): string {
    const flatten = (value: unknown): unknown => {
      if (value instanceof Uint8ClampedArray) return Array.from(value);
      if (value !== null && typeof value === 'object' && 'calls' in (value as object)) {
        return (value as FakeCanvas).calls.map((call) => [call.name, ...call.args.map(flatten)]);
      }
      return value;
    };
    return JSON.stringify(canvases.map((canvas) => canvas.calls.map((call) => [call.name, ...call.args.map(flatten)])));
  }

  function frame(
    drawStyle: DrawStyle,
    style: GraphicsStyle,
    engine: GameEngine,
    setup?: (renderer: PixelRenderer) => void
  ): { renderer: PixelRenderer; main: FakeCanvas } {
    created.length = 0;
    const renderer = new PixelRenderer();
    renderer.setStyle(style);
    renderer.setThemeId(THEME_ID);
    renderer.setViewportTiles(SCENE_SIZE);
    if (drawStyle === 'flat') {
      // A game without a resolvable theme draws the flat tiles.
      vi.spyOn(renderer as unknown as { getActiveTheme(): undefined }, 'getActiveTheme').mockReturnValue(undefined);
    }
    setup?.(renderer);
    const main = createCanvas(SCENE_SIZE * TILE_PX, SCENE_SIZE * TILE_PX, created);
    renderer.renderViewport(main.getContext('2d'), engine);
    return { renderer, main };
  }

  function engineWith(level: CompiledLevel, powered?: ReadonlySet<number>): GameEngine {
    const engine = new GameEngine();
    engine.loadLevel(level);
    if (powered !== undefined) engine.getPoweredSignalCells = () => powered;
    return engine;
  }

  for (const [drawStyle, style] of DRAW_STYLES) {
    for (const tileId of SIGNAL_TILE_IDS) {
      it(`${drawStyle}: ${tileId} is drawn differently powered and unpowered`, () => {
        const off = frame(drawStyle, style, engineWith(levelWith(tileId), new Set()));
        const offLog = serialise(created);
        frame(drawStyle, style, engineWith(levelWith(tileId), new Set([CELL.y * SCENE_SIZE + CELL.x])));
        const onLog = serialise(created);
        expect(off.main.calls.length).toBeGreaterThan(0);
        expect(onLog).not.toBe(offLog);
      });
    }

    it(`${drawStyle}: a tile that is not a signal tile ignores the powered set`, () => {
      frame(drawStyle, style, engineWith(levelWith('floor'), new Set()));
      const offLog = serialise(created);
      frame(drawStyle, style, engineWith(levelWith('floor'), new Set([CELL.y * SCENE_SIZE + CELL.x])));
      expect(serialise(created)).toBe(offLog);
    });
  }

  it('redraws the cached terrain when a signal node switches on and off', () => {
    const engine = engineWith(levelWith('signal_gate_and'), new Set());
    const renderer = new PixelRenderer();
    renderer.setStyle('modern');
    renderer.setThemeId(THEME_ID);
    renderer.setViewportTiles(SCENE_SIZE);
    const main = createCanvas(SCENE_SIZE * TILE_PX, SCENE_SIZE * TILE_PX, created);
    renderer.renderViewport(main.getContext('2d'), engine);
    const afterOff = created.reduce((sum, canvas) => sum + canvas.calls.length, 0);
    renderer.renderViewport(main.getContext('2d'), engine);
    const afterSecondOff = created.reduce((sum, canvas) => sum + canvas.calls.length, 0);
    engine.getPoweredSignalCells = () => new Set([CELL.y * SCENE_SIZE + CELL.x]);
    created.forEach((canvas) => (canvas.calls.length = 0));
    renderer.renderViewport(main.getContext('2d'), engine);
    const cacheCalls = created.filter((canvas) => canvas !== main).reduce((sum, canvas) => sum + canvas.calls.length, 0);
    expect(afterSecondOff).toBeGreaterThan(afterOff);
    // The cache canvas was repainted: far more than the single blit of an unchanged cache.
    expect(cacheCalls).toBeGreaterThan(SCENE_SIZE);
  });

  describe('signal links', () => {
    const FROM = { x: 1, y: 4 };
    const TO = CELL;
    const LINKS: SignalLink[] = [{ fromX: FROM.x, fromY: FROM.y, toX: TO.x, toY: TO.y }];
    const FROM_INDEX = FROM.y * SCENE_SIZE + FROM.x;

    /** An imported level (classic 'cc' flavour): its wires show on hover or with the mechanism links only. */
    function imported(level: CompiledLevel): CompiledLevel {
      return { ...level, rulesFlavor: 'cc' };
    }

    function nativeLinkLevel(): CompiledLevel {
      return levelWith('signal_gate_and', LINKS, [[FROM.x, FROM.y, 'signal_plate']]);
    }

    function linkLevel(): CompiledLevel {
      return imported(nativeLinkLevel());
    }

    /** The stroke calls made with the signal link colour, with the line dash in force at each. */
    function signalStrokes(canvas: FakeCanvas): Array<{ dash: unknown }> {
      const colour = ConfigRegistry.getGame().palette.linkSignal;
      const strokes: Array<{ dash: unknown }> = [];
      let strokeStyle: unknown;
      let dash: unknown = [];
      for (const call of canvas.calls) {
        if (call.name === 'set strokeStyle') strokeStyle = call.args[0];
        if (call.name === 'setLineDash') dash = call.args[0];
        if (call.name === 'stroke' && strokeStyle === colour) strokes.push({ dash });
      }
      return strokes;
    }

    /** Number of fills made with the signal link colour: the wired mark is the only fill that uses it. */
    function signalFills(canvas: FakeCanvas): number {
      const colour = ConfigRegistry.getGame().palette.linkSignal;
      let fillStyle: unknown;
      let fills = 0;
      for (const call of canvas.calls) {
        if (call.name === 'set fillStyle') fillStyle = call.args[0];
        if (call.name === 'fill' && fillStyle === colour) fills += 1;
      }
      return fills;
    }

    for (const [drawStyle, style] of DRAW_STYLES) {
      it(`${drawStyle}: marks a flip tile a signal link ends on, with no hover, and no other target`, () => {
        for (const flipId of ['toggle_wall_closed', 'rail_switch_a']) {
          const engine = new GameEngine();
          engine.loadLevel(imported(levelWith(flipId, LINKS, [[FROM.x, FROM.y, 'signal_plate']])));
          expect(signalFills(frame(drawStyle, style, engine).main), flipId).toBe(1);
        }
        const gate = new GameEngine();
        gate.loadLevel(linkLevel());
        expect(signalFills(frame(drawStyle, style, gate).main)).toBe(0);
        const unlinked = new GameEngine();
        unlinked.loadLevel(levelWith('toggle_wall_closed'));
        expect(signalFills(frame(drawStyle, style, unlinked).main)).toBe(0);
      });
    }

    it('defines the link colour in the palette', () => {
      expect(ConfigRegistry.getGame().palette.linkSignal).toMatch(/^#[0-9a-f]{6}$/i);
    });

    for (const [drawStyle, style] of DRAW_STYLES) {
      it(`${drawStyle}: draws nothing without hover or the mechanism links`, () => {
        const engine = new GameEngine();
        engine.loadLevel(linkLevel());
        const idle = frame(drawStyle, style, engine);
        expect(signalStrokes(idle.main)).toEqual([]);
      });

      it(`${drawStyle}: draws the link when either end is hovered`, () => {
        for (const end of [FROM, TO]) {
          const engine = new GameEngine();
          engine.loadLevel(linkLevel());
          const { main } = frame(drawStyle, style, engine, (r) => r.setHoveredGridPoint(end));
          expect(signalStrokes(main)).toHaveLength(1);
        }
        const engine = new GameEngine();
        engine.loadLevel(linkLevel());
        const away = frame(drawStyle, style, engine, (r) => r.setHoveredGridPoint({ x: 6, y: 6 }));
        expect(signalStrokes(away.main)).toEqual([]);
      });

      it(`${drawStyle}: draws the link with the mechanism links on, dashed while unpowered and solid once powered`, () => {
        const off = new GameEngine();
        off.loadLevel(linkLevel());
        const unpowered = signalStrokes(frame(drawStyle, style, off, (r) => r.setShowMechanismLinks(true)).main);
        expect(unpowered).toHaveLength(1);
        expect((unpowered[0].dash as number[]).length).toBeGreaterThan(0);

        const on = new GameEngine();
        on.loadLevel(linkLevel());
        on.getPoweredSignalCells = () => new Set([FROM_INDEX]);
        const powered = signalStrokes(frame(drawStyle, style, on, (r) => r.setShowMechanismLinks(true)).main);
        expect(powered).toHaveLength(1);
        expect(powered[0].dash).toEqual([]);
      });
    }

    /**
     * The opaque paints of a floor cable colour on the given canvases, each with its width: the line width of a
     * stroke, the thickness of the rectangles of a low resolution fill, and 0 for a single mark.
     */
    function cablePaints(canvases: readonly FakeCanvas[], key: 'cableCoreIdle' | 'cableCoreLive'): number[] {
      const colour = ConfigRegistry.getGame().palette[key];
      const widths: number[] = [];
      for (const canvas of canvases) {
        const state: Record<string, unknown> = {};
        let rects: number[] = [];
        for (const call of canvas.calls) {
          if (call.name.startsWith('set ')) state[call.name.slice(4)] = call.args[0];
          if (call.name === 'beginPath') rects = [];
          if (call.name === 'rect') rects.push(Math.min(call.args[2] as number, call.args[3] as number));
          if (state.globalAlpha !== 1) continue;
          if (call.name === 'stroke' && state.strokeStyle === colour) widths.push(state.lineWidth as number);
          if (call.name === 'fill' && state.fillStyle === colour) widths.push(Math.max(0, ...rects));
          if (call.name === 'fillRect' && state.fillStyle === colour) {
            widths.push(0);
          }
        }
      }
      return widths;
    }

    function nativeEngine(level: CompiledLevel = nativeLinkLevel()): GameEngine {
      const engine = new GameEngine();
      engine.loadLevel(level);
      return engine;
    }

    /** Where each opaque stroke of the dead core starts, with its width. */
    function coreStarts(canvas: FakeCanvas): Array<{ x: number; y: number; width: number }> {
      const colour = ConfigRegistry.getGame().palette.cableCoreIdle;
      const state: Record<string, unknown> = {};
      const starts: Array<{ x: number; y: number; width: number }> = [];
      let start: unknown[] | undefined;
      for (const call of canvas.calls) {
        if (call.name.startsWith('set ')) state[call.name.slice(4)] = call.args[0];
        if (call.name === 'beginPath') start = undefined;
        if (call.name === 'moveTo') start ??= call.args;
        if (call.name === 'stroke' && state.strokeStyle === colour && state.globalAlpha === 1 && start !== undefined) {
          starts.push({ x: start[0] as number, y: start[1] as number, width: state.lineWidth as number });
        }
      }
      return starts;
    }

    // The sprite styles paint the scene on a canvas of their own, in its own pixels.
    for (const drawStyle of ['flat', 'neon'] as const) {
      it(`${drawStyle}: the scene and the hover paint a cable at its source on a scrolled map`, () => {
        const side = 64;
        const source = { x: 38, y: 37 };
        const terrain = Array.from({ length: side }, () => Array.from({ length: side }, () => 'floor'));
        terrain[source.y][source.x] = 'signal_plate';
        terrain[source.y][source.x + 3] = 'signal_gate_and';
        const level: CompiledLevel = {
          ...levelWith(null),
          playerStart: { x: 40, y: 40, dir: 'S' },
          terrain,
          items: terrain.map((row) => row.map(() => null)),
          signalLinks: [{ fromX: source.x, fromY: source.y, toX: source.x + 3, toY: source.y }]
        };
        const { renderer, main } = frame(drawStyle, 'modern', nativeEngine(level), (r) => r.setHoveredGridPoint(source));
        const { camX, camY, tilePixelSize } = (renderer as unknown as { lastFrame: Record<'camX' | 'camY' | 'tilePixelSize', number> }).lastFrame;
        expect(camX).toBeGreaterThan(0);
        expect(camY).toBeGreaterThan(0);
        const starts = coreStarts(main);
        const thin = Math.min(...starts.map((s) => s.width));
        const scene = starts.find((s) => s.width === thin)!;
        const hover = starts.find((s) => s.width > thin * 1.2)!;
        // The cable leaves the plate eastwards, its stud off the centre of the cell.
        const x = (source.x + 0.5 + CABLE_STYLE.endInset - camX) * tilePixelSize;
        const y = (source.y + 0.5 - camY) * tilePixelSize;
        for (const start of [scene, hover]) {
          // The scene is placed on whole pixels.
          expect(Math.abs(start.x - x)).toBeLessThanOrEqual(1);
          expect(Math.abs(start.y - y)).toBeLessThanOrEqual(1);
        }
      });
    }

    for (const [drawStyle, style] of DRAW_STYLES) {
      it(`${drawStyle}: a native level draws its link and its arrow without hover or the setting`, () => {
        const { main } = frame(drawStyle, style, nativeEngine());
        // The floor cable, its stud and its chevron, and none of the straight wire.
        expect(cablePaints(created, 'cableCoreIdle').length).toBeGreaterThan(2);
        expect(signalStrokes(main)).toEqual([]);
        expect(signalFills(main)).toBe(0);
      });

      it(`${drawStyle}: an imported level draws no arrow, whatever shows its link`, () => {
        const engine = new GameEngine();
        engine.loadLevel(linkLevel());
        const { main } = frame(drawStyle, style, engine, (r) => r.setShowMechanismLinks(true));
        expect(signalFills(main)).toBe(0);
      });

      it(`${drawStyle}: a native level draws the hovered link brighter`, () => {
        frame(drawStyle, style, nativeEngine());
        const idle = Math.max(...cablePaints(created, 'cableCoreIdle'));
        const { main } = frame(drawStyle, style, nativeEngine(), (r) => r.setHoveredGridPoint(TO));
        expect(Math.max(...cablePaints([main], 'cableCoreIdle'))).toBeGreaterThan(idle);
      });

      it(`${drawStyle}: a native level still draws the link with a block on either end`, () => {
        // A block on the plate powers it, so both states of the cable count.
        const painted = (): number => cablePaints(created, 'cableCoreIdle').length + cablePaints(created, 'cableCoreLive').length;
        frame(drawStyle, style, nativeEngine());
        const clear = painted();
        for (const end of [FROM, TO]) {
          const level = nativeLinkLevel();
          level.entities = [{ type: 'dirt_block', x: end.x, y: end.y }] as CompiledLevel['entities'];
          frame(drawStyle, style, nativeEngine(level));
          // The mark of the covered end is painted again, over the block.
          expect(painted()).toBeGreaterThan(clear);
        }
      });

      it(`${drawStyle}: hovering an end covered by a block draws its whole cable brighter`, () => {
        const level = nativeLinkLevel();
        level.entities = [{ type: 'dirt_block', x: FROM.x, y: FROM.y }] as CompiledLevel['entities'];
        // The block presses the plate, so the cable is live.
        const widest = (canvas: FakeCanvas): number => Math.max(0, ...cablePaints([canvas], 'cableCoreLive'));
        const idle = widest(frame(drawStyle, style, nativeEngine(level)).main);
        const { main } = frame(drawStyle, style, nativeEngine(level), (r) => r.setHoveredGridPoint(FROM));
        expect(widest(main)).toBeGreaterThan(idle);
      });

      it(`${drawStyle}: a native link is grey and thin at rest, warm and thicker while the signal flows`, () => {
        frame(drawStyle, style, nativeEngine());
        const idle = cablePaints(created, 'cableCoreIdle');
        expect(idle.length).toBeGreaterThan(0);
        expect(cablePaints(created, 'cableCoreLive')).toEqual([]);
        const engine = nativeEngine();
        engine.getPoweredSignalCells = () => new Set([FROM_INDEX]);
        frame(drawStyle, style, engine);
        expect(cablePaints(created, 'cableCoreIdle')).toEqual([]);
        expect(Math.max(...cablePaints(created, 'cableCoreLive'))).toBeGreaterThan(Math.max(...idle));
      });

      it(`${drawStyle}: a native level marks a flip tile a link ends on once`, () => {
        const engine = nativeEngine(levelWith('toggle_wall_closed', LINKS, [[FROM.x, FROM.y, 'signal_plate']]));
        let marks: ReturnType<typeof vi.spyOn> | undefined;
        frame(drawStyle, style, engine, (r) => {
          marks = vi.spyOn(r, 'drawWiredMark');
        });
        expect(marks).toHaveBeenCalledTimes(1);
      });
    }

    it('tells the native rules from the imported ones', () => {
      const level = nativeLinkLevel();
      expect(usesNativeRules(level)).toBe(true);
      expect(usesNativeRules({ ...level, ruleset: 'epoxy' })).toBe(true);
      expect(usesNativeRules({ ...level, rulesFlavor: 'cc' })).toBe(false);
      expect(usesNativeRules({ ...level, cc2: {} as CompiledLevel['cc2'] })).toBe(false);
      expect(usesNativeRules({ ...level, ruleset: 'cc3d', cc3d: {} as CompiledLevel['cc3d'] })).toBe(false);
      expect(usesNativeRules({ ...level, id: `${level.id}~epoxy` })).toBe(false);
      expect(usesNativeRules({ ...level, ruleset: 'lynx' })).toBe(false);
      expect(usesNativeRules({ ...level, ruleset: 'lynx', rulesProfile: 'cclp' } as CompiledLevel)).toBe(false);
    });

    it('draws nothing on a level whose engine has no signal accessors', () => {
      const engine = new GameEngine();
      engine.loadLevel(linkLevel());
      (engine as { getSignalLinks?: unknown }).getSignalLinks = undefined;
      (engine as { getPoweredSignalCells?: unknown }).getPoweredSignalCells = undefined;
      const { main } = frame('neon', 'modern', engine, (r) => r.setShowMechanismLinks(true));
      expect(signalStrokes(main)).toEqual([]);
    });
  });

  describe('relay threads', () => {
    const LIT = 'relay_pad_lit';
    const DARK = 'relay_pad_dark';
    const PADS = [{ x: 2, y: 2 }, { x: 5, y: 2 }, { x: 2, y: 5 }];

    function relayLevel(pads = PADS, extra: Partial<CompiledLevel> = {}): CompiledLevel {
      return { ...levelWith(null, undefined, pads.map((p): [number, number, string] => [p.x, p.y, LIT])), ...extra };
    }

    interface Thread {
      readonly from: { x: number; y: number };
      readonly to: { x: number; y: number };
      readonly width: number;
    }

    /** The threads of a frame, read from the arrow heads filled in the relay colour and mapped back to cells. */
    function threads({ renderer, main }: { renderer: PixelRenderer; main: FakeCanvas }): Thread[] {
      const colour = ConfigRegistry.getGame().palette.linkTeleport;
      const onScreen = {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: main.width, height: main.height })
      } as unknown as HTMLCanvasElement;
      const cell = (args: unknown[]): { x: number; y: number } =>
        renderer.screenToGrid(onScreen, args[0] as number, args[1] as number)!;
      const moves: unknown[][] = [];
      const found: Thread[] = [];
      let fillStyle: unknown;
      let width = 0;
      for (const call of main.calls) {
        if (call.name === 'set fillStyle') fillStyle = call.args[0];
        if (call.name === 'set lineWidth') width = call.args[0] as number;
        if (call.name === 'moveTo') moves.push(call.args);
        // The last two moves before a head's fill are the start of its shaft and its tip.
        if (call.name === 'fill' && fillStyle === colour) {
          found.push({ from: cell(moves[moves.length - 2]), to: cell(moves[moves.length - 1]), width });
        }
      }
      return found;
    }

    function engineFor(level: CompiledLevel): GameEngine {
      const engine = new GameEngine();
      engine.loadLevel(level);
      return engine;
    }

    /** The pad a player who walks east onto `pad` is sent to: the one he stands east of afterwards. */
    function sentTo(pad: { x: number; y: number }, pads: Array<{ x: number; y: number }>, dark: typeof PADS = []): { x: number; y: number } {
      const level = relayLevel(pads, { playerStart: { x: pad.x - 1, y: pad.y, dir: 'E' } });
      for (const p of dark) level.terrain[p.y][p.x] = DARK;
      const engine = engineFor(level);
      engine.attemptPlayerMove('E');
      const { x, y } = engine.getPlayer();
      return { x: x - 1, y };
    }

    for (const [drawStyle, style] of DRAW_STYLES) {
      it(`${drawStyle}: draws where each of three lit pads sends, and follows one going dark`, () => {
        const engine = engineFor(relayLevel());
        const { renderer, main } = frame(drawStyle, style, engine);
        const all = threads({ renderer, main });
        expect(all.map((t) => t.from)).toEqual(PADS);
        for (const thread of all) expect(thread.to).toEqual(sentTo(thread.from, PADS));

        engine.getTerrain()[PADS[1].y][PADS[1].x] = DARK;
        main.calls.length = 0;
        renderer.renderViewport(main.getContext('2d'), engine);
        const two = threads({ renderer, main });
        expect(two.map((t) => t.from)).toEqual([PADS[0], PADS[2]]);
        for (const thread of two) expect(thread.to).toEqual(sentTo(thread.from, PADS, [PADS[1]]));
      });
    }

    it('draws nothing for a lone lit pad or a dark one', () => {
      const level = relayLevel([PADS[0]]);
      level.terrain[PADS[1].y][PADS[1].x] = DARK;
      expect(threads(frame('neon', 'modern', engineFor(level)))).toEqual([]);
    });

    it('draws each thread once, with the mechanism links or a hover on a pad as without them', () => {
      for (const setup of [undefined, (r: PixelRenderer) => r.setShowMechanismLinks(true), (r: PixelRenderer) => r.setHoveredGridPoint(PADS[0])]) {
        expect(threads(frame('neon', 'modern', engineFor(relayLevel()), setup))).toHaveLength(PADS.length);
      }
    });

    it('is thinner than a signal wire and draws none on an imported level', () => {
      const own = frame('neon', 'modern', engineFor(relayLevel()));
      const signalWidth = own.main.width / SCENE_SIZE * 0.085;
      expect(threads(own)[0].width).toBeLessThan(signalWidth);
      expect(threads(frame('neon', 'modern', engineFor(relayLevel(PADS, { rulesFlavor: 'cc' }))))).toEqual([]);
    });
  });

  describe('block target mark', () => {
    for (const [drawStyle, style] of DRAW_STYLES.filter(([name]) => name === 'flat' || name === 'neon')) {
      it(`${drawStyle}: has four cased corner brackets and no centre dot`, () => {
        frame(drawStyle, style, (() => {
          const engine = new GameEngine();
          engine.loadLevel(levelWith('block_target'));
          return engine;
        })());
        const ink = ConfigRegistry.getGame().palette.blockTarget;
        const casing = ConfigRegistry.getGame().palette.glyphInk;
        const strokes = created.flatMap((canvas) => {
          let strokeStyle: unknown;
          return canvas.calls.flatMap((call) => {
            if (call.name === 'set strokeStyle') strokeStyle = call.args[0];
            return call.name === 'stroke' && (strokeStyle === ink || strokeStyle === casing) ? [strokeStyle] : [];
          });
        });
        expect(strokes.slice(strokes.indexOf(ink) - 1, strokes.indexOf(ink) + 1)).toEqual([casing, ink]);
      });
    }
  });
});

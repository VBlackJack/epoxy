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

/** What the link overlay paints of the floor cables above the scene, and the arrows it keeps. */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn(), playStep: vi.fn() }
}));
vi.mock('./signalCableRoute', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./signalCableRoute')>();
  return { ...actual, signalCablesOf: vi.fn(actual.signalCablesOf) };
});

import { ConfigRegistry } from '../config/ConfigRegistry';
import { GameEngine } from '../core/GameEngine';
import type { CompiledLevel, GridPoint, SignalLink } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { collectBlockCells } from './blockCover';
import { COUNTER_MARK, counterSigns, spaceSigns } from './counterMarks';
import { strokeSignalLinks, type LinkOverlayEnv } from './pixelLinkOverlays';
import { cableCells, cableRuns } from './signalCableArt';
import { signalCablesOf } from './signalCableRoute';

const SIZE = 8;
const TILE = 40;
const ARROW = 0.26;
const FROM = { x: 1, y: 3 };
const TO = { x: 6, y: 3 };
const MIDDLE = { x: 3, y: 3 };

interface Call {
  readonly name: string;
  readonly args: unknown[];
  readonly stroke: unknown;
  readonly alpha: number;
}

function recorder(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const props: Record<string, unknown> = {};
  const ctx = new Proxy(props, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      return (...args: unknown[]) =>
        calls.push({ name: prop, args, stroke: target.strokeStyle, alpha: target.globalAlpha as number });
    }
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

function level(links: SignalLink[], cells: Array<[GridPoint, string]>, entities: Array<GridPoint & { type: string }> = []): CompiledLevel {
  const terrain = Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => 'floor'));
  for (const [at, tile] of cells) terrain[at.y][at.x] = tile;
  return {
    id: 'cable-overlay',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { x: 0, y: 0, dir: 'S' },
    terrain,
    items: terrain.map((row) => row.map(() => null)),
    entities: entities as CompiledLevel['entities'],
    trapLinks: [],
    cloneLinks: [],
    signalLinks: links
  };
}

const link = (from: GridPoint, to: GridPoint): SignalLink => ({ fromX: from.x, fromY: from.y, toX: to.x, toY: to.y });

const straight = (entities: Array<GridPoint & { type: string }> = []): CompiledLevel =>
  level([link(FROM, TO)], [[FROM, 'signal_plate'], [TO, 'toggle_wall_closed']], entities);

/** `arrange` moves what stands on the map once the routes, which come from the starting map, are laid. */
function draw(
  compiled: CompiledLevel,
  hovered: GridPoint | null = null,
  arrange?: (engine: GameEngine) => void
): { calls: Call[]; engine: GameEngine } {
  const engine = new GameEngine();
  engine.loadLevel(compiled);
  arrange?.(engine);
  const covered = collectBlockCells(engine.getEntities(), SIZE, new Set<number>());
  const env = {
    pal: () => ConfigRegistry.getGame().palette,
    linkCasing: () => undefined,
    poweredSignalCells: () => engine.getPoweredSignalCells(),
    blockCellsWidth: () => SIZE,
    isBlockCovered: (x: number, y: number) => covered.has(y * SIZE + x)
  } as unknown as LinkOverlayEnv;
  const { ctx, calls } = recorder();
  strokeSignalLinks(env, ctx, engine, hovered, false, 0, 0, TILE);
  return { calls, engine };
}

/** The cells the faint copies are clipped to. */
const clipped = (calls: Call[]): unknown[][] => calls.filter((c) => c.name === 'rect').map((c) => c.args);
/** Draws with something brought onto the cable after its route was laid, so the router could not go round it. */
function drawBroughtOn(compiled: CompiledLevel, bring: (engine: GameEngine) => void): Call[] {
  return draw(compiled, null, (engine) => {
    const route = signalCablesOf(engine.getLevel(), engine.getSignalLinks()!)!.routes[0]!;
    expect(cableCells(route)).toContainEqual(MIDDLE);
    bring(engine);
  }).calls;
}

/** The only entity of a level, started away from the cable and then put on its middle cell. */
const entityOnTheWay = (type: string): Call[] =>
  drawBroughtOn(straight([{ x: 3, y: 6, type }]), (engine) => Object.assign(engine.getEntities()[0], MIDDLE));

const cores = (calls: Call[]): Call[] =>
  calls.filter((c) => c.name === 'stroke' && c.stroke === ConfigRegistry.getGame().palette.cableCoreIdle);

describe('floor cables above the scene', () => {
  beforeEach(() => loadTestConfigs());

  it('shows the core over a block in the middle of a cable, on that cell only', () => {
    const { calls } = draw(straight([{ ...MIDDLE, type: 'dirt_block' }]));
    expect(clipped(calls)).toEqual([[MIDDLE.x * TILE, MIDDLE.y * TILE, TILE, TILE]]);
    expect(cores(calls)).toHaveLength(1);
  });

  it('paints nothing over a creature or the player on the way', () => {
    expect(cores(entityOnTheWay('tank'))).toEqual([]);
    const player = drawBroughtOn(straight(), (engine) => Object.assign(engine.getPlayer(), MIDDLE));
    expect(cores(player)).toEqual([]);
  });

  it('keeps a block that carries a sign clean', () => {
    // The same move with a plain block shows the core, so only the sign keeps this one clean.
    expect(cores(entityOnTheWay('dirt_block'))).toHaveLength(1);
    expect(cores(entityOnTheWay('mirror_slash'))).toEqual([]);
  });

  it('draws the whole cable for a hovered end that a block covers', () => {
    const { calls } = draw(straight([{ ...FROM, type: 'dirt_block' }]), FROM);
    expect(clipped(calls)).toEqual([]);
    // The block presses the plate, so the cable is live.
    const live = ConfigRegistry.getGame().palette.cableCoreLive;
    expect(calls.some((c) => c.name === 'stroke' && c.stroke === live && c.alpha === 1)).toBe(true);
  });

  it('keeps the arrow of a link without a route', () => {
    const colour = ConfigRegistry.getGame().palette.linkSignal;
    const arrows = (calls: Call[]) => calls.filter((c) => c.name === 'stroke' && c.stroke === colour);
    expect(arrows(draw(straight()).calls)).toEqual([]);
    vi.mocked(signalCablesOf).mockReturnValueOnce({ routes: [undefined], expanded: 0 });
    expect(arrows(draw(straight()).calls).length).toBeGreaterThan(0);
  });

  it('puts the sign of a bent cable on its first run and never slides it past the end', () => {
    const counter = { x: 4, y: 2 };
    const plate = { x: 1, y: 5 };
    const bent = level([link(plate, counter)], [[plate, 'signal_plate'], [counter, 'signal_counter_4']]);
    const { calls, engine } = draw(bent);
    const route = signalCablesOf(engine.getLevel(), engine.getSignalLinks()!)!.routes[0]!;
    expect(route.points.length).toBeGreaterThan(2);
    const brush = { ctx: recorder().ctx, originX: 0, originY: 0, unit: TILE, pixel: false, colours: { sheath: '', idle: '', live: '' } };
    const runs = cableRuns(brush, route);
    const at = (p: GridPoint): number => (p.x + 0.5) * TILE;
    const ends = { fromX: at(plate), fromY: (plate.y + 0.5) * TILE, toX: at(counter), toY: (counter.y + 0.5) * TILE };
    const [sign] = counterSigns(ends, false, true, TILE, ARROW, runs);
    // The plus is drawn where its first run puts it.
    const stroke = [sign.x - sign.half * TILE, sign.y];
    expect(calls.filter((c) => c.name === 'moveTo').map((c) => c.args)).toContainEqual(stroke);
    const slide = sign.slide!;
    const length = Math.hypot(runs.source.toX - runs.source.fromX, runs.source.toY - runs.source.fromY);
    const along = (p: { x: number; y: number }): number => (p.x - ends.fromX) * slide.x + (p.y - ends.fromY) * slide.y;
    expect(along(sign) + slide.max!).toBeLessThanOrEqual(length + 1e-6);
    // Crowded by copies of itself, it stops at the end of the run.
    const crowd = spaceSigns(Array.from({ length: COUNTER_MARK.sourceSignMaxSteps }, () => sign), TILE);
    for (const placed of crowd) expect(along(placed) - along(sign)).toBeLessThanOrEqual(slide.max! + 1e-6);
  });
});

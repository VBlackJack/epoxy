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
 * The turret lanes of a native level: they are the cells the engine's beam covers, armed or not, they are
 * painted on the floor at all times, and no imported level shows them.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { ConfigRegistry } from '../config/ConfigRegistry';
import { GameEngine } from '../core/GameEngine';
import type { CompiledLevel, Direction, GraphicsStyle } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { PixelRenderer } from './PixelRenderer';
import { turretLaneRects } from './turretLaneArt';

const STYLES: readonly GraphicsStyle[] = ['modern', 'retro', 'retro32'];
const SIZE = 8;
const CANVAS_PX = 256;
const FRAME_MS = 16;
const TURRET = { x: 2, y: 3 };
/** A tick is enough for the engine to settle what the first step armed. */
const SETTLE_TICKS = 2;

/** An open room with a fixed turret facing east at TURRET and the player two rows under it. */
function room(type = 'turret_fixed', dir: Direction = 'E'): CompiledLevel {
  const terrain = Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => 'floor'));
  return {
    id: 'turret-lane',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { x: 1, y: 6, dir: 'S' },
    terrain,
    items: terrain.map((row) => row.map(() => null)),
    entities: [{ type, x: TURRET.x, y: TURRET.y, dir }],
    trapLinks: [],
    cloneLinks: []
  };
}

function load(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

function laneKeys(engine: GameEngine): string[] {
  return engine
    .getTurretLanes()
    .flatMap((lane) => lane.cells.map((cell) => `${cell.x},${cell.y}`))
    .sort();
}

/** The cells where the engine's armed beam kills, after the player's first step has armed the turret. */
function killKeys(engine: GameEngine): string[] {
  expect(engine.attemptPlayerMove('E')).toBe(true);
  for (let i = 0; i < SETTLE_TICKS; i++) engine.tick();
  return engine
    .getBeamCells()
    .map((cell) => `${cell.x},${cell.y}`)
    .sort();
}

interface Scene {
  readonly name: string;
  readonly cells: number;
  readonly edit: (level: CompiledLevel) => void;
}

const SCENES: readonly Scene[] = [
  { name: 'in the open', cells: 3, edit: () => undefined },
  { name: 'against a wall', cells: 1, edit: (l) => (l.terrain[TURRET.y][TURRET.x + 2] = 'wall') },
  { name: 'at a shut gate', cells: 1, edit: (l) => (l.terrain[TURRET.y][TURRET.x + 2] = 'toggle_wall_closed') },
  { name: 'through an open gate', cells: 3, edit: (l) => (l.terrain[TURRET.y][TURRET.x + 2] = 'toggle_wall_open') },
  { name: 'against a block', cells: 2, edit: (l) => l.entities.push({ type: 'dirt_block', x: TURRET.x + 3, y: TURRET.y, dir: 'N' }) }
];

describe('turret lanes', () => {
  beforeEach(() => loadTestConfigs());

  for (const scene of SCENES) {
    it(`are the cells the engine kills in, ${scene.name}`, () => {
      const level = room();
      scene.edit(level);
      const engine = load(level);
      const before = laneKeys(engine);
      expect(before).toHaveLength(scene.cells);
      expect(engine.getBeamCells()).toHaveLength(0);
      expect(killKeys(engine)).toEqual(before);
      expect(laneKeys(engine)).toEqual(before);
    });
  }

  it('cover all four directions of a multi turret', () => {
    const engine = load(room('turret_multi'));
    expect(engine.getTurretLanes().map((lane) => lane.dir).sort()).toEqual(['E', 'N', 'S', 'W']);
  });

  it('turn with the turret after a push', () => {
    const level = room();
    level.playerStart = { x: TURRET.x, y: TURRET.y + 1, dir: 'N' };
    const engine = load(level);
    expect(engine.attemptPlayerMove('N')).toBe(true);
    const [lane] = engine.getTurretLanes();
    expect(lane).toMatchObject({ x: TURRET.x, y: TURRET.y - 1, dir: 'N' });
    expect(lane.cells.map((cell) => cell.y)).toEqual([1, 0]);
  });

  it('are drawn from the muzzle to the end of the last cell, along the lane only', () => {
    for (const dir of ['N', 'E', 'S', 'W'] as const) {
      const [lane] = load(room('turret_fixed', dir)).getTurretLanes();
      for (const rect of turretLaneRects(lane)) {
        const cx = Math.floor(rect.x + rect.w / 2);
        const cy = Math.floor(rect.y + rect.h / 2);
        const onTurret = cx === TURRET.x && cy === TURRET.y;
        expect(onTurret || lane.cells.some((cell) => cell.x === cx && cell.y === cy), `${dir} ${cx},${cy}`).toBe(true);
      }
    }
  });
});

interface Fill {
  readonly color: unknown;
}

function createCanvas(width: number, height: number, fills: Fill[]): HTMLCanvasElement {
  const props: Record<string, unknown> = {};
  const canvas = { width, height, getContext: () => ctx, toDataURL: () => '' } as unknown as HTMLCanvasElement;
  const ctx = new Proxy(props, {
    get(target, prop: string) {
      if (prop === 'canvas') return canvas;
      if (prop in target) return target[prop];
      return (...args: unknown[]): unknown => {
        if (prop === 'fillRect') fills.push({ color: target.fillStyle });
        if (prop === 'createImageData') return { data: new Uint8ClampedArray(Number(args[0]) * Number(args[1]) * 4) };
        if (prop === 'createPattern') return {};
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return { addColorStop: () => undefined };
        return undefined;
      };
    }
  }) as unknown as CanvasRenderingContext2D;
  return canvas;
}

describe('turret lanes in the renderer', () => {
  beforeEach(() => {
    loadTestConfigs();
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += FRAME_MS));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** The rectangles filled in the laser colour in one frame of the level. */
  function redRects(style: GraphicsStyle, level: CompiledLevel): number {
    const fills: Fill[] = [];
    vi.stubGlobal('document', { createElement: () => createCanvas(CANVAS_PX, CANVAS_PX, fills) });
    const renderer = new PixelRenderer();
    renderer.setStyle(style);
    renderer.setThemeId('cyber_neon');
    renderer.setViewportTiles(SIZE);
    renderer.renderViewport(createCanvas(CANVAS_PX, CANVAS_PX, fills).getContext('2d') as CanvasRenderingContext2D, load(level));
    const red = (renderer as unknown as { pal(): Record<string, string> }).pal().laserBeam;
    return fills.filter((fill) => fill.color === red).length;
  }

  for (const style of STYLES) {
    it(`${style}: paints the lane of a native level before the first step, and nothing with imported rules`, () => {
      const [lane] = load(room()).getTurretLanes();
      const rects = turretLaneRects(lane).length;
      const imported: CompiledLevel = { ...room(), rulesFlavor: 'cc' };
      expect(redRects(style, room()) - redRects(style, imported)).toBe(rects);
    });
  }

  it('uses a tile the game really shuts and opens', () => {
    expect(ConfigRegistry.getTile('toggle_wall_closed').passableByBlock).toBe(false);
    expect(ConfigRegistry.getTile('toggle_wall_open').passableByBlock).not.toBe(false);
  });
});

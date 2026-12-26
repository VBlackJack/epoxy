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

/** A clone machine under a block stays painted, shows its piece reduced, and is not a covered cell. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn() }
}));

vi.mock('./cloneMachineArt', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./cloneMachineArt')>();
  return { ...actual, paintCloneMachineMarks: vi.fn(actual.paintCloneMachineMarks) };
});

import { GameEngine } from '../core/GameEngine';
import type { CompiledLevel, Direction, GraphicsStyle } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { MACHINE_PIECE_SCALE, paintCloneMachineMarks } from './cloneMachineArt';
import { PixelRenderer } from './PixelRenderer';

const CANVAS_SIZE = 240;
const MAP_SIZE = 12;
const VIEW_TILES = 12;
const DEFAULT_CANVAS = 300;
const FRAME_MS = 16;
const BYTES = 4;
const MACHINE = { x: 3, y: 3 };
const PLAIN = { x: 6, y: 3 };
const STYLES: readonly GraphicsStyle[] = ['modern', 'retro', 'retro32', 'pocket', 'runeward', 'runeward_dungeon', 'circuit', 'toy', 'saga'];

interface FakeCanvas {
  width: number;
  height: number;
  getContext(kind: string): CanvasRenderingContext2D;
  toDataURL(): string;
}

function createCanvas(width: number, height: number): FakeCanvas {
  const props: Record<string, unknown> = {};
  const canvas: FakeCanvas = { width, height, getContext: () => ctx, toDataURL: () => '' };
  const ctx = new Proxy(props, {
    get(target, prop: string) {
      if (prop === 'canvas') return canvas;
      if (prop in target) return target[prop];
      return (...args: unknown[]): unknown => {
        if (prop === 'createImageData') return { data: new Uint8ClampedArray(Number(args[0]) * Number(args[1]) * BYTES) };
        if (prop === 'createPattern') return {};
        if (prop === 'measureText') return { width: 0 };
        if (prop.endsWith('Gradient')) return { addColorStop: () => undefined };
        return undefined;
      };
    },
    set(target, prop: string, value: unknown) {
      target[prop] = value;
      return true;
    }
  }) as unknown as CanvasRenderingContext2D;
  return canvas;
}

function level(entities: CompiledLevel['entities'], extra: Partial<CompiledLevel> = {}): CompiledLevel {
  const edge = MAP_SIZE - 1;
  const terrain: string[][] = Array.from({ length: MAP_SIZE }, (_, y) =>
    Array.from({ length: MAP_SIZE }, (_, x) => (x === 0 || y === 0 || x === edge || y === edge ? 'wall' : 'floor'))
  );
  terrain[MACHINE.y][MACHINE.x] = 'clone_machine';
  return {
    id: 'clone-scene',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { x: 8, y: 8, dir: 'S' },
    terrain,
    items: Array.from({ length: MAP_SIZE }, () => Array.from({ length: MAP_SIZE }, () => null)),
    entities,
    trapLinks: [],
    cloneLinks: [],
    ...extra
  };
}

const blocks: CompiledLevel['entities'] = [
  { type: 'dirt_block', x: MACHINE.x, y: MACHINE.y, dir: 'S' },
  { type: 'dirt_block', x: PLAIN.x, y: PLAIN.y, dir: 'S' }
];

/** A piece facing one way on a machine whose only link sends its copies another way. */
function linkedPiece(type: string, dir: Direction, linkDir: Direction): CompiledLevel {
  return level([{ type, x: MACHINE.x, y: MACHINE.y, dir }], {
    cloneLinks: [{ buttonX: 2, buttonY: 6, clonerX: MACHINE.x, clonerY: MACHINE.y, templateType: type, templateDir: linkDir }]
  });
}

describe('clone machine under a block', () => {
  let now = 0;

  beforeEach(() => {
    loadTestConfigs();
    now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += FRAME_MS));
    vi.stubGlobal('document', {
      createElement: (): FakeCanvas => createCanvas(DEFAULT_CANVAS, DEFAULT_CANVAS)
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Renders one frame and returns what was drawn: tile ids, entities with their sizes, and the covered test. */
  function frame(style: GraphicsStyle, lvl: CompiledLevel) {
    const engine = new GameEngine();
    engine.loadLevel(lvl);
    const renderer = new PixelRenderer();
    renderer.setStyle(style);
    renderer.setViewportTiles(VIEW_TILES);
    const drawTile = vi.spyOn(renderer, 'drawTile');
    const drawEntity = vi.spyOn(renderer, 'drawEntity');
    renderer.renderViewport(createCanvas(CANVAS_SIZE, CANVAS_SIZE).getContext('2d'), engine);
    const tiles = drawTile.mock.calls.map((call) => ({ id: call[1], pass: call[7] }));
    const entities = drawEntity.mock.calls.map((call) => ({ type: call[1], dir: call[2], size: call[5] }));
    const env = (renderer as unknown as { linkEnv: { isBlockCovered(x: number, y: number): boolean } }).linkEnv;
    return { tiles, entities, env };
  }

  for (const style of STYLES) {
    describe(style, () => {
      it('paints the machine under the block and keeps it uncovered', () => {
        const { tiles, env } = frame(style, level(blocks));
        expect(tiles.some((t) => t.id === 'clone_machine' && t.pass === 'static')).toBe(true);
        expect(env.isBlockCovered(MACHINE.x, MACHINE.y)).toBe(false);
        expect(env.isBlockCovered(PLAIN.x, PLAIN.y)).toBe(true);
      });

      it('draws the piece once at three quarters of the size of a plain block', () => {
        const { entities } = frame(style, level(blocks));
        const sizes = entities.filter((e) => e.type === 'dirt_block').map((e) => e.size);
        expect(sizes).toHaveLength(2);
        const full = Math.max(...sizes);
        expect(Math.min(...sizes)).toBe(Math.round(full * MACHINE_PIECE_SCALE));
      });

      it('draws the product of an empty linked native machine', () => {
        const linked = level([], {
          cloneLinks: [{ buttonX: 2, buttonY: 6, clonerX: MACHINE.x, clonerY: MACHINE.y, templateType: 'ice_block', templateDir: 'E' }]
        });
        expect(frame(style, linked).entities.map((e) => e.type)).toContain('ice_block');
      });

      it('faces the piece the way of the link and hands that way to the painter', () => {
        vi.mocked(paintCloneMachineMarks).mockClear();
        const { entities } = frame(style, linkedPiece('bug', 'S', 'E'));
        expect(entities.filter((e) => e.type === 'bug').map((e) => e.dir)).toEqual(['E']);
        expect(vi.mocked(paintCloneMachineMarks).mock.calls.map((call) => call[5])).toEqual([['E']]);
      });

      it('keeps a turret facing its beam side', () => {
        vi.mocked(paintCloneMachineMarks).mockClear();
        const { entities } = frame(style, linkedPiece('turret_fixed', 'S', 'E'));
        expect(entities.filter((e) => e.type === 'turret_fixed').map((e) => e.dir)).toEqual(['S']);
        expect(vi.mocked(paintCloneMachineMarks).mock.calls.map((call) => call[5])).toEqual([['E']]);
      });

      it('does not take a wisp on the cell for the piece', () => {
        const { entities } = frame(style, level([{ type: 'wisp', x: MACHINE.x, y: MACHINE.y, dir: 'E' }, ...blocks]));
        const sizes = entities.filter((e) => e.type === 'dirt_block').map((e) => e.size);
        const wisps = entities.filter((e) => e.type === 'wisp').map((e) => e.size);
        expect(wisps.length).toBeGreaterThan(0);
        expect(Math.max(...wisps)).toBe(Math.max(...sizes));
        expect(Math.min(...sizes)).toBeLessThan(Math.max(...sizes));
      });
    });
  }
});

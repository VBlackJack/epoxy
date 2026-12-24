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

/**
 * A fingerprint of every call the Dungeon style makes for every id of the game. Work shared with the other painted
 * styles must not change one call of this one.
 */

import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn() }
}));

import { ConfigRegistry } from '../config/ConfigRegistry';
import type { Direction } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { createRecordedContext } from '../test/runewardTestContext';
import { PixelRenderer } from './PixelRenderer';
import type { PaintedAtlas, RasterCells } from './styles/painted/atlasTypes';
import biomes from './styles/dungeon/assets/biomes.json';
import heroes from './styles/dungeon/assets/heroes.json';
import terrain from './styles/dungeon/assets/terrain.json';
import { NEIGHBOUR, type TileNeighbours } from './tileNeighbours';

const TILE = 48;
const HASH_LENGTH = 16;
const FACINGS: readonly Direction[] = ['N', 'S', 'W', 'E'];
const ISOLATED: TileNeighbours = { wallMask: 0, shadowMask: 0, hash: 7, cx: 2, cy: 3 };
const WALLED: TileNeighbours = {
  ...ISOLATED,
  wallMask: NEIGHBOUR.N | NEIGHBOUR.E | NEIGHBOUR.S,
  shadowMask: NEIGHBOUR.N | NEIGHBOUR.W
};
const CELLS: ReadonlySet<string> = new Set([terrain, biomes, heroes].flatMap((sheet) => Object.keys(sheet.cells)));

/** Cells that record their name in place of pixels, holding exactly what the shipped sheets hold. */
function stubAtlas(): PaintedAtlas {
  const cells: RasterCells = {
    version: '1',
    has: (name) => CELLS.has(name),
    draw: (ctx, name, x, y, size, options) => {
      if (!CELLS.has(name)) return false;
      const tint = options?.tint ? `${options.tint.color}/${options.tint.amount}` : '';
      ctx.drawImage({ label: `cell:${name}${tint}` } as unknown as CanvasImageSource, options?.column ?? 0, options?.row ?? 0, x, y, size, size, 0, 0);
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

function renderer(): PixelRenderer {
  const made = new PixelRenderer();
  made.setStyle('runeward_dungeon');
  made.setPaintedAtlases({ dungeon: stubAtlas() });
  return made;
}

function hashOf(draw: (ctx: CanvasRenderingContext2D) => void): string {
  const { ctx, lines } = createRecordedContext();
  ctx.globalAlpha = 1;
  draw(ctx);
  return createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, HASH_LENGTH);
}

const tileIds = (): string[] => Object.keys(ConfigRegistry.getTiles().tiles).sort();

describe('dungeon draw calls', () => {
  beforeEach(() => loadTestConfigs());

  it('draws every tile as before', () => {
    const table: Record<string, string> = {};
    const of = renderer();
    for (const id of tileIds()) {
      table[id] = [ISOLATED, WALLED]
        .flatMap((nb) => [
          ...(['static', 'animated'] as const).map((pass) => hashOf((ctx) => of.drawTile(ctx, id, 0, 0, TILE, false, false, pass, nb))),
          hashOf((ctx) => of.drawTile(ctx, id, 0, 0, TILE, true, true, 'all', nb))
        ])
        .join(' ');
    }
    expect(table).toMatchSnapshot();
  });

  it('draws every item as before', () => {
    const table: Record<string, string> = {};
    const of = renderer();
    for (const id of tileIds()) table[id] = hashOf((ctx) => of.drawItem(ctx, id, 0, 0, TILE));
    expect(table).toMatchSnapshot();
  });

  it('draws every entity and the player as before', () => {
    const table: Record<string, string> = {};
    const of = renderer();
    for (const id of Object.keys(ConfigRegistry.getMonsters().entities).sort()) {
      table[id] = FACINGS.map((dir) => hashOf((ctx) => of.drawEntity(ctx, id, dir, 0, 0, TILE))).join(' ');
    }
    table.player = FACINGS.map((dir) => hashOf((ctx) => of.drawPlayerOfCharacter(ctx, 0, 0, TILE, dir, 'chip'))).join(' ');
    expect(table).toMatchSnapshot();
  });
});

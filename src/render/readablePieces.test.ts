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
 * The pieces that must read at a glance: the toggle walls and the rising wall of the vector styles, and the
 * pictures the Dungeon style paints from its extra cells.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import type { GraphicsStyle } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { createRecordedContext } from '../test/runewardTestContext';
import { PixelRenderer } from './PixelRenderer';
import type { PaintedAtlas, RasterCells } from './styles/painted/atlasTypes';
import type { TileNeighbours } from './tileNeighbours';

const TILE = 48;
const PLAIN: TileNeighbours = { wallMask: 0, shadowMask: 0, hash: 7, cx: 2, cy: 3 };
const VECTOR_STYLES: readonly GraphicsStyle[] = ['modern', 'pocket', 'pastel', 'blueprint', 'sepia', 'classic90'];
const PIECES = ['floor', 'toggle_wall_closed', 'toggle_wall_open', 'recessed_wall'] as const;

/** An atlas that holds every cell and records the name of each one drawn. */
function namingAtlas(): PaintedAtlas {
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

function renderer(style: GraphicsStyle): PixelRenderer {
  const made = new PixelRenderer();
  made.setStyle(style);
  made.setThemeId('cyber_neon');
  return made;
}

describe('readable pieces', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it.each(VECTOR_STYLES)('%s draws the two toggle walls and the rising wall differently from each other and from floor', (style) => {
    const of = renderer(style);
    const drawings = PIECES.map((id) => {
      const { ctx, lines } = createRecordedContext();
      of.drawTile(ctx, id, 0, 0, TILE, false, true, 'all', PLAIN);
      return lines.join('\n');
    });
    expect(new Set(drawings).size).toBe(PIECES.length);
  });

  it('paints the puppet in Dungeon from one cell for its four facings', () => {
    const of = renderer('runeward_dungeon');
    of.setPaintedAtlases({ dungeon: namingAtlas() });
    for (const dir of ['N', 'E', 'S', 'W'] as const) {
      const { ctx, lines } = createRecordedContext();
      of.drawEntity(ctx, 'puppet', dir, 0, 0, TILE);
      expect(lines.filter((line) => line.startsWith('drawImage(cell:')).map((line) => line.split(',')[0])).toEqual(['drawImage(cell:puppet']);
    }
  });
});

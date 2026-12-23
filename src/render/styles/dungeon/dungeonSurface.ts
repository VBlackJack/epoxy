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
 * The painted ground of the dungeon style: floor, walls, liquids and ice of one biome. It is handed to the Runeward
 * painters inside their art, so every painter that lays a floor or a wall stands on painted stone, and the hidden
 * walls, drawn by the floor painter, stay hidden.
 */

import type { RunewardArtConfig } from '../../../core/types';
import { DEFAULT_DUNGEON_BIOME, type DungeonBiome } from '../../renderSettings';
import { wallHasFront, type RunewardSurface, type RunewardSurfaceKind } from '../runeward/runewardPainters';
import { NEIGHBOUR, type TileNeighbours } from '../../tileNeighbours';
import type { RasterCells } from './atlasTypes';

type Art = Readonly<RunewardArtConfig>;

/** Part of a wall block, from its bottom, that shows the front face when no wall stands south. */
export const WALL_FRONT_SHARE = 0.42;

const WALL_EDGE = { width: 0.05, frontAlpha: 0.7, sideAlpha: 0.65 } as const;

/** The second layer of a liquid: how far it is shifted, in tiles, and the most it shows. */
const LIQUID_LAYER = { offsetTiles: 2, alpha: { water: 0.6, lava: 0.55 }, lavaPeriodFactor: 2 } as const;

/** The biome sheets hold floor and walls; every other ground cell is shared by all biomes. */
type BiomePart = 'floor' | 'wall_top' | 'wall_front';

/** Sides of a wall block that show a lit edge where the wall mass does not continue. */
const LIT_SIDES = [NEIGHBOUR.N, NEIGHBOUR.W, NEIGHBOUR.E] as const;

function biomeCell(cells: RasterCells, biome: DungeonBiome, part: BiomePart): string {
  const own = `${biome}_${part}`;
  return cells.has(own) ? own : `${DEFAULT_DUNGEON_BIOME}_${part}`;
}

/** Lays the lit edges of a wall block: the lip above the front face, and the sides open to the floor. */
function paintWallEdges(ctx: CanvasRenderingContext2D, size: number, art: Art, nb: Readonly<TileNeighbours>, frontTop: number | null): void {
  const width = Math.max(1, size * WALL_EDGE.width);
  ctx.save();
  ctx.fillStyle = art.wall.edge;
  ctx.globalAlpha *= WALL_EDGE.sideAlpha;
  for (const side of LIT_SIDES) {
    if ((nb.wallMask & side) !== 0) continue;
    if (side === NEIGHBOUR.N) ctx.fillRect(0, 0, size, width);
    else ctx.fillRect(side === NEIGHBOUR.W ? 0 : size - width, 0, width, frontTop ?? size);
  }
  ctx.restore();
  if (frontTop === null) return;
  ctx.save();
  ctx.fillStyle = art.wall.edge;
  ctx.globalAlpha *= WALL_EDGE.frontAlpha;
  ctx.fillRect(0, frontTop, size, width);
  ctx.restore();
}

export function createDungeonSurface(cells: RasterCells, biome: DungeonBiome, art: Art): RunewardSurface {
  return {
    paint(kind: RunewardSurfaceKind, ctx, size, nb, timeMs, part): boolean {
      const at = { column: nb.cx ?? 0, row: nb.cy ?? 0 };
      const whole = (name: string): boolean => cells.draw(ctx, name, 0, 0, size, at);
      switch (kind) {
        case 'floor':
          return whole(biomeCell(cells, biome, 'floor'));
        case 'wall_top':
          return whole(biomeCell(cells, biome, 'wall_top'));
        case 'wall': {
          if (!whole(biomeCell(cells, biome, 'wall_top'))) return false;
          const frontTop = wallHasFront(nb) ? size - size * WALL_FRONT_SHARE : null;
          if (frontTop !== null) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, frontTop, size, size - frontTop);
            ctx.clip();
            whole(biomeCell(cells, biome, 'wall_front'));
            ctx.restore();
          }
          paintWallEdges(ctx, size, art, nb, frontTop);
          return true;
        }
        case 'water':
        case 'lava': {
          if (!whole(kind)) return false;
          // The cached terrain holds the base only; each frame repaints it, opaque, before the moving layer.
          if (part === 'static') return true;
          const period = art.animation.flowPeriodMs * (kind === 'lava' ? LIQUID_LAYER.lavaPeriodFactor : 1);
          const swell = (Math.sin((timeMs / period) * Math.PI * 2) + 1) / 2;
          ctx.save();
          ctx.globalAlpha *= LIQUID_LAYER.alpha[kind] * swell;
          cells.draw(ctx, kind, 0, 0, size, {
            column: at.column + LIQUID_LAYER.offsetTiles,
            row: at.row + LIQUID_LAYER.offsetTiles
          });
          ctx.restore();
          return true;
        }
        case 'ice':
          return whole('ice');
        case 'force':
          return whole('force_plate');
      }
    }
  };
}

const wrapped = new WeakMap<RasterCells, WeakMap<Art, Map<DungeonBiome, Art>>>();

/** The art with the painted ground of a biome in it; the same object for the same cells, art and biome. */
export function withDungeonSurface(art: Art, cells: RasterCells, biome: DungeonBiome): Art {
  let byArt = wrapped.get(cells);
  if (!byArt) wrapped.set(cells, (byArt = new WeakMap()));
  let byBiome = byArt.get(art);
  if (!byBiome) byArt.set(art, (byBiome = new Map()));
  let painted = byBiome.get(biome);
  if (!painted) {
    painted = { ...art, surface: createDungeonSurface(cells, biome, art) } as Art;
    byBiome.set(biome, painted);
  }
  return painted;
}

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

/** Relief of a wall block: widths in tiles, then what is laid over the painted cell. */
export const WALL_RELIEF = {
  bevel: 0.09,
  lip: 0.05,
  /** Added to the pixels of the top, so it stands out from every floor. */
  lift: 'rgb(102, 96, 84)',
  /** The same for a blue wall, which keeps its colour. */
  blueLift: 'rgb(24, 58, 132)',
  light: 'rgba(255, 240, 214, 0.55)',
  side: 'rgba(0, 0, 0, 0.45)',
  front: 'rgba(6, 4, 3, 0.3)'
} as const;

/** The second layer of a liquid: how far it is shifted, in tiles, and the most it shows. */
const LIQUID_LAYER = { offsetTiles: 2, alpha: { water: 0.6, lava: 0.55 }, lavaPeriodFactor: 2 } as const;

/** The biome sheets hold floor and walls; every other ground cell is shared by all biomes. */
type BiomePart = 'floor' | 'wall_top' | 'wall_front';

function biomeCell(cells: RasterCells, biome: DungeonBiome, part: BiomePart): string {
  const own = `${biome}_${part}`;
  return cells.has(own) ? own : `${DEFAULT_DUNGEON_BIOME}_${part}`;
}

/**
 * Lifts the painted cell of a wall into a raised block, lit from the north-west: without it a lone wall, dark
 * inside an even frame, reads as a hole. The top is brightened by adding light, which keeps its painted texture;
 * the front is darkened below the tone of the floor; only the sides open to the floor get a bevel.
 */
export function paintWallRelief(ctx: CanvasRenderingContext2D, size: number, nb: Readonly<TileNeighbours>, frontTop: number | null, lift: string = WALL_RELIEF.lift): void {
  const bevel = Math.max(1, size * WALL_RELIEF.bevel);
  const topHeight = frontTop ?? size;
  const open = (side: number): boolean => (nb.wallMask & side) === 0;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = lift;
  ctx.fillRect(0, 0, size, topHeight);
  ctx.restore();
  ctx.save();
  ctx.fillStyle = WALL_RELIEF.light;
  if (open(NEIGHBOUR.N)) ctx.fillRect(0, 0, size, bevel);
  if (open(NEIGHBOUR.W)) ctx.fillRect(0, 0, bevel, topHeight);
  ctx.fillStyle = WALL_RELIEF.side;
  if (open(NEIGHBOUR.E)) ctx.fillRect(size - bevel, 0, bevel, topHeight);
  if (frontTop !== null) {
    ctx.fillStyle = WALL_RELIEF.front;
    ctx.fillRect(0, frontTop, size, size - frontTop);
    const lip = Math.max(1, size * WALL_RELIEF.lip);
    ctx.fillStyle = WALL_RELIEF.light;
    ctx.fillRect(0, frontTop - lip, size, lip);
  }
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
          if (!whole(biomeCell(cells, biome, 'wall_top'))) return false;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = WALL_RELIEF.lift;
          ctx.fillRect(0, 0, size, size);
          ctx.restore();
          return true;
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
          paintWallRelief(ctx, size, nb, frontTop);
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

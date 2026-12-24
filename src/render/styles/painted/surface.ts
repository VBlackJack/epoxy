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
 * The painted ground of a painted style: floor, walls, liquids and ice. It is handed to the Runeward painters inside
 * their art, so every painter that lays a floor or a wall stands on painted ground, and the hidden walls, drawn by
 * the floor painter, stay hidden.
 */

import type { RunewardArtConfig } from '../../../core/types';
import { DEFAULT_DUNGEON_BIOME, type DungeonBiome } from '../../renderSettings';
import { wallHasFront, type RunewardSurface, type RunewardSurfaceKind } from '../runeward/runewardPainters';
import { NEIGHBOUR, type TileNeighbours } from '../../tileNeighbours';
import type { RasterCells } from './atlasTypes';
import type { PaintedKit, ReliefColours } from './kitTypes';

type Art = Readonly<RunewardArtConfig>;

/** Part of a wall block, from its bottom, that shows the front face when no wall stands south. */
export const WALL_FRONT_SHARE = 0.42;

/** Relief of a wall block: widths in tiles, then what is laid over the painted cell. */
export const WALL_RELIEF = {
  bevel: 0.09,
  lip: 0.05,
  /** Width of the dark outline of the kits that name one. */
  edgeWidth: 0.035,
  /**
   * The light of the open sides: full up to `plateau` tiles from one, gone at `reach`. `reach` must not pass one tile,
   * or a cell would depend on cells it does not know and a seam would show between two walls.
   */
  reach: 0.8,
  plateau: 0.35,
  /** Dodged over the painted top, so the texture keeps its contrast. */
  blend: 'color-dodge',
  lift: 'rgb(190, 181, 162)',
  /** Where the painted wall is much darker than the others it takes more light; on the pale frost floor, less. */
  biomeLift: { forge: 'rgb(222, 212, 192)', frost: 'rgb(160, 155, 142)' } as Partial<Record<DungeonBiome, string>>,
  /** The same for a blue wall, which keeps its colour. */
  blueLift: 'rgb(70, 140, 205)',
  light: 'rgba(255, 240, 214, 0.55)',
  side: 'rgba(0, 0, 0, 0.45)',
  front: 'rgba(6, 4, 3, 0.3)'
} as const;

/** Steps per tile of the light mask, and of the plain fills that stand in for it where no canvas exists. */
const LIGHT_STEPS = { mask: 32, fill: 8 } as const;

/** The eight neighbours of a cell as offsets from it. */
const AROUND: ReadonlyArray<readonly [number, number, number]> = [
  [0, -1, NEIGHBOUR.N],
  [1, -1, NEIGHBOUR.NE],
  [1, 0, NEIGHBOUR.E],
  [1, 1, NEIGHBOUR.SE],
  [0, 1, NEIGHBOUR.S],
  [-1, 1, NEIGHBOUR.SW],
  [-1, 0, NEIGHBOUR.W],
  [-1, -1, NEIGHBOUR.NW]
];

const ALL_NEIGHBOURS = 255;

/**
 * Share of the light, 0 to 1, at (x, y) in tiles of a wall cell. An open neighbour reaches up over the front of the
 * wall above it, so the top of a wall ends at that front; from below the reach is shortened to the height of the top,
 * which keeps the value the same on both sides of every seam between two walls.
 */
export function wallLight(wallMask: number, x: number, y: number): number {
  const { reach, plateau } = WALL_RELIEF;
  const fromBelow = reach / (1 - WALL_FRONT_SHARE);
  let distance: number = reach;
  for (const [dx, dy, bit] of AROUND) {
    if ((wallMask & bit) !== 0) continue;
    const across = Math.max(dx - x, 0, x - dx - 1);
    const above = Math.max(y - dy - 1, 0);
    const below = Math.max(dy - WALL_FRONT_SHARE - y, 0) * fromBelow;
    distance = Math.min(distance, Math.hypot(across, above + below));
  }
  const near = Math.min(1, (reach - distance) / (reach - plateau));
  return near * near * (3 - 2 * near);
}

const lightMasks = new Map<string, HTMLCanvasElement>();

/** A small picture of the light of one surrounding, in one colour; at most one per surrounding and colour. */
function lightMask(wallMask: number, colour: string): HTMLCanvasElement | null {
  const key = `${wallMask}|${colour}`;
  const made = lightMasks.get(key);
  if (made) return made;
  if (typeof document === 'undefined') return null;
  const side = LIGHT_STEPS.mask + 1;
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof ctx.createImageData !== 'function') return null;
  const image = ctx.createImageData(side, side);
  if (!image?.data) return null;
  const channels = (colour.match(/\d+/g) ?? []).map(Number);
  for (let row = 0; row < side; row += 1) {
    for (let column = 0; column < side; column += 1) {
      const light = wallLight(wallMask, column / LIGHT_STEPS.mask, row / LIGHT_STEPS.mask);
      image.data.set([channels[0], channels[1], channels[2], Math.round(light * 255)], (row * side + column) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  lightMasks.set(key, canvas);
  return canvas;
}

/** Lays the light of the open sides over the top of a wall, `topHeight` pixels high. */
function paintWallLight(ctx: CanvasRenderingContext2D, size: number, wallMask: number, topHeight: number, colour: string): void {
  if ((wallMask & ALL_NEIGHBOURS) === ALL_NEIGHBOURS) return;
  ctx.save();
  ctx.globalCompositeOperation = WALL_RELIEF.blend;
  const mask = lightMask(wallMask, colour);
  if (mask) {
    ctx.imageSmoothingEnabled = true;
    // The samples sit on the corners of the cell, so the source starts at the centre of the first one.
    ctx.drawImage(mask, 0.5, 0.5, LIGHT_STEPS.mask, LIGHT_STEPS.mask * (topHeight / size), 0, 0, size, topHeight);
  } else {
    ctx.fillStyle = colour;
    const step = size / LIGHT_STEPS.fill;
    const alpha = ctx.globalAlpha;
    for (let top = 0; top < topHeight; top += step) {
      for (let left = 0; left < size; left += step) {
        const height = Math.min(step, topHeight - top);
        const light = wallLight(wallMask, (left + step / 2) / size, (top + height / 2) / size);
        if (light <= 0) continue;
        ctx.globalAlpha = alpha * light;
        ctx.fillRect(left, top, step, height);
      }
    }
  }
  ctx.restore();
}

/** The second layer of a liquid: how far it is shifted, in tiles, and the most it shows. */
const LIQUID_LAYER = { offsetTiles: 2, alpha: { water: 0.6, lava: 0.55 }, lavaPeriodFactor: 2 } as const;

/** The biome sheets hold floor and walls; every other ground cell is shared by all biomes. */
type BiomePart = 'floor' | 'wall_top' | 'wall_front';

export function biomeCell(cells: RasterCells, biome: DungeonBiome, part: BiomePart): string {
  const own = `${biome}_${part}`;
  return cells.has(own) ? own : `${DEFAULT_DUNGEON_BIOME}_${part}`;
}

/**
 * Lifts the painted cell of a wall into a raised block, lit from the north-west: without it a lone wall, dark
 * inside an even frame, reads as a hole. The top is lit along its open sides only, so a mass of walls stays dark
 * stone; the front is darkened below the tone of the floor; only the sides open to the floor get a bevel.
 */
export function paintWallRelief(
  ctx: CanvasRenderingContext2D,
  size: number,
  nb: Readonly<TileNeighbours>,
  frontTop: number | null,
  lift: string = WALL_RELIEF.lift,
  litMask: number = nb.wallMask,
  colours: Pick<ReliefColours, 'light' | 'side' | 'front' | 'edge'> = WALL_RELIEF
): void {
  const bevel = Math.max(1, size * WALL_RELIEF.bevel);
  const topHeight = frontTop ?? size;
  const open = (side: number): boolean => (nb.wallMask & side) === 0;
  paintWallLight(ctx, size, litMask, topHeight, lift);
  ctx.save();
  ctx.fillStyle = colours.light;
  if (open(NEIGHBOUR.N)) ctx.fillRect(0, 0, size, bevel);
  if (open(NEIGHBOUR.W)) ctx.fillRect(0, 0, bevel, topHeight);
  ctx.fillStyle = colours.side;
  if (open(NEIGHBOUR.E)) ctx.fillRect(size - bevel, 0, bevel, topHeight);
  if (frontTop !== null) {
    ctx.fillStyle = colours.front;
    ctx.fillRect(0, frontTop, size, size - frontTop);
    const lip = Math.max(1, size * WALL_RELIEF.lip);
    ctx.fillStyle = colours.light;
    ctx.fillRect(0, frontTop - lip, size, lip);
  }
  if (colours.edge !== undefined) {
    const line = Math.max(1, size * WALL_RELIEF.edgeWidth);
    ctx.fillStyle = colours.edge;
    if (open(NEIGHBOUR.N)) ctx.fillRect(0, 0, size, line);
    if (open(NEIGHBOUR.W)) ctx.fillRect(0, 0, line, size);
    if (open(NEIGHBOUR.E)) ctx.fillRect(size - line, 0, line, size);
    if (frontTop !== null) ctx.fillRect(0, size - line, size, line);
  }
  ctx.restore();
}

/** The colour that lights the walls of a biome. */
export function wallLift(biome: DungeonBiome): string {
  return WALL_RELIEF.biomeLift[biome] ?? WALL_RELIEF.lift;
}

export function createPaintedSurface(cells: RasterCells, kit: PaintedKit, biome: DungeonBiome, art: Art): RunewardSurface {
  const relief = kit.walls === 'relief';
  // A kit with a lift of its own keeps it in every biome.
  const lift = kit.relief?.lift ?? wallLift(biome);
  return {
    paint(kind: RunewardSurfaceKind, ctx, size, nb, timeMs, part): boolean {
      const at = { column: nb.cx ?? 0, row: nb.cy ?? 0 };
      const whole = (name: string): boolean => cells.draw(ctx, name, 0, 0, size, at);
      const ground = kit.ground(cells, biome);
      switch (kind) {
        case 'floor':
          return whole(ground.floor);
        case 'wall_top':
          if (!whole(ground.wallTop)) return false;
          if (!relief) return true;
          // A piece of wall inside another tile: its neighbours are not walls of its own mass.
          paintWallLight(ctx, size, 0, size, lift);
          return true;
        case 'wall': {
          if (!whole(ground.wallTop)) return false;
          // A block wall is its cell alone: no front face and no relief.
          if (!relief) return true;
          const frontTop = wallHasFront(nb) ? size - size * WALL_FRONT_SHARE : null;
          if (frontTop !== null) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, frontTop, size, size - frontTop);
            ctx.clip();
            whole(ground.wallFront);
            ctx.restore();
          }
          paintWallRelief(ctx, size, nb, frontTop, lift, nb.wallMask, kit.relief);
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
export function withPaintedSurface(art: Art, cells: RasterCells, kit: PaintedKit, biome: DungeonBiome): Art {
  let byArt = wrapped.get(cells);
  if (!byArt) wrapped.set(cells, (byArt = new WeakMap()));
  let byBiome = byArt.get(art);
  if (!byBiome) byArt.set(art, (byBiome = new Map()));
  let painted = byBiome.get(biome);
  if (!painted) {
    painted = { ...art, surface: createPaintedSurface(cells, kit, biome, art) } as Art;
    byBiome.set(biome, painted);
  }
  return painted;
}

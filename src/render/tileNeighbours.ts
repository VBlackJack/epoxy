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
 * Neighbourhood of a terrain cell, so walls can join into one mass and floors can
 * receive the shadow of the walls next to them. Computed while the terrain cache is
 * rebuilt, never per frame.
 */

/** One bit per neighbour, clockwise from north. */
export const NEIGHBOUR = {
  N: 1,
  NE: 2,
  E: 4,
  SE: 8,
  S: 16,
  SW: 32,
  W: 64,
  NW: 128
} as const;

const OFFSETS: ReadonlyArray<readonly [number, number, number]> = [
  [0, -1, NEIGHBOUR.N],
  [1, -1, NEIGHBOUR.NE],
  [1, 0, NEIGHBOUR.E],
  [1, 1, NEIGHBOUR.SE],
  [0, 1, NEIGHBOUR.S],
  [-1, 1, NEIGHBOUR.SW],
  [-1, 0, NEIGHBOUR.W],
  [-1, -1, NEIGHBOUR.NW]
];

/** What the renderer needs to know about a cell's surroundings. */
export interface TileNeighbours {
  /** Neighbours that belong to the same wall mass. */
  wallMask: number;
  /** Neighbours that cast a shadow onto this cell. */
  shadowMask: number;
  /** Stable pseudo-random value for this cell, used to vary floor details. */
  hash: number;
  /** Map column of the cell, so effects can continue across cells (absent: 0). */
  cx?: number;
  /** Map row of the cell (absent: 0). */
  cy?: number;
}

/** A cell with no known surroundings: drawn as a free-standing tile (editor, icons). */
export const ISOLATED_TILE: Readonly<TileNeighbours> = { wallMask: 0, shadowMask: 0, hash: 0 };

/**
 * Returns the bits of the neighbours of (x, y) whose tile is in `tileIds`.
 * Cells outside the grid count as matching when `outsideMatches` is set, so walls
 * along the border of the map show no rim facing the void. A cell of the map that
 * `isCovered` reports never matches.
 */
export function neighbourMask(
  terrain: readonly (readonly string[])[],
  x: number,
  y: number,
  tileIds: ReadonlySet<string>,
  outsideMatches: boolean,
  isCovered?: (x: number, y: number) => boolean
): number {
  let mask = 0;
  for (const [dx, dy, bit] of OFFSETS) {
    const row = terrain[y + dy];
    const tileId = row?.[x + dx];
    if (tileId === undefined ? outsideMatches : tileIds.has(tileId) && !isCovered?.(x + dx, y + dy)) mask |= bit;
  }
  return mask;
}

/** True when every bit of `bits` is set in `mask`. */
export function hasAll(mask: number, bits: number): boolean {
  return (mask & bits) === bits;
}

/** Integer hash of a cell position, stable across sessions and well spread over 32 bits. */
export function cellHash(x: number, y: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** The walls that join among themselves on top of the common wall mass. */
export interface BlueWallJoin {
  tileIds: ReadonlySet<string>;
  /** True when a block hides the cell: it is drawn as floor, so joining it would betray the wall under it. */
  isCovered?: (x: number, y: number) => boolean;
}

/**
 * Builds the neighbourhood of one cell. A cell that `isHidden` reports counts for no mask of any cell, so nothing
 * drawn around it tells what it holds.
 */
export function tileNeighbours(
  terrain: readonly (readonly string[])[],
  x: number,
  y: number,
  wallTileIds: ReadonlySet<string>,
  shadowCasterIds: ReadonlySet<string>,
  blue?: BlueWallJoin,
  isHidden?: (x: number, y: number) => boolean
): TileNeighbours {
  const tileId = terrain[y]?.[x];
  const join = blue && tileId !== undefined && blue.tileIds.has(tileId) && !blue.isCovered?.(x, y) ? blue : undefined;
  // A blue mass ignores every covered cell, grey ones included: its shape must reveal nothing under a block.
  let wallMask = neighbourMask(terrain, x, y, wallTileIds, true, isHidden ?? join?.isCovered);
  if (join) wallMask |= neighbourMask(terrain, x, y, join.tileIds, false, join.isCovered);
  return {
    wallMask,
    shadowMask: neighbourMask(terrain, x, y, shadowCasterIds, false, isHidden),
    hash: cellHash(x, y),
    cx: x,
    cy: y
  };
}

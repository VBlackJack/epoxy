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

import { ConfigRegistry } from '../config/ConfigRegistry';

/** Share of the tile a no-sign takes when it sits on a force floor, so the chevron stays readable. */
export const FORCE_FLOOR_SIGN_SCALE = 0.5;

/** Backing disc of the smaller sign, so its ring and icon stay visible against any floor. */
export const FORCE_FLOOR_SIGN_BACKDROP_COLOR = 'rgba(0, 0, 0, 0.55)';

/** Gap, as a share of the tile, between that smaller sign and the tile edge. */
export const FORCE_FLOOR_SIGN_MARGIN_TILE = 0.04;

/** Box in which a no-sign over a force floor is drawn: in a corner away from the centred chevron. */
export interface ForceFloorSignBox {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

/** Corner of the tile (0 = left or top, 1 = right or bottom) where the sign sits, by the direction the floor pushes. */
const SIGN_CORNER: Readonly<Record<string, { readonly right: boolean; readonly bottom: boolean }>> = {
  E: { right: false, bottom: true },
  W: { right: true, bottom: true },
  N: { right: true, bottom: true },
  S: { right: true, bottom: false }
};
const DEFAULT_SIGN_CORNER = { right: true, bottom: true } as const;

/** Whether a terrain tile is a force floor of any kind (fixed direction, random or turning). */
export function isForceFloorTile(terrainId: string | null | undefined): boolean {
  return terrainId !== null && terrainId !== undefined && ConfigRegistry.getTile(terrainId).slideType === 'force';
}

/** The corner box of a no-sign drawn on the tile at (x, y), away from the arrow of the force floor `terrainId`. */
export function forceFloorSignBox(x: number, y: number, size: number, terrainId?: string | null): ForceFloorSignBox {
  const signSize = size * FORCE_FLOOR_SIGN_SCALE;
  const far = size - signSize - size * FORCE_FLOOR_SIGN_MARGIN_TILE;
  const near = size * FORCE_FLOOR_SIGN_MARGIN_TILE;
  const direction = terrainId ? ConfigRegistry.getTile(terrainId).forceDirection : undefined;
  const corner = (direction && SIGN_CORNER[direction]) || DEFAULT_SIGN_CORNER;
  return { x: x + (corner.right ? far : near), y: y + (corner.bottom ? far : near), size: signSize };
}

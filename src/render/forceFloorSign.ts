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

/** Box in which a no-sign over a force floor is drawn: pushed to the lower right corner. */
export interface ForceFloorSignBox {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

/** Whether a terrain tile is a force floor of any kind (fixed direction, random or turning). */
export function isForceFloorTile(terrainId: string | null | undefined): boolean {
  return terrainId !== null && terrainId !== undefined && ConfigRegistry.getTile(terrainId).slideType === 'force';
}

/** The smaller corner box of a no-sign drawn on the tile at (x, y). */
export function forceFloorSignBox(x: number, y: number, size: number): ForceFloorSignBox {
  const signSize = size * FORCE_FLOOR_SIGN_SCALE;
  const offset = size - signSize - size * FORCE_FLOOR_SIGN_MARGIN_TILE;
  return { x: x + offset, y: y + offset, size: signSize };
}

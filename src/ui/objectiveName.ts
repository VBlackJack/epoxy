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
import type { GridPoint } from '../core/types';
import { t } from '../i18n/I18nManager';

/** What the objective name reads of the game on screen. */
interface ObjectiveBoard {
  getTerrain(): readonly (readonly string[])[];
  getItems(): readonly (readonly (string | null)[])[];
}

/** The translated name of what lies on the objective cell: the item when there is one (a key, a chip), else the terrain (an exit, a door, a button). */
export function objectiveCellName(board: ObjectiveBoard, point: GridPoint): string {
  const itemId = board.getItems()[point.y]?.[point.x] ?? null;
  const tileId = itemId ?? board.getTerrain()[point.y]?.[point.x];
  if (tileId === undefined) return '';
  return t(ConfigRegistry.getTile(tileId).i18nKey);
}

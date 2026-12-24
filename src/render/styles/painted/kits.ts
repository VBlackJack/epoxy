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

/** One row per set of painted sheets. */

import type { RasterAtlasId } from '../renderStyles';
import type { PaintedKit } from './kitTypes';
import { IRON_BAR } from './painters';
import { biomeCell } from './surface';

export const PAINTED_KITS: Readonly<Record<RasterAtlasId, PaintedKit>> = {
  dungeon: {
    walls: 'relief',
    ground: (cells, biome) => ({
      floor: biomeCell(cells, biome, 'floor'),
      wallTop: biomeCell(cells, biome, 'wall_top'),
      wallFront: biomeCell(cells, biome, 'wall_front')
    }),
    sheetCell: 'crypt_floor',
    extraCells: false,
    marks: { ironBar: IRON_BAR, ringTone: 'main' },
    exitBreath: { x: 0.62, y: 0.22, radius: 0.6, mean: 0.2, swing: 0.16, color: '#ffd58a' }
  },
  circuit: {
    walls: 'block',
    ground: () => ({ floor: 'floor', wallTop: 'wall', wallFront: 'wall' }),
    sheetCell: 'floor',
    extraCells: true,
    // The floor is light and the plates are dark: bars are dark steel with a light centre, rings take the light tone.
    marks: {
      ironBar: { body: '#3d4962', outline: '#10141e', line: '#c9d4ea' },
      ringTone: 'light',
      // Light lines vanish on the floor, and dark ones on the walls and plates: a dark line under a light one.
      linkCasing: { color: '#10141e', extraWidthTile: 0.08 },
      fakeWall: '#ffe14a',
      lookAlikeBadge: { fill: '#1b2436', edge: '#10141e', ink: '#eef1f8' },
      wireIdle: '#4f5b75'
    },
    exitBreath: null
  },
  toy: {
    walls: 'block',
    ground: () => ({ floor: 'floor', wallTop: 'wall', wallFront: 'wall' }),
    sheetCell: 'floor',
    extraCells: true,
    // The floor is cream: bars are dark slate with a light centre; rings take the light tone over a dark back.
    marks: {
      ironBar: { body: '#3b4a6b', outline: '#2a1c14', line: '#c9d4ea' },
      ringTone: 'light',
      // Light lines vanish on the floor, and dark ones on the walls and plates: a dark line under a light one.
      linkCasing: { color: '#2a1c14', extraWidthTile: 0.08 },
      fakeWall: '#ffe14a',
      lookAlikeBadge: { fill: '#3b4a6b', edge: '#2a1c14', ink: '#fff4d6' },
      wireIdle: '#726347'
    },
    exitBreath: null
  }
};

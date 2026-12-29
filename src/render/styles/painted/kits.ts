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
import type { GroundCells, PaintedKit, ReliefColours } from './kitTypes';
import { IRON_BAR } from './painters';
import { biomeCell } from './surface';

/** Ground of the styles whose walls have a sheet of their own. */
const RELIEF_GROUND: GroundCells = { floor: 'floor', wallTop: 'wall_top', wallFront: 'wall_front' };

/** Lights of the open sides shared by the styles without outlines; bevels and lines are in each kit's own tones. */
const SOFT_LIFTS: Pick<ReliefColours, 'lift' | 'blueLift'> = {
  lift: 'rgb(48, 44, 36)',
  blueLift: 'rgb(10, 20, 44)'
};

/** Blue wall cells and covering rule of the styles whose walls have a sheet of their own. */
const OWN_WALL_SHEET = { blueWallTop: 'blue_wall_top', blueWallFront: 'blue_wall_front', hidesCoveredWalls: true } as const;

export const PAINTED_KITS: Readonly<Record<RasterAtlasId, PaintedKit>> = {
  dungeon: {
    walls: 'relief',
    ground: (cells, biome) => ({
      floor: biomeCell(cells, biome, 'floor'),
      wallTop: biomeCell(cells, biome, 'wall_top'),
      wallFront: biomeCell(cells, biome, 'wall_front')
    }),
    sheetCell: 'crypt_floor',
    extraCells: true,
    marks: { ironBar: IRON_BAR, ringTone: 'main' },
    exitBreath: { x: 0.62, y: 0.22, radius: 0.6, mean: 0.2, swing: 0.16, color: '#ffd58a' }
  },
  circuit: {
    walls: 'relief',
    ground: () => RELIEF_GROUND,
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
    exitBreath: null,
    relief: {
      ...SOFT_LIFTS,
      light: 'rgba(178, 255, 186, 0.4)',
      side: 'rgba(0, 28, 10, 0.35)',
      front: 'rgba(0, 28, 10, 0.12)',
      edge: 'rgba(0, 28, 10, 0.4)'
    },
    ...OWN_WALL_SHEET
  },
  toy: {
    walls: 'relief',
    ground: () => RELIEF_GROUND,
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
    exitBreath: null,
    relief: {
      ...SOFT_LIFTS,
      light: 'rgba(176, 208, 255, 0.5)',
      side: 'rgba(16, 28, 60, 0.32)',
      front: 'rgba(16, 28, 60, 0.10)',
      edge: 'rgba(16, 28, 60, 0.35)'
    },
    ...OWN_WALL_SHEET
  },
  saga: {
    walls: 'relief',
    // One ground whatever the biome: the sheet holds no biome cells.
    ground: () => ({ floor: 'floor', wallTop: 'hull_top', wallFront: 'wall_front' }),
    sheetCell: 'floor',
    extraCells: true,
    // The floor is light sand: bars are dark steel with a light centre; rings take the light tone over a dark back.
    marks: {
      ironBar: { body: '#3a4252', outline: '#14100e', line: '#cdd6e4' },
      ringTone: 'light',
      linkCasing: { color: '#14100e', extraWidthTile: 0.08 },
      fakeWall: '#ffe14a',
      lookAlikeBadge: { fill: '#1c2434', edge: '#14100e', ink: '#f4ead2' },
      wireIdle: '#6a5640'
    },
    exitBreath: null,
    relief: {
      lift: 'rgb(48, 44, 36)',
      blueLift: 'rgb(10, 20, 44)',
      light: 'rgba(255, 236, 205, 0.45)',
      side: 'rgba(0, 0, 0, 0.40)',
      front: 'rgba(8, 6, 10, 0.22)',
      edge: 'rgba(12, 9, 12, 0.95)'
    },
    blueWallFront: 'blue_wall_front',
    hidesCoveredWalls: true,
    fittings: ['fit_window', 'fit_planet', 'fit_lamps', 'fit_service']
  }
};

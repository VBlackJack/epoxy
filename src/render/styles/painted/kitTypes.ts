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

/** What tells one set of painted sheets from another for the shared painters. Types only. */

import type { MarkColours } from '../../cc2Marks';
import type { DungeonBiome } from '../../renderSettings';
import type { RasterCells } from './atlasTypes';

/** `relief` raises walls with a front face and lights their open sides; `block` draws the wall cell alone. */
export type WallMode = 'relief' | 'block';

/** Names of the cells the floor and the walls of a biome are painted with. */
export interface GroundCells {
  readonly floor: string;
  readonly wallTop: string;
  readonly wallFront: string;
}

/** Colours of an iron bar; without a centre colour the thin wall colour of the art is used. */
export interface IronBarColours {
  readonly body: string;
  readonly outline: string;
  readonly line?: string;
}

/** The light that swells over the painted exit: place and reach as fractions of the tile, opacity around a mean. */
export interface ExitBreath {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly mean: number;
  readonly swing: number;
  readonly color: string;
}

/** The line stroked under the link and path overlays: its colour and how much wider than them it is, in tiles. */
export interface LinkCasing {
  readonly color: string;
  readonly extraWidthTile: number;
}

export interface PaintedKit {
  readonly walls: WallMode;
  ground(cells: RasterCells, biome: DungeonBiome): GroundCells;
  /** Cell whose presence says the terrain sheet is usable. */
  readonly sheetCell: string;
  /** True when the sheet may hold cells beyond the shared set; each is still used only where it exists. */
  readonly extraCells: boolean;
  /** Colours of the marks drawn in code over the painted cells. */
  readonly marks: {
    readonly ironBar: IronBarColours;
    /** Which tone of a key colour rings a coloured teleport. */
    readonly ringTone: 'main' | 'light';
    /** Dark casing under the light overlay lines; absent where the board is dark enough without one. */
    readonly linkCasing?: LinkCasing;
    /** Colour of the editor's mark on a fake blue wall; the palette yellow when absent. */
    readonly fakeWall?: string;
    /** Disc and sign of the look-alike badges that otherwise take the wall colours; absent where those read. */
    readonly lookAlikeBadge?: MarkColours;
    /** A signal wire on the floor while unpowered, where it is cased; the signal idle colour when absent. */
    readonly wireIdle?: string;
  };
  /** Null where the exit is a still picture. */
  readonly exitBreath: ExitBreath | null;
}

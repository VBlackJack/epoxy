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

/** Shapes of the painted sheets and of what a painter may ask of them. Types only: no image is imported here. */

/**
 * Geometry of one sheet. A cell is `[x, y]`, or `[x, y, span]` for a seamless texture of span by span tiles.
 * `luminance` is the mean relative luminance of each cell, which the readability checks use.
 */
export interface AtlasManifest {
  readonly cell: number;
  readonly width: number;
  readonly height: number;
  readonly cells: Readonly<Record<string, readonly number[]>>;
  readonly luminance: Readonly<Record<string, number>>;
}

/** A colour laid over the painted pixels of a cell only, at an opacity from 0 to 1. */
export interface RasterTint {
  readonly color: string;
  readonly amount: number;
}

export interface RasterDrawOptions {
  /** Map column and row of the tile, which pick the part of a seamless texture; 0 when unknown. */
  readonly column?: number;
  readonly row?: number;
  readonly tint?: RasterTint;
}

/** The painted cells a painter draws with. */
export interface RasterCells {
  /** Changes whenever a sheet arrives, so pictures drawn without it can be rebuilt. */
  readonly version: string;
  /** True when the sheet holding the cell is usable. */
  has(name: string): boolean;
  /** Draws the cell into the square at (x, y); false, drawing nothing, when the cell is not usable. */
  draw(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, size: number, options?: RasterDrawOptions): boolean;
}

/** The painted art of one style: its cells and the loading of its sheets. */
export interface PaintedAtlas {
  readonly cells: RasterCells;
  /** True once the board can be drawn with the painted art. */
  readonly ready: boolean;
  /** Loads the terrain sheet and the biome sheet where there is one, again after a failure; resolves true when they are usable. Never rejects. */
  load(): Promise<boolean>;
  /** Loads the hero sheet; resolves true when it is usable. Never rejects. */
  loadHeroes(): Promise<boolean>;
  /** Frees the scaled cells once the style that draws them is left. */
  releaseCells(): void;
  /** Called each time a load has brought in a sheet that changes what the board shows. */
  setOnArrival(listener: () => void): void;
}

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

import { CHANNEL_COLORS } from '../core/coreConstants';
import type { IceBendGeometry } from './iceBend';
import type { RenderSettings } from './renderSettings';
import type { TileNeighbours } from './tileNeighbours';

/**
 * What the pixel art painters read from the renderer that owns them. Every member is a lazy
 * callback: `pal()` has side effects (cache clears, a one-time report), so a painter calls it at
 * the moment it needs a colour and never earlier.
 */
export interface PixelArtEnv {
  /** The palette in use: game.json's own, or recoloured for a Retro HD style. */
  pal(): Record<string, string>;
  /** Quality-dependent drawing parameters of the frame being painted. */
  settings(): RenderSettings;
  /** True for the vector HD Neon drawing, false for the sprite styles and the flat retro fallback look. */
  isHdVector(): boolean;
  /** True when the active style paints glows. */
  glow(): boolean;
}

/**
 * Which part of a tile to draw: the static part goes into the terrain cache, the
 * animated part is drawn over it every frame, 'all' draws both (editor, icons).
 */
export type TilePass = 'all' | 'static' | 'animated';

/**
 * What the terrain painters read from the renderer on top of the shared members. Every member is a
 * callback evaluated when the painter asks, because the renderer changes these between and during frames.
 */
export interface TerrainArtEnv extends PixelArtEnv {
  /** Animation clock in reference frames (fractional). */
  timeTick(): number;
  /** Animation frame counter, 0 to 59. */
  animFrame(): number;
  /** Id of the active render style. */
  styleId(): string;
  /** True when the player asked for reduced motion. */
  reducedMotion(): boolean;
  /** True while the scene being drawn marks hidden walls. */
  revealsHiddenWalls(): boolean;
  /** Tile ids that throw a floor shadow. */
  shadowCasters(): ReadonlySet<string>;
  /** True when the active style paints floor shadows. */
  floorShadows(): boolean;
  /** Number of flat colour bands a gradient is cut into; below two, gradients stay smooth. */
  gradientBands(): number;
  /** Whether the signal node of the cell being drawn is on. */
  signalPowered(neighbours: Readonly<TileNeighbours>): boolean;
  /** The live count of the counter gate being drawn, if any. */
  counterAt(neighbours: Readonly<TileNeighbours>): number | undefined;
  /** Bend geometry of a corner ice tile; null for plain ice. */
  iceBend(tileId: string): IceBendGeometry | null;
  /** The pre-rendered sprite cached under `key`, painted on first use; null without a canvas. */
  sprite(
    key: string,
    width: number,
    height: number,
    pad: number,
    paint: (sctx: CanvasRenderingContext2D, origin: number) => void
  ): HTMLCanvasElement | null;
  /** Transparent margin kept around sprites so baked glows are not clipped. */
  glowPad(): number;
  /** Retro shadow dithering, one pattern per dot size and colour; never cleared or reassigned. */
  readonly ditherPatterns: Map<string, CanvasPattern>;
}

/** Traces a rounded rectangle as the current path (a plain rectangle for a zero or negative radius). */
export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  if (r <= 0) {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export const FULL_TURN = Math.PI * 2;

/** Colours of the plate, hold door, toggle and block families that Epoxy shares with the cc3d painters. */
export const CHANNEL_PAINTER_COLORS = CHANNEL_COLORS;
/** The CC3D colour blocks (format 17) and the colour block each one is drawn as. */
export const CC3D_COLOR_BLOCK_BASES: Readonly<Record<string, string>> = Object.fromEntries(
  CHANNEL_PAINTER_COLORS.map((c) => [`color_block_3d_${c}`, `color_block_${c}`])
);
export const BLOCK_TYPES: ReadonlySet<string> = new Set([
  'dirt_block',
  'dirt_block_3d',
  'ice_block',
  'ice_block_3d',
  ...CHANNEL_PAINTER_COLORS.map((c) => `color_block_${c}`),
  ...Object.keys(CC3D_COLOR_BLOCK_BASES)
]);
export const BLOCK_RADIUS_TILE = 0.1;

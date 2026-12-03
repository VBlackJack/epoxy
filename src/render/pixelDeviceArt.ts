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

import { QUARTER_TURN } from './iceBend';
import { paintRelayPad } from './relayArt';
import { WIRED_SHAPE_OF_TILE, paintWiredDevice, type WiredColours } from './wiredArt';
import { type PixelArtEnv, type TerrainArtEnv, roundRectPath, FULL_TURN } from './pixelArtEnv';
import { paintSignalTile, SIGNAL_TILE_KINDS } from './signalTilePainter';
import type { TileNeighbours } from './tileNeighbours';
import type { Direction } from '../core/types';

/** Dashed outline of a hidden wall marker: dash and gap length, and inset from the cell edge, in pixels. */
const HIDDEN_WALL_DASH_PX = 3;
const HIDDEN_WALL_INSET_PX = 3;
/** Thin wall bar: thickness as a share of the tile, with a floor in pixels per drawing style. */
const THIN_BAR_TILE = 0.14;
export const THIN_BAR_MIN_PX_NEON = 5;
export const THIN_BAR_MIN_PX_FLAT = 4;
/** Transmogrifier pad inset from the cell edge, as a fraction of the cell. */
const TRANSMOGRIFIER_PAD_INSET = 0.12;
/** Transmogrifier pad corner radius in the rounded styles, as a fraction of the cell. */
const TRANSMOGRIFIER_PAD_RADIUS = 0.18;
/** Distance from the cell centre to the base of each transmogrifier arrow, as a fraction of the cell. */
const TRANSMOGRIFIER_ARROW_REACH = 0.3;
/** Half the base height of each transmogrifier arrow, as a fraction of the cell. */
const TRANSMOGRIFIER_ARROW_HALF_HEIGHT = 0.18;
/** Distance from the cell centre to the tip of each transmogrifier arrow, as a fraction of the cell. */
const TRANSMOGRIFIER_ARROW_TIP_GAP = 0.06;
/** Turn plate arc radius, as a fraction of the cell. */
const TURN_PLATE_ARC_RADIUS = 0.27;
/** Turn plate arc stroke width, as a fraction of the cell. */
const TURN_PLATE_ARC_WIDTH = 0.1;
/** Turn plate arrowhead length along the arc tangent, as a fraction of the cell. */
const TURN_PLATE_HEAD_LENGTH = 0.22;
/** Turn plate arrowhead half base width, as a fraction of the cell. */
const TURN_PLATE_HEAD_HALF_WIDTH = 0.17;
/** Turn plate arc sweep: three quarters of a turn, starting at the top of the pad. */
const TURN_PLATE_ARC_SWEEP = QUARTER_TURN * 3;
/** Swivel door pivot dot radius, as a multiple of the bar thickness. */
const SWIVEL_PIVOT_RADIUS_BARS = 1.1;
/** Swivel door pivot dot centre, as a multiple of the bar thickness from the closed corner. */
const SWIVEL_PIVOT_OFFSET_BARS = 0.5;

/** One neon bar per blocked edge (modern style), drawn over whatever is under the cell. */
export function paintNeonPanelBars(
  env: PixelArtEnv,
  ctx: CanvasRenderingContext2D,
  edges: readonly Direction[],
  x: number,
  y: number,
  size: number
): void {
  if (edges.length === 0) return;
  const pal = env.pal();
  const bar = Math.max(THIN_BAR_MIN_PX_NEON, Math.floor(size * THIN_BAR_TILE));
  ctx.save();
  ctx.fillStyle = pal.modernThinWall;
  ctx.shadowColor = pal.modernThinWall;
  ctx.shadowBlur = env.settings().glowBlurPx.soft;
  if (edges.includes('N')) ctx.fillRect(x, y, size, bar);
  if (edges.includes('S')) ctx.fillRect(x, y + size - bar, size, bar);
  if (edges.includes('W')) ctx.fillRect(x, y, bar, size);
  if (edges.includes('E')) ctx.fillRect(x + size - bar, y, bar, size);
  ctx.restore();
}

/**
 * A transmogrifier: a ring with two opposed triangles pointing at each other, the two kinds that swap.
 * The flat style draws a square pad, the neon style rounds only the pad corners; the triangles are the same in both. Both use the plain teleporter ring colour
 * of their palette for the pad and the yellow of the palette for the triangles.
 */
export function paintTransmogrifier(env: PixelArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number, rounded: boolean): void {
  const pal = env.pal();
  const inset = size * TRANSMOGRIFIER_PAD_INSET;
  ctx.fillStyle = rounded ? pal.modernTeleportRing : pal.teleportRing;
  if (rounded) {
    roundRectPath(ctx, x + inset, y + inset, size - inset * 2, size - inset * 2, size * TRANSMOGRIFIER_PAD_RADIUS);
    ctx.fill();
  } else {
    ctx.fillRect(x + inset, y + inset, size - inset * 2, size - inset * 2);
  }
  const mid = size / 2;
  const reach = size * TRANSMOGRIFIER_ARROW_REACH;
  const half = size * TRANSMOGRIFIER_ARROW_HALF_HEIGHT;
  const tip = size * TRANSMOGRIFIER_ARROW_TIP_GAP;
  ctx.fillStyle = pal.yellow;
  ctx.beginPath();
  ctx.moveTo(x + mid - reach, y + mid - half);
  ctx.lineTo(x + mid - tip, y + mid);
  ctx.lineTo(x + mid - reach, y + mid + half);
  ctx.closePath();
  ctx.moveTo(x + mid + reach, y + mid - half);
  ctx.lineTo(x + mid + tip, y + mid);
  ctx.lineTo(x + mid + reach, y + mid + half);
  ctx.closePath();
  ctx.fill();
}

/**
 * A turn plate: the transmogrifier pad with a three-quarter arc and an arrowhead. The arc starts at the top and
 * runs the way the plate turns, so the clockwise plate ends with its arrowhead on the left pointing up and the
 * counter-clockwise plate is its mirror image, with the arrowhead on the right.
 */
export function paintTurnPlate(env: PixelArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number, rounded: boolean, clockwise: boolean): void {
  const pal = env.pal();
  const inset = size * TRANSMOGRIFIER_PAD_INSET;
  ctx.fillStyle = rounded ? pal.modernTeleportRing : pal.teleportRing;
  if (rounded) {
    roundRectPath(ctx, x + inset, y + inset, size - inset * 2, size - inset * 2, size * TRANSMOGRIFIER_PAD_RADIUS);
    ctx.fill();
  } else {
    ctx.fillRect(x + inset, y + inset, size - inset * 2, size - inset * 2);
  }
  const cx = x + size / 2;
  const cy = y + size / 2;
  const radius = size * TURN_PLATE_ARC_RADIUS;
  const direction = clockwise ? 1 : -1;
  const startAngle = -QUARTER_TURN;
  const endAngle = startAngle + direction * TURN_PLATE_ARC_SWEEP;
  ctx.save();
  ctx.strokeStyle = pal.yellow;
  ctx.lineWidth = size * TURN_PLATE_ARC_WIDTH;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle, endAngle, !clockwise);
  ctx.stroke();
  // Arrowhead at the arc end, pointing along the direction of travel.
  const ex = cx + Math.cos(endAngle) * radius;
  const ey = cy + Math.sin(endAngle) * radius;
  const tx = -Math.sin(endAngle) * direction;
  const ty = Math.cos(endAngle) * direction;
  const length = size * TURN_PLATE_HEAD_LENGTH;
  const half = size * TURN_PLATE_HEAD_HALF_WIDTH;
  ctx.fillStyle = pal.yellow;
  ctx.beginPath();
  ctx.moveTo(ex + tx * length, ey + ty * length);
  ctx.lineTo(ex - ty * half, ey + tx * half);
  ctx.lineTo(ex + ty * half, ey - tx * half);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Pivot dot of a swivel door, at the corner where its two closed sides meet. Retro sprite styles keep
 * the plain thin-wall bars (no dedicated sprite), so only the flat and neon looks call this.
 */
export function paintSwivelPivot(
  ctx: CanvasRenderingContext2D,
  edges: readonly Direction[],
  x: number,
  y: number,
  size: number,
  minBarPx: number,
  fill: string
): void {
  const vertical = edges.includes('N') ? 'N' : edges.includes('S') ? 'S' : null;
  const horizontal = edges.includes('W') ? 'W' : edges.includes('E') ? 'E' : null;
  if (!vertical || !horizontal) return;
  const bar = Math.max(minBarPx, Math.floor(size * THIN_BAR_TILE));
  const offset = bar * SWIVEL_PIVOT_OFFSET_BARS;
  const cx = horizontal === 'W' ? x + offset : x + size - offset;
  const cy = vertical === 'N' ? y + offset : y + size - offset;
  ctx.save();
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(cx, cy, bar * SWIVEL_PIVOT_RADIUS_BARS, 0, FULL_TURN);
  ctx.fill();
  ctx.restore();
}

/** One flat bar per blocked edge (vector retro look), drawn over whatever is under the cell. */
export function paintFlatPanelBars(
  env: PixelArtEnv,
  ctx: CanvasRenderingContext2D,
  edges: readonly Direction[],
  x: number,
  y: number,
  size: number
): void {
  if (edges.length === 0) return;
  const pal = env.pal();
  const bar = Math.max(THIN_BAR_MIN_PX_FLAT, Math.floor(size * THIN_BAR_TILE));
  ctx.fillStyle = pal.wallShadow;
  if (edges.includes('N')) ctx.fillRect(x, y, size, bar);
  if (edges.includes('S')) ctx.fillRect(x, y + size - bar, size, bar);
  if (edges.includes('W')) ctx.fillRect(x, y, bar, size);
  if (edges.includes('E')) ctx.fillRect(x + size - bar, y, bar, size);

  ctx.fillStyle = pal.wallTop;
  if (edges.includes('N')) ctx.fillRect(x + 1, y + 1, size - 2, bar - 2);
  if (edges.includes('S')) ctx.fillRect(x + 1, y + size - bar + 1, size - 2, bar - 2);
  if (edges.includes('W')) ctx.fillRect(x + 1, y + 1, bar - 2, size - 2);
  if (edges.includes('E')) ctx.fillRect(x + size - bar + 1, y + 1, bar - 2, size - 2);
}

/** A relay pad, lit or dark, in the palette of the flat or the neon style. */
export function paintRelayTile(env: PixelArtEnv, ctx: CanvasRenderingContext2D, lit: boolean, x: number, y: number, size: number, neon: boolean): void {
  const pal = env.pal();
  const ring = neon ? pal.modernTeleportRing : pal.teleportRing;
  const colours = lit
    ? { housing: ring, ring, mark: pal.teleportCore, fill: ring }
    : { housing: pal.wallTop, ring: pal.wallBase, mark: pal.wallTop, fill: pal.wallBase };
  paintRelayPad(ctx, x, y, size, lit, colours, { crisp: !neon, glow: neon ? ring : undefined });
}

/** A wired device (purple wall or floor, toggle switch, black button, gray pulse button) in the palette of the flat or the neon style. */
export function paintWiredTile(env: PixelArtEnv, ctx: CanvasRenderingContext2D, tileId: string, x: number, y: number, size: number, neon: boolean): void {
  const shape = WIRED_SHAPE_OF_TILE[tileId];
  if (shape === undefined) return;
  const pal = env.pal();
  const purple = neon ? pal.modernTeleportRing : pal.teleportRing;
  const colours: WiredColours =
    shape === 'purple_wall' || shape === 'purple_floor'
      ? { fill: purple, edge: pal.wallShadow, light: pal.teleportCore, accent: shape === 'purple_wall' ? pal.teleportCore : purple, lit: pal.yellow }
      : shape === 'gray_button'
        ? { fill: pal.gray, edge: pal.wallShadow, light: pal.floorHighlight, accent: pal.orange, lit: pal.yellow }
        : { fill: pal.modernButtonBase, edge: pal.wallBase, light: pal.gravelBase, accent: pal.gravelBase, lit: pal.yellow };
  paintWiredDevice(ctx, shape, x, y, size, colours, { crisp: !neon, glow: neon ? pal.yellow : undefined });
}

/** Dashed outline that marks a hidden wall to a player who can see it: in the editor, or holding the eye boots. */
export function paintHiddenWallMarker(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, size: number): void {
  ctx.strokeStyle = color;
  ctx.setLineDash([HIDDEN_WALL_DASH_PX, HIDDEN_WALL_DASH_PX]);
  ctx.strokeRect(x + HIDDEN_WALL_INSET_PX, y + HIDDEN_WALL_INSET_PX, size - 2 * HIDDEN_WALL_INSET_PX, size - 2 * HIDDEN_WALL_INSET_PX);
  ctx.setLineDash([]);
}

/**
 * A signal plate or gate in the flat (square) or neon (rounded, glowing) style. A tile id that is not a signal
 * tile draws nothing. The colours come from the palette: the dark box, the idle rim and symbol, the lit yellow.
 */
export function paintSignalDevice(
  env: TerrainArtEnv,
  ctx: CanvasRenderingContext2D,
  tileId: string,
  x: number,
  y: number,
  size: number,
  neighbours: Readonly<TileNeighbours>,
  rounded: boolean
): void {
  const kind = SIGNAL_TILE_KINDS[tileId];
  if (kind === undefined) return;
  const pal = env.pal();
  paintSignalTile(
    ctx,
    x,
    y,
    size,
    kind,
    env.signalPowered(neighbours),
    { box: rounded ? pal.modernButtonBase : pal.chipBody, idle: pal.gravelBase, lit: pal.yellow },
    { rounded, glowBlurPx: rounded ? env.settings().glowBlurPx.soft : 0 },
    env.counterAt(neighbours)
  );
}

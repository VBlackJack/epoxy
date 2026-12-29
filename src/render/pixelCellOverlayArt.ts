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
import type { PlayEngine } from '../core/PlayEngine';
import type { Direction, RunewardArtConfig, ThemePalette } from '../core/types';
import {
  EDITOR_HIDDEN_STATE_BADGE_EDGE,
  EDITOR_HIDDEN_STATE_BADGE_FILL,
  EDITOR_HIDDEN_STATE_BADGE_INSET_TILE,
  EDITOR_HIDDEN_STATE_BADGE_LINE_TILE,
  EDITOR_HIDDEN_STATE_BADGE_MIN_LINE_PX,
  EDITOR_HIDDEN_STATE_BADGE_SIZE_TILE
} from '../ui/uiConstants';
import { paintFlatPanelBars, paintNeonPanelBars } from './pixelDeviceArt';
import type { PixelArtEnv } from './pixelArtEnv';
import { JUNCTION_NO_SWITCH, JUNCTION_SAMPLE_MASK, paintRailJunction, paintRailPiece } from './railArt';
import { retroThinLayers, type RetroLayer } from './retroCompose';
import type { TileNeighbours } from './tileNeighbours';

const HIDDEN_LAYER_MARKER_TILE = 0.22;
/** A CC2 canopy: a semi-opaque roof over the cell, with diagonal rafters, in every style. */
const CANOPY_ALPHA = 0.8;
const CANOPY_RAFTER_ALPHA = 0.45;
const CANOPY_RAFTER_SPACING_TILE = 0.25;
const CANOPY_RAFTER_LINE_TILE = 0.04;
const CANOPY_RAFTER_MIN_LINE_PX = 1;

/**
 * What the cell overlay painters read from the renderer. Every member is evaluated when the painter
 * asks. The methods that tests spy on or mock stay on the renderer and are routed back to it here.
 */
export interface CellOverlayEnv extends PixelArtEnv {
  /** Opacity of the closed track of points in the active style. */
  closedTrackAlpha(): number;
  /** The Chip's Challenge 2 track cells of the running level by cell index; undefined without any. */
  railDrawCells(): ReadonlyMap<number, { mask: number; active: number }> | undefined;
  blockCellsWidth(): number;
  /** Whether stacked-layer corner markers are shown. */
  hiddenLayerMarkers(): boolean;
  /** True when a pushable block currently sits on the cell. */
  isBlockCovered(x: number, y: number): boolean;
  activeTheme(): ThemePalette | undefined;
  /** The Runeward painters of the active style, or null for any other style. */
  runewardPainters(): unknown;
  /** The Runeward art config of the active style, or null. */
  runewardArt(): RunewardArtConfig | null;
  /** True when the active style can draw from sprites. */
  retroSpritesReady(): boolean;
  /** Sprite layers of the panels alone for an edge set, kept per set; the renderer's own map. */
  readonly panelLayerCache: Map<string, readonly RetroLayer[]>;
  drawRetroLayers(ctx: CanvasRenderingContext2D, layers: readonly RetroLayer[], x: number, y: number, size: number): void;
  drawPanelBars(ctx: CanvasRenderingContext2D, edges: readonly Direction[], x: number, y: number, size: number): void;
  drawHiddenLayerMarker(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void;
  drawHiddenStateBadge(ctx: CanvasRenderingContext2D, closed: boolean, x: number, y: number, size: number): void;
  drawCanopy(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void;
  drawCellOverlay(
    ctx: CanvasRenderingContext2D,
    edges: readonly Direction[] | undefined,
    marked: boolean,
    x: number,
    y: number,
    size: number,
    hiddenClosed?: boolean
  ): void;
}

/**
 * The tracks of a Chip's Challenge 2 track cell: every segment it holds, the active one of a switch in full and the others
 * faded. A cell with no running level behind it (the editor, an icon) shows a sample junction.
 */
export function paintJunctionTrack(
  env: CellOverlayEnv,
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  neighbours: Readonly<TileNeighbours>
): void {
  const known =
    neighbours.cx === undefined || neighbours.cy === undefined
      ? undefined
      : env.railDrawCells()?.get(neighbours.cy * env.blockCellsWidth() + neighbours.cx);
  paintJunctionSegments(env, ctx, x, y, size, known?.mask ?? JUNCTION_SAMPLE_MASK, known?.active ?? JUNCTION_NO_SWITCH);
}

export function paintJunctionSegments(env: CellOverlayEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number, mask: number, active: number): void {
  const art = env.runewardPainters() ? env.runewardArt() : null;
  const pal = env.pal();
  const neon = env.isHdVector();
  const colours = art
    ? {
        outline: art.ink ? art.ink.line : art.device.swivel.edge,
        sleeper: art.device.swivel.base,
        rail: art.gate.barLight,
        buffer: art.device.swivel.light
      }
    : { outline: pal.wallShadow, sleeper: pal.wallBase, rail: pal.wallTop, buffer: pal.wallTop };
  paintRailJunction(ctx, x, y, size, mask, active, colours, {
    crisp: art ? false : !neon,
    otherFormAlpha: env.closedTrackAlpha(),
    glow: !art && neon && env.activeTheme() ? pal.wallTop : undefined
  });
}

/**
 * The track of a rail piece: two rails over sleepers along the open sides, a buffer on each closed side. A rail
 * switch also shows its other form faded under the current one, so the player sees where it will turn.
 */
export function paintRailTrack(
  env: CellOverlayEnv,
  ctx: CanvasRenderingContext2D,
  tileId: string,
  sides: readonly Direction[],
  x: number,
  y: number,
  size: number
): void {
  const pal = env.pal();
  const otherSides = ConfigRegistry.getTile(ConfigRegistry.getTile(tileId).togglesTo ?? tileId).railSides;
  const neon = env.isHdVector();
  paintRailPiece(
    ctx,
    x,
    y,
    size,
    sides,
    otherSides,
    { outline: pal.wallShadow, sleeper: pal.wallBase, rail: pal.wallTop, buffer: pal.wallTop },
    { crisp: !neon, glow: neon && env.activeTheme() ? pal.wallTop : undefined, otherFormAlpha: env.closedTrackAlpha() }
  );
}

/**
 * Panel bars over a cell that shows other terrain (water, ice, gravel...), in the bar look of the
 * current style: the same drawing a plain floor cell uses for its thin wall, without the floor.
 */
export function drawPanelBars(
  env: CellOverlayEnv,
  ctx: CanvasRenderingContext2D,
  edges: readonly Direction[],
  x: number,
  y: number,
  size: number
): void {
  if (env.isHdVector()) {
    if (!env.activeTheme()) paintFlatPanelBars(env, ctx, edges, x, y, size);
    else paintNeonPanelBars(env, ctx, edges, x, y, size);
    return;
  }
  if (env.retroSpritesReady()) {
    // The first layer of a thin wall is its floor: only the panels go over the terrain.
    env.drawRetroLayers(ctx, panelLayers(env, edges), x, y, size);
    return;
  }
  paintFlatPanelBars(env, ctx, edges, x, y, size);
}

/** Sprite layers of the panels alone (no floor) for an edge set, built once per set. */
export function panelLayers(env: CellOverlayEnv, edges: readonly Direction[]): readonly RetroLayer[] {
  const key = edges.join('');
  let layers = env.panelLayerCache.get(key);
  if (!layers) {
    layers = retroThinLayers(edges).slice(1);
    env.panelLayerCache.set(key, layers);
  }
  return layers;
}

/** A small corner triangle on a cell whose stack holds layers under the shown one. */
export function drawHiddenLayerMarker(env: CellOverlayEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  const reach = size * HIDDEN_LAYER_MARKER_TILE;
  ctx.save();
  ctx.fillStyle = env.pal().yellow;
  ctx.beginPath();
  ctx.moveTo(x + size - reach, y);
  ctx.lineTo(x + size, y);
  ctx.lineTo(x + size, y + reach);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** A small square in the opposite corner: filled when the hidden terrain is stored closed, outlined when open. */
export function drawHiddenStateBadge(ctx: CanvasRenderingContext2D, closed: boolean, x: number, y: number, size: number): void {
  const side = size * EDITOR_HIDDEN_STATE_BADGE_SIZE_TILE;
  const inset = size * EDITOR_HIDDEN_STATE_BADGE_INSET_TILE;
  const line = Math.max(EDITOR_HIDDEN_STATE_BADGE_MIN_LINE_PX, size * EDITOR_HIDDEN_STATE_BADGE_LINE_TILE);
  const left = x + inset;
  const top = y + size - inset - side;
  ctx.save();
  ctx.fillStyle = EDITOR_HIDDEN_STATE_BADGE_EDGE;
  ctx.fillRect(left - line, top - line, side + 2 * line, side + 2 * line);
  if (closed) {
    ctx.fillStyle = EDITOR_HIDDEN_STATE_BADGE_FILL;
    ctx.fillRect(left, top, side, side);
  } else {
    ctx.strokeStyle = EDITOR_HIDDEN_STATE_BADGE_FILL;
    ctx.lineWidth = line;
    ctx.strokeRect(left + line / 2, top + line / 2, side - line, side - line);
  }
  ctx.restore();
}

/** Panels and layer markers of the visible cells, over the terrain and under items and mobs. */
export function drawCellOverlays(
  env: CellOverlayEnv,
  ctx: CanvasRenderingContext2D,
  engine: PlayEngine,
  mapWidth: number,
  startTileX: number,
  endTileX: number,
  startTileY: number,
  endTileY: number,
  originX: number,
  originY: number,
  region: { x0: number; y0: number },
  unit: number,
  drawSize: number
): void {
  const panels = engine.getPanels?.();
  const hidden = env.hiddenLayerMarkers() ? engine.getHiddenLayerCells?.() : undefined;
  if (!panels?.size && !hidden?.size) return;
  for (let my = startTileY; my <= endTileY; my++) {
    for (let mx = startTileX; mx <= endTileX; mx++) {
      if (env.isBlockCovered(mx, my)) continue;
      const index = my * mapWidth + mx;
      const edges = panels?.get(index);
      const marked = hidden?.has(index) ?? false;
      if (!edges && !marked) continue;
      const px = originX + Math.floor((mx - region.x0) * unit);
      const py = originY + Math.floor((my - region.y0) * unit);
      env.drawCellOverlay(ctx, edges, marked, px, py, drawSize);
    }
  }
}

/** The canopies of the visible cells, over the terrain, the items, the mobs and the player they hide. */
export function drawCanopies(
  env: CellOverlayEnv,
  ctx: CanvasRenderingContext2D,
  engine: PlayEngine,
  mapWidth: number,
  startTileX: number,
  endTileX: number,
  startTileY: number,
  endTileY: number,
  originX: number,
  originY: number,
  region: { x0: number; y0: number },
  unit: number,
  drawSize: number
): void {
  const canopies = engine.getCanopyCells?.();
  if (!canopies || canopies.size === 0) return;
  for (let my = startTileY; my <= endTileY; my++) {
    for (let mx = startTileX; mx <= endTileX; mx++) {
      if (!canopies.has(my * mapWidth + mx)) continue;
      const px = originX + Math.floor((mx - region.x0) * unit);
      const py = originY + Math.floor((my - region.y0) * unit);
      env.drawCanopy(ctx, px, py, drawSize);
    }
  }
}

/**
 * A CC2 canopy over one cell: a semi-opaque roof of the style's wall colour with diagonal rafters. It hides
 * what lies under it, and the level editor draws it too.
 */
export function drawCanopy(env: CellOverlayEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  const pal = env.pal();
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, size, size);
  ctx.clip();
  ctx.globalAlpha = CANOPY_ALPHA;
  ctx.fillStyle = pal.wallTop;
  ctx.fillRect(x, y, size, size);
  ctx.globalAlpha = CANOPY_RAFTER_ALPHA;
  ctx.strokeStyle = pal.wallShadow;
  ctx.lineWidth = Math.max(CANOPY_RAFTER_MIN_LINE_PX, size * CANOPY_RAFTER_LINE_TILE);
  const spacing = Math.max(CANOPY_RAFTER_MIN_LINE_PX * 2, size * CANOPY_RAFTER_SPACING_TILE);
  ctx.beginPath();
  for (let offset = -size; offset < size; offset += spacing) {
    ctx.moveTo(x + offset, y + size);
    ctx.lineTo(x + offset + size, y);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * The panel bars and the stacked-layer marker of one cell, for a caller that draws its cells itself
 * (the level editor). The marker only shows while setHiddenLayerMarkers(true) is on. `hiddenClosed` adds the
 * stored-state badge of a hidden toggle wall or hold door (true closed, false open); play never passes it.
 */
export function drawCellOverlay(
  env: CellOverlayEnv,
  ctx: CanvasRenderingContext2D,
  edges: readonly Direction[] | undefined,
  marked: boolean,
  x: number,
  y: number,
  size: number,
  hiddenClosed?: boolean
): void {
  if (edges && edges.length > 0) env.drawPanelBars(ctx, edges, x, y, size);
  if (marked && env.hiddenLayerMarkers()) {
    env.drawHiddenLayerMarker(ctx, x, y, size);
    if (hiddenClosed !== undefined) env.drawHiddenStateBadge(ctx, hiddenClosed, x, y, size);
  }
}

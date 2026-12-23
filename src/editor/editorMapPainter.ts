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
import { displayShowsPanels } from '../core/cc3d/display';
import type { Cc3dLevel } from '../core/cc3d/model';
import type { Direction } from '../core/types';
import type { PixelRenderer } from '../render/PixelRenderer';
import { JUNCTION_NO_SWITCH } from '../render/railArt';
import { EDITOR_STATIC_LAYER_MAX_PIXELS, EDITOR_STATIC_LAYER_REDRAW_SHARE } from '../ui/uiConstants';
import { dirtyCc3dCells, hasHiddenLayers } from './cc3dLayerDiff';
import type { EditorDocument } from './editorDocument';
import { hasUnderlays, hiddenTerrainClosed } from './editorUnderlays';
import { mapHeightOf, mapWidthOf } from './mapEdits';

/**
 * Painting of the editor map: the cells, items, creatures and player starts of a document, and the
 * off-screen chunks that keep a large CC3D map. Free functions; the editor hands them an environment
 * whose members are read when each call is made.
 */

/** One piece of the off-screen CC3D map: a block of cells drawn into its own canvas. */
export interface StaticChunk {
  canvas: HTMLCanvasElement;
  /** First cell, and size in cells. */
  x0: number;
  y0: number;
  cols: number;
  rows: number;
}

/** The CC3D map kept as chunks, for the level version, tile size and look it was drawn for. */
export interface StaticLayer {
  level: Cc3dLevel;
  tile: number;
  look: string;
  width: number;
  height: number;
  /** Size of the editor canvas the chunks were drawn for: a resized canvas means a new fit, so new chunks. */
  backingWidth: number;
  backingHeight: number;
  /** Chunk side in cells, and chunks per row. */
  side: number;
  perRow: number;
  chunks: StaticChunk[];
}

/** What the map painters read from the editor, each one read at call time. */
export interface MapPainterEnv {
  renderer(): PixelRenderer;
  canvas(): HTMLCanvasElement;
  /** The off-screen CC3D map kept by the editor; its object identity is stable while the level version is. */
  getStaticLayer(): StaticLayer | null;
  setStaticLayer(layer: StaticLayer | null): void;
  holdsExtraPlayers(doc: EditorDocument): boolean;
}

/** The thin walls of a document by cell index, built once per list of edges (a document edit makes a new list). */
const cellEdgeSidesMemo = new WeakMap<object, ReadonlyMap<number, readonly Direction[]>>();

/** The canopy cells of a document by cell index, built once per list of edges. */
const cellCanopyMemo = new WeakMap<object, ReadonlySet<number>>();

/** The cells of a document that hide terrain, by cell index, built once per list of underlays. */
const hiddenTerrainCellsMemo = new WeakMap<object, ReadonlyMap<number, boolean | undefined>>();

/** One cell: its terrain, the panels and the stacked-layer marker of a CC3D cell over it, then its item. */
function drawCellLayers(
  env: MapPainterEnv,
  ctx: CanvasRenderingContext2D,
  doc: EditorDocument,
  x: number,
  y: number,
  s: number,
  edgeSides: ReadonlyMap<number, readonly Direction[]> | null,
  hiddenCells: ReadonlyMap<number, boolean | undefined> | null,
  width: number
): void {
  const track = !doc.cc3d && doc.railTracks !== undefined && ConfigRegistry.getTile(doc.terrain[y][x]).railJunction === true
    ? doc.railTracks.find((entry) => entry.x === x && entry.y === y)
    : undefined;
  // A track cell the level holds data for shows its real segments; without data it shows the sample junction.
  const neighbours = env.renderer().editorNeighbours?.(doc.terrain, x, y);
  if (track) env.renderer().drawTrackCell(ctx, x * s, y * s, s, track.mask, track.active ?? JUNCTION_NO_SWITCH, neighbours);
  else env.renderer().drawTile(ctx, doc.terrain[y][x], x * s, y * s, s, true, true, 'all', neighbours);
  const cc3d = doc.cc3d;
  if (cc3d) {
    const cell = cc3d.cells[y * cc3d.width + x];
    const edges = cell.panels.length > 0 && !displayShowsPanels(cell) ? cell.panels : undefined;
    env.renderer().drawCellOverlay(ctx, edges, hasHiddenLayers(cell), x * s, y * s, s);
  } else {
    const index = y * width + x;
    const sides = edgeSides?.get(index);
    const marked = hiddenCells?.has(index) ?? false;
    if (sides || marked) env.renderer().drawCellOverlay(ctx, sides, marked, x * s, y * s, s, hiddenCells?.get(index));
  }
  const item = doc.items[y][x];
  if (item) env.renderer().drawItem(ctx, item, x * s, y * s, s, doc.terrain[y][x]);
  if (!doc.cc3d && canopyCells(doc)?.has(y * width + x)) env.renderer().drawCanopy(ctx, x * s, y * s, s);
}

/** The cells a canopy covers in an Epoxy document, by cell index, kept per list so a redraw does not rebuild them. */
function canopyCells(doc: EditorDocument): ReadonlySet<number> | null {
  const edges = doc.cellEdges;
  if (!edges || edges.length === 0) return null;
  let cells = cellCanopyMemo.get(edges);
  if (!cells) {
    const width = mapWidthOf(doc);
    cells = new Set(edges.filter((e) => e.canopy === true).map((e) => e.y * width + e.x));
    cellCanopyMemo.set(edges, cells);
  }
  return cells;
}

/**
 * The cells of an Epoxy document that hide terrain, by cell index, kept per list so a redraw does not rebuild
 * them. The value is the stored state of a hidden toggle wall or hold door (true closed), undefined otherwise.
 */
function hiddenTerrainCells(doc: EditorDocument): ReadonlyMap<number, boolean | undefined> | null {
  const underlays = doc.underlays;
  if (!underlays || underlays.length === 0) return null;
  const width = mapWidthOf(doc);
  let cells = hiddenTerrainCellsMemo.get(underlays);
  if (!cells) {
    cells = new Map(underlays.map((u) => [u.y * width + u.x, hiddenTerrainClosed(u.terrain)]));
    hiddenTerrainCellsMemo.set(underlays, cells);
  }
  return cells;
}

/** The thin walls of an Epoxy document by cell index, kept per list so a redraw does not rebuild them. */
function cellEdgeSides(doc: EditorDocument): ReadonlyMap<number, readonly Direction[]> | null {
  const edges = doc.cellEdges;
  if (!edges || edges.length === 0) return null;
  const width = mapWidthOf(doc);
  let sidesByCell = cellEdgeSidesMemo.get(edges);
  if (!sidesByCell) {
    sidesByCell = new Map(edges.map((e) => [e.y * width + e.x, e.sides]));
    cellEdgeSidesMemo.set(edges, sidesByCell);
  }
  return sidesByCell;
}

/**
 * Draws some cells of a CC3D document again into one chunk (`origin` is the chunk's first cell). Each is
 * clipped to its own square and redrawn with its eight neighbours under that clip, so the glow a
 * neighbour spills into it is drawn once, not stacked on the old one. The player start is not part of
 * the layer.
 */
function redrawCc3dCells(env: MapPainterEnv, ctx: CanvasRenderingContext2D, doc: EditorDocument, indices: readonly number[], s: number, origin: { x: number; y: number }): void {
  const width = mapWidthOf(doc);
  const height = mapHeightOf(doc);
  env.renderer().setHiddenLayerMarkers(true);
  try {
    ctx.save();
    ctx.translate(-origin.x * s, -origin.y * s);
    for (const index of indices) {
      const x = index % width;
      const y = Math.floor(index / width);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x * s, y * s, s, s);
      ctx.clip();
      ctx.clearRect(x * s, y * s, s, s);
      drawMapRegion(env, ctx, doc, s, Math.max(0, x - 1), Math.max(0, y - 1), Math.min(width, x + 2), Math.min(height, y + 2));
      ctx.restore();
    }
    ctx.restore();
  } finally {
    env.renderer().setHiddenLayerMarkers(false);
  }
}

/** The cells and their eight neighbours, inside the map, each once. */
function withNeighbourCells(indices: readonly number[], width: number, height: number): number[] {
  const all = new Set<number>();
  for (const index of indices) {
    const x = index % width;
    const y = Math.floor(index / width);
    for (let ny = Math.max(0, y - 1); ny < Math.min(height, y + 2); ny++) {
      for (let nx = Math.max(0, x - 1); nx < Math.min(width, x + 2); nx++) all.add(ny * width + nx);
    }
  }
  return [...all];
}

/** Draws the cells of a rectangle of cells (end excluded), then the creatures standing in it. */
function drawMapRegion(env: MapPainterEnv, ctx: CanvasRenderingContext2D, doc: EditorDocument, s: number, x0: number, y0: number, x1: number, y1: number): void {
  const edgeSides = doc.cc3d ? null : cellEdgeSides(doc);
  const hiddenCells = doc.cc3d ? null : hiddenTerrainCells(doc);
  const width = mapWidthOf(doc);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) drawCellLayers(env, ctx, doc, x, y, s, edgeSides, hiddenCells, width);
  }
  for (const ent of doc.entities) {
    if (ent.x >= x0 && ent.x < x1 && ent.y >= y0 && ent.y < y1) env.renderer().drawEntity(ctx, ent.type, ent.dir, ent.x * s, ent.y * s, s, true);
  }
}

/** Draws the cells, items, creatures and the player start of a document at tile size `s`. */
export function drawMapLayers(env: MapPainterEnv, ctx: CanvasRenderingContext2D, doc: EditorDocument, s: number): void {
  // The hidden-layer marker (stacked CC3D layers, terrain hidden under an Epoxy top) belongs to this canvas only: the renderer is shared with play.
  const markers = Boolean(doc.cc3d) || hasUnderlays(doc);
  if (markers) env.renderer().setHiddenLayerMarkers(true);
  try {
    drawMapRegion(env, ctx, doc, s, 0, 0, mapWidthOf(doc), mapHeightOf(doc));
  } finally {
    if (markers) env.renderer().setHiddenLayerMarkers(false);
  }
  // A CC3D map is kept as a picture without the player start, which is drawn over it on every redraw.
  if (!doc.cc3d) drawPlayerStart(env, ctx, doc, s);
}

export function drawPlayerStart(env: MapPainterEnv, ctx: CanvasRenderingContext2D, doc: EditorDocument, s: number): void {
  env.renderer().drawPlayer(ctx, doc.playerStart.x * s, doc.playerStart.y * s, s, doc.playerStart.dir, false, true);
  // The starts of the other players, each as the character it plays.
  if (env.holdsExtraPlayers(doc)) {
    for (const player of doc.extraPlayers ?? []) {
      env.renderer().drawPlayerOfCharacter(ctx, player.x * s, player.y * s, s, player.dir, player.character);
    }
  }
}

/** Draws one chunk of the CC3D map from scratch (a margin of one cell around it lets neighbours' glow in). */
function buildChunk(env: MapPainterEnv, doc: EditorDocument, s: number, chunk: StaticChunk): boolean {
  const ctx = chunk.canvas.getContext('2d');
  if (!ctx) return false;
  const width = mapWidthOf(doc);
  const height = mapHeightOf(doc);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, chunk.canvas.width, chunk.canvas.height);
  ctx.save();
  ctx.translate(-chunk.x0 * s, -chunk.y0 * s);
  env.renderer().setHiddenLayerMarkers(true);
  try {
    drawMapRegion(env,
      ctx,
      doc,
      s,
      Math.max(0, chunk.x0 - 1),
      Math.max(0, chunk.y0 - 1),
      Math.min(width, chunk.x0 + chunk.cols + 1),
      Math.min(height, chunk.y0 + chunk.rows + 1)
    );
  } finally {
    env.renderer().setHiddenLayerMarkers(false);
    ctx.restore();
  }
  return true;
}

/**
 * The map of a CC3D document as off-screen chunks, each at most EDITOR_STATIC_LAYER_MAX_PIXELS big, so
 * even the largest level is drawn whole only once. They are rebuilt when the level size, the tile size or
 * the look changed, and otherwise patched: an edit redraws just the cells it changed, in the chunk that
 * holds each. Null (draw directly) only when a chunk cannot be created.
 */
export function cc3dStaticLayer(env: MapPainterEnv, doc: EditorDocument, s: number): StaticLayer | null {
  const level = doc.cc3d;
  if (!level) return null;
  // A change of style, theme, player skin or quality changes how every cell looks: the picture is stale.
  const look = env.renderer().getAppearanceKey();
  const cached = env.getStaticLayer();
  const { width: backingWidth, height: backingHeight } = env.canvas();
  if (
    cached &&
    cached.tile === s &&
    cached.look === look &&
    cached.width === level.width &&
    cached.height === level.height &&
    cached.backingWidth === backingWidth &&
    cached.backingHeight === backingHeight
  ) {
    if (cached.level === level) return cached;
    // A stroke touches a few cells: only those are drawn again, not the thousands that did not change.
    const changed = dirtyCc3dCells(cached.level, level);
    // A style that draws a cell from its surroundings changes the neighbours of an edited cell too.
    const joined = env.renderer().editorNeighbours?.(doc.terrain, 0, 0) !== undefined;
    const dirty = changed && joined ? withNeighbourCells(changed, level.width, level.height) : changed;
    if (dirty && dirty.length <= level.cells.length * EDITOR_STATIC_LAYER_REDRAW_SHARE) {
      const byChunk = new Map<StaticChunk, number[]>();
      for (const index of dirty) {
        const x = index % level.width;
        const y = Math.floor(index / level.width);
        const chunk = cached.chunks[Math.floor(y / cached.side) * cached.perRow + Math.floor(x / cached.side)];
        byChunk.set(chunk, [...(byChunk.get(chunk) ?? []), index]);
      }
      let patched = true;
      for (const [chunk, indices] of byChunk) {
        const ctx = chunk.canvas.getContext('2d');
        if (!ctx) {
          patched = false;
          break;
        }
        ctx.imageSmoothingEnabled = false;
        redrawCc3dCells(env, ctx, doc, indices, s, { x: chunk.x0, y: chunk.y0 });
      }
      if (patched) {
        cached.level = level;
        return cached;
      }
    }
  }
  // Chunks of side x side cells whose canvas stays within the pixel cap.
  const side = Math.max(1, Math.floor(Math.sqrt(EDITOR_STATIC_LAYER_MAX_PIXELS) / s));
  const perRow = Math.ceil(level.width / side);
  const chunks: StaticChunk[] = [];
  for (let y0 = 0; y0 < level.height; y0 += side) {
    for (let x0 = 0; x0 < level.width; x0 += side) {
      const cols = Math.min(side, level.width - x0);
      const rows = Math.min(side, level.height - y0);
      const canvas = document.createElement('canvas');
      canvas.width = cols * s;
      canvas.height = rows * s;
      const chunk: StaticChunk = { canvas, x0, y0, cols, rows };
      if (!buildChunk(env, doc, s, chunk)) return null;
      chunks.push(chunk);
    }
  }
  const built: StaticLayer = { level, tile: s, look, width: level.width, height: level.height, backingWidth, backingHeight, side, perRow, chunks };
  env.setStaticLayer(built);
  return built;
}

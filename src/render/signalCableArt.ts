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

/**
 * The floor cables of the signal wires of a native level. A dead cable is a dark sheath with a thin grey core; a
 * live one is thicker, with a bright warm core and a halo, so the state reads without colour. A stud sits where a
 * cable leaves its source and a chevron where it enters its target, both at the border of the cell. The low
 * resolution styles are drawn with whole-pixel rectangles. Pure drawing: routes and colours arrive as arguments.
 */

import type { GridPoint } from '../core/types';
import type { CablePoint, CableRoute } from './signalCableRoute';
import { FULL_TURN } from './pixelArtEnv';

/** Lengths in fractions of a cell unless said otherwise. */
export const CABLE_STYLE = {
  /** From the centre of an end cell to the stud or to the chevron's tip. */
  endInset: 0.4,
  /** Further out in the low resolution styles, in drawing pixels: their marks are wide and would bite the symbols. */
  pixelMarkShift: 1,
  /** The same for a chevron entering a coloured gate from above: past the border, clear of the symbol. */
  borderInset: 0.56,
  cornerRadius: 0.2,
  grooveWidth: 0.21,
  grooveAlpha: 0.3,
  haloWidth: 0.28,
  haloAlpha: 0.3,
  sheathWidth: 0.13,
  liveSheathWidth: 0.16,
  coreWidth: 0.05,
  liveCoreWidth: 0.075,
  /** Smallest widths in canvas pixels, so a cable reads on a phone. */
  minSheathPx: 5,
  minLiveSheathPx: 6,
  minCorePx: 2,
  minLiveCorePx: 3,
  /** A cable of the hovered cell has a heavier core. */
  hoverCoreScale: 1.35,
  /** The faint copy of a core over a block that stands on it, wider than the core to show on wood and ice. */
  ghostAlpha: 0.7,
  ghostCoreScale: 1.6,
  /** Half the length of a bridge, and how far its curve is pulled aside. */
  bridgeHalf: 0.2,
  bridgeLift: 0.28,
  dotRadius: 0.11,
  studRadius: 0.085,
  chevronLength: 0.18,
  chevronHalfWidth: 0.14,
  chevronSheathWidth: 0.13,
  chevronWidth: 0.065,
  /** Cell fraction of one drawing pixel of the low resolution styles, and their widths in those pixels. */
  grain: 1 / 16,
  pixelSheath: 3,
  pixelLiveSheath: 4,
  pixelCore: 1,
  pixelLiveCore: 2,
  pixelHalo: 6,
  /** Clear ground left on each side of the crossing cable where a low resolution cable is interrupted. */
  pixelBridgeClearance: 1,
  pixelChevronRows: 3
} as const;

export interface CableColours {
  readonly sheath: string;
  readonly idle: string;
  readonly live: string;
}

/** Where and how cables are painted. */
export interface CableBrush {
  readonly ctx: CanvasRenderingContext2D;
  /** Canvas position of the top left corner of cell (0, 0). */
  readonly originX: number;
  readonly originY: number;
  /** Canvas pixels per cell. */
  readonly unit: number;
  /** Whole-pixel rectangles, square corners and a gap at crossings. */
  readonly pixel: boolean;
  readonly colours: CableColours;
}

export interface Cable {
  readonly route: CableRoute;
  readonly lit: boolean;
  readonly hovered?: boolean;
}

/** A straight run of a cable in canvas pixels, from its first point to its second. */
export interface CableRun {
  readonly fromX: number;
  readonly fromY: number;
  readonly toX: number;
  readonly toY: number;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Lattice steps per cell. */
const HALF_CELL = 2;

const toCanvas = (brush: CableBrush, point: CablePoint): Point => ({
  x: brush.originX + (point.x * brush.unit) / HALF_CELL,
  y: brush.originY + (point.y * brush.unit) / HALF_CELL
});

const distance = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);

function towards(a: Point, b: Point, length: number): Point {
  const total = distance(a, b);
  if (total === 0) return a;
  return { x: a.x + ((b.x - a.x) * length) / total, y: a.y + ((b.y - a.y) * length) / total };
}

/** The polyline without its first `length` pixels. */
function trimStart(points: readonly Point[], length: number): Point[] {
  let left = length;
  for (let i = 1; i < points.length; i++) {
    const step = distance(points[i - 1], points[i]);
    if (step > left) return [towards(points[i - 1], points[i], left), ...points.slice(i)];
    left -= step;
  }
  return points.slice(-1);
}

/** The visible line of a cable: the route from the stud to the chevron's tip. */
function cablePath(brush: CableBrush, route: CableRoute): Point[] {
  const shift = brush.pixel ? CABLE_STYLE.pixelMarkShift * CABLE_STYLE.grain : 0;
  // Neighbour cells have no stud, and shifting both ends would leave no line between them.
  const inset = (CABLE_STYLE.endInset + (route.adjacent ? 0 : shift)) * brush.unit;
  const tipInset = (route.tipOnBorder ? CABLE_STYLE.borderInset : CABLE_STYLE.endInset + shift) * brush.unit;
  const trimmed = trimStart(route.points.map((p) => toCanvas(brush, p)), inset);
  return trimStart(trimmed.reverse(), tipInset).reverse();
}

/** The first and last straight runs of a route, both in the way the signal goes. */
export function cableRuns(brush: CableBrush, route: CableRoute): { readonly source: CableRun; readonly target: CableRun } {
  const run = (a: CablePoint, b: CablePoint): CableRun => {
    const from = toCanvas(brush, a);
    const to = toCanvas(brush, b);
    return { fromX: from.x, fromY: from.y, toX: to.x, toY: to.y };
  };
  const { points } = route;
  return { source: run(points[0], points[1]), target: run(points[points.length - 2], points[points.length - 1]) };
}

/** By route: a route never changes, and its cells are asked for on every frame. */
const innerCells = new WeakMap<CableRoute, readonly GridPoint[]>();

/** The cells a route passes inside; one it only borders is not listed. */
export function cableCells(route: CableRoute): readonly GridPoint[] {
  const known = innerCells.get(route);
  if (known !== undefined) return known;
  const cells = new Map<string, GridPoint>();
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1];
    const b = route.points[i];
    const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    for (let step = 0; step < steps; step++) {
      // The middle of a half cell step: on an even coordinate it runs along a border.
      const x = a.x + Math.sign(b.x - a.x) * (step + 0.5);
      const y = a.y + Math.sign(b.y - a.y) * (step + 0.5);
      if (x % HALF_CELL === 0 || y % HALF_CELL === 0) continue;
      const cell = { x: Math.floor(x / HALF_CELL), y: Math.floor(y / HALF_CELL) };
      cells.set(`${cell.x},${cell.y}`, cell);
    }
  }
  const result = [...cells.values()];
  innerCells.set(route, result);
  return result;
}

interface Widths {
  readonly sheath: number;
  readonly core: number;
}

function widthsOf(brush: CableBrush, lit: boolean, hovered: boolean): Widths {
  const { unit } = brush;
  let sheath: number;
  let core: number;
  if (brush.pixel) {
    const grain = unit * CABLE_STYLE.grain;
    sheath = grain * (lit ? CABLE_STYLE.pixelLiveSheath : CABLE_STYLE.pixelSheath);
    core = grain * (lit ? CABLE_STYLE.pixelLiveCore : CABLE_STYLE.pixelCore);
    // A heavier core keeps the parity of its sheath, so it stays centred on whole pixels.
    if (hovered) {
      sheath += grain * 2;
      core += grain * 2;
    }
    return { sheath, core };
  }
  sheath = lit
    ? Math.max(CABLE_STYLE.minLiveSheathPx, unit * CABLE_STYLE.liveSheathWidth)
    : Math.max(CABLE_STYLE.minSheathPx, unit * CABLE_STYLE.sheathWidth);
  core = lit
    ? Math.max(CABLE_STYLE.minLiveCorePx, unit * CABLE_STYLE.liveCoreWidth)
    : Math.max(CABLE_STYLE.minCorePx, unit * CABLE_STYLE.coreWidth);
  if (hovered) {
    core *= CABLE_STYLE.hoverCoreScale;
    sheath *= CABLE_STYLE.hoverCoreScale;
  }
  return { sheath, core };
}

/** A hop that lies inside a segment, as its distance from the segment's start. */
function hopsOn(a: Point, b: Point, hops: readonly Point[]): number[] {
  const length = distance(a, b);
  return hops
    .filter((h) => Math.abs(distance(a, h) + distance(h, b) - length) < 1e-6 && distance(a, h) > 0 && distance(h, b) > 0)
    .map((h) => distance(a, h))
    .sort((p, q) => p - q);
}

/** The line cut into unbroken pieces, leaving `half` clear on each side of every hop. */
function piecesOf(path: readonly Point[], hops: readonly Point[], half: number): Point[][] {
  if (path.length < 2) return [];
  const pieces: Point[][] = [];
  let piece: Point[] = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    for (const at of hopsOn(a, b, hops)) {
      piece.push(towards(a, b, Math.max(0, at - half)));
      pieces.push(piece);
      piece = [towards(a, b, Math.min(distance(a, b), at + half))];
    }
    piece.push(b);
  }
  pieces.push(piece);
  return pieces;
}

/** Traces the lines, rounding each right angle by at most `radius`, and by no more than half of the shorter run. */
function traceLines(ctx: CanvasRenderingContext2D, lines: readonly (readonly Point[])[], radius: number): void {
  ctx.beginPath();
  for (const line of lines) {
    ctx.moveTo(line[0].x, line[0].y);
    for (let i = 1; i < line.length; i++) {
      const [a, corner, b] = [line[i - 1], line[i], line[i + 1]];
      // Only a turn is rounded: on a straight run the three points are aligned.
      const turns = b !== undefined && Math.abs((corner.x - a.x) * (b.y - corner.y) - (corner.y - a.y) * (b.x - corner.x)) > 1e-6;
      const r = turns ? Math.min(radius, distance(a, corner) / 2, distance(corner, b) / 2) : 0;
      if (r <= 0) {
        ctx.lineTo(corner.x, corner.y);
        continue;
      }
      const into = towards(corner, a, r);
      const out = towards(corner, b, r);
      ctx.lineTo(into.x, into.y);
      ctx.quadraticCurveTo(corner.x, corner.y, out.x, out.y);
    }
  }
}

/** Strokes the lines in one pass, so the trunk shared by several cables is not painted twice as strong. */
function paintLines(
  brush: CableBrush,
  lines: readonly (readonly Point[])[],
  color: string,
  width: number,
  alpha = 1,
  radius = CABLE_STYLE.cornerRadius * brush.unit
): void {
  const { ctx } = brush;
  ctx.globalAlpha = alpha;
  if (brush.pixel) {
    // One fill for all the rectangles: where they overlap, at corners and trunks, the colour is not laid on twice.
    ctx.beginPath();
    for (const line of lines) {
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1];
        const b = line[i];
        const x = Math.round(Math.min(a.x, b.x) - width / 2);
        const y = Math.round(Math.min(a.y, b.y) - width / 2);
        ctx.rect(x, y, Math.round(Math.abs(b.x - a.x) + width), Math.round(Math.abs(b.y - a.y) + width));
      }
    }
    ctx.fillStyle = color;
    ctx.fill();
    return;
  }
  traceLines(ctx, lines, radius);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

/** The arc by which a cable passes over an earlier one. */
function paintBridge(brush: CableBrush, cable: Cable, path: readonly Point[], hop: Point): void {
  const { ctx, unit, colours } = brush;
  const half = CABLE_STYLE.bridgeHalf * unit;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    for (const at of hopsOn(a, b, [hop])) {
      const from = towards(a, b, Math.max(0, at - half));
      const to = towards(a, b, Math.min(distance(a, b), at + half));
      const lift = CABLE_STYLE.bridgeLift * unit;
      // A horizontal run bridges upwards, a vertical one to the right.
      const flat = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
      const control = { x: hop.x + (flat ? 0 : lift), y: hop.y - (flat ? lift : 0) };
      const { sheath, core } = widthsOf(brush, cable.lit, cable.hovered === true);
      for (const [color, width] of [[colours.sheath, sheath], [cable.lit ? colours.live : colours.idle, core]] as const) {
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.quadraticCurveTo(control.x, control.y, to.x, to.y);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
      }
    }
  }
}

/** A round dot, or a square one in the low resolution styles. */
function paintDot(brush: CableBrush, at: Point, radius: number, fill: string): void {
  const { ctx } = brush;
  ctx.fillStyle = fill;
  if (brush.pixel) {
    ctx.fillRect(Math.round(at.x - radius), Math.round(at.y - radius), Math.round(radius * 2), Math.round(radius * 2));
    return;
  }
  ctx.beginPath();
  ctx.arc(at.x, at.y, radius, 0, FULL_TURN);
  ctx.fill();
}

/** A dot with a dark rim: a branch of a net, or the stud where a cable leaves its source. */
function paintStud(brush: CableBrush, cable: Cable, at: Point, radiusTile: number): void {
  const color = cable.lit ? brush.colours.live : brush.colours.idle;
  const grain = brush.unit * CABLE_STYLE.grain;
  const radius = brush.pixel ? grain * 2 : brush.unit * radiusTile;
  const inner = brush.pixel ? grain : radius / 2;
  paintDot(brush, at, radius, brush.colours.sheath);
  paintDot(brush, at, inner, color);
}

/** The chevron where a cable enters its target, its tip at the end of the line. */
function paintChevron(brush: CableBrush, cable: Cable, path: readonly Point[]): void {
  const { unit, colours } = brush;
  const tip = path[path.length - 1];
  const before = path[path.length - 2] ?? toCanvas(brush, cable.route.points[cable.route.points.length - 2]);
  const length = distance(before, tip);
  if (length === 0) return;
  const ux = (tip.x - before.x) / length;
  const uy = (tip.y - before.y) / length;
  const color = cable.lit ? colours.live : colours.idle;
  const at = (back: number, side: number): Point => ({ x: tip.x - ux * back - uy * side, y: tip.y - uy * back + ux * side });
  if (brush.pixel) {
    const grain = unit * CABLE_STYLE.grain;
    const rows = Array.from({ length: CABLE_STYLE.pixelChevronRows }, (_, i) => i * grain);
    const dots = rows.flatMap((step) => (step === 0 ? [at(0, 0)] : [at(step, step), at(step, -step)]));
    for (const dot of dots) paintDot(brush, dot, grain * 2, colours.sheath);
    for (const dot of dots) paintDot(brush, dot, grain, color);
    return;
  }
  const back = CABLE_STYLE.chevronLength * unit;
  const side = CABLE_STYLE.chevronHalfWidth * unit;
  const wing = [at(back, side), at(0, 0), at(back, -side)];
  // The point of a chevron stays sharp.
  paintLines(brush, [wing], colours.sheath, unit * CABLE_STYLE.chevronSheathWidth, 1, 0);
  paintLines(brush, [wing], color, Math.max(CABLE_STYLE.minCorePx, unit * CABLE_STYLE.chevronWidth), 1, 0);
}

function prepare(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

/** The stud and the chevron of one cable, each only if asked for. Between neighbouring cells the chevron stands alone. */
function paintMarks(brush: CableBrush, cable: Cable, source: boolean, target: boolean): void {
  const path = cablePath(brush, cable.route);
  if (path.length === 0) return;
  brush.ctx.globalAlpha = 1;
  if (source && !cable.route.adjacent) paintStud(brush, cable, path[0], CABLE_STYLE.studRadius);
  if (target) paintChevron(brush, cable, path);
}

/** Paints the ends of one cable alone, over whatever stands on them. */
export function paintCableEnds(brush: CableBrush, cable: Cable, source: boolean, target: boolean): void {
  prepare(brush.ctx);
  paintMarks(brush, cable, source, target);
  brush.ctx.restore();
}

/** Paints whole cables: dead ones first so a live one is never dimmed by them, the hovered ones on top. */
export function paintCables(brush: CableBrush, cables: readonly Cable[]): void {
  if (cables.length === 0) return;
  const { ctx, unit, colours, pixel } = brush;
  const grain = unit * CABLE_STYLE.grain;
  prepare(ctx);
  for (const hovered of [false, true]) {
    for (const lit of [false, true]) {
      const group = cables.filter((c) => c.lit === lit && (c.hovered === true) === hovered);
      if (group.length === 0) continue;
      const { sheath, core } = widthsOf(brush, lit, hovered);
      const gap = pixel ? sheath / 2 + grain * CABLE_STYLE.pixelBridgeClearance : CABLE_STYLE.bridgeHalf * unit;
      const color = lit ? colours.live : colours.idle;
      const lines = group.flatMap((c) =>
        piecesOf(cablePath(brush, c.route), c.route.hops.map((h) => toCanvas(brush, h)), gap)
      );
      paintLines(brush, lines, colours.sheath, pixel ? sheath : unit * CABLE_STYLE.grooveWidth, CABLE_STYLE.grooveAlpha);
      if (lit || hovered) {
        paintLines(brush, lines, color, pixel ? grain * CABLE_STYLE.pixelHalo : unit * CABLE_STYLE.haloWidth, CABLE_STYLE.haloAlpha);
      }
      paintLines(brush, lines, colours.sheath, sheath);
      paintLines(brush, lines, color, core);
    }
  }
  ctx.globalAlpha = 1;
  const ordered = [...cables].sort(
    (a, b) => Number(a.hovered === true) - Number(b.hovered === true) || Number(a.lit) - Number(b.lit)
  );
  for (const cable of ordered) {
    if (!pixel) {
      const path = cablePath(brush, cable.route);
      for (const hop of cable.route.hops) paintBridge(brush, cable, path, toCanvas(brush, hop));
    }
    for (const branch of cable.route.branches) paintStud(brush, cable, toCanvas(brush, branch), CABLE_STYLE.dotRadius);
  }
  for (const cable of ordered) paintMarks(brush, cable, true, true);
  ctx.restore();
}

/** A faint copy of a cable's core over the given cells only: what stands there hides the floor, and the eye still follows. */
export function paintCableGhost(brush: CableBrush, cable: Cable, cells: readonly GridPoint[]): void {
  if (cells.length === 0) return;
  const { ctx, unit, originX, originY, colours } = brush;
  prepare(ctx);
  ctx.beginPath();
  for (const cell of cells) ctx.rect(originX + cell.x * unit, originY + cell.y * unit, unit, unit);
  ctx.clip();
  const { core } = widthsOf(brush, cable.lit, false);
  const width = core * CABLE_STYLE.ghostCoreScale;
  paintLines(brush, [cablePath(brush, cable.route)], cable.lit ? colours.live : colours.idle, width, CABLE_STYLE.ghostAlpha);
  ctx.restore();
}

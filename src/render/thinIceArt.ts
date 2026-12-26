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
 * The floe of thin ice, shared by every vector style: an irregular faceted piece of the style's own ice on the
 * style's own water, cracked into three plates. The caller paints the water first. Pure module.
 */

type Point = readonly [number, number];

/** Outline of the floe, as fractions of the tile; water stays visible on every side. */
const FLOE_OUTLINE: readonly Point[] = [
  [0.14, 0.2], [0.36, 0.1], [0.58, 0.15], [0.8, 0.1], [0.9, 0.3], [0.86, 0.52],
  [0.91, 0.74], [0.72, 0.9], [0.5, 0.86], [0.26, 0.91], [0.1, 0.7], [0.15, 0.46]
];

/** The cracks: the main one and its branch run from edge to edge, the spur stops inside a plate. */
const FLOE_CRACKS: readonly (readonly Point[])[] = [
  [[0.58, 0.15], [0.48, 0.36], [0.55, 0.5], [0.38, 0.64], [0.26, 0.91]],
  [[0.55, 0.5], [0.72, 0.6], [0.91, 0.74]],
  [[0.48, 0.36], [0.3, 0.4]]
];

/** Width of the cracks and of the outline, as a fraction of the tile, and the thinnest line drawn in pixels. */
const LINE_WIDTH_TILE = 0.04;
const MIN_LINE_PX = 1;
/** The bit of the cell hash that mirrors the floe left to right. */
const MIRROR_HASH_BIT = 1;

/**
 * Paints the floe in the square of side `size` at (x, y): `paintIce` fills that square with the style's ice,
 * clipped to the floe, then the cracks and the outline are stroked in `darkColour`.
 */
export function paintFloe(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  hash: number,
  paintIce: () => void,
  darkColour: string
): void {
  const mirrored = (hash & MIRROR_HASH_BIT) !== 0;
  const trace = (points: readonly Point[]): void => {
    points.forEach(([fx, fy], index) => {
      const px = x + size * (mirrored ? 1 - fx : fx);
      const py = y + size * fy;
      if (index === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
  };
  const traceOutline = (): void => {
    ctx.beginPath();
    trace(FLOE_OUTLINE);
    ctx.closePath();
  };
  const lineWidth = Math.max(MIN_LINE_PX, size * LINE_WIDTH_TILE);

  ctx.save();
  traceOutline();
  ctx.clip();
  paintIce();
  ctx.strokeStyle = darkColour;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  for (const crack of FLOE_CRACKS) trace(crack);
  ctx.stroke();
  ctx.restore();

  traceOutline();
  ctx.strokeStyle = darkColour;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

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
 * What keeps a signal counter readable among the always-drawn wires of a native level: the insets that stop a wire
 * at the counter's edge, the plate with its digit painted above the wires, and the plus or minus beside a wire that
 * says which way it counts (into a counter, shown by the source, where the player acts) or which end of the digit it
 * listens to (out of one, shown by the counter). Plus is the up
 * input (in0) and the overflow output (out0); minus is the down input (in1) and the underflow output (out1).
 * Pure drawing and geometry: colours arrive as arguments.
 */

import { parseSignalPort } from '../core/signalPorts';
import { strokeCased } from './linkCasing';
import { traceDigit } from './signalTilePainter';
import type { LinkCasing } from './styles/painted/kitTypes';

/** Lengths in fractions of a cell. */
export const COUNTER_MARK = {
  /** From the counter's centre to where a wire leaves it or its arrow tip stops, along the nearer axis. */
  edgeInset: 0.4,
  plateWidth: 0.52,
  plateHeight: 0.68,
  plateRadius: 0.1,
  plateRimWidth: 0.05,
  digitStrokeWidth: 0.09,
  /** Half the length of each stroke of a sign beside a counter. */
  signHalf: 0.11,
  signStrokeWidth: 0.065,
  signCasingExtraWidth: 0.07,
  /** The sign of an input beside its source, where the player decides: larger, clear of the source's symbol. */
  sourceSignHalf: 0.15,
  sourceSignAlong: 0.5,
  sourceSignOffset: 0.29,
  /** A source sign that would touch another one moves along its wire by this step, at most this many times. */
  sourceSignStep: 0.1,
  sourceSignMaxSteps: 30,
  /** Sideways from the middle of an arrow head, clear of its wings: an input that comes from another counter. */
  inputSignOffset: 0.29,
  /** Sideways from a leaving wire. */
  outputSignOffset: 0.21,
  /** Along a leaving wire, from where it starts. */
  outputSignAlong: 0.13
} as const;

const MIN_STROKE_PX = 1.5;

export type CounterSign = 'plus' | 'minus';

/** A sign to draw, its centre in canvas pixels. */
export interface PlacedSign {
  readonly sign: CounterSign;
  readonly x: number;
  readonly y: number;
  /** Half the length of its strokes, in tiles. */
  readonly half: number;
  /** The unit way of its wire, for a sign that may move along it to stay clear of another; absent on a fixed one. */
  readonly slide?: { readonly x: number; readonly y: number; readonly max?: number };
}

/** Distance in tiles from a counter's centre to its edge for a wire going in the unit direction (`ux`, `uy`). */
export function counterEdgeInset(ux: number, uy: number): number {
  return COUNTER_MARK.edgeInset / Math.max(Math.abs(ux), Math.abs(uy));
}

/** A wire in canvas pixels, from the centre of its source cell to the centre of its target cell. */
export interface WireEnds {
  readonly fromX: number;
  readonly fromY: number;
  readonly toX: number;
  readonly toY: number;
  readonly port?: string;
}

/**
 * The signs of one wire, given which of its ends are counters. An input's sign sits by its source, or by the arrow
 * head when the source is a counter too, so two signs never share one place; an output's sits by its counter. Each is
 * to the right of the wire's way, except the leaving sign between two counters, which takes the left, clear of the
 * arriving one. `arrowLength` is the length of the arrow head in tiles. A wire that turns gives its first and last
 * straight `runs`: each sign then follows the run it sits on, and may slide only as far as that run goes.
 */
export function counterSigns(
  wire: WireEnds,
  fromCounter: boolean,
  toCounter: boolean,
  tilePixelSize: number,
  arrowLength: number,
  runs?: { readonly source: WireEnds; readonly target: WireEnds }
): PlacedSign[] {
  if (Math.hypot(wire.toX - wire.fromX, wire.toY - wire.fromY) === 0) return [];
  const heading = (run: WireEnds): { x: number; y: number; length: number } => {
    const length = Math.hypot(run.toX - run.fromX, run.toY - run.fromY);
    return { x: (run.toX - run.fromX) / length, y: (run.toY - run.fromY) / length, length };
  };
  const out = heading(runs?.source ?? wire);
  const into = heading(runs?.target ?? wire);
  const ports = parseSignalPort(wire.port);
  const place = (
    sign: CounterSign,
    baseX: number,
    baseY: number,
    way: { x: number; y: number },
    along: number,
    right: number,
    half: number
  ): PlacedSign => ({
    sign,
    x: baseX + (way.x * along - way.y * right) * tilePixelSize,
    y: baseY + (way.y * along + way.x * right) * tilePixelSize,
    half
  });
  const signs: PlacedSign[] = [];
  if (toCounter) {
    const sign = ports.in === 1 ? 'minus' : 'plus';
    if (fromCounter) {
      const back = -(counterEdgeInset(into.x, into.y) + arrowLength / 2);
      signs.push(place(sign, wire.toX, wire.toY, into, back, COUNTER_MARK.inputSignOffset, COUNTER_MARK.signHalf));
    } else {
      const along = runs ? Math.min(COUNTER_MARK.sourceSignAlong, out.length / tilePixelSize) : COUNTER_MARK.sourceSignAlong;
      const placed = place(sign, wire.fromX, wire.fromY, out, along, COUNTER_MARK.sourceSignOffset, COUNTER_MARK.sourceSignHalf);
      const room = runs ? { max: Math.max(0, out.length - along * tilePixelSize) } : {};
      signs.push({ ...placed, slide: { x: out.x, y: out.y, ...room } });
    }
  }
  if (fromCounter) {
    const along = counterEdgeInset(out.x, out.y) + COUNTER_MARK.outputSignAlong;
    const side = toCounter ? -COUNTER_MARK.outputSignOffset : COUNTER_MARK.outputSignOffset;
    signs.push(place(ports.out === 1 ? 'minus' : 'plus', wire.fromX, wire.fromY, out, along, side, COUNTER_MARK.signHalf));
  }
  return signs;
}

/** True when the boxes of two signs touch. */
export function signsOverlap(a: PlacedSign, b: PlacedSign, tilePixelSize: number): boolean {
  const reach = (a.half + b.half + COUNTER_MARK.signStrokeWidth) * tilePixelSize;
  return Math.abs(a.x - b.x) < reach && Math.abs(a.y - b.y) < reach;
}

/**
 * Moves each source sign along its wire until it is clear of the signs placed before it: several wires leaving one
 * source nearly the same way then carry their signs one behind the other.
 */
export function spaceSigns(signs: readonly PlacedSign[], tilePixelSize: number): PlacedSign[] {
  const placed: PlacedSign[] = [];
  for (const sign of signs) {
    let next = sign;
    const { slide } = sign;
    for (let step = 1; slide !== undefined && step <= COUNTER_MARK.sourceSignMaxSteps && placed.some((o) => signsOverlap(next, o, tilePixelSize)); step++) {
      const along = step * COUNTER_MARK.sourceSignStep * tilePixelSize;
      if (along > (slide.max ?? Infinity)) break;
      next = { ...sign, x: sign.x + slide.x * along, y: sign.y + slide.y * along };
    }
    placed.push(next);
  }
  return placed;
}

/** Draws a plus (two strokes) or a minus (one) in `color` over a dark edge. */
export function paintCounterSign(
  ctx: CanvasRenderingContext2D,
  placed: PlacedSign,
  tilePixelSize: number,
  color: string,
  casingColor: string
): void {
  const half = tilePixelSize * placed.half;
  const casing: LinkCasing = { color: casingColor, extraWidthTile: COUNTER_MARK.signCasingExtraWidth };
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(MIN_STROKE_PX, tilePixelSize * COUNTER_MARK.signStrokeWidth);
  ctx.beginPath();
  ctx.moveTo(placed.x - half, placed.y);
  ctx.lineTo(placed.x + half, placed.y);
  if (placed.sign === 'plus') {
    ctx.moveTo(placed.x, placed.y - half);
    ctx.lineTo(placed.x, placed.y + half);
  }
  strokeCased(ctx, casing, tilePixelSize);
}

/** Draws the dark plate and bright digit of a counter over the cell whose top left corner is (`x`, `y`). */
export function paintCounterPlate(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  digit: number,
  colors: { readonly plate: string; readonly rim: string; readonly digit: string }
): void {
  const width = size * COUNTER_MARK.plateWidth;
  const height = size * COUNTER_MARK.plateHeight;
  const left = x + (size - width) / 2;
  const top = y + (size - height) / 2;
  const radius = size * COUNTER_MARK.plateRadius;
  ctx.beginPath();
  ctx.moveTo(left + radius, top);
  ctx.arcTo(left + width, top, left + width, top + height, radius);
  ctx.arcTo(left + width, top + height, left, top + height, radius);
  ctx.arcTo(left, top + height, left, top, radius);
  ctx.arcTo(left, top, left + width, top, radius);
  ctx.closePath();
  ctx.fillStyle = colors.plate;
  ctx.fill();
  ctx.strokeStyle = colors.rim;
  ctx.lineWidth = Math.max(1, size * COUNTER_MARK.plateRimWidth);
  ctx.stroke();
  ctx.beginPath();
  traceDigit(ctx, x, y, size, digit);
  ctx.strokeStyle = colors.digit;
  ctx.lineWidth = Math.max(MIN_STROKE_PX, size * COUNTER_MARK.digitStrokeWidth);
  ctx.stroke();
}

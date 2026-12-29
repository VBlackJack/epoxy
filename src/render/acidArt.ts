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
 * The boiling acid of the native slime, drawn by the code styles: craters with a dark hollow and a lilac
 * rim lit from the upper left, and one small whole bubble. Their shape tells it from the green slime
 * without colour. Geometry is in fractions of a tile; the colours come from the caller's palette.
 * Nothing touches the edge of the cell, and the arrangement is mirrored by the cell hash, so a patch
 * of acid does not read as a grid of marks.
 */

const FULL_TURN = Math.PI * 2;

interface Disc {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

export interface AcidLayout {
  readonly craters: readonly Disc[];
  readonly bubble: Disc;
}

/** Over a full cell: a large crater a little off centre, a medium one opposite, two small ones. */
export const ACID_CELL_LAYOUT: AcidLayout = {
  craters: [
    { x: 0.39, y: 0.4, r: 0.225 },
    { x: 0.75, y: 0.73, r: 0.125 },
    { x: 0.77, y: 0.2, r: 0.065 },
    { x: 0.19, y: 0.79, r: 0.065 }
  ],
  bubble: { x: 0.52, y: 0.82, r: 0.06 }
};

/** The same family of craters, drawn closer together to stay inside a puddle. */
export const ACID_PUDDLE_LAYOUT: AcidLayout = {
  craters: [
    { x: 0.39, y: 0.44, r: 0.21 },
    { x: 0.7, y: 0.62, r: 0.12 },
    { x: 0.73, y: 0.36, r: 0.06 },
    { x: 0.23, y: 0.68, r: 0.055 }
  ],
  bubble: { x: 0.5, y: 0.75, r: 0.055 }
};

/** A rim is a shaded disc, a lit disc shifted down and right in it, and the hollow shifted up and left. */
const LIT = { scale: 0.93, shift: 0.07 } as const;
const HOLLOW = { scale: 0.7, shift: -0.1 } as const;
const BUBBLE_GLINT = { scale: 0.34, shift: -0.34 } as const;

/** Bits of the cell hash skipped before picking the mirroring. */
const MIRROR_SHIFT = 8;
const MIRROR_X = 1;
const MIRROR_Y = 2;

export interface AcidColours {
  readonly rim: string;
  readonly shade: string;
  readonly hollow: string;
}

export interface AcidMirror {
  readonly x: boolean;
  readonly y: boolean;
}

export function acidMirror(hash: number): AcidMirror {
  const bits = hash >>> MIRROR_SHIFT;
  return { x: (bits & MIRROR_X) !== 0, y: (bits & MIRROR_Y) !== 0 };
}

/** Paints the craters and the bubble over a body the caller has already filled. */
export function paintAcidCraters(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  colours: AcidColours,
  mirror: AcidMirror,
  layout: AcidLayout = ACID_CELL_LAYOUT
): void {
  const disc = (at: Disc, part: { scale: number; shift: number }, colour: string): void => {
    const cx = mirror.x ? 1 - at.x : at.x;
    const cy = mirror.y ? 1 - at.y : at.y;
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(x + size * (cx + at.r * part.shift), y + size * (cy + at.r * part.shift), size * at.r * part.scale, 0, FULL_TURN);
    ctx.fill();
  };
  const whole = { scale: 1, shift: 0 };
  for (const crater of layout.craters) {
    disc(crater, whole, colours.shade);
    disc(crater, LIT, colours.rim);
    disc(crater, HOLLOW, colours.hollow);
  }
  disc(layout.bubble, whole, colours.shade);
  disc(layout.bubble, BUBBLE_GLINT, colours.rim);
}

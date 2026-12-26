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
 * What a clone machine shows: the rule that says which piece it makes and by which side it comes out, and the
 * painter of the marks that set a machine apart from a pushable block (corner clamps and exit arrows).
 */

import { ConfigRegistry } from '../config/ConfigRegistry';
import { isClassicCc1Level, usesCc2Engine } from '../core/epoxy/ccRules';
import type { PlayEngine } from '../core/PlayEngine';
import type { CloneLink, CompiledLevel, Direction, RuntimeEntity } from '../core/types';

/** Size of the piece standing on a clone machine, as a fraction of the tile. */
export const MACHINE_PIECE_SCALE = 0.75;

/** The CC3D engine shows its machines under the same tile id but keeps their links elsewhere: they stay as they are. */
export function showsCloneMachine(level: Pick<CompiledLevel, 'ruleset'>, tileId: string | undefined): boolean {
  return tileId !== undefined && level.ruleset !== 'cc3d' && ConfigRegistry.getTile(tileId).isCloneMachine === true;
}

/**
 * Whether the machine at (x, y), itself a clone machine, is the one some button works under the frozen Lynx link
 * rule: per button only the first link that ends on a clone machine counts.
 */
function isFiredByButton(level: Pick<CompiledLevel, 'terrain'>, links: readonly CloneLink[], x: number, y: number): boolean {
  const taken = new Set<string>();
  for (const link of links) {
    const button = `${link.buttonX},${link.buttonY}`;
    if (taken.has(button)) continue;
    if (link.clonerX === x && link.clonerY === y) return true;
    if (ConfigRegistry.getTile(level.terrain[link.clonerY]?.[link.clonerX]).isCloneMachine === true) taken.add(button);
  }
  return false;
}

export interface CloneProduct {
  /** What to draw on the machine; null when its links make different things and nothing stands on it. */
  readonly type: string | null;
  /** The ways out, without repeats; none for a machine that can never fire. */
  readonly dirs: readonly Direction[];
}

/**
 * The product of the machine at (x, y), or null when it makes nothing. The Lynx and CC2 engines clone what stands
 * on the machine; the other levels make what the clone links of the cell record, and without a link what stands there.
 * On the Lynx engine and on classic CC1 levels only a linked button fires a machine, so an unlinked one has no way out.
 */
export function cloneProduct(
  engine: Pick<PlayEngine, 'getLevel' | 'getCloneLinks'>,
  x: number,
  y: number,
  occupant: Pick<RuntimeEntity, 'type' | 'dir'> | undefined
): CloneProduct | null {
  const level = engine.getLevel();
  const linksApply = level.ruleset !== 'lynx' && !usesCc2Engine(level);
  const links = linksApply ? engine.getCloneLinks().filter((link) => link.clonerX === x && link.clonerY === y) : [];
  if (links.length === 0) {
    if (occupant === undefined) return null;
    const linkedOnly = level.ruleset === 'lynx' || isClassicCc1Level(level);
    const inert = linkedOnly && !isFiredByButton(level, engine.getCloneLinks(), x, y);
    return { type: occupant.type, dirs: inert ? [] : [occupant.dir] };
  }
  const types = new Set(links.map((link) => link.templateType));
  return {
    type: types.size === 1 ? links[0].templateType : (occupant?.type ?? null),
    dirs: [...new Set(links.map((link) => link.templateDir))]
  };
}

/** Corner clamps, in fractions of the tile: length of each leg, its width, and the dark rim around the light core. */
const CLAMP = { reach: 0.3125, width: 0.1875, edge: 0.04 } as const;
/** Exit arrow: tip and base as distances from the cell centre towards the side, and half of the base. */
const EXIT_ARROW = {
  outer: { tip: 0.5, base: 0.125, halfSpan: 0.3125 },
  inner: { tip: 0.4375, base: 0.1875, halfSpan: 0.25 }
} as const;
/** The rim is never thinner than this, so it survives on small sprite tiles. */
const MIN_LINE_PX = 1;
/** Offsets of the four corners, in tiles from the top left of the cell. */
const CORNERS = [
  { cx: 0, cy: 0 },
  { cx: 1, cy: 0 },
  { cx: 0, cy: 1 },
  { cx: 1, cy: 1 }
] as const;
const DIR_STEP: Readonly<Record<Direction, { readonly dx: number; readonly dy: number }>> = {
  N: { dx: 0, dy: -1 },
  E: { dx: 1, dy: 0 },
  S: { dx: 0, dy: 1 },
  W: { dx: -1, dy: 0 }
};

/**
 * Marks of a clone machine over the tile at (x, y): four corner clamps and one arrow per way out, all inside the
 * cell. `snap` rounds the coordinates to whole pixels, for the sprite styles.
 */
export function paintCloneMachineMarks(
  ctx: CanvasRenderingContext2D,
  pal: Readonly<Record<string, string>>,
  x: number,
  y: number,
  size: number,
  dirs: readonly Direction[],
  snap: boolean
): void {
  const fit = (value: number): number => (snap ? Math.round(value) : value);
  const rim = Math.max(MIN_LINE_PX, size * CLAMP.edge);
  const reach = size * CLAMP.reach;
  const width = size * CLAMP.width;

  ctx.save();
  for (const corner of CORNERS) {
    // A rectangle of the clamp, measured from its corner towards the inside of the cell.
    const fill = (from: number, toAlong: number, toAcross: number): void => {
      const span = (side: number, origin: number, to: number): [number, number] => {
        const a = fit(side === 0 ? origin + from : origin + size - to);
        const b = fit(side === 0 ? origin + to : origin + size - from);
        return [a, b - a];
      };
      const [left, w] = span(corner.cx, x, toAlong);
      const [top, h] = span(corner.cy, y, toAcross);
      ctx.fillRect(left, top, w, h);
    };
    ctx.fillStyle = pal.glyphInk;
    fill(0, reach, width);
    fill(0, width, reach);
    ctx.fillStyle = pal.hintGlyph;
    fill(rim, reach - rim, width - rim);
    fill(rim, width - rim, reach - rim);
  }

  const centreX = x + size / 2;
  const centreY = y + size / 2;
  for (const dir of dirs) {
    const { dx, dy } = DIR_STEP[dir];
    const triangle = (shape: (typeof EXIT_ARROW)['outer' | 'inner'], colour: string): void => {
      const tip = size * shape.tip;
      const base = size * shape.base;
      const half = size * shape.halfSpan;
      // The perpendicular of the way spreads the base.
      const sideX = Math.abs(dy) * half;
      const sideY = Math.abs(dx) * half;
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.moveTo(fit(centreX + dx * tip), fit(centreY + dy * tip));
      ctx.lineTo(fit(centreX + dx * base + sideX), fit(centreY + dy * base + sideY));
      ctx.lineTo(fit(centreX + dx * base - sideX), fit(centreY + dy * base - sideY));
      ctx.closePath();
      ctx.fill();
    };
    triangle(EXIT_ARROW.outer, pal.glyphInk);
    triangle(EXIT_ARROW.inner, pal.hintGlyph);
  }
  ctx.restore();
}

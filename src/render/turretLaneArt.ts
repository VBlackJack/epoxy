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
 * The lane a turret fires along, painted on the floor in levels played with the native rules: short dashes from
 * the muzzle over the cells the engine's shot covers, ended by a bar. Rectangles only, so that the pixel styles
 * keep whole sprite pixels, and nothing moves. Unlike a light beam it is thin, broken and has no bright core.
 */

import { DIRECTION_VECTORS } from '../config/constants';
import type { TurretLane } from '../core/types';
import type { BeamRect } from './laserBeams';
import type { LinkCasing } from './styles/painted/kitTypes';
import type { PixelArtEnv } from './pixelArtEnv';

/**
 * In tile units. `muzzle` is measured from the turret's centre; `endInset` keeps the end bar inside the last
 * cell; `casing` is the width of the dark edge around each mark.
 */
const TURRET_LANE = {
  muzzle: 0.42,
  dashLength: 0.16,
  dashGap: 0.12,
  thickness: 0.09,
  endInset: 0.14,
  endWidth: 0.4,
  casing: 0.03,
  alpha: 0.9,
  casingAlpha: 0.6
};
const CELL_CENTRE = 0.5;

/** The dashes and the end bar of a lane, in tile units from the top-left corner of the map. */
export function turretLaneRects(lane: TurretLane): BeamRect[] {
  const { dx, dy } = DIRECTION_VECTORS[lane.dir];
  const centreX = lane.x + CELL_CENTRE;
  const centreY = lane.y + CELL_CENTRE;
  // A rectangle from `from` to `to` along the lane, `across` wide, both measured from the turret's centre.
  const rect = (from: number, to: number, across: number): BeamRect => {
    const x = centreX + Math.min(dx * from, dx * to) - (dx === 0 ? across / 2 : 0);
    const y = centreY + Math.min(dy * from, dy * to) - (dy === 0 ? across / 2 : 0);
    return { x, y, w: dx === 0 ? across : to - from, h: dy === 0 ? across : to - from };
  };
  const end = lane.cells.length + CELL_CENTRE - TURRET_LANE.endInset;
  const barStart = end - TURRET_LANE.thickness;
  const rects: BeamRect[] = [];
  for (let at = TURRET_LANE.muzzle; at + TURRET_LANE.dashLength <= barStart; at += TURRET_LANE.dashLength + TURRET_LANE.dashGap) {
    rects.push(rect(at, at + TURRET_LANE.dashLength, TURRET_LANE.thickness));
  }
  rects.push(rect(barStart, end, TURRET_LANE.endWidth));
  return rects;
}

/** Paints the lanes on the scene, placed like the beam cells: `originX`, `originY` is where the region's first cell is. */
export function paintTurretLanes(
  env: PixelArtEnv,
  ctx: CanvasRenderingContext2D,
  lanes: readonly TurretLane[],
  originX: number,
  originY: number,
  region: { x0: number; y0: number },
  unit: number,
  casing: LinkCasing | undefined
): void {
  const pal = env.pal();
  const rects = lanes.flatMap(turretLaneRects);
  const edge = Math.max(1, Math.round(TURRET_LANE.casing * unit));
  const paint = (color: string, alpha: number, grow: number): void => {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    for (const r of rects) {
      ctx.fillRect(
        originX + Math.round((r.x - region.x0) * unit) - grow,
        originY + Math.round((r.y - region.y0) * unit) - grow,
        Math.max(1, Math.round(r.w * unit)) + grow * 2,
        Math.max(1, Math.round(r.h * unit)) + grow * 2
      );
    }
  };
  ctx.save();
  paint(casing?.color ?? pal.glyphInk, TURRET_LANE.casingAlpha, edge);
  paint(pal.laserBeam, TURRET_LANE.alpha, 0);
  ctx.restore();
}

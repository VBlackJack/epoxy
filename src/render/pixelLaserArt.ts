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
import { DEFAULT_COLOR_KEY } from './paletteKeys';
import { paintColorGlyph } from './colorGlyph';
import { BeamCell, GridPoint, MirrorAxis, MirrorCorner, Direction } from '../core/types';
import { BeamBoard, armRects, beamArms, BEAM_HALO_TILE, BEAM_CORE_TILE } from './laserBeams';
import { QUARTER_TURN } from './iceBend';
import { type PixelArtEnv, BLOCK_RADIUS_TILE, FULL_TURN } from './pixelArtEnv';

/** What PixelRenderer.drawBeamCells paints: beam cells, the receivers they light, and the board around them. */
export interface BeamCellsDraw {
  /** Every cell a beam crosses, emitter and turret beams together. */
  readonly cells: readonly BeamCell[];
  /** The cells the emitter beams cross, which the corners of a mirror follow. */
  readonly emitterCells: readonly BeamCell[];
  readonly litReceivers: readonly GridPoint[];
  readonly entities: readonly { type: string; kind: string; x: number; y: number }[];
  readonly terrain: readonly (readonly string[])[];
  readonly originX: number;
  readonly originY: number;
  /** Top-left cell of the drawn region. */
  readonly region: { x0: number; y0: number };
  /** Size of a cell in pixels. */
  readonly unit: number;
  /** Styles that draw a receiver glow as a disc. */
  readonly round: boolean;
}

/**
 * Laser devices, in tile units: housing inset, nozzle length and width, emitter barrel width, emitter
 * turret radius and its glowing core radius, lens radius, gate bar width, glyph radius, post size.
 */
const LASER_DEVICE = {
  inset: 0.06,
  nozzleLength: 0.3,
  nozzleWidth: 0.26,
  barrelWidth: 0.2,
  turretRadius: 0.2,
  turretCoreRadius: 0.08,
  lensRadius: 0.26,
  barWidth: 0.1,
  glyphRadius: 0.09,
  postSize: 0.2,
  openAlpha: 0.45
};
/** Emitter nozzle bright core, as a fraction of the nozzle width and length. */
const LASER_NOZZLE_CORE_RATIO = 0.5;
/** Closed gate field overlap under the posts, as a fraction of a post. */
const LASER_GATE_FIELD_OVERLAP_RATIO = 0.5;
/** Gate bars across a closed laser gate. */
const LASER_GATE_BAR_COUNT = 3;
/** Lit receiver lens, in tile units: glowing halo radius and bright core radius. */
const LASER_LIT_LENS = { halo: 0.3, core: 0.15 };
/** Angle a north-facing emitter nozzle is turned by, per direction the emitter fires in. */
const LASER_EMITTER_ANGLE: Readonly<Record<Direction, number>> = {
  N: 0,
  E: QUARTER_TURN,
  S: QUARTER_TURN * 2,
  W: -QUARTER_TURN
};

/**
 * A laser device from vector shapes (HD Neon, the Retro HD styles, the editor and the icons): an
 * emitter with its nozzle turned to the way it fires, a receiver with a lens in its group colour,
 * or a gate of the group colour, barred when closed and reduced to its posts when open.
 */
export function paintLaserTile(
  env: PixelArtEnv,
  ctx: CanvasRenderingContext2D,
  tileId: string,
  x: number,
  y: number,
  size: number,
  isModern: boolean
): void {
  const pal = env.pal();
  const def = ConfigRegistry.getTile(tileId);
  const glow = env.settings().glowBlurPx;
  const inset = size * LASER_DEVICE.inset;
  const cx = x + size / 2;
  const cy = y + size / 2;
  const radius = isModern ? size * BLOCK_RADIUS_TILE : 0;
  const group = def.laserReceiverGroup ?? def.laserGateGroup;
  const groupKey = group && pal[group] ? group : DEFAULT_COLOR_KEY;
  const groupColor = pal[groupKey];

  const housing = (): void => {
    ctx.fillStyle = pal.wallShadow;
    ctx.beginPath();
    ctx.roundRect(x + inset, y + inset, size - inset * 2, size - inset * 2, radius);
    ctx.fill();
    ctx.strokeStyle = pal.wallTop;
    ctx.lineWidth = Math.max(1, size * LASER_DEVICE.inset);
    ctx.stroke();
  };

  if (def.laserEmitter) {
    housing();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(LASER_EMITTER_ANGLE[def.laserEmitter]);
    const length = size * LASER_DEVICE.nozzleLength;
    const width = size * LASER_DEVICE.nozzleWidth;
    const top = -size / 2 + inset;
    const barrelWidth = size * LASER_DEVICE.barrelWidth;
    ctx.fillStyle = pal.wallTop;
    ctx.fillRect(-barrelWidth / 2, top, barrelWidth, size / 2 - top);
    ctx.strokeStyle = pal.wallBase;
    ctx.lineWidth = Math.max(1, size * LASER_DEVICE.inset);
    ctx.strokeRect(-barrelWidth / 2, top, barrelWidth, size / 2 - top);
    ctx.fillStyle = pal.laserBeam;
    if (isModern) {
      ctx.shadowColor = pal.laserBeam;
      ctx.shadowBlur = glow.medium;
    }
    ctx.fillRect(-width / 2, top, width, length);
    ctx.shadowBlur = 0;
    ctx.fillStyle = pal.laserBeamCore;
    const coreWidth = width * LASER_NOZZLE_CORE_RATIO;
    ctx.fillRect(-coreWidth / 2, top, coreWidth, length * LASER_NOZZLE_CORE_RATIO);
    ctx.restore();
    ctx.fillStyle = pal.wallBase;
    ctx.beginPath();
    ctx.arc(cx, cy, size * LASER_DEVICE.turretRadius, 0, FULL_TURN);
    ctx.fill();
    ctx.strokeStyle = pal.wallTop;
    ctx.stroke();
    ctx.fillStyle = pal.laserBeam;
    ctx.beginPath();
    ctx.arc(cx, cy, size * LASER_DEVICE.turretCoreRadius, 0, FULL_TURN);
    ctx.fill();
    return;
  }

  if (def.laserReceiverGroup !== undefined) {
    housing();
    ctx.fillStyle = groupColor;
    ctx.beginPath();
    ctx.arc(cx, cy, size * LASER_DEVICE.lensRadius, 0, FULL_TURN);
    ctx.fill();
    paintColorGlyph(ctx, groupKey, cx, cy, size * LASER_DEVICE.glyphRadius, pal.wallShadow);
    return;
  }

  // Gate: a barred field between two posts when closed, only the posts and faint guides when open.
  const post = size * LASER_DEVICE.postSize;
  ctx.fillStyle = pal.wallTop;
  for (const [px, py] of [
    [x, y],
    [x + size - post, y],
    [x, y + size - post],
    [x + size - post, y + size - post]
  ]) {
    ctx.fillRect(px, py, post, post);
  }
  const barWidth = size * LASER_DEVICE.barWidth;
  const barSpan = size - post * 2;
  ctx.save();
  if (def.laserGateOpen) {
    ctx.globalAlpha = LASER_DEVICE.openAlpha;
  } else {
    ctx.fillStyle = pal.wallShadow;
    const overlap = post * LASER_GATE_FIELD_OVERLAP_RATIO;
    ctx.fillRect(x + overlap, y + overlap, size - post, size - post);
    if (isModern) {
      ctx.shadowColor = groupColor;
      ctx.shadowBlur = glow.soft;
    }
  }
  ctx.fillStyle = groupColor;
  for (let i = 0; i < LASER_GATE_BAR_COUNT; i++) {
    const bx = x + post + (barSpan * (i + 1)) / (LASER_GATE_BAR_COUNT + 1) - barWidth / 2;
    ctx.fillRect(bx, y + post, barWidth, barSpan);
  }
  ctx.restore();
  if (!def.laserGateOpen) {
    paintColorGlyph(ctx, groupKey, cx, cy, size * LASER_DEVICE.glyphRadius, pal.laserBeamCore);
  }
}

export function drawBeamCells(env: PixelArtEnv, ctx: CanvasRenderingContext2D, draw: BeamCellsDraw): void {
  const { cells, emitterCells, litReceivers: lit, entities, terrain, originX, originY, region, unit, round } = draw;
  if (cells.length === 0 && lit.length === 0) return;
  const pal = env.pal();
  const glow = env.glow() ? env.settings().glowBlurPx : null;
  const cellAt = (cx: number, cy: number): { px: number; py: number } => ({
    px: originX + Math.floor((cx - region.x0) * unit),
    py: originY + Math.floor((cy - region.y0) * unit)
  });

  if (cells.length > 0) {
    const byCell = new Map<number, BeamCell>();
    const width = terrain[0]?.length ?? 0;
    // The corners of a mirror follow the emitter beams only: a turret beam never feeds a mirror, and
    // its cells are drawn as plain lines.
    for (const cell of emitterCells) byCell.set(cell.y * width + cell.x, cell);
    const mirrors = new Map<number, MirrorAxis>();
    const mirrorFronts = new Map<number, MirrorCorner>();
    for (const ent of entities) {
      const def = ent.kind === 'block' ? ConfigRegistry.getEntityDef(ent.type) : undefined;
      if (!def?.mirrorAxis) continue;
      mirrors.set(ent.y * width + ent.x, def.mirrorAxis);
      if (def.mirrorFrontCorner) mirrorFronts.set(ent.y * width + ent.x, def.mirrorFrontCorner);
    }
    const board: BeamBoard = {
      beamAt: (bx, by) => byCell.get(by * width + bx),
      mirrorAt: (bx, by) => mirrors.get(by * width + bx),
      mirrorFrontAt: (bx, by) => mirrorFronts.get(by * width + bx),
      emitterAt: (bx, by) => ConfigRegistry.getTile(terrain[by]?.[bx] ?? '').laserEmitter
    };
    const paintLayer = (thickness: number, color: string, blur: number): void => {
      ctx.save();
      ctx.fillStyle = color;
      if (blur > 0) {
        ctx.shadowColor = color;
        ctx.shadowBlur = blur;
      }
      for (const cell of cells) {
        const { px, py } = cellAt(cell.x, cell.y);
        for (const r of armRects(beamArms(cell, board), thickness)) {
          ctx.fillRect(
            px + Math.round(r.x * unit),
            py + Math.round(r.y * unit),
            Math.max(1, Math.round(r.w * unit)),
            Math.max(1, Math.round(r.h * unit))
          );
        }
      }
      ctx.restore();
    };
    paintLayer(BEAM_HALO_TILE, pal.laserBeam, glow ? glow.medium : 0);
    paintLayer(BEAM_CORE_TILE, pal.laserBeamCore, 0);
  }

  for (const receiver of lit) {
    const { px, py } = cellAt(receiver.x, receiver.y);
    const centreX = px + unit / 2;
    const centreY = py + unit / 2;
    ctx.save();
    ctx.fillStyle = pal.laserBeam;
    if (glow) {
      ctx.shadowColor = pal.laserBeam;
      ctx.shadowBlur = glow.medium;
    }
    const halo = unit * LASER_LIT_LENS.halo;
    const core = unit * LASER_LIT_LENS.core;
    if (round) {
      ctx.beginPath();
      ctx.arc(centreX, centreY, halo, 0, FULL_TURN);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = pal.laserBeamCore;
      ctx.beginPath();
      ctx.arc(centreX, centreY, core, 0, FULL_TURN);
      ctx.fill();
    } else {
      ctx.fillRect(Math.round(centreX - halo), Math.round(centreY - halo), Math.round(halo * 2), Math.round(halo * 2));
      ctx.shadowBlur = 0;
      ctx.fillStyle = pal.laserBeamCore;
      ctx.fillRect(Math.round(centreX - core), Math.round(centreY - core), Math.round(core * 2), Math.round(core * 2));
    }
    ctx.restore();
  }
}

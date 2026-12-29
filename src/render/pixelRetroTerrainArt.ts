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
import { THIN_ICE_TILE_ID } from '../core/coreConstants';
import { paintColorGlyph } from './colorGlyph';
import { paintIceBend } from './iceBend';
import { BLOCK_TARGET_COLOR_KEY, DEFAULT_COLOR_KEY, teleporterGlyphKey } from './paletteKeys';
import { FULL_TURN, type TerrainArtEnv, type TilePass } from './pixelArtEnv';
import { THIN_BAR_MIN_PX_FLAT, paintSignalDevice, paintFlatPanelBars, paintHiddenWallMarker, paintRelayTile, paintSwivelPivot, paintTransmogrifier, paintTurnPlate, paintWiredTile } from './pixelDeviceArt';
import { paintPocketPad, buttonColor, teleportRingColor, drawKeyGlyph, drawForbiddenItem, drawFlameJetNozzle, drawTurtle, drawButtonGlyph, drawHintGlyph } from './pixelItemArt';
import { paintLaserTile } from './pixelLaserArt';
import { APPEARING_WALL_TILE, BLOCK_TARGET_MARK, FLOOR_DETAIL_KINDS, FLOOR_DETAIL_KIND_SHIFT, FLOOR_VENT_SLATS, SIDE_SHADOW_RATIO, TELEPORT_GLYPH_RADIUS_TILE, traceForceCyclePinwheel } from './pixelModernTerrainArt';
import { paintFloe } from './thinIceArt';
import { NEIGHBOUR, TileNeighbours } from './tileNeighbours';
import { NATIVE_SLIME_ART_ID } from '../config/constants';
import { acidMirror, paintAcidCraters } from './acidArt';

/** Tiles the legacy flat retro drawer animates (HD Neon editor, icons and no-theme fallback). */
export const RETRO_ANIMATED_TILES: ReadonlySet<string> = new Set([
  'water',
  'fire',
  'flame_jet_on',
  'flame_jet_wired_on',
  'exit',
  'teleport',
  'teleport_red',
  'teleport_blue',
  'teleport_yellow',
  'teleport_green'
]);
/** Retro tiles flip animation phase every N engine ticks, over a cycle of N phases. */
export const RETRO_PHASE_TICKS = 8;
export const RETRO_PHASE_COUNT = 4;
/** Retro shadows are dithered with square dots of one sixteenth of a tile. */
const RETRO_DITHER_DIVISOR = 16;
/** Retro wall front faces show a mortar joint every this fraction of a tile. */
const RETRO_BRICK_SPAN_TILE = 0.5;
/** Retro ice keeps a one-dot floor gutter around the cell; bends keep the same so the seam is even. */
const RETRO_ICE_INSET_PX = 1;

/**
 * The flat vector tiles the 16-Bit Retro style used before it moved to sprites. HD Neon still
 * draws them for the editor grid, the HUD and palette icons and a game without a theme, and
 * 16-Bit Retro falls back to them when the config carries no retro palettes.
 */
export function drawLegacyTile(
  env: TerrainArtEnv,
  ctx: CanvasRenderingContext2D,
  tileId: string,
  x: number,
  y: number,
  size: number,
  isEditor: boolean,
  isClosedTrap: boolean,
  pass: TilePass,
  neighbours: Readonly<TileNeighbours>
): void {
  if (pass === 'animated') {
    if (RETRO_ANIMATED_TILES.has(tileId)) drawRetroAnimatedOverlay(env, ctx, tileId, x, y, size);
    return;
  }

  const pal = env.pal();

  ctx.fillStyle = pal.floorBase;
  ctx.fillRect(x, y, size, size);
  ctx.strokeStyle = pal.floorBorder;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);

  ctx.fillStyle = pal.floorHighlight;
  ctx.fillRect(x + 1, y + 1, size - 2, 2);
  ctx.fillRect(x + 1, y + 1, 2, size - 2);

  switch (tileId) {
    case 'floor':
      drawRetroFloorDetail(env, ctx, x, y, size, neighbours.hash);
      break;

    case 'invisible_wall':
    case 'appearing_wall':
      // Same details as plain floor, so a hidden wall gives nothing away.
      drawRetroFloorDetail(env, ctx, x, y, size, neighbours.hash);
      if (isEditor || env.revealsHiddenWalls()) {
        paintHiddenWallMarker(ctx, tileId === APPEARING_WALL_TILE ? pal.yellow : pal.wallBase, x, y, size);
      }
      break;

    default: {
      // Any thin panel combination: one bar per blocked edge, read from tiles.json.
      const tile = ConfigRegistry.getTile(tileId);
      paintFlatPanelBars(env, ctx, tile.blockedEdges || [], x, y, size);
      if (tile.swivelTurns) {
        paintSwivelPivot(ctx, tile.blockedEdges || [], x, y, size, THIN_BAR_MIN_PX_FLAT, env.pal().yellow);
      }
      break;
    }

    case 'wall':
      drawRetroWall(env, ctx, x, y, size, neighbours.wallMask);
      break;

    case 'recessed_wall': {
      ctx.fillStyle = pal.recessedWall;
      ctx.fillRect(x + 4, y + 4, size - 8, size - 8);
      ctx.strokeStyle = pal.wallShadow;
      ctx.strokeRect(x + 4, y + 4, size - 8, size - 8);
      break;
    }

    case 'blue_wall_real':
    case 'blue_wall_fake': {
      ctx.fillStyle = pal.blueWallBorder;
      ctx.fillRect(x, y, size, size);
      ctx.fillStyle = pal.blueWall;
      ctx.fillRect(x + 2, y + 2, size - 4, size - 4);
      ctx.fillStyle = pal.blueWallBorder;
      ctx.fillRect(x + 2, y + Math.floor(size / 2), size - 4, 2);
      ctx.fillRect(x + Math.floor(size / 2), y + 2, 2, Math.floor(size / 2));
      if (isEditor && tileId === 'blue_wall_fake') {
        ctx.fillStyle = pal.yellow;
        ctx.fillRect(x + size * 0.4, y + size * 0.4, size * 0.2, size * 0.2);
      }
      break;
    }

    case 'dirt': {
      ctx.fillStyle = pal.dirtBase;
      ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
      ctx.fillStyle = pal.dirtSpeck;
      const step = Math.max(3, Math.floor(size / 6));
      for (let dy = 3; dy < size - 3; dy += step) {
        for (let dx = 3; dx < size - 3; dx += step) {
          if ((dx + dy) % 2 === 0) {
            ctx.fillRect(x + dx, y + dy, 2, 2);
          }
        }
      }
      break;
    }

    case 'gravel': {
      ctx.fillStyle = pal.gravelBase;
      ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
      ctx.fillStyle = pal.gravelSpeck;
      const step = Math.max(4, Math.floor(size / 5));
      for (let dy = 3; dy < size - 4; dy += step) {
        for (let dx = 3; dx < size - 4; dx += step) {
          ctx.fillRect(x + dx, y + dy, 3, 2);
        }
      }
      break;
    }

    case 'water': {
      ctx.fillStyle = pal.waterDeep;
      ctx.fillRect(x, y, size, size);
      break;
    }

    case 'fire':
    case 'flame_jet_on': {
      ctx.fillStyle = pal.fireBase;
      ctx.fillRect(x, y, size, size);
      if (tileId === 'flame_jet_on') drawFlameJetNozzle(env, ctx, x, y, size, false);
      break;
    }

    case 'slime': {
      ctx.fillStyle = pal.slimeBase;
      ctx.fillRect(x, y, size, size);
      ctx.fillStyle = pal.slimeBlob;
      ctx.beginPath();
      ctx.arc(x + size * 0.35, y + size * 0.38, size * 0.14, 0, FULL_TURN);
      ctx.arc(x + size * 0.68, y + size * 0.62, size * 0.12, 0, FULL_TURN);
      ctx.fill();
      break;
    }

    case NATIVE_SLIME_ART_ID: {
      ctx.fillStyle = pal.acidBase;
      ctx.fillRect(x, y, size, size);
      paintAcidCraters(ctx, x, y, size, { rim: pal.acidRim, shade: pal.acidShade, hollow: pal.acidHollow }, acidMirror(neighbours.hash));
      break;
    }

    case 'flame_jet_off': {
      drawRetroFloorDetail(env, ctx, x, y, size, neighbours.hash);
      drawFlameJetNozzle(env, ctx, x, y, size, false);
      break;
    }

    case 'turtle': {
      ctx.fillStyle = pal.waterDeep;
      ctx.fillRect(x, y, size, size);
      drawTurtle(env, ctx, x, y, size, false);
      break;
    }

    case THIN_ICE_TILE_ID: {
      ctx.fillStyle = pal.waterDeep;
      ctx.fillRect(x, y, size, size);
      paintFloe(ctx, x, y, size, neighbours.hash, () => {
        ctx.fillStyle = pal.iceBase;
        ctx.fillRect(x, y, size, size);
      }, pal.glyphInk);
      break;
    }

    case 'ice':
    case 'ice_nw':
    case 'ice_ne':
    case 'ice_sw':
    case 'ice_se': {
      const bend = env.iceBend(tileId);
      if (bend) {
        paintIceBend(ctx, bend, x, y, size, RETRO_ICE_INSET_PX, {
          wall: pal.iceCornerWall,
          fill: pal.iceBase,
          band: pal.iceBendBand,
          streak: pal.iceShine
        });
        break;
      }
      ctx.fillStyle = pal.iceBase;
      ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
      ctx.strokeStyle = pal.iceShine;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + size * 0.2, y + size * 0.8);
      ctx.lineTo(x + size * 0.8, y + size * 0.2);
      ctx.stroke();
      break;
    }

    case 'force_n':
    case 'force_e':
    case 'force_s':
    case 'force_w':
    case 'force_random':
    case 'force_cycle': {
      ctx.fillStyle = pal.forceBase;
      ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
      ctx.fillStyle = pal.forceArrow;
      const cx = x + size / 2;
      const cy = y + size / 2;
      const r = size * 0.28;
      if (tileId === 'force_cycle') {
        ctx.beginPath();
        traceForceCyclePinwheel(ctx, cx, cy, size, 0, true);
        ctx.fill();
      } else if (tileId === 'force_random') {
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.8, 0, FULL_TURN);
        ctx.fill();
      } else {
        ctx.beginPath();
        if (tileId === 'force_n') {
          ctx.moveTo(cx, cy - r);
          ctx.lineTo(cx + r, cy + r * 0.7);
          ctx.lineTo(cx - r, cy + r * 0.7);
        } else if (tileId === 'force_s') {
          ctx.moveTo(cx, cy + r);
          ctx.lineTo(cx + r, cy - r * 0.7);
          ctx.lineTo(cx - r, cy - r * 0.7);
        } else if (tileId === 'force_e') {
          ctx.moveTo(cx + r, cy);
          ctx.lineTo(cx - r * 0.7, cy - r);
          ctx.lineTo(cx - r * 0.7, cy + r);
        } else if (tileId === 'force_w') {
          ctx.moveTo(cx - r, cy);
          ctx.lineTo(cx + r * 0.7, cy - r);
          ctx.lineTo(cx + r * 0.7, cy + r);
        }
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case 'socket': {
      ctx.fillStyle = pal.socketOuter;
      ctx.fillRect(x + 2, y + 2, size - 4, size - 4);
      ctx.fillStyle = pal.socketInner;
      ctx.fillRect(x + size * 0.25, y + size * 0.25, size * 0.5, size * 0.5);
      ctx.fillStyle = pal.socketOuter;
      ctx.fillRect(x + size * 0.35, y + size * 0.35, size * 0.3, size * 0.3);
      break;
    }

    case 'exit':
      // Fully animated, drawn by drawRetroAnimatedOverlay.
      break;

    case 'hint': {
      ctx.fillStyle = pal.hintSign;
      ctx.fillRect(x + size * 0.2, y + size * 0.15, size * 0.6, size * 0.7);
      drawHintGlyph(ctx, x, y, size, 0.55, env.settings().hintFontRetro, pal.hintGlyph);
      break;
    }

    case 'thief': {
      ctx.fillStyle = pal.thiefCloak;
      ctx.fillRect(x + size * 0.2, y + size * 0.18, size * 0.6, size * 0.68);
      ctx.fillStyle = pal.thiefMask;
      ctx.fillRect(x + size * 0.28, y + size * 0.32, size * 0.44, size * 0.14);
      break;
    }

    case 'thief_keys': {
      ctx.fillStyle = pal.thiefKeysCloak;
      ctx.fillRect(x + size * 0.2, y + size * 0.18, size * 0.6, size * 0.68);
      ctx.fillStyle = pal.thiefMask;
      ctx.fillRect(x + size * 0.28, y + size * 0.32, size * 0.44, size * 0.14);
      drawKeyGlyph(ctx, x, y, size, pal.yellow);
      break;
    }

    case 'forbid_key_red':
    case 'forbid_key_blue':
    case 'forbid_key_yellow':
    case 'forbid_key_green':
    case 'forbid_boots_ice':
    case 'forbid_boots_water':
    case 'forbid_boots_fire':
    case 'forbid_boots_force': {
      drawForbiddenItem(env, ctx, tileId, x, y, size, false);
      break;
    }

    case 'door_red':
    case 'door_blue':
    case 'door_yellow':
    case 'door_green': {
      const def = ConfigRegistry.getTile(tileId);
      const cKey = def.colorKey || DEFAULT_COLOR_KEY;
      const color = pal[cKey] || pal[DEFAULT_COLOR_KEY];
      ctx.fillStyle = pal.wallShadow;
      ctx.fillRect(x, y, size, size);
      ctx.fillStyle = color;
      ctx.fillRect(x + 3, y + 3, size - 6, size - 6);
      paintColorGlyph(ctx, cKey, x + size / 2, y + size * 0.44, size * 0.16, pal.wallShadow);
      ctx.fillStyle = pal.wallShadow;
      ctx.fillRect(x + size * 0.45, y + size * 0.56, size * 0.1, size * 0.18);
      break;
    }

    case 'button_green':
    case 'button_blue':
    case 'button_brown':
    case 'button_red':
    case 'button_gray':
    case 'button_orange': {
      ctx.fillStyle = pal.wallShadow;
      ctx.beginPath();
      ctx.arc(x + size / 2, y + size / 2, size * 0.3, 0, FULL_TURN);
      ctx.fill();
      ctx.fillStyle = buttonColor(env, tileId);
      ctx.beginPath();
      ctx.arc(x + size / 2, y + size / 2, size * 0.22, 0, FULL_TURN);
      ctx.fill();
      drawButtonGlyph(env, ctx, tileId, x, y, size);
      break;
    }

    case 'block_target': {
      const ink = pal[BLOCK_TARGET_COLOR_KEY];
      const ring = size * BLOCK_TARGET_MARK.ringInset;
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(1, size * BLOCK_TARGET_MARK.ringWidth);
      ctx.strokeRect(x + ring, y + ring, size - ring * 2, size - ring * 2);
      ctx.fillStyle = ink;
      ctx.fillRect(
        x + size / 2 - size * BLOCK_TARGET_MARK.dotRadius,
        y + size / 2 - size * BLOCK_TARGET_MARK.dotRadius,
        size * BLOCK_TARGET_MARK.dotRadius * 2,
        size * BLOCK_TARGET_MARK.dotRadius * 2
      );
      break;
    }

    case 'toggle_wall_closed': {
      ctx.fillStyle = pal.wallShadow;
      ctx.fillRect(x + 2, y + 2, size - 4, size - 4);
      ctx.strokeStyle = pal.green;
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 4, y + 4, size - 8, size - 8);
      break;
    }

    case 'toggle_wall_open': {
      ctx.strokeStyle = pal.green;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(x + 4, y + 4, size - 8, size - 8);
      ctx.setLineDash([]);
      break;
    }

    case 'teleport':
    case 'teleport_red':
    case 'teleport_blue':
    case 'teleport_yellow':
    case 'teleport_green': {
      ctx.strokeStyle = teleportRingColor(env, tileId, pal.teleportRing);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x + size / 2, y + size / 2, size * 0.34, 0, FULL_TURN);
      ctx.stroke();
      const glyphKey = teleporterGlyphKey(ConfigRegistry.getTile(tileId));
      if (glyphKey) {
        paintColorGlyph(
          ctx,
          glyphKey,
          x + size / 2,
          y + size / 2,
          size * TELEPORT_GLYPH_RADIUS_TILE,
          teleportRingColor(env, tileId, pal.teleportRing)
        );
      }
      break;
    }

    case 'pocket_gate_pad':
      paintPocketPad(ctx, x, y, size, pal.teleportRing, pal.teleportCore, 0);
      break;

    case 'relay_pad_lit':
    case 'relay_pad_dark':
      paintRelayTile(env, ctx, tileId === 'relay_pad_lit', x, y, size, false);
      break;

    case 'trap': {
      ctx.fillStyle = pal.trapBorder;
      ctx.fillRect(x + 4, y + 4, size - 8, size - 8);
      ctx.fillStyle = isClosedTrap ? pal.trapInner : pal.floorBase;
      ctx.fillRect(x + 8, y + 8, size - 16, size - 16);
      if (isClosedTrap) {
        ctx.fillStyle = pal.trapTeeth;
        for (let i = 0; i < 3; i++) {
          const tx = x + 9 + i * Math.floor((size - 18) / 3);
          ctx.fillRect(tx, y + size * 0.45, 3, 5);
        }
      }
      break;
    }

    case 'laser_emitter_n':
    case 'laser_emitter_e':
    case 'laser_emitter_s':
    case 'laser_emitter_w':
    case 'laser_receiver_red':
    case 'laser_receiver_blue':
    case 'laser_gate_red_closed':
    case 'laser_gate_red_open':
    case 'laser_gate_blue_closed':
    case 'laser_gate_blue_open':
      paintLaserTile(env, ctx, tileId, x, y, size, false);
      break;

    case 'signal_plate':
    case 'signal_button':
    case 'signal_gate_and':
    case 'signal_gate_or':
    case 'signal_gate_not':
    case 'signal_gate_xor':
    case 'signal_latch_off':
    case 'signal_latch_on':
    case 'signal_gate_nand':
    case 'signal_gate_dlatch':
    case 'signal_wire_floor':
    case 'signal_counter_0':
    case 'signal_counter_1':
    case 'signal_counter_2':
    case 'signal_counter_3':
    case 'signal_counter_4':
    case 'signal_counter_5':
    case 'signal_counter_6':
    case 'signal_counter_7':
    case 'signal_counter_8':
    case 'signal_counter_9':
      paintSignalDevice(env, ctx, tileId, x, y, size, neighbours, false);
      break;

    case 'purple_wall':
    case 'purple_floor':
    case 'toggle_switch_off':
    case 'toggle_switch_on':
    case 'black_button':
    case 'button_gray_area':
      paintWiredTile(env, ctx, tileId, x, y, size, false);
      break;

    case 'transmogrifier':
      paintTransmogrifier(env, ctx, x, y, size, false);
      break;

    case 'turn_plate_cw':
      paintTurnPlate(env, ctx, x, y, size, false, true);
      break;

    case 'turn_plate_ccw':
      paintTurnPlate(env, ctx, x, y, size, false, false);
      break;

    case 'clone_machine': {
      ctx.fillStyle = pal.clonerBorder;
      ctx.fillRect(x + 2, y + 2, size - 4, size - 4);
      ctx.fillStyle = pal.clonerInner;
      ctx.fillRect(x + 6, y + 6, size - 12, size - 12);
      ctx.fillStyle = pal.yellow;
      ctx.fillRect(x + size * 0.4, y + size * 0.4, size * 0.2, size * 0.2);
      break;
    }
  }

  if (!env.shadowCasters().has(tileId)) {
    drawRetroFloorShadow(env, ctx, x, y, size, neighbours.shadowMask);
  }

  if (pass === 'all' && RETRO_ANIMATED_TILES.has(tileId)) {
    drawRetroAnimatedOverlay(env, ctx, tileId, x, y, size);
  }
}

/** Retro counterpart of drawModernWall, with flat colours and a brick front face. */
function drawRetroWall(env: TerrainArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number, mask: number): void {
  const pal = env.pal();
  const settings = env.settings();
  const openS = !(mask & NEIGHBOUR.S);
  const front = openS ? Math.round(size * settings.wallFrontDepthTile) : 0;
  const topHeight = size - front;
  const band = Math.max(1, Math.round(size * settings.wallRimWidthTile));
  const dot = retroDot(size);

  ctx.fillStyle = pal.wallTop;
  ctx.fillRect(x, y, size, topHeight);
  const inN = mask & NEIGHBOUR.N ? 0 : band;
  const inE = mask & NEIGHBOUR.E ? 0 : band;
  const inW = mask & NEIGHBOUR.W ? 0 : band;
  ctx.fillStyle = pal.wallBase;
  ctx.fillRect(x + inW, y + inN, size - inW - inE, topHeight - inN);

  // Two brick courses per cell, joints offset by half a brick, so the bond runs across cells.
  const course = Math.max(dot, Math.round(size * RETRO_BRICK_SPAN_TILE));
  const half = Math.floor(course / 2);
  ctx.fillStyle = pal.wallShadow;
  for (let row = 0; row * course < topHeight; row++) {
    const top = row * course;
    if (top > 0) ctx.fillRect(x + inW, y + top, size - inW - inE, dot);
    const joint = row % 2 === 0 ? half : 0;
    const bottom = Math.min(topHeight, top + course);
    for (let jx = joint; jx < size; jx += course) {
      if (jx >= inW && jx < size - inE) ctx.fillRect(x + jx, y + Math.max(top, inN), dot, bottom - Math.max(top, inN));
    }
  }

  if (front > 0) {
    ctx.fillStyle = pal.wallShadow;
    ctx.fillRect(x, y + topHeight, size, front);
    ctx.fillStyle = pal.wallBase;
    const joint = Math.max(1, Math.round(size * RETRO_BRICK_SPAN_TILE));
    for (let bx = Math.floor(joint / 2); bx < size; bx += joint) {
      ctx.fillRect(x + bx, y + topHeight + dot, dot, front - dot * 2);
    }
  }

  ctx.fillStyle = pal.floorHighlight;
  if (!(mask & NEIGHBOUR.N)) ctx.fillRect(x, y, size, dot);
  if (!(mask & NEIGHBOUR.W)) ctx.fillRect(x, y, dot, topHeight);
}

/** Size of one retro "pixel" at this tile size. */
function retroDot(size: number): number {
  return Math.max(1, Math.round(size / RETRO_DITHER_DIVISOR));
}

/** Dithered shadow thrown by casters north and west of a cell. */
function drawRetroFloorShadow(env: TerrainArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number, mask: number): void {
  if (!(mask & (NEIGHBOUR.N | NEIGHBOUR.W | NEIGHBOUR.NW))) return;
  const pal = env.pal();
  const dot = retroDot(size);
  const depth = Math.round(size * env.settings().floorShadowDepthTile);
  const side = Math.round(depth * SIDE_SHADOW_RATIO);
  const pattern = getDitherPattern(env, ctx, dot, pal.floorBorder);
  if (!pattern) return;
  ctx.fillStyle = pattern;
  const northRows = mask & NEIGHBOUR.N ? depth : 0;
  if (northRows > 0) ctx.fillRect(x, y, size, northRows);
  if (mask & NEIGHBOUR.W) {
    ctx.fillRect(x, y + northRows, side, size - northRows);
  } else if (mask & NEIGHBOUR.NW && northRows === 0) {
    ctx.fillRect(x, y, side, depth);
  }
}

/** Checkerboard of `dot`-sized squares, anchored on the canvas origin, cached per size and colour. */
function getDitherPattern(env: TerrainArtEnv, ctx: CanvasRenderingContext2D, dot: number, color: string): CanvasPattern | null {
  const key = `${dot}|${color}`;
  const cached = env.ditherPatterns.get(key);
  if (cached) return cached;
  if (typeof document === 'undefined') return null;
  const tile = document.createElement('canvas');
  tile.width = dot * 2;
  tile.height = dot * 2;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;
  tctx.fillStyle = color;
  tctx.fillRect(0, 0, dot, dot);
  tctx.fillRect(dot, dot, dot, dot);
  const pattern = ctx.createPattern(tile, 'repeat');
  if (pattern) env.ditherPatterns.set(key, pattern);
  return pattern;
}

/** Sparse dark specks on some retro floor cells. */
function drawRetroFloorDetail(env: TerrainArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number, hash: number): void {
  if (hash % env.settings().floorDetailEvery !== 0) return;
  const pal = env.pal();
  const dot = retroDot(size);
  ctx.fillStyle = pal.floorBorder;
  const kind = (hash >>> FLOOR_DETAIL_KIND_SHIFT) % FLOOR_DETAIL_KINDS;
  const cx = x + Math.floor(size / 2);
  const cy = y + Math.floor(size / 2);
  if (kind === 0) {
    ctx.fillRect(x + dot * 2, cy, size - dot * 4, dot);
  } else if (kind === 1) {
    for (let i = 0; i < FLOOR_VENT_SLATS; i++) {
      ctx.fillRect(cx - dot * 3, cy - dot * 3 + i * dot * 2, dot * 6, dot);
    }
  } else {
    ctx.fillRect(cx - dot * 2, cy + dot, dot, dot);
    ctx.fillRect(cx + dot, cy - dot, dot, dot);
    ctx.fillRect(cx + dot * 3, cy + dot * 2, dot, dot);
  }
}

/** Retro parts that change with the engine tick phase. */
function drawRetroAnimatedOverlay(
  env: TerrainArtEnv,
  ctx: CanvasRenderingContext2D,
  tileId: string,
  x: number,
  y: number,
  size: number
): void {
  const pal = env.pal();
  const phase = Math.floor(env.animFrame() / RETRO_PHASE_TICKS) % RETRO_PHASE_COUNT;

  switch (tileId) {
    case 'water': {
      ctx.fillStyle = pal.waterWave;
      const waveOffset = (phase * 3) % 8;
      for (let row = 0; row < 3; row++) {
        const wy = y + Math.floor(size * (0.22 + row * 0.28));
        ctx.fillRect(x + 4 + waveOffset, wy, Math.floor(size * 0.35), 2);
        ctx.fillRect(x + Math.floor(size * 0.55) - waveOffset, wy + 2, Math.floor(size * 0.3), 2);
      }
      break;
    }

    case 'fire':
    case 'flame_jet_on': {
      ctx.fillStyle = pal.fireMid;
      const flicker = (phase % 2) * 2;
      ctx.beginPath();
      ctx.moveTo(x + size * 0.15, y + size * 0.88);
      ctx.lineTo(x + size * 0.32, y + size * 0.25 + flicker);
      ctx.lineTo(x + size * 0.5, y + size * 0.65);
      ctx.lineTo(x + size * 0.68, y + size * 0.18 - flicker);
      ctx.lineTo(x + size * 0.85, y + size * 0.88);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = pal.fireTip;
      ctx.fillRect(x + size * 0.3, y + size * 0.45 + flicker, size * 0.14, size * 0.3);
      ctx.fillRect(x + size * 0.58, y + size * 0.38 - flicker, size * 0.14, size * 0.35);
      break;
    }

    case 'exit': {
      const pulse = phase % 2 === 0 ? pal.exitBase : pal.exitPulse;
      ctx.fillStyle = pulse;
      ctx.fillRect(x + 2, y + 2, size - 4, size - 4);
      ctx.fillStyle = pal.exitCore;
      ctx.fillRect(x + size * 0.22, y + size * 0.22, size * 0.56, size * 0.56);
      ctx.fillStyle = pulse;
      ctx.fillRect(x + size * 0.36, y + size * 0.36, size * 0.28, size * 0.28);
      break;
    }

    case 'teleport':
    case 'teleport_red':
    case 'teleport_blue':
    case 'teleport_yellow':
    case 'teleport_green': {
      ctx.fillStyle = pal.teleportCore;
      ctx.beginPath();
      ctx.arc(x + size / 2, y + size / 2, size * (0.14 + (phase % 2) * 0.04), 0, FULL_TURN);
      ctx.fill();
      break;
    }
  }
}

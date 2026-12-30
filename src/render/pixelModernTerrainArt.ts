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
import { ThemePalette } from '../core/types';
import { paintColorGlyph } from './colorGlyph';
import { ICE_BEND_BAND_WIDTH_TILE, ICE_BEND_RADIUS_TILE, IceBendGeometry, paintIceBend, QUARTER_TURN } from './iceBend';
import { BLOCK_TARGET_COLOR_KEY, DEFAULT_COLOR_KEY, teleporterGlyphKey } from './paletteKeys';
import { FULL_TURN, roundRectPath, type TerrainArtEnv, type TilePass } from './pixelArtEnv';
import { THIN_BAR_MIN_PX_NEON, paintSignalDevice, paintHiddenWallMarker, paintNeonPanelBars, paintRelayTile, paintSwivelPivot, paintTransmogrifier, paintTurnPlate, paintWiredTile } from './pixelDeviceArt';
import { paintPocketPad, buttonColor, teleportRingColor, drawKeyGlyph, drawForbiddenItem, drawFlameJetNozzle, drawTurtle, drawButtonGlyph, drawHintGlyph } from './pixelItemArt';
import { paintLaserTile } from './pixelLaserArt';
import { bandStops, GradientStop } from './styles/gradientBands';
import { paintFloe } from './thinIceArt';
import { hasAll, NEIGHBOUR, TileNeighbours } from './tileNeighbours';
import { NATIVE_SLIME_ART_ID } from '../config/constants';
import { acidMirror, paintAcidCraters } from './acidArt';

/** A gradient needs at least this many bands to be cut; offset of the stop that closes a gradient. */
const MIN_GRADIENT_BANDS = 2;
const GRADIENT_END_OFFSET = 1;
/** Parts of the shadow a floor cell receives from casters north, west or only north-west of it. */
type ShadowPart = 'north' | 'west' | 'corner';
export const MODERN_ANIMATED_TILES: ReadonlySet<string> = new Set([
  'water',
  'fire',
  'force_n',
  'force_e',
  'force_s',
  'force_w',
  'force_random',
  'force_cycle',
  'flame_jet_on',
  'flame_jet_wired_on',
  'exit',
  'teleport',
  'teleport_red',
  'teleport_blue',
  'teleport_yellow',
  'teleport_green',
  'ice',
  'ice_nw',
  'ice_ne',
  'ice_sw',
  'ice_se'
]);
/** Tiles that look like floor until the player holds boots that reveal them. */
export const HIDDEN_WALL_TILES: ReadonlySet<string> = new Set(['invisible_wall', 'appearing_wall']);
export const APPEARING_WALL_TILE = 'appearing_wall';
/** Line width of the marker in the themed (modern) drawing, which glows and needs a heavier line. */
export const HIDDEN_WALL_LINE_PX_MODERN = 1.5;
/** Modern tile animation speed, in radians per reference frame. */
const MODERN_ANIM_SPEED = 0.08;
const FLOOR_RIVET_SIZE_TILE = 0.04;
const FLOOR_RIVET_INSET_TILE = 0.06;
/** Floor details picked by cell hash: a panel seam, a vent grille or a scuff. */
export const FLOOR_DETAIL_KINDS = 3;
/** Bits of the cell hash skipped before picking the detail kind, so it does not follow the density test. */
export const FLOOR_DETAIL_KIND_SHIFT = 8;
export const FLOOR_VENT_SLATS = 3;
const FLOOR_VENT_WIDTH_TILE = 0.36;
const FLOOR_VENT_PITCH_TILE = 0.1;
const FLOOR_DETAIL_LINE_TILE = 0.025;
/** The shadow thrown sideways by a west caster is shallower than the one thrown by a north caster. */
export const SIDE_SHADOW_RATIO = 0.6;
const WALL_RIM_ALPHA = 0.55;
/** Wall cells whose hash is a multiple of this show an engraved panel in their interior. */
const WALL_PANEL_EVERY = 3;
/**
 * Block target mark, in tile units: four corner brackets around a hollow centre. Their inset from the cell edge,
 * the length of each arm, their width, and how much wider the dark casing under them is.
 */
export const BLOCK_TARGET_MARK = { inset: 0.17, arm: 0.22, width: 0.1, casingExtra: 0.08 };

/** Strokes the block target brackets in the cell at (x, y): the casing first, then the colour over it. */
export function strokeBlockTargetBrackets(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  ink: string,
  casing: string
): void {
  const near = size * BLOCK_TARGET_MARK.inset;
  const far = size - near;
  const arm = size * BLOCK_TARGET_MARK.arm;
  const width = Math.max(1, size * BLOCK_TARGET_MARK.width);
  ctx.beginPath();
  for (const [cx, cy, dx, dy] of [[near, near, 1, 1], [far, near, -1, 1], [near, far, 1, -1], [far, far, -1, -1]]) {
    ctx.moveTo(x + cx + dx * arm, y + cy);
    ctx.lineTo(x + cx, y + cy);
    ctx.lineTo(x + cx, y + cy + dy * arm);
  }
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';
  ctx.strokeStyle = casing;
  ctx.lineWidth = width + size * BLOCK_TARGET_MARK.casingExtra;
  ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineWidth = width;
  ctx.stroke();
}
/**
 * Colour toggle walls, in tile units. Closed: a full plate, its ring and upright bars. Open: a post at
 * each side edge and the retracted bars as stubs at the top, the middle left to the floor.
 */
const TOGGLE_WALL_MARK = {
  plateInset: 0.04,
  ringInset: 0.1,
  ringWidth: 0.07,
  corner: 0.12,
  barCentres: [0.3, 0.5, 0.7],
  barWidth: 0.11,
  barInset: 0.18,
  postWidth: 0.14,
  stubLength: 0.18,
  glintWidth: 0.04
} as const;
/** Wall that rises once left, in tile units: a flat plate with a border and one inward triangle per side. */
const RECESSED_WALL_MARK = { inset: 0.08, corner: 0.06, borderWidth: 0.06, base: 0.16, halfWidth: 0.16, depth: 0.18 } as const;
/** Force floor arrows scroll over this span (tile fraction) at this speed (tile fraction per frame). */
const FORCE_SCROLL_SPAN_TILE = 0.15;
const FORCE_SCROLL_SPEED_TILE = 0.015;
/** Turning force floor: radians the pinwheel of arrows turns per render tick. */
const FORCE_CYCLE_SPIN_PER_TICK = 0.03;
/** Turning force floor: ring radius and arrow reach of the pinwheel, as fractions of the tile size. */
const FORCE_CYCLE_RING_RATIO = 0.2;
const FORCE_CYCLE_ARM_RATIO = 0.17;
/** Turning force floor: how far the arrow base sits behind the tip along the ring, and how wide it spreads, in arm lengths. */
const FORCE_CYCLE_BASE_BACK = 0.6;
const FORCE_CYCLE_BASE_SPREAD = 0.9;
/** Turning force floor: number of arrows on the ring, one per direction of the cycle. */
const FORCE_CYCLE_ARROWS = 4;
const EXIT_PULSE_BASE = 0.34;
const EXIT_PULSE_AMPLITUDE = 0.05;
const TELEPORT_CORE_BASE = 0.14;
const TELEPORT_CORE_AMPLITUDE = 0.03;
/** Radius of the colour-blind glyph at the centre of a colour teleporter, in tiles. */
export const TELEPORT_GLYPH_RADIUS_TILE = 0.11;
/** Low bits of the cell hash turned into an animation phase. */
const PHASE_MASK = 0xff;
const WATER_SPARKLE_SPEED = 0.6;
const WATER_SPARKLE_RADIUS_TILE = 0.035;
const FIRE_EMBERS = 3;
const FIRE_EMBER_SPEED = 0.9;
const FIRE_EMBER_SIZE_TILE = 0.04;
/** Ice glints sweep during the first part of a slow cycle, then the ice rests. */
const ICE_GLINT_SPEED = 0.18;
const ICE_GLINT_WINDOW = 0.18;
const ICE_GLINT_WIDTH_TILE = 0.06;
/** Angular length (radians) of the glint that runs along a bend; it changes direction every cycle. */
const ICE_BEND_GLINT_SPAN = 0.5;

/**
 * Corner radii of a wall cell, in canvas order (top-left, top-right, bottom-right,
 * bottom-left): only corners where both sides face open floor are rounded.
 */
function wallCornerRadii(wallMask: number, radius: number): [number, number, number, number] {
  const openN = !(wallMask & NEIGHBOUR.N);
  const openE = !(wallMask & NEIGHBOUR.E);
  const openS = !(wallMask & NEIGHBOUR.S);
  const openW = !(wallMask & NEIGHBOUR.W);
  return [
    openN && openW ? radius : 0,
    openN && openE ? radius : 0,
    openS && openE ? radius : 0,
    openS && openW ? radius : 0
  ];
}

/** A flat floor plate, not yet a wall: a border and four triangles pointing to the middle. */
function drawModernRecessedWall(ctx: CanvasRenderingContext2D, pal: Record<string, string>, x: number, y: number, size: number): void {
  const mark = RECESSED_WALL_MARK;
  const inset = size * mark.inset;
  ctx.fillStyle = pal.modernRecessedFill;
  roundRectPath(ctx, x + inset, y + inset, size - inset * 2, size - inset * 2, size * mark.corner);
  ctx.fill();
  ctx.strokeStyle = pal.modernWallAccent;
  ctx.lineWidth = Math.max(1, size * mark.borderWidth);
  ctx.stroke();

  const centre = size / 2;
  const near = size * mark.base;
  const tip = size * (mark.base + mark.depth);
  const half = size * mark.halfWidth;
  // Triangle of the north side, as offsets from the cell corner; the other sides swap or mirror them.
  const north: readonly (readonly [number, number])[] = [[centre - half, near], [centre + half, near], [centre, tip]];
  const sides = [
    north,
    north.map(([u, v]) => [u, size - v] as const),
    north.map(([u, v]) => [v, u] as const),
    north.map(([u, v]) => [size - v, u] as const)
  ];
  ctx.fillStyle = pal.modernWallAccent;
  ctx.beginPath();
  for (const side of sides) {
    side.forEach(([u, v], index) => (index === 0 ? ctx.moveTo(x + u, y + v) : ctx.lineTo(x + u, y + v)));
    ctx.closePath();
  }
  ctx.fill();
}

/** A closed colour toggle wall: a full plate, its ring and three thick upright bars. */
function drawModernClosedToggleWall(
  ctx: CanvasRenderingContext2D,
  pal: Record<string, string>,
  x: number,
  y: number,
  size: number,
  blur: number
): void {
  const mark = TOGGLE_WALL_MARK;
  const plate = size * mark.plateInset;
  const ring = size * mark.ringInset;
  ctx.fillStyle = pal.modernToggleBase;
  roundRectPath(ctx, x + plate, y + plate, size - plate * 2, size - plate * 2, size * mark.corner);
  ctx.fill();
  ctx.save();
  ctx.strokeStyle = pal.modernToggleRing;
  ctx.fillStyle = pal.modernToggleRing;
  ctx.shadowColor = pal.modernToggleRing;
  ctx.shadowBlur = blur;
  ctx.lineWidth = Math.max(1, size * mark.ringWidth);
  roundRectPath(ctx, x + ring, y + ring, size - ring * 2, size - ring * 2, size * mark.corner);
  ctx.stroke();
  const top = size * mark.barInset;
  for (const centre of mark.barCentres) {
    ctx.fillRect(x + size * (centre - mark.barWidth / 2), y + top, size * mark.barWidth, size - top * 2);
  }
  ctx.restore();
}

/** An open colour toggle wall: the two posts and the stubs of the retracted bars. */
function drawModernOpenToggleWall(ctx: CanvasRenderingContext2D, pal: Record<string, string>, x: number, y: number, size: number): void {
  const mark = TOGGLE_WALL_MARK;
  const plate = size * mark.plateInset;
  const width = size * mark.postWidth;
  const glint = size * mark.glintWidth;
  for (const left of [x + plate, x + size - plate - width]) {
    ctx.fillStyle = pal.modernToggleBase;
    ctx.fillRect(left, y + plate, width, size - plate * 2);
    ctx.fillStyle = pal.modernToggleRing;
    ctx.fillRect(left + (width - glint) / 2, y + plate * 2, glint, size - plate * 4);
  }
  ctx.fillStyle = pal.modernToggleRing;
  for (const centre of mark.barCentres) {
    ctx.fillRect(x + size * (centre - mark.barWidth / 2), y + plate, size * mark.barWidth, size * mark.stubLength);
  }
}

/** The diagonal gradient of the modern ice over the cell. */
function modernIceFill(
  env: TerrainArtEnv,
  ctx: CanvasRenderingContext2D,
  pal: Record<string, string>,
  x: number,
  y: number,
  size: number
): CanvasGradient {
  const iGrad = gradient(env, ctx.createLinearGradient(x, y, x + size, y + size));
  iGrad.addColorStop(0, pal.modernIceTop);
  iGrad.addColorStop(0.5, pal.modernIceMid);
  iGrad.addColorStop(1, pal.modernIceBottom);
  return iGrad;
}

/** What tells one wall mass from another: its two faces, its lit edge and whether its deep cells get a panel. */
interface WallColours {
  top: string;
  bottom: string;
  edge: string;
  panels: boolean;
}

/** The per-cell mark of a blue mass, inside the dark interior so that the cells stay countable. */
const BLUE_MARK_INSET_TILE = 0.24;
const BLUE_MARK_RADIUS_PX = 3;
const BLUE_MARK_WIDTH_PX = 1.5;
const BLUE_MARK_ALPHA = 0.55;

/**
 * Draws one cell of a wall mass seen from above and slightly south: a lit band runs
 * along every edge that faces open floor, the interior of the mass stays darker, and
 * a front face shows under the cells that have open floor south of them.
 */
function drawModernWall(
  env: TerrainArtEnv,
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  neighbours: Readonly<TileNeighbours>,
  colours: Readonly<WallColours>
): void {
  const pal = env.pal();
  const settings = env.settings();
  const mask = neighbours.wallMask;
  const openS = !(mask & NEIGHBOUR.S);
  const front = openS ? Math.round(size * settings.wallFrontDepthTile) : 0;
  const topHeight = size - front;
  const band = Math.max(1, Math.round(size * settings.wallPanelInsetTile));
  const rim = Math.max(1, Math.round(size * settings.wallRimWidthTile));
  const radii = wallCornerRadii(mask, size * settings.wallCornerRadiusTile);

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, radii);
  ctx.clip();

  // Front face, then the lit top band over the whole top face.
  if (front > 0) {
    ctx.fillStyle = colours.bottom;
    ctx.fillRect(x, y + topHeight, size, front);
    ctx.fillStyle = pal.modernWallFrontShade;
    ctx.fillRect(x, y + topHeight + rim, size, front - rim);
  }
  ctx.fillStyle = colours.top;
  ctx.fillRect(x, y, size, topHeight);

  // Dark interior: inset from open edges only, so it flows into joined neighbours.
  const inN = mask & NEIGHBOUR.N ? 0 : band;
  const inE = mask & NEIGHBOUR.E ? 0 : band;
  const inS = openS ? band : 0;
  const inW = mask & NEIGHBOUR.W ? 0 : band;
  ctx.fillStyle = colours.bottom;
  ctx.fillRect(x + inW, y + inN, size - inW - inE, topHeight - inN - inS);

  // Concave corners: both sides joined but the diagonal open, the lit band turns the corner.
  ctx.fillStyle = colours.top;
  if (hasAll(mask, NEIGHBOUR.N | NEIGHBOUR.W) && !(mask & NEIGHBOUR.NW)) ctx.fillRect(x, y, band, band);
  if (hasAll(mask, NEIGHBOUR.N | NEIGHBOUR.E) && !(mask & NEIGHBOUR.NE)) ctx.fillRect(x + size - band, y, band, band);
  if (!openS) {
    if (hasAll(mask, NEIGHBOUR.W) && !(mask & NEIGHBOUR.SW)) ctx.fillRect(x, y + size - band, band, band);
    if (hasAll(mask, NEIGHBOUR.E) && !(mask & NEIGHBOUR.SE)) ctx.fillRect(x + size - band, y + size - band, band, band);
  }

  // Sheen on the lit band, and an engraved panel on some interior cells.
  if (inN > 0) {
    ctx.fillStyle = pal.modernWallTopShine;
    ctx.fillRect(x, y, size, Math.min(topHeight, band));
  }
  if (colours.panels && mask === 0xff && neighbours.hash % WALL_PANEL_EVERY === 0) {
    ctx.strokeStyle = pal.modernFloorDetailDark;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + band + 0.5, y + band + 0.5, size - band * 2 - 1, size - band * 2 - 1);
    ctx.strokeStyle = pal.modernFloorDetail;
    ctx.strokeRect(x + band + 1.5, y + band + 1.5, size - band * 2 - 1, size - band * 2 - 1);
  }

  // Lit rim along the open edges of the top face.
  ctx.fillStyle = colours.edge;
  ctx.globalAlpha = WALL_RIM_ALPHA;
  if (!(mask & NEIGHBOUR.N)) ctx.fillRect(x, y, size, rim);
  if (!(mask & NEIGHBOUR.W)) ctx.fillRect(x, y, rim, topHeight);
  if (!(mask & NEIGHBOUR.E)) ctx.fillRect(x + size - rim, y, rim, topHeight);
  if (openS) ctx.fillRect(x, y + topHeight - rim, size, rim);
  ctx.restore();
}

/** A blue wall: a mass of its own colour, with one faint frame per cell. Real and fake share it. */
function drawModernBlueWall(
  env: TerrainArtEnv,
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  neighbours: Readonly<TileNeighbours>
): void {
  const pal = env.pal();
  drawModernWall(env, ctx, x, y, size, neighbours, {
    top: pal.modernBlueWallTop,
    bottom: pal.modernBlueWallBottom,
    edge: pal.modernBlueWallEdge,
    panels: false
  });
  const inset = size * BLUE_MARK_INSET_TILE;
  const front = neighbours.wallMask & NEIGHBOUR.S ? 0 : Math.round(size * env.settings().wallFrontDepthTile);
  ctx.save();
  ctx.globalAlpha *= BLUE_MARK_ALPHA;
  ctx.strokeStyle = pal.modernBlueWallEdge;
  ctx.lineWidth = BLUE_MARK_WIDTH_PX;
  roundRectPath(ctx, x + inset, y + inset, size - inset * 2, size - front - inset * 2, BLUE_MARK_RADIUS_PX);
  ctx.stroke();
  ctx.restore();
}

export function drawModernTile(
  env: TerrainArtEnv,
  ctx: CanvasRenderingContext2D,
  tileId: string,
  x: number,
  y: number,
  size: number,
  isClosedTrap: boolean,
  theme: ThemePalette,
  pass: TilePass,
  neighbours: Readonly<TileNeighbours>
): void {
  if (pass === 'animated') {
    if (MODERN_ANIMATED_TILES.has(tileId)) drawModernAnimatedOverlay(env, ctx, tileId, x, y, size, neighbours.hash);
    return;
  }

  const pal = env.pal();
  const glow = env.settings().glowBlurPx;

  // Modern sleek biome-themed floor with subtle gradient
  const floorGrad = gradient(env, ctx.createLinearGradient(x, y, x + size, y + size));
  floorGrad.addColorStop(0, theme.floorTop);
  floorGrad.addColorStop(1, theme.floorBottom);
  ctx.fillStyle = floorGrad;
  ctx.fillRect(x, y, size, size);

  ctx.strokeStyle = theme.floorGrid;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);

  // Subtle corner tech rivets on floor
  const rivet = Math.max(1, size * FLOOR_RIVET_SIZE_TILE);
  const inset = size * FLOOR_RIVET_INSET_TILE;
  ctx.fillStyle = pal.modernFloorRivet;
  ctx.fillRect(x + inset, y + inset, rivet, rivet);
  ctx.fillRect(x + size - inset - rivet, y + size - inset - rivet, rivet, rivet);

  switch (tileId) {
    case 'floor':
    case 'invisible_wall':
    case 'appearing_wall':
      // Hidden walls get the same details as plain floor, so they give nothing away.
      drawModernFloorDetail(env, ctx, x, y, size, neighbours.hash);
      if (env.revealsHiddenWalls() && HIDDEN_WALL_TILES.has(tileId)) {
        ctx.save();
        ctx.lineWidth = HIDDEN_WALL_LINE_PX_MODERN;
        paintHiddenWallMarker(ctx, tileId === APPEARING_WALL_TILE ? pal.yellow : theme.accentGlow, x, y, size);
        ctx.restore();
      }
      break;

    case 'wall':
      drawModernWall(env, ctx, x, y, size, neighbours, {
        top: theme.wallTop,
        bottom: theme.wallBottom,
        edge: theme.wallBevel,
        panels: true
      });
      break;

    case 'recessed_wall': {
      drawModernRecessedWall(ctx, pal, x, y, size);
      break;
    }

    case 'blue_wall_real':
    case 'blue_wall_fake':
      drawModernBlueWall(env, ctx, x, y, size, neighbours);
      break;

    default: {
      // Any thin panel combination: one neon bar per blocked edge, read from tiles.json.
      const tile = ConfigRegistry.getTile(tileId);
      paintNeonPanelBars(env, ctx, tile.blockedEdges || [], x, y, size);
      if (tile.swivelTurns) {
        paintSwivelPivot(ctx, tile.blockedEdges || [], x, y, size, THIN_BAR_MIN_PX_NEON, env.pal().yellow);
      }
      break;
    }

    case 'dirt': {
      const dGrad = gradient(env, ctx.createRadialGradient(
        x + size / 2,
        y + size / 2,
        size * 0.1,
        x + size / 2,
        y + size / 2,
        size * 0.7
      ));
      dGrad.addColorStop(0, pal.modernDirtCenter);
      dGrad.addColorStop(1, pal.modernDirtEdge);
      ctx.fillStyle = dGrad;
      roundRectPath(ctx, x + 2, y + 2, size - 4, size - 4, 4);
      ctx.fill();
      break;
    }

    case 'gravel': {
      ctx.fillStyle = pal.modernGravelBase;
      roundRectPath(ctx, x + 2, y + 2, size - 4, size - 4, 4);
      ctx.fill();
      ctx.fillStyle = pal.modernGravelStone;
      for (let i = 0; i < 5; i++) {
        const gx = x + ((i * 17 + 7) % (size - 12)) + 5;
        const gy = y + ((i * 23 + 9) % (size - 12)) + 5;
        ctx.beginPath();
        ctx.arc(gx, gy, 2.5, 0, FULL_TURN);
        ctx.fill();
      }
      break;
    }

    case 'water': {
      const wGrad = gradient(env, ctx.createLinearGradient(x, y, x + size, y + size));
      wGrad.addColorStop(0, pal.modernWaterTop);
      wGrad.addColorStop(1, pal.modernWaterBottom);
      ctx.fillStyle = wGrad;
      ctx.fillRect(x, y, size, size);
      break;
    }

    case 'fire':
    case 'flame_jet_on': {
      const fGrad = gradient(env, ctx.createRadialGradient(
        x + size / 2,
        y + size * 0.65,
        2,
        x + size / 2,
        y + size / 2,
        size * 0.65
      ));
      fGrad.addColorStop(0, pal.modernFireCore);
      fGrad.addColorStop(0.55, pal.modernFireMid);
      fGrad.addColorStop(1, pal.modernFireEdge);
      ctx.fillStyle = fGrad;
      ctx.fillRect(x, y, size, size);
      if (tileId === 'flame_jet_on') drawFlameJetNozzle(env, ctx, x, y, size, true);
      break;
    }

    case 'slime': {
      const sGrad = ctx.createLinearGradient(x, y, x + size, y + size);
      sGrad.addColorStop(0, pal.modernSlimeTop);
      sGrad.addColorStop(1, pal.modernSlimeBottom);
      ctx.fillStyle = sGrad;
      ctx.fillRect(x, y, size, size);
      ctx.fillStyle = pal.modernSlimeGlow;
      ctx.beginPath();
      ctx.arc(x + size * 0.36, y + size * 0.38, size * 0.15, 0, FULL_TURN);
      ctx.arc(x + size * 0.66, y + size * 0.64, size * 0.12, 0, FULL_TURN);
      ctx.fill();
      break;
    }

    case NATIVE_SLIME_ART_ID: {
      const aGrad = ctx.createLinearGradient(x, y, x + size, y + size);
      aGrad.addColorStop(0, pal.modernAcidTop);
      aGrad.addColorStop(1, pal.modernAcidBottom);
      ctx.fillStyle = aGrad;
      ctx.fillRect(x, y, size, size);
      paintAcidCraters(ctx, x, y, size, { rim: pal.acidRim, shade: pal.acidShade, hollow: pal.acidHollow }, acidMirror(neighbours.hash));
      break;
    }

    case 'flame_jet_off': {
      drawModernFloorDetail(env, ctx, x, y, size, neighbours.hash);
      drawFlameJetNozzle(env, ctx, x, y, size, true);
      break;
    }

    case 'turtle': {
      const tGrad = gradient(env, ctx.createLinearGradient(x, y, x + size, y + size));
      tGrad.addColorStop(0, pal.modernWaterTop);
      tGrad.addColorStop(1, pal.modernWaterBottom);
      ctx.fillStyle = tGrad;
      ctx.fillRect(x, y, size, size);
      drawTurtle(env, ctx, x, y, size, true);
      break;
    }

    case THIN_ICE_TILE_ID: {
      const wGrad = gradient(env, ctx.createLinearGradient(x, y, x + size, y + size));
      wGrad.addColorStop(0, pal.modernWaterTop);
      wGrad.addColorStop(1, pal.modernWaterBottom);
      ctx.fillStyle = wGrad;
      ctx.fillRect(x, y, size, size);
      paintFloe(ctx, x, y, size, neighbours.hash, () => {
        ctx.fillStyle = modernIceFill(env, ctx, pal, x, y, size);
        ctx.fillRect(x, y, size, size);
      }, pal.glyphInk);
      break;
    }

    case 'ice':
    case 'ice_nw':
    case 'ice_ne':
    case 'ice_sw':
    case 'ice_se': {
      const iGrad = modernIceFill(env, ctx, pal, x, y, size);
      const bend = env.iceBend(tileId);
      if (bend) {
        paintIceBend(ctx, bend, x, y, size, 0, {
          wall: pal.modernIceCornerWall,
          fill: iGrad,
          band: pal.modernIceBendBand,
          streak: pal.modernIceStreak,
          rim: pal.modernIceBendRim || pal.modernIceStreak
        });
        break;
      }
      ctx.fillStyle = iGrad;
      ctx.fillRect(x, y, size, size);

      // Glossy diagonal specular streak
      ctx.strokeStyle = pal.modernIceStreak;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x + size * 0.18, y + size * 0.78);
      ctx.lineTo(x + size * 0.78, y + size * 0.18);
      ctx.stroke();
      break;
    }

    case 'force_n':
    case 'force_e':
    case 'force_s':
    case 'force_w':
    case 'force_random':
    case 'force_cycle': {
      ctx.fillStyle = pal.modernForceBg;
      ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
      break;
    }

    case 'socket': {
      ctx.fillStyle = pal.modernSocketBase;
      roundRectPath(ctx, x + 3, y + 3, size - 6, size - 6, 6);
      ctx.fill();
      ctx.save();
      ctx.strokeStyle = pal.modernSocketRing;
      ctx.shadowColor = pal.modernSocketRing;
      ctx.shadowBlur = glow.medium;
      ctx.lineWidth = 2.5;
      roundRectPath(ctx, x + size * 0.24, y + size * 0.24, size * 0.52, size * 0.52, 4);
      ctx.stroke();
      ctx.restore();
      break;
    }

    case 'exit':
    case 'teleport':
    case 'teleport_red':
    case 'teleport_blue':
    case 'teleport_yellow':
    case 'teleport_green':
      // Fully animated, drawn by drawModernAnimatedOverlay.
      break;

    case 'pocket_gate_pad':
      paintPocketPad(ctx, x, y, size, pal.modernTeleportRing, pal.teleportCore, glow.medium);
      break;

    case 'relay_pad_lit':
    case 'relay_pad_dark':
      paintRelayTile(env, ctx, tileId === 'relay_pad_lit', x, y, size, true);
      break;

    case 'hint': {
      ctx.save();
      ctx.fillStyle = pal.modernHintFill;
      roundRectPath(ctx, x + 5, y + 5, size - 10, size - 10, 6);
      ctx.fill();
      ctx.strokeStyle = pal.modernHintRing;
      ctx.shadowColor = pal.modernHintRing;
      ctx.shadowBlur = glow.medium;
      ctx.lineWidth = 2;
      ctx.stroke();
      drawHintGlyph(ctx, x, y, size, 0.52, env.settings().hintFontModern, pal.hintGlyph);
      ctx.restore();
      break;
    }

    case 'thief': {
      ctx.fillStyle = pal.thiefCloak;
      roundRectPath(ctx, x + size * 0.18, y + size * 0.16, size * 0.64, size * 0.68, 8);
      ctx.fill();
      ctx.fillStyle = pal.thiefMask;
      ctx.fillRect(x + size * 0.26, y + size * 0.34, size * 0.48, size * 0.14);
      break;
    }

    case 'thief_keys': {
      ctx.fillStyle = pal.thiefKeysCloak;
      roundRectPath(ctx, x + size * 0.18, y + size * 0.16, size * 0.64, size * 0.68, 8);
      ctx.fill();
      ctx.fillStyle = pal.thiefMask;
      ctx.fillRect(x + size * 0.26, y + size * 0.34, size * 0.48, size * 0.14);
      ctx.save();
      ctx.shadowColor = pal.yellow;
      ctx.shadowBlur = glow.soft;
      drawKeyGlyph(ctx, x, y, size, pal.yellow);
      ctx.restore();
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
      drawModernFloorDetail(env, ctx, x, y, size, neighbours.hash);
      drawForbiddenItem(env, ctx, tileId, x, y, size, true);
      break;
    }

    case 'door_red':
    case 'door_blue':
    case 'door_yellow':
    case 'door_green': {
      const def = ConfigRegistry.getTile(tileId);
      const cKey = def.colorKey || DEFAULT_COLOR_KEY;
      const color = pal[cKey] || pal[DEFAULT_COLOR_KEY];
      ctx.fillStyle = pal.modernDoorFrame;
      roundRectPath(ctx, x + 2, y + 2, size - 4, size - 4, 6);
      ctx.fill();

      ctx.save();
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = glow.medium;
      roundRectPath(ctx, x + 5, y + 5, size - 10, size - 10, 4);
      ctx.fill();
      ctx.restore();

      paintColorGlyph(ctx, cKey, x + size / 2, y + size * 0.44, size * 0.15, pal.modernDoorFrame);
      ctx.fillStyle = pal.modernDoorFrame;
      ctx.fillRect(x + size * 0.46, y + size * 0.56, size * 0.08, size * 0.16);
      break;
    }

    case 'button_green':
    case 'button_blue':
    case 'button_brown':
    case 'button_red':
    case 'button_gray':
    case 'button_orange': {
      const c = buttonColor(env, tileId);
      ctx.fillStyle = pal.modernButtonBase;
      ctx.beginPath();
      ctx.arc(x + size / 2, y + size / 2, size * 0.3, 0, FULL_TURN);
      ctx.fill();

      ctx.save();
      ctx.fillStyle = c;
      ctx.shadowColor = c;
      ctx.shadowBlur = glow.medium;
      ctx.beginPath();
      ctx.arc(x + size / 2, y + size / 2, size * 0.21, 0, FULL_TURN);
      ctx.fill();
      ctx.restore();
      drawButtonGlyph(env, ctx, tileId, x, y, size);
      break;
    }

    case 'block_target': {
      ctx.save();
      strokeBlockTargetBrackets(ctx, x, y, size, pal[BLOCK_TARGET_COLOR_KEY], pal.glyphInk);
      ctx.restore();
      break;
    }

    case 'toggle_wall_closed': {
      drawModernClosedToggleWall(ctx, pal, x, y, size, glow.soft);
      break;
    }

    case 'toggle_wall_open': {
      drawModernOpenToggleWall(ctx, pal, x, y, size);
      break;
    }

    case 'trap': {
      ctx.strokeStyle = pal.modernTrapRing;
      ctx.lineWidth = 2;
      roundRectPath(ctx, x + 5, y + 5, size - 10, size - 10, 4);
      ctx.stroke();
      if (isClosedTrap) {
        ctx.fillStyle = pal.modernTrapClosed;
        roundRectPath(ctx, x + 7, y + 7, size - 14, size - 14, 3);
        ctx.fill();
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
      paintLaserTile(env, ctx, tileId, x, y, size, true);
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
      paintSignalDevice(env, ctx, tileId, x, y, size, neighbours, true);
      break;

    case 'purple_wall':
    case 'purple_floor':
    case 'toggle_switch_off':
    case 'toggle_switch_on':
    case 'black_button':
    case 'button_gray_area':
      paintWiredTile(env, ctx, tileId, x, y, size, true);
      break;

    case 'transmogrifier':
      paintTransmogrifier(env, ctx, x, y, size, true);
      break;

    case 'turn_plate_cw':
      paintTurnPlate(env, ctx, x, y, size, true, true);
      break;

    case 'turn_plate_ccw':
      paintTurnPlate(env, ctx, x, y, size, true, false);
      break;

    case 'clone_machine': {
      ctx.fillStyle = pal.modernClonerBase;
      roundRectPath(ctx, x + 3, y + 3, size - 6, size - 6, 5);
      ctx.fill();
      ctx.strokeStyle = pal.modernClonerRing;
      ctx.lineWidth = 2;
      roundRectPath(ctx, x + 5, y + 5, size - 10, size - 10, 4);
      ctx.stroke();
      break;
    }
  }

  if (!env.shadowCasters().has(tileId)) {
    drawModernFloorShadow(env, ctx, x, y, size, neighbours.shadowMask);
  }

  if (pass === 'all' && MODERN_ANIMATED_TILES.has(tileId)) {
    drawModernAnimatedOverlay(env, ctx, tileId, x, y, size, neighbours.hash);
  }
}

/**
 * Wraps a gradient so a Retro HD style cuts it into flat colour bands: the colour stops are held
 * back until the closing one (offset 1) arrives, then replaced by the hard-edged bands. Any other
 * style gets the gradient as it is.
 */
function gradient(env: TerrainArtEnv, grad: CanvasGradient): CanvasGradient {
  const bands = env.gradientBands();
  if (bands < MIN_GRADIENT_BANDS) return grad;
  const held: GradientStop[] = [];
  const addStop = grad.addColorStop;
  grad.addColorStop = (offset: number, colour: string): void => {
    held.push({ offset, colour });
    if (offset < GRADIENT_END_OFFSET) return;
    for (const stop of bandStops(held, bands)) addStop.call(grad, stop.offset, stop.colour);
    held.length = 0;
  };
  return grad;
}

/** Soft shadow thrown by casters north and west of a cell, fading away from them. */
function drawModernFloorShadow(env: TerrainArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number, mask: number): void {
  if (!env.floorShadows()) return;
  if (!(mask & (NEIGHBOUR.N | NEIGHBOUR.W | NEIGHBOUR.NW))) return;
  const parts: ShadowPart[] = [];
  if (mask & NEIGHBOUR.N) parts.push('north');
  if (mask & NEIGHBOUR.W) parts.push('west');
  else if (mask & NEIGHBOUR.NW && !(mask & NEIGHBOUR.N)) parts.push('corner');
  for (const part of parts) {
    const sprite = env.sprite(`shadow|${env.styleId()}|${part}|${size}`, size, size, 0, (sctx) =>
      paintFloorShadow(env, sctx, part, size)
    );
    if (sprite) ctx.drawImage(sprite, x, y);
    else paintFloorShadow(env, ctx, part, size, x, y);
  }
}

/** One part of a floor shadow, as a gradient fading away from the caster. */
function paintFloorShadow(env: TerrainArtEnv, ctx: CanvasRenderingContext2D, part: ShadowPart, size: number, x = 0, y = 0): void {
  const pal = env.pal();
  const depth = size * env.settings().floorShadowDepthTile;
  const side = depth * SIDE_SHADOW_RATIO;
  let grad: CanvasGradient;
  if (part === 'north') {
    grad = gradient(env, ctx.createLinearGradient(0, y, 0, y + depth));
  } else if (part === 'west') {
    grad = gradient(env, ctx.createLinearGradient(x, 0, x + side, 0));
  } else {
    grad = gradient(env, ctx.createRadialGradient(x, y, 0, x, y, depth));
  }
  grad.addColorStop(0, pal.modernFloorShadow);
  grad.addColorStop(1, pal.modernShadowClear);
  ctx.fillStyle = grad;
  if (part === 'north') ctx.fillRect(x, y, size, depth);
  else if (part === 'west') ctx.fillRect(x, y, side, size);
  else ctx.fillRect(x, y, depth, depth);
}

/** Seams, vents and scuffs on some floor cells, so open areas are not a flat grid. */
function drawModernFloorDetail(env: TerrainArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number, hash: number): void {
  if (hash % env.settings().floorDetailEvery !== 0) return;
  const pal = env.pal();
  const kind = (hash >>> FLOOR_DETAIL_KIND_SHIFT) % FLOOR_DETAIL_KINDS;
  const cx = x + size / 2;
  const cy = y + size / 2;
  ctx.save();
  ctx.lineWidth = Math.max(1, size * FLOOR_DETAIL_LINE_TILE);
  if (kind === 0) {
    // Panel seam across the cell, a dark groove with a lit lip.
    ctx.fillStyle = pal.modernFloorDetailDark;
    ctx.fillRect(x, cy, size, ctx.lineWidth);
    ctx.fillStyle = pal.modernFloorDetail;
    ctx.fillRect(x, cy + ctx.lineWidth, size, ctx.lineWidth);
  } else if (kind === 1) {
    // Vent grille.
    const slatW = size * FLOOR_VENT_WIDTH_TILE;
    const pitch = size * FLOOR_VENT_PITCH_TILE;
    ctx.fillStyle = pal.modernFloorDetailDark;
    for (let i = 0; i < FLOOR_VENT_SLATS; i++) {
      roundRectPath(ctx, cx - slatW / 2, cy + (i - 1) * pitch - ctx.lineWidth, slatW, ctx.lineWidth * 2, ctx.lineWidth);
      ctx.fill();
    }
  } else {
    // Scuff marks.
    ctx.strokeStyle = pal.modernFloorDetail;
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.2, cy + size * 0.12);
    ctx.lineTo(cx + size * 0.05, cy - size * 0.06);
    ctx.moveTo(cx - size * 0.08, cy + size * 0.2);
    ctx.lineTo(cx + size * 0.18, cy + size * 0.02);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Modern per-frame overlays. Glowing parts are pre-rendered sprites that are only
 * moved, rotated or scaled here, so no shadow blur or gradient is built per frame.
 */
function drawModernAnimatedOverlay(
  env: TerrainArtEnv,
  ctx: CanvasRenderingContext2D,
  tileId: string,
  x: number,
  y: number,
  size: number,
  hash: number = 0
): void {
  const pal = env.pal();
  const t = env.timeTick() * MODERN_ANIM_SPEED;
  const cx = x + size / 2;
  const cy = y + size / 2;
  // Per-cell phase, so neighbouring cells of the same tile do not move in lockstep.
  const phase = ((hash & PHASE_MASK) / PHASE_MASK) * FULL_TURN;

  switch (tileId) {
    case 'water': {
      // Animated glowing caustic waves
      ctx.strokeStyle = pal.modernWaterGlow;
      ctx.lineWidth = 2;
      for (let r = 0; r < 2; r++) {
        const wy = y + size * (0.32 + r * 0.36);
        const shift = Math.sin(t + r * 2) * (size * 0.12);
        ctx.beginPath();
        ctx.moveTo(x + size * 0.18 + shift, wy);
        ctx.quadraticCurveTo(x + size * 0.5, wy - 4, x + size * 0.82 + shift, wy);
        ctx.stroke();
      }
      // A sparkle that drifts across the cell and fades in and out.
      const drift = (t * WATER_SPARKLE_SPEED + phase) % FULL_TURN;
      const glint = Math.sin(drift);
      if (glint > 0) {
        ctx.save();
        ctx.globalAlpha = glint;
        ctx.fillStyle = pal.waterSparkle;
        const sx = x + size * (0.2 + (0.6 * drift) / FULL_TURN);
        const sy = y + size * (0.5 + Math.sin(phase) * 0.12);
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(1, size * WATER_SPARKLE_RADIUS_TILE), 0, FULL_TURN);
        ctx.fill();
        ctx.restore();
      }
      break;
    }

    case 'fire':
    case 'flame_jet_on': {
      // Two flame tongues swaying out of step, and embers rising from the cell.
      ctx.fillStyle = pal.modernFireTongue;
      for (let i = 0; i < 2; i++) {
        const sway = Math.sin(t * 2.2 + phase + i * Math.PI) * (size * 0.08);
        const left = x + size * (0.14 + i * 0.32);
        const width = size * 0.42;
        const height = size * (0.62 + 0.1 * Math.sin(t * 3 + phase + i));
        ctx.beginPath();
        ctx.moveTo(left, y + size * 0.86);
        ctx.quadraticCurveTo(left + width * 0.3 + sway, y + size * 0.86 - height, left + width / 2 + sway, y + size * 0.86 - height);
        ctx.quadraticCurveTo(left + width * 0.7 + sway, y + size * 0.86 - height * 0.6, left + width, y + size * 0.86);
        ctx.closePath();
        ctx.fill();
      }
      ctx.save();
      ctx.fillStyle = pal.fireEmber;
      for (let i = 0; i < FIRE_EMBERS; i++) {
        const rise = (t * FIRE_EMBER_SPEED + phase + (i * FULL_TURN) / FIRE_EMBERS) % FULL_TURN;
        const progress = rise / FULL_TURN;
        ctx.globalAlpha = 1 - progress;
        const ex = x + size * (0.3 + 0.4 * ((i + 0.5) / FIRE_EMBERS)) + Math.sin(rise * 2) * size * 0.05;
        const ey = y + size * (0.8 - 0.75 * progress);
        const ember = Math.max(1, size * FIRE_EMBER_SIZE_TILE);
        ctx.fillRect(ex, ey, ember, ember);
      }
      ctx.restore();
      break;
    }

    case 'ice':
    case 'ice_nw':
    case 'ice_ne':
    case 'ice_sw':
    case 'ice_se': {
      // Now and then, a glint sweeps diagonally across the ice; with reduced motion the ice rests.
      if (env.reducedMotion()) break;
      const turns = (t * ICE_GLINT_SPEED + phase) / FULL_TURN;
      const cycle = turns % 1;
      if (cycle > ICE_GLINT_WINDOW) break;
      const sweep = cycle / ICE_GLINT_WINDOW;
      const bend = env.iceBend(tileId);
      if (bend) {
        // On a bend the glint runs along the curve, one way then the other on alternating
        // cycles, so both travel directions through the corner get shown.
        const forward = Math.floor(turns) % 2 === 0;
        const progress = forward ? sweep : 1 - sweep;
        drawIceBendGlint(ctx, bend, x, y, size, progress, Math.sin(sweep * Math.PI), pal.iceGlint);
        break;
      }
      const offset = size * (sweep * 2 - 0.5);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, size, size);
      ctx.clip();
      ctx.strokeStyle = pal.iceGlint;
      ctx.globalAlpha = Math.sin(sweep * Math.PI);
      ctx.lineWidth = Math.max(1, size * ICE_GLINT_WIDTH_TILE);
      ctx.beginPath();
      ctx.moveTo(x + offset - size * 0.5, y + size);
      ctx.lineTo(x + offset, y);
      ctx.stroke();
      ctx.restore();
      break;
    }

    case 'force_n':
    case 'force_e':
    case 'force_s':
    case 'force_w':
    case 'force_random':
    case 'force_cycle': {
      const pad = env.glowPad();
      const sprite = env.sprite(`force|${env.styleId()}|${tileId}|${size}`, size, size, pad, (sctx, o) =>
        paintForceArrow(env, sctx, tileId, o, o, size)
      );
      if (!sprite) break;
      if (tileId === 'force_cycle') {
        // The pinwheel of arrows turns clockwise around the tile centre.
        ctx.save();
        ctx.translate(x + size / 2, y + size / 2);
        ctx.rotate(env.timeTick() * FORCE_CYCLE_SPIN_PER_TICK);
        ctx.drawImage(sprite, -size / 2 - pad, -size / 2 - pad);
        ctx.restore();
        break;
      }
      const span = size * FORCE_SCROLL_SPAN_TILE;
      const shift = ((env.timeTick() * size * FORCE_SCROLL_SPEED_TILE) % span) - span / 2;
      let dx = 0;
      let dy = 0;
      if (tileId === 'force_n') dy = -shift;
      else if (tileId === 'force_s') dy = shift;
      else if (tileId === 'force_e') dx = shift;
      else if (tileId === 'force_w') dx = -shift;
      ctx.drawImage(sprite, x - pad + dx, y - pad + dy);
      break;
    }

    case 'exit': {
      // Pulsing radial disc: one pre-rendered gradient, scaled to the pulse radius.
      const maxR = size * (EXIT_PULSE_BASE + EXIT_PULSE_AMPLITUDE);
      const disc = env.sprite(`exitDisc|${env.styleId()}|${size}`, maxR * 2, maxR * 2, 0, (sctx) => {
        const grad = gradient(env, sctx.createRadialGradient(maxR, maxR, 2, maxR, maxR, maxR));
        grad.addColorStop(0, pal.modernExitCore);
        grad.addColorStop(0.45, pal.modernExitMid);
        grad.addColorStop(1, pal.modernExitEdge);
        sctx.fillStyle = grad;
        sctx.beginPath();
        sctx.arc(maxR, maxR, maxR, 0, FULL_TURN);
        sctx.fill();
      });
      const pulseR = size * (EXIT_PULSE_BASE + Math.sin(t * 2) * EXIT_PULSE_AMPLITUDE);
      if (disc) {
        ctx.drawImage(disc, cx - pulseR, cy - pulseR, pulseR * 2, pulseR * 2);
      }

      ctx.strokeStyle = pal.modernExitRing;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.3, t, t + Math.PI * 1.4);
      ctx.stroke();
      break;
    }

    case 'teleport':
    case 'teleport_red':
    case 'teleport_blue':
    case 'teleport_yellow':
    case 'teleport_green': {
      const glow = env.settings().glowBlurPx;
      const pad = env.glowPad();
      const ringColor = teleportRingColor(env, tileId, pal.modernTeleportRing);
      const ring = env.sprite(`teleRing|${env.styleId()}|${tileId}|${size}`, size, size, pad, (sctx, o) => {
        sctx.strokeStyle = ringColor;
        sctx.shadowColor = ringColor;
        sctx.shadowBlur = glow.strong;
        sctx.lineWidth = 2.5;
        sctx.beginPath();
        sctx.arc(o + size / 2, o + size / 2, size * 0.34, 0, Math.PI * 1.5);
        sctx.stroke();
      });
      if (ring) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(t);
        ctx.drawImage(ring, -(size / 2 + pad), -(size / 2 + pad));
        ctx.restore();
      }

      const maxCore = size * (TELEPORT_CORE_BASE + TELEPORT_CORE_AMPLITUDE);
      const core = env.sprite(`teleCore|${env.styleId()}|${tileId}|${size}`, maxCore * 2, maxCore * 2, pad, (sctx, o) => {
        sctx.fillStyle = pal.teleportCore;
        sctx.shadowColor = ringColor;
        sctx.shadowBlur = glow.strong;
        sctx.beginPath();
        sctx.arc(o + maxCore, o + maxCore, maxCore, 0, FULL_TURN);
        sctx.fill();
      });
      if (core) {
        const coreR = size * (TELEPORT_CORE_BASE + Math.sin(t * 3) * TELEPORT_CORE_AMPLITUDE);
        const scale = coreR / maxCore;
        const extent = core.width * scale;
        ctx.drawImage(core, cx - extent / 2, cy - extent / 2, extent, extent);
      }
      const glyphKey = teleporterGlyphKey(ConfigRegistry.getTile(tileId));
      if (glyphKey) {
        paintColorGlyph(ctx, glyphKey, cx, cy, size * TELEPORT_GLYPH_RADIUS_TILE, pal.glyphInk);
      }
      break;
    }
  }
}

/** Neon force floor arrow (with its glow), centred in a tile at (x, y). */
function paintForceArrow(env: TerrainArtEnv, ctx: CanvasRenderingContext2D, tileId: string, x: number, y: number, size: number): void {
  const pal = env.pal();
  ctx.save();
  ctx.strokeStyle = pal.modernForceNeon;
  ctx.fillStyle = pal.modernForceNeon;
  ctx.shadowColor = pal.modernForceNeon;
  ctx.shadowBlur = env.settings().glowBlurPx.soft;
  ctx.lineWidth = 2.5;

  const cx = x + size / 2;
  const cy = y + size / 2;
  const r = size * 0.24;
  ctx.beginPath();
  if (tileId === 'force_cycle') {
    traceForceCyclePinwheel(ctx, cx, cy, size, 0, false);
  } else if (tileId === 'force_random') {
    ctx.arc(cx, cy, r, 0, FULL_TURN);
  } else if (tileId === 'force_n') {
    ctx.moveTo(cx - r, cy + r * 0.5);
    ctx.lineTo(cx, cy - r * 0.6);
    ctx.lineTo(cx + r, cy + r * 0.5);
  } else if (tileId === 'force_s') {
    ctx.moveTo(cx - r, cy - r * 0.5);
    ctx.lineTo(cx, cy + r * 0.6);
    ctx.lineTo(cx + r, cy - r * 0.5);
  } else if (tileId === 'force_e') {
    ctx.moveTo(cx - r * 0.5, cy - r);
    ctx.lineTo(cx + r * 0.6, cy);
    ctx.lineTo(cx - r * 0.5, cy + r);
  } else if (tileId === 'force_w') {
    ctx.moveTo(cx + r * 0.5, cy - r);
    ctx.lineTo(cx - r * 0.6, cy);
    ctx.lineTo(cx + r * 0.5, cy + r);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Adds to the current path the pinwheel of the turning force floor: one arrow per direction of the cycle on a
 * ring around (cx, cy), each pointing along the ring clockwise, the whole turned by `spin` radians. Closed arrows
 * are triangles to fill; open ones are chevrons to stroke.
 */
export function traceForceCyclePinwheel(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  spin: number,
  closed: boolean
): void {
  const ring = size * FORCE_CYCLE_RING_RATIO;
  const arm = size * FORCE_CYCLE_ARM_RATIO;
  for (let k = 0; k < FORCE_CYCLE_ARROWS; k++) {
    const angle = spin + (k * FULL_TURN) / FORCE_CYCLE_ARROWS;
    const radialX = Math.cos(angle);
    const radialY = Math.sin(angle);
    // Clockwise on screen (y grows downward) is the direction of increasing angle.
    const tangentX = -radialY;
    const tangentY = radialX;
    const px = cx + radialX * ring;
    const py = cy + radialY * ring;
    const backX = px + tangentX * arm * -FORCE_CYCLE_BASE_BACK;
    const backY = py + tangentY * arm * -FORCE_CYCLE_BASE_BACK;
    ctx.moveTo(backX + radialX * arm * FORCE_CYCLE_BASE_SPREAD, backY + radialY * arm * FORCE_CYCLE_BASE_SPREAD);
    ctx.lineTo(px + tangentX * arm, py + tangentY * arm);
    ctx.lineTo(backX - radialX * arm * FORCE_CYCLE_BASE_SPREAD, backY - radialY * arm * FORCE_CYCLE_BASE_SPREAD);
    if (closed) ctx.closePath();
  }
}

/**
 * A glint travelling along the band of an ice bend. `progress` 0 puts it at the start of the
 * arc and 1 at its end; the glint is clipped to the open quadrant as it enters and leaves.
 */
function drawIceBendGlint(
  ctx: CanvasRenderingContext2D,
  bend: IceBendGeometry,
  x: number,
  y: number,
  size: number,
  progress: number,
  alpha: number,
  color: string
): void {
  const cx = x + bend.cx * size;
  const cy = y + bend.cy * size;
  const endAngle = bend.startAngle + QUARTER_TURN;
  const from = bend.startAngle - ICE_BEND_GLINT_SPAN + progress * (QUARTER_TURN + ICE_BEND_GLINT_SPAN);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, size, bend.startAngle, endAngle);
  ctx.closePath();
  ctx.clip();
  ctx.lineCap = 'butt';
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = size * ICE_BEND_BAND_WIDTH_TILE;
  ctx.beginPath();
  ctx.arc(cx, cy, size * ICE_BEND_RADIUS_TILE, from, from + ICE_BEND_GLINT_SPAN);
  ctx.stroke();
  ctx.restore();
}

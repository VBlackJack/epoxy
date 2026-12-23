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

import { BOOT_COLOR_KEYS, DEFAULT_BOOT_COLOR_KEY, BUTTON_COLOR_KEYS, DEFAULT_COLOR_KEY, BUTTON_GLYPH_KEYS } from './paletteKeys';
import { WARD } from './wardShape';
import { GLOVE } from './gloveShape';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { TileDefinition } from '../core/types';
import { paintColorGlyph } from './colorGlyph';
import { type PixelArtEnv, roundRectPath, FULL_TURN } from './pixelArtEnv';

/** Opacity of the pale sheen laid over the cuff of the Grappling Gloves. */
const GLOVE_CUFF_SHEEN = 0.45;
/** Eye drawn on the boots that reveal hidden walls: width and height of the almond, pupil radius, in tiles. */
const EYE_MARK = { cx: 0.52, cy: 0.4, halfWidth: 0.15, halfHeight: 0.085, pupil: 0.05 } as const;
/**
 * Blast charge canister, as tile fractions: the body box, the cap above it, the two bands across it, and the wick
 * rising from the cap (unlit, the wick is a stub; lit, it carries the spark).
 */
const CHARGE_ART = {
  body: { x: 0.3, y: 0.34, w: 0.4, h: 0.46, radius: 0.08 },
  cap: { x: 0.36, y: 0.26, w: 0.28, h: 0.1 },
  bands: [0.45, 0.65] as readonly number[],
  bandHeight: 0.06,
  wickFoot: { x: 0.5, y: 0.26 },
  wickTip: { x: 0.58, y: 0.14 },
  wickWidthTile: 0.035,
  sparkRadius: 0.075
} as const;
/** Hurl stone, as tile fractions: the outline of an irregular rock and the lit facet on its upper left. */
const STONE_ART = {
  outline: [[0.28, 0.5], [0.34, 0.36], [0.5, 0.3], [0.66, 0.36], [0.74, 0.52], [0.68, 0.68], [0.5, 0.74], [0.34, 0.66]] as ReadonlyArray<readonly [number, number]>,
  facet: [[0.34, 0.4], [0.5, 0.34], [0.58, 0.4], [0.44, 0.52], [0.36, 0.52]] as ReadonlyArray<readonly [number, number]>,
  lineWidthTile: 0.035
} as const;
/** Toll token, as tile fractions: a round coin with a square hole through its centre, and the width of its rim line. */
const TOKEN_ART = {
  centre: 0.5,
  radius: 0.26,
  holeHalfSide: 0.07,
  rimInset: 0.055,
  lineWidthTile: 0.035
} as const;
/**
 * Pocket gate pad, as tile fractions: a ring with a notch cut out of its top, a dot at the centre, and the width of
 * the ring line. The pad is still (no swirl), so it never reads as one of the portals. The gate item reuses the ring
 * with a heavier line, and a tab filling the notch that stands for the handle.
 */
const POCKET_PAD_ART = {
  radius: 0.34,
  /** Half of the notch, in radians either side of twelve o'clock. */
  notchHalfAngle: Math.PI / 7,
  lineWidthPx: 2.5,
  dotRadius: 0.07,
  itemRadius: 0.27,
  /** Height of the centre of the gate's ring, which sits low to leave room for the tab above it. */
  itemCentreY: 0.56,
  itemLineWidthTile: 0.09,
  itemTab: { x: 0.44, y: 0.14, w: 0.12, h: 0.14 }
} as const;
/** Angle of twelve o'clock on a canvas arc. */
const POCKET_PAD_TOP = -Math.PI / 2;
const HINT_GLYPH = '?';
const HINT_FONT_WEIGHT = 'bold';
/** Forbidden-item barrier: the item's icon, scaled down, under a crossed ring. */
const FORBID_ICON_SCALE = 0.66;
const FORBID_RING_TILE = 0.4;
const FORBID_LINE_WIDTH_TILE = 0.075;
/** Flame jet nozzle set into the floor, as fractions of a tile. */
const FLAME_JET_NOZZLE_TILE = 0.26;
const FLAME_JET_RIM_TILE = 0.32;
/** Bonus flag: pole position and flag box, as fractions of a tile. */
const BONUS_POLE_X_TILE = 0.26;
const BONUS_FLAG = { top: 0.16, height: 0.4, width: 0.56 } as const;
const BONUS_FONT_SCALE = 0.26;
const BONUS_MULTIPLIER_PREFIX = 'x';
/** Stopwatch: dial and crown, as fractions of a tile. */
const STOPWATCH = { cy: 0.56, radius: 0.28, crownWidth: 0.14, crownHeight: 0.12, signHalf: 0.12, signThickness: 0.07 } as const;
/** Slow-time charm: the two bars of its pause mark, as fractions of a tile, and the palette key of its blue body. */
const SLOW_MARK = { barOffset: 0.07, barWidth: 0.06, barHalfHeight: 0.12 } as const;
const SLOW_TIME_BODY_KEY = 'blue';
/** Turtle shell and head, as fractions of a tile. */
const TURTLE = { shellRx: 0.3, shellRy: 0.24, headRadius: 0.1, headX: 0.84 } as const;

/** Width of the rim of the bomb and radius of its glint, in tiles. */
const BOMB_RIM_WIDTH = 0.05;
const BOMB_GLINT_RADIUS = 0.055;
/** Line width of the marks that tell the boots apart, in tiles. */
const BOOT_MARK_WIDTH = 0.045;

type Point = readonly [number, number];

/** Outlines of the boot marks in tile units, on the shaft unless noted. */
const WAVE_MARK: readonly (readonly Point[])[] = [
  [[0.28, 0.36], [0.33, 0.31], [0.38, 0.36], [0.43, 0.41], [0.48, 0.36]],
  [[0.28, 0.49], [0.33, 0.44], [0.38, 0.49], [0.43, 0.54], [0.48, 0.49]]
];
const FLAME_MARK: readonly Point[] = [[0.39, 0.27], [0.46, 0.4], [0.45, 0.5], [0.38, 0.54], [0.31, 0.49], [0.3, 0.4], [0.35, 0.43]];
const CHEVRON_MARK: readonly (readonly Point[])[] = [
  [[0.3, 0.39], [0.38, 0.31], [0.46, 0.39]],
  [[0.3, 0.51], [0.38, 0.43], [0.46, 0.51]]
];
/** Crampon teeth under the sole, as the left edge of each. */
const CRAMPON_TEETH: readonly number[] = [0.27, 0.43, 0.59];
/** Speed lines behind the shaft, as the height of each. */
const SPEED_LINES: readonly number[] = [0.31, 0.43, 0.55];

/** The mark that tells a pair of boots from the others without its colour: in ink on the boot, or in its colour around it. */
function paintBootMark(
  env: PixelArtEnv,
  ctx: CanvasRenderingContext2D,
  itemId: string,
  colour: string,
  x: number,
  y: number,
  size: number
): void {
  const ink = env.pal().bootMark;
  const trace = (points: readonly Point[]): void => {
    ctx.beginPath();
    points.forEach(([px, py], i) => {
      if (i === 0) ctx.moveTo(x + size * px, y + size * py);
      else ctx.lineTo(x + size * px, y + size * py);
    });
  };
  const strokes = (lines: readonly (readonly Point[])[], style: string): void => {
    ctx.strokeStyle = style;
    ctx.lineWidth = size * BOOT_MARK_WIDTH;
    for (const line of lines) {
      trace(line);
      ctx.stroke();
    }
  };
  switch (itemId) {
    case 'boots_water':
      strokes(WAVE_MARK, ink);
      break;
    case 'boots_fire':
      ctx.fillStyle = ink;
      trace(FLAME_MARK);
      ctx.closePath();
      ctx.fill();
      break;
    case 'boots_force':
      strokes(CHEVRON_MARK, ink);
      break;
    case 'boots_ice':
      ctx.fillStyle = colour;
      for (const left of CRAMPON_TEETH) {
        trace([[left, 0.77], [left + 0.12, 0.77], [left + 0.06, 0.9]]);
        ctx.closePath();
        ctx.fill();
      }
      break;
    case 'boots_speed':
      strokes(SPEED_LINES.map((height): readonly Point[] => [[0.07, height], [0.19, height]]), colour);
      break;
  }
}

/** Almond eye with a dark pupil on the shaft of the boots that reveal hidden walls. */
export function paintEyeMark(env: PixelArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  const cx = x + size * EYE_MARK.cx;
  const cy = y + size * EYE_MARK.cy;
  ctx.fillStyle = env.pal().eyeWhite;
  ctx.beginPath();
  ctx.ellipse(cx, cy, size * EYE_MARK.halfWidth, size * EYE_MARK.halfHeight, 0, 0, FULL_TURN);
  ctx.fill();
  ctx.fillStyle = env.pal().glyphInk;
  ctx.beginPath();
  ctx.arc(cx, cy, size * EYE_MARK.pupil, 0, FULL_TURN);
  ctx.fill();
}

/** The Ward: a round shield with an inner ring and a glowing rune, in the colour of its boots key. */
export function paintWard(env: PixelArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number, isModern: boolean): void {
  const pal = env.pal();
  const c = pal[BOOT_COLOR_KEYS.ward ?? DEFAULT_BOOT_COLOR_KEY] || pal[DEFAULT_BOOT_COLOR_KEY];
  const { cx, cy, r } = WARD.disc;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (isModern) {
    ctx.shadowColor = c;
    ctx.shadowBlur = env.settings().glowBlurPx.soft;
  }
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.arc(x + size * cx, y + size * cy, size * r, 0, FULL_TURN);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = pal.glyphInk;
  ctx.lineWidth = Math.max(1, size * WARD.lineWidth);
  ctx.stroke();
  ctx.strokeStyle = pal.eyeWhite;
  ctx.globalAlpha = WARD.ringAlpha;
  ctx.lineWidth = Math.max(1, size * WARD.ringWidth);
  ctx.beginPath();
  ctx.arc(x + size * cx, y + size * cy, size * r * WARD.ringRatio, 0, FULL_TURN);
  ctx.stroke();
  ctx.globalAlpha = 1;
  if (isModern) {
    ctx.shadowColor = pal.eyeWhite;
    ctx.shadowBlur = env.settings().glowBlurPx.soft;
  }
  ctx.lineWidth = Math.max(1, size * WARD.runeWidth);
  ctx.beginPath();
  for (const stroke of WARD.rune) {
    for (let i = 0; i < stroke.length; i++) {
      const [rx, ry] = stroke[i];
      if (i === 0) ctx.moveTo(x + size * rx, y + size * ry);
      else ctx.lineTo(x + size * rx, y + size * ry);
    }
  }
  ctx.stroke();
  ctx.restore();
}

/** The Grappling Gloves: a gripping glove with a cuff and a small hook on a cord, in the colour of its boots key. */
export function paintGlove(env: PixelArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number, isModern: boolean): void {
  const pal = env.pal();
  const c = pal[BOOT_COLOR_KEYS.boots_pull ?? DEFAULT_BOOT_COLOR_KEY] || pal[DEFAULT_BOOT_COLOR_KEY];
  const line = Math.max(1, size * GLOVE.lineWidth);
  ctx.save();
  if (isModern) {
    ctx.shadowColor = c;
    ctx.shadowBlur = env.settings().glowBlurPx.soft;
  }
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = pal.eyeWhite;
  ctx.lineWidth = Math.max(1, size * GLOVE.hookWidth);
  ctx.beginPath();
  GLOVE.hook.forEach(([hx, hy], i) => (i === 0 ? ctx.moveTo(x + size * hx, y + size * hy) : ctx.lineTo(x + size * hx, y + size * hy)));
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = c;
  ctx.strokeStyle = pal.glyphInk;
  ctx.lineWidth = line;
  ctx.beginPath();
  ctx.ellipse(x + size * GLOVE.thumb.cx, y + size * GLOVE.thumb.cy, size * GLOVE.thumb.rx, size * GLOVE.thumb.ry, GLOVE.thumb.turn, 0, FULL_TURN);
  ctx.fill();
  ctx.stroke();
  const palm = GLOVE.palm;
  roundRectPath(ctx, x + size * palm.x, y + size * palm.y, size * palm.w, size * palm.h, size * palm.r);
  ctx.fill();
  for (const finger of GLOVE.fingers) {
    roundRectPath(ctx, x + size * finger.x, y + size * finger.top, size * GLOVE.fingerWidth, size * (GLOVE.fingerBottom - finger.top), size * GLOVE.fingerRadius);
    ctx.fill();
    ctx.stroke();
  }
  const cuff = GLOVE.cuff;
  roundRectPath(ctx, x + size * cuff.x, y + size * cuff.y, size * cuff.w, size * cuff.h, size * cuff.r);
  ctx.fillStyle = c;
  ctx.fill();
  ctx.globalAlpha = GLOVE_CUFF_SHEEN;
  ctx.fillStyle = pal.eyeWhite;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.stroke();
}

/** Strokes a ring with a notch at twelve o'clock around (cx, cy); the caller sets the stroke style and width. */
export function strokeNotchedRing(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number): void {
  ctx.beginPath();
  ctx.arc(cx, cy, radius, POCKET_PAD_TOP + POCKET_PAD_ART.notchHalfAngle, POCKET_PAD_TOP - POCKET_PAD_ART.notchHalfAngle + FULL_TURN);
  ctx.stroke();
}

/** A pocket gate pad: a still ring with a notch and a dot at its centre. */
export function paintPocketPad(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, ringColor: string, dotColor: string, glowPx: number): void {
  ctx.save();
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = POCKET_PAD_ART.lineWidthPx;
  ctx.lineCap = 'round';
  if (glowPx > 0) {
    ctx.shadowColor = ringColor;
    ctx.shadowBlur = glowPx;
  }
  strokeNotchedRing(ctx, x + size / 2, y + size / 2, size * POCKET_PAD_ART.radius);
  ctx.fillStyle = dotColor;
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size * POCKET_PAD_ART.dotRadius, 0, FULL_TURN);
  ctx.fill();
  ctx.restore();
}

/** A pocket gate: the notched ring of its pad with a handle tab in the notch. */
export function paintPocketGate(env: PixelArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number, isModern: boolean): void {
  const pal = env.pal();
  const { itemRadius, itemCentreY, itemLineWidthTile, itemTab } = POCKET_PAD_ART;
  ctx.save();
  ctx.strokeStyle = isModern ? pal.modernTeleportRing : pal.teleportRing;
  ctx.lineWidth = Math.max(1, size * itemLineWidthTile);
  ctx.lineCap = 'round';
  if (isModern) {
    ctx.shadowColor = ctx.strokeStyle;
    ctx.shadowBlur = env.settings().glowBlurPx.soft;
  }
  strokeNotchedRing(ctx, x + size / 2, y + size * itemCentreY, size * itemRadius);
  ctx.fillStyle = pal.bombBody;
  ctx.fillRect(x + size * itemTab.x, y + size * itemTab.y, size * itemTab.w, size * itemTab.h);
  ctx.fillStyle = pal.teleportCore;
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size * itemCentreY, size * POCKET_PAD_ART.dotRadius, 0, FULL_TURN);
  ctx.fill();
  ctx.restore();
}

/** A hurl stone: an irregular rock, lit on its upper left. */
export function paintStone(env: PixelArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number, isModern: boolean): void {
  const pal = env.pal();
  const trace = (points: ReadonlyArray<readonly [number, number]>): void => {
    ctx.beginPath();
    points.forEach(([px, py], index) => (index === 0 ? ctx.moveTo(x + size * px, y + size * py) : ctx.lineTo(x + size * px, y + size * py)));
    ctx.closePath();
  };
  ctx.save();
  ctx.fillStyle = pal.wallBase;
  trace(STONE_ART.outline);
  ctx.fill();
  ctx.strokeStyle = pal.wallShadow;
  ctx.lineWidth = Math.max(1, size * STONE_ART.lineWidthTile);
  ctx.lineJoin = 'round';
  if (isModern) {
    ctx.shadowColor = pal.wallShadow;
    ctx.shadowBlur = env.settings().glowBlurPx.soft;
  }
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = pal.wallTop;
  trace(STONE_ART.facet);
  ctx.fill();
  ctx.restore();
}

/** A toll token: a gold coin with a square hole, hollowed out of the fill. */
export function paintToken(env: PixelArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number, isModern: boolean): void {
  const pal = env.pal();
  const centreX = x + size * TOKEN_ART.centre;
  const centreY = y + size * TOKEN_ART.centre;
  const radius = size * TOKEN_ART.radius;
  const hole = size * TOKEN_ART.holeHalfSide;
  const traceCoin = (): void => {
    ctx.beginPath();
    ctx.arc(centreX, centreY, radius, 0, FULL_TURN);
    ctx.rect(centreX - hole, centreY - hole, hole * 2, hole * 2);
  };
  ctx.save();
  traceCoin();
  ctx.fillStyle = pal.yellow;
  ctx.fill('evenodd');
  ctx.strokeStyle = pal.wallShadow;
  ctx.lineWidth = Math.max(1, size * TOKEN_ART.lineWidthTile);
  ctx.lineJoin = 'round';
  if (isModern) {
    ctx.shadowColor = pal.yellow;
    ctx.shadowBlur = env.settings().glowBlurPx.soft;
  }
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.arc(centreX, centreY, radius - size * TOKEN_ART.rimInset, 0, FULL_TURN);
  ctx.stroke();
  ctx.restore();
}

/** A blast charge: a banded canister; lit, it carries a burning wick. */
export function paintCharge(env: PixelArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number, isModern: boolean, lit: boolean): void {
  const pal = env.pal();
  const glow = env.settings().glowBlurPx;
  const { body, cap, bands, bandHeight, wickFoot, wickTip, wickWidthTile, sparkRadius } = CHARGE_ART;
  ctx.save();
  ctx.fillStyle = pal.orange;
  roundRectPath(ctx, x + size * body.x, y + size * body.y, size * body.w, size * body.h, size * body.radius);
  ctx.fill();
  ctx.fillStyle = pal.bombBody;
  ctx.fillRect(x + size * cap.x, y + size * cap.y, size * cap.w, size * cap.h);
  for (const band of bands) {
    ctx.fillRect(x + size * body.x, y + size * band, size * body.w, size * bandHeight);
  }
  ctx.strokeStyle = pal.bombBody;
  ctx.lineWidth = Math.max(1, size * wickWidthTile);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x + size * wickFoot.x, y + size * wickFoot.y);
  ctx.lineTo(x + size * (lit ? wickTip.x : (wickFoot.x + wickTip.x) / 2), y + size * (lit ? wickTip.y : (wickFoot.y + wickTip.y) / 2));
  ctx.stroke();
  if (lit) {
    ctx.fillStyle = pal.bombSpark;
    if (isModern) {
      ctx.shadowColor = pal.bombSpark;
      ctx.shadowBlur = glow.medium;
    }
    ctx.beginPath();
    ctx.arc(x + size * wickTip.x, y + size * wickTip.y, size * sparkRadius, 0, FULL_TURN);
    ctx.fill();
  }
  ctx.restore();
}

export function buttonColor(env: PixelArtEnv, tileId: string): string {
  const pal = env.pal();
  return pal[BUTTON_COLOR_KEYS[tileId] ?? DEFAULT_COLOR_KEY] || pal[DEFAULT_COLOR_KEY];
}

/** Ring colour of a teleporter: its colour key when it has one, else the plain ring colour. */
export function teleportRingColor(env: PixelArtEnv, tileId: string, plainColor: string): string {
  const pal = env.pal();
  const colorKey = ConfigRegistry.getTile(tileId).colorKey;
  return (colorKey && pal[colorKey]) || plainColor;
}

/** A small key (bow and bit) in the lower part of a tile, the key thief's badge. */
export function drawKeyGlyph(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x + size * 0.38, y + size * 0.66, size * 0.08, 0, FULL_TURN);
  ctx.fill();
  ctx.fillRect(x + size * 0.44, y + size * 0.64, size * 0.26, size * 0.05);
  ctx.fillRect(x + size * 0.6, y + size * 0.69, size * 0.04, size * 0.07);
  ctx.fillRect(x + size * 0.66, y + size * 0.69, size * 0.04, size * 0.07);
}

/** The forbidden item's icon under a red crossed ring, on the floor already drawn. */
export function drawForbiddenItem(
  env: PixelArtEnv,
  ctx: CanvasRenderingContext2D,
  tileId: string,
  x: number,
  y: number,
  size: number,
  isModern: boolean
): void {
  const pal = env.pal();
  const itemId = ConfigRegistry.getTile(tileId).forbiddenItem;
  const iconSize = size * FORBID_ICON_SCALE;
  const inset = (size - iconSize) / 2;
  if (itemId) paintItem(env, ctx, itemId, x + inset, y + inset, iconSize, isModern);
  ctx.save();
  ctx.strokeStyle = pal.forbidSign;
  ctx.lineWidth = Math.max(2, size * FORBID_LINE_WIDTH_TILE);
  if (isModern) {
    ctx.shadowColor = pal.forbidSign;
    ctx.shadowBlur = env.settings().glowBlurPx.soft;
  }
  const cx = x + size / 2;
  const cy = y + size / 2;
  const r = size * FORBID_RING_TILE;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, FULL_TURN);
  ctx.stroke();
  const d = r * Math.SQRT1_2;
  ctx.beginPath();
  ctx.moveTo(cx - d, cy - d);
  ctx.lineTo(cx + d, cy + d);
  ctx.stroke();
  ctx.restore();
}

/** Nozzle of a flame jet: a dark disc with a lighter rim, set into the cell. */
export function drawFlameJetNozzle(env: PixelArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number, isModern: boolean): void {
  const pal = env.pal();
  const cx = x + size / 2;
  const cy = y + size / 2;
  ctx.strokeStyle = pal.flameJetRim;
  ctx.lineWidth = isModern ? 2 : 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, size * FLAME_JET_RIM_TILE, 0, FULL_TURN);
  ctx.stroke();
  ctx.fillStyle = pal.flameJetNozzle;
  ctx.beginPath();
  ctx.arc(cx, cy, size * FLAME_JET_NOZZLE_TILE, 0, FULL_TURN);
  ctx.fill();
}

/** A turtle seen from above, floating on the water drawn under it. */
export function drawTurtle(env: PixelArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number, isModern: boolean): void {
  const pal = env.pal();
  const cx = x + size * 0.46;
  const cy = y + size / 2;
  ctx.save();
  if (isModern) {
    ctx.shadowColor = pal.modernBlockShadow;
    ctx.shadowBlur = env.settings().glowBlurPx.soft;
  }
  ctx.fillStyle = pal.turtleSkin;
  ctx.beginPath();
  ctx.arc(x + size * TURTLE.headX, cy, size * TURTLE.headRadius, 0, FULL_TURN);
  ctx.fill();
  ctx.fillStyle = pal.turtleShell;
  ctx.beginPath();
  ctx.ellipse(cx, cy, size * TURTLE.shellRx, size * TURTLE.shellRy, 0, 0, FULL_TURN);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = pal.turtleShellLight;
  ctx.lineWidth = Math.max(1, size * 0.03);
  ctx.beginPath();
  ctx.ellipse(cx, cy, size * TURTLE.shellRx * 0.55, size * TURTLE.shellRy * 0.55, 0, 0, FULL_TURN);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - size * TURTLE.shellRx, cy);
  ctx.lineTo(cx + size * TURTLE.shellRx, cy);
  ctx.moveTo(cx, cy - size * TURTLE.shellRy);
  ctx.lineTo(cx, cy + size * TURTLE.shellRy);
  ctx.stroke();
}

/** A bonus pennant: pole, flag and the points (or multiplier) it is worth. */
export function paintBonusFlag(
  env: PixelArtEnv,
  ctx: CanvasRenderingContext2D,
  def: TileDefinition,
  x: number,
  y: number,
  size: number,
  isModern: boolean
): void {
  const pal = env.pal();
  const flagColor = def.scoreMultiplier ? pal.bonusFlagMultiplier : pal.bonusFlag;
  const label = def.scoreMultiplier ? `${BONUS_MULTIPLIER_PREFIX}${def.scoreMultiplier}` : String(def.scoreBonus ?? 0);
  const poleX = x + size * BONUS_POLE_X_TILE;
  const top = y + size * BONUS_FLAG.top;
  ctx.save();
  if (isModern) {
    ctx.shadowColor = flagColor;
    ctx.shadowBlur = env.settings().glowBlurPx.soft;
  }
  ctx.fillStyle = pal.bonusPole;
  ctx.fillRect(poleX - 1, top, 2, size * 0.7);
  ctx.fillStyle = flagColor;
  ctx.beginPath();
  ctx.moveTo(poleX, top);
  ctx.lineTo(poleX + size * BONUS_FLAG.width, top + size * BONUS_FLAG.height * 0.5);
  ctx.lineTo(poleX, top + size * BONUS_FLAG.height);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.fillStyle = pal.bonusText;
  const font = isModern ? env.settings().hintFontModern : env.settings().hintFontRetro;
  ctx.font = `${HINT_FONT_WEIGHT} ${Math.max(6, Math.floor(size * BONUS_FONT_SCALE))}px ${font}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, poleX + size * 0.05, top + size * BONUS_FLAG.height * 0.5, size * BONUS_FLAG.width * 0.72);
  ctx.restore();
}

/**
 * A stopwatch, with a plus or minus sign on its dial after what it does to the time. A tile that slows
 * the monsters gets a blue body and a pause mark (two bars) instead, so it never reads as a time bonus.
 */
export function paintStopwatch(
  env: PixelArtEnv,
  ctx: CanvasRenderingContext2D,
  def: TileDefinition,
  x: number,
  y: number,
  size: number,
  isModern: boolean
): void {
  const pal = env.pal();
  const gain = (def.timeBonusSeconds ?? 0) >= 0;
  const slows = def.slowsMonsters !== undefined;
  const bodyColor = slows ? pal[SLOW_TIME_BODY_KEY] : pal.stopwatchBody;
  const signColor = slows ? bodyColor : gain ? pal.stopwatchPlus : pal.stopwatchMinus;
  const cx = x + size / 2;
  const cy = y + size * STOPWATCH.cy;
  const r = size * STOPWATCH.radius;
  ctx.save();
  if (isModern) {
    ctx.shadowColor = signColor;
    ctx.shadowBlur = env.settings().glowBlurPx.soft;
  }
  ctx.fillStyle = pal.stopwatchCrown;
  ctx.fillRect(cx - size * STOPWATCH.crownWidth / 2, cy - r - size * STOPWATCH.crownHeight, size * STOPWATCH.crownWidth, size * STOPWATCH.crownHeight);
  ctx.fillStyle = bodyColor;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, FULL_TURN);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = pal.stopwatchFace;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.78, 0, FULL_TURN);
  ctx.fill();
  ctx.fillStyle = signColor;
  if (slows) {
    const barWidth = size * SLOW_MARK.barWidth;
    const barHalfHeight = size * SLOW_MARK.barHalfHeight;
    const offset = size * SLOW_MARK.barOffset;
    ctx.fillRect(cx - offset - barWidth / 2, cy - barHalfHeight, barWidth, barHalfHeight * 2);
    ctx.fillRect(cx + offset - barWidth / 2, cy - barHalfHeight, barWidth, barHalfHeight * 2);
    return;
  }
  const half = size * STOPWATCH.signHalf;
  const thick = size * STOPWATCH.signThickness;
  ctx.fillRect(cx - half, cy - thick / 2, half * 2, thick);
  if (gain) ctx.fillRect(cx - thick / 2, cy - half, thick, half * 2);
}

export function drawButtonGlyph(env: PixelArtEnv, ctx: CanvasRenderingContext2D, tileId: string, x: number, y: number, size: number): void {
  paintColorGlyph(
    ctx,
    BUTTON_GLYPH_KEYS[tileId] ?? DEFAULT_COLOR_KEY,
    x + size / 2,
    y + size / 2,
    size * 0.09,
    env.pal().glyphInk
  );
}

export function drawHintGlyph(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  fontScale: number,
  fontFamily: string,
  color: string
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = `${HINT_FONT_WEIGHT} ${Math.floor(size * fontScale)}px ${fontFamily}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(HINT_GLYPH, x + size / 2, y + size / 2 + 1);
  ctx.restore();
}

export function paintItem(
  env: PixelArtEnv,
  ctx: CanvasRenderingContext2D,
  itemId: string,
  x: number,
  y: number,
  size: number,
  isModern: boolean
): void {
  const pal = env.pal();
  const glow = env.settings().glowBlurPx;

  switch (itemId) {
    case 'chip': {
      ctx.save();
      if (isModern) {
        ctx.shadowColor = pal.chipCore;
        ctx.shadowBlur = glow.medium;
      }
      ctx.fillStyle = pal.chipPins;
      for (let i = 0; i < 3; i++) {
        const py = y + Math.floor(size * (0.28 + i * 0.18));
        ctx.fillRect(x + Math.floor(size * 0.16), py, Math.floor(size * 0.68), 2.5);
      }
      ctx.fillStyle = pal.chipBody;
      roundRectPath(
        ctx,
        x + size * 0.25,
        y + size * 0.2,
        size * 0.5,
        size * 0.6,
        isModern ? 4 : 0
      );
      ctx.fill();

      ctx.fillStyle = pal.chipCore;
      roundRectPath(
        ctx,
        x + size * 0.38,
        y + size * 0.36,
        size * 0.24,
        size * 0.28,
        isModern ? 3 : 0
      );
      ctx.fill();
      ctx.restore();
      break;
    }

    case 'key_red':
    case 'key_blue':
    case 'key_yellow':
    case 'key_green': {
      const def = ConfigRegistry.getTile(itemId);
      const cKey = def.colorKey || DEFAULT_COLOR_KEY;
      const color = pal[cKey] || pal[DEFAULT_COLOR_KEY];
      ctx.save();
      if (isModern) {
        ctx.shadowColor = color;
        ctx.shadowBlur = glow.medium;
      }
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x + size * 0.34, y + size * 0.5, size * 0.16, 0, FULL_TURN);
      ctx.fill();
      ctx.fillRect(x + size * 0.45, y + size * 0.45, size * 0.36, size * 0.1);
      ctx.fillRect(x + size * 0.64, y + size * 0.55, size * 0.07, size * 0.14);
      ctx.fillRect(x + size * 0.74, y + size * 0.55, size * 0.07, size * 0.14);
      paintColorGlyph(ctx, cKey, x + size * 0.34, y + size * 0.5, size * 0.075, pal.glyphInk);
      ctx.restore();
      break;
    }

    case 'boots_water':
    case 'boots_fire':
    case 'boots_ice':
    case 'boots_force':
    case 'boots_speed':
    case 'boots_eye': {
      const c = pal[BOOT_COLOR_KEYS[itemId] ?? DEFAULT_BOOT_COLOR_KEY] || pal[DEFAULT_BOOT_COLOR_KEY];
      ctx.save();
      if (isModern) {
        ctx.shadowColor = c;
        ctx.shadowBlur = glow.soft;
      }
      ctx.fillStyle = c;
      roundRectPath(ctx, x + size * 0.25, y + size * 0.22, size * 0.26, size * 0.5, 3);
      ctx.fill();
      roundRectPath(ctx, x + size * 0.25, y + size * 0.54, size * 0.52, size * 0.24, 4);
      ctx.fill();
      if (ConfigRegistry.getTile(itemId).revealsHiddenWalls) paintEyeMark(env, ctx, x, y, size);
      paintBootMark(env, ctx, itemId, c, x, y, size);
      ctx.restore();
      break;
    }

    case 'boots_pull': {
      paintGlove(env, ctx, x, y, size, isModern);
      break;
    }

    case 'ward': {
      paintWard(env, ctx, x, y, size, isModern);
      break;
    }

    case 'score_10':
    case 'score_100':
    case 'score_1000':
    case 'score_2x': {
      paintBonusFlag(env, ctx, ConfigRegistry.getTile(itemId), x, y, size, isModern);
      break;
    }

    case 'stopwatch_bonus':
    case 'stopwatch_penalty':
    case 'slow_time': {
      paintStopwatch(env, ctx, ConfigRegistry.getTile(itemId), x, y, size, isModern);
      break;
    }

    case 'pocket_gate': {
      paintPocketGate(env, ctx, x, y, size, isModern);
      break;
    }

    case 'hurl_stone': {
      paintStone(env, ctx, x, y, size, isModern);
      break;
    }

    case 'toll_token': {
      paintToken(env, ctx, x, y, size, isModern);
      break;
    }

    case 'charge':
    case 'charge_lit': {
      paintCharge(env, ctx, x, y, size, isModern, ConfigRegistry.getTile(itemId).litCharge === true);
      break;
    }

    case 'bomb': {
      ctx.save();
      ctx.fillStyle = pal.bombBody;
      ctx.beginPath();
      ctx.arc(x + size * 0.5, y + size * 0.56, size * 0.27, 0, FULL_TURN);
      ctx.fill();
      // A light rim inside the silhouette and a glint: the dark body alone is lost on a dark floor.
      ctx.strokeStyle = pal.bombRim;
      ctx.lineWidth = size * BOMB_RIM_WIDTH;
      ctx.beginPath();
      ctx.arc(x + size * 0.5, y + size * 0.56, size * (0.27 - BOMB_RIM_WIDTH / 2), 0, FULL_TURN);
      ctx.stroke();
      ctx.fillStyle = pal.bombGlint;
      ctx.beginPath();
      ctx.arc(x + size * 0.41, y + size * 0.47, size * BOMB_GLINT_RADIUS, 0, FULL_TURN);
      ctx.fill();
      ctx.fillStyle = pal.bombSpark;
      if (isModern) {
        ctx.shadowColor = pal.bombSpark;
        ctx.shadowBlur = glow.medium;
      }
      ctx.beginPath();
      ctx.arc(x + size * 0.52, y + size * 0.24, size * 0.08, 0, FULL_TURN);
      ctx.fill();
      ctx.restore();
      break;
    }
  }
}

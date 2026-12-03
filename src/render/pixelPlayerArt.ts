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

import { Direction } from '../core/types';
import type { PlayerSkinId } from './playerSkin';
import { type PixelArtEnv, FULL_TURN } from './pixelArtEnv';

/** The ring drawn under the controlled player of a level with several: opacity, stroke and ellipse as fractions of the cell. */
const CONTROLLED_RING_ALPHA = 0.75;
const CONTROLLED_RING_WIDTH_RATIO = 0.06;
const CONTROLLED_RING_CENTER_Y_RATIO = 0.82;
const CONTROLLED_RING_RADIUS_X_RATIO = 0.4;
const CONTROLLED_RING_RADIUS_Y_RATIO = 0.14;
/** The aim chevron of a held hurl stone: opacity, stroke width, tip distance from the cell centre, arm depth and half spread (cell ratios). */
const AIM_CHEVRON_ALPHA = 0.85;
const AIM_CHEVRON_WIDTH_RATIO = 0.07;
const AIM_CHEVRON_TIP_RATIO = 0.48;
const AIM_CHEVRON_DEPTH_RATIO = 0.18;
const AIM_CHEVRON_SPREAD_RATIO = 0.2;
const AIM_CHEVRON_MIN_WIDTH_PX = 1;
/** Unit step of each facing in screen space (y grows downward). */
const AIM_FACING_STEP: Readonly<Record<Direction, { readonly x: number; readonly y: number }>> = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 }
};
/** Player stride, in tile units: a lifted leg seen from the front, a swing seen from the side. */
const PLAYER_STRIDE_LIFT = 0.05;
const PLAYER_STRIDE_SWING = 0.06;
const PLAYER_ARM_SWING = 0.03;
/**
 * Vector drawing of the Julien skin, in tile units relative to the head centre: how far below
 * the top of the head the hair ends, how far below its centre the beard starts, the glasses and
 * the quiff and chest sun.
 */
const JULIEN_HAIRLINE_DROP = 0.12;
const JULIEN_BEARD_TOP = 0.03;
const JULIEN_GLASSES_Y = -0.035;
const JULIEN_LENS = { width: 0.1, height: 0.07, gap: 0.03, line: 0.016 } as const;
const JULIEN_GLINT = { size: 0.022, inset: 0.012 } as const;
const JULIEN_QUIFF = { x: -0.01, width: 0.1, height: 0.05, lift: 0.03 } as const;
const JULIEN_CHEST_SUN = { y: 0.06, radius: 0.045 } as const;
const JULIEN_MOUSTACHE = { y: 0.015, width: 0.18, height: 0.04 } as const;
const JULIEN_CHIN = { y: 0.78, rx: 0.09, ry: 0.05, sideShift: 0.045 } as const;
const JULIEN_SIDE_LENS_X = 0.06;
const JULIEN_TEMPLE_START_X = -0.02;
const JULIEN_EARBUD_RADIUS = 0.022;
const JULIEN_BEARD_SIDE = { x: 0.15, y: 0.11, rx: 0.045, ry: 0.07 } as const;

/** The player in unit space centred on the tile, seen from the front, back or side. */
export function paintPlayer(
  env: PixelArtEnv,
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  dir: Direction,
  inWater: boolean,
  alive: boolean,
  playerSkin: PlayerSkinId,
  frame: number = 0
): void {
  const pal = env.pal();
  const isModern = env.isHdVector();

  if (!alive) {
    ctx.fillStyle = pal.red;
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, size * 0.36, 0, FULL_TURN);
    ctx.fill();
    return;
  }

  const side = dir === 'E' || dir === 'W';
  const stride = frame === 0 ? 0 : frame === 1 ? 1 : -1;
  const radius = isModern ? 1 : 0;
  const visor = isModern ? pal.modernPlayerVisor : pal.playerVisor;
  const glow = env.settings().glowBlurPx.soft;
  const julien = playerSkin === 'julien';
  const suitColor = julien ? pal.modernJulienShirt : pal.playerSuit;
  const suitShade = julien ? pal.modernJulienShirtShade : pal.playerSuitShade;

  ctx.save();
  ctx.translate(x + size / 2, y + size / 2);
  ctx.scale(size, size);
  if (dir === 'W') ctx.scale(-1, 1);

  if (!inWater) {
    // Legs and boots: one leg lifts (front and back views) or swings forward (side view).
    const legTop = 0.2;
    const legLen = 0.22;
    const legs: [number, number][] = side
      ? [
          [-0.1 + stride * PLAYER_STRIDE_SWING, legLen],
          [-0.01 - stride * PLAYER_STRIDE_SWING, legLen]
        ]
      : [
          [-0.15, legLen - (stride > 0 ? PLAYER_STRIDE_LIFT : 0)],
          [0.04, legLen - (stride < 0 ? PLAYER_STRIDE_LIFT : 0)]
        ];
    for (const [lx, len] of legs) {
      ctx.fillStyle = suitShade;
      ctx.fillRect(lx, legTop, 0.11, len);
      ctx.fillStyle = pal.playerBoot;
      ctx.beginPath();
      ctx.roundRect(lx - 0.01, legTop + len - 0.06, side ? 0.16 : 0.13, 0.07, 0.025 * radius);
      ctx.fill();
    }

    // Arms swing against the legs.
    ctx.fillStyle = suitShade;
    if (side) {
      ctx.beginPath();
      ctx.roundRect(-0.06 - stride * PLAYER_STRIDE_SWING, -0.02, 0.1, 0.24, 0.04 * radius);
      ctx.fill();
    } else {
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.roundRect(s > 0 ? 0.2 : -0.29, -0.02 + s * stride * PLAYER_ARM_SWING, 0.09, 0.22, 0.04 * radius);
        ctx.fill();
      }
    }

    // Torso, then a backpack seen from behind or the side, or a belt and chest light from the front.
    ctx.fillStyle = suitColor;
    ctx.beginPath();
    if (side) ctx.roundRect(-0.15, -0.06, 0.3, 0.3, 0.08 * radius);
    else ctx.roundRect(-0.21, -0.06, 0.42, 0.3, 0.08 * radius);
    ctx.fill();
    ctx.fillStyle = pal.playerHair;
    if (julien) {
      // No backpack or belt: a small sun on the chest seen from the front.
      if (dir === 'S') {
        ctx.fillStyle = pal.modernJulienSun;
        ctx.beginPath();
        ctx.arc(0, JULIEN_CHEST_SUN.y, JULIEN_CHEST_SUN.radius, 0, FULL_TURN);
        ctx.fill();
      }
    } else if (dir === 'N') {
      ctx.beginPath();
      ctx.roundRect(-0.14, -0.03, 0.28, 0.22, 0.05 * radius);
      ctx.fill();
    } else if (side) {
      ctx.beginPath();
      ctx.roundRect(-0.21, -0.02, 0.08, 0.2, 0.03 * radius);
      ctx.fill();
    } else {
      ctx.fillStyle = suitShade;
      ctx.fillRect(-0.21, 0.15, 0.42, 0.04);
      fillGlowRect(ctx, -0.04, 0.01, 0.08, 0.06, 0, visor, isModern ? glow : 0);
    }
  }

  // Head with hair seen from behind, or a cap and the visor on the side the player faces.
  const headY = -0.22;
  const headR = 0.19;
  if (julien) {
    paintJulienHead(ctx, pal, dir, headY, headR);
    ctx.restore();
    return;
  }
  ctx.fillStyle = dir === 'N' ? pal.playerHair : pal.playerSkin;
  ctx.beginPath();
  ctx.arc(0, headY, headR, 0, FULL_TURN);
  ctx.fill();
  if (dir !== 'N') {
    ctx.fillStyle = pal.playerHair;
    ctx.beginPath();
    ctx.arc(0, headY, headR, Math.PI, FULL_TURN);
    ctx.closePath();
    ctx.fill();
    if (side) {
      ctx.fillRect(-headR, headY - 0.02, headR * 0.8, headR * 0.7);
      fillGlowRect(ctx, 0, headY - 0.03, 0.19, 0.09, 0.03 * radius, visor, isModern ? glow : 0);
    } else {
      fillGlowRect(ctx, -0.14, headY - 0.03, 0.28, 0.09, 0.03 * radius, visor, isModern ? glow : 0);
    }
  }
  ctx.restore();
}

/**
 * Head of the Julien skin in the already translated and scaled unit space (a west facing player
 * arrives mirrored): short dark hair with a small quiff, thin black glasses and a salt-and-pepper
 * beard from the front and the side, only hair and a hint of beard from behind.
 */
export function paintJulienHead(
  ctx: CanvasRenderingContext2D,
  pal: Record<string, string>,
  dir: Direction,
  headY: number,
  headR: number
): void {
  const side = dir === 'E' || dir === 'W';
  const hairAngle = Math.asin(JULIEN_HAIRLINE_DROP / headR);
  const beardAngle = Math.asin(JULIEN_BEARD_TOP / headR);
  const fillCircle = (color: string): void => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, headY, headR, 0, FULL_TURN);
    ctx.fill();
  };
  if (dir === 'N') {
    fillCircle(pal.modernJulienHair);
    ctx.fillStyle = pal.modernJulienBeard;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(s * JULIEN_BEARD_SIDE.x, headY + JULIEN_BEARD_SIDE.y, JULIEN_BEARD_SIDE.rx, JULIEN_BEARD_SIDE.ry, 0, 0, FULL_TURN);
      ctx.fill();
    }
  } else {
    fillCircle(pal.playerSkin);
    ctx.fillStyle = pal.modernJulienHair;
    ctx.beginPath();
    ctx.arc(0, headY, headR, Math.PI + hairAngle, FULL_TURN - hairAngle);
    ctx.closePath();
    ctx.fill();
    // Beard over the lower face, lighter on the chin, with a darker moustache.
    ctx.fillStyle = pal.modernJulienBeard;
    ctx.beginPath();
    ctx.arc(0, headY, headR, beardAngle, Math.PI - beardAngle);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = pal.modernJulienBeardLight;
    ctx.beginPath();
    ctx.ellipse(side ? JULIEN_CHIN.sideShift : 0, headY + headR * JULIEN_CHIN.y, JULIEN_CHIN.rx, JULIEN_CHIN.ry, 0, 0, FULL_TURN);
    ctx.fill();
    ctx.fillStyle = pal.modernJulienMoustache;
    ctx.fillRect(side ? 0 : -JULIEN_MOUSTACHE.width / 2, headY + JULIEN_MOUSTACHE.y, side ? headR : JULIEN_MOUSTACHE.width, JULIEN_MOUSTACHE.height);
    // Thin rectangular glasses: two lenses and a bridge from the front, one lens and a temple from the side.
    ctx.strokeStyle = pal.modernJulienGlasses;
    ctx.lineWidth = JULIEN_LENS.line;
    const lensY = headY + JULIEN_GLASSES_Y;
    if (side) {
      ctx.strokeRect(JULIEN_SIDE_LENS_X, lensY, JULIEN_LENS.width, JULIEN_LENS.height);
      ctx.strokeStyle = pal.modernJulienGlassesAccent;
      ctx.beginPath();
      ctx.moveTo(JULIEN_SIDE_LENS_X, lensY + JULIEN_LENS.height / 2);
      ctx.lineTo(JULIEN_TEMPLE_START_X, lensY + JULIEN_LENS.height / 2);
      ctx.stroke();
      ctx.fillStyle = pal.modernJulienGlasses;
      ctx.beginPath();
      ctx.arc(JULIEN_TEMPLE_START_X, headY + JULIEN_BEARD_TOP / 2, JULIEN_EARBUD_RADIUS, 0, FULL_TURN);
      ctx.fill();
    } else {
      const leftX = -JULIEN_LENS.gap / 2 - JULIEN_LENS.width;
      const rightX = JULIEN_LENS.gap / 2;
      ctx.strokeRect(leftX, lensY, JULIEN_LENS.width, JULIEN_LENS.height);
      ctx.strokeRect(rightX, lensY, JULIEN_LENS.width, JULIEN_LENS.height);
      ctx.fillStyle = pal.modernJulienGlassesAccent;
      for (const lensX of [leftX, rightX]) {
        ctx.fillRect(lensX + JULIEN_GLINT.inset, lensY + JULIEN_GLINT.inset, JULIEN_GLINT.size, JULIEN_GLINT.size);
      }
      ctx.beginPath();
      ctx.moveTo(-JULIEN_LENS.gap / 2, lensY + JULIEN_LENS.height / 2);
      ctx.lineTo(JULIEN_LENS.gap / 2, lensY + JULIEN_LENS.height / 2);
      ctx.stroke();
    }
  }
  // Small raised quiff on top of the head.
  ctx.fillStyle = pal.modernJulienHair;
  ctx.beginPath();
  ctx.roundRect(
    JULIEN_QUIFF.x,
    headY - headR - JULIEN_QUIFF.lift,
    JULIEN_QUIFF.width,
    JULIEN_QUIFF.height,
    JULIEN_QUIFF.height / 2
  );
  ctx.fill();
}

/** Fills a rounded rectangle with an optional glow, leaving the context state as it was. */
export function fillGlowRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  color: string,
  blur: number
): void {
  ctx.save();
  if (blur > 0) {
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
  }
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.restore();
}

/** A thin ring under the controlled player of a level with several. */
export function drawControlledRing(env: PixelArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.save();
  ctx.globalAlpha = CONTROLLED_RING_ALPHA;
  ctx.strokeStyle = env.pal().objectiveHalo;
  ctx.lineWidth = Math.max(1, size * CONTROLLED_RING_WIDTH_RATIO);
  ctx.beginPath();
  ctx.ellipse(
    x + size / 2,
    y + size * CONTROLLED_RING_CENTER_Y_RATIO,
    size * CONTROLLED_RING_RADIUS_X_RATIO,
    size * CONTROLLED_RING_RADIUS_Y_RATIO,
    0,
    0,
    Math.PI * 2
  );
  ctx.stroke();
  ctx.restore();
}

/** A small chevron on the edge of the cell the player faces (`y` already carries the sprite's hop lift); its pixels are whole numbers when `snap` (low-res and retro styles). */
export function drawAimChevron(env: PixelArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number, dir: Direction, snap: boolean): void {
  const step = AIM_FACING_STEP[dir];
  const fit = (value: number): number => (snap ? Math.round(value) : value);
  const cx = x + size / 2;
  const cy = y + size / 2;
  const tipX = cx + step.x * size * AIM_CHEVRON_TIP_RATIO;
  const tipY = cy + step.y * size * AIM_CHEVRON_TIP_RATIO;
  const backX = tipX - step.x * size * AIM_CHEVRON_DEPTH_RATIO;
  const backY = tipY - step.y * size * AIM_CHEVRON_DEPTH_RATIO;
  // The perpendicular of the facing spreads the two arms.
  const spreadX = Math.abs(step.y) * size * AIM_CHEVRON_SPREAD_RATIO;
  const spreadY = Math.abs(step.x) * size * AIM_CHEVRON_SPREAD_RATIO;
  ctx.save();
  ctx.globalAlpha = AIM_CHEVRON_ALPHA;
  ctx.strokeStyle = env.pal().objectiveHalo;
  const width = size * AIM_CHEVRON_WIDTH_RATIO;
  ctx.lineWidth = snap ? Math.max(AIM_CHEVRON_MIN_WIDTH_PX, Math.round(width)) : Math.max(AIM_CHEVRON_MIN_WIDTH_PX, width);
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(fit(backX - spreadX), fit(backY - spreadY));
  ctx.lineTo(fit(tipX), fit(tipY));
  ctx.lineTo(fit(backX + spreadX), fit(backY + spreadY));
  ctx.stroke();
  ctx.restore();
}

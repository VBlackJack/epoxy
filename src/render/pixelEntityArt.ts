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

import { MirrorAxis, Direction } from '../core/types';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { relativeTo } from '../core/lynx/directions';
import { MONSTER_COLOR_KEYS, DEFAULT_MONSTER_COLOR_KEY } from './paletteKeys';
import { type PixelArtEnv, FULL_TURN, BLOCK_TYPES, BLOCK_RADIUS_TILE } from './pixelArtEnv';

/**
 * The faint tell of a sleeping lurker on plain floor: a dim seam, as tile fractions of its points, drawn thin
 * and see-through so it reads only to someone who looks for it.
 */
const LURKER_TELL = {
  seam: [[0.2, 0.58], [0.38, 0.5], [0.5, 0.6], [0.66, 0.48], [0.8, 0.55]] as ReadonlyArray<readonly [number, number]>,
  alpha: 0.4,
  widthTile: 0.035
} as const;
/** Rotation applied to sprites drawn facing north, so they face their direction of travel. */
const DIRECTION_ANGLE: Readonly<Record<Direction, number>> = {
  N: 0,
  E: Math.PI / 2,
  S: Math.PI,
  W: -Math.PI / 2
};
const GLOWING_MONSTERS: ReadonlySet<string> = new Set(['fireball', 'pink_ball', 'glider']);
/** Monsters drawn facing their direction of travel; the others stay upright and look towards it. */
const HEAD_FIRST_MONSTERS: ReadonlySet<string> = new Set(['bug', 'paramecium', 'glider', 'tank', 'fireball']);
const BLOCK_INSET_TILE = 0.05;
/**
 * Arrow drawn on a face of an arrow block, in tile units, pointing away from the centre of the top face:
 * distance of its tip and of its base from that centre, half the base width, and the outline width.
 */
const ARROW_BLOCK_ARROW = { tip: 0.25, base: 0.11, halfBase: 0.11, outlineWidth: 0.025 };
/** Mirror, in tile units: frame inset, glass inset from the frame, width of the reflecting line. */
const MIRROR_BODY = { inset: 0.07, glassInset: 0.1, lineWidth: 0.1, shadowOffsetFactor: 1.5 };
/** Monster part sizes, in tile units (sprites are painted in a unit square). */
const LIMB_WIDTH = 0.05;
const PARAMECIUM_CILIA = 12;
const BLOB_LOBES = 8;
const TEETH_COUNT = 4;
const TANK_LINK_PITCH = 0.12;
/** Light outline that keeps a dark body readable on the dark floor of the vector styles, in tiles. */
const DARK_BODY_OUTLINE_WIDTH = 0.035;
/** Eyes shift towards where they look by this fraction of their radius; pupils further. */
const EYE_LOOK_SHIFT = 0.6;
const EYE_PUPIL_SHIFT = 0.4;
const EYE_PUPIL_RATIO = 0.5;

/** The dim seam that gives a sleeping lurker away: a thin, see-through crack across the floor cell. */
export function paintLurkerTell(env: PixelArtEnv, ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.save();
  ctx.globalAlpha = LURKER_TELL.alpha;
  ctx.strokeStyle = env.pal().wallShadow;
  ctx.lineWidth = Math.max(1, size * LURKER_TELL.widthTile);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  LURKER_TELL.seam.forEach(([px, py], i) => {
    if (i === 0) ctx.moveTo(x + size * px, y + size * py);
    else ctx.lineTo(x + size * px, y + size * py);
  });
  ctx.stroke();
  ctx.restore();
}

/** A mirror block: a frame around a pane with the reflecting diagonal drawn across it. */
export function paintMirror(
  env: PixelArtEnv,
  ctx: CanvasRenderingContext2D,
  axis: MirrorAxis,
  x: number,
  y: number,
  size: number
): void {
  const pal = env.pal();
  const isModern = env.isHdVector();
  const inset = size * MIRROR_BODY.inset;
  const pane = inset + size * MIRROR_BODY.glassInset;
  const radius = isModern ? size * BLOCK_RADIUS_TILE : 0;
  ctx.save();
  if (isModern) {
    ctx.fillStyle = pal.modernBlockShadow;
    ctx.beginPath();
    const shadowOffset = inset * MIRROR_BODY.shadowOffsetFactor;
    ctx.roundRect(x + shadowOffset, y + shadowOffset, size - inset * 2, size - inset * 2, radius);
    ctx.fill();
  }
  ctx.fillStyle = pal.mirrorFrame;
  ctx.beginPath();
  ctx.roundRect(x + inset, y + inset, size - inset * 2, size - inset * 2, radius);
  ctx.fill();
  ctx.fillStyle = pal.mirrorGlass;
  ctx.fillRect(x + pane, y + pane, size - pane * 2, size - pane * 2);
  ctx.strokeStyle = pal.mirrorSheen;
  ctx.lineWidth = Math.max(1, size * MIRROR_BODY.lineWidth);
  ctx.beginPath();
  if (axis === 'slash') {
    ctx.moveTo(x + pane, y + size - pane);
    ctx.lineTo(x + size - pane, y + pane);
  } else {
    ctx.moveTo(x + pane, y + pane);
    ctx.lineTo(x + size - pane, y + size - pane);
  }
  ctx.stroke();
  ctx.restore();
}

/** A pushable block, with a top face and a darker front face like the walls. */
export function paintBlock(env: PixelArtEnv, ctx: CanvasRenderingContext2D, type: string, x: number, y: number, size: number, dir: Direction): void {
  const pal = env.pal();
  const isModern = env.isHdVector();
  const isIce = type === 'ice_block' || type === 'ice_block_3d';
  const inset = Math.max(1, Math.round(size * BLOCK_INSET_TILE));
  const front = Math.round(size * env.settings().wallFrontDepthTile);
  const radius = isModern ? size * BLOCK_RADIUS_TILE : 0;
  const width = size - inset * 2;
  const topHeight = size - inset * 2 - front;
  const border = isIce ? pal.iceBlockBorder : pal.blockBorder;
  const face = isIce ? pal.iceBlockBase : pal.blockBase;

  ctx.save();
  if (isModern) {
    ctx.fillStyle = pal.modernBlockShadow;
    ctx.beginPath();
    ctx.roundRect(x + inset * 2, y + inset * 2, width, size - inset * 2, radius);
    ctx.fill();
  }
  // Front face.
  ctx.fillStyle = border;
  ctx.beginPath();
  ctx.roundRect(x + inset, y + inset, width, size - inset * 2, radius);
  ctx.fill();
  ctx.fillStyle = pal.modernWallFrontShade;
  ctx.fillRect(x + inset, y + inset + topHeight, width, front);
  // Top face with its rim.
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.roundRect(x + inset * 2, y + inset * 2, width - inset * 2, topHeight - inset * 2, radius);
  ctx.fill();
  ctx.fillStyle = pal.monsterHighlight;
  ctx.fillRect(x + inset * 2, y + inset * 2, width - inset * 2, inset);
  const pushArrows = ConfigRegistry.getEntityDef(type)?.pushArrows;
  if (pushArrows) {
    const topCentreX = x + inset * 2 + (width - inset * 2) / 2;
    const topCentreY = y + inset * 2 + (topHeight - inset * 2) / 2;
    for (const turn of pushArrows) paintArrowBlockArrow(env, ctx, topCentreX, topCentreY, relativeTo(dir, turn), size);
  }
  ctx.restore();
}

/** One arrow of an arrow block, a filled triangle on the top face pointing toward the side it lets the block move. */
export function paintArrowBlockArrow(env: PixelArtEnv, ctx: CanvasRenderingContext2D, cx: number, cy: number, side: Direction, size: number): void {
  const pal = env.pal();
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(DIRECTION_ANGLE[side]);
  ctx.beginPath();
  ctx.moveTo(0, -size * ARROW_BLOCK_ARROW.tip);
  ctx.lineTo(size * ARROW_BLOCK_ARROW.halfBase, -size * ARROW_BLOCK_ARROW.base);
  ctx.lineTo(-size * ARROW_BLOCK_ARROW.halfBase, -size * ARROW_BLOCK_ARROW.base);
  ctx.closePath();
  ctx.fillStyle = pal.yellow;
  ctx.fill();
  ctx.strokeStyle = pal.blockBorder;
  ctx.lineWidth = Math.max(1, size * ARROW_BLOCK_ARROW.outlineWidth);
  ctx.stroke();
  ctx.restore();
}

/** Strokes the current path as the light outline of a dark body, then puts the limb pen back. */
function strokeDarkBody(ctx: CanvasRenderingContext2D, pal: Record<string, string>): void {
  ctx.save();
  ctx.strokeStyle = pal.eyeWhite;
  ctx.lineWidth = DARK_BODY_OUTLINE_WIDTH;
  ctx.stroke();
  ctx.restore();
}

/**
 * Monsters are drawn in a unit square centred on the tile: x and y run from -0.5 to
 * 0.5 and "forward" is -y. Monsters that travel head first are rotated to face their
 * direction; the others stay upright and look towards it.
 */
export function paintEntity(
  env: PixelArtEnv,
  ctx: CanvasRenderingContext2D,
  type: string,
  dir: Direction,
  x: number,
  y: number,
  size: number,
  frame: number = 0
): void {
  if (BLOCK_TYPES.has(type) || ConfigRegistry.getEntityDef(type)?.pushArrows !== undefined) {
    paintBlock(env, ctx, type, x, y, size, dir);
    return;
  }
  if (ConfigRegistry.getEntityDef(type)?.wakesTo !== undefined) {
    paintLurkerTell(env, ctx, x, y, size);
    return;
  }
  const mirrorDef = ConfigRegistry.getEntityDef(type);
  const mirrorAxis = mirrorDef?.mirrorAxis;
  if (mirrorAxis) {
    paintMirror(env, ctx, mirrorAxis, x, y, size);
    return;
  }

  const pal = env.pal();
  const isModern = env.isHdVector();
  const bodyColor = pal[MONSTER_COLOR_KEYS[type] ?? DEFAULT_MONSTER_COLOR_KEY] || pal[DEFAULT_MONSTER_COLOR_KEY];
  const cx = x + size / 2;
  const cy = y + size / 2;

  ctx.save();
  if (isModern) {
    ctx.fillStyle = pal.modernEntityShadow;
    ctx.beginPath();
    ctx.ellipse(cx, y + size * 0.84, size * 0.3, size * 0.1, 0, 0, FULL_TURN);
    ctx.fill();
    if (GLOWING_MONSTERS.has(type)) {
      ctx.shadowColor = bodyColor;
      ctx.shadowBlur = env.settings().glowBlurPx.strong;
    }
  }

  ctx.translate(cx, cy);
  ctx.scale(size, size);
  if (HEAD_FIRST_MONSTERS.has(type)) ctx.rotate(DIRECTION_ANGLE[dir]);
  const radius = isModern ? 1 : 0;
  ctx.lineCap = isModern ? 'round' : 'butt';
  ctx.lineWidth = LIMB_WIDTH;
  // Dark limbs read on the light retro floor; on the dark modern floor they take the body colour.
  const limbColor = isModern ? bodyColor : pal.monsterLimb;
  ctx.strokeStyle = limbColor;
  const swing = frame === 0 ? 1 : -1;

  switch (type) {
    case 'bug': {
      // Alternating tripods of legs, body, head and antennae.
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const ly = -0.08 + i * 0.14;
        const s = (i % 2 === 0 ? swing : -swing) * 0.06;
        ctx.moveTo(-0.12, ly);
        ctx.lineTo(-0.33, ly + s);
        ctx.moveTo(0.12, ly);
        ctx.lineTo(0.33, ly - s);
      }
      ctx.moveTo(-0.05, -0.3);
      ctx.lineTo(-0.14, -0.44 + swing * 0.02);
      ctx.moveTo(0.05, -0.3);
      ctx.lineTo(0.14, -0.44 - swing * 0.02);
      ctx.stroke();
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.ellipse(0, 0.08, 0.2, 0.27, 0, 0, FULL_TURN);
      ctx.fill();
      if (isModern) strokeDarkBody(ctx, pal);
      ctx.beginPath();
      ctx.arc(0, -0.22, 0.12, 0, FULL_TURN);
      ctx.fill();
      ctx.fillStyle = pal.monsterLimb;
      ctx.fillRect(-0.01, -0.12, 0.02, 0.44);
      ctx.fillStyle = pal.monsterHighlight;
      ctx.beginPath();
      ctx.ellipse(-0.09, 0.02, 0.05, 0.1, 0, 0, FULL_TURN);
      ctx.fill();
      paintEyePair(env, ctx, 0, -0.25, 0.055, 0.035, null);
      break;
    }

    case 'paramecium': {
      // Cilia beating in two phases around an elongated cell.
      ctx.beginPath();
      for (let i = 0; i < PARAMECIUM_CILIA; i++) {
        const a = (FULL_TURN * i) / PARAMECIUM_CILIA;
        const bend = (i % 2 === frame ? 1 : -1) * 0.2;
        const ex = Math.cos(a) * 0.17;
        const ey = Math.sin(a) * 0.36;
        ctx.moveTo(ex, ey);
        ctx.lineTo(ex * 1.45 + Math.cos(a + bend) * 0.02, ey * 1.18 + Math.sin(a + bend) * 0.02);
      }
      ctx.stroke();
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.18, 0.37, 0, 0, FULL_TURN);
      ctx.fill();
      ctx.fillStyle = pal.monsterHighlight;
      ctx.beginPath();
      ctx.ellipse(0, 0.06, 0.07, 0.11, 0, 0, FULL_TURN);
      ctx.fill();
      paintEyePair(env, ctx, 0, -0.2, 0.06, 0.035, null);
      break;
    }

    case 'glider': {
      // Delta wing, the tips flexing between frames.
      const tip = frame === 0 ? 0.3 : 0.25;
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.moveTo(0, -0.4);
      ctx.lineTo(0.38, tip);
      ctx.lineTo(0, 0.15);
      ctx.lineTo(-0.38, tip);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = pal.monsterHighlight;
      ctx.beginPath();
      ctx.moveTo(0, -0.4);
      ctx.lineTo(0, 0.15);
      ctx.lineTo(-0.38, tip);
      ctx.closePath();
      ctx.fill();
      paintEyePair(env, ctx, 0, -0.08, 0.06, 0.04, null);
      break;
    }

    case 'tank': {
      // Treads whose links scroll between frames, hull, turret and barrel.
      ctx.fillStyle = pal.tankHull;
      ctx.beginPath();
      ctx.roundRect(-0.38, -0.34, 0.17, 0.68, 0.04 * radius);
      ctx.roundRect(0.21, -0.34, 0.17, 0.68, 0.04 * radius);
      ctx.fill();
      ctx.fillStyle = pal.monsterHighlight;
      if (isModern) {
        // The translucent highlight over the hull colour lightens the tracks without a colour of its own.
        ctx.fill();
        strokeDarkBody(ctx, pal);
      }
      for (let ty = -0.3 + (frame * TANK_LINK_PITCH) / 2; ty < 0.32; ty += TANK_LINK_PITCH) {
        ctx.fillRect(-0.37, ty, 0.15, 0.025);
        ctx.fillRect(0.22, ty, 0.15, 0.025);
      }
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.roundRect(-0.22, -0.28, 0.44, 0.58, 0.08 * radius);
      ctx.fill();
      if (isModern) strokeDarkBody(ctx, pal);
      ctx.fillStyle = pal.tankHull;
      ctx.fillRect(-0.045, -0.46, 0.09, 0.4);
      ctx.beginPath();
      ctx.arc(0, 0.04, 0.15, 0, FULL_TURN);
      ctx.fill();
      ctx.fillStyle = pal.monsterHighlight;
      ctx.beginPath();
      ctx.arc(-0.04, 0, 0.05, 0, FULL_TURN);
      ctx.fill();
      break;
    }

    case 'fireball': {
      // Flame tail streaming behind, flickering between frames.
      const tail = frame === 0 ? 0.48 : 0.4;
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.moveTo(-0.24, -0.02);
      ctx.quadraticCurveTo(-0.12, tail * 0.6, swing * 0.04, tail);
      ctx.quadraticCurveTo(0.12, tail * 0.6, 0.24, -0.02);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, -0.06, 0.25, 0, FULL_TURN);
      ctx.fill();
      ctx.fillStyle = pal.monsterFlameCore;
      ctx.beginPath();
      ctx.arc(0, -0.09, 0.13, 0, FULL_TURN);
      ctx.fill();
      break;
    }

    case 'pink_ball': {
      // Bouncing ball, squashed on one frame.
      const ry = frame === 0 ? 0.31 : 0.27;
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.ellipse(0, 0.31 - ry, 0.3 + (0.31 - ry), ry, 0, 0, FULL_TURN);
      ctx.fill();
      ctx.fillStyle = pal.monsterHighlight;
      ctx.beginPath();
      ctx.arc(-0.1, -0.1, 0.08, 0, FULL_TURN);
      ctx.fill();
      paintEyePair(env, ctx, 0, -0.02, 0.09, 0.055, dir);
      break;
    }

    case 'teeth': {
      // Chomping mouth below a pair of eyes.
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.arc(0, 0, 0.33, 0, FULL_TURN);
      ctx.fill();
      const open = frame === 0 ? 0.11 : 0.05;
      ctx.fillStyle = pal.monsterMouth;
      ctx.beginPath();
      ctx.ellipse(0, 0.13, 0.21, open, 0, 0, FULL_TURN);
      ctx.fill();
      ctx.fillStyle = pal.eyeWhite;
      ctx.beginPath();
      for (let i = 0; i < TEETH_COUNT; i++) {
        const tx = -0.16 + (i * 0.32) / (TEETH_COUNT - 1);
        ctx.moveTo(tx - 0.035, 0.13 - open);
        ctx.lineTo(tx + 0.035, 0.13 - open);
        ctx.lineTo(tx, 0.13 - open + 0.07);
      }
      ctx.fill();
      paintEyePair(env, ctx, 0, -0.12, 0.11, 0.06, dir);
      break;
    }

    case 'walker': {
      // Two legs stepping in turn under a round body.
      const lift = 0.06;
      ctx.fillStyle = limbColor;
      ctx.fillRect(-0.17, 0.12, 0.1, 0.3 - (frame === 0 ? lift : 0));
      ctx.fillRect(0.07, 0.12, 0.1, 0.3 - (frame === 1 ? lift : 0));
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.arc(0, -0.04, 0.27, 0, FULL_TURN);
      ctx.fill();
      ctx.fillStyle = pal.monsterHighlight;
      ctx.beginPath();
      ctx.arc(-0.1, -0.14, 0.07, 0, FULL_TURN);
      ctx.fill();
      paintEyePair(env, ctx, 0, -0.06, 0.1, 0.06, dir);
      break;
    }

    case 'blob': {
      // Wobbling outline: alternate lobes swell between frames.
      const points: [number, number][] = [];
      for (let i = 0; i < BLOB_LOBES; i++) {
        const a = (FULL_TURN * i) / BLOB_LOBES;
        const r = 0.3 + (i % 2 === frame ? 0.04 : -0.02);
        points.push([Math.cos(a) * r, Math.sin(a) * r * 0.92 + 0.03]);
      }
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      for (let i = 0; i <= BLOB_LOBES; i++) {
        const [px, py] = points[i % BLOB_LOBES];
        const [nx, ny] = points[(i + 1) % BLOB_LOBES];
        const mx = (px + nx) / 2;
        const my = (py + ny) / 2;
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.quadraticCurveTo(px, py, mx, my);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = pal.monsterHighlight;
      ctx.beginPath();
      ctx.ellipse(-0.1, -0.1, 0.08, 0.05, -0.5, 0, FULL_TURN);
      ctx.fill();
      paintEyePair(env, ctx, 0, 0, 0.1, 0.06, dir);
      break;
    }

    default: {
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.arc(0, 0, 0.33, 0, FULL_TURN);
      ctx.fill();
      paintEyePair(env, ctx, 0, 0, 0.1, 0.06, dir);
    }
  }
  ctx.restore();
}

/**
 * Two eyes centred on (cx, cy) in unit space, `spread` apart from the centre. With a
 * direction, eyes and pupils shift towards it; without one they stare forward (-y).
 */
export function paintEyePair(
  env: PixelArtEnv,
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  spread: number,
  r: number,
  lookDir: Direction | null
): void {
  const pal = env.pal();
  let lx = 0;
  let ly = -1;
  if (lookDir) {
    lx = lookDir === 'E' ? 1 : lookDir === 'W' ? -1 : 0;
    ly = lookDir === 'S' ? 1 : lookDir === 'N' ? -1 : 0;
  }
  const shift = lookDir ? r * EYE_LOOK_SHIFT : 0;
  ctx.save();
  ctx.shadowBlur = 0;
  for (const side of [-1, 1]) {
    const ex = cx + side * spread + lx * shift;
    const ey = cy + ly * shift;
    ctx.fillStyle = pal.eyeWhite;
    ctx.beginPath();
    ctx.arc(ex, ey, r, 0, FULL_TURN);
    ctx.fill();
    ctx.fillStyle = pal.eyePupil;
    ctx.beginPath();
    ctx.arc(ex + lx * r * EYE_PUPIL_SHIFT, ey + ly * r * EYE_PUPIL_SHIFT, r * EYE_PUPIL_RATIO, 0, FULL_TURN);
    ctx.fill();
  }
  ctx.restore();
}

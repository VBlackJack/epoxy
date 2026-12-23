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
import { effectiveDynamiteFuseTicks } from '../core/coreConstants';
import type { BlockSplash, LitCharge, RunewardArtConfig } from '../core/types';
import type { Light } from './LightingLayer';
import { FULL_TURN, type PixelArtEnv } from './pixelArtEnv';
import type { RenderSettings } from './renderSettings';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Radius as a fraction of a tile. */
  radius: number;
  color: string;
  alpha: number;
  decay: number;
}

export interface ShockwaveRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  alpha: number;
}

/** Fuse ring of a lit charge: radius and width as tile fractions; the ring empties as the fuse burns, and the cell blinks near the end. */
const CHARGE_FUSE_RING = { radius: 0.46, widthTile: 0.07, warnFraction: 0.34, blinkTicks: 4, flashAlpha: 0.32 } as const;
/** Ripple a block leaves where it sank in water: ring radius and width as tile fractions, the peak opacity; the ring widens and fades over the splash life. */
const BLOCK_SPLASH_RING = { startRadius: 0.2, growRadius: 0.28, widthTile: 0.06, alpha: 0.85 } as const;
/** Angle the fuse ring starts from (twelve o'clock). */
const CHARGE_FUSE_RING_START = -Math.PI / 2;
const FLICKERING_LIGHTS: ReadonlySet<string> = new Set(['fire', 'flame_jet_on', 'fireball']);
/** Light id of the player, whose light an ink-on-paper Runeward variant replaces with a flickering torch. */
const PLAYER_LIGHT_ID = 'player';
const LIGHT_FLICKER_SPEED = 0.35;
const LIGHT_PHASE_X = 1.7;
const LIGHT_PHASE_Y = 2.3;

/**
 * What the effect painters read from the renderer. The three arrays belong to the renderer and are
 * shared by reference: they are only ever mutated in place, never reassigned.
 */
export interface FxEnv extends PixelArtEnv {
  readonly particles: Particle[];
  readonly shockwaves: ShockwaveRing[];
  readonly lights: Light[];
  /** Animation clock in reference frames (fractional). */
  timeTick(): number;
  /** True when the player asked for reduced motion. */
  reducedMotion(): boolean;
  /** The Runeward painters of the active style, or null for any other style. */
  runewardPainters(): unknown;
  /** The Runeward art config of the active style, or null. */
  runewardArt(): RunewardArtConfig | null;
}

/**
 * Adds the light of `id` (a tile, item, monster or 'player') centred on the cell whose
 * top-left corner is (gx, gy) in tiles from the camera, when that id gives off light.
 */
export function addLight(env: FxEnv, id: string, gx: number, gy: number, tilePixelSize: number, settings: RenderSettings): void {
  const source = settings.lightSources[id];
  if (!source) return;
  const art = env.runewardPainters() ? env.runewardArt() : null;
  // An art variant may light an id in its own way, or not at all.
  const own = art?.lights && Object.prototype.hasOwnProperty.call(art.lights, id) ? art.lights[id] : undefined;
  if (own === null) return;
  // An ink-on-paper Runeward variant gives the player a torch of its own.
  const torch = id === PLAYER_LIGHT_ID ? art?.ink?.torch : undefined;
  const override = torch ?? own;
  const color = override ? override.color : env.pal()[source.colorKey];
  if (!color) return;
  let radius = (override ? override.radiusTile : source.radiusTile) * tilePixelSize;
  if ((FLICKERING_LIGHTS.has(id) || torch) && !env.reducedMotion()) {
    // Each light flickers on its own phase, taken from where it is.
    const phase = env.timeTick() * LIGHT_FLICKER_SPEED + gx * LIGHT_PHASE_X + gy * LIGHT_PHASE_Y;
    radius *= 1 + Math.sin(phase) * settings.lightingFlicker;
  }
  env.lights.push({ x: (gx + 0.5) * tilePixelSize, y: (gy + 0.5) * tilePixelSize, radius, color });
}

/**
 * Adds the shockwave ring and the particle burst of a visual event at a cell. The caller has already
 * dealt with reduced motion and styles without effects, and picked the colours.
 */
export function spawnBurst(
  env: FxEnv,
  kind: 'chip' | 'item' | 'unlock' | 'splash' | 'explosion' | 'teleport' | 'win',
  gridX: number,
  gridY: number,
  primaryColor: string,
  pal: Record<string, string>,
  settings: RenderSettings
): void {
  if (kind === 'teleport' || kind === 'unlock' || kind === 'win' || kind === 'explosion') {
    env.shockwaves.push({
      x: gridX + 0.5,
      y: gridY + 0.5,
      radius: settings.shockwaveStartRadius,
      maxRadius: kind === 'win' ? settings.shockwaveWinMaxRadius : settings.shockwaveMaxRadius,
      color: primaryColor,
      alpha: 1
    });
  }

  const burstCount = settings.particleBurstCount;
  for (let i = 0; i < burstCount; i++) {
    if (env.particles.length >= settings.maxParticles) {
      env.particles.shift();
    }
    const angle = (FULL_TURN * i) / burstCount + (Math.random() - 0.5) * settings.particleAngleJitter;
    const speed = settings.particleSpeedMin + Math.random() * settings.particleSpeedRange;
    env.particles.push({
      x: gridX + 0.5,
      y: gridY + 0.5,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: settings.particleRadiusMinTile + Math.random() * settings.particleRadiusRangeTile,
      color: i % settings.particleSparkleEvery === 0 ? pal.fxSparkle : primaryColor,
      alpha: 1,
      decay: settings.particleDecayMin + Math.random() * settings.particleDecayRange
    });
  }
}

export function updateAndDrawEffects(
  env: FxEnv,
  ctx: CanvasRenderingContext2D,
  camX: number,
  camY: number,
  tilePixelSize: number,
  frameScale: number,
  settings: RenderSettings
): void {
  ctx.save();
  ctx.lineWidth = Math.max(1, tilePixelSize * settings.shockwaveLineWidthTile);
  for (let i = env.shockwaves.length - 1; i >= 0; i--) {
    const sw = env.shockwaves[i];
    sw.radius += settings.shockwaveGrowthPerFrame * frameScale;
    sw.alpha -= settings.shockwaveFadePerFrame * frameScale;
    if (sw.alpha <= 0 || sw.radius >= sw.maxRadius) {
      env.shockwaves.splice(i, 1);
      continue;
    }
    const sx = (sw.x - camX) * tilePixelSize;
    const sy = (sw.y - camY) * tilePixelSize;
    ctx.strokeStyle = sw.color;
    ctx.globalAlpha = Math.max(0, sw.alpha);
    ctx.beginPath();
    ctx.arc(sx, sy, sw.radius * tilePixelSize, 0, FULL_TURN);
    ctx.stroke();
  }

  for (let i = env.particles.length - 1; i >= 0; i--) {
    const p = env.particles[i];
    p.x += p.vx * frameScale;
    p.y += p.vy * frameScale;
    p.alpha -= p.decay * frameScale;
    if (p.alpha <= 0) {
      env.particles.splice(i, 1);
      continue;
    }
    const px = (p.x - camX) * tilePixelSize;
    const py = (p.y - camY) * tilePixelSize;
    ctx.fillStyle = p.color;
    ctx.globalAlpha = Math.max(0, p.alpha);
    ctx.beginPath();
    ctx.arc(px, py, p.radius * tilePixelSize, 0, FULL_TURN);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * The fuse of every lit charge in view: a ring that empties as the fuse burns, and a blink of the whole cell once
 * the fuse is short. Driven by the engine tick, so a paused or undone game shows the same fuse.
 */
export function paintChargeFuses(
  env: FxEnv,
  ctx: CanvasRenderingContext2D,
  charges: readonly LitCharge[],
  tick: number,
  cell: (x: number, y: number) => { px: number; py: number } | null,
  unit: number,
  drawSize: number,
  cc2Engine: boolean
): void {
  const timing = ConfigRegistry.getGame().timing;
  const spark = env.pal().bombSpark;
  for (const charge of charges) {
    const at = cell(charge.x, charge.y);
    if (at === null) continue;
    const fuseTicks = Math.max(1, charge.dynamite === true ? effectiveDynamiteFuseTicks(timing.dynamiteFuseTicks, cc2Engine) : timing.chargeFuseTicks);
    // A dynamite whose player has not left yet has not started to burn: its ring stays full and quiet.
    const left = charge.awaitingDeparture === true ? fuseTicks : Math.max(0, charge.detonateTick - tick);
    const fraction = Math.min(1, left / fuseTicks);
    ctx.save();
    if (charge.awaitingDeparture !== true && fraction <= CHARGE_FUSE_RING.warnFraction && Math.floor(left / CHARGE_FUSE_RING.blinkTicks) % 2 === 0) {
      ctx.globalAlpha = CHARGE_FUSE_RING.flashAlpha;
      ctx.fillStyle = spark;
      ctx.fillRect(at.px, at.py, drawSize, drawSize);
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = spark;
    ctx.lineWidth = Math.max(1, unit * CHARGE_FUSE_RING.widthTile);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(at.px + unit / 2, at.py + unit / 2, unit * CHARGE_FUSE_RING.radius, CHARGE_FUSE_RING_START, CHARGE_FUSE_RING_START + FULL_TURN * fraction);
    ctx.stroke();
    ctx.restore();
  }
}

/** The ripple a block leaves where it sank in water, or the blast ring where a bomb destroyed it (CC2 engine): a ring that widens and fades while it bars the player. */
export function paintBlockSplashes(
  env: FxEnv,
  ctx: CanvasRenderingContext2D,
  splashes: readonly BlockSplash[],
  cell: (x: number, y: number) => { px: number; py: number } | null,
  unit: number
): void {
  const pal = env.pal();
  for (const splash of splashes) {
    // A bomb's blast rings in the explosion colour of the style, the water's splash in the splash colour.
    const colour = splash.kind === 'explosion' ? pal.fxExplosion : pal.fxSplash;
    const at = cell(splash.x, splash.y);
    if (at === null) continue;
    const age = 1 - splash.left;
    ctx.save();
    ctx.globalAlpha = BLOCK_SPLASH_RING.alpha * splash.left;
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(1, unit * BLOCK_SPLASH_RING.widthTile);
    ctx.beginPath();
    ctx.arc(at.px + unit / 2, at.py + unit / 2, unit * (BLOCK_SPLASH_RING.startRadius + BLOCK_SPLASH_RING.growRadius * age), 0, FULL_TURN);
    ctx.stroke();
    ctx.restore();
  }
}

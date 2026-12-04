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

import {
  applyRetroShadow,
  composeRetroLayers,
  retroLayersKey,
  type RetroLayer
} from './retroCompose';
import type { RetroRamps, SpriteSource, SpriteStyleSpec } from './retroSprites';
import { RETRO_PHASE_COUNT, RETRO_PHASE_TICKS } from './pixelRetroTerrainArt';
import type { RenderSettings } from './renderSettings';

/** Separator of the parts of a retro canvas key; never part of a layer name. */
const RETRO_KEY_SEPARATOR = '|';
/** The 32-Bit shine sweeps across a sprite during this many animation frames of the 60 frame cycle. */
const SHINE_SWEEP_FRAMES = 24;
/** Distinct positions of the shine band over one sweep (one cached overlay each). */
const SHINE_STEPS = 12;
/** Half width of the fully lit shine band, as a fraction of the sprite size. */
const SHINE_CORE_HALF_WIDTH_RATIO = 0.09;
/** The soft edge of the band is this many times wider than its core. */
const SHINE_EDGE_FACTOR = 2;
/** Overlay alpha (0..255) of the band core and of its soft edge. */
const SHINE_CORE_ALPHA = 255;
const SHINE_EDGE_ALPHA = 110;
/** Bytes per RGBA pixel and offsets used when painting the shine overlay. */
const RGBA_BYTES = 4;
const RGBA_ALPHA_OFFSET = 3;
const OVERLAY_WHITE = 255;

/** Sprites, ramps and parameters the retro sprite path draws with right now. */
export interface RetroBlitSpriteStyle {
  readonly spec: SpriteStyleSpec;
  readonly ramps: RetroRamps;
  readonly source: SpriteSource;
}

/**
 * What the retro blit helpers read from the renderer. Every member is evaluated when the helper asks;
 * the two canvas maps are the renderer's own, shared by reference.
 */
export interface RetroBlitEnv {
  settings(): RenderSettings;
  /** Animation frame counter, 0 to 59. */
  animFrame(): number;
  themeId(): string;
  reducedMotion(): boolean;
  /** True when the active style paints effects. */
  effectsActive(): boolean;
  /** The sprites the active style draws with, or null when it has none. */
  spriteStyle(): RetroBlitSpriteStyle | null;
  /** Floor shadow extent in sprite pixels for the sprite style. */
  retroExtent(spec: SpriteStyleSpec): { depth: number; side: number };
  /** The context of the low resolution retro scene, once created. */
  retroSceneCtx(): CanvasRenderingContext2D | null;
  /** The canvas of a layer stack with its floor shadow; routed to the renderer so spies see the calls. */
  getRetroCanvas(layers: readonly RetroLayer[], shadowSignature: number): HTMLCanvasElement | null;
  /** Composed retro canvases, keyed by theme and layer stack. */
  readonly retroCanvases: Map<string, HTMLCanvasElement>;
  /** Shine overlays of 32-Bit items and blocks. */
  readonly retroShineCanvases: Map<string, HTMLCanvasElement>;
}

/** Animation phase shared by every animated retro tile. */
export function retroPhase(animFrame: number): number {
  return Math.floor(animFrame / RETRO_PHASE_TICKS) % RETRO_PHASE_COUNT;
}

/** Marks `map` entry `key` as the most recently used and drops the oldest entries over `maxEntries`. */
export function touchLru(
  env: RetroBlitEnv,
  map: Map<string, HTMLCanvasElement>,
  key: string,
  canvas: HTMLCanvasElement
): void {
  map.delete(key);
  map.set(key, canvas);
  if (map.size > env.settings().retroSpriteCacheMaxEntries) {
    const oldest = map.keys().next();
    if (!oldest.done) map.delete(oldest.value);
  }
}

/**
 * The canvas of a layer stack with the floor shadow of `shadowSignature` dithered on it, at the
 * tile size of the active sprite style, composed on first use. Null without a DOM.
 */
export function getRetroCanvas(
  env: RetroBlitEnv,
  layers: readonly RetroLayer[],
  shadowSignature: number
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const sprite = env.spriteStyle();
  if (!sprite) return null;
  const { spec } = sprite;
  const extent = env.retroExtent(spec);
  const key = [spec.id, env.themeId(), retroLayersKey(layers), shadowSignature, extent.depth].join(RETRO_KEY_SEPARATOR);
  const cached = env.retroCanvases.get(key);
  if (cached) {
    // Move to the end of the map: the first key is always the least recently used.
    env.retroCanvases.delete(key);
    env.retroCanvases.set(key, cached);
    return cached;
  }
  const pixels = composeRetroLayers(layers, sprite.ramps, spec, sprite.source);
  applyRetroShadow(pixels, spec.tileSize, shadowSignature, sprite.ramps, extent.depth, extent.side, spec);
  const canvas = canvasFromPixels(pixels, spec.tileSize);
  if (!canvas) return null;
  touchLru(env, env.retroCanvases, key, canvas);
  return canvas;
}

/** A square canvas holding the RGBA pixels; null when the canvas has no 2D context. */
export function canvasFromPixels(pixels: Uint8ClampedArray, size: number): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const cctx = canvas.getContext('2d');
  if (!cctx) return null;
  const image = cctx.createImageData(size, size);
  image.data.set(pixels);
  cctx.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Step of the shine sweep for the current animation frame, or -1 when no shine is drawn: the
 * style has no effects, the shine is off (quality, setting), motion is reduced, or the sweep rests.
 */
export function shineStep(env: RetroBlitEnv): number {
  if (!env.effectsActive() || env.reducedMotion() || env.settings().retro32ShineAlpha <= 0) return -1;
  if (env.animFrame() >= SHINE_SWEEP_FRAMES) return -1;
  return Math.floor((env.animFrame() * SHINE_STEPS) / SHINE_SWEEP_FRAMES);
}

/**
 * Overlay of one shine step over a layer stack: white where the diagonal band crosses an opaque
 * pixel, so the shine never leaves the sprite's outline. Composed on first use, then cached.
 */
export function getShineCanvas(
  env: RetroBlitEnv,
  layers: readonly RetroLayer[],
  step: number
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const sprite = env.spriteStyle();
  if (!sprite) return null;
  const { spec } = sprite;
  const key = [spec.id, env.themeId(), retroLayersKey(layers), 'shine', step].join(RETRO_KEY_SEPARATOR);
  const cached = env.retroShineCanvases.get(key);
  if (cached) {
    touchLru(env, env.retroShineCanvases, key, cached);
    return cached;
  }
  const size = spec.tileSize;
  const base = composeRetroLayers(layers, sprite.ramps, spec, sprite.source);
  const core = Math.max(1, Math.round(size * SHINE_CORE_HALF_WIDTH_RATIO));
  const edge = core * SHINE_EDGE_FACTOR;
  // The band centre runs along the diagonal x + y from before the first to past the last pixel.
  const travel = 2 * size + 2 * edge;
  const centre = -edge + (travel * step) / SHINE_STEPS;
  const overlay = new Uint8ClampedArray(base.length);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const o = (y * size + x) * RGBA_BYTES;
      if (base[o + RGBA_ALPHA_OFFSET] === 0) continue;
      const distance = Math.abs(x + y - centre);
      const alpha = distance <= core ? SHINE_CORE_ALPHA : distance <= edge ? SHINE_EDGE_ALPHA : 0;
      if (alpha === 0) continue;
      overlay[o] = OVERLAY_WHITE;
      overlay[o + 1] = OVERLAY_WHITE;
      overlay[o + 2] = OVERLAY_WHITE;
      overlay[o + RGBA_ALPHA_OFFSET] = alpha;
    }
  }
  const canvas = canvasFromPixels(overlay, size);
  if (!canvas) return null;
  touchLru(env, env.retroShineCanvases, key, canvas);
  return canvas;
}

/** Adds the shine sweep over a sprite already drawn on the retro scene (never on icons or the editor). */
export function drawRetroShine(
  env: RetroBlitEnv,
  ctx: CanvasRenderingContext2D,
  layers: readonly RetroLayer[],
  x: number,
  y: number,
  size: number
): void {
  if (ctx !== env.retroSceneCtx()) return;
  const step = shineStep(env);
  if (step < 0) return;
  const overlay = getShineCanvas(env, layers, step);
  if (!overlay) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = env.settings().retro32ShineAlpha;
  ctx.drawImage(overlay, x, y, size, size);
  ctx.restore();
}

/**
 * Draws a composed sprite on a tile rect with smoothing off, so its pixels stay square. The retro
 * scene context has smoothing off for good; any other context gets it for this blit only.
 */
export function blitRetro(
  env: RetroBlitEnv,
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  x: number,
  y: number,
  size: number
): void {
  if (ctx === env.retroSceneCtx()) {
    ctx.drawImage(canvas, x, y, size, size);
    return;
  }
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(canvas, x, y, size, size);
  ctx.restore();
}

export function drawRetroLayers(
  env: RetroBlitEnv,
  ctx: CanvasRenderingContext2D,
  layers: readonly RetroLayer[],
  x: number,
  y: number,
  size: number,
  shadowSignature: number = 0,
  shine: boolean = false
): void {
  if (layers.length === 0) return;
  const canvas = env.getRetroCanvas(layers, shadowSignature);
  if (!canvas) return;
  blitRetro(env, ctx, canvas, x, y, size);
  if (shine) drawRetroShine(env, ctx, layers, x, y, size);
}

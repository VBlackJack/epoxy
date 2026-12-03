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

import type { OverlayKind } from './styles/renderStyles';
import { RETRO_SPRITE_SIZE } from './retroSprites';
import type { RenderSettings } from './renderSettings';
import type { PixelArtEnv } from './pixelArtEnv';

/** Multiplier and increment of the generator that scatters the grain specks (Numerical Recipes LCG). */
const GRAIN_LCG_MULTIPLIER = 1664525;
const GRAIN_LCG_INCREMENT = 1013904223;
const GRAIN_LCG_MODULUS = 4294967296;
const GRAIN_SEED = 1;
/** Width in pixels of a grid line, and shortest distance between two scanlines. */
const OVERLAY_LINE_PX = 1;
const MIN_SCANLINE_PERIOD_PX = 2;
/** Width of the dark gap between LCD pixels, as a fraction of one retro dot. */
export const LCD_GAP_RATIO = 0.25;

/**
 * The two cached full-view textures drawn over the board: the retro LCD grid and the texture of a
 * Retro HD style. Each is painted once per size, zoom and colour on an offscreen canvas and blitted
 * every frame.
 */
export class StyleOverlayLayer {
  /** The LCD grid is painted once per size and scale, then blitted every frame. */
  private lcdGridCanvas: HTMLCanvasElement | null = null;
  private lcdGridKey = '';
  /** Texture a Retro HD style lays over the board, painted once per size and blitted every frame. */
  private overlayCanvas: HTMLCanvasElement | null = null;
  private overlayKey = '';

  constructor(private readonly env: PixelArtEnv) {}

  /** The cached style texture, or null when none has been painted. */
  get styleTexture(): HTMLCanvasElement | null {
    return this.overlayCanvas;
  }

  /**
   * Retro LCD look: dark gaps between screen pixels, one screen pixel being one sprite pixel of
   * the scaled-up scene, so the grid lines follow the pixels of the sprites.
   */
  drawLcdGrid(ctx: CanvasRenderingContext2D, spriteScale: number, settings: RenderSettings): void {
    const width = ctx.canvas.width;
    const height = ctx.canvas.height;
    const gap = Math.max(1, Math.round(spriteScale * LCD_GAP_RATIO));
    const colour = this.env.pal().lcdGrid;
    ctx.save();
    ctx.globalAlpha = settings.lcdGridAlpha;
    const key = `${width}|${height}|${spriteScale}|${gap}|${colour}`;
    if (key !== this.lcdGridKey || !this.lcdGridCanvas) {
      this.lcdGridKey = key;
      this.lcdGridCanvas = null;
      if (typeof document === 'undefined') {
        this.paintLcdGrid(ctx, width, height, spriteScale, gap, colour);
        ctx.restore();
        return;
      }
      const grid = document.createElement('canvas');
      grid.width = width;
      grid.height = height;
      const gctx = grid.getContext('2d');
      if (gctx) {
        this.paintLcdGrid(gctx, width, height, spriteScale, gap, colour);
        this.lcdGridCanvas = grid;
      }
    }
    if (this.lcdGridCanvas) ctx.drawImage(this.lcdGridCanvas, 0, 0);
    ctx.restore();
  }

  /**
   * Lays the texture of a Retro HD style over the board. It is painted once per size, zoom and
   * colour on an offscreen canvas and blitted every frame; without a DOM it is painted directly.
   * The lowest quality level skips it.
   */
  drawStyleOverlay(ctx: CanvasRenderingContext2D, kind: OverlayKind, styleId: string, tilePixelSize: number, settings: RenderSettings): void {
    const width = ctx.canvas.width;
    const height = ctx.canvas.height;
    const colour = this.overlayColour(kind);
    // The vignette and the grain do not depend on the zoom, the other textures follow the size of a tile.
    const zoomKey = kind === 'vignetteGrain' ? '' : tilePixelSize;
    const tuning = [
      settings.lcdGridAlpha, settings.overlayGridAlpha, settings.overlayGridDivisions, settings.overlayScanlineAlpha,
      settings.overlayScanlinesPerTile, settings.overlayVignetteAlpha, settings.overlayVignetteSteps,
      settings.vignetteInnerRatio, settings.overlayGrainAlpha, settings.overlayGrainDensity, settings.overlayGrainSizePx
    ].join(',');
    const key = `${styleId}|${kind}|${width}|${height}|${zoomKey}|${colour}|${tuning}`;
    if (key !== this.overlayKey || !this.overlayCanvas) {
      this.overlayKey = key;
      this.overlayCanvas = null;
      if (typeof document === 'undefined') {
        ctx.save();
        this.paintOverlay(ctx, kind, width, height, tilePixelSize, settings);
        ctx.restore();
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const octx = canvas.getContext('2d');
      if (octx) {
        this.paintOverlay(octx, kind, width, height, tilePixelSize, settings);
        this.overlayCanvas = canvas;
      }
    }
    if (this.overlayCanvas) ctx.drawImage(this.overlayCanvas, 0, 0);
  }

  /** Palette colour an overlay is painted with, which also tells the cached texture when to be repainted. */
  private overlayColour(kind: OverlayKind): string {
    const pal = this.env.pal();
    switch (kind) {
      case 'lcdDots':
        return pal.lcdGrid;
      case 'gridLines':
        return pal.overlayGridLine;
      case 'scanlines':
        return pal.overlayScanline;
      case 'vignetteGrain':
        return `${pal.vignetteShade}|${pal.overlayGrain}`;
    }
  }

  private paintOverlay(
    ctx: CanvasRenderingContext2D,
    kind: OverlayKind,
    width: number,
    height: number,
    tilePixelSize: number,
    settings: RenderSettings
  ): void {
    const pal = this.env.pal();
    switch (kind) {
      case 'lcdDots': {
        const spriteScale = tilePixelSize / RETRO_SPRITE_SIZE;
        const gap = Math.max(1, Math.round(spriteScale * LCD_GAP_RATIO));
        ctx.globalAlpha = settings.lcdGridAlpha;
        this.paintLcdGrid(ctx, width, height, spriteScale, gap, pal.lcdGrid);
        break;
      }
      case 'gridLines': {
        const spacing = tilePixelSize / Math.max(1, settings.overlayGridDivisions);
        ctx.globalAlpha = settings.overlayGridAlpha;
        ctx.fillStyle = pal.overlayGridLine;
        ctx.beginPath();
        for (let i = 0; i * spacing < width; i++) ctx.rect(Math.round(i * spacing), 0, OVERLAY_LINE_PX, height);
        for (let j = 0; j * spacing < height; j++) ctx.rect(0, Math.round(j * spacing), width, OVERLAY_LINE_PX);
        ctx.fill();
        break;
      }
      case 'scanlines': {
        const period = Math.max(MIN_SCANLINE_PERIOD_PX, Math.round(tilePixelSize / Math.max(1, settings.overlayScanlinesPerTile)));
        const thickness = Math.max(OVERLAY_LINE_PX, Math.floor(period / 2));
        ctx.globalAlpha = settings.overlayScanlineAlpha;
        ctx.fillStyle = pal.overlayScanline;
        ctx.beginPath();
        for (let y = 0; y < height; y += period) ctx.rect(0, y, width, thickness);
        ctx.fill();
        break;
      }
      case 'vignetteGrain': {
        this.paintVignetteRings(ctx, width, height, settings);
        this.paintGrain(ctx, width, height, settings);
        break;
      }
    }
  }

  /** Darkened corners as flat concentric frames, darkest on the outside, like a banded gradient. */
  private paintVignetteRings(ctx: CanvasRenderingContext2D, width: number, height: number, settings: RenderSettings): void {
    const steps = Math.max(1, Math.floor(settings.overlayVignetteSteps));
    const reach = (Math.min(width, height) / 2) * (1 - settings.vignetteInnerRatio);
    const thickness = reach / steps;
    ctx.fillStyle = this.env.pal().vignetteShade;
    for (let i = 0; i < steps; i++) {
      const inset = i * thickness;
      const innerW = width - 2 * inset;
      const innerH = height - 2 * inset;
      ctx.globalAlpha = (settings.overlayVignetteAlpha * (steps - i)) / steps;
      ctx.beginPath();
      ctx.rect(inset, inset, innerW, thickness);
      ctx.rect(inset, height - inset - thickness, innerW, thickness);
      ctx.rect(inset, inset + thickness, thickness, innerH - 2 * thickness);
      ctx.rect(width - inset - thickness, inset + thickness, thickness, innerH - 2 * thickness);
      ctx.fill();
    }
  }

  /** Light specks scattered over the view by a seeded generator, so the grain is the same every run. */
  private paintGrain(ctx: CanvasRenderingContext2D, width: number, height: number, settings: RenderSettings): void {
    const size = Math.max(1, settings.overlayGrainSizePx);
    const count = Math.floor(width * height * settings.overlayGrainDensity);
    let seed = GRAIN_SEED;
    const next = (): number => {
      seed = (seed * GRAIN_LCG_MULTIPLIER + GRAIN_LCG_INCREMENT) % GRAIN_LCG_MODULUS;
      return seed / GRAIN_LCG_MODULUS;
    };
    ctx.globalAlpha = settings.overlayGrainAlpha;
    ctx.fillStyle = this.env.pal().overlayGrain;
    ctx.beginPath();
    for (let i = 0; i < count; i++) ctx.rect(Math.floor(next() * width), Math.floor(next() * height), size, size);
    ctx.fill();
  }

  /** Fills the gap lines on the right and bottom edge of every sprite pixel. */
  private paintLcdGrid(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    spriteScale: number,
    gap: number,
    colour: string
  ): void {
    ctx.fillStyle = colour;
    ctx.beginPath();
    for (let i = 1; i * spriteScale - gap < width; i++) {
      ctx.rect(Math.round(i * spriteScale) - gap, 0, gap, height);
    }
    for (let j = 1; j * spriteScale - gap < height; j++) {
      ctx.rect(0, Math.round(j * spriteScale) - gap, width, gap);
    }
    ctx.fill();
  }
}

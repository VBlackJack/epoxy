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
 * The painted figure of a hero, handed to the character painter in place of its vector one, and the mark on the floor
 * that lets the player be found at a glance.
 */

import type { HeroSkinId } from '../../playerSkin';
import type { RasterFigure } from '../runeward/runewardCharacter';
import { UNIT } from '../runeward/runewardCharacterKit';
import type { RasterCells } from './atlasTypes';

/**
 * The ring under the player of the painted style, as fractions of the tile: an ellipse around the feet in a cool light
 * no floor of the four biomes has, over a dark rim so it also shows on the pale one.
 */
export const PLAYER_RING = {
  y: 0.84,
  rx: 0.4,
  ry: 0.16,
  width: 0.05,
  rim: 0.11,
  color: '#c9f6ff',
  rimColor: 'rgba(6, 18, 30, 0.7)'
} as const;

/** Draws the ring into the cell at (x, y); the figure goes over it. */
export function paintPlayerRing(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(x + size / 2, y + size * PLAYER_RING.y, size * PLAYER_RING.rx, size * PLAYER_RING.ry, 0, 0, Math.PI * 2);
  ctx.strokeStyle = PLAYER_RING.rimColor;
  ctx.lineWidth = Math.max(2, size * PLAYER_RING.rim);
  ctx.stroke();
  ctx.strokeStyle = PLAYER_RING.color;
  ctx.lineWidth = Math.max(1, size * PLAYER_RING.width);
  ctx.stroke();
  ctx.restore();
}

/** The cell that tells whether the sheet of a hero is usable. */
export function heroStandingCell(hero: HeroSkinId): string {
  return `${hero}_S0`;
}

/** The figure of `hero` for a character drawn `size` pixels wide; the cell is scaled once, at that size. */
export function heroFigure(cells: RasterCells, hero: HeroSkinId, size: number): RasterFigure {
  return (ctx, { dir, frame, tint }) => {
    ctx.save();
    ctx.scale(UNIT / size, UNIT / size);
    cells.draw(ctx, `${hero}_${dir}${frame}`, 0, 0, size, tint ? { tint } : {});
    ctx.restore();
  };
}

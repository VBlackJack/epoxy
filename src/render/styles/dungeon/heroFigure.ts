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

/** The painted figure of a hero, handed to the character painter in place of its vector one. */

import type { HeroSkinId } from '../../playerSkin';
import type { RasterFigure } from '../runeward/runewardCharacter';
import { UNIT } from '../runeward/runewardCharacterKit';
import type { RasterCells } from './atlasTypes';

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

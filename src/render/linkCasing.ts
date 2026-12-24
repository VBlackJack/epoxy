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

/** The dark casing stroked under the light lines of the link and path overlays, on boards too light to show them. */

import type { LinkCasing } from './styles/painted/kitTypes';

/**
 * Strokes the current path, first in the casing colour and wider when there is a casing, with the same dashes and
 * opacity; the stroke colour and width are as before afterwards. Without a casing this is a plain stroke.
 */
export function strokeCased(ctx: CanvasRenderingContext2D, casing: LinkCasing | undefined, tileSize: number): void {
  if (casing) {
    const color = ctx.strokeStyle;
    const width = ctx.lineWidth;
    ctx.strokeStyle = casing.color;
    ctx.lineWidth = width + tileSize * casing.extraWidthTile;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
  }
  ctx.stroke();
}

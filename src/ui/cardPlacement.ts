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

/** A rectangle in client pixels. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type CardSide = 'top' | 'bottom' | 'left' | 'right';

export interface CardPlacement {
  side: CardSide;
  /** Room between the kept cell and the edge of the overlay on that side. */
  space: number;
}

/** Narrowest card that stays readable beside the cell. */
const MIN_SIDE_CARD_PX = 170;
/** Step of the search of a cell on the canvas, well under the smallest tile drawn. */
const SAMPLE_STEP_PX = 6;

/** Where a grid cell shows on the canvas, found through the renderer's own screen to grid mapping; null when it is off screen. */
export function cellBox(
  canvas: Box,
  cell: { x: number; y: number },
  toGrid: (clientX: number, clientY: number) => { x: number; y: number } | null
): Box | null {
  const half = SAMPLE_STEP_PX / 2;
  const box: Box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (let y = canvas.top + half; y < canvas.bottom; y += SAMPLE_STEP_PX) {
    for (let x = canvas.left + half; x < canvas.right; x += SAMPLE_STEP_PX) {
      const at = toGrid(x, y);
      if (!at || at.x !== cell.x || at.y !== cell.y) continue;
      box.left = Math.min(box.left, x - half);
      box.top = Math.min(box.top, y - half);
      box.right = Math.max(box.right, x + half);
      box.bottom = Math.max(box.bottom, y + half);
    }
  }
  return box.right > box.left ? box : null;
}

/** True while the corners of a box found by `cellBox`, one search step inside it, still show the cell. */
export function cellStillAt(
  box: Box,
  cell: { x: number; y: number },
  toGrid: (clientX: number, clientY: number) => { x: number; y: number } | null
): boolean {
  return [box.left + SAMPLE_STEP_PX, box.right - SAMPLE_STEP_PX].every((x) =>
    [box.top + SAMPLE_STEP_PX, box.bottom - SAMPLE_STEP_PX].every((y) => {
      const at = toGrid(x, y);
      return at !== null && at.x === cell.x && at.y === cell.y;
    })
  );
}

/**
 * The side of the overlay the card goes to so that it leaves the cell in view: the roomier of top and bottom,
 * or beside the cell when neither half can hold the card and a side can.
 */
export function placeCard(overlay: Box, cell: Box, cardHeight: number, gap: number): CardPlacement {
  const above = cell.top - overlay.top - 2 * gap;
  const below = overlay.bottom - cell.bottom - 2 * gap;
  const vertical: CardPlacement = below >= above ? { side: 'bottom', space: below } : { side: 'top', space: above };
  if (vertical.space >= cardHeight) return vertical;
  const before = cell.left - overlay.left - 2 * gap;
  const after = overlay.right - cell.right - 2 * gap;
  const beside: CardPlacement = after >= before ? { side: 'right', space: after } : { side: 'left', space: before };
  return beside.space >= MIN_SIDE_CARD_PX ? beside : vertical;
}

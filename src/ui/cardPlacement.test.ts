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

import { describe, expect, it } from 'vitest';
import { cellBox, cellStillAt, placeCard } from './cardPlacement';

const BOARD = { left: 0, top: 0, right: 600, bottom: 400 };

describe('where the death card goes', () => {
  it('takes the half that does not hold the fatal cell', () => {
    expect(placeCard(BOARD, { left: 100, top: 40, right: 140, bottom: 80 }, 140, 6).side).toBe('bottom');
    expect(placeCard(BOARD, { left: 100, top: 300, right: 140, bottom: 340 }, 140, 6).side).toBe('top');
  });

  it('goes beside the cell when neither half can hold it', () => {
    expect(placeCard(BOARD, { left: 100, top: 180, right: 140, bottom: 220 }, 200, 6)).toEqual({ side: 'right', space: 448 });
  });

  it('keeps the roomier half when there is no room beside either', () => {
    expect(placeCard({ ...BOARD, right: 300 }, { left: 130, top: 120, right: 170, bottom: 160 }, 300, 6).side).toBe('bottom');
  });

  it('finds the box of a cell through the screen to grid mapping, or nothing when it is off screen', () => {
    const toGrid = (x: number, y: number): { x: number; y: number } => ({ x: Math.floor(x / 60), y: Math.floor(y / 60) });
    const box = cellBox({ left: 0, top: 0, right: 300, bottom: 300 }, { x: 2, y: 1 }, toGrid);
    expect(box).toEqual({ left: 120, top: 60, right: 180, bottom: 120 });
    expect(cellBox({ left: 0, top: 0, right: 100, bottom: 100 }, { x: 9, y: 9 }, toGrid)).toBeNull();
  });

  it('tells when the camera moved the cell out of the box it was found in', () => {
    const at = (shift: number) => (x: number, y: number) => ({ x: Math.floor((x + shift) / 60), y: Math.floor(y / 60) });
    const box = { left: 120, top: 60, right: 180, bottom: 120 };
    expect(cellStillAt(box, { x: 2, y: 1 }, at(0))).toBe(true);
    expect(cellStillAt(box, { x: 2, y: 1 }, at(30))).toBe(false);
    expect(cellStillAt(box, { x: 2, y: 1 }, () => null)).toBe(false);
  });
});

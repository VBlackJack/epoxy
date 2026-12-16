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

/** A no-sign on a force floor is drawn small, in a corner, so the chevron stays visible; elsewhere it is unchanged. */

import { beforeAll, describe, expect, it } from 'vitest';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { FORCE_FLOOR_SIGN_MARGIN_TILE, FORCE_FLOOR_SIGN_SCALE, forceFloorSignBox, isForceFloorTile } from './forceFloorSign';
import { PixelRenderer } from './PixelRenderer';

const TILE_PX = 40;
const ORIGIN_X = 80;
const ORIGIN_Y = 120;
const SIGN_ID = 'no_sign_boots_force';
const FLOOR_ID = 'floor';

describe('no-sign over a force floor', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('recognises every force floor and nothing else', () => {
    const forceIds = Object.keys(ConfigRegistry.getTiles().tiles).filter((id) => id.startsWith('force_'));
    expect(forceIds.length).toBeGreaterThan(0);
    for (const id of forceIds) expect(isForceFloorTile(id), id).toBe(true);
    expect(isForceFloorTile(FLOOR_ID)).toBe(false);
    expect(isForceFloorTile(null)).toBe(false);
  });

  it('puts the smaller sign inside the tile, in its lower right corner', () => {
    const box = forceFloorSignBox(ORIGIN_X, ORIGIN_Y, TILE_PX);
    expect(box.size).toBeCloseTo(TILE_PX * FORCE_FLOOR_SIGN_SCALE);
    expect(box.x + box.size).toBeCloseTo(ORIGIN_X + TILE_PX * (1 - FORCE_FLOOR_SIGN_MARGIN_TILE));
    expect(box.y + box.size).toBeCloseTo(ORIGIN_Y + TILE_PX * (1 - FORCE_FLOOR_SIGN_MARGIN_TILE));
  });

  it('draws the sign in the corner box on a force floor and at full size elsewhere', () => {
    const renderer = new PixelRenderer();
    const ctx = new Proxy({}, { get: () => () => undefined, set: () => true }) as unknown as CanvasRenderingContext2D;
    const calls: number[][] = [];
    const original = renderer.drawItem.bind(renderer);
    renderer.drawItem = (c, id, x, y, size, onForce) => {
      calls.push([x, y, size]);
      original(c, id, x, y, size, onForce);
    };
    renderer.drawItem(ctx, SIGN_ID, ORIGIN_X, ORIGIN_Y, TILE_PX, true);
    const box = forceFloorSignBox(ORIGIN_X, ORIGIN_Y, TILE_PX);
    expect(calls[0]).toEqual([ORIGIN_X, ORIGIN_Y, TILE_PX]);
    expect(calls[1]).toEqual([box.x, box.y, box.size]);
    calls.length = 0;
    renderer.drawItem(ctx, SIGN_ID, ORIGIN_X, ORIGIN_Y, TILE_PX, false);
    renderer.drawItem(ctx, SIGN_ID, ORIGIN_X, ORIGIN_Y, TILE_PX);
    expect(calls.every(([x, y, size]) => x === ORIGIN_X && y === ORIGIN_Y && size === TILE_PX)).toBe(true);
  });
});

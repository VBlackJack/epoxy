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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { PixelRenderer } from './PixelRenderer';
import { DEFAULT_RENDER_SETTINGS } from './renderSettings';

type GetSprite = (
  key: string,
  width: number,
  height: number,
  pad: number,
  paint: (sctx: unknown, origin: number) => void
) => unknown;

interface Internals {
  sprites: Map<string, unknown>;
  getSprite: GetSprite;
}

describe('PixelRenderer sprite cache eviction', () => {
  beforeEach(() => {
    loadTestConfigs();
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => ({}) })
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('evicts the oldest entry, stays bounded and keeps the rest without repainting', () => {
    const limit = DEFAULT_RENDER_SETTINGS.spriteCacheMaxEntries;
    const renderer = new PixelRenderer();
    const internals = renderer as unknown as Internals;
    const get = (key: string, paint: () => void = () => undefined): unknown =>
      internals.getSprite.call(renderer, key, 4, 4, 0, paint);

    for (let i = 0; i <= limit; i++) {
      get(`k${i}`);
      expect(internals.sprites.size).toBeLessThanOrEqual(limit);
    }

    expect(internals.sprites.size).toBe(limit);
    expect(internals.sprites.has('k0')).toBe(false);
    expect(internals.sprites.has('k1')).toBe(true);
    expect(internals.sprites.has(`k${limit}`)).toBe(true);

    const paint = vi.fn();
    get('k1', paint);
    get(`k${limit}`, paint);
    expect(paint).not.toHaveBeenCalled();
    expect(internals.sprites.size).toBe(limit);
  });
});

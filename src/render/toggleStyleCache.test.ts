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
import { PixelRenderer } from './PixelRenderer';
import { RUNEWARD_PARCHMENT_STYLE_ID, RUNEWARD_STYLE_ID } from './styles/renderStyles';

describe('PixelRenderer.toggleStyle', () => {
  it('clears the Runeward cache when moving between the two Runeward variants', () => {
    const renderer = new PixelRenderer();
    renderer.setStyle(RUNEWARD_STYLE_ID);
    const cache = new Map<string, unknown>([['monster', 1]]);
    (renderer as unknown as { runewardCache: Map<string, unknown> }).runewardCache = cache;

    const next = renderer.toggleStyle();

    expect(next).toBe(renderer.getStyle());
    expect(next).not.toBe(RUNEWARD_STYLE_ID);
    expect(cache.size).toBe(0);
  });

  it('keeps the parchment id reachable by setStyle after a toggle', () => {
    const renderer = new PixelRenderer();
    renderer.setStyle(RUNEWARD_PARCHMENT_STYLE_ID);
    expect(renderer.getStyle()).toBe(RUNEWARD_PARCHMENT_STYLE_ID);
  });
});

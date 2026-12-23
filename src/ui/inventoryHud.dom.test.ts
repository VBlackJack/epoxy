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

// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import type { PixelRenderer } from '../render/PixelRenderer';
import { InventoryHud, InventoryHudHost } from './inventoryHud';

describe('InventoryHud icons', () => {
  it('draws every item without the floor plate, on the slot colour', () => {
    const renderIconToDataUrl = vi.fn<PixelRenderer['renderIconToDataUrl']>(() => 'data:,');
    const renderer = { renderIconToDataUrl } as unknown as PixelRenderer;
    new InventoryHud({ renderer: () => renderer } as unknown as InventoryHudHost).rebuildHudIcons();
    expect(renderIconToDataUrl.mock.calls.length).toBeGreaterThan(4);
    for (const [kind, , , plate] of renderIconToDataUrl.mock.calls) {
      expect(kind).toBe('item');
      expect(plate).toBe(false);
    }
  });
});

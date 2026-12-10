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

/** The editor paints and copies the empty no-sign and the no-sign of the helmet, and offers them in the no-sign palette family. */

import { beforeEach, describe, expect, it } from 'vitest';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { HELMET_ITEM_ID, NO_SIGN_EMPTY_ID, NO_SIGN_ITEM_PREFIX } from '../core/coreConstants';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { nextBrushTile } from './brushCycle';
import type { EditorMap } from './editorDocument';
import { paintItem } from './mapEdits';
import { VARIANT_FAMILY, familyMembers, variantFamilyOf } from './paletteVariants';
import { extractClip, pasteClip } from './selectionEdits';

const SIZE = 7;
const SOURCE = { x: 2, y: 2 };
const TARGET = { x: 4, y: 4 };
const HELMET_SIGN = `${NO_SIGN_ITEM_PREFIX}${HELMET_ITEM_ID}`;
const ITEMS = 'items';

function bordered(): EditorMap {
  const terrain: string[][] = [];
  const items: (string | null)[][] = [];
  for (let y = 0; y < SIZE; y++) {
    terrain.push([]);
    items.push([]);
    for (let x = 0; x < SIZE; x++) {
      terrain[y].push(x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1 ? 'wall' : 'floor');
      items[y].push(null);
    }
  }
  return { terrain, items, entities: [], trapLinks: [], cloneLinks: [], playerStart: { x: 1, y: 1, dir: 'S' } };
}

beforeEach(() => {
  loadTestConfigs();
});

describe('the empty no-sign and the helmet no-sign in the editor', () => {
  it.each([NO_SIGN_EMPTY_ID, HELMET_SIGN])('paints %s on the item layer and keeps the id through a copy', (id) => {
    const painted = paintItem(bordered(), SOURCE.x, SOURCE.y, id);
    expect(painted.changed).toBe(true);
    expect(painted.map.items[SOURCE.y][SOURCE.x]).toBe(id);
    const clip = extractClip(painted.map, { x: SOURCE.x, y: SOURCE.y, width: 1, height: 1 }, false);
    const pasted = pasteClip(painted.map, clip, TARGET.x, TARGET.y, 'epoxy');
    expect(pasted.map.items[TARGET.y][TARGET.x]).toBe(id);
  });

  it('offers both in the no-sign palette family, in the items tab, after the older signs', () => {
    const tiles = ConfigRegistry.getTiles().tiles;
    for (const id of [NO_SIGN_EMPTY_ID, HELMET_SIGN]) {
      expect(tiles[id].category, id).toBe(ITEMS);
      expect(variantFamilyOf(tiles[id]), id).toBe(VARIANT_FAMILY.noSign);
    }
    const members = familyMembers(tiles, VARIANT_FAMILY.noSign, ITEMS).map((tile) => tile.id);
    expect(members).toContain(NO_SIGN_EMPTY_ID);
    expect(members).toContain(HELMET_SIGN);
    // The rotate key walks the family and reaches the empty sign.
    const last = members[members.length - 1];
    expect(nextBrushTile(tiles[last], tiles)?.id).toBe(members[0]);
    expect(nextBrushTile(tiles[HELMET_SIGN], tiles)?.id).toBe(members[members.indexOf(HELMET_SIGN) + 1]);
  });

  it('names no item itself and cannot be picked up, as the helmet sign names the helmet', () => {
    const tiles = ConfigRegistry.getTiles().tiles;
    expect(tiles[NO_SIGN_EMPTY_ID].forbiddenItem).toBeUndefined();
    expect(tiles[NO_SIGN_EMPTY_ID].collectible).toBeUndefined();
    expect(tiles[HELMET_SIGN].forbiddenItem).toBe(HELMET_ITEM_ID);
  });
});

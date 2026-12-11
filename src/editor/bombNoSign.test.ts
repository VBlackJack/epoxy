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

/** The editor paints and copies the no-sign over a bomb, and offers it in the no-sign palette family. */

import { beforeEach, describe, expect, it } from 'vitest';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { NO_SIGN_BOMB_ID } from '../core/coreConstants';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { nextBrushTile } from './brushCycle';
import type { EditorMap } from './editorDocument';
import { paintItem } from './mapEdits';
import { VARIANT_FAMILY, familyMembers, variantFamilyOf } from './paletteVariants';
import { extractClip, pasteClip } from './selectionEdits';

const SIZE = 7;
const SOURCE = { x: 2, y: 2 };
const TARGET = { x: 4, y: 4 };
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

describe('the no-sign over a bomb in the editor', () => {
  it('paints on the item layer and keeps the id through a copy', () => {
    const painted = paintItem(bordered(), SOURCE.x, SOURCE.y, NO_SIGN_BOMB_ID);
    expect(painted.changed).toBe(true);
    expect(painted.map.items[SOURCE.y][SOURCE.x]).toBe(NO_SIGN_BOMB_ID);
    const clip = extractClip(painted.map, { x: SOURCE.x, y: SOURCE.y, width: 1, height: 1 }, false);
    const pasted = pasteClip(painted.map, clip, TARGET.x, TARGET.y, 'epoxy');
    expect(pasted.map.items[TARGET.y][TARGET.x]).toBe(NO_SIGN_BOMB_ID);
  });

  it('is offered in the no-sign palette family, in the items tab, and the rotate key reaches it', () => {
    const tiles = ConfigRegistry.getTiles().tiles;
    expect(tiles[NO_SIGN_BOMB_ID].category).toBe(ITEMS);
    expect(variantFamilyOf(tiles[NO_SIGN_BOMB_ID])).toBe(VARIANT_FAMILY.noSign);
    const members = familyMembers(tiles, VARIANT_FAMILY.noSign, ITEMS).map((tile) => tile.id);
    expect(members).toContain(NO_SIGN_BOMB_ID);
    expect(nextBrushTile(tiles[members[members.length - 1]], tiles)?.id).toBe(members[0]);
    if (members.indexOf(NO_SIGN_BOMB_ID) < members.length - 1) {
      expect(nextBrushTile(tiles[NO_SIGN_BOMB_ID], tiles)?.id).toBe(members[members.indexOf(NO_SIGN_BOMB_ID) + 1]);
    }
  });
});

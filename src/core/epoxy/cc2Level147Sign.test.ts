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

/**
 * CC2 engine, level 147: a no-sign over a bomb (the tile no_sign_bomb, pack format 21). The bomb behaves as a bomb; when a block, a
 * monster or the level start sets it off, Lexy removes the bomb and keeps the sign on its own layer (tiletypes.js bomb, no_sign), so
 * the sign stays and takes the first item dropped on it; a blast of dynamite clears every layer of the cell, the sign too
 * (tiletypes.js 3128). Played on the Lexy lanes of src/core/epoxy/__fixtures__/cc2-lanes (prefix l147_sign_).
 *
 * tick() call k plays the Lexy tic k - 1, so "after N calls" is the end of Lexy tic N - 1. Every value is read from the Lexy run of the
 * lane named beside it (steam-strict), not from the engine.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ConfigRegistry } from '../../config/ConfigRegistry';
import {
  PACK_JSON_FORMAT,
  PACK_JSON_VERSION_V20,
  PACK_JSON_VERSION_V21,
  PACK_JSON_VERSION_V21_IDS
} from '../../config/constants';
import en from '../../locales/en.json';
import fr from '../../locales/fr.json';
import { parsePackJson, serializePack } from '../../packs/packJson';
import { loadCc2Lane } from '../../test/cc2LaneFixture';
import { ROOM_ROW, room } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { BOMB_ITEM_ID, DYNAMITE_ITEM_ID, NO_SIGN_BOMB_ID, NO_SIGN_EMPTY_ID, NO_SIGN_ITEM_IDS, noSignVariantOf, spentBombItem } from '../coreConstants';
import { GameEngine } from '../GameEngine';
import { isCharacterContentTileId } from '../RulesetFeatures';
import type { CompiledLevel, Direction } from '../types';
import type { EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const SEED = 0;
const START: Direction = 'N';
const PREFIX = 'l147_sign_';
const NO_SIGN_DYNAMITE = 'no_sign_dynamite';
const DYNAMITE_LIT = 'dynamite_lit';
const FIRE = 'fire';
const BLOCK = 'dirt_block';
const GLIDER = 'glider';
type Cell = [number, number];

/** What the player does in a Lexy tic: a direction pressed, a drop. */
type Press = Direction | 'drop';

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

/** The inputs of a lane, by Lexy tic: held directions and single presses, as the lane was recorded. */
function inputsOf(spec: ReadonlyArray<readonly [number, number, Press]>): Map<number, Press> {
  const map = new Map<number, Press>();
  for (const [from, to, press] of spec) for (let t = from; t <= to; t++) map.set(t, press);
  return map;
}

/** Loads a lane; the bomb of each listed cell lies under a no-sign, which the test puts there (the lane holds the bomb and the sign of Lexy). */
async function load(lane: string, signed: readonly Cell[]): Promise<GameEngine> {
  const level = await loadCc2Lane(lane, PREFIX);
  for (const [x, y] of signed) {
    expect(level.items[y][x], `${lane} ${x},${y}`).toBe(BOMB_ITEM_ID);
    level.items[y][x] = NO_SIGN_BOMB_ID;
  }
  const engine = new GameEngine();
  engine.loadLevel(level, SEED);
  engine.setReplayForceStart(START);
  return engine;
}

/** Plays the calls `from` + 1 to `calls`; the input of Lexy tic t is given before call t + 1. */
function play(engine: GameEngine, inputs: Map<number, Press>, calls: number, from = 0): void {
  for (let call = from + 1; call <= calls; call++) {
    const press = inputs.get(call - 1);
    if (press === 'drop') engine.dropItem(null);
    else if (press !== undefined) engine.attemptPlayerMoveHeld([press]);
    engine.tick();
  }
}

const itemAt = (engine: GameEngine, [x, y]: Cell): string | null => world(engine).items[y][x];
const playerCell = (engine: GameEngine): Cell => [engine.getPlayer().x, engine.getPlayer().y];
const has = (engine: GameEngine, type: string): boolean => engine.getEntities().some((e) => e.type === type);
const NONE = new Map<number, Press>();

describe('CC2 level 147: a no-sign over a bomb that a block sets off (Lexy lane l147_sign_block)', () => {
  const CELL: Cell = [6, 5];
  // The player takes the dynamite (3,5), pushes the block (4,5) east onto the bomb, walks in when the blast is over and sets the dynamite down.
  const INPUTS = inputsOf([[0, 17, 'E'], [21, 21, 'drop'], [22, 40, 'E']]);

  it('keeps the sign when the block is destroyed, and holds the player out as long as the blast lasts', async () => {
    const engine = await load('block', [CELL]);
    // Lexy: tic 8 the block is on the bomb (6,5), tic 11 still; tic 12 the block and the bomb are gone, the sign stays.
    play(engine, INPUTS, 12);
    expect(itemAt(engine, CELL)).toBe(NO_SIGN_BOMB_ID);
    expect(has(engine, BLOCK)).toBe(true);
    play(engine, INPUTS, 13, 12);
    expect(itemAt(engine, CELL)).toBe(NO_SIGN_EMPTY_ID);
    expect(has(engine, BLOCK)).toBe(false);
    // Lexy: the player stays at (5,5) through tic 16 and stands at (6,5) from tic 17.
    play(engine, INPUTS, 17, 13);
    expect(playerCell(engine)).toEqual([5, 5]);
    play(engine, INPUTS, 18, 17);
    expect(playerCell(engine)).toEqual(CELL);
  });

  it('takes the dynamite set down on the sign for good, unlit (tic 21 on)', async () => {
    const engine = await load('block', [CELL]);
    play(engine, INPUTS, 21);
    expect(itemAt(engine, CELL)).toBe(NO_SIGN_EMPTY_ID);
    play(engine, INPUTS, 22, 21);
    // Lexy: tic 21 the dynamite lies under the sign on the cell the player stands on; he leaves at tic 22 and it never lights.
    expect(itemAt(engine, CELL)).toBe(NO_SIGN_DYNAMITE);
    play(engine, INPUTS, 101, 22);
    expect(itemAt(engine, CELL)).toBe(NO_SIGN_DYNAMITE);
    expect(world(engine).litCharges).toEqual([]);
    expect(world(engine).items.flat()).not.toContain(DYNAMITE_LIT);
    expect(playerCell(engine)).toEqual([11, 5]);
  });
});

describe('CC2 level 147: a no-sign over a bomb that a monster or the level start sets off', () => {
  it('keeps the sign when a glider walks onto it (Lexy lane l147_sign_monster)', async () => {
    const engine = await load('monster', [[6, 5]]);
    // Lexy: tic 8 the glider steps onto the bomb, tic 12 it is gone and the sign stays.
    play(engine, NONE, 12);
    expect(itemAt(engine, [6, 5])).toBe(NO_SIGN_BOMB_ID);
    play(engine, NONE, 13, 12);
    expect(has(engine, GLIDER)).toBe(false);
    expect(itemAt(engine, [6, 5])).toBe(NO_SIGN_EMPTY_ID);
    play(engine, NONE, 60, 13);
    expect(itemAt(engine, [6, 5])).toBe(NO_SIGN_EMPTY_ID);
  });

  it('keeps the sign when a block and a glider stand on it at the start (Lexy lane l147_sign_load)', async () => {
    const engine = await load('load', [[4, 3], [8, 3]]);
    // Lexy: tic 0 both are gone and both signs stay.
    play(engine, NONE, 1);
    expect(has(engine, BLOCK)).toBe(false);
    expect(has(engine, GLIDER)).toBe(false);
    expect(itemAt(engine, [4, 3])).toBe(NO_SIGN_EMPTY_ID);
    expect(itemAt(engine, [8, 3])).toBe(NO_SIGN_EMPTY_ID);
    play(engine, NONE, 30, 1);
    expect(itemAt(engine, [4, 3])).toBe(NO_SIGN_EMPTY_ID);
    expect(itemAt(engine, [8, 3])).toBe(NO_SIGN_EMPTY_ID);
  });
});

describe('CC2 level 147: a no-sign over a bomb that the player walks onto (Lexy lane l147_sign_player)', () => {
  it('kills him when his step ends and keeps the sign', async () => {
    const engine = await load('player', [[4, 5]]);
    const inputs = inputsOf([[0, 12, 'E']]);
    // Lexy: tic 4 he steps onto the bomb, tic 8 his step ends: he dies, the bomb is gone and the sign stays.
    play(engine, inputs, 8);
    expect(engine.getPlayer().alive).toBe(true);
    expect(itemAt(engine, [4, 5])).toBe(NO_SIGN_BOMB_ID);
    play(engine, inputs, 9, 8);
    expect(engine.getPlayer().alive).toBe(false);
    expect(itemAt(engine, [4, 5])).toBe(NO_SIGN_EMPTY_ID);
  });
});

describe('CC2 level 147: a blast of dynamite clears the bomb and its sign (Lexy lane l147_sign_blast)', () => {
  // The player takes the dynamite (3,5), sets it down at (3,5) at tic 8 and walks south three cells; the signed bomb is at (5,5).
  const INPUTS = inputsOf([[0, 0, 'E'], [8, 8, 'drop'], [9, 9, 'S'], [13, 13, 'S'], [17, 17, 'S']]);

  it('leaves no sign behind', async () => {
    const engine = await load('blast', [[5, 5]]);
    // Lexy: tic 93 the dynamite still burns at (3,5) and the signed bomb is there; tic 94 it blasts, from tic 100 the cell is clear.
    play(engine, INPUTS, 94);
    expect(itemAt(engine, [5, 5])).toBe(NO_SIGN_BOMB_ID);
    play(engine, INPUTS, 120, 94);
    expect(itemAt(engine, [5, 5])).toBeNull();
    expect(world(engine).terrain[5][3]).toBe(FIRE);
    expect(playerCell(engine)).toEqual([3, 8]);
  });
});

describe('CC2 level 147: what the sign over a bomb is', () => {
  it('is a bomb that spends into the empty sign, and only the sign over a bomb', () => {
    expect(spentBombItem(NO_SIGN_BOMB_ID)).toBe(NO_SIGN_EMPTY_ID);
    expect(spentBombItem(BOMB_ITEM_ID)).toBeNull();
    expect(spentBombItem('green_bomb')).toBeNull();
    expect(spentBombItem(null)).toBeNull();
    const tile = ConfigRegistry.getTile(NO_SIGN_BOMB_ID);
    expect(tile.hazard).toBe('bomb');
    expect(tile.layer).toBe('item');
    expect(tile.forbiddenItem).toBeUndefined();
    // It names no item: no item turns an empty sign into it, and a player cannot be barred by it.
    expect(NO_SIGN_ITEM_IDS).not.toContain(BOMB_ITEM_ID);
    expect(noSignVariantOf(BOMB_ITEM_ID)).toBeUndefined();
    expect(noSignVariantOf(DYNAMITE_ITEM_ID)).toBe(NO_SIGN_DYNAMITE);
  });

  it('is named in English and French and counts as CC2 character content', () => {
    for (const locale of [en, fr] as unknown as Array<{ tiles: Record<string, { name: string; desc: { label: string } }> }>) {
      expect(locale.tiles[NO_SIGN_BOMB_ID].name).toBeTruthy();
      expect(locale.tiles[NO_SIGN_BOMB_ID].desc.label).toBeTruthy();
    }
    expect(isCharacterContentTileId(NO_SIGN_BOMB_ID)).toBe(true);
  });
});

describe('CC2 level 147: pack format 21', () => {
  const PACK_NOW = 1_700_000_000_000;
  const signRoom = (): CompiledLevel => room({ mode: 'cc2', items: { [`4,${ROOM_ROW}`]: NO_SIGN_BOMB_ID } });

  it('writes a level holding the sign over a bomb as format 21 and reads it back', () => {
    const text = serializePack('Signs', [signRoom()]);
    expect((JSON.parse(text) as { version: number }).version).toBe(PACK_JSON_VERSION_V21);
    expect(PACK_JSON_VERSION_V21).toBe(21);
    expect(PACK_JSON_VERSION_V21_IDS.has(NO_SIGN_BOMB_ID)).toBe(true);
    const read = parsePackJson(text, ConfigRegistry.getLevelSizeBounds(), new Set<string>(), () => PACK_NOW);
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.levels[0].items[ROOM_ROW][4]).toBe(NO_SIGN_BOMB_ID);
  });

  it('keeps a level with an older sign in an older format', () => {
    const level = room({ mode: 'cc2', items: { [`4,${ROOM_ROW}`]: NO_SIGN_EMPTY_ID } });
    expect((JSON.parse(serializePack('Signs', [level])) as { version: number }).version).toBe(PACK_JSON_VERSION_V20);
  });

  it('is refused by a build that reads format 20 at most', async () => {
    const text = serializePack('Signs', [signRoom()]);
    expect((JSON.parse(text) as { format: string }).format).toBe(PACK_JSON_FORMAT);
    vi.resetModules();
    vi.doMock('../../config/constants', async (importOriginal) => ({
      ...(await importOriginal<typeof import('../../config/constants')>()),
      PACK_JSON_MAX_VERSION: PACK_JSON_VERSION_V20
    }));
    try {
      const older = await import('../../packs/packJson');
      expect(older.parsePackJson(text, ConfigRegistry.getLevelSizeBounds(), new Set<string>(), () => PACK_NOW)).toEqual({
        ok: false,
        error: 'version'
      });
    } finally {
      vi.doUnmock('../../config/constants');
      vi.resetModules();
    }
  });
});

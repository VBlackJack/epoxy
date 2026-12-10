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
 * CC2 rules 71: a no-sign over no item (the empty no-sign) bars nobody and takes nothing; the first item dropped on it turns it into
 * the sign of that item for good (Lexy tiletypes.js no_sign.blocks reads the item of the cell), and a yellow pad under any no-sign is
 * never taken (Lexy game.js attempt_take, item_modifier ignore). CC2LP1 169 needs it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ConfigRegistry } from '../../config/ConfigRegistry';
import {
  PACK_JSON_FORMAT,
  PACK_JSON_VERSION_V19,
  PACK_JSON_VERSION_V20,
  PACK_JSON_VERSION_V20_IDS
} from '../../config/constants';
import en from '../../locales/en.json';
import fr from '../../locales/fr.json';
import { parsePackJson, serializePack } from '../../packs/packJson';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room } from '../../test/cc2Room';
import {
  DYNAMITE_ITEM_ID,
  HELMET_ITEM_ID,
  NO_SIGN_EMPTY_ID,
  NO_SIGN_ITEM_IDS,
  NO_SIGN_ITEM_PREFIX,
  noSignVariantOf
} from '../coreConstants';
import { GameEngine } from '../GameEngine';
import { isCharacterContentTileId } from '../RulesetFeatures';
import type { CompiledLevel, EntityPlacement } from '../types';
import { canMonsterEnter, monsterPicksUp } from './epoxyMonsters';
import { teleportEntity } from './epoxyTeleports';
import type { EpoxyContext, EpoxyWorld } from './epoxyWorld';

const EMPTY = NO_SIGN_EMPTY_ID;
const ICE_BOOTS = 'boots_ice';
const ICE_SIGN = 'no_sign_boots_ice';
const RED_KEY = 'key_red';
const RED_SIGN = 'no_sign_key_red';
const BALL = 'hurl_stone';
const POCKET_GATE = 'pocket_gate';
const DIRT_BLOCK = 'dirt_block';
const PLAYER_X = 2;
const SIGN_X = PLAYER_X + 1;
const FAR_X = 9;
const MAX_WAIT_TICKS = 40;
const SETTLE_TICKS = 12;
const FUSE_TICKS = 85;
/** A rolling ball takes four ticks per cell: after twelve ticks it stands two cells past the sign. */
const BALL_TICKS = 12;
const BALL_CELL_AFTER = SIGN_X + 4;
const SLIME_TRAIL = 'slime_cc2';
const PAD = 'teleport_forward';
const PAD_ITEM = 'teleport_yellow_item';
const PAD_A = { x: 3, y: ROOM_ROW };
const PAD_B = { x: 9, y: 3 };
const SOCKET_CELL = { x: PAD_B.x + 1, y: PAD_B.y };
const PLACE_VERSION = 20;
const PACK_NOW = 8000;

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;
const contextOf = (engine: GameEngine): EpoxyContext => (engine as unknown as { ctx: EpoxyContext }).ctx;
const cellKey = (x: number, y = ROOM_ROW): string => `${x},${y}`;
const itemAt = (engine: GameEngine, x: number, y = ROOM_ROW): string | null => world(engine).items[y][x];

interface Setup {
  items?: Record<string, string>;
  terrain?: Record<string, string>;
  entities?: EntityPlacement[];
  chipsRequired?: number;
}

/** A CC2 room with the player at (PLAYER_X, ROOM_ROW), facing east. */
function start(setup: Setup = {}): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(room({ mode: 'cc2', startX: PLAYER_X, ...setup }));
  return engine;
}

function waitReady(engine: GameEngine): void {
  for (let waited = 0; waited <= MAX_WAIT_TICKS && engine.getPlayer().moveCooldown !== 0; waited++) engine.tick();
}

function tickN(engine: GameEngine, count: number): void {
  for (let i = 0; i < count; i++) engine.tick();
}

/** One step east or west, then the ticks that settle it. */
function walk(engine: GameEngine, dir: 'E' | 'W'): void {
  waitReady(engine);
  engine.attemptPlayerMove(dir);
  tickN(engine, SETTLE_TICKS);
}

/** Gives the player one of the item and drops it on his cell; the CC2 engine plays the drop at his turn. */
function dropOnCell(engine: GameEngine, itemId: string): void {
  giveItem(engine, itemId);
  waitReady(engine);
  engine.dropItem(itemId);
  engine.tick();
}

function giveItem(engine: GameEngine, itemId: string): void {
  const tile = ConfigRegistry.getTile(itemId);
  if (tile.collectible === 'boot') world(engine).player.boots.add(itemId);
  else world(engine).player.keys[itemId] = (world(engine).player.keys[itemId] || 0) + 1;
}

function monsterOf(engine: GameEngine, type: string) {
  const found = world(engine).entities.find((e) => e.type === type);
  if (found === undefined) throw new Error('the room has the monster');
  return found;
}

/** A monster of `type` facing east beside the cell at SIGN_X + 1, which holds `sign`. */
function monsterBeside(type: string, sign: string | undefined): GameEngine {
  return start({
    items: sign === undefined ? {} : { [cellKey(SIGN_X + 2)]: sign },
    entities: [{ type, x: SIGN_X + 1, y: ROOM_ROW, dir: 'E' }]
  });
}

beforeEach(() => {
  loadTestConfigs();
});

describe('rules 71: the empty no-sign', () => {
  it('lets the player walk over it and takes nothing', () => {
    const engine = start({ items: { [cellKey(SIGN_X)]: EMPTY } });
    walk(engine, 'E');
    expect(engine.getPlayer().x).toBe(SIGN_X);
    expect(itemAt(engine, SIGN_X)).toBe(EMPTY);
    expect(engine.getHeldItems()).toEqual([]);
    expect(monsterPicksUp(EMPTY)).toBe(false);
  });

  it('lets a monster and a rolling ball enter, where an ordinary item bars the monster', () => {
    for (const type of ['fireball', 'rolling_ball', 'ghost']) {
      const engine = monsterBeside(type, EMPTY);
      expect(canMonsterEnter(world(engine), monsterOf(engine, type), 'E'), type).toBe(true);
    }
    const ordinary = monsterBeside('fireball', ICE_BOOTS);
    expect(canMonsterEnter(world(ordinary), monsterOf(ordinary, 'fireball'), 'E')).toBe(false);
  });

  it('lets a rolling ball roll over it and leaves the sign in place, picking nothing up', () => {
    const engine = monsterBeside('rolling_ball', EMPTY);
    const ball = monsterOf(engine, 'rolling_ball');
    tickN(engine, BALL_TICKS);
    // The ball started one cell before the sign and has crossed it: it is at an exact cell past it, not gone.
    expect(world(engine).entities.includes(ball)).toBe(true);
    expect(ball.x).toBe(BALL_CELL_AFTER);
    expect(ball.y).toBe(ROOM_ROW);
    expect(itemAt(engine, SIGN_X + 2)).toBe(EMPTY);
    expect(ball.heldTools ?? []).toEqual([]);
  });

  it.each([[EMPTY, SLIME_TRAIL], [ICE_SIGN, 'floor']])('leaves a slime trail on a cell holding %s only when it is empty', (sign, expected) => {
    const engine = start({ items: { [cellKey(SIGN_X + 1)]: sign }, entities: [{ type: 'blob', x: SIGN_X + 1, y: ROOM_ROW, dir: 'E' }] });
    const blob = monsterOf(engine, 'blob');
    blob.slimed = true;
    for (let i = 0; i < FUSE_TICKS && blob.x === SIGN_X + 1 && blob.y === ROOM_ROW; i++) engine.tick();
    expect(blob.x === SIGN_X + 1 && blob.y === ROOM_ROW).toBe(false);
    expect(engine.getTerrain()[ROOM_ROW][SIGN_X + 1]).toBe(expected);
  });

  it('lets a dirt block be pushed onto it', () => {
    const engine = start({
      items: { [cellKey(SIGN_X + 1)]: EMPTY },
      entities: [{ type: DIRT_BLOCK, x: SIGN_X, y: ROOM_ROW, dir: 'E' }]
    });
    walk(engine, 'E');
    const block = world(engine).entities.find((e) => e.type === DIRT_BLOCK);
    expect(engine.getPlayer().x).toBe(SIGN_X);
    expect(block?.x).toBe(SIGN_X + 1);
    expect(itemAt(engine, SIGN_X + 1)).toBe(EMPTY);
  });

});

describe('rules 71: an item dropped on the empty no-sign', () => {
  it('turns it into the sign of that item, which then bars a holder and nobody else', () => {
    const engine = start({ items: { [cellKey(PLAYER_X)]: EMPTY } });
    dropOnCell(engine, ICE_BOOTS);
    expect(itemAt(engine, PLAYER_X)).toBe(ICE_SIGN);
    expect(engine.holdsItem(ICE_BOOTS)).toBe(false);
    walk(engine, 'E');
    expect(engine.getPlayer().x).toBe(SIGN_X);
    // A holder cannot enter the cell again.
    giveItem(engine, ICE_BOOTS);
    walk(engine, 'W');
    expect(engine.getPlayer().x).toBe(SIGN_X);
    // Without the item the player walks in and picks nothing up.
    world(engine).player.boots.delete(ICE_BOOTS);
    walk(engine, 'W');
    expect(engine.getPlayer().x).toBe(PLAYER_X);
    expect(itemAt(engine, PLAYER_X)).toBe(ICE_SIGN);
    expect(engine.holdsItem(ICE_BOOTS)).toBe(false);
  });

  it('bars a ball, a rover and a ghost that hold the item, and lets the others pass without picking it up', () => {
    for (const type of ['rolling_ball', 'rover', 'ghost']) {
      const probe = start({
        items: { [cellKey(SIGN_X + 2)]: ICE_SIGN },
        entities: [{ type, x: SIGN_X + 1, y: ROOM_ROW, dir: 'E' }]
      });
      const monster = monsterOf(probe, type);
      expect(canMonsterEnter(world(probe), monster, 'E'), `${type} without the item`).toBe(true);
      monster.heldTools = [ICE_BOOTS];
      expect(canMonsterEnter(world(probe), monster, 'E'), `${type} holding the item`).toBe(false);
      monster.heldTools = [];
      expect(itemAt(probe, SIGN_X + 2)).toBe(ICE_SIGN);
    }
  });

  it('keeps a filled sign passable for a non-holder and never picks the item up on a ghost or rover pass', () => {
    const engine = monsterBeside('ghost', ICE_SIGN);
    const ghost = monsterOf(engine, 'ghost');
    expect(canMonsterEnter(world(engine), ghost, 'E')).toBe(true);
    expect(monsterPicksUp(ICE_SIGN)).toBe(false);
  });

  it('refuses a second drop on a filled sign and keeps the item in the pocket', () => {
    const engine = start({ items: { [cellKey(PLAYER_X)]: EMPTY } });
    dropOnCell(engine, ICE_BOOTS);
    expect(itemAt(engine, PLAYER_X)).toBe(ICE_SIGN);
    giveItem(engine, RED_KEY);
    waitReady(engine);
    engine.dropItem(RED_KEY);
    engine.tick();
    expect(itemAt(engine, PLAYER_X)).toBe(ICE_SIGN);
    expect(engine.holdsItem(RED_KEY)).toBe(true);
    expect(engine.getStatusBannerKey()).toBe('hud.messages.drop_cell_occupied');
  });

  it('never turns a filled sign back into an empty one', () => {
    const engine = start({ items: { [cellKey(PLAYER_X)]: EMPTY } });
    dropOnCell(engine, RED_KEY);
    expect(itemAt(engine, PLAYER_X)).toBe(RED_SIGN);
    walk(engine, 'E');
    walk(engine, 'W');
    expect(itemAt(engine, PLAYER_X)).toBe(RED_SIGN);
    expect(itemAt(engine, PLAYER_X)).not.toBe(EMPTY);
  });

  it('puts dynamite down unlit: the sign names it and no fuse runs', () => {
    const engine = start({ items: { [cellKey(PLAYER_X)]: EMPTY } });
    giveItem(engine, DYNAMITE_ITEM_ID);
    waitReady(engine);
    engine.dropItem(DYNAMITE_ITEM_ID);
    engine.tick();
    expect(itemAt(engine, PLAYER_X)).toBe(`${NO_SIGN_ITEM_PREFIX}${DYNAMITE_ITEM_ID}`);
    walk(engine, 'E');
    tickN(engine, FUSE_TICKS * 2);
    expect(engine.getLitCharges()).toBeUndefined();
    expect(world(engine).litCharges).toHaveLength(0);
    expect(itemAt(engine, PLAYER_X)).toBe(`${NO_SIGN_ITEM_PREFIX}${DYNAMITE_ITEM_ID}`);
    expect(engine.getTerrain()[ROOM_ROW][PLAYER_X]).toBe('floor');
  });

  it('clears the sign and the item of a cell a dynamite blast reaches', () => {
    const engine = start({ items: { [cellKey(FAR_X)]: ICE_SIGN, [cellKey(FAR_X + 1)]: EMPTY } });
    // A dynamite lit beside the signs, set down by the player on his own cell and walked away from.
    const w = world(engine);
    w.player.x = FAR_X - 1;
    giveItem(engine, DYNAMITE_ITEM_ID);
    waitReady(engine);
    engine.dropItem(DYNAMITE_ITEM_ID);
    engine.tick();
    w.player.x = 1;
    tickN(engine, FUSE_TICKS + SETTLE_TICKS);
    expect(itemAt(engine, FAR_X)).toBeNull();
    expect(itemAt(engine, FAR_X + 1)).toBeNull();
  });

  it('sets a bowling ball down on it: the ball rolls off and the sign stays empty', () => {
    const engine = start({ items: { [cellKey(PLAYER_X)]: EMPTY } });
    world(engine).player.keys[BALL] = 1;
    waitReady(engine);
    engine.dropItem(BALL);
    tickN(engine, SETTLE_TICKS);
    expect(world(engine).entities.some((e) => e.type === 'rolling_ball')).toBe(true);
    expect(itemAt(engine, PLAYER_X)).toBe(EMPTY);
  });

  it('sets a pocket gate pad down as terrain and leaves the sign empty', () => {
    const engine = start({ items: { [cellKey(PLAYER_X)]: EMPTY } });
    world(engine).player.keys[POCKET_GATE] = 1;
    waitReady(engine);
    engine.dropItem(POCKET_GATE);
    engine.tick();
    expect(engine.getTerrain()[ROOM_ROW][PLAYER_X]).toBe(ConfigRegistry.getTile(POCKET_GATE).dropsAsTerrain);
    expect(itemAt(engine, PLAYER_X)).toBe(EMPTY);
  });

  it('gives every droppable item a sign of its own, but the pad that is terrain', () => {
    // Everything a player can set down, from the real tile list; the yellow pad item is the one that is terrain once down.
    const droppable = Object.values(ConfigRegistry.getTiles().tiles).filter(
      (tile) => ['key', 'boot', 'charge', 'stone', 'token', 'gate'].includes(tile.collectible ?? '') && tile.litCharge !== true && tile.id !== PAD_ITEM
    );
    expect(droppable.map((tile) => tile.id).sort()).toEqual([...NO_SIGN_ITEM_IDS].sort());
    for (const tile of droppable) {
      const variant = noSignVariantOf(tile.id);
      expect(variant, tile.id).toBeDefined();
      expect(ConfigRegistry.getTile(variant as string).forbiddenItem, tile.id).toBe(tile.id);
    }
    // The yellow pad is terrain once down and has no sign of its own.
    expect(noSignVariantOf(PAD_ITEM)).toBeUndefined();
  });

  it('really drops every droppable item on the empty sign and checks the cell that results', () => {
    const droppable = Object.values(ConfigRegistry.getTiles().tiles).filter(
      (tile) => ['key', 'boot', 'charge', 'stone', 'token', 'gate'].includes(tile.collectible ?? '') && tile.litCharge !== true
    );
    expect(droppable.length).toBeGreaterThan(NO_SIGN_ITEM_IDS.length);
    for (const tile of droppable) {
      const engine = start({ items: { [cellKey(PLAYER_X)]: EMPTY } });
      // A belt level holds the bribe and the pads as tools; the toll token is never set down.
      if (tile.id === 'toll_token') {
        giveItem(engine, tile.id);
        waitReady(engine);
        engine.dropItem(tile.id);
        engine.tick();
        expect(itemAt(engine, PLAYER_X), tile.id).toBe(EMPTY);
        continue;
      }
      giveItem(engine, tile.id);
      waitReady(engine);
      engine.dropItem(tile.id);
      engine.tick();
      if (tile.collectible === 'gate') {
        expect(engine.getTerrain()[ROOM_ROW][PLAYER_X], tile.id).toBe(tile.dropsAsTerrain);
        expect(itemAt(engine, PLAYER_X), tile.id).toBe(EMPTY);
      } else if (tile.collectible === 'stone') {
        expect(itemAt(engine, PLAYER_X), tile.id).toBe(EMPTY);
        expect(world(engine).entities.some((e) => e.type === 'rolling_ball'), tile.id).toBe(true);
      } else {
        expect(itemAt(engine, PLAYER_X), tile.id).toBe(`${NO_SIGN_ITEM_PREFIX}${tile.id}`);
        expect(world(engine).litCharges, tile.id).toHaveLength(0);
      }
    }
  });

  it('gives the helmet a sign, which bars a player holding a helmet', () => {
    const engine = start({ items: { [cellKey(PLAYER_X)]: EMPTY } });
    dropOnCell(engine, HELMET_ITEM_ID);
    expect(itemAt(engine, PLAYER_X)).toBe(`${NO_SIGN_ITEM_PREFIX}${HELMET_ITEM_ID}`);
    walk(engine, 'E');
    giveItem(engine, HELMET_ITEM_ID);
    walk(engine, 'W');
    expect(engine.getPlayer().x).toBe(SIGN_X);
    world(engine).player.boots.delete(HELMET_ITEM_ID);
    walk(engine, 'W');
    expect(engine.getPlayer().x).toBe(PLAYER_X);
  });

  it('restores the empty sign and the item in the pocket on undo', () => {
    const engine = start({ items: { [cellKey(PLAYER_X)]: EMPTY } });
    dropOnCell(engine, ICE_BOOTS);
    expect(itemAt(engine, PLAYER_X)).toBe(ICE_SIGN);
    expect(engine.undo()).toBe(true);
    expect(itemAt(engine, PLAYER_X)).toBe(EMPTY);
    expect(engine.holdsItem(ICE_BOOTS)).toBe(true);
  });
});

describe('rules 71: a yellow pad under a no-sign', () => {
  /** Two yellow pads, the exit of the second shut by a socket, and the player stepping onto the first. */
  function enter(under: string | undefined): GameEngine {
    const engine = start({
      chipsRequired: 1,
      terrain: { [cellKey(PAD_A.x, PAD_A.y)]: PAD, [cellKey(PAD_B.x, PAD_B.y)]: PAD, [cellKey(SOCKET_CELL.x, SOCKET_CELL.y)]: 'socket' },
      items: under === undefined ? {} : { [cellKey(PAD_A.x, PAD_A.y)]: under }
    });
    waitReady(engine);
    engine.attemptPlayerMove('E');
    tickN(engine, SETTLE_TICKS * 3);
    return engine;
  }

  it('is taken when nothing lies on it, as before', () => {
    const engine = enter(undefined);
    expect(world(engine).player.keys[PAD_ITEM] ?? 0).toBe(1);
    expect(engine.getTerrain()[PAD_A.y][PAD_A.x]).toBe('floor');
  });

  it.each([EMPTY, ICE_SIGN])('stays where it is under %s, and the player keeps no pad', (sign) => {
    const engine = enter(sign);
    expect(world(engine).player.keys[PAD_ITEM] ?? 0).toBe(0);
    expect(engine.getTerrain()[PAD_A.y][PAD_A.x]).toBe(PAD);
  });

  it('is not taken by a monster standing on it either', () => {
    for (const under of [undefined, EMPTY]) {
      const engine = start({
        chipsRequired: 1,
        terrain: { [cellKey(PAD_A.x, PAD_A.y)]: PAD, [cellKey(PAD_B.x, PAD_B.y)]: PAD, [cellKey(SOCKET_CELL.x, SOCKET_CELL.y)]: 'socket' },
        items: under === undefined ? {} : { [cellKey(PAD_A.x, PAD_A.y)]: under },
        entities: [{ type: 'fireball', x: PAD_A.x, y: PAD_A.y, dir: 'E' }]
      });
      const fireball = monsterOf(engine, 'fireball');
      teleportEntity(contextOf(engine), fireball, PAD_A.x, PAD_A.y, 'E');
      const taken = engine.getTerrain()[PAD_A.y][PAD_A.x] !== PAD;
      expect(taken, String(under)).toBe(under === undefined);
    }
  });
});

describe('rules 71: pack format 20 and registration', () => {
  const signRoom = (): CompiledLevel => {
    const level = room({ mode: 'cc2', items: { [cellKey(4)]: EMPTY } });
    return level;
  };

  it('writes a level holding the empty sign or the helmet sign as format 20 and reads it back', () => {
    for (const id of [EMPTY, `${NO_SIGN_ITEM_PREFIX}${HELMET_ITEM_ID}`]) {
      const level = room({ mode: 'cc2', items: { [cellKey(4)]: id } });
      const text = serializePack('Signs', [level]);
      expect((JSON.parse(text) as { version: number }).version).toBe(PLACE_VERSION);
      const read = parsePackJson(text, ConfigRegistry.getLevelSizeBounds(), new Set<string>(), () => PACK_NOW);
      expect(read.ok).toBe(true);
      if (read.ok) expect(read.levels[0].items[ROOM_ROW][4]).toBe(id);
    }
    expect(PLACE_VERSION).toBe(PACK_JSON_VERSION_V20);
    expect(PACK_JSON_VERSION_V20_IDS.has(EMPTY)).toBe(true);
  });

  it('keeps a level with an older sign in an older format', () => {
    const level = room({ mode: 'cc2', items: { [cellKey(4)]: ICE_SIGN } });
    expect((JSON.parse(serializePack('Signs', [level])) as { version: number }).version).toBeLessThan(PACK_JSON_VERSION_V20);
  });

  it('is refused by a build that reads format 19 at most', async () => {
    const text = serializePack('Signs', [signRoom()]);
    expect((JSON.parse(text) as { format: string }).format).toBe(PACK_JSON_FORMAT);
    vi.resetModules();
    vi.doMock('../../config/constants', async (importOriginal) => ({
      ...(await importOriginal<typeof import('../../config/constants')>()),
      PACK_JSON_MAX_VERSION: PACK_JSON_VERSION_V19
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

  it('names both tiles in English and French and counts them as CC2 character content', () => {
    for (const id of [EMPTY, `${NO_SIGN_ITEM_PREFIX}${HELMET_ITEM_ID}`]) {
      for (const locale of [en, fr] as unknown as Array<{ tiles: Record<string, { name: string; desc: { label: string } }> }>) {
        expect(locale.tiles[id].name, id).toBeTruthy();
        expect(locale.tiles[id].desc.label, id).toBeTruthy();
      }
      expect(ConfigRegistry.getTile(id).layer, id).toBe('item');
      expect(isCharacterContentTileId(id), id).toBe(true);
    }
  });
});

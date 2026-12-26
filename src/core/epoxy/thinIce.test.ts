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
 * Thin ice (the tile thin_ice, pack format 22): it carries the player or a block once, then turns to water behind whoever
 * leaves it. It is not slippery and monsters stay off it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ConfigRegistry } from '../../config/ConfigRegistry';
import {
  PACK_JSON_FORMAT,
  PACK_JSON_VERSION_V21,
  PACK_JSON_VERSION_V22,
  PACK_JSON_VERSION_V22_IDS
} from '../../config/constants';
import { parsePackJson, serializePack } from '../../packs/packJson';
import { idleTicks, playMove } from '../../test/cc2Play';
import { ROOM_ROW, room, type RoomOptions } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { THIN_ICE_TILE_ID, TURTLE_TILE_ID } from '../coreConstants';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction, EntityPlacement } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const WATER = 'water';
const ICE = 'ice';
const WALL = 'wall';
const BLOCK = 'dirt_block';
const ICE_BLOCK_3D = 'ice_block_3d';
const BALL = 'pink_ball';
const GHOST = 'ghost';
const BOUNCER = 'bouncer';
const SCREAMER = 'screamer';
/** Suffix of the id of a converted CC3D level. */
const CONVERTED_SUFFIX = '~epoxy';
/** Ticks that let any step or slide of these rooms end. */
const SETTLE_TICKS = 40;
const WEST_X = 3;
const MID_X = 4;
const EAST_X = 5;
/** Where a monster starts, east of the cell under test. */
const MONSTER_X = 7;

const at = (x: number): string => `${x},${ROOM_ROW}`;
const onRow = (type: string, x: number, dir: Direction): EntityPlacement => ({ type, x, y: ROOM_ROW, dir });

function load(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

const native = (opts: Omit<RoomOptions, 'mode'>): GameEngine => load(room({ mode: 'native', ...opts }));
const terrainAt = (engine: GameEngine, x: number): string => engine.getTerrain()[ROOM_ROW][x];
const playerX = (engine: GameEngine): number => engine.getPlayer().x;
const entityX = (engine: GameEngine, type: string): number | undefined => engine.getEntities().find((e) => e.type === type)?.x;

function step(engine: GameEngine, dir: Direction): void {
  expect(playMove(engine, dir).moved).toBe(true);
  idleTicks(engine, SETTLE_TICKS);
}

describe('thin ice under the player and blocks', () => {
  it('carries the player once, leaves water, and drowns him when he steps back', () => {
    const engine = native({ terrain: { [at(WEST_X)]: THIN_ICE_TILE_ID } });
    step(engine, 'E');
    expect(playerX(engine)).toBe(WEST_X);
    expect(terrainAt(engine, WEST_X)).toBe(THIN_ICE_TILE_ID);
    step(engine, 'E');
    expect(terrainAt(engine, WEST_X)).toBe(WATER);
    expect(engine.getPlayer().alive).toBe(true);
    playMove(engine, 'W');
    idleTicks(engine, SETTLE_TICKS);
    expect(engine.getPlayer().alive).toBe(false);
  });

  it('holds a pushed block without being filled, and leaves water once the block is gone', () => {
    const engine = native({ terrain: { [at(MID_X)]: THIN_ICE_TILE_ID }, entities: [onRow(BLOCK, WEST_X, 'S')] });
    step(engine, 'E');
    expect(entityX(engine, BLOCK)).toBe(MID_X);
    expect(terrainAt(engine, MID_X)).toBe(THIN_ICE_TILE_ID);
    playMove(engine, 'E');
    idleTicks(engine, SETTLE_TICKS);
    expect(entityX(engine, BLOCK)).toBe(EAST_X);
    expect(terrainAt(engine, MID_X)).toBe(WATER);
  });

  it('ends a slide of the player', () => {
    const engine = native({ terrain: { [at(WEST_X)]: ICE, [at(MID_X)]: THIN_ICE_TILE_ID } });
    step(engine, 'E');
    expect(playerX(engine)).toBe(MID_X);
    expect(terrainAt(engine, MID_X)).toBe(THIN_ICE_TILE_ID);
  });

  it('ends a slide of a block', () => {
    const engine = native({ terrain: { [at(MID_X)]: ICE, [at(EAST_X)]: THIN_ICE_TILE_ID }, entities: [onRow(BLOCK, WEST_X, 'S')] });
    step(engine, 'E');
    expect(entityX(engine, BLOCK)).toBe(EAST_X);
    expect(terrainAt(engine, EAST_X)).toBe(THIN_ICE_TILE_ID);
  });
});

describe('monsters and thin ice', () => {
  /** Whether a monster walking west ever stands on the cell EAST_X, which holds `tile`. */
  function reaches(type: string, tile: string): boolean {
    const engine = native({ terrain: { [at(EAST_X)]: tile }, entities: [onRow(type, MONSTER_X, 'W')] });
    for (let i = 0; i < SETTLE_TICKS; i++) {
      engine.tick();
      if (engine.getEntities().some((e) => e.type === type && e.x === EAST_X && e.y === ROOM_ROW)) return true;
    }
    return false;
  }

  it.each([BALL, GHOST, BOUNCER])('keeps the %s off', (type) => {
    expect(reaches(type, 'floor')).toBe(true);
    expect(reaches(type, THIN_ICE_TILE_ID)).toBe(false);
  });

  it('still lets the bouncer enter a turtle', () => {
    expect(reaches(BOUNCER, TURTLE_TILE_ID)).toBe(true);
  });

  it('breaks behind a turtle-walking monster that starts on it', () => {
    const engine = native({ terrain: { [at(EAST_X)]: THIN_ICE_TILE_ID }, entities: [onRow(BOUNCER, EAST_X, 'W')] });
    idleTicks(engine, SETTLE_TICKS);
    expect(entityX(engine, BOUNCER)).not.toBe(EAST_X);
    expect(terrainAt(engine, EAST_X)).toBe(WATER);
  });
});

describe('an ice block melted on thin ice', () => {
  it('leaves water on a converted CC3D level', () => {
    const level = room({
      mode: 'native',
      // Walls beside the screamer, so that its way leads to the block.
      terrain: { [at(EAST_X)]: THIN_ICE_TILE_ID, [`${EAST_X + 1},${ROOM_ROW - 1}`]: WALL, [`${EAST_X + 1},${ROOM_ROW + 1}`]: WALL },
      entities: [onRow(ICE_BLOCK_3D, EAST_X, 'S'), onRow(SCREAMER, EAST_X + 1, 'W')]
    });
    const engine = load({ ...level, id: `${level.id}${CONVERTED_SUFFIX}` });
    // A converted level holds its monsters until the first input of the player.
    playMove(engine, 'N');
    idleTicks(engine, SETTLE_TICKS);
    expect(entityX(engine, ICE_BLOCK_3D)).toBeUndefined();
    expect(terrainAt(engine, EAST_X)).toBe(WATER);
  });
});

describe('what thin ice is', () => {
  it('has the flags of the turtle', () => {
    const { id, i18nKey, ...ice } = ConfigRegistry.getTile(THIN_ICE_TILE_ID);
    const { id: turtleId, i18nKey: turtleKey, ...turtle } = ConfigRegistry.getTile(TURTLE_TILE_ID);
    expect(id).toBe(THIN_ICE_TILE_ID);
    expect(turtleId).toBe(TURTLE_TILE_ID);
    expect(i18nKey).not.toBe(turtleKey);
    expect(ice).toEqual(turtle);
  });
});

describe('thin ice: pack format 22', () => {
  const PACK_NOW = 1_700_000_000_000;
  const iceRoom = (): CompiledLevel => room({ mode: 'native', terrain: { [at(MID_X)]: THIN_ICE_TILE_ID } });

  it('writes a level holding thin ice as format 22 and reads it back', () => {
    const text = serializePack('Ice', [iceRoom()]);
    expect((JSON.parse(text) as { version: number }).version).toBe(PACK_JSON_VERSION_V22);
    expect(PACK_JSON_VERSION_V22).toBe(22);
    expect(PACK_JSON_VERSION_V22_IDS.has(THIN_ICE_TILE_ID)).toBe(true);
    const read = parsePackJson(text, ConfigRegistry.getLevelSizeBounds(), new Set<string>(), () => PACK_NOW);
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.levels[0].terrain[ROOM_ROW][MID_X]).toBe(THIN_ICE_TILE_ID);
  });

  it('is refused by a build that reads format 21 at most', async () => {
    const text = serializePack('Ice', [iceRoom()]);
    expect((JSON.parse(text) as { format: string }).format).toBe(PACK_JSON_FORMAT);
    vi.resetModules();
    vi.doMock('../../config/constants', async (importOriginal) => ({
      ...(await importOriginal<typeof import('../../config/constants')>()),
      PACK_JSON_MAX_VERSION: PACK_JSON_VERSION_V21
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

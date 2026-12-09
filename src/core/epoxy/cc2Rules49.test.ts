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
 * CC2 rules 49: two fixes for the mirror players of the CC2 engine, measured against Lexy's Labyrinth on CC2LP1 066.
 *  1. A mirror standing on a random force floor is carried by it and ignores the player's move; blocked, it bonks: the floor turns it
 *     (the next draw of the shared turn) and it tries the new way at once (game.js _possibly_bonk, 1127-1162). A mirror that stays
 *     sets no cooldown, as Lexy sets one on a successful step only. A mirror holding the suction boots is not carried.
 *  2. A mirror on a track cell leaves it as any walker does (tiletypes.js railroad redirect_exit); with the railroad sign it goes
 *     straight on.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room } from '../../test/cc2Room';
import { RAILROAD_SIGN_ITEM_ID, RAIL_JUNCTION_TILE_ID } from '../coreConstants';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction, EntityPlacement, RailTrackCell, RuntimeEntity } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const MIRROR = 'mirror_chip';
const FORCE_CYCLE = 'force_cycle';
const SUCTION_BOOTS = 'boots_force';
const BOMB = 'bomb';
const WALL = 'wall';
const START_X = 2;
const MIRROR_X = 8;
const MIRROR_Y = 8;
const MIRROR_BOMB_DELAY_TICKS = 3;
const SETTLE_TICKS = 40;
/** Segment bits of a track cell: the curve that joins north and east. */
const CURVE_NE = 1 << 0;

function load(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

function mirrorOf(engine: GameEngine): RuntimeEntity {
  const found = engine.getEntities().find((e) => e.type === MIRROR);
  if (found === undefined) throw new Error('the room has a mirror');
  return found;
}

const cellOf = (e: RuntimeEntity): string => `${e.x},${e.y}`;

/** The mirror's cell after each of `ticks` ticks in which the player tries `dir` against the wall north of his start. */
function trail(engine: GameEngine, dir: Direction, ticks: number): string[] {
  const cells: string[] = [];
  for (let i = 0; i < ticks; i++) {
    engine.attemptPlayerMove(dir);
    engine.tick();
    cells.push(cellOf(mirrorOf(engine)));
  }
  return cells;
}

/** The first cell the mirror stands on that is not its start. */
function firstMove(cells: string[], start: string): string {
  return cells.find((c) => c !== start) ?? start;
}

// ---- Fix 1: a mirror on a random force floor ----

function floorRoom(terrain: Record<string, string> = {}, entities?: EntityPlacement[]): CompiledLevel {
  return room({
    mode: 'cc2',
    startX: START_X,
    entities: entities ?? [{ type: MIRROR, x: MIRROR_X, y: MIRROR_Y, dir: 'N' }],
    terrain: { [`${MIRROR_X},${MIRROR_Y}`]: FORCE_CYCLE, [`${START_X},${ROOM_ROW - 1}`]: WALL, [`${START_X},${ROOM_ROW + 1}`]: WALL, ...terrain }
  });
}

describe('a mirror on a random force floor (CC2LP1 066)', () => {
  it('is carried to the south when the draw east is blocked: it bonks, is turned and tries again at once', () => {
    const engine = load(floorRoom({ '9,8': WALL }));
    for (let i = 0; i < 2; i++) engine.tick();
    expect(cellOf(mirrorOf(engine))).toBe('8,9');
    expect(engine.getForceCycleTurn()).toBe(2);
  });

  it('ignores the move of the player', () => {
    // Only the ticks on the floor: once off it, the mirror follows the player again.
    const north = trail(load(floorRoom()), 'N', 3);
    const south = trail(load(floorRoom()), 'S', 3);
    expect(north).toEqual(south);
    expect(north[0]).not.toBe(`${MIRROR_X},${MIRROR_Y}`);
  });

  it('stays when blocked both ways and tries again on the very next tick (no cooldown on a refused step)', () => {
    const engine = load(floorRoom({ '9,8': WALL, '8,9': WALL }));
    engine.tick();
    // Two draws in the one tick (east, then south), both refused.
    expect(cellOf(mirrorOf(engine))).toBe(`${MIRROR_X},${MIRROR_Y}`);
    expect(engine.getForceCycleTurn()).toBe(2);
    expect(mirrorOf(engine).cooldownTicks).toBe(0);
    // The next tick draws again (west, open): it steps.
    engine.tick();
    expect(engine.getForceCycleTurn()).toBe(3);
    expect(cellOf(mirrorOf(engine))).toBe(`${MIRROR_X - 1},${MIRROR_Y}`);
  });

  it('draws nothing and follows the player when it holds the suction boots', () => {
    const engine = load(floorRoom());
    mirrorOf(engine).heldTools = [SUCTION_BOOTS];
    const turn = engine.getForceCycleTurn();
    const cells = trail(engine, 'N', 6);
    expect(engine.getForceCycleTurn()).toBe(turn);
    expect(cells[cells.length - 1].startsWith(`${MIRROR_X},`)).toBe(true);
    expect(mirrorOf(engine).y).toBeLessThan(MIRROR_Y);
  });
});

// ---- Fix 2: a mirror on rails ----

const RAIL_X = 7;
const RAIL_Y = 9;

/** A mirror on a north-east curve of rails, entered by its north side; the player (walled in) tries to go south, a way the curve does not open. */
function railRoom(extraTerrain: Record<string, string> = {}, items: Record<string, string> = {}, playerOnCurve = false): CompiledLevel {
  const curves: RailTrackCell[] = [{ x: RAIL_X, y: RAIL_Y, mask: CURVE_NE, entry: 'N' }];
  if (playerOnCurve) curves.push({ x: START_X, y: ROOM_ROW, mask: CURVE_NE });
  const terrain: Record<string, string> = { [`${START_X},${ROOM_ROW + 1}`]: WALL, ...extraTerrain };
  for (const c of curves) terrain[`${c.x},${c.y}`] = RAIL_JUNCTION_TILE_ID;
  const level = room({
    mode: 'cc2',
    startX: START_X,
    entities: [{ type: MIRROR, x: RAIL_X, y: RAIL_Y, dir: 'N' }],
    terrain,
    items
  });
  level.railTracks = curves;
  return level;
}

describe('a mirror on rails (CC2LP1 066)', () => {
  it('is redirected on a curve as any walker is, and moves', () => {
    const engine = load(railRoom());
    expect(firstMove(trail(engine, 'S', 6), `${RAIL_X},${RAIL_Y}`)).toBe(`${RAIL_X + 1},${RAIL_Y}`);
  });

  it('goes straight on with the railroad sign', () => {
    const engine = load(railRoom());
    mirrorOf(engine).heldTools = [RAILROAD_SIGN_ITEM_ID];
    expect(firstMove(trail(engine, 'S', 6), `${RAIL_X},${RAIL_Y}`)).toBe(`${RAIL_X},${RAIL_Y + 1}`);
  });

  it('copies the raw direction of a player standing on a curve while it stands on plain floor', () => {
    const level = railRoom({ [`${START_X},${ROOM_ROW + 1}`]: WALL }, {}, true);
    // Mirror on plain floor: drop its own curve.
    level.terrain[RAIL_Y][RAIL_X] = 'floor';
    level.railTracks = level.railTracks?.filter((c) => c.x === START_X);
    const engine = load(level);
    expect(firstMove(trail(engine, 'S', 6), `${RAIL_X},${RAIL_Y}`)).toBe(`${RAIL_X},${RAIL_Y + 1}`);
  });

  it('keeps the bomb timing of rules 48 when the redirected step ends on a bomb', () => {
    const engine = load(railRoom({}, { [`${RAIL_X + 1},${RAIL_Y}`]: BOMB }));
    let steppedTick = -1;
    let goneAt = -1;
    for (let i = 0; i < SETTLE_TICKS && goneAt < 0; i++) {
      engine.attemptPlayerMove('S');
      engine.tick();
      const mirror = engine.getEntities().find((e) => e.type === MIRROR);
      if (mirror === undefined) goneAt = engine.getTick();
      else if (steppedTick < 0 && mirror.x === RAIL_X + 1) steppedTick = engine.getTick();
    }
    expect(steppedTick).toBeGreaterThan(0);
    expect(goneAt - steppedTick).toBe(MIRROR_BOMB_DELAY_TICKS);
  });
});

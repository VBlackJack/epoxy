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
 * CC2 rules 52: (1) a yellow tank standing on a teleport pad leaves it by the forced exit before any pending decision, and keeps its
 * pending steer (Lexy make_actor_decision takes schedule_actor_slide(teleporter.slide_mode) first, game.js:1713-1720, 2454);
 * (2) a monster landing on a pad may be sent to one whose exit holds a pushable block, and pushes it on its exit step
 * (Lexy attempt_teleport check_movement(..., 'bump'), game.js:2439); a block that cannot move is never overlapped.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import type { RuntimeEntity } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

/** The yellow tank of a CC2 level, as the importer maps it (cc2Mapping.ts); the Epoxy-only golem_yellow is not played here, every scene is a CC2-engine one. */
const TANK = 'puppet';
const ROVER = 'rover';
const PAD = 'teleport_forward';
const ICE_BLOCK = 'ice_block';
const WALKER_EMULATEE = 7;
const PLAYER_X = 11;
const TANK_X = 5;
const ENTRY_X = 3;
const EXIT_PAD_X = 9;
const EXIT_CELL_X = EXIT_PAD_X + 1;
const BEYOND_X = EXIT_PAD_X + 2;
/** Ticks that cover a pad step, the teleport and the exit step with margin; the tank tests only need the first steps. */
const RUN_TICKS = 40;
/** Ticks for a tank already on a pad to finish its forced exit step. */
const TANK_STEP_TICKS = 3;
const YELLOW_BUTTON = 'puppet_control';
const BUTTON_X = 4;
const GLIDER = 'glider';
const STEERED_ROW = 2;
const STEERED_ENTRY_X = 5;
const STEERED_PAD_X = 6;

const find = (engine: GameEngine, type: string): RuntimeEntity => {
  const found = engine.getEntities().find((e) => e.type === type);
  if (found === undefined) throw new Error(`the room has a ${type}`);
  return found;
};

describe('a yellow tank on a teleport pad (rules 52)', () => {
  const tankOnPad = (steer: boolean): GameEngine => {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode: 'cc2',
        startX: PLAYER_X,
        terrain: { [`${TANK_X},${ROOM_ROW}`]: PAD, [`${EXIT_PAD_X},${ROOM_ROW}`]: PAD },
        entities: [{ type: TANK, x: TANK_X, y: ROOM_ROW, dir: 'E' }]
      })
    );
    const tank = find(engine, TANK);
    tank.teleportExit = 'E';
    if (steer) tank.pendingSteer = 'N';
    return engine;
  };

  it('leaves the pad by the forced exit on its next step', () => {
    const engine = tankOnPad(false);
    for (let i = 0; i < TANK_STEP_TICKS; i++) engine.tick();
    const tank = find(engine, TANK);
    expect(tank.x).toBe(TANK_X + 1);
    expect(tank.y).toBe(ROOM_ROW);
    expect(tank.teleportExit).toBeUndefined();
  });

  it('takes the exit before a pending steer, and keeps that steer', () => {
    const engine = tankOnPad(true);
    for (let i = 0; i < TANK_STEP_TICKS; i++) engine.tick();
    const tank = find(engine, TANK);
    expect(tank.x).toBe(TANK_X + 1);
    expect(tank.y).toBe(ROOM_ROW);
    expect(tank.pendingSteer).toBe('N');
    expect(tank.teleportExit).toBeUndefined();
  });
});

describe('a steered yellow tank driven onto a teleport pad (rules 52)', () => {
  it('comes out of the exit pad and keeps going', () => {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode: 'cc2',
        startX: 1,
        terrain: { [`${BUTTON_X},${ROOM_ROW}`]: YELLOW_BUTTON, [`${STEERED_PAD_X},${STEERED_ROW}`]: PAD, [`${EXIT_PAD_X},${STEERED_ROW}`]: PAD },
        entities: [
          { type: GLIDER, x: BUTTON_X - 1, y: ROOM_ROW, dir: 'E' },
          { type: TANK, x: STEERED_ENTRY_X, y: STEERED_ROW, dir: 'N' }
        ]
      })
    );
    for (let i = 0; i < RUN_TICKS; i++) engine.tick();
    const tank = find(engine, TANK);
    expect(tank.y).toBe(STEERED_ROW);
    expect(tank.x).toBeGreaterThan(EXIT_PAD_X);
  });
});

describe('a monster sent to a pad whose exit holds a block (rules 52)', () => {
  const run = (wallBehind: boolean): GameEngine => {
    const terrain: Record<string, string> = { [`${ENTRY_X},${ROOM_ROW}`]: PAD, [`${EXIT_PAD_X},${ROOM_ROW}`]: PAD };
    if (wallBehind) terrain[`${BEYOND_X},${ROOM_ROW}`] = 'wall';
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode: 'cc2',
        startX: PLAYER_X + 1,
        terrain,
        entities: [
          { type: ROVER, x: 2, y: ROOM_ROW, dir: 'E' },
          { type: ICE_BLOCK, x: EXIT_CELL_X, y: ROOM_ROW, dir: 'E' }
        ]
      })
    );
    const rover = find(engine, ROVER);
    rover.emulatee = WALKER_EMULATEE;
    rover.emulationMoves = 0;
    for (let i = 0; i < RUN_TICKS; i++) engine.tick();
    return engine;
  };
  const blockX = (engine: GameEngine): number => find(engine, ICE_BLOCK).x;

  it('a rover is sent to the pad and pushes the ice block on its exit step', () => {
    const engine = run(false);
    expect(find(engine, ROVER).x).toBeGreaterThanOrEqual(EXIT_PAD_X);
    expect(blockX(engine)).toBeGreaterThan(EXIT_CELL_X);
  });

  it('a block that cannot move is never overlapped', () => {
    const engine = run(true);
    expect(blockX(engine)).toBe(EXIT_CELL_X);
    const rover = find(engine, ROVER);
    expect([rover.x, rover.y]).not.toEqual([EXIT_CELL_X, ROOM_ROW]);
  });
});

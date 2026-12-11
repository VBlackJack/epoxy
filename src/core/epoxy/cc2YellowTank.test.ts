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
 * The yellow tank of a CC2-engine level: an actor arriving on the yellow button sets a pending decision, the tank takes
 * it at its next decision, and a way blocked at that moment only turns the tank. Other levels keep the instant puppet step.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room } from '../../test/cc2Room';
import type { RoomMode } from '../../test/cc2Room';
import { ConfigRegistry } from '../../config/ConfigRegistry';
import { GameEngine } from '../GameEngine';
import type { Direction, RuntimeEntity } from '../types';
import type { EpoxyWorld } from './epoxyWorld';
import { markYellowButtonArrival } from './epoxySteering';

beforeEach(() => {
  loadTestConfigs();
});

/** The yellow tank of a CC2 level, as the importer maps it (cc2Mapping.ts). */
const TANK = 'puppet';
/** The Epoxy-only yellow golem (interval 3, ignores sliding floors): not the CC2 tank, kept where a test is about the golem itself. */
const GOLEM = 'golem_yellow';
const BUTTON = 'puppet_control';
const BUG = 'bug';
const BUTTON_X = 3;
const TANK_CELL = { x: 6, y: 2 };
const SETTLE_TICKS = 40;
const FOREIGN_DUE = 99;
const QUEUED_DUE_PASSES = 3;
const CORRIDOR_BUTTON_X = 6;
const CORRIDOR_BUG_X = 7;
const TANK_FACING: Direction = 'N';
/** The ice runway of the two-press scene: row, first and last column; the tank starts on the cell before it. */
const ICE_RUNWAY_Y = 2;
const ICE_RUNWAY_FROM_X = 6;
const ICE_RUNWAY_TO_X = 11;
/** The player's steps of the two-press scene, by tic (east onto the button, east off it, west back onto it), as in the Lexy run. */
const TWO_PRESS_INPUTS: Partial<Record<number, Direction>> = { 0: 'E', 4: 'E', 8: 'W' };
/** The tank (x,y,facing) after each tic of the two-press scene in Lexy (steam-strict). */
const TWO_PRESS_LEXY_TANK: readonly string[] = [
  '5,2N', '5,2N', '5,2N', '5,2N', '6,2E', '6,2E', '7,2E', '7,2E',
  '8,2E', '8,2E', '9,2E', '9,2E', '10,2E', '10,2E', '11,2E', '11,2E',
  '10,2W', '10,2W', '9,2W', '9,2W', '8,2W', '8,2W', '7,2W', '7,2W',
  '6,2W', '6,2W', '5,2W', '5,2W', '5,2W', '5,2W', '4,2W', '4,2W',
  '4,2W', '4,2W', '4,2W', '4,2W'
];

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;
const tankOf = (engine: GameEngine, type: string = TANK): RuntimeEntity => {
  const tank = engine.getEntities().find((e) => e.type === type);
  if (tank === undefined) throw new Error('the room has a yellow tank');
  return tank;
};

function start(mode: RoomMode, extraTerrain: Record<string, string> = {}, type: string = TANK): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode,
      terrain: { [`${BUTTON_X},${ROOM_ROW}`]: BUTTON, ...extraTerrain },
      entities: [{ type, x: TANK_CELL.x, y: TANK_CELL.y, dir: 'N' }]
    })
  );
  return engine;
}

describe('yellow tank on a CC2-engine level', () => {
  it('starts ready to decide', () => {
    expect(tankOf(start('cc2')).cooldownTicks).toBe(0);
    expect(tankOf(start('native')).cooldownTicks).toBeGreaterThan(0);
  });

  it('takes the way of the player who stepped on the button at its next decision, not at once', () => {
    const engine = start('cc2');
    expect(engine.attemptPlayerMove('E')).toBe(true);
    const tank = tankOf(engine);
    expect(tank.x).toBe(TANK_CELL.x);
    expect(tank.y).toBe(TANK_CELL.y);
    for (let i = 0; i < SETTLE_TICKS; i++) engine.tick();
    const after = tankOf(engine);
    expect(after.pendingSteer).toBeUndefined();
    expect(after.x).toBeGreaterThan(TANK_CELL.x);
    expect(after.y).toBe(TANK_CELL.y);
  });

  it('only turns when the way is blocked at the decision', () => {
    const engine = start('cc2', { [`${TANK_CELL.x + 1},${TANK_CELL.y}`]: 'wall' });
    expect(engine.attemptPlayerMove('E')).toBe(true);
    for (let i = 0; i < SETTLE_TICKS; i++) engine.tick();
    const tank = tankOf(engine);
    expect(tank.pendingSteer).toBeUndefined();
    expect(tank.dir).toBe('E');
    expect(tank.x).toBe(TANK_CELL.x);
    expect(tank.y).toBe(TANK_CELL.y);
  });

  it('keeps the instant puppet step on a level that is not on the CC2 engine', () => {
    const engine = start('native');
    expect(engine.attemptPlayerMove('E')).toBe(true);
    const tank = tankOf(engine);
    expect(tank.pendingSteer).toBeUndefined();
    expect(tank.x).toBe(TANK_CELL.x + 1);
  });

  it('is set by a monster that arrives on the button', () => {
    const corridor: Record<string, string> = { [`${CORRIDOR_BUTTON_X},${ROOM_ROW}`]: BUTTON };
    for (let x = CORRIDOR_BUTTON_X - 1; x <= CORRIDOR_BUG_X + 1; x++) {
      corridor[`${x},${ROOM_ROW - 1}`] = 'wall';
      corridor[`${x},${ROOM_ROW + 1}`] = 'wall';
    }
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode: 'cc2',
        startX: 1,
        terrain: corridor,
        entities: [
          { type: TANK, x: TANK_CELL.x, y: TANK_CELL.y, dir: 'N' },
          { type: BUG, x: CORRIDOR_BUG_X, y: ROOM_ROW, dir: 'W' }
        ]
      })
    );
    // The bug's press lands when its step ends: the tank holds it queued with its due pass, then decides it there.
    let queued: { dir: Direction; due: number; margin: number } | undefined;
    let decided: { dir: Direction; x: number; y: number } | undefined;
    for (let i = 0; i < SETTLE_TICKS && decided === undefined; i++) {
      engine.tick();
      const tank = tankOf(engine);
      const press = tank.cc2SteerQueue?.[0];
      if (queued === undefined && press !== undefined) queued = { ...press, margin: press.due - world(engine).ccMonsterClock };
      if (tank.dir !== TANK_FACING) decided = { dir: tank.dir, x: tank.x, y: tank.y };
    }
    expect(queued?.dir).toBe('W');
    expect(queued?.margin).toBe(QUEUED_DUE_PASSES);
    expect(decided?.dir).toBe('W');
    expect([decided?.x, decided?.y]).toEqual([TANK_CELL.x - 1, TANK_CELL.y]);
  });
});

describe('markYellowButtonArrival', () => {
  it('sets every yellow tank, with a due pass or none, and ignores other monsters and other engines', () => {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode: 'cc2',
        entities: [
          { type: TANK, x: TANK_CELL.x, y: TANK_CELL.y, dir: 'N' },
          { type: BUG, x: TANK_CELL.x + 2, y: TANK_CELL.y, dir: 'N' }
        ]
      })
    );
    // A future due: the press is queued with its due pass, the pending steer waits for it.
    markYellowButtonArrival(world(engine), 'S', FOREIGN_DUE);
    expect(tankOf(engine).cc2SteerQueue).toEqual([{ dir: 'S', due: FOREIGN_DUE }]);
    expect(tankOf(engine).pendingSteer).toBeUndefined();
    // No due (the player's press): the pending steer is set at once and the queue is left alone.
    markYellowButtonArrival(world(engine), 'W');
    expect(tankOf(engine).pendingSteer).toBe('W');
    expect(tankOf(engine).pendingSteerDue).toBeUndefined();
    expect(tankOf(engine).cc2SteerQueue).toEqual([{ dir: 'S', due: FOREIGN_DUE }]);
    expect(engine.getEntities().find((e) => e.type === BUG)?.pendingSteer).toBeUndefined();
    expect(engine.getEntities().find((e) => e.type === BUG)?.cc2SteerQueue).toBeUndefined();

    const native = start('native');
    markYellowButtonArrival(world(native), 'S');
    expect(tankOf(native).pendingSteer).toBeUndefined();
    markYellowButtonArrival(world(native), 'S', FOREIGN_DUE);
    expect(tankOf(native).cc2SteerQueue).toBeUndefined();
  });

  it('decides a queued press at its due pass and not before', () => {
    const engine = start('cc2');
    markYellowButtonArrival(world(engine), 'S', world(engine).ccMonsterClock + QUEUED_DUE_PASSES);
    let turnedAt: number | undefined;
    for (let tick = 1; tick <= SETTLE_TICKS && turnedAt === undefined; tick++) {
      engine.tick();
      if (tankOf(engine).dir !== 'N') turnedAt = tick;
    }
    expect(tankOf(engine).dir).toBe('S');
    // The pass whose clock reaches the due takes it: the (due + 1)th tick from the pass the press was made at.
    expect(turnedAt).toBe(QUEUED_DUE_PASSES + 1);
  });
});

describe('yellow tank decisions that wait', () => {
  const STEER: Direction = 'E';
  const FEW_TICKS = 6;

  function steered(floor: string): GameEngine {
    const engine = start('cc2', { [`${TANK_CELL.x},${TANK_CELL.y}`]: floor });
    const tank = tankOf(engine);
    tank.pendingSteer = STEER;
    tank.cooldownTicks = 0;
    return engine;
  }

  it('keeps the steer and its facing while the tank is a template on a clone machine', () => {
    const engine = steered('clone_machine');
    for (let i = 0; i < FEW_TICKS; i++) engine.tick();
    const tank = tankOf(engine);
    expect(tank.pendingSteer).toBe(STEER);
    expect(tank.dir).toBe('N');
    expect(tank.x).toBe(TANK_CELL.x);
    expect(tank.y).toBe(TANK_CELL.y);
  });

  it('keeps the steer while the tank sits in a closed trap', () => {
    const engine = steered('trap');
    for (let i = 0; i < FEW_TICKS; i++) engine.tick();
    const tank = tankOf(engine);
    expect(tank.pendingSteer).toBe(STEER);
    expect(tank.dir).toBe('N');
    expect(tank.x).toBe(TANK_CELL.x);
  });

  it('keeps the steer while the tank slides (a tank the floor carries)', () => {
    // The CC2 tank slides on ice (only the Epoxy golem ignores sliding floors), so no definition is bent here.
    expect(ConfigRegistry.getEntityDef(TANK)?.ignoresSlidingFloors).toBeUndefined();
    const engine = steered('ice');
    const first = tankOf(engine);
    // A tank still on its load cell on ice takes its steer there; this one stands for a tank that has moved on.
    delete first.atLoadCell;
    world(engine).ccPlans.clear();
    engine.tick();
    expect(first.pendingSteer).toBe(STEER);
  });

  it('carries a tank sliding on ice while a second press waits, and takes that press once it stands on solid floor (Lexy scene: yellow tank, ice runway, button pressed twice)', () => {
    // The first press (east) sends the tank onto the runway, the second (west, the player coming back onto the button) lands while it
    // slides. Every value is the tank (x, y, facing) after the tic, read from a Lexy run of the same scene (steam-strict): the tank
    // slides to the wall, comes back along the ice and then steps one cell more west on solid floor, where it takes the second press.
    const terrain: Record<string, string> = { [`${BUTTON_X},${ROOM_ROW}`]: BUTTON };
    for (let x = ICE_RUNWAY_FROM_X; x <= ICE_RUNWAY_TO_X; x++) terrain[`${x},${ICE_RUNWAY_Y}`] = 'ice';
    const engine = new GameEngine();
    engine.loadLevel(room({ mode: 'cc2', terrain, entities: [{ type: TANK, x: ICE_RUNWAY_FROM_X - 1, y: ICE_RUNWAY_Y, dir: 'N' }] }));
    const seen: string[] = [];
    for (let tic = 0; tic < TWO_PRESS_LEXY_TANK.length; tic++) {
      const dir = TWO_PRESS_INPUTS[tic];
      if (dir !== undefined) engine.attemptPlayerMove(dir);
      engine.tick();
      const tank = tankOf(engine);
      seen.push(`${tank.x},${tank.y}${tank.dir}`);
    }
    expect(seen).toEqual(TWO_PRESS_LEXY_TANK);
  });

  it('applies the steer on solid floor', () => {
    const engine = steered('floor');
    for (let i = 0; i < FEW_TICKS; i++) engine.tick();
    const tank = tankOf(engine);
    expect(tank.pendingSteer).toBeUndefined();
    expect(tank.dir).toBe(STEER);
  });
});

describe('runtime key of the hidden CC2 rule state', () => {
  it('tells a tank with a pending steer from one without, on a CC2 level only', () => {
    const engine = start('cc2');
    const rest = engine.getRuntimeKeyExtra();
    tankOf(engine).pendingSteer = 'E';
    const steered = engine.getRuntimeKeyExtra();
    expect(steered).not.toBe(rest);
    tankOf(engine).pendingSteerDue = FOREIGN_DUE;
    expect(engine.getRuntimeKeyExtra()).not.toBe(steered);

    const native = start('native');
    const nativeRest = native.getRuntimeKeyExtra();
    tankOf(native).pendingSteer = 'E';
    expect(native.getRuntimeKeyExtra()).toBe(nativeRest);
  });
});

describe('the Epoxy yellow golem (golem_yellow, not the CC2 tank) on a level that is not on the CC2 engine', () => {
  it('starts waiting out its first interval', () => {
    expect(tankOf(start('native', {}, GOLEM), GOLEM).cooldownTicks).toBeGreaterThan(0);
  });

  it('keeps the instant puppet step', () => {
    const engine = start('native', {}, GOLEM);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    const golem = tankOf(engine, GOLEM);
    expect(golem.pendingSteer).toBeUndefined();
    expect(golem.x).toBe(TANK_CELL.x + 1);
  });

  it('ignores a yellow button arrival and leaves the runtime key alone', () => {
    const native = start('native', {}, GOLEM);
    const rest = native.getRuntimeKeyExtra();
    markYellowButtonArrival(world(native), 'S');
    expect(tankOf(native, GOLEM).pendingSteer).toBeUndefined();
    markYellowButtonArrival(world(native), 'S', FOREIGN_DUE);
    expect(tankOf(native, GOLEM).cc2SteerQueue).toBeUndefined();
    tankOf(native, GOLEM).pendingSteer = 'E';
    expect(native.getRuntimeKeyExtra()).toBe(rest);
  });
});

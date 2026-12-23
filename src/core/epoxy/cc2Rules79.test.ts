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
 * CC2 rules 79 (level 133): on the CC2 engine a yellow tank let out of a clone machine takes a normal step out of it, not a cooldown
 * of its own, and a yellow tank whose decided step is refused keeps no cooldown, on any tile, so a steer pressed afterwards is taken in
 * the same tic. The tank is `puppet`, the yellow tank of CC2 imports (golem_yellow is Epoxy-only). Lexy lanes (a pending steer to the east in each; "tic" is the Lexy tic, one Epoxy tick):
 *   - the player presses the red button at t8f1, exit floor: the tank moves at t12; onto ice or force_floor_s: t10 then t14; onto a
 *     turning force floor: t10, t14;
 *   - a block presses at t10f0, template listed after the block, exit floor: t14; onto ice: t12, t16;
 *   - blocked east at t6f0, pressed west at t8f0: the tank moves west at t8.
 *
 * Known gaps, stated and not fixed here:
 *   - Cloned gliders and blue tanks have the same slide-exit fault (cc2CloneSlideStep.test.ts pins today's behaviour from MAP099).
 *   - A template listed before the pressing block is one tic late, as for gliders and blue tanks (Lexy: floor t13, Epoxy t14).
 *   - A cloned blue tank that presses a yellow button acts one tic early (t7, Lexy t8); the old cooldown of the yellow tank hid it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ConfigRegistry } from '../../config/ConfigRegistry';
import { CC2_TEST_RECORD, ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { buildTestLevel } from '../../test/buildTestLevel';
import { playMove } from '../../test/cc2Play';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction, EntityPlacement, RuntimeEntity, SignalLink } from '../types';
import { spawnFromCloner } from './epoxyDevices';
import { markYellowButtonArrival } from './epoxySteering';
import type { EpoxyContext, EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const TANK = 'puppet';
const BLOCK = 'dirt_block';
const CLONER_X = 7;
const CLONER_Y = 8;
const SPAWN_X = CLONER_X + 1;
const BUTTON_ROW = ROOM_ROW;
const PLAYER_X = 2;
const WATCH_TICKS = 24;
/** Idle ticks before the player's press, so that it lands at Lexy t8 (the lane of cc2CloneBeforePass.test.ts starts at t4). */
const PLAYER_PRESS_DELAY = 4;
/** Idle ticks before the push of the block, so that it presses at Lexy t10f0. */
const BLOCK_PRESS_DELAY = 6;
/** The first tick after the flush of the player's step end is Lexy tic 4 (cc2CloneBeforePass.test.ts). */
const FLUSH_TIC_BASE = 3;
/** Ticks from a press to the first step of a tank let out onto a plain cell (Lexy t8 -> t12, t10 -> t14). */
const PLAIN_RELEASE_TICKS = 4;
const MAX_TICKS = 40;
const CC3D_RELEASE_COOLDOWN = 9;
const ARENA_X = 8;
const ARENA_Y = 8;
const BLOCKER_X = ARENA_X + 1;
const BEHIND_X = BLOCKER_X + 1;

const worldOf = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;
const ctxOf = (engine: GameEngine): EpoxyContext => (engine as unknown as { ctx: EpoxyContext }).ctx;
const tankOf = (engine: GameEngine): RuntimeEntity => engine.getEntities().find((e) => e.type === TANK) as RuntimeEntity;

interface Lane {
  /** The tick (after the press) in which the clone first showed. */
  born: number;
  /** The cells the clone took, with the tick of each (from the press tick, 0). */
  moves: { tick: number; x: number; y: number }[];
}

/** Watches the clone for WATCH_TICKS ticks after the press, giving it a pending steer to the east the tick it shows. */
function watchClone(engine: GameEngine, firstTick: number): Lane {
  let born = -1;
  const moves: Lane['moves'] = [];
  let last = '';
  for (let k = firstTick; k < firstTick + WATCH_TICKS; k++) {
    engine.tick();
    const clone = engine.getEntities().find((e) => e.type === TANK && !(e.x === CLONER_X && e.y === CLONER_Y));
    if (clone === undefined) continue;
    if (born < 0) {
      born = k;
      clone.pendingSteer = 'E';
    }
    const here = `${clone.x},${clone.y}`;
    if (k > born && here !== last) moves.push({ tick: k - born, x: clone.x, y: clone.y });
    last = here;
  }
  return { born, moves };
}

/** The player steps onto the red button wired to the clone machine; returns the Lexy tic of the press and what the clone did. */
function playerPress(floor: string, mode: RoomMode = 'cc2'): { tic: number; lane: Lane } {
  const level = room({
    mode,
    startX: PLAYER_X,
    terrain: { [`${PLAYER_X + 1},${BUTTON_ROW}`]: 'button_red', [`${CLONER_X},${CLONER_Y}`]: 'clone_machine', [`${SPAWN_X},${CLONER_Y}`]: floor },
    entities: [{ type: TANK, x: CLONER_X, y: CLONER_Y, dir: 'E' }]
  });
  level.cloneLinks = [{ buttonX: PLAYER_X + 1, buttonY: BUTTON_ROW, clonerX: CLONER_X, clonerY: CLONER_Y, templateType: TANK, templateDir: 'E' }];
  const engine = new GameEngine();
  engine.loadLevel(level);
  for (let i = 0; i < PLAYER_PRESS_DELAY; i++) engine.tick();
  expect(playMove(engine, 'E').accepted).toBe(true);
  let guard = 0;
  while (engine.getPlayer().moveCooldown > 0 && guard++ < MAX_TICKS) engine.tick();
  engine.attemptPlayerMove('N');
  engine.flushPendingStepEnd();
  const lane = watchClone(engine, 1);
  return { tic: PLAYER_PRESS_DELAY + FLUSH_TIC_BASE + lane.born, lane };
}

/** The player pushes a block east onto the red button; `tankFirst` lists the template before the block. */
function blockPress(tankFirst: boolean, floor = 'floor'): { tic: number; lane: Lane } {
  const entities: EntityPlacement[] = [
    { type: BLOCK, x: PLAYER_X + 1, y: BUTTON_ROW, dir: 'E' },
    { type: TANK, x: CLONER_X, y: CLONER_Y, dir: 'E' }
  ];
  const level = room({
    mode: 'cc2',
    startX: PLAYER_X,
    terrain: { [`${PLAYER_X + 2},${BUTTON_ROW}`]: 'button_red', [`${CLONER_X},${CLONER_Y}`]: 'clone_machine', [`${SPAWN_X},${CLONER_Y}`]: floor },
    entities: tankFirst ? entities.slice().reverse() : entities
  });
  level.cloneLinks = [{ buttonX: PLAYER_X + 2, buttonY: BUTTON_ROW, clonerX: CLONER_X, clonerY: CLONER_Y, templateType: TANK, templateDir: 'E' }];
  const engine = new GameEngine();
  engine.loadLevel(level);
  for (let i = 0; i < BLOCK_PRESS_DELAY; i++) engine.tick();
  expect(engine.attemptPlayerMove('E')).toBe(true);
  const lane = watchClone(engine, 1);
  // The input is played by the tick that follows it; the tic is the one before the tick count.
  return { tic: BLOCK_PRESS_DELAY + lane.born - 1, lane };
}

describe('CC2 rules 79: a yellow tank let out of a cloner takes a normal step', () => {
  it('presses at t8f1 onto floor and moves at t12 (Lexy)', () => {
    const { tic, lane } = playerPress('floor');
    expect(tic).toBe(8);
    expect(lane.moves).toEqual([{ tick: PLAIN_RELEASE_TICKS, x: SPAWN_X + 1, y: CLONER_Y }]);
    expect(tic + lane.moves[0].tick).toBe(12);
  });

  it('is pressed by a block at t10f0, template after the block, and moves at t14 (Lexy)', () => {
    const { tic, lane } = blockPress(false);
    expect(tic).toBe(10);
    expect(tic + lane.moves[0].tick).toBe(14);
    expect(lane.moves).toEqual([{ tick: PLAIN_RELEASE_TICKS, x: SPAWN_X + 1, y: CLONER_Y }]);
  });

  it('moves at t14 with the template listed before the block (known gap: Lexy t13, one tic late here)', () => {
    const { tic, lane } = blockPress(true);
    expect(tic).toBe(10);
    expect(tic + lane.moves[0].tick).toBe(14);
  });

  it.each([
    ['ice', [2, 6]],
    ['force_s', [2, 6]],
    ['force_cycle', [2, 6]]
  ] as const)('presses at t8f1 onto %s and moves at t10 then t14 (Lexy)', (floor, ticks) => {
    const { tic, lane } = playerPress(floor);
    expect(tic).toBe(8);
    expect(lane.moves.map((m) => tic + m.tick)).toEqual([10, 14]);
    expect(lane.moves.map((m) => m.tick)).toEqual(ticks);
  });

  it('slides east on ice and takes the steer east after it (Lexy t10 east, t14 east)', () => {
    expect(playerPress('ice').lane.moves.map((m) => [m.x, m.y])).toEqual([[SPAWN_X + 1, CLONER_Y], [SPAWN_X + 2, CLONER_Y]]);
  });

  it('is carried south by force_floor_s then steered east (Lexy t10 south, t14 east)', () => {
    expect(playerPress('force_s').lane.moves.map((m) => [m.x, m.y])).toEqual([[SPAWN_X, CLONER_Y + 1], [SPAWN_X + 1, CLONER_Y + 1]]);
  });

  it('is pressed by a block at t10f0, template after the block, onto ice: t12 then t16 (Lexy)', () => {
    const { tic, lane } = blockPress(false, 'ice');
    expect(tic).toBe(10);
    expect(lane.moves.map((m) => tic + m.tick)).toEqual([12, 16]);
  });

  it('is pressed by a block, template before the block, onto ice: Lexy t11 then t15, one tic late here (known gap)', () => {
    const { tic, lane } = blockPress(true, 'ice');
    expect(tic).toBe(10);
    expect(lane.moves.map((m) => tic + m.tick)).toEqual([12, 16]);
  });

  it('takes the plain step from the cloner: a cooldown of the step, not of the monster interval', () => {
    const engine = new GameEngine();
    engine.loadLevel(room({ mode: 'cc2', terrain: { [`${CLONER_X},${CLONER_Y}`]: 'clone_machine' }, entities: [{ type: TANK, x: CLONER_X, y: CLONER_Y, dir: 'E' }] }));
    spawnFromCloner(ctxOf(engine), CLONER_X, CLONER_Y, TANK, 'E');
    const clone = engine.getEntities().find((e) => e.type === TANK && e.x === SPAWN_X) as RuntimeEntity;
    // ccStepTicks of the tank less the tick the step has already run.
    expect(clone.cooldownTicks).toBe(3);
  });

  it('is undone after the clone is born and the press replayed: the clone is gone, then takes the same step', () => {
    const level = room({
      mode: 'cc2',
      startX: PLAYER_X,
      terrain: { [`${PLAYER_X + 1},${BUTTON_ROW}`]: 'button_red', [`${CLONER_X},${CLONER_Y}`]: 'clone_machine' },
      entities: [{ type: TANK, x: CLONER_X, y: CLONER_Y, dir: 'E' }]
    });
    level.cloneLinks = [{ buttonX: PLAYER_X + 1, buttonY: BUTTON_ROW, clonerX: CLONER_X, clonerY: CLONER_Y, templateType: TANK, templateDir: 'E' }];
    const engine = new GameEngine();
    engine.loadLevel(level);
    for (let i = 0; i < PLAYER_PRESS_DELAY; i++) engine.tick();
    expect(playMove(engine, 'E').accepted).toBe(true);
    let guard = 0;
    while (engine.getPlayer().moveCooldown > 0 && guard++ < MAX_TICKS) engine.tick();
    const clones = (): number => engine.getEntities().filter((e) => e.type === TANK && !(e.x === CLONER_X && e.y === CLONER_Y)).length;
    engine.attemptPlayerMove('N');
    engine.flushPendingStepEnd();
    engine.tick();
    expect(clones()).toBe(1);
    expect(engine.undo()).toBe(true);
    expect(clones()).toBe(0);
    engine.attemptPlayerMove('N');
    engine.flushPendingStepEnd();
    expect(watchClone(engine, 1).moves).toEqual([{ tick: PLAIN_RELEASE_TICKS, x: SPAWN_X + 1, y: CLONER_Y }]);
  });

  it('keeps the interval of the monster on a native level and on classic rules', () => {
    for (const mode of ['native', 'cc'] as const) {
      const engine = new GameEngine();
      engine.loadLevel(room({ mode, terrain: { [`${CLONER_X},${CLONER_Y}`]: 'clone_machine' }, entities: [{ type: TANK, x: CLONER_X, y: CLONER_Y, dir: 'E' }] }));
      spawnFromCloner(ctxOf(engine), CLONER_X, CLONER_Y, TANK, 'E');
      const clone = engine.getEntities().find((e) => e.type === TANK && e.x === SPAWN_X) as RuntimeEntity;
      expect(clone.cooldownTicks, mode).toBe(ConfigRegistry.getEntityDef(TANK)?.moveIntervalTicks);
    }
  });

  it('leaves the CC3D pace alone', () => {
    const engine = new GameEngine();
    engine.loadLevel(room({ mode: 'cc2', terrain: { [`${CLONER_X},${CLONER_Y}`]: 'clone_machine' }, entities: [{ type: TANK, x: CLONER_X, y: CLONER_Y, dir: 'E' }] }));
    worldOf(engine).cc3dPace = true;
    spawnFromCloner(ctxOf(engine), CLONER_X, CLONER_Y, TANK, 'E');
    const clone = engine.getEntities().find((e) => e.type === TANK && e.x === SPAWN_X) as RuntimeEntity;
    // The cooldown of the CC3D release (cc3dReleaseStepTicks), reached before the branch of rules 79.
    expect(clone.cooldownTicks).toBe(CC3D_RELEASE_COOLDOWN);
  });
});

interface Arena {
  engine: GameEngine;
  tank: RuntimeEntity;
}

/** A yellow tank at (8, 8) facing east with `terrain` and `entities` around it, holding a pending steer to the east. */
function arena(terrain: Record<string, string>, entities: EntityPlacement[] = [], mode: RoomMode = 'cc2'): Arena {
  const engine = new GameEngine();
  engine.loadLevel(room({ mode, terrain, entities: [{ type: TANK, x: ARENA_X, y: ARENA_Y, dir: 'E' }, ...entities] }));
  const tank = tankOf(engine);
  tank.pendingSteer = 'E';
  return { engine, tank };
}

/** Ticks until the blocked tank has surely tried its steer east, then presses `dir` and returns the cell after the next tick. */
function pressAfterBlock(a: Arena, dir: Direction, waitTicks: number): { x: number; y: number } {
  for (let i = 0; i < waitTicks; i++) a.engine.tick();
  markYellowButtonArrival(worldOf(a.engine), dir);
  a.engine.tick();
  return { x: a.tank.x, y: a.tank.y };
}

describe('CC2 rules 79: a yellow tank whose step is refused keeps no cooldown', () => {
  const BLOCKED_WAIT = 6;
  const wall = { [`${BLOCKER_X},${ARENA_Y}`]: 'wall' };
  const cases: { name: string; terrain: Record<string, string>; entities: EntityPlacement[] }[] = [
    { name: 'a wall', terrain: wall, entities: [] },
    { name: 'a block with a wall behind it', terrain: { [`${BEHIND_X},${ARENA_Y}`]: 'wall' }, entities: [{ type: BLOCK, x: BLOCKER_X, y: ARENA_Y, dir: 'E' }] },
    { name: 'another tank', terrain: { [`${BEHIND_X},${ARENA_Y}`]: 'wall' }, entities: [{ type: 'golem_blue', x: BLOCKER_X, y: ARENA_Y, dir: 'W' }] },
    { name: 'a wall on a track', terrain: { ...wall, [`${ARENA_X},${ARENA_Y}`]: 'rail_ew' }, entities: [] },
    { name: 'a wall on a slide cell', terrain: { ...wall, [`${ARENA_X},${ARENA_Y}`]: 'ice' }, entities: [] }
  ];

  it.each(cases)('stays ready when refused by $name, so a steer to the west is taken in its own tick', ({ terrain, entities }) => {
    const a = arena(terrain, entities);
    for (let i = 0; i < BLOCKED_WAIT; i++) {
      a.engine.tick();
      expect([a.tank.x, a.tank.cooldownTicks]).toEqual([ARENA_X, 0]);
    }
    markYellowButtonArrival(worldOf(a.engine), 'W');
    a.engine.tick();
    expect(a.tank.x).toBe(ARENA_X - 1);
  });

  it('blocked east at t6, pressed west at t8: moves at t8 (Lexy; the old cooldown made it t10)', () => {
    const a = arena(wall);
    delete a.tank.pendingSteer;
    // The steer east is set so that the refusal comes at tick 6; the press west lands two ticks later, at tick 8.
    for (let i = 0; i < 5; i++) a.engine.tick();
    a.tank.pendingSteer = 'E';
    a.engine.tick();
    expect([a.tank.x, a.tank.cooldownTicks]).toEqual([ARENA_X, 0]);
    a.engine.tick();
    expect(pressAfterBlock(a, 'W', 0)).toEqual({ x: ARENA_X - 1, y: ARENA_Y });
  });

  it('takes two presses in quick succession one after the other, the second after the step of the first', () => {
    const a = arena(wall);
    for (let i = 0; i < 6; i++) a.engine.tick();
    markYellowButtonArrival(worldOf(a.engine), 'W');
    a.engine.tick();
    expect(a.tank.x).toBe(ARENA_X - 1);
    markYellowButtonArrival(worldOf(a.engine), 'E');
    const xs: number[] = [];
    for (let i = 0; i < 4; i++) {
      a.engine.tick();
      xs.push(a.tank.x);
    }
    expect(xs).toEqual([ARENA_X - 1, ARENA_X - 1, ARENA_X - 1, ARENA_X]);
  });

  it('keeps the old cooldown on a native level and on classic rules', () => {
    for (const mode of ['native', 'cc'] as const) {
      const a = arena(wall, [], mode);
      let cooledDown = false;
      for (let i = 0; i < 12; i++) {
        a.engine.tick();
        if (a.tank.cooldownTicks > 0) cooledDown = true;
      }
      expect(cooledDown, mode).toBe(true);
    }
  });

  it('a refused tank has no cooldown on the CC3D pace either', () => {
    const a = arena(wall);
    worldOf(a.engine).cc3dPace = true;
    // Play is begun: on a converted CC3D level nothing acts before the first step.
    a.engine.beginPlayForTests();
    const trace: number[] = [];
    for (let i = 0; i < 6; i++) {
      a.engine.tick();
      trace.push(a.tank.cooldownTicks);
    }
    expect(trace).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('regression check: a tank sealed on a pink button fires the wired cloner once and stays ready', () => {
    const PLATE_X = 1;
    const PLATE_ROW = 3;
    const CLONE_X = 5;
    const ROW = 1;
    const link: SignalLink = { fromX: PLATE_X, fromY: PLATE_ROW, toX: CLONE_X, toY: ROW };
    const built = buildTestLevel(['#########', '#@......#', '#########', '#.#######', '#########'], {
      entities: [
        { type: BLOCK, x: CLONE_X, y: ROW, dir: 'E' },
        { type: TANK, x: PLATE_X, y: PLATE_ROW, dir: 'E' }
      ]
    });
    built.terrain[PLATE_ROW][PLATE_X] = 'signal_plate';
    built.terrain[ROW][CLONE_X] = 'clone_machine';
    const level: CompiledLevel = { ...built, signalLinks: [link], cc2: CC2_TEST_RECORD };
    const engine = new GameEngine();
    engine.loadLevel(level);
    tankOf(engine).pendingSteer = 'E';
    for (let i = 0; i < 8; i++) engine.tick();
    expect(tankOf(engine).cooldownTicks).toBe(0);
    expect(engine.getEntities().filter((e) => e.x === CLONE_X + 1 && e.y === ROW)).toHaveLength(1);
  });
});

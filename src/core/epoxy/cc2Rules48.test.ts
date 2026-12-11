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
 * CC2 rules 48: three timing fixes for the CC2 engine, measured against Lexy's Labyrinth on CC2LP1 077 "Repeaters".
 *  1. A clone machine fed through a gate that rises at the load fires in the frame-0 wire phase of tic 0 (game.js:871-888), so its
 *     clone is released at frame 0 like any frame-0 release (a directly wired one keeps its own path).
 *  2. A monster a clone machine lets out in the wire phase of a tick end is a step under way: a bomb, water, fire or slime acts when
 *     that step ends (game.js:2218-2242), not on the release.
 *  3. A monster's own main-pass step onto a bomb ends in frame 1 of the fourth tick after, in the pass its plain button press is applied
 *     in. A pre-pass step and a clone's release step keep the timing they had. A trap ejection is removed when its step ends, whoever
 *     opened the trap.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { buildTestLevel } from '../../test/buildTestLevel';
import { playMove } from '../../test/cc2Play';
import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { Cc2LevelData, CompiledLevel, Direction, SignalLink } from '../types';
import type { EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const CC2_RECORD = { v: 1, sha256: 'ab'.repeat(32), file: 'one.c2m', order: 1, gridHash: 'x' } as Cc2LevelData;
const NOT_GATE = 'signal_gate_not_cc2';
const OR_GATE = 'signal_gate_or_cc2';
const PLATE = 'signal_plate';
const CLONE_MACHINE = 'clone_machine';
const BLOCK = 'dirt_block';
const FIREBALL = 'fireball';
const WALKER = 'walker';
const MIRROR = 'mirror_chip';
const TELEPORT = 'teleport_forward';
const GREEN_BUTTON = 'button_green';
const GREEN_WALL = 'toggle_wall_closed';
const GREEN_WALL_OPEN = 'toggle_wall_open';
const WALL_X = 9;
const WALL_Y = 3;
const BLOB = 'blob';
const GLIDER = 'glider';
const BOMB = 'bomb';
const WATER = 'water';
const SEED = 3;

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

// ---- Fix 1: the tic-0 wire phase is a frame-0 release ----

const GATE_X = 5;
const SINK_X = 8;
const CLONE_X = SINK_X + 1;
const LANE_TICKS = 10;
/** Lexy tic 4 (0-based) is the first step of the tic-0 clone off its landing cell: the fifth tick Epoxy counts. */
const FIRST_STEP_TICK = 5;
/** A frame-0 release of a block: its 12-frame step is held to the fourth tick, where it ends (ticks 1 to 3 hold the whole step). */
const BLOCK_STEP_HELD_TICKS = 4;
const BLOCK_STEP_END_TICK = 4;

/** A clone machine fed by an unwired NOT gate (it is on from the load): the clone is made by the tic-0 wire phase. */
function gateLane(type: string): GameEngine {
  const level = room({
    mode: 'cc2',
    startX: 1,
    terrain: { [`${GATE_X},${ROOM_ROW}`]: NOT_GATE, [`${SINK_X},${ROOM_ROW}`]: CLONE_MACHINE },
    entities: [{ type, x: SINK_X, y: ROOM_ROW, dir: 'E' }]
  });
  const links: SignalLink[] = [{ fromX: GATE_X, fromY: ROOM_ROW, toX: SINK_X, toY: ROOM_ROW }];
  level.signalLinks = links;
  const engine = new GameEngine();
  engine.loadLevel(level, SEED);
  return engine;
}

/** A clone machine wired straight to a plate a block holds at the load: no gate between them. */
function directLane(type: string): GameEngine {
  const level = room({
    mode: 'cc2',
    startX: 1,
    terrain: { [`2,${ROOM_ROW}`]: PLATE, [`${SINK_X},${ROOM_ROW}`]: CLONE_MACHINE },
    entities: [
      { type: BLOCK, x: 2, y: ROOM_ROW, dir: 'E' },
      { type, x: SINK_X, y: ROOM_ROW, dir: 'E' }
    ]
  });
  const links: SignalLink[] = [{ fromX: 2, fromY: ROOM_ROW, toX: SINK_X, toY: ROOM_ROW }];
  level.signalLinks = links;
  const engine = new GameEngine();
  engine.loadLevel(level, SEED);
  return engine;
}

/** The tick whose end first shows an entity of `type` east of the landing cell of the clone. */
function firstStepTick(engine: GameEngine, type: string): number {
  engine.tick();
  expect(engine.getEntities().some((e) => e.type === type && e.x === CLONE_X)).toBe(true);
  for (let i = 1; i < LANE_TICKS; i++) {
    engine.tick();
    if (engine.getEntities().some((e) => e.type === type && e.x > CLONE_X)) return engine.getTick();
  }
  return -1;
}

/** The held step of the cloned block, tick after tick: its remaining frame wait, undefined once the step has ended. */
function blockArrivalTrace(engine: GameEngine): (number | undefined)[] {
  const trace: (number | undefined)[] = [];
  for (let i = 0; i < BLOCK_STEP_END_TICK; i++) {
    engine.tick();
    trace.push(engine.getEntities().find((e) => e.type === BLOCK && e.x === CLONE_X)?.arrivalTicks);
  }
  return trace;
}

describe('a clone machine fired in the load wire phase (tic 0)', () => {
  it('lets a monster out through a gate as a frame-0 release: it leaves its landing cell at Lexy tic 4 (CC2LP1 077)', () => {
    expect(firstStepTick(gateLane(FIREBALL), FIREBALL)).toBe(FIRST_STEP_TICK);
  });

  it('holds a gate-fed block clone in its whole 12-frame step from frame 0', () => {
    expect(blockArrivalTrace(gateLane(BLOCK))).toEqual([BLOCK_STEP_HELD_TICKS, BLOCK_STEP_HELD_TICKS, BLOCK_STEP_HELD_TICKS, undefined]);
  });

  it('leaves a directly wired clone machine on its own timing: block and monster', () => {
    expect(blockArrivalTrace(directLane(BLOCK))).toEqual([BLOCK_STEP_HELD_TICKS, BLOCK_STEP_HELD_TICKS, BLOCK_STEP_HELD_TICKS, undefined]);
    expect(firstStepTick(directLane(FIREBALL), FIREBALL)).toBe(FIRST_STEP_TICK);
  });
});

// ---- Fix 2: a tick-end clone is a step under way ----

const PLATE_X = 3;
const OR_X = 4;
const TICK_END_SINK_X = 9;
const TICK_END_CLONE_X = TICK_END_SINK_X + 1;
const TICK_END_TICKS = 16;
/** Ticks from the release tick (frame 2 of tic T) to the tick whose start ends the 12-frame step (frame 1 of tic T + 4). */
const STEP_END_TICKS = 4;

/** A plate, an OR gate and a clone machine in a row; a walker template; the cell east of the machine holds `hazard`. */
function tickEndLane(mode: RoomMode, hazard: 'bomb' | 'water'): GameEngine {
  const cell = `${TICK_END_CLONE_X},${ROOM_ROW}`;
  return wiredTickEndLane(mode, hazard === 'water' ? { [cell]: WATER } : {}, hazard === 'bomb' ? { [cell]: BOMB } : {});
}

/** The tick-end lane with extra terrain and items: the player steps onto the plate in the first tick. */
function wiredTickEndLane(mode: RoomMode, extraTerrain: Record<string, string>, items: Record<string, string>): GameEngine {
  const level: CompiledLevel = room({
    mode,
    startX: PLATE_X - 1,
    terrain: { [`${PLATE_X},${ROOM_ROW}`]: PLATE, [`${OR_X},${ROOM_ROW}`]: OR_GATE, [`${TICK_END_SINK_X},${ROOM_ROW}`]: CLONE_MACHINE, ...extraTerrain },
    items,
    entities: [{ type: WALKER, x: TICK_END_SINK_X, y: ROOM_ROW, dir: 'E' }]
  });
  const links: SignalLink[] = [
    { fromX: PLATE_X, fromY: ROOM_ROW, toX: OR_X, toY: ROOM_ROW },
    { fromX: OR_X, fromY: ROOM_ROW, toX: TICK_END_SINK_X, toY: ROOM_ROW }
  ];
  level.signalLinks = links;
  const engine = new GameEngine();
  engine.loadLevel(level, SEED);
  engine.attemptPlayerMove('E');
  return engine;
}

/** Per tick: W when a walker stands east of the machine, b while the bomb lies there, then the walkers on the machine cell. */
function tickEndTrace(engine: GameEngine): string[] {
  const trace: string[] = [];
  for (let i = 0; i < TICK_END_TICKS; i++) {
    engine.tick();
    const out = engine.getEntities().some((e) => e.x === TICK_END_CLONE_X && e.y === ROOM_ROW);
    const bomb = engine.getItems()[ROOM_ROW][TICK_END_CLONE_X] === BOMB;
    const machine = engine.getEntities().filter((e) => e.x === TICK_END_SINK_X && e.y === ROOM_ROW).length;
    trace.push(`${engine.getTick()}:${out ? 'W' : '-'}${bomb ? 'b' : '-'}${machine}`);
  }
  return trace;
}

describe('a monster a clone machine lets out in the wire phase of a tick end', () => {
  it('stays on its bomb for its whole release step, then goes with it (CC2LP1 077)', () => {
    const trace = tickEndTrace(tickEndLane('cc2', 'bomb'));
    const releaseIndex = trace.findIndex((s) => !s.endsWith('-b1'));
    expect(releaseIndex, trace.join(' ')).toBeGreaterThan(0);
    for (let k = 0; k < STEP_END_TICKS; k++) expect(trace[releaseIndex + k], trace.join(' ')).toMatch(/:Wb1$/);
    expect(trace[releaseIndex + STEP_END_TICKS], trace.join(' ')).toMatch(/:--1$/);
  });

  it('stays in the water until its release step ends, then drowns', () => {
    const trace = tickEndTrace(tickEndLane('cc2', 'water'));
    const releaseIndex = trace.findIndex((s) => !s.endsWith('--1'));
    expect(releaseIndex, trace.join(' ')).toBeGreaterThan(0);
    for (let k = 0; k < STEP_END_TICKS; k++) expect(trace[releaseIndex + k], trace.join(' ')).toMatch(/:W-1$/);
    expect(trace[releaseIndex + STEP_END_TICKS], trace.join(' ')).toMatch(/:--1$/);
  });

  // A button under the release step is still pressed at the release (only the bomb, water, fire, slime, flame jet, transmogrifier, light
  // switch and teleporter wait for the step end): the press is not lost to a clone that has moved on by then.
  it('still works a green button under its release step', () => {
    const engine = wiredTickEndLane('cc2', { [`${TICK_END_CLONE_X},${ROOM_ROW}`]: GREEN_BUTTON, [`${WALL_X},${WALL_Y}`]: GREEN_WALL }, {});
    const w = world(engine);
    for (let i = 0; i < TICK_END_TICKS && w.terrain[WALL_Y][WALL_X] === GREEN_WALL; i++) engine.tick();
    expect(w.terrain[WALL_Y][WALL_X]).toBe(GREEN_WALL_OPEN);
  });

  it('puts a teleporter under its release step through when the step ends, not at once', () => {
    const exitY = ROOM_ROW + 3;
    const engine = wiredTickEndLane('cc2', { [`${TICK_END_CLONE_X},${ROOM_ROW}`]: TELEPORT, [`${TICK_END_CLONE_X},${exitY}`]: TELEPORT }, {});
    const where = (): string => engine.getEntities().filter((e) => e.type === WALKER && e.x >= TICK_END_CLONE_X).map((e) => `${e.x},${e.y}`).join('/');
    let releaseTick = -1;
    for (let i = 0; i < TICK_END_TICKS && releaseTick < 0; i++) {
      engine.tick();
      if (where() !== '') releaseTick = engine.getTick();
    }
    expect(releaseTick).toBeGreaterThan(0);
    for (let k = 0; k < STEP_END_TICKS; k++) {
      expect(where(), `tick ${engine.getTick()}`).toBe(`${TICK_END_CLONE_X},${ROOM_ROW}`);
      engine.tick();
    }
    expect(where()).toBe(`${TICK_END_CLONE_X + 1},${exitY}`);
  });
});

// ---- Fix 4: a main-pass step onto a bomb ----

const MAIN_PASS_TICKS = 60;
const CHANNEL_BUTTON = 'toggle_button_red';
const CHANNEL_WALL = 'toggle_wall_red_closed';
const CHANNEL_WALL_OPEN = 'toggle_wall_red_open';
const WALKER_START_X = 4;
const TARGET_OFFSET = 2;
const WALL = 'wall';

/**
 * A lone monster walled in on three sides so it can only walk east onto the cell two cells away. Returns the tick the monster is gone
 * (-1 when never) and the tick the red wall opened (-1 when never).
 */
function mainPassStep(type: string, bomb: boolean, button: boolean): { gone: number; opened: number } {
  const targetX = WALKER_START_X + TARGET_OFFSET;
  const level = room({
    mode: 'cc2',
    startX: 1,
    terrain: {
      [`${WALKER_START_X},${ROOM_ROW - 1}`]: WALL,
      [`${WALKER_START_X},${ROOM_ROW + 1}`]: WALL,
      [`${WALKER_START_X - 1},${ROOM_ROW}`]: WALL,
      ...(button ? { [`${targetX},${ROOM_ROW}`]: CHANNEL_BUTTON, [`${WALL_X},${WALL_Y}`]: CHANNEL_WALL } : {})
    },
    items: bomb ? { [`${targetX},${ROOM_ROW}`]: BOMB } : {},
    entities: [{ type, x: WALKER_START_X, y: ROOM_ROW, dir: 'E' }]
  });
  const engine = new GameEngine();
  engine.loadLevel(level);
  let gone = -1;
  let opened = -1;
  for (let i = 0; i < MAIN_PASS_TICKS; i++) {
    engine.tick();
    if (gone < 0 && !world(engine).entities.some((e) => e.type === type)) gone = engine.getTick();
    if (opened < 0 && button && world(engine).terrain[WALL_Y][WALL_X] === CHANNEL_WALL_OPEN) opened = engine.getTick();
  }
  return { gone, opened };
}

describe('a monster stepping onto a bomb in its own turn of the main pass', () => {
  // The removal and the press of the same step belong to one pass: the bomb goes in the pass the plain button press is applied in.
  it.each([WALKER, BLOB])('goes in the pass its plain button press is applied in (%s)', (type) => {
    const plain = mainPassStep(type, false, true);
    expect(plain.opened).toBeGreaterThan(0);
    const bomb = mainPassStep(type, true, false);
    expect(bomb.gone).toBe(plain.opened);
  });

  it.each([WALKER, BLOB])('still presses the button under its bomb in the pass the bomb goes (%s)', (type) => {
    const both = mainPassStep(type, true, true);
    expect(both.gone).toBeGreaterThan(0);
    expect(both.opened).toBe(both.gone);
    expect(both.opened).toBe(mainPassStep(type, false, true).opened);
  });
});

/** Ticks until a monster of `type` is gone, counted from the current tick (-1 when never). */
function goneTick(engine: GameEngine, type: string): number {
  for (let i = 0; i < MAIN_PASS_TICKS; i++) {
    engine.tick();
    if (!engine.getEntities().some((e) => e.type === type && e.kind === 'monster')) return engine.getTick();
  }
  return -1;
}

describe('a step onto a bomb that is not a main-pass step keeps its timing', () => {
  const GONE_TICK_PRE_PASS = 3;
  const GONE_TICK_CLONE_RELEASED = 9;

  it('a step taken in the frame pre-pass (a forced step retried before the decisions)', () => {
    const built = buildTestLevel(['#####', '#.v..#', '#...@#', '#####'], {
      entities: [
        { type: 'paramecium', x: 2, y: 1, dir: 'S' as Direction },
        { type: FIREBALL, x: 1, y: 2, dir: 'E' as Direction }
      ]
    });
    const level: CompiledLevel = { ...built, cc2: CC2_RECORD };
    level.items[2][2] = BOMB;
    const engine = new GameEngine();
    engine.loadLevel(level);
    expect(goneTick(engine, 'paramecium')).toBe(GONE_TICK_PRE_PASS);
  });

  // A mirror player has its own cadence: its removal keeps the CC3D arithmetic (three ticks after its step, one before a main-pass step).
  it('a mirror player stepping onto a bomb', () => {
    const MIRROR_BOMB_DELAY_TICKS = 3;
    const level = room({ mode: 'cc2', startX: 2, terrain: { [`2,${ROOM_ROW - 1}`]: WALL }, items: { [`7,${ROOM_ROW + 3}`]: BOMB }, entities: [{ type: MIRROR, x: 7, y: ROOM_ROW + 4, dir: 'N' }] });
    const engine = new GameEngine();
    engine.loadLevel(level);
    let steppedTick = -1;
    let goneAt = -1;
    for (let i = 0; i < MAIN_PASS_TICKS && goneAt < 0; i++) {
      engine.attemptPlayerMove('N');
      engine.tick();
      const mirror = engine.getEntities().find((e) => e.type === MIRROR);
      if (mirror === undefined) goneAt = engine.getTick();
      else if (steppedTick < 0 && mirror.y === ROOM_ROW + 3) steppedTick = engine.getTick();
    }
    expect(steppedTick).toBeGreaterThan(0);
    expect(goneAt - steppedTick).toBe(MIRROR_BOMB_DELAY_TICKS);
  });

  it('a clone a monster press lets out inside the tick', () => {
    const level = room({
      mode: 'cc2',
      startX: 1,
      terrain: { [`5,${ROOM_ROW}`]: 'button_red', '7,9': CLONE_MACHINE },
      items: { '8,9': BOMB },
      entities: [
        { type: GLIDER, x: 4, y: ROOM_ROW, dir: 'E' },
        { type: WALKER, x: 7, y: 9, dir: 'E' }
      ]
    });
    const engine = new GameEngine();
    engine.loadLevel(level);
    for (let i = 0; i < MAIN_PASS_TICKS && engine.getItems()[9][8] === BOMB && engine.getTick() < GONE_TICK_CLONE_RELEASED - 1; i++) engine.tick();
    expect(engine.getItems()[9][8]).toBe(BOMB);
    engine.tick();
    expect(engine.getItems()[9][8]).toBeNull();
    expect(engine.getTick()).toBe(GONE_TICK_CLONE_RELEASED);
  });
});

describe('a monster a trap ejects out of turn onto a bomb', () => {
  // Lexy: ejected at t4f1, killed by the bomb at t8f0.
  const GONE_TICK_TRAP_EJECTED = 9;

  it('a monster a trap ejects out of turn', () => {
    const trapX = 9;
    const trapY = 9;
    const buttonX = 3;
    const level = room({ mode: 'cc2', terrain: { [`${buttonX},${ROOM_ROW}`]: 'button_brown', [`${trapX},${trapY}`]: 'trap' }, items: { [`${trapX - 1},${trapY}`]: BOMB }, entities: [{ type: GLIDER, x: trapX, y: trapY, dir: 'W' }] });
    level.trapLinks = [{ buttonX, buttonY: ROOM_ROW, trapX, trapY }];
    const engine = new GameEngine();
    engine.loadLevel(level);
    playMove(engine, 'E');
    for (let guard = 0; engine.getPlayer().moveCooldown > 0 && guard < MAIN_PASS_TICKS; guard++) engine.tick();
    engine.flushPendingStepEnd();
    expect(goneTick(engine, GLIDER)).toBe(GONE_TICK_TRAP_EJECTED);
  });
});

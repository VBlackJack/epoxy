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
 * CC2 rules 62: on the CC2 engine a block that arrives on an orange button in a frame of the pre-pass works its flame jet at once
 * (Lexy button_orange on_arrive, tiletypes.js 2318-2341), so a block that arrives on that jet later in the same frame finds it dark and
 * one listed before the presser still burns; and the step end of the player on a lit flame jet is judged at his own slot in frame 1,
 * after the arrivals of frame 0. Levels off the CC2 engine, and the CC3D pace, keep their behaviour.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { CONVERTED_ID_SUFFIX } from '../cc3d/cc3dConstants';
import { BUTTON_ORANGE_CC2_TILE_ID, FLAME_JET_CC2_OFF_TILE_ID, FLAME_JET_CC2_ON_TILE_ID } from '../coreConstants';
import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, EntityPlacement } from '../types';

const ORANGE = BUTTON_ORANGE_CC2_TILE_ID;
const RED_BUTTON = 'button_red';
const CLONER = 'clone_machine';
const LIT_JET = FLAME_JET_CC2_ON_TILE_ID;
const DARK_JET = FLAME_JET_CC2_OFF_TILE_ID;
const FORCE_EAST = 'force_e';
const DIRT_BLOCK = 'dirt_block';
const FRAME_BLOCK = 'arrow_block_cross';
const CLONE_TEMPLATE = 'bouncer';
const PURPLE_FLOOR = 'purple_floor';
const PURPLE_WALL = 'purple_wall';
const DEATH_FIRE = 'hud.messages.death_fire';
const SETTLE_TICKS = 12;
const MAX_CLONE_TICKS = 40;
const FAR_PLAYER_X = 10;
/** Column of the force floor a block starts on; the button or jet lies one cell east of it. */
const FLOOR_X = 3;
const TARGET_X = FLOOR_X + 1;
const ORANGE_ROW = 2;
const RED_ROW = 4;
const JET_ROW = 6;
const CLONER_CELL = { x: 9, y: 8 };
const PLAYER_START_X = 2;
const PLAYER_JET_X = 3;
const STEP_END_TICKS = 5;
const MAX_WAIT_TICKS = 40;
/** The tick, counted from the step, in which the player dies on a lit jet off the CC2 engine (measured before rules 62). */
const NATIVE_DEATH_TICK = 1;
const CC3D_DEATH_TICK = 1;

beforeEach(() => {
  loadTestConfigs();
});

type Order = 'presserFirst' | 'blockFirst';
type Flavor = RoomMode | 'cc3d';

const dirtOnFloor = (y: number): EntityPlacement => ({ type: DIRT_BLOCK, x: FLOOR_X, y, dir: 'E' });
const frameOnFloor = (y: number): EntityPlacement => ({ type: FRAME_BLOCK, x: FLOOR_X, y, dir: 'E' });

/** The level of `flavor` from a room of the CC2 engine: a CC3D level is the native room under a converted id. */
function inFlavor(flavor: Flavor, level: CompiledLevel, links: CompiledLevel['signalLinks']): CompiledLevel {
  const linked = { ...level, signalLinks: links };
  return flavor === 'cc3d' ? { ...linked, id: `lane${CONVERTED_ID_SUFFIX}` } : linked;
}

/**
 * Two blocks slide east off force floors onto one cell each in the same pre-pass frame: a dirt block onto an orange button, a frame
 * block onto the lit flame jet that button works. The entity list order sets which of them acts first (the actors act in reverse list order).
 */
function orangeScene(flavor: Flavor, order: Order): GameEngine {
  const mode: RoomMode = flavor === 'cc3d' ? 'native' : flavor;
  const base = room({
    mode,
    startX: FAR_PLAYER_X,
    terrain: {
      [`${FLOOR_X},${ORANGE_ROW}`]: FORCE_EAST,
      [`${TARGET_X},${ORANGE_ROW}`]: ORANGE,
      [`${FLOOR_X},${JET_ROW}`]: FORCE_EAST,
      [`${TARGET_X},${JET_ROW}`]: LIT_JET
    },
    entities: order === 'presserFirst' ? [frameOnFloor(JET_ROW), dirtOnFloor(ORANGE_ROW)] : [dirtOnFloor(ORANGE_ROW), frameOnFloor(JET_ROW)]
  });
  const engine = new GameEngine();
  engine.loadLevel(inFlavor(flavor, base, [{ fromX: TARGET_X, fromY: ORANGE_ROW, toX: TARGET_X, toY: JET_ROW }]));
  // Play is begun: on a converted CC3D level nothing acts before the first step.
  if (flavor === 'cc3d') engine.beginPlayForTests();
  for (let t = 0; t < SETTLE_TICKS; t++) engine.tick();
  return engine;
}

const frameBlockOf = (engine: GameEngine) => engine.getEntities().find((e) => e.type === FRAME_BLOCK);
const jetOf = (engine: GameEngine): string => engine.getTerrain()[JET_ROW][TARGET_X];

describe('CC2 engine: an orange button works its flame jet at the arrival of the actor that presses it', () => {
  it('turns the jet off before a block that arrives on it later in the same frame, so the block survives', () => {
    const engine = orangeScene('cc2', 'presserFirst');
    expect(frameBlockOf(engine)).toMatchObject({ x: TARGET_X, y: JET_ROW });
    expect(jetOf(engine)).toBe(DARK_JET);
  });

  it('still burns a block that acts before the presser in the list order, and the jet still goes out', () => {
    const engine = orangeScene('cc2', 'blockFirst');
    expect(frameBlockOf(engine)).toBeUndefined();
    expect(jetOf(engine)).toBe(DARK_JET);
  });

  it('toggles the jet once only: the frame wire phase does not turn it on again', () => {
    for (const order of ['presserFirst', 'blockFirst'] as const) {
      const engine = orangeScene('cc2', order);
      for (let t = 0; t < SETTLE_TICKS; t++) engine.tick();
      expect(jetOf(engine)).toBe(DARK_JET);
    }
  });
});

describe('CC2 engine: an orange button that feeds something other than a flame jet keeps the wire-phase timing', () => {
  it('lets a block listed after the presser step onto a purple floor, which only turns into a wall in the wire phase', () => {
    const base = room({
      mode: 'cc2',
      startX: FAR_PLAYER_X,
      terrain: {
        [`${FLOOR_X},${ORANGE_ROW}`]: FORCE_EAST,
        [`${TARGET_X},${ORANGE_ROW}`]: ORANGE,
        [`${FLOOR_X},${JET_ROW}`]: FORCE_EAST,
        [`${TARGET_X},${JET_ROW}`]: PURPLE_FLOOR
      },
      entities: [frameOnFloor(JET_ROW), dirtOnFloor(ORANGE_ROW)]
    });
    const engine = new GameEngine();
    engine.loadLevel(inFlavor('cc2', base, [{ fromX: TARGET_X, fromY: ORANGE_ROW, toX: TARGET_X, toY: JET_ROW }]));
    for (let t = 0; t < SETTLE_TICKS; t++) engine.tick();
    expect(frameBlockOf(engine)).toMatchObject({ x: TARGET_X, y: JET_ROW });
    expect(jetOf(engine)).toBe(PURPLE_WALL);
  });
});

/** The tick at which the clone machine let its template out, counted from the load; NaN when it never did. */
function cloneReleaseTick(withOrange: boolean): number {
  const terrain: Record<string, string> = {
    [`${FLOOR_X},${RED_ROW}`]: FORCE_EAST,
    [`${TARGET_X},${RED_ROW}`]: RED_BUTTON,
    [`${CLONER_CELL.x},${CLONER_CELL.y}`]: CLONER
  };
  const entities: EntityPlacement[] = [{ type: CLONE_TEMPLATE, x: CLONER_CELL.x, y: CLONER_CELL.y, dir: 'E' }];
  const links: NonNullable<CompiledLevel['signalLinks']> = [];
  if (withOrange) {
    terrain[`${FLOOR_X},${ORANGE_ROW}`] = FORCE_EAST;
    terrain[`${TARGET_X},${ORANGE_ROW}`] = ORANGE;
    terrain[`${FLOOR_X},${JET_ROW}`] = FORCE_EAST;
    terrain[`${TARGET_X},${JET_ROW}`] = LIT_JET;
    entities.push(frameOnFloor(JET_ROW), dirtOnFloor(ORANGE_ROW));
    links.push({ fromX: TARGET_X, fromY: ORANGE_ROW, toX: TARGET_X, toY: JET_ROW });
  }
  // The red-button presser is listed first, so it acts after the orange presser in the frame (reverse list order).
  entities.unshift(dirtOnFloor(RED_ROW));
  const level = room({ mode: 'cc2', startX: FAR_PLAYER_X, terrain, entities });
  level.cloneLinks = [{ buttonX: TARGET_X, buttonY: RED_ROW, clonerX: CLONER_CELL.x, clonerY: CLONER_CELL.y, templateType: CLONE_TEMPLATE, templateDir: 'E' }];
  const engine = new GameEngine();
  engine.loadLevel({ ...level, signalLinks: links });
  const before = engine.getEntities().filter((e) => e.type === CLONE_TEMPLATE).length;
  for (let t = 1; t <= MAX_CLONE_TICKS; t++) {
    engine.tick();
    if (engine.getEntities().filter((e) => e.type === CLONE_TEMPLATE).length > before) return t;
  }
  return Number.NaN;
}

describe('CC2 engine: a red button pressed later in the same frame keeps its timing', () => {
  it('releases the clone at the same tick with or without an orange press in that frame', () => {
    const alone = cloneReleaseTick(false);
    expect(Number.isNaN(alone)).toBe(false);
    expect(cloneReleaseTick(true)).toBe(alone);
  });
});

/** The player steps east onto a lit flame jet; `withOrange` also sends a dirt block onto an orange button linked to it. */
function playerOnJet(withOrange: boolean, flavor: Flavor = 'cc2'): GameEngine {
  const terrain: Record<string, string> = { [`${PLAYER_JET_X},${ROOM_ROW}`]: LIT_JET };
  const entities: EntityPlacement[] = [];
  if (withOrange) {
    terrain[`${FLOOR_X},${ORANGE_ROW}`] = FORCE_EAST;
    terrain[`${TARGET_X},${ORANGE_ROW}`] = ORANGE;
    entities.push(dirtOnFloor(ORANGE_ROW));
  }
  const mode: RoomMode = flavor === 'cc3d' ? 'native' : flavor;
  const level = inFlavor(flavor, room({ mode, startX: PLAYER_START_X, terrain, entities }), withOrange ? [{ fromX: TARGET_X, fromY: ORANGE_ROW, toX: PLAYER_JET_X, toY: ROOM_ROW }] : undefined);
  const engine = new GameEngine();
  engine.loadLevel(level);
  for (let waited = 0; engine.getPlayer().moveCooldown !== 0; waited++) {
    if (waited > MAX_WAIT_TICKS) throw new Error('the player never became able to move');
    engine.tick();
  }
  expect(engine.attemptPlayerMove('E')).toBe(true);
  return engine;
}

/** The tick, counted from the step, in which the player dies; NaN when he lives through the ticks given. */
function deathTick(engine: GameEngine, ticks: number): number {
  for (let t = 1; t <= ticks; t++) {
    engine.tick();
    if (!engine.getPlayer().alive) return t;
  }
  return Number.NaN;
}

describe('CC2 engine: the player ending a step on a flame jet', () => {
  it('dies in the tick that follows the step, burnt, when the jet stays lit', () => {
    const engine = playerOnJet(false);
    expect(deathTick(engine, SETTLE_TICKS)).toBe(STEP_END_TICKS);
    expect(engine.getPlayer().deathReasonKey).toBe(DEATH_FIRE);
  });

  it('is judged on the jet an orange press has put out in the frames before his slot, and lives', () => {
    const engine = playerOnJet(true);
    expect(Number.isNaN(deathTick(engine, SETTLE_TICKS))).toBe(true);
    expect(engine.getPlayer()).toMatchObject({ x: PLAYER_JET_X, y: ROOM_ROW });
    expect(engine.getTerrain()[ROOM_ROW][PLAYER_JET_X]).toBe(DARK_JET);
  });
});

describe('on the CC3D pace and on the Epoxy rules the orange arrival and the jet judgement keep their old behaviour', () => {
  it.each(['presserFirst', 'blockFirst'] as Order[])('CC3D pace, %s: the jet goes out at the press whatever the list order, and the frame block lives', (order) => {
    const engine = orangeScene('cc3d', order);
    expect(frameBlockOf(engine)).toMatchObject({ x: TARGET_X, y: JET_ROW });
    expect(jetOf(engine)).toBe(DARK_JET);
  });

  it.each(['presserFirst', 'blockFirst'] as Order[])('Epoxy rules, %s: no force floor carries the blocks, so nothing reaches the button or the jet', (order) => {
    const engine = orangeScene('native', order);
    expect(frameBlockOf(engine)).toMatchObject({ x: FLOOR_X, y: JET_ROW });
    expect(jetOf(engine)).toBe(LIT_JET);
  });

  it.each([['native', NATIVE_DEATH_TICK], ['cc3d', CC3D_DEATH_TICK]] as Array<[Flavor, number]>)('%s: the player ending a step on a lit jet dies at the tick he always did', (flavor, tick) => {
    const engine = playerOnJet(false, flavor);
    expect(deathTick(engine, SETTLE_TICKS)).toBe(tick);
    expect(engine.getPlayer().deathReasonKey).toBe(DEATH_FIRE);
  });
});

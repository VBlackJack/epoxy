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
 * CC2 rules 58: on the CC2 engine (a) a forced exit from a pad keeps the force floor override permission, only a conscious move clears it
 * (Lexy game.js:1612-1694); (b) the step onto ice is timed by the goal cell and the boots held before the pickup (game.js:2177-2194);
 * (c) a block a clone machine's release pushes ahead takes the clone's frame (game.js:2218-2242). The classic rules keep all three.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, room } from '../../test/cc2Room';
import { ConfigRegistry } from '../../config/ConfigRegistry';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import { cc2GoalSlideAtStart, cc2OverrideWaits } from './epoxyPlayer';
import type { EpoxyContext, EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

const START_X = 2;
const FORCE_X = 3;
const NEAR_PAD_X = 4;
const FAR_PAD_X = 8;
const EXIT_FORCE_X = 9;
const FORCE_END_X = 10;
const SLIDE_TICKS = 30;
const HARD_PAD = 'teleport';
const SOFT_PAD = 'teleport_red_cc2';

/** Slides east onto a pad, jumps to the far pad and exits east onto a force floor. Returns the permission on the tick he stands on the exit floor. */
function permissionOnExitFloor(mode: 'cc2' | 'cc', pad: string): { engine: GameEngine; permission: boolean | undefined } {
  const terrain: Record<string, string> = {
    [`${FORCE_X},${ROOM_ROW}`]: 'force_e',
    [`${NEAR_PAD_X},${ROOM_ROW}`]: pad,
    [`${FAR_PAD_X},${ROOM_ROW}`]: pad,
    [`${EXIT_FORCE_X},${ROOM_ROW}`]: 'force_e',
    [`${FORCE_END_X},${ROOM_ROW}`]: 'force_e'
  };
  const engine = new GameEngine();
  engine.loadLevel(room({ mode, startX: START_X, terrain }));
  engine.attemptPlayerMove('E');
  let permission: boolean | undefined;
  for (let i = 0; i < SLIDE_TICKS && permission === undefined; i++) {
    engine.tick();
    if (world(engine).player.x === EXIT_FORCE_X) permission = world(engine).player.forcePermission;
  }
  return { engine, permission };
}

describe('CC2 rules 58: the override permission after a pad exit', () => {
  it('keeps it on the CC2 engine, for a soft and a hard pad', () => {
    expect(permissionOnExitFloor('cc2', SOFT_PAD).permission).toBe(true);
    expect(permissionOnExitFloor('cc2', HARD_PAD).permission).toBe(true);
  });

  it('is cleared by a conscious move', () => {
    const { engine } = permissionOnExitFloor('cc2', SOFT_PAD);
    for (let i = 0; i < SLIDE_TICKS; i++) engine.tick();
    expect(world(engine).player.forcePermission).toBe(true);
    engine.attemptPlayerMove('W');
    engine.tick();
    expect(world(engine).player.forcePermission).toBe(false);
  });

  it('is lost on the classic rules, as before', () => {
    expect(permissionOnExitFloor('cc', HARD_PAD).permission).toBe(false);
  });
});

const ICE_FIRST_X = 3;
const ICE_BOOTS_X = 4;
const ICE_LAST_X = 9;
/** The step is judged from the boots held at its start, so the cleats picked up on the ice cell do not shorten it: the sliding step wait less the slide end reduction. */
const CC2_PICKUP_STEP_WAIT = 1;

/** Slides east over ice and stops on the cell that holds the cleats; returns his wait on the tick he lands there. */
function waitAfterPickup(mode: 'cc2' | 'cc'): number | undefined {
  const terrain: Record<string, string> = {};
  for (let x = ICE_FIRST_X; x <= ICE_LAST_X; x++) terrain[`${x},${ROOM_ROW}`] = 'ice';
  const engine = new GameEngine();
  engine.loadLevel(room({ mode, startX: START_X, terrain, items: { [`${ICE_BOOTS_X},${ROOM_ROW}`]: 'boots_ice' } }));
  engine.attemptPlayerMove('E');
  for (let i = 0; i < SLIDE_TICKS; i++) {
    engine.tick();
    if (world(engine).player.x === ICE_BOOTS_X) return world(engine).player.moveCooldown;
  }
  return undefined;
}

describe('CC2 rules 58: the step onto ice that grants its own cleats', () => {
  it('times the step by the ice cell entered, the cleats picked up there act from the next step', () => {
    expect(waitAfterPickup('cc2')).toBe(CC2_PICKUP_STEP_WAIT);
  });

  it('walks normally once the cleats are held', () => {
    const terrain: Record<string, string> = {};
    for (let x = ICE_FIRST_X; x <= ICE_LAST_X; x++) terrain[`${x},${ROOM_ROW}`] = 'ice';
    const engine = new GameEngine();
    engine.loadLevel(room({ mode: 'cc2', startX: START_X, terrain }));
    world(engine).player.boots.add('boots_ice');
    engine.attemptPlayerMove('E');
    for (let i = 0; i < SLIDE_TICKS; i++) engine.tick();
    expect(world(engine).player.x).toBe(ICE_FIRST_X);
    expect(world(engine).player.moveCooldown).toBe(0);
  });

  it('keeps the classic timing on the classic rules', () => {
    expect(waitAfterPickup('cc')).not.toBe(CC2_PICKUP_STEP_WAIT);
  });
});

const CLONER_X = 5;
const AHEAD_X = CLONER_X + 1;
const PUSHED_X = CLONER_X + 2;
const BUTTON_X = 8;
const BUTTON_Y = 8;
const PRESS_FRAME_0 = 0;
const FRAME_OF_PRESS_0 = 2;

/** An ice block template on a clone machine with a second ice block ahead of it: the release pushes that block one cell. */
function releaseOntoBlock(mode: 'cc2' | 'cc'): GameEngine {
  const level = room({
    mode,
    startX: START_X,
    terrain: { [`${CLONER_X},${ROOM_ROW}`]: 'clone_machine', [`${BUTTON_X},${BUTTON_Y}`]: 'button_red' },
    entities: [
      { type: 'ice_block', x: CLONER_X, y: ROOM_ROW, dir: 'E' },
      { type: 'ice_block', x: AHEAD_X, y: ROOM_ROW, dir: 'E' }
    ]
  });
  level.cloneLinks = [{ buttonX: BUTTON_X, buttonY: BUTTON_Y, clonerX: CLONER_X, clonerY: ROOM_ROW, templateType: 'ice_block', templateDir: 'E' }];
  const engine = new GameEngine();
  engine.loadLevel(level);
  world(engine).cc2ReleaseFrame = PRESS_FRAME_0;
  (engine as unknown as { ctx: EpoxyContext }).ctx.triggerButton(BUTTON_X, BUTTON_Y, 'trigger_cloner');
  return engine;
}

const blockAt = (engine: GameEngine, x: number) => engine.getEntities().find((e) => e.kind === 'block' && e.x === x && e.y === ROOM_ROW);

describe('CC2 rules 58: a block pushed ahead by a clone release', () => {
  it('lands with the frame of the clone on a plain cell', () => {
    const engine = releaseOntoBlock('cc2');
    const pushed = blockAt(engine, PUSHED_X);
    expect(pushed).toBeDefined();
    expect(pushed?.cc2Frame).toBe(FRAME_OF_PRESS_0);
    expect(blockAt(engine, AHEAD_X)?.cc2Frame).toBe(FRAME_OF_PRESS_0);
  });

  it('is not tagged on the classic rules', () => {
    const engine = releaseOntoBlock('cc');
    expect(engine.getEntities().some((e) => e.cc2Frame !== undefined)).toBe(false);
  });
});

describe('CC2 rules 58: no force floor override while the step still runs', () => {
  const LANE_END_X = 9;
  const CARRIED_X = 5;
  const WAIT_LEFT = 5;
  const MAX_SETTLE_TICKS = 20;

  /** Carried east by a force lane until the floor granted the override, the step wait over, then a hard pad exit wait left in slideCooldown. */
  function carried(waitLeft: number): GameEngine {
    const terrain: Record<string, string> = {};
    for (let x = FORCE_X; x <= LANE_END_X; x++) terrain[`${x},${ROOM_ROW}`] = 'force_e';
    const engine = new GameEngine();
    engine.loadLevel(room({ mode: 'cc2', startX: START_X, terrain }));
    engine.attemptPlayerMove('E');
    for (let i = 0; i < MAX_SETTLE_TICKS && world(engine).player.x < CARRIED_X; i++) engine.tick();
    for (let i = 0; i < MAX_SETTLE_TICKS && !(world(engine).player.forcePermission === true && world(engine).player.moveCooldown === 0); i++) engine.tick();
    const p = world(engine).player;
    expect(p.forcePermission).toBe(true);
    expect(p.moveCooldown).toBe(0);
    p.slideCooldown = waitLeft;
    return engine;
  }

  const yAfter = (engine: GameEngine, press: (e: GameEngine) => void): number => {
    press(engine);
    engine.tick();
    return world(engine).player.y;
  };

  it('refuses the override while a hard pad exit wait is left', () => {
    const waiting = carried(WAIT_LEFT);
    expect(world(waiting).player.slideCooldown).toBe(WAIT_LEFT);
    expect(cc2OverrideWaits(world(waiting), world(waiting).player)).toBe(true);
    expect(yAfter(carried(WAIT_LEFT), (e) => e.attemptPlayerMove('N'))).toBe(ROOM_ROW);
    const held = carried(WAIT_LEFT);
    const xBefore = world(held).player.x;
    held.attemptPlayerMoveHeld(['N', 'W']);
    held.tick();
    expect(world(held).player.x).toBeGreaterThanOrEqual(xBefore);
  });

  it('allows the override once the wait is over', () => {
    const turned = ROOM_ROW - 1;
    expect(cc2OverrideWaits(world(carried(0)), world(carried(0)).player)).toBe(false);
    expect(yAfter(carried(0), (e) => e.attemptPlayerMove('N'))).toBe(turned);
    const held = carried(0);
    const xBefore = world(held).player.x;
    held.attemptPlayerMoveHeld(['N', 'W']);
    held.tick();
    expect(world(held).player.x).toBeLessThan(xBefore);
  });
});

describe('CC2 rules 58: the goal slide judged from the boots held at the start of the step', () => {
  const engineOf = (character?: 'melinda'): EpoxyWorld => {
    const engine = new GameEngine();
    engine.loadLevel(room({ mode: 'cc2', startX: START_X }));
    if (character !== undefined) world(engine).player.character = character;
    return world(engine);
  };
  const force = () => ConfigRegistry.getTile('force_e');
  const ice = () => ConfigRegistry.getTile('ice');

  it('force: slides without the suction boots, not with them', () => {
    expect(cc2GoalSlideAtStart(engineOf(), force(), new Set())).toBe('force');
    expect(cc2GoalSlideAtStart(engineOf(), force(), new Set(['boots_force']))).toBeUndefined();
  });

  it('ice: not with the cleats held at the start, still slides with cleats picked up on arrival', () => {
    expect(cc2GoalSlideAtStart(engineOf(), ice(), new Set(['boots_ice']))).toBeUndefined();
    expect(cc2GoalSlideAtStart(engineOf(), ice(), new Set())).toBe('ice');
  });

  it('ice: Melinda grips it', () => {
    expect(cc2GoalSlideAtStart(engineOf('melinda'), ice(), new Set())).toBeUndefined();
  });
});
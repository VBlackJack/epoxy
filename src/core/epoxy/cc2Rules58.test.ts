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
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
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
const CC2_PICKUP_STEP_WAIT = 3;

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
  it('takes the ice step timing on the CC2 engine, the cleats act from the next step', () => {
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

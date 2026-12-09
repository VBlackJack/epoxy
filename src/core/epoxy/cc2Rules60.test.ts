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
 * CC2 rules 60: on the CC2 engine (a) a voluntary step onto a force floor or ice is timed by the goal cell and the boots held when the step
 * started, also when the boots are picked up on that cell (Lexy game.js:2177-2194); (b) a mirror released from a cloner takes the item it
 * comes out on (game.js attempt_take); (c) a mirror whose belt is full and whose oldest tool is a bowling ball rolls that ball off when it
 * takes one more tool (game.js attempt_take through _place_dropped_item). The classic rules and the boots held at the start keep their timing.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, room } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import { CC2_ENTITY_TOOL_CAPACITY } from '../coreConstants';
import { mirrorTakesItem } from './epoxyMonsters';
import type { CcArrival, RuntimeEntity } from '../types';
import { CC2_FORCE_ENTRY_MOVE_COOLDOWN_TICKS, CC2_SLIDE_ENTRY_EXTRA_TICKS } from './epoxyPlayer';
import { CC_ICE_SLIDE_COOLDOWN_TICKS } from '../coreConstants';
import type { EpoxyContext, EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

const START_X = 2;
const GOAL_X = 3;
const BEYOND_X = 4;
/** The tick that plays the step also counts one tick of the wait down. */
const TICK_DECREMENT = 1;
const ICE_ENTRY_WAIT = CC_ICE_SLIDE_COOLDOWN_TICKS + CC2_SLIDE_ENTRY_EXTRA_TICKS - TICK_DECREMENT;
const FORCE_ENTRY_WAIT = CC2_FORCE_ENTRY_MOVE_COOLDOWN_TICKS - TICK_DECREMENT;
const PLAIN_TILE = 'floor';
/** The classic rules time the step by the boots the cell holds before the pick-up counts: the plain walk wait, measured. */
const CLASSIC_WALK_WAIT = 3;

interface StepSetup {
  tile: string;
  held?: string;
  pickup?: string;
  character?: 'melinda';
}

/** One voluntary step east onto the goal cell, played on the first tick; returns the player's move wait right after that tick. */
function waitAfterStep(setup: StepSetup, mode: 'cc2' | 'cc' = 'cc2'): number {
  const terrain: Record<string, string> = { [`${GOAL_X},${ROOM_ROW}`]: setup.tile, [`${BEYOND_X},${ROOM_ROW}`]: setup.tile };
  const items: Record<string, string> = setup.pickup === undefined ? {} : { [`${GOAL_X},${ROOM_ROW}`]: setup.pickup };
  const engine = new GameEngine();
  engine.loadLevel(room({ mode, startX: START_X, terrain, items }));
  const p = world(engine).player;
  if (setup.held !== undefined) p.boots.add(setup.held);
  if (setup.character !== undefined) p.character = setup.character;
  engine.attemptPlayerMove('E');
  engine.tick();
  expect(p.x).toBe(GOAL_X);
  return p.moveCooldown;
}

describe('CC2 rules 60: the step onto a force floor holding the suction boots', () => {
  it('takes the force entry wait, the boots act from the next step', () => {
    expect(waitAfterStep({ tile: 'force_e', pickup: 'boots_force' })).toBe(FORCE_ENTRY_WAIT);
  });

  it('takes the entry wait without the boots too', () => {
    expect(waitAfterStep({ tile: 'force_e' })).toBe(FORCE_ENTRY_WAIT);
  });

  it('walks normally with the boots held at the start', () => {
    expect(waitAfterStep({ tile: 'force_e', held: 'boots_force' })).toBe(waitAfterStep({ tile: PLAIN_TILE }));
  });
});

describe('CC2 rules 60: the step onto ice holding the cleats', () => {
  it('takes the ice entry wait when the cleats are picked up on the cell', () => {
    expect(waitAfterStep({ tile: 'ice', pickup: 'boots_ice' })).toBe(ICE_ENTRY_WAIT);
  });

  it('is the wait of the plain ice step', () => {
    expect(waitAfterStep({ tile: 'ice' })).toBe(ICE_ENTRY_WAIT);
  });

  it('walks normally with the cleats held at the start', () => {
    expect(waitAfterStep({ tile: 'ice', held: 'boots_ice' })).toBe(waitAfterStep({ tile: PLAIN_TILE }));
  });

  it('keeps the classic timing on the classic rules', () => {
    expect(waitAfterStep({ tile: 'ice', pickup: 'boots_ice' }, 'cc')).toBe(CLASSIC_WALK_WAIT);
    expect(waitAfterStep({ tile: PLAIN_TILE }, 'cc')).toBe(CLASSIC_WALK_WAIT);
  });
});

describe('CC2 rules 60: Melinda on ice', () => {
  it('gets the normal walk, with or without cleats on the cell', () => {
    expect(waitAfterStep({ tile: 'ice', character: 'melinda' })).toBe(waitAfterStep({ tile: PLAIN_TILE }));
    expect(waitAfterStep({ tile: 'ice', pickup: 'boots_ice', character: 'melinda' })).toBe(waitAfterStep({ tile: PLAIN_TILE }));
  });
});

const CLONER_X = 5;
const OUT_X = CLONER_X + 1;
const BUTTON_X = 8;
const BUTTON_Y = 8;
const PRESS_FRAME_0 = 0;
const MIRROR = 'mirror_chip';
const TOOL = 'boots_force';

/** A mirror template on a clone machine whose exit cell holds a tool, released by its button. */
function releaseMirror(mode: 'cc2' | 'cc', exitItem: string | null = TOOL): GameEngine {
  const level = room({
    mode,
    startX: START_X,
    terrain: { [`${CLONER_X},${ROOM_ROW}`]: 'clone_machine', [`${BUTTON_X},${BUTTON_Y}`]: 'button_red' },
    items: exitItem === null ? {} : { [`${OUT_X},${ROOM_ROW}`]: exitItem },
    entities: [{ type: MIRROR, x: CLONER_X, y: ROOM_ROW, dir: 'E' }]
  });
  level.cloneLinks = [{ buttonX: BUTTON_X, buttonY: BUTTON_Y, clonerX: CLONER_X, clonerY: ROOM_ROW, templateType: MIRROR, templateDir: 'E' }];
  const engine = new GameEngine();
  engine.loadLevel(level);
  world(engine).cc2ReleaseFrame = PRESS_FRAME_0;
  (engine as unknown as { ctx: EpoxyContext }).ctx.triggerButton(BUTTON_X, BUTTON_Y, 'trigger_cloner');
  return engine;
}

describe('CC2 rules 60: a mirror released from a cloner', () => {
  it('takes the item under it', () => {
    const engine = releaseMirror('cc2');
    const mirrors = engine.getEntities().filter((e) => e.type === MIRROR);
    expect(mirrors.length).toBe(2);
    expect(mirrors.some((m) => m.heldTools?.includes(TOOL) === true)).toBe(true);
    expect(world(engine).items[ROOM_ROW][OUT_X]).toBeNull();
  });

  it('leaves the item on the classic rules', () => {
    const engine = releaseMirror('cc');
    // On the classic rules an item on the exit cell blocks the clone, so the release leaves one mirror; the same release onto a bare cell
    // clones, which shows the setup does release something and the blocked clone is the item's doing.
    expect(releaseMirror('cc', null).getEntities().filter((e) => e.type === MIRROR).length).toBe(2);
    expect(engine.getEntities().filter((e) => e.type === MIRROR).length).toBe(1);
    expect(engine.getEntities().some((m) => m.heldTools?.includes(TOOL) === true)).toBe(false);
    expect(world(engine).items[ROOM_ROW][OUT_X]).toBe(TOOL);
  });
});

const BALL_ITEM = 'hurl_stone';
const BELT_FILLERS = ['boots_ice', 'boots_water', 'boots_fire'];

describe('CC2 rules 60: a mirror with a full belt takes one more tool', () => {
  /** A mirror holding a full belt, the bowling ball its oldest tool, taking the tool lying under it inside a tick. */
  function takeWithFullBelt(mode: 'cc2' | 'cc'): { engine: GameEngine; mirror: RuntimeEntity; taken: boolean } {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode,
        startX: START_X,
        entities: [{ type: MIRROR, x: OUT_X, y: ROOM_ROW, dir: 'E' }],
        items: { [`${OUT_X},${ROOM_ROW}`]: TOOL }
      })
    );
    const w = world(engine);
    const mirror = w.entities.find((e) => e.type === MIRROR) as RuntimeEntity;
    mirror.heldTools = [BALL_ITEM, ...BELT_FILLERS];
    expect(mirror.heldTools.length).toBe(CC2_ENTITY_TOOL_CAPACITY);
    w.inTick = true;
    const ctx = (engine as unknown as { ctx: EpoxyContext }).ctx;
    const taken = mirrorTakesItem(w, mirror, OUT_X, ROOM_ROW, TOOL, ctx);
    w.inTick = false;
    return { engine, mirror, taken };
  }

  it('rolls the oldest bowling ball off the belt as a ball set down when its step ends', () => {
    const { engine, mirror, taken } = takeWithFullBelt('cc2');
    const w = world(engine) as EpoxyWorld & { ccArrivals: CcArrival[] };
    expect(taken).toBe(true);
    expect(mirror.heldTools).toEqual([...BELT_FILLERS, TOOL]);
    expect(w.ccArrivals.filter((a) => a.dropBall === BALL_ITEM && a.uid === mirror.uid)).toHaveLength(1);
    // The ball is off the floor until the step ends: it is not lying on the cell.
    expect(w.items[ROOM_ROW][OUT_X]).toBeNull();
  });
});

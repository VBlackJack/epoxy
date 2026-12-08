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
 * CC2 rules 43 (CC2LP1 140, Title Deferred): a monster holding the hook pulls the block behind it and is held back while that block
 * still moves (Lexy check_movement, legacy hooking); a ghost that bonks on an ice corner turns straight round (it is iceproof, so the
 * corner does not deflect it); a bowling ball a monster's pickup pushes off its full belt rolls off as a ball when the step ends
 * (Lexy attempt_take, _place_dropped_item).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room } from '../../test/cc2Room';
import type { RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import type { CcArrival, RuntimeEntity } from '../types';

const SEED = 140;
const GHOST_X = 6;
const BLOCK_X = GHOST_X + 1;
const START_X = 11;
const HOOK = 'boots_pull';
const BALL_ITEM = 'hurl_stone';
const FIRE_BOOTS = 'boots_fire';
const ICE_BOOTS = 'boots_ice';
const FLIPPERS = 'boots_water';
const DIRT_BLOCK = 'dirt_block';
/** A ghost walks through plain walls; steel stops it. */
const STEEL_WALL = 'steel_wall';
const ROLLING_BALL = 'rolling_ball';
/** Enough ticks for a ghost to finish a few steps. */
const PLAY_TICKS = 40;

beforeEach(() => {
  loadTestConfigs();
});

/** The next entity uid: it grows by one for every actor made during play. */
const uidCounter = (engine: GameEngine): number => (engine as unknown as { w: { nextEntityUid: number } }).w.nextEntityUid;
const ghostOf = (engine: GameEngine): RuntimeEntity | undefined => engine.getEntities().find((e) => e.type === 'ghost');
const blockOf = (engine: GameEngine): RuntimeEntity | undefined => engine.getEntities().find((e) => e.kind === 'block');

/** A ghost going west with a dirt block east of it, holding `held`; the player waits in a corner of the room. */
function hookRoom(mode: RoomMode, held: string[]): GameEngine {
  const level = room({
    mode,
    startX: START_X,
    entities: [
      { type: 'ghost', x: GHOST_X, y: ROOM_ROW, dir: 'W' },
      { type: DIRT_BLOCK, x: BLOCK_X, y: ROOM_ROW, dir: 'N' }
    ]
  });
  const engine = new GameEngine();
  engine.loadLevel(level, SEED);
  const ghost = ghostOf(engine) as RuntimeEntity;
  ghost.heldTools = held;
  return engine;
}

/** Ticks until the ghost has left its cell, then returns the block's column. */
function blockColumnAfterFirstStep(engine: GameEngine): number {
  for (let t = 0; t < PLAY_TICKS && ghostOf(engine)?.x === GHOST_X; t++) engine.tick();
  expect(ghostOf(engine)?.x).toBe(GHOST_X - 1);
  return blockOf(engine)?.x ?? -1;
}

describe('a ghost holding the hook (CC2 engine)', () => {
  it('pulls the block behind it one step the way it went', () => {
    expect(blockColumnAfterFirstStep(hookRoom('cc2', [HOOK]))).toBe(GHOST_X);
  });

  it('leaves the block when it holds no hook', () => {
    expect(blockColumnAfterFirstStep(hookRoom('cc2', [FIRE_BOOTS]))).toBe(BLOCK_X);
  });

  it('leaves the block off the CC2 engine', () => {
    expect(blockColumnAfterFirstStep(hookRoom('cc', [HOOK]))).toBe(BLOCK_X);
  });

  it('is held back while the block behind it is still in motion, and turns its next way instead', () => {
    const engine = hookRoom('cc2', [HOOK]);
    const block = blockOf(engine) as RuntimeEntity;
    // The block is mid step: the ghost may not step west, away from it, and takes the way after (left of west: south).
    block.arrivalTicks = PLAY_TICKS * 2;
    for (let t = 0; t < PLAY_TICKS && ghostOf(engine)?.x === GHOST_X && ghostOf(engine)?.y === ROOM_ROW; t++) engine.tick();
    const ghost = ghostOf(engine) as RuntimeEntity;
    expect([ghost.x, ghost.y]).toEqual([GHOST_X, ROOM_ROW + 1]);
    expect(blockOf(engine)?.x).toBe(BLOCK_X);
  });
});

describe('a ghost that bonks on an ice corner (CC2 engine)', () => {
  it('turns straight round instead of following the corner', () => {
    // On ice_se a step coming south would be turned west by the corner; the ghost, iceproof, is not.
    const level = room({
      mode: 'cc2',
      startX: START_X,
      entities: [{ type: 'ghost', x: GHOST_X, y: ROOM_ROW, dir: 'N' }],
      terrain: { [`${GHOST_X},${ROOM_ROW}`]: 'ice_se', [`${GHOST_X},${ROOM_ROW - 1}`]: STEEL_WALL }
    });
    const engine = new GameEngine();
    engine.loadLevel(level, SEED);
    // Old rule: the corner turned the reversed ghost west. Watch its first turn away from north.
    let turned: RuntimeEntity | undefined;
    for (let t = 0; t < PLAY_TICKS && turned === undefined; t++) {
      engine.tick();
      const ghost = ghostOf(engine) as RuntimeEntity;
      if (ghost.dir !== 'N' || ghost.x !== GHOST_X || ghost.y !== ROOM_ROW) turned = ghost;
    }
    expect(turned?.dir).toBe('S');
    expect(turned?.x).toBe(GHOST_X);
  });
});

describe('a bowling ball pushed off a monster belt (CC2 engine)', () => {
  function beltRoom(mode: RoomMode): GameEngine {
    const level = room({
      mode,
      startX: START_X,
      entities: [{ type: 'ghost', x: GHOST_X, y: ROOM_ROW, dir: 'W' }],
      items: { [`${GHOST_X - 1},${ROOM_ROW}`]: FIRE_BOOTS }
    });
    const engine = new GameEngine();
    engine.loadLevel(level, SEED);
    (ghostOf(engine) as RuntimeEntity).heldTools = [BALL_ITEM, ICE_BOOTS, FLIPPERS, HOOK];
    return engine;
  }

  it('rolls off as a ball the way the monster faces once its step has ended', () => {
    const engine = beltRoom('cc2');
    engine.tick();
    expect(ghostOf(engine)?.x).toBe(GHOST_X - 1);
    expect(ghostOf(engine)?.heldTools).toEqual([ICE_BOOTS, FLIPPERS, HOOK, FIRE_BOOTS]);
    // Not yet: the step that took the new tool has not ended; the ball waits for it, off the floor.
    const world = engine as unknown as { w: { ccArrivals: CcArrival[]; items: (string | null)[][] } };
    expect(engine.getEntities().some((e) => e.type === ROLLING_BALL)).toBe(false);
    expect(world.w.ccArrivals.filter((a) => a.dropBall === BALL_ITEM)).toHaveLength(1);
    expect(world.w.items[ROOM_ROW][GHOST_X - 1]).toBeNull();
    const uidsBefore = uidCounter(engine);
    for (let t = 0; t < PLAY_TICKS && ghostOf(engine) !== undefined; t++) engine.tick();
    // One actor was made: the ball, set down when the step ended.
    expect(uidCounter(engine)).toBe(uidsBefore + 1);
    // The ball rolled off west; the ghost, deciding west again in the same tick, bumped it and both blew up (Lexy rolling_ball.on_bumped).
    // Nothing is left lying in the ghost's cell.
    expect(ghostOf(engine)).toBeUndefined();
    expect(world.w.items[ROOM_ROW][GHOST_X - 1]).toBeNull();
  });

  it('leaves the ball lying where the tool was taken when the monster is gone before its step ends', () => {
    const engine = beltRoom('cc2');
    engine.tick();
    const world = engine as unknown as { w: { entities: RuntimeEntity[]; items: (string | null)[][] } };
    world.w.entities = world.w.entities.filter((e) => e.type !== 'ghost');
    for (let t = 0; t < PLAY_TICKS; t++) engine.tick();
    expect(world.w.items[ROOM_ROW][GHOST_X - 1]).toBe(BALL_ITEM);
  });

  it('keeps the plain item drop off the CC2 engine', () => {
    const engine = beltRoom('cc');
    const uidsBefore = uidCounter(engine);
    for (let t = 0; t < PLAY_TICKS; t++) engine.tick();
    // Classic rules never put the tool on a belt: nothing is pushed off it and no ball is made.
    expect(ghostOf(engine)?.heldTools).toEqual([BALL_ITEM, ICE_BOOTS, FLIPPERS, HOOK]);
    expect(uidCounter(engine)).toBe(uidsBefore);
  });
});

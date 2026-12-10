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
 * CC2 engine (CC2LP1 level 124, part D): a block pushed by a monster's own decision (a yellow tank or a rover, Lexy game.js 1753-1767)
 * onto ice or a force floor takes the slide frame of a block the player pushes in his decision phase, for every member of a chain.
 * A forced slide, a step of a frame pre-pass, and the other levels are unchanged.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { Direction, RuntimeEntity } from '../types';
import type { EpoxyContext, EpoxyWorld } from './epoxyWorld';
import { stepClassicMonsterOutOfTurn } from './epoxyMonsters';

const TANK = 'puppet';
const ROVER = 'rover';
const ICE_BLOCK = 'ice_block';
const ICE = 'ice';
const FORCE_EAST = 'force_e';
const WALKER_EMULATEE = 7;
const PUSHER_X = 5;
const BLOCK_X = 6;
const SECOND_BLOCK_X = 7;
const MAX_TICKS = 60;
const EXPECTED_SLIDE_FRAME = 1;

type Pusher = typeof TANK | typeof ROVER;

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;
const contextOf = (engine: GameEngine): EpoxyContext => (engine as unknown as { ctx: EpoxyContext }).ctx;

function load(pusher: Pusher, floor: string, blockXs: number[], mode: RoomMode = 'cc2', pusherTerrain?: string, tools?: string[]): GameEngine {
  const terrain: Record<string, string> = {};
  for (let x = blockXs[blockXs.length - 1] + 1; x < blockXs[blockXs.length - 1] + 4; x++) terrain[`${x},${ROOM_ROW}`] = floor;
  if (pusherTerrain !== undefined) terrain[`${PUSHER_X},${ROOM_ROW}`] = pusherTerrain;
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode,
      startX: 1,
      terrain,
      entities: [
        { type: pusher, x: PUSHER_X, y: ROOM_ROW, dir: 'E' },
        ...blockXs.map((x) => ({ type: ICE_BLOCK, x, y: ROOM_ROW, dir: 'E' as Direction }))
      ]
    })
  );
  const actor = world(engine).entities.find((e) => e.type === pusher) as RuntimeEntity;
  if (tools !== undefined) actor.heldTools = tools;
  if (pusher === TANK) actor.pendingSteer = 'E';
  else {
    actor.emulatee = WALKER_EMULATEE;
    actor.emulationMoves = 0;
  }
  return engine;
}

const blocksOf = (engine: GameEngine): RuntimeEntity[] => world(engine).entities.filter((e) => e.type === ICE_BLOCK);

/** Ticks until the first block moved; returns the slide frames of the blocks at that moment, in list order. */
function frameAfterPush(engine: GameEngine): Array<number | undefined> {
  const startX = blocksOf(engine).map((b) => b.x);
  for (let i = 0; i < MAX_TICKS; i++) {
    engine.tick();
    if (blocksOf(engine).some((b, k) => b.x !== startX[k])) return blocksOf(engine).map((b) => b.cc2SlideFrame);
  }
  throw new Error('the block was never pushed');
}

/** Engine ticks at which the first block moved, from the first push on, over a run long enough for three slide steps. */
function moveTicks(engine: GameEngine): number[] {
  const ticks: number[] = [];
  let x = blocksOf(engine)[0].x;
  for (let tick = 1; tick <= MAX_TICKS; tick++) {
    engine.tick();
    const now = blocksOf(engine)[0]?.x;
    if (now !== undefined && now !== x) {
      ticks.push(tick);
      x = now;
    }
  }
  return ticks.slice(0, 4);
}

beforeEach(() => {
  loadTestConfigs();
});

describe('CC2 engine: a block pushed by a monster decision', () => {
  it.each([
    [TANK, ICE],
    [TANK, FORCE_EAST],
    [ROVER, ICE],
    [ROVER, FORCE_EAST]
  ] as Array<[Pusher, string]>)('%s pushing onto %s slides on the frame of a player push', (pusher, floor) => {
    expect(frameAfterPush(load(pusher, floor, [BLOCK_X]))).toEqual([EXPECTED_SLIDE_FRAME]);
  });

  it('tags every member of a chain', () => {
    const engine = load(TANK, ICE, [BLOCK_X, SECOND_BLOCK_X]);
    for (let x = SECOND_BLOCK_X; x <= SECOND_BLOCK_X + 1; x++) world(engine).terrain[ROOM_ROW][x] = ICE;
    expect(frameAfterPush(engine)).toEqual([EXPECTED_SLIDE_FRAME, EXPECTED_SLIDE_FRAME]);
  });

  it('leaves a forced slide of the tank alone', () => {
    const engine = load(TANK, ICE, [BLOCK_X], 'cc2', FORCE_EAST);
    expect(frameAfterPush(engine)).toEqual([undefined]);
  });

  it('leaves a pre-pass step alone (a redundant guard: pre-pass monster steps only start on slide cells, and no player is parked here)', () => {
    const engine = load(ROVER, ICE, [BLOCK_X]);
    const w = world(engine);
    const rover = w.entities.find((e) => e.type === ROVER) as RuntimeEntity;
    w.ccPlans.set(rover.uid, 'E');
    w.cc2PrePassStepFrame = 0;
    try {
      stepClassicMonsterOutOfTurn(contextOf(engine), rover);
    } finally {
      delete w.cc2PrePassStepFrame;
    }
    const block = blocksOf(engine)[0];
    expect(block.x).toBe(BLOCK_X + 1);
    expect(block.cc2SlideFrame).not.toBe(EXPECTED_SLIDE_FRAME);
  });

  // Lexy lanes (steam-strict, a tank_yellow pressed east or a rover on the walker, an ice block ahead and three ice cells behind it): the
  // push and the three slide steps fall at +0 +2 +4 +6 tics on plain floor, on the ice load cell, with cleats on ice and with force boots
  // on a force floor alike; on a force floor without boots the carried monster pushes at once, out of its decision (no tag).
  const LEXY_STEP_OFFSETS = [0, 2, 4, 6];
  it.each([
    [TANK, undefined, undefined],
    [TANK, ICE, undefined],
    [TANK, ICE, ['boots_ice']],
    [TANK, FORCE_EAST, ['boots_force']],
    [ROVER, undefined, undefined],
    [ROVER, ICE, undefined],
    [ROVER, ICE, ['boots_ice']],
    [ROVER, FORCE_EAST, ['boots_force']]
  ] as Array<[Pusher, string | undefined, string[] | undefined]>)('%s on %s holding %j times like a push from floor', (pusher, underPusher, tools) => {
    const reference = moveTicks(load(pusher, ICE, [BLOCK_X]));
    const ticks = moveTicks(load(pusher, ICE, [BLOCK_X], 'cc2', underPusher, tools));
    expect(ticks.map((t) => t - ticks[0])).toEqual(LEXY_STEP_OFFSETS);
    expect(ticks.map((t) => t - ticks[0])).toEqual(reference.map((t) => t - reference[0]));
    expect(frameAfterPush(load(pusher, ICE, [BLOCK_X], 'cc2', underPusher, tools))).toEqual([EXPECTED_SLIDE_FRAME]);
  });

  it.each(['cc', 'native'] as RoomMode[])('is unchanged outside the CC2 engine (%s)', (mode) => {
    const engine = load(ROVER, ICE, [BLOCK_X], mode);
    expect(frameAfterPush(engine)).toEqual([undefined]);
  });
});

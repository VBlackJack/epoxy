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
 * CC2 engine (CC2LP1 level 124, part C): a block pushed by the exit step of a block off a teleporter is timed from that step, which starts
 * in the frame after the traveller settled on the pad (Lexy attempt_teleport runs in the idle phase, the exit step is the next frame).
 *
 * Eight constructed Lexy lanes (steam-strict, c124_f<f>_d<d>_<floor|ice>; f = the frame the traveller settled in, d = 1 when the pushed
 * block's turn of that frame is still to come). The traveller is an ice block that the player pushes onto a blue pad (f 0: a decision push
 * on a plain cell, it settles in frame 0 of tic 4) or that the player slides into (f 1: a sliding push, it settles in frame 1 of tic 6); the
 * far pad exits east onto a resting ice block, which lands on water (floor) or slides along three ice cells (ice). Each row holds the Lexy
 * tics of the events seen in the trace; the engine tick that shows an event is its Lexy tic plus one.
 *
 *   lane       teleport  B moves (ice)      B sinks (floor)
 *   f0 d0      t4f0      4 6 8 10           t8f0
 *   f0 d1      t4f0      4 6 8 10           t7f2
 *   f1 d0      t6f1      6 8 10 12          t10f1
 *   f1 d1      t6f1      6 8 10 12          t10f0
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { CC2_TEST_RECORD } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, EntityPlacement } from '../types';

const WIDTH = 16;
const HEIGHT = 10;
const PAD = 'teleport_blue';
const BLOCK = 'ice_block';
const WATER = 'water';
const ICE = 'ice';
const PLAYER_START = { x: 1, y: 2 };
const SOURCE_ROW = 2;
const FAR_PAD_X = 8;
const HELD_X = 9;
const LANDING_X = 10;
const ICE_LENGTH = 3;
const ROW_AFTER = 5;
const ROW_BEFORE = 1;
const RUN_TICKS = 18;
/** An engine tick is the Lexy tic plus one: the engine counts the tick the decision is made in. */
const TICK_OF_TIC = 1;

type Ground = 'floor' | 'ice';

interface Lane {
  frame: 0 | 1;
  later: 0 | 1;
  teleportTic: number;
  iceMoveTics: number[];
  sinkTic: number;
}

const LANES: Lane[] = [
  { frame: 0, later: 0, teleportTic: 4, iceMoveTics: [4, 6, 8, 10], sinkTic: 8 },
  { frame: 0, later: 1, teleportTic: 4, iceMoveTics: [4, 6, 8, 10], sinkTic: 7 },
  { frame: 1, later: 0, teleportTic: 6, iceMoveTics: [6, 8, 10, 12], sinkTic: 10 },
  { frame: 1, later: 1, teleportTic: 6, iceMoveTics: [6, 8, 10, 12], sinkTic: 10 }
];

function buildLane(lane: Lane, ground: Ground, chain: boolean): CompiledLevel {
  const shift = chain ? 1 : 0;
  const terrain: string[][] = Array.from({ length: HEIGHT }, (_, y) =>
    Array.from({ length: WIDTH }, (_, x) => (x === 0 || y === 0 || x === WIDTH - 1 || y === HEIGHT - 1 ? 'wall' : 'floor'))
  );
  const row = lane.later === 1 ? ROW_BEFORE : ROW_AFTER;
  let traveller: EntityPlacement;
  if (lane.frame === 0) {
    traveller = { type: BLOCK, x: 2, y: SOURCE_ROW, dir: 'E' };
    terrain[SOURCE_ROW][3] = PAD;
  } else {
    terrain[SOURCE_ROW][2] = ICE;
    traveller = { type: BLOCK, x: 3, y: SOURCE_ROW, dir: 'E' };
    terrain[SOURCE_ROW][4] = PAD;
  }
  terrain[row][FAR_PAD_X] = PAD;
  if (ground === 'floor') terrain[row][LANDING_X + shift] = WATER;
  else for (let i = 0; i < ICE_LENGTH; i++) terrain[row][LANDING_X + shift + i] = ICE;
  const held: EntityPlacement = { type: BLOCK, x: HELD_X, y: row, dir: 'E' };
  // The entity list is in reading order, as the actor list of Lexy is.
  const second: EntityPlacement[] = chain ? [{ type: BLOCK, x: HELD_X + 1, y: row, dir: 'E' }] : [];
  const entities = row < SOURCE_ROW ? [held, ...second, traveller] : [traveller, held, ...second];
  return {
    id: 'cc2_level124_exit_push',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { ...PLAYER_START, dir: 'E' },
    terrain,
    items: Array.from({ length: HEIGHT }, () => Array.from({ length: WIDTH }, () => null)),
    entities,
    trapLinks: [],
    cloneLinks: [],
    cc2: CC2_TEST_RECORD
  };
}

interface Trace {
  teleportTick: number | undefined;
  heldMoveTicks: number[];
  heldGoneTick: number | undefined;
}

function run(lane: Lane, ground: Ground, chain = false): Trace {
  const engine = new GameEngine();
  engine.loadLevel(buildLane(lane, ground, chain));
  const trace: Trace = { teleportTick: undefined, heldMoveTicks: [], heldGoneTick: undefined };
  engine.attemptPlayerMove('E');
  let heldX = HELD_X;
  for (let tick = 1; tick <= RUN_TICKS; tick++) {
    engine.tick();
    const xs = engine.getEntities().filter((e) => e.type === BLOCK).map((e) => e.x);
    // The traveller has left the source cells once every block stands at or past the held block's cell.
    if (trace.teleportTick === undefined && xs.every((x) => x >= HELD_X)) trace.teleportTick = tick;
    if (trace.teleportTick === undefined) continue;
    if (xs.length < (chain ? 3 : 2)) {
      trace.heldGoneTick ??= tick;
    } else if (Math.max(...xs) !== heldX) {
      heldX = Math.max(...xs);
      trace.heldMoveTicks.push(tick);
    }
  }
  return trace;
}

beforeEach(() => {
  loadTestConfigs();
});

describe('CC2 engine: a block pushed by the exit step of a block off a teleporter', () => {
  it.each(LANES)('lands in the Lexy tic (settle frame $frame, later $later, floor)', (lane) => {
    const trace = run(lane, 'floor');
    expect(trace.teleportTick).toBe(lane.teleportTic + TICK_OF_TIC);
    expect(trace.heldGoneTick).toBe(lane.sinkTic + TICK_OF_TIC);
  });

  it.each(LANES)('takes its slide steps in the Lexy tics (settle frame $frame, later $later, ice)', (lane) => {
    const trace = run(lane, 'ice');
    expect(trace.teleportTick).toBe(lane.teleportTic + TICK_OF_TIC);
    expect(trace.heldMoveTicks).toEqual(lane.iceMoveTics.map((tic) => tic + TICK_OF_TIC));
  });

  // The last block of a two-block line keeps the tics of the single-block lanes (Lexy lanes ch_c124_*: same events, the water or ice one cell on).
  it.each(LANES)('times the last block of a two-block line as a single one (settle frame $frame, later $later)', (lane) => {
    const floor = run(lane, 'floor', true);
    expect(floor.teleportTick).toBe(lane.teleportTic + TICK_OF_TIC);
    expect(floor.heldGoneTick).toBe(lane.sinkTic + TICK_OF_TIC);
    const ice = run(lane, 'ice', true);
    expect(ice.heldMoveTicks).toEqual(lane.iceMoveTics.map((tic) => tic + TICK_OF_TIC));
  });
});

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
 * CC2 wave 11, wired sinks end to end: a chain of pink buttons and clone machines keeps the rhythm of Lexy (4, 4, 3 ticks per
 * three clones), a pink button pressed at a step end clones before the decisions of the pass that follows, and a clone machine fed
 * through a gate keeps waiting for the end of that tick. Lexy: the wire phase of a tic runs before its decisions (game.js:872-876);
 * an actor let out out of turn takes the frame of its release (game.js:2218-2242).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { buildTestLevel } from '../../test/buildTestLevel';
import { GameEngine } from '../GameEngine';
import type { Cc2LevelData, CompiledLevel, Direction, SignalLink } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const CC2_RECORD = { v: 1, sha256: 'ab'.repeat(32), file: 'one.c2m', order: 1, gridHash: 'x' } as Cc2LevelData;
const ROW = 1;
const PLATE = 'signal_plate';
const CLONE_MACHINE = 'clone_machine';
const GATE = 'signal_gate_and_cc2';
const GATE_OR = 'signal_gate_or_cc2';
const BLOCK = 'dirt_block';

const CHAIN_LENGTH = 6;
/** Each stage is a plate and its clone machine one cell east; the clone lands on the next plate: 2 cells a stage. */
const STAGE_WIDTH = 2;
const FIRST_PLATE_X = 2;
const CHAIN_WIDTH = FIRST_PLATE_X + STAGE_WIDTH * CHAIN_LENGTH + 3;
const CHAIN_TICKS = 40;
/** The ticks between the arrivals of the clones of an avalanche-shaped chain: a rotation of Lexy's 4, 4, 3 intervals counted from tic 0. */
const CHAIN_INTERVALS: readonly number[] = [4, 3, 4, 4, 3];
/** Long enough for the gate-fed second clone, which lands in tick 14 (the direct one lands in tick 12). */
const LANE_TICKS = 16;

const wall = (width: number): string => '#'.repeat(width);

/** A held pink plate at the head of a chain: each clone released onto the next plate wires the next clone machine. */
function chain(): CompiledLevel {
  const rows = [wall(CHAIN_WIDTH), `#@${'.'.repeat(CHAIN_WIDTH - 3)}#`, wall(CHAIN_WIDTH)];
  const plateXs = Array.from({ length: CHAIN_LENGTH }, (_, i) => FIRST_PLATE_X + STAGE_WIDTH * i);
  const templates = plateXs.map((x) => ({ type: BLOCK, x: x + 1, y: ROW, dir: 'E' as Direction }));
  const holder = { type: BLOCK, x: FIRST_PLATE_X, y: ROW, dir: 'E' as Direction };
  const built = buildTestLevel(rows, { entities: [...templates, holder] });
  const links: SignalLink[] = [];
  for (const x of plateXs) {
    built.terrain[ROW][x] = PLATE;
    built.terrain[ROW][x + 1] = CLONE_MACHINE;
    links.push({ fromX: x, fromY: ROW, toX: x + 1, toY: ROW });
  }
  return { ...built, signalLinks: links, cc2: CC2_RECORD };
}

function load(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

describe('CC2 engine: a pink button and clone machine chain', () => {
  it('keeps the 4, 4, 3 rhythm of the clones', () => {
    const engine = load(chain());
    const arrivals: number[] = [];
    const seen = new Set<number>();
    for (let tick = 0; tick < CHAIN_TICKS; tick++) {
      engine.tick();
      for (let stage = 0; stage < CHAIN_LENGTH; stage++) {
        const cloneX = FIRST_PLATE_X + STAGE_WIDTH * stage + 2;
        if (!seen.has(stage) && engine.getEntities().some((e) => e.x === cloneX && e.y === ROW)) {
          seen.add(stage);
          arrivals.push(tick);
        }
      }
    }
    expect(arrivals).toHaveLength(CHAIN_LENGTH);
    expect(arrivals[0]).toBe(0);
    expect(arrivals.slice(1).map((tick, i) => tick - arrivals[i])).toEqual(CHAIN_INTERVALS);
  });
});

const CLONER_X = 5;
const CLONE_X = CLONER_X + 1;
const SECOND_CLONER_X = CLONE_X + 1;
const SECOND_CLONE_X = SECOND_CLONER_X + 1;
const SOURCE_X = 2;
const GATE_X = 3;
const LANE_ROWS = ['###########', '#@........#', '###########'];

/**
 * A pink plate wired to a clone machine, directly or through a gate; the player starts one step west of the plate. The cell the
 * first clone lands on is a second pink plate wired to a second clone machine: whether the first clone lands before the decisions of
 * its tick or in the pass shows in when the second clone lands.
 */
function pressLane(gated: boolean, gateTile: string = GATE): CompiledLevel {
  const template = { type: BLOCK, x: CLONER_X, y: ROW, dir: 'E' as Direction };
  const secondTemplate = { type: BLOCK, x: SECOND_CLONER_X, y: ROW, dir: 'E' as Direction };
  const built = buildTestLevel(LANE_ROWS, { entities: [template, secondTemplate] });
  built.terrain[ROW][SOURCE_X] = PLATE;
  built.terrain[ROW][CLONER_X] = CLONE_MACHINE;
  built.terrain[ROW][CLONE_X] = PLATE;
  built.terrain[ROW][SECOND_CLONER_X] = CLONE_MACHINE;
  const links: SignalLink[] = gated
    ? [
        { fromX: SOURCE_X, fromY: ROW, toX: GATE_X, toY: ROW, port: 'in0' },
        // Rules 42: a two-input gate reads one input per side, so the AND is fed on both sides (a diode imports as an unported OR).
        { fromX: SOURCE_X, fromY: ROW, toX: GATE_X, toY: ROW, port: 'in1' },
        { fromX: GATE_X, fromY: ROW, toX: CLONER_X, toY: ROW }
      ]
    : [{ fromX: SOURCE_X, fromY: ROW, toX: CLONER_X, toY: ROW }];
  links.push({ fromX: CLONE_X, fromY: ROW, toX: SECOND_CLONER_X, toY: ROW });
  if (gated) built.terrain[ROW][GATE_X] = gateTile;
  return { ...built, signalLinks: links, cc2: CC2_RECORD };
}

/** The tick (engine tick count after it ran) in which the block at `x` has landed: arrival countdown and held-arrival fields all gone. */
function landingTickAt(gated: boolean, x: number, gateTile: string = GATE): number {
  const engine = load(pressLane(gated, gateTile));
  expect(engine.attemptPlayerMove('E')).toBe(true);
  for (let tick = 0; tick < LANE_TICKS; tick++) {
    engine.tick();
    const block = engine.getEntities().find((e) => e.kind === 'block' && e.x === x && e.y === ROW);
    if (block !== undefined && block.arrivalTicks === undefined && block.cc2ArrivalWait === undefined && block.cc2ArrivalFrame === undefined) return engine.getTick();
  }
  throw new Error('the clone never landed');
}

describe('CC2 engine: where a wired press lands in the tick', () => {
  // A press at a step end fires its button-fed clone machine before the pass that follows (game.js:872-876); a clone released by a
  // press of frame 1 ends its 12-frame out-of-turn step in frame 0 of tick 9, before the decisions (game.js:2218-2242, 869-888). A
  // clone machine fed through a gate (the AND-fed shape) fires in the tick-end settle, where its edge rises (GPDE2: a clone machine
  // behind delayed gates is not deferred), and the gate delay carries the phase: its clone lands in the pass of the same tick 9, one
  // phase later. Both land in tick 9; what separates them is what the landing reaches: the first clone sits on a plate that fires the
  // second clone machine, in the wire phase before the decisions (direct) or after the pass (gated).
  it('clones a pink button pressed at a step end before the pass, and keeps a gate-fed edge for the end of the tick', () => {
    const LANDING_TICK = 9;
    expect(landingTickAt(false, CLONE_X)).toBe(LANDING_TICK);
    expect(landingTickAt(true, CLONE_X)).toBe(LANDING_TICK);
    expect(landingTickAt(true, SECOND_CLONE_X)).toBeGreaterThan(landingTickAt(false, SECOND_CLONE_X));
  });
});

describe('CC2 engine: an OR-fed clone machine against Lexy (wave 17)', () => {
  // Lexy lane (an OR between the plate and the clone machine, one east step at tic 0; dump.mjs on a .c2m of the lane): the gated first
  // clone lands in the same tic as the direct one (tic 8, frame 0 against frame 1: the gate adds one wire phase, after the frame-2
  // decisions) and the second stage after it lands later (tic 12 against 11). Epoxy keeps the first landing in tick 9 and the
  // gated second stage after the direct one. The absolute second-stage tick is not pinned: Epoxy lands it one tick late in
  // every variant (the gated clone's landing press), a known gap.
  it('lands the gated first clone in the tick of the direct one, and the second stage later', () => {
    const direct = landingTickAt(false, CLONE_X);
    expect(landingTickAt(true, CLONE_X, GATE_OR)).toBe(direct);
    expect(landingTickAt(true, SECOND_CLONE_X, GATE_OR)).toBeGreaterThan(landingTickAt(false, SECOND_CLONE_X));
  });
});

/** The tick the first block stands at `x` (the clone appeared in its cell, landed or not), for a lane whose first stage is direct or gated. */
function appearanceTickAt(gated: boolean, x: number, gateTile: string = GATE): number {
  const engine = load(pressLane(gated, gateTile));
  expect(engine.attemptPlayerMove('E')).toBe(true);
  for (let tick = 0; tick < LANE_TICKS; tick++) {
    engine.tick();
    if (engine.getEntities().some((e) => e.kind === 'block' && e.x === x && e.y === ROW)) return engine.getTick();
  }
  throw new Error('no block ever stood there');
}

describe('CC2 engine: the second stage of a gated press appears with the direct one (wave 18)', () => {
  // Lexy lanes lane_direct / lane_diode / lane_or (w17-lane .c2m; the second clone, x8, appears in tic 8 in all three): a clone machine
  // fed through one delayed gate (a one-input AND, the diode, or an OR) releases its clone in the frame-2 wire phase, so the clone lands
  // in the tick of the direct one and its plate fires the second clone machine in that tick. Without the release frame the gated second
  // stage appears one tick after the direct one (the untagged late release lands the clone in the main pass).
  it('shows the second clone in the tick of the direct one through a diode and through an OR', () => {
    const direct = appearanceTickAt(false, SECOND_CLONE_X);
    expect(appearanceTickAt(true, SECOND_CLONE_X, GATE)).toBe(direct);
    expect(appearanceTickAt(true, SECOND_CLONE_X, GATE_OR)).toBe(direct);
  });
});

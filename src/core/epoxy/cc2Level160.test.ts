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
 * CC2 engine (CC2LP1 160): a fixed force floor flipped by a wire or a gray button keeps its old way for one more decision frame, and a
 * refused forced step tries the new way in the same frame. Played on the Lexy lanes of src/core/epoxy/__fixtures__/cc2-lanes (prefix
 * l160_), small scenes built from an empty grid: a row of force floors (row 2), a wire bus under it (row 3) and a ball that presses a
 * pink button, or a gray button, to flip them.
 *
 * tick() call k plays the Lexy tic k - 1, so the value read after call k is the end-of-tic value of Lexy tic k - 1. Every expected
 * value is read from a Lexy run of the same lane (steam-strict, the same inputs), never from the engine. The only expected values not
 * read from Lexy are those of the classic, native and CC3D-pace scenes, which Lexy does not play: they are the values the parent
 * commit gave, kept to show the rules leave those paces alone.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadCc2Lane } from '../../test/cc2LaneFixture';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, RuntimeEntity } from '../types';
import { cc2HiddenStateKey, type EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const PREFIX = 'l160_';
const SEED = 0;
/** The row of the force floors; the actor under test is the only monster or block on it. */
const LANE_ROW = 2;
const TICS = 30;

const repeat = <T>(value: T, count: number): T[] => Array.from({ length: count }, () => value);
const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

/** What a lane is played as: the CC2 engine, the classic rules, the native rules, or the CC2 engine at CC3D pace. */
type Pace = 'cc2' | 'cc' | 'native' | 'cc3d';

async function load(lane: string, pace: Pace = 'cc2'): Promise<GameEngine> {
  const lanes: CompiledLevel = await loadCc2Lane(lane, PREFIX);
  const level: CompiledLevel = pace === 'cc' ? { ...lanes, cc2: undefined, rulesFlavor: 'cc' } : pace === 'native' ? { ...lanes, cc2: undefined } : lanes;
  const engine = new GameEngine();
  engine.loadLevel(level, SEED);
  // Play is begun: on a converted CC3D level nothing acts before the first step.
  if (pace === 'cc3d') {
    world(engine).cc3dPace = true;
    engine.beginPlayForTests();
  }
  return engine;
}

/** The first tic the north key is down in the lanes that hold it (Lexy replay: held from tic 1 to the end). */
const NORTH_FROM_TIC = 1;

/** Plays `tics` tics and gives what `read` returns after each tic; `north` holds the north key from tic 1, as the Lexy replay of lane d_key_player does. */
function play<T>(engine: GameEngine, tics: number, read: (engine: GameEngine) => T, north = false): T[] {
  const out: T[] = [];
  for (let tic = 0; tic < tics; tic++) {
    if (north && tic >= NORTH_FROM_TIC) engine.attemptPlayerMoveHeld(['N']);
    engine.tick();
    out.push(read(engine));
  }
  return out;
}

/** The column of the monster or block that stands on the lane row, -1 when none does. */
const laneX = (engine: GameEngine): number => {
  const actor: RuntimeEntity | undefined = engine.getEntities().find((e) => (e.kind === 'monster' || e.kind === 'block') && e.y === LANE_ROW);
  return actor === undefined ? -1 : actor.x;
};

/** The column of the player. */
const playerX = (engine: GameEngine): number => engine.getPlayer().x;

/** The columns of the lane actor over the tics `from` to `to`, both included; `player` reads the player instead of a monster or a block. */
async function columns(lane: string, from: number, to: number, pace: Pace = 'cc2', player = false, north = false): Promise<number[]> {
  return play(await load(lane, pace), to + 1, player ? playerX : laneX, north).slice(from, to + 1);
}

describe('a monster on a force floor flipped by a wire keeps the old way for one frame', () => {
  it.each(['glider', 'fireball', 'blue', 'yellow'])('%s: the way of the floor stored in frame 1 is the way of the frame-2 decision (Lexy lane l160_a_wall_*)', async (actor) => {
    // Floors west, a wall at (1,2): the actor goes to the wall and the floors flip east under it; Lexy has it go on west for one frame.
    expect(await columns(`a_wall_${actor}`, 10, 14)).toEqual([6, 6, 7, 7, 6]);
  });

  it.each(['glider', 'fireball', 'blue', 'yellow'])('%s: a refused forced step tries the new way of the floor in the same frame (Lexy lane l160_a_wall_*)', async (actor) => {
    expect(await columns(`a_wall_${actor}`, 2, 6)).toEqual([2, 2, 3, 3, 4]);
  });

  it('a ball without a wall behind it takes the same old way (Lexy lane l160_b_open_ball)', async () => {
    expect(await columns('b_open_ball', 10, 14)).toEqual([5, 5, 6, 6, 5]);
  });

  it('a gray button flips the floors as an action: a monster after the presser keeps the old way one frame (Lexy lane l160_e_gray_glider)', async () => {
    expect(await columns('e_gray_glider', 2, 6)).toEqual([4, 4, 5, 5, 4]);
  });

  it('the wire phase of frame 0 holds the old way for frame 1 (Lexy lane l160_f_clock_glider, ring clock)', async () => {
    expect(await columns('f_clock_glider', 0, 4)).toEqual([3, 3, 2, 2, 3]);
  });

  it('the wire phase of the level start holds the old way: nothing slides before frame 1 of tic 0 (Lexy lane l160_f_clock_glider)', async () => {
    expect(await columns('f_clock_glider', 0, 2)).toEqual([3, 3, 2]);
  });

  it('the wire phase at the end of a tic holds the old way for frame 0 of the next (Lexy lane l160_h_hold0_fireball)', async () => {
    expect(await columns('h_hold0_fireball', 5, 9)).toEqual([8, 8, 9, 9, 8]);
  });
});

describe('the held ways of a force floor are part of the saved state', () => {
  /** The first tick after which the world holds a way. */
  async function untilHeld(lane: string): Promise<GameEngine> {
    const engine = await load(lane);
    for (let tic = 0; tic < TICS; tic++) {
      engine.tick();
      if (world(engine).cc2HeldForce !== undefined) return engine;
    }
    throw new Error('no force floor way was held');
  }

  it('is told by the hidden state key while the way is held', async () => {
    const engine = await untilHeld('h_hold0_fireball');
    const held = cc2HiddenStateKey(world(engine));
    expect(held).toContain('V');
    delete world(engine).cc2HeldForce;
    expect(cc2HiddenStateKey(world(engine))).not.toBe(held);
  });

  it('is put back by an undo snapshot: the run goes on as if it had not been restored (Lexy lane l160_h_hold0_fireball)', async () => {
    const lane = 'h_hold0_fireball';
    const straight = play(await load(lane), TICS, laneX);
    const engine = await untilHeld(lane);
    const tic = engine.getTick();
    const snapshot = engine.captureState();
    play(engine, 6, laneX);
    engine.restoreState(snapshot);
    expect(engine.getTick()).toBe(tic);
    const resumed = play(engine, TICS - tic, laneX);
    expect(resumed).toEqual(straight.slice(tic));
  });
});

describe('a block on a force floor follows the way the floor has now', () => {
  const BLOCKS = ['ice', 'dirt', 'frame'];

  it.each(BLOCKS)('%s block: it reads the floor when it decides, not when its step onto the floor began (Lexy lane l160_c_open_*)', async (block) => {
    // Floors east, the floors flip west under the block while it slides: Lexy has it turn back after one more frame.
    expect(await columns(`c_open_${block}`, 4, 8)).toEqual([5, 5, 4, 4, 3]);
  });

  it.each(BLOCKS)('%s block: a refused slide tries the new way of the floor in the same step (Lexy lane l160_c_wall_*)', async (block) => {
    expect(await columns(`c_wall_${block}`, 10, 14)).toEqual([2, 2, 3, 3, 4]);
  });

  it('a gray button flips the floors as an action: a block keeps the old way for one frame (Lexy lane l160_e_gray_ice)', async () => {
    expect(await columns('e_gray_ice', 2, 6)).toEqual([4, 4, 5, 5, 4]);
  });

  it('the wire phase of frame 0 and the level start hold the old way for a block (Lexy lane l160_f_clock_ice, ring clock)', async () => {
    expect(await columns('f_clock_ice', 0, 4)).toEqual([3, 3, 2, 2, 3]);
    expect(await columns('f_clock_ice', 0, 2)).toEqual([3, 3, 2]);
  });
});

describe('a gray press and a refused monster plan hold the old way as the original does', () => {
  it('a gray press is an action: a tank listed after the presser keeps the old way one frame more (Lexy lane l160_p_gray_after_blue)', async () => {
    // The ball (row 1) is listed before the tank (row 2): the tank idles after the press and still reads the old way in the frame that follows.
    expect(await columns('p_gray_after_blue', 22, 27)).toEqual([5, 5, 4, 4, 5, 5]);
  });

  it('a ball that slides onto a gray button presses it in the frame its step ends in: a glider listed after it reads the new way at once (Lexy lane l160_q_gray_slide_glider)', async () => {
    // The ball steps in frame 1 of tic 0 and arrives at tic 4, frame 0: the glider's decision of frame 2 is no longer held.
    const engine = await load('q_gray_slide_glider');
    const rows = play(engine, 12, (e) => e.getEntities().find((q) => q.type === 'glider')?.y ?? -1);
    expect(rows.slice(2, 8)).toEqual([4, 4, 5, 5, 6, 6]);
  });

  it('a blue tank held back by a mirror plans the way the floor held, not the way it has now (Lexy lane l160_o_mir_blue_wire3_1E)', async () => {
    expect(await columns('o_mir_blue_wire3_1E', 4, 9)).toEqual([5, 5, 4, 4, 3, 3]);
  });

  it('a glider held back by a mirror plans the way the floor held, not the way it has now (Lexy lane l160_o_mir_glider_wire3_2E)', async () => {
    expect(await columns('o_mir_glider_wire3_2E', 8, 13)).toEqual([7, 7, 6, 6, 5, 5]);
  });
});

describe('the player and the mirrors follow a flipped force floor as the original does', () => {
  it('the player keeps the old way for one frame after the flip (Lexy lane l160_a_wall_player)', async () => {
    expect(await columns('a_wall_player', 10, 14, 'cc2', true)).toEqual([6, 6, 7, 7, 6]);
  });

  it('a refused forced step of the player tries the new way of the floor in the same frame (Lexy lane l160_a_wall_player)', async () => {
    expect(await columns('a_wall_player', 2, 6, 'cc2', true)).toEqual([2, 2, 3, 3, 4]);
  });

  it('a refused key makes the player step on the floor again, so he takes the way it has now (Lexy lane l160_d_key_player)', async () => {
    // Row 1 is wall, so the held north key is refused each tic; a wall at (8,2) stops him and the floors flip west under him.
    expect(await columns('d_key_player', 18, 22, 'cc2', true, true)).toEqual([3, 3, 4, 4, 5]);
  });

  it('a refused key only changes the way of the player who pressed it: a parked player keeps his held way (Lexy lane l160_i_two_refused)', async () => {
    // The controlled player is boxed in and holds north, so every key is refused; the parked player on the floors is not the one who pressed.
    const engine = await load('i_two_refused');
    const parkedX: number[] = [];
    for (let tic = 0; tic < 8; tic++) {
      if (tic >= NORTH_FROM_TIC) engine.attemptPlayerMoveHeld(['N']);
      engine.tick();
      parkedX.push(world(engine).parked[0].x);
    }
    expect(parkedX).toEqual([3, 3, 4, 4, 5, 5, 4, 4]);
  });

  it('a gray button flips the floors as an action: the player keeps the old way one frame (Lexy lane l160_e_gray_player)', async () => {
    expect(await columns('e_gray_player', 2, 6, 'cc2', true)).toEqual([4, 4, 5, 5, 4]);
  });

  it('the wire phase of frame 0 and the level start hold the old way for the player (Lexy lane l160_f_clock_player, ring clock)', async () => {
    expect(await columns('f_clock_player', 0, 4, 'cc2', true)).toEqual([3, 3, 2, 2, 3]);
    expect(await columns('f_clock_player', 0, 2, 'cc2', true)).toEqual([3, 3, 2]);
  });

  it('a mirror loaded on the floors keeps the old way for the frame of its slide (Lexy lane l160_c_open_mirror)', async () => {
    expect(await columns('c_open_mirror', 2, 6)).toEqual([4, 4, 5, 5, 4]);
  });

  it('a mirror refused by a wall tries the new way of the floor in the same step (Lexy lane l160_c_wall_mirror)', async () => {
    expect(await columns('c_wall_mirror', 10, 14)).toEqual([2, 2, 3, 3, 4]);
  });

  it('a gray button flips the floors as an action: a mirror keeps the old way one frame (Lexy lane l160_e_gray_mirror)', async () => {
    expect(await columns('e_gray_mirror', 2, 6)).toEqual([4, 4, 5, 5, 4]);
  });

  it('the wire phase of frame 0 and the level start hold the old way for a mirror (Lexy lane l160_f_clock_mirror, ring clock)', async () => {
    expect(await columns('f_clock_mirror', 0, 4)).toEqual([3, 3, 2, 2, 3]);
    expect(await columns('f_clock_mirror', 0, 2)).toEqual([3, 3, 2]);
  });
});

/** The tics 0 to 19 of the lanes as the parent commit played them on the paces the rule does not touch (the classic and native rules have no wired floor). */
const PARENT_TICS = 20;
const PARENT_COLUMNS: Record<string, Record<string, number[]>> = {
  a_wall_glider: {
    cc: repeat(2, 20),
    native: repeat(2, 20),
    cc3d: [2, 2, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 5, 5, 4, 4, 3, 3, 2, 2]
  },
  a_wall_player: {
    cc: repeat(2, 20),
    native: repeat(2, 20),
    cc3d: [2, 2, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 6, 6, 5, 5, 4, 4]
  },
  c_open_ice: {
    cc: repeat(2, 20),
    native: repeat(2, 20),
    cc3d: [3, 3, 4, 4, 5, 5, 4, 4, 3, 3, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1]
  },
  c_open_mirror: {
    cc: [2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6, 7, 7],
    native: [2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6, 7, 7],
    cc3d: [2, 2, 3, 3, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]
  },
  e_gray_glider: {
    cc: [3, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1, -1, -1, -1, -1, -1, -1, -1, -1],
    native: [3, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1, -1, -1, -1, -1, -1, -1, -1, -1],
    cc3d: [3, 3, 4, 4, 3, 3, 2, 2, 1, 1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1]
  },
  f_clock_glider: {
    cc: [3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6, 7, 7, 7, 7],
    native: [3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6, 7, 7, 7, 7],
    cc3d: [1, 1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1]
  }
};

describe('the other paces keep the parent way', () => {
  // Not Lexy: the values the parent commit gave on these paces, which the rule does not touch.
  const cases = Object.keys(PARENT_COLUMNS).flatMap((lane) => (['cc', 'native', 'cc3d'] as const).map((pace): [string, Pace] => [lane, pace]));
  it.each(cases)('lane %s, %s pace: the actor goes as the parent commit had it', async (lane, pace) => {
    expect(await columns(lane, 0, PARENT_TICS - 1, pace, lane.includes('player'))).toEqual(PARENT_COLUMNS[lane][pace]);
  });
});

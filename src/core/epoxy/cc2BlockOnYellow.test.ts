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
 * CC2 engine: a block that lands on a yellow button turns the yellow tanks in the tic its step ends, four tics after its push (Lexy
 * button_yellow on_arrive fires in the frame the step ends and the tank decides in frame 2 of that tic, tiletypes.js:2241-2250). Played
 * on the Lexy lanes of src/core/epoxy/__fixtures__/cc2-lanes (prefix y90_): a 13x13 room, the yellow tank at (6,2) facing north, a
 * yellow button the actor reaches.
 *
 * tick() call k plays the Lexy tic k - 1. Every expected value is the track of the tank in a Lexy run of the same lane (steam-strict, the
 * same inputs), never read from the engine. The values of the classic, native and CC3D-pace scenes are the ones the parent commit gave.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadCc2Lane } from '../../test/cc2LaneFixture';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction, RuntimeEntity } from '../types';
import { markYellowButtonArrival } from './epoxySteering';
import { cc2HiddenStateKey, type EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const PREFIX = 'y90_';
const SEED = 0;
const TANK_TRACK = 'puppet';
const GONE = 'gone';

/** The replay key bits of a Lexy input byte. */
const KEY_BITS: ReadonlyArray<readonly [number, Direction]> = [
  [2, 'S'],
  [4, 'W'],
  [8, 'E'],
  [16, 'N']
];
const NONE = 0;
const W = 4;
const E = 8;
const N = 16;

type Keys = ReadonlyArray<readonly [number, number]>;

/** A lane, the keys played and the Lexy track of the yellow tank: [tic, cell] at each change of its position. */
interface LaneCase {
  readonly lane: string;
  readonly keys: Keys;
  readonly expected: ReadonlyArray<readonly [number, string]>;
}

/** What a lane is played as: the CC2 engine, the classic rules, the native rules, or the CC2 engine at CC3D pace. */
type Pace = 'cc2' | 'cc' | 'native' | 'cc3d';

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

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

const bytesOf = (keys: Keys): number[] => keys.flatMap(([byte, count]) => Array.from({ length: count }, () => byte));

/** Plays the Lexy input bytes (one per tic) the way the replay checker does and gives what `read` returns after each tic. */
function play<T>(engine: GameEngine, inputs: readonly number[], read: (engine: GameEngine, tic: number) => T): T[] {
  const out: T[] = [];
  const pressedAt = new Map<Direction, number>();
  inputs.forEach((byte, tic) => {
    const held = KEY_BITS.filter(([bit]) => (byte & bit) !== 0).map(([, dir]) => dir);
    for (const [, dir] of KEY_BITS) if (!held.includes(dir)) pressedAt.delete(dir);
    for (const dir of held) if (!pressedAt.has(dir)) pressedAt.set(dir, tic);
    if (held.length > 0) engine.attemptPlayerMoveHeld([...held].sort((a, b) => (pressedAt.get(b) ?? 0) - (pressedAt.get(a) ?? 0)));
    engine.tick();
    out.push(read(engine, tic));
  });
  return out;
}

const tankOf = (engine: GameEngine): RuntimeEntity | undefined => engine.getEntities().find((e) => e.type === TANK_TRACK);
const tankCell = (engine: GameEngine): string => {
  const tank = tankOf(engine);
  return tank === undefined ? GONE : `${tank.x},${tank.y}`;
};

/** The track as [tic, cell] at each change. */
function changes(cells: readonly string[]): Array<[number, string]> {
  const out: Array<[number, string]> = [];
  cells.forEach((cell, tic) => {
    if (tic === 0 || cell !== cells[tic - 1]) out.push([tic, cell]);
  });
  return out;
}

async function trackOf(c: LaneCase, pace: Pace = 'cc2'): Promise<Array<[number, string]>> {
  return changes(play(await load(c.lane, pace), bytesOf(c.keys), tankCell));
}

const PUSH: LaneCase = { lane: 'push', keys: [[E, 1], [NONE, 15]], expected: [[0, '6,2'], [4, '7,2']] };
const PUSH_CHAIN: LaneCase = { lane: 'push_chain', keys: [[E, 1], [NONE, 15]], expected: [[0, '6,2'], [4, '7,2']] };
const PUSH_MIRROR: LaneCase = { lane: 'push_mirror', keys: [[E, 1], [NONE, 15]], expected: [[0, '6,2'], [4, '7,2']] };
const TRAP_BLOCK: LaneCase = { lane: 'trap_block', keys: [[E, 1], [NONE, 19]], expected: [[0, '6,2'], [8, '7,2']] };
const CLONE_BLOCK: LaneCase = { lane: 'clone_block', keys: [[E, 1], [NONE, 19]], expected: [[0, '6,2'], [8, '7,2']] };
const CLONE_GLIDER: LaneCase = { lane: 'clone_glider', keys: [[E, 1], [NONE, 19]], expected: [[0, '6,2'], [8, '7,2']] };
const HOOK: LaneCase = { lane: 'hook', keys: [[N, 1], [NONE, 3], [E, 12], [NONE, 4]], expected: [[0, '6,2'], [4, '6,1'], [8, '7,1']] };
const TIE: LaneCase = { lane: 'tie', keys: [[W, 8], [NONE, 12]], expected: [[0, '6,2'], [8, '5,2']] };

describe('a block that settles at the end of its step turns the tanks at once (tic 4)', () => {
  it.each([PUSH, PUSH_CHAIN, PUSH_MIRROR])('$lane: the tank turns in Lexy tic 4', async (c) => {
    expect(await trackOf(c)).toEqual(c.expected);
  });
});

describe('a block that settled at its push turns the tanks when its step of four ends', () => {
  it.each([TRAP_BLOCK, CLONE_BLOCK])('$lane: a block a trap ejects or a cloner releases turns the tank in Lexy tic 8', async (c) => {
    expect(await trackOf(c)).toEqual(c.expected);
  });

  it('a block the hook pulls onto the button turns the tank in Lexy tic 8, after the press of the player', async () => {
    expect(await trackOf(HOOK)).toEqual(HOOK.expected);
  });
});

describe('a cloned monster', () => {
  it('turns the tank in Lexy tic 8 (a glider a cloner releases onto the button)', async () => {
    expect(await trackOf(CLONE_GLIDER)).toEqual(CLONE_GLIDER.expected);
  });
});

describe('two presses in the same tic', () => {
  it('the press of the player, landing after the early press of the ejected block, wins and the tank stays turned west (Lexy lane y90_tie)', async () => {
    expect(await trackOf(TIE)).toEqual(TIE.expected);
    const longer = play(await load(TIE.lane), bytesOf(TIE.keys), tankCell);
    expect(longer[longer.length - 1]).toBe('5,2');
  });
});

/** Two yellow buttons, a glider that opens a trap and a player who steps west at tic 7 only (Lexy lane y90_next). */
const NEXT: LaneCase = { lane: 'next', keys: [[NONE, 7], [W, 1], [NONE, 16]], expected: [[0, '6,2'], [11, '5,2'], [15, '6,2']] };

describe('a later press does not cancel an early press due the next tic', () => {
  it('the tank turns west in tic 11 and back north in tic 15 (Lexy lane y90_next)', async () => {
    expect(await trackOf(NEXT)).toEqual(NEXT.expected);
  });

  it('puts an early press before a press due in the same pass', async () => {
    const engine = await load(PUSH.lane);
    const w = world(engine);
    const tank = tankOf(engine);
    if (tank === undefined) throw new Error('the lane has a yellow tank');
    const due = w.ccMonsterClock + 3;
    markYellowButtonArrival(w, 'W', due);
    markYellowButtonArrival(w, 'E', due, true);
    expect(tank.cc2SteerQueue?.map((press) => press.dir)).toEqual(['E', 'W']);
  });
});

describe('the early press is state', () => {
  const early = (engine: GameEngine) => tankOf(engine)?.cc2SteerQueue?.find((press) => press.early === true);

  /** Plays lane trap_block until the tank holds an early press. */
  async function untilEarly(): Promise<GameEngine> {
    const engine = await load(TRAP_BLOCK.lane);
    const inputs = bytesOf(TRAP_BLOCK.keys);
    const pressedAt = new Map<Direction, number>();
    for (let tic = 0; tic < inputs.length; tic++) {
      const held = KEY_BITS.filter(([bit]) => (inputs[tic] & bit) !== 0).map(([, dir]) => dir);
      for (const [, dir] of KEY_BITS) if (!held.includes(dir)) pressedAt.delete(dir);
      for (const dir of held) if (!pressedAt.has(dir)) pressedAt.set(dir, tic);
      if (held.length > 0) engine.attemptPlayerMoveHeld(held);
      engine.tick();
      if (early(engine) !== undefined) return engine;
    }
    throw new Error('the tank never held an early press');
  }

  it('is told by the hidden state key', async () => {
    const engine = await untilEarly();
    const keyEarly = cc2HiddenStateKey(world(engine));
    delete early(engine)?.early;
    expect(cc2HiddenStateKey(world(engine))).not.toBe(keyEarly);
  });

  it('is kept through an undo snapshot', async () => {
    const engine = await untilEarly();
    const keyEarly = cc2HiddenStateKey(world(engine));
    const snapshot = engine.captureState();
    for (let tic = 0; tic < 6; tic++) engine.tick();
    engine.restoreState(snapshot);
    expect(early(engine)).toBeDefined();
    expect(cc2HiddenStateKey(world(engine))).toBe(keyEarly);
  });

  it('is undone with the block: the tank is back at its cell', async () => {
    const engine = await load(PUSH.lane);
    play(engine, bytesOf(PUSH.keys).slice(0, 2), tankCell);
    expect(engine.undo()).toBe(true);
    expect(tankCell(engine)).toBe('6,2');
  });
});

describe('the other paces keep what the parent commit gave', () => {
  // Not Lexy: the parent commit's tracks.
  const PARENT_TRACKS: Record<'cc' | 'native' | 'cc3d', ReadonlyArray<readonly [number, string]>> = {
    cc: [[0, '6,2']],
    native: [[0, '6,2']],
    cc3d: [[0, '6,2'], [9, '7,2']]
  };
  it.each<['cc' | 'native' | 'cc3d']>([['cc'], ['native'], ['cc3d']])('%s pace: lane push keeps the parent track', async (pace) => {
    expect(await trackOf(PUSH, pace)).toEqual(PARENT_TRACKS[pace]);
  });
});

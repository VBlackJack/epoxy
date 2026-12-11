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
 * CC2 engine, rules 85 (CC2LP1 154): what stands on an unpowered red pad (a pad that sends back to itself) and what is pushed onto a
 * pad. Played on the Lexy lanes of src/core/epoxy/__fixtures__/cc2-lanes (prefix l154_), small scenes built from an empty grid.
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
import type { CompiledLevel, Direction } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const PREFIX = 'l154_';
const SEED = 0;
const PLAYER_TRACK = 'player';
const FRAME_BLOCK_TRACK = 'frame_block';
const FRAME_BLOCK_TYPE_PREFIX = 'arrow_block';
const GONE = 'gone';

/** The replay key bits of a Lexy input byte. */
const KEY_BITS: ReadonlyArray<readonly [number, Direction]> = [
  [2, 'S'],
  [4, 'W'],
  [8, 'E'],
  [16, 'N']
];
const NONE = 0;
const S = 2;
const E = 8;
const N = 16;

/** A run of `count` Lexy tics with the key byte `byte` held. */
type Keys = ReadonlyArray<readonly [number, number]>;

/** A lane, the keys played, what is followed and the Lexy track: [tic, cell] at each change of its position. */
interface LaneCase {
  readonly lane: string;
  readonly track: string;
  readonly tics: number;
  readonly keys: Keys;
  readonly expected: ReadonlyArray<readonly [number, string]>;
}

/** What a lane is played as: the CC2 engine, the classic rules, the native rules, or the CC2 engine at CC3D pace. */
type Pace = 'cc2' | 'cc' | 'native' | 'cc3d';

async function load(lane: string, pace: Pace = 'cc2'): Promise<GameEngine> {
  const lanes: CompiledLevel = await loadCc2Lane(lane, PREFIX);
  const level: CompiledLevel = pace === 'cc' ? { ...lanes, cc2: undefined, rulesFlavor: 'cc' } : pace === 'native' ? { ...lanes, cc2: undefined } : lanes;
  const engine = new GameEngine();
  engine.loadLevel(level, SEED);
  if (pace === 'cc3d') (engine as unknown as { w: { cc3dPace: boolean } }).w.cc3dPace = true;
  return engine;
}

const bytesOf = (keys: Keys): number[] => keys.flatMap(([byte, count]) => Array.from({ length: count }, () => byte));

/**
 * Plays the Lexy input bytes (one per tic) the way the replay checker does: the keys held, the most recently pressed first, and gives
 * what `read` returns after each tic.
 */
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

/** The cells of what is followed, "x,y" joined by "/" when there are several, or "gone". */
function cellOf(engine: GameEngine, track: string): string {
  if (track === PLAYER_TRACK) return engine.getPlayer().alive ? `${engine.getPlayer().x},${engine.getPlayer().y}` : GONE;
  const cells = engine
    .getEntities()
    .filter((e) => (track === FRAME_BLOCK_TRACK ? e.type.startsWith(FRAME_BLOCK_TYPE_PREFIX) : e.type === track))
    .map((e) => `${e.x},${e.y}`);
  return cells.length > 0 ? cells.join('/') : GONE;
}

/** The track as [tic, cell] at each change. */
function changes(cells: readonly string[]): Array<[number, string]> {
  const out: Array<[number, string]> = [];
  cells.forEach((cell, tic) => {
    if (tic === 0 || cell !== cells[tic - 1]) out.push([tic, cell]);
  });
  return out;
}

async function trackOf(c: LaneCase, pace: Pace = 'cc2'): Promise<Array<[number, string]>> {
  return changes(play(await load(c.lane, pace), bytesOf(c.keys), (e) => cellOf(e, c.track)));
}

const OFF_PAD_BLOCK_HELD = (lane: string, track: string): LaneCase => ({ lane, track, tics: 26, keys: [[NONE, 26]], expected: [[0, '5,4'], [24, '6,4']] });

describe('a block jumps off an unpowered red pad when its step ends, and keeps trying (commit 1)', () => {
  const ARRIVE_DIRT: LaneCase = { lane: 'arrive_dirt', track: 'dirt_block', tics: 12, keys: [[E, 1], [NONE, 11]], expected: [[0, '3,4'], [4, '4,4']] };
  const HELD_ICE = OFF_PAD_BLOCK_HELD('held_ice_block', 'ice_block');
  const HELD_DIRT = OFF_PAD_BLOCK_HELD('held_dirt_block', 'dirt_block');
  const JAMMED_PUSHED_SOUTH: LaneCase = { lane: 'guard_jam_s', track: 'ice_block', tics: 30, keys: [[NONE, 9], [S, 8], [NONE, 13]], expected: [[0, '5,4'], [13, '5,5'], [17, '5,6']] };

  it('rests on the pad until its step ends, then goes out at tic 4 (Lexy lane l154_arrive_dirt)', async () => {
    expect(await trackOf(ARRIVE_DIRT)).toEqual(ARRIVE_DIRT.expected);
  });

  it('tries the exit again and again while it is walled: an ice block leaves at tic 24 when the wall opens (Lexy lane l154_held_ice_block)', async () => {
    expect(await trackOf(HELD_ICE)).toEqual(HELD_ICE.expected);
  });

  it('does the same for a dirt block (Lexy lane l154_held_dirt_block)', async () => {
    expect(await trackOf(HELD_DIRT)).toEqual(HELD_DIRT.expected);
  });

  // Guard, passing on the parent too: the player walks up to a jammed block and pushes it south.
  it('lets the player push a jammed block south (Lexy lane l154_guard_jam_s)', async () => {
    expect(await trackOf(JAMMED_PUSHED_SOUTH)).toEqual(JAMMED_PUSHED_SOUTH.expected);
  });

  // Not Lexy: the values the parent commit gave on these paces, which the rule does not touch (the block stays where the lane puts it).
  it.each<[Pace, string]>([['cc', '4,4'], ['native', '4,4'], ['cc3d', '5,4']])('%s pace keeps the parent track of the held block', async (pace, cell) => {
    expect(await trackOf(HELD_ICE, pace)).toEqual([[0, cell]]);
  });
});

describe('a push on a block that reaches a teleporter sends it out that way (commit 2)', () => {
  const PUSHED_WHILE_ARRIVING: Keys = [[NONE, 1], [S, 3], [NONE, 12]];
  const arrive = (colour: string, walled: boolean, expected: LaneCase['expected']): LaneCase => ({
    lane: `arrive_${colour}${walled ? '_walled' : ''}`,
    track: 'ice_block',
    tics: 16,
    keys: PUSHED_WHILE_ARRIVING,
    expected
  });

  it('pushed south while it arrives on an unpowered red pad, a block leaves south at tic 4; walled, it rests (Lexy lanes l154_arrive_off, l154_arrive_off_walled)', async () => {
    const free = arrive('off', false, [[0, '5,4'], [4, '5,5']]);
    const walled = arrive('off', true, [[0, '5,4']]);
    expect(await trackOf(free)).toEqual(free.expected);
    expect(await trackOf(walled)).toEqual(walled.expected);
  });

  it.each(['red', 'blue', 'green', 'yellow'])('jumps by its own direction and leaves the %s pad south: (10,9) at tic 4, or rests at (10,8) when south is walled (Lexy lanes l154_arrive_*)', async (colour) => {
    const free = arrive(colour, false, [[0, '5,4'], [4, '10,9']]);
    const walled = arrive(colour, true, [[0, '5,4'], [4, '10,8']]);
    expect(await trackOf(free)).toEqual(free.expected);
    expect(await trackOf(walled)).toEqual(walled.expected);
  });

  it('leaves south a frame block that has the south arrow (Lexy lane l154_frame_east_south)', async () => {
    const both: LaneCase = { lane: 'frame_east_south', track: FRAME_BLOCK_TRACK, tics: 16, keys: PUSHED_WHILE_ARRIVING, expected: [[0, '5,4'], [4, '10,9']] };
    expect(await trackOf(both)).toEqual(both.expected);
  });

  // Guard, passing on the parent too: a frame block with the east arrow only goes on east.
  it('goes on east when the frame block has no south arrow (Lexy lane l154_frame_east)', async () => {
    const east: LaneCase = { lane: 'frame_east', track: FRAME_BLOCK_TRACK, tics: 16, keys: PUSHED_WHILE_ARRIVING, expected: [[0, '5,4'], [4, '11,8']] };
    expect(await trackOf(east)).toEqual(east.expected);
  });

  // Guard, passing on the parent too: a thin wall between the pusher and the block stops the push.
  it('takes no push through a thin wall (Lexy lane l154_guard_thin)', async () => {
    const thin: LaneCase = { lane: 'guard_thin', track: 'ice_block', tics: 16, keys: PUSHED_WHILE_ARRIVING, expected: [[0, '5,4'], [4, '11,8']] };
    expect(await trackOf(thin)).toEqual(thin.expected);
  });

  it('takes the hook pull of a player as its queued move when it is held on an unpowered red pad (Lexy lane l154_hook_off)', async () => {
    const pulled: LaneCase = { lane: 'hook_off', track: 'ice_block', tics: 24, keys: [[NONE, 6], [E, 2], [NONE, 6], [N, 2], [NONE, 8]], expected: [[0, '5,4'], [15, '5,3']] };
    expect(await trackOf(pulled)).toEqual(pulled.expected);
  });

  // Not Lexy: the values the parent commit gave on these paces, which the rule does not touch.
  it.each<[Pace, string]>([['cc', '4,4'], ['native', '4,4'], ['cc3d', '11,8']])('%s pace keeps the parent track of the pushed block', async (pace, cell) => {
    expect(await trackOf(arrive('blue', false, []), pace)).toEqual([[0, cell]]);
  });
});

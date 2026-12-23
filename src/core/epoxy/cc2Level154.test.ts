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
import { cc2HiddenStateKey, type EpoxyWorld } from './epoxyWorld';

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
const W = 4;
const E = 8;
const N = 16;

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

const cellNow = (engine: GameEngine): string => `${engine.getPlayer().x},${engine.getPlayer().y}`;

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
  // Play is begun: on a converted CC3D level nothing acts before the first step.
  if (pace === 'cc3d') {
    (engine as unknown as { w: { cc3dPace: boolean } }).w.cc3dPace = true;
    engine.beginPlayForTests();
  }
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
  it.each<Pace>(['cc', 'native'])('%s pace keeps the parent track of the pushed block', async (pace) => {
    expect(await trackOf(arrive('blue', false, []), pace)).toEqual([[0, '4,4']]);
  });

  // Not Lexy: the CC3D pace takes the block through at the end of its step and out of the pad on its next turn, as the CC3D engine
  // does (cc3dEvidenceTeleportBlock.test.ts).
  it('cc3d pace takes the pushed block onto the pad, then out of it', async () => {
    expect(await trackOf(arrive('blue', false, []), 'cc3d')).toEqual([[0, '5,4'], [1, '10,8'], [2, '11,8']]);
  });
});

describe('a creature or a mirror keeps trying to leave an unpowered red pad (commit 3)', () => {
  const HELD_CREATURES: ReadonlyArray<LaneCase> = [
    { lane: 'held_bug', track: 'bug', tics: 26, keys: [[NONE, 26]], expected: [[0, '4,4'], [4, '5,4'], [24, '6,4']] },
    { lane: 'held_paramecium', track: 'paramecium', tics: 26, keys: [[NONE, 26]], expected: [[0, '4,4'], [4, '5,4'], [24, '6,4']] },
    { lane: 'held_mirror', track: 'mirror_chip', tics: 26, keys: [[E, 8], [NONE, 18]], expected: [[0, '3,4'], [1, '4,4'], [5, '5,4'], [24, '6,4']] }
  ];
  const LONE_BUG_WALK = [[0, '5,4'], [5, '5,3'], [9, '5,2'], [13, '4,2'], [17, '3,2'], [21, '3,3']] as const;
  /** The Lexy tic in which the jump of the tank bumps the player who has stepped onto the cell ahead of the pad. */
  const BUMP_DEATH_TIC = 4;
  /** The Lexy tic in which the player of lanes tank_leave_* steps off that cell: he is gone before the bump. */
  const LEAVE_TIC = 3;
  /** Epoxy ends the tic at the kill: the tank has not taken its step to (6,4) that Lexy shows in the tic of the death. */
  const TANK_TRACK = [[0, '5,4']] as const;
  /** The walk the parent commit gave the bug on the paces that do not run the rule. */
  const PARENT_BUG_WALK = [[0, '4,4'], [4, '5,4'], [8, '5,5'], [12, '6,5'], [16, '7,5'], [20, '7,4'], [24, '6,4']] as const;

  it.each(HELD_CREATURES.map((c): [string, LaneCase] => [c.lane, c]))('%s goes out at tic 24 when the wall opens (Lexy lane l154_<lane>)', async (_lane, c) => {
    expect(await trackOf(c)).toEqual(c.expected);
  });

  it.each(['red', 'blue', 'yellow'])('a bug on a lone %s pad whose exit is walled leaves at tic 5, not tic 4 (Lexy lane l154_bug_lone_<colour>)', async (colour) => {
    const c: LaneCase = { lane: `bug_lone_${colour}`, track: 'bug', tics: 24, keys: [[NONE, 24]], expected: LONE_BUG_WALK };
    expect(await trackOf(c)).toEqual(c.expected);
  });

  it('a mirror that holds the hook pulls a block held on an unpowered red pad (Lexy lane l154_mirror_hook_off)', async () => {
    const c: LaneCase = { lane: 'mirror_hook_off', track: 'ice_block', tics: 30, keys: [[NONE, 6], [S, 8], [N, 4], [NONE, 16]], expected: [[0, '5,4'], [15, '5,3']] };
    expect(await trackOf(c)).toEqual(c.expected);
  });

  describe('the jump bumps the cell ahead of its pad: a player who stands there dies of it', () => {
    const BUMP_KEYS = bytesOf([[NONE, 2], [N, 3], [NONE, 11]]);
    const bump = (pad: string): LaneCase => ({ lane: `tank_bump_${pad}`, track: 'tank', tics: 16, keys: [[NONE, 2], [N, 3], [NONE, 11]], expected: TANK_TRACK });
    const deathTic = async (c: LaneCase): Promise<number | undefined> => {
      const alive = play(await load(c.lane), BUMP_KEYS, (e) => e.getPlayer().alive);
      const tic = alive.indexOf(false);
      return tic < 0 ? undefined : tic;
    };

    const killsHim = async (pad: string): Promise<void> => {
      const c = bump(pad);
      const died = await deathTic(c);
      expect(died).toBe(BUMP_DEATH_TIC);
      expect(await trackOf(c)).toEqual(c.expected);
    };

    it.each(['off', 'green'])('a tank on a lone %s pad kills the player on its exit at tic 4 (Lexy lane l154_tank_bump_<pad>)', killsHim);

    // Guard, passing on the parent too: the pads that were already bumped by the jump.
    it.each(['red', 'blue', 'yellow'])('a tank on a lone %s pad kills the player on its exit at tic 4 (Lexy lane l154_tank_bump_<pad>)', killsHim);

    // The bump is made at the decision of the tank, in the tic after its step ends: a player who steps away at tic 3 lives.
    it.each(['off', 'red', 'blue', 'yellow', 'green'])('a player who leaves the cell at tic 3 lives on a lone %s pad (Lexy lane l154_tank_leave_<pad>)', async (pad) => {
      const leaving: LaneCase = { lane: `tank_leave_${pad}`, track: PLAYER_TRACK, tics: 16, keys: [[NONE, LEAVE_TIC], [E, 1], [NONE, 12]], expected: [[0, '5,4'], [3, '6,4']] };
      expect(await trackOf(leaving)).toEqual(leaving.expected);
    });
  });

  // Not Lexy: the values the parent commit gave on these paces, which the rules do not touch.
  it.each<[Pace]>([['cc'], ['native'], ['cc3d']])('%s pace keeps the parent walk of the bug', async (pace) => {
    expect(await trackOf(HELD_CREATURES[0], pace)).toEqual(PARENT_BUG_WALK);
  });
});

describe('the player keeps trying to leave an unpowered red pad (commit 4)', () => {
  /** The pad (5,4) of lanes undo_pad*: walled to the east and to the north, with the player arriving from the west. */
  const HELD_NORTH: Keys = [[E, 5], [NONE, 6], [N, 25], [NONE, 10]];
  const HELD_NORTH_EAST: Keys = [[E, 5], [NONE, 6], [N | E, 25], [NONE, 10]];
  const HELD_THEN_AWAY: Keys = [[E, 5], [NONE, 6], [N, 10], [NONE, 3], [W, 1], [NONE, 20]];
  /** A tic by which the forced try of the pad has failed (the key N goes down at tic 11): a held key only repeats it from there. */
  const HELD_AFTER_TIC = 13;
  const UNDO_STACK_AFTER_HELD_KEY = 2;
  /** The end of lane undo_pad on the paces that do not run the rule, as the parent commit played it. */
  const PARENT_HELD_KEY_END = { cell: '5,4', held: false, depth: 2 };
  const undoDepth = (engine: GameEngine): number => (engine as unknown as { undoStack: unknown[] }).undoStack.length;
  const padHeldOf = (engine: GameEngine): boolean => engine.getPlayer().padHeld === true;

  describe('the exit is forced again where the pad keeps the player', () => {
    const FREE: LaneCase = { lane: 'player_free', track: PLAYER_TRACK, tics: 26, keys: [[E, 1], [NONE, 25]], expected: [[0, '5,4'], [24, '6,4']] };
    const REFUSED: LaneCase = { lane: 'player_refused', track: PLAYER_TRACK, tics: 26, keys: [[E, 1], [NONE, 8], [N, 2], [NONE, 15]], expected: [[0, '5,4'], [24, '5,3']] };
    const LEAVING_WEST: LaneCase = { lane: 'guard_player_w', track: PLAYER_TRACK, tics: 12, keys: [[W, 1], [NONE, 11]], expected: [[0, '5,4'], [4, '4,4']] };

    it('with no key, steps out east at tic 24 when the wall opens (Lexy lane l154_player_free)', async () => {
      expect(await trackOf(FREE)).toEqual(FREE.expected);
    });

    it('after a key north that was refused, goes north at tic 24 when the way opens (Lexy lane l154_player_refused)', async () => {
      expect(await trackOf(REFUSED)).toEqual(REFUSED.expected);
    });

    // Guard, passing on the parent too: a player who leaves west goes at once.
    it('leaves west at tic 4 (Lexy lane l154_guard_player_w)', async () => {
      expect(await trackOf(LEAVING_WEST)).toEqual(LEAVING_WEST.expected);
    });
  });

  describe('a key held against a wall on the pad', () => {
    const lanes: ReadonlyArray<[string, Keys]> = [
      ['undo_pad', HELD_NORTH],
      ['undo_pad_ne', HELD_NORTH_EAST]
    ];

    // Guard, tied to no line of its own: the arrival and the stack of the held-key lanes.
    it.each(lanes)('follows Lexy: the player arrives at tic 4 and stays on the pad (Lexy lane l154_%s)', async (lane, keys) => {
      const c: LaneCase = { lane, track: PLAYER_TRACK, tics: 46, keys, expected: [[0, '4,4'], [4, '5,4']] };
      expect(await trackOf(c)).toEqual(c.expected);
    });

    it.each(lanes)('keeps the undo stack at two snapshots and the timed history as it was at the first refusal (%s)', async (lane, keys) => {
      const engine = await load(lane);
      const seen = play(engine, bytesOf(keys), (e) => ({ depth: undoDepth(e), timed: e.getTimedMoveHistory().length, held: padHeldOf(e) }));
      const first = seen[HELD_AFTER_TIC];
      const last = seen[seen.length - 1];
      expect(first.held).toBe(true);
      expect(last.held).toBe(true);
      expect(last.depth).toBe(UNDO_STACK_AFTER_HELD_KEY);
      expect(last.depth).toBe(first.depth);
      expect(last.timed).toBe(first.timed);
    });

    // Guard, passing on the parent too: an ordinary undo around the pad goes back one player move.
    it('goes back one player move at a time around the pad', async () => {
      const engine = await load('undo_pad');
      play(engine, bytesOf(HELD_NORTH), cellNow);
      const cells: string[] = [];
      while (engine.undo()) cells.push(cellNow(engine));
      expect(cells).toEqual(['4,4', '3,4']);
    });

    it('restores the held player at the turn that is undone once the key is let go and he has stepped away', async () => {
      const engine = await load('undo_pad_away');
      play(engine, bytesOf(HELD_THEN_AWAY), cellNow);
      expect(cellNow(engine)).toBe('4,4');
      const cells: string[] = [];
      const held: boolean[] = [];
      while (engine.undo()) {
        cells.push(cellNow(engine));
        held.push(padHeldOf(engine));
      }
      expect(cells).toEqual(['5,4', '4,4', '3,4']);
      expect(held).toEqual([true, false, false]);
    });

    it('keeps the held state through an undo snapshot and tells it in the hidden state key', async () => {
      const engine = await load('undo_pad');
      play(engine, bytesOf(HELD_NORTH).slice(0, HELD_AFTER_TIC + 1), cellNow);
      expect(padHeldOf(engine)).toBe(true);
      const keyHeld = cc2HiddenStateKey(world(engine));
      const snapshot = engine.captureState();
      delete engine.getPlayer().padHeld;
      expect(cc2HiddenStateKey(world(engine))).not.toBe(keyHeld);
      engine.restoreState(snapshot);
      expect(padHeldOf(engine)).toBe(true);
      expect(cc2HiddenStateKey(world(engine))).toBe(keyHeld);
    });
  });

  // Not Lexy: the values the parent commit gave on these paces, which the rules do not touch.
  it.each<[Pace]>([['cc'], ['native'], ['cc3d']])('%s pace keeps the parent track and undo depth of the held key', async (pace) => {
    const engine = await load('undo_pad', pace);
    const seen = play(engine, bytesOf(HELD_NORTH), (e) => ({ cell: cellNow(e), held: padHeldOf(e), depth: undoDepth(e) }));
    expect(seen.some((s) => s.held)).toBe(false);
    expect(seen[seen.length - 1]).toEqual(PARENT_HELD_KEY_END);
  });
});

describe('the hidden state key reads the forced pad exit of a creature (commit 5)', () => {
  /** A tic by which the bug of lane held_bug has jumped, been refused and holds its exit toward the wall. */
  const HELD_BY_TIC = 12;
  const bugOf = (engine: GameEngine) => engine.getEntities().find((e) => e.type === 'bug');

  async function heldBug(): Promise<GameEngine> {
    const engine = await load('held_bug');
    play(engine, Array.from({ length: HELD_BY_TIC }, () => NONE), cellNow);
    return engine;
  }

  it('tells the exit a bug holds, and a bug without it', async () => {
    const engine = await heldBug();
    const bug = bugOf(engine);
    expect(bug?.teleportExit).toBeDefined();
    const keyHeld = cc2HiddenStateKey(world(engine));
    expect(keyHeld).toContain(`${bug?.uid}${bug?.teleportExit}`);
    delete bug?.teleportExit;
    expect(cc2HiddenStateKey(world(engine))).not.toBe(keyHeld);
  });

  // Guard, tied to no line of its own: the snapshot copies the whole entity.
  it('keeps the exit through an undo snapshot', async () => {
    const engine = await heldBug();
    const exit = bugOf(engine)?.teleportExit;
    const keyHeld = cc2HiddenStateKey(world(engine));
    const snapshot = engine.captureState();
    for (let tic = 0; tic < HELD_BY_TIC; tic++) engine.tick();
    engine.restoreState(snapshot);
    expect(bugOf(engine)?.teleportExit).toBe(exit);
    expect(cc2HiddenStateKey(world(engine))).toBe(keyHeld);
  });
});

describe('each pad rule pinned by a lane (random rooms of the fuzzer, kept as lanes)', () => {
  const NORTH_EAST = N | E;
  const EAST_SOUTH = E | S;
  const PAD_HELD_KEY: LaneCase = {
    lane: 'pad_held_key',
    track: PLAYER_TRACK,
    tics: 60,
    keys: [[NONE, 4], [S, 16], [NONE, 2], [S, 4], [NONE, 2], [S, 8], [E, 12], [S, 12]],
    expected: [[0, '3,3'], [4, '3,4'], [8, '3,5'], [12, '3,6'], [22, '3,7'], [24, '3,8'], [28, '3,9'], [36, '4,9'], [40, '5,9'], [44, '6,9'], [48, '6,10']]
  };
  const PAD_SOFT_DUE: LaneCase = {
    lane: 'pad_soft_due',
    track: PLAYER_TRACK,
    tics: 60,
    keys: [[NONE, 1], [N, 8], [S, 8], [N, 14], [W, 4], [N, 2], [NORTH_EAST, 1], [S, 4], [N, 9], [EAST_SOUTH, 1], [S, 1], [NONE, 4], [N, 3]],
    expected: [[0, '2,4'], [1, '2,3'], [5, '2,2'], [9, '2,3'], [13, '2,4'], [17, '2,3'], [21, '2,2'], [31, '1,2'], [35, '1,1'], [39, '1,2'], [43, '1,1'], [51, '2,1']]
  };
  const PAD_PUSH_SLIDING: LaneCase = {
    lane: 'pad_push_sliding',
    track: PLAYER_TRACK,
    tics: 60,
    keys: [[NONE, 1], [N, 1], [NONE, 1], [W, 8], [E, 4], [N, 5], [W, 4], [N, 4], [NONE, 4], [N, 1], [W, 1], [NONE, 2], [W, 4], [N, 5], [NONE, 1], [W, 2], [S, 4], [NONE, 2], [N, 1], [E, 5]],
    expected: [[0, '2,6'], [1, '2,5'], [5, '1,5'], [11, '2,5'], [20, '1,5'], [24, '1,4'], [48, '1,5'], [54, '1,4'], [59, '2,4']]
  };

  it('a key refused on the pad holds the player only when a forced try had already failed (wasPadHeld, single key; Lexy lane l154_pad_held_key)', async () => {
    expect(await trackOf(PAD_HELD_KEY)).toEqual(PAD_HELD_KEY.expected);
  });

  it('a jump that finds no exit on a pad that holds it opens the exit decision of the player (softPadDue in jumpAtStepEnd; Lexy lane l154_pad_soft_due)', async () => {
    expect(await trackOf(PAD_SOFT_DUE)).toEqual(PAD_SOFT_DUE.expected);
  });

  it('a push on a block that slides on a pad is queued, not made (isSliding in pushVerdict; Lexy lane l154_pad_push_sliding)', async () => {
    expect(await trackOf(PAD_PUSH_SLIDING)).toEqual(PAD_PUSH_SLIDING.expected);
  });
});

describe('the jump a creature owes is part of the state (actor order)', () => {
  const owing = (engine: GameEngine) => engine.getEntities().find((e) => e.cc2JumpDue !== undefined);
  /** The call the tank's jump is pending at: Lexy (steam-strict, lane tank_leave_red) runs it at tic 4, one call later, and kills the player. */
  const PENDING_CALL = 4;

  /** Plays lane tank_leave_red until the tank's step onto the pad has ended and its jump is due in the next tic. */
  async function untilOwing(): Promise<GameEngine> {
    const engine = await load('tank_leave_red');
    for (let call = 1; call <= PENDING_CALL; call++) engine.tick();
    if (owing(engine) === undefined) throw new Error('no creature owed a jump');
    return engine;
  }

  it('is told by the hidden state key and kept through an undo snapshot', async () => {
    const engine = await untilOwing();
    const tank = owing(engine);
    const keyOwed = cc2HiddenStateKey(world(engine));
    expect(keyOwed).toContain(`jd${tank?.uid}:${tank?.cc2JumpDue}`);
    const snapshot = engine.captureState();
    for (let tic = 0; tic < 4; tic++) engine.tick();
    engine.restoreState(snapshot);
    expect(owing(engine)?.uid).toBe(tank?.uid);
    expect(cc2HiddenStateKey(world(engine))).toBe(keyOwed);
    delete owing(engine)?.cc2JumpDue;
    expect(cc2HiddenStateKey(world(engine))).not.toBe(keyOwed);
  });

  it('runs the jump in the next tic, which bumps the player (Lexy lane l154_tank_leave_red, death at call 5)', async () => {
    const engine = await untilOwing();
    expect(engine.getPlayer().alive).toBe(true);
    engine.tick();
    expect(engine.getPlayer().alive).toBe(false);
    expect(owing(engine)).toBeUndefined();
  });
});

describe('the bump a jump owes its creature is part of the state (actor order)', () => {
  const marked = (engine: GameEngine) => engine.getEntities().find((e) => e.cc2BumpDue === true);

  /**
   * Since the deferred jump, no Lexy lane keeps the mark across a tic boundary (the jump runs before the decision pass that makes the
   * bump), so the mark is set by hand on the tank of lane tank_leave_red, the way the jump leaves it in a main pass step end.
   */
  async function untilOwed(): Promise<GameEngine> {
    const engine = await load('tank_leave_red');
    const tank = engine.getEntities().find((e) => e.type === 'tank');
    if (tank === undefined) throw new Error('no tank in the lane');
    tank.cc2BumpDue = true;
    return engine;
  }

  it('is told by the hidden state key and kept through an undo snapshot', async () => {
    const engine = await untilOwed();
    const tank = marked(engine);
    const keyOwed = cc2HiddenStateKey(world(engine));
    expect(keyOwed).toContain(`bump${tank?.uid}`);
    const snapshot = engine.captureState();
    for (let tic = 0; tic < 4; tic++) engine.tick();
    engine.restoreState(snapshot);
    expect(marked(engine)?.uid).toBe(tank?.uid);
    expect(cc2HiddenStateKey(world(engine))).toBe(keyOwed);
    delete marked(engine)?.cc2BumpDue;
    expect(cc2HiddenStateKey(world(engine))).not.toBe(keyOwed);
  });
});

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
 * CC2 engine, rules 85 (CC2LP1 185): the hook of the player and of a mirror, and what a mirror pushes. Played on the Lexy lanes of
 * src/core/epoxy/__fixtures__/cc2-lanes (prefix l185_), small scenes built from an empty grid and random-room fuzzer rooms.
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
import type { CompiledLevel, Direction, RuntimeEntity } from '../types';
import { cc2HiddenStateKey, type EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const PREFIX = 'l185_';
const SEED = 0;
const BLOCK_KIND = 'block';
const MONSTER_KIND = 'monster';
type Cell = [number, number];

/** The replay key bits of a Lexy input byte. */
const KEY_BITS: ReadonlyArray<readonly [number, Direction]> = [
  [2, 'S'],
  [4, 'W'],
  [8, 'E'],
  [16, 'N']
];
const NO_KEYS = 0;

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;
const repeat = <T>(value: T, count: number): T[] => Array.from({ length: count }, () => value);

/** What a lane is played as: the CC2 engine, the classic rules, the native rules, or the CC2 engine at CC3D pace. */
type Pace = 'cc2' | 'cc' | 'native' | 'cc3d';

async function load(lane: string, pace: Pace = 'cc2'): Promise<GameEngine> {
  const lanes: CompiledLevel = await loadCc2Lane(lane, PREFIX);
  const level: CompiledLevel = pace === 'cc' ? { ...lanes, cc2: undefined, rulesFlavor: 'cc' } : pace === 'native' ? { ...lanes, cc2: undefined } : lanes;
  const engine = new GameEngine();
  engine.loadLevel(level, SEED);
  if (pace === 'cc3d') world(engine).cc3dPace = true;
  return engine;
}

/**
 * Plays the Lexy input bytes (one per tic) the way the replay checker does: the keys held, the most recently pressed first, and gives
 * what `read` returns after each tic.
 */
function play<T>(engine: GameEngine, inputs: readonly number[], read: (engine: GameEngine) => T): T[] {
  const out: T[] = [];
  const pressedAt = new Map<Direction, number>();
  inputs.forEach((byte, tic) => {
    const held = KEY_BITS.filter(([bit]) => (byte & bit) !== 0).map(([, dir]) => dir);
    for (const [, dir] of KEY_BITS) if (!held.includes(dir)) pressedAt.delete(dir);
    for (const dir of held) if (!pressedAt.has(dir)) pressedAt.set(dir, tic);
    if (held.length > 0) engine.attemptPlayerMoveHeld([...held].sort((a, b) => (pressedAt.get(b) ?? 0) - (pressedAt.get(a) ?? 0)));
    engine.tick();
    out.push(read(engine));
  });
  return out;
}

const playerCell = (engine: GameEngine): Cell => [engine.getPlayer().x, engine.getPlayer().y];
const monsters = (engine: GameEngine): RuntimeEntity[] => engine.getEntities().filter((e) => e.kind === MONSTER_KIND);

/** The player track of lane hook_frame2 on the paces that do not run the rule, as the parent commit played it (the player goes at tic 7). */
const PARENT_TRACK: Cell[] = [[6, 10], [6, 10], ...repeat<Cell>([7, 10], 5), ...repeat<Cell>([6, 10], 3)];
const PARENT_TRACK_589: Record<string, Cell[]> = { cc: PARENT_TRACK, native: PARENT_TRACK, cc3d: PARENT_TRACK };

/** The end state of lane line_force on the paces that do not run the rule, as the parent commit played it: the chain is pushed on to the east. */
const PARENT_LINE_END = { blocks: ['ice_block@7,3', 'ice_block@8,3'], player: [6, 3] };
const PARENT_LINE: Record<string, unknown> = { cc: PARENT_LINE_END, native: PARENT_LINE_END, cc3d: PARENT_LINE_END };

/** The end of lane mirror_chain on the paces that do not run the rule, as the parent commit played it: the mirror is at rest at (4,3). */
const PARENT_MIRROR_END = { blocks: ['ice_block@5,3', 'ice_block@6,3'], mirror: [4, 3], queued: [], player: [4, 6] };
const PARENT_MIRROR: Record<string, unknown> = { cc: PARENT_MIRROR_END, native: PARENT_MIRROR_END, cc3d: PARENT_MIRROR_END };

/** The end of lane mirror_blocked_slide on the paces that do not run the rule, as the parent commit played it. */
const PARENT_SLIDE_END: Cell = [12, 4];

/** The end of lane mirror_hook_pull on the paces that do not run the rule, as the parent commit played it. */
const PARENT_PULL_END_ROW = 'dirt_block@10,4 dirt_block@12,10 dirt_block@12,6 mirror_melinda@12,7';
const PARENT_PULL_END: Record<string, string> = { cc: PARENT_PULL_END_ROW, native: PARENT_PULL_END_ROW, cc3d: PARENT_PULL_END_ROW };

describe('the hook lets the player go when the actor behind ends its step in frame 2 (commit 1)', () => {
  /** The hook of the player, a monster that arrives behind him over a force floor: five lanes of the random rooms. */
  const HELD_ROOM_589 = [NO_KEYS, NO_KEYS, 8, 8, 8, 8, NO_KEYS, 4, 4, 4];
  const HELD_ROOM_1261 = [NO_KEYS, NO_KEYS, 2, NO_KEYS, 16, 16, 16, 16, 16, 16];
  const TWO_KEYS_2567 = [NO_KEYS, NO_KEYS, 2, NO_KEYS, NO_KEYS, 16, 16, 16, 24];
  const TWO_KEYS_6070 = [NO_KEYS, 2, 2, 2, NO_KEYS, NO_KEYS, NO_KEYS, NO_KEYS, 8, 24, 24, 24, 24];

  it('steps away west at tic 8 (Lexy lane l185_hook_frame2: a teeth behind the hook, its step ends in frame 2)', async () => {
    const seen = play(await load('hook_frame2'), HELD_ROOM_589, playerCell);
    expect(seen).toEqual([[6, 10], [6, 10], ...repeat<Cell>([7, 10], 6), [6, 10], [6, 10]]);
  });

  it('steps away north at tic 8 (Lexy lane l185_hook_frame2_b: a bug behind the hook)', async () => {
    const seen = play(await load('hook_frame2_b'), HELD_ROOM_1261, playerCell);
    expect(seen).toEqual([[4, 7], [4, 7], ...repeat<Cell>([4, 8], 6), [4, 7], [4, 7]]);
  });

  it('is held by the decision when two keys are down and the key to the monster is the older (Lexy lane l185_hook_two_keys)', async () => {
    // Lexy counts the key whose cell behind holds a moving actor as blocked at the decision, so the two-key pair takes the other key.
    const seen = play(await load('hook_two_keys'), TWO_KEYS_2567, playerCell);
    expect(seen).toEqual([[6, 7], [6, 7], ...repeat<Cell>([6, 8], 7)]);
  });

  it('stays at (5,7) through tic 12 with two keys down (Lexy lane l185_hook_two_keys_b)', async () => {
    const seen = play(await load('hook_two_keys_b'), TWO_KEYS_6070, playerCell);
    expect(seen).toEqual([[5, 6], ...repeat<Cell>([5, 7], 12)]);
  });

  /** The first tick after which a monster carries the mark, the engine and the mark. */
  async function untilMarked(): Promise<{ engine: GameEngine; monster: RuntimeEntity }> {
    const engine = await load('hook_frame2');
    for (const _ of HELD_ROOM_589) {
      engine.tick();
      const marked = monsters(engine).find((m) => m.cc2StepEndsInFrame2 === true);
      if (marked !== undefined) return { engine, monster: marked };
    }
    throw new Error('no monster ended a step in frame 2');
  }

  it('marks a monster whose step ends in frame 2, and the state key tells it while it can be read', async () => {
    const { engine, monster } = await untilMarked();
    const marked = cc2HiddenStateKey(world(engine));
    expect(marked).toContain(`Y${monster.uid}`);
    delete monster.cc2StepEndsInFrame2;
    expect(cc2HiddenStateKey(world(engine))).not.toBe(marked);
  });

  it('leaves the mark out of the key once the step is old', async () => {
    const { engine, monster } = await untilMarked();
    monster.cooldownTicks = 0;
    delete monster.stepEndedPass;
    expect(cc2HiddenStateKey(world(engine))).not.toContain(`Y${monster.uid}`);
  });

  it('keeps the mark through an undo snapshot', async () => {
    const { engine, monster } = await untilMarked();
    const keyMarked = cc2HiddenStateKey(world(engine));
    const snapshot = engine.captureState();
    for (let t = 0; t < 12; t++) engine.tick();
    engine.restoreState(snapshot);
    expect(monsters(engine).find((m) => m.uid === monster.uid)?.cc2StepEndsInFrame2).toBe(true);
    expect(cc2HiddenStateKey(world(engine))).toBe(keyMarked);
  });

  // Not Lexy: the values the parent commit gave on these paces, which the rule does not touch.
  it.each<[Pace]>([['cc'], ['native'], ['cc3d']])('%s pace: no monster is marked and the player keeps the parent track', async (pace) => {
    const engine = await load('hook_frame2', pace);
    const seen = play(engine, HELD_ROOM_589, (e) => ({ cell: playerCell(e), marked: monsters(e).some((m) => m.cc2StepEndsInFrame2 === true) }));
    expect(seen.some((s) => s.marked)).toBe(false);
    expect(seen.map((s) => s.cell)).toEqual(PARENT_TRACK_589[pace]);
  });
});

/** The blocks of the lane as "type@x,y", sorted. */
function blockList(engine: GameEngine): string[] {
  return engine.getEntities().filter((e) => e.kind === BLOCK_KIND).map((e) => `${e.type}@${e.x},${e.y}`).sort();
}

const HELD_EAST = [NO_KEYS, ...repeat(8, 8)];

describe('a block that slides or rides a force floor cannot be pushed in a line (commit 2)', () => {
  it('moves nothing when the second ice block rides a force floor south against a wall (Lexy lane l185_line_force)', async () => {
    const seen = play(await load('line_force'), HELD_EAST, (e) => ({ blocks: blockList(e), player: playerCell(e) }));
    for (const tic of seen) expect(tic).toEqual({ blocks: ['ice_block@4,3', 'ice_block@5,3'], player: [3, 3] });
  });

  it('moves nothing when a frame block pushes an ice block that rides the force floor (Lexy lane l185_line_frame_ice)', async () => {
    const seen = play(await load('line_frame_ice'), HELD_EAST, (e) => ({ blocks: blockList(e), player: playerCell(e) }));
    for (const tic of seen) expect(tic).toEqual({ blocks: ['arrow_block_cross@4,3', 'ice_block@5,3'], player: [3, 3] });
  });

  it('lets a frame block push a dirt block that rides the force floor (Lexy lane l185_line_frame_dirt)', async () => {
    const seen = play(await load('line_frame_dirt'), HELD_EAST, (e) => ({ blocks: blockList(e), player: playerCell(e) }));
    const at = (frame: number, dirt: number, player: number) => ({ blocks: [`arrow_block_cross@${frame},3`, `dirt_block@${dirt},3`], player: [player, 3] });
    expect(seen).toEqual([at(4, 5, 3), ...repeat(at(5, 6, 4), 4), ...repeat(at(6, 7, 5), 4)]);
  });

  it('keeps the refusal through an undo snapshot', async () => {
    const engine = await load('line_force');
    play(engine, HELD_EAST.slice(0, 3), playerCell);
    const snapshot = engine.captureState();
    play(engine, HELD_EAST.slice(3), playerCell);
    engine.restoreState(snapshot);
    expect(blockList(engine)).toEqual(['ice_block@4,3', 'ice_block@5,3']);
    expect(playerCell(engine)).toEqual([3, 3]);
  });

  // Not Lexy: the values the parent commit gave on these paces, which the rule does not touch (the chain is pushed whole).
  it.each<[Pace]>([['cc'], ['native'], ['cc3d']])('%s pace: the chain is pushed as before', async (pace) => {
    const engine = await load('line_force', pace);
    const seen = play(engine, HELD_EAST, (e) => ({ blocks: blockList(e), player: playerCell(e) }));
    expect(seen[seen.length - 1]).toEqual(PARENT_LINE[pace]);
  });
});

/** What the mirror lanes show each tic: the blocks, the mirror and the push a block holds. */
interface MirrorTic {
  blocks: string[];
  mirror: Cell;
  queued: string[];
}
const mirrorCell = (engine: GameEngine): Cell => {
  const mirror = monsters(engine).find((m) => MIRROR_TYPE_PATTERN.test(m.type));
  if (mirror === undefined) throw new Error('no mirror');
  return [mirror.x, mirror.y];
};
const readMirrorTic = (engine: GameEngine): MirrorTic => ({
  blocks: blockList(engine),
  mirror: mirrorCell(engine),
  queued: engine.getEntities().filter((e) => e.cc2PendingPush !== undefined).map((e) => `${e.type}@${e.x},${e.y}${e.cc2PendingPush}`)
});
const MIRROR_TYPE_PATTERN = /^mirror_/;
const HELD_EAST_FROM_1 = [NO_KEYS, ...repeat(8, 10)];
const HELD_EAST_FROM_6 = [...repeat(NO_KEYS, 6), ...repeat(8, 10)];
const at = (blocks: string[], mirror: Cell, queued: string[] = []): MirrorTic => ({ blocks, mirror, queued });

describe('a mirror pushes blocks in line and queues its push as the player does (commit 3)', () => {
  it('pushes two ice blocks along and goes on with them (Lexy lane l185_mirror_chain, the mirror at (4,3) facing east)', async () => {
    const seen = play(await load('mirror_chain'), HELD_EAST_FROM_1, readMirrorTic);
    const row = (a: number, mirror: number): MirrorTic => at([`ice_block@${a},3`, `ice_block@${a + 1},3`], [mirror, 3]);
    expect(seen).toEqual([row(5, 4), ...repeat(row(6, 5), 4), ...repeat(row(7, 6), 4), ...repeat(row(8, 7), 2)]);
  });

  it('sinks the first ice block in the water at (7,3) and goes on with the second (Lexy lane l185_mirror_chain_water)', async () => {
    const seen = play(await load('mirror_chain_water'), HELD_EAST_FROM_1, readMirrorTic);
    expect(seen.map((s) => s.blocks)).toEqual([
      ['ice_block@5,3', 'ice_block@6,3'],
      ...repeat(['ice_block@6,3', 'ice_block@7,3'], 4),
      ...repeat(['ice_block@7,3'], 2),
      ...repeat(['ice_block@8,3'], 4)
    ]);
    expect(seen.map((s) => s.mirror)).toEqual([[4, 3], ...repeat<Cell>([5, 3], 4), ...repeat<Cell>([6, 3], 4), ...repeat<Cell>([7, 3], 2)]);
  });

  it('moves nothing for an ice block and a dirt block, in either order (Lexy lanes l185_mirror_ice_dirt and l185_mirror_dirt_ice)', async () => {
    for (const tic of play(await load('mirror_ice_dirt'), HELD_EAST_FROM_1, readMirrorTic)) expect(tic).toEqual(at(['dirt_block@6,3', 'ice_block@5,3'], [4, 3]));
    for (const tic of play(await load('mirror_dirt_ice'), HELD_EAST_FROM_1, readMirrorTic)) expect(tic).toEqual(at(['dirt_block@5,3', 'ice_block@6,3'], [4, 3]));
  });

  it('moves nothing when the second ice block rides a force floor south against a wall (Lexy lane l185_mirror_force_chain)', async () => {
    for (const tic of play(await load('mirror_force_chain'), HELD_EAST_FROM_6.slice(0, 13), readMirrorTic)) {
      expect(tic).toEqual(at(['ice_block@5,3', 'ice_block@6,3'], [4, 3]));
    }
  });

  it('queues the push of an ice block on a force floor at tic 6 and the block takes it at tic 7 (Lexy lane l185_mirror_queue)', async () => {
    const seen = play(await load('mirror_queue'), HELD_EAST_FROM_6.slice(0, 13), readMirrorTic);
    expect(seen).toEqual([...repeat(at(['ice_block@5,3'], [4, 3]), 6), at(['ice_block@5,3'], [4, 3], ['ice_block@5,3E']), ...repeat(at(['ice_block@6,3'], [5, 3]), 6)]);
  });

  it('lands each block it pushes in the frame Lexy does, so a line of three goes on every fourth tic (Lexy lane l185_mirror_frame)', async () => {
    // A mirror of Chip pushes three ice blocks north on plain floor: a block it pushes ends its 12-frame step 11 frames after the mirror
    // stepped (less one when the block comes later in the list), which sets the tic of the next push.
    const column = (top: number, mirrorY: number): MirrorTic => at([top, top + 1, top + 2].map((y) => `ice_block@10,${y}`), [10, mirrorY]);
    const seen = play(await load('mirror_frame'), [NO_KEYS, NO_KEYS, NO_KEYS, ...repeat(16, 18)], readMirrorTic);
    expect(seen).toEqual([
      ...repeat(column(6, 10), 4),
      ...repeat(column(5, 9), 2),
      ...repeat(column(5, 8), 2),
      ...repeat(column(4, 7), 4),
      ...repeat(column(3, 6), 4),
      ...repeat(column(2, 5), 4),
      column(1, 4)
    ]);
  });

  it('keeps the queue of a mirror in the state key and in an undo snapshot', async () => {
    const engine = await load('mirror_queue');
    const keyBefore = cc2HiddenStateKey(world(engine));
    play(engine, HELD_EAST_FROM_6.slice(0, 7), readMirrorTic);
    const queued = engine.getEntities().find((e) => e.kind === BLOCK_KIND);
    expect(queued?.cc2PendingPush).toBe('E');
    const keyQueued = cc2HiddenStateKey(world(engine));
    expect(keyQueued).not.toBe(keyBefore);
    expect(keyQueued).toContain(`q${queued?.uid}E`);
    const snapshot = engine.captureState();
    play(engine, HELD_EAST_FROM_6.slice(7, 12), readMirrorTic);
    expect(blockList(engine)).toEqual(['ice_block@6,3']);
    engine.restoreState(snapshot);
    expect(blockList(engine)).toEqual(['ice_block@5,3']);
    expect(engine.getEntities().find((e) => e.kind === BLOCK_KIND)?.cc2PendingPush).toBe('E');
    expect(cc2HiddenStateKey(world(engine))).toBe(keyQueued);
  });

  // Not Lexy: the values the parent commit gave on these paces, which the rule does not touch.
  it.each<[Pace]>([['cc'], ['native'], ['cc3d']])('%s pace: the mirror, the blocks and the player end where the parent left them', async (pace) => {
    const seen = play(await load('mirror_chain', pace), HELD_EAST_FROM_1, (e) => ({ ...readMirrorTic(e), player: playerCell(e) }));
    expect(seen[seen.length - 1]).toEqual(PARENT_MIRROR[pace]);
  });
});

describe('a mirror whose slide is blocked keeps no cooldown (commit 4)', () => {
  it('goes on with the next push at the tic Lexy does, after two blocked slides on a column of ice (Lexy lane l185_mirror_blocked_slide)', async () => {
    const seen = play(await load('mirror_blocked_slide'), repeat(2, 17), (e) => ({ blocks: blockList(e), mirror: mirrorCell(e) }));
    const at12 = (blocks: string[], mirrorY: number) => ({ blocks, mirror: [12, mirrorY] });
    const six = ['ice_block@12,6', 'ice_block@12,7'];
    expect(seen).toEqual([
      ...repeat(at12(six, 5), 2),
      at12(six, 4),
      ...repeat(at12(['ice_block@12,5', 'ice_block@12,7'], 4), 2),
      at12(six, 4),
      at12(six, 5),
      at12(['ice_block@12,7', 'ice_block@12,8'], 5),
      ...repeat(at12(['ice_block@12,7', 'ice_block@12,8'], 6), 2),
      ...repeat(at12(['ice_block@12,8', 'ice_block@12,9'], 7), 4),
      ...repeat(at12(['ice_block@12,10', 'ice_block@12,9'], 8), 3)
    ]);
  });

  it('keeps the walking cooldown of a mirror of Melinda on ice, which steps on at tic 14 (Lexy lane l185_mirror_melinda_ice)', async () => {
    const inputs = [NO_KEYS, 8, ...repeat(NO_KEYS, 12), 8, NO_KEYS, 8, ...repeat(NO_KEYS, 5)];
    const seen = play(await load('mirror_melinda_ice'), inputs, mirrorCell);
    expect(seen).toEqual([[3, 3], ...repeat<Cell>([4, 3], 13), ...repeat<Cell>([5, 3], inputs.length - 14)]);
  });

  it('restores the mirror and its state key through an undo snapshot', async () => {
    const engine = await load('mirror_blocked_slide');
    play(engine, repeat(2, 4), mirrorCell);
    const snapshot = engine.captureState();
    const key = cc2HiddenStateKey(world(engine));
    play(engine, repeat(2, 8), mirrorCell);
    engine.restoreState(snapshot);
    expect(cc2HiddenStateKey(world(engine))).toBe(key);
    expect(mirrorCell(engine)).toEqual([12, 4]);
  });

  // Not Lexy: the values the parent commit gave on these paces, which the rule does not touch.
  it.each<[Pace]>([['cc'], ['native'], ['cc3d']])('%s pace: the mirror ends where the parent left it', async (pace) => {
    const engine = await load('mirror_blocked_slide', pace);
    // Play is begun: on a converted CC3D level nothing acts before the first step.
    if (pace === 'cc3d') engine.beginPlayForTests();
    const seen = play(engine, repeat(2, 17), mirrorCell);
    expect(seen[seen.length - 1]).toEqual(PARENT_SLIDE_END);
  });
});

/** The entities of the lanes of commit 5 whose type matches `pattern`, as "type@x,y", sorted and joined: a Lexy row. */
const focus = (engine: GameEngine, pattern: RegExp | ((e: RuntimeEntity) => boolean)): string =>
  engine
    .getEntities()
    .filter((e) => (typeof pattern === 'function' ? pattern(e) : pattern.test(e.type)))
    .map((e) => `${e.type}@${e.x},${e.y}`)
    .sort()
    .join(' ');
/** A run of `count` tics showing `row`. */
const rows = (count: number, row: string): string[] => repeat(row, count);
const HOOK_ROW_PLAYER_INPUTS = {
  hold: [...repeat(NO_KEYS, 4), ...repeat(16, 11)],
  holdB: [...repeat(NO_KEYS, 3), ...repeat(2, 12)],
  pull: [...repeat(NO_KEYS, 5), ...repeat(16, 8), ...repeat(2, 4), ...repeat(16, 4)],
  first: [...repeat(NO_KEYS, 3), ...repeat(8, 8), ...repeat(4, 4), ...repeat(16, 4)]
};
const DIRT_AND_MIRROR = /dirt_block|mirror/;
/** What lane mirror_hook_first shows: the mirrors, the fireball and the dirt and ice blocks of the east edge. */
const FIRST_LANE_EAST_EDGE_X = 11;
const FIRST_LANE_ICE_X = 12;
const FIRST_LANE_FOCUS = (e: RuntimeEntity): boolean =>
  /fireball|mirror/.test(e.type) || (e.type === 'dirt_block' && e.x >= FIRST_LANE_EAST_EDGE_X) || (e.type === 'ice_block' && e.x === FIRST_LANE_ICE_X);

describe('a mirror pulls the block behind it with the hook (commit 5)', () => {
  it('is held back by the bug behind it until the bug has ended its step (Lexy lane l185_mirror_hook_hold)', async () => {
    const seen = play(await load('mirror_hook_hold'), HOOK_ROW_PLAYER_INPUTS.hold, (e) => focus(e, /^(bug|mirror_chip)$/));
    expect(seen).toEqual([
      ...rows(4, 'bug@10,10 mirror_chip@9,9'),
      'bug@10,9 mirror_chip@9,9',
      ...rows(3, 'bug@10,9 mirror_chip@9,8'),
      ...rows(4, 'bug@9,9 mirror_chip@9,8'),
      'bug@9,10 mirror_chip@9,8',
      ...rows(2, 'bug@9,10 mirror_chip@9,7')
    ]);
  });

  it('keeps the mirror that stands behind a block still at tic 8 (Lexy lane l185_mirror_hook_hold_b)', async () => {
    const seen = play(await load('mirror_hook_hold_b'), HOOK_ROW_PLAYER_INPUTS.holdB, (e) => focus(e, /^mirror_/));
    expect(seen).toEqual([
      ...rows(4, 'mirror_chip@11,3 mirror_chip@7,2'),
      ...rows(4, 'mirror_chip@11,4 mirror_chip@7,3'),
      ...rows(4, 'mirror_chip@11,5 mirror_chip@7,3'),
      ...rows(3, 'mirror_chip@11,6 mirror_chip@7,4')
    ]);
  });

  it('pulls the dirt block behind it one cell, at the tic Lexy does, each time it steps (Lexy lane l185_mirror_hook_pull)', async () => {
    const seen = play(await load('mirror_hook_pull'), HOOK_ROW_PLAYER_INPUTS.pull, (e) => focus(e, DIRT_AND_MIRROR));
    const row = (block: number, mirror: number): string => `dirt_block@10,4 dirt_block@12,10 dirt_block@12,${block} mirror_melinda@12,${mirror}`;
    expect(seen).toEqual([...rows(6, row(7, 9)), ...rows(4, row(7, 8)), ...rows(4, row(6, 7)), ...rows(4, row(7, 8)), ...rows(3, row(6, 7))]);
  });

  it('makes the pull at the start of the tick, so the fireball behind the dirt block rolls into the cell it leaves at tic 12 (Lexy lane l185_mirror_hook_first)', async () => {
    const seen = play(await load('mirror_hook_first'), HOOK_ROW_PLAYER_INPUTS.first, (e) => focus(e, FIRST_LANE_FOCUS));
    const row = (dirt: number, fireball: Cell, left: string, right: string): string =>
      `dirt_block@${dirt},5 fireball@${fireball[0]},${fireball[1]} ice_block@12,3 ${left} ${right}`;
    expect(seen).toEqual([
      ...rows(3, row(12, [10, 4], 'mirror_chip@8,3', 'mirror_chip@9,5')),
      row(12, [10, 4], 'mirror_chip@10,5', 'mirror_chip@9,3'),
      ...rows(3, row(12, [11, 4], 'mirror_chip@10,5', 'mirror_chip@9,3')),
      row(12, [11, 4], 'mirror_chip@10,3', 'mirror_chip@11,5'),
      ...rows(3, row(12, [12, 4], 'mirror_chip@10,3', 'mirror_chip@11,5')),
      row(12, [12, 4], 'mirror_chip@10,5', 'mirror_chip@9,3'),
      ...rows(3, row(11, [12, 5], 'mirror_chip@10,5', 'mirror_chip@9,3')),
      row(11, [12, 5], 'mirror_chip@10,4', 'mirror_chip@9,2'),
      ...rows(3, row(11, [12, 6], 'mirror_chip@10,4', 'mirror_chip@9,2'))
    ]);
  });

  /** The lane after a few tics, with a hook pull waiting on its first dirt block, made first or at the turn of the block. */
  async function pullWaiting(first: boolean): Promise<{ engine: GameEngine; block: RuntimeEntity }> {
    const engine = await load('mirror_hook_pull');
    play(engine, HOOK_ROW_PLAYER_INPUTS.pull.slice(0, 3), playerCell);
    const block = engine.getEntities().find((e) => e.type === 'dirt_block') as RuntimeEntity;
    block.cc2PendingPull = 'N';
    if (first) block.cc2PullFirst = true;
    return { engine, block };
  }

  it('tells the pull of a mirror in the state key, apart from a pull made at the turn of the block', async () => {
    const turn = await pullWaiting(false);
    const first = await pullWaiting(true);
    const keyFirst = cc2HiddenStateKey(world(first.engine));
    expect(keyFirst).toContain(`u${first.block.uid}Nf`);
    expect(cc2HiddenStateKey(world(turn.engine))).toContain(`u${turn.block.uid}N`);
    expect(cc2HiddenStateKey(world(turn.engine))).not.toBe(keyFirst);
  });

  it('keeps the mark of the pull through an undo snapshot', async () => {
    const { engine, block } = await pullWaiting(true);
    const key = cc2HiddenStateKey(world(engine));
    const snapshot = engine.captureState();
    delete block.cc2PullFirst;
    delete block.cc2PendingPull;
    engine.restoreState(snapshot);
    const restored = engine.getEntities().find((e) => e.uid === block.uid);
    expect(restored?.cc2PullFirst).toBe(true);
    expect(restored?.cc2PendingPull).toBe('N');
    expect(cc2HiddenStateKey(world(engine))).toBe(key);
  });

  it('pulls the block marked first at the start of the next tick', async () => {
    const { engine, block } = await pullWaiting(true);
    const before: Cell = [block.x, block.y];
    engine.tick();
    const moved = engine.getEntities().find((e) => e.uid === block.uid) as RuntimeEntity;
    expect([moved.x, moved.y]).toEqual([before[0], before[1] - 1]);
    expect(moved.cc2PullFirst).toBeUndefined();
    expect(moved.cc2PendingPull).toBeUndefined();
  });

  // Not Lexy: the values the parent commit gave on these paces, which the rule does not touch.
  it.each<[Pace]>([['cc'], ['native'], ['cc3d']])('%s pace: no block is marked and the lane ends as the parent left it', async (pace) => {
    const engine = await load('mirror_hook_pull', pace);
    let marked = false;
    const seen = play(engine, HOOK_ROW_PLAYER_INPUTS.pull, (e) => {
      marked ||= e.getEntities().some((b) => b.cc2PullFirst === true);
      return focus(e, DIRT_AND_MIRROR);
    });
    expect(marked).toBe(false);
    expect(seen[seen.length - 1]).toBe(PARENT_PULL_END[pace]);
  });
});

/** Every monster, block and player of the engine as "type@x,y", sorted and joined: the row a Lexy run prints for a tic. */
const lexyRow = (engine: GameEngine): string => {
  const w = world(engine);
  const actors = w.entities.filter((e) => e.kind === BLOCK_KIND || e.kind === MONSTER_KIND).map((e) => `${e.type}@${e.x},${e.y}`);
  const players = [w.player, ...w.parked].map((p) => `player@${p.x},${p.y}`);
  return [...actors, ...players].sort().join(' ');
};
/** The rows of Lexy run-length encoded as [tics, row]. */
const runs = (spec: ReadonlyArray<readonly [number, string]>): string[] => spec.flatMap(([count, row]) => repeat(row, count));

describe('a sliding block does not push a block that slides itself (rules 85)', () => {
  // Lane slide_ahead_slide: a block on a force floor east of an ice block, and a block that leaves a force floor north. Lexy: the
  // block at (8,7) is not carried on past (9,7) at tic 2, it stays where it is (it is refused, not queued).
  it('refuses the block ahead that is on a force floor or has just landed (Lexy lane l185_slide_ahead_slide)', async () => {
    const seen = play(await load('slide_ahead_slide'), repeat(NO_KEYS, 3), lexyRow);
    expect(seen).toEqual(
      runs([
        [2, 'ice_block@10,6 ice_block@10,7 ice_block@9,7 player@1,5'],
        [1, 'ice_block@10,6 ice_block@10,7 ice_block@8,7 player@1,5']
      ])
    );
  });
});

describe('the mirror and hook rules, pinned one by one (rules 85)', () => {
  // Each lane is a small scene cut down from a random room by deleting everything the divergence does not need; the expected rows are
  // those of the Lexy run of the same lane and the same inputs. Each test fails when the line it names is taken out.

  it('keeps no cooldown on a mirror whose slide the block ahead refuses (Lexy lane l185_mirror_stay_cooldown)', async () => {
    const seen = play(await load('mirror_stay_cooldown'), [0, 2, 0, 0, 0], lexyRow);
    expect(seen).toEqual(
      runs([
        [1, 'dirt_block@11,3 mirror_melinda@10,2 player@2,10'],
        [3, 'dirt_block@11,3 mirror_melinda@10,3 player@2,11'],
        [1, 'dirt_block@12,3 mirror_melinda@11,3 player@2,11']
      ])
    );
  });

  it('gives the mirror that bounces off a blocked slide on ice the cooldown of a step of its own (Lexy lane l185_mirror_bounce_cooldown)', async () => {
    const inputs = [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10, 0, 0, 0, 0, 0, 0];
    const seen = play(await load('mirror_bounce_cooldown'), inputs, lexyRow);
    expect(seen).toEqual(
      runs([
        [5, 'ice_block@11,4 mirror_chip@11,1 player@1,7'],
        [12, 'ice_block@11,4 mirror_chip@11,2 player@1,8'],
        [2, 'ice_block@11,4 mirror_chip@11,3 player@1,9'],
        [2, 'ice_block@11,5 mirror_chip@11,4 player@1,9'],
        [2, 'ice_block@11,5 mirror_chip@11,3 player@1,9'],
        [1, 'ice_block@11,5 mirror_chip@11,2 player@1,9']
      ])
    );
  });

  it('holds the player at the decision while the glider behind him is still in its step, with two keys down (Lexy lane l185_hook_decision_hold)', async () => {
    const seen = play(await load('hook_decision_hold'), [0, 0, 0, 2, 0, 0, 0, 0, 20], lexyRow);
    expect(seen).toEqual(
      runs([
        [2, 'glider@7,12 player@7,8'],
        [1, 'glider@7,11 player@7,8'],
        [1, 'glider@7,11 player@7,9'],
        [4, 'glider@7,10 player@7,9'],
        [1, 'glider@7,10 player@7,8']
      ])
    );
  });

  it('lets a mirror step onto the player ahead of it, though the glider behind it is moving, and kills him at tic 14 (Lexy lane l185_mirror_hook_player_ahead)', async () => {
    const inputs = [0, 8, 8, 8, 8, 4, 0, 4, 4, 4, 4, 4, 4, 4, 4];
    const alive: boolean[] = [];
    const seen = play(await load('mirror_hook_player_ahead'), inputs, (engine) => {
      alive.push(world(engine).player.alive);
      return lexyRow(engine);
    });
    // Lexy ends the run at tic 14 with the player at (7,9) killed by the mirror that steps west onto him; its row of that tic is not kept.
    expect(seen.slice(0, 14)).toEqual(
      runs([
        [1, 'dirt_block@4,9 glider@9,10 mirror_chip@9,9 player@1,1 player@7,9'],
        [3, 'dirt_block@4,9 glider@9,10 mirror_chip@9,9 player@2,1 player@7,9'],
        [1, 'dirt_block@4,9 glider@8,10 mirror_chip@10,9 player@2,1 player@7,9'],
        [1, 'dirt_block@4,9 glider@8,10 mirror_chip@10,9 player@1,1 player@7,9'],
        [2, 'dirt_block@4,9 glider@8,10 mirror_chip@9,9 player@1,1 player@7,9'],
        [2, 'dirt_block@4,9 glider@9,10 mirror_chip@9,9 player@1,1 player@7,9'],
        [2, 'dirt_block@4,9 glider@9,10 mirror_chip@8,9 player@1,1 player@7,9'],
        [2, 'dirt_block@4,9 glider@9,9 mirror_chip@8,9 player@1,1 player@7,9']
      ])
    );
    expect(alive.slice(0, 14).every(Boolean)).toBe(true);
    expect(alive[14]).toBe(false);
  });

  it('lets a mirror go when the glider behind it ended its step in frame 2 (Lexy lane l185_mirror_hook_monster_frame2)', async () => {
    const seen = play(await load('mirror_hook_monster_frame2'), [0, 0, 2, 0, 0, 0, 2], lexyRow);
    expect(seen).toEqual(
      runs([
        [2, 'glider@11,2 mirror_chip@10,2 player@3,7'],
        [1, 'glider@11,2 mirror_chip@10,3 player@3,8'],
        [3, 'glider@10,2 mirror_chip@10,3 player@3,8'],
        [1, 'glider@10,2 mirror_chip@10,4 player@3,9']
      ])
    );
  });

  it('drops the frame 2 mark at the next arrival, so the player is held by the tank again at tic 12 (Lexy lane l185_hook_stale_frame2_mark)', async () => {
    const seen = play(await load('hook_stale_frame2_mark'), [0, 2, 0, 0, 0, 0, 0, 0, 16, 0, 0, 0, 16], lexyRow);
    expect(seen).toEqual(
      runs([
        [1, 'fireball@8,9 player@8,7 tank@8,10'],
        [3, 'fireball@8,9 player@8,8 tank@8,10'],
        [1, 'fireball@7,9 player@8,8 tank@8,10'],
        [3, 'fireball@7,9 player@8,8 tank@8,9'],
        [1, 'fireball@6,9 player@8,7 tank@8,9'],
        [3, 'fireball@6,9 player@8,7 tank@8,8'],
        [1, 'fireball@5,9 player@8,7 tank@8,8']
      ])
    );
  });
});

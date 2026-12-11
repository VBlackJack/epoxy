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
 * CC2 engine, rules 83 (CC2LP1 185): the hook of the player and of a mirror, and what a mirror pushes. Played on the Lexy lanes of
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

  it('leaves the mark out of the key once the step is old, and drops it at the next arrival', async () => {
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

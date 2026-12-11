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
 * CC2 engine, rules 87 (CC2LP1 110): a monster or a mirror that the hook of the player is pulling cannot step onto a player to kill him,
 * it is blocked instead until its next step ends (Lexy is_pulled). Played on the Lexy lanes of src/core/epoxy/__fixtures__/cc2-lanes
 * (prefix l110_), small scenes built from an empty grid.
 *
 * tick() call k plays the Lexy tic k - 1, so the value read after call k is the end-of-tic value of Lexy tic k - 1. Every expected row
 * is read from a Lexy run of the same lane (steam-strict, the same inputs), never from the engine. A lane in which Lexy kills the player
 * lists the rows up to the tic before his death, and the death tic is checked on its own. The only expected values not read from Lexy
 * are those of the classic, native and CC3D-pace scenes, which Lexy does not play: they are the values the parent commit gave.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodeC2m } from '../../formats/C2mCodec';
import { cc2ReplaySections } from '../../formats/cc2Model';
import { decodeCc2Replay } from '../../formats/cc2Replay';
import { checkCc2Replay } from '../../formats/cc2ReplayCheck';
import { loadCc2Lane } from '../../test/cc2LaneFixture';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction, RuntimeEntity } from '../types';
import { cc2HiddenStateKey, type EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const PREFIX = 'l110_';
const SEED = 0;
const BLOCK_KIND = 'block';
const MONSTER_KIND = 'monster';

/** The replay key bits of a Lexy input byte. */
const KEY_BITS: ReadonlyArray<readonly [number, Direction]> = [
  [2, 'S'],
  [4, 'W'],
  [8, 'E'],
  [16, 'N']
];

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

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

/** Every monster, block and player of the engine as "type@x,y", sorted and joined: the row a Lexy run prints for a tic. */
const lexyRow = (engine: GameEngine): string => {
  const w = world(engine);
  const actors = w.entities.filter((e) => e.kind === BLOCK_KIND || e.kind === MONSTER_KIND).map((e) => `${e.type}@${e.x},${e.y}`);
  const players = [w.player, ...w.parked].map((p) => `player@${p.x},${p.y}`);
  return [...actors, ...players].sort().join(' ');
};
const runs = (spec: ReadonlyArray<readonly [number, string]>): string[] => spec.flatMap(([count, row]) => Array.from({ length: count }, () => row));

/**
 * The scenes: the inputs played, the Lexy rows run-length encoded as [tics, row], and the tic at which Lexy kills the player (null when
 * he lives through the lane).
 */
type Scene = { inputs: number[]; rows: Array<[number, string]>; deathTic: number | null };
const SCENES: Record<string, Scene> = {
  decision: {
    inputs: [4,4,4,4,4,4,4,0,0,0],
    rows: [
      [1, 'mirror_chip@10,8 player@8,8'],
      [4, 'mirror_chip@9,8 player@8,8'],
      [1, 'mirror_chip@9,8 player@7,8'],
      [4, 'mirror_chip@8,8 player@7,8']
    ],
    deathTic: null
  },
  mirror: {
    inputs: [0,0,0,0,4,4,4,4,4,4,4,4,4,0],
    rows: [
      [4, 'mirror_chip@10,3 player@9,3'],
      [1, 'mirror_chip@10,3 player@8,3'],
      [4, 'mirror_chip@9,3 player@8,3'],
      [1, 'mirror_chip@9,3 player@7,3'],
      [4, 'mirror_chip@8,3 player@7,3']
    ],
    deathTic: null
  },
  clear: {
    inputs: [0,4,4,4,4,4,4,4,4,4,4,4],
    rows: [
      [1, 'mirror_melinda@11,8 pink_ball@5,8 pink_ball@8,3 player@10,8'],
      [1, 'mirror_melinda@11,8 pink_ball@5,8 pink_ball@8,3 player@9,8'],
      [2, 'mirror_melinda@10,8 pink_ball@5,8 pink_ball@8,3 player@9,8'],
      [2, 'mirror_melinda@10,8 pink_ball@6,8 pink_ball@9,3 player@9,8'],
      [1, 'mirror_melinda@10,8 pink_ball@6,8 pink_ball@9,3 player@8,8'],
      [1, 'mirror_melinda@9,8 pink_ball@6,8 pink_ball@9,3 player@8,8'],
      [3, 'mirror_melinda@9,8 pink_ball@10,3 pink_ball@5,8 player@8,8']
    ],
    deathTic: 11
  },
  step: {
    inputs: [8,8,8,8,8,2,0,8,8,8,8,4,4,4,4,4],
    rows: [
      [3, 'pink_ball@2,4 pink_ball@4,2 player@9,7 teeth@7,7'],
      [1, 'pink_ball@2,4 pink_ball@4,2 player@9,7 teeth@8,7'],
      [3, 'pink_ball@3,4 pink_ball@5,2 player@9,7 teeth@8,7'],
      [1, 'pink_ball@3,4 pink_ball@5,2 player@10,7 teeth@8,7'],
      [3, 'pink_ball@4,4 pink_ball@6,2 player@10,7 teeth@8,7'],
      [1, 'pink_ball@4,4 pink_ball@6,2 player@9,7 teeth@8,7'],
      [3, 'pink_ball@5,4 pink_ball@7,2 player@9,7 teeth@8,7']
    ],
    deathTic: 15
  },
  monster: {
    inputs: [0,0,16,16,16,16,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,0,2,0,0,2,2,2,2,2,2,2,2,0],
    rows: [
      [2, 'player@9,6 teeth@7,4'],
      [1, 'player@9,5 teeth@7,4'],
      [3, 'player@9,5 teeth@8,4'],
      [4, 'player@9,6 teeth@8,4'],
      [1, 'player@9,7 teeth@8,4'],
      [3, 'player@9,7 teeth@8,5'],
      [4, 'player@9,8 teeth@8,5'],
      [1, 'player@9,9 teeth@8,5'],
      [1, 'player@9,9 teeth@8,6'],
      [4, 'player@9,8 teeth@8,6'],
      [2, 'player@9,9 teeth@8,6'],
      [1, 'player@9,8 teeth@8,6'],
      [3, 'player@9,8 teeth@8,7'],
      [2, 'player@9,9 teeth@8,7'],
      [3, 'player@9,8 teeth@8,7'],
      [5, 'player@9,8 teeth@9,7'],
      [2, 'player@9,9 teeth@9,7'],
      [4, 'player@9,8 teeth@9,7'],
      [2, 'player@9,9 teeth@9,8']
    ],
    deathTic: 48
  },
  list: {
    inputs: [0,16,16,0,0,0,0,0,2],
    rows: [
      [1, 'glider@10,4 pink_ball@10,5 player@10,7'],
      [3, 'glider@10,4 pink_ball@10,5 player@10,6'],
      [4, 'glider@10,5 pink_ball@11,5 player@10,6']
    ],
    deathTic: 8
  },
  frame0: {
    inputs: [0,0,4,4,0,0,8,8,8,8,8,8,0],
    rows: [
      [2, 'glider@2,6 player@6,6'],
      [2, 'glider@3,6 player@5,6'],
      [4, 'glider@4,6 player@5,6'],
      [4, 'glider@4,5 player@6,6'],
      [1, 'glider@4,4 player@6,6']
    ],
    deathTic: null
  },
  frame2: {
    inputs: [0,0,4,4,8,8,8,8,8,8,8,8,8,0],
    rows: [
      [2, 'glider@5,7 player@7,7 tank@3,7'],
      [2, 'glider@5,7 player@6,7 tank@4,7'],
      [1, 'glider@5,8 player@6,7 tank@4,7'],
      [3, 'glider@5,8 player@6,7 tank@5,7'],
      [1, 'glider@5,9 player@6,7 tank@5,7'],
      [3, 'glider@5,9 player@7,7 tank@6,7'],
      [1, 'glider@5,10 player@7,7 tank@6,7']
    ],
    deathTic: 13
  },
  notPB: {
    inputs: [0,0,0,0,4,4,4,4,4,0],
    rows: [
      [4, 'mirror_melinda@7,2 player@6,2'],
      [1, 'mirror_melinda@7,2 player@5,2'],
      [4, 'mirror_melinda@6,2 player@5,2']
    ],
    deathTic: 9
  },
  notPB2: {
    inputs: [4,4,4,4,4,4,4,4,4,4,4,0,0,0,4,0],
    rows: [
      [1, 'mirror_melinda@8,2 player@6,2'],
      [4, 'mirror_melinda@7,2 player@6,2'],
      [1, 'mirror_melinda@7,2 player@5,2'],
      [4, 'mirror_melinda@6,2 player@5,2'],
      [1, 'mirror_melinda@6,2 player@4,2'],
      [4, 'mirror_melinda@5,2 player@4,2']
    ],
    deathTic: 15
  },
  noHook: {
    inputs: [2],
    rows: [],
    deathTic: 0
  },
  markDropped: {
    inputs: [16,16,16,0,0,8,0,0,2,2,2],
    rows: [
      [2, 'player@6,7 tank@6,4'],
      [4, 'player@6,7 tank@6,5'],
      [4, 'player@6,7 tank@6,6']
    ],
    deathTic: 10
  },
  markDropped2: {
    inputs: [0,0,4,0,8,8,8,8,8,8,8,8,8],
    rows: [
      [2, 'player@6,4 tank@2,4'],
      [2, 'player@5,4 tank@3,4'],
      [4, 'player@5,4 tank@4,4'],
      [4, 'player@6,4 tank@5,4']
    ],
    deathTic: 12
  },
  walk_in: {
    inputs: [4, 0, 0, 0, 0, 0, 0, 8],
    rows: [
      [1, 'mirror_chip@10,8 player@8,8'],
      [6, 'mirror_chip@9,8 player@8,8']
    ],
    deathTic: 7
  }
};

/** The end row of lane step on the paces that do not run the rule, as the parent commit played it. */
const PARENT_STEP_END_ROW = 'pink_ball@5,4 pink_ball@7,2 player@10,7 teeth@9,7';
const PARENT_STEP_END: Record<string, string> = { cc: PARENT_STEP_END_ROW, native: PARENT_STEP_END_ROW, cc3d: PARENT_STEP_END_ROW };

/** The condition of the rule each scene stands for: the test fails when that condition is taken out. */
const SCENE_TITLES: ReadonlyArray<readonly [string, string]> = [
  ['decision', 'marks the actor behind the hook holder at his decision, so a mirror blocked by it goes on pulled'],
  ['step', 'marks the monster behind him at the step he takes, so it does not kill him on the cell he leaves'],
  ['mirror', 'blocks a mirror that is pulled, as it blocks a monster'],
  ['monster', 'blocks a monster that is pulled instead of letting it step onto the player'],
  ['clear', 'clears the mark when the actor ends a step, so it kills the player afterwards'],
  ['notPB2', 'a mirror pulled once clears the mark with its own next step, so the second contact kills the player'],
  ['list', 'leaves a follower listed before the player to clear the mark at its own decision when its step ended in frame 1'],
  ['frame0', 'does not let a follower whose step ended in frame 0 clear the mark of the same tic'],
  ['frame2', 'does not let a follower whose step ended in frame 2 of the tic before clear the mark'],
  ['markDropped', 'drops the frame 0 mark at the next step of the follower, so a stale one does not spare the hook holder (force floor)'],
  ['markDropped2', 'drops the frame 0 mark at the next step of the follower, so a stale one does not spare the hook holder (west run)'],
  ['noHook', 'marks nothing when the player holds no hook, so the tank kills him']
];

/** Controls: the parent commit passes them too, they guard the rule against being derived from the hook alone and from reaching the player's own step. */
const CONTROL_TITLES: ReadonlyArray<readonly [string, string]> = [
  ['notPB', 'control: the player is still killed by a monster that the hook held but did not pull'],
  ['walk_in', 'control: a player who walks into a pulled monster still dies']
];

describe('an actor pulled by the hook cannot kill the player (rules 87, Lexy lanes l110_*)', () => {
  /** Plays a scene and checks the Lexy rows and the tic of the death. */
  async function checkScene(name: string): Promise<void> {
    const scene = SCENES[name];
    const alive: boolean[] = [];
    const seen = play(await load(name), scene.inputs, (engine) => {
      alive.push(world(engine).player.alive);
      return lexyRow(engine);
    });
    const expected = runs(scene.rows);
    expect(seen.slice(0, expected.length)).toEqual(expected);
    if (scene.deathTic === null) {
      expect(alive.every(Boolean)).toBe(true);
      expect(seen.length).toBe(expected.length);
    } else {
      expect(alive.slice(0, scene.deathTic).every(Boolean)).toBe(true);
      expect(alive[scene.deathTic]).toBe(false);
    }
  }

  it.each(SCENE_TITLES)('%s: %s', async (name) => checkScene(name));

  it.each(CONTROL_TITLES)('%s: %s', async (name) => checkScene(name));

  /** Plays a lane until the first tic after which an entity holds the flag, and returns the engine and that entity. */
  async function untilFlag(lane: string, flag: 'cc2Pulled' | 'cc2StepEndsInFrame0'): Promise<{ engine: GameEngine; entity: RuntimeEntity }> {
    const engine = await load(lane);
    let found: RuntimeEntity | undefined;
    const inputs = SCENES[lane].inputs;
    for (let tic = 0; tic < inputs.length && found === undefined; tic++) {
      play(engine, [inputs[tic]], () => undefined);
      found = engine.getEntities().find((e) => e[flag] === true);
    }
    if (found === undefined) throw new Error(lane + ': no actor was flagged ' + flag);
    return { engine, entity: found };
  }

  it.each<[string, 'cc2Pulled' | 'cc2StepEndsInFrame0', string]>([
    ['decision', 'cc2Pulled', 'A'],
    ['frame0', 'cc2StepEndsInFrame0', 'C']
  ])('tells the %s mark (%s) in the hidden state key and drops it from the key when it is gone', async (lane, flag, part) => {
    const { engine, entity } = await untilFlag(lane, flag);
    const marked = cc2HiddenStateKey(world(engine));
    expect(marked).toContain(part + String(entity.uid));
    delete entity[flag];
    expect(cc2HiddenStateKey(world(engine))).not.toBe(marked);
  });

  it.each<[string, 'cc2Pulled' | 'cc2StepEndsInFrame0']>([
    ['decision', 'cc2Pulled'],
    ['frame0', 'cc2StepEndsInFrame0']
  ])('keeps the %s mark (%s) and the state key through an undo snapshot', async (lane, flag) => {
    const { engine, entity } = await untilFlag(lane, flag);
    const key = cc2HiddenStateKey(world(engine));
    const snapshot = engine.captureState();
    delete entity[flag];
    engine.restoreState(snapshot);
    expect(engine.getEntities().find((e) => e.uid === entity.uid)?.[flag]).toBe(true);
    expect(cc2HiddenStateKey(world(engine))).toBe(key);
  });

  // The clone machine: played by the replay checker with the held strategy, as the lane was run in Lexy, because it holds the key until the
  // step is accepted. Lexy kills the player at tic 13 (cloner) and 15 (cloner2); the engine kills him one tic later, at the tick 15 and 17
  // the checker reports. The parent never kills him: its release is a frame late, the clone stays behind the hook and the replay goes on.
  it.each<[string, string, number]>([
    ['cloner', 'a bug', 15],
    ['cloner2', 'a tank', 17]
  ])('%s: %s cloned by a template listed before the block that presses its button is released one frame earlier and kills the player at tick %s', async (lane, _clone, tick) => {
    const file = fileURLToPath(new URL(`__fixtures__/cc2-lanes/${PREFIX}${lane}.c2m`, import.meta.url));
    const bytes = new Uint8Array(readFileSync(file));
    const replay = decodeCc2Replay(cc2ReplaySections(decodeC2m(bytes))[0]);
    const result = checkCc2Replay(await load(lane).then((e) => e.getLevel()), replay, 'held', 'epoxy');
    expect(result.won).toBe(false);
    expect(result.divergence?.kind).toBe('death');
    expect(result.divergence?.tick).toBe(tick);
  });

  // Not Lexy: the values the parent commit gave on these paces, which the rule does not touch. Lane step is the one that marks a monster at
  // the step of the player, so a rule that ran on these paces would show in the marks.
  it.each<[Pace, string]>([
    ['cc', 'classic pace'],
    ['native', 'native pace']
  ])('%s pace (%s): no actor is marked and the step lane ends as the parent left it', async (pace) => {
    const { marked, last } = await playPace('step', pace);
    expect(marked).toBe(false);
    expect(last).toBe(PARENT_STEP_END[pace]);
  });

  // A control only: no lane was found whose outcome changes at CC3D pace when the rule is left unguarded, since the monsters of that pace
  // do not pass through the checks of the rule.
  it('cc3d pace (control only): no actor is marked and the step lane ends as the parent left it', async () => {
    const { marked, last } = await playPace('step', 'cc3d');
    expect(marked).toBe(false);
    expect(last).toBe(PARENT_STEP_END.cc3d);
  });

  async function playPace(lane: string, pace: Pace): Promise<{ marked: boolean; last: string }> {
    const engine = await load(lane, pace);
    let marked = false;
    const seen = play(engine, SCENES[lane].inputs, (e) => {
      marked ||= e.getEntities().some((a) => a.cc2Pulled === true || a.cc2StepEndsInFrame0 === true);
      return lexyRow(e);
    });
    return { marked, last: seen[seen.length - 1] };
  }
});

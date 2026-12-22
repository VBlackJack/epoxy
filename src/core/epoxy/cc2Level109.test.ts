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
 * CC2 engine, level 109 (Present Push): the press that takes a trap from closed to open ejects at once the actor sitting in it, whoever
 * pressed (Lexy trap add_press -> attempt_out_of_turn_step, tiletypes.js:1764-1779; game.js:2218-2230). Epoxy did it for a block's press
 * and the player's, not for a monster's. Played on the Lexy lanes of src/core/epoxy/__fixtures__/cc2-lanes (prefix l109_), all built from
 * the same scene: a fireball at (2,2) going east onto the brown button (3,2), a trap at (6,6) facing east, the player out of the way.
 *
 * tick() call k plays the Lexy tic k - 1, so "after N calls" is the end of Lexy tic N - 1. The fireball's press falls in Lexy tic 4 (its
 * step onto the button ends there). The values are the end-of-tic values of the Lexy lane named next to each case (actor oracle), read
 * from the lane run, not from the engine.
 *
 * Left out (a lane confirms the difference, the change is not small): a clone released at the tick end onto the button. Lexy ejects at
 * tic 3 (lane l109_clone_bug), the engine one tic later when the press is queued as a step end, and not at all without it.
 *
 * Known approximations, where the engine differs from Lexy and the test pins the engine:
 *   - a chain (row 10): Lexy ejects the second trap four tics later (tic 8), the engine at once; an ejected block lands at once, Lexy
 *     lands it in frame 0 of T + 8;
 *   - a block ejected onto the player (row 13): Lexy kills without moving the block, the engine moves it first (the level is lost
 *     either way, at the same tic).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadCc2Lane } from '../../test/cc2LaneFixture';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction } from '../types';
import type { EpoxyWorld } from './epoxyWorld';
import { CONVERTED_ID_SUFFIX } from '../cc3d/cc3dConstants';

beforeEach(() => {
  loadTestConfigs();
});

const SEED = 0;
const START: Direction = 'N';
const PREFIX = 'l109_';
const E: Direction = 'E';
type Cell = [number, number];

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

async function load(lane: string, level?: (compiled: CompiledLevel) => CompiledLevel): Promise<GameEngine> {
  const engine = new GameEngine();
  const compiled = await loadCc2Lane(lane, PREFIX);
  engine.loadLevel(level === undefined ? compiled : level(compiled), SEED);
  engine.setReplayForceStart(START);
  return engine;
}

/** Plays the tick() calls `from` + 1 to `calls`; an input of Lexy tic t is given before call t + 1. */
function play(engine: GameEngine, calls: number, inputs: Readonly<Record<number, Direction>> = {}, from = 0): void {
  for (let call = from + 1; call <= calls; call++) {
    const input = inputs[call - 1];
    if (input !== undefined) engine.attemptPlayerMoveHeld([input]);
    engine.tick();
  }
}

/** The cell of the first entity of a type. */
const cellOf = (engine: GameEngine, type: string): Cell => {
  const found = engine.getEntities().find((e) => e.type === type);
  if (found === undefined) throw new Error(`no ${type}`);
  return [found.x, found.y];
};

const playerCell = (engine: GameEngine): Cell => [engine.getPlayer().x, engine.getPlayer().y];

/** The cell of the occupant of the trap at each call of `calls`. */
function track(engine: GameEngine, type: string, calls: readonly number[], inputs: Readonly<Record<number, Direction>> = {}): Cell[] {
  const out: Cell[] = [];
  let at = 0;
  for (const call of calls) {
    play(engine, call, inputs, at);
    at = call;
    out.push(cellOf(engine, type));
  }
  return out;
}

const IN_TRAP: Cell = [6, 6];
const OUT_EAST: Cell = [7, 6];
/** Calls straddling the press: the end of tic 3, tic 4 (the press) and tic 8 (the next step of a monster ejected at tic 4). */
const AROUND_PRESS = [4, 5, 8, 9];

describe('CC2 level 109: a monster that presses a brown button ejects what the trap holds', () => {
  it('pushes a block out its facing at the press (row 1, Lexy lane l109_block)', async () => {
    const engine = await load('block');
    expect(track(engine, 'dirt_block', AROUND_PRESS)).toEqual([IN_TRAP, OUT_EAST, OUT_EAST, OUT_EAST]);
  });

  it('steps a bug out east although north is open: the ejection forces its facing (row 2, Lexy lane l109_bug_n)', async () => {
    const engine = await load('bug_n');
    expect(track(engine, 'bug', AROUND_PRESS)).toEqual([IN_TRAP, OUT_EAST, OUT_EAST, [7, 5]]);
  });

  it('lets a bug whose way east is walled decide as usual in the same tic (row 3, Lexy lane l109_bug_w)', async () => {
    const engine = await load('bug_w');
    // Lexy: the refused attempt costs nothing, the open trap lets the bug turn north at its own turn of tic 4, then west at tic 8.
    expect(track(engine, 'bug', AROUND_PRESS)).toEqual([IN_TRAP, [6, 5], [6, 5], [5, 5]]);
  });

  it('ejects once when two fireballs press two buttons of the same trap in the same tic (row 4, Lexy lane l109_two)', async () => {
    const engine = await load('two');
    // The bug moves once, at tic 4, and takes its next step at tic 8: it is not ejected a second time by the second press.
    expect(track(engine, 'bug', [4, 5, 6, 7, 8, 9])).toEqual([IN_TRAP, OUT_EAST, OUT_EAST, OUT_EAST, OUT_EAST, [7, 5]]);
  });

  it('ejects once when the player and a fireball press two buttons of the same trap in the same tic (row 5, Lexy lane l109_player_t0)', async () => {
    const engine = await load('player_t0');
    expect(track(engine, 'bug', [4, 5, 8, 9], { 0: E })).toEqual([IN_TRAP, OUT_EAST, OUT_EAST, [7, 5]]);
    expect(playerCell(engine)).toEqual([3, 4]);
  });

  it('ejects a block from a trap that was open from the start: only a wire or a latch counts as already open (row 6, Lexy lane l109_open)', async () => {
    // Lexy add_press ejects on the first press (0 to 1) whatever the initial-open mark of the trap says.
    const engine = await load('open');
    expect(world(engine).terrain[6][6]).toBe('trap_open');
    expect(track(engine, 'dirt_block', [4, 5])).toEqual([IN_TRAP, OUT_EAST]);
  });

  it('ejects nothing from a trap a wire holds open (row 7, Lexy lane l109_wire)', async () => {
    // The player stands on a pink button wired to the trap: it is open, the fireball's press is its second (Lexy add_press, presses 1 to 2).
    const engine = await load('wire');
    expect(track(engine, 'dirt_block', [4, 5, 9, 13])).toEqual([IN_TRAP, IN_TRAP, IN_TRAP, IN_TRAP]);
  });

  it('ejects a bug that a force floor carried onto the button (row 9, Lexy lane l109_force)', async () => {
    const engine = await load('force');
    expect(track(engine, 'bug', AROUND_PRESS)).toEqual([IN_TRAP, OUT_EAST, OUT_EAST, [7, 5]]);
  });

  it('ejects a bug when a bomb kills the fireball on the button, and keeps the press for good (row 8, Lexy lane l109_bomb)', async () => {
    const engine = await load('bomb');
    expect(world(engine).terrain[2][3]).toBe('button_brown');
    // The fireball dies at tic 4 and the bug leaves at once. The button stays pressed with nothing on it: the bug walks back into the
    // trap at tic 16 and leaves it again at tic 20.
    expect(track(engine, 'bug', [4, 5, 9, 13, 17, 21])).toEqual([IN_TRAP, OUT_EAST, [7, 5], [6, 5], IN_TRAP, OUT_EAST]);
  });

  it('ejects a block when two fireballs press together: the first press opens the trap, the second must not hold it (Lexy lane l109_two_block)', async () => {
    // Both presses fall in tic 4. Each one sees the other button as held; the presses due in the same pass do not count against it.
    const engine = await load('two_block');
    expect(track(engine, 'dirt_block', [4, 5, 9])).toEqual([IN_TRAP, OUT_EAST, OUT_EAST]);
  });

  it('keeps a monster in its trap when the presser has already left by its turn (Lexy lane l109_held_after)', async () => {
    // The bug faces a wall, so the ejection is refused and it is freed to decide in its own turn. The fireball that pressed acts before it
    // and has stepped off the button by then: the trap is shut again, the bug stays (Lexy: at (4,1) from tic 0 to the end of the lane),
    // but it turns west at tic 4, to the way it chose with the trap open.
    const engine = await load('held_after');
    let at = 0;
    const bugAt = (call: number): Cell => {
      play(engine, call, {}, at);
      at = call;
      return cellOf(engine, 'bug');
    };
    expect([4, 5, 8, 9, 13, 21].map(bugAt)).toEqual([[4, 1], [4, 1], [4, 1], [4, 1], [4, 1], [4, 1]]);
    expect(engine.getEntities().find((e) => e.type === 'bug')?.dir).toBe('W');
  });

  it('ejects a monster held again in the way it turned to: the next press steps it west (Lexy lane l109_held_next)', async () => {
    // Same scene with a second brown button on the fireball's way round: its press at tic 32 ejects the bug in its new facing, west to
    // (3,1), not north into the wall.
    const engine = await load('held_next');
    play(engine, 5);
    expect(engine.getEntities().find((e) => e.type === 'bug')?.dir).toBe('W');
    play(engine, 32, {}, 5);
    expect(cellOf(engine, 'bug')).toEqual([4, 1]);
    play(engine, 33, {}, 32);
    expect(cellOf(engine, 'bug')).toEqual([3, 1]);
  });

  it('lets a bug ejected onto a bomb die when its longer step ends, as Lexy (Lexy lane l109_bomb_land)', async () => {
    // The ejected monster waits one tick more (its first step out of the trap): the bomb takes it at tic 8, not tic 7.
    const engine = await load('bomb_land');
    play(engine, 5);
    expect(cellOf(engine, 'bug')).toEqual(OUT_EAST);
    play(engine, 8, {}, 5);
    expect(engine.getEntities().some((e) => e.type === 'bug')).toBe(true);
    play(engine, 9, {}, 8);
    expect(engine.getEntities().some((e) => e.type === 'bug')).toBe(false);
  });

  it('does the same for a block press: the bug dies at tic 7 (Lexy lane l109_bomb_land_block)', async () => {
    const engine = await load('bomb_land_block');
    play(engine, 5, { 0: E });
    expect(cellOf(engine, 'bug')).toEqual(OUT_EAST);
    play(engine, 7, { 0: E }, 5);
    expect(engine.getEntities().some((e) => e.type === 'bug')).toBe(true);
    play(engine, 8, { 0: E }, 7);
    expect(engine.getEntities().some((e) => e.type === 'bug')).toBe(false);
  });

  it('ejects the second trap of a chain at once; Lexy waits four tics (row 10, Lexy lane l109_chain)', async () => {
    const engine = await load('chain');
    expect(track(engine, 'dirt_block', [4, 5, 9])).toEqual([IN_TRAP, OUT_EAST, OUT_EAST]);
    const replay = await load('chain');
    // Lexy: the bug of the second trap (6,8) leaves at tic 8 (call 9) and steps on north at tic 12. The engine ejects it with the block,
    // at call 5, four tics ahead: it is one step further at call 9.
    expect(track(replay, 'bug', [4, 5, 9])).toEqual([[6, 8], [7, 8], [7, 7]]);
  });

  it('frees a player who stood at rest in the trap and keeps the one still arriving there (row 11, Lexy lanes l109_rest_t0, l109_rest_t1)', async () => {
    const rested = await load('rest_t0');
    play(rested, 4, { 0: E });
    expect(playerCell(rested)).toEqual(IN_TRAP);
    play(rested, 5, { 0: E }, 4);
    expect(playerCell(rested)).toEqual(OUT_EAST);
    // Arrived at tic 1: his step is still running at the press of tic 4, Lexy refuses the ejection and the trap shuts again when the
    // fireball leaves the button.
    const arriving = await load('rest_t1');
    play(arriving, 13, { 1: E });
    expect(playerCell(arriving)).toEqual(IN_TRAP);
  });

  it('ejects a mirror out its facing as Lexy does (row 12, Lexy lane l109_mirror)', async () => {
    const engine = await load('mirror');
    expect(track(engine, 'mirror_chip', [4, 5, 9])).toEqual([IN_TRAP, OUT_EAST, OUT_EAST]);
  });

  it('loses the level when the ejected block lands on the player: dead at the press, as Lexy (row 13, Lexy lane l109_squish)', async () => {
    const engine = await load('squish');
    play(engine, 4);
    expect(engine.getPlayer().alive).toBe(true);
    play(engine, 5, {}, 4);
    expect(engine.getPlayer().alive).toBe(false);
  });
});

describe('CC2 level 109: the engine state across a press', () => {
  const stateKey = (engine: GameEngine): string => `${JSON.stringify(engine.captureState())}|${engine.getRuntimeKeyExtra()}`;

  it.each([3, 4, 5, 6])('restores a snapshot of the bug lane taken after call %i to the straight run (row 14)', async (snapAt) => {
    const straight = await load('bug_n');
    play(straight, 10);
    const engine = await load('bug_n');
    play(engine, snapAt);
    const keyAtSnapshot = stateKey(engine);
    const snap = engine.captureState();
    play(engine, 10, {}, snapAt);
    engine.restoreState(snap);
    expect(stateKey(engine)).toBe(keyAtSnapshot);
    play(engine, 10, {}, snapAt);
    expect(cellOf(engine, 'bug')).toEqual(cellOf(straight, 'bug'));
    expect(stateKey(engine)).toBe(stateKey(straight));
  });
});

describe('CC2 level 109: a level that is not a CC2-engine level keeps its own rules', () => {
  const FLAVORS: ReadonlyArray<readonly [string, (level: CompiledLevel) => CompiledLevel, boolean, boolean]> = [
    ['CC1 rules (.DAT-like)', (level) => ({ ...level, cc2: undefined }), true, false],
    ['a native level', (level) => ({ ...level, cc2: undefined, rulesFlavor: undefined }), false, false],
    ['a converted CC3D level (CC3D pace)', (level) => ({ ...level, cc2: undefined, rulesFlavor: undefined, id: `lane${CONVERTED_ID_SUFFIX}` }), false, true]
  ];

  it('control: the CC2-engine level ejects the bug at the press (row 15, Lexy lane l109_bug_n)', async () => {
    const engine = await load('bug_n');
    expect(track(engine, 'bug', [5])).toEqual([OUT_EAST]);
  });

  it.each(FLAVORS)('%s: a monster press ejects nothing (row 15)', async (_name, convert, ccRules, cc3dPace) => {
    const engine = await load('block', convert);
    expect(world(engine).ccRules).toBe(ccRules);
    expect(world(engine).cc3dPace).toBe(cc3dPace);
    // Play is begun: on a converted CC3D level nothing acts before the first step.
    if (cc3dPace) engine.beginPlayForTests();
    expect(track(engine, 'dirt_block', [5, 40])).toEqual([IN_TRAP, IN_TRAP]);
  });
});

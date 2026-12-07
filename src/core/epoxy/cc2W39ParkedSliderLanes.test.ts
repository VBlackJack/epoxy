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
 * CC2 wave 39 reference measurements: a parked player A (the swap key passed control to B at tic 2) that slides on a force floor.
 * KILL CELL (where the killing glider ends up in park_order_mfirst) is closed: the glider kills A from its decision and stays out of its cell. ORDER is closed for the frame-2 phase:
 *
 * - ORDER (closed for the frame-2 phase): in the reference (Lexy) a non-controlled player is an ordinary actor, and the decision phase walks
 *   the actor list from its end (game.js do_decision_phase), so the actor listed last moves first. A monster that reaches the cell ahead
 *   of A in the same tic (tic 8) beats A when it is listed after A (park_order_mlast: glider in the row below) and loses to A when it is
 *   listed before A (park_order_mfirst: glider in the row above). A parked slider that started from an input step (frame 2) now takes
 *   its turn at its list slot among the monsters (cc2ParkFrame). A parked slider resuming after a refused step keeps today's early
 *   timing (before the monsters), unmeasured. The parked turn now runs inside the open pass (after the before-pass wire phase and the trap
 *   marking of that tick), as the actor-order player's does; unmeasured beyond these lanes.
 * - PFF (gap closed): tickParkedPlayers re-carries a parked player standing on a fixed force floor, as the reference does (its on_stand
 *   re-schedules a slide every tic, tiletypes.js 103-108), so A is carried on in the tic the wall opens (tic 16). The retry on a random
 *   or cycling force floor is still a known gap (unmeasured).
 *
 * Played on the lanes of src/core/epoxy/__fixtures__/cc2-lanes (prefix w39_, built by the local script w39-lane.mjs). tick() call k plays
 * the Lexy tic k - 1: a lane is played like the Lexy harness plays it (keys held per tic, a fresh swap at cooldown 0 only), so harness tick
 * t is the Lexy tic t. The expected values are the end-of-tic values the Lexy run printed for the lane, not values read from the engine.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadCc2Lane } from '../../test/cc2LaneFixture';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { decodeC2m } from '../../formats/C2mCodec';
import { cc2ReplaySections } from '../../formats/cc2Model';
import { CC2_FRAMES_PER_TICK, CC2_REPLAY_ACTION_BITS, CC2_REPLAY_KEY_BITS, decodeCc2Replay } from '../../formats/cc2Replay';
import { GameEngine } from '../GameEngine';
import type { EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const LANE_PREFIX = 'w39_';
const LANE_DIR = new URL('./__fixtures__/cc2-lanes/', import.meta.url);
const DIRECTIONS = ['N', 'E', 'S', 'W'] as const;
/** The character of the parked slider (A), the glider of the order lanes and the tic the swap key is pressed at. */
const SLIDER_CHARACTER = 'chip';
const GLIDER = 'glider';
const SWAP_TIC = 2;
/** The Lexy tic the order lanes end at: the contested cell (6,4) is entered at this tic and the level fails (the glider killed A). */
const CONTEST_TIC = 8;
/** The carry lane: A halts at (4,3) before the wall (5,3) and is carried onto it at the tic the wall opens (B on the button). */
const CARRY_HALT_X = 4;
const CARRY_OPEN_TIC = 16;
const CARRY_LAST_TIC = 24;

type Cell = readonly [number, number];
type Snapshot = { a: Cell; glider: Cell | undefined; swapped: boolean; failed: boolean };

const worldOf = (e: GameEngine): EpoxyWorld => (e as unknown as { w: EpoxyWorld }).w;

/** The cell of the parked slider, whichever slot (controlled or parked) holds it. */
function sliderCell(w: EpoxyWorld): Cell {
  const p = [w.player, ...w.parked].find((q) => (q.character ?? 'chip') === SLIDER_CHARACTER);
  if (p === undefined) throw new Error('slider not found');
  return [p.x, p.y];
}

/** Plays a lane like the Lexy harness (held keys per tic, a fresh swap at cooldown 0) and returns the snapshot after every tick. */
async function playLane(lane: string, ticks: number): Promise<Snapshot[]> {
  const level = await loadCc2Lane(lane, LANE_PREFIX);
  const bytes = new Uint8Array(readFileSync(fileURLToPath(new URL(`${LANE_PREFIX}${lane}.c2m`, LANE_DIR))));
  const replay = decodeCc2Replay(cc2ReplaySections(decodeC2m(bytes))[0]);
  const e = new GameEngine();
  e.loadLevel(level, replay.blobSeed);
  const w = worldOf(e);
  let at = 0;
  let held = 0;
  let released = CC2_REPLAY_ACTION_BITS.switchPlayer;
  const out: Snapshot[] = [];
  for (let t = 0; t < ticks; t++) {
    while (at < replay.inputs.length && replay.inputs[at].frame < (t + 1) * CC2_FRAMES_PER_TICK) held = replay.inputs[at++].keys;
    released |= ~held & CC2_REPLAY_ACTION_BITS.switchPlayer;
    let swapped = false;
    if (held & released & CC2_REPLAY_ACTION_BITS.switchPlayer && e.getPlayer().moveCooldown === 0) {
      released &= ~CC2_REPLAY_ACTION_BITS.switchPlayer;
      swapped = e.swapPlayer();
    }
    const dirs = DIRECTIONS.filter((d) => (held & CC2_REPLAY_KEY_BITS[d]) !== 0);
    if (!swapped && dirs.length > 0) e.attemptPlayerMoveHeld(dirs);
    e.tick();
    const g = e.getEntities().find((m) => m.type === GLIDER);
    const failed = [w.player, ...w.parked].some((q) => !q.alive);
    out.push({ a: sliderCell(w), glider: g === undefined ? undefined : [g.x, g.y], swapped, failed });
  }
  return out;
}

describe('CC2 wave 39: a parked slider and a monster reach the same cell (ORDER)', () => {
  /* Lexy end-of-tic cells of A (chip), tics 0-8: (2,4) (2,4) (3,4) (3,4) (4,4) (4,4) (5,4) (5,4) then (6,4) here, (5,4) in mlast. */
  const A_PATH_BEFORE_CONTEST: Cell[] = [[2, 4], [2, 4], [3, 4], [3, 4], [4, 4], [4, 4], [5, 4], [5, 4]];

  it('a glider listed before A (row above) loses the contested cell: A is at (6,4) at tic 8 and the level fails there (park_order_mfirst)', async () => {
    const snaps = await playLane('park_order_mfirst', CONTEST_TIC + 1);
    expect(snaps.slice(0, CONTEST_TIC).map((s) => s.a)).toEqual(A_PATH_BEFORE_CONTEST);
    expect(snaps.slice(0, CONTEST_TIC).some((s) => s.failed)).toBe(false);
    expect(snaps[SWAP_TIC].swapped).toBe(true);
    expect(snaps[CONTEST_TIC].a).toEqual([6, 4]);
    expect(snaps[CONTEST_TIC].failed).toBe(true);
  });

  // KILL-CELL (gap closed): the glider that kills A stays at (6,3), blocked, as the reference does; it never enters A's cell (6,4).
  it('the glider that kills A stays at (6,3) at tic 8 (park_order_mfirst)', async () => {
    const snaps = await playLane('park_order_mfirst', CONTEST_TIC + 1);
    expect(snaps[CONTEST_TIC].glider).toEqual([6, 3]);
  });

  it('a glider listed after A (row below) wins the contested cell: it is at (6,4) at tic 8 and A stays at (5,4) (park_order_mlast)', async () => {
    const snaps = await playLane('park_order_mlast', CONTEST_TIC + 1);
    expect(snaps.slice(0, CONTEST_TIC).map((s) => s.a)).toEqual(A_PATH_BEFORE_CONTEST);
    expect(snaps[SWAP_TIC].swapped).toBe(true);
    expect(snaps[CONTEST_TIC].a).toEqual([5, 4]);
    expect(snaps[CONTEST_TIC].glider).toEqual([6, 4]);
    expect(snaps[CONTEST_TIC].failed).toBe(true);
  });
});

describe('CC2 wave 39: a parked slider is carried on once the cell ahead clears (PFF)', () => {
  it('A halts at (4,3) in front of the closed wall and stays there when B never presses the button (park_carry_nopress)', async () => {
    const snaps = await playLane('park_carry_nopress', CARRY_LAST_TIC + 1);
    expect(snaps[SWAP_TIC].swapped).toBe(true);
    expect(snaps.slice(4).every((s) => s.a[0] === CARRY_HALT_X && s.a[1] === 3)).toBe(true);
  });

  it('A is carried onto (5,3) at tic 16, the tic B opens the wall with the green button, and was at (4,3) at tic 15 (park_carry)', async () => {
    const snaps = await playLane('park_carry', CARRY_LAST_TIC + 1);
    expect(snaps[SWAP_TIC].swapped).toBe(true);
    expect(snaps.slice(4, CARRY_OPEN_TIC).every((s) => s.a[0] === CARRY_HALT_X && s.a[1] === 3)).toBe(true);
    expect(snaps[CARRY_OPEN_TIC].a).toEqual([CARRY_HALT_X + 1, 3]);
    expect(snaps[CARRY_LAST_TIC].a).toEqual([CARRY_HALT_X + 1, 3]);
  });
});

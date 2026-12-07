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
 * CC2 wave 40 reference measurements: frame order beats list order for a parked slider that steps in frame 1.
 *
 * Map: B (player2, Melinda) at (1,1) is the controlled player from load; A (chip) at (1,4) is parked from load on a force floor running
 * east over (1..3,4), with a plain floor at (4,4). A slides east with its steps in frame 1 of each step tic (tics 0, 2, 4). A glider
 * walks toward (4,4): in w40_frame_order_mlast from (4,6) facing north (listed after A, so the reference reverse list walk runs it
 * first), in w40_frame_order_mfirst from (4,2) facing south (listed before A).
 *
 * - Frame order: at tic 4, frame 1, A steps (3,4) -> (4,4); the glider acts in frame 2, so A takes the cell first whatever the list order
 *   of the two. Moving parked players into the frame-2 monster pass by list order alone would break the mlast lane (mfirst is the
 *   control; the w39 order lanes are the frame-2 case, where list order does decide).
 * - KILL CELL (gap closed): in the reference the glider kills A at (4,4) from its decision and turns away (to (3,5) in mlast,
 *   to (5,3) in mfirst); it never enters A's cell. Epoxy's glider now does the same (the probe of a step into a player's cell kills him).
 *
 * Played on the lanes of src/core/epoxy/__fixtures__/cc2-lanes (prefix w40_, built by the local script w40-lane.mjs), with no input and
 * seed 0. tick() call k plays the Lexy tic k - 1, so the snapshot after call k holds the Lexy end of tic k - 1. The expected values are the
 * Lexy end-of-tic values, not values read from the engine.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadCc2Lane } from '../../test/cc2LaneFixture';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const LANE_PREFIX = 'w40_';
const SLIDER_CHARACTER = 'chip';
const GLIDER = 'glider';
/** Number of engine tick() calls played: calls 1..5 are the Lexy tics 0..4 (the level fails at tic 4). */
const CALLS = 5;
/** Calls 1..4 precede the kill at tic 4. */
const PRE_KILL_CALLS = CALLS - 1;

type Cell = readonly [number, number];
type Snapshot = { a: Cell; glider: Cell | undefined; aParked: boolean; anyDead: boolean; aDead: boolean };

const worldOf = (e: GameEngine): EpoxyWorld => (e as unknown as { w: EpoxyWorld }).w;

/** Plays a lane with no input at all and returns the snapshot after every tick() call. */
async function playLane(lane: string): Promise<Snapshot[]> {
  const level = await loadCc2Lane(lane, LANE_PREFIX);
  const e = new GameEngine();
  e.loadLevel(level, 0);
  const w = worldOf(e);
  const out: Snapshot[] = [];
  for (let k = 0; k < CALLS; k++) {
    e.tick();
    const all = [w.player, ...w.parked];
    const a = all.find((q) => (q.character ?? 'chip') === SLIDER_CHARACTER);
    if (a === undefined) throw new Error('slider not found');
    const g = e.getEntities().find((m) => m.type === GLIDER);
    out.push({
      a: [a.x, a.y],
      glider: g === undefined ? undefined : [g.x, g.y],
      aParked: a !== w.player,
      anyDead: all.some((q) => !q.alive),
      aDead: !a.alive,
    });
  }
  return out;
}

/** Lexy end-of-tic cells, tics 0..4, per lane. */
const LANES = [
  {
    lane: 'frame_order_mlast',
    a: [[2, 4], [2, 4], [3, 4], [3, 4], [4, 4]] as Cell[],
    glider: [[4, 5], [4, 5], [4, 5], [4, 5], [3, 5]] as Cell[],
  },
  {
    lane: 'frame_order_mfirst',
    a: [[2, 4], [2, 4], [3, 4], [3, 4], [4, 4]] as Cell[],
    glider: [[4, 3], [4, 3], [4, 3], [4, 3], [5, 3]] as Cell[],
  },
];

describe('CC2 wave 40: a parked slider stepping in frame 1 takes the cell before a frame-2 glider', () => {
  for (const { lane, a, glider } of LANES) {
    it(`the frame-1 parked slider takes (4,4) before the frame-2 glider whatever their list order (${lane})`, async () => {
      const snaps = await playLane(lane);
      expect(snaps.map((s) => s.a)).toEqual(a);
      expect(snaps.slice(0, PRE_KILL_CALLS).every((s) => s.aParked)).toBe(true);
      expect(snaps.slice(0, PRE_KILL_CALLS).some((s) => s.anyDead)).toBe(false);
      expect(snaps[CALLS - 1].aDead).toBe(true);
    });

    it(`the glider holds its Lexy cells through tic 3 (${lane})`, async () => {
      const snaps = await playLane(lane);
      expect(snaps.slice(0, PRE_KILL_CALLS).map((s) => s.glider)).toEqual(glider.slice(0, PRE_KILL_CALLS));
    });

    // KILL CELL (gap closed): the glider kills A from its decision and turns away, as the reference does; it never enters A's cell (4,4).
    it(`the glider that kills A turns away at tic 4 instead of entering its cell (${lane})`, async () => {
      const snaps = await playLane(lane);
      expect(snaps[CALLS - 1].glider).toEqual(glider[CALLS - 1]);
    });
  }
});

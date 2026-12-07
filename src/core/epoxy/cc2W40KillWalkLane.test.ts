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
 * CC2 wave 40 reference measurement: a player who walks into a monster dies where he stands (Lexy game.js _check_for_player_death).
 *
 * Map: the controlled player walks east from (1,4) with RIGHT held from tic 0; a still blue tank sits at (3,4) facing north against a
 * wall. He steps at tic 0 to (2,4); at tic 4 his step into the tank is refused and he dies at (2,4), the tank unharmed at (3,4).
 *
 * Played on the lane w40_kill_walk (src/core/epoxy/__fixtures__/cc2-lanes, built by the local script w40-killwalk.mjs): keys held per tic
 * from the c2m replay. tick() call k plays the Lexy tic k - 1.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadCc2Lane } from '../../test/cc2LaneFixture';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { decodeC2m } from '../../formats/C2mCodec';
import { cc2ReplaySections } from '../../formats/cc2Model';
import { CC2_FRAMES_PER_TICK, CC2_REPLAY_KEY_BITS, decodeCc2Replay } from '../../formats/cc2Replay';
import { GameEngine } from '../GameEngine';

beforeEach(() => {
  loadTestConfigs();
});

const LANE_PREFIX = 'w40_';
const LANE = 'kill_walk';
const LANE_DIR = new URL('./__fixtures__/cc2-lanes/', import.meta.url);
const DIRECTIONS = ['N', 'E', 'S', 'W'] as const;
const TANK = 'tank';
/** Calls 1..4 precede the kill; call 5 plays the Lexy tic 4 where the step into the tank kills him. */
const CALLS = 5;
const PRE_KILL_CALLS = CALLS - 1;
const WALKER_CELL = [2, 4] as const;
const TANK_CELL = [3, 4] as const;

type Snapshot = { player: readonly [number, number]; alive: boolean; tank: readonly [number, number] | undefined };

/** Plays the lane with the keys held per tic from its replay and returns the snapshot after every tick() call. */
async function playLane(): Promise<Snapshot[]> {
  const level = await loadCc2Lane(LANE, LANE_PREFIX);
  const bytes = new Uint8Array(readFileSync(fileURLToPath(new URL(`${LANE_PREFIX}${LANE}.c2m`, LANE_DIR))));
  const replay = decodeCc2Replay(cc2ReplaySections(decodeC2m(bytes))[0]);
  const e = new GameEngine();
  e.loadLevel(level, replay.blobSeed);
  let at = 0;
  let held = 0;
  const out: Snapshot[] = [];
  for (let t = 0; t < CALLS; t++) {
    while (at < replay.inputs.length && replay.inputs[at].frame < (t + 1) * CC2_FRAMES_PER_TICK) held = replay.inputs[at++].keys;
    const dirs = DIRECTIONS.filter((d) => (held & CC2_REPLAY_KEY_BITS[d]) !== 0);
    if (dirs.length > 0) e.attemptPlayerMoveHeld(dirs);
    e.tick();
    const p = e.getPlayer();
    const tank = e.getEntities().find((m) => m.type === TANK);
    out.push({ player: [p.x, p.y], alive: p.alive, tank: tank === undefined ? undefined : [tank.x, tank.y] });
  }
  return out;
}

describe('CC2 wave 40: a player who steps into a monster dies where he stands (kill_walk)', () => {
  it('he is alive at (2,4) through call 4, then dies at (2,4) at call 5 with the tank at (3,4)', async () => {
    const snaps = await playLane();
    for (const s of snaps.slice(0, PRE_KILL_CALLS)) {
      expect(s.alive).toBe(true);
      expect(s.player).toEqual(WALKER_CELL);
    }
    const last = snaps[CALLS - 1];
    expect(last.alive).toBe(false);
    expect(last.player).toEqual(WALKER_CELL);
    expect(last.tank).toEqual(TANK_CELL);
  });
});

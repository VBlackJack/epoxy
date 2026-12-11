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
 * CC2 engine (CC2LP1 023): with several players a green button pressed early in a tic toggles its walls before the next move the
 * player is holding is judged. Played on the Lexy lanes of src/core/epoxy/__fixtures__/cc2-lanes (prefix l023_): a 9x7 room with the
 * controlled player at 2,2 facing east, a parked player at 7,5, a glider at 4,4 that presses the green button at 5,4, and a toggle
 * wall (or floor) at 3,2. Every expected position is read from a Lexy run of the same lane (steam-strict, the same inputs); the
 * position after tic k is the k-th value (0-based tics, the keys of tic k are down before it).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadCc2Lane } from '../../test/cc2LaneFixture';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';

beforeEach(() => {
  loadTestConfigs();
});

const PREFIX = 'l023_';
const SEED = 0;
const TICS = 12;

type Key = 'E' | 'S';

async function load(lane: string): Promise<GameEngine> {
  const engine = new GameEngine();
  engine.loadLevel(await loadCc2Lane(lane, PREFIX), SEED);
  return engine;
}

/** Plays tics `from` to `to` (exclusive) with `keys` held from tic `heldFrom`, and gives the player cell after each tic as "x,y". */
function play(engine: GameEngine, from: number, to: number, heldFrom: number, keys: Key[]): string[] {
  const out: string[] = [];
  for (let tic = from; tic < to; tic++) {
    if (tic >= heldFrom) engine.attemptPlayerMoveHeld(keys);
    engine.tick();
    const p = engine.getPlayer();
    out.push(`${p.x},${p.y}`);
  }
  return out;
}

const cells = (...runs: Array<[string, number]>): string[] => runs.flatMap(([cell, count]) => Array.from({ length: count }, () => cell));
const WALL_OPENS_AT_TIC_4 = cells(['2,2', 4], ['3,2', 4], ['4,2', 4]);

describe('with several players a green button acts before the next held move', () => {
  it.each([
    ['a_wall_e0', 0],
    ['a_wall_e2', 2],
    ['a_wall_e3', 3],
    ['a_wall_e4', 4]
  ])('a toggle wall opened by the button lets the held east key through at tic 4 (Lexy lane l023_%s)', async (lane, heldFrom) => {
    expect(play(await load(lane), 0, TICS, heldFrom, ['E'])).toEqual(WALL_OPENS_AT_TIC_4);
  });

  it.each([3, 4])('east and south held from tic %i: the wall opened at tic 4 is entered at once (Lexy lane l023_c_wall_es)', async (heldFrom) => {
    expect(play(await load(`c_wall_es${heldFrom}`), 0, TICS, heldFrom, ['E', 'S'])).toEqual(WALL_OPENS_AT_TIC_4);
  });

  it('a toggle floor closed by the button stops the held east key from tic 4 (Lexy lane l023_b_floor_e4)', async () => {
    expect(play(await load('b_floor_e4'), 0, TICS, 4, ['E'])).toEqual(cells(['2,2', TICS]));
  });

  it('control: a toggle floor still open when the key goes down is walked as before (Lexy lane l023_d_ctrl_floor_e3)', async () => {
    expect(play(await load('d_ctrl_floor_e3'), 0, TICS, 3, ['E'])).toEqual(cells(['2,2', 3], ['3,2', 4], ['4,2', 4], ['5,2', 1]));
  });

  it('one player: the walk is the same as before the rule (Lexy lane l023_e_single_e3)', async () => {
    expect(play(await load('e_single_e3'), 0, TICS, 3, ['E'])).toEqual(WALL_OPENS_AT_TIC_4);
  });

  it('guards the pad condition (rules 88 passes it too): a green-pad jump due with the toggle goes first, the monster leaves the exit pad by the way Lexy gives (Lexy lane l023_f_pad_jump)', async () => {
    // The glider on the pad at 3,4 jumps to the pad at 6,2 in the frame the glider on the button opens the wall at 6,1: Lexy jumps, then
    // toggles, so the exit that is open at the jump is 6,3 (south), not 6,1.
    const engine = await load('f_pad_jump');
    const monsters: string[] = [];
    for (let tic = 0; tic < 9; tic++) {
      if (tic >= 3 && tic < 7) engine.attemptPlayerMoveHeld(['W']);
      engine.tick();
      monsters.push(
        engine
          .getEntities()
          .filter((e) => e.kind === 'monster')
          .map((e) => `${e.x},${e.y}`)
          .sort()
          .join(' ')
      );
    }
    expect(monsters).toEqual([...Array(4).fill('3,4 5,4'), ...Array(4).fill('6,3 6,4'), '7,3 7,4']);
  });

  it('a player who arrives on a green chip as the toggle falls due keeps it and lives (Lexy lane l023_g_chip_e0)', async () => {
    const engine = await load('g_chip_e0');
    const states: string[] = [];
    for (let tic = 0; tic < 10; tic++) {
      if (tic === 0) engine.attemptPlayerMoveHeld(['E']);
      engine.tick();
      const p = engine.getPlayer();
      states.push(p.alive ? `${p.x},${p.y}` : 'dead');
    }
    expect(states).toEqual(cells(['3,2', 10]));
  });

  it('a player who arrives on a green bomb as the toggle falls due is killed in tic 4 (Lexy lane l023_g_bomb_e0)', async () => {
    const engine = await load('g_bomb_e0');
    const states: string[] = [];
    for (let tic = 0; tic < 5; tic++) {
      if (tic === 0) engine.attemptPlayerMoveHeld(['E']);
      engine.tick();
      const p = engine.getPlayer();
      states.push(p.alive ? `${p.x},${p.y}` : 'dead');
    }
    expect(states).toEqual([...cells(['3,2', 4]), 'dead']);
  });

  it('a ball whose step ends on a green bomb as the toggle falls due is gone after tic 4 (Lexy lane l023_g_ball_bomb)', async () => {
    const engine = await load('g_ball_bomb');
    const balls: number[] = [];
    for (let tic = 0; tic < 10; tic++) {
      engine.tick();
      balls.push(engine.getEntities().filter((e) => e.type === 'pink_ball').length);
    }
    expect(balls).toEqual([...Array(4).fill(1), ...Array(6).fill(0)]);
  });

  it('a player on a force floor takes the forced step due with the toggle before it closes the floor he enters (Lexy lane l023_h_forced_step)', async () => {
    // Three force floors lead east to a toggle floor at 4,4 that a glider's press closes at tic 4: Lexy steps him onto it first.
    expect(play(await load('h_forced_step'), 0, 8, 0, [])).toEqual(cells(['2,4', 2], ['3,4', 2], ['4,4', 4]));
  });

  it('undo gives the same walk again: the early toggle is part of the saved state', async () => {
    const engine = await load('a_wall_e3');
    play(engine, 0, 2, 3, ['E']);
    const snapshot = engine.captureState();
    const first = play(engine, 2, TICS, 3, ['E']);
    engine.restoreState(snapshot);
    expect(play(engine, 2, TICS, 3, ['E'])).toEqual(first);
    expect(first).toEqual(WALL_OPENS_AT_TIC_4.slice(2));
  });
});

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

import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { GameEngine } from '../core/GameEngine';
import { CompiledLevel, Direction } from '../core/types';
import { PieceSolver } from '../generator/PieceSolver';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { ConfigRegistry } from './ConfigRegistry';
import { exploreStateGraph, StateGraph } from '../test/pilotStateGraph';

/** Ceiling of each exhaustive pass: every branch holds a handful of states, the whole graph about 1,600. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const ONE_WAY_LEVEL = 'epoxy_p_45';

/** The lanes run along rows 2 (A), 4 (B) and 6 (C); a ride ends on the first cell east of the lane. */
const LANE_ROWS = { A: 2, B: 4, C: 6 } as const;
const POCKET_X = 11;

function levelById(id: string): CompiledLevel {
  const level = ConfigRegistry.getPilotLevels().find((l) => l.id === id);
  if (!level) throw new Error(`no pilot level ${id}`);
  return level;
}

function engineFor(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

function engineAfter(level: CompiledLevel, moves: string): GameEngine {
  const engine = engineFor(level);
  for (let i = 0; i < moves.length; i++) {
    expect(PieceSolver.play(engine, moves[i] as Direction), `move ${i + 1} of ${moves}`).toBe(true);
  }
  return engine;
}

function explore(engine: GameEngine): StateGraph {
  return exploreStateGraph(engine, { stateCap: STATE_CAP, allowDrops: true });
}

/** The stored solution up to the last step before the lane B ride: both chips and the key are taken, the player stands at 1,4. */
function solutionBeforeLaneB(level: CompiledLevel): string {
  return (level.solution ?? '').slice(0, 26);
}

/** The moves of a mistake: a lane ridden at the wrong time, and the cell where the ride must end. */
interface WrongBranch {
  name: string;
  moves: (level: CompiledLevel) => string;
  lane: keyof typeof LANE_ROWS;
  /** Reachable states of the branch, none of which can still win. */
  states: number;
  /** Chips the player still owes at the end of the branch moves. */
  chipsLeft: number;
}

const WRONG_BRANCHES: WrongBranch[] = [
  {
    name: 'lane A at once: a closed pocket, nothing in it, no way home',
    moves: () => 'SEEE',
    lane: 'A',
    states: 7,
    chipsLeft: 2
  },
  {
    name: 'lane B at once: the socket and the exit are there, but both chips are still in the west',
    moves: () => 'SSSEEE',
    lane: 'B',
    states: 3,
    chipsLeft: 2
  },
  {
    name: 'lane B with the west alcove chip in hand but not the key: the second chip and the door home are left behind',
    moves: () => 'SSSSSSSNNNNEEE',
    lane: 'B',
    states: 3,
    chipsLeft: 1
  },
  {
    name: 'lane A even at the very end, with both chips and the key: a closed pocket has no exit, whatever the player carries',
    moves: (level) => solutionBeforeLaneB(level) + 'NNEEE',
    lane: 'A',
    states: 7,
    chipsLeft: 0
  }
];

describe('pilot level 45 One Way wrong branches', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it.each(WRONG_BRANCHES)('$name: the branch is reached and no state of it can win', ({ moves, lane, states, chipsLeft }) => {
    const level = levelById(ONE_WAY_LEVEL);
    const engine = engineAfter(level, moves(level));
    // The ride is over and the player stands on the first cell past the lane, alive and unable to go back.
    expect(engine.getPlayer().x).toBe(POCKET_X);
    expect(engine.getPlayer().y).toBe(LANE_ROWS[lane]);
    expect(engine.getChipsRemaining()).toBe(chipsLeft);
    const graph = explore(engine);
    expect(graph.states).toBe(states);
    expect(graph.states).toBeGreaterThan(0);
    expect(graph.expanded).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(states);
  }, PROOF_TIMEOUT_MS);

  it('wins from the same place as lane B only with both chips: with them the socket opens, without them the ride is a dead end', () => {
    const level = levelById(ONE_WAY_LEVEL);
    const early = explore(engineAfter(level, 'SSSEEE'));
    expect(early.canWin).toBe(0);
    // Same lane, same cell, taken at the end of the stored solution: the whole remaining graph is winnable.
    const solution = level.solution ?? '';
    const late = engineAfter(level, solution.slice(0, 29));
    expect(late.getPlayer().x).toBe(POCKET_X);
    expect(late.getPlayer().y).toBe(LANE_ROWS.B);
    expect(late.getChipsRemaining()).toBe(0);
    const graph = explore(late);
    expect(graph.canWin).toBe(graph.states);
    expect(graph.dead).toBe(0);
  }, PROOF_TIMEOUT_MS);

  it('has no win once the red key is taken away: the door home never opens and lane B is only ever ridden short of a chip', () => {
    const level = levelById(ONE_WAY_LEVEL);
    const poorer: CompiledLevel = { ...level, items: level.items.map((row) => row.map((id) => (id === 'key_red' ? null : id))) };
    const graph = explore(engineFor(poorer));
    expect(graph.states).toBeGreaterThan(0);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(graph.states);
  }, PROOF_TIMEOUT_MS);

  it('has no win once lane C is walled in: the key lane is the only way to the key', () => {
    const level = levelById(ONE_WAY_LEVEL);
    const terrain = level.terrain.map((row) => [...row]);
    terrain[LANE_ROWS.C][4] = 'wall';
    const graph = explore(engineFor({ ...level, terrain }));
    expect(graph.states).toBeGreaterThan(0);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(graph.states);
  }, PROOF_TIMEOUT_MS);
});

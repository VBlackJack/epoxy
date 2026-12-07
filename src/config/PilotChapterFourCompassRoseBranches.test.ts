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

/** Ceiling of each exhaustive pass: every branch holds a few hundred states at most, the whole graph about 700. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const COMPASS_LEVEL = 'epoxy_p_46';
const PROVEN_SHORTEST_WIN = 43;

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

function explore(engine: GameEngine, trackDepth = false): StateGraph {
  return exploreStateGraph(engine, { stateCap: STATE_CAP, allowDrops: true, trackDepth });
}

/** The moves of a mistake, and the state the player is in when the mistake has been made. */
interface WrongBranch {
  name: string;
  moves: (solution: string) => string;
  /** Where the last ride ends. */
  at: readonly [number, number];
  /** Chips the player still owes at the end of the branch moves. */
  chipsLeft: number;
  /** Reachable states of the branch, none of which can still win. */
  states: number;
}

const WRONG_BRANCHES: WrongBranch[] = [
  {
    name: 'the nearest lane from the start (east, one step from the hint tile) runs to the north-east room, and nothing leads back to the west room',
    moves: () => 'E',
    at: [11, 3],
    chipsLeft: 4,
    states: 308
  },
  {
    name: 'the west room entered, then the chip taken and the nearest lane out of the nook (down the west side to the south-west room): the north-east and south-east rooms are left behind',
    moves: (solution) => solution.slice(0, 9) + 'S',
    at: [1, 7],
    chipsLeft: 3,
    states: 46
  },
  {
    name: 'the top lane taken from the west room without its chip in the nook: the chip stays behind, and no lane runs back',
    moves: () => 'WWWNE',
    at: [11, 2],
    chipsLeft: 4,
    states: 308
  },
  {
    name: 'the east side taken from the north-east room without its chip in the nook',
    moves: (solution) => solution.slice(0, 13) + 'SEES',
    at: [13, 7],
    chipsLeft: 3,
    states: 138
  },
  {
    name: 'the bottom lane taken from the south-east room without its chip in the nook',
    moves: (solution) => solution.slice(0, 21) + 'WWSSW',
    at: [3, 9],
    chipsLeft: 2,
    states: 46
  },
  {
    name: 'the short lane to the exit hall taken from the south-east room with three chips: the exit hall is shut behind a socket, and the south-west chip is out of reach',
    moves: (solution) => solution.slice(0, 21) + 'SSNNWWW',
    at: [9, 7],
    chipsLeft: 1,
    states: 3
  },
  {
    name: 'the exit hall taken from the south-west room without its chip in the nook: the last socket stays shut',
    moves: (solution) => solution.slice(0, 30) + 'NNE',
    at: [5, 7],
    chipsLeft: 1,
    states: 3
  }
];

/** The lane whose first force cell is walled in: the lane is taken away and the rooms keep their other lanes. */
const BACKBONE_FIRST_CELLS = { 'plate to NW': [4, 5], 'NW to NE': [4, 2], 'NE to SE': [13, 4], 'SE to SW': [10, 9], 'SW to exit hall': [4, 7] } as const;
const DECOY_FIRST_CELLS = { 'plate to NE': [8, 5], 'NW to SW': [1, 4], 'SE to exit hall': [10, 7] } as const;

function withoutCell(level: CompiledLevel, [x, y]: readonly [number, number]): CompiledLevel {
  const terrain = level.terrain.map((row) => [...row]);
  terrain[y][x] = 'wall';
  return { ...level, terrain };
}

describe('pilot level 46 Compass Rose wrong branches', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it.each(WRONG_BRANCHES)('$name: the branch is reached and no state of it can win', ({ moves, at, chipsLeft, states }) => {
    const level = levelById(COMPASS_LEVEL);
    const engine = engineAfter(level, moves(level.solution ?? ''));
    // The ride is over and the player stands on the first cell past the lane, alive and unable to go back.
    expect(engine.getPlayer().x).toBe(at[0]);
    expect(engine.getPlayer().y).toBe(at[1]);
    expect(engine.getChipsRemaining()).toBe(chipsLeft);
    const graph = explore(engine);
    expect(graph.states).toBe(states);
    expect(graph.expanded).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(states);
  }, PROOF_TIMEOUT_MS);

  it('wins on the long way only: the short lane to the exit hall is lost with three chips, the bottom lane from the same room reaches the south-west room and wins', () => {
    const level = levelById(COMPASS_LEVEL);
    const solution = level.solution ?? '';
    // Same room, same chips in hand, one lane apart: the short lane is lost, the bottom lane wins.
    const lost = explore(engineAfter(level, solution.slice(0, 21) + 'SSNNWWW'));
    expect(lost.canWin).toBe(0);
    const late = engineAfter(level, solution.slice(0, 30));
    expect(late.getPlayer().x).toBe(3);
    expect(late.getPlayer().y).toBe(9);
    expect(late.getChipsRemaining()).toBe(1);
    const graph = explore(late, true);
    expect(graph.canWin).toBeGreaterThan(0);
    // The nook chip and the way into the exit hall are all that is left: the last 13 moves of the stored solution.
    expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN - 30);
  }, PROOF_TIMEOUT_MS);

  it.each(Object.entries(BACKBONE_FIRST_CELLS))('has no win once the %s lane is walled in: each lane of the one tour is needed', (_name, cell) => {
    const graph = explore(engineFor(withoutCell(levelById(COMPASS_LEVEL), cell)));
    expect(graph.states).toBeGreaterThan(0);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(graph.states);
  }, PROOF_TIMEOUT_MS);

  it.each(Object.entries(DECOY_FIRST_CELLS))('still wins in exactly 43 moves once the %s lane is walled in: a decoy lane shortens nothing and is needed for nothing', (_name, cell) => {
    const graph = explore(engineFor(withoutCell(levelById(COMPASS_LEVEL), cell)), true);
    expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN);
    expect(graph.canWin).toBeGreaterThan(0);
  }, PROOF_TIMEOUT_MS);
});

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
import { CompiledLevel } from '../core/types';
import { decodeActions, PieceSolver } from '../generator/PieceSolver';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { ConfigRegistry } from './ConfigRegistry';
import { exploreStateGraph, StateGraph } from '../test/pilotStateGraph';
import { searchShortestWin } from '../test/pilotSearch';

const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const CUSTOMS_LEVEL = 'epoxy_p_48';
const PROVEN_SHORTEST_WIN = 57;
/** Stored actions: the player stands in the hall next to the near sign after 23, at the corner of the boots lane after 18, on the landing after 33 and 36. */
const AT_CORNER = 18;
const AT_NEAR_SIGN = 23;
const AT_LANDING = 33;
const AT_FAR_SIGN = 36;
/** Actions left after the boots go down on the cell where the lane from the hall arrives (the stored solution puts them down three cells later). */
const ARRIVAL_DROP_SHORTEST_WIN = 25;
/** The boots go down at action 37 of the stored solution, so twenty actions remain. */
const ACTIONS_AFTER_DROP = PROVEN_SHORTEST_WIN - 37;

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

/** Plays a written action list: moves, and B for putting the boots down. */
function play(engine: GameEngine, text: string): void {
  decodeActions(text).forEach((action, i) => {
    expect(PieceSolver.play(engine, action), `action ${i + 1} of ${text}`).toBe(true);
  });
}

function explore(engine: GameEngine, trackDepth = false): StateGraph {
  return exploreStateGraph(engine, { stateCap: STATE_CAP, allowDrops: true, trackDepth });
}

interface WrongBranch {
  name: string;
  /** How many actions of the stored solution are played first. */
  prefix: number;
  /** Then these actions, B being the boots put down on the cell the player stands on. */
  moves: string;
  /** Where the last ride or step ends. */
  at: string;
  /** Chips the player still owes at the end of the branch. */
  chipsLeft: number;
  /** Reachable states of the branch, none of which can still win. */
  states: number;
}

const WRONG_BRANCHES: WrongBranch[] = [
  {
    name: 'the boots put down in the hall next to the near sign, the chip room entered by its lane: the boots stay on the hall side and the climb is out of reach',
    prefix: AT_NEAR_SIGN,
    moves: 'BEE',
    at: '6,6',
    chipsLeft: 3,
    states: 280
  },
  {
    name: 'the chip room entered by the near sign before the boots are taken: the boots room, the hall and the lane to the landing are out of reach',
    prefix: 0,
    moves: 'NEEE',
    at: '6,6',
    chipsLeft: 4,
    states: 280
  },
  {
    name: 'the lane from the hall to the landing ridden before the boots are taken: the boots room is out of reach and the climb needs them',
    prefix: 0,
    moves: 'SSEE',
    at: '10,9',
    chipsLeft: 4,
    states: 252
  },
  {
    name: 'the boots put down at the corner of the boots lane, then the lane ridden east: nothing walks back to the corner',
    prefix: AT_CORNER,
    moves: 'BE',
    at: '10,1',
    chipsLeft: 3,
    states: 15
  }
];

const REQUIRED_LANE_FIRST_CELLS = {
  'hall to the corner': [3, 4],
  'corner to the boots room': [4, 1],
  'hall to the landing': [4, 9],
  'climb corner to the landing': [11, 4],
  'socket to the climb corner': [9, 3],
  'exit to the socket': [6, 3]
} as const;

function withoutCell(level: CompiledLevel, [x, y]: readonly [number, number]): CompiledLevel {
  const terrain = level.terrain.map((row) => [...row]);
  terrain[y][x] = 'wall';
  return { ...level, terrain };
}

function withoutItem(level: CompiledLevel, [x, y]: readonly [number, number]): CompiledLevel {
  const items = level.items.map((row) => [...row]);
  items[y][x] = null;
  return { ...level, items };
}

describe('pilot level 48 Customs wrong branches', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it.each(WRONG_BRANCHES)('$name: the branch is reached and no state of it can win', ({ prefix, moves, at, chipsLeft, states }) => {
    const level = levelById(CUSTOMS_LEVEL);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, prefix));
    play(engine, moves);
    expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe(at);
    expect(engine.getChipsRemaining()).toBe(chipsLeft);
    const graph = explore(engine);
    expect(graph.states).toBe(states);
    expect(graph.expanded).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(states);
  }, PROOF_TIMEOUT_MS);

  it('wins when the boots go down on the landing side, where the lane arrives or next to the far sign (positive control)', () => {
    const level = levelById(CUSTOMS_LEVEL);
    const solution = level.solution ?? '';
    const arrival = engineFor(level);
    play(arrival, `${solution.slice(0, AT_LANDING)}B`);
    expect(arrival.holdsItem('boots_force')).toBe(false);
    const arrivalGraph = explore(arrival, true);
    expect(arrivalGraph.canWin).toBeGreaterThan(0);
    // Measured: one action longer than the stored way, which puts them down three cells further on.
    expect(arrivalGraph.shortestWin).toBe(ARRIVAL_DROP_SHORTEST_WIN);
    const atSign = engineFor(level);
    play(atSign, `${solution.slice(0, AT_FAR_SIGN)}B`);
    const signGraph = explore(atSign, true);
    expect(signGraph.canWin).toBeGreaterThan(0);
    expect(signGraph.shortestWin).toBe(ACTIONS_AFTER_DROP);
  }, PROOF_TIMEOUT_MS);

  it('has no win without the boots: the climb is shut without them, so the win depends on them', () => {
    const graph = explore(engineFor(withoutItem(levelById(CUSTOMS_LEVEL), [10, 1])));
    expect(graph.states).toBe(370);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(graph.states);
  }, PROOF_TIMEOUT_MS);

  it.each(Object.entries(REQUIRED_LANE_FIRST_CELLS))('has no win once the %s lane is walled in: the lane is needed', (_name, cell) => {
    const graph = explore(engineFor(withoutCell(levelById(CUSTOMS_LEVEL), cell)));
    expect(graph.states).toBeGreaterThan(0);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(graph.states);
  }, PROOF_TIMEOUT_MS);

  it('keeps its win with the lane into the chip room walled in: that lane is the decoy, it is never used by the stored solution and only makes the wrong branch possible', () => {
    const graph = explore(engineFor(withoutCell(levelById(CUSTOMS_LEVEL), [5, 6])), true);
    expect(graph.states).toBe(19304);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN);
  }, PROOF_TIMEOUT_MS);

  it('needs the far sign to force the drop: without it the boots are carried into the chip room and the level is won in one action less with no drop at all', () => {
    const level = withoutItem(levelById(CUSTOMS_LEVEL), [9, 6]);
    const noDrop = searchShortestWin(engineFor(level), { stateCap: STATE_CAP, allowDrops: false });
    expect(noDrop?.length).toBe(PROVEN_SHORTEST_WIN - 1);
  }, PROOF_TIMEOUT_MS);

  it('needs the near sign to force the drop: without it the boots are carried into the chip room by its lane and the level is won with no drop at all', () => {
    const level = withoutItem(levelById(CUSTOMS_LEVEL), [4, 6]);
    const noDrop = searchShortestWin(engineFor(level), { stateCap: STATE_CAP, allowDrops: false });
    expect(noDrop?.length).toBe(PROVEN_SHORTEST_WIN + 3);
  }, PROOF_TIMEOUT_MS);
});

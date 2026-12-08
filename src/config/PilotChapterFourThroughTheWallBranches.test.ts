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

const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_50';
const PROVEN_SHORTEST_WIN = 33;
/** Stored actions: the player stands on the nook chip (south side cell) after the 10th, and on the north side cell holding the key after the 20th. */
const ON_SOUTH_SIDE_AT = 10;
const ON_NORTH_SIDE_AT = 20;

type Cell = readonly [number, number];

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

/** Plays a written action list and expects every action to be possible. */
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
  /** Then these moves. */
  moves: string;
  /** Where the last move ends. */
  at: string;
  /** Chips the player still owes at the end of the branch. */
  chipsLeft: number;
  /** Reachable states of the branch, none of which can still win. */
  states: number;
}

const WRONG_BRANCHES: WrongBranch[] = [
  {
    name: 'the pad walked into at once from the west side cell: the player comes out east, in a pocket with no way back to the three chips and the key',
    prefix: 0,
    moves: 'ESE',
    at: '14,5',
    chipsLeft: 3,
    states: 3
  },
  {
    name: 'the pad walked into from the south side cell, on the nook chip: the player comes out north, in a pocket with no way back to the key and the last chips',
    prefix: ON_SOUTH_SIDE_AT,
    moves: 'N',
    at: '12,3',
    chipsLeft: 1,
    states: 3
  },
  {
    name: 'the pad walked into from the north side cell with the key and both hall chips in hand: the player comes out south, and the west pocket that holds the exit is out of reach for good',
    prefix: ON_NORTH_SIDE_AT,
    moves: 'S',
    at: '12,7',
    chipsLeft: 1,
    states: 6
  },
  {
    name: 'the right walk made too early, with the key but without the nook chip: the player comes out in the west pocket, the socket stays shut and the nook chip is out of reach',
    prefix: 0,
    moves: 'NNNSSSESSWSSNNENNENEEESSWWW',
    at: '10,5',
    chipsLeft: 2,
    states: 14
  }
];

/** The cells and items that the removal tests take out. */
const CELLS = {
  departurePad: [3, 5],
  arrivalPad: [12, 5],
  door: [5, 5],
  socketCell: [9, 5],
  westLane: [11, 5],
  northLane: [12, 4],
  eastLane: [13, 5],
  southLane: [12, 6]
} as const satisfies Record<string, Cell>;
const ITEMS = {
  key: [1, 8],
  topChip: [1, 1],
  nookChip: [3, 6],
  lastChip: [10, 6]
} as const satisfies Record<string, Cell>;

function withTerrain(level: CompiledLevel, cells: readonly Cell[], id: string): CompiledLevel {
  const terrain = level.terrain.map((row) => [...row]);
  for (const [x, y] of cells) terrain[y][x] = id;
  return { ...level, terrain };
}

function withoutItem(level: CompiledLevel, [x, y]: Cell): CompiledLevel {
  const items = level.items.map((row) => [...row]);
  items[y][x] = null;
  return { ...level, items };
}

describe('pilot level 50 Through the Wall wrong branches', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it.each(WRONG_BRANCHES)('$name: the branch is reached and no state of it can win', ({ prefix, moves, at, chipsLeft, states }) => {
    const level = levelById(LEVEL_ID);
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

  it('wins when the walk is made at the right time, from the east side with the key and the hall chips (positive control, the stored way)', () => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, ON_NORTH_SIDE_AT));
    const graph = explore(engine, true);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN - ON_NORTH_SIDE_AT);
  }, PROOF_TIMEOUT_MS);

  it.each([
    { name: 'departure pad', run: (l: CompiledLevel) => withTerrain(l, [CELLS.departurePad], 'wall'), states: 3981 },
    { name: 'arrival pad', run: (l: CompiledLevel) => withTerrain(l, [CELLS.arrivalPad], 'wall'), states: 4893 },
    { name: 'west lane', run: (l: CompiledLevel) => withTerrain(l, [CELLS.westLane], 'wall'), states: 4475 },
    { name: 'door', run: (l: CompiledLevel) => withTerrain(l, [CELLS.door], 'wall'), states: 4217 },
    { name: 'socket (walled in)', run: (l: CompiledLevel) => withTerrain(l, [CELLS.socketCell], 'wall'), states: 4525 },
    { name: 'key', run: (l: CompiledLevel) => withoutItem(l, ITEMS.key), states: 233 },
    { name: 'top chip', run: (l: CompiledLevel) => withoutItem(l, ITEMS.topChip), states: 2397 },
    { name: 'nook chip', run: (l: CompiledLevel) => withoutItem(l, ITEMS.nookChip), states: 2438 },
    { name: 'last chip, in the west pocket', run: (l: CompiledLevel) => withoutItem(l, ITEMS.lastChip), states: 4505 }
  ])('has no win without the $name: it is needed', ({ run, states }) => {
    const graph = explore(engineFor(run(levelById(LEVEL_ID))));
    expect(graph.states).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(graph.states);
  }, PROOF_TIMEOUT_MS);

  it.each([
    { name: 'north lane', cells: [CELLS.northLane], states: 4415 },
    { name: 'east lane', cells: [CELLS.eastLane], states: 4415 },
    { name: 'south lane', cells: [CELLS.southLane], states: 4415 }
  ])('keeps its win in 33 moves with the $name walled in alone: the pad then comes out on the next side, still in a pocket that is lost', ({ cells, states }) => {
    const graph = explore(engineFor(withTerrain(levelById(LEVEL_ID), cells, 'wall')), true);
    expect(graph.states).toBe(states);
    expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN);
  }, PROOF_TIMEOUT_MS);

  it('needs the three lanes of the wrong pockets together: with all three walled in, the pad falls back to the next open side, which is the west one, and a win takes 15 moves', () => {
    const level = withTerrain(levelById(LEVEL_ID), [CELLS.northLane, CELLS.eastLane, CELLS.southLane], 'wall');
    const graph = explore(engineFor(level), true);
    expect(graph.states).toBe(5390);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(15);
  }, PROOF_TIMEOUT_MS);

  it('needs the door to make the three open sides wrong: with the door a plain floor the east side is open from the start and a win takes 27 moves', () => {
    const graph = explore(engineFor(withTerrain(levelById(LEVEL_ID), [CELLS.door], 'floor')), true);
    expect(graph.states).toBe(6754);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(27);
  }, PROOF_TIMEOUT_MS);
});

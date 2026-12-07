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

/** Ceiling of each exhaustive pass: the whole graph holds about 17000 states, every branch far fewer. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const BOOTS_LEVEL = 'epoxy_p_47';
const BOOTS_ITEM = 'boots_force';
const PROVEN_SHORTEST_WIN = 64;
/** Actions of the stored solution that bring the player back into the hall with the boots, at 7,7. */
const BACK_IN_HALL = 34;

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

function play(engine: GameEngine, moves: string): void {
  for (let i = 0; i < moves.length; i++) {
    expect(PieceSolver.play(engine, moves[i] as Direction), `move ${i + 1} of ${moves}`).toBe(true);
  }
}

function explore(engine: GameEngine, trackDepth = false): StateGraph {
  return exploreStateGraph(engine, { stateCap: STATE_CAP, allowDrops: true, trackDepth });
}

/** A mistake: the first actions of the stored solution, optionally the boots put down, then the wrong moves. */
interface WrongBranch {
  name: string;
  /** How many actions of the stored solution are played first. */
  prefix: number;
  /** Put the boots down on the cell the prefix ends on. */
  dropBoots: boolean;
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
    name: 'the nearest lane from the start (east) runs to a closed pocket with a chip, and nothing walks back up it: the tour, the boots and the field are out of reach',
    prefix: 0,
    dropBoots: false,
    moves: 'E',
    at: '12,8',
    chipsLeft: 3,
    states: 3
  },
  {
    name: 'the tour taken, then the nearest lane of the tour room (west) into a second closed pocket: the boots lane is out of reach',
    prefix: 0,
    dropBoots: false,
    moves: 'NWNWW',
    at: '2,3',
    chipsLeft: 3,
    states: 3
  },
  {
    name: 'the boots put down in the hall, then the east lane ridden to fetch its chip: the boots stay behind and the pocket is shut',
    prefix: BACK_IN_HALL,
    dropBoots: true,
    moves: 'ESE',
    at: '12,8',
    chipsLeft: 2,
    states: 3
  },
  {
    name: 'the boots put down in the hall, then the tour lane ridden: the boots stay behind and the field and the exit cannot be reached',
    prefix: BACK_IN_HALL,
    dropBoots: true,
    moves: 'N',
    at: '7,3',
    chipsLeft: 3,
    states: 43
  }
];

/** The first force cell of each lane: walling it in takes the lane away and leaves the rest of the level as it is. */
const LANE_FIRST_CELLS = {
  'hall to the tour room': [7, 6],
  'tour room to the west pocket': [5, 3],
  'tour room to the boots room': [9, 1],
  'hall to the east pocket': [9, 8],
  'field to the hall': [3, 7],
  'exit to the hall': [3, 9]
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

describe('pilot level 47 Suction Boots wrong branches', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it.each(WRONG_BRANCHES)('$name: the branch is reached and no state of it can win', ({ prefix, dropBoots, moves, at, chipsLeft, states }) => {
    const level = levelById(BOOTS_LEVEL);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, prefix));
    if (dropBoots) {
      expect(engine.dropItem(BOOTS_ITEM)).toBe(true);
      expect(engine.holdsItem(BOOTS_ITEM)).toBe(false);
    }
    play(engine, moves);
    expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe(at);
    expect(engine.getChipsRemaining()).toBe(chipsLeft);
    const graph = explore(engine);
    expect(graph.states).toBe(states);
    expect(graph.expanded).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(states);
  }, PROOF_TIMEOUT_MS);

  it('wins on the long way only: from the tour room the boots lane wins, and the nearest lane of the same room is lost', () => {
    const level = levelById(BOOTS_LEVEL);
    const solution = level.solution ?? '';
    // After 'NWN' the player stands in the tour room: the west lane is lost, the stored route (north, north, east) goes on to the boots.
    const lost = engineFor(level);
    play(lost, 'NWNWW');
    expect(explore(lost).canWin).toBe(0);
    const good = engineFor(level);
    play(good, solution.slice(0, 10));
    expect(good.holdsItem(BOOTS_ITEM)).toBe(true);
    const graph = explore(good, true);
    expect(graph.canWin).toBeGreaterThan(0);
    // The boots in hand after ten actions, the other 54 are the four chips and the exit.
    expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN - 10);
  }, PROOF_TIMEOUT_MS);

  it('has no win without the boots: two pockets, the field and the exit are all shut without them, so the win depends on them', () => {
    const graph = explore(engineFor(withoutItem(levelById(BOOTS_LEVEL), [13, 3])));
    expect(graph.states).toBeGreaterThan(0);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(graph.states);
  }, PROOF_TIMEOUT_MS);

  it.each(Object.entries(LANE_FIRST_CELLS))('has no win once the %s lane is walled in: every lane is needed (the pocket lanes because walling them strands a chip)', (_name, cell) => {
    const graph = explore(engineFor(withoutCell(levelById(BOOTS_LEVEL), cell)));
    expect(graph.states).toBeGreaterThan(0);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(graph.states);
  }, PROOF_TIMEOUT_MS);
});

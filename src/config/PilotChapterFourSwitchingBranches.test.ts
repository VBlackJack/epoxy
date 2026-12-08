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

const LEVEL_ID = 'epoxy_p_51';
const PROVEN_SHORTEST_WIN = 37;
/** Stored actions: the player stands on the cell below the block after the 18th, and the 19th pushes the block up one cell. */
const FIRST_PUSH_AT = 19;
/** Stored actions: the 27th pushes the block into the departure pad from the north cell. */
const PUSH_INTO_PAD_AT = 27;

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

function blockCells(engine: GameEngine): string[] {
  return engine
    .getEntities()
    .filter((e) => e.type === 'dirt_block')
    .map((e) => `${e.x},${e.y}`)
    .sort();
}

interface WrongBranch {
  name: string;
  /** How many actions of the stored solution are played first. */
  prefix: number;
  /** Then these moves. */
  moves: string;
  /** Where the last move ends the player. */
  at: string;
  /** Where the block rests then (none: it is gone). */
  blocks: string[];
  /** Reachable states of the branch, none of which can still win. */
  states: number;
}

const WRONG_BRANCHES: WrongBranch[] = [
  {
    name: 'the block pushed east along its row into the departure pad, the gesture learnt on the level before: it comes out straight ahead of the arrival pad, on the water of the pit, and sinks, so nothing is left to close the south side',
    prefix: 0,
    moves: 'WNNNNNEEE',
    at: '6,3',
    blocks: [],
    states: 360
  },
  {
    name: 'the block pushed south from above into the alcove under its cell: it is stuck there for good, against the wall',
    prefix: 0,
    moves: 'WNNNNNNES',
    at: '4,3',
    blocks: ['4,4'],
    states: 876
  },
  {
    name: 'the block pushed west into the column that leads to the hall: it can never come back into the room',
    prefix: 0,
    moves: 'WNNNNEENW',
    at: '4,3',
    blocks: ['3,3'],
    states: 874
  },
  {
    name: 'the block pushed up twice, into the corner of the room: nobody can stand west of it to push it along',
    prefix: 0,
    moves: 'WNNNNENN',
    at: '4,2',
    blocks: ['4,1'],
    states: 168
  }
];

/** The cells and items that the removal tests take out. */
const CELLS = {
  departurePad: [7, 3],
  arrivalPad: [11, 5],
  alcoveBelowBlock: [4, 4],
  southAlcove: [11, 6],
  pit: [12, 5]
} as const satisfies Record<string, Cell>;
const ITEMS = {
  hallChip: [7, 5],
  nookChip: [9, 3]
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

describe('pilot level 51 Switching wrong branches', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it.each(WRONG_BRANCHES)('$name: the branch is reached and no state of it can win', ({ prefix, moves, at, blocks, states }) => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, prefix));
    play(engine, moves);
    expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe(at);
    expect(blockCells(engine)).toEqual(blocks);
    expect(engine.getChipsRemaining()).toBe(2);
    const graph = explore(engine);
    expect(graph.states).toBe(states);
    expect(graph.expanded).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(states);
  }, PROOF_TIMEOUT_MS);

  it('wins from the block pushed up one cell, the stored way: the shortest win is the rest of the solution (positive control)', () => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, FIRST_PUSH_AT));
    expect(blockCells(engine)).toEqual(['4,2']);
    const graph = explore(engine, true);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN - FIRST_PUSH_AT);
  }, PROOF_TIMEOUT_MS);

  it('wins from the block parked in the alcove behind the arrival pad, and the stored push is the one that parks it', () => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, PUSH_INTO_PAD_AT - 1));
    expect(blockCells(engine)).toEqual(['7,2']);
    play(engine, (level.solution ?? '')[PUSH_INTO_PAD_AT - 1]);
    expect(blockCells(engine)).toEqual(['11,6']);
    const graph = explore(engine, true);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN - PUSH_INTO_PAD_AT);
  }, PROOF_TIMEOUT_MS);

  it.each([
    { name: 'block', run: (l: CompiledLevel) => ({ ...l, entities: [] }), states: 176 },
    { name: 'departure pad', run: (l: CompiledLevel) => withTerrain(l, [CELLS.departurePad], 'wall'), states: 4698 },
    { name: 'arrival pad', run: (l: CompiledLevel) => withTerrain(l, [CELLS.arrivalPad], 'wall'), states: 5604 },
    { name: 'alcove under the block (it cannot be pushed up)', run: (l: CompiledLevel) => withTerrain(l, [CELLS.alcoveBelowBlock], 'wall'), states: 1758 },
    { name: 'chip in the hall', run: (l: CompiledLevel) => withoutItem(l, ITEMS.hallChip), states: 2916 },
    { name: 'chip behind the pad', run: (l: CompiledLevel) => withoutItem(l, ITEMS.nookChip), states: 5508 }
  ])('has no win without the $name: it is needed', ({ run, states }) => {
    const graph = explore(engineFor(run(levelById(LEVEL_ID))));
    expect(graph.states).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(graph.states);
  }, PROOF_TIMEOUT_MS);

  it('needs the water of the pit to make the push into the pad wrong: with the pit a plain floor the block comes out on it, parks and closes the east side, and a win takes 31 moves', () => {
    const graph = explore(engineFor(withTerrain(levelById(LEVEL_ID), [CELLS.pit], 'floor')), true);
    expect(graph.states).toBe(6261);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(31);
  }, PROOF_TIMEOUT_MS);

  it('needs the alcove open to make the block matter: with the alcove a wall the south side is closed from the start, the passage is the first free side and a win takes 33 moves', () => {
    const graph = explore(engineFor(withTerrain(levelById(LEVEL_ID), [CELLS.southAlcove], 'wall')), true);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(33);
  }, PROOF_TIMEOUT_MS);

  it('would leave a block parked on the departure pad if the alcove were a wall (measured): the block then finds neither the cell straight ahead of the arrival pad nor of its own pad, and stays on the pad; the real level never allows it', () => {
    const level = withTerrain(levelById(LEVEL_ID), [CELLS.southAlcove], 'wall');
    const engine = engineFor(level);
    const pad = '7,3';
    let parked = 0;
    exploreStateGraph(engine, {
      stateCap: STATE_CAP,
      allowDrops: true,
      onState: (e) => {
        if (blockCells(e).includes(pad)) parked++;
      }
    });
    expect(parked).toBeGreaterThan(0);
  }, PROOF_TIMEOUT_MS);
});

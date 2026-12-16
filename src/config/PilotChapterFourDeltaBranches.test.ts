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

const LEVEL_ID = 'epoxy_p_53';
const BLOCK_TYPE = 'dirt_block';
const STORED_SAFE_WIN = 79;
/** Stored actions: after 20 moves the far block stands at the feed; after 60 moves the near block closes the north exit of pad B (the bridge is already built). */
const FAR_BLOCK_AT_FEED_AT = 20;
const NORTH_EXIT_CLOSED_AT = 60;

type Cell = readonly [number, number];

const CELLS = {
  nearBlock: [5, 3],
  farBlock: [6, 8],
  ringHead: [9, 3],
  padBEast: [5, 13],
  basin: [8, 4],
  islandWater: [4, 14]
} as const satisfies Record<string, Cell>;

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
    .filter((e) => e.type === BLOCK_TYPE)
    .map((e) => `${e.x},${e.y}`)
    .sort();
}

interface WrongBranch {
  name: string;
  prefix: number;
  moves: string;
  at: string;
  chipsLeft: number;
  blocks: string[];
  states: number;
}

const WRONG_BRANCHES: WrongBranch[] = [
  {
    name: 'pushing the near block straight east into pad A (the decisive mistake): it rides the ring and bridges the island water, but the far block can never reach the north exit, so every jump comes out north',
    prefix: 0,
    moves: 'SWSEEE',
    at: '7,3',
    chipsLeft: 2,
    blocks: ['6,8'],
    states: 2419
  },
  {
    name: 'closing the north exit before taking the chip beside it: the near block seals the only way into the pocket',
    prefix: 0,
    moves: 'SESWNWSSSSSSSSS',
    at: '4,11',
    chipsLeft: 2,
    blocks: ['4,12', '6,8'],
    states: 5640
  },
  {
    name: 'pushing the near block on from the north exit into pad B (the false track): it comes out of pad A southward and sinks in the basin',
    prefix: NORTH_EXIT_CLOSED_AT,
    moves: 'S',
    at: '4,12',
    chipsLeft: 1,
    blocks: [],
    states: 177
  },
  {
    name: 'pushing the far block past the feed into the hall: it is stuck there for good',
    prefix: FAR_BLOCK_AT_FEED_AT,
    moves: 'N',
    at: '6,3',
    chipsLeft: 2,
    blocks: ['4,10', '6,2'],
    states: 2793
  }
];

function withTerrain(level: CompiledLevel, cells: readonly Cell[], id: string): CompiledLevel {
  const terrain = level.terrain.map((row) => [...row]);
  for (const [x, y] of cells) terrain[y][x] = id;
  return { ...level, terrain };
}

function withoutBlock(level: CompiledLevel, [x, y]: Cell): CompiledLevel {
  return { ...level, entities: level.entities.filter((e) => e.x !== x || e.y !== y) };
}

describe('pilot level 53 Delta wrong branches', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it.each(WRONG_BRANCHES)('$name: the branch is reached and no state of it can win', ({ prefix, moves, at, chipsLeft, blocks, states }) => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, prefix));
    play(engine, moves);
    expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe(at);
    expect(engine.getChipsRemaining()).toBe(chipsLeft);
    expect(blockCells(engine)).toEqual(blocks);
    const graph = explore(engine);
    expect(graph.states).toBe(states);
    expect(graph.expanded).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(states);
  }, PROOF_TIMEOUT_MS);

  it('bridges the island water with the near block in the decisive mistake: the bridge alone is not enough', () => {
    const engine = engineFor(levelById(LEVEL_ID));
    play(engine, 'SWSEEE');
    const [x, y] = CELLS.islandWater;
    expect(engine.getTerrain()[y][x]).toBe('dirt');
  });

  it('wins in 19 final moves once the bridge is built, the pocket chip taken and the north exit closed (positive control, the stored way)', () => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, NORTH_EXIT_CLOSED_AT));
    const graph = explore(engine, true);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(STORED_SAFE_WIN - NORTH_EXIT_CLOSED_AT);
  }, PROOF_TIMEOUT_MS);

  it.each([
    { name: 'near block', run: (l: CompiledLevel) => withoutBlock(l, CELLS.nearBlock), states: 2243 },
    { name: 'far block', run: (l: CompiledLevel) => withoutBlock(l, CELLS.farBlock), states: 5649 },
    { name: 'ring (its head walled)', run: (l: CompiledLevel) => withTerrain(l, [CELLS.ringHead], 'wall'), states: 41118 },
    { name: 'wall east of pad B (opened to floor)', run: (l: CompiledLevel) => withTerrain(l, [CELLS.padBEast], 'floor'), states: 31504 }
  ])('has no win without the $name: it is needed', ({ run, states }) => {
    const graph = explore(engineFor(run(levelById(LEVEL_ID))));
    expect(graph.states).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(graph.states);
  }, PROOF_TIMEOUT_MS);

  it('needs the basin under pad A: walled, a player walking south into pad B comes out on the ring end, rides into pad A and out onto the bridge, so a win needs no block on the north exit and the near block is not even needed (a win in 42 moves)', () => {
    const level = withoutBlock(withTerrain(levelById(LEVEL_ID), [CELLS.basin], 'wall'), CELLS.nearBlock);
    const graph = explore(engineFor(level), true);
    expect(graph.states).toBe(2304);
    expect(graph.canWin).toBe(1956);
    expect(graph.shortestWin).toBe(42);
  }, PROOF_TIMEOUT_MS);
});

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

const LEVEL_ID = 'epoxy_p_58';
const STORED_WIN = 48;
/** Stored actions: after 7 the player stands on the plate, after 24 the first block rests on it, after 38 the second block has filled the water. */
const BLOCK_ON_PLATE = 24;
const WATER_FILLED = 38;

type Cell = readonly [number, number];

const CELLS = {
  door: [9, 5],
  water: [7, 5],
  plate: [1, 1],
  nook: [2, 1]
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

function withTerrain(level: CompiledLevel, cells: readonly Cell[], id: string): CompiledLevel {
  const terrain = level.terrain.map((row) => [...row]);
  for (const [x, y] of cells) terrain[y][x] = id;
  return { ...level, terrain };
}

function blocksAt(engine: GameEngine): string[] {
  return engine
    .getEntities()
    .filter((e) => e.kind === 'block')
    .map((e) => `${e.x},${e.y}`)
    .sort();
}

function playerAt(engine: GameEngine): string {
  return `${engine.getPlayer().x},${engine.getPlayer().y}`;
}

function terrainNow(engine: GameEngine, [x, y]: Cell): string {
  return engine.getTerrain()[y][x];
}

interface WrongBranch {
  name: string;
  /** Stored actions played first. */
  prefix: number;
  /** Then these moves. */
  moves: string;
  at: string;
  blocks: string[];
  /** Settled states of the whole branch, none of which can win. */
  states: number;
}

/**
 * Only the block beside the start can ever reach the lane and the plate: the other one waits in a pocket whose only way out
 * is east along the corridor. So the plate block is also the block nearest the water, and pushing it east spends the one
 * thing that could hold the door. And the chip in the nook beside the plate must be taken by hand, from the plate, before the block goes up the lane.
 */
const WRONG_BRANCHES: WrongBranch[] = [
  {
    name: 'pushing the plate block into the lane head before the nook chip is taken: the lane is then blocked for good, since it can only be pushed up to the plate',
    prefix: 0,
    moves: 'NW',
    at: '2,5',
    blocks: ['1,5', '6,4'],
    states: 1363
  },
  {
    name: 'pushing the plate block one cell east off the lane head: it can no longer be pushed back west to the lane',
    prefix: 0,
    moves: 'WWNE',
    at: '2,5',
    blocks: ['3,5', '6,4'],
    states: 1561
  },
  {
    name: 'pushing the plate block east along the corridor into the water: the water is filled, nothing is left to weigh the plate',
    prefix: 0,
    moves: 'WWNEEEEE',
    at: '6,5',
    blocks: ['6,4'],
    states: 1200
  },
  {
    name: 'pushing the pocket block up into the corner of its pocket after the plate is held: it can neither fall back nor go east',
    prefix: BLOCK_ON_PLATE,
    moves: 'SSSEEEEEN',
    at: '6,4',
    blocks: ['1,1', '6,3'],
    states: 84
  }
];

describe('pilot level 58 Dead Weight wrong branches', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it.each(WRONG_BRANCHES)('$name: the branch is reached and no state of it can win', ({ prefix, moves, at, blocks, states }) => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, prefix));
    play(engine, moves);
    expect(playerAt(engine)).toBe(at);
    expect(engine.getPlayer().alive).toBe(true);
    expect(blocksAt(engine)).toEqual([...blocks].sort());
    const graph = explore(engine);
    expect(graph.states).toBe(states);
    expect(graph.expanded).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(states);
  }, PROOF_TIMEOUT_MS);

  it('leaves the door shut in plain view when the plate block is spent on the water: the water is filled, the plate is bare, the door is closed, and the other block cannot go on over the filled water', () => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, 'WWNEEEEE');
    expect(terrainNow(engine, CELLS.water)).not.toBe('water');
    expect(terrainNow(engine, CELLS.plate)).toBe('pressure_plate_red');
    expect(blocksAt(engine)).toEqual(['6,4']);
    expect(terrainNow(engine, CELLS.door)).toBe('hold_door_red_closed');
    // The pocket block is brought down onto the corridor row: a block cannot be pushed onto filled water, so it stays at the edge.
    play(engine, 'WNNESWS');
    expect(blocksAt(engine)).toEqual(['6,5']);
    expect(playerAt(engine)).toBe('5,5');
    expect(engine.attemptPlayerMove('E')).toBe(false);
    expect(blocksAt(engine)).toEqual(['6,5']);
    expect(terrainNow(engine, CELLS.door)).toBe('hold_door_red_closed');
    // The player could stand on the plate to open the door, but then he is not the one walking through it: no state of the branch wins.
    expect(explore(engine).canWin).toBe(0);
  }, PROOF_TIMEOUT_MS);

  it('needs the nook chip: with it taken off the board, pushing the plate block into the lane head is no longer lost', () => {
    const level = levelById(LEVEL_ID);
    const items = level.items.map((row) => [...row]);
    items[CELLS.nook[1]][CELLS.nook[0]] = null;
    const engine = engineFor({ ...level, items, chipsRequired: level.chipsRequired - 1 });
    play(engine, 'NW');
    expect(blocksAt(engine)).toEqual(['1,5', '6,4']);
    expect(explore(engine).canWin).toBeGreaterThan(0);
  }, PROOF_TIMEOUT_MS);

  it('needs the door: as plain floor, spending the plate block on the water is no longer lost, and neither is pushing it one cell east', () => {
    const level = withTerrain(levelById(LEVEL_ID), [CELLS.door], 'floor');
    for (const moves of ['WWNEEEEE', 'WWNE']) {
      const engine = engineFor(level);
      play(engine, moves);
      expect(explore(engine).canWin, moves).toBeGreaterThan(0);
    }
  }, PROOF_TIMEOUT_MS);

  it('has no win at all with the plate as plain floor, so the east branches are lost by the plate and the door together', () => {
    const level = withTerrain(levelById(LEVEL_ID), [CELLS.plate], 'floor');
    expect(explore(engineFor(level)).canWin).toBe(0);
  }, PROOF_TIMEOUT_MS);

  it('wins in the stored number of actions from the start, from the plate held, and from the water filled (positive controls)', () => {
    const level = levelById(LEVEL_ID);
    expect(explore(engineFor(level), true).shortestWin).toBe(STORED_WIN);
    const held = engineFor(level);
    play(held, (level.solution ?? '').slice(0, BLOCK_ON_PLATE));
    expect(blocksAt(held)).toEqual(['1,1', '6,4']);
    expect(explore(held, true).shortestWin).toBe(STORED_WIN - BLOCK_ON_PLATE);
    const filled = engineFor(level);
    play(filled, (level.solution ?? '').slice(0, WATER_FILLED));
    expect(blocksAt(filled)).toEqual(['1,1']);
    expect(terrainNow(filled, CELLS.water)).not.toBe('water');
    const graph = explore(filled, true);
    expect(graph.shortestWin).toBe(STORED_WIN - WATER_FILLED);
    expect(graph.dead).toBe(0);
  }, PROOF_TIMEOUT_MS);
});

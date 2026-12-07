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

/** Ceiling of each exhaustive pass: the whole graph holds about 63,000 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const ICE_LEVEL = 'epoxy_p_44';

/** The lane is row 6. The lake is two cells: the water X, then the fire F. */
const LANE_ROW = 6;
const WATER_X = 15;
/** The shaft block waits above X, and the nook is the one cell under it. */
const SHAFT_BLOCK = { type: 'ice_block', x: WATER_X, y: 2 };
const NOOK = { x: WATER_X, y: LANE_ROW + 1 };
const DIRT_BLOCK = { type: 'dirt_block', x: 3, y: LANE_ROW };
const LANE_ICE_BLOCK = { type: 'ice_block', x: 10, y: LANE_ROW };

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

const LANE_ICE_BLOCK_TYPE = LANE_ICE_BLOCK.type;

/** The moves of a mistake, found by an exhaustive search for the first state that shows it. */
interface WrongBranch {
  name: string;
  moves: string;
  /** True when the engine shows the mistake: the branch has really been reached. */
  reached: (engine: GameEngine) => boolean;
  /** Reachable states of the branch, none of which can still win. */
  states: number;
}

const hasBlock = (engine: GameEngine, type: string, x: number, y: number): boolean =>
  engine.getEntities().some((b) => b.type === type && b.x === x && b.y === y);

const laneTerrain = (engine: GameEngine, x: number): string => engine.getTerrain()[LANE_ROW][x];

/** From the start tile: down the west column to the lane, along the lane to the ice, and push it east into the water. */
const NEAR_ICE_FIRST = 'SSSSEEESEEEEEEEEEE';
/** From there: the way round to the shaft top, then the four pushes that drop the shaft ice. */
const AFTER_NEAR_ICE = 'WWWWWWWWWWNWWWNNNNEEEEEEEEEEEEEESSSS';

const WRONG_BRANCHES: WrongBranch[] = [
  {
    name: 'near ice first: the lane ice paves the water before the shaft ice falls',
    moves: NEAR_ICE_FIRST,
    reached: (e) => laneTerrain(e, WATER_X) === 'ice' && hasBlock(e, SHAFT_BLOCK.type, SHAFT_BLOCK.x, SHAFT_BLOCK.y) && !hasBlock(e, LANE_ICE_BLOCK_TYPE, LANE_ICE_BLOCK.x, LANE_ICE_BLOCK.y),
    states: 11469
  },
  {
    name: 'the nook overshoot: the shaft ice slides over the paved water into the nook',
    moves: NEAR_ICE_FIRST + AFTER_NEAR_ICE,
    reached: (e) => hasBlock(e, 'ice_block', NOOK.x, NOOK.y) && laneTerrain(e, WATER_X) === 'ice',
    states: 2440
  },
  {
    name: 'dirt into the west corner: the dirt is pushed away from the lake and stays there',
    moves: 'SSSSEEESWW',
    reached: (e) => hasBlock(e, DIRT_BLOCK.type, 1, LANE_ROW),
    states: 10005
  }
];

/** Which block is taken away, by its place in the entity list, and the states left without it. */
const BLOCK_REMOVALS = [
  { name: 'the shaft ice block', index: 0, states: 12700 },
  { name: 'the dirt block', index: 1, states: 11670 },
  { name: 'the lane ice block', index: 2, states: 13181 }
];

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

describe('pilot level 44 Black Ice wrong branches', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it.each(WRONG_BRANCHES)('$name: the branch is reached and no state of it can win', ({ moves, reached, states }) => {
    const engine = engineAfter(levelById(ICE_LEVEL), moves);
    expect(reached(engine)).toBe(true);
    const graph = explore(engine);
    expect(graph.states).toBe(states);
    expect(graph.states).toBeGreaterThan(0);
    expect(graph.expanded).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(states);
  }, PROOF_TIMEOUT_MS);

  it('shows the slide of the nook overshoot: the shaft ice is above the paved water one push earlier and in the nook after it', () => {
    const level = levelById(ICE_LEVEL);
    const moves = NEAR_ICE_FIRST + AFTER_NEAR_ICE;
    expect(hasBlock(engineAfter(level, moves.slice(0, -1)), 'ice_block', WATER_X, LANE_ROW - 1)).toBe(true);
    const slid = engineAfter(level, moves);
    expect(hasBlock(slid, 'ice_block', NOOK.x, NOOK.y)).toBe(true);
    expect(hasBlock(slid, 'ice_block', WATER_X, LANE_ROW)).toBe(false);
  });

  it.each(BLOCK_REMOVALS)('has no win once $name is taken away: the budget has no slack', ({ index, states }) => {
    const level = levelById(ICE_LEVEL);
    expect(level.entities.length).toBeGreaterThan(index);
    const poorer: CompiledLevel = { ...level, entities: level.entities.filter((_, i) => i !== index) };
    const graph = explore(engineFor(poorer));
    expect(graph.states).toBe(states);
    expect(graph.states).toBeGreaterThan(0);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(states);
  }, PROOF_TIMEOUT_MS);
});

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

const FREIGHT_LEVEL = 'epoxy_p_49';
const PROVEN_SHORTEST_WIN = 48;
/** Stored actions: the push onto the key lane is the 6th, and the player is back in the bay on the push cell of the decoy lane after the 17th. */
const PUSH_KEY_LANE_AT = 6;
const BACK_IN_BAY_AT = 17;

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
    name: 'the second block pushed up the bay and onto the decoy lane, the nearest one: the key water and the chip water cannot both be bridged any more',
    prefix: 0,
    moves: 'NENNNWNE',
    at: '4,3',
    chipsLeft: 2,
    states: 2562
  },
  {
    name: 'the decoy lane ridden into the strip once it is bridged: the door is locked from inside and the lane never comes back',
    prefix: 0,
    moves: 'NENNNWNEE',
    at: '7,2',
    chipsLeft: 2,
    states: 38
  },
  {
    name: 'the last block sent down the decoy lane after the key is in hand and the strip chip is taken: the chip water stays unbridged',
    prefix: BACK_IN_BAY_AT,
    moves: 'SSWWSSEENNNWNE',
    at: '4,3',
    chipsLeft: 1,
    states: 174
  },
  {
    name: 'the second block sent down the key lane that the first one already bridged: it stops on the last lane cell and the chip water stays unbridged',
    prefix: PUSH_KEY_LANE_AT,
    moves: 'WWSSEENSWWNNEE',
    at: '4,5',
    chipsLeft: 2,
    states: 46
  }
];

/** First cell of every lane that the win needs, the decoy lane left out. */
const REQUIRED_LANE_FIRST_CELLS = {
  'key lane': [5, 5],
  'chip lane': [5, 7],
  'key niche back to the strip': [9, 8],
  'chip niche back to the strip': [6, 11]
} as const;
const DECOY_FIRST_CELL = [5, 3] as const;
const DOOR_CELL = [4, 2] as const;
const KEY_CELL = [8, 8] as const;
const BLOCK_CELLS = { first: [3, 5], second: [4, 6] } as const;

function withoutCell(level: CompiledLevel, [x, y]: readonly [number, number]): CompiledLevel {
  const terrain = level.terrain.map((row) => [...row]);
  terrain[y][x] = 'wall';
  return { ...level, terrain };
}

function withTerrain(level: CompiledLevel, [x, y]: readonly [number, number], id: string): CompiledLevel {
  const terrain = level.terrain.map((row) => [...row]);
  terrain[y][x] = id;
  return { ...level, terrain };
}

function withoutItem(level: CompiledLevel, [x, y]: readonly [number, number]): CompiledLevel {
  const items = level.items.map((row) => [...row]);
  items[y][x] = null;
  return { ...level, items };
}

function withoutBlock(level: CompiledLevel, [x, y]: readonly [number, number]): CompiledLevel {
  const entities = level.entities.filter((e) => !(e.x === x && e.y === y));
  expect(entities).toHaveLength(level.entities.length - 1);
  return { ...level, entities };
}

describe('pilot level 49 Freight wrong branches', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it.each(WRONG_BRANCHES)('$name: the branch is reached and no state of it can win', ({ prefix, moves, at, chipsLeft, states }) => {
    const level = levelById(FREIGHT_LEVEL);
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

  it('wins when each block goes to a lane the win needs: the key lane first and the chip lane second (positive control, the stored way)', () => {
    const level = levelById(FREIGHT_LEVEL);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, PUSH_KEY_LANE_AT));
    const graph = explore(engine, true);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN - PUSH_KEY_LANE_AT);
  }, PROOF_TIMEOUT_MS);

  it.each([
    { name: 'first block', cell: BLOCK_CELLS.first },
    { name: 'second block', cell: BLOCK_CELLS.second }
  ])('has no win without the $name: two waters need two blocks, so each block is needed', ({ cell }) => {
    const graph = explore(engineFor(withoutBlock(levelById(FREIGHT_LEVEL), cell)));
    expect(graph.states).toBeGreaterThan(0);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(graph.states);
  }, PROOF_TIMEOUT_MS);

  it.each(Object.entries(REQUIRED_LANE_FIRST_CELLS))('has no win once the %s is walled in: the lane is needed', (_name, cell) => {
    const graph = explore(engineFor(withoutCell(levelById(FREIGHT_LEVEL), cell)));
    expect(graph.states).toBeGreaterThan(0);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(graph.states);
  }, PROOF_TIMEOUT_MS);

  it('has no win without the key, and none with the door walled in: the key and the door are needed', () => {
    const noKey = explore(engineFor(withoutItem(levelById(FREIGHT_LEVEL), KEY_CELL)));
    expect(noKey.states).toBeGreaterThan(0);
    expect(noKey.canWin).toBe(0);
    const walled = explore(engineFor(withoutCell(levelById(FREIGHT_LEVEL), DOOR_CELL)));
    expect(walled.states).toBeGreaterThan(0);
    expect(walled.canWin).toBe(0);
  }, PROOF_TIMEOUT_MS);

  it('keeps its win with the decoy lane walled in: that lane is never used by the stored solution and only makes the wrong branch possible', () => {
    const graph = explore(engineFor(withoutCell(levelById(FREIGHT_LEVEL), DECOY_FIRST_CELL)), true);
    expect(graph.states).toBe(11607);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN);
  }, PROOF_TIMEOUT_MS);

  it('needs the door to make the decoy lane wrong: with the door a plain floor the decoy lane wins in 35 moves', () => {
    const graph = explore(engineFor(withTerrain(levelById(FREIGHT_LEVEL), DOOR_CELL, 'floor')), true);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(35);
  }, PROOF_TIMEOUT_MS);
});

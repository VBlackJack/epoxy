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

const LEVEL_ID = 'epoxy_p_52';
const PROVEN_SHORTEST_WIN = 43;
/** Stored actions: after 16 moves the player holds chip 1 and the green key at (1,1); after 29 moves chip 2 at (16,8); after 39 moves back on hint (2,5). */
const AFTER_WING_1_AT = 16;
const ON_CHIP_2_AT = 29;
const BACK_AT_HINT_AT = 39;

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
  prefix: number;
  moves: string;
  at: string;
  chipsLeft: number;
  states: number;
}

const WRONG_BRANCHES: WrongBranch[] = [
  {
    name: 'taking the middle double-transfer lane straight from the start: lands at the third chip with both wing chips still unreachable',
    prefix: 0,
    moves: 'EE',
    at: '5,11',
    chipsLeft: 2,
    states: 4
  },
  {
    name: 'taking the south red lane before getting the green key, collecting chip 2 and leaving by the open south lane: lands at the socket room without chips 1 and 3',
    prefix: 0,
    moves: 'WSSSSEEENEESSSS',
    at: '3,11',
    chipsLeft: 2,
    states: 2
  },
  {
    name: 'taking the middle double-transfer lane after wing 1, skipping wing 2: lands at the third chip with chip 2 left behind',
    prefix: AFTER_WING_1_AT,
    moves: 'SSSSEE',
    at: '5,11',
    chipsLeft: 1,
    states: 10
  },
  {
    name: 'skipping the green door in wing 2 even with the key in hand, taking the open south lane instead: lands at the socket room with chip 3 unreachable',
    prefix: ON_CHIP_2_AT,
    moves: 'ESSSS',
    at: '3,11',
    chipsLeft: 1,
    states: 4
  }
];

const CELLS = {
  bluePad1: [5, 3],
  bluePad2: [11, 3],
  redPad1: [5, 9],
  redPad2: [11, 9],
  doorGreen: [14, 10],
  socketCell: [2, 11]
} as const satisfies Record<string, Cell>;

const ITEMS = {
  keyGreen: [17, 3],
  chip1: [16, 2],
  chip2: [16, 8],
  chip3: [5, 11]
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

describe('pilot level 52 Connection wrong branches', () => {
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

  it('wins in four final moves once back on the hint tile with wings 1 and 2 cleared (positive control, the stored way)', () => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, BACK_AT_HINT_AT));
    const graph = explore(engine, true);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN - BACK_AT_HINT_AT);
  }, PROOF_TIMEOUT_MS);

  it.each([
    { name: 'first blue pad', run: (l: CompiledLevel) => withTerrain(l, [CELLS.bluePad1], 'wall'), states: 107 },
    { name: 'second blue pad', run: (l: CompiledLevel) => withTerrain(l, [CELLS.bluePad2], 'wall'), states: 103 },
    { name: 'first red pad', run: (l: CompiledLevel) => withTerrain(l, [CELLS.redPad1], 'wall'), states: 9032 },
    { name: 'second red pad', run: (l: CompiledLevel) => withTerrain(l, [CELLS.redPad2], 'wall'), states: 3866 },
    { name: 'green door (walled in)', run: (l: CompiledLevel) => withTerrain(l, [CELLS.doorGreen], 'wall'), states: 7046 },
    { name: 'socket (walled in)', run: (l: CompiledLevel) => withTerrain(l, [CELLS.socketCell], 'wall'), states: 21632 },
    { name: 'green key', run: (l: CompiledLevel) => withoutItem(l, ITEMS.keyGreen), states: 259 },
    { name: 'wing 1 chip', run: (l: CompiledLevel) => withoutItem(l, ITEMS.chip1), states: 11125 },
    { name: 'wing 2 chip', run: (l: CompiledLevel) => withoutItem(l, ITEMS.chip2), states: 12906 },
    { name: 'third chip', run: (l: CompiledLevel) => withoutItem(l, ITEMS.chip3), states: 21254 }
  ])('has no win without the $name: it is needed', ({ run, states }) => {
    const graph = explore(engineFor(run(levelById(LEVEL_ID))));
    expect(graph.states).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(graph.states);
  }, PROOF_TIMEOUT_MS);

  it('needs the green door to require wing 1 first: with the door turned to plain floor a win skips the key and takes 41 moves', () => {
    const graph = explore(engineFor(withTerrain(levelById(LEVEL_ID), [CELLS.doorGreen], 'floor')), true);
    expect(graph.states).toBe(14818);
    expect(graph.canWin).toBe(14116);
    expect(graph.shortestWin).toBe(41);
  }, PROOF_TIMEOUT_MS);
});

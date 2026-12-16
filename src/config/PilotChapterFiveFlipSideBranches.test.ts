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

const LEVEL_ID = 'epoxy_p_56';
const STORED_WIN = 40;
/**
 * Stored actions: after 5 the player is in the hall, after 8 he holds the east chip of the wing, after 11 both chips of
 * the wing, after 20 he stands on the button, and after 21 the lane has put him in the hall.
 */
const IN_HALL = 5;
const EAST_CHIP = 8;
const ON_BUTTON = 20;
const PAST_LANE = 21;

type Cell = readonly [number, number];

const CELLS = {
  buttonWall: [3, 4],
  wingWall: [8, 2],
  lane: [5, 5]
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
    name: 'pressing the button at once, from the start room (the decisive mistake): the wall of the chip wing shuts behind the lane and both chips of the wing are out of reach for good',
    prefix: 0,
    moves: 'SSE',
    at: '8,5',
    chipsLeft: 3,
    states: 82
  },
  {
    name: 'pressing it after the east chip of the wing only: the west chip is left behind the shut wall',
    prefix: EAST_CHIP,
    moves: 'WSSWWWWWSSE',
    at: '8,5',
    chipsLeft: 2,
    states: 82
  },
  {
    name: 'pressing it after the west chip of the wing only: the east chip is left behind the shut wall',
    prefix: IN_HALL,
    moves: 'NNWESSWWWWWSSE',
    at: '8,5',
    chipsLeft: 2,
    states: 82
  }
];

describe('pilot level 56 Flip Side wrong branches', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it.each(WRONG_BRANCHES)('$name: the branch is reached and no state of it can win', ({ prefix, moves, at, chipsLeft, states }) => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, prefix));
    play(engine, moves);
    expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe(at);
    expect(engine.getPlayer().alive).toBe(true);
    expect(engine.getChipsRemaining()).toBe(chipsLeft);
    const graph = explore(engine);
    expect(graph.states).toBe(states);
    expect(graph.expanded).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(states);
  }, PROOF_TIMEOUT_MS);

  it('wins in 19 final actions from the hall with the wing emptied and the walls flipped (positive control, the stored way)', () => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, PAST_LANE));
    expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe('8,5');
    expect(engine.getChipsRemaining()).toBe(1);
    const graph = explore(engine, true);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(STORED_WIN - PAST_LANE);
  }, PROOF_TIMEOUT_MS);

  it('wins in the stored number of actions from the start, and from the button with the wing emptied (positive control)', () => {
    const level = levelById(LEVEL_ID);
    expect(explore(engineFor(level), true).shortestWin).toBe(STORED_WIN);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, ON_BUTTON));
    expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe('3,5');
    expect(explore(engine, true).shortestWin).toBe(STORED_WIN - ON_BUTTON);
  }, PROOF_TIMEOUT_MS);

  it('needs the wall of the chip wing: as plain floor, pressing at once is no longer lost, the player walks back to the wing from the hall', () => {
    const level = withTerrain(levelById(LEVEL_ID), [CELLS.wingWall], 'floor');
    const engine = engineFor(level);
    play(engine, 'SSE');
    expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe('8,5');
    expect(explore(engine).canWin).toBeGreaterThan(0);
  }, PROOF_TIMEOUT_MS);

  it('needs the wall beside the button: as plain floor, the player steps back off the button and presses again, so pressing at once is no longer lost', () => {
    const level = withTerrain(levelById(LEVEL_ID), [CELLS.buttonWall], 'floor');
    const engine = engineFor(level);
    play(engine, 'SS');
    expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe('3,5');
    expect(explore(engine).canWin).toBeGreaterThan(0);
  }, PROOF_TIMEOUT_MS);

  it('needs the lane to be a force floor: as plain floor, the player walks back west from the hall onto the button, so pressing at once is no longer lost', () => {
    const lane = [4, 5, 6, 7].map((x) => [x, 5] as Cell);
    const level = withTerrain(levelById(LEVEL_ID), lane, 'floor');
    const engine = engineFor(level);
    play(engine, 'SSEEEEE');
    expect(explore(engine).canWin).toBeGreaterThan(0);
  }, PROOF_TIMEOUT_MS);
});

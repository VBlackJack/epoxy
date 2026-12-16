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

const LEVEL_ID = 'epoxy_p_57';
const STORED_WIN = 39;
/**
 * Stored actions: after 8 the player stands on the button by hand (the first press), after 18 he holds the north chip,
 * after 22 he has pushed the block down onto the corridor row with the walls flipped, after 29 the block rests on the button.
 */
const ON_BUTTON = 8;
const NORTH_CHIP = 18;
const BLOCK_IN_CORRIDOR = 22;
const BLOCK_PARKED = 29;

type Cell = readonly [number, number];

const CELLS = {
  gate: [8, 5],
  button: [7, 5],
  chipWall: [1, 2]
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

interface WrongBranch {
  name: string;
  /** Stored actions played first. */
  prefix: number;
  /** Then these moves. */
  moves: string;
  at: string;
  block: string;
  /** Settled states of the whole branch, none of which can win. */
  states: number;
}

/**
 * The block may only enter the corridor while the walls are flipped (an odd number of presses by hand): its own arrival on
 * the button is the press that opens the gate again. Entering with the walls as they started, it parks on the button and
 * shuts the gate in front of itself, and nobody can press the button any more.
 */
const WRONG_BRANCHES: WrongBranch[] = [
  {
    name: 'pushing the block into the corridor at once, with no press by hand (the walls as they started)',
    prefix: 0,
    moves: 'ES',
    at: '2,4',
    block: '2,5',
    states: 163
  },
  {
    name: 'pressing the button a second time by hand after the north chip, then pushing the block into the corridor (an even number of presses)',
    prefix: NORTH_CHIP,
    moves: 'SSSSEEEEEEWWWWWWNNES',
    at: '2,4',
    block: '2,5',
    states: 129
  },
  {
    name: 'pushing the block up into the start room instead of down: it is wedged beside the start for good',
    prefix: 0,
    moves: 'SSEN',
    at: '2,4',
    block: '2,3',
    states: 156
  }
];

describe('pilot level 57 Proxy wrong branches', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it.each(WRONG_BRANCHES)('$name: the branch is reached and no state of it can win', ({ prefix, moves, at, block, states }) => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, prefix));
    play(engine, moves);
    expect(playerAt(engine)).toBe(at);
    expect(engine.getPlayer().alive).toBe(true);
    expect(blocksAt(engine)).toEqual([block]);
    const graph = explore(engine);
    expect(graph.states).toBe(states);
    expect(graph.expanded).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(states);
  }, PROOF_TIMEOUT_MS);

  it.each([
    { name: 'no press by hand', prefix: 0, moves: 'ESWSEEEEE' },
    { name: 'two presses by hand', prefix: NORTH_CHIP, moves: 'SSSSEEEEEEWWWWWWNNESWSEEEEE' }
  ])('plugs the passage for good when the block parks on the button after $name: the gate is shut in front of it and the button is under it', ({ prefix, moves }) => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, prefix));
    play(engine, moves);
    expect(blocksAt(engine)).toEqual([`${CELLS.button[0]},${CELLS.button[1]}`]);
    expect(engine.getTerrain()[CELLS.gate[1]][CELLS.gate[0]]).toBe('toggle_wall_closed');
    expect(engine.attemptPlayerMove('E')).toBe(false);
    expect(blocksAt(engine)).toEqual([`${CELLS.button[0]},${CELLS.button[1]}`]);
    expect(explore(engine).canWin).toBe(0);
  }, PROOF_TIMEOUT_MS);

  it('parks the block on the button with the gate open after one press by hand (positive control, the stored way)', () => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, BLOCK_PARKED));
    expect(blocksAt(engine)).toEqual([`${CELLS.button[0]},${CELLS.button[1]}`]);
    expect(engine.getTerrain()[CELLS.gate[1]][CELLS.gate[0]]).toBe('toggle_wall_open');
    expect(explore(engine).canWin).toBeGreaterThan(0);
  }, PROOF_TIMEOUT_MS);

  it('wins in the stored number of actions from the start, from the button with the first press done, and from the block in the corridor (positive controls)', () => {
    const level = levelById(LEVEL_ID);
    expect(explore(engineFor(level), true).shortestWin).toBe(STORED_WIN);
    const onButton = engineFor(level);
    play(onButton, (level.solution ?? '').slice(0, ON_BUTTON));
    expect(playerAt(onButton)).toBe('7,5');
    expect(explore(onButton, true).shortestWin).toBe(STORED_WIN - ON_BUTTON);
    const inCorridor = engineFor(level);
    play(inCorridor, (level.solution ?? '').slice(0, BLOCK_IN_CORRIDOR));
    expect(blocksAt(inCorridor)).toEqual(['2,5']);
    expect(explore(inCorridor, true).shortestWin).toBe(STORED_WIN - BLOCK_IN_CORRIDOR);
  }, PROOF_TIMEOUT_MS);

  it('needs the gate: as plain floor, pushing the block in at once is no longer lost, the block simply crosses the button', () => {
    const level = withTerrain(levelById(LEVEL_ID), [CELLS.gate], 'floor');
    const engine = engineFor(level);
    play(engine, 'ES');
    expect(blocksAt(engine)).toEqual(['2,5']);
    expect(explore(engine).canWin).toBeGreaterThan(0);
  }, PROOF_TIMEOUT_MS);

  it('owes nothing to the wall over the north chip: as plain floor, pushing the block in at once is still lost, because the gate and the button alone make it so', () => {
    const level = withTerrain(levelById(LEVEL_ID), [CELLS.chipWall], 'floor');
    const engine = engineFor(level);
    play(engine, 'ES');
    expect(blocksAt(engine)).toEqual(['2,5']);
    const graph = explore(engine);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(graph.states);
    expect(explore(engineFor(level), true).shortestWin).toBeLessThanOrEqual(STORED_WIN);
  }, PROOF_TIMEOUT_MS);
});

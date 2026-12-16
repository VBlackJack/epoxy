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

const LEVEL_ID = 'epoxy_p_59';
const STORED_WIN = 44;
/**
 * Stored actions: after 2 the rider has been pushed onto the lane and the player stands on the near red plate; after 8 he is
 * at the foot of the column, in the room; after 21 the weight rests on the near red plate; after 36 he stands on the far red plate.
 */
const RIDER_PUSHED = 2;
const IN_ROOM = 8;
const WEIGHT_ON_PLATE = 21;

type Cell = readonly [number, number];

const CELLS = {
  nearPlate: [3, 1],
  farPlate: [8, 8],
  redDoor: [9, 8],
  blueDoor: [3, 5],
  bluePlate: [10, 1]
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
  /** Whether the far red plate is weighed, the near red plate is weighed, and the red door is open, once the branch is entered. */
  state: { far: boolean; near: boolean; door: 'hold_door_red_closed' | 'hold_door_red_open' };
  /** Settled states of the whole branch, none of which can win. */
  states: number;
}

/**
 * Every wrong turn comes after both rules have been shown (the rider has gone to the blue plate by move 2, the red door has
 * stayed shut under one red plate from the start), and each leaves the weight where it can no longer hold the near red plate.
 */
const WRONG_BRANCHES: WrongBranch[] = [
  {
    name: 'pushing the weight east into the corridor onto the far red plate, the one beside the red door that the hint names: the red door stays shut under one plate and the weight cannot be pushed back',
    prefix: IN_ROOM,
    moves: 'SEEEE',
    at: '7,8',
    blocks: ['10,1', '8,8'],
    state: { far: true, near: false, door: 'hold_door_red_closed' },
    states: 328
  },
  {
    name: 'pushing the weight south into the bottom row of the room: it can only slide along that row and never climbs back to the column',
    prefix: IN_ROOM,
    moves: 'ES',
    at: '4,8',
    blocks: ['10,1', '4,9'],
    state: { far: false, near: false, door: 'hold_door_red_closed' },
    states: 2268
  },
  {
    name: 'pushing the weight west along the room into its west column: it can only slide up and down there and never reaches the column of the plate',
    prefix: IN_ROOM,
    moves: 'EESWWW',
    at: '2,8',
    blocks: ['10,1', '1,8'],
    state: { far: false, near: false, door: 'hold_door_red_closed' },
    states: 984
  },
  {
    name: 'pushing the weight one more time east off the near red plate, from the push cell: it rides the lane up to the rider and the plate is bare for good',
    prefix: WEIGHT_ON_PLATE,
    moves: 'WNE',
    at: '3,1',
    blocks: ['10,1', '9,1'],
    state: { far: false, near: false, door: 'hold_door_red_closed' },
    states: 344
  },
  {
    name: 'stepping east onto the lane after the push: the lane carries the player to its end behind the rider, a sealed pocket with no way back',
    prefix: RIDER_PUSHED,
    moves: 'E',
    at: '9,1',
    blocks: ['10,1', '4,8'],
    state: { far: false, near: false, door: 'hold_door_red_closed' },
    states: 3
  }
];

describe('pilot level 59 Hands Full wrong branches', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it.each(WRONG_BRANCHES)('$name: the branch is reached, in plain view, and no state of it can win', ({ prefix, moves, at, blocks, state, states }) => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, prefix));
    play(engine, moves);
    expect(playerAt(engine)).toBe(at);
    expect(engine.getPlayer().alive).toBe(true);
    expect(blocksAt(engine)).toEqual([...blocks].sort());
    expect(blocksAt(engine).includes('8,8')).toBe(state.far);
    expect(blocksAt(engine).includes('3,1')).toBe(state.near);
    expect(terrainNow(engine, CELLS.redDoor)).toBe(state.door);
    expect(terrainNow(engine, CELLS.blueDoor)).toBe('hold_door_blue_open');
    const graph = explore(engine);
    expect(graph.states).toBe(states);
    expect(graph.expanded).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(states);
  }, PROOF_TIMEOUT_MS);

  it('lets nothing be lost before both rules are shown: every state reached while the rider is still on the near plate (the blue door still shut) can win', () => {
    let before = 0;
    let lostBefore = 0;
    const graph = exploreStateGraph(engineFor(levelById(LEVEL_ID)), {
      stateCap: STATE_CAP,
      allowDrops: true,
      onResolved: (engine, canWin) => {
        if (terrainNow(engine, CELLS.blueDoor) !== 'hold_door_blue_closed') return;
        before++;
        if (!canWin) lostBefore++;
      }
    });
    expect(graph.states).toBeGreaterThan(before);
    expect(before).toBeGreaterThan(0);
    expect(lostBefore).toBe(0);
  }, PROOF_TIMEOUT_MS);

  it('is not lost to push the weight west to the foot of the column and up it onto the near plate: that is the stored way (positive control)', () => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, IN_ROOM));
    play(engine, 'EESW');
    expect(blocksAt(engine)).toEqual(['10,1', '3,8']);
    const graph = explore(engine, true);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(STORED_WIN - IN_ROOM - 4);
  }, PROOF_TIMEOUT_MS);

  it('is lost only by the AND: with the near red plate as plain floor the far plate alone opens the door, so the push too far is no longer lost', () => {
    const stored = levelById(LEVEL_ID);
    const level = withTerrain(stored, [CELLS.nearPlate], 'floor');
    const engine = engineFor(level);
    play(engine, `${(stored.solution ?? '').slice(0, WEIGHT_ON_PLATE)}WNE`);
    expect(blocksAt(engine)).toEqual(['10,1', '9,1']);
    expect(terrainNow(engine, CELLS.redDoor)).toBe('hold_door_red_closed');
    expect(explore(engine).canWin).toBeGreaterThan(0);
  }, PROOF_TIMEOUT_MS);

  it('has no win at all with the blue plate as plain floor, so every branch is lost by the blue door and the red door together', () => {
    const level = withTerrain(levelById(LEVEL_ID), [CELLS.bluePlate], 'floor');
    expect(explore(engineFor(level)).canWin).toBe(0);
  }, PROOF_TIMEOUT_MS);

  it('wins in the stored number of actions from the start, from the rider gone, and from the weight on the near plate (positive controls)', () => {
    const level = levelById(LEVEL_ID);
    expect(explore(engineFor(level), true).shortestWin).toBe(STORED_WIN);
    const ridden = engineFor(level);
    play(ridden, (level.solution ?? '').slice(0, RIDER_PUSHED));
    expect(blocksAt(ridden)).toEqual(['10,1', '4,8']);
    expect(explore(ridden, true).shortestWin).toBe(STORED_WIN - RIDER_PUSHED);
    const held = engineFor(level);
    play(held, (level.solution ?? '').slice(0, WEIGHT_ON_PLATE));
    expect(blocksAt(held)).toEqual(['10,1', '3,1']);
    const graph = explore(held, true);
    expect(graph.shortestWin).toBe(STORED_WIN - WEIGHT_ON_PLATE);
    expect(graph.dead).toBeGreaterThanOrEqual(0);
  }, PROOF_TIMEOUT_MS);
});

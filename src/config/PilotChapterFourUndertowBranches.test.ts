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

const LEVEL_ID = 'epoxy_p_55';
const BLOCK_TYPE = 'dirt_block';
const BOOTS_ITEM = 'boots_force';
const STORED_WIN = 88;
/**
 * Stored actions: after 45 the player is back in the hall with the boots (the near block waiting at the top of the column),
 * after 47 he stands on the pad door before his first jump, after 66 he has come out in the south wing with the boots.
 */
const BACK_IN_HALL = 45;
const AT_PAD_DOOR = 47;
const IN_SOUTH_WING = 66;

type Cell = readonly [number, number];

const CELLS = {
  nearBlock: [5, 11],
  farBlock: [7, 12],
  bootsCell: [2, 1],
  socketLane: [13, 9],
  lureLane: [10, 10],
  roomLanding: [9, 12]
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
  boots: boolean;
  blocks: string[];
  states: number;
}

const WRONG_BRANCHES: WrongBranch[] = [
  {
    name: 'pushing the near block east onto the lane head beside it (which block on the lane, the decisive mistake): it bridges the water, but the far block can never climb the column, so the switch cell is never closed and the south wing never reached',
    prefix: 0,
    moves: 'SESSE',
    at: '5,11',
    chipsLeft: 3,
    boots: false,
    blocks: ['7,12'],
    states: 11856
  },
  {
    name: 'pushing the near block up into pad A as soon as the boots are back (which pad exit first): the switch cell is closed before the north wing, which is never seen again',
    prefix: BACK_IN_HALL,
    moves: 'EN',
    at: '5,10',
    chipsLeft: 2,
    boots: true,
    blocks: ['12,8'],
    states: 1427
  },
  {
    name: 'putting the boots down on the pad door and jumping without them before the end (with or without the boots): the signed socket lane takes the player into the socket room for good',
    prefix: AT_PAD_DOOR,
    moves: 'BE',
    at: '14,9',
    chipsLeft: 2,
    boots: false,
    blocks: ['5,10'],
    states: 3
  },
  {
    name: 'putting the boots down in front of the signed lure lane and riding it into the chip room (where to put the boots down): the room only lets out by the red pads at the foot of the climb, which cannot be climbed without them',
    prefix: IN_SOUTH_WING,
    moves: 'WBW',
    at: '9,10',
    chipsLeft: 0,
    boots: false,
    blocks: ['12,8'],
    states: 10
  },
  {
    name: 'putting the boots down where the player comes out in the south wing and riding down: the foot of the climb is reached without them, for good',
    prefix: IN_SOUTH_WING,
    moves: 'BS',
    at: '12,15',
    chipsLeft: 1,
    boots: false,
    blocks: ['12,8'],
    states: 17
  }
];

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

function withoutBlock(level: CompiledLevel, [x, y]: Cell): CompiledLevel {
  return { ...level, entities: level.entities.filter((e) => e.x !== x || e.y !== y) };
}

describe('pilot level 55 Undertow wrong branches', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it.each(WRONG_BRANCHES)('$name: the branch is reached and no state of it can win', ({ prefix, moves, at, chipsLeft, boots, blocks, states }) => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, prefix));
    play(engine, moves);
    expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe(at);
    expect(engine.getPlayer().alive).toBe(true);
    expect(engine.getChipsRemaining()).toBe(chipsLeft);
    expect(engine.holdsItem(BOOTS_ITEM)).toBe(boots);
    expect(blockCells(engine)).toEqual(blocks);
    const graph = explore(engine);
    expect(graph.states).toBe(states);
    expect(graph.expanded).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(states);
  }, PROOF_TIMEOUT_MS);

  it('wins in 22 final actions from the south wing with the boots, the north wing done and the switch cell closed (positive control, the stored way)', () => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, IN_SOUTH_WING));
    const graph = explore(engine, true);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(STORED_WIN - IN_SOUTH_WING);
  }, PROOF_TIMEOUT_MS);

  it.each([
    { name: 'near block', run: (l: CompiledLevel) => withoutBlock(l, CELLS.nearBlock), states: 2836 },
    { name: 'far block', run: (l: CompiledLevel) => withoutBlock(l, CELLS.farBlock), states: 2956 },
    { name: 'boots', run: (l: CompiledLevel) => withoutItem(l, CELLS.bootsCell), states: 221 },
    { name: 'sign on the socket lane', run: (l: CompiledLevel) => withoutItem(l, CELLS.socketLane), states: 37027 }
  ])('has no win without the $name: it is needed', ({ run, states }) => {
    const graph = explore(engineFor(run(levelById(LEVEL_ID))));
    expect(graph.states).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(graph.states);
  }, PROOF_TIMEOUT_MS);

  it('needs the socket lane to be a force floor: as plain floor, the socket room lets the player walk back into pad B, and an early jump without the boots is no longer lost', () => {
    const level = withTerrain(levelById(LEVEL_ID), [CELLS.socketLane], 'floor');
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, AT_PAD_DOOR));
    play(engine, 'BE');
    expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe('13,9');
    expect(explore(engine).canWin).toBeGreaterThan(0);
  }, PROOF_TIMEOUT_MS);

  it('needs the sign on the chip room landing for the drop at the foot of the climb: without it the player walks into the red pads with the boots on, comes out in the room and back, and the shortest win drops the boots once only', () => {
    const level = withoutItem(levelById(LEVEL_ID), CELLS.roomLanding);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, IN_SOUTH_WING));
    play(engine, 'SSSSSW');
    expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe('9,12');
    expect(engine.holdsItem(BOOTS_ITEM)).toBe(true);
    const graph = explore(engineFor(level), true);
    expect(graph.shortestWin).toBe(87);
  }, PROOF_TIMEOUT_MS);

  it('needs the sign on the lure lane for the lure to tempt a drop: without it the player walks the lane with the boots on into the chip room and back out the same way, and no drop is needed in the south wing', () => {
    const level = withoutItem(levelById(LEVEL_ID), CELLS.lureLane);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, IN_SOUTH_WING));
    play(engine, 'WWW');
    expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe('9,10');
    expect(engine.holdsItem(BOOTS_ITEM)).toBe(true);
    const graph = explore(engineFor(level), true);
    expect(graph.shortestWin).toBe(77);
  }, PROOF_TIMEOUT_MS);
});

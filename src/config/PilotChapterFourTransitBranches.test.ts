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

const LEVEL_ID = 'epoxy_p_54';
const BOOTS_ITEM = 'boots_force';
const STORED_WIN = 40;
/** Stored actions: after 12 the player stands on the pad door with the boots and the hall chip, after 27 at the top of the north wing with the boots, both east wing chips taken. */
const AT_PAD_DOOR = 12;
const AT_NORTH_JUNCTION = 27;

type Cell = readonly [number, number];

const CELLS = {
  water: [6, 4],
  eastSign: [10, 5],
  exitRoomSign: [6, 6]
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

interface WrongBranch {
  name: string;
  prefix: number;
  moves: string;
  at: string;
  chipsLeft: number;
  boots: boolean;
  states: number;
}

const WRONG_BRANCHES: WrongBranch[] = [
  {
    name: 'jumping with the boots on (the decisive mistake, natural after Customs): the sign closes the east side, the player comes out in the north wing and never sees the east wing again',
    prefix: AT_PAD_DOOR,
    moves: 'E',
    at: '9,4',
    chipsLeft: 5,
    boots: true,
    states: 243
  },
  {
    name: 'jumping with the boots on, then leaving them in the north wing to ride out: the ride ends in the exit room, short of the east wing chips',
    prefix: AT_PAD_DOOR,
    moves: 'ENNEEEBWWES',
    at: '6,6',
    chipsLeft: 3,
    boots: false,
    states: 15
  },
  {
    name: 'putting the boots down at the top of the north wing before the far ledge chip: the ride into the exit room leaves it behind',
    prefix: AT_NORTH_JUNCTION,
    moves: 'WEBS',
    at: '6,6',
    chipsLeft: 2,
    boots: false,
    states: 15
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

describe('pilot level 54 Transit wrong branches', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it.each(WRONG_BRANCHES)('$name: the branch is reached and no state of it can win', ({ prefix, moves, at, chipsLeft, boots, states }) => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, prefix));
    play(engine, moves);
    expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe(at);
    expect(engine.getChipsRemaining()).toBe(chipsLeft);
    expect(engine.holdsItem(BOOTS_ITEM)).toBe(boots);
    const graph = explore(engine);
    expect(graph.states).toBe(states);
    expect(graph.expanded).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(states);
  }, PROOF_TIMEOUT_MS);

  it('wins in 13 final actions from the top of the north wing with the boots and the east wing done (positive control, the stored way)', () => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, AT_NORTH_JUNCTION));
    const graph = explore(engine, true);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(STORED_WIN - AT_NORTH_JUNCTION);
  }, PROOF_TIMEOUT_MS);

  it('needs the water north of pad A: walled, the player who jumped with the boots walks back into pad B and comes out on the pad door, and the north wing first is no longer lost', () => {
    const level = withTerrain(levelById(LEVEL_ID), [CELLS.water], 'wall');
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, AT_PAD_DOOR));
    play(engine, 'E');
    expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe('9,4');
    play(engine, 'S');
    expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe('5,5');
    expect(engine.holdsItem(BOOTS_ITEM)).toBe(true);
    const graph = explore(engine, true);
    expect(graph.states).toBe(2775);
    expect(graph.canWin).toBeGreaterThan(0);
  }, PROOF_TIMEOUT_MS);

  it('needs the sign east of pad B: without it every jump comes out east, the north wing is never reached and nothing wins', () => {
    const graph = explore(engineFor(withoutItem(levelById(LEVEL_ID), CELLS.eastSign)));
    expect(graph.states).toBe(2555);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(graph.states);
  }, PROOF_TIMEOUT_MS);

  it('needs the sign south of pad A for the second drop: without it the player walks down from the north wing into pad B with the boots on and comes out in the exit room instead of the water', () => {
    const level = withoutItem(levelById(LEVEL_ID), CELLS.exitRoomSign);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, AT_NORTH_JUNCTION));
    play(engine, 'SSS');
    expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe('6,6');
    expect(engine.holdsItem(BOOTS_ITEM)).toBe(true);
    expect(engine.getPlayer().alive).toBe(true);
    expect(explore(engineFor(level)).canWin).toBeGreaterThan(0);
  }, PROOF_TIMEOUT_MS);

  it('needs the boots: without them the climb to the pad door is never made and nothing wins', () => {
    const graph = explore(engineFor(withoutItem(levelById(LEVEL_ID), [1, 6])));
    expect(graph.states).toBe(11);
    expect(graph.canWin).toBe(0);
  }, PROOF_TIMEOUT_MS);
});

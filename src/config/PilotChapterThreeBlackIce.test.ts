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
import { LevelValidator } from '../core/LevelValidator';
import { storedSolutionWins } from '../generator/SolutionReplay';
import { exploreStateGraph, StateGraph } from '../test/pilotStateGraph';

/** Ceiling of each exhaustive pass: the whole graph holds about 63,000 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const ICE_LEVEL = 'epoxy_p_44';

/** The lane is row 6. The lake is two cells: the water X, then the fire F. */
const LANE_ROW = 6;
const WATER_X = 15;
const FIRE_X = 16;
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

const DESCRIBED_ENTITIES = [SHAFT_BLOCK, DIRT_BLOCK, LANE_ICE_BLOCK].map((e) => `${e.type}@${e.x},${e.y}`);

/** Shortest win of the whole graph, drops allowed: the stored solution is that win, and it chains no blocks. */
const PROVEN_SHORTEST_WIN = 85;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 62938;
const EXPECTED_CAN_WIN = 27866;
const EXPECTED_DEAD = 35072;
/** States with the water paved while the shaft block is still in its column; all of them are lost. */
const EXPECTED_PAVED_EARLY = 9029;
/** The first move at which each step of the lake is done, in the stored solution. */
const EXPECTED_MILESTONES: Record<string, number> = {
  'water paved': 18,
  'fire melted': 54,
  'fire filled': 80,
  'fire trodden': 81
};

function cellsOf(level: CompiledLevel, id: string): string[] {
  const cells: string[] = [];
  level.terrain.forEach((row, y) => row.forEach((t, x) => t === id && cells.push(`${x},${y}`)));
  return cells;
}

function itemCells(level: CompiledLevel, id: string): string[] {
  const cells: string[] = [];
  level.items.forEach((row, y) => row.forEach((item, x) => item === id && cells.push(`${x},${y}`)));
  return cells;
}

function validatorIssues(level: CompiledLevel, withSolution = true): string[] {
  return LevelValidator.validate(level, withSolution ? storedSolutionWins : undefined).issues.map((i) => `${i.severity}:${i.i18nKey}`);
}

/** Plays the stored solution move by move, reporting the engine after each move (1-based). */
function replayStored(level: CompiledLevel, afterMove: (engine: GameEngine, move: number) => void): GameEngine {
  const engine = engineFor(level);
  const moves = level.solution ?? '';
  for (let i = 0; i < moves.length; i++) {
    expect(PieceSolver.play(engine, moves[i] as Direction), `move ${i + 1} of ${moves}`).toBe(true);
    afterMove(engine, i + 1);
  }
  expect(engine.isLevelCompleted()).toBe(true);
  return engine;
}

describe('pilot level 44 Black Ice', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('closes chapter 3 at its fourteenth and last place, after the thirteen levels that precede it', () => {
    const chapter = ConfigRegistry.getPilotChapters().find((c) => c.id === 'pilot_chapter_3');
    expect(chapter?.levels).toHaveLength(14);
    expect(chapter?.levels[13]).toBe(ICE_LEVEL);
  });

  it('replays its stored solution to a win in 85 moves with no chain push, and passes the validator with and without it', () => {
    const level = levelById(ICE_LEVEL);
    expect(storedSolutionWins(level)).toBe(true);
    expect(level.solution?.length).toBe(PROVEN_SHORTEST_WIN);
    expect(replayStored(level, () => undefined).getChainPushCount()).toBe(0);
    expect(validatorIssues(level)).toEqual([]);
    expect(validatorIssues(level, false)).toEqual([]);
  });

  it('is untimed, has no monster, starts on the hint tile and needs one chip, a socket and an exit in a row after the lake', () => {
    const level = levelById(ICE_LEVEL);
    expect(level.timeLimitSeconds).toBe(0);
    expect(level.chipsRequired).toBe(1);
    expect(engineFor(level).getEntities().every((e) => e.kind === 'block')).toBe(true);
    expect(cellsOf(level, 'hint')).toEqual(['1,1']);
    expect(`${level.playerStart.x},${level.playerStart.y}`).toBe('1,1');
    expect(itemCells(level, 'chip')).toEqual([`${FIRE_X + 2},${LANE_ROW}`]);
    expect(cellsOf(level, 'socket')).toEqual([`${FIRE_X + 3},${LANE_ROW}`]);
    expect(cellsOf(level, 'exit')).toEqual([`${FIRE_X + 4},${LANE_ROW}`]);
  });

  it('holds exactly the blocks the lake costs, a lake of one water and one fire, and a nook under the water that nothing else reaches', () => {
    const level = levelById(ICE_LEVEL);
    // The shaft ice fills the water, the lane ice melts the fire and the dirt fills it: no block to spare.
    expect(level.entities.map((e) => `${e.type}@${e.x},${e.y}`)).toEqual(DESCRIBED_ENTITIES);
    expect(cellsOf(level, 'water')).toEqual([`${WATER_X},${LANE_ROW}`]);
    expect(cellsOf(level, 'fire')).toEqual([`${FIRE_X},${LANE_ROW}`]);
    expect(level.terrain[NOOK.y][NOOK.x]).toBe('floor');
    expect(level.terrain[NOOK.y][NOOK.x - 1]).toBe('wall');
    expect(level.terrain[NOOK.y][NOOK.x + 1]).toBe('wall');
    expect(level.terrain[NOOK.y + 1][NOOK.x]).toBe('wall');
  });

  describe('one pass over the whole state graph', () => {
    let graph: StateGraph;

    /** States where the water is ice while the shaft block still stands in its column, and how many of them can win. */
    const pavedEarly = { states: 0, canWin: 0 };

    beforeAll(() => {
      const start = engineFor(levelById(ICE_LEVEL));
      // Only the shaft block can stand in the column x=15, y 2..5 (walls on both sides, entered from row 1 or the water cell).
      const shaftUid = start.getEntities().find((e) => e.x === SHAFT_BLOCK.x && e.y === SHAFT_BLOCK.y)?.uid;
      graph = exploreStateGraph(start, {
        stateCap: STATE_CAP,
        allowDrops: true,
        trackDepth: true,
        onResolved: (engine, canWin) => {
          const shaft = engine.getEntities().find((e) => e.uid === shaftUid);
          const inColumn = shaft !== undefined && shaft.x === WATER_X && shaft.y >= SHAFT_BLOCK.y && shaft.y < LANE_ROW;
          if (!inColumn || engine.getTerrain()[LANE_ROW][WATER_X] !== 'ice') return;
          pavedEarly.states++;
          if (canWin) pavedEarly.canWin++;
        }
      });
    }, PROOF_TIMEOUT_MS);

    it('loses every state where the water became ice while the shaft block was still in its column, so the shaft block can no longer pave it', () => {
      expect(pavedEarly.states).toBeGreaterThan(0);
      expect(pavedEarly.canWin).toBe(0);
      expect(pavedEarly.states).toBe(EXPECTED_PAVED_EARLY);
    });

    it('holds no win shorter than 85 moves, drops allowed, and the stored solution is that shortest win', () => {
      expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN);
      expect(levelById(ICE_LEVEL).solution?.length).toBe(PROVEN_SHORTEST_WIN);
    });

    it('has a graph with 62,938 states of which 27,866 can still win and the rest are lost', () => {
      expect(graph.states).toBe(EXPECTED_STATES);
      expect(graph.expanded).toBe(EXPECTED_STATES);
      expect(graph.canWin).toBe(EXPECTED_CAN_WIN);
      expect(graph.dead).toBe(EXPECTED_DEAD);
      expect(graph.canWin + graph.dead).toBe(graph.states);
    });
  });

  it('follows the order of the lake: the shaft ice paves the water, the lane ice melts the fire, the dirt fills it and the crossing is one slide', () => {
    const level = levelById(ICE_LEVEL);
    const firsts: Record<string, number> = {};
    const note = (name: string, move: number): void => {
      if (firsts[name] === undefined) firsts[name] = move;
    };
    let before = '';
    let after = '';
    replayStored(level, (engine, move) => {
      const lane = engine.getTerrain()[LANE_ROW];
      if (lane[WATER_X] === 'ice') note('water paved', move);
      if (lane[FIRE_X] === 'water') note('fire melted', move);
      if (lane[FIRE_X] === 'dirt') note('fire filled', move);
      if (lane[FIRE_X] === 'floor') note('fire trodden', move);
      const here = `${engine.getPlayer().x},${engine.getPlayer().y}`;
      if (firsts['fire filled'] !== undefined && firsts['fire trodden'] === undefined) before = here;
      if (firsts['fire trodden'] === move) after = here;
    });
    expect(firsts).toEqual(EXPECTED_MILESTONES);
    // The last push of the dirt sends it over the ice to the fire cell: the player ends one cell short of it, then steps onto it.
    expect(before).toBe(`${FIRE_X - 2},${LANE_ROW}`);
    expect(after).toBe(`${FIRE_X},${LANE_ROW}`);
  });
});

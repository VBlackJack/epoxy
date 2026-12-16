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

/** Ceiling of the exhaustive pass: the whole graph holds about 1,600 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const ONE_WAY_LEVEL = 'epoxy_p_45';

/** Three lanes run east from the hall: A (decoy), B (socket and exit), C (key). Each is seven force cells long. */
const LANE_ROWS = { A: 2, B: 4, C: 6 } as const;
const LANE_FIRST_X = 4;
const LANE_LAST_X = 10;
const LANE_LENGTH = LANE_LAST_X - LANE_FIRST_X + 1;
/** The first cell after each lane: where the ride stops. */
const POCKET_X = LANE_LAST_X + 1;
const KEY_CELL = { x: 12, y: 6 };
const DOOR_CELL = { x: 3, y: 8 };
const SOCKET_CELL = { x: 12, y: 4 };
const EXIT_CELL = { x: 13, y: 4 };
const CHIP_CELLS = ['1,8', '12,8'];

/** Cells where a rider may step off a lane before its end: none, the proof search cannot model a sidestep mid-ride. */
const MID_LANE_EXITS: string[] = [];

/** Shortest win of the whole graph, drops allowed: the stored solution is that win. */
const PROVEN_SHORTEST_WIN = 31;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 1609;
const EXPECTED_CAN_WIN = 1572;
const EXPECTED_DEAD = 37;
/** Seconds the stored solution takes (168 ticks at 20 per second) and the limit set at about four times that. */
const EXPECTED_SOLUTION_SECONDS = 8.4;
const EXPECTED_TIME_LIMIT = 35;
const MIN_TIME_MARGIN = 3;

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

describe('pilot level 45 One Way', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('opens chapter 4 as its first level, after the three chapters that hold levels 1 to 44', () => {
    const chapters = ConfigRegistry.getPilotChapters();
    expect(chapters.map((c) => c.id)).toEqual(['pilot_chapter_1', 'pilot_chapter_2', 'pilot_chapter_3', 'pilot_chapter_4', 'pilot_chapter_5']);
    const chapter = chapters[3];
    expect(chapter.levels[0]).toBe(ONE_WAY_LEVEL);
    expect(chapter.titleKey).toBe('pilot.chapter.4.title');
    expect(chapter.subtitleKey).toBe('pilot.chapter.4.subtitle');
  });

  it('replays its stored solution to a win in 31 moves with no chain push, and passes the validator with and without it', () => {
    const level = levelById(ONE_WAY_LEVEL);
    expect(storedSolutionWins(level)).toBe(true);
    expect(level.solution?.length).toBe(PROVEN_SHORTEST_WIN);
    expect(replayStored(level, () => undefined).getChainPushCount()).toBe(0);
    expect(validatorIssues(level)).toEqual([]);
    expect(validatorIssues(level, false)).toEqual([]);
  });

  it('is the first timed pilot level, at about four times its stored solution and above the margin floor', () => {
    const level = levelById(ONE_WAY_LEVEL);
    const engine = replayStored(level, () => undefined);
    const seconds = engine.getTick() / ConfigRegistry.getGame().timing.ticksPerSecond;
    expect(seconds).toBe(EXPECTED_SOLUTION_SECONDS);
    expect(level.timeLimitSeconds).toBe(EXPECTED_TIME_LIMIT);
    expect(level.timeLimitSeconds).toBeGreaterThanOrEqual(MIN_TIME_MARGIN * seconds);
    expect(level.timeLimitSeconds).toBeLessThan(5 * seconds);
    const before = ConfigRegistry.getPilotLevels().filter((l) => l.number < 45);
    expect(before.every((l) => l.timeLimitSeconds === 0)).toBe(true);
  });

  it('has no monster and no block, starts on the hint tile and needs two chips, a socket and an exit behind lane B', () => {
    const level = levelById(ONE_WAY_LEVEL);
    expect(level.chipsRequired).toBe(2);
    expect(level.entities).toEqual([]);
    expect(engineFor(level).getEntities()).toEqual([]);
    expect(cellsOf(level, 'hint')).toEqual(['1,1']);
    expect(`${level.playerStart.x},${level.playerStart.y}`).toBe('1,1');
    expect(itemCells(level, 'chip').sort()).toEqual([...CHIP_CELLS].sort());
    expect(itemCells(level, 'key_red')).toEqual([`${KEY_CELL.x},${KEY_CELL.y}`]);
    expect(cellsOf(level, 'door_red')).toEqual([`${DOOR_CELL.x},${DOOR_CELL.y}`]);
    expect(cellsOf(level, 'socket')).toEqual([`${SOCKET_CELL.x},${SOCKET_CELL.y}`]);
    expect(cellsOf(level, 'exit')).toEqual([`${EXIT_CELL.x},${EXIT_CELL.y}`]);
  });

  describe('the force lanes', () => {
    it('holds only force_e floors, exactly three lanes of seven cells, each entered from the hall and left onto plain floor', () => {
      const level = levelById(ONE_WAY_LEVEL);
      const forceIds = new Set<string>();
      const forceCells: string[] = [];
      level.terrain.forEach((row, y) =>
        row.forEach((id, x) => {
          if (ConfigRegistry.getTile(id).slideType === 'force') {
            forceIds.add(id);
            forceCells.push(`${x},${y}`);
          }
        })
      );
      expect([...forceIds]).toEqual(['force_e']);
      const expected: string[] = [];
      for (const y of Object.values(LANE_ROWS)) {
        for (let x = LANE_FIRST_X; x <= LANE_LAST_X; x++) expected.push(`${x},${y}`);
        // The cell before the lane is plain floor the rider walks from, the cell after it plain floor where the ride stops.
        expect(level.terrain[y][LANE_FIRST_X - 1]).toBe('floor');
        expect(level.terrain[y][POCKET_X]).toBe('floor');
      }
      expect(forceCells.sort()).toEqual(expected.sort());
      expect(expected).toHaveLength(3 * LANE_LENGTH);
    });

    it('has a wall on both flanks of every force cell, except at whitelisted exits (there are none), so no ride can be left midway', () => {
      const level = levelById(ONE_WAY_LEVEL);
      const flanksOpen: string[] = [];
      level.terrain.forEach((row, y) =>
        row.forEach((id, x) => {
          if (ConfigRegistry.getTile(id).slideType !== 'force') return;
          // A force_e lane runs east, so its flanks are the cells to the north and to the south.
          for (const dy of [-1, 1]) {
            const flank = level.terrain[y + dy]?.[x];
            if (flank !== 'wall' && !MID_LANE_EXITS.includes(`${x},${y + dy}`)) flanksOpen.push(`${x},${y} -> ${x},${y + dy}: ${flank}`);
          }
        })
      );
      expect(flanksOpen).toEqual([]);
    });

    it('has no force loop: a force cell never leads back to a force cell upstream of itself', () => {
      const level = levelById(ONE_WAY_LEVEL);
      // Every force cell carries east, so a loop needs a force cell whose eastern neighbour is not force or plain floor
      // that something west of it could be reached from; the first plain floor east of each lane ends its ride.
      level.terrain.forEach((row, y) =>
        row.forEach((id, x) => {
          if (ConfigRegistry.getTile(id).slideType !== 'force') return;
          const next = level.terrain[y][x + 1];
          expect(next === 'force_e' || next === 'floor', `cell ${x},${y} carries into ${next}`).toBe(true);
        })
      );
    });

    it('cannot be walked back: from the pocket, stepping west onto the lane carries the player straight back, for all three lanes', () => {
      const level = levelById(ONE_WAY_LEVEL);
      const approaches: Record<string, string> = { A: 'SEEE', B: 'SSSEEE', C: 'SSSSSEEE' };
      for (const [name, moves] of Object.entries(approaches)) {
        const engine = engineFor(level);
        for (const m of moves) expect(PieceSolver.play(engine, m as Direction)).toBe(true);
        const y = LANE_ROWS[name as keyof typeof LANE_ROWS];
        expect(engine.getPlayer().x, `lane ${name} ride ends`).toBe(POCKET_X);
        expect(engine.getPlayer().y).toBe(y);
        for (let i = 0; i < 3; i++) PieceSolver.play(engine, 'W');
        expect(engine.getPlayer().x, `lane ${name} after three steps west`).toBe(POCKET_X);
        expect(engine.getPlayer().y).toBe(y);
      }
    });
  });

  describe('one pass over the whole state graph', () => {
    let graph: StateGraph;

    beforeAll(() => {
      graph = exploreStateGraph(engineFor(levelById(ONE_WAY_LEVEL)), { stateCap: STATE_CAP, allowDrops: true, trackDepth: true });
    }, PROOF_TIMEOUT_MS);

    it('holds no win shorter than 31 moves, drops allowed, and the stored solution is that shortest win', () => {
      expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN);
      expect(levelById(ONE_WAY_LEVEL).solution?.length).toBe(PROVEN_SHORTEST_WIN);
    });

    it('has a graph with 1,609 states of which 1,572 can still win and the other 37 are lost', () => {
      expect(graph.states).toBe(EXPECTED_STATES);
      expect(graph.expanded).toBe(EXPECTED_STATES);
      expect(graph.canWin).toBe(EXPECTED_CAN_WIN);
      expect(graph.dead).toBe(EXPECTED_DEAD);
      expect(graph.canWin + graph.dead).toBe(graph.states);
    });
  });

  it('follows the order of the level: the key lane first, the key and its chip, the door home, the last chip, then lane B', () => {
    const level = levelById(ONE_WAY_LEVEL);
    const firsts: Record<string, number> = {};
    const note = (name: string, move: number): void => {
      if (firsts[name] === undefined) firsts[name] = move;
    };
    replayStored(level, (engine, move) => {
      const player = engine.getPlayer();
      if (player.y === LANE_ROWS.C && player.x === POCKET_X) note('lane C ridden', move);
      if (player.x === KEY_CELL.x && player.y === KEY_CELL.y) note('key taken', move);
      if (engine.getChipsRemaining() === 1) note('first chip', move);
      if (engine.getChipsRemaining() === 0) note('second chip', move);
      if (engine.getTerrain()[DOOR_CELL.y][DOOR_CELL.x] === 'floor') note('door opened', move);
      if (player.y === LANE_ROWS.B && player.x === POCKET_X) note('lane B ridden', move);
    });
    expect(firsts).toEqual({
      'lane C ridden': 8,
      'key taken': 9,
      'first chip': 11,
      'door opened': 20,
      'second chip': 22,
      'lane B ridden': 29
    });
  });
});

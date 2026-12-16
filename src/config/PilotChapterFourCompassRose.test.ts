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

/** Ceiling of the exhaustive pass: the whole graph holds about 700 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const COMPASS_LEVEL = 'epoxy_p_46';

type Cell = readonly [number, number];

/** Where each force floor carries a rider: one step in this direction per tick. */
const FORCE_STEP: Record<string, Cell> = {
  force_e: [1, 0],
  force_w: [-1, 0],
  force_n: [0, -1],
  force_s: [0, 1]
};

/** The rooms, each named by one of its cells. The plate is where the player starts; XW and XE are the two arrival pockets of the exit hall. */
const ROOM_CELLS = {
  PLATE: [7, 5],
  NW: [1, 1],
  NE: [13, 1],
  SE: [13, 9],
  SW: [1, 9],
  XW: [5, 7],
  XE: [9, 7]
} as const satisfies Record<string, Cell>;
type Room = keyof typeof ROOM_CELLS;

/** The four rooms that hold a chip, and the two pockets of the exit hall. */
const CHIP_ROOMS: Room[] = ['NW', 'NE', 'SE', 'SW'];

interface LaneSpec {
  name: string;
  /** The first force cell of the lane. */
  first: Cell;
  /** Every force cell of the lane in ride order. */
  cells: Cell[];
  /** The force floor of each cell, in ride order: an elbow is a change of floor along the lane. */
  floors: string[];
  from: Room;
  to: Room;
  /** True for the lanes of the one correct tour. */
  backbone: boolean;
}

const column = (x: number, ys: number[]): Cell[] => ys.map((y) => [x, y] as const);
const row = (y: number, xs: number[]): Cell[] => xs.map((x) => [x, y] as const);
const span = (from: number, to: number): number[] => Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => from + Math.sign(to - from) * i);

const LANES: LaneSpec[] = [
  { name: 'L1 plate to NW (west, then north)', first: [4, 5], cells: [[4, 5], [3, 5], [3, 4]], floors: ['force_w', 'force_n', 'force_n'], from: 'PLATE', to: 'NW', backbone: true },
  { name: 'L2 plate to NE (east, then north)', first: [8, 5], cells: [...row(5, [8, 9, 10, 11]), [11, 4]], floors: ['force_e', 'force_e', 'force_e', 'force_n', 'force_n'], from: 'PLATE', to: 'NE', backbone: false },
  { name: 'L3 NW to NE along the top', first: [4, 2], cells: row(2, span(4, 10)), floors: Array(7).fill('force_e'), from: 'NW', to: 'NE', backbone: true },
  { name: 'L4 NW to SW down the west side', first: [1, 4], cells: column(1, [4, 5, 6]), floors: Array(3).fill('force_s'), from: 'NW', to: 'SW', backbone: false },
  { name: 'L5 NE to SE down the east side', first: [13, 4], cells: column(13, [4, 5, 6]), floors: Array(3).fill('force_s'), from: 'NE', to: 'SE', backbone: true },
  { name: 'L6 SE to SW along the bottom', first: [10, 9], cells: row(9, span(10, 4)), floors: Array(7).fill('force_w'), from: 'SE', to: 'SW', backbone: true },
  { name: 'L7 SE to the east pocket of the exit hall', first: [10, 7], cells: [[10, 7]], floors: ['force_w'], from: 'SE', to: 'XE', backbone: false },
  { name: 'L8 SW to the west pocket of the exit hall', first: [4, 7], cells: [[4, 7]], floors: ['force_e'], from: 'SW', to: 'XW', backbone: true }
];

const CHIP_CELLS = ['1,1', '13,1', '13,9', '1,9'];
const SOCKET_CELLS = ['6,7', '8,7'];
const EXIT_CELL = '7,7';
const HINT_CELL = '7,5';

/** Cells where a rider may step off a lane before its end: none, the proof search cannot model a sidestep mid-ride. */
const MID_LANE_EXITS: string[] = [];

/** Shortest win of the whole graph, drops allowed: the stored solution is that win. */
const PROVEN_SHORTEST_WIN = 43;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 665;
const EXPECTED_CAN_WIN = 164;
const EXPECTED_DEAD = 501;
/** Seconds the stored solution takes (232 ticks at 20 per second) and the limit set at about four times that. */
const EXPECTED_SOLUTION_SECONDS = 11.6;
const EXPECTED_TIME_LIMIT = 50;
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
  level.terrain.forEach((r, y) => r.forEach((t, x) => t === id && cells.push(`${x},${y}`)));
  return cells;
}

function itemCells(level: CompiledLevel, id: string): string[] {
  const cells: string[] = [];
  level.items.forEach((r, y) => r.forEach((item, x) => item === id && cells.push(`${x},${y}`)));
  return cells;
}

function validatorIssues(level: CompiledLevel, withSolution = true): string[] {
  return LevelValidator.validate(level, withSolution ? storedSolutionWins : undefined).issues.map((i) => `${i.severity}:${i.i18nKey}`);
}

function isForce(id: string | undefined): boolean {
  return id !== undefined && id in FORCE_STEP;
}

function key(cell: Cell): string {
  return `${cell[0]},${cell[1]}`;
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

function engineAfter(level: CompiledLevel, moves: string): GameEngine {
  const engine = engineFor(level);
  for (let i = 0; i < moves.length; i++) {
    expect(PieceSolver.play(engine, moves[i] as Direction), `move ${i + 1} of ${moves}`).toBe(true);
  }
  return engine;
}

/** Walks the ride that starts on a force cell: the cells carried over, in order, and the first cell that is not force floor. */
function followRide(level: CompiledLevel, first: Cell): { cells: Cell[]; stop: Cell } {
  const cells: Cell[] = [];
  const seen = new Set<string>();
  let at: Cell = first;
  while (isForce(level.terrain[at[1]]?.[at[0]])) {
    expect(seen.has(key(at)), `ride from ${key(first)} revisits ${key(at)}`).toBe(false);
    seen.add(key(at));
    cells.push(at);
    const step = FORCE_STEP[level.terrain[at[1]][at[0]]];
    at = [at[0] + step[0], at[1] + step[1]];
  }
  return { cells, stop: at };
}

/** The walkable rooms: connected cells of plain floor and the hint tile, with force floor, sockets, the exit and walls as borders. */
function roomOf(level: CompiledLevel): Map<string, Room> {
  const walkable = (x: number, y: number): boolean => {
    const id = level.terrain[y]?.[x];
    return id === 'floor' || id === 'hint';
  };
  const rooms = new Map<string, Room>();
  for (const [name, start] of Object.entries(ROOM_CELLS) as Array<[Room, Cell]>) {
    const stack: Cell[] = [start];
    expect(walkable(start[0], start[1]), `room ${name} cell ${key(start)}`).toBe(true);
    while (stack.length > 0) {
      const at = stack.pop() as Cell;
      if (rooms.has(key(at))) continue;
      rooms.set(key(at), name);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (walkable(at[0] + dx, at[1] + dy)) stack.push([at[0] + dx, at[1] + dy]);
      }
    }
  }
  return rooms;
}

describe('pilot level 46 Compass Rose', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('is the second level of chapter 4, after One Way', () => {
    const chapters = ConfigRegistry.getPilotChapters();
    expect(chapters.map((c) => c.id)).toEqual(['pilot_chapter_1', 'pilot_chapter_2', 'pilot_chapter_3', 'pilot_chapter_4', 'pilot_chapter_5']);
    expect(chapters[3].levels[1]).toBe(COMPASS_LEVEL);
  });

  it('replays its stored solution to a win in 43 moves with no chain push, and passes the validator with and without it', () => {
    const level = levelById(COMPASS_LEVEL);
    expect(storedSolutionWins(level)).toBe(true);
    expect(level.solution?.length).toBe(PROVEN_SHORTEST_WIN);
    expect(replayStored(level, () => undefined).getChainPushCount()).toBe(0);
    expect(validatorIssues(level)).toEqual([]);
    expect(validatorIssues(level, false)).toEqual([]);
  });

  it('is timed at about four times its stored solution and above the margin floor', () => {
    const level = levelById(COMPASS_LEVEL);
    const engine = replayStored(level, () => undefined);
    const seconds = engine.getTick() / ConfigRegistry.getGame().timing.ticksPerSecond;
    expect(seconds).toBe(EXPECTED_SOLUTION_SECONDS);
    expect(level.timeLimitSeconds).toBe(EXPECTED_TIME_LIMIT);
    expect(level.timeLimitSeconds).toBeGreaterThanOrEqual(MIN_TIME_MARGIN * seconds);
    expect(level.timeLimitSeconds).toBeLessThan(5 * seconds);
  });

  it('is 15 wide with no monster and no block, starts on the hint tile and needs four chips, two sockets and an exit', () => {
    const level = levelById(COMPASS_LEVEL);
    expect(level.terrain[0]).toHaveLength(15);
    expect(level.terrain).toHaveLength(11);
    expect(level.chipsRequired).toBe(4);
    expect(level.entities).toEqual([]);
    expect(engineFor(level).getEntities()).toEqual([]);
    expect(cellsOf(level, 'hint')).toEqual([HINT_CELL]);
    expect(`${level.playerStart.x},${level.playerStart.y}`).toBe(HINT_CELL);
    expect(itemCells(level, 'chip').sort()).toEqual([...CHIP_CELLS].sort());
    expect(level.items.flat().filter((id) => id !== null && id !== 'chip')).toEqual([]);
    expect(cellsOf(level, 'socket').sort()).toEqual([...SOCKET_CELLS].sort());
    expect(cellsOf(level, 'exit')).toEqual([EXIT_CELL]);
  });

  describe('the force lanes', () => {
    it('holds all four force floors in exactly eight lanes, and every force cell belongs to one of them', () => {
      const level = levelById(COMPASS_LEVEL);
      const forceIds = new Set<string>();
      const forceCells: string[] = [];
      level.terrain.forEach((r, y) =>
        r.forEach((id, x) => {
          if (ConfigRegistry.getTile(id).slideType === 'force') {
            forceIds.add(id);
            forceCells.push(`${x},${y}`);
          }
        })
      );
      expect([...forceIds].sort()).toEqual(['force_e', 'force_n', 'force_s', 'force_w']);
      expect(forceCells.sort()).toEqual(LANES.flatMap((lane) => lane.cells.map(key)).sort());
    });

    it.each(LANES)('$name: rides over its cells and floors in order, from a plain cell onto a plain cell', (lane) => {
      const level = levelById(COMPASS_LEVEL);
      const ride = followRide(level, lane.first);
      expect(ride.cells.map(key)).toEqual(lane.cells.map(key));
      expect(ride.cells.map(([x, y]) => level.terrain[y][x])).toEqual(lane.floors);
      // The cell behind the first force cell and the cell the ride stops on are floor of the rooms the lane joins.
      const step = FORCE_STEP[lane.floors[0]];
      const entry: Cell = [lane.first[0] - step[0], lane.first[1] - step[1]];
      const rooms = roomOf(level);
      expect(level.terrain[entry[1]][entry[0]]).toMatch(/^(floor|hint)$/);
      expect(level.terrain[ride.stop[1]][ride.stop[0]]).toBe('floor');
      expect(rooms.get(key(entry))).toBe(lane.from);
      expect(rooms.get(key(ride.stop))).toBe(lane.to);
    });

    it('turns two corners (west then north, east then north) and runs straight everywhere else', () => {
      const elbows = LANES.filter((lane) => new Set(lane.floors).size > 1).map((lane) => lane.name.slice(0, 2));
      expect(elbows).toEqual(['L1', 'L2']);
    });

    it('has a wall on both flanks of every force cell, behind every elbow, and at every outer corner, except at whitelisted exits (there are none)', () => {
      const level = levelById(COMPASS_LEVEL);
      const laneCells = new Map<string, LaneSpec>();
      LANES.forEach((lane) => lane.cells.forEach((c) => laneCells.set(key(c), lane)));
      const open: string[] = [];
      level.terrain.forEach((r, y) =>
        r.forEach((id, x) => {
          if (!isForce(id)) return;
          const lane = laneCells.get(`${x},${y}`) as LaneSpec;
          const at = lane.cells.findIndex((c) => key(c) === `${x},${y}`);
          const step = FORCE_STEP[id];
          const next = lane.cells[at + 1];
          const previous = lane.cells[at - 1];
          // Every neighbour that is not the cell ahead or the cell that feeds this one, and not the entry floor of the lane's first cell, must be wall.
          const entry: Cell | undefined = at === 0 ? [x - step[0], y - step[1]] : undefined;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const there: Cell = [x + dx, y + dy];
            const isAhead = x + step[0] === there[0] && y + step[1] === there[1];
            const allowed =
              (isAhead && (next === undefined || key(next) === key(there))) ||
              (previous !== undefined && key(previous) === key(there)) ||
              (entry !== undefined && key(entry) === key(there)) ||
              MID_LANE_EXITS.includes(key(there));
            const found = level.terrain[there[1]]?.[there[0]];
            if (!allowed && found !== 'wall') open.push(`${x},${y} -> ${there[0]},${there[1]}: ${found}`);
          }
        })
      );
      expect(open).toEqual([]);
    });

    it('has no force loop: every ride ends on a cell that is not force floor, without ever visiting a cell twice', () => {
      const level = levelById(COMPASS_LEVEL);
      level.terrain.forEach((r, y) =>
        r.forEach((id, x) => {
          if (!isForce(id)) return;
          const ride = followRide(level, [x, y]);
          expect(isForce(level.terrain[ride.stop[1]]?.[ride.stop[0]]), `ride from ${x},${y} stops on ${key(ride.stop)}`).toBe(false);
        })
      );
    });

    it('cannot be walked back: at the end of a ride, stepping back onto the lane carries the player straight back, whatever its direction', () => {
      const level = levelById(COMPASS_LEVEL);
      const solution = level.solution ?? '';
      const arrivals = [
        { name: 'L1 (north, after an elbow)', moves: 'WWW', back: 'S', at: [3, 3] },
        { name: 'L3 (east)', moves: solution.slice(0, 13), back: 'W', at: [11, 2] },
        { name: 'L5 (south)', moves: solution.slice(0, 21), back: 'N', at: [13, 7] },
        { name: 'L6 (west)', moves: solution.slice(0, 30), back: 'E', at: [3, 9] }
      ];
      for (const arrival of arrivals) {
        const engine = engineAfter(level, arrival.moves);
        expect(engine.getPlayer().x, `${arrival.name} ride ends`).toBe(arrival.at[0]);
        expect(engine.getPlayer().y).toBe(arrival.at[1]);
        for (let i = 0; i < 3; i++) PieceSolver.play(engine, arrival.back as Direction);
        expect(engine.getPlayer().x, `${arrival.name} after three steps back`).toBe(arrival.at[0]);
        expect(engine.getPlayer().y).toBe(arrival.at[1]);
      }
    });
  });

  describe('the lane network', () => {
    it('joins the rooms as a directed graph with no cycle and exactly one tour that takes every chip and ends at the exit hall', () => {
      const edges = new Map<Room, Room[]>();
      for (const lane of LANES) edges.set(lane.from, [...(edges.get(lane.from) ?? []), lane.to]);
      // Every lane of the table really joins what it says: followRide and roomOf were checked lane by lane above.
      expect(LANES.map((lane) => `${lane.from}>${lane.to}`).sort()).toEqual(
        ['NE>SE', 'NW>NE', 'NW>SW', 'PLATE>NE', 'PLATE>NW', 'SE>SW', 'SE>XE', 'SW>XW'].sort()
      );
      const hasCycle = (room: Room, path: Room[]): boolean => (edges.get(room) ?? []).some((to) => path.includes(to) || hasCycle(to, [...path, to]));
      for (const room of Object.keys(ROOM_CELLS) as Room[]) expect(hasCycle(room, [room]), `cycle through ${room}`).toBe(false);
      const tours: Room[][] = [];
      const walk = (room: Room, path: Room[]): void => {
        const out = edges.get(room) ?? [];
        if (out.length === 0) {
          if (CHIP_ROOMS.every((r) => path.includes(r)) && room === 'XW') tours.push(path);
          return;
        }
        for (const to of out) walk(to, [...path, to]);
      };
      walk('PLATE', ['PLATE']);
      expect(tours).toEqual([['PLATE', 'NW', 'NE', 'SE', 'SW', 'XW']]);
      expect(LANES.filter((lane) => lane.backbone).map((lane) => `${lane.from}>${lane.to}`)).toEqual(['PLATE>NW', 'NW>NE', 'NE>SE', 'SE>SW', 'SW>XW']);
    });

    it('puts one chip in each of the four rooms and none anywhere else', () => {
      const level = levelById(COMPASS_LEVEL);
      const rooms = roomOf(level);
      const perRoom: Record<string, number> = {};
      for (const chip of itemCells(level, 'chip')) perRoom[rooms.get(chip) as string] = (perRoom[rooms.get(chip) as string] ?? 0) + 1;
      expect(perRoom).toEqual({ NW: 1, NE: 1, SE: 1, SW: 1 });
    });
  });

  describe('one pass over the whole state graph', () => {
    let graph: StateGraph;

    beforeAll(() => {
      graph = exploreStateGraph(engineFor(levelById(COMPASS_LEVEL)), { stateCap: STATE_CAP, allowDrops: true, trackDepth: true });
    }, PROOF_TIMEOUT_MS);

    it('holds no win shorter than 43 moves, drops allowed, and the stored solution is that shortest win', () => {
      expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN);
      expect(levelById(COMPASS_LEVEL).solution?.length).toBe(PROVEN_SHORTEST_WIN);
    });

    it('has a graph with 665 states of which 164 can still win and the other 501 are lost', () => {
      expect(graph.states).toBe(EXPECTED_STATES);
      expect(graph.expanded).toBe(EXPECTED_STATES);
      expect(graph.canWin).toBe(EXPECTED_CAN_WIN);
      expect(graph.dead).toBe(EXPECTED_DEAD);
      expect(graph.canWin + graph.dead).toBe(graph.states);
    });
  });

  it('follows the one tour: the west room, the north-east room, the south-east room, the south-west room, then the exit hall', () => {
    const level = levelById(COMPASS_LEVEL);
    const firsts: Record<string, number> = {};
    const note = (name: string, move: number): void => {
      if (firsts[name] === undefined) firsts[name] = move;
    };
    const arrivals: Array<[string, number, number]> = [
      ['NW reached', 3, 3],
      ['NE reached', 11, 2],
      ['SE reached', 13, 7],
      ['SW reached', 3, 9],
      ['exit hall reached', 5, 7]
    ];
    replayStored(level, (engine, move) => {
      const player = engine.getPlayer();
      for (const [name, x, y] of arrivals) if (player.x === x && player.y === y) note(name, move);
      for (const left of [3, 2, 1, 0]) if (engine.getChipsRemaining() === left) note(`${left} chips left`, move);
    });
    expect(firsts).toEqual({
      'NW reached': 3,
      '3 chips left': 7,
      'NE reached': 13,
      '2 chips left': 18,
      'SE reached': 21,
      '1 chips left': 23,
      'SW reached': 30,
      '0 chips left': 36,
      'exit hall reached': 41
    });
  });
});

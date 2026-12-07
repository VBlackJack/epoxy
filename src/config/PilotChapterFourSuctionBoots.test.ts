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
import { searchShortestWin } from '../test/pilotSearch';

/** Ceiling of the exhaustive pass: the whole graph holds about 17000 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const BOOTS_LEVEL = 'epoxy_p_47';
const BOOTS_ITEM = 'boots_force';

type Cell = readonly [number, number];

/** Where each force floor carries a rider: one step in this direction per tick. */
const FORCE_STEP: Record<string, Cell> = {
  force_e: [1, 0],
  force_w: [-1, 0],
  force_n: [0, -1],
  force_s: [0, 1]
};

/** The rooms, each named by one of its cells. */
const ROOM_CELLS = {
  HALL: [7, 8],
  TOUR: [7, 2],
  WEST_POCKET: [2, 3],
  BOOTS: [12, 2],
  EAST_POCKET: [12, 8],
  FIELD: [2, 6]
} as const satisfies Record<string, Cell>;
type Room = keyof typeof ROOM_CELLS;

interface LaneSpec {
  name: string;
  /** Every force cell of the lane in ride order. */
  cells: Cell[];
  floor: string;
  /** The room the lane starts from, or null when it starts at the socket. */
  from: Room | null;
  to: Room;
}

const row = (y: number, xs: number[]): Cell[] => xs.map((x) => [x, y] as const);
const column = (x: number, ys: number[]): Cell[] => ys.map((y) => [x, y] as const);

/** Every lane is three cells long, straight and walled on both flanks. */
const LANES: LaneSpec[] = [
  { name: 'L1 hall to the tour room (north)', cells: column(7, [6, 5, 4]), floor: 'force_n', from: 'HALL', to: 'TOUR' },
  { name: 'L2 tour room to the west pocket (west), the nearest lane', cells: row(3, [5, 4, 3]), floor: 'force_w', from: 'TOUR', to: 'WEST_POCKET' },
  { name: 'L3 tour room to the boots room (east)', cells: row(1, [9, 10, 11]), floor: 'force_e', from: 'TOUR', to: 'BOOTS' },
  { name: 'L4 hall to the east pocket (east), the nearest lane', cells: row(8, [9, 10, 11]), floor: 'force_e', from: 'HALL', to: 'EAST_POCKET' },
  { name: 'L5 field to the hall (east, toward the hall)', cells: row(7, [3, 4, 5]), floor: 'force_e', from: 'FIELD', to: 'HALL' },
  { name: 'L6 exit to the hall (east, away from the exit)', cells: row(9, [3, 4, 5]), floor: 'force_e', from: null, to: 'HALL' }
];

const CHIP_CELLS = ['2,3', '12,8', '2,6', '2,7'];
const SOCKET_CELL = '2,9';
const EXIT_CELL = '1,9';
const HINT_CELL = '8,8';
const BOOTS_CELL = '13,3';

/** Cells where a rider may step off a lane before its end: none, the proof search cannot model a sidestep mid-ride. */
const MID_LANE_EXITS: string[] = [];

/** Shortest win of the whole graph, drops allowed: the stored solution is that win. */
const PROVEN_SHORTEST_WIN = 64;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 17291;
const EXPECTED_CAN_WIN = 9239;
const EXPECTED_DEAD = 8052;
/** Seconds the stored solution takes (268 ticks at 20 per second) and the limit set at about four times that. */
const EXPECTED_SOLUTION_SECONDS = 13.4;
const EXPECTED_TIME_LIMIT = 55;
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

function playerAt(engine: GameEngine): string {
  return `${engine.getPlayer().x},${engine.getPlayer().y}`;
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

/** The walkable rooms: connected cells of plain floor and the hint tile, with force floor, the socket, the exit and walls as borders. */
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

describe('pilot level 47 Suction Boots', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('is the third level of chapter 4, after Compass Rose', () => {
    const chapters = ConfigRegistry.getPilotChapters();
    expect(chapters.map((c) => c.id)).toEqual(['pilot_chapter_1', 'pilot_chapter_2', 'pilot_chapter_3', 'pilot_chapter_4']);
    expect(chapters[3].levels).toEqual(['epoxy_p_45', 'epoxy_p_46', BOOTS_LEVEL]);
  });

  it('replays its stored solution to a win in 64 moves with no chain push, and passes the validator with and without it', () => {
    const level = levelById(BOOTS_LEVEL);
    expect(storedSolutionWins(level)).toBe(true);
    expect(level.solution?.length).toBe(PROVEN_SHORTEST_WIN);
    expect(replayStored(level, () => undefined).getChainPushCount()).toBe(0);
    expect(validatorIssues(level)).toEqual([]);
    expect(validatorIssues(level, false)).toEqual([]);
  });

  it('is timed at about four times its stored solution and above the margin floor', () => {
    const level = levelById(BOOTS_LEVEL);
    const engine = replayStored(level, () => undefined);
    const seconds = engine.getTick() / ConfigRegistry.getGame().timing.ticksPerSecond;
    expect(seconds).toBe(EXPECTED_SOLUTION_SECONDS);
    expect(level.timeLimitSeconds).toBe(EXPECTED_TIME_LIMIT);
    expect(level.timeLimitSeconds).toBeGreaterThanOrEqual(MIN_TIME_MARGIN * seconds);
    expect(level.timeLimitSeconds).toBeLessThan(5 * seconds);
  });

  it('is 15 wide and 11 high with no monster, no block, no key and no door, starts on the hint tile and holds four chips, a socket, an exit and one pair of boots', () => {
    const level = levelById(BOOTS_LEVEL);
    expect(level.terrain[0]).toHaveLength(15);
    expect(level.terrain).toHaveLength(11);
    expect(level.chipsRequired).toBe(4);
    expect(level.entities).toEqual([]);
    expect(engineFor(level).getEntities()).toEqual([]);
    expect(cellsOf(level, 'hint')).toEqual([HINT_CELL]);
    expect(`${level.playerStart.x},${level.playerStart.y}`).toBe(HINT_CELL);
    expect(itemCells(level, 'chip').sort()).toEqual([...CHIP_CELLS].sort());
    expect(itemCells(level, BOOTS_ITEM)).toEqual([BOOTS_CELL]);
    expect(level.items.flat().filter((id) => id !== null && id !== 'chip' && id !== BOOTS_ITEM)).toEqual([]);
    expect(level.terrain.flat().filter((id) => id.startsWith('door_'))).toEqual([]);
    expect(cellsOf(level, 'socket')).toEqual([SOCKET_CELL]);
    expect(cellsOf(level, 'exit')).toEqual([EXIT_CELL]);
  });

  describe('the force lanes', () => {
    it('holds only force floor that flows east, north and west, in exactly six three-cell lanes, and every force cell belongs to one of them', () => {
      const level = levelById(BOOTS_LEVEL);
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
      expect([...forceIds].sort()).toEqual(['force_e', 'force_n', 'force_w']);
      expect(forceCells.sort()).toEqual(LANES.flatMap((lane) => lane.cells.map(key)).sort());
      for (const lane of LANES) expect(lane.cells).toHaveLength(3);
    });

    it.each(LANES)('$name: rides over its three cells, from a plain cell of one room onto a plain cell of the next', (lane) => {
      const level = levelById(BOOTS_LEVEL);
      const ride = followRide(level, lane.cells[0]);
      expect(ride.cells.map(key)).toEqual(lane.cells.map(key));
      expect(ride.cells.map(([x, y]) => level.terrain[y][x])).toEqual(Array(3).fill(lane.floor));
      const step = FORCE_STEP[lane.floor];
      const entry: Cell = [lane.cells[0][0] - step[0], lane.cells[0][1] - step[1]];
      const rooms = roomOf(level);
      if (lane.from === null) {
        // The lane runs away from the socket: it starts next to it and flows toward the hall.
        expect(key(entry)).toBe(SOCKET_CELL);
        expect(level.terrain[entry[1]][entry[0]]).toBe('socket');
      } else {
        expect(level.terrain[entry[1]][entry[0]]).toMatch(/^(floor|hint)$/);
        expect(rooms.get(key(entry))).toBe(lane.from);
      }
      expect(level.terrain[ride.stop[1]][ride.stop[0]]).toBe('floor');
      expect(rooms.get(key(ride.stop))).toBe(lane.to);
    });

    it('has a wall on both flanks of every force cell, except the cell that feeds it and the cell it carries to (no mid-lane exit exists)', () => {
      const level = levelById(BOOTS_LEVEL);
      const open: string[] = [];
      level.terrain.forEach((r, y) =>
        r.forEach((id, x) => {
          if (!isForce(id)) return;
          const step = FORCE_STEP[id];
          const entry: Cell = [x - step[0], y - step[1]];
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const there: Cell = [x + dx, y + dy];
            const isAhead = x + step[0] === there[0] && y + step[1] === there[1];
            const allowed = isAhead || key(entry) === key(there) || MID_LANE_EXITS.includes(key(there));
            const found = level.terrain[there[1]]?.[there[0]];
            if (!allowed && found !== 'wall') open.push(`${x},${y} -> ${there[0]},${there[1]}: ${found}`);
          }
        })
      );
      expect(open).toEqual([]);
    });

    it('has no force loop: every ride ends on a cell that is not force floor, without ever visiting a cell twice', () => {
      const level = levelById(BOOTS_LEVEL);
      level.terrain.forEach((r, y) =>
        r.forEach((id, x) => {
          if (!isForce(id)) return;
          const ride = followRide(level, [x, y]);
          expect(isForce(level.terrain[ride.stop[1]]?.[ride.stop[0]]), `ride from ${x},${y} stops on ${key(ride.stop)}`).toBe(false);
        })
      );
    });

    it('cannot be walked back without the boots: at the end of a ride, and in front of a lane that runs toward the hall, stepping against the flow changes nothing', () => {
      const level = levelById(BOOTS_LEVEL);
      const cases = [
        { name: 'L1 (north)', moves: 'NWN', back: 'S', at: '7,3' },
        { name: 'L2 (west)', moves: 'NWNWW', back: 'E', at: '2,3' },
        { name: 'L3 (east)', moves: 'NWNNNEE', back: 'W', at: '12,1' },
        { name: 'L4 (east)', moves: 'E', back: 'W', at: '12,8' },
        { name: 'L5 (against the flow, from the hall)', moves: 'NWW', back: 'W', at: '6,7' },
        { name: 'L6 (against the flow, from the hall)', moves: 'SWW', back: 'W', at: '6,9' }
      ];
      for (const c of cases) {
        const engine = engineAfter(level, c.moves);
        expect(playerAt(engine), `${c.name} before stepping back`).toBe(c.at);
        for (let i = 0; i < 3; i++) PieceSolver.play(engine, c.back as Direction);
        expect(playerAt(engine), `${c.name} after three steps back`).toBe(c.at);
      }
    });

    it('is walked both ways with the boots: the player stands still on a lane cell, and the boots cannot be put down on it', () => {
      const level = levelById(BOOTS_LEVEL);
      const solution = level.solution ?? '';
      // After 34 moves the player is back in the hall with the boots, at 7,7.
      const engine = engineAfter(level, solution.slice(0, 34));
      expect(playerAt(engine)).toBe('7,7');
      expect(engine.holdsItem(BOOTS_ITEM)).toBe(true);
      PieceSolver.play(engine, 'W');
      PieceSolver.play(engine, 'W');
      // 5,7 is the last cell of the lane that runs toward the hall: the boots keep the player on it and against its flow.
      expect(playerAt(engine)).toBe('5,7');
      expect(engine.dropItem(BOOTS_ITEM)).toBe(false);
      expect(engine.holdsItem(BOOTS_ITEM)).toBe(true);
      PieceSolver.play(engine, 'W');
      expect(playerAt(engine)).toBe('4,7');
      PieceSolver.play(engine, 'E');
      expect(playerAt(engine)).toBe('5,7');
    });
  });

  describe('the room network', () => {
    it('joins the rooms by lanes that never come back: three closed pockets, the hall and the field, and no cycle', () => {
      const edges = new Map<Room, Room[]>();
      for (const lane of LANES) if (lane.from !== null) edges.set(lane.from, [...(edges.get(lane.from) ?? []), lane.to]);
      expect(LANES.map((lane) => `${lane.from}>${lane.to}`).sort()).toEqual(
        ['FIELD>HALL', 'HALL>EAST_POCKET', 'HALL>TOUR', 'TOUR>BOOTS', 'TOUR>WEST_POCKET', 'null>HALL'].sort()
      );
      const hasCycle = (room: Room, path: Room[]): boolean => (edges.get(room) ?? []).some((to) => path.includes(to) || hasCycle(to, [...path, to]));
      for (const room of Object.keys(ROOM_CELLS) as Room[]) expect(hasCycle(room, [room]), `cycle through ${room}`).toBe(false);
      // Without the boots no lane leaves a closed pocket: the boots room, the west pocket and the east pocket.
      const closed = (Object.keys(ROOM_CELLS) as Room[]).filter((room) => (edges.get(room) ?? []).length === 0).sort();
      expect(closed).toEqual(['BOOTS', 'EAST_POCKET', 'WEST_POCKET']);
      // The hall is entered only by lanes that run toward it, from the field and from the exit.
      const intoHall = LANES.filter((lane) => lane.to === 'HALL').map((lane) => lane.from);
      expect(intoHall).toEqual(['FIELD', null]);
    });

    it('puts a chip in each of the two closed pockets and two in the field, none in the tour room and none in the boots room', () => {
      const level = levelById(BOOTS_LEVEL);
      const rooms = roomOf(level);
      const perRoom: Record<string, number> = {};
      for (const chip of itemCells(level, 'chip')) perRoom[rooms.get(chip) as string] = (perRoom[rooms.get(chip) as string] ?? 0) + 1;
      expect(perRoom).toEqual({ WEST_POCKET: 1, EAST_POCKET: 1, FIELD: 2 });
      expect(rooms.get(BOOTS_CELL)).toBe('BOOTS');
    });

    it('puts the nearest lane of the hall and the nearest lane of the tour room on the pockets, and the boots at the far end of the longer way', () => {
      const level = levelById(BOOTS_LEVEL);
      const solution = level.solution ?? '';
      // From the start one step reaches the east pocket lane; the tour lane takes three.
      expect(playerAt(engineAfter(level, 'E'))).toBe('12,8');
      expect(playerAt(engineAfter(level, 'NWN'))).toBe('7,3');
      // From the tour room, two steps reach the west pocket lane; the boots lane takes four.
      expect(playerAt(engineAfter(level, 'NWNWW'))).toBe('2,3');
      expect(playerAt(engineAfter(level, solution.slice(0, 7)))).toBe('12,1');
    });
  });

  describe('one pass over the whole state graph', () => {
    let graph: StateGraph;

    beforeAll(() => {
      graph = exploreStateGraph(engineFor(levelById(BOOTS_LEVEL)), { stateCap: STATE_CAP, allowDrops: true, trackDepth: true });
    }, PROOF_TIMEOUT_MS);

    it('holds no win shorter than 64 actions, drops counted, and the stored solution is that shortest win', () => {
      expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN);
      expect(levelById(BOOTS_LEVEL).solution?.length).toBe(PROVEN_SHORTEST_WIN);
    });

    it('has a graph with 17291 states of which 9239 can still win and the other 8052 are lost', () => {
      expect(graph.states).toBe(EXPECTED_STATES);
      expect(graph.expanded).toBe(EXPECTED_STATES);
      expect(graph.canWin).toBe(EXPECTED_CAN_WIN);
      expect(graph.dead).toBe(EXPECTED_DEAD);
      expect(graph.canWin + graph.dead).toBe(graph.states);
    });

    it('gains nothing from putting the boots down: the shortest win without any drop is as long as the shortest win with drops counted', () => {
      const without = searchShortestWin(engineFor(levelById(BOOTS_LEVEL)), { stateCap: STATE_CAP, allowDrops: false });
      expect(without?.length).toBe(PROVEN_SHORTEST_WIN);
      expect(without?.actions.join('')).toBe(levelById(BOOTS_LEVEL).solution);
      expect(graph.shortestWin).toBe(without?.length);
    });
  });

  it('follows the stored plan: the tour to the boots first, then the west pocket, the east pocket, the field, and last the exit', () => {
    const level = levelById(BOOTS_LEVEL);
    const firsts: Record<string, number> = {};
    const note = (name: string, move: number): void => {
      if (firsts[name] === undefined) firsts[name] = move;
    };
    replayStored(level, (engine, move) => {
      if (engine.holdsItem(BOOTS_ITEM)) note('boots taken', move);
      for (const left of [3, 2, 1, 0]) if (engine.getChipsRemaining() === left) note(`${left} chips left`, move);
    });
    expect(firsts).toEqual({
      'boots taken': 10,
      '3 chips left': 25,
      '2 chips left': 40,
      '1 chips left': 51,
      '0 chips left': 52
    });
  });
});

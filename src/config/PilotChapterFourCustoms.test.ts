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
import { decodeActions, DROP_BOOTS_FORCE_LETTER, PieceSolver } from '../generator/PieceSolver';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { ConfigRegistry } from './ConfigRegistry';
import { LevelValidator } from '../core/LevelValidator';
import { storedSolutionWins } from '../generator/SolutionReplay';
import { exploreStateGraph, StateGraph } from '../test/pilotStateGraph';
import { searchShortestWin } from '../test/pilotSearch';

/** Ceiling of the exhaustive pass: the whole graph holds about 21000 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const CUSTOMS_LEVEL = 'epoxy_p_48';
const BOOTS_ITEM = 'boots_force';
const SIGN_ITEM = 'no_sign_boots_force';

type Cell = readonly [number, number];

/** Where each force floor carries a rider: one step in this direction per tick. */
const FORCE_STEP: Record<string, Cell> = {
  force_e: [1, 0],
  force_w: [-1, 0],
  force_n: [0, -1],
  force_s: [0, 1]
};

/** The rooms, each named by one of its cells. The two sign cells are borders between rooms, not part of any. */
const ROOM_CELLS = {
  HALL: [2, 5],
  CORNER: [3, 1],
  BOOTS: [10, 1],
  CHIP_ROOM: [7, 6],
  LANDING: [10, 6],
  CLIMB_CORNER: [11, 3]
} as const satisfies Record<string, Cell>;
type Room = keyof typeof ROOM_CELLS;

interface LaneSpec {
  name: string;
  /** Every force cell of the lane in ride order. */
  cells: Cell[];
  floor: string;
  /** The cell that feeds the lane, and the kind of tile it is. */
  entry: Cell;
  entryTile: 'floor' | 'sign' | 'socket' | 'exit';
  /** The room the lane starts from, or null when it starts at the exit or the socket. */
  from: Room | null;
  /** The room the lane ends in, or null when it ends at the socket. */
  to: Room | null;
}

const row = (y: number, xs: number[]): Cell[] => xs.map((x) => [x, y] as const);
const column = (x: number, ys: number[]): Cell[] => ys.map((y) => [x, y] as const);

/** Every lane is straight and walled on both flanks. */
const LANES: LaneSpec[] = [
  { name: 'L1 hall to the corner (north)', cells: column(3, [4, 3, 2]), floor: 'force_n', entry: [3, 5], entryTile: 'floor', from: 'HALL', to: 'CORNER' },
  { name: 'L2 corner to the boots room (east)', cells: row(1, [4, 5, 6, 7, 8, 9]), floor: 'force_e', entry: [3, 1], entryTile: 'floor', from: 'CORNER', to: 'BOOTS' },
  { name: 'L3 hall to the chip room through the near sign (east), the nearest lane', cells: row(6, [5]), floor: 'force_e', entry: [4, 6], entryTile: 'sign', from: 'HALL', to: 'CHIP_ROOM' },
  { name: 'L4 hall to the landing (east)', cells: row(9, [4, 5, 6, 7, 8, 9]), floor: 'force_e', entry: [3, 9], entryTile: 'floor', from: 'HALL', to: 'LANDING' },
  { name: 'L5 climb corner to the landing (south, toward the landing)', cells: column(11, [4]), floor: 'force_s', entry: [11, 3], entryTile: 'floor', from: 'CLIMB_CORNER', to: 'LANDING' },
  { name: 'L6 socket to the climb corner (east, away from the exit)', cells: row(3, [9, 10]), floor: 'force_e', entry: [8, 3], entryTile: 'socket', from: null, to: 'CLIMB_CORNER' },
  { name: 'L7 exit to the socket (east, away from the exit)', cells: row(3, [6, 7]), floor: 'force_e', entry: [5, 3], entryTile: 'exit', from: null, to: null }
];

const CHIP_CELLS = ['13,1', '7,5', '8,6', '7,7'];
const SOCKET_CELL = '8,3';
const EXIT_CELL = '5,3';
const HINT_CELL = '2,7';
const BOOTS_CELL = '10,1';
/** The two signs: the near one sits on the hall side of the chip room lane, the far one between the chip room and the landing. */
const NEAR_SIGN: Cell = [4, 6];
const FAR_SIGN: Cell = [9, 6];
const SIGN_CELLS = [NEAR_SIGN, FAR_SIGN];

/** Cells where a rider may step off a lane before its end: none, the proof search cannot model a sidestep mid-ride. */
const MID_LANE_EXITS: string[] = [];

/** Shortest win of the whole graph, drops allowed: the stored solution is that win. */
const PROVEN_SHORTEST_WIN = 57;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 20758;
const EXPECTED_CAN_WIN = 11177;
const EXPECTED_DEAD = 9581;
/** Seconds the stored solution takes (248 ticks at 20 per second) and the limit set at about four times that. */
const EXPECTED_SOLUTION_SECONDS = 12.4;
const EXPECTED_TIME_LIMIT = 50;
const MIN_TIME_MARGIN = 3;
/** Stored actions: the boots are in hand after 5, the player stands in the hall at 23, the landing at 33, the boots go down at 37. */
const BOOTS_TAKEN_AT = 5;
const AT_NEAR_SIGN = 23;
const AT_LANDING = 33;
const AT_FAR_SIGN = 36;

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

/** Plays a written action list (moves, and B for putting the boots down) and expects every action to be possible. */
function play(engine: GameEngine, text: string): void {
  const actions = decodeActions(text);
  actions.forEach((action, i) => {
    expect(PieceSolver.play(engine, action), `action ${i + 1} of ${text}`).toBe(true);
  });
}

/** Plays the stored solution action by action, reporting the engine after each one (1-based). */
function replayStored(level: CompiledLevel, afterMove: (engine: GameEngine, move: number) => void): GameEngine {
  const engine = engineFor(level);
  decodeActions(level.solution ?? '').forEach((action, i) => {
    expect(PieceSolver.play(engine, action), `action ${i + 1} of ${level.solution}`).toBe(true);
    afterMove(engine, i + 1);
  });
  expect(engine.isLevelCompleted()).toBe(true);
  return engine;
}

function engineAfter(level: CompiledLevel, moves: string): GameEngine {
  const engine = engineFor(level);
  play(engine, moves);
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

/** The walkable rooms: connected cells of plain floor and the hint tile, with force floor, the socket, the exit, the two sign cells and walls as borders. */
function roomOf(level: CompiledLevel): Map<string, Room> {
  const signs = new Set(SIGN_CELLS.map(key));
  const walkable = (x: number, y: number): boolean => {
    const id = level.terrain[y]?.[x];
    return (id === 'floor' || id === 'hint') && !signs.has(`${x},${y}`);
  };
  const rooms = new Map<string, Room>();
  for (const [name, start] of Object.entries(ROOM_CELLS) as Array<[Room, Cell]>) {
    const stack: Cell[] = [start];
    expect(walkable(start[0], start[1]), `room ${name} cell ${key(start)}`).toBe(true);
    expect(rooms.has(key(start)), `room ${name} is not part of an earlier room`).toBe(false);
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

describe('pilot level 48 Customs', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('is the fourth level of chapter 4, after Suction Boots', () => {
    const chapters = ConfigRegistry.getPilotChapters();
    expect(chapters.map((c) => c.id)).toEqual(['pilot_chapter_1', 'pilot_chapter_2', 'pilot_chapter_3', 'pilot_chapter_4']);
    expect(chapters[3].levels).toEqual(['epoxy_p_45', 'epoxy_p_46', 'epoxy_p_47', CUSTOMS_LEVEL]);
  });

  it('replays its stored solution to a win in 57 actions, the boots put down once, with no chain push, and passes the validator with and without it', () => {
    const level = levelById(CUSTOMS_LEVEL);
    expect(storedSolutionWins(level)).toBe(true);
    expect(level.solution?.length).toBe(PROVEN_SHORTEST_WIN);
    expect([...(level.solution ?? '')].filter((ch) => ch === DROP_BOOTS_FORCE_LETTER)).toHaveLength(1);
    expect(replayStored(level, () => undefined).getChainPushCount()).toBe(0);
    expect(validatorIssues(level)).toEqual([]);
    expect(validatorIssues(level, false)).toEqual([]);
  });

  it('is timed at about four times its stored solution and above the margin floor', () => {
    const level = levelById(CUSTOMS_LEVEL);
    const engine = replayStored(level, () => undefined);
    const seconds = engine.getTick() / ConfigRegistry.getGame().timing.ticksPerSecond;
    expect(seconds).toBe(EXPECTED_SOLUTION_SECONDS);
    expect(level.timeLimitSeconds).toBe(EXPECTED_TIME_LIMIT);
    expect(level.timeLimitSeconds).toBeGreaterThanOrEqual(MIN_TIME_MARGIN * seconds);
    expect(level.timeLimitSeconds).toBeLessThan(5 * seconds);
  });

  it('is 15 wide and 11 high with no monster, no block, no key and no door, starts on the hint tile and holds four chips, a socket, an exit, one pair of boots and two signs', () => {
    const level = levelById(CUSTOMS_LEVEL);
    expect(level.terrain[0]).toHaveLength(15);
    expect(level.terrain).toHaveLength(11);
    expect(level.chipsRequired).toBe(4);
    expect(level.entities).toEqual([]);
    expect(engineFor(level).getEntities()).toEqual([]);
    expect(cellsOf(level, 'hint')).toEqual([HINT_CELL]);
    expect(`${level.playerStart.x},${level.playerStart.y}`).toBe(HINT_CELL);
    expect(itemCells(level, 'chip').sort()).toEqual([...CHIP_CELLS].sort());
    expect(itemCells(level, BOOTS_ITEM)).toEqual([BOOTS_CELL]);
    expect(itemCells(level, SIGN_ITEM).sort()).toEqual(SIGN_CELLS.map(key).sort());
    expect(level.items.flat().filter((id) => id !== null && id !== 'chip' && id !== BOOTS_ITEM && id !== SIGN_ITEM)).toEqual([]);
    expect(level.terrain.flat().filter((id) => id.startsWith('door_'))).toEqual([]);
    expect(cellsOf(level, 'socket')).toEqual([SOCKET_CELL]);
    expect(cellsOf(level, 'exit')).toEqual([EXIT_CELL]);
  });

  describe('the force lanes', () => {
    it('holds only force floor that flows east, north and south, in exactly seven lanes, and every force cell belongs to one of them', () => {
      const level = levelById(CUSTOMS_LEVEL);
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
      expect([...forceIds].sort()).toEqual(['force_e', 'force_n', 'force_s']);
      expect(forceCells.sort()).toEqual(LANES.flatMap((lane) => lane.cells.map(key)).sort());
      expect(LANES).toHaveLength(7);
    });

    it.each(LANES)('$name: rides over its cells, from the cell that feeds it onto a plain cell of the next room', (lane) => {
      const level = levelById(CUSTOMS_LEVEL);
      const ride = followRide(level, lane.cells[0]);
      expect(ride.cells.map(key)).toEqual(lane.cells.map(key));
      expect(ride.cells.map(([x, y]) => level.terrain[y][x])).toEqual(Array(lane.cells.length).fill(lane.floor));
      const step = FORCE_STEP[lane.floor];
      const entry: Cell = [lane.cells[0][0] - step[0], lane.cells[0][1] - step[1]];
      expect(key(entry)).toBe(key(lane.entry));
      const rooms = roomOf(level);
      const entryId = level.terrain[entry[1]][entry[0]];
      if (lane.entryTile === 'sign') {
        // The lane starts on the near sign, which is plain floor; the room it leaves is the one behind the sign.
        expect(entryId).toBe('floor');
        expect(itemCells(level, SIGN_ITEM)).toContain(key(entry));
        expect(rooms.get(key([entry[0] - step[0], entry[1] - step[1]]))).toBe(lane.from);
      } else if (lane.entryTile === 'floor') {
        expect(entryId).toMatch(/^(floor|hint)$/);
        expect(rooms.get(key(entry))).toBe(lane.from);
      } else {
        expect(entryId).toBe(lane.entryTile);
        expect(lane.from).toBeNull();
      }
      const stopId = level.terrain[ride.stop[1]][ride.stop[0]];
      if (lane.to === null) {
        expect(stopId).toBe('socket');
      } else {
        expect(stopId).toBe('floor');
        expect(rooms.get(key(ride.stop))).toBe(lane.to);
      }
    });

    it('has a wall on both flanks of every force cell, except the cell that feeds it and the cell it carries to (no mid-lane exit exists)', () => {
      const level = levelById(CUSTOMS_LEVEL);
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
      const level = levelById(CUSTOMS_LEVEL);
      level.terrain.forEach((r, y) =>
        r.forEach((id, x) => {
          if (!isForce(id)) return;
          const ride = followRide(level, [x, y]);
          expect(isForce(level.terrain[ride.stop[1]]?.[ride.stop[0]]), `ride from ${x},${y} stops on ${key(ride.stop)}`).toBe(false);
        })
      );
    });

    it('cannot be walked back without the boots: at the end of a ride, stepping against the flow changes nothing (the lane to the boots room ends on the boots themselves)', () => {
      const level = levelById(CUSTOMS_LEVEL);
      const cases = [
        { name: 'L1 (north)', moves: 'NNEN', back: 'S', at: '3,1' },
        { name: 'L3 (east, into the chip room)', moves: 'NEEE', back: 'W', at: '6,6' },
        { name: 'L4 (east, to the landing)', moves: 'SSEE', back: 'W', at: '10,9' },
        { name: 'L5 (against the flow, from the landing)', moves: 'SSEENNNNEN', back: 'N', at: '11,5' }
      ];
      for (const c of cases) {
        const engine = engineAfter(level, c.moves);
        expect(playerAt(engine), `${c.name} before stepping back`).toBe(c.at);
        for (let i = 0; i < 3; i++) PieceSolver.play(engine, c.back as 'N' | 'E' | 'S' | 'W');
        expect(playerAt(engine), `${c.name} after three steps back`).toBe(c.at);
      }
    });

    it('is walked both ways with the boots: the player stands still on a lane cell, and the boots cannot be put down on it', () => {
      const level = levelById(CUSTOMS_LEVEL);
      const solution = level.solution ?? '';
      // The last six actions walk the exit lane; before them the player stands on the climb corner with the boots.
      const engine = engineAfter(level, solution.slice(0, solution.length - 6));
      expect(playerAt(engine)).toBe('11,3');
      expect(engine.holdsItem(BOOTS_ITEM)).toBe(true);
      play(engine, 'WW');
      // 9,3 is the first cell of the lane that runs toward the climb corner: the boots keep the player on it and against its flow.
      expect(playerAt(engine)).toBe('9,3');
      expect(engine.dropItem(BOOTS_ITEM)).toBe(false);
      expect(engine.holdsItem(BOOTS_ITEM)).toBe(true);
      play(engine, 'E');
      expect(playerAt(engine)).toBe('10,3');
    });
  });

  describe('the signs', () => {
    it('puts each sign on an empty floor cell, one between the hall and the lane to the chip room, one between the chip room and the landing', () => {
      const level = levelById(CUSTOMS_LEVEL);
      for (const sign of SIGN_CELLS) {
        expect(level.terrain[sign[1]][sign[0]]).toBe('floor');
        expect(level.items[sign[1]][sign[0]]).toBe(SIGN_ITEM);
      }
      const rooms = roomOf(level);
      expect([rooms.get('3,6'), rooms.get('8,6'), rooms.get('10,6')]).toEqual(['HALL', 'CHIP_ROOM', 'LANDING']);
      expect(level.terrain[6][5]).toBe('force_e');
    });

    it('refuses the player who carries the boots at each sign, and lets the player without them through both ways', () => {
      const level = levelById(CUSTOMS_LEVEL);
      const solution = level.solution ?? '';
      // In the hall with the boots, the near sign stands in the way like a wall.
      const hall = engineAfter(level, solution.slice(0, AT_NEAR_SIGN));
      expect(playerAt(hall)).toBe('3,6');
      expect(hall.holdsItem(BOOTS_ITEM)).toBe(true);
      play(hall, 'E');
      expect(playerAt(hall)).toBe('3,6');
      expect(hall.holdsItem(BOOTS_ITEM)).toBe(true);
      // On the landing with the boots, the far sign does the same.
      const landing = engineAfter(level, solution.slice(0, AT_FAR_SIGN));
      expect(playerAt(landing)).toBe('10,6');
      expect(landing.holdsItem(BOOTS_ITEM)).toBe(true);
      play(landing, 'W');
      expect(playerAt(landing)).toBe('10,6');
      // The boots down, the far sign is crossed into the chip room and back, and the boots are picked up again at the landing.
      play(landing, DROP_BOOTS_FORCE_LETTER);
      expect(landing.holdsItem(BOOTS_ITEM)).toBe(false);
      play(landing, 'WW');
      expect(playerAt(landing)).toBe('8,6');
      play(landing, 'EE');
      expect(playerAt(landing)).toBe('10,6');
      expect(landing.holdsItem(BOOTS_ITEM)).toBe(true);
      // And the near sign, with no boots, is stepped on and left again.
      const bare = engineAfter(level, 'NEE');
      expect(playerAt(bare)).toBe('4,6');
      play(bare, 'W');
      expect(playerAt(bare)).toBe('3,6');
    });

    it('lets the boots be put down on the hall side of the near sign and on the landing side of the far one, and nowhere on a lane', () => {
      const level = levelById(CUSTOMS_LEVEL);
      const solution = level.solution ?? '';
      const hall = engineAfter(level, solution.slice(0, AT_NEAR_SIGN));
      expect(hall.dropItem(BOOTS_ITEM)).toBe(true);
      const landing = engineAfter(level, solution.slice(0, AT_FAR_SIGN));
      expect(landing.dropItem(BOOTS_ITEM)).toBe(true);
      // On the lane up to the boots room the carrier walks the cell and cannot put the boots down on it.
      const lane = engineAfter(level, solution.slice(0, 15));
      expect(playerAt(lane)).toBe('6,1');
      expect(lane.holdsItem(BOOTS_ITEM)).toBe(true);
      expect(lane.dropItem(BOOTS_ITEM)).toBe(false);
    });
  });

  describe('the room network', () => {
    it('joins the rooms by lanes that never come back: the chip room, the landing and the boots room are closed, and no cycle', () => {
      const edges = new Map<Room, Room[]>();
      for (const lane of LANES) if (lane.from !== null && lane.to !== null) edges.set(lane.from, [...(edges.get(lane.from) ?? []), lane.to]);
      expect(LANES.map((lane) => `${lane.from}>${lane.to}`).sort()).toEqual(
        ['CLIMB_CORNER>LANDING', 'CORNER>BOOTS', 'HALL>CHIP_ROOM', 'HALL>CORNER', 'HALL>LANDING', 'null>CLIMB_CORNER', 'null>null'].sort()
      );
      const hasCycle = (room: Room, path: Room[]): boolean => (edges.get(room) ?? []).some((to) => path.includes(to) || hasCycle(to, [...path, to]));
      for (const room of Object.keys(ROOM_CELLS) as Room[]) expect(hasCycle(room, [room]), `cycle through ${room}`).toBe(false);
      // Without the boots no lane leaves the boots room, the chip room or the landing, and none leads from them back to the hall.
      const closed = (Object.keys(ROOM_CELLS) as Room[]).filter((room) => (edges.get(room) ?? []).length === 0).sort();
      expect(closed).toEqual(['BOOTS', 'CHIP_ROOM', 'LANDING']);
      expect(LANES.filter((lane) => lane.from === 'LANDING' || lane.from === 'CHIP_ROOM' || lane.from === 'BOOTS')).toEqual([]);
      // The hall is entered by no lane at all: nothing ever takes the player back to it without the boots.
      expect(LANES.filter((lane) => lane.to === 'HALL')).toEqual([]);
      // The climb to the exit starts at the landing, up two lanes that flow toward it, and the landing is the only room that leads there.
      expect(LANES.filter((lane) => lane.to === 'LANDING').map((lane) => lane.from).sort()).toEqual(['CLIMB_CORNER', 'HALL']);
    });

    it('puts a chip in the boots room and three in the chip room, none in the hall, the corner, the landing or the climb corner', () => {
      const level = levelById(CUSTOMS_LEVEL);
      const rooms = roomOf(level);
      const perRoom: Record<string, number> = {};
      for (const chip of itemCells(level, 'chip')) perRoom[rooms.get(chip) as string] = (perRoom[rooms.get(chip) as string] ?? 0) + 1;
      expect(perRoom).toEqual({ BOOTS: 1, CHIP_ROOM: 3 });
      expect(rooms.get(BOOTS_CELL)).toBe('BOOTS');
    });

    it('puts the nearest lane of the hall on the chip room and the boots at the far end of the longer way, reached before any chip', () => {
      const level = levelById(CUSTOMS_LEVEL);
      const solution = level.solution ?? '';
      // From the start three steps reach the chip room; the lane to the boots room takes four and is walked back on foot.
      expect(playerAt(engineAfter(level, 'NEEE'))).toBe('6,6');
      expect(playerAt(engineAfter(level, 'SSEE'))).toBe('10,9');
      expect(playerAt(engineAfter(level, solution.slice(0, 5)))).toBe('10,1');
      expect(engineAfter(level, solution.slice(0, BOOTS_TAKEN_AT)).holdsItem(BOOTS_ITEM)).toBe(true);
      expect(playerAt(engineAfter(level, solution.slice(0, AT_LANDING)))).toBe('10,9');
    });
  });

  describe('one pass over the whole state graph', () => {
    let graph: StateGraph;

    beforeAll(() => {
      graph = exploreStateGraph(engineFor(levelById(CUSTOMS_LEVEL)), { stateCap: STATE_CAP, allowDrops: true, trackDepth: true });
    }, PROOF_TIMEOUT_MS);

    it('holds no win shorter than 57 actions, the drop counted, and the stored solution is that shortest win', () => {
      expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN);
      expect(levelById(CUSTOMS_LEVEL).solution?.length).toBe(PROVEN_SHORTEST_WIN);
    });

    it('has a graph with 20758 states of which 11177 can still win and the other 9581 are lost', () => {
      expect(graph.states).toBe(EXPECTED_STATES);
      expect(graph.expanded).toBe(EXPECTED_STATES);
      expect(graph.canWin).toBe(EXPECTED_CAN_WIN);
      expect(graph.dead).toBe(EXPECTED_DEAD);
      expect(graph.canWin + graph.dead).toBe(graph.states);
    });

    it('cannot be won without putting the boots down: the graph with no drop at all holds no winning state', () => {
      const without = exploreStateGraph(engineFor(levelById(CUSTOMS_LEVEL)), { stateCap: STATE_CAP, allowDrops: false, trackDepth: true });
      expect(without.states).toBeGreaterThan(0);
      expect(without.canWin).toBe(0);
      expect(without.dead).toBe(without.states);
      expect(searchShortestWin(engineFor(levelById(CUSTOMS_LEVEL)), { stateCap: STATE_CAP, allowDrops: false })).toBeNull();
    }, PROOF_TIMEOUT_MS);

    it('stores the shortest win with drops as its solution, the boots put down written as B', () => {
      const withDrops = searchShortestWin(engineFor(levelById(CUSTOMS_LEVEL)), { stateCap: STATE_CAP, allowDrops: true });
      expect(withDrops?.length).toBe(PROVEN_SHORTEST_WIN);
      const written = (withDrops?.actions ?? []).map((a) => (a.startsWith('DROP:') ? DROP_BOOTS_FORCE_LETTER : a)).join('');
      expect(written).toBe(levelById(CUSTOMS_LEVEL).solution);
    }, PROOF_TIMEOUT_MS);
  });

  it('follows the stored plan: the boots first, then the boots room chip, the walk back, the boots down at the landing, the chip room, the boots again, and last the exit', () => {
    const level = levelById(CUSTOMS_LEVEL);
    const firsts: Record<string, number> = {};
    const note = (name: string, move: number): void => {
      if (firsts[name] === undefined) firsts[name] = move;
    };
    let held = false;
    replayStored(level, (engine, move) => {
      const nowHeld = engine.holdsItem(BOOTS_ITEM);
      if (nowHeld && !held) note(firsts['boots taken'] === undefined ? 'boots taken' : 'boots taken again', move);
      if (!nowHeld && held) note('boots put down', move);
      held = nowHeld;
      for (const left of [3, 2, 1, 0]) if (engine.getChipsRemaining() === left) note(`${left} chips left`, move);
    });
    expect(firsts).toEqual({
      'boots taken': 5,
      '3 chips left': 8,
      'boots put down': 37,
      '2 chips left': 39,
      '1 chips left': 41,
      '0 chips left': 43,
      'boots taken again': 47
    });
  });
});

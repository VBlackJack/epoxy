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
import { blockBudgetProblems } from '../test/pilotBlockBudget';
import { exploreStateGraph, StateGraph } from '../test/pilotStateGraph';
import { searchShortestWin } from '../test/pilotSearch';

/** Ceiling of the exhaustive pass: the whole graph holds about 14000 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const FREIGHT_LEVEL = 'epoxy_p_49';
const BLOCK_TYPE = 'dirt_block';
const KEY_ITEM = 'key_red';
const DOOR_TILE = 'door_red';

type Cell = readonly [number, number];

/** Where each force floor carries a rider: one step in this direction per tick. */
const FORCE_STEP: Record<string, Cell> = {
  force_e: [1, 0],
  force_w: [-1, 0],
  force_n: [0, -1],
  force_s: [0, 1]
};

const NEIGHBOURS: readonly Cell[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1]
];

/** The rooms, each named by one of its cells: the plain floor cells that join each other on foot. */
const ROOM_CELLS = {
  BAY: [3, 3],
  STRIP: [7, 1],
  KEY_NICHE: [8, 8],
  CHIP_NICHE: [5, 11]
} as const satisfies Record<string, Cell>;
type Room = keyof typeof ROOM_CELLS;

interface LaneSpec {
  name: string;
  /** Every force cell of the lane in ride order. */
  cells: Cell[];
  /** The force floor of each cell, in the same order. */
  floors: string[];
  /** The cell that feeds the first cell of the lane: for a block lane the push cell, for a return lane the niche. */
  entry: Cell;
  /** The cell the ride stops on: the water of a block lane, the strip cell of a return lane. */
  stop: Cell;
  /** The first cell on the far side of the water of a block lane (the cell that holds the prize); null for a return lane. */
  far: Cell | null;
  from: Room;
  to: Room;
}

const row = (y: number, xs: number[]): Cell[] => xs.map((x) => [x, y] as const);
const column = (x: number, ys: number[]): Cell[] => ys.map((y) => [x, y] as const);
const range = (from: number, to: number): number[] => Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => (to >= from ? from + i : from - i));

/** The three lanes that carry a block, then the two that only carry the player back. */
const BLOCK_LANES: LaneSpec[] = [
  {
    name: 'L1 key lane (east, then south)',
    cells: [...row(5, [5, 6, 7]), ...column(8, [5, 6])],
    floors: ['force_e', 'force_e', 'force_e', 'force_s', 'force_s'],
    entry: [4, 5],
    stop: [8, 7],
    far: [8, 8],
    from: 'BAY',
    to: 'KEY_NICHE'
  },
  {
    name: 'L2 chip lane (south)',
    cells: column(5, [7, 8, 9]),
    floors: ['force_s', 'force_s', 'force_s'],
    entry: [4, 7],
    stop: [5, 10],
    far: [5, 11],
    from: 'BAY',
    to: 'CHIP_NICHE'
  },
  {
    name: 'L3 decoy lane, the nearest (east, then north)',
    cells: [...row(3, [5, 6]), [7, 3] as const],
    floors: ['force_e', 'force_e', 'force_n'],
    entry: [4, 3],
    stop: [7, 2],
    far: [7, 1],
    from: 'BAY',
    to: 'STRIP'
  }
];

const RETURN_LANES: LaneSpec[] = [
  {
    name: 'R1 key niche back to the strip (east, then north)',
    cells: [[9, 8] as const, ...column(10, range(8, 2))],
    floors: ['force_e', ...Array<string>(7).fill('force_n')],
    entry: [8, 8],
    stop: [10, 1],
    far: null,
    from: 'KEY_NICHE',
    to: 'STRIP'
  },
  {
    name: 'R2 chip niche back to the strip (east, then north)',
    cells: [...row(11, range(6, 11)), ...column(12, range(11, 2))],
    floors: [...Array<string>(6).fill('force_e'), ...Array<string>(10).fill('force_n')],
    entry: [5, 11],
    stop: [12, 1],
    far: null,
    from: 'CHIP_NICHE',
    to: 'STRIP'
  }
];

const LANES: LaneSpec[] = [...BLOCK_LANES, ...RETURN_LANES];

const BLOCK_START_CELLS = ['3,5', '4,6'];
const CHIP_CELLS = ['7,1', '5,11'];
const WATER_CELLS = ['8,7', '5,10', '7,2'];
const KEY_CELL = '8,8';
const DOOR_CELL: Cell = [4, 2];
const SOCKET_CELL = '2,8';
const EXIT_CELL = '2,9';
const HINT_CELL = '3,8';

/** Shortest win of the whole graph (drops allowed): the stored solution is that win. */
const PROVEN_SHORTEST_WIN = 48;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 14168;
const EXPECTED_CAN_WIN = 4008;
const EXPECTED_DEAD = 10160;
/** Seconds the stored solution takes (316 ticks at 20 per second) and the limit set at about four times that. */
const EXPECTED_SOLUTION_SECONDS = 15.8;
const EXPECTED_TIME_LIMIT = 65;
const MIN_TIME_MARGIN = 3;
/** Stored actions: the push onto the key lane is the 6th, the push onto the chip lane is the 27th. */
const PUSH_KEY_LANE_AT = 6;
const PUSH_CHIP_LANE_AT = 27;
/** Moves from the start that push the second block up to the decoy lane and onto it (the last move is the push). */
const DECOY_FIRST_MOVES = 'NENNNWNE';
/** Steps on foot from the decoy push cell to the cell behind its water, door open, and the ticks the decoy block takes from the push to the water. */
const EXPECTED_DECOY_WALK_STEPS = 5;
const EXPECTED_DECOY_RIDE_TICKS = 9;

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

function terrainAt(level: CompiledLevel, cell: Cell): string | undefined {
  return level.terrain[cell[1]]?.[cell[0]];
}

/** Plays a written action list and expects every action to be possible. */
function play(engine: GameEngine, text: string): void {
  const actions = decodeActions(text);
  actions.forEach((action, i) => {
    expect(PieceSolver.play(engine, action), `action ${i + 1} of ${text}`).toBe(true);
  });
}

function engineAfter(level: CompiledLevel, moves: string): GameEngine {
  const engine = engineFor(level);
  play(engine, moves);
  return engine;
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

function playerAt(engine: GameEngine): string {
  return `${engine.getPlayer().x},${engine.getPlayer().y}`;
}

function blockCells(engine: GameEngine): string[] {
  return engine
    .getEntities()
    .filter((e) => e.type === BLOCK_TYPE)
    .map((e) => `${e.x},${e.y}`)
    .sort();
}

/** Walks the ride that starts on a force cell: the cells carried over, in order, and the first cell that is not force floor. */
function followRide(level: CompiledLevel, first: Cell): { cells: Cell[]; stop: Cell } {
  const cells: Cell[] = [];
  const seen = new Set<string>();
  let at: Cell = first;
  while (isForce(terrainAt(level, at))) {
    expect(seen.has(key(at)), `ride from ${key(first)} revisits ${key(at)}`).toBe(false);
    seen.add(key(at));
    cells.push(at);
    const step = FORCE_STEP[level.terrain[at[1]][at[0]]];
    at = [at[0] + step[0], at[1] + step[1]];
  }
  return { cells, stop: at };
}

/** The cells a player can reach on foot from a cell: floor, hint and the cells that hold an item; force floor, water, the socket and the exit stop it, and so does the door unless it is let through. */
function footReach(level: CompiledLevel, from: Cell, doorOpen: boolean): Map<string, number> {
  const walkable = (x: number, y: number): boolean => {
    const id = level.terrain[y]?.[x];
    if (id === 'floor' || id === 'hint') return true;
    return doorOpen && id === DOOR_TILE;
  };
  const distance = new Map<string, number>([[key(from), 0]]);
  const queue: Cell[] = [from];
  for (let head = 0; head < queue.length; head++) {
    const at = queue[head];
    for (const [dx, dy] of NEIGHBOURS) {
      const next: Cell = [at[0] + dx, at[1] + dy];
      if (!walkable(next[0], next[1]) || distance.has(key(next))) continue;
      distance.set(key(next), (distance.get(key(at)) as number) + 1);
      queue.push(next);
    }
  }
  return distance;
}

/** The walkable rooms: connected cells of plain floor and the hint tile, with force floor, water, the door, the socket, the exit and walls as borders. */
function roomOf(level: CompiledLevel): Map<string, Room> {
  const rooms = new Map<string, Room>();
  for (const [name, start] of Object.entries(ROOM_CELLS) as Array<[Room, Cell]>) {
    expect(rooms.has(key(start)), `room ${name} is not part of an earlier room`).toBe(false);
    const reach = footReach(level, start, false);
    expect(terrainAt(level, start), `room ${name} cell ${key(start)}`).toMatch(/^(floor|hint)$/);
    for (const cell of reach.keys()) rooms.set(cell, name);
  }
  return rooms;
}

describe('pilot level 49 Freight', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('is the fifth level of chapter 4, after Customs', () => {
    const chapters = ConfigRegistry.getPilotChapters();
    expect(chapters.map((c) => c.id)).toEqual(['pilot_chapter_1', 'pilot_chapter_2', 'pilot_chapter_3', 'pilot_chapter_4']);
    expect(chapters[3].levels).toEqual(['epoxy_p_45', 'epoxy_p_46', 'epoxy_p_47', 'epoxy_p_48', FREIGHT_LEVEL]);
  });

  it('replays its stored solution to a win in 48 moves with no drop and no chain push, and passes the validator and the block budget with and without it', () => {
    const level = levelById(FREIGHT_LEVEL);
    expect(storedSolutionWins(level)).toBe(true);
    expect(level.solution?.length).toBe(PROVEN_SHORTEST_WIN);
    expect(level.solution).toMatch(/^[NESW]+$/);
    expect(level.solution).not.toContain(DROP_BOOTS_FORCE_LETTER);
    expect(replayStored(level, () => undefined).getChainPushCount()).toBe(0);
    expect(validatorIssues(level)).toEqual([]);
    expect(validatorIssues(level, false)).toEqual([]);
    expect(level.blockBudget).toEqual({ waters: 2, targets: 0 });
    expect(blockBudgetProblems(level)).toEqual([]);
  });

  it('is timed at about four times its stored solution and above the margin floor', () => {
    const level = levelById(FREIGHT_LEVEL);
    const engine = replayStored(level, () => undefined);
    const seconds = engine.getTick() / ConfigRegistry.getGame().timing.ticksPerSecond;
    expect(seconds).toBe(EXPECTED_SOLUTION_SECONDS);
    expect(level.timeLimitSeconds).toBe(EXPECTED_TIME_LIMIT);
    expect(level.timeLimitSeconds).toBeGreaterThanOrEqual(MIN_TIME_MARGIN * seconds);
    expect(level.timeLimitSeconds).toBeLessThan(5 * seconds);
  });

  it('is 14 wide and 13 high with no monster, two dirt blocks, one key and one door, starts on the hint tile and holds two chips, three waters, a socket and an exit', () => {
    const level = levelById(FREIGHT_LEVEL);
    expect(level.terrain[0]).toHaveLength(14);
    expect(level.terrain).toHaveLength(13);
    expect(level.chipsRequired).toBe(2);
    expect(level.entities.map((e) => `${e.type}@${e.x},${e.y}`).sort()).toEqual(BLOCK_START_CELLS.map((c) => `${BLOCK_TYPE}@${c}`).sort());
    expect(engineFor(level).getEntities().filter((e) => e.kind !== 'block')).toEqual([]);
    expect(cellsOf(level, 'hint')).toEqual([HINT_CELL]);
    expect(`${level.playerStart.x},${level.playerStart.y}`).toBe(HINT_CELL);
    expect(itemCells(level, 'chip').sort()).toEqual([...CHIP_CELLS].sort());
    expect(itemCells(level, KEY_ITEM)).toEqual([KEY_CELL]);
    expect(level.items.flat().filter((id) => id !== null && id !== 'chip' && id !== KEY_ITEM)).toEqual([]);
    expect(cellsOf(level, DOOR_TILE)).toEqual([key(DOOR_CELL)]);
    expect(level.terrain.flat().filter((id) => id.startsWith('door_') && id !== DOOR_TILE)).toEqual([]);
    expect(cellsOf(level, 'water').sort()).toEqual([...WATER_CELLS].sort());
    expect(cellsOf(level, 'socket')).toEqual([SOCKET_CELL]);
    expect(cellsOf(level, 'exit')).toEqual([EXIT_CELL]);
  });

  describe('the force lanes', () => {
    it('holds only force floor that flows east, north and south, in exactly five lanes, and every force cell belongs to one of them', () => {
      const level = levelById(FREIGHT_LEVEL);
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
      expect(LANES).toHaveLength(5);
    });

    it.each(LANES)('$name: rides over its cells in order, from the cell that feeds it to the cell it stops on', (lane) => {
      const level = levelById(FREIGHT_LEVEL);
      const ride = followRide(level, lane.cells[0]);
      expect(ride.cells.map(key)).toEqual(lane.cells.map(key));
      expect(ride.cells.map(([x, y]) => level.terrain[y][x])).toEqual(lane.floors);
      expect(key(ride.stop)).toBe(key(lane.stop));
      const rooms = roomOf(level);
      expect(rooms.get(key(lane.entry))).toBe(lane.from);
      if (lane.far === null) {
        // A return lane stops on plain floor of the strip.
        expect(rooms.get(key(ride.stop))).toBe(lane.to);
      } else {
        // A block lane stops on water, and the first cell behind the water is plain floor of another room.
        expect(terrainAt(level, ride.stop)).toBe('water');
        expect(rooms.get(key(lane.far))).toBe(lane.to);
      }
    });

    it('has a wall on both flanks of every force cell: the only open sides are the cell it flows to, the cell that feeds it and the declared push cell or niche of a lane head', () => {
      const level = levelById(FREIGHT_LEVEL);
      const forceCells = new Map<string, string>();
      level.terrain.forEach((r, y) => r.forEach((id, x) => isForce(id) && forceCells.set(`${x},${y}`, id)));
      const heads = new Map<string, Cell>(LANES.map((lane) => [key(lane.cells[0]), lane.entry]));
      const open: string[] = [];
      forceCells.forEach((id, at) => {
        const [x, y] = at.split(',').map(Number);
        const step = FORCE_STEP[id];
        for (const [dx, dy] of NEIGHBOURS) {
          const there: Cell = [x + dx, y + dy];
          const isAhead = step[0] === dx && step[1] === dy;
          const feeder = forceCells.get(key(there));
          const isFeeder = feeder !== undefined && there[0] + FORCE_STEP[feeder][0] === x && there[1] + FORCE_STEP[feeder][1] === y;
          const isEntry = heads.has(at) && key(heads.get(at) as Cell) === key(there);
          const found = terrainAt(level, there);
          if (!isAhead && !isFeeder && !isEntry && found !== 'wall') open.push(`${at} -> ${key(there)}: ${found}`);
        }
      });
      expect(open).toEqual([]);
    });

    it('has no force loop: every ride ends on a cell that is not force floor, without ever visiting a cell twice', () => {
      const level = levelById(FREIGHT_LEVEL);
      level.terrain.forEach((r, y) =>
        r.forEach((id, x) => {
          if (!isForce(id)) return;
          const ride = followRide(level, [x, y]);
          expect(isForce(terrainAt(level, ride.stop)), `ride from ${x},${y} stops on ${key(ride.stop)}`).toBe(false);
        })
      );
    });

    it('cannot be walked back: at the end of a return lane, stepping against the flow changes nothing', () => {
      const level = levelById(FREIGHT_LEVEL);
      const solution = level.solution ?? '';
      // After the key lane, the key and the return lane the player stands on the strip at 10,1; after the chip lane and its return lane, at 12,1.
      const strip = engineAfter(level, solution.slice(0, 9));
      expect(playerAt(strip)).toBe('10,1');
      for (let i = 0; i < 3; i++) PieceSolver.play(strip, 'S');
      expect(playerAt(strip)).toBe('10,1');
      const far = engineAfter(level, solution.slice(0, 30));
      expect(playerAt(far)).toBe('12,1');
      for (let i = 0; i < 3; i++) PieceSolver.play(far, 'S');
      expect(playerAt(far)).toBe('12,1');
    });
  });

  describe('no block can ever reach the player', () => {
    it.each(BLOCK_LANES)('$name: the only cells that touch its lane or its water are the push cell and the cell behind the water', (lane) => {
      const level = levelById(FREIGHT_LEVEL);
      const ride = followRide(level, lane.cells[0]);
      const laneSet = new Set([...ride.cells.map(key), key(ride.stop)]);
      const touching = new Set<string>();
      for (const at of [...ride.cells, ride.stop]) {
        for (const [dx, dy] of NEIGHBOURS) {
          const there: Cell = [at[0] + dx, at[1] + dy];
          if (laneSet.has(key(there)) || terrainAt(level, there) === 'wall') continue;
          touching.add(key(there));
        }
      }
      expect([...touching].sort()).toEqual([key(lane.entry), key(lane.far as Cell)].sort());
      // The block is pushed east into the head from the push cell, and the pusher stands on plain floor one cell further west: after the push the player is on the push cell, behind the block.
      expect([lane.cells[0][0] - lane.entry[0], lane.cells[0][1] - lane.entry[1]]).toEqual([1, 0]);
      expect(terrainAt(level, [lane.entry[0] - 1, lane.entry[1]])).toMatch(/^(floor|hint)$/);
      expect(terrainAt(level, lane.entry)).toBe('floor');
    });

    it('reaches the push cell of every block lane on foot from the start, and the cell behind the water of none of them before the door is opened', () => {
      const level = levelById(FREIGHT_LEVEL);
      const start: Cell = [level.playerStart.x, level.playerStart.y];
      const shut = footReach(level, start, false);
      for (const lane of BLOCK_LANES) {
        expect(shut.has(key(lane.entry)), `${lane.name} push cell`).toBe(true);
        expect(shut.has(key(lane.far as Cell)), `${lane.name} cell behind the water`).toBe(false);
      }
    });

    it('lets the door open a way on foot to the cell behind the decoy water only, and walking it takes longer than the decoy block takes to ride its lane', () => {
      const level = levelById(FREIGHT_LEVEL);
      const moveTicks = ConfigRegistry.getGame().timing.playerMoveCooldownTicks;
      const [key1, key2, decoy] = BLOCK_LANES;
      const open = footReach(level, [level.playerStart.x, level.playerStart.y], true);
      expect(open.has(key(key1.far as Cell))).toBe(false);
      expect(open.has(key(key2.far as Cell))).toBe(false);
      // From the push cell of the decoy lane the way to the cell behind its water goes through the door.
      const steps = footReach(level, decoy.entry, true).get(key(decoy.far as Cell));
      expect(steps).toBe(EXPECTED_DECOY_WALK_STEPS);
      // The block, pushed from that cell, is in the water before the player could take one step more than that walk.
      const engine = engineAfter(level, DECOY_FIRST_MOVES.slice(0, -1));
      const before = engine.getTick();
      PieceSolver.play(engine, 'E');
      const rideTicks = engine.getTick() - before;
      expect(rideTicks).toBe(EXPECTED_DECOY_RIDE_TICKS);
      expect((steps as number) * moveTicks).toBeGreaterThan(rideTicks);
    });

    it.each([
      { name: 'key lane', prefix: PUSH_KEY_LANE_AT - 1, lane: 0 },
      { name: 'chip lane', prefix: PUSH_CHIP_LANE_AT - 1, lane: 1 }
    ])('the block pushed onto the $name rides it tick by tick over its cells only, and the player, who stands on the push cell behind it, is never on a lane cell', ({ prefix, lane: laneIndex }) => {
      const level = levelById(FREIGHT_LEVEL);
      const lane = BLOCK_LANES[laneIndex];
      const engine = engineAfter(level, (level.solution ?? '').slice(0, prefix));
      const laneCells = new Set(lane.cells.map(key));
      const blocksBefore = blockCells(engine);
      engine.attemptPlayerMove('E');
      const seen: string[] = [];
      let guard = 0;
      while (blockCells(engine).length === blocksBefore.length && guard++ < 400) {
        engine.tick();
        expect(engine.getPlayer().alive).toBe(true);
        const block = engine.getEntities().find((e) => e.type === BLOCK_TYPE && laneCells.has(`${e.x},${e.y}`));
        if (block && seen[seen.length - 1] !== `${block.x},${block.y}`) seen.push(`${block.x},${block.y}`);
        if (guard > 4) expect(laneCells.has(playerAt(engine)), 'the player stays off the lane while the block rides').toBe(false);
        if (guard > 4) expect(playerAt(engine)).toBe(key(lane.entry));
      }
      // The block visits every cell of the lane, in order, then falls into the water and builds the path.
      expect(seen).toEqual(lane.cells.map(key));
      expect(blockCells(engine)).toHaveLength(blocksBefore.length - 1);
      expect(engine.getTerrain()[lane.stop[1]][lane.stop[0]]).toBe('dirt');
      expect(engine.getPlayer().alive).toBe(true);
    });

    it('stops a second block sent down a bridged lane on its last lane cell while the dirt is not yet walked: it never enters the dirt, so it cannot be driven back against the flow onto the player', () => {
      const level = levelById(FREIGHT_LEVEL);
      const solution = level.solution ?? '';
      // The first block bridges the key lane; the second is brought to the same push cell and pushed on.
      const engine = engineAfter(level, `${solution.slice(0, PUSH_KEY_LANE_AT)}WWSSEENSWWNNEE`);
      expect(playerAt(engine)).toBe('4,5');
      expect(blockCells(engine)).toEqual(['8,6']);
      expect(engine.getTerrain()[7][8]).toBe('dirt');
      for (let i = 0; i < 100; i++) engine.tick();
      expect(blockCells(engine)).toEqual(['8,6']);
      expect(engine.getPlayer().alive).toBe(true);
    });
  });

  describe('the room network', () => {
    it('joins four rooms: the bay reaches the strip, the key niche and the chip niche by lanes; both niches lead back to the strip; only the door leads from the strip to the bay', () => {
      const edges = LANES.map((lane) => `${lane.from}>${lane.to}`).sort();
      expect(edges).toEqual(['BAY>CHIP_NICHE', 'BAY>KEY_NICHE', 'BAY>STRIP', 'CHIP_NICHE>STRIP', 'KEY_NICHE>STRIP'].sort());
      // No lane ever leads into the bay: nothing can land a block, or a player, there.
      expect(LANES.filter((lane) => lane.to === 'BAY')).toEqual([]);
      // The only way from the strip back into the bay is the door.
      const level = levelById(FREIGHT_LEVEL);
      const rooms = roomOf(level);
      const touching = NEIGHBOURS.map(([dx, dy]) => rooms.get(key([DOOR_CELL[0] + dx, DOOR_CELL[1] + dy]))).filter((room) => room !== undefined);
      expect(touching.sort()).toEqual(['BAY', 'STRIP']);
      const bay = footReach(level, ROOM_CELLS.BAY, true);
      expect(bay.has(key(ROOM_CELLS.STRIP))).toBe(true);
      expect(footReach(level, ROOM_CELLS.BAY, false).has(key(ROOM_CELLS.STRIP))).toBe(false);
    });

    it('puts the key and one chip in rooms only a bridged lane reaches, and the other chip in the strip, the room the decoy lane reaches too', () => {
      const level = levelById(FREIGHT_LEVEL);
      const rooms = roomOf(level);
      expect(rooms.get(KEY_CELL)).toBe('KEY_NICHE');
      expect(CHIP_CELLS.map((c) => rooms.get(c)).sort()).toEqual(['CHIP_NICHE', 'STRIP']);
    });

    it('puts the decoy lane head next to the way in, so it is the nearest lane from the door, and gives the player no reason to cross it before bridging', () => {
      const level = levelById(FREIGHT_LEVEL);
      const decoy = BLOCK_LANES[2];
      // The door opens onto the push cell of the decoy lane.
      expect(key([DOOR_CELL[0], DOOR_CELL[1] + 1])).toBe(key(decoy.entry));
      expect(terrainAt(level, [DOOR_CELL[0], DOOR_CELL[1] + 1])).toBe('floor');
    });
  });

  describe('one pass over the whole state graph', () => {
    let graph: StateGraph;

    beforeAll(() => {
      graph = exploreStateGraph(engineFor(levelById(FREIGHT_LEVEL)), { stateCap: STATE_CAP, allowDrops: true, trackDepth: true });
    }, PROOF_TIMEOUT_MS);

    it('holds no win shorter than 48 moves and the stored solution is that shortest win', () => {
      expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN);
      expect(levelById(FREIGHT_LEVEL).solution?.length).toBe(PROVEN_SHORTEST_WIN);
    });

    it('has a graph with 14168 states, key drops included, of which 4008 can still win and the other 10160 are lost', () => {
      expect(graph.states).toBe(EXPECTED_STATES);
      expect(graph.expanded).toBe(EXPECTED_STATES);
      expect(graph.canWin).toBe(EXPECTED_CAN_WIN);
      expect(graph.dead).toBe(EXPECTED_DEAD);
      expect(graph.canWin + graph.dead).toBe(graph.states);
    });

    it('stores the shortest win as its solution, and putting the key down never shortens it', () => {
      const withDrops = searchShortestWin(engineFor(levelById(FREIGHT_LEVEL)), { stateCap: STATE_CAP, allowDrops: true });
      expect(withDrops?.length).toBe(PROVEN_SHORTEST_WIN);
      expect((withDrops?.actions ?? []).join('')).toBe(levelById(FREIGHT_LEVEL).solution);
      const noDrops = searchShortestWin(engineFor(levelById(FREIGHT_LEVEL)), { stateCap: STATE_CAP, allowDrops: false });
      expect(noDrops?.length).toBe(PROVEN_SHORTEST_WIN);
    }, PROOF_TIMEOUT_MS);
  });

  it('follows the stored plan: one block down the key lane, the key, the strip chip, the door, the second block down the chip lane, its chip, the door again and the exit', () => {
    const level = levelById(FREIGHT_LEVEL);
    const firsts: Record<string, number> = {};
    const note = (name: string, move: number): void => {
      if (firsts[name] === undefined) firsts[name] = move;
    };
    replayStored(level, (engine, move) => {
      if (engine.getTerrain()[7][8] === 'dirt') note('key water bridged', move);
      if (engine.getTerrain()[10][5] === 'dirt') note('chip water bridged', move);
      if (engine.holdsItem(KEY_ITEM)) note('key taken', move);
      if (engine.getTerrain()[DOOR_CELL[1]][DOOR_CELL[0]] !== DOOR_TILE) note('door open', move);
      for (const left of [1, 0]) if (engine.getChipsRemaining() === left) note(`${left} chips left`, move);
      if (engine.getTerrain()[7][2] === 'dirt') note('decoy water bridged', move);
    });
    expect(firsts).toEqual({
      'key water bridged': 6,
      'key taken': 8,
      '1 chips left': 12,
      'door open': 16,
      'chip water bridged': 27,
      '0 chips left': 29
    });
  });
});

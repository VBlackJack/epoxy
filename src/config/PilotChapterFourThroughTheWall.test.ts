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
import { decodeActions, DROP_BOOTS_FORCE_LETTER, PieceSolver } from '../generator/PieceSolver';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { ConfigRegistry } from './ConfigRegistry';
import { LevelValidator } from '../core/LevelValidator';
import { storedSolutionWins } from '../generator/SolutionReplay';
import { exploreStateGraph, StateGraph } from '../test/pilotStateGraph';
import { searchShortestWin } from '../test/pilotSearch';

/** Ceiling of the exhaustive pass: the whole graph holds about 4500 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_50';
const PAD_TILE = 'teleport';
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

const OPPOSITE: Record<Direction, Direction> = { N: 'S', S: 'N', E: 'W', W: 'E' };

const NEIGHBOURS: readonly Cell[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1]
];

/** The pad you walk into, then the pad you arrive on (reading order: the first pad sends to the other one). */
const DEPARTURE_PAD: Cell = [3, 5];
const ARRIVAL_PAD: Cell = [12, 5];

/** One entry side of the departure pad: the cell you stand on, the way you walk, and where that puts you. */
interface EntrySide {
  name: string;
  /** The open cell of the departure pad that the player steps from. */
  from: Cell;
  /** The way he walks into the pad. */
  walk: Direction;
  /** The force cell beside the arrival pad on that same side (he comes out of the pad onto it). */
  lane: Cell;
  /** The floor of that lane. */
  floor: string;
  /** The cell he is carried to and stops on. */
  lands: Cell;
  /** The pocket the landing cell belongs to. */
  pocket: 'NORTH' | 'EAST' | 'SOUTH' | 'WEST';
}

const ENTRY_SIDES: EntrySide[] = [
  { name: 'from the north side, walking south', from: [3, 4], walk: 'S', lane: [12, 6], floor: 'force_s', lands: [12, 7], pocket: 'SOUTH' },
  { name: 'from the west side, walking east', from: [2, 5], walk: 'E', lane: [13, 5], floor: 'force_e', lands: [14, 5], pocket: 'EAST' },
  { name: 'from the south side, walking north', from: [3, 6], walk: 'N', lane: [12, 4], floor: 'force_n', lands: [12, 3], pocket: 'NORTH' },
  { name: 'from the east side, walking west', from: [4, 5], walk: 'W', lane: [11, 5], floor: 'force_w', lands: [10, 5], pocket: 'WEST' }
];

/** The closed pockets around the arrival pad, each named by the cell its lane drops you on. */
const POCKET_CELLS = {
  NORTH: [[12, 3]],
  EAST: [[14, 5]],
  SOUTH: [[12, 7]],
  WEST: [
    [10, 4],
    [10, 5],
    [10, 6]
  ]
} as const satisfies Record<string, readonly Cell[]>;

const CHIP_CELLS = ['1,1', '3,6', '10,6'];
const KEY_CELL = '1,8';
const DOOR_CELL: Cell = [5, 5];
const SOCKET_CELL = '9,5';
const EXIT_CELL = '8,5';
const HINT_CELL = '1,4';
/** The solid wall column between the two pads. */
const HALL_WALL_COLUMN = 7;

/** Shortest win of the whole graph (drops allowed): the stored solution is that win. */
const PROVEN_SHORTEST_WIN = 33;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 4538;
const EXPECTED_CAN_WIN = 3893;
const EXPECTED_DEAD = 645;
/** Seconds the stored solution takes (128 ticks at 20 per second) and the limit set at about four times that. */
const EXPECTED_SOLUTION_SECONDS = 6.4;
const EXPECTED_TIME_LIMIT = 26;
const MIN_TIME_MARGIN = 3;
/** Ticks one entry may take to settle, and the most cells a ride may visit before it counts as a loop. */
const SETTLE_TICK_CAP = 200;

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

function playerAt(engine: GameEngine): string {
  return `${engine.getPlayer().x},${engine.getPlayer().y}`;
}

/** Plays a written action list and expects every action to be possible. */
function play(engine: GameEngine, text: string): void {
  decodeActions(text).forEach((action, i) => {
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

/** The same level with the player standing on a cell instead, facing a way. */
function startedAt(level: CompiledLevel, [x, y]: Cell, dir: Direction): CompiledLevel {
  return { ...level, playerStart: { x, y, dir } };
}

/** The pads of the level in reading order. */
function padsOf(level: CompiledLevel): Cell[] {
  return cellsOf(level, PAD_TILE).map((c) => c.split(',').map(Number) as unknown as Cell).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

/**
 * The cells a player can reach on foot from a cell: floor, hint and the cells that hold an item; force floor, pads, water, the
 * socket and the exit stop it, and so does the door unless it is let through.
 */
function footReach(level: CompiledLevel, from: Cell, doorOpen: boolean): Set<string> {
  const walkable = (x: number, y: number): boolean => {
    const id = level.terrain[y]?.[x];
    if (id === 'floor' || id === 'hint') return true;
    return doorOpen && id === DOOR_TILE;
  };
  const seen = new Set<string>([key(from)]);
  const queue: Cell[] = [from];
  for (let head = 0; head < queue.length; head++) {
    const at = queue[head];
    for (const [dx, dy] of NEIGHBOURS) {
      const next: Cell = [at[0] + dx, at[1] + dy];
      if (!walkable(next[0], next[1]) || seen.has(key(next))) continue;
      seen.add(key(next));
      queue.push(next);
    }
  }
  return seen;
}

/**
 * Follows a ride that starts on a force cell and may pass through the pads: the cells carried over, in order, and the cell it stops on.
 * A rider who is carried into a pad comes out of the other pad on the side he was moving toward, and rides on if that cell is force floor.
 */
function followRide(level: CompiledLevel, first: Cell): { cells: Cell[]; stop: Cell } {
  const pads = padsOf(level);
  const cells: Cell[] = [];
  const seen = new Set<string>();
  let at: Cell = first;
  while (isForce(terrainAt(level, at))) {
    expect(seen.has(key(at)), `ride from ${key(first)} revisits ${key(at)}`).toBe(false);
    seen.add(key(at));
    cells.push(at);
    const step = FORCE_STEP[level.terrain[at[1]][at[0]]];
    let next: Cell = [at[0] + step[0], at[1] + step[1]];
    if (terrainAt(level, next) === PAD_TILE) {
      const other = pads.find((p) => key(p) !== key(next)) as Cell;
      next = [other[0] + step[0], other[1] + step[1]];
    }
    at = next;
  }
  return { cells, stop: at };
}

describe('pilot level 50 Through the Wall', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('is the sixth level of chapter 4, after Freight', () => {
    const chapters = ConfigRegistry.getPilotChapters();
    expect(chapters.map((c) => c.id)).toEqual(['pilot_chapter_1', 'pilot_chapter_2', 'pilot_chapter_3', 'pilot_chapter_4']);
    expect(chapters[3].levels).toEqual(['epoxy_p_45', 'epoxy_p_46', 'epoxy_p_47', 'epoxy_p_48', 'epoxy_p_49', LEVEL_ID]);
  });

  it('replays its stored solution to a win in 33 moves with no drop and no chain push, and passes the validator with and without it', () => {
    const level = levelById(LEVEL_ID);
    expect(storedSolutionWins(level)).toBe(true);
    expect(level.solution?.length).toBe(PROVEN_SHORTEST_WIN);
    expect(level.solution).toMatch(/^[NESW]+$/);
    expect(level.solution).not.toContain(DROP_BOOTS_FORCE_LETTER);
    expect(replayStored(level, () => undefined).getChainPushCount()).toBe(0);
    expect(validatorIssues(level)).toEqual([]);
    expect(validatorIssues(level, false)).toEqual([]);
    expect(level.blockBudget).toBeUndefined();
  });

  it('is timed at about four times its stored solution and above the margin floor', () => {
    const level = levelById(LEVEL_ID);
    const engine = replayStored(level, () => undefined);
    const seconds = engine.getTick() / ConfigRegistry.getGame().timing.ticksPerSecond;
    expect(seconds).toBe(EXPECTED_SOLUTION_SECONDS);
    expect(level.timeLimitSeconds).toBe(EXPECTED_TIME_LIMIT);
    expect(level.timeLimitSeconds).toBeGreaterThanOrEqual(MIN_TIME_MARGIN * seconds);
    expect(level.timeLimitSeconds).toBeLessThan(5 * seconds);
  });

  it('is 16 wide and 10 high with no monster and no block, starts on the hint tile and holds three chips, one key, one door, a socket and an exit, and no water or fire', () => {
    const level = levelById(LEVEL_ID);
    expect(level.terrain[0]).toHaveLength(16);
    expect(level.terrain).toHaveLength(10);
    expect(level.chipsRequired).toBe(3);
    expect(level.entities).toEqual([]);
    expect(engineFor(level).getEntities()).toEqual([]);
    expect(cellsOf(level, 'hint')).toEqual([HINT_CELL]);
    expect(`${level.playerStart.x},${level.playerStart.y}`).toBe(HINT_CELL);
    expect(itemCells(level, 'chip').sort()).toEqual([...CHIP_CELLS].sort());
    expect(itemCells(level, KEY_ITEM)).toEqual([KEY_CELL]);
    expect(level.items.flat().filter((id) => id !== null && id !== 'chip' && id !== KEY_ITEM)).toEqual([]);
    expect(cellsOf(level, DOOR_TILE)).toEqual([key(DOOR_CELL)]);
    expect(level.terrain.flat().filter((id) => id.startsWith('door_') && id !== DOOR_TILE)).toEqual([]);
    expect(cellsOf(level, 'socket')).toEqual([SOCKET_CELL]);
    expect(cellsOf(level, 'exit')).toEqual([EXIT_CELL]);
    expect(cellsOf(level, 'water')).toEqual([]);
    expect(cellsOf(level, 'fire')).toEqual([]);
  });

  describe('the two pads', () => {
    it('holds exactly two plain teleporters, the departure pad first in reading order and the arrival pad second, on each side of a solid wall column', () => {
      const level = levelById(LEVEL_ID);
      expect(ConfigRegistry.getTile(PAD_TILE).isTeleporter).toBe(true);
      expect(padsOf(level).map(key)).toEqual([key(DEPARTURE_PAD), key(ARRIVAL_PAD)]);
      expect(DEPARTURE_PAD[0]).toBeLessThan(HALL_WALL_COLUMN);
      expect(ARRIVAL_PAD[0]).toBeGreaterThan(HALL_WALL_COLUMN);
      level.terrain.forEach((r) => expect(r[HALL_WALL_COLUMN]).toBe('wall'));
    });

    it('lets the departure pad be entered from four sides: three are open from the start and the east side lies behind the door', () => {
      const level = levelById(LEVEL_ID);
      const start: Cell = [level.playerStart.x, level.playerStart.y];
      const shut = footReach(level, start, false);
      const open = footReach(level, start, true);
      const sides = ENTRY_SIDES.map((side) => ({ side: side.walk, shut: shut.has(key(side.from)), open: open.has(key(side.from)) }));
      expect(sides).toEqual([
        { side: 'S', shut: true, open: true },
        { side: 'E', shut: true, open: true },
        { side: 'N', shut: true, open: true },
        { side: 'W', shut: false, open: true }
      ]);
      // Every side of the departure pad is one of the four cells the player enters from, and nothing else touches it.
      const around = NEIGHBOURS.map(([dx, dy]) => [DEPARTURE_PAD[0] + dx, DEPARTURE_PAD[1] + dy] as const).map(key);
      expect([...around].sort()).toEqual(ENTRY_SIDES.map((s) => key(s.from)).sort());
      // The door is the only way into the east side cell, and the key and the door are on the hall side of the wall.
      const east = ENTRY_SIDES[3].from;
      const doorBeyond: Cell = [DOOR_CELL[0] + 1, DOOR_CELL[1]];
      expect(shut.has(key(doorBeyond))).toBe(true);
      expect(terrainAt(level, [east[0] + 1, east[1]])).toBe(DOOR_TILE);
      expect(terrainAt(level, [east[0], east[1] - 1])).toBe('wall');
      expect(terrainAt(level, [east[0], east[1] + 1])).toBe('wall');
    });

    it.each(ENTRY_SIDES)('walked into $name, comes out of the arrival pad on the side the player was walking toward and is carried by the lane there to $lands', (side) => {
      const level = startedAt(levelById(LEVEL_ID), side.from, side.walk);
      const engine = engineFor(level);
      expect(playerAt(engine)).toBe(key(side.from));
      engine.attemptPlayerMove(side.walk);
      const seen: string[] = [];
      let guard = 0;
      while (guard++ < SETTLE_TICK_CAP && (seen.length === 0 || seen[seen.length - 1] !== key(side.lands) || engine.getPlayer().isSliding || engine.getPlayer().moveCooldown > 0)) {
        engine.tick();
        if (seen[seen.length - 1] !== playerAt(engine)) seen.push(playerAt(engine));
      }
      expect(engine.getPlayer().alive).toBe(true);
      expect(seen).toContain(key(side.lane));
      expect(seen[seen.length - 1]).toBe(key(side.lands));
      // He never stood on any of the other three lanes.
      const otherLanes = ENTRY_SIDES.filter((s) => s !== side).map((s) => key(s.lane));
      expect(seen.filter((c) => otherLanes.includes(c))).toEqual([]);
    });
  });

  describe('the force lanes around the arrival pad', () => {
    it('holds only force floor, in exactly four lanes of one cell, one on each side of the arrival pad, each flowing away from it', () => {
      const level = levelById(LEVEL_ID);
      const forceCells: string[] = [];
      level.terrain.forEach((r, y) =>
        r.forEach((id, x) => {
          if (ConfigRegistry.getTile(id).slideType === 'force') forceCells.push(`${x},${y}`);
        })
      );
      expect(forceCells.sort()).toEqual(ENTRY_SIDES.map((s) => key(s.lane)).sort());
      for (const side of ENTRY_SIDES) {
        expect(terrainAt(level, side.lane)).toBe(side.floor);
        const step = FORCE_STEP[side.floor];
        // The lane touches the arrival pad on the side the player walks toward, and flows away from it onto the landing cell.
        expect([side.lane[0] - ARRIVAL_PAD[0], side.lane[1] - ARRIVAL_PAD[1]]).toEqual([...step]);
        expect([side.lane[0] + step[0], side.lane[1] + step[1]]).toEqual([...side.lands]);
        expect(terrainAt(level, side.lands)).toBe('floor');
      }
    });

    it('has a wall on both flanks of every lane: the only open sides are the pad that feeds it and the landing cell it flows to', () => {
      const level = levelById(LEVEL_ID);
      const open: string[] = [];
      for (const side of ENTRY_SIDES) {
        const step = FORCE_STEP[side.floor];
        for (const [dx, dy] of NEIGHBOURS) {
          const there: Cell = [side.lane[0] + dx, side.lane[1] + dy];
          const isAhead = step[0] === dx && step[1] === dy;
          const isFeed = key(there) === key(ARRIVAL_PAD);
          const found = terrainAt(level, there);
          if (!isAhead && !isFeed && found !== 'wall') open.push(`${key(side.lane)} -> ${key(there)}: ${found}`);
        }
      }
      expect(open).toEqual([]);
    });

    it('never points a lane back into a pad, and no pad exit cell is a lane that points at its pad (a pad exit onto such a lane bounces forever)', () => {
      const level = levelById(LEVEL_ID);
      for (const pad of padsOf(level)) {
        for (const [dx, dy] of NEIGHBOURS) {
          const exit: Cell = [pad[0] + dx, pad[1] + dy];
          const id = terrainAt(level, exit);
          if (!isForce(id)) continue;
          const step = FORCE_STEP[id as string];
          const target: Cell = [exit[0] + step[0], exit[1] + step[1]];
          expect(key(target), `the lane at ${key(exit)} flows back into pad ${key(pad)}`).not.toBe(key(pad));
        }
      }
      // And no force cell at all flows into a pad.
      level.terrain.forEach((r, y) =>
        r.forEach((id, x) => {
          if (!isForce(id)) return;
          const step = FORCE_STEP[id];
          expect(terrainAt(level, [x + step[0], y + step[1]]), `force cell ${x},${y}`).not.toBe(PAD_TILE);
        })
      );
    });

    it('has no force loop, also across the pads: every ride ends on a cell that is not force floor, without ever visiting a cell twice', () => {
      const level = levelById(LEVEL_ID);
      level.terrain.forEach((r, y) =>
        r.forEach((id, x) => {
          if (!isForce(id)) return;
          const ride = followRide(level, [x, y]);
          expect(isForce(terrainAt(level, ride.stop)), `ride from ${x},${y} stops on ${key(ride.stop)}`).toBe(false);
          expect(ride.cells).toHaveLength(1);
        })
      );
    });

    it.each(ENTRY_SIDES)('cannot be walked back: from $lands, stepping against the lane toward the arrival pad changes nothing', (side) => {
      const level = startedAt(levelById(LEVEL_ID), side.from, side.walk);
      const engine = engineFor(level);
      play(engine, side.walk);
      expect(playerAt(engine)).toBe(key(side.lands));
      // The lane flows away from the pad in the way the player walked in, so the way toward the pad is the opposite one.
      const toward = OPPOSITE[side.walk];
      for (let i = 0; i < 4; i++) PieceSolver.play(engine, toward);
      for (let i = 0; i < 30; i++) engine.tick();
      expect(playerAt(engine)).toBe(key(side.lands));
      expect(engine.getPlayer().alive).toBe(true);
    });
  });

  describe('the pockets', () => {
    it('shuts each pocket in: on foot the pocket reaches only its own cells, so nothing leads out of it toward the arrival pad or the hall', () => {
      const level = levelById(LEVEL_ID);
      for (const side of ENTRY_SIDES) {
        const reach = footReach(level, side.lands, true);
        expect([...reach].sort()).toEqual(POCKET_CELLS[side.pocket].map(key).sort());
      }
    });

    it('puts the last chip, the socket and the exit in the west pocket, the one a player walking west comes out in, and nothing at all in the three others', () => {
      const level = levelById(LEVEL_ID);
      const west = new Set<string>([...POCKET_CELLS.WEST.map(key), SOCKET_CELL, EXIT_CELL]);
      expect(CHIP_CELLS.filter((c) => west.has(c))).toEqual(['10,6']);
      for (const pocket of ['NORTH', 'EAST', 'SOUTH'] as const) {
        for (const cell of POCKET_CELLS[pocket]) {
          expect(level.items[cell[1]][cell[0]]).toBeNull();
        }
      }
      // The socket sits between the landing cell of the west pocket and the exit.
      expect(footReach(level, ENTRY_SIDES[3].lands, true).has(SOCKET_CELL)).toBe(false);
      expect(terrainAt(level, [9, 5])).toBe('socket');
      expect(terrainAt(level, [8, 5])).toBe('exit');
      expect(terrainAt(level, [8, 4])).toBe('wall');
      expect(terrainAt(level, [8, 6])).toBe('wall');
    });
  });

  describe('one pass over the whole state graph', () => {
    let graph: StateGraph;

    beforeAll(() => {
      graph = exploreStateGraph(engineFor(levelById(LEVEL_ID)), { stateCap: STATE_CAP, allowDrops: true, trackDepth: true });
    }, PROOF_TIMEOUT_MS);

    it('holds no win shorter than 33 moves and the stored solution is that shortest win', () => {
      expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN);
      expect(levelById(LEVEL_ID).solution?.length).toBe(PROVEN_SHORTEST_WIN);
    });

    it('has a graph with 4538 states, key drops included, of which 3893 can still win and the other 645 are lost', () => {
      expect(graph.states).toBe(EXPECTED_STATES);
      expect(graph.expanded).toBe(EXPECTED_STATES);
      expect(graph.canWin).toBe(EXPECTED_CAN_WIN);
      expect(graph.dead).toBe(EXPECTED_DEAD);
      expect(graph.canWin + graph.dead).toBe(graph.states);
    });

    it('stores the shortest win as its solution, and putting the key down never shortens it', () => {
      const withDrops = searchShortestWin(engineFor(levelById(LEVEL_ID)), { stateCap: STATE_CAP, allowDrops: true });
      expect(withDrops?.length).toBe(PROVEN_SHORTEST_WIN);
      expect((withDrops?.actions ?? []).join('')).toBe(levelById(LEVEL_ID).solution);
      const noDrops = searchShortestWin(engineFor(levelById(LEVEL_ID)), { stateCap: STATE_CAP, allowDrops: false });
      expect(noDrops?.length).toBe(PROVEN_SHORTEST_WIN);
    }, PROOF_TIMEOUT_MS);
  });

  it('follows the stored plan: the top chip, the nook chip, the key, the door, the one walk west into the pad, the last chip and the exit', () => {
    const level = levelById(LEVEL_ID);
    const firsts: Record<string, number> = {};
    const note = (name: string, move: number): void => {
      if (firsts[name] === undefined) firsts[name] = move;
    };
    replayStored(level, (engine, move) => {
      if (engine.holdsItem(KEY_ITEM)) note('key taken', move);
      if (engine.getTerrain()[DOOR_CELL[1]][DOOR_CELL[0]] !== DOOR_TILE) note('door open', move);
      for (const left of [2, 1, 0]) if (engine.getChipsRemaining() === left) note(`${left} chips left`, move);
      if (engine.getPlayer().x > HALL_WALL_COLUMN) note('through the wall', move);
    });
    expect(firsts).toEqual({
      '2 chips left': 3,
      '1 chips left': 10,
      'key taken': 14,
      'door open': 27,
      'through the wall': 29,
      '0 chips left': 30
    });
  });
});

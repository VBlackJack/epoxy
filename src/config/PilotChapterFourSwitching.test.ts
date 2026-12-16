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

/** Ceiling of the exhaustive pass: the whole graph holds about 5800 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_51';
const PAD_TILE = 'teleport';
const BLOCK_TYPE = 'dirt_block';
const DEATH_WATER_REASON = 'hud.messages.death_water';

type Cell = readonly [number, number];

/** The force floor tiles: this level has none, and the test below pins that. */
const FORCE_FLOORS = ['force_n', 'force_e', 'force_s', 'force_w'];

const NEIGHBOURS: readonly Cell[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1]
];

/** The pad you walk into, then the pad you arrive on (reading order: the first pad sends to the other one). */
const DEPARTURE_PAD: Cell = [7, 3];
const ARRIVAL_PAD: Cell = [11, 5];

/** The two cells that give onto the departure pad: the corridor cell west of it and the cell north of it. */
const WEST_CELL: Cell = [6, 3];
const NORTH_CELL: Cell = [7, 2];
/** The four sides of the arrival pad: the passage north (to the exit), the water pit east, the alcove south, a wall west. */
const PASSAGE_CELL: Cell = [11, 4];
const PIT_CELL: Cell = [12, 5];
const ALCOVE_CELL: Cell = [11, 6];

/** The cell the block starts on, and the cell the player starts on (the hint tile). */
const BLOCK_START: Cell = [4, 3];
const HINT_CELL = '4,8';
const CHIP_CELLS = ['7,5', '9,3'];
const SOCKET_CELL = '12,1';
const EXIT_CELL = '13,1';
/** The solid wall column between the hall and the rooms behind the arrival pad. */
const HALL_WALL_COLUMN = 8;

/** Every cell the arrival side holds on foot: the passage and the corridor above it, and the chip nook. */
const FAR_SIDE_CELLS = ['11,4', '11,3', '11,2', '11,1', '10,3', '9,3'];

/** Shortest win of the whole graph (drops allowed): the stored solution is that win. */
const PROVEN_SHORTEST_WIN = 37;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 5821;
const EXPECTED_CAN_WIN = 2319;
const EXPECTED_DEAD = 3502;
/** Seconds the stored solution takes (144 ticks at 20 per second) and the limit set at about four times that. */
const EXPECTED_SOLUTION_SECONDS = 7.2;
const EXPECTED_TIME_LIMIT = 29;
const MIN_TIME_MARGIN = 3;
/** Ticks an entry may take to settle. */
const SETTLE_TICKS = 60;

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

function key(cell: Cell): string {
  return `${cell[0]},${cell[1]}`;
}

function terrainAt(level: CompiledLevel, cell: Cell): string | undefined {
  return level.terrain[cell[1]]?.[cell[0]];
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

/** The same level with the player standing on a cell, facing a way, and the block (if any) on another cell. */
function arranged(level: CompiledLevel, player: Cell, dir: Direction, block: Cell | null, terrain: Array<[Cell, string]> = []): CompiledLevel {
  const template = level.entities[0];
  const changed = level.terrain.map((row) => [...row]);
  for (const [[x, y], id] of terrain) changed[y][x] = id;
  return {
    ...level,
    terrain: changed,
    playerStart: { x: player[0], y: player[1], dir },
    entities: block === null ? [] : [{ ...template, x: block[0], y: block[1] }]
  };
}

/** Lets the engine run until everything has settled (or the player has died). */
function settle(engine: GameEngine): void {
  for (let i = 0; i < SETTLE_TICKS && engine.getPlayer().alive; i++) engine.tick();
}

/** The pads of the level in reading order. */
function padsOf(level: CompiledLevel): Cell[] {
  return cellsOf(level, PAD_TILE).map((c) => c.split(',').map(Number) as unknown as Cell).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

/** The cells a player can reach on foot from a cell: floor and hint (an item lies on floor); pads, water, the socket and the exit stop him. */
function footReach(level: CompiledLevel, from: Cell): Set<string> {
  const walkable = (x: number, y: number): boolean => {
    const id = level.terrain[y]?.[x];
    return id === 'floor' || id === 'hint';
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

describe('pilot level 51 Switching', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('is the seventh level of chapter 4, after Through the Wall', () => {
    const chapters = ConfigRegistry.getPilotChapters();
    expect(chapters.map((c) => c.id)).toEqual(['pilot_chapter_1', 'pilot_chapter_2', 'pilot_chapter_3', 'pilot_chapter_4', 'pilot_chapter_5']);
    expect(chapters[3].levels).toEqual(['epoxy_p_45', 'epoxy_p_46', 'epoxy_p_47', 'epoxy_p_48', 'epoxy_p_49', 'epoxy_p_50', LEVEL_ID, 'epoxy_p_52', 'epoxy_p_53', 'epoxy_p_54', 'epoxy_p_55']);
  });

  it('replays its stored solution to a win in 37 moves with no drop and no chain push, and passes the validator with and without it', () => {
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

  it('is 16 wide and 10 high with no monster, one dirt block, starts on the hint tile and holds two chips, a socket, an exit and one water cell, and no key, door, force floor or ice', () => {
    const level = levelById(LEVEL_ID);
    expect(level.terrain[0]).toHaveLength(16);
    expect(level.terrain).toHaveLength(10);
    expect(level.chipsRequired).toBe(2);
    expect(level.entities.map((e) => `${e.type}@${e.x},${e.y}`)).toEqual([`${BLOCK_TYPE}@${key(BLOCK_START)}`]);
    expect(engineFor(level).getEntities().filter((e) => e.kind !== 'block')).toEqual([]);
    expect(cellsOf(level, 'hint')).toEqual([HINT_CELL]);
    expect(`${level.playerStart.x},${level.playerStart.y}`).toBe(HINT_CELL);
    expect(itemCells(level, 'chip').sort()).toEqual([...CHIP_CELLS].sort());
    expect(level.items.flat().filter((id) => id !== null && id !== 'chip')).toEqual([]);
    expect(level.terrain.flat().filter((id) => id.startsWith('door_'))).toEqual([]);
    expect(cellsOf(level, 'socket')).toEqual([SOCKET_CELL]);
    expect(cellsOf(level, 'exit')).toEqual([EXIT_CELL]);
    expect(cellsOf(level, 'water')).toEqual([key(PIT_CELL)]);
    expect(cellsOf(level, 'fire')).toEqual([]);
    for (const id of FORCE_FLOORS) expect(cellsOf(level, id)).toEqual([]);
    level.terrain.flat().forEach((id) => expect(ConfigRegistry.getTile(id).slideType, id).not.toBe('ice'));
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

    it('lets the departure pad be entered from two sides only (the corridor cell west of it, the cell north of it), a wall on its other two', () => {
      const level = levelById(LEVEL_ID);
      const sides = NEIGHBOURS.map(([dx, dy]) => `${dx},${dy}:${terrainAt(level, [DEPARTURE_PAD[0] + dx, DEPARTURE_PAD[1] + dy])}`).sort();
      expect(sides).toEqual(['-1,0:floor', '0,-1:floor', '0,1:wall', '1,0:wall']);
      expect(key([DEPARTURE_PAD[0] - 1, DEPARTURE_PAD[1]])).toBe(key(WEST_CELL));
      expect(key([DEPARTURE_PAD[0], DEPARTURE_PAD[1] - 1])).toBe(key(NORTH_CELL));
    });

    it('gives the arrival pad three open sides, a passage north, a water pit east and a one-cell alcove south, and a wall west; the pit and the alcove are closed pockets', () => {
      const level = levelById(LEVEL_ID);
      const sides = NEIGHBOURS.map(([dx, dy]) => `${dx},${dy}:${terrainAt(level, [ARRIVAL_PAD[0] + dx, ARRIVAL_PAD[1] + dy])}`).sort();
      expect(sides).toEqual(['-1,0:wall', '0,-1:floor', '0,1:floor', '1,0:water']);
      expect(key([ARRIVAL_PAD[0], ARRIVAL_PAD[1] - 1])).toBe(key(PASSAGE_CELL));
      expect(key([ARRIVAL_PAD[0], ARRIVAL_PAD[1] + 1])).toBe(key(ALCOVE_CELL));
      // The pit and the alcove touch nothing but the pad: every other neighbour is a wall.
      for (const pocket of [PIT_CELL, ALCOVE_CELL]) {
        for (const [dx, dy] of NEIGHBOURS) {
          const there: Cell = [pocket[0] + dx, pocket[1] + dy];
          if (key(there) === key(ARRIVAL_PAD)) continue;
          expect(terrainAt(level, there), `around ${key(pocket)}: ${key(there)}`).toBe('wall');
        }
      }
    });

    it('cuts the hall off from everything behind the arrival pad on foot: the hall reaches both cells of the departure pad and no cell of the far side', () => {
      const level = levelById(LEVEL_ID);
      const hall = footReach(level, [level.playerStart.x, level.playerStart.y]);
      expect(hall.has(key(WEST_CELL))).toBe(true);
      expect(hall.has(key(NORTH_CELL))).toBe(true);
      for (const cell of [...FAR_SIDE_CELLS, key(ALCOVE_CELL)]) expect(hall.has(cell), cell).toBe(false);
      const far = footReach(level, PASSAGE_CELL);
      expect([...far].sort()).toEqual([...FAR_SIDE_CELLS].sort());
      // The chip of the far side, the socket and the exit are all on the far side, none in the hall.
      expect(far.has('9,3')).toBe(true);
      expect(hall.has('9,3')).toBe(false);
    });

    it.each([
      {
        name: 'walked into from the west cell with nothing parked, he comes out of the arrival pad east, onto the water, and drowns',
        player: WEST_CELL,
        dir: 'E' as Direction,
        block: BLOCK_START,
        terrain: [] as Array<[Cell, string]>,
        alive: false,
        at: key(PIT_CELL)
      },
      {
        name: 'walked into from the north cell with the alcove open, he comes out south, in the alcove, which is a closed pocket',
        player: NORTH_CELL,
        dir: 'S' as Direction,
        block: BLOCK_START,
        terrain: [] as Array<[Cell, string]>,
        alive: true,
        at: key(ALCOVE_CELL)
      },
      {
        name: 'walked into from the north cell with a block standing in the alcove, the south side is closed and he comes out north, in the passage',
        player: NORTH_CELL,
        dir: 'S' as Direction,
        block: ALCOVE_CELL,
        terrain: [] as Array<[Cell, string]>,
        alive: true,
        at: key(PASSAGE_CELL)
      },
      {
        name: 'walked into from the west cell with the pit bridged, he comes out east, on the dirt of the pit',
        player: WEST_CELL,
        dir: 'E' as Direction,
        block: null,
        terrain: [[PIT_CELL, 'dirt']] as Array<[Cell, string]>,
        alive: true,
        at: key(PIT_CELL)
      },
      {
        name: 'walked into from the west cell with a block standing on the bridged pit, the east side is closed and he comes out north, in the passage',
        player: WEST_CELL,
        dir: 'E' as Direction,
        block: PIT_CELL,
        terrain: [[PIT_CELL, 'dirt']] as Array<[Cell, string]>,
        alive: true,
        at: key(PASSAGE_CELL)
      }
    ])('the departure pad, $name', ({ player, dir, block, terrain, alive, at }) => {
      const level = arranged(levelById(LEVEL_ID), player, dir, block, terrain);
      const engine = engineFor(level);
      expect(engine.attemptPlayerMove(dir)).toBe(true);
      settle(engine);
      expect(engine.getPlayer().alive).toBe(alive);
      expect(playerAt(engine)).toBe(at);
      if (!alive) expect(engine.getPlayer().deathReasonKey).toBe(DEATH_WATER_REASON);
    });

    it('lets the way back be walked: from the bridged pit walking west into the arrival pad, or from the alcove walking north, he comes out of the departure pad on the side he was walking toward', () => {
      const level = levelById(LEVEL_ID);
      const back = engineFor(arranged(level, PIT_CELL, 'W', null, [[PIT_CELL, 'dirt']]));
      expect(back.attemptPlayerMove('W')).toBe(true);
      settle(back);
      expect(playerAt(back)).toBe(key(WEST_CELL));
      const up = engineFor(arranged(level, ALCOVE_CELL, 'N', null));
      expect(up.attemptPlayerMove('N')).toBe(true);
      settle(up);
      expect(playerAt(up)).toBe(key(NORTH_CELL));
    });
  });

  describe('the block and the pads', () => {
    it('a block pushed east from the west cell into the departure pad comes out straight ahead of the arrival pad, on the water of the pit: it sinks, the pit becomes dirt and the block is gone', () => {
      const engine = engineFor(arranged(levelById(LEVEL_ID), [5, 3], 'E', WEST_CELL));
      expect(engine.attemptPlayerMove('E')).toBe(true);
      settle(engine);
      expect(playerAt(engine)).toBe(key(WEST_CELL));
      expect(blockCells(engine)).toEqual([]);
      expect(engine.getTerrain()[PIT_CELL[1]][PIT_CELL[0]]).toBe('dirt');
      expect(engine.getPlayer().alive).toBe(true);
    });

    it('a block pushed south from the north cell into the departure pad comes out straight ahead of the arrival pad, in the alcove, and stays there: it closes the south side', () => {
      const engine = engineFor(arranged(levelById(LEVEL_ID), [7, 1], 'S', NORTH_CELL));
      expect(engine.attemptPlayerMove('S')).toBe(true);
      settle(engine);
      expect(playerAt(engine)).toBe(key(NORTH_CELL));
      expect(blockCells(engine)).toEqual([key(ALCOVE_CELL)]);
      expect(engine.getTerrain()[PIT_CELL[1]][PIT_CELL[0]]).toBe('water');
      expect(engine.getPlayer().alive).toBe(true);
    });

    it('a block parked in the alcove can never be pushed again: nothing but the arrival pad touches it, so the pusher would have to stand on the pad', () => {
      const level = levelById(LEVEL_ID);
      const engine = engineFor(arranged(level, PASSAGE_CELL, 'S', ALCOVE_CELL));
      // The player, walking onto the pad from the north, is sent away by it: he never gets to push the block.
      expect(engine.attemptPlayerMove('S')).toBe(true);
      settle(engine);
      expect(blockCells(engine)).toEqual([key(ALCOVE_CELL)]);
      expect(playerAt(engine)).toBe(key(NORTH_CELL));
    });

    it('gives every block a free way out of a pad it is pushed into: the cell straight ahead of the other pad, or of its own pad, is never a wall (so a block can never stay parked on a pad)', () => {
      const level = levelById(LEVEL_ID);
      const pads = padsOf(level);
      const ahead = (pad: Cell, [dx, dy]: Cell): string | undefined => terrainAt(level, [pad[0] + dx, pad[1] + dy]);
      let pushable = 0;
      const firstChoiceWalled: string[] = [];
      for (const pad of pads) {
        const other = pads.find((p) => key(p) !== key(pad)) as Cell;
        for (const [dx, dy] of NEIGHBOURS) {
          // The block is pushed in the direction (dx, dy): it comes from the cell behind the pad.
          const from = terrainAt(level, [pad[0] - dx, pad[1] - dy]);
          if (from === undefined || from === 'wall') continue;
          pushable++;
          const exits = [ahead(other, [dx, dy]), ahead(pad, [dx, dy])];
          expect(
            exits.some((id) => id !== undefined && id !== 'wall'),
            `pad ${key(pad)}, pushed (${dx},${dy}): ${exits.join(' / ')}`
          ).toBe(true);
          if (exits[0] === 'wall') firstChoiceWalled.push(`${key(pad)} pushed (${dx},${dy})`);
        }
      }
      // Both pads are pushed into from the sides that have a cell behind: two for the departure pad, three for the arrival pad.
      expect(pushable).toBe(5);
      // Only one push has its first choice walled: a block pushed south into the arrival pad from the passage, which then comes out
      // of its own pad into the alcove. No block can stand in the passage (the block-rest test over the whole graph pins that).
      expect(firstChoiceWalled).toEqual([`${key(ARRIVAL_PAD)} pushed (0,1)`]);
    });
  });

  describe('no block can ever crush the player', () => {
    it('keeps the cell a pushed block comes out on away from the pusher: the player who pushes toward a pad stands in the room of that pad, and cannot walk to the cell the block lands on', () => {
      const level = levelById(LEVEL_ID);
      const pads = padsOf(level);
      let checked = 0;
      for (const pad of pads) {
        const other = pads.find((p) => key(p) !== key(pad)) as Cell;
        for (const [dx, dy] of NEIGHBOURS) {
          const behind: Cell = [pad[0] - dx, pad[1] - dy];
          const id = terrainAt(level, behind);
          if (id === undefined || id === 'wall') continue;
          // After the push the player stands on the cell the block came from (the cell behind the pad).
          const exit: Cell = [other[0] + dx, other[1] + dy];
          expect(footReach(level, behind).has(key(exit)), `pusher at ${key(behind)}, block out at ${key(exit)}`).toBe(false);
          checked++;
        }
      }
      expect(checked).toBe(5);
    });

    it('has no force floor and no ice, so a block never rides after it comes out of a pad: it stops where it lands', () => {
      const level = levelById(LEVEL_ID);
      level.terrain.flat().forEach((id) => {
        expect(ConfigRegistry.getTile(id).slideType, id).toBeUndefined();
      });
    });

    it('has no pad exit that is a force lane pointing back at its pad (a pad exit onto such a lane would bounce forever): no force floor at all', () => {
      const level = levelById(LEVEL_ID);
      for (const pad of padsOf(level)) {
        for (const [dx, dy] of NEIGHBOURS) {
          expect(FORCE_FLOORS, `${key(pad)} + (${dx},${dy})`).not.toContain(terrainAt(level, [pad[0] + dx, pad[1] + dy]));
        }
      }
    });

    it('has no force loop across the pads: there is no force cell for a ride to start on', () => {
      const level = levelById(LEVEL_ID);
      const forceCells = level.terrain.flat().filter((id) => FORCE_FLOORS.includes(id));
      expect(forceCells).toEqual([]);
    });
  });

  describe('one pass over the whole state graph', () => {
    let graph: StateGraph;
    /** Every cell a block ever rests on, over every settled state, and whether one ever rested on a pad or on a chip or the hint tile. */
    const restedOn = new Set<string>();
    let onPad = 0;
    let onItemOrHint = 0;
    let blockCounts = new Set<number>();

    beforeAll(() => {
      const level = levelById(LEVEL_ID);
      const pads = new Set(padsOf(level).map(key));
      const chips = new Set(CHIP_CELLS);
      blockCounts = new Set<number>();
      graph = exploreStateGraph(engineFor(level), {
        stateCap: STATE_CAP,
        allowDrops: true,
        trackDepth: true,
        onState: (engine) => {
          const blocks = blockCells(engine);
          blockCounts.add(blocks.length);
          for (const cell of blocks) {
            restedOn.add(cell);
            if (pads.has(cell)) onPad++;
            if (chips.has(cell) || cell === HINT_CELL) onItemOrHint++;
          }
        }
      });
    }, PROOF_TIMEOUT_MS);

    it('holds no win shorter than 37 moves and the stored solution is that shortest win', () => {
      expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN);
      expect(levelById(LEVEL_ID).solution?.length).toBe(PROVEN_SHORTEST_WIN);
    });

    it('has a graph with 5821 states, of which 2319 can still win and the other 3502 are lost', () => {
      expect(graph.states).toBe(EXPECTED_STATES);
      expect(graph.expanded).toBe(EXPECTED_STATES);
      expect(graph.canWin).toBe(EXPECTED_CAN_WIN);
      expect(graph.dead).toBe(EXPECTED_DEAD);
      expect(graph.canWin + graph.dead).toBe(graph.states);
    });

    it('never leaves a block on a pad, over every state of the graph: it is on the board or sunk, and rests only on cells of the hall, never on a chip, the hint tile or the arrival side but the alcove', () => {
      expect(onPad).toBe(0);
      expect(onItemOrHint).toBe(0);
      expect([...blockCounts].sort()).toEqual([0, 1]);
      const outside = [...restedOn].filter((cell) => cell.split(',').map(Number)[0] >= HALL_WALL_COLUMN);
      expect(outside).toEqual([key(ALCOVE_CELL)]);
    });

    it('stores the shortest win as its solution, and putting anything down never shortens it', () => {
      const withDrops = searchShortestWin(engineFor(levelById(LEVEL_ID)), { stateCap: STATE_CAP, allowDrops: true });
      expect(withDrops?.length).toBe(PROVEN_SHORTEST_WIN);
      expect((withDrops?.actions ?? []).join('')).toBe(levelById(LEVEL_ID).solution);
      const noDrops = searchShortestWin(engineFor(levelById(LEVEL_ID)), { stateCap: STATE_CAP, allowDrops: false });
      expect(noDrops?.length).toBe(PROVEN_SHORTEST_WIN);
    }, PROOF_TIMEOUT_MS);
  });

  it('follows the stored plan: the far chip, the climb to the alcove, the block up and along to the cell north of the pad, the push into the pad, the walk south through it, the nook chip and the exit', () => {
    const level = levelById(LEVEL_ID);
    const firsts: Record<string, number> = {};
    const note = (name: string, move: number): void => {
      if (firsts[name] === undefined) firsts[name] = move;
    };
    replayStored(level, (engine, move) => {
      for (const left of [1, 0]) if (engine.getChipsRemaining() === left) note(`${left} chips left`, move);
      if (blockCells(engine).includes(key(NORTH_CELL))) note('block north of the pad', move);
      if (blockCells(engine).includes(key(ALCOVE_CELL))) note('block in the alcove', move);
      if (engine.getPlayer().x > HALL_WALL_COLUMN) note('through the wall', move);
    });
    expect(firsts).toEqual({
      '1 chips left': 6,
      'block north of the pad': 24,
      'block in the alcove': 27,
      'through the wall': 28,
      '0 chips left': 31
    });
  });
});

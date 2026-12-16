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
import { LevelValidator } from '../core/LevelValidator';
import { CompiledLevel } from '../core/types';
import { decodeActions, DROP_BOOTS_FORCE_LETTER, PieceSolver } from '../generator/PieceSolver';
import { storedSolutionWins } from '../generator/SolutionReplay';
import enLocale from '../locales/en.json';
import frLocale from '../locales/fr.json';
import { resolveMessage, TranslationNode } from '../i18n/messageFormat';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { applySearchAction, searchActions, searchShortestWin, searchStateKey } from '../test/pilotSearch';
import { exploreStateGraph, StateGraph } from '../test/pilotStateGraph';
import { ConfigRegistry } from './ConfigRegistry';

/** Ceiling of the exhaustive pass: the whole graph holds under 3000 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_58';
const PLATE = 'pressure_plate_red';
const DOOR_CLOSED = 'hold_door_red_closed';
const DOOR_OPEN = 'hold_door_red_open';
const BLOCK = 'dirt_block';

type Cell = readonly [number, number];

/** The start room, the junction cell (the first block sits on it) and the nook south of it where the player stands to push north. */
const START: Cell = [1, 6];
const JUNCTION_BLOCK: Cell = [3, 5];
const NOOK: Cell = [3, 6];
/** The lane north of the junction: four cells, the plate at its top end. */
const LANE_X = 3;
const LANE_TOP = 1;
const LANE_BOTTOM = 4;
const PLATE_CELL: Cell = [3, 1];
/** The pocket east of the lane: the second block waits in its south-east corner, a chip in its north-west corner. */
const POCKET_BLOCK: Cell = [6, 4];
const POCKET_TOP: Cell = [6, 3];
const POCKET_CHIP = '5,3';
/** The corridor along row 5: the water, the door and the two chip alcoves beyond the door. */
const CORRIDOR_ROW = 5;
const WATER: Cell = [7, 5];
const DOOR: Cell = [9, 5];
const ALCOVE_CHIPS = ['11,4', '10,6'];
const SOCKET_CELL = '12,6';
const EXIT_CELL = '12,7';
const CHIP_CELLS = ['2,6', POCKET_CHIP, ...ALCOVE_CHIPS];

/** Shortest win of the whole graph (drops allowed): the stored solution is that win. */
const PROVEN_SHORTEST_WIN = 30;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 2831;
const EXPECTED_CAN_WIN = 1103;
const EXPECTED_DEAD = 1728;
/** Seconds the stored solution takes (ticks at 20 per second) and the limit: four times that, the level brings two new tiles. */
const EXPECTED_SOLUTION_SECONDS = 5.8;
const EXPECTED_TIME_LIMIT = 24;
const TIME_MARGIN = 4;

/** Stored actions: after 6 the first block rests on the plate; after 18 the second block has filled the water. */
const BLOCK_ON_PLATE = 6;
const WATER_FILLED = 18;

const EN = enLocale as TranslationNode;
const FR = frLocale as TranslationNode;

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

function key(cell: Cell): string {
  return `${cell[0]},${cell[1]}`;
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

function terrainAt(level: CompiledLevel, cell: Cell): string | undefined {
  return level.terrain[cell[1]]?.[cell[0]];
}

function terrainNow(engine: GameEngine, [x, y]: Cell): string {
  return engine.getTerrain()[y][x];
}

function playerAt(engine: GameEngine): string {
  return `${engine.getPlayer().x},${engine.getPlayer().y}`;
}

function blocksAt(engine: GameEngine): string[] {
  return engine
    .getEntities()
    .filter((e) => e.kind === 'block')
    .map((e) => `${e.x},${e.y}`)
    .sort();
}

function validatorIssues(level: CompiledLevel, withSolution = true): string[] {
  return LevelValidator.validate(level, withSolution ? storedSolutionWins : undefined).issues.map((i) => `${i.severity}:${i.i18nKey}`);
}

/** Plays a written action list and expects every action to be possible. */
function play(engine: GameEngine, text: string): GameEngine {
  decodeActions(text).forEach((action, i) => {
    expect(PieceSolver.play(engine, action), `action ${i + 1} of ${text}`).toBe(true);
  });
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

function withTerrain(level: CompiledLevel, cells: readonly Cell[], id: string): CompiledLevel {
  const terrain = level.terrain.map((row) => [...row]);
  for (const [x, y] of cells) terrain[y][x] = id;
  return { ...level, terrain };
}

function withoutBlockAt(level: CompiledLevel, cell: Cell): CompiledLevel {
  return { ...level, entities: level.entities.filter((e) => !(e.x === cell[0] && e.y === cell[1])) };
}

/** What a breadth-first walk of every settled state sees of the blocks. */
interface BlockReach {
  /** Every cell a block stands on in some state. */
  cells: Set<string>;
  /** Whether some state has the water filled. */
  waterFilled: boolean;
}

function blockReach(level: CompiledLevel): BlockReach {
  const world = engineFor(level);
  const seen = new Set<string>([searchStateKey(world)]);
  const snapshots = [world.captureState()];
  const cells = new Set<string>(blocksAt(world));
  let waterFilled = false;
  for (let head = 0; head < snapshots.length; head++) {
    const from = snapshots[head];
    world.restoreState(from);
    for (const action of searchActions(world, true)) {
      world.restoreState(from);
      if (!applySearchAction(world, action) || world.isLevelCompleted()) continue;
      const id = searchStateKey(world);
      if (seen.has(id)) continue;
      seen.add(id);
      snapshots.push(world.captureState());
      blocksAt(world).forEach((c) => cells.add(c));
      if (terrainNow(world, WATER) !== 'water') waterFilled = true;
      expect(snapshots.length).toBeLessThan(STATE_CAP);
    }
  }
  return { cells, waterFilled };
}

describe('pilot level 58 Dead Weight', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('is the third level of chapter 5, Circuits, in both languages', () => {
    const chapters = ConfigRegistry.getPilotChapters();
    expect(chapters.map((c) => c.id)).toEqual(['pilot_chapter_1', 'pilot_chapter_2', 'pilot_chapter_3', 'pilot_chapter_4', 'pilot_chapter_5']);
    expect(chapters[4].levels).toEqual(['epoxy_p_56', 'epoxy_p_57', LEVEL_ID]);
    expect(resolveMessage(EN, 'pilot.levels.level_58.title')).toBe('Dead Weight');
    expect(resolveMessage(FR, 'pilot.levels.level_58.title')).toBe('Poids mort');
    expect(resolveMessage(EN, 'pilot.levels.level_58.hint')).toContain('red plate');
    expect(resolveMessage(FR, 'pilot.levels.level_58.hint')).toContain('plaque rouge');
    expect(levelById(LEVEL_ID).password).toBe('WGHT');
  });

  it('replays its stored solution to a win in 30 moves with no drop and no chain push, and passes the validator with and without it', () => {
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

  it('is timed at four times its stored solution (two new tiles) and not below the margin floor', () => {
    const level = levelById(LEVEL_ID);
    const engine = replayStored(level, () => undefined);
    const seconds = engine.getTick() / ConfigRegistry.getGame().timing.ticksPerSecond;
    expect(seconds).toBe(EXPECTED_SOLUTION_SECONDS);
    expect(level.timeLimitSeconds).toBe(EXPECTED_TIME_LIMIT);
    expect(level.timeLimitSeconds).toBe(Math.ceil(TIME_MARGIN * seconds));
  });

  it('is 14 wide and 9 high with two blocks and no monster, starts on the hint tile, and holds four chips, a socket, an exit and one stretch of water, and no key, ordinary door, fire, ice or force floor', () => {
    const level = levelById(LEVEL_ID);
    expect(level.terrain[0]).toHaveLength(14);
    expect(level.terrain).toHaveLength(9);
    expect(level.chipsRequired).toBe(4);
    expect(level.entities).toEqual([
      { type: BLOCK, x: JUNCTION_BLOCK[0], y: JUNCTION_BLOCK[1], dir: 'E' },
      { type: BLOCK, x: POCKET_BLOCK[0], y: POCKET_BLOCK[1], dir: 'S' }
    ]);
    expect(cellsOf(level, 'hint')).toEqual([key(START)]);
    expect(`${level.playerStart.x},${level.playerStart.y}`).toBe(key(START));
    expect(itemCells(level, 'chip').sort()).toEqual([...CHIP_CELLS].sort());
    expect(level.items.flat().filter((id) => id !== null && id !== 'chip')).toEqual([]);
    expect(cellsOf(level, 'socket')).toEqual([SOCKET_CELL]);
    expect(cellsOf(level, 'exit')).toEqual([EXIT_CELL]);
    expect(cellsOf(level, 'water')).toEqual([key(WATER)]);
    expect(level.terrain.flat().filter((id) => id.startsWith('door_'))).toEqual([]);
    for (const id of ['fire', 'force_n', 'force_e', 'force_s', 'force_w']) expect(cellsOf(level, id), id).toEqual([]);
    level.terrain.flat().forEach((id) => expect(ConfigRegistry.getTile(id).slideType, id).not.toBe('ice'));
  });

  describe('the plate and the door', () => {
    it('holds one red plate at the top of the lane and one red hold door in the corridor, shut at the start', () => {
      const level = levelById(LEVEL_ID);
      expect(cellsOf(level, PLATE)).toEqual([key(PLATE_CELL)]);
      expect(cellsOf(level, DOOR_CLOSED)).toEqual([key(DOOR)]);
      expect(cellsOf(level, DOOR_OPEN)).toEqual([]);
      expect(ConfigRegistry.getTile(PLATE).plateColor).toBe('red');
      expect(ConfigRegistry.getTile(DOOR_CLOSED).holdDoorColor).toBe('red');
      expect(ConfigRegistry.getTile(DOOR_CLOSED).holdDoorTogglesTo).toBe(DOOR_OPEN);
      expect(ConfigRegistry.getTile(DOOR_CLOSED).passableByPlayer).toBe(false);
      expect(ConfigRegistry.getTile(DOOR_OPEN).passableByPlayer).toBe(true);
    });

    it('opens the door while the player stands on the plate and shuts it the moment he steps off: he cannot hold the plate and walk through the door', () => {
      // The level without its blocks: the lane is free, so the player can walk up to the plate himself.
      const level = withoutBlockAt(withoutBlockAt(levelById(LEVEL_ID), JUNCTION_BLOCK), POCKET_BLOCK);
      const engine = engineFor(level);
      expect(terrainNow(engine, DOOR)).toBe(DOOR_CLOSED);
      play(engine, 'EENNNNN');
      expect(playerAt(engine)).toBe(key(PLATE_CELL));
      expect(terrainNow(engine, DOOR)).toBe(DOOR_OPEN);
      play(engine, 'S');
      expect(terrainNow(engine, DOOR)).toBe(DOOR_CLOSED);
      play(engine, 'N');
      expect(terrainNow(engine, DOOR)).toBe(DOOR_OPEN);
    });

    it('keeps the door open for good once the first block rests on the plate, and shut before: the block is the weight the player cannot be', () => {
      const level = levelById(LEVEL_ID);
      const doorByMove = new Map<number, string>();
      const playerOnPlate: number[] = [];
      replayStored(level, (engine, move) => {
        if (move < (level.solution?.length ?? 0)) doorByMove.set(move, terrainNow(engine, DOOR));
        if (playerAt(engine) === key(PLATE_CELL)) playerOnPlate.push(move);
      });
      for (let move = 1; move < BLOCK_ON_PLATE; move++) expect(doorByMove.get(move), `after move ${move}`).toBe(DOOR_CLOSED);
      for (let move = BLOCK_ON_PLATE; move < (level.solution?.length ?? 0); move++) expect(doorByMove.get(move), `after move ${move}`).toBe(DOOR_OPEN);
      // The player never stands on the plate: the block alone holds the door.
      expect(playerOnPlate).toEqual([]);
    });

    it('lets the player push the first block north up the lane onto the plate, four cells, and nowhere else but east along the corridor', () => {
      const level = levelById(LEVEL_ID);
      const north = engineFor(level);
      play(north, 'EENNNN');
      expect(blocksAt(north)).toEqual([key(PLATE_CELL), key(POCKET_BLOCK)].sort());
      expect(playerAt(north)).toBe('3,2');
      const east = engineFor(level);
      play(east, 'NEE');
      expect(blocksAt(east)).toEqual(['4,5', key(POCKET_BLOCK)].sort());
      expect(playerAt(east)).toBe(key(JUNCTION_BLOCK));
    });

    it('lets the player drop the second block from the pocket onto the corridor row and push it east into the water, which it fills', () => {
      const level = levelById(LEVEL_ID);
      const engine = engineFor(level);
      play(engine, (level.solution ?? '').slice(0, WATER_FILLED - 1));
      expect(blocksAt(engine)).toEqual([key(PLATE_CELL), '6,5'].sort());
      expect(terrainNow(engine, WATER)).toBe('water');
      play(engine, 'E');
      expect(blocksAt(engine)).toEqual([key(PLATE_CELL)]);
      expect(terrainNow(engine, WATER)).not.toBe('water');
      expect(playerAt(engine)).toBe('6,5');
    });
  });

  describe('the shape of the map', () => {
    it('is a lane of four cells north of the junction, walled on both flanks, with the plate at its end and the pocket and start room sealed from it', () => {
      const level = levelById(LEVEL_ID);
      for (let y = LANE_TOP; y <= LANE_BOTTOM; y++) {
        expect(terrainAt(level, [LANE_X - 1, y]), `west of the lane at row ${y}`).toBe('wall');
        expect(terrainAt(level, [LANE_X + 1, y]), `east of the lane at row ${y}`).toBe('wall');
        expect(terrainAt(level, [LANE_X, y]), `lane at row ${y}`).not.toBe('wall');
      }
      expect(terrainAt(level, [LANE_X, LANE_TOP - 1])).toBe('wall');
      expect(terrainAt(level, PLATE_CELL)).toBe(PLATE);
    });

    it('is a corridor along row 5 from the junction to the end, walled on both flanks except at the pocket (two cells), the nook south of the junction and the three alcoves', () => {
      const level = levelById(LEVEL_ID);
      const openNorth = [5, 6, 11];
      const openSouth = [10, 12];
      for (let x = 4; x <= 12; x++) {
        expect(terrainAt(level, [x, CORRIDOR_ROW - 1]) === 'wall', `north of ${x},${CORRIDOR_ROW}`).toBe(!openNorth.includes(x));
        expect(terrainAt(level, [x, CORRIDOR_ROW + 1]) === 'wall', `south of ${x},${CORRIDOR_ROW}`).toBe(!openSouth.includes(x));
      }
      expect(terrainAt(level, WATER)).toBe('water');
      expect(terrainAt(level, DOOR)).toBe(DOOR_CLOSED);
      expect(terrainAt(level, NOOK)).toBe('floor');
    });

    it('keeps a chip in the start room, in the pocket and in each alcove: every stretch of the way has something to take', () => {
      const level = levelById(LEVEL_ID);
      expect(itemCells(level, 'chip')).toContain('2,6');
      expect(itemCells(level, 'chip')).toContain(POCKET_CHIP);
      for (const cell of ALCOVE_CHIPS) expect(itemCells(level, 'chip')).toContain(cell);
      expect(terrainAt(level, POCKET_TOP)).toBe('floor');
    });
  });

  describe('which block reaches what', () => {
    it('lets the junction block reach the plate and the water, and the pocket block reach the water but never the lane or the plate', () => {
      const level = levelById(LEVEL_ID);
      const onlyJunction = blockReach(withoutBlockAt(level, POCKET_BLOCK));
      expect(onlyJunction.cells.has(key(PLATE_CELL))).toBe(true);
      expect(onlyJunction.waterFilled).toBe(true);
      const onlyPocket = blockReach(withoutBlockAt(level, JUNCTION_BLOCK));
      expect(onlyPocket.waterFilled).toBe(true);
      for (let y = LANE_TOP; y <= LANE_BOTTOM; y++) expect(onlyPocket.cells.has(`${LANE_X},${y}`), `lane row ${y}`).toBe(false);
      expect(onlyPocket.cells.has(key(JUNCTION_BLOCK))).toBe(false);
    }, PROOF_TIMEOUT_MS);
  });

  describe('the whole graph', () => {
    function explore(engine: GameEngine, trackDepth = false): StateGraph {
      return exploreStateGraph(engine, { stateCap: STATE_CAP, allowDrops: true, trackDepth });
    }

    it(`holds ${EXPECTED_STATES} settled states, ${EXPECTED_CAN_WIN} that can win and ${EXPECTED_DEAD} that cannot, and its shortest win is the stored solution`, () => {
      const level = levelById(LEVEL_ID);
      const graph = explore(engineFor(level), true);
      expect(graph.states).toBe(EXPECTED_STATES);
      expect(graph.expanded).toBe(EXPECTED_STATES);
      expect(graph.canWin).toBe(EXPECTED_CAN_WIN);
      expect(graph.dead).toBe(EXPECTED_DEAD);
      expect(graph.canWin + graph.dead).toBe(graph.states);
      expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN);
      expect(searchShortestWin(engineFor(level))?.length).toBe(PROVEN_SHORTEST_WIN);
    }, PROOF_TIMEOUT_MS);

    it('has no win without the plate: the door never opens, whatever the blocks do', () => {
      const graph = explore(engineFor(withTerrain(levelById(LEVEL_ID), [PLATE_CELL], 'floor')));
      expect(graph.canWin).toBe(0);
      expect(graph.dead).toBe(graph.states);
    }, PROOF_TIMEOUT_MS);

    it('needs the door: as plain floor, the level is won by a shorter line, the first block simply goes to the water', () => {
      const graph = explore(engineFor(withTerrain(levelById(LEVEL_ID), [DOOR], 'floor')), true);
      expect(graph.canWin).toBeGreaterThan(0);
      expect(graph.shortestWin as number).toBeLessThan(PROVEN_SHORTEST_WIN);
    }, PROOF_TIMEOUT_MS);

    it('needs the water: as plain floor, the level is still won but by a shorter line', () => {
      const graph = explore(engineFor(withTerrain(levelById(LEVEL_ID), [WATER], 'floor')), true);
      expect(graph.canWin).toBeGreaterThan(0);
      expect(graph.shortestWin as number).toBeLessThan(PROVEN_SHORTEST_WIN);
    }, PROOF_TIMEOUT_MS);

    it('has no win with only one block: the plate needs the junction block and the water needs a block too', () => {
      const level = levelById(LEVEL_ID);
      for (const cell of [JUNCTION_BLOCK, POCKET_BLOCK]) {
        const graph = explore(engineFor(withoutBlockAt(level, cell)));
        expect(graph.canWin, `without the block at ${key(cell)}`).toBe(0);
        expect(graph.dead).toBe(graph.states);
      }
    }, PROOF_TIMEOUT_MS);
  });
});

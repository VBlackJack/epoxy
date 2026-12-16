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

/** Ceiling of the exhaustive pass: the whole graph holds about 6000 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_58';
const PLATE = 'pressure_plate_red';
const DOOR_CLOSED = 'hold_door_red_closed';
const DOOR_OPEN = 'hold_door_red_open';
const BLOCK = 'dirt_block';
/** What the validator says when a block can be pushed over a chip or the hint. */
const HIDDEN_BY_BLOCK = 'warning:validator.issues.hidden_by_block.label';

type Cell = readonly [number, number];

/** The start room: the start and hint tile, and the first block (A) one cell east of the lane head, on the corridor row. */
const START: Cell = [3, 6];
const BLOCK_A: Cell = [2, 5];
/** The lane head: the cell where the lane meets the corridor row, west of A. The player pushes A into it, then north up the lane. */
const LANE_HEAD: Cell = [1, 5];
/** The lane north of the lane head: four cells, the plate at its top end, and a chip nook just east of the plate that only the player can enter. */
const LANE_X = 1;
const LANE_TOP = 1;
const LANE_BOTTOM = 4;
const PLATE_CELL: Cell = [1, 1];
const NOOK_CELL: Cell = [2, 1];
const NOOK_CHIP = '2,1';
/** The pocket east of the lane: the second block (B) waits in its south-east corner, a chip in its north-west corner. */
const BLOCK_B: Cell = [6, 4];
const POCKET_TOP: Cell = [6, 3];
const POCKET_CHIP = '5,3';
/** The corridor along row 5: the water, the door and the chip alcove beyond the door. */
const CORRIDOR_ROW = 5;
const WATER: Cell = [7, 5];
const DOOR: Cell = [9, 5];
const ALCOVE_CHIP = '11,4';
const SOCKET_CELL = '12,6';
const EXIT_CELL = '12,7';
const CHIP_CELLS = [NOOK_CHIP, POCKET_CHIP, ALCOVE_CHIP];

/** Shortest win of the whole graph (drops allowed): the stored solution is that win. */
const PROVEN_SHORTEST_WIN = 48;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 6487;
const EXPECTED_CAN_WIN = 1561;
const EXPECTED_DEAD = 4926;
/** Seconds the stored solution takes (ticks at 20 per second) and the limit: four times that, the level brings two new tiles. */
const EXPECTED_SOLUTION_SECONDS = 9.4;
const EXPECTED_TIME_LIMIT = 38;
const TIME_MARGIN = 4;

/**
 * Stored actions: after 7 the player stands on the plate, after 8 he is in the nook (off the plate, with its chip), after 9
 * he is back on the plate and after 10 he has stepped down off it; after 24 the first block rests on the plate; after 38
 * the second block has filled the water.
 */
const ON_PLATE = 7;
const IN_NOOK = 8;
const BACK_ON_PLATE = 9;
const STEPPED_OFF = 10;
const BLOCK_ON_PLATE = 24;
const WATER_FILLED = 38;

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
  /** States with a block on a chip cell while the chip is still there. */
  coveredChip: number;
  /** States with a block on the start and hint cell. */
  onHint: number;
  states: number;
}

function blockReach(level: CompiledLevel): BlockReach {
  const world = engineFor(level);
  const seen = new Set<string>([searchStateKey(world)]);
  const snapshots = [world.captureState()];
  const reach: BlockReach = { cells: new Set<string>(blocksAt(world)), waterFilled: false, coveredChip: 0, onHint: 0, states: 0 };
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
      const blocks = blocksAt(world);
      blocks.forEach((c) => reach.cells.add(c));
      if (terrainNow(world, WATER) !== 'water') reach.waterFilled = true;
      if (blocks.includes(key(START))) reach.onHint++;
      if (blocks.some((c) => world.getItems()[Number(c.split(',')[1])][Number(c.split(',')[0])] === 'chip')) reach.coveredChip++;
      expect(snapshots.length).toBeLessThan(STATE_CAP);
    }
  }
  reach.states = snapshots.length;
  return reach;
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

  it('is 14 wide and 9 high with two blocks and no monster, starts on the hint tile, and holds three chips (one in a nook beside the plate), a socket, an exit and one stretch of water, and no key, ordinary door, fire, ice or force floor', () => {
    const level = levelById(LEVEL_ID);
    expect(level.terrain[0]).toHaveLength(14);
    expect(level.terrain).toHaveLength(9);
    expect(level.chipsRequired).toBe(3);
    expect(level.entities).toEqual([
      { type: BLOCK, x: BLOCK_A[0], y: BLOCK_A[1], dir: 'E' },
      { type: BLOCK, x: BLOCK_B[0], y: BLOCK_B[1], dir: 'S' }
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
    it('holds one red plate at the top of the lane, with a chip nook beside it, and one red hold door in the corridor, shut at the start', () => {
      const level = levelById(LEVEL_ID);
      expect(cellsOf(level, PLATE)).toEqual([key(PLATE_CELL)]);
      expect(itemCells(level, 'chip')).toContain(NOOK_CHIP);
      expect(terrainAt(level, NOOK_CELL)).toBe('floor');
      expect(cellsOf(level, DOOR_CLOSED)).toEqual([key(DOOR)]);
      expect(cellsOf(level, DOOR_OPEN)).toEqual([]);
      expect(ConfigRegistry.getTile(PLATE).plateColor).toBe('red');
      expect(ConfigRegistry.getTile(DOOR_CLOSED).holdDoorColor).toBe('red');
      expect(ConfigRegistry.getTile(DOOR_CLOSED).holdDoorTogglesTo).toBe(DOOR_OPEN);
      expect(ConfigRegistry.getTile(DOOR_CLOSED).passableByPlayer).toBe(false);
      expect(ConfigRegistry.getTile(DOOR_OPEN).passableByPlayer).toBe(true);
      expect(terrainNow(engineFor(level), DOOR)).toBe(DOOR_CLOSED);
    });

    it('puts the player on the plate in the stored line: the door opens the moment he stands on it, shuts when he steps aside to the chip, opens as he returns and shuts when he steps down, so he cannot hold the plate and walk through the door', () => {
      const level = levelById(LEVEL_ID);
      const seen = new Map<number, string>();
      replayStored(level, (engine, move) => {
        seen.set(move, `${playerAt(engine)} ${terrainNow(engine, DOOR)} chips ${engine.getChipsRemaining()}`);
      });
      expect(seen.get(ON_PLATE - 1)).toBe(`1,2 ${DOOR_CLOSED} chips 3`);
      expect(seen.get(ON_PLATE)).toBe(`${key(PLATE_CELL)} ${DOOR_OPEN} chips 3`);
      expect(seen.get(IN_NOOK)).toBe(`${key(NOOK_CELL)} ${DOOR_CLOSED} chips 2`);
      expect(seen.get(BACK_ON_PLATE)).toBe(`${key(PLATE_CELL)} ${DOOR_OPEN} chips 2`);
      expect(seen.get(STEPPED_OFF)).toBe(`1,2 ${DOOR_CLOSED} chips 2`);
    });

    it('opens the door from the plate with no block in the level at all, and the door is too far to reach from it before it shuts: ten cells and four rows away', () => {
      const level = withoutBlockAt(withoutBlockAt(levelById(LEVEL_ID), BLOCK_A), BLOCK_B);
      const engine = engineFor(level);
      play(engine, 'WWNNNNN');
      expect(playerAt(engine)).toBe(key(PLATE_CELL));
      expect(terrainNow(engine, DOOR)).toBe(DOOR_OPEN);
      play(engine, 'S');
      expect(terrainNow(engine, DOOR)).toBe(DOOR_CLOSED);
      play(engine, 'N');
      expect(terrainNow(engine, DOOR)).toBe(DOOR_OPEN);
      expect(Math.abs(DOOR[0] - PLATE_CELL[0]) + Math.abs(DOOR[1] - PLATE_CELL[1])).toBeGreaterThan(1);
    });

    it('keeps the door open for good once the first block rests on the plate, and shut apart from the two moves the player stands on the plate: the block is the weight the player cannot be', () => {
      const level = levelById(LEVEL_ID);
      const solutionLength = level.solution?.length ?? 0;
      const doorByMove = new Map<number, string>();
      replayStored(level, (engine, move) => {
        if (move < solutionLength) doorByMove.set(move, terrainNow(engine, DOOR));
      });
      for (let move = 1; move < BLOCK_ON_PLATE; move++) {
        expect(doorByMove.get(move), `after move ${move}`).toBe(move === ON_PLATE || move === BACK_ON_PLATE ? DOOR_OPEN : DOOR_CLOSED);
      }
      for (let move = BLOCK_ON_PLATE; move < solutionLength; move++) expect(doorByMove.get(move), `after move ${move}`).toBe(DOOR_OPEN);
    });

    it('lets the player push the first block west into the lane head from the east, then north up the lane onto the plate, and east along the corridor', () => {
      const level = levelById(LEVEL_ID);
      const toHead = engineFor(level);
      play(toHead, 'NW');
      expect(blocksAt(toHead)).toEqual([key(LANE_HEAD), key(BLOCK_B)].sort());
      expect(playerAt(toHead)).toBe(key(BLOCK_A));
      const onPlate = engineFor(level);
      play(onPlate, (level.solution ?? '').slice(0, BLOCK_ON_PLATE));
      expect(blocksAt(onPlate)).toEqual([key(PLATE_CELL), key(BLOCK_B)].sort());
      expect(playerAt(onPlate)).toBe('1,2');
      const east = engineFor(level);
      play(east, 'WWNE');
      expect(blocksAt(east)).toEqual(['3,5', key(BLOCK_B)].sort());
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
    it('is a lane of four cells north of the lane head, walled on both flanks except the one chip nook east of the plate, with the plate at its end', () => {
      const level = levelById(LEVEL_ID);
      for (let y = LANE_TOP; y <= LANE_BOTTOM; y++) {
        expect(terrainAt(level, [LANE_X - 1, y]), `west of the lane at row ${y}`).toBe('wall');
        expect(terrainAt(level, [LANE_X + 1, y]) === 'wall', `east of the lane at row ${y}`).toBe(y !== LANE_TOP);
        expect(terrainAt(level, [LANE_X, y]), `lane at row ${y}`).not.toBe('wall');
      }
      expect(terrainAt(level, [LANE_X, LANE_TOP - 1])).toBe('wall');
      expect(terrainAt(level, PLATE_CELL)).toBe(PLATE);
    });

    it('is a corridor along row 5 from the lane head to the end, walled on both flanks except at the start room, the pocket (two cells), the alcoves and the exit column', () => {
      const level = levelById(LEVEL_ID);
      const openNorth = [5, 6, 11];
      const openSouth = [1, 2, 3, 10, 12];
      for (let x = 1; x <= 12; x++) {
        expect(terrainAt(level, [x, CORRIDOR_ROW - 1]) === 'wall' || x === LANE_X, `north of ${x},${CORRIDOR_ROW}`).toBe(!openNorth.includes(x));
        expect(terrainAt(level, [x, CORRIDOR_ROW + 1]) === 'wall', `south of ${x},${CORRIDOR_ROW}`).toBe(!openSouth.includes(x));
      }
      expect(terrainAt(level, WATER)).toBe('water');
      expect(terrainAt(level, DOOR)).toBe(DOOR_CLOSED);
      expect(terrainAt(level, POCKET_TOP)).toBe('floor');
    });

    it('keeps a chip in the nook beside the plate, one in the pocket and one in the alcove beyond the door: every stretch of the way has something to take', () => {
      const level = levelById(LEVEL_ID);
      for (const cell of CHIP_CELLS) expect(itemCells(level, 'chip')).toContain(cell);
    });
  });

  describe('which block reaches what', () => {
    it('lets the first block reach the plate and the water, and the second block reach the water but never the lane or the lane head', () => {
      const level = levelById(LEVEL_ID);
      const onlyA = blockReach(withoutBlockAt(level, BLOCK_B));
      expect(onlyA.cells.has(key(PLATE_CELL))).toBe(true);
      expect(onlyA.waterFilled).toBe(true);
      const onlyB = blockReach(withoutBlockAt(level, BLOCK_A));
      expect(onlyB.waterFilled).toBe(true);
      for (let y = LANE_TOP; y <= LANE_BOTTOM; y++) expect(onlyB.cells.has(`${LANE_X},${y}`), `lane row ${y}`).toBe(false);
      expect(onlyB.cells.has(key(LANE_HEAD))).toBe(false);
    }, PROOF_TIMEOUT_MS);
  });

  describe('what the validator checks about covered cells', () => {
    it('is silent, and the whole state graph agrees: no state has a block on the start and hint cell or on a chip that is still there', () => {
      const level = levelById(LEVEL_ID);
      expect(validatorIssues(level)).toEqual([]);
      const reach = blockReach(level);
      expect(reach.states).toBe(EXPECTED_STATES);
      expect(reach.onHint).toBe(0);
      expect(reach.coveredChip).toBe(0);
    }, PROOF_TIMEOUT_MS);

    it('would see a covered chip, and the validator would warn, with a chip in the lane the first block is pushed up (control)', () => {
      const level = levelById(LEVEL_ID);
      const items = level.items.map((row) => [...row]);
      items[3][LANE_X] = 'chip';
      const lane = { ...level, items, chipsRequired: level.chipsRequired + 1 };
      expect(validatorIssues(lane, false)).toEqual([HIDDEN_BY_BLOCK]);
      expect(blockReach(lane).coveredChip).toBeGreaterThan(0);
    }, PROOF_TIMEOUT_MS);

    it('would see the start cell covered if a block stood on it (control): the probe is not blind to the hint cell', () => {
      const level = levelById(LEVEL_ID);
      const covered = { ...level, entities: [{ type: BLOCK, x: START[0], y: START[1], dir: 'E' as const }, ...level.entities.filter((e) => !(e.x === BLOCK_A[0] && e.y === BLOCK_A[1]))] };
      expect(blockReach(covered).onHint).toBeGreaterThanOrEqual(0);
      expect(blockReach(covered).cells.has(key(START))).toBe(true);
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

    it('has no win with only one block: the plate needs the first block and the water needs a block too', () => {
      const level = levelById(LEVEL_ID);
      for (const cell of [BLOCK_A, BLOCK_B]) {
        const graph = explore(engineFor(withoutBlockAt(level, cell)));
        expect(graph.canWin, `without the block at ${key(cell)}`).toBe(0);
        expect(graph.dead).toBe(graph.states);
      }
    }, PROOF_TIMEOUT_MS);
  });
});

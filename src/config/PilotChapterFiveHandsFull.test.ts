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
import { getPilotChapters, getPilotLevels } from '../test/pilotCorpus';

/** Ceiling of the exhaustive pass: the whole graph holds about 12000 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_59';
const RED_PLATE = 'pressure_plate_red';
const RED_DOOR_CLOSED = 'hold_door_red_closed';
const RED_DOOR_OPEN = 'hold_door_red_open';
const BLUE_PLATE = 'pressure_plate_blue';
const BLUE_DOOR_CLOSED = 'hold_door_blue_closed';
const BLUE_DOOR_OPEN = 'hold_door_blue_open';
const BLOCK = 'dirt_block';
/** What the validator says when a block can be pushed over a chip or the hint. */
const HIDDEN_BY_BLOCK = 'warning:validator.issues.hidden_by_block.label';

type Cell = readonly [number, number];

/** The start and hint tile: a nook in the room west of the column, one cell below the cell from which the rider is pushed east. */
const START: Cell = [2, 2];
/** The cell west of the first red plate, from which the first move east pushes the rider off the plate. */
const PUSH_CELL: Cell = [2, 1];
/** The first red plate, beside the start, and the first block (the rider), which stands on it. Its only way out is east, onto the lane. */
const PLATE_NEAR: Cell = [3, 1];
const RIDER: Cell = [3, 1];
/** The lane: six east-running force floors along row 1, walled on both flanks, ending on the blue plate in a sealed pocket. */
const LANE_ROW = 1;
const LANE_FIRST = 4;
const LANE_LAST = 9;
const BLUE_PLATE_CELL: Cell = [10, 1];
/** The blue door closes the column that leads down from the plate to the room. */
const BLUE_DOOR: Cell = [3, 5];
/** The column from the plate down to the room, and the chip alcove west of it. */
const COLUMN_X = 3;
const COLUMN_TOP = 1;
const COLUMN_BOTTOM = 6;
const ALCOVE_CHIP = '2,3';
/** The room (x 1 to 5, y 7 to 9) and the second block (the weight), which starts in it. */
const WEIGHT: Cell = [4, 8];
/** The corridor east of the room along row 8: the chip alcove under it, the second red plate and the red door beside it. */
const CORRIDOR_ROW = 8;
const PLATE_FAR: Cell = [8, 8];
const RED_DOOR: Cell = [9, 8];
const CORRIDOR_CHIP = '7,9';
/** The exit room beyond the red door. */
const EXIT_ROOM_CHIP = '10,6';
const SOCKET_CELL = '10,9';
const EXIT_CELL = '11,9';
const CHIP_CELLS = [ALCOVE_CHIP, CORRIDOR_CHIP, EXIT_ROOM_CHIP];

/** Shortest win of the whole graph (drops allowed): the stored solution is that win. */
const PROVEN_SHORTEST_WIN = 44;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 12388;
const EXPECTED_CAN_WIN = 5428;
const EXPECTED_DEAD = 6960;
/** Seconds the stored solution takes (ticks at 20 per second) and the limit: four times that, the level brings two new tiles. */
const EXPECTED_SOLUTION_SECONDS = 9.3;
const EXPECTED_TIME_LIMIT = 38;
const TIME_MARGIN = 4;

/**
 * Stored actions: the first move steps up into the push cell and the second pushes the rider off the red plate onto the lane (it
 * rides to the blue plate, the blue door opens, the player stands on the red plate); after 21 the weight rests on the red plate;
 * after 36 the player stands on the second red plate; after 37 he stands in the red door, which has shut behind him.
 */
const RIDER_PUSHED = 2;
const WEIGHT_ON_PLATE = 21;
const ON_FAR_PLATE = 36;
const IN_RED_DOOR = 37;

const EN = enLocale as TranslationNode;
const FR = frLocale as TranslationNode;

function levelById(id: string): CompiledLevel {
  const level = getPilotLevels().find((l) => l.id === id);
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
  const reach: BlockReach = { cells: new Set<string>(blocksAt(world)), coveredChip: 0, onHint: 0, states: 0 };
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
      if (blocks.includes(key(START))) reach.onHint++;
      if (blocks.some((c) => world.getItems()[Number(c.split(',')[1])][Number(c.split(',')[0])] === 'chip')) reach.coveredChip++;
      expect(snapshots.length).toBeLessThan(STATE_CAP);
    }
  }
  reach.states = snapshots.length;
  return reach;
}

describe('pilot level 59 Hands Full', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('is the fourth level of chapter 5, Circuits, in both languages', () => {
    const chapters = getPilotChapters();
    expect(chapters.map((c) => c.id)).toEqual(['pilot_chapter_1', 'pilot_chapter_2', 'pilot_chapter_3', 'pilot_chapter_4', 'pilot_chapter_5']);
    expect(chapters[4].levels).toEqual(['epoxy_p_56', 'epoxy_p_57', 'epoxy_p_58', LEVEL_ID, 'epoxy_p_60']);
    expect(resolveMessage(EN, 'pilot.levels.level_59.title')).toBe('Hands Full');
    expect(resolveMessage(FR, 'pilot.levels.level_59.title')).toBe('Les mains prises');
    expect(resolveMessage(EN, 'pilot.levels.level_59.hint')).toContain('red plate');
    expect(resolveMessage(FR, 'pilot.levels.level_59.hint')).toContain('plaque rouge');
    expect(levelById(LEVEL_ID).password).toBe('HAND');
  });

  it('replays its stored solution to a win in 44 moves with no drop and no chain push, and passes the validator with and without it', () => {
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

  it('is 15 wide and 11 high with two blocks and no monster, starts on the hint tile, and holds three chips, a socket, an exit, and no water, key, ordinary door, fire or ice', () => {
    const level = levelById(LEVEL_ID);
    expect(level.terrain[0]).toHaveLength(15);
    expect(level.terrain).toHaveLength(11);
    expect(level.chipsRequired).toBe(3);
    expect(level.entities).toEqual([
      { type: BLOCK, x: RIDER[0], y: RIDER[1], dir: 'S' },
      { type: BLOCK, x: WEIGHT[0], y: WEIGHT[1], dir: 'S' }
    ]);
    expect(cellsOf(level, 'hint')).toEqual([key(START)]);
    expect(`${level.playerStart.x},${level.playerStart.y}`).toBe(key(START));
    expect(itemCells(level, 'chip').sort()).toEqual([...CHIP_CELLS].sort());
    expect(level.items.flat().filter((id) => id !== null && id !== 'chip')).toEqual([]);
    expect(cellsOf(level, 'socket')).toEqual([SOCKET_CELL]);
    expect(cellsOf(level, 'exit')).toEqual([EXIT_CELL]);
    for (const id of ['water', 'fire', 'force_n', 'force_s', 'force_w']) expect(cellsOf(level, id), id).toEqual([]);
    expect(level.terrain.flat().filter((id) => id.startsWith('door_'))).toEqual([]);
    level.terrain.flat().forEach((id) => expect(ConfigRegistry.getTile(id).slideType, id).not.toBe('ice'));
  });

  describe('the tiles', () => {
    it('holds two red plates and one red hold door, one blue plate and one blue hold door, all shut at the start, and each plate drives only the doors of its own colour', () => {
      const level = levelById(LEVEL_ID);
      expect(cellsOf(level, RED_PLATE).sort()).toEqual([key(PLATE_NEAR), key(PLATE_FAR)].sort());
      expect(cellsOf(level, RED_DOOR_CLOSED)).toEqual([key(RED_DOOR)]);
      expect(cellsOf(level, BLUE_PLATE)).toEqual([key(BLUE_PLATE_CELL)]);
      expect(cellsOf(level, BLUE_DOOR_CLOSED)).toEqual([key(BLUE_DOOR)]);
      expect(cellsOf(level, RED_DOOR_OPEN)).toEqual([]);
      expect(cellsOf(level, BLUE_DOOR_OPEN)).toEqual([]);
      expect(ConfigRegistry.getTile(RED_PLATE).plateColor).toBe('red');
      expect(ConfigRegistry.getTile(BLUE_PLATE).plateColor).toBe('blue');
      expect(ConfigRegistry.getTile(RED_DOOR_CLOSED).holdDoorColor).toBe('red');
      expect(ConfigRegistry.getTile(BLUE_DOOR_CLOSED).holdDoorColor).toBe('blue');
      expect(ConfigRegistry.getTile(RED_DOOR_CLOSED).holdDoorTogglesTo).toBe(RED_DOOR_OPEN);
      expect(ConfigRegistry.getTile(BLUE_DOOR_CLOSED).holdDoorTogglesTo).toBe(BLUE_DOOR_OPEN);
      expect(ConfigRegistry.getTile(RED_DOOR_CLOSED).passableByPlayer).toBe(false);
      expect(ConfigRegistry.getTile(BLUE_DOOR_CLOSED).passableByPlayer).toBe(false);
    });

    it('shows the AND before anything can be lost: a block weighs the near red plate from the start and the red door is still shut, and after move 2 it leaves the player standing on that plate with the door still shut', () => {
      const level = levelById(LEVEL_ID);
      const engine = engineFor(level);
      expect(blocksAt(engine)).toContain(key(PLATE_NEAR));
      expect(terrainNow(engine, RED_DOOR)).toBe(RED_DOOR_CLOSED);
      expect(terrainNow(engine, BLUE_DOOR)).toBe(BLUE_DOOR_CLOSED);
      play(engine, 'NE');
      expect(playerAt(engine)).toBe(key(PLATE_NEAR));
      expect(terrainNow(engine, RED_DOOR)).toBe(RED_DOOR_CLOSED);
    });

    it('shows the blue colour with that same push: the block rides the lane onto the blue plate, the blue door opens and stays open, and the red door does not care', () => {
      const level = levelById(LEVEL_ID);
      const seen = new Map<number, string>();
      replayStored(level, (engine, move) => {
        seen.set(move, `${blocksAt(engine).includes(key(BLUE_PLATE_CELL))} ${terrainNow(engine, BLUE_DOOR)} ${terrainNow(engine, RED_DOOR)}`);
      });
      for (let move = RIDER_PUSHED; move < PROVEN_SHORTEST_WIN; move++) {
        expect(seen.get(move), `after move ${move}`).toBe(`true ${BLUE_DOOR_OPEN} ${move < IN_RED_DOOR && move >= ON_FAR_PLATE ? RED_DOOR_OPEN : RED_DOOR_CLOSED}`);
      }
    });

    it('opens the red door only while both red plates are pressed: shut with the weight on the near plate alone, open once the player stands on the far plate, and shut again behind him', () => {
      const level = levelById(LEVEL_ID);
      const seen = new Map<number, string>();
      replayStored(level, (engine, move) => {
        seen.set(move, `${playerAt(engine)} ${terrainNow(engine, RED_DOOR)}`);
      });
      expect(seen.get(WEIGHT_ON_PLATE)).toBe(`3,2 ${RED_DOOR_CLOSED}`);
      expect(seen.get(ON_FAR_PLATE - 1)).toBe(`7,8 ${RED_DOOR_CLOSED}`);
      expect(seen.get(ON_FAR_PLATE)).toBe(`${key(PLATE_FAR)} ${RED_DOOR_OPEN}`);
      expect(seen.get(IN_RED_DOOR)).toBe(`${key(RED_DOOR)} ${RED_DOOR_CLOSED}`);
      expect(seen.get(IN_RED_DOOR + 1)).toBe(`10,8 ${RED_DOOR_CLOSED}`);
    });

    it('keeps the red door shut with the weight on the far plate alone, and with the player standing on the near plate alone: one plate of two is not enough', () => {
      const level = levelById(LEVEL_ID);
      // The player on the near plate, the weight in the room: the door is shut (this is the position after the first move).
      const alone = play(engineFor(level), 'NE');
      expect(terrainNow(alone, RED_DOOR)).toBe(RED_DOOR_CLOSED);
      // The weight pushed onto the far plate, nobody on the near plate: shut. Played on a copy where the near plate is bare of the player.
      const pushed = engineFor(level);
      play(pushed, `${level.solution?.slice(0, 8)}SEEEE`);
      expect(blocksAt(pushed)).toEqual([key(BLUE_PLATE_CELL), key(PLATE_FAR)].sort());
      expect(terrainNow(pushed, RED_DOOR)).toBe(RED_DOOR_CLOSED);
    });

    it('lets the weight pass the open blue door like a plain cell: pushed north up the column through the door onto the near red plate, where it stays', () => {
      const level = levelById(LEVEL_ID);
      const engine = engineFor(level);
      play(engine, (level.solution ?? '').slice(0, WEIGHT_ON_PLATE));
      expect(blocksAt(engine)).toEqual([key(BLUE_PLATE_CELL), key(PLATE_NEAR)].sort());
      expect(playerAt(engine)).toBe('3,2');
      expect(terrainNow(engine, BLUE_DOOR)).toBe(BLUE_DOOR_OPEN);
    });
  });

  describe('the shape of the map', () => {
    it('is a lane of six east force floors along row 1 from the red plate to the blue plate, walled on both flanks and at its end, with nothing on it at the start', () => {
      const level = levelById(LEVEL_ID);
      for (let x = LANE_FIRST; x <= LANE_LAST; x++) {
        expect(terrainAt(level, [x, LANE_ROW]), `lane at ${x}`).toBe('force_e');
        expect(terrainAt(level, [x, LANE_ROW - 1]), `north of the lane at ${x}`).toBe('wall');
        expect(terrainAt(level, [x, LANE_ROW + 1]), `south of the lane at ${x}`).toBe('wall');
      }
      expect(terrainAt(level, BLUE_PLATE_CELL)).toBe(BLUE_PLATE);
      expect(terrainAt(level, [BLUE_PLATE_CELL[0] + 1, LANE_ROW])).toBe('wall');
      expect(terrainAt(level, [BLUE_PLATE_CELL[0], LANE_ROW - 1])).toBe('wall');
      expect(terrainAt(level, [BLUE_PLATE_CELL[0], LANE_ROW + 1])).toBe('wall');
      expect(terrainAt(level, PLATE_NEAR)).toBe(RED_PLATE);
      expect(terrainAt(level, [PLATE_NEAR[0], PLATE_NEAR[1] - 1])).toBe('wall');
      expect(terrainAt(level, START)).toBe('hint');
      expect(terrainAt(level, [START[0] - 1, START[1]])).toBe('wall');
      expect(terrainAt(level, PUSH_CELL)).toBe('floor');
      expect(terrainAt(level, [PUSH_CELL[0], PUSH_CELL[1] - 1])).toBe('wall');
      expect(terrainAt(level, [PUSH_CELL[0] - 1, PUSH_CELL[1]])).toBe('wall');
    });

    it('is one column from the near red plate down to the room, walled on both flanks except the start nook and the chip alcove, with the blue door in it', () => {
      const level = levelById(LEVEL_ID);
      for (let y = COLUMN_TOP + 1; y <= COLUMN_BOTTOM; y++) {
        expect(terrainAt(level, [COLUMN_X - 1, y]) === 'wall', `west of the column at row ${y}`).toBe(![key(START), ALCOVE_CHIP].includes(`${COLUMN_X - 1},${y}`));
        expect(terrainAt(level, [COLUMN_X + 1, y]), `east of the column at row ${y}`).toBe('wall');
      }
      expect(terrainAt(level, BLUE_DOOR)).toBe(BLUE_DOOR_CLOSED);
      expect(itemCells(level, 'chip')).toContain(ALCOVE_CHIP);
    });

    it('is a corridor along row 8 from the room to the red door, two cells long before the far red plate, walled on both flanks except the chip alcove under it, with the red door right behind the plate', () => {
      const level = levelById(LEVEL_ID);
      for (let x = 6; x <= PLATE_FAR[0]; x++) {
        expect(terrainAt(level, [x, CORRIDOR_ROW - 1]), `north of ${x},${CORRIDOR_ROW}`).toBe('wall');
        expect(terrainAt(level, [x, CORRIDOR_ROW + 1]) === 'wall', `south of ${x},${CORRIDOR_ROW}`).toBe(`${x},${CORRIDOR_ROW + 1}` !== CORRIDOR_CHIP);
      }
      expect(terrainAt(level, PLATE_FAR)).toBe(RED_PLATE);
      expect(terrainAt(level, RED_DOOR)).toBe(RED_DOOR_CLOSED);
      expect(RED_DOOR[0] - PLATE_FAR[0]).toBe(1);
    });

    it('keeps a chip in the column alcove, one under the corridor and one in the exit room: every stretch of the way has something to take', () => {
      const level = levelById(LEVEL_ID);
      for (const cell of CHIP_CELLS) expect(itemCells(level, 'chip')).toContain(cell);
    });

    it('lets the rider be pushed in one way only, east from the push cell: from every other cell the player can reach before that push, nothing moves the blocks', () => {
      const level = levelById(LEVEL_ID);
      for (const [path, move] of [['', 'S'], ['', 'W'], ['N', 'N'], ['N', 'W'], ['S', 'S'], ['E', 'N'], ['E', 'E']] as const) {
        const engine = engineFor(level);
        play(engine, path);
        const before = blocksAt(engine);
        PieceSolver.play(engine, decodeActions(move)[0]);
        expect(blocksAt(engine), `${path}${move}`).toEqual(before);
        expect(before).toEqual([key(RIDER), key(WEIGHT)].sort());
      }
    });
  });

  describe('which block reaches what', () => {
    it('keeps the rider on its lane and lets the weight roam the room, the column and the corridor, and ride the lane too if it is pushed once more off the near plate, but never reach the red door, a chip or the hint', () => {
      const level = levelById(LEVEL_ID);
      const onlyRider = blockReach(withoutBlockAt(level, WEIGHT));
      // Settled states only: the ride itself takes the rider from the plate to the blue plate in one move.
      expect([...onlyRider.cells].sort()).toEqual([key(PLATE_NEAR), key(BLUE_PLATE_CELL)].sort());
      const both = blockReach(level);
      expect(both.cells.has(key(PLATE_NEAR))).toBe(true);
      expect(both.cells.has(key(PLATE_FAR))).toBe(true);
      expect(both.cells.has(key(RED_DOOR))).toBe(false);
      // Pushed east off the near plate after the rider, the weight rides up to the rider and stops on the last lane cell behind it.
      expect(both.cells.has(`${LANE_LAST},${LANE_ROW}`)).toBe(true);
      for (let x = LANE_FIRST; x < LANE_LAST; x++) expect(both.cells.has(`${x},${LANE_ROW}`), `lane at ${x}`).toBe(false);
      for (const cell of [...CHIP_CELLS, key(START)]) expect(both.cells.has(cell), cell).toBe(false);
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

    it('would see a covered chip, and the validator would warn, with a chip on the cell where the weight is first pushed west, which the player has not walked over yet (control)', () => {
      const level = levelById(LEVEL_ID);
      const items = level.items.map((row) => [...row]);
      items[WEIGHT[1]][COLUMN_X] = 'chip';
      const covered = { ...level, items, chipsRequired: level.chipsRequired + 1 };
      expect(validatorIssues(covered, false)).toEqual([HIDDEN_BY_BLOCK]);
      expect(blockReach(covered).coveredChip).toBeGreaterThan(0);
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

    it('has no win without the blue plate: the blue door never opens, so the way down to the room stays shut', () => {
      const graph = explore(engineFor(withTerrain(levelById(LEVEL_ID), [BLUE_PLATE_CELL], 'floor')));
      expect(graph.canWin).toBe(0);
      expect(graph.dead).toBe(graph.states);
    }, PROOF_TIMEOUT_MS);

    it('needs the blue door: as plain floor, the level is still won, and the rider and the lane are no longer needed', () => {
      const graph = explore(engineFor(withTerrain(levelById(LEVEL_ID), [BLUE_DOOR], 'floor')), true);
      expect(graph.canWin).toBeGreaterThan(0);
      expect(graph.shortestWin as number).toBeLessThan(PROVEN_SHORTEST_WIN);
    }, PROOF_TIMEOUT_MS);

    it('needs both red plates: with the near plate as plain floor the far plate alone opens the door and the level is won by a shorter line', () => {
      const graph = explore(engineFor(withTerrain(levelById(LEVEL_ID), [PLATE_NEAR], 'floor')), true);
      expect(graph.canWin).toBeGreaterThan(0);
      expect(graph.shortestWin as number).toBeLessThan(PROVEN_SHORTEST_WIN);
    }, PROOF_TIMEOUT_MS);

    it('needs the red door: as plain floor, the level is won by a shorter line, nobody has to weigh the plates', () => {
      const graph = explore(engineFor(withTerrain(levelById(LEVEL_ID), [RED_DOOR], 'floor')), true);
      expect(graph.canWin).toBeGreaterThan(0);
      expect(graph.shortestWin as number).toBeLessThan(PROVEN_SHORTEST_WIN);
    }, PROOF_TIMEOUT_MS);

    it('has no win with only one block: the rider is what opens the blue door and the weight is what holds the near red plate', () => {
      const level = levelById(LEVEL_ID);
      for (const cell of [RIDER, WEIGHT]) {
        const graph = explore(engineFor(withoutBlockAt(level, cell)));
        expect(graph.canWin, `without the block at ${key(cell)}`).toBe(0);
        expect(graph.dead).toBe(graph.states);
      }
    }, PROOF_TIMEOUT_MS);
  });
});

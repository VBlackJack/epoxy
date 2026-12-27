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

/** Ceiling of the exhaustive pass: the whole graph holds under 3000 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_60';
const BUTTON = 'button_brown';
const TRAP = 'trap';
const BLOCK = 'dirt_block';
/** What the validator says when a block can be pushed over a chip or the hint. */
const HIDDEN_BY_BLOCK = 'warning:validator.issues.hidden_by_block.label';

type Cell = readonly [number, number];

/** The start and hint tile: a nook north of the brown button, off the way of any block. */
const START: Cell = [8, 1];
/** The brown button, at the east end of the spur: a dead end, so a block that rests on it never leaves it. */
const BUTTON_CELL: Cell = [8, 2];
const SPUR_FIRST = 6;
const SPUR_ROW = 2;
/** The room (x 1 to 5, y 1 to 3), the key block A that starts in it, and the stub that leads from it down to the trap. */
const KEY_BLOCK: Cell = [3, 2];
const ROOM_LEFT = 1;
const ROOM_RIGHT = 5;
const ROOM_TOP = 1;
const ROOM_BOTTOM = 3;
const STUB: Cell = [3, 4];
/** The trap, with the second block (the plug) held in it at the start, and the water south of it. */
const TRAP_CELL: Cell = [3, 5];
const PLUG: Cell = [3, 5];
const WATER: Cell = [3, 6];
/** The corridor south of the water (row 7), the three chip alcoves above it, the socket and the exit. */
const CORRIDOR_ROW = 7;
const CORRIDOR_FIRST = 3;
const CORRIDOR_LAST = 10;
const CHIP_CELLS = ['5,6', '7,6', '9,6'];
const SOCKET_CELL = '11,7';
const EXIT_CELL = '12,7';

/** Shortest win of the whole graph (drops allowed): the stored solution is that win. */
const PROVEN_SHORTEST_WIN = 38;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 2767;
const EXPECTED_CAN_WIN = 1407;
const EXPECTED_DEAD = 1360;
/** Seconds the stored solution takes (ticks at 20 per second) and the limit: four times that, the level brings two new tiles. */
const EXPECTED_SOLUTION_SECONDS = 7.4;
const EXPECTED_TIME_LIMIT = 30;
const TIME_MARGIN = 4;
/** The floor every timed level keeps (minTimeMargin of tools/pilot-rhythm.json). */
const MIN_TIME_MARGIN = 3;

/**
 * Stored actions: after 1 the player stands on the brown button and the trap is open; after 2 he has stepped off it and the
 * trap holds again; after 14 the key block rests on the button and the player stands in the spur, the trap open for good;
 * after 21 the plug has been pushed out of the trap into the water.
 */
const ON_BUTTON = 1;
const OFF_BUTTON = 2;
const KEY_ON_BUTTON = 14;
const PLUG_PUSHED = 21;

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

function trapClosed(engine: GameEngine): boolean {
  return engine.isCellClosedTrap(TRAP_CELL[0], TRAP_CELL[1]);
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

describe('pilot level 60 Snare', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('is the fifth level of chapter 5, Circuits, in both languages', () => {
    const chapters = getPilotChapters();
    expect(chapters.map((c) => c.id)).toEqual(['pilot_chapter_1', 'pilot_chapter_2', 'pilot_chapter_3', 'pilot_chapter_4', 'pilot_chapter_5']);
    expect(chapters[4].levels).toEqual(['epoxy_p_56', 'epoxy_p_57', 'epoxy_p_58', 'epoxy_p_59', LEVEL_ID]);
    expect(resolveMessage(EN, 'pilot.levels.level_60.title')).toBe('Snare');
    expect(resolveMessage(FR, 'pilot.levels.level_60.title')).toBe('Collet');
    expect(resolveMessage(EN, 'pilot.levels.level_60.hint')).toContain('brown button');
    expect(resolveMessage(FR, 'pilot.levels.level_60.hint')).toContain('bouton brun');
    expect(levelById(LEVEL_ID).password).toBe('SNAR');
  });

  it('replays its stored solution to a win in 38 moves with no drop and no chain push, and passes the validator with and without it', () => {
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
    expect(level.timeLimitSeconds).toBeGreaterThanOrEqual(MIN_TIME_MARGIN * seconds);
  });

  it('is 14 wide and 9 high with two blocks and no monster, starts on the hint tile, and holds three chips, a socket, an exit, one water, and no key, ordinary door, fire, ice or force floor', () => {
    const level = levelById(LEVEL_ID);
    expect(level.terrain[0]).toHaveLength(14);
    expect(level.terrain).toHaveLength(9);
    expect(level.chipsRequired).toBe(3);
    expect(level.entities).toEqual([
      { type: BLOCK, x: KEY_BLOCK[0], y: KEY_BLOCK[1], dir: 'S' },
      { type: BLOCK, x: PLUG[0], y: PLUG[1], dir: 'S' }
    ]);
    expect(cellsOf(level, 'hint')).toEqual([key(START)]);
    expect(`${level.playerStart.x},${level.playerStart.y}`).toBe(key(START));
    expect(itemCells(level, 'chip').sort()).toEqual([...CHIP_CELLS].sort());
    expect(level.items.flat().filter((id) => id !== null && id !== 'chip')).toEqual([]);
    expect(cellsOf(level, 'socket')).toEqual([SOCKET_CELL]);
    expect(cellsOf(level, 'exit')).toEqual([EXIT_CELL]);
    expect(cellsOf(level, 'water')).toEqual([key(WATER)]);
    for (const id of ['fire', 'force_n', 'force_s', 'force_w', 'force_e']) expect(cellsOf(level, id), id).toEqual([]);
    expect(level.terrain.flat().filter((id) => id.startsWith('door_') || id.startsWith('hold_door'))).toEqual([]);
    level.terrain.flat().forEach((id) => expect(ConfigRegistry.getTile(id).slideType, id).not.toBe('ice'));
  });

  describe('the tiles', () => {
    it('holds one brown button and one trap, linked to each other by an explicit trap link, with the second block already held in the trap', () => {
      const level = levelById(LEVEL_ID);
      expect(cellsOf(level, BUTTON)).toEqual([key(BUTTON_CELL)]);
      expect(cellsOf(level, TRAP)).toEqual([key(TRAP_CELL)]);
      expect(level.trapLinks).toEqual([{ buttonX: BUTTON_CELL[0], buttonY: BUTTON_CELL[1], trapX: TRAP_CELL[0], trapY: TRAP_CELL[1] }]);
      expect(ConfigRegistry.getTile(BUTTON).buttonAction).toBe('hold_trap');
      expect(ConfigRegistry.getTile(TRAP).isTrap).toBe(true);
      expect(blocksAt(engineFor(level))).toContain(key(PLUG));
      expect(trapClosed(engineFor(level))).toBe(true);
    });

    it('shows the rule in the first two moves, before anything can be lost: the trap holds the block, stepping on the button opens it, and stepping off closes it again', () => {
      const engine = engineFor(levelById(LEVEL_ID));
      expect(trapClosed(engine)).toBe(true);
      play(engine, 'S');
      expect(playerAt(engine)).toBe(key(BUTTON_CELL));
      expect(trapClosed(engine)).toBe(false);
      play(engine, 'W');
      expect(playerAt(engine)).toBe('7,2');
      expect(trapClosed(engine)).toBe(true);
      expect(blocksAt(engine)).toEqual([key(KEY_BLOCK), key(PLUG)].sort());
    });

    it('does not let the held block be pushed out while the trap is closed: from the stub, a push south moves nothing', () => {
      const level = levelById(LEVEL_ID);
      const engine = engineFor(level);
      // Off the button, west along the spur into the room, then down its south row to the head of the stub.
      play(engine, 'SWWWSWWS');
      expect(playerAt(engine)).toBe(key(STUB));
      expect(trapClosed(engine)).toBe(true);
      play(engine, 'S');
      expect(playerAt(engine)).toBe(key(STUB));
      expect(blocksAt(engine)).toContain(key(PLUG));
    });

    it('opens the trap for good with the key block on the button: it stays open from move 14 to the end, whatever the player does after', () => {
      const level = levelById(LEVEL_ID);
      const seen = new Map<number, string>();
      replayStored(level, (engine, move) => {
        seen.set(move, `${trapClosed(engine)} ${blocksAt(engine).includes(key(BUTTON_CELL))}`);
      });
      expect(seen.get(ON_BUTTON)).toBe('false false');
      expect(seen.get(OFF_BUTTON)).toBe('true false');
      for (let move = OFF_BUTTON; move < KEY_ON_BUTTON; move++) expect(seen.get(move), `after move ${move}`).toBe('true false');
      for (let move = KEY_ON_BUTTON; move <= PROVEN_SHORTEST_WIN; move++) expect(seen.get(move), `after move ${move}`).toBe('false true');
    });

    it('lets the player walk through the open trap after the plug is pushed out into the water: the water is filled and the player stands in the trap cell', () => {
      const level = levelById(LEVEL_ID);
      const engine = engineFor(level);
      play(engine, (level.solution ?? '').slice(0, PLUG_PUSHED));
      expect(playerAt(engine)).toBe(key(TRAP_CELL));
      expect(trapClosed(engine)).toBe(false);
      expect(blocksAt(engine)).toEqual([key(BUTTON_CELL)]);
      expect(engine.getTerrain()[WATER[1]][WATER[0]]).not.toBe('water');
    });
  });

  describe('the shape of the map', () => {
    it('is a nook for the start and hint north of the button, a spur of two floor cells and the button along row 2 to the room, walled on both flanks and at its end', () => {
      const level = levelById(LEVEL_ID);
      expect(terrainAt(level, START)).toBe('hint');
      for (const cell of [[START[0] - 1, START[1]], [START[0] + 1, START[1]], [START[0], START[1] - 1]] as const) expect(terrainAt(level, cell)).toBe('wall');
      for (let x = SPUR_FIRST; x < BUTTON_CELL[0]; x++) {
        expect(terrainAt(level, [x, SPUR_ROW]), `spur at ${x}`).toBe('floor');
        expect(terrainAt(level, [x, SPUR_ROW - 1]), `north of the spur at ${x}`).toBe('wall');
        expect(terrainAt(level, [x, SPUR_ROW + 1]), `south of the spur at ${x}`).toBe('wall');
      }
      expect(terrainAt(level, BUTTON_CELL)).toBe(BUTTON);
      expect(terrainAt(level, [BUTTON_CELL[0] + 1, BUTTON_CELL[1]])).toBe('wall');
      expect(terrainAt(level, [BUTTON_CELL[0], BUTTON_CELL[1] + 1])).toBe('wall');
    });

    it('is a room of five by three cells with one way out east into the spur and one south into the stub, and a stub of one cell above the trap', () => {
      const level = levelById(LEVEL_ID);
      for (let y = ROOM_TOP; y <= ROOM_BOTTOM; y++) {
        for (let x = ROOM_LEFT; x <= ROOM_RIGHT; x++) expect(terrainAt(level, [x, y]), `room at ${x},${y}`).toBe('floor');
        expect(terrainAt(level, [ROOM_LEFT - 1, y])).toBe('wall');
        expect(terrainAt(level, [ROOM_RIGHT + 1, y]) === 'floor', `east of the room at row ${y}`).toBe(y === SPUR_ROW);
      }
      expect(terrainAt(level, STUB)).toBe('floor');
      expect(terrainAt(level, [STUB[0] - 1, STUB[1]])).toBe('wall');
      expect(terrainAt(level, [STUB[0] + 1, STUB[1]])).toBe('wall');
      expect(terrainAt(level, [TRAP_CELL[0] - 1, TRAP_CELL[1]])).toBe('wall');
      expect(terrainAt(level, [TRAP_CELL[0] + 1, TRAP_CELL[1]])).toBe('wall');
      expect(terrainAt(level, WATER)).toBe('water');
      expect(terrainAt(level, [WATER[0] - 1, WATER[1]])).toBe('wall');
      expect(terrainAt(level, [WATER[0] + 1, WATER[1]])).toBe('wall');
    });

    it('is a corridor along row 7 from the foot of the water to the socket, walled on both flanks except the three chip alcoves above it, with something to take in every stretch', () => {
      const level = levelById(LEVEL_ID);
      for (let x = CORRIDOR_FIRST; x <= CORRIDOR_LAST; x++) {
        expect(terrainAt(level, [x, CORRIDOR_ROW]), `corridor at ${x}`).toBe('floor');
        expect(terrainAt(level, [x, CORRIDOR_ROW + 1]), `south of the corridor at ${x}`).toBe('wall');
        expect(terrainAt(level, [x, CORRIDOR_ROW - 1]) === 'wall', `north of the corridor at ${x}`).toBe(![5, 7, 9].includes(x) && x !== CORRIDOR_FIRST);
      }
      for (const cell of CHIP_CELLS) {
        const [x, y] = cell.split(',').map(Number);
        expect(terrainAt(level, [x, y - 1])).toBe('wall');
        expect(terrainAt(level, [x - 1, y])).toBe('wall');
        expect(terrainAt(level, [x + 1, y])).toBe('wall');
      }
    });
  });

  describe('which block reaches what', () => {
    it('keeps the key block in the room and the spur, and the plug in the trap or the water: no block ever reaches a chip, the corridor, the nook or the hint', () => {
      const level = levelById(LEVEL_ID);
      const reach = blockReach(level);
      const corridor = Array.from({ length: CORRIDOR_LAST - CORRIDOR_FIRST + 1 }, (_, i) => `${CORRIDOR_FIRST + i},${CORRIDOR_ROW}`);
      for (const cell of [...CHIP_CELLS, key(START), ...corridor]) expect(reach.cells.has(cell), cell).toBe(false);
      expect(reach.cells.has(key(BUTTON_CELL))).toBe(true);
      expect(reach.cells.has(key(STUB))).toBe(true);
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

    it('would see a covered chip, and the validator would warn, with a chip in the room where the key block starts (control)', () => {
      const level = levelById(LEVEL_ID);
      const items = level.items.map((row) => [...row]);
      items[KEY_BLOCK[1]][KEY_BLOCK[0] + 1] = 'chip';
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

    it('has no win without the brown button: the trap never opens, the plug stays in it and the water stays open', () => {
      const graph = explore(engineFor(withTerrain(levelById(LEVEL_ID), [BUTTON_CELL], 'floor')));
      expect(graph.canWin).toBe(0);
      expect(graph.dead).toBe(graph.states);
    }, PROOF_TIMEOUT_MS);

    it('needs the trap: as plain floor, the plug is pushed into the water at once and the level is won by a shorter line', () => {
      const graph = explore(engineFor(withTerrain(levelById(LEVEL_ID), [TRAP_CELL], 'floor')), true);
      expect(graph.canWin).toBeGreaterThan(0);
      expect(graph.shortestWin as number).toBeLessThan(PROVEN_SHORTEST_WIN);
    }, PROOF_TIMEOUT_MS);

    it('has no win with only one block: the key block is what opens the trap and the plug is what fills the water', () => {
      const level = levelById(LEVEL_ID);
      for (const cell of [KEY_BLOCK, PLUG]) {
        const graph = explore(engineFor(withoutBlockAt(level, cell)));
        expect(graph.canWin, `without the block at ${key(cell)}`).toBe(0);
        expect(graph.dead).toBe(graph.states);
      }
    }, PROOF_TIMEOUT_MS);
  });
});

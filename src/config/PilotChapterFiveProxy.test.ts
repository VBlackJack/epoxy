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
import { searchShortestWin } from '../test/pilotSearch';
import { exploreStateGraph, StateGraph } from '../test/pilotStateGraph';
import { ConfigRegistry } from './ConfigRegistry';
import { getPilotChapters, getPilotLevels } from '../test/pilotCorpus';

/** Ceiling of the exhaustive pass: the whole graph holds about 2000 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_57';
const OPEN_WALL = 'toggle_wall_open';
const CLOSED_WALL = 'toggle_wall_closed';
const BUTTON = 'button_green';
const BLOCK = 'dirt_block';

type Cell = readonly [number, number];

/** The start room: the start and hint tile, and the block one cell east and below it, over the corridor row. */
const START: Cell = [1, 3];
const BLOCK_START: Cell = [2, 4];
/** The closed wall over the north chip: it opens with the press. */
const CHIP_WALL: Cell = [1, 2];
const NORTH_CHIP = '1,1';
/** The corridor along the south row, the button in it, and the open wall just east of the button. */
const CORRIDOR_ROW = 5;
const BUTTON_CELL: Cell = [7, 5];
const GATE: Cell = [8, 5];
const WATER: Cell = [10, 5];
const EAST_CHIPS = ['11,5', '12,5'];
const SOCKET_CELL = '13,5';
const EXIT_CELL = '14,5';
const CHIP_CELLS = [NORTH_CHIP, ...EAST_CHIPS];

/** Shortest win of the whole graph (drops allowed): the stored solution is that win. */
const PROVEN_SHORTEST_WIN = 39;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 1977;
const EXPECTED_CAN_WIN = 1567;
const EXPECTED_DEAD = 410;
/** Seconds the stored solution takes (ticks at 20 per second) and the limit: three times that, rounded up (no new tile here). */
const EXPECTED_SOLUTION_SECONDS = 7.6;
const EXPECTED_TIME_LIMIT = 23;
const MIN_TIME_MARGIN = 3;

/** Stored actions: after 8 the player stands on the button (first press), after 29 the block rests on it, after 30 he pushed it off. */
const ON_BUTTON_BY_HAND = 8;
const BLOCK_PARKED = 29;
const BLOCK_PUSHED_OFF = 30;
const STEPPED_OFF = 31;
const BACK_ON_BUTTON = 32;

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

/** The two green walls as one word: o for open, c for closed (wall over the north chip, wall east of the button). */
function wallState(engine: GameEngine): string {
  return [CHIP_WALL, GATE].map((cell) => (terrainNow(engine, cell) === OPEN_WALL ? 'o' : 'c')).join('');
}

/** Walls as the level starts, and as one press leaves them. */
const WALLS_AT_START = 'co';
const WALLS_FLIPPED = 'oc';

describe('pilot level 57 Proxy', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('is the second level of chapter 5, Circuits, in both languages', () => {
    const chapters = getPilotChapters();
    expect(chapters.map((c) => c.id)).toEqual(['pilot_chapter_1', 'pilot_chapter_2', 'pilot_chapter_3', 'pilot_chapter_4', 'pilot_chapter_5']);
    expect(chapters[4].levels).toEqual(['epoxy_p_56', LEVEL_ID, 'epoxy_p_58', 'epoxy_p_59', 'epoxy_p_60']);
    expect(resolveMessage(EN, 'pilot.levels.level_57.title')).toBe('Proxy');
    expect(resolveMessage(FR, 'pilot.levels.level_57.title')).toBe('Par procuration');
    expect(resolveMessage(EN, 'pilot.levels.level_57.hint')).toContain('green button');
    expect(resolveMessage(FR, 'pilot.levels.level_57.hint')).toContain('bouton vert');
    expect(levelById(LEVEL_ID).password).toBe('PRXY');
  });

  it('replays its stored solution to a win in 39 moves with no drop and no chain push, and passes the validator with and without it', () => {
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

  it('is timed at three times its stored solution (no new tile) and not below the margin floor', () => {
    const level = levelById(LEVEL_ID);
    const engine = replayStored(level, () => undefined);
    const seconds = engine.getTick() / ConfigRegistry.getGame().timing.ticksPerSecond;
    expect(seconds).toBe(EXPECTED_SOLUTION_SECONDS);
    expect(level.timeLimitSeconds).toBe(EXPECTED_TIME_LIMIT);
    expect(level.timeLimitSeconds).toBe(Math.ceil(MIN_TIME_MARGIN * seconds));
    expect(level.timeLimitSeconds).toBeGreaterThanOrEqual(MIN_TIME_MARGIN * seconds);
  });

  it('is 15 wide and 7 high with one block and no monster, starts on the hint tile, and holds three chips (one north, two east), a socket, an exit and one stretch of water, and no key, door, fire, ice or force floor', () => {
    const level = levelById(LEVEL_ID);
    expect(level.terrain[0]).toHaveLength(15);
    expect(level.terrain).toHaveLength(7);
    expect(level.chipsRequired).toBe(3);
    expect(level.entities).toEqual([{ type: BLOCK, x: BLOCK_START[0], y: BLOCK_START[1], dir: 'S' }]);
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
    expect(cellsOf(level, BUTTON)).toEqual([key(BUTTON_CELL)]);
  });

  describe('the green walls and the button', () => {
    it('holds one button and two toggle walls: the gate east of the button is open, the wall over the north chip is closed', () => {
      const level = levelById(LEVEL_ID);
      expect(cellsOf(level, OPEN_WALL)).toEqual([key(GATE)]);
      expect(cellsOf(level, CLOSED_WALL)).toEqual([key(CHIP_WALL)]);
      expect(ConfigRegistry.getTile(OPEN_WALL).togglesTo).toBe(CLOSED_WALL);
      expect(ConfigRegistry.getTile(CLOSED_WALL).togglesTo).toBe(OPEN_WALL);
      expect(ConfigRegistry.getTile(BUTTON).buttonAction).toBe('toggle_walls');
    });

    it('is a corridor along the south row from the start room to the exit, walled on both flanks, with the button and the gate in it', () => {
      const level = levelById(LEVEL_ID);
      for (let x = 1; x <= 14; x++) {
        expect(terrainAt(level, [x, CORRIDOR_ROW - 1]) === 'wall' || x <= 2, `north of ${x},${CORRIDOR_ROW}`).toBe(true);
        expect(terrainAt(level, [x, CORRIDOR_ROW + 1]), `south of ${x},${CORRIDOR_ROW}`).toBe('wall');
      }
      expect(terrainAt(level, [BUTTON_CELL[0], BUTTON_CELL[1] - 1])).toBe('wall');
      expect(terrainAt(level, [GATE[0], GATE[1] - 1])).toBe('wall');
      expect(terrainAt(level, [BUTTON_CELL[0] - 1, CORRIDOR_ROW])).toBe('floor');
      expect(terrainAt(level, GATE)).toBe(OPEN_WALL);
    });

    it('flips every green wall once when the player steps onto the button, and not again while he stays, steps off or leaves: pressing is arriving', () => {
      const engine = engineFor(levelById(LEVEL_ID));
      expect(wallState(engine)).toBe(WALLS_AT_START);
      play(engine, 'SSEEEEEE');
      expect(playerAt(engine)).toBe(key(BUTTON_CELL));
      expect(wallState(engine)).toBe(WALLS_FLIPPED);
      for (let i = 0; i < 20; i++) engine.tick();
      expect(wallState(engine)).toBe(WALLS_FLIPPED);
      play(engine, 'W');
      expect(wallState(engine)).toBe(WALLS_FLIPPED);
      play(engine, 'E');
      expect(wallState(engine)).toBe(WALLS_AT_START);
    });

    it('presses once when the block arrives on the button, nothing while it rests there or when it leaves, and presses a second time when the player steps onto the button as he pushes it off', () => {
      const level = levelById(LEVEL_ID);
      const seen = new Map<number, string>();
      replayStored(level, (engine, move) => {
        if (move >= ON_BUTTON_BY_HAND - 1 && move <= BACK_ON_BUTTON) seen.set(move, `${wallState(engine)} ${playerAt(engine)} ${blocksAt(engine).join(';')}`);
      });
      // The first press is the player's, by hand: the walls are flipped, the block still waits in the start room.
      expect(seen.get(ON_BUTTON_BY_HAND)).toBe(`${WALLS_FLIPPED} 7,5 2,4`);
      // The block arrives on the button: one press, the walls are back as they started, and the gate is open for the push.
      expect(seen.get(BLOCK_PARKED - 1)).toBe(`${WALLS_FLIPPED} 5,5 6,5`);
      expect(seen.get(BLOCK_PARKED)).toBe(`${WALLS_AT_START} 6,5 7,5`);
      // Pushed off: the block goes into the gate, the player stands on the button, a second press, and the gate shuts on the block.
      expect(seen.get(BLOCK_PUSHED_OFF)).toBe(`${WALLS_FLIPPED} 7,5 8,5`);
      // Stepping off the button presses nothing and the block stays in the shut gate.
      expect(seen.get(STEPPED_OFF)).toBe(`${WALLS_FLIPPED} 6,5 8,5`);
      // Stepping back on is a third press: the gate opens and the block is free.
      expect(seen.get(BACK_ON_BUTTON)).toBe(`${WALLS_AT_START} 7,5 8,5`);
    });

    it('cannot push the block out of the gate while the gate is shut: a block in a closing wall stays until the next flip', () => {
      const level = levelById(LEVEL_ID);
      const engine = engineFor(level);
      play(engine, (level.solution ?? '').slice(0, BLOCK_PUSHED_OFF));
      expect(terrainNow(engine, GATE)).toBe(CLOSED_WALL);
      expect(blocksAt(engine)).toEqual([key(GATE)]);
      engine.attemptPlayerMove('E');
      expect(blocksAt(engine)).toEqual([key(GATE)]);
      expect(playerAt(engine)).toBe(key(BUTTON_CELL));
    });
  });

  describe('the start room', () => {
    it('keeps the north chip behind the closed wall: out of reach until the walls flip, and in reach once they have', () => {
      const level = levelById(LEVEL_ID);
      expect(terrainAt(level, CHIP_WALL)).toBe(CLOSED_WALL);
      const closed = engineFor(level);
      play(closed, 'S');
      expect(closed.attemptPlayerMove('N')).toBe(true);
      expect(closed.attemptPlayerMove('N')).toBe(false);
      expect(closed.getChipsRemaining()).toBe(3);
      const flipped = engineFor(level);
      play(flipped, 'SSEEEEEEWWWWWWNNNN');
      expect(playerAt(flipped)).toBe(NORTH_CHIP);
      expect(flipped.getChipsRemaining()).toBe(2);
    });

    it('lets the player push the block south from the cell above it, onto the corridor row, and nowhere else but up into the cell he started beside', () => {
      const level = levelById(LEVEL_ID);
      const engine = engineFor(level);
      play(engine, 'ES');
      expect(blocksAt(engine)).toEqual([key([BLOCK_START[0], CORRIDOR_ROW])]);
      expect(playerAt(engine)).toBe(key(BLOCK_START));
      const up = engineFor(level);
      play(up, 'SSEN');
      expect(blocksAt(up)).toEqual([key([BLOCK_START[0], BLOCK_START[1] - 1])]);
    });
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

    it('has no win without the button: the wall over the north chip stays shut, so the chip is out of reach', () => {
      const level = levelById(LEVEL_ID);
      const terrain = level.terrain.map((row) => [...row]);
      terrain[BUTTON_CELL[1]][BUTTON_CELL[0]] = 'floor';
      const graph = explore(engineFor({ ...level, terrain }));
      expect(graph.canWin).toBe(0);
      expect(graph.dead).toBe(graph.states);
    }, PROOF_TIMEOUT_MS);

    it('has no win without the block: the water east of the gate cannot be crossed', () => {
      const level = levelById(LEVEL_ID);
      const graph = explore(engineFor({ ...level, entities: [] }));
      expect(graph.canWin).toBe(0);
      expect(graph.dead).toBe(graph.states);
    }, PROOF_TIMEOUT_MS);

    it('needs the block only for the water: as plain floor, the level is still won but by a shorter line', () => {
      const level = levelById(LEVEL_ID);
      const terrain = level.terrain.map((row) => [...row]);
      terrain[WATER[1]][WATER[0]] = 'floor';
      const withoutWater = explore(engineFor({ ...level, terrain }), true);
      expect(withoutWater.canWin).toBeGreaterThan(0);
      // Without the water the block is not needed to cross, so the walk is shorter than the stored solution.
      expect(withoutWater.shortestWin as number).toBeLessThan(PROVEN_SHORTEST_WIN);
    }, PROOF_TIMEOUT_MS);
  });
});

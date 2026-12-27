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
import { CompiledLevel, UndoSnapshot } from '../core/types';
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

/** Ceiling of the exhaustive pass: the whole graph holds about 540 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_56';
const OPEN_WALL = 'toggle_wall_open';
const CLOSED_WALL = 'toggle_wall_closed';
const BUTTON = 'button_green';
const LANE = 'force_e';

type Cell = readonly [number, number];

/** The start room: the hint tile, the wall beside the button, the button, and the lane that leaves it. */
const START: Cell = [3, 3];
const BUTTON_WALL: Cell = [3, 4];
const BUTTON_CELL: Cell = [3, 5];
const LANE_CELLS: readonly Cell[] = [
  [4, 5],
  [5, 5],
  [6, 5],
  [7, 5]
];
/** Where the lane lets the player out, in the hall. */
const LANDING: Cell = [8, 5];
/** The hall: its crossroads, the open wall of the chip wing (north) and the closed wall of the socket wing (south). */
const CROSSROADS: Cell = [8, 3];
const WING_WALL: Cell = [8, 2];
const SOCKET_WALL: Cell = [8, 6];
/** The closed wall over the pocket chip, off the corridor: it opens with the press. */
const POCKET_WALL: Cell = [5, 2];
const POCKET_CHIP = '5,1';
const CHIP_CELLS = [POCKET_CHIP, '7,1', '9,1'];
const WING_CHIPS = ['7,1', '9,1'];
const SOCKET_CELL = '10,7';
const EXIT_CELL = '11,7';
/** The corridor from the start room to the hall, along the north row of the room. */
const CORRIDOR_CELLS: readonly Cell[] = [
  [4, 3],
  [5, 3],
  [6, 3],
  [7, 3]
];

/** Shortest win of the whole graph (drops allowed): the stored solution is that win. */
const PROVEN_SHORTEST_WIN = 40;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 544;
const EXPECTED_CAN_WIN = 289;
const EXPECTED_DEAD = 255;
/** Seconds the stored solution takes (168 ticks at 20 per second) and the limit set at about four times that, rounded up. */
const EXPECTED_SOLUTION_SECONDS = 8.4;
const EXPECTED_TIME_LIMIT = 34;
const MIN_TIME_MARGIN = 3;
/** Ticks the ride of the lane takes to settle. */
const SETTLE_TICKS = 60;

const EN = enLocale as TranslationNode;
const FR = frLocale as TranslationNode;

const NEIGHBOURS: readonly Cell[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1]
];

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

/** The four toggle walls as one word: o for open, c for closed (button wall, chip wing wall, socket wall, pocket wall). */
function wallState(engine: GameEngine): string {
  return [BUTTON_WALL, WING_WALL, SOCKET_WALL, POCKET_WALL].map((cell) => (terrainNow(engine, cell) === OPEN_WALL ? 'o' : 'c')).join('');
}

function settle(engine: GameEngine): void {
  for (let i = 0; i < SETTLE_TICKS && engine.getPlayer().alive; i++) engine.tick();
}

describe('pilot level 56 Flip Side', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('is the first level of chapter 5, Circuits, in both languages', () => {
    const chapters = getPilotChapters();
    expect(chapters.map((c) => c.id)).toEqual(['pilot_chapter_1', 'pilot_chapter_2', 'pilot_chapter_3', 'pilot_chapter_4', 'pilot_chapter_5']);
    expect(chapters[4].levels).toEqual([LEVEL_ID, 'epoxy_p_57', 'epoxy_p_58', 'epoxy_p_59', 'epoxy_p_60']);
    expect(chapters[4].titleKey).toBe('pilot.chapter.5.title');
    expect(chapters[4].subtitleKey).toBe('pilot.chapter.5.subtitle');
    expect(resolveMessage(EN, 'pilot.chapter.5.title')).toBe('Circuits');
    expect(resolveMessage(FR, 'pilot.chapter.5.title')).toBe('Circuits');
    expect(resolveMessage(EN, 'pilot.chapter.5.subtitle')).toBe('Buttons, plates and the wires between them.');
    expect(resolveMessage(FR, 'pilot.chapter.5.subtitle')).toBe('Les boutons, les plaques et les fils qui les relient.');
    expect(resolveMessage(EN, 'pilot.levels.level_56.title')).toBe('Flip Side');
    expect(resolveMessage(FR, 'pilot.levels.level_56.title')).toBe("L'Envers");
    expect(levelById(LEVEL_ID).password).toBe('TOGL');
  });

  it('replays its stored solution to a win in 40 moves with no drop and no chain push, and passes the validator with and without it', () => {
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
    expect(level.timeLimitSeconds).toBe(Math.ceil(4 * seconds));
    expect(level.timeLimitSeconds).toBeGreaterThanOrEqual(MIN_TIME_MARGIN * seconds);
  });

  it('is 13 wide and 9 high, with no monster and no block, starts on the hint tile and holds three chips, a socket and an exit, and no key, door, water, fire, ice or other force floor', () => {
    const level = levelById(LEVEL_ID);
    expect(level.terrain[0]).toHaveLength(13);
    expect(level.terrain).toHaveLength(9);
    expect(level.chipsRequired).toBe(3);
    expect(level.entities).toEqual([]);
    expect(cellsOf(level, 'hint')).toEqual([key(START)]);
    expect(`${level.playerStart.x},${level.playerStart.y}`).toBe(key(START));
    expect(itemCells(level, 'chip').sort()).toEqual([...CHIP_CELLS].sort());
    expect(level.items.flat().filter((id) => id !== null && id !== 'chip')).toEqual([]);
    expect(cellsOf(level, 'socket')).toEqual([SOCKET_CELL]);
    expect(cellsOf(level, 'exit')).toEqual([EXIT_CELL]);
    expect(level.terrain.flat().filter((id) => id.startsWith('door_'))).toEqual([]);
    for (const id of ['water', 'fire', 'force_n', 'force_s', 'force_w']) expect(cellsOf(level, id), id).toEqual([]);
    level.terrain.flat().forEach((id) => expect(ConfigRegistry.getTile(id).slideType, id).not.toBe('ice'));
    expect(cellsOf(level, BUTTON)).toEqual([key(BUTTON_CELL)]);
  });

  describe('the green walls and the button', () => {
    it('holds one button and four toggle walls: the wall beside the button and the wall of the chip wing are open, the wall of the socket wing and the wall over the pocket chip are closed', () => {
      const level = levelById(LEVEL_ID);
      expect(cellsOf(level, OPEN_WALL).sort()).toEqual([key(BUTTON_WALL), key(WING_WALL)].sort());
      expect(cellsOf(level, CLOSED_WALL).sort()).toEqual([key(SOCKET_WALL), key(POCKET_WALL)].sort());
      expect(ConfigRegistry.getTile(OPEN_WALL).togglesTo).toBe(CLOSED_WALL);
      expect(ConfigRegistry.getTile(CLOSED_WALL).togglesTo).toBe(OPEN_WALL);
      expect(ConfigRegistry.getTile(BUTTON).buttonAction).toBe('toggle_walls');
    });

    it('flips every green wall once when the player steps onto the button: what is open closes and what is shut opens', () => {
      const engine = engineFor(levelById(LEVEL_ID));
      expect(wallState(engine)).toBe('oocc');
      play(engine, 'SS');
      expect(playerAt(engine)).toBe(key(BUTTON_CELL));
      expect(wallState(engine)).toBe('ccoo');
    });

    it('does not flip again while the player stays on the button, rides the lane or walks the hall, and the wall behind him stays shut', () => {
      const engine = engineFor(levelById(LEVEL_ID));
      play(engine, 'SS');
      settle(engine);
      for (let i = 0; i < 20; i++) engine.tick();
      expect(wallState(engine)).toBe('ccoo');
      // He cannot step back north: the wall he came through is shut.
      expect(engine.attemptPlayerMove('N')).toBe(false);
      expect(playerAt(engine)).toBe(key(BUTTON_CELL));
      play(engine, 'E');
      settle(engine);
      expect(playerAt(engine)).toBe(key(LANDING));
      expect(wallState(engine)).toBe('ccoo');
    });

    it('lets the player on the button go nowhere but down the lane: its other three sides are the shut wall and two walls', () => {
      const level = levelById(LEVEL_ID);
      const sides = NEIGHBOURS.map(([dx, dy]) => `${dx},${dy}:${terrainAt(level, [BUTTON_CELL[0] + dx, BUTTON_CELL[1] + dy])}`).sort();
      expect(sides).toEqual(['-1,0:wall', '0,-1:' + OPEN_WALL, '0,1:wall', '1,0:' + LANE].sort());
    });
  });

  describe('the lane and the hall', () => {
    it('is a one-way lane of four force floors going east from the button, walled on both flanks, that lets out in the hall', () => {
      const level = levelById(LEVEL_ID);
      expect(cellsOf(level, LANE).sort()).toEqual(LANE_CELLS.map(key).sort());
      for (const [x, y] of LANE_CELLS) {
        expect(terrainAt(level, [x, y - 1]), `north of ${x},${y}`).toBe('wall');
        expect(terrainAt(level, [x, y + 1]), `south of ${x},${y}`).toBe('wall');
      }
      expect(terrainAt(level, LANDING)).toBe('floor');
    });

    it('carries the player from the button into the hall in one move, whatever he presses on the way never leaves the lane', () => {
      const engine = engineFor(levelById(LEVEL_ID));
      play(engine, 'SSE');
      settle(engine);
      expect(playerAt(engine)).toBe(key(LANDING));
      expect(engine.getPlayer().alive).toBe(true);
    });

    it('cannot be climbed back: a move west from the hall lands on the floor next to the lane and no further into it', () => {
      const engine = engineFor(levelById(LEVEL_ID));
      play(engine, 'SSE');
      settle(engine);
      engine.attemptPlayerMove('W');
      settle(engine);
      expect(engine.getPlayer().x).toBeGreaterThanOrEqual(LANDING[0]);
      expect(playerAt(engine)).toBe(key(LANDING));
    });

    it('joins the start room to the hall by a plain corridor of four floor cells, walled on both flanks but for the shut wall over the pocket chip, with the crossroads at its end', () => {
      const level = levelById(LEVEL_ID);
      for (const [x, y] of CORRIDOR_CELLS) {
        expect(terrainAt(level, [x, y]), `${x},${y}`).toBe('floor');
        expect(terrainAt(level, [x, y - 1]), `north of ${x},${y}`).toBe(x === POCKET_WALL[0] ? CLOSED_WALL : 'wall');
        expect(terrainAt(level, [x, y + 1]), `south of ${x},${y}`).toBe('wall');
      }
      expect(terrainAt(level, CROSSROADS)).toBe('floor');
      expect(terrainAt(level, WING_WALL)).toBe(OPEN_WALL);
      expect(terrainAt(level, SOCKET_WALL)).toBe(CLOSED_WALL);
    });

    it('keeps the two chips of the wing behind the open wall, and the pocket chip, the socket and the exit behind closed ones, none on a floor the other side reaches', () => {
      const level = levelById(LEVEL_ID);
      const reach = (from: Cell, blocked: Set<string>): Set<string> => {
        const seen = new Set<string>([key(from)]);
        const queue: Cell[] = [from];
        for (let head = 0; head < queue.length; head++) {
          for (const [dx, dy] of NEIGHBOURS) {
            const next: Cell = [queue[head][0] + dx, queue[head][1] + dy];
            const id = terrainAt(level, next);
            if (id === undefined || id === 'wall' || id === CLOSED_WALL || blocked.has(key(next)) || seen.has(key(next))) continue;
            seen.add(key(next));
            queue.push(next);
          }
        }
        return seen;
      };
      // With the walls as they stand, the north wing is open and the south wing is not.
      const before = reach(CROSSROADS, new Set<string>());
      for (const chip of WING_CHIPS) expect(before.has(chip), chip).toBe(true);
      expect(before.has(SOCKET_CELL)).toBe(false);
      expect(before.has(POCKET_CHIP)).toBe(false);
      // With the open wall shut, the wing is cut off: its chips are out of reach from the crossroads.
      const after = reach(CROSSROADS, new Set([key(WING_WALL)]));
      for (const chip of WING_CHIPS) expect(after.has(chip), chip).toBe(false);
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

    it('has no win without the button: the socket wing stays shut', () => {
      const level = levelById(LEVEL_ID);
      const terrain = level.terrain.map((row) => [...row]);
      terrain[BUTTON_CELL[1]][BUTTON_CELL[0]] = 'floor';
      const graph = explore(engineFor({ ...level, terrain }));
      expect(graph.canWin).toBe(0);
      expect(graph.dead).toBe(graph.states);
    }, PROOF_TIMEOUT_MS);

    it('needs the chips to be three: with only one required, pressing at once can win, so the wing chips are what makes the early press lost', () => {
      const level = levelById(LEVEL_ID);
      const engine = engineFor({ ...level, chipsRequired: 1 });
      play(engine, 'SSE');
      expect(explore(engine).canWin).toBeGreaterThan(0);
    }, PROOF_TIMEOUT_MS);

    it('presses the button once at most on any line: no action of the graph takes the walls back from flipped to as they started, and the flip is the only change of them', () => {
      const engine = engineFor(levelById(LEVEL_ID));
      const seen = new Map<string, UndoSnapshot>([[searchStateKey(engine), engine.captureState()]]);
      const queue: UndoSnapshot[] = [engine.captureState()];
      let flips = 0;
      let unflips = 0;
      let other = 0;
      for (let head = 0; head < queue.length; head++) {
        engine.restoreState(queue[head]);
        const before = wallState(engine);
        const actions = searchActions(engine, true);
        for (const action of actions) {
          engine.restoreState(queue[head]);
          if (!applySearchAction(engine, action) || engine.isLevelCompleted()) continue;
          const after = wallState(engine);
          if (before === 'oocc' && after === 'ccoo') flips++;
          else if (before === 'ccoo' && after === 'oocc') unflips++;
          else if (before !== after) other++;
          const id = searchStateKey(engine);
          if (seen.has(id)) continue;
          const snapshot = engine.captureState();
          seen.set(id, snapshot);
          queue.push(snapshot);
        }
      }
      expect(queue).toHaveLength(EXPECTED_STATES);
      expect(flips).toBeGreaterThan(0);
      expect(unflips).toBe(0);
      expect(other).toBe(0);
    }, PROOF_TIMEOUT_MS);
  });
});

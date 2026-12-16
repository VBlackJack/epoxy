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

/** Ceiling of the exhaustive pass: the whole graph holds 21,860 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_52';
const BLUE_PAD = 'teleport';
const RED_PAD = 'teleport_red';
const KEY_ITEM = 'key_green';
const DOOR_TILE = 'door_green';

type Cell = readonly [number, number];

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

/** The two independent teleporter pairs, each in reading order. */
const BLUE_PADS: readonly Cell[] = [
  [5, 3],
  [11, 3]
];
const RED_PADS: readonly Cell[] = [
  [5, 9],
  [11, 9]
];

const HINT_CELL = '2,5';
const CHIP_CELLS = ['16,2', '16,8', '5,11'];
const KEY_CELL = '17,3';
const DOOR_CELL: Cell = [14, 10];
const SOCKET_CELL = '2,11';
const EXIT_CELL = '1,11';

/** Shortest win of the whole graph (drops allowed): the stored solution is that win. */
const PROVEN_SHORTEST_WIN = 43;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 21860;
const EXPECTED_CAN_WIN = 18399;
const EXPECTED_DEAD = 3461;
/** Seconds the stored solution takes (320 ticks at 20 per second) and the limit set at four times that. */
const EXPECTED_SOLUTION_SECONDS = 16;
const EXPECTED_TIME_LIMIT = 64;
const MIN_TIME_MARGIN = 3;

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

function isForce(id: string | undefined): boolean {
  return id !== undefined && id in FORCE_STEP;
}

function padsOf(level: CompiledLevel, tileId: string): Cell[] {
  return cellsOf(level, tileId)
    .map((c) => c.split(',').map(Number) as unknown as Cell)
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

function replayStored(level: CompiledLevel, afterMove: (engine: GameEngine, move: number) => void): GameEngine {
  const engine = engineFor(level);
  decodeActions(level.solution ?? '').forEach((action, i) => {
    expect(PieceSolver.play(engine, action), `action ${i + 1} of ${level.solution}`).toBe(true);
    afterMove(engine, i + 1);
  });
  expect(engine.isLevelCompleted()).toBe(true);
  return engine;
}

/**
 * Follows a force-floor ride from `first`, jumping across any blue (`teleport`) or red (`teleport_red`) pad
 * in the direction of travel, and returns all visited force cells and the non-force stopping cell.
 */
function followRide(level: CompiledLevel, first: Cell): { cells: Cell[]; stop: Cell } {
  const blue = padsOf(level, BLUE_PAD);
  const red = padsOf(level, RED_PAD);
  const cells: Cell[] = [];
  const seen = new Set<string>();
  let at: Cell = first;
  while (isForce(terrainAt(level, at))) {
    expect(seen.has(key(at)), `ride from ${key(first)} revisits ${key(at)}`).toBe(false);
    seen.add(key(at));
    cells.push(at);
    const step = FORCE_STEP[level.terrain[at[1]][at[0]]];
    let next: Cell = [at[0] + step[0], at[1] + step[1]];
    const nextTile = terrainAt(level, next);
    if (nextTile === BLUE_PAD || nextTile === RED_PAD) {
      const group = nextTile === BLUE_PAD ? blue : red;
      const other = group.find((p) => key(p) !== key(next)) as Cell;
      next = [other[0] + step[0], other[1] + step[1]];
    }
    at = next;
  }
  return { cells, stop: at };
}

function playMoves(engine: GameEngine, text: string): void {
  for (const action of decodeActions(text)) {
    expect(PieceSolver.play(engine, action), `action ${action} in ${text}`).toBe(true);
  }
}

describe('pilot level 52 Connection', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('is the eighth level of chapter 4, after Switching', () => {
    const chapters = ConfigRegistry.getPilotChapters();
    expect(chapters.map((c) => c.id)).toEqual(['pilot_chapter_1', 'pilot_chapter_2', 'pilot_chapter_3', 'pilot_chapter_4', 'pilot_chapter_5']);
    expect(chapters[3].levels).toEqual(['epoxy_p_45', 'epoxy_p_46', 'epoxy_p_47', 'epoxy_p_48', 'epoxy_p_49', 'epoxy_p_50', 'epoxy_p_51', LEVEL_ID, 'epoxy_p_53', 'epoxy_p_54', 'epoxy_p_55']);
  });

  it('replays its stored solution to a win in 43 moves with no drop and no chain push, and passes the validator with and without it', () => {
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

  it('is timed at four times its stored solution and above the margin floor', () => {
    const level = levelById(LEVEL_ID);
    const engine = replayStored(level, () => undefined);
    const seconds = engine.getTick() / ConfigRegistry.getGame().timing.ticksPerSecond;
    expect(seconds).toBe(EXPECTED_SOLUTION_SECONDS);
    expect(level.timeLimitSeconds).toBe(EXPECTED_TIME_LIMIT);
    expect(level.timeLimitSeconds).toBeGreaterThanOrEqual(MIN_TIME_MARGIN * seconds);
    expect(level.timeLimitSeconds).toBeLessThan(5 * seconds);
  });

  it('is 19 wide and 15 high with no monster or block, starts on the hint tile and holds three chips, one green key, one green door, a socket and an exit, and no water, fire or ice', () => {
    const level = levelById(LEVEL_ID);
    expect(level.terrain[0]).toHaveLength(19);
    expect(level.terrain).toHaveLength(15);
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
    level.terrain.flat().forEach((id) => expect(ConfigRegistry.getTile(id).slideType, id).not.toBe('ice'));
  });

  describe('the two teleporter networks and force lanes', () => {
    it('holds two blue pads and two red pads as separate groups', () => {
      const level = levelById(LEVEL_ID);
      expect(ConfigRegistry.getTile(BLUE_PAD).isTeleporter).toBe(true);
      expect(ConfigRegistry.getTile(RED_PAD).isTeleporter).toBe(true);
      expect(ConfigRegistry.getTile(BLUE_PAD).teleportGroup).not.toBe(ConfigRegistry.getTile(RED_PAD).teleportGroup);
      expect(padsOf(level, BLUE_PAD).map(key)).toEqual(BLUE_PADS.map(key));
      expect(padsOf(level, RED_PAD).map(key)).toEqual(RED_PADS.map(key));
    });

    it('walls every force cell on its side flanks so no rider can step off mid-ride', () => {
      const level = levelById(LEVEL_ID);
      const openFlanks: string[] = [];
      level.terrain.forEach((row, y) => {
        row.forEach((id, x) => {
          if (!isForce(id)) return;
          const step = FORCE_STEP[id];
          for (const [dx, dy] of NEIGHBOURS) {
            // Only the direction of travel and cells that flow or feed directly into (x, y) may be non-wall.
            if (dx === step[0] && dy === step[1]) continue;
            const nx = x + dx;
            const ny = y + dy;
            const neighbor = terrainAt(level, [nx, ny]);
            const flowsHere = isForce(neighbor) && FORCE_STEP[neighbor as string][0] === -dx && FORCE_STEP[neighbor as string][1] === -dy;
            const isUpstream = dx === -step[0] && dy === -step[1];
            if (!isUpstream && !flowsHere && neighbor !== 'wall') {
              openFlanks.push(`${x},${y} -> ${nx},${ny}: ${neighbor}`);
            }
          }
        });
      });
      expect(openFlanks).toEqual([]);
    });

    it('settles every force ride cleanly without looping across either teleporter pair', () => {
      const level = levelById(LEVEL_ID);
      level.terrain.forEach((row, y) => {
        row.forEach((id, x) => {
          if (!isForce(id)) return;
          const ride = followRide(level, [x, y]);
          expect(isForce(terrainAt(level, ride.stop)), `ride from ${x},${y} stops on ${key(ride.stop)}`).toBe(false);
        });
      });
    });

    it('chains the middle lane through both networks (blue then red) to the third chip', () => {
      const engine = engineFor(levelById(LEVEL_ID));
      playMoves(engine, 'EE');
      expect(`${engine.getPlayer().x},${engine.getPlayer().y}`).toBe('5,11');
      expect(engine.getChipsRemaining()).toBe(2);
    });
  });

  describe('one pass over the whole state graph', () => {
    let graph: StateGraph;

    beforeAll(() => {
      graph = exploreStateGraph(engineFor(levelById(LEVEL_ID)), { stateCap: STATE_CAP, allowDrops: true, trackDepth: true });
    }, PROOF_TIMEOUT_MS);

    it('holds no win shorter than 43 moves and the stored solution is that shortest win', () => {
      expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN);
      expect(levelById(LEVEL_ID).solution?.length).toBe(PROVEN_SHORTEST_WIN);
    });

    it('has a graph with 21,860 states, key drops included, of which 18,399 can still win and the other 3,461 are lost', () => {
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

  it('follows the stored plan: wing 1 chip and green key, wing 2 chip and green door back to hall, then double transfer to chip 3 and exit', () => {
    const level = levelById(LEVEL_ID);
    const firsts: Record<string, number> = {};
    const note = (name: string, move: number): void => {
      if (firsts[name] === undefined) firsts[name] = move;
    };
    replayStored(level, (engine, move) => {
      if (engine.holdsItem(KEY_ITEM)) note('key taken', move);
      if (engine.getTerrain()[DOOR_CELL[1]][DOOR_CELL[0]] !== DOOR_TILE) note('door open', move);
      for (const left of [2, 1, 0]) if (engine.getChipsRemaining() === left) note(`${left} chips left`, move);
    });
    expect(firsts).toEqual({
      '2 chips left': 8,
      'key taken': 10,
      '1 chips left': 29,
      'door open': 33,
      '0 chips left': 40
    });
  });
});

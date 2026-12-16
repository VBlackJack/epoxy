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

/** Ceiling of the exhaustive pass: the whole graph holds 2,792 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_54';
const PAD_TILE = 'teleport';
const BOOTS_ITEM = 'boots_force';
const SIGN_ITEM = 'no_sign_boots_force';
const DEATH_WATER_REASON = 'hud.messages.death_water';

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

/** Pad A (first in reading order, entered from the hall walking east) and pad B (between the north wing and the east wing). */
const PAD_A: Cell = [6, 5];
const PAD_B: Cell = [9, 5];
/** The hall cell west of pad A: the top of the climb, where the boots go down before the first jump. */
const PAD_DOOR: Cell = [5, 5];
/** The four sides of pad A: the water north, the signed door of the exit room south. */
const WATER: Cell = [6, 4];
const EXIT_ROOM_SIGN: Cell = [6, 6];
/** The four sides of pad B: the north wing (a force floor down into the pad) north, the signed door of the east wing east. */
const NORTH_LANDING: Cell = [9, 4];
const EAST_SIGN: Cell = [10, 5];
/** The top of the north wing, where the boots go down before the ride into pad B. */
const NORTH_JUNCTION: Cell = [9, 2];
/** Where the descent of the east wing drops the player. */
const EAST_LANDING: Cell = [13, 8];

const HINT_CELL = '1,7';
const BOOTS_CELL = '1,6';
const HALL_CHIP = '1,2';
const NORTH_CHIPS = ['8,2', '12,2'];
const EAST_CHIPS = ['10,9', '12,9'];
const EXIT_ROOM_CHIP = '5,7';
const SOCKET_CELL = '6,8';
const EXIT_CELL = '6,9';

const NORTH_WING = new Set(['9,4', '9,3', '9,2', '8,2', '10,2', '11,2', '12,2']);
const EAST_WING = new Set(['10,5', '11,5', '12,5', '13,5', '13,6', '13,7', '10,8', '11,8', '12,8', '13,8', '10,9', '12,9', '10,7', '10,6']);
const EXIT_ROOM = new Set(['6,6', '6,7', '5,7', '6,8', '6,9']);

/** Actions that take the player from the start to the pad door with the boots on (the hall chip left for later). */
const TO_DOOR_BOOTED = 'NNEEEE';
/** Shortest win of the whole graph, and the stored solution: the boots go down twice. */
const SHORTEST_WIN = 40;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 2792;
const EXPECTED_CAN_WIN = 884;
const EXPECTED_DEAD = 1908;
/** Seconds the stored solution takes (176 ticks at 20 per second) and the limit set at three times that, rounded up. */
const EXPECTED_SOLUTION_SECONDS = 8.8;
const EXPECTED_TIME_LIMIT = 27;
const MIN_TIME_MARGIN = 3;
/** Ticks a real-time replay waits at most for one move to be accepted, and lets the end settle. */
const MAX_WAIT_TICKS = 100;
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

function itemCellsNow(engine: GameEngine, id: string): string[] {
  const cells: string[] = [];
  engine.getItems().forEach((r, y) => r.forEach((item, x) => item === id && cells.push(`${x},${y}`)));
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

function playerAt(engine: GameEngine): string {
  return `${engine.getPlayer().x},${engine.getPlayer().y}`;
}

/** Plays a written action list (moves, and B for putting the boots down) and expects every action to be possible. */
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

/**
 * Plays a line as a hurried player would: each move is pressed on every tick until the engine takes it (a drop is done as
 * soon as it is allowed), and the player must be alive after every tick. A ride is one action: the next key is pressed once
 * the floor has stopped carrying him (what a key does during a ride is searched in the hazard test). Returns the action
 * during which he died, or null when the line wins alive.
 */
function hurriedReplay(level: CompiledLevel, line: string): { diedAt: number | null; engine: GameEngine } {
  const engine = engineFor(level);
  for (let i = 0; i < line.length; i++) {
    for (let waited = 0; engine.getPlayer().isSliding; waited++) {
      engine.tick();
      if (!engine.getPlayer().alive) return { diedAt: i + 1, engine };
      expect(waited, `the ride before action ${i + 1} of ${line} never ends`).toBeLessThanOrEqual(MAX_WAIT_TICKS);
    }
    if (line[i] === DROP_BOOTS_FORCE_LETTER) {
      let waited = 0;
      while (!engine.dropItem(BOOTS_ITEM)) {
        engine.tick();
        if (!engine.getPlayer().alive) return { diedAt: i + 1, engine };
        expect(++waited, `drop ${i + 1} of ${line} is never taken`).toBeLessThanOrEqual(MAX_WAIT_TICKS);
      }
      continue;
    }
    let waited = 0;
    while (!engine.attemptPlayerMove(line[i] as Direction)) {
      engine.tick();
      if (!engine.getPlayer().alive) return { diedAt: i + 1, engine };
      expect(++waited, `move ${i + 1} of ${line} is never taken`).toBeLessThanOrEqual(MAX_WAIT_TICKS);
    }
    engine.tick();
    if (!engine.getPlayer().alive) return { diedAt: i + 1, engine };
  }
  for (let i = 0; i < SETTLE_TICKS && !engine.isLevelCompleted() && engine.getPlayer().alive; i++) engine.tick();
  return { diedAt: engine.getPlayer().alive ? null : line.length, engine };
}

/** The pads of the level in reading order. */
function padsOf(level: CompiledLevel): Cell[] {
  return cellsOf(level, PAD_TILE)
    .map((c) => c.split(',').map(Number) as unknown as Cell)
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

describe('pilot level 54 Transit', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('is the tenth level of chapter 4, after Delta', () => {
    const chapters = ConfigRegistry.getPilotChapters();
    expect(chapters.map((c) => c.id)).toEqual(['pilot_chapter_1', 'pilot_chapter_2', 'pilot_chapter_3', 'pilot_chapter_4', 'pilot_chapter_5']);
    expect(chapters[3].levels).toEqual([
      'epoxy_p_45',
      'epoxy_p_46',
      'epoxy_p_47',
      'epoxy_p_48',
      'epoxy_p_49',
      'epoxy_p_50',
      'epoxy_p_51',
      'epoxy_p_52',
      'epoxy_p_53',
      LEVEL_ID,
      'epoxy_p_55'
    ]);
  });

  it('replays its stored solution to a win in 40 actions, the boots put down twice, with no chain push, and passes the validator with and without it', () => {
    const level = levelById(LEVEL_ID);
    expect(storedSolutionWins(level)).toBe(true);
    expect(level.solution?.length).toBe(SHORTEST_WIN);
    expect(level.solution).toMatch(/^[NESWB]+$/);
    expect([...(level.solution ?? '')].filter((c) => c === DROP_BOOTS_FORCE_LETTER)).toHaveLength(2);
    expect(replayStored(level, () => undefined).getChainPushCount()).toBe(0);
    expect(validatorIssues(level)).toEqual([]);
    expect(validatorIssues(level, false)).toEqual([]);
  });

  it('is timed at three times its stored solution, rounded up to the second', () => {
    const level = levelById(LEVEL_ID);
    const engine = replayStored(level, () => undefined);
    const seconds = engine.getTick() / ConfigRegistry.getGame().timing.ticksPerSecond;
    expect(seconds).toBe(EXPECTED_SOLUTION_SECONDS);
    expect(level.timeLimitSeconds).toBe(EXPECTED_TIME_LIMIT);
    expect(level.timeLimitSeconds).toBe(Math.ceil(MIN_TIME_MARGIN * seconds));
    expect(level.timeLimitSeconds).toBeGreaterThanOrEqual(MIN_TIME_MARGIN * seconds);
  });

  it('is 15 wide and 11 high with no monster and no block, starts on the hint tile and holds six chips, a socket, an exit, one water cell, one pair of boots and two signs, and no key, door, fire or ice', () => {
    const level = levelById(LEVEL_ID);
    expect(level.terrain[0]).toHaveLength(15);
    expect(level.terrain).toHaveLength(11);
    expect(level.chipsRequired).toBe(6);
    expect(level.entities).toEqual([]);
    expect(engineFor(level).getEntities()).toEqual([]);
    expect(cellsOf(level, 'hint')).toEqual([HINT_CELL]);
    expect(`${level.playerStart.x},${level.playerStart.y}`).toBe(HINT_CELL);
    expect(itemCells(level, 'chip').sort()).toEqual([HALL_CHIP, ...NORTH_CHIPS, ...EAST_CHIPS, EXIT_ROOM_CHIP].sort());
    expect(itemCells(level, BOOTS_ITEM)).toEqual([BOOTS_CELL]);
    expect(itemCells(level, SIGN_ITEM).sort()).toEqual([key(EAST_SIGN), key(EXIT_ROOM_SIGN)].sort());
    expect(level.items.flat().filter((id) => id !== null && id !== 'chip' && id !== BOOTS_ITEM && id !== SIGN_ITEM)).toEqual([]);
    expect(level.terrain.flat().filter((id) => id.startsWith('door_'))).toEqual([]);
    expect(cellsOf(level, 'socket')).toEqual([SOCKET_CELL]);
    expect(cellsOf(level, 'exit')).toEqual([EXIT_CELL]);
    expect(cellsOf(level, 'water')).toEqual([key(WATER)]);
    expect(cellsOf(level, 'fire')).toEqual([]);
    expect(cellsOf(level, 'teleport_red')).toEqual([]);
    level.terrain.flat().forEach((id) => expect(ConfigRegistry.getTile(id).slideType, id).not.toBe('ice'));
  });

  describe('the pads and the lanes', () => {
    it('holds exactly two plain teleporters, pad A first in reading order, with the water north of pad A, the exit room sign south of it and the pad door west of it, and the north wing lane and the east wing sign beside pad B', () => {
      const level = levelById(LEVEL_ID);
      expect(ConfigRegistry.getTile(PAD_TILE).isTeleporter).toBe(true);
      expect(padsOf(level).map(key)).toEqual([key(PAD_A), key(PAD_B)]);
      const sides = (pad: Cell): string[] => NEIGHBOURS.map(([dx, dy]) => `${dx},${dy}:${terrainAt(level, [pad[0] + dx, pad[1] + dy])}`).sort();
      expect(sides(PAD_A)).toEqual(['-1,0:floor', '0,-1:water', '0,1:floor', '1,0:wall']);
      expect(sides(PAD_B)).toEqual(['-1,0:wall', '0,-1:force_s', '0,1:wall', '1,0:floor']);
      expect(key([PAD_A[0] - 1, PAD_A[1]])).toBe(key(PAD_DOOR));
      expect(key([PAD_A[0], PAD_A[1] + 1])).toBe(key(EXIT_ROOM_SIGN));
      expect(key([PAD_B[0], PAD_B[1] - 1])).toBe(key(NORTH_LANDING));
      expect(key([PAD_B[0] + 1, PAD_B[1]])).toBe(key(EAST_SIGN));
      // The water is a closed pocket: nothing but pad A touches it.
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, -1]] as const) expect(terrainAt(level, [WATER[0] + dx, WATER[1] + dy])).toBe('wall');
    });

    it('walls every force cell on its side flanks so no rider could step off mid-ride', () => {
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

    it('ends every lane on floor or in pad B, so no ride loops', () => {
      const level = levelById(LEVEL_ID);
      const ends: string[] = [];
      level.terrain.forEach((row, y) =>
        row.forEach((id, x) => {
          if (!isForce(id)) return;
          const step = FORCE_STEP[id];
          const next = terrainAt(level, [x + step[0], y + step[1]]) as string;
          if (!isForce(next)) ends.push(`${x},${y}->${next}`);
        })
      );
      expect(ends.sort()).toEqual(['1,4->floor', '10,6->floor', '10,2->floor', '13,7->floor', '2,5->floor', '9,4->teleport'].sort());
    });
  });

  describe('how the pads read what the player carries (measured)', () => {
    it('sends the player who walks east into pad A with the boots out north of pad B, the east side under the sign being closed to him', () => {
      const engine = play(engineFor(levelById(LEVEL_ID)), TO_DOOR_BOOTED);
      expect(playerAt(engine)).toBe(key(PAD_DOOR));
      expect(engine.holdsItem(BOOTS_ITEM)).toBe(true);
      play(engine, 'E');
      expect(playerAt(engine)).toBe(key(NORTH_LANDING));
      expect(engine.holdsItem(BOOTS_ITEM)).toBe(true);
      expect(engine.getPlayer().alive).toBe(true);
    });

    it('sends the player without the boots straight on, out east of pad B onto the sign', () => {
      const engine = play(engineFor(levelById(LEVEL_ID)), `${TO_DOOR_BOOTED}B`);
      expect(engine.holdsItem(BOOTS_ITEM)).toBe(false);
      expect(itemCellsNow(engine, BOOTS_ITEM)).toEqual([key(PAD_DOOR)]);
      play(engine, 'E');
      expect(playerAt(engine)).toBe(key(EAST_SIGN));
    });

    it('drowns the player who walks back south into pad B with the boots: the exit room side is closed to him and north of pad A is the water', () => {
      const engine = play(engineFor(levelById(LEVEL_ID)), `${TO_DOOR_BOOTED}E`);
      expect(engine.attemptPlayerMove('S')).toBe(true);
      for (let i = 0; i < SETTLE_TICKS && engine.getPlayer().alive; i++) engine.tick();
      expect(engine.getPlayer().alive).toBe(false);
      expect(engine.getPlayer().deathReasonKey).toBe(DEATH_WATER_REASON);
      expect(playerAt(engine)).toBe(key(WATER));
    });

    it('carries the player who put the boots down at the top of the north wing down the lane into pad B and out south of pad A, into the exit room', () => {
      const engine = play(engineFor(levelById(LEVEL_ID)), `${TO_DOOR_BOOTED}ENNB`);
      expect(playerAt(engine)).toBe(key(NORTH_JUNCTION));
      expect(itemCellsNow(engine, BOOTS_ITEM)).toEqual([key(NORTH_JUNCTION)]);
      play(engine, 'S');
      expect(playerAt(engine)).toBe(key(EXIT_ROOM_SIGN));
      expect(engine.getPlayer().alive).toBe(true);
    });

    it('brings the player back from the east wing: its lanes end on the sign, and walking west into pad B he comes out on the pad door, where he picks the boots up again', () => {
      const engine = play(engineFor(levelById(LEVEL_ID)), `${TO_DOOR_BOOTED}BEE`);
      expect(playerAt(engine)).toBe(key(EAST_LANDING));
      play(engine, 'WWWN');
      expect(playerAt(engine)).toBe(key(EAST_SIGN));
      play(engine, 'W');
      expect(playerAt(engine)).toBe(key(PAD_DOOR));
      expect(engine.holdsItem(BOOTS_ITEM)).toBe(true);
    });
  });

  describe('the stored line in real time', () => {
    it('keeps the stored line alive at every tick for a hurried player, and it still wins', () => {
      const { diedAt, engine } = hurriedReplay(levelById(LEVEL_ID), levelById(LEVEL_ID).solution ?? '');
      expect(diedAt).toBeNull();
      expect(engine.isLevelCompleted()).toBe(true);
    });
  });

  describe('one pass over the whole state graph', () => {
    let graph: StateGraph;
    const waterVisits: string[] = [];
    const bootsInExitRoom: string[] = [];
    let northWithEastChips = 0;
    let northWithEastChipsWinnable = 0;
    let exitRoomShort = 0;
    let exitRoomShortWinnable = 0;

    beforeAll(() => {
      const eastChipLeft = (engine: GameEngine): boolean => EAST_CHIPS.some((c) => itemCellsNow(engine, 'chip').includes(c));
      graph = exploreStateGraph(engineFor(levelById(LEVEL_ID)), {
        stateCap: STATE_CAP,
        allowDrops: true,
        trackDepth: true,
        onState: (engine) => {
          if (playerAt(engine) === key(WATER)) waterVisits.push(playerAt(engine));
          if (EXIT_ROOM.has(playerAt(engine)) && engine.holdsItem(BOOTS_ITEM)) bootsInExitRoom.push(playerAt(engine));
        },
        onResolved: (engine, canWin) => {
          if (NORTH_WING.has(playerAt(engine)) && eastChipLeft(engine)) {
            northWithEastChips++;
            if (canWin) northWithEastChipsWinnable++;
          }
          const chipsBeforeRoom = engine.getChipsRemaining() - (itemCellsNow(engine, 'chip').includes(EXIT_ROOM_CHIP) ? 1 : 0);
          if (EXIT_ROOM.has(playerAt(engine)) && chipsBeforeRoom > 0) {
            exitRoomShort++;
            if (canWin) exitRoomShortWinnable++;
          }
        }
      });
    }, PROOF_TIMEOUT_MS);

    it('holds no win shorter than 40 actions, the length of the stored solution', () => {
      expect(graph.shortestWin).toBe(SHORTEST_WIN);
      expect(levelById(LEVEL_ID).solution?.length).toBe(SHORTEST_WIN);
    });

    it('has a graph with 2,792 states, of which 884 can still win and the other 1,908 are lost', () => {
      expect(graph.states).toBe(EXPECTED_STATES);
      expect(graph.expanded).toBe(EXPECTED_STATES);
      expect(graph.canWin).toBe(EXPECTED_CAN_WIN);
      expect(graph.dead).toBe(EXPECTED_DEAD);
      expect(graph.canWin + graph.dead).toBe(graph.states);
    });

    it('loses every state with the player in the north wing while an east wing chip is still there: once north, the east wing is never seen again (the decisive branch, graph-wide)', () => {
      expect(northWithEastChips).toBeGreaterThan(0);
      expect(northWithEastChipsWinnable).toBe(0);
    });

    it('loses every state with the player in the exit room while a chip outside it is still there: the exit room has no way out', () => {
      expect(exitRoomShort).toBeGreaterThan(0);
      expect(exitRoomShortWinnable).toBe(0);
    });

    it('never lets the player into the exit room with the boots, and never leaves him standing on the water', () => {
      expect(bootsInExitRoom).toEqual([]);
      expect(waterVisits).toEqual([]);
    });
  });

  it('follows the stored plan: the hall chip with the boots, the boots down at the pad door, the east wing without them, the boots picked up on the way back, the north wing with them, the boots down at its far end, then the ride into the exit room', () => {
    const level = levelById(LEVEL_ID);
    const firsts: Record<string, number> = {};
    const note = (name: string, move: number): void => {
      if (firsts[name] === undefined) firsts[name] = move;
    };
    const drops: string[] = [];
    let held = false;
    replayStored(level, (engine, move) => {
      const holds = engine.holdsItem(BOOTS_ITEM);
      if (holds && !held) note(`boots picked up at ${playerAt(engine)}`, move);
      if (!holds && held) drops.push(`${move}@${itemCellsNow(engine, BOOTS_ITEM).join('|')}`);
      held = holds;
      const chips = itemCellsNow(engine, 'chip');
      for (const chip of [HALL_CHIP, ...EAST_CHIPS, ...NORTH_CHIPS, EXIT_ROOM_CHIP]) if (!chips.includes(chip)) note(`chip ${chip}`, move);
      if (EAST_WING.has(playerAt(engine))) note('east wing', move);
      if (NORTH_WING.has(playerAt(engine))) note('north wing', move);
      if (EXIT_ROOM.has(playerAt(engine))) note('exit room', move);
    });
    expect(drops).toEqual(['13@5,5', '31@12,2']);
    expect(firsts).toEqual({
      'boots picked up at 1,6': 1,
      'chip 1,2': 5,
      'east wing': 14,
      'chip 12,9': 17,
      'chip 10,9': 21,
      'boots picked up at 5,5': 24,
      'north wing': 25,
      'chip 12,2': 30,
      'chip 8,2': 33,
      'exit room': 35,
      'chip 5,7': 37
    });
  });
});

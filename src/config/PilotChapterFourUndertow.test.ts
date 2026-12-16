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

/** Ceiling of the exhaustive pass: the whole graph holds 40,008 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_55';
const PAD_TILE = 'teleport';
const RED_PAD_TILE = 'teleport_red';
const BLOCK_TYPE = 'dirt_block';
const BOOTS_ITEM = 'boots_force';
const SIGN_ITEM = 'no_sign_boots_force';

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

/** Pad A (in the hall, entered east from the pad door or north from the column) and pad B (at the centre). */
const PAD_A: Cell = [5, 9];
const PAD_B: Cell = [12, 9];
const PAD_DOOR: Cell = [4, 9];
/** The column under pad A: the near block starts at its foot and is pushed up into pad A from the push cell. */
const COLUMN_TOP: Cell = [5, 10];
const NEAR_BLOCK: Cell = [5, 11];
const NEAR_PUSH_CELL: Cell = [5, 12];
/** The lane head east of the near block, and the far block, the only one that can reach the lane foot (the cell upstream of it). */
const LANE_HEAD: Cell = [6, 11];
const FAR_BLOCK: Cell = [7, 12];
const FAR_PUSH_CELL: Cell = [7, 13];
/** The water the lane drops a block into, at the mouth of the boots quarter. */
const BRIDGE_WATER: Cell = [3, 1];
/** The four sides of pad B: the switch cell north (the north wing), the signed socket lane east, the south wing west of nothing. */
const SWITCH_CELL: Cell = [12, 8];
const SOCKET_LANE: Cell = [13, 9];
const SOCKET_LANDING: Cell = [14, 9];
const SOUTH_ARRIVAL: Cell = [12, 10];
/** The south wing: the signed lure lane into the chip room, the foot of the climb, and the red pads between them. */
const LURE_FRONT: Cell = [11, 10];
const LURE_LANE: Cell = [10, 10];
const ROOM_LANDING: Cell = [9, 12];
const CLIMB_FOOT: Cell = [12, 15];
const RED_A: Cell = [10, 12];
const RED_B: Cell = [11, 15];

const HINT_CELL = '3,8';
const BOOTS_CELL = '2,1';
const QUARTER_CHIP = '1,7';
const NORTH_CHIP = '17,7';
const ROOM_CHIP = '9,10';
const SOCKET_CELL = '15,9';
const EXIT_CELL = '16,9';

const HALL = new Set(['3,8', '3,9', '4,9', '4,10', '4,11', '4,12', '5,10', '5,11', '5,12']);
const SOUTH_POCKET = new Set([key(CLIMB_FOOT), '9,10', '9,11', key(ROOM_LANDING)]);

/** Shortest win of the whole graph, and the stored solution: the boots go down twice. */
const SHORTEST_WIN = 88;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 40008;
const EXPECTED_CAN_WIN = 4968;
const EXPECTED_DEAD = 35040;
/** Seconds the stored solution takes (446 ticks at 20 per second) and the limit set at three times that, rounded up. */
const EXPECTED_SOLUTION_SECONDS = 22.3;
const EXPECTED_TIME_LIMIT = 67;
const MIN_TIME_MARGIN = 3;
/** Ticks an entry may take to settle (the lane to the boots quarter takes about thirty), and a real-time replay waits at most for one move. */
const SETTLE_TICKS = 80;
const MAX_WAIT_TICKS = 100;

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

function terrainNow(engine: GameEngine, [x, y]: Cell): string {
  return engine.getTerrain()[y][x];
}

function isForce(id: string | undefined): boolean {
  return id !== undefined && id in FORCE_STEP;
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

/** The pads of one group in reading order. */
function padsOf(level: CompiledLevel, tile: string): Cell[] {
  return cellsOf(level, tile)
    .map((c) => c.split(',').map(Number) as unknown as Cell)
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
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

/** The same level with the player on a cell facing a way, the blocks on the given cells, the boots held or not, and some terrain changed. */
function arranged(level: CompiledLevel, player: Cell, dir: Direction, blocks: readonly Cell[], terrain: Array<[Cell, string]> = []): CompiledLevel {
  const template = level.entities[0];
  const changed = level.terrain.map((row) => [...row]);
  for (const [[x, y], id] of terrain) changed[y][x] = id;
  return {
    ...level,
    terrain: changed,
    playerStart: { x: player[0], y: player[1], dir },
    entities: blocks.map(([x, y]) => ({ ...template, x, y }))
  };
}

/** Lets the engine run until everything has settled (or the player has died). */
function settle(engine: GameEngine): void {
  for (let i = 0; i < SETTLE_TICKS && engine.getPlayer().alive; i++) engine.tick();
}

/** Moves the boots to another cell, where the player picks them up by stepping on it. */
function withBootsAt(level: CompiledLevel, cell: Cell): CompiledLevel {
  const items = level.items.map((row) => row.map((id) => (id === BOOTS_ITEM ? null : id)));
  items[cell[1]][cell[0]] = BOOTS_ITEM;
  return { ...level, items };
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

describe('pilot level 55 Undertow', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('is the eleventh and last level of chapter 4, after Transit', () => {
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
      'epoxy_p_54',
      LEVEL_ID
    ]);
  });

  it('replays its stored solution to a win in 88 actions, the boots put down twice, with no chain push, and passes the validator with and without it', () => {
    const level = levelById(LEVEL_ID);
    expect(storedSolutionWins(level)).toBe(true);
    expect(level.solution?.length).toBe(SHORTEST_WIN);
    expect(level.solution).toMatch(/^[NESWB]+$/);
    expect([...(level.solution ?? '')].filter((c) => c === DROP_BOOTS_FORCE_LETTER)).toHaveLength(2);
    expect(replayStored(level, () => undefined).getChainPushCount()).toBe(0);
    expect(validatorIssues(level)).toEqual([]);
    expect(validatorIssues(level, false)).toEqual([]);
    expect(level.blockBudget).toBeUndefined();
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

  it('is 19 wide and 17 high with no monster and two dirt blocks, starts on the hint tile and holds three chips, a socket, an exit, one water cell, one pair of boots and three signs, force floors of all four directions, and no key, door, fire or ice', () => {
    const level = levelById(LEVEL_ID);
    expect(level.terrain[0]).toHaveLength(19);
    expect(level.terrain).toHaveLength(17);
    expect(level.chipsRequired).toBe(3);
    expect(level.entities.map((e) => `${e.type}@${e.x},${e.y}`)).toEqual([`${BLOCK_TYPE}@${key(NEAR_BLOCK)}`, `${BLOCK_TYPE}@${key(FAR_BLOCK)}`]);
    expect(engineFor(level).getEntities().filter((e) => e.kind !== 'block')).toEqual([]);
    expect(cellsOf(level, 'hint')).toEqual([HINT_CELL]);
    expect(`${level.playerStart.x},${level.playerStart.y}`).toBe(HINT_CELL);
    expect(itemCells(level, 'chip').sort()).toEqual([QUARTER_CHIP, NORTH_CHIP, ROOM_CHIP].sort());
    expect(itemCells(level, BOOTS_ITEM)).toEqual([BOOTS_CELL]);
    expect(itemCells(level, SIGN_ITEM).sort()).toEqual([key(SOCKET_LANE), key(LURE_LANE), key(ROOM_LANDING)].sort());
    expect(level.items.flat().filter((id) => id !== null && id !== 'chip' && id !== BOOTS_ITEM && id !== SIGN_ITEM)).toEqual([]);
    expect(level.terrain.flat().filter((id) => id.startsWith('door_'))).toEqual([]);
    expect(cellsOf(level, 'socket')).toEqual([SOCKET_CELL]);
    expect(cellsOf(level, 'exit')).toEqual([EXIT_CELL]);
    expect(cellsOf(level, 'water')).toEqual([key(BRIDGE_WATER)]);
    expect(cellsOf(level, 'fire')).toEqual([]);
    expect(Object.keys(FORCE_STEP).every((id) => cellsOf(level, id).length > 0)).toBe(true);
    level.terrain.flat().forEach((id) => expect(ConfigRegistry.getTile(id).slideType, id).not.toBe('ice'));
  });

  describe('the pads and the lanes', () => {
    it('holds one pair of plain teleporters (pad A in the hall first in reading order, pad B at the centre) and one pair of red ones in the south wing', () => {
      const level = levelById(LEVEL_ID);
      expect(ConfigRegistry.getTile(PAD_TILE).isTeleporter).toBe(true);
      expect(ConfigRegistry.getTile(RED_PAD_TILE).isTeleporter).toBe(true);
      expect(padsOf(level, PAD_TILE).map(key)).toEqual([key(PAD_A), key(PAD_B)]);
      expect(padsOf(level, RED_PAD_TILE).map(key)).toEqual([key(RED_A), key(RED_B)]);
      const sides = (pad: Cell): string[] => NEIGHBOURS.map(([dx, dy]) => `${dx},${dy}:${terrainAt(level, [pad[0] + dx, pad[1] + dy])}`).sort();
      // Pad A: the door west, the column south, walls north and east.
      expect(sides(PAD_A)).toEqual(['-1,0:floor', '0,-1:wall', '0,1:floor', '1,0:wall']);
      // Pad B: the switch cell north, the socket lane east, the south wing south, a wall west.
      expect(sides(PAD_B)).toEqual(['-1,0:wall', '0,-1:floor', '0,1:floor', '1,0:force_e']);
      // Red pad A opens on the chip room landing only, red pad B on the foot of the climb only.
      expect(sides(RED_A)).toEqual(['-1,0:floor', '0,-1:wall', '0,1:wall', '1,0:wall']);
      expect(sides(RED_B)).toEqual(['-1,0:wall', '0,-1:wall', '0,1:wall', '1,0:floor']);
      expect(key([PAD_A[0] - 1, PAD_A[1]])).toBe(key(PAD_DOOR));
      expect(key([PAD_A[0], PAD_A[1] + 1])).toBe(key(COLUMN_TOP));
      expect(key([PAD_B[0], PAD_B[1] - 1])).toBe(key(SWITCH_CELL));
      expect(key([PAD_B[0] + 1, PAD_B[1]])).toBe(key(SOCKET_LANE));
      expect(key([PAD_B[0], PAD_B[1] + 1])).toBe(key(SOUTH_ARRIVAL));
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

    it('ends every lane on floor or on the bridge water, so no ride loops', () => {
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
      expect(ends.sort()).toEqual(['1,2->floor', '10,10->floor', '12,14->floor', '12,7->floor', '13,9->floor', '4,1->water', '6,13->floor'].sort());
    });
  });

  describe('how the blocks, the pads and the signs behave (measured)', () => {
    it('sends the far block up the lane: pushed north onto it, it rides to the mouth of the boots quarter and bridges the water there', () => {
      const engine = engineFor(levelById(LEVEL_ID));
      play(engine, 'SESSSENSWS');
      expect(playerAt(engine)).toBe(key(FAR_PUSH_CELL));
      expect(engine.attemptPlayerMove('N')).toBe(true);
      settle(engine);
      expect(blockCells(engine)).toEqual([key(COLUMN_TOP)]);
      expect(terrainNow(engine, BRIDGE_WATER)).toBe('dirt');
      expect(engine.getPlayer().alive).toBe(true);
    });

    it('sends the near block pushed north into pad A out of pad B northward, onto the switch cell', () => {
      const engine = engineFor(arranged(levelById(LEVEL_ID), NEAR_PUSH_CELL, 'N', [NEAR_BLOCK]));
      play(engine, 'NN');
      expect(blockCells(engine)).toEqual([key(SWITCH_CELL)]);
      expect(playerAt(engine)).toBe(key(COLUMN_TOP));
    });

    it('lets the near block go down the lane too (the decisive mistake): pushed east from the hall, it bridges the water in place of the far block', () => {
      const level = levelById(LEVEL_ID);
      expect(key([NEAR_BLOCK[0] + 1, NEAR_BLOCK[1]])).toBe(key(LANE_HEAD));
      expect(terrainAt(level, LANE_HEAD)).toBe('force_e');
      expect(terrainAt(level, [FAR_BLOCK[0], FAR_BLOCK[1] - 1])).toBe('force_n');
      const engine = play(engineFor(level), 'SESSE');
      settle(engine);
      expect(blockCells(engine)).toEqual([key(FAR_BLOCK)]);
      expect(terrainNow(engine, BRIDGE_WATER)).toBe('dirt');
    });

    it.each([
      { name: 'without the boots, the signed socket lane is open: he rides it into the socket room', boots: false, blocks: [] as Cell[], at: key(SOCKET_LANDING) },
      { name: 'with the boots and the switch cell free, he comes out north, in the north wing', boots: true, blocks: [] as Cell[], at: key(SWITCH_CELL) },
      { name: 'with the boots and a block on the switch cell, he comes out south, in the south wing', boots: true, blocks: [SWITCH_CELL], at: key(SOUTH_ARRIVAL) }
    ])('a player walking east into pad A finds the east side of pad B under a sign: $name', ({ boots, blocks, at }) => {
      const base = levelById(LEVEL_ID);
      const engine = engineFor(arranged(boots ? withBootsAt(base, [3, 9]) : base, [3, 8], 'S', blocks));
      play(engine, 'SE');
      expect(playerAt(engine)).toBe(key(PAD_DOOR));
      expect(engine.holdsItem(BOOTS_ITEM)).toBe(boots);
      play(engine, 'E');
      expect(playerAt(engine)).toBe(at);
      expect(engine.getPlayer().alive).toBe(true);
    });

    it('keeps the socket room closed behind the player: a step back west onto the lane never leaves the landing, so it is a dead end until the last chip', () => {
      const engine = play(engineFor(levelById(LEVEL_ID)), 'SEE');
      expect(playerAt(engine)).toBe(key(SOCKET_LANDING));
      PieceSolver.play(engine, 'W');
      expect(playerAt(engine)).toBe(key(SOCKET_LANDING));
      expect(engine.attemptPlayerMove('E')).toBe(false);
      expect(engine.getPlayer().alive).toBe(true);
    });

    it('closes the signed lure lane to the player with the boots (a sign on a force floor), and carries him without them into the chip room', () => {
      const base = levelById(LEVEL_ID);
      const booted = engineFor(arranged(withBootsAt(base, LURE_FRONT), SOUTH_ARRIVAL, 'W', [SWITCH_CELL]));
      play(booted, 'W');
      expect(booted.holdsItem(BOOTS_ITEM)).toBe(true);
      expect(playerAt(booted)).toBe(key(LURE_FRONT));
      expect(booted.attemptPlayerMove('W')).toBe(false);
      settle(booted);
      expect(playerAt(booted)).toBe(key(LURE_FRONT));
      const bare = engineFor(arranged(base, LURE_FRONT, 'W', [SWITCH_CELL]));
      play(bare, 'W');
      expect(playerAt(bare)).toBe(ROOM_CHIP);
    });

    it('bounces the player with the boots off the red pads (the landing in the chip room is signed), and lets him through without them', () => {
      const base = levelById(LEVEL_ID);
      const booted = engineFor(arranged(withBootsAt(base, CLIMB_FOOT), SOUTH_ARRIVAL, 'S', [SWITCH_CELL]));
      play(booted, 'S');
      expect(playerAt(booted)).toBe(key(CLIMB_FOOT));
      expect(booted.holdsItem(BOOTS_ITEM)).toBe(true);
      PieceSolver.play(booted, 'W');
      expect(playerAt(booted)).toBe(key(CLIMB_FOOT));
      const bare = engineFor(arranged(base, CLIMB_FOOT, 'W', [SWITCH_CELL]));
      play(bare, 'W');
      expect(playerAt(bare)).toBe(key(ROOM_LANDING));
      play(bare, 'E');
      expect(playerAt(bare)).toBe(key(CLIMB_FOOT));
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
    let nearGone = 0;
    let nearGoneWinnable = 0;
    let switchedEarly = 0;
    let switchedEarlyWinnable = 0;
    let socketShort = 0;
    let socketShortWinnable = 0;
    let pocketBare = 0;
    let pocketBareWinnable = 0;

    beforeAll(() => {
      const start = engineFor(levelById(LEVEL_ID));
      const nearUid = start.getEntities().find((b) => b.x === NEAR_BLOCK[0] && b.y === NEAR_BLOCK[1])?.uid;
      expect(nearUid).toBeDefined();
      graph = exploreStateGraph(start, {
        stateCap: STATE_CAP,
        allowDrops: true,
        trackDepth: true,
        onState: (engine) => {
          if (playerAt(engine) === key(BRIDGE_WATER) && terrainNow(engine, BRIDGE_WATER) === 'water') waterVisits.push(playerAt(engine));
        },
        onResolved: (engine, canWin) => {
          const near = engine.getEntities().find((b) => b.uid === nearUid);
          // Gone into the water, or ridden down the lane into the boots quarter: it never comes back to the column.
          if (near === undefined || near.y === BRIDGE_WATER[1]) {
            nearGone++;
            if (canWin) nearGoneWinnable++;
          }
          if (blockCells(engine).includes(key(SWITCH_CELL)) && itemCellsNow(engine, 'chip').includes(NORTH_CHIP)) {
            switchedEarly++;
            if (canWin) switchedEarlyWinnable++;
          }
          if (playerAt(engine) === key(SOCKET_LANDING) && engine.getChipsRemaining() > 0) {
            socketShort++;
            if (canWin) socketShortWinnable++;
          }
          if (SOUTH_POCKET.has(playerAt(engine)) && !engine.holdsItem(BOOTS_ITEM) && !itemCellsNow(engine, BOOTS_ITEM).includes(key(CLIMB_FOOT))) {
            pocketBare++;
            if (canWin) pocketBareWinnable++;
          }
        }
      });
    }, PROOF_TIMEOUT_MS);

    it('holds no win shorter than 88 actions, the length of the stored solution', () => {
      expect(graph.shortestWin).toBe(SHORTEST_WIN);
      expect(levelById(LEVEL_ID).solution?.length).toBe(SHORTEST_WIN);
    });

    it('has a graph with 40,008 states, of which 4,968 can still win and the other 35,040 are lost', () => {
      expect(graph.states).toBe(EXPECTED_STATES);
      expect(graph.expanded).toBe(EXPECTED_STATES);
      expect(graph.canWin).toBe(EXPECTED_CAN_WIN);
      expect(graph.dead).toBe(EXPECTED_DEAD);
      expect(graph.canWin + graph.dead).toBe(graph.states);
    });

    it('loses every state where the near block has gone down the lane: only it could close the switch cell (which block on the lane, graph-wide)', () => {
      expect(nearGone).toBeGreaterThan(0);
      expect(nearGoneWinnable).toBe(0);
    });

    it('loses every state with a block on the switch cell while the north wing chip is still there: the north wing is never seen again (which pad exit first, graph-wide)', () => {
      expect(switchedEarly).toBeGreaterThan(0);
      expect(switchedEarlyWinnable).toBe(0);
    });

    it('loses every state with the player in the socket room while a chip is left: a jump without the boots before the end is final (graph-wide)', () => {
      expect(socketShort).toBeGreaterThan(0);
      expect(socketShortWinnable).toBe(0);
    });

    it('loses every state with the player in the pocket below the south wing without the boots while they are not at the foot of the climb (where to put the boots down, graph-wide)', () => {
      expect(pocketBare).toBeGreaterThan(0);
      expect(pocketBareWinnable).toBe(0);
    });

    it('never leaves the player standing on the water before the bridge', () => {
      expect(waterVisits).toEqual([]);
    });
  });

  it('follows the stored plan: the far block up the lane, the boots quarter, the north wing with the switch cell free, the near block onto it, the south wing with the boots put down at the foot of the climb, then the boots put down again for the last jump', () => {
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
      if (terrainNow(engine, BRIDGE_WATER) !== 'water') note('water bridged', move);
      if (blockCells(engine).includes(key(SWITCH_CELL))) note('switch cell closed', move);
      const chips = itemCellsNow(engine, 'chip');
      for (const chip of [QUARTER_CHIP, NORTH_CHIP, ROOM_CHIP]) if (!chips.includes(chip)) note(`chip ${chip}`, move);
      if (playerAt(engine) === key(SWITCH_CELL)) note('north wing', move);
      if (playerAt(engine) === key(SOUTH_ARRIVAL)) note('south wing', move);
      if (playerAt(engine) === key(SOCKET_LANDING)) note('socket room', move);
      if (HALL.has(playerAt(engine)) && holds) note('back in the hall with the boots', move);
    });
    expect(drops).toEqual([`72@${key(CLIMB_FOOT)}`, `85@${key(COLUMN_TOP)}`]);
    expect(firsts).toEqual({
      'water bridged': 11,
      'boots picked up at 2,1': 13,
      'chip 1,7': 20,
      'back in the hall with the boots': 44,
      'north wing': 48,
      'chip 17,7': 54,
      'switch cell closed': 65,
      'south wing': 66,
      'boots picked up at 12,15': 78,
      'chip 9,10': 75,
      'socket room': 86
    });
  });
});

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

/** Ceiling of the exhaustive pass: the whole graph holds 42,996 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_53';
const PAD_TILE = 'teleport';
const BLOCK_TYPE = 'dirt_block';
const DEATH_WATER_REASON = 'hud.messages.death_water';
const DEATH_BLOCK_REASON = 'hud.messages.death_block';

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

/** Pad A (first in reading order, fed from the hall and by the ring) and pad B (above the island water). */
const PAD_A: Cell = [8, 3];
const PAD_B: Cell = [4, 13];
/** The cell west of pad A from which a block is pushed in (Q), and the cell west of it where the pusher stands (P). */
const FEED_CELL: Cell = [7, 3];
const PUSH_CELL: Cell = [6, 3];
/** The ring: it starts on the east side of pad A and comes back into pad A from the north. */
const RING_HEAD: Cell = [9, 3];
const RING_CELLS = ['9,3', '10,3', '10,2', '10,1', '9,1', '8,1', '8,2'];
/** The four sides of pad B: the corridor cell north (the exit to close), a wall east, the island water south, a wall west. */
const NORTH_EXIT: Cell = [4, 12];
const B_EAST: Cell = [5, 13];
const ISLAND_WATER: Cell = [4, 14];
/** The water south of pad A: where a block pushed into pad B on foot ends up. */
const BASIN: Cell = [8, 4];
/** The top of the corridor that runs down to the north exit of pad B. */
const CORRIDOR_TOP: Cell = [4, 3];

/** The block next to the feed (the only one that can reach the corridor) and the block in the south column (the feed only). */
const NEAR_BLOCK: Cell = [5, 3];
const FAR_BLOCK: Cell = [6, 8];

const HINT_CELL = '5,1';
const POCKET_CHIP = '3,12';
const ISLAND_CHIP = '6,15';
const SOCKET_CELL = '3,15';
const EXIT_CELL = '2,15';

/** Shortest win of the whole graph: it closes the north exit before the bridge lands, which a hurried jump turns into a drowning. */
const PROVEN_SHORTEST_WIN = 65;
const BRIDGE_LAST_LINE = 'SESEEWENNNNNNNNNNEESWNWSSSSSSSEENNNNNSSSSSWWSSNNNNNNNNEEEESEEWWWW';
/** Move of that line that feeds the far block into the ring while the north exit is already closed. */
const BRIDGE_LAST_FEED_AT = 57;
/** Shortest win that bridges the island water before closing the north exit: the stored solution is that win. */
const STORED_SAFE_WIN = 79;
/** Measured with the one exhaustive pass of the graph. */
const EXPECTED_STATES = 42996;
const EXPECTED_CAN_WIN = 12372;
const EXPECTED_DEAD = 30624;
/** Seconds the stored solution takes (329 ticks at 20 per second) and the limit set at three times that, rounded up. */
const EXPECTED_SOLUTION_SECONDS = 16.45;
const EXPECTED_TIME_LIMIT = 50;
const MIN_TIME_MARGIN = 3;
/** Ticks an entry may take to settle (the ring ride takes about twenty). */
const SETTLE_TICKS = 60;
/** Ticks a real-time replay waits at most for one move to be accepted. */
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

function blockCells(engine: GameEngine): string[] {
  return engine
    .getEntities()
    .filter((e) => e.type === BLOCK_TYPE)
    .map((e) => `${e.x},${e.y}`)
    .sort();
}

function terrainNow(engine: GameEngine, [x, y]: Cell): string {
  return engine.getTerrain()[y][x];
}

/** The pads of the level in reading order. */
function padsOf(level: CompiledLevel): Cell[] {
  return cellsOf(level, PAD_TILE)
    .map((c) => c.split(',').map(Number) as unknown as Cell)
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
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

/** The same level with the player on a cell facing a way, the blocks on the given cells, and some terrain changed. */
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

/**
 * Plays a line as a hurried player would: each move is pressed on every tick until the engine takes it, and the player
 * must be alive after every tick. Returns the move during which he died, or null when the line wins alive.
 */
function hurriedReplay(level: CompiledLevel, line: string): { diedAt: number | null; engine: GameEngine } {
  const engine = engineFor(level);
  for (let i = 0; i < line.length; i++) {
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

/** Follows a force-floor ride from `first` through pad A (out of pad B, straight on) and returns the cells and the stopping cell. */
function followRide(level: CompiledLevel, first: Cell): { cells: Cell[]; stop: Cell } {
  const cells: Cell[] = [];
  const seen = new Set<string>();
  let at: Cell = first;
  while (isForce(terrainAt(level, at))) {
    expect(seen.has(key(at)), `ride from ${key(first)} revisits ${key(at)}`).toBe(false);
    seen.add(key(at));
    cells.push(at);
    const step = FORCE_STEP[terrainAt(level, at) as string];
    let next: Cell = [at[0] + step[0], at[1] + step[1]];
    if (terrainAt(level, next) === PAD_TILE) {
      const other = padsOf(level).find((p) => key(p) !== key(next)) as Cell;
      next = [other[0] + step[0], other[1] + step[1]];
    }
    at = next;
  }
  return { cells, stop: at };
}

describe('pilot level 53 Delta', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('is the ninth level of chapter 4, after Connection', () => {
    const chapters = ConfigRegistry.getPilotChapters();
    expect(chapters.map((c) => c.id)).toEqual(['pilot_chapter_1', 'pilot_chapter_2', 'pilot_chapter_3', 'pilot_chapter_4', 'pilot_chapter_5']);
    expect(chapters[3].levels).toEqual(['epoxy_p_45', 'epoxy_p_46', 'epoxy_p_47', 'epoxy_p_48', 'epoxy_p_49', 'epoxy_p_50', 'epoxy_p_51', 'epoxy_p_52', LEVEL_ID, 'epoxy_p_54', 'epoxy_p_55']);
  });

  it('replays its stored solution to a win in 79 moves with no drop and no chain push, and passes the validator with and without it', () => {
    const level = levelById(LEVEL_ID);
    expect(storedSolutionWins(level)).toBe(true);
    expect(level.solution?.length).toBe(STORED_SAFE_WIN);
    expect(level.solution).toMatch(/^[NESW]+$/);
    expect(level.solution).not.toContain(DROP_BOOTS_FORCE_LETTER);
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

  it('is 13 wide and 17 high with no monster and two dirt blocks, starts on the hint tile and holds two chips, a socket, an exit and two water cells, and no key, door, fire or ice', () => {
    const level = levelById(LEVEL_ID);
    expect(level.terrain[0]).toHaveLength(13);
    expect(level.terrain).toHaveLength(17);
    expect(level.chipsRequired).toBe(2);
    expect(level.entities.map((e) => `${e.type}@${e.x},${e.y}`)).toEqual([`${BLOCK_TYPE}@${key(NEAR_BLOCK)}`, `${BLOCK_TYPE}@${key(FAR_BLOCK)}`]);
    expect(engineFor(level).getEntities().filter((e) => e.kind !== 'block')).toEqual([]);
    expect(cellsOf(level, 'hint')).toEqual([HINT_CELL]);
    expect(`${level.playerStart.x},${level.playerStart.y}`).toBe(HINT_CELL);
    expect(itemCells(level, 'chip').sort()).toEqual([POCKET_CHIP, ISLAND_CHIP].sort());
    expect(level.items.flat().filter((id) => id !== null && id !== 'chip')).toEqual([]);
    expect(level.terrain.flat().filter((id) => id.startsWith('door_'))).toEqual([]);
    expect(cellsOf(level, 'socket')).toEqual([SOCKET_CELL]);
    expect(cellsOf(level, 'exit')).toEqual([EXIT_CELL]);
    expect(cellsOf(level, 'water').sort()).toEqual([key(BASIN), key(ISLAND_WATER)].sort());
    expect(cellsOf(level, 'fire')).toEqual([]);
    expect(cellsOf(level, 'teleport_red')).toEqual([]);
    level.terrain.flat().forEach((id) => expect(ConfigRegistry.getTile(id).slideType, id).not.toBe('ice'));
  });

  describe('the pads and the ring', () => {
    it('holds exactly two plain teleporters, pad A first in reading order, with the ring on the east side of pad A and its last cell north of it', () => {
      const level = levelById(LEVEL_ID);
      expect(ConfigRegistry.getTile(PAD_TILE).isTeleporter).toBe(true);
      expect(padsOf(level).map(key)).toEqual([key(PAD_A), key(PAD_B)]);
      expect(level.terrain.flat().filter(isForce)).toHaveLength(RING_CELLS.length);
      const ring = followRide(level, RING_HEAD);
      expect(ring.cells.map(key)).toEqual(RING_CELLS);
      expect(terrainAt(level, [PAD_A[0], PAD_A[1] - 1])).toBe('force_s');
      // Out of pad B southward, the ride stops on the island water.
      expect(key(ring.stop)).toBe(key(ISLAND_WATER));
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

    it('gives pad A four used sides (the feed west, the ring east and north, the basin south) and pad B a wall east and west, so the island water is its only side after the north exit', () => {
      const level = levelById(LEVEL_ID);
      const sides = (pad: Cell): string[] => NEIGHBOURS.map(([dx, dy]) => `${dx},${dy}:${terrainAt(level, [pad[0] + dx, pad[1] + dy])}`).sort();
      expect(sides(PAD_A)).toEqual(['-1,0:floor', '0,-1:force_s', '0,1:water', '1,0:force_e']);
      expect(sides(PAD_B)).toEqual(['-1,0:wall', '0,-1:floor', '0,1:water', '1,0:wall']);
      // The feed cell and the basin are closed pockets on their other sides.
      for (const [dx, dy] of [[0, 1], [0, -1]] as const) expect(terrainAt(level, [FEED_CELL[0] + dx, FEED_CELL[1] + dy])).toBe('wall');
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1]] as const) expect(terrainAt(level, [BASIN[0] + dx, BASIN[1] + dy])).toBe('wall');
      expect(key(B_EAST)).toBe(key([PAD_B[0] + 1, PAD_B[1]]));
    });
  });

  describe('how blocks and the player come out of the pads', () => {
    it('feeds the ring: a block pushed east into pad A finds the east side of pad B walled, comes back out of pad A onto the ring, rides it into pad A from the north and comes out of pad B southward onto the island water, which it bridges', () => {
      const engine = engineFor(arranged(levelById(LEVEL_ID), PUSH_CELL, 'E', [FEED_CELL]));
      expect(engine.attemptPlayerMove('E')).toBe(true);
      engine.tick();
      expect(blockCells(engine)).toEqual([key(RING_HEAD)]);
      settle(engine);
      expect(playerAt(engine)).toBe(key(FEED_CELL));
      expect(blockCells(engine)).toEqual([]);
      expect(terrainNow(engine, ISLAND_WATER)).toBe('dirt');
      expect(terrainNow(engine, BASIN)).toBe('water');
      expect(engine.getPlayer().alive).toBe(true);
    });

    it('sends a block pushed south into pad B on foot out of pad A southward, into the basin (the false track)', () => {
      const engine = engineFor(arranged(levelById(LEVEL_ID), [4, 11], 'S', [NORTH_EXIT]));
      expect(engine.attemptPlayerMove('S')).toBe(true);
      settle(engine);
      expect(playerAt(engine)).toBe(key(NORTH_EXIT));
      expect(blockCells(engine)).toEqual([]);
      expect(terrainNow(engine, BASIN)).toBe('dirt');
      expect(terrainNow(engine, ISLAND_WATER)).toBe('water');
    });

    it.each([
      {
        name: 'with the north exit free, he comes out north, in the corridor back to the hall',
        blocks: [] as Cell[],
        terrain: [] as Array<[Cell, string]>,
        alive: true,
        at: key(NORTH_EXIT)
      },
      {
        name: 'with a block on the north exit and the island water not bridged, he comes out south onto the water and drowns',
        blocks: [NORTH_EXIT],
        terrain: [] as Array<[Cell, string]>,
        alive: false,
        at: key(ISLAND_WATER)
      },
      {
        name: 'with a block on the north exit and the island water bridged, he comes out south onto the dirt, on the way to the island',
        blocks: [NORTH_EXIT],
        terrain: [[ISLAND_WATER, 'dirt']] as Array<[Cell, string]>,
        alive: true,
        at: key(ISLAND_WATER)
      }
    ])('a player walking east into pad A finds the east side of pad B walled: $name', ({ blocks, terrain, alive, at }) => {
      const engine = engineFor(arranged(levelById(LEVEL_ID), FEED_CELL, 'E', blocks, terrain));
      expect(engine.attemptPlayerMove('E')).toBe(true);
      settle(engine);
      expect(engine.getPlayer().alive).toBe(alive);
      expect(playerAt(engine)).toBe(at);
      if (!alive) expect(engine.getPlayer().deathReasonKey).toBe(DEATH_WATER_REASON);
    });

    it('crushes a player standing where a block comes out of a pad (risk 3, measured): a block fed into the ring while he waits on the bridged island water kills him there', () => {
      // Three blocks would be needed for this in the level itself (one bridge, one on the north exit, one more on the ring):
      // the level has two, and the hazard scans below prove that no crush is reachable.
      const level = arranged(levelById(LEVEL_ID), PUSH_CELL, 'E', [FEED_CELL, NORTH_EXIT], [[ISLAND_WATER, 'floor']]);
      const engine = engineFor(level);
      expect(engine.attemptPlayerMove('E')).toBe(true);
      for (let i = 0; i < 4; i++) engine.tick();
      expect(engine.attemptPlayerMove('E')).toBe(true);
      engine.tick();
      expect(playerAt(engine)).toBe(key(ISLAND_WATER));
      settle(engine);
      expect(engine.getPlayer().alive).toBe(false);
      expect(engine.getPlayer().deathReasonKey).toBe(DEATH_BLOCK_REASON);
      expect(playerAt(engine)).toBe(key(ISLAND_WATER));
    });
  });

  describe('the order of the bridge and the closure, in real time', () => {
    it('drowns a hurried player on the bridge-last line: holding east after the closing feed jumps before the bridge lands, out of pad B southward onto the water', () => {
      const { diedAt, engine } = hurriedReplay(levelById(LEVEL_ID), BRIDGE_LAST_LINE);
      expect(diedAt).toBe(BRIDGE_LAST_FEED_AT + 1);
      expect(playerAt(engine)).toBe(key(ISLAND_WATER));
      expect(engine.getPlayer().deathReasonKey).toBe(DEATH_WATER_REASON);
    });

    it('keeps the stored line alive at every tick for a hurried player, and it still wins', () => {
      const { diedAt, engine } = hurriedReplay(levelById(LEVEL_ID), levelById(LEVEL_ID).solution ?? '');
      expect(diedAt).toBeNull();
      expect(engine.isLevelCompleted()).toBe(true);
    });
  });

  describe('one pass over the whole state graph', () => {
    let graph: StateGraph;
    const ringVisits: string[] = [];
    const parkedBlocks: string[] = [];
    let nearGoneOpen = 0;
    let nearGoneOpenWinnable = 0;

    beforeAll(() => {
      const ring = new Set(RING_CELLS);
      const forbidden = new Set([key(ISLAND_WATER), key(BASIN), key(PAD_A), key(PAD_B), ...RING_CELLS]);
      const start = engineFor(levelById(LEVEL_ID));
      const nearUid = start.getEntities().find((b) => b.x === NEAR_BLOCK[0] && b.y === NEAR_BLOCK[1])?.uid;
      expect(nearUid).toBeDefined();
      graph = exploreStateGraph(start, {
        stateCap: STATE_CAP,
        allowDrops: true,
        trackDepth: true,
        onState: (engine) => {
          if (ring.has(playerAt(engine))) ringVisits.push(playerAt(engine));
          for (const cell of blockCells(engine)) if (forbidden.has(cell)) parkedBlocks.push(cell);
        },
        onResolved: (engine, canWin) => {
          const nearGone = !engine.getEntities().some((b) => b.uid === nearUid);
          if (!nearGone || blockCells(engine).includes(key(NORTH_EXIT))) return;
          nearGoneOpen++;
          if (canWin) nearGoneOpenWinnable++;
        }
      });
    }, PROOF_TIMEOUT_MS);

    it('holds no win shorter than 65 moves, and that shortest win closes the north exit before it bridges the island water', () => {
      expect(graph.shortestWin).toBe(PROVEN_SHORTEST_WIN);
      const win = searchShortestWin(engineFor(levelById(LEVEL_ID)), { stateCap: STATE_CAP, allowDrops: true });
      expect((win?.actions ?? []).join('')).toBe(BRIDGE_LAST_LINE);
    }, PROOF_TIMEOUT_MS);

    it('stores the shortest win that bridges the island water before closing the north exit (79 moves)', () => {
      const level = levelById(LEVEL_ID);
      const closedFirst = (engine: GameEngine): boolean =>
        blockCells(engine).includes(key(NORTH_EXIT)) && terrainNow(engine, ISLAND_WATER) === 'water';
      const safe = exploreStateGraph(engineFor(level), { stateCap: STATE_CAP, allowDrops: true, trackDepth: true, expandIf: (e) => !closedFirst(e) });
      expect(safe.shortestWin).toBe(STORED_SAFE_WIN);
      expect(level.solution?.length).toBe(STORED_SAFE_WIN);
      const replay = replayStored(level, (engine) => expect(closedFirst(engine)).toBe(false));
      expect(replay.isLevelCompleted()).toBe(true);
    }, PROOF_TIMEOUT_MS);

    it('loses every state where the near block has gone through a pad while the north exit is open: nothing can close it any more', () => {
      expect(nearGoneOpen).toBeGreaterThan(0);
      expect(nearGoneOpenWinnable).toBe(0);
    });

    it('has a graph with 42,996 states, of which 12,372 can still win and the other 30,624 are lost', () => {
      expect(graph.states).toBe(EXPECTED_STATES);
      expect(graph.expanded).toBe(EXPECTED_STATES);
      expect(graph.canWin).toBe(EXPECTED_CAN_WIN);
      expect(graph.dead).toBe(EXPECTED_DEAD);
      expect(graph.canWin + graph.dead).toBe(graph.states);
    });

    it('never leaves the player on the ring and never parks a block on a pad, the ring, the basin or the island water: the player can never ride the ring', () => {
      expect(ringVisits).toEqual([]);
      expect(parkedBlocks).toEqual([]);
    });
  });

  it('follows the stored plan: the near block down the corridor, the far block up to the feed and into the ring while the north exit is open, the pocket chip by the jump north, then the north exit closed and the island', () => {
    const level = levelById(LEVEL_ID);
    const firsts: Record<string, number> = {};
    const note = (name: string, move: number): void => {
      if (firsts[name] === undefined) firsts[name] = move;
    };
    replayStored(level, (engine, move) => {
      const blocks = blockCells(engine);
      if (blocks.includes(key(CORRIDOR_TOP))) note('near block at the corridor top', move);
      if (blocks.includes(key(PUSH_CELL))) note('far block at the feed', move);
      if (blocks.includes(key(NORTH_EXIT))) note('north exit closed', move);
      if (terrainNow(engine, ISLAND_WATER) !== 'water') note('island water bridged', move);
      for (const left of [1, 0]) if (engine.getChipsRemaining() === left) note(`${left} chips left`, move);
    });
    expect(firsts).toEqual({
      'near block at the corridor top': 4,
      'far block at the feed': 20,
      'island water bridged': 36,
      '1 chips left': 38,
      'north exit closed': 60,
      '0 chips left': 75
    });
    expect(terrainNow(replayStored(level, () => undefined), BASIN)).toBe('water');
  });
});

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

/**
 * CC2 engine, rules 81 (CC2LP1 158, 130 and 089): the push of a block that is moving or sliding on a slide cell is queued, not made
 * (Lexy can_actor_enter_cell must_pending_push, game.js:1980-1996), a block that holds a queued push refuses every other push (Lexy
 * can_push, game.js:113), and a queued push the block cannot make falls back to the floor's own way in the same step (Lexy
 * _possibly_bonk, game.js:1127-1160). Played on the Lexy lanes of src/core/epoxy/__fixtures__/cc2-lanes (prefix l158_), small scenes
 * built from an empty grid.
 *
 * tick() call k plays the Lexy tic k - 1, so the value read after call k is the end-of-tic value of Lexy tic k - 1. Every expected
 * value is read from a Lexy run of the same lane (steam-strict, the same inputs), never from the engine. A push queued in Lexy before the
 * lane starts is injected on both sides (Lexy: block.pending_push; engine: cc2PendingPush) before the tic named.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadCc2Lane } from '../../test/cc2LaneFixture';
import { playMove } from '../../test/cc2Play';
import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { Direction, RuntimeEntity } from '../types';
import { cc2HiddenStateKey, type EpoxyContext, type EpoxyWorld } from './epoxyWorld';
import { pushVerdict, type PushVerdict } from './epoxyBlocks';
import { ejectFromTrap } from './epoxyPlayer';

beforeEach(() => {
  loadTestConfigs();
});

const PREFIX = 'l158_';
const SEED = 0;
const BLOCK_KIND = 'block';
type Cell = [number, number];

/** The held keys per Lexy tic, for the tics that have any. */
type Inputs = Readonly<Record<number, readonly Direction[]>>;

async function load(lane: string): Promise<GameEngine> {
  const engine = new GameEngine();
  engine.loadLevel(await loadCc2Lane(lane, PREFIX), SEED);
  return engine;
}

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;
const blocks = (engine: GameEngine): RuntimeEntity[] => engine.getEntities().filter((e) => e.kind === BLOCK_KIND);
const playerCell = (engine: GameEngine): Cell => [engine.getPlayer().x, engine.getPlayer().y];
const blockCell = (engine: GameEngine): Cell => [blocks(engine)[0].x, blocks(engine)[0].y];

/**
 * Plays `tics` Lexy tics and returns, after each, what `read` gives. An input of Lexy tic t is given before call t + 1; a push
 * named in `queued` is put on the first block before its tic.
 */
function trace<T>(engine: GameEngine, tics: number, read: (engine: GameEngine) => T, inputs: Inputs = {}, queued: Readonly<Record<number, Direction>> = {}): T[] {
  const out: T[] = [];
  for (let tic = 0; tic < tics; tic++) {
    if (queued[tic] !== undefined) blocks(engine)[0].cc2PendingPush = queued[tic];
    const keys = inputs[tic];
    if (keys !== undefined) engine.attemptPlayerMoveHeld([...keys]);
    engine.tick();
    out.push(read(engine));
  }
  return out;
}

describe('a queued push the block cannot make falls back to the floor way (commit 1)', () => {
  it('goes on east in the same step when the south is a wall (Lexy lane l158_inj_fallback, push queued before tic 1)', async () => {
    // Lexy: the block on the east force floors is at (3,3) at tics 0 and 1, the queued south push meets the wall at (3,4), the bonk
    // sends it east: (4,3) at tic 2, (5,3) at tic 4.
    const engine = await load('inj_fallback');
    expect(trace(engine, 6, blockCell, {}, { 1: 'S' })).toEqual([[3, 3], [3, 3], [4, 3], [4, 3], [5, 3], [5, 3]]);
  });

  it('takes the queued way when it is open (Lexy lane l158_inj_fallback, push queued before tic 3)', async () => {
    // Lexy: at (4,3) at tic 2, the queue is taken at tic 4 and the block leaves south to (4,4).
    const engine = await load('inj_fallback');
    expect(trace(engine, 6, blockCell, {}, { 3: 'S' })).toEqual([[3, 3], [3, 3], [4, 3], [4, 3], [4, 4], [4, 4]]);
  });

  it('spends the queued push after a fallback step (the block moved, which spends it as well)', async () => {
    const engine = await load('inj_fallback');
    trace(engine, 6, blockCell, {}, { 1: 'S' });
    expect(blocks(engine)[0].cc2PendingPush).toBeUndefined();
  });

  it('spends the queued push at the block turn when neither way is open (Lexy lane l158_jammed_both, push queued before tic 2, nobody pushes)', async () => {
    // Lexy: the queue is turned and spent at tic 2 although the south and the floor's east are both walls; the block never moves.
    const engine = await load('jammed_both');
    const seen = trace(engine, 6, readTicFn, {}, { 2: 'S' });
    expect(seen.map((t) => t.block)).toEqual(Array.from({ length: 6 }, () => [3, 3]));
    expect(seen.slice(2).map((t) => t.queue)).toEqual([null, null, null, null]);
  });
});

/** What a lane of an older wave is loaded under. */
const LANE_109_PREFIX = 'l109_';
const TRAP_X = 6;
const TRAP_Y = 6;

describe('a block with a queued push cannot be pushed again (commit 2)', () => {
  it('refuses the push of the player and takes its own queued way (Lexy lane l158_pin, a push to the south queued before tic 0)', async () => {
    // Lexy: the block goes south at tic 0 and the player, whose push east is refused, walks into the cell it left.
    const engine = await load('pin');
    const read = (e: GameEngine): { block: Cell; player: Cell } => ({ block: blockCell(e), player: playerCell(e) });
    const seen = trace(engine, 4, read, { 0: ['E'], 1: ['E'] }, { 0: 'S' });
    for (const tic of seen) expect(tic).toEqual({ block: [3, 4], player: [3, 3] });
  });

  it('leaves the queue to the block when the player pushes it a second time with the key held', async () => {
    const engine = await load('pin');
    trace(engine, 4, blockCell, { 0: ['E'], 1: ['E'], 2: ['E'], 3: ['E'] }, { 0: 'S' });
    expect(blocks(engine)[0].cc2PendingPush).toBeUndefined();
  });

  it('lets a hook pull overwrite the queue of the block behind him (Lexy lane l158_hook, queue set before the hooked step of tic 7)', async () => {
    // Lexy: with a push to the south queued when he steps away west, the hook sets the pull west over it: the block follows him at tic 7.
    const engine = await load('hook');
    const read = (e: GameEngine): { block: Cell; player: Cell } => ({ block: blockCell(e), player: playerCell(e) });
    const seen = trace(engine, 8, read, { 0: ['W'], 1: ['W'], 7: ['W'], 8: ['W'] }, { 7: 'S' });
    expect(seen[6]).toEqual({ block: [4, 3], player: [3, 3] });
    expect(seen[7]).toEqual({ block: [3, 3], player: [2, 3] });
    expect(blocks(engine)[0].cc2PendingPush).toBeUndefined();
  });

  it('lets a trap ejection push out a block that holds a queued push, and spends the queue (Lexy lane l109_block, queue set before the ejection)', async () => {
    // Lexy: the ejection is the block's own step east out of the trap at tic 4 (attempt_step spends the queue first, game.js:2159).
    const engine = new GameEngine();
    engine.loadLevel(await loadCc2Lane('block', LANE_109_PREFIX), SEED);
    for (let tic = 0; tic < 4; tic++) engine.tick();
    expect(blockCell(engine)).toEqual([TRAP_X, TRAP_Y]);
    blocks(engine)[0].cc2PendingPush = 'S';
    ejectFromTrap((engine as unknown as { ctx: EpoxyContext }).ctx, TRAP_X, TRAP_Y);
    expect(blockCell(engine)).toEqual([TRAP_X + 1, TRAP_Y]);
    expect(blocks(engine)[0].cc2PendingPush).toBeUndefined();
  });
});

/** What each Lexy tic of a lane shows: the block, the player and the push the block holds. */
interface Tic {
  block: Cell;
  player: Cell;
  queue: Direction | null;
}

const readTicFn = (engine: GameEngine): { block: Cell; queue: Direction | null } => ({ block: blockCell(engine), queue: blocks(engine)[0].cc2PendingPush ?? null });
const readTic = (engine: GameEngine): Tic => ({ block: blockCell(engine), player: playerCell(engine), queue: blocks(engine)[0].cc2PendingPush ?? null });
const repeat = <T>(value: T, count: number): T[] => Array.from({ length: count }, () => value);
const HELD_SOUTH: Inputs = { 0: ['S'], 1: ['S'] };

describe('a player carried into a sliding block queues his push (commit 3)', () => {
  // The five scenes: the player at (3,1) facing south, a force floor south at (3,2) that carries him to (3,3).
  it('queues at tic 2 for a block that arrives on the force floor, then walks in at tic 4 (Lexy lane l158_arrive)', async () => {
    const engine = await load('arrive');
    const seen = trace(engine, 8, readTic, HELD_SOUTH);
    expect(seen.map((t) => t.block)).toEqual([[2, 3], [2, 3], [3, 3], [3, 3], [3, 4], [3, 4], [3, 4], [3, 4]]);
    expect(seen.map((t) => t.player)).toEqual([[3, 2], [3, 2], [3, 2], [3, 2], [3, 3], [3, 3], [4, 3], [4, 3]]);
    expect(seen.map((t) => t.queue)).toEqual([null, null, 'S', 'S', null, null, null, null]);
  });

  it('takes the floor way when the south is walled (Lexy lane l158_arrive_walled)', async () => {
    const engine = await load('arrive_walled');
    const seen = trace(engine, 8, readTic, HELD_SOUTH);
    expect(seen.map((t) => t.block)).toEqual([[2, 3], [2, 3], [3, 3], [3, 3], ...repeat<Cell>([4, 3], 4)]);
    expect(seen.map((t) => t.player)).toEqual([...repeat<Cell>([3, 2], 4), ...repeat<Cell>([3, 3], 4)]);
    expect(seen.map((t) => t.queue)).toEqual([null, null, 'S', 'S', null, null, null, null]);
  });

  it('queues at tic 2 for a block jammed on the force floor and walks in at tic 3 (Lexy lane l158_jammed)', async () => {
    const engine = await load('jammed');
    const seen = trace(engine, 8, readTic, HELD_SOUTH);
    expect(seen.map((t) => t.block)).toEqual([...repeat<Cell>([3, 3], 3), ...repeat<Cell>([3, 4], 5)]);
    expect(seen.map((t) => t.player)).toEqual([...repeat<Cell>([3, 2], 3), ...repeat<Cell>([3, 3], 5)]);
    expect(seen.map((t) => t.queue)).toEqual([null, null, 'S', null, null, null, null, null]);
  });

  it('queues again every tic while the block is jammed both ways, and clears it when he leaves (Lexy lane l158_jammed_both)', async () => {
    const engine = await load('jammed_both');
    const seen = trace(engine, 8, readTic, { 0: ['S'], 1: ['S'], 2: ['S'], 3: ['S'], 4: ['S'], 5: ['W'], 6: ['W'] });
    expect(seen.map((t) => t.block)).toEqual(repeat<Cell>([3, 3], 8));
    expect(seen.map((t) => t.player)).toEqual([...repeat<Cell>([3, 2], 5), ...repeat<Cell>([2, 2], 3)]);
    expect(seen.map((t) => t.queue)).toEqual([null, null, 'S', 'S', 'S', null, null, null]);
  });

  it('pushes a block at rest on ice at once, at tic 2 (Lexy lane l158_rest_ice)', async () => {
    const engine = await load('rest_ice');
    const seen = trace(engine, 8, readTic, HELD_SOUTH);
    expect(seen.map((t) => t.block)).toEqual([[3, 3], [3, 3], ...repeat<Cell>([3, 4], 6)]);
    expect(seen.map((t) => t.player)).toEqual([[3, 2], [3, 2], [3, 3], [3, 3], [3, 2], [3, 2], [3, 3], [3, 3]]);
    expect(seen.every((t) => t.queue === null)).toBe(true);
  });

  it('keeps the queue in the state key and in an undo snapshot', async () => {
    const engine = await load('arrive');
    const keyBefore = cc2HiddenStateKey(world(engine));
    trace(engine, 3, readTic, HELD_SOUTH);
    expect(blocks(engine)[0].cc2PendingPush).toBe('S');
    const keyQueued = cc2HiddenStateKey(world(engine));
    expect(keyQueued).not.toBe(keyBefore);
    expect(keyQueued).toContain(`q${blocks(engine)[0].uid}S`);
    const snapshot = engine.captureState();
    trace(engine, 4, readTic, {});
    expect(blocks(engine)[0].cc2PendingPush).toBeUndefined();
    engine.restoreState(snapshot);
    expect(blocks(engine)[0].cc2PendingPush).toBe('S');
    expect(cc2HiddenStateKey(world(engine))).toBe(keyQueued);
  });
});

describe('the other rules push at once, as before (commit 3)', () => {
  const START_X = 2;
  const BLOCK_X = 4;
  const BLOCK_ROW = ROOM_ROW;
  const SETTLE_TICKS = 16;

  /** A player carried east by a force floor into a dirt block that stands on a south force floor. */
  function carried(mode: RoomMode, cc3dPace = false): { block: Cell; queue: Direction | undefined } {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode,
        startX: START_X,
        terrain: { [`${START_X + 1},${ROOM_ROW}`]: 'force_e', [`${BLOCK_X},${BLOCK_ROW}`]: 'force_s' },
        entities: [{ type: 'dirt_block', x: BLOCK_X, y: BLOCK_ROW, dir: 'S' }]
      })
    );
    world(engine).cc3dPace = cc3dPace;
    playMove(engine, 'E');
    for (let t = 0; t < SETTLE_TICKS; t++) engine.tick();
    const block = blocks(engine)[0];
    return { block: [block.x, block.y], queue: block.cc2PendingPush };
  }

  // The cells are what these rules gave before the verdict existed (it answers "push" off the CC2 engine and at CC3D pace).
  it.each<[string, RoomMode, boolean, Cell]>([
    ['classic rules', 'cc', false, [BLOCK_X + 1, BLOCK_ROW]],
    ['native rules', 'native', false, [BLOCK_X + 1, BLOCK_ROW]],
    ['CC3D pace', 'cc2', true, [BLOCK_X, BLOCK_ROW + 2]]
  ])('%s: nothing is queued and the block ends at the same cell', (_name, mode, paced, cell) => {
    const result = carried(mode, paced);
    expect(result.queue).toBeUndefined();
    expect(result.block).toEqual(cell);
  });
});

describe('with several players a push on a sliding block is queued too (commit 4)', () => {
  it('queues the push of a block sliding on ice between two steps, and walks in after it left (Lexy lane l158_two, south held at tics 6 and 7)', async () => {
    // Two players: the level plays in actor order, as a one-player one. Lexy (lane run, steam-strict): the block slides east on the ice,
    // at (5,4) at tics 6 and 7 with the push queued and the player still at (5,3); the queue turns the block south, it is at (5,5) from
    // tic 8, and he stays out of the cell.
    const engine = await load('two');
    expect(world(engine).cc2ActorOrder).toBe(true);
    const seen = trace(engine, 12, readTic, { 6: ['S'], 7: ['S'] });
    expect(seen[6]).toEqual({ block: [5, 4], player: [5, 3], queue: 'S' });
    expect(seen[7]).toEqual({ block: [5, 4], player: [5, 3], queue: 'S' });
    expect(seen[8].block).toEqual([5, 5]);
    expect(seen[11]).toEqual({ block: [5, 5], player: [5, 3], queue: null });
  });

  describe('pushVerdict', () => {
    const verdictOf = async (set: (block: RuntimeEntity) => void, narrow: boolean, terrain: string): Promise<PushVerdict> => {
      const engine = new GameEngine();
      const level = room({ mode: 'cc2', terrain: { [`${START_BLOCK_X},${ROOM_ROW}`]: terrain }, entities: [{ type: 'dirt_block', x: START_BLOCK_X, y: ROOM_ROW, dir: 'E' }] });
      engine.loadLevel(level);
      const block = blocks(engine)[0];
      block.isSliding = false;
      block.cooldownTicks = 0;
      delete block.arrivalTicks;
      delete block.cc2SlideArrived;
      set(block);
      return pushVerdict(world(engine), block, narrow);
    };
    const START_BLOCK_X = 5;

    it('pushes a block on a plain floor, and a block at rest on ice', async () => {
      expect(await verdictOf(() => undefined, false, 'floor')).toBe('push');
      expect(await verdictOf(() => undefined, false, 'ice')).toBe('push');
    });

    it('queues a block that arrives, slides, has landed on its cell by a move, or stands on a force floor', async () => {
      expect(await verdictOf((b) => { b.arrivalTicks = 2; }, false, 'ice')).toBe('queue');
      expect(await verdictOf((b) => { b.isSliding = true; }, false, 'ice')).toBe('queue');
      expect(await verdictOf((b) => { b.cc2SlideArrived = true; }, false, 'ice')).toBe('queue');
      expect(await verdictOf(() => undefined, false, 'force_e')).toBe('queue');
    });

    it('refuses a block that holds a queued push', async () => {
      expect(await verdictOf((b) => { b.cc2PendingPush = 'N'; }, false, 'ice')).toBe('refuse');
      expect(await verdictOf((b) => { b.cc2PendingPush = 'N'; }, true, 'floor')).toBe('refuse');
    });

    it('narrowed, queues only a block sliding on ice with a cooldown and no step in progress', async () => {
      const cooling = (b: RuntimeEntity): void => { b.isSliding = true; b.cooldownTicks = 1; };
      expect(await verdictOf(cooling, true, 'ice')).toBe('queue');
      expect(await verdictOf((b) => { cooling(b); b.arrivalTicks = 1; }, true, 'ice')).toBe('push');
      expect(await verdictOf((b) => { b.isSliding = true; }, true, 'ice')).toBe('push');
      expect(await verdictOf(cooling, true, 'force_e')).toBe('push');
      expect(await verdictOf(() => undefined, true, 'force_e')).toBe('push');
    });
  });
});

describe('each place that spends a queued push (unit-level scenes: no Lexy lane puts the queue and the pull in this order)', () => {
  const HOOK = 'boots_pull';
  const ROW = ROOM_ROW;
  const COLUMN = 5;
  const SETTLE = 8;

  it('the block own hook pull is made although it holds a queued push (stepSlidingBlock)', () => {
    // Lexy: the hook sets the pull over the queue (game.js:2139-2142); the block moves west and keeps no queue.
    const engine = new GameEngine();
    engine.loadLevel(room({ mode: 'cc2', entities: [{ type: 'dirt_block', x: COLUMN, y: ROW, dir: 'E' }] }));
    const block = blocks(engine)[0];
    block.cc2PendingPull = 'W';
    block.cc2PendingPush = 'S';
    for (let t = 0; t < SETTLE; t++) engine.tick();
    expect([block.x, block.y]).toEqual([COLUMN - 1, ROW]);
    expect(block.cc2PendingPush).toBeUndefined();
  });

  // The block holds a step wait (a plain step that ends later), so its own turn does not take the queue before the hook acts: the pull is the
  // immediate one, as for any block that is not at rest with nothing under way.
  const HELD_STEP_WAIT = 1000;

  it('the hook of the player pulls at once a block that holds a queued push (immediate pull)', () => {
    const engine = new GameEngine();
    engine.loadLevel(room({ mode: 'cc2', startX: COLUMN, dir: 'W', entities: [{ type: 'dirt_block', x: COLUMN + 1, y: ROW, dir: 'E' }] }));
    engine.getPlayer().boots.add(HOOK);
    blocks(engine)[0].cc2PendingPush = 'S';
    blocks(engine)[0].cc2ArrivalWait = HELD_STEP_WAIT;
    playMove(engine, 'W');
    for (let t = 0; t < SETTLE; t++) engine.tick();
    expect([blocks(engine)[0].x, blocks(engine)[0].y]).toEqual([COLUMN, ROW]);
    expect(blocks(engine)[0].cc2PendingPush).toBeUndefined();
  });

  it('the hook of a monster pulls a block that holds a queued push', () => {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode: 'cc2',
        startX: 1,
        entities: [
          { type: 'ghost', x: COLUMN, y: ROW, dir: 'W' },
          { type: 'dirt_block', x: COLUMN + 1, y: ROW, dir: 'N' }
        ]
      })
    );
    const ghost = engine.getEntities().find((e) => e.type === 'ghost') as RuntimeEntity;
    ghost.heldTools = [HOOK];
    blocks(engine)[0].cc2PendingPush = 'S';
    blocks(engine)[0].cc2ArrivalWait = HELD_STEP_WAIT;
    for (let t = 0; t < SETTLE * 2 && ghost.x === COLUMN; t++) engine.tick();
    expect(ghost.x).toBe(COLUMN - 1);
    expect([blocks(engine)[0].x, blocks(engine)[0].y]).toEqual([COLUMN, ROW]);
    expect(blocks(engine)[0].cc2PendingPush).toBeUndefined();
  });
});

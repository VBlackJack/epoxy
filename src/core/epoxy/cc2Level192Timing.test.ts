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
 * CC2 engine (CC2LP1 level 192, part B): a player or monster that jumps in the same tic as a block does not hold the destination pad
 * before it lands, and still holds the pad it entered (Lexy runs the jump in frame 0 or 1 of the tic, Epoxy puts the jumper on the
 * destination pad when its step ends, up to a tic earlier). Each lane is a constructed room played on Lexy (steam-strict, 44 tics): a
 * block on force floors slides into a blue pad while a player (a walk onto a pad, or a slide) or a glider (a walk, or a slide) enters
 * another pad of the group. `block` is the final cell of the block on Lexy. The lanes cover the landing frames 1 (a walk) and 0 (a
 * slide), the jumper listed before and after the block, and the two repros of the review (the check of the parent commit was right
 * for them, the first version of the occupied-pad check was not).
 *
 * Known gap, not modelled: two blocks that jump in the same tic are not timed against each other, and a block that has jumped holds the
 * destination pad until its exit step in Lexy while Epoxy folds that step into the jump (4 rooms in 6,000 random block pairs; a monster
 * that steps onto that pad in that tic differs).
 *
 * A monster that slides onto a pad lands in frame 0, two tics after the jump of Epoxy (2,805 rooms measured), so its mark lasts until
 * then; the last lane has two such pads in line. The tests after the lanes cover the mark in the state key and in the undo.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { CC2_TEST_RECORD } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction, EntityPlacement } from '../types';
import { cc2HiddenStateKey, type EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const WIDTH = 14;
const HEIGHT = 10;
const RUN_TICS = 44;
const PAD = 'teleport_blue';
const BLOCK = 'dirt_block';
const MONSTER = 'glider';

type Cell = [number, number];

interface Lane {
  name: string;
  pads: Cell[];
  /** Force floors: x, y, direction. */
  floors: Array<[number, number, Direction]>;
  block: Cell;
  blockDir: Direction;
  player: Cell;
  /** The tics the player presses `pressDir`; empty for a player that stays or slides. */
  press: number[];
  pressDir?: Direction;
  monster?: { x: number; y: number; dir: Direction };
  /** The final cell of the block on Lexy. */
  lexy: Cell;
}

const LANES: Lane[] = [
  {
    name: 'review repro, player walks onto a pad (lands in frame 1, the block settles in frame 0)',
    pads: [[10, 5], [5, 5], [8, 4]],
    floors: [[5, 2, 'S'], [5, 3, 'S'], [5, 4, 'S']],
    block: [5, 2],
    blockDir: 'S',
    player: [10, 4],
    press: [4, 5],
    pressDir: 'S',
    lexy: [8, 5]
  },
  {
    name: 'review repro, glider walks onto a pad',
    pads: [[3, 5], [4, 3], [11, 7], [2, 3]],
    floors: [[2, 4, 'N']],
    block: [2, 4],
    blockDir: 'N',
    player: [12, 1],
    press: [],
    monster: { x: 4, y: 4, dir: 'N' },
    lexy: [11, 6]
  },
  {
    name: 'player walk, listed before the block: the destination pad is free',
    pads: [[10, 3], [8, 2], [2, 8]],
    floors: [[3, 8, 'W']],
    block: [3, 8],
    blockDir: 'W',
    player: [10, 2],
    press: [0, 1],
    pressDir: 'S',
    lexy: [7, 2]
  },
  {
    name: 'player walk, listed after the block: the destination pad is held',
    pads: [[5, 1], [2, 8], [3, 7]],
    floors: [[6, 1, 'W']],
    block: [6, 1],
    blockDir: 'W',
    player: [3, 8],
    press: [1, 2],
    pressDir: 'W',
    lexy: [2, 7]
  },
  {
    name: 'glider walk, listed before the block: the destination pad is free',
    pads: [[7, 7], [7, 2], [2, 7]],
    floors: [[2, 8, 'N']],
    block: [2, 8],
    blockDir: 'N',
    player: [4, 5],
    press: [],
    monster: { x: 6, y: 2, dir: 'E' },
    lexy: [7, 6]
  },
  {
    name: 'glider walk, listed after the block: the destination pad is held',
    pads: [[2, 7], [9, 6], [11, 4]],
    floors: [[12, 4, 'W']],
    block: [12, 4],
    blockDir: 'W',
    player: [1, 4],
    press: [],
    monster: { x: 2, y: 8, dir: 'N' },
    lexy: [8, 6]
  },
  {
    name: 'player slide (lands in frame 0), listed before the block: the destination pad is free',
    pads: [[4, 4], [11, 4], [1, 4], [2, 2]],
    floors: [[11, 5, 'N'], [5, 4, 'W']],
    block: [11, 5],
    blockDir: 'N',
    player: [5, 4],
    press: [],
    lexy: [1, 3]
  },
  {
    name: 'player slide (lands in frame 0), listed after the block: the destination pad is held',
    pads: [[1, 2], [4, 5], [4, 2]],
    floors: [[4, 3, 'N'], [4, 6, 'N']],
    block: [4, 3],
    blockDir: 'N',
    player: [4, 6],
    press: [],
    lexy: [4, 4]
  },
  {
    name: 'glider slide, listed after the block: the destination pad is held',
    pads: [[3, 2], [5, 4], [5, 7]],
    floors: [[6, 4, 'W'], [5, 6, 'S']],
    block: [6, 4],
    blockDir: 'W',
    player: [12, 5],
    press: [],
    monster: { x: 5, y: 6, dir: 'S' },
    lexy: [4, 7]
  },
  {
    name: 'glider slide, listed before the block: the destination pad is held',
    pads: [[7, 1], [8, 7], [1, 5], [7, 5]],
    floors: [[7, 7, 'E'], [7, 4, 'S'], [7, 3, 'S']],
    block: [7, 7],
    blockDir: 'E',
    player: [12, 6],
    press: [],
    monster: { x: 7, y: 3, dir: 'S' },
    lexy: [2, 5]
  },
  {
    name: 'glider slide (lands in frame 0 two tics after the jump) holds its pad for the block that jumps the tic after',
    pads: [[11, 5], [3, 7], [6, 5]],
    floors: [[3, 8, 'N'], [6, 6, 'N']],
    block: [3, 8],
    blockDir: 'N',
    player: [12, 1],
    press: [],
    monster: { x: 6, y: 6, dir: 'N' },
    lexy: [11, 4]
  }
];

function build(lane: Lane): CompiledLevel {
  const terrain: string[][] = Array.from({ length: HEIGHT }, (_, y) =>
    Array.from({ length: WIDTH }, (_, x) => (x === 0 || y === 0 || x === WIDTH - 1 || y === HEIGHT - 1 ? 'wall' : 'floor'))
  );
  for (const [x, y] of lane.pads) terrain[y][x] = PAD;
  for (const [x, y, dir] of lane.floors) terrain[y][x] = `force_${dir.toLowerCase()}`;
  const entities: EntityPlacement[] = [{ type: BLOCK, x: lane.block[0], y: lane.block[1], dir: lane.blockDir }];
  if (lane.monster !== undefined) entities.push({ type: MONSTER, ...lane.monster });
  return {
    id: 'cc2_level192_jump_timing',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { x: lane.player[0], y: lane.player[1], dir: lane.pressDir ?? 'S' },
    terrain,
    items: Array.from({ length: HEIGHT }, () => Array.from({ length: WIDTH }, () => null)),
    entities,
    trapLinks: [],
    cloneLinks: [],
    cc2: CC2_TEST_RECORD
  };
}

/** Plays the lane and returns the final cell of the block. */
function blockAfter(lane: Lane): Cell {
  const engine = new GameEngine();
  engine.loadLevel(build(lane));
  for (let tic = 0; tic < RUN_TICS; tic++) {
    if (lane.pressDir !== undefined && lane.press.includes(tic)) engine.attemptPlayerMove(lane.pressDir);
    engine.tick();
  }
  const block = engine.getEntities().find((e) => e.type === BLOCK);
  if (block === undefined) throw new Error('the block is gone');
  return [block.x, block.y];
}

describe('CC2 engine: a jumper of the same tic holds a pad as Lexy does', () => {
  it.each(LANES)('$name', (lane) => {
    expect(blockAfter(lane)).toEqual(lane.lexy);
  });
});

const worldOf = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;
const SLIDE_LANE = LANES[LANES.length - 1];
/** The part of the hidden state key that holds the pad jump marks (the prefix is the one epoxyWorld gives them). */
const marksOf = (engine: GameEngine): string[] => cc2HiddenStateKey(worldOf(engine)).split(';').filter((part) => /^N[mp][0-9]/.test(part));

/** Plays the lane until the glider has jumped and returns the engine, or undefined when it never does. */
function playUntilJump(lane: Lane): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(build(lane));
  for (let tic = 0; tic < RUN_TICS; tic++) {
    engine.tick();
    const monster = worldOf(engine).entities.find((e) => e.type === MONSTER);
    if (monster?.cc2PadJump !== undefined) return engine;
  }
  throw new Error('the glider never jumped');
}

describe('CC2 engine: the pad jump mark', () => {
  it('lasts until the landing tic, two tics after the jump for a monster that lands in frame 0', () => {
    const engine = playUntilJump(SLIDE_LANE);
    const monster = worldOf(engine).entities.find((e) => e.type === MONSTER);
    const jump = monster?.cc2PadJump;
    expect(jump?.frame).toBe(0);
    expect((jump?.landTick ?? 0) - (worldOf(engine).cc2TickSerial ?? 0)).toBe(2);
    const seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push(marksOf(engine).length);
      engine.tick();
    }
    // Held in the tick of the jump and the next two, gone after.
    expect(seen).toEqual([1, 1, 1, 0]);
  });

  it('is part of the state key, with the tics left to the landing', () => {
    const engine = playUntilJump(SLIDE_LANE);
    const [first] = marksOf(engine);
    expect(first).toMatch(/t2$/);
    const before = cc2HiddenStateKey(worldOf(engine));
    engine.tick();
    expect(marksOf(engine)[0]).toMatch(/t1$/);
    expect(cc2HiddenStateKey(worldOf(engine))).not.toBe(before);
    // The same room without the mark gives another key.
    const bare = playUntilJump(SLIDE_LANE);
    const monster = worldOf(bare).entities.find((e) => e.type === MONSTER);
    delete monster?.cc2PadJump;
    expect(cc2HiddenStateKey(worldOf(bare))).not.toBe(before);
  });

  it('is rolled back by an undo taken before the jump', () => {
    const engine = new GameEngine();
    engine.loadLevel(build(SLIDE_LANE));
    let snapped = false;
    let ticksAtSnap = 0;
    for (let tic = 0; tic < RUN_TICS && !snapped; tic++) {
      const monster = worldOf(engine).entities.find((e) => e.type === MONSTER);
      if (monster !== undefined && monster.y <= 7 && monster.cc2PadJump === undefined) {
        engine.saveUndoSnapshot();
        ticksAtSnap = worldOf(engine).cc2TickSerial ?? 0;
        snapped = true;
      }
      engine.tick();
    }
    expect(snapped).toBe(true);
    for (let tic = 0; tic < 8; tic++) engine.tick();
    expect(worldOf(engine).entities.find((e) => e.type === MONSTER)?.cc2PadJump?.landTick).toBeDefined();
    expect(engine.undo()).toBe(true);
    expect(worldOf(engine).cc2TickSerial).toBe(ticksAtSnap);
    expect(worldOf(engine).entities.find((e) => e.type === MONSTER)?.cc2PadJump).toBeUndefined();
    expect(marksOf(engine)).toEqual([]);
    // Played again from the undo, the room ends as Lexy does.
    for (let tic = 0; tic < RUN_TICS; tic++) engine.tick();
    const block = engine.getEntities().find((e) => e.type === BLOCK);
    expect([block?.x, block?.y]).toEqual(SLIDE_LANE.lexy);
  });

  it('is kept by an undo taken after the jump', () => {
    const engine = playUntilJump(SLIDE_LANE);
    const marksBefore = marksOf(engine);
    engine.saveUndoSnapshot();
    engine.tick();
    engine.tick();
    engine.tick();
    expect(marksOf(engine)).toEqual([]);
    expect(engine.undo()).toBe(true);
    expect(marksOf(engine)).toEqual(marksBefore);
    expect(worldOf(engine).entities.find((e) => e.type === MONSTER)?.cc2PadJump?.landTick).toBeDefined();
  });
});

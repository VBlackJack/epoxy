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
 * CC2 engine, level 147: a rolling ball that runs into a lit dynamite kills it, with no blast (Lexy rolling_ball.on_blocked kills the
 * actor it meets, tiletypes.js 3239-3245; the dynamite is an actor, tiletypes.js 3100). The ball blows up too and an explosion is left on
 * the dynamite's cell, which bars the player for a few tics. The walls are judged first (game.js 486): behind a thin wall only the
 * ball blows up and the dynamite lives on. Played on the Lexy lanes of src/core/epoxy/__fixtures__/cc2-lanes (prefix l147_).
 *
 * tick() call k plays the Lexy tic k - 1, so "after N calls" is the end of Lexy tic N - 1. Every value is read from the Lexy run of the
 * lane named beside it (steam-strict), not from the engine. In all three lanes the player takes the dynamite (3,5) and the bowling ball
 * (4,5) on row 5 and sets the dynamite down at (5,5), lit at tic 13; a dirt block waits at (5,3), two cells from the dynamite, so a blast
 * would kill it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadCc2Lane } from '../../test/cc2LaneFixture';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { Direction, RuntimeEntity } from '../types';
import { checkBallWay } from './epoxyRollingBall';
import type { EpoxyContext, EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const SEED = 0;
const START: Direction = 'N';
const PREFIX = 'l147_';
const DYNAMITE_LIT = 'dynamite_lit';
const ROLLING_BALL = 'rolling_ball';
const BLOCK = 'dirt_block';
const FIRE = 'fire';
type Cell = [number, number];

const DYNAMITE_CELL: Cell = [5, 5];
const BLOCK_CELL: Cell = [5, 3];
/** The last tic of the played lanes (Lexy tic 109). */
const END_CALLS = 110;

/** What the player does in a Lexy tic: a direction pressed, a drop. */
type Press = Direction | 'drop';

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

async function load(lane: string): Promise<GameEngine> {
  const engine = new GameEngine();
  engine.loadLevel(await loadCc2Lane(lane, PREFIX), SEED);
  engine.setReplayForceStart(START);
  return engine;
}

/** The inputs of a lane, by Lexy tic: held directions and single presses, as the lane was recorded. */
function inputsOf(spec: ReadonlyArray<readonly [number, number, Press]>): Map<number, Press> {
  const map = new Map<number, Press>();
  for (const [from, to, press] of spec) for (let t = from; t <= to; t++) map.set(t, press);
  return map;
}

/** Plays the calls `from` + 1 to `calls`; the input of Lexy tic t is given before call t + 1. */
function play(engine: GameEngine, inputs: Map<number, Press>, calls: number, from = 0): void {
  for (let call = from + 1; call <= calls; call++) {
    const press = inputs.get(call - 1);
    if (press === 'drop') engine.dropItem(null);
    else if (press !== undefined) engine.attemptPlayerMoveHeld([press]);
    engine.tick();
  }
}

const playerCell = (engine: GameEngine): Cell => [engine.getPlayer().x, engine.getPlayer().y];
const ballCells = (engine: GameEngine): Cell[] => engine.getEntities().filter((e) => e.type === ROLLING_BALL).map((e) => [e.x, e.y]);
const hasBlock = (engine: GameEngine): boolean => engine.getEntities().some((e) => e.type === BLOCK && e.x === BLOCK_CELL[0] && e.y === BLOCK_CELL[1]);
const itemAt = (engine: GameEngine, [x, y]: Cell): string | null => world(engine).items[y][x];
const fuseAt = (engine: GameEngine, [x, y]: Cell): boolean => world(engine).litCharges.some((c) => c.x === x && c.y === y);

/** Row 5, east then west: dynamite down at tic 12 (5,5), the player on to (9,5) and back to (8,5), the ball down at tic 42 facing west. */
const BALL_ROW = inputsOf([[0, 8, 'E'], [12, 12, 'drop'], [13, 30, 'E'], [31, 40, 'W'], [42, 42, 'drop']]);
/** The same, the player going round by row 6 so that the thin wall on the east side of (5,5) never stops him. */
const THIN_ROW = inputsOf([
  [0, 8, 'E'], [12, 12, 'drop'], [13, 13, 'S'], [17, 17, 'E'], [21, 21, 'E'], [25, 25, 'E'], [29, 29, 'E'], [33, 33, 'N'], [37, 37, 'W'], [42, 42, 'drop']
]);
/** The player sets the dynamite down, goes south two cells, comes back one facing north and sets the ball down against the dynamite. */
const ADJACENT = inputsOf([[0, 8, 'E'], [12, 12, 'drop'], [13, 20, 'S'], [21, 24, 'N'], [25, 25, 'drop'], [26, 60, 'N']]);

describe('CC2 level 147: a rolling ball that hits lit dynamite', () => {
  it('rolls toward the dynamite, then kills it without a blast (Lexy lane l147_ball)', async () => {
    const engine = await load('ball');
    // Lexy: tic 42 the ball is set down at (8,5) and steps to (7,5); tic 46 it is at (6,5) and the dynamite burns at (5,5).
    play(engine, BALL_ROW, 43);
    expect(ballCells(engine)).toEqual([[7, 5]]);
    play(engine, BALL_ROW, 47, 43);
    expect(ballCells(engine)).toEqual([[6, 5]]);
    expect(itemAt(engine, DYNAMITE_CELL)).toBe(DYNAMITE_LIT);
    // Lexy: tic 49 nothing has changed yet.
    play(engine, BALL_ROW, 50, 47);
    expect(ballCells(engine)).toEqual([[6, 5]]);
    expect(itemAt(engine, DYNAMITE_CELL)).toBe(DYNAMITE_LIT);
    // Lexy: tic 50 the ball and the dynamite are both gone, each cell holds an explosion.
    play(engine, BALL_ROW, 51, 50);
    expect(ballCells(engine)).toEqual([]);
    expect(itemAt(engine, DYNAMITE_CELL)).toBeNull();
    expect(fuseAt(engine, DYNAMITE_CELL)).toBe(false);
    // Lexy, to tic 109: the dirt block two cells from the dynamite lives and the floor stays floor (no blast, no fire).
    play(engine, BALL_ROW, END_CALLS, 51);
    expect(hasBlock(engine)).toBe(true);
    expect(world(engine).terrain[DYNAMITE_CELL[1]][DYNAMITE_CELL[0]]).not.toBe(FIRE);
    expect(world(engine).litCharges).toEqual([]);
  });

  it('leaves an explosion on the dynamite cell that holds the player out for five tics (Lexy lane l147_adjacent)', async () => {
    const engine = await load('adjacent');
    // Lexy: tic 24 the player is at (5,6) facing north with the lit dynamite ahead; tic 25 he sets the ball down against it.
    play(engine, ADJACENT, 25);
    expect(playerCell(engine)).toEqual([5, 6]);
    expect(itemAt(engine, DYNAMITE_CELL)).toBe(DYNAMITE_LIT);
    play(engine, ADJACENT, 26, 25);
    expect(itemAt(engine, DYNAMITE_CELL)).toBeNull();
    expect(fuseAt(engine, DYNAMITE_CELL)).toBe(false);
    expect(ballCells(engine)).toEqual([]);
    // Lexy: the explosion lasts tics 25 to 29, he presses north all the while and stays at (5,6); tic 30 he steps in.
    play(engine, ADJACENT, 30, 26);
    expect(playerCell(engine)).toEqual([5, 6]);
    play(engine, ADJACENT, 31, 30);
    expect(playerCell(engine)).toEqual([5, 5]);
    play(engine, ADJACENT, 35, 31);
    expect(playerCell(engine)).toEqual([5, 4]);
  });

  it('only blows the ball up when a thin wall stands on the dynamite side it came from (Lexy lane l147_thin)', async () => {
    const engine = await load('thin');
    // Lexy: tic 46 the ball is at (6,5); tic 50 it is gone and the dynamite still burns at (5,5), as at tic 97.
    play(engine, THIN_ROW, 47);
    expect(ballCells(engine)).toEqual([[6, 5]]);
    play(engine, THIN_ROW, 51, 47);
    expect(ballCells(engine)).toEqual([]);
    expect(itemAt(engine, DYNAMITE_CELL)).toBe(DYNAMITE_LIT);
    play(engine, THIN_ROW, 98, 51);
    expect(itemAt(engine, DYNAMITE_CELL)).toBe(DYNAMITE_LIT);
    expect(hasBlock(engine)).toBe(true);
    // Lexy: the dynamite blasts at tic 98; at tic 109 the block is dead and (5,5) and (5,3) are burning.
    play(engine, THIN_ROW, END_CALLS, 98);
    expect(hasBlock(engine)).toBe(false);
    expect(world(engine).terrain[DYNAMITE_CELL[1]][DYNAMITE_CELL[0]]).toBe(FIRE);
  });
});

/** The state of a snapshot and the runtime key together: what tells two search states apart. */
const stateKey = (engine: GameEngine): string => `${JSON.stringify(engine.captureState())}|${engine.getRuntimeKeyExtra()}`;

describe('CC2 level 147: the kill of the dynamite in the undo and in the state key', () => {
  it('is undone with the fuse and the item back, and the ball unspent (Lexy lane l147_ball)', async () => {
    const engine = await load('ball');
    play(engine, BALL_ROW, 51);
    expect(itemAt(engine, DYNAMITE_CELL)).toBeNull();
    expect(engine.undo()).toBe(true);
    // The undo goes back to before the ball was set down (tic 42): the dynamite burns and its fuse is listed again.
    expect(itemAt(engine, DYNAMITE_CELL)).toBe(DYNAMITE_LIT);
    expect(fuseAt(engine, DYNAMITE_CELL)).toBe(true);
    expect(ballCells(engine)).toEqual([]);
  });

  it('restores a snapshot taken before the kill and plays it out the same way', async () => {
    const engine = await load('ball');
    play(engine, BALL_ROW, 47);
    const keyBefore = stateKey(engine);
    const snap = engine.captureState();
    play(engine, BALL_ROW, 60, 47);
    const keyAfter = stateKey(engine);
    expect(keyAfter).not.toBe(keyBefore);
    engine.restoreState(snap);
    expect(stateKey(engine)).toBe(keyBefore);
    expect(itemAt(engine, DYNAMITE_CELL)).toBe(DYNAMITE_LIT);
    play(engine, BALL_ROW, 60, 47);
    expect(stateKey(engine)).toBe(keyAfter);
  });

  it('tells a killed dynamite from a spared one in the state key (Lexy lanes l147_ball and l147_thin)', async () => {
    const killed = await load('ball');
    const spared = await load('thin');
    play(killed, BALL_ROW, 60);
    play(spared, THIN_ROW, 60);
    expect(killed.getRuntimeKeyExtra()).not.toBe(spared.getRuntimeKeyExtra());
    expect(killed.getLitCharges()).toBeUndefined();
    expect(spared.getLitCharges()).toHaveLength(1);
  });
});

describe('CC2 level 147: the other paces keep their own way', () => {
  /** The ball is at (6,5) and the dynamite burns at (5,5) at the end of Lexy tic 46; the world is then given another pace and the ball probes west. */
  async function atTheDynamite(change: (w: EpoxyWorld) => void): Promise<{ engine: GameEngine; survived: boolean }> {
    const engine = await load('ball');
    play(engine, BALL_ROW, 47);
    expect(ballCells(engine)).toEqual([[6, 5]]);
    change(world(engine));
    const ball = engine.getEntities().find((e) => e.type === ROLLING_BALL) as RuntimeEntity;
    return { engine, survived: checkBallWay((engine as unknown as { ctx: EpoxyContext }).ctx, ball, 'W') };
  }

  it('control: the CC2 pace kills the dynamite', async () => {
    const { engine } = await atTheDynamite(() => undefined);
    expect(itemAt(engine, DYNAMITE_CELL)).toBeNull();
  });

  it('the CC3D pace leaves the dynamite burning: the ball only blows up', async () => {
    const { engine, survived } = await atTheDynamite((w) => {
      w.cc3dPace = true;
    });
    expect(survived).toBe(true);
    expect(ballCells(engine)).toEqual([]);
    expect(itemAt(engine, DYNAMITE_CELL)).toBe(DYNAMITE_LIT);
    expect(fuseAt(engine, DYNAMITE_CELL)).toBe(true);
  });

  it.each([
    ['native rules', undefined],
    ['CC1 rules', 'cc' as const]
  ])('%s: the lit dynamite is no actor, so the ball is not stopped and nothing is killed', async (_name, flavor) => {
    const { engine, survived } = await atTheDynamite((w) => {
      w.level = { ...w.level, cc2: undefined, rulesFlavor: flavor };
    });
    expect(survived).toBe(true);
    expect(ballCells(engine)).toEqual([[6, 5]]);
    expect(itemAt(engine, DYNAMITE_CELL)).toBe(DYNAMITE_LIT);
    expect(fuseAt(engine, DYNAMITE_CELL)).toBe(true);
  });
});

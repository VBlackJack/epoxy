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
 * CC2 engine, rules 94, played on the Lexy lanes of src/core/epoxy/__fixtures__/cc2-lanes (prefix r94_), small rooms built from an
 * empty grid with the replay inputs below.
 * - TR1: a monster that presses a brown button frees the trapped one only when that one has finished its step (Lexy trap add_press,
 *   tiletypes.js:1768-1777; attempt_step, game.js:2152-2156).
 * - IB1: a forced step does not push a block still in motion, and a player refused both ways on ice keeps sliding (game.js:1191-1207,
 *   2152-2156, 2218-2232).
 * - JD: a monster that steps onto a pad jumps in the pre-pass of the next tic (game.js:1072-1085, 1346-1373, 2310-2335).
 * - SX: an exit back into the cell of the traveller itself is open (game.js:66).
 * - JK: a player whose exit probe meets a monster dies of it, a helmet saves him and the monster only blocks that exit (game.js:1847-1874).
 *
 * tick() call k plays the Lexy tic k - 1, so the value read after call k is the end-of-tic value of Lexy tic k - 1. Every expected value is
 * read from a Lexy run (steam-strict) of the same lane with the same inputs, never from the engine.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadCc2Lane } from '../../test/cc2LaneFixture';
import { loadLexyRoom } from '../../test/cc2LexyRoom';
import { ROOM_ROW } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { Direction } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const PREFIX = 'r94_';
const SEED = 0;
const PLAYER_TRACK = 'player';
const GONE = 'gone';

/** The replay key bits of a Lexy input byte. */
const KEY_BITS: ReadonlyArray<readonly [number, Direction]> = [
  [2, 'S'],
  [4, 'W'],
  [8, 'E'],
  [16, 'N']
];
const NONE = 0;
const S = 2;
const W = 4;
const E = 8;
const N = 16;

/** Runs of `count` Lexy tics with the key byte `byte` held. */
type Keys = ReadonlyArray<readonly [number, number]>;

/** The track as [tic, cell] at each change of the cell. */
type Track = ReadonlyArray<readonly [number, string]>;

async function load(lane: string): Promise<GameEngine> {
  const engine = new GameEngine();
  engine.loadLevel(await loadCc2Lane(lane, PREFIX), SEED);
  return engine;
}

const bytesOf = (keys: Keys): number[] => keys.flatMap(([byte, count]) => Array.from({ length: count }, () => byte));

/** Plays the Lexy input bytes (one per tic), the keys held, and gives what `read` returns after each tic. */
function play<T>(engine: GameEngine, inputs: readonly number[], read: (engine: GameEngine) => T): T[] {
  const out: T[] = [];
  inputs.forEach((byte) => {
    const held = KEY_BITS.filter(([bit]) => (byte & bit) !== 0).map(([, dir]) => dir);
    if (held.length > 0) engine.attemptPlayerMoveHeld(held);
    engine.tick();
    out.push(read(engine));
  });
  return out;
}

/** The cell of what is followed ("x,y", the cells joined by "/" when there are several), or "gone". */
function cellOf(engine: GameEngine, track: string): string {
  if (track === PLAYER_TRACK) return engine.getPlayer().alive ? `${engine.getPlayer().x},${engine.getPlayer().y}` : GONE;
  const cells = engine
    .getEntities()
    .filter((e) => e.type === track)
    .map((e) => `${e.x},${e.y}`);
  return cells.length > 0 ? cells.join('/') : GONE;
}

function changes(cells: readonly string[]): Array<[number, string]> {
  const out: Array<[number, string]> = [];
  cells.forEach((cell, tic) => {
    if (tic === 0 || cell !== cells[tic - 1]) out.push([tic, cell]);
  });
  return out;
}

async function trackOf(lane: string, track: string, keys: Keys): Promise<Array<[number, string]>> {
  return changes(play(await load(lane), bytesOf(keys), (engine) => cellOf(engine, track)));
}

describe('TR1: a monster press frees the trapped monster only when its step is done', () => {
  const TICS = 30;
  const IDLE: Keys = [[NONE, TICS]];

  // Two gliders walk east in lanes of their own and reach their cells in the same frame: the presser (a ball) steps on the brown button and
  // the other glider onto the trap (5,5) or (5,1). With the trap listed after the presser the glider is freed by the press and walks on;
  // listed before it, its step is still running when the loop reaches it, Lexy refuses the ejection and the glider stays shut in.
  it('ejects the trapped monster that the loop visits after the presser (Lexy lane r94_tr1_after)', async () => {
    const expected: Track = [
      [0, '2,5'],
      [4, '3,5'],
      [8, '4,5'],
      [12, '5,5'],
      [16, '6,5'],
      [20, '7,5'],
      [24, '8,5'],
      [28, '9,5']
    ];
    expect(await trackOf('tr1_after', 'glider', IDLE)).toEqual(expected);
  });

  it('keeps shut in the trapped monster that the loop visits before the presser (Lexy lane r94_tr1_before)', async () => {
    const expected: Track = [
      [0, '2,1'],
      [4, '3,1'],
      [8, '4,1'],
      [12, '5,1']
    ];
    expect(await trackOf('tr1_before', 'glider', IDLE)).toEqual(expected);
  });

  // The presser starts on a force floor, so its step onto the button ends before the glider's step onto the trap (4,1) -> (5,1) does: the
  // glider is still in motion at the press, whatever the order of the loop, and is not freed.
  it('keeps shut in the trapped monster whose step ends after the press (Lexy lane r94_tr1_later)', async () => {
    expect(await trackOf('tr1_later', 'glider', IDLE)).toEqual([[0, '5,1']]);
  });
});

describe('IB1: a player refused both ways on ice keeps sliding', () => {
  /** The inputs of Lexy lane r94_ib1_ice_nohook: a player without the hook walks to an ice cell and a block, pushes it, and slides into a wall. */
  const KEYS: Keys = [
    [NONE, 4],
    [W, 4],
    [NONE, 2],
    [E, 4],
    [NONE, 5],
    [E, 8],
    [NONE, 2],
    [N, 8],
    [NONE, 1],
    [E, 4],
    [W, 1],
    [NONE, 1],
    [S, 4],
    [NONE, 1],
    [E, 1],
    [S, 3]
  ];

  // He slides east onto the ice cell (10,2) at tic 49 and the wall stops him; the ice block behind him is still in motion, so the way back is
  // refused too. Lexy leaves him on that cell with the slide kept (game.js:1191-1207), turning each tic (tics 50 to 53 of the lane).
  it('keeps sliding on the ice cell where both ways are refused (Lexy lane r94_ib1_ice_nohook)', async () => {
    expect(await trackOf('ib1_ice_nohook', PLAYER_TRACK, KEYS)).toEqual([
      [0, '5,1'],
      [4, '4,1'],
      [10, '5,1'],
      [19, '6,1'],
      [23, '7,1'],
      [38, '8,1'],
      [40, '9,1'],
      [44, '9,2'],
      [49, '10,2']
    ]);
  });

  it('leaves the block to its own slide while the player waits (Lexy lane r94_ib1_ice_nohook)', async () => {
    expect(await trackOf('ib1_ice_nohook', 'ice_block', KEYS)).toEqual([
      [0, '9,2'],
      [44, '9,3'],
      [46, '10,3'],
      [48, '9,3'],
      [50, '9,2']
    ]);
  });
});

describe('IB1: a forced step does not push a block that is still in motion', () => {
  const START_X = 5;
  const BLOCK_X = 6;
  /** The tics the hand-set block stays in the middle of its step. */
  const MOVING_COOLDOWN = 3;
  const FORCE_FLOOR = 'force_e';
  const DIRT = 'dirt_block';

  function load(terrain: Record<string, string>): GameEngine {
    const engine = loadLexyRoom({
      terrain,
      entities: [{ type: DIRT, x: BLOCK_X, y: ROOM_ROW, dir: 'E' }],
      player: { x: START_X, y: ROOM_ROW, dir: 'E' }
    });
    const block = engine.getEntities().find((e) => e.type === DIRT);
    if (block === undefined) throw new Error('no block');
    // The block is in the middle of a step: Lexy gives an actor a movement cooldown for it, and attempt_step refuses an actor that has one
    // (game.js:2153-2156), so the push of a forced step, an out-of-turn step, is refused. Put in motion by hand, as in cc2HookPushPull.
    block.isSliding = true;
    block.cooldownTicks = MOVING_COOLDOWN;
    block.arrivalTicks = undefined;
    return engine;
  }

  // Epoxy's own timing of the hand-set state: no Lexy lane puts a block in motion on a plain cell in front of a forced step (several thousand
  // random rooms of ice, force floors and blocks never told the rule from its absence), so only the refusal of the push is asserted here.
  it('refuses the forced step of a force floor into a block still in motion on plain floor', () => {
    const engine = load({ [`${START_X},${ROOM_ROW}`]: FORCE_FLOOR });
    engine.tick();
    expect(engine.getPlayer().x).toBe(START_X);
    expect(engine.getEntities().find((e) => e.type === DIRT)?.x).toBe(BLOCK_X);
  });

  it('queues the push instead when the block moves on an ice cell, and makes it once the block has stopped', () => {
    const engine = load({ [`${START_X},${ROOM_ROW}`]: FORCE_FLOOR, [`${BLOCK_X},${ROOM_ROW}`]: 'ice' });
    engine.tick();
    expect(engine.getPlayer().x).toBe(START_X);
    for (let tic = 0; tic < 12; tic++) engine.tick();
    expect(engine.getPlayer().x).toBeGreaterThan(START_X);
  });
});

describe('JD: a monster that steps onto a pad jumps in the pre-pass of the next tic', () => {
  const KEYS: Keys = [[NONE, 10]];

  // Lexy lane r94_jd_walker: the walker stands on the pad (3,5) through call 4 and is on its exit cell (10,5) at call 5, then walks on.
  it('stays on the pad through call 4 with its jump due, and has jumped at call 5 (Lexy lane r94_jd_walker)', async () => {
    const engine = await load('jd_walker');
    const walker = () => engine.getEntities().find((e) => e.type === 'walker');
    const seen = play(engine, bytesOf(KEYS).slice(0, 5), () => ({ cell: cellOf(engine, 'walker'), due: walker()?.cc2JumpDue !== undefined }));
    expect(seen.slice(0, 4).map((s) => s.cell)).toEqual(['3,5', '3,5', '3,5', '3,5']);
    expect(seen[3]?.due).toBe(true);
    expect(seen[4]).toEqual({ cell: '10,5', due: false });
  });

  it('follows the Lexy track of the lane to the end', async () => {
    expect(await trackOf('jd_walker', 'walker', KEYS)).toEqual([
      [0, '3,5'],
      [4, '10,5'],
      [8, '11,5']
    ]);
  });
});

describe('SX: an exit back into the cell of the traveller is open', () => {
  // Two pads one above the other, (3,4) and (3,5), and a walker on the upper one that steps south onto the lower: it jumps to (3,4), whose exit
  // south is its own cell (3,5) it has just left. Lexy walks it back into (3,5), and again every four tics.
  it('lets a monster jump to the pad above and leave back onto its own cell (Lexy lane r94_sx_walker)', async () => {
    expect(await trackOf('sx_walker', 'walker', [[NONE, 12]])).toEqual([[0, '3,5']]);
  });
});

describe('JK: a player whose exit probe meets a monster', () => {
  // The pad (4,3) sends him to (4,6), whose exit east (5,6) holds a tank that cannot move away, walled in on its other sides.
  it('dies of the bump without a helmet (Lexy lane r94_jk_nohelm, death at call 13)', async () => {
    const engine = await load('jk_nohelm');
    const alive = play(engine, bytesOf([[E, 14], [NONE, 2]]).slice(0, 13), () => engine.getPlayer().alive);
    expect(alive.slice(0, 12).every(Boolean)).toBe(true);
    expect(alive[12]).toBe(false);
  });

  it('survives with a helmet, and the tank only blocks that exit (Lexy lane r94_jk_helm)', async () => {
    const engine = await load('jk_helm');
    const alive = play(engine, bytesOf([[E, 14], [NONE, 10]]), () => engine.getPlayer().alive);
    expect(alive.every(Boolean)).toBe(true);
    expect(cellOf(engine, 'tank')).toBe('5,6');
    expect(await trackOf('jk_helm', PLAYER_TRACK, [[E, 14], [NONE, 10]])).toEqual([
      [0, '2,3'],
      [4, '3,3'],
      [8, '4,3'],
      [12, '5,3']
    ]);
  });
});

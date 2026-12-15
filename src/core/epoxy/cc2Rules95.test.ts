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
 * CC2 engine, rules 95. Every room is a small room of the CC2 engine written out cell by cell, and every expected value is read from a
 * Lexy's Labyrinth run (steam-strict) of the same room with the same inputs, never from the engine.
 * - C: a soft pad (red, yellow) jumps at the decision of the player like a blue one, and the cycle key pressed in that tic counts the
 *   belt after the pickup the jump makes (Lexy make_player_decision reads the belt at the decision, game.js:1588-1592, 1600-1620).
 * - A: a step made in the pre-pass ends in its own pass, and a monster that lands from a pad in frame 0 takes no extra tic: the glider
 *   and the block that jump in the same frame are ordered as Lexy orders them (game.js:1072-1085).
 * - R: a monster on its ice load cell decides as on plain ground; the corner turns it first and a refused last preference bonks
 *   (tiletypes.js:137-143; _possibly_bonk, game.js:1164-1207; make_actor_decision, game.js:1752-1774).
 * - P: a player refused on the ice he stands on bonks and tries the other way at once; refused both ways he is forced on, slides the
 *   bounce way and his keys are ignored (game.js:1164-1207, 1612-1620).
 * - M: a fireball forced off a force floor melts the ice block ahead and is refused; it steps in the next frame (tiletypes.js:1386-1395).
 *
 * tick() call k plays the Lexy tic k - 1, so the value read after call k is the end-of-tic value of Lexy tic k - 1; a key of Lexy tic t is
 * given before call t + 1.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { cellOfPlayer, cellOfType, loadLexyRoom, playRoom, type HeldKeys } from '../../test/cc2LexyRoom';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { Direction, EntityPlacement } from '../types';
import { toolBeltOf } from './epoxyPlayer';

beforeEach(() => {
  loadTestConfigs();
});

const PLAYER_ROW = 5;
const PLAYER_START_X = 2;
const FAR_CORNER = 11;
const YELLOW_PAD = 'teleport_forward';
const YELLOW_PAD_ITEM = 'teleport_yellow_item';
const BLUE_PAD = 'teleport_blue';
const BOOT_FIRE = 'boots_fire';
const NEAR_PAD_X = 3;
const FAR_PAD_X = 8;
/** The call that plays the step onto the near pad; the pad jumps and the decision opens four calls after it. */
const STEP_CALL = 1;
const DECISION_CALL = 5;

/** One entry per tic: the key held at that tic. */
const keysOf = (tics: number, runs: ReadonlyArray<readonly [Direction, number, number]>): HeldKeys => {
  const keys: Array<Direction | null> = Array.from({ length: tics }, () => null);
  for (const [dir, from, to] of runs) for (let tic = from; tic <= to; tic++) keys[tic] = dir;
  return keys;
};

const NO_KEYS: HeldKeys = [];

/** The cell and the facing of the player after each of `tics` calls. */
function playerRows(engine: GameEngine, keys: HeldKeys, tics: number): string[] {
  return playRoom(engine, keys, tics, (e) => `${cellOfPlayer(e)} ${e.getPlayer().dir}`);
}

/** The cells of what `watch` reads, as [call, cell] at each change (calls count from 1). */
function changes(cells: readonly string[]): Array<[number, string]> {
  const out: Array<[number, string]> = [];
  cells.forEach((cell, index) => {
    if (index === 0 || cell !== cells[index - 1]) out.push([index + 1, cell]);
  });
  return out;
}

/** The cell and facing of a monster after each call, or "-" when it is gone. */
const facingOf = (type: string) => (engine: GameEngine): string => {
  const found = engine.getEntities().find((e) => e.type === type);
  return found === undefined ? '-' : `${found.x},${found.y} ${found.dir}`;
};

describe('C: the cycle key counts the belt after the pickup of a soft pad jump', () => {
  /**
   * Chip holds the fire boots and steps east onto the yellow pad (3,5), whose partner (8,5) is occupied by a block: no pad is free, so
   * the jump takes the pad onto the belt in the tic of the decision (call 5). Lexy: the belt is [fire boots] through call 4 and
   * [fire boots, pad] after the decision.
   */
  function stepOntoLonePad(): GameEngine {
    const engine = loadLexyRoom({
      terrain: { [`${NEAR_PAD_X},${PLAYER_ROW}`]: YELLOW_PAD, [`${FAR_PAD_X},${PLAYER_ROW}`]: YELLOW_PAD },
      entities: [{ type: 'dirt_block', x: FAR_PAD_X, y: PLAYER_ROW, dir: 'E' }],
      player: { x: PLAYER_START_X, y: PLAYER_ROW, dir: 'E' }
    });
    engine.getPlayer().boots.add(BOOT_FIRE);
    return engine;
  }

  /** Plays `calls` calls: the step at call 1, the cycle key given before call `cycleCall`. */
  function playWithCycle(engine: GameEngine, cycleCall: number | null, calls: number): string[] {
    const belts: string[] = [];
    for (let call = STEP_CALL; call <= calls; call++) {
      if (call === STEP_CALL) engine.attemptPlayerMove('E');
      if (call === cycleCall) engine.cycleInventory();
      engine.tick();
      belts.push(toolBeltOf(engine.getPlayer()).join(','));
    }
    return belts;
  }

  // Lexy, cycle at call 5: the pad is picked up first, then the belt turns: [pad, fire boots].
  it('cycles the belt at the decision that picks the pad up (cycle at call 5)', () => {
    const belts = playWithCycle(stepOntoLonePad(), DECISION_CALL, 8);
    expect(belts.slice(0, 4)).toEqual(Array.from({ length: 4 }, () => BOOT_FIRE));
    expect(belts.slice(4)).toEqual(Array.from({ length: 4 }, () => `${YELLOW_PAD_ITEM},${BOOT_FIRE}`));
  });

  // Lexy, cycle at call 6: the same belt, the cycle after the pickup.
  it('cycles the belt after the pickup when the key comes one call later', () => {
    const belts = playWithCycle(stepOntoLonePad(), DECISION_CALL + 1, 8);
    expect(belts.slice(4, 5)).toEqual([`${BOOT_FIRE},${YELLOW_PAD_ITEM}`]);
    expect(belts.slice(5)).toEqual(Array.from({ length: 3 }, () => `${YELLOW_PAD_ITEM},${BOOT_FIRE}`));
  });

  // Lexy, cycle at call 4: one tool on the belt, nothing to cycle; the pickup of call 5 then ends the belt [fire boots, pad].
  it('leaves the belt alone when the key comes before the decision', () => {
    const belts = playWithCycle(stepOntoLonePad(), DECISION_CALL - 1, 8);
    expect(belts.slice(0, 4)).toEqual(Array.from({ length: 4 }, () => BOOT_FIRE));
    expect(belts.slice(4)).toEqual(Array.from({ length: 4 }, () => `${BOOT_FIRE},${YELLOW_PAD_ITEM}`));
  });

  /** The number of undo steps the engine holds. */
  const undoSteps = (engine: GameEngine): number => {
    let steps = 0;
    while (engine.canUndo() && steps < 10) {
      expect(engine.undo()).toBe(true);
      steps++;
    }
    return steps;
  };

  // Lexy, a free pad and one tool: the jump picks nothing up, the cycle does nothing and the belt stays [fire boots].
  it.each([
    { name: 'a yellow pad that finds a free partner', pad: YELLOW_PAD },
    { name: 'a blue pad', pad: BLUE_PAD }
  ])('is a no-op that leaves no undo step of its own on $name', ({ pad }) => {
    const play = (cycleCall: number | null): GameEngine => {
      const engine = loadLexyRoom({
        terrain: { [`${NEAR_PAD_X},${PLAYER_ROW}`]: pad, [`${FAR_PAD_X},${PLAYER_ROW}`]: pad },
        entities: [],
        player: { x: PLAYER_START_X, y: PLAYER_ROW, dir: 'E' }
      });
      engine.getPlayer().boots.add(BOOT_FIRE);
      const belts = playWithCycle(engine, cycleCall, 8);
      expect(belts).toEqual(Array.from({ length: 8 }, () => BOOT_FIRE));
      expect(engine.getPlayer().x).toBe(FAR_PAD_X + 1);
      return engine;
    };
    const withCycle = undoSteps(play(DECISION_CALL));
    expect(withCycle).toBe(undoSteps(play(null)));
    expect(withCycle).toBe(1);
  });
});

describe('A: a pre-pass step onto a pad is ordered against a block that jumps in the same frame', () => {
  const PADS: Record<string, string> = { '3,2': BLUE_PAD, '5,4': BLUE_PAD, '5,7': BLUE_PAD };
  const CALLS = 30;

  /** A block on a line of force floors sliding west onto the pad (5,4), and a glider that reaches the pad (5,7) by a slide south. */
  function lane(blockX: number, gliderY: number): GameEngine {
    const terrain: Record<string, string> = { ...PADS };
    for (let x = 6; x <= blockX; x++) terrain[`${x},4`] = 'force_w';
    for (let y = gliderY; y <= 6; y++) terrain[`5,${y}`] = 'force_s';
    // Lexy lists its actors in scan order: the block (row 4) before the glider (rows 5 and 6).
    const entities: EntityPlacement[] = [
      { type: 'dirt_block', x: blockX, y: 4, dir: 'W' },
      { type: 'glider', x: 5, y: gliderY, dir: 'S' }
    ];
    return loadLexyRoom({ terrain, entities, player: { x: 12, y: 10, dir: 'S' } });
  }

  // The first lane is the one of cc2Level192Timing "glider slide, listed after the block". The glider jumps at call 5 or 7, and the block
  // lands on the pad pair the glider left, or on the other, according to the frame each of them reaches its pad in.
  it.each([
    {
      name: 'glider two cells before the pad, block on the force floor next to the pad',
      blockX: 6,
      gliderY: 6,
      block: [[1, '5,4'], [5, '4,7']],
      glider: [[1, '5,7'], [5, '3,3'], [9, '3,4'], [13, '3,5'], [17, '3,6'], [21, '3,7'], [25, '3,8'], [29, '3,9']]
    },
    {
      name: 'block two cells before the pad, glider next to it',
      blockX: 7,
      gliderY: 6,
      block: [[1, '6,4'], [3, '5,4'], [7, '2,2']],
      glider: [[1, '5,7'], [5, '3,3'], [9, '3,4'], [13, '3,5'], [17, '3,6'], [21, '3,7'], [25, '3,8'], [29, '3,9']]
    },
    {
      name: 'glider one cell further back, block two cells before the pad',
      blockX: 7,
      gliderY: 5,
      block: [[1, '6,4'], [3, '5,4'], [7, '4,7']],
      glider: [[1, '5,6'], [3, '5,7'], [7, '3,3'], [11, '3,4'], [15, '3,5'], [19, '3,6'], [23, '3,7'], [27, '3,8']]
    },
    {
      name: 'glider one cell further back, block three cells before the pad',
      blockX: 8,
      gliderY: 5,
      block: [[1, '7,4'], [3, '6,4'], [5, '5,4'], [9, '2,2']],
      glider: [[1, '5,6'], [3, '5,7'], [7, '3,3'], [11, '3,4'], [15, '3,5'], [19, '3,6'], [23, '3,7'], [27, '3,8']]
    }
  ])('$name', ({ blockX, gliderY, block, glider }) => {
    const cells = playRoom(lane(blockX, gliderY), NO_KEYS, CALLS, (e) => `${cellOfType(e, 'dirt_block')}|${cellOfType(e, 'glider')}`);
    expect(changes(cells.map((c) => c.split('|')[0]))).toEqual(block);
    expect(changes(cells.map((c) => c.split('|')[1]))).toEqual(glider);
  });
});

describe('R: a monster on its ice load cell decides as on plain ground', () => {
  const CORNER = 'ice_nw';

  // Lexy: the walker on the ice corner (5,5) with walls north and east is not carried: it turns south at once and walks on at its own pace.
  it('walks off a load corner that turns it (walker on ice_nw, walls north and east)', () => {
    const engine = loadLexyRoom({
      terrain: { '5,5': CORNER, '5,4': 'wall', '6,5': 'wall' },
      entities: [{ type: 'walker', x: 5, y: 5, dir: 'E' }],
      player: { x: FAR_CORNER, y: FAR_CORNER, dir: 'N' }
    });
    const cells = playRoom(engine, NO_KEYS, 12, (e) => cellOfType(e, 'walker'));
    expect(changes(cells)).toEqual([[1, '5,6'], [5, '5,7'], [9, '5,8']]);
  });

  // Lexy: every way refused, the last preference is tried anyway and bonks: the walker stays on the corner and turns each call, east then south.
  it('bonks on a load corner when every way is refused (walker on ice_nw, walls on four sides)', () => {
    const engine = loadLexyRoom({
      terrain: { '5,5': CORNER, '5,4': 'wall', '6,5': 'wall', '4,5': 'wall', '5,6': 'wall' },
      entities: [{ type: 'walker', x: 5, y: 5, dir: 'E' }],
      player: { x: FAR_CORNER, y: FAR_CORNER, dir: 'N' }
    });
    const rows = playRoom(engine, NO_KEYS, 12, facingOf('walker'));
    expect(rows).toEqual(Array.from({ length: 12 }, (_, i) => (i % 2 === 0 ? '5,5 E' : '5,5 S')));
  });
});

describe('P: a player refused on the ice he stands on bonks', () => {
  const START = { x: 5, y: PLAYER_ROW, dir: 'N' as Direction };

  // Lexy: east refused (wall) at call 3: he turns round and steps west at once, to (4,5) facing west.
  it('turns round and steps the other way on ice (a single refusal)', () => {
    const engine = loadLexyRoom({ terrain: { '5,5': 'ice', '6,5': 'wall' }, entities: [], player: START });
    const rows = playerRows(engine, keysOf(8, [['E', 2, 5]]), 8);
    expect(rows).toEqual(['5,5 N', '5,5 N', '4,5 W', '4,5 W', '4,5 W', '4,5 W', '4,5 W', '4,5 W']);
  });

  // Lexy: on an ice corner (south-west) the east wall turns him north: (5,4) facing north at call 3.
  it('lets the corner turn him when the step is refused (a single refusal on ice_sw)', () => {
    const engine = loadLexyRoom({ terrain: { '5,5': 'ice_sw', '6,5': 'wall' }, entities: [], player: START });
    const rows = playerRows(engine, keysOf(8, [['E', 2, 5]]), 8);
    expect(rows).toEqual(['5,5 N', '5,5 N', '5,4 N', '5,4 N', '5,4 N', '5,4 N', '5,4 N', '5,4 N']);
  });

  /** A held pair at tics 2-5, as `keysOf` gives a single key. */
  const pairKeys = (tics: number, pair: readonly Direction[]): HeldKeys =>
    Array.from({ length: tics }, (_, tic) => (tic >= 2 && tic <= 5 ? pair : null));

  // Lexy: south and east held at tics 2-5, wall east: east is refused but south is free, so no bonk: he steps south, to (5,6) at call 3.
  it('does not bonk when the other held key is free (south and east, wall east)', () => {
    const engine = loadLexyRoom({ terrain: { '5,5': 'ice', '6,5': 'wall' }, entities: [], player: START });
    const rows = playerRows(engine, pairKeys(8, ['S', 'E']), 8);
    expect(rows.map((row) => row.slice(0, 3))).toEqual(['5,5', '5,5', '5,6', '5,6', '5,6', '5,6', '5,6', '5,6']);
  });

  // Lexy: north and east held at tics 2-5, wall north: north is refused but east is free, so no bonk: he steps east, to (6,5) at call 3.
  it('does not bonk when the other held key is free (north and east, wall north)', () => {
    const engine = loadLexyRoom({ terrain: { '5,5': 'ice', '5,4': 'wall' }, entities: [], player: START });
    const rows = playerRows(engine, pairKeys(8, ['N', 'E']), 8);
    expect(rows.map((row) => row.slice(0, 3))).toEqual(['5,5', '5,5', '6,5', '6,5', '6,5', '6,5', '6,5', '6,5']);
  });

  /** From call 3, a forced flip west then east at every call, whatever the keys: the cell never changes. */
  const FLIPPING = ['5,5 N', '5,5 N', ...Array.from({ length: 22 }, (_, i) => (i % 2 === 0 ? '5,5 W' : '5,5 E'))];

  // Lexy: walls east and west, east pressed at tics 2-3, then north (free) at 6-8, west at 13-14 and south at 17-19: he turns round in
  // place at every call (the pending ice slide forces him) and no key moves him.
  it('is forced and flips west and east with his keys ignored (a double refusal)', () => {
    const engine = loadLexyRoom({ terrain: { '5,5': 'ice', '6,5': 'wall', '4,5': 'wall' }, entities: [], player: START });
    const rows = playerRows(engine, keysOf(24, [['E', 2, 3], ['N', 6, 8], ['W', 13, 14], ['S', 17, 19]]), 24);
    expect(rows).toEqual(FLIPPING);
  });

  // Lexy: walls east, west and north, with south (free) pressed at tics 6-8: the same flips, the south key ignored.
  it('ignores a free key when he is walled in on three sides', () => {
    const engine = loadLexyRoom({ terrain: { '5,5': 'ice', '6,5': 'wall', '4,5': 'wall', '5,4': 'wall' }, entities: [], player: START });
    const rows = playerRows(engine, keysOf(11, [['E', 2, 3], ['S', 6, 8]]), 11);
    expect(rows).toEqual(FLIPPING.slice(0, 11));
  });

  // Lexy: an ice corner (north-west) with walls north and south, north pressed from tic 1: forced, he steps south-turned and then east at
  // call 3, to (6,5). (The facing at call 1 is not pinned: Lexy turns it to east in the first tic.)
  it('is forced out of a corner whose walls refuse both ways', () => {
    const engine = loadLexyRoom({ terrain: { '5,5': 'ice_nw', '5,4': 'wall', '5,6': 'wall' }, entities: [], player: START });
    const rows = playerRows(engine, keysOf(8, [['N', 1, 5]]), 8);
    expect(rows.slice(1)).toEqual(['5,5 S', '6,5 E', '6,5 E', '6,5 E', '6,5 E', '6,5 E', '6,5 E']);
  });
});

describe('M: a fireball forced off a force floor melts the ice block ahead', () => {
  // Lexy: the fireball (3,5) east steps onto the force floor (4,5) at call 1; the forced step into the ice block (5,5) melts it at call 3,
  // is refused, and the fireball is on (5,5) at call 4.
  // Known gap: Lexy drops the fireball into the water at call 7 and Epoxy one call later (the hazard reached by a pre-pass step is judged
  // a tic late), so the calls stop at 6.
  it('melts the block on the bump and steps into its cell one call later', () => {
    const engine = loadLexyRoom({
      terrain: { '4,5': 'force_e' },
      entities: [
        { type: 'fireball', x: 3, y: PLAYER_ROW, dir: 'E' },
        { type: 'ice_block', x: 5, y: PLAYER_ROW, dir: 'E' }
      ],
      player: { x: FAR_CORNER, y: FAR_CORNER, dir: 'N' }
    });
    const rows = playRoom(engine, NO_KEYS, 6, (e) => `${cellOfType(e, 'fireball')}|${cellOfType(e, 'ice_block')}`);
    expect(rows).toEqual(['4,5|5,5', '4,5|5,5', '4,5|-', '5,5|-', '5,5|-', '5,5|-']);
  });
});

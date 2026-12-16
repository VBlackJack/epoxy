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
 * CC2 rules 96: a level with several players runs in actor order like a one-player one (Lexy keeps every player in the actor list,
 * game.js 531-541, and walks it from its end, 977-1025), and a parked player on a trap a press opened is ejected, one on a trap opened by
 * a wire only stays (add_press ejects any actor in the trap, tiletypes.js 1764-1779). The values are the end-of-tic values of the Lexy
 * run of each lane (steam-strict), not the engine's: tick() call k plays the Lexy tic k - 1.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadCc2Lane } from '../../test/cc2LaneFixture';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { Direction } from '../types';
import { isCellClosedTrap, isTrapOpenedByWireOnly, type EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const PREFIX = 'r96_';
const SEED = 0;
/** The turning floors start their shared turn at north: the replay header of the lane. */
const FORCE_START: Direction = 'N';
const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

type Cell = [number, number];

async function load(lane: string): Promise<GameEngine> {
  const engine = new GameEngine();
  engine.loadLevel(await loadCc2Lane(lane, PREFIX), SEED);
  engine.setReplayForceStart(FORCE_START);
  return engine;
}

const cellOf = (engine: GameEngine, type: string): Cell => {
  const found = engine.getEntities().find((e) => e.type === type);
  return found === undefined ? [-1, -1] : [found.x, found.y];
};

describe('A0: a level with two players runs in actor order', () => {
  /** The east key is held from Lexy tic 2 (replay inputs 0, 0, 8, 8, ...). */
  const EAST_FROM_TIC = 2;
  /** After call k: the paramecium on the random force floors, Melinda, the ice block she pushes (Lexy lane a0_two_players, tics 1 to 10). */
  const LEXY: ReadonlyArray<{ paramecium: Cell; player: Cell; block: Cell }> = [
    { paramecium: [8, 3], player: [1, 5], block: [2, 5] },
    { paramecium: [8, 3], player: [1, 5], block: [2, 5] },
    { paramecium: [8, 2], player: [2, 5], block: [3, 5] },
    { paramecium: [8, 2], player: [2, 5], block: [3, 5] },
    { paramecium: [8, 3], player: [2, 5], block: [4, 5] },
    { paramecium: [8, 3], player: [2, 5], block: [4, 5] },
    { paramecium: [7, 3], player: [3, 5], block: [4, 5] },
    { paramecium: [7, 3], player: [3, 5], block: [4, 5] },
    { paramecium: [8, 3], player: [3, 6], block: [4, 5] },
    { paramecium: [8, 3], player: [3, 6], block: [4, 5] }
  ];

  it('plays in actor order with the second player parked', async () => {
    const engine = await load('a0_two_players');
    expect(world(engine).parked).toHaveLength(1);
    expect(world(engine).cc2ActorOrder).toBe(true);
  });

  // The parked player stands on the random force floors of the lane: his draw sits at his own place in the list, ahead of the
  // paramecium's, so the paramecium turns as Lexy has it. Without actor order (the engine before rules 96) the paramecium and the
  // player part from the Lexy values at the fourth tic.
  it('draws the random force floor of the parked player at his list slot (Lexy lane a0_two_players)', async () => {
    const engine = await load('a0_two_players');
    const seen: typeof LEXY[number][] = [];
    for (let call = 1; call <= LEXY.length; call++) {
      if (call - 1 >= EAST_FROM_TIC) engine.attemptPlayerMoveHeld(['E']);
      engine.tick();
      seen.push({ paramecium: cellOf(engine, 'paramecium'), player: [engine.getPlayer().x, engine.getPlayer().y], block: cellOf(engine, 'ice_block') });
    }
    expect(seen).toEqual(LEXY);
  });
});

describe('A2: a parked player on a trap', () => {
  /** The east key is held from Lexy tic 0 to 5: Melinda walks from (1,1) onto the button at (3,1); Chip stands parked on the trap at (5,3). */
  const EAST_TICS = 6;
  const BUTTON_X = 3;
  const TRAP: Cell = [5, 3];
  const OUT: Cell = [6, 3];
  /** The tic count after which Lexy has the press (or the wire) done: Chip is out of the trap at call 9 on the press lane. */
  const PRESS_OUT_CALL = 9;
  const RUN_CALLS = 14;

  async function play(lane: string): Promise<Cell[]> {
    const engine = await load(lane);
    const seen: Cell[] = [];
    for (let call = 1; call <= RUN_CALLS; call++) {
      if (call - 1 < EAST_TICS) engine.attemptPlayerMoveHeld(['E']);
      engine.tick();
      const parked = engine.getParkedPlayers() ?? [];
      seen.push(parked.length === 1 ? [parked[0].x, parked[0].y] : [-1, -1]);
    }
    expect(engine.getPlayer().x).toBe(BUTTON_X);
    return seen;
  }

  // Lexy lane a2_press (brown button wired to the trap by reading order): add_press ejects the actor in the trap, any actor, so the
  // parked Chip steps out the way he faces (tiletypes.js 1764-1779): (5,3) up to call 8, (6,3) from call 9.
  it('is ejected when a press opened the trap (Lexy lane a2_press)', async () => {
    const seen = await play('a2_press');
    expect(seen.slice(0, PRESS_OUT_CALL - 1)).toEqual(Array.from({ length: PRESS_OUT_CALL - 1 }, () => TRAP));
    expect(seen.slice(PRESS_OUT_CALL - 1)).toEqual(Array.from({ length: RUN_CALLS - PRESS_OUT_CALL + 1 }, () => OUT));
  });

  // Lexy lane a2_wire (a pink button wired to the trap by a chain of wires): the trap has 1 press and is powered from call 9, and
  // nothing ejects: Chip stays on (5,3) through call 14.
  it('stays when only a wire opened the trap (Lexy lane a2_wire)', async () => {
    const engine = await load('a2_wire');
    expect(isCellClosedTrap(world(engine), TRAP[0], TRAP[1])).toBe(true);
    const seen: Cell[] = [];
    for (let call = 1; call <= RUN_CALLS; call++) {
      if (call - 1 < EAST_TICS) engine.attemptPlayerMoveHeld(['E']);
      engine.tick();
      if (call === PRESS_OUT_CALL) {
        expect(isCellClosedTrap(world(engine), TRAP[0], TRAP[1])).toBe(false);
        expect(isTrapOpenedByWireOnly(world(engine), TRAP[0], TRAP[1])).toBe(true);
      }
      const parked = engine.getParkedPlayers() ?? [];
      seen.push([parked[0].x, parked[0].y]);
    }
    expect(seen).toEqual(Array.from({ length: RUN_CALLS }, () => TRAP));
  });
});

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
 * CC2 engine, version 93, the hook of the player (Lexy check_movement, game.js:2113, 2127-2146):
 * - HK: a forced step that pushes a block also pulls the block behind him, and a push that fails pulls nothing.
 * - HB: the hold-back by an actor behind him that is still in motion applies to a forced step too (ice, force floor, pad exit).
 * Rooms are the 13x13 room of Lexy lanes; the pull and the hold were read from a run in Lexy (steam-strict) of the same room, tic by tic.
 * The block behind is put in motion by hand where the cooldown of Epoxy differs from the cooldown of Lexy, as in cc2Rules74.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadLexyRoom } from '../../test/cc2LexyRoom';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import type { GameEngine } from '../GameEngine';
import type { EntityPlacement, RuntimeEntity } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const ROW = 5;
const START_X = 5;
const HOOK_BOOTS = 'boots_pull';
const DIRT = 'dirt_block';
const SETTLE_TICKS = 40;
/** Lexy: the block pulled behind him is still moving for these tics of the hand-set state. */
const MOVING_COOLDOWN = 2;

const block = (x: number): EntityPlacement => ({ type: DIRT, x, y: ROW, dir: 'E' });
const rowOf = (id: string, from: number, to: number): Record<string, string> =>
  Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [`${from + i},${ROW}`, id]));

function load(terrain: Record<string, string>, blocks: number[]): GameEngine {
  const engine = loadLexyRoom({ terrain, entities: blocks.map(block), player: { x: START_X, y: ROW, dir: 'E' } });
  engine.getPlayer().boots.add(HOOK_BOOTS);
  return engine;
}

const blockXs = (engine: GameEngine): number[] => engine.getEntities().map((e) => e.x).sort((a, b) => a - b);
const settle = (engine: GameEngine): void => {
  for (let i = 0; i < SETTLE_TICKS; i++) engine.tick();
};

/** One key press east at tic 0, then `tics` tics. Returns the player x after each tic. */
function stepEast(engine: GameEngine, tics: number, beforeTick: (tic: number) => void = () => undefined): number[] {
  engine.attemptPlayerMoveHeld(['E']);
  const seen: number[] = [];
  for (let tic = 0; tic < tics; tic++) {
    beforeTick(tic);
    engine.tick();
    seen.push(engine.getPlayer().x);
  }
  return seen;
}

/** The block west of him is in the middle of a step (cooldown above 0): the hook holds him back. */
function setMoving(blockBehind: RuntimeEntity): void {
  blockBehind.isSliding = true;
  blockBehind.cooldownTicks = MOVING_COOLDOWN;
  blockBehind.arrivalTicks = undefined;
}

describe('HK: a forced step that pushes a block pulls the block behind him', () => {
  // A step he takes by his own key already pulls at his decision (pullAtDecision); the rule is for the steps made by the world, which
  // push in the step itself. Lexy lane w93 hk_force: he starts on a force floor that carries him east into block A (6); A goes to 7 and
  // block C (4) takes his old cell (5) in the first tic.
  const FORCE_START = { [`${START_X},${ROW}`]: 'force_e' };

  it('pushes A east and moves C into his old cell', () => {
    const engine = load(FORCE_START, [6, 4]);
    for (let tic = 0; tic < 2; tic++) engine.tick();
    expect(engine.getPlayer().x).toBe(START_X + 1);
    expect(blockXs(engine)).toEqual([START_X, START_X + 2]);
  });

  // Lexy lane w93 hk_force_fail: A against a wall does not move, he stays, C stays where it was.
  it('pulls nothing when the push fails', () => {
    const engine = load({ ...FORCE_START, [`7,${ROW}`]: 'wall' }, [6, 4]);
    for (let tic = 0; tic < 2; tic++) engine.tick();
    settle(engine);
    expect(engine.getPlayer().x).toBe(START_X);
    expect(blockXs(engine)).toEqual([4, 6]);
  });
});

describe('HB: the hook holds him back on a forced step', () => {
  // He steps east onto the first cell of the row (his own step pulls C into his old cell), then the forced step east meets C still moving.
  const SLID_TO = START_X + 1;

  // Lexy lane w93 ice: he stays on the ice cell while the block behind moves, then slides on. Epoxy turns him back west into the block
  // (see the skipped test below for what Lexy does with the reverse step).
  it('refuses the slide step on ice and turns him back west', () => {
    const engine = load(rowOf('ice', 6, 10), [4]);
    const seen = stepEast(engine, 3, (tic) => {
      if (tic === 1 || tic === 2) setMoving(engine.getEntities()[0]);
    });
    expect(seen.slice(0, 2)).toEqual([SLID_TO, SLID_TO]);
    expect(seen[2]).toBeLessThan(SLID_TO + 1);
    const player = engine.getPlayer();
    expect({ sliding: player.isSliding, slideDir: player.slideDir }).toEqual({ sliding: false, slideDir: null });
  });

  // Lexy lane w93 force: he stays on the force cell for the two tics, then the carry resumes (the hold ends with the cooldown).
  it('refuses the forced step on a force floor, keeps the override and retries next tic', () => {
    const engine = load(rowOf('force_e', 6, 10), [4]);
    const seen = stepEast(engine, 6, (tic) => {
      if (tic === 1 || tic === 2) setMoving(engine.getEntities()[0]);
    });
    expect(seen.slice(0, 4)).toEqual([SLID_TO, SLID_TO, SLID_TO, SLID_TO]);
    expect(seen[5]).toBe(SLID_TO + 1);
    // The refused attempt grants him the choice of direction (the override of a force floor).
    const held = load(rowOf('force_e', 6, 10), [4]);
    stepEast(held, 3, (tic) => {
      if (tic === 1 || tic === 2) setMoving(held.getEntities()[0]);
    });
    expect(held.getPlayer().forcePermission).toBe(true);
  });

  // Lexy lane w93 pad: the exit step of the pad is a forced step like the others.
  it('holds him on the pad while the block behind is moving', () => {
    const engine = load({ [`6,${ROW}`]: 'teleport_blue' }, [4]);
    const seen = stepEast(engine, 5, (tic) => {
      if (tic === 3 || tic === 4) setMoving(engine.getEntities()[0]);
    });
    expect(seen).toEqual([SLID_TO, SLID_TO, SLID_TO, SLID_TO, SLID_TO]);
  });

  // Lexy lane w93 ice (hand-set cooldown): the slide step is refused and so is the reverse step, which would push a block that is
  // moving, so he stays and keeps the ice slide; he goes on east once the block has stopped.
  it.skip('keeps the ice slide when both ways are refused (Epoxy lets him push the moving block west and ends the slide)', () => {
    const engine = load(rowOf('ice', 6, 10), [4]);
    const seen = stepEast(engine, 5, (tic) => {
      if (tic === 1 || tic === 2) setMoving(engine.getEntities()[0]);
    });
    expect(seen.slice(0, 4)).toEqual([SLID_TO, SLID_TO, SLID_TO, SLID_TO]);
    expect(engine.getPlayer().isSliding).toBe(true);
    expect(seen[4]).toBe(SLID_TO + 1);
  });
});

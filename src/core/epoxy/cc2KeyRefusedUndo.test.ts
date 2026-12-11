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
 * CC2 engine: a refused key makes the player step on the floor again, so he takes the way a flipped force floor has now (see
 * EpoxyWorld.cc2KeyRefused, Lexy lane l160_d_key_player). On a level without actor order (a second player is parked) the key acts at
 * once, so a step taken between the key and the tick (the boots cycle key) may be undone or restored in between: the refused key must
 * survive it, as it does when nothing is undone.
 *
 * The scene is the lane l160_d_key_player with a parked player added, which turns the actor order off. Every expected value is the
 * value of the same inputs played without the undo or the restore.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadCc2Lane } from '../../test/cc2LaneFixture';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel } from '../types';
import { cc2HiddenStateKey, type EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const LANE = 'd_key_player';
const LANE_PREFIX = 'l160_';
const SEED = 0;
/** The tics played; the key held from tic 1 is refused every tic. */
const TICS = 26;
const FIRST_KEY_TIC = 1;
/** The tic whose floor flip is read: the refused key makes the player step on the floor again and take its new way. */
const FLIP_TIC = 20;
/** A cell clear of the lane, where the parked player waits. */
const PARKED_X = 1;
const PARKED_Y = 4;
const BOOT_WATER = 'boots_water';
const BOOT_FIRE = 'boots_fire';

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

/** What happens between the refused key and the tick of FLIP_TIC. */
type Between = 'nothing' | 'restore' | 'cycle-then-undo';

async function levelWithParkedPlayer(): Promise<CompiledLevel> {
  const lane = await loadCc2Lane(LANE, LANE_PREFIX);
  return { ...lane, extraPlayers: [{ x: PARKED_X, y: PARKED_Y, dir: 'E', character: 'melinda' }] };
}

/** The columns of the player after each tic, from `from`; the north key is held from tic 1. */
function play(level: CompiledLevel, between: Between, from: number): { columns: number[]; keyAtTick: boolean } {
  const engine = new GameEngine();
  engine.loadLevel(level, SEED);
  engine.getPlayer().boots.add(BOOT_WATER);
  engine.getPlayer().boots.add(BOOT_FIRE);
  const columns: number[] = [];
  let keyAtTick = false;
  for (let tic = 0; tic < TICS; tic++) {
    if (tic >= FIRST_KEY_TIC) {
      engine.attemptPlayerMoveHeld(['N']);
      if (tic === FLIP_TIC) {
        if (between === 'restore') engine.restoreState(engine.captureState());
        if (between === 'cycle-then-undo') {
          engine.cycleInventory();
          engine.undo();
        }
        keyAtTick = world(engine).cc2KeyRefused === true;
      }
    }
    engine.tick();
    columns.push(engine.getPlayer().x);
  }
  return { columns: columns.slice(from), keyAtTick };
}

describe('a refused key across an undo or a restore (no actor order)', () => {
  it('the scene has no actor order and the key is refused at the flip tic', async () => {
    const level = await levelWithParkedPlayer();
    const engine = new GameEngine();
    engine.loadLevel(level, SEED);
    expect(world(engine).cc2ActorOrder).toBeUndefined();
    expect(play(level, 'nothing', FLIP_TIC).keyAtTick).toBe(true);
  });

  it.each<Between>(['restore', 'cycle-then-undo'])('%s between the refused key and the tick gives the way played without it', async (between) => {
    const level = await levelWithParkedPlayer();
    const straight = play(level, 'nothing', FLIP_TIC - 1).columns;
    const played = play(level, between, FLIP_TIC - 1);
    expect(played.keyAtTick).toBe(true);
    expect(played.columns).toEqual(straight);
  });

  it('the hidden state key tells a world with a refused key from one without', async () => {
    const level = await levelWithParkedPlayer();
    const engine = new GameEngine();
    engine.loadLevel(level, SEED);
    const without = cc2HiddenStateKey(world(engine));
    world(engine).cc2KeyRefused = true;
    expect(cc2HiddenStateKey(world(engine))).not.toBe(without);
  });
});

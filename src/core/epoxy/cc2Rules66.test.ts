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
 * CC2 rules 66: on the CC2 engine a block (ice or frame, not the fireproof dirt block) that arrives on a lit flame jet dies as an
 * explosion actor (Lexy tiletypes.js flame_jet_on on_stand, kill_actor 'explosion'), which bars the real player for
 * CC2_SPLASH_BLOCK_PASSES passes as the blast of a block destroyed by a bomb does. Epoxy rules and the CC3D pace leave nothing.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { CONVERTED_ID_SUFFIX } from '../cc3d/cc3dConstants';
import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import { CC2_SPLASH_BLOCK_PASSES, splashBarsPlayer } from './epoxyBlocks';
import type { EpoxyWorld } from './epoxyWorld';

const BLOCK_X = 3;
const TARGET_X = 4;
const MAX_WAIT_TICKS = 40;
const WATCH_TICKS = 40;
/** More ticks than the arrival of a pushed block takes to land on the jet. */
const ARRIVAL_TICKS = 12;
const LIT_JET = 'flame_jet_cc2_on';
const DIRT_BLOCK = 'dirt_block';
const FRAME_BLOCK = 'arrow_block_cross';
const ICE_BLOCK = 'ice_block';
/** Ticks the explosion bars the player after the pass the block died in (that pass is one of the splash passes), as rules 65 pins. */
const HELD_TICKS = CC2_SPLASH_BLOCK_PASSES - 1;

beforeEach(() => {
  loadTestConfigs();
});

type Flavor = RoomMode | 'cc3d';

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;
const barred = (engine: GameEngine): boolean => splashBarsPlayer(world(engine), TARGET_X, ROOM_ROW);
const blockOf = (engine: GameEngine, blockType: string) => engine.getEntities().find((e) => e.type === blockType);

/** Pushes a block of the given type east onto a lit jet; the engine is returned once the block is spent, or after the ticks its arrival takes. */
function pushOntoLitJet(flavor: Flavor, blockType: string): GameEngine {
  const mode: RoomMode = flavor === 'cc3d' ? 'native' : flavor;
  const base = room({
    mode,
    terrain: { [`${TARGET_X},${ROOM_ROW}`]: LIT_JET },
    entities: [{ type: blockType, x: BLOCK_X, y: ROOM_ROW, dir: 'E' }]
  });
  const engine = new GameEngine();
  engine.loadLevel(flavor === 'cc3d' ? { ...base, id: `lane${CONVERTED_ID_SUFFIX}` } : base);
  for (let waited = 0; engine.getPlayer().moveCooldown !== 0; waited++) {
    if (waited > MAX_WAIT_TICKS) throw new Error('the player never became able to move');
    engine.tick();
  }
  engine.attemptPlayerMove('E');
  for (let t = 0; t < ARRIVAL_TICKS && blockOf(engine, blockType) !== undefined; t++) engine.tick();
  return engine;
}

/** The number of ticks the explosion keeps barring the player. */
function heldTicks(engine: GameEngine): number {
  let held = 0;
  while (barred(engine) && held < WATCH_TICKS) {
    engine.tick();
    held++;
  }
  return held;
}

describe('CC2 engine: a block burned by a lit flame jet leaves an explosion', () => {
  it.each([ICE_BLOCK, FRAME_BLOCK])('a %s dies and bars the player for exactly the splash passes', (blockType) => {
    const engine = pushOntoLitJet('cc2', blockType);
    expect(blockOf(engine, blockType)).toBeUndefined();
    expect(barred(engine)).toBe(true);
    expect(world(engine).blockExplosions.has(ROOM_ROW * world(engine).level.terrain[0].length + TARGET_X)).toBe(true);
    expect(heldTicks(engine)).toBe(HELD_TICKS);
  });

  it('a dirt block (fireproof) is not killed and leaves no explosion', () => {
    const engine = pushOntoLitJet('cc2', DIRT_BLOCK);
    expect(blockOf(engine, DIRT_BLOCK)).toMatchObject({ x: TARGET_X, y: ROOM_ROW });
    expect(world(engine).blockSplashes.size).toBe(0);
    expect(world(engine).blockExplosions.size).toBe(0);
    expect(barred(engine)).toBe(false);
  });
});

describe('Epoxy rules and the CC3D pace leave no explosion', () => {
  it.each([['native'], ['cc3d']] as Array<[Flavor]>)('%s: a block on a lit jet leaves nothing', (flavor) => {
    for (const blockType of [ICE_BLOCK, FRAME_BLOCK]) {
      const engine = pushOntoLitJet(flavor, blockType);
      expect(world(engine).blockSplashes.size).toBe(0);
      expect(world(engine).blockExplosions.size).toBe(0);
      expect(barred(engine)).toBe(false);
    }
  });
});

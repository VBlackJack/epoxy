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
 * CC2 rules 46: a frame (arrow) block is not fireproof on the CC2 engine, it is destroyed by real fire it arrives on and by a flame
 * jet that lights under it (Lexy fire.on_arrive kills every actor but the ghost and the ice block, tiletypes.js 954-973; the dirt
 * block is fireproof, 1359, the frame block is not, 1399). The dirt block survives and the ice block still melts the fire into water.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room } from '../../test/cc2Room';
import type { RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import type { EpoxyWorld } from './epoxyWorld';
import { toggleHeldButton } from './epoxySignals';

const SEED = 146;
const FRAME_BLOCK = 'arrow_block_cross';
const DIRT_BLOCK = 'dirt_block';
const ICE_BLOCK = 'ice_block';
const FIRE = 'fire';
const WATER = 'water';
const ORANGE = 'button_orange_cc2';
const JET_OFF = 'flame_jet_cc2_off';
const JET_ON = 'flame_jet_cc2_on';
const START_X = 5;
const BLOCK_X = START_X + 1;
const TARGET_X = BLOCK_X + 1;
const BUTTON = { x: 5, y: 8 };
const PLAY_TICKS = 40;

beforeEach(() => {
  loadTestConfigs();
});

/** The player pushes `block` east onto fire; returns where the block ends (-1 when gone) and what the fire cell turned into. */
function pushOntoFire(block: string, mode: RoomMode): { x: number; tile: string } {
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode,
      startX: START_X,
      terrain: { [`${TARGET_X},${ROOM_ROW}`]: FIRE },
      entities: [{ type: block, x: BLOCK_X, y: ROOM_ROW, dir: 'N' }]
    }),
    SEED
  );
  engine.attemptPlayerMove('E');
  for (let t = 0; t < PLAY_TICKS; t++) engine.tick();
  return { x: engine.getEntities().find((e) => e.type === block)?.x ?? -1, tile: engine.getTerrain()[ROOM_ROW][TARGET_X] };
}

describe('CC2 rules 46: a block onto real fire', () => {
  it('destroys a frame block on the CC2 engine and leaves the fire as it is', () => {
    expect(pushOntoFire(FRAME_BLOCK, 'cc2')).toEqual({ x: -1, tile: FIRE });
  });

  it('spares a dirt block and melts the fire into water under an ice block', () => {
    expect(pushOntoFire(DIRT_BLOCK, 'cc2')).toEqual({ x: TARGET_X, tile: FIRE });
    expect(pushOntoFire(ICE_BLOCK, 'cc2')).toEqual({ x: -1, tile: WATER });
  });

  it.each(['cc', 'native'] as RoomMode[])('leaves the frame block alone outside the CC2 engine (%s)', (mode) => {
    expect(pushOntoFire(FRAME_BLOCK, mode)).toEqual({ x: TARGET_X, tile: FIRE });
  });
});

describe('CC2 rules 46: a flame jet that lights under a block', () => {
  /** A frame or dirt block rests on an unlit jet wired to an orange button, which is then toggled. */
  function lightJetUnder(block: string): { x: number; jet: string } {
    const level = room({
      mode: 'cc2',
      startX: START_X,
      terrain: { [`${BUTTON.x},${BUTTON.y}`]: ORANGE, [`${TARGET_X},${ROOM_ROW}`]: JET_OFF },
      entities: [{ type: block, x: TARGET_X, y: ROOM_ROW, dir: 'N' }]
    });
    level.signalLinks = [{ fromX: BUTTON.x, fromY: BUTTON.y, toX: TARGET_X, toY: ROOM_ROW }];
    const engine = new GameEngine();
    engine.loadLevel(level, SEED);
    for (let t = 0; t < PLAY_TICKS; t++) engine.tick();
    expect(engine.getTerrain()[ROOM_ROW][TARGET_X]).toBe(JET_OFF);
    expect(engine.getEntities().some((e) => e.type === block)).toBe(true);
    expect(toggleHeldButton((engine as unknown as { w: EpoxyWorld }).w, BUTTON.x, BUTTON.y)).toBe(true);
    for (let t = 0; t < PLAY_TICKS; t++) engine.tick();
    return { x: engine.getEntities().find((e) => e.type === block)?.x ?? -1, jet: engine.getTerrain()[ROOM_ROW][TARGET_X] };
  }

  it('destroys a frame block standing on it', () => {
    expect(lightJetUnder(FRAME_BLOCK)).toEqual({ x: -1, jet: JET_ON });
  });

  it('destroys the arrowless frame block standing on it too', () => {
    expect(lightJetUnder('arrow_block_none')).toEqual({ x: -1, jet: JET_ON });
  });

  it('spares a dirt block standing on it', () => {
    expect(lightJetUnder(DIRT_BLOCK)).toEqual({ x: TARGET_X, jet: JET_ON });
  });
});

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
 * CC2 engine (CC2LP1 level 124, part E): a jet that lights burns nothing whose step is still under way (Lexy flame_jet_on on_stand runs
 * from the idle phase and only at movement_cooldown 0, game.js 1352). A block held in mid-step is judged on arrival, if the jet is still
 * lit; a block at rest burns at once; the dirt block is fireproof.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, room } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { RuntimeEntity } from '../types';

const ORANGE = 'button_orange_cc2';
const UNLIT_JET = 'flame_jet_cc2_off';
const LIT_JET = 'flame_jet_cc2_on';
const ICE_BLOCK = 'ice_block';
const DIRT_BLOCK = 'dirt_block';
const BUTTON_X = 3;
const JET_X = 8;
const MAX_WAIT_TICKS = 40;
const STEP_TICKS = 12;
const HELD_ARRIVAL_TICKS = 90;
const SETTLE_TICKS = 120;

function setup(blockType: string, held: boolean): { engine: GameEngine; block: RuntimeEntity } {
  const engine = new GameEngine();
  engine.loadLevel({
    ...room({
      mode: 'cc2',
      terrain: { [`${BUTTON_X},${ROOM_ROW}`]: ORANGE, [`${JET_X},${ROOM_ROW}`]: UNLIT_JET },
      entities: [{ type: blockType, x: JET_X, y: ROOM_ROW, dir: 'E' }]
    }),
    signalLinks: [{ fromX: BUTTON_X, fromY: ROOM_ROW, toX: JET_X, toY: ROOM_ROW }]
  });
  const block = engine.getEntities().find((e) => e.type === blockType) as RuntimeEntity;
  if (held) block.arrivalTicks = HELD_ARRIVAL_TICKS;
  return { engine, block };
}

function step(engine: GameEngine, dir: 'E'): void {
  for (let waited = 0; waited <= MAX_WAIT_TICKS; waited++) {
    if (engine.getPlayer().moveCooldown === 0) {
      engine.attemptPlayerMove(dir);
      break;
    }
    engine.tick();
  }
  for (let i = 0; i < STEP_TICKS; i++) engine.tick();
}

const jetTile = (engine: GameEngine): string => engine.getTerrain()[ROOM_ROW][JET_X];
const alive = (engine: GameEngine, blockType: string): boolean => engine.getEntities().some((e) => e.type === blockType);

beforeEach(() => {
  loadTestConfigs();
});

describe('CC2 engine: a jet that lights and a block in mid-step', () => {
  it('spares the block while its step runs, and burns it on arrival when the jet is still lit', () => {
    const { engine } = setup(ICE_BLOCK, true);
    step(engine, 'E');
    expect(jetTile(engine)).toBe(LIT_JET);
    expect(alive(engine, ICE_BLOCK)).toBe(true);
    for (let i = 0; i < SETTLE_TICKS; i++) engine.tick();
    expect(alive(engine, ICE_BLOCK)).toBe(false);
  });

  it('spares the block for good when the jet is off again before the step ends', () => {
    const { engine } = setup(ICE_BLOCK, true);
    step(engine, 'E');
    expect(jetTile(engine)).toBe(LIT_JET);
    step(engine, 'E');
    expect(jetTile(engine)).toBe(UNLIT_JET);
    for (let i = 0; i < SETTLE_TICKS; i++) engine.tick();
    expect(alive(engine, ICE_BLOCK)).toBe(true);
  });

  it('burns a block at rest at once', () => {
    const { engine } = setup(ICE_BLOCK, false);
    step(engine, 'E');
    expect(jetTile(engine)).toBe(LIT_JET);
    expect(alive(engine, ICE_BLOCK)).toBe(false);
  });

  it('never burns a dirt block, at rest or in mid-step', () => {
    for (const held of [false, true]) {
      const { engine } = setup(DIRT_BLOCK, held);
      step(engine, 'E');
      for (let i = 0; i < SETTLE_TICKS; i++) engine.tick();
      expect(jetTile(engine)).toBe(LIT_JET);
      expect(alive(engine, DIRT_BLOCK)).toBe(true);
    }
  });
});

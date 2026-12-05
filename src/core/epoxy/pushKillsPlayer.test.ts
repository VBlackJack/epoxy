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
 * A push that kills the player (the block lands on an orange button and lights the flame jet he stands on) ends his step:
 * he does not move into the cell the block left, and no other player moves in his place.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import type { EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const worldOf = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

const BLOCK = 'dirt_block';
const JET_OFF = 'flame_jet_off';
const BUTTON = 'button_orange';
const PICKUP = 'chip';
const PLAYER_X = 3;
const BLOCK_X = 4;
const BUTTON_X = 5;
const PARKED_X = 8;

function pushRoom(withParked: boolean): GameEngine {
  const engine = new GameEngine();
  const base = room({
    mode: 'native',
    startX: PLAYER_X,
    terrain: { [`${PLAYER_X},${ROOM_ROW}`]: JET_OFF, [`${BUTTON_X},${ROOM_ROW}`]: BUTTON },
    items: { [`${BLOCK_X},${ROOM_ROW}`]: PICKUP },
    entities: [{ type: BLOCK, x: BLOCK_X, y: ROOM_ROW, dir: 'E' }]
  });
  engine.loadLevel(withParked ? { ...base, extraPlayers: [{ x: PARKED_X, y: ROOM_ROW, dir: 'W' as const, character: 'chip' as const }] } : base);
  return engine;
}

describe('a push that lights the flame jet under the pusher', () => {
  it('kills him where he stands: no step into the vacated cell, no pickup', () => {
    const engine = pushRoom(false);
    const w = worldOf(engine);
    engine.attemptPlayerMove('E');
    expect(engine.getTerrain()[ROOM_ROW][PLAYER_X]).toBe('flame_jet_on');
    expect(w.player.alive).toBe(false);
    expect(w.player.x).toBe(PLAYER_X);
    expect(w.items[ROOM_ROW][BLOCK_X]).toBe(PICKUP);
  });

  it('does not make the parked player move in his place', () => {
    const engine = pushRoom(true);
    const w = worldOf(engine);
    engine.attemptPlayerMove('E');
    const all = [w.player, ...w.parked];
    const parked = all.find((p) => p.x === PARKED_X || p.x === PARKED_X - 1);
    expect(parked?.x).toBe(PARKED_X);
    expect(all.find((p) => p.x === PLAYER_X)?.alive).toBe(false);
    expect(w.items[ROOM_ROW][BLOCK_X]).toBe(PICKUP);
  });
});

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
 * CC2 rules 69 (CC2LP1 142): the CC2 engine has no cap on live actors (Lexy), so a clone machine on a level that starts with more than
 * MAX_ACTIVE_ENTITIES entities still releases its clone; only the grid size bounds it. Off the CC2 engine, and on CC3D pace, the fixed
 * cap stays.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_SIZE, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, EntityPlacement } from '../types';
import { MAX_ACTIVE_ENTITIES } from './epoxyDevices';
import type { EpoxyContext } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const BLOCK = 'dirt_block';
const BUTTON_X = 3;
const CLONER_X = 7;
const WALL = 'wall';
const FLOOR = 'floor';
/** A map wide enough that its cell count clears the entity cap with room to spare. */
const SIZE = ROOM_SIZE * 3;
const FIRST_FILLED_ROW = 1;
const FILLED_ROWS = Math.ceil(MAX_ACTIVE_ENTITIES / (SIZE - 2)) + 1;
const BUTTON_Y = SIZE - 4;
const CLONER_Y = SIZE - 6;
const START_Y = SIZE - 2;

function crowdedLevel(mode: RoomMode): CompiledLevel {
  const base = room({ mode });
  const terrain: string[][] = Array.from({ length: SIZE }, (_, y) =>
    Array.from({ length: SIZE }, (_, x) => (x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1 ? WALL : FLOOR))
  );
  terrain[BUTTON_Y][BUTTON_X] = 'button_red';
  terrain[CLONER_Y][CLONER_X] = 'clone_machine';
  const entities: EntityPlacement[] = [{ type: BLOCK, x: CLONER_X, y: CLONER_Y, dir: 'E' }];
  for (let y = FIRST_FILLED_ROW; y < FIRST_FILLED_ROW + FILLED_ROWS; y++) {
    for (let x = 1; x < SIZE - 1; x++) entities.push({ type: BLOCK, x, y, dir: 'E' });
  }
  return {
    ...base,
    playerStart: { x: 2, y: START_Y, dir: 'E' },
    terrain,
    items: Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => null)),
    entities,
    cloneLinks: [{ buttonX: BUTTON_X, buttonY: BUTTON_Y, clonerX: CLONER_X, clonerY: CLONER_Y, templateType: BLOCK, templateDir: 'E' }]
  };
}

function press(mode: RoomMode, cc3dPace = false): { before: number; after: number } {
  const engine = new GameEngine();
  engine.loadLevel(crowdedLevel(mode));
  const ctx = (engine as unknown as { ctx: EpoxyContext }).ctx;
  ctx.world.cc3dPace = cc3dPace;
  const before = engine.getEntities().length;
  ctx.triggerButton(BUTTON_X, BUTTON_Y, 'trigger_cloner');
  return { before, after: engine.getEntities().length };
}

describe('the live entity cap of a clone machine', () => {
  it('starts above the cap on a CC2 level', () => {
    expect(press('cc2').before).toBeGreaterThan(MAX_ACTIVE_ENTITIES);
  });

  it('still releases a clone on the CC2 engine above the fixed cap', () => {
    const { before, after } = press('cc2');
    expect(after).toBe(before + 1);
  });

  it('keeps refusing the clone at the cap on a native engine', () => {
    const { before, after } = press('native');
    expect(before).toBeGreaterThanOrEqual(MAX_ACTIVE_ENTITIES);
    expect(after).toBe(before);
  });

  it('keeps refusing the clone at the cap on CC3D pace', () => {
    const { before, after } = press('cc2', true);
    expect(before).toBeGreaterThanOrEqual(MAX_ACTIVE_ENTITIES);
    expect(after).toBe(before);
  });
});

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
 * A sliding block that bounces back off a wall on ice pushes a resting block in the way of the bounce, as its
 * forward slide does.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room } from '../../test/cc2Room';
import type { RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';

beforeEach(() => {
  loadTestConfigs();
});

const BLOCK = 'ice_block';
const SLIDER_X = 5;
const RESTING_X = 4;
const WALL_X = 6;
const MAX_TICKS = 12;
const CC2_RESTING_X = 3;

/** A block sliding east on ice against a wall, a resting block west of it: where the two stand after the bounce. */
function afterBounce(mode: RoomMode): { slider: number; resting: number } {
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode,
      startX: 1,
      terrain: { [`${SLIDER_X},${ROOM_ROW}`]: 'ice', [`${WALL_X},${ROOM_ROW}`]: 'wall' },
      entities: [
        { type: BLOCK, x: SLIDER_X, y: ROOM_ROW, dir: 'E' },
        { type: BLOCK, x: RESTING_X, y: ROOM_ROW, dir: 'E' }
      ]
    })
  );
  const blocks = engine.getEntities().filter((e) => e.type === BLOCK);
  const slider = blocks.find((e) => e.x === SLIDER_X);
  const resting = blocks.find((e) => e.x === RESTING_X);
  if (slider === undefined || resting === undefined) throw new Error('the room has two blocks');
  for (const loaded of blocks) delete loaded.atLoadCell;
  slider.isSliding = true;
  slider.dir = 'E';
  slider.cooldownTicks = 0;
  for (let i = 0; i < MAX_TICKS; i++) engine.tick();
  return { slider: slider.x, resting: resting.x };
}

describe('block ice bounce', () => {
  it('pushes a resting block in the way of the bounce', () => {
    const { slider, resting } = afterBounce('native');
    expect(resting).toBeLessThan(RESTING_X);
    expect(slider).toBeLessThan(SLIDER_X);
  });

  it('keeps the CC2 behaviour: the resting block is not pushed by the bounce', () => {
    const { resting } = afterBounce('cc2');
    expect(resting).toBe(CC2_RESTING_X);
  });
});

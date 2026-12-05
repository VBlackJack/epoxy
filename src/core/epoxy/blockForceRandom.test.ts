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
 * A native block that arrives on a random force floor draws its direction from the shared random stream, as the
 * player, the monsters and the mirrors do.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room } from '../../test/cc2Room';
import type { RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import type { Direction } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const BLOCK = 'ice_block';
const CELL_X = 5;
const ARRIVAL_DIR: Direction = 'E';
const SEEDS = 40;

/** Directions a block sliding east takes on reaching a random force floor, over many seeds. */
function drawnDirections(mode: RoomMode): Set<Direction> {
  const seen = new Set<Direction>();
  for (let seed = 1; seed <= SEEDS; seed++) {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode,
        startX: 1,
        terrain: { [`${CELL_X},${ROOM_ROW}`]: 'force_random' },
        entities: [{ type: BLOCK, x: CELL_X - 1, y: ROOM_ROW, dir: ARRIVAL_DIR }]
      }),
      seed
    );
    const block = engine.getEntities().find((e) => e.type === BLOCK);
    if (block === undefined) throw new Error('the room has a block');
    delete block.atLoadCell;
    block.isSliding = true;
    block.dir = ARRIVAL_DIR;
    block.cooldownTicks = 0;
    engine.tick();
    if (block.x !== CELL_X) throw new Error('the block reaches the force floor');
    seen.add(block.dir);
  }
  return seen;
}

describe('block on a random force floor', () => {
  it('draws its direction rather than keeping the arrival one', () => {
    expect(drawnDirections('native').size).toBeGreaterThan(1);
  });

  it('keeps its direction on a classic level (no draw)', () => {
    expect([...drawnDirections('cc')]).toEqual([ARRIVAL_DIR]);
  });
});

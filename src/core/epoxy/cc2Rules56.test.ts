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
 * CC2 rules 56: on the CC2 engine a blob's slime trail is never written on a custom floor cell (Lexy floor.on_approach, floor_custom_*),
 * and it is the CC2 slime that a dirt or ice block clears and survives (Lexy slime). Classic and CC3D trails stay the plain slime.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, ROOM_SIZE, room } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ConfigRegistry } from '../../config/ConfigRegistry';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const SLIME = 'slime';
const SLIME_CC2 = 'slime_cc2';
const FLOOR = 'floor';
const BLOB_X = 5;
const RUN_TICKS = 60;

/** A blob that starts on slime, walled in so that it can only walk east; `customFloor` lists the cells of the ghost bar. */
function blobLevel(mode: 'cc2' | 'cc', customFloor: number[]): CompiledLevel {
  const level = room({
    mode,
    startX: 1,
    terrain: {
      [`${BLOB_X},${ROOM_ROW - 1}`]: 'wall',
      [`${BLOB_X},${ROOM_ROW + 1}`]: 'wall',
      [`${BLOB_X - 1},${ROOM_ROW}`]: 'wall',
      [`${BLOB_X},${ROOM_ROW}`]: SLIME
    },
    entities: [{ type: 'blob', x: BLOB_X, y: ROOM_ROW, dir: 'E' }]
  });
  return customFloor.length > 0 && level.cc2 !== undefined ? { ...level, cc2: { ...level.cc2, ghostBarCells: customFloor } } : level;
}

/** Runs the level until the blob has left the plain cell next to its slime and returns the terrain left there. */
function leftBehind(level: CompiledLevel): string | undefined {
  const engine = new GameEngine();
  engine.loadLevel(level);
  for (let i = 0; i < RUN_TICKS; i++) {
    engine.tick();
    const blob = engine.getEntities().find((e) => e.type === 'blob');
    if (blob !== undefined && blob.x > BLOB_X + 1) return engine.getTerrain()[ROOM_ROW]?.[BLOB_X + 1];
  }
  return undefined;
}

describe('CC2 rules 56: the trail of a blob', () => {
  it('leaves CC2 slime on a plain floor cell on the CC2 engine', () => {
    expect(leftBehind(blobLevel('cc2', []))).toBe(SLIME_CC2);
  });

  it('leaves a custom floor cell as it was on the CC2 engine', () => {
    const level = blobLevel('cc2', [ROOM_ROW * ROOM_SIZE + BLOB_X + 1]);
    const engine = new GameEngine();
    engine.loadLevel(level);
    for (let i = 0; i < RUN_TICKS; i++) engine.tick();
    expect(engine.getTerrain()[ROOM_ROW]?.[BLOB_X + 1]).toBe(FLOOR);
    expect(engine.getTerrain()[ROOM_ROW]?.[BLOB_X + 2]).toBe(SLIME_CC2);
  });

  it('leaves plain slime on the classic rules', () => {
    expect(leftBehind(blobLevel('cc', []))).toBe(SLIME);
  });

  it.each(['dirt_block', 'ice_block'])('leaves slime that a %s clears and survives on the CC2 engine', (blockType) => {
    const left = leftBehind(blobLevel('cc2', []));
    expect(left).toBeDefined();
    const tile = ConfigRegistry.getTile(left as string);
    expect(tile.clearedByBlocks).toContain(blockType);
    expect(tile.blockTransformsTo).toBe(FLOOR);
  });

  it('leaves slime that destroys a dirt block on the classic rules', () => {
    expect(ConfigRegistry.getTile(leftBehind(blobLevel('cc', [])) as string).clearedByBlocks).toBeUndefined();
  });
});

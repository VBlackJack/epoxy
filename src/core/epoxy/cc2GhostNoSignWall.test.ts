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
 * CC2 engine: a no-sign on a plain wall bars a ghost that carries the item under it, since a ghost walks through walls (Lexy
 * no_sign.blocks, ghost collision); a ghost without the item walks through and leaves the item there (item_modifier ignore).
 * The converter keeps such a sign on the item layer (CC2LP1 172).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import type { EpoxyWorld } from './epoxyWorld';

const GHOST_X = 3;
const KEY_X = 4;
const SIGN_X = 5;
const PLAYER_X = 10;
const MAX_TICKS = 60;
const KEY = 'key_blue';
const SIGN = 'no_sign_key_blue';

const worldOf = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

beforeEach(() => {
  loadTestConfigs();
});

/** The cell a ghost walking east reaches right after the key cell, with or without a blue key lying on its way. */
function ghostAfterKeyCell(withKey: boolean): { x: number; y: number; engine: GameEngine } {
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode: 'cc2',
      startX: PLAYER_X,
      entities: [{ type: 'ghost', x: GHOST_X, y: ROOM_ROW, dir: 'E' }],
      items: { ...(withKey ? { [`${KEY_X},${ROOM_ROW}`]: KEY } : {}), [`${SIGN_X},${ROOM_ROW}`]: SIGN },
      terrain: { [`${SIGN_X},${ROOM_ROW}`]: 'wall' }
    })
  );
  const ghost = (): { x: number; y: number } => engine.getEntities().find((e) => e.type === 'ghost') as { x: number; y: number };
  let reachedKey = false;
  for (let i = 0; i < MAX_TICKS; i++) {
    engine.tick();
    const g = ghost();
    if (g.x === KEY_X && g.y === ROOM_ROW) reachedKey = true;
    else if (reachedKey) return { ...g, engine };
  }
  throw new Error('the ghost never left the key cell');
}

describe('CC2 engine: a no-sign on a plain wall', () => {
  it('bars a ghost that took the item it shows', () => {
    const after = ghostAfterKeyCell(true);
    expect(after.x === SIGN_X && after.y === ROOM_ROW).toBe(false);
  });

  it('lets a ghost without the item walk through the wall, and the sign stays', () => {
    const after = ghostAfterKeyCell(false);
    expect(after).toMatchObject({ x: SIGN_X, y: ROOM_ROW });
    expect(worldOf(after.engine).items[ROOM_ROW][SIGN_X]).toBe(SIGN);
  });
});

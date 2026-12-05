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
 * A monster blocked on a native ice corner bounces along the corner deflection, like the player, blocks and mirrors do.
 * Classic emulation keeps the plain reversal.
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

const MONSTER = 'tank';
const CORNER = 'ice_se';
const CELL_X = 4;
const CELL_Y = ROOM_ROW - 2;
/** A tank moves once every six ticks. */
const TANK_STEP_TICKS = 6;
const CC2_EXPECTED = { x: 2, y: 3 };

/** A tank facing east on a south-east ice corner with a wall north of it: where it stands after its first step. */
function afterFirstStep(mode: RoomMode): { x: number; y: number } {
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode,
      startX: 1,
      terrain: { [`${CELL_X},${CELL_Y}`]: CORNER, [`${CELL_X},${CELL_Y - 1}`]: 'wall' },
      entities: [{ type: MONSTER, x: CELL_X, y: CELL_Y, dir: 'E' }]
    })
  );
  for (const loaded of engine.getEntities()) delete loaded.atLoadCell;
  for (let i = 0; i < TANK_STEP_TICKS; i++) engine.tick();
  const monster = engine.getEntities().find((e) => e.type === MONSTER);
  if (monster === undefined) throw new Error('the room has a tank');
  return { x: monster.x, y: monster.y };
}

describe('monster on a native ice corner', () => {
  it('bounces along the corner deflection', () => {
    expect(afterFirstStep('native')).toEqual({ x: CELL_X - 1, y: CELL_Y });
  });

  it('keeps its previous way on a classic level', () => {
    expect(afterFirstStep('cc')).toEqual({ x: CELL_X, y: CELL_Y });
  });

  it('keeps its current behaviour on the CC2 engine', () => {
    expect(afterFirstStep('cc2')).toEqual(CC2_EXPECTED);
  });
});

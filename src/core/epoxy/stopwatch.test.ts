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

import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { playMove } from '../../test/cc2Play';
import { room, ROOM_ROW } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';

const ITEM_CELL = `3,${ROOM_ROW}`;
const TIME_LIMIT = 60;

beforeAll(() => {
  loadTestConfigs();
});

function pick(item: string, timeLimitSeconds: number): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel({ ...room({ mode: 'native', items: { [ITEM_CELL]: item } }), timeLimitSeconds });
  expect(playMove(engine, 'E').moved).toBe(true);
  return engine;
}

describe('a stopwatch and the banner', () => {
  it.each(['stopwatch_bonus', 'stopwatch_penalty'])('says nothing for %s on a level without limit, and takes it', (item) => {
    const engine = pick(item, 0);
    expect(engine.getStatusBannerKey()).toBeNull();
    expect(engine.getItems()[ROOM_ROW][3]).toBeNull();
    expect(engine.getExtraTimeSeconds()).toBe(0);
  });

  it('still says that time was added on a timed level', () => {
    expect(pick('stopwatch_bonus', TIME_LIMIT).getStatusBannerKey()).toBe('hud.messages.time_bonus_picked');
  });

  it('still says that time was taken on a timed level', () => {
    expect(pick('stopwatch_penalty', TIME_LIMIT).getStatusBannerKey()).toBe('hud.messages.time_penalty_picked');
  });
});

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

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { GameEngine } from '../core/GameEngine';
import type { CompiledLevel } from '../core/types';
import { idleTicks, playMove } from '../test/cc2Play';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { room, ROOM_ROW } from '../test/cc2Room';
import { ReplayScore } from './replayScore';

const SETTLE_TICKS = 12;

describe('a replay and the total score', () => {
  let engine: GameEngine;
  let score: ReplayScore;
  let level: CompiledLevel;

  const load = (next: CompiledLevel): void => {
    score.beforeLoad(engine, next.id);
    engine.loadLevel(next);
  };
  const win = (): void => {
    for (const dir of ['E', 'E'] as const) {
      playMove(engine, dir);
      idleTicks(engine, SETTLE_TICKS);
    }
    expect(engine.isLevelCompleted()).toBe(true);
  };
  const replayToWin = (): void => {
    score.begin(engine, level.id, () => load(level));
    win();
    score.won(engine);
  };

  beforeEach(() => {
    loadTestConfigs();
    engine = new GameEngine();
    score = new ReplayScore();
    level = room({ mode: 'native', terrain: { [`4,${ROOM_ROW}`]: 'exit' } });
    load(level);
  });

  it('counts a level once through a win, replays, a restart and another win', () => {
    win();
    const once = engine.getTotalScore();
    expect(once).toBeGreaterThan(0);
    replayToWin();
    expect(engine.getTotalScore()).toBe(once);
    replayToWin();
    expect(engine.getTotalScore()).toBe(once);
    load(level);
    expect(engine.getTotalScore()).toBe(0);
    win();
    expect(engine.getTotalScore()).toBe(once);
  });

  it('keeps the score of the win on the level that follows the replay', () => {
    win();
    const once = engine.getTotalScore();
    replayToWin();
    const next = { ...level, id: `${level.id}_next` };
    load(next);
    expect(engine.getTotalScore()).toBe(once);
    win();
    load(next);
    expect(engine.getTotalScore()).toBe(once);
  });
});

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

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { playMove } from '../../test/cc2Play';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { TOGGLE_CLOCK_ITEM_ID } from '../coreConstants';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction } from '../types';

const SIZE = 9;
const ROW = 4;
const START_X = 1;
const CLOCK_X = 2;
const PENALTY_X = 3;
const BONUS_X = 4;
const TIME_LIMIT_SECONDS = 5;
const MAX_WAIT_TICKS = 40;
const HOLD_TICKS = 200;
const DEATH_WINDOW_TICKS = 3;
const PENALTY = 'stopwatch_penalty';
const BONUS = 'stopwatch_bonus';

function room(items: Array<[number, string]>, cc2: boolean): CompiledLevel {
  const terrain = Array.from({ length: SIZE }, (_, y) =>
    Array.from({ length: SIZE }, (_, x) => (x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1 ? 'wall' : 'floor'))
  );
  const row: Array<string | null> = Array.from({ length: SIZE }, () => null);
  for (const [x, id] of items) row[x] = id;
  return {
    id: 'cc2_timer_clamp',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: TIME_LIMIT_SECONDS,
    chipsRequired: 0,
    playerStart: { x: START_X, y: ROW, dir: 'E' },
    terrain,
    items: Array.from({ length: SIZE }, (_, y) => (y === ROW ? row : Array.from({ length: SIZE }, () => null))),
    entities: [],
    trapLinks: [],
    cloneLinks: [],
    ...(cc2 ? { rulesFlavor: 'cc' as const, cc2: {} as never } : {})
  };
}

function load(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

/** Waits until the player may move, makes the step (stored for the tick on an actor-order level), then lets it end. */
function step(engine: GameEngine, dir: Direction): void {
  for (let waited = 0; waited <= MAX_WAIT_TICKS; waited++) {
    if (engine.getPlayer().moveCooldown === 0) {
      playMove(engine, dir);
      for (let t = 0; t < MAX_WAIT_TICKS && engine.getPlayer().alive && engine.getPlayer().moveCooldown > 0; t++) engine.tick();
      engine.flushPendingStepEnd();
      return;
    }
    engine.tick();
  }
  throw new Error('the player never became able to move');
}

function ticks(engine: GameEngine, count: number): void {
  for (let i = 0; i < count && engine.getPlayer().alive; i++) engine.tick();
}

beforeEach(() => {
  loadTestConfigs();
});

describe('CC2 engine: a stopwatch never leaves less than one tick on the timer', () => {
  it('a penalty taken while a toggle clock holds the timer leaves one tick, which runs out once the clock lets go', () => {
    const engine = load(room([[CLOCK_X, TOGGLE_CLOCK_ITEM_ID], [PENALTY_X, PENALTY]], true));
    step(engine, 'E');
    expect(engine.isTimerPaused()).toBe(true);
    step(engine, 'E');
    expect(engine.getPlayer().x).toBe(PENALTY_X);
    ticks(engine, HOLD_TICKS);
    expect(engine.getPlayer().alive).toBe(true);
    expect(engine.getTimeRemainingSeconds()).toBe(1);
    step(engine, 'W');
    ticks(engine, DEATH_WINDOW_TICKS);
    expect(engine.getPlayer().alive).toBe(false);
  });

  it('a bonus after a clamped penalty counts from the one tick left, not from below zero', () => {
    const engine = load(room([[CLOCK_X, TOGGLE_CLOCK_ITEM_ID], [PENALTY_X, PENALTY], [BONUS_X, BONUS]], true));
    step(engine, 'E');
    step(engine, 'E');
    step(engine, 'E');
    expect(engine.getPlayer().x).toBe(BONUS_X);
    expect(engine.getTimeRemainingSeconds()).toBe(11);
  });

  it('a penalty with the timer running and under ten seconds left ends the level when that tick closes', () => {
    const engine = load(room([[CLOCK_X + 1, PENALTY]], true));
    step(engine, 'E');
    expect(engine.getPlayer().alive).toBe(true);
    step(engine, 'E');
    ticks(engine, DEATH_WINDOW_TICKS);
    expect(engine.getPlayer().alive).toBe(false);
  });

  it('a saved state keeps the clamped timer: restoring it gives the same time left, and it still runs out when the clock lets go', () => {
    const engine = load(room([[CLOCK_X, TOGGLE_CLOCK_ITEM_ID], [PENALTY_X, PENALTY], [BONUS_X, BONUS]], true));
    step(engine, 'E');
    step(engine, 'E');
    const saved = engine.captureState();
    const ticksLeft = engine.getExtraTimeTicks();
    step(engine, 'E');
    expect(engine.getTimeRemainingSeconds()).toBe(11);
    engine.restoreState(saved);
    expect(engine.getExtraTimeTicks()).toBe(ticksLeft);
    expect(engine.getTimeRemainingSeconds()).toBe(1);
    step(engine, 'W');
    ticks(engine, DEATH_WINDOW_TICKS);
    expect(engine.getPlayer().alive).toBe(false);
  });

  it('keeps the native rule: a penalty below zero ends a native level even while the clock holds the timer', () => {
    const engine = load(room([[CLOCK_X, TOGGLE_CLOCK_ITEM_ID], [PENALTY_X, PENALTY]], false));
    step(engine, 'E');
    step(engine, 'E');
    ticks(engine, DEATH_WINDOW_TICKS);
    expect(engine.getPlayer().alive).toBe(false);
  });
});

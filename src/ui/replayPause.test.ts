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
 * Pausing during a replay must not drop moves. The page's advanceReplay (src/main.ts) leaves due moves alone while the
 * engine is paused, because a paused engine refuses them while the replay index would still move on. The harness follows
 * the page's order of calls: advanceReplay, then the engine tick.
 */

import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { GameEngine } from '../core/GameEngine';
import type { TimedMove } from '../core/types';
import { room } from '../test/cc2Room';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { canTogglePause } from './testRun';
import { applyTimedMove, collectDueMoves } from './replaySchedule';

beforeAll(() => {
  loadTestConfigs();
});

const TICKS = 60;
// The pause starts on a tick that has a move due: a paused engine refuses it.
const PAUSE_FROM_TICK = 22;
const PAUSE_TICK_COUNT = 8;
const START_X = 3;
const MOVE_TICKS = [2, 8, 14, 22, 28, 34];

function makeEngine(): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(room({ mode: 'cc2', startX: START_X }));
  return engine;
}

/** Records a walk east, with moves spread over the run so some fall inside the paused window. */
function recordMoves(): TimedMove[] {
  const engine = makeEngine();
  for (let t = 0; t < TICKS; t++) {
    if (MOVE_TICKS.includes(t)) engine.attemptPlayerMove('E');
    engine.tick();
  }
  return [...engine.getTimedMoveHistory()];
}

/** The page's replay; `guarded` is the early return of advanceReplay while paused. */
function replay(moves: readonly TimedMove[], pauseWindow: boolean, guarded: boolean): GameEngine {
  const engine = makeEngine();
  let index = 0;
  let ticks = 0;
  // A paused engine does not advance its own tick, so the pause is counted in page ticks.
  for (let page = 0; ticks < TICKS && page < TICKS * 4; page++) {
    if (pauseWindow && page === PAUSE_FROM_TICK) engine.setPaused(true);
    if (pauseWindow && page === PAUSE_FROM_TICK + PAUSE_TICK_COUNT) engine.setPaused(false);
    if (!(guarded && engine.isPaused())) {
      const { due, nextIndex } = collectDueMoves(moves, index, engine.getTick());
      for (const move of due) applyTimedMove(engine, move);
      index = nextIndex;
    }
    const before = engine.getTick();
    engine.tick();
    if (engine.getTick() !== before) ticks++;
  }
  return engine;
}

function outcome(engine: GameEngine): unknown {
  const p = engine.getPlayer();
  return { at: [p.x, p.y, p.dir], timed: engine.getTimedMoveHistory() };
}

describe('pausing during a replay', () => {
  let moves: TimedMove[] = [];
  beforeAll(() => {
    moves = recordMoves();
  });

  it('the recorded run has moves to lose', () => {
    expect(moves.length).toBe(MOVE_TICKS.length);
    expect(replay(moves, false, true).getPlayer().x).toBeGreaterThan(START_X);
  });

  it('with the guard, a paused stretch changes neither the end state nor the timed history', () => {
    const steady = replay(moves, false, true);
    const paused = replay(moves, true, true);
    expect(outcome(paused)).toEqual(outcome(steady));
    expect(outcome(steady)).toEqual(outcome(recordedRun()));
  });

  it('without the guard, the moves due while paused are lost', () => {
    const steady = replay(moves, false, false);
    const paused = replay(moves, true, false);
    expect(outcome(paused)).not.toEqual(outcome(steady));
  });
});

function recordedRun(): GameEngine {
  return replay(recordMoves(), false, true);
}

describe('canTogglePause', () => {
  it('allows pause while playing or paused only', () => {
    expect(canTogglePause('none')).toBe(true);
    expect(canTogglePause('paused')).toBe(true);
    expect(canTogglePause('dead')).toBe(false);
    expect(canTogglePause('complete')).toBe(false);
  });
});

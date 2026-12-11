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
import type { CompiledLevel, Direction, TimedMove } from '../core/types';
import { idleTicks, playMove } from '../test/cc2Play';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { room, ROOM_ROW, type RoomMode } from '../test/cc2Room';
import { REPLAY_LEAD_IN_TICKS_PER_FRAME, ReplayRun } from './replayRun';

/** Ticks between two inputs of a recorded game, so that the step wait has elapsed. */
const STEP_WAIT_TICKS = 12;
/** Frames a replay may take before the test gives up. */
const MAX_FRAMES = 600;

function record(level: CompiledLevel, dirs: readonly Direction[]): TimedMove[] {
  const engine = new GameEngine();
  engine.loadLevel(level);
  for (const dir of dirs) {
    playMove(engine, dir);
    idleTicks(engine, STEP_WAIT_TICKS);
  }
  idleTicks(engine, STEP_WAIT_TICKS);
  expect(engine.isLevelCompleted()).toBe(true);
  return engine.getTimedMoveHistory();
}

interface AtWin {
  /** What the shell asked before this change: is the recorded game still being played. */
  stillRunning: boolean;
  /** What the shell asks now: does the run on screen still belong to the replay. */
  ownsRun: boolean;
}

/** Plays the moves as the shell does, one frame at a time, and reports what the shell can tell when the win is told. */
function play(level: CompiledLevel, moves: readonly TimedMove[]): { engine: GameEngine; run: ReplayRun; wins: AtWin[] } {
  const engine = new GameEngine();
  const run = new ReplayRun();
  const wins: AtWin[] = [];
  engine.setOnWinCallback(() => wins.push({ stillRunning: run.isRunning, ownsRun: run.ownsRun(engine) }));
  engine.loadLevel(level);
  run.start(moves);
  for (let frame = 0; frame < MAX_FRAMES && !engine.isLevelCompleted(); frame++) {
    if (run.isRunning) run.advance(engine);
    engine.tick();
  }
  return { engine, run, wins };
}

describe('a replay owns its run until the player takes over', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  it('owns the win of a slide, which comes after the last move was applied', () => {
    const level = room({ mode: 'native', terrain: { [`3,${ROOM_ROW}`]: 'ice', [`4,${ROOM_ROW}`]: 'ice', [`5,${ROOM_ROW}`]: 'exit' } });
    const { wins } = play(level, record(level, ['E']));
    expect(wins).toHaveLength(1);
    // The check the shell made until now: the replay had run out of moves, so it took this win for the player's.
    expect(wins[0].stillRunning).toBe(false);
    expect(wins[0].ownsRun).toBe(true);
  });

  for (const mode of ['cc', 'cc2'] as RoomMode[]) {
    it(`owns the win of the game's own solution on a ${mode} level`, () => {
      const level = room({ mode, terrain: { [`4,${ROOM_ROW}`]: 'exit' } });
      const { wins } = play(level, record(level, ['E', 'E']));
      expect(wins).toHaveLength(1);
      // On the CC2 engine the win comes in the tick after the last move: the former check saw no replay then.
      if (mode === 'cc2') expect(wins[0].stillRunning).toBe(false);
      expect(wins[0].ownsRun).toBe(true);
    });
  }

  it('owns the win of a plain step', () => {
    const level = room({ mode: 'native', terrain: { [`3,${ROOM_ROW}`]: 'exit' } });
    const { wins } = play(level, record(level, ['E']));
    expect(wins).toHaveLength(1);
    expect(wins[0].ownsRun).toBe(true);
  });

  it('is the player\'s once he plays a move of his own after the replay ended', () => {
    const level = room({ mode: 'native', terrain: { [`9,${ROOM_ROW}`]: 'exit' } });
    const engine = new GameEngine();
    const run = new ReplayRun();
    engine.loadLevel(level);
    run.start([{ tick: 0, dir: 'E' }]);
    run.advance(engine);
    expect(run.isRunning).toBe(false);
    expect(run.ownsRun(engine)).toBe(true);
    idleTicks(engine, STEP_WAIT_TICKS);
    engine.attemptPlayerMove('E');
    expect(run.ownsRun(engine)).toBe(false);
  });

  it('is the player\'s after a stop', () => {
    const level = room({ mode: 'native', terrain: { [`9,${ROOM_ROW}`]: 'exit' } });
    const engine = new GameEngine();
    const run = new ReplayRun();
    engine.loadLevel(level);
    run.start([{ tick: 0, dir: 'E' }]);
    run.advance(engine);
    run.stop();
    expect(run.ownsRun(engine)).toBe(false);
    expect(run.isRunning).toBe(false);
  });

  it('runs the wait before the first move at once, a batch of ticks per frame, and plays that move on its tick', () => {
    const level = room({ mode: 'native', terrain: { [`3,${ROOM_ROW}`]: 'exit' } });
    const waitTicks = REPLAY_LEAD_IN_TICKS_PER_FRAME * 2 + 5;
    const engine = new GameEngine();
    const run = new ReplayRun();
    engine.loadLevel(level);
    run.start([{ tick: waitTicks, dir: 'E' }]);
    let frames = 0;
    while (run.step === 0 && frames < MAX_FRAMES) {
      run.skipLeadIn(engine);
      run.advance(engine);
      if (run.step === 0) engine.tick();
      frames++;
    }
    expect(run.step).toBe(1);
    expect(engine.getTick()).toBe(waitTicks);
    // Three frames instead of the whole wait.
    expect(frames).toBeLessThanOrEqual(4);
    expect(engine.getMoveHistory()).toEqual(['E']);
  });

  it('does not skip once the first move has been played, nor on a replay that has stopped', () => {
    const level = room({ mode: 'native', terrain: { [`9,${ROOM_ROW}`]: 'exit' } });
    const engine = new GameEngine();
    const run = new ReplayRun();
    engine.loadLevel(level);
    run.start([
      { tick: 0, dir: 'E' },
      { tick: 400, dir: 'E' }
    ]);
    run.advance(engine);
    const tick = engine.getTick();
    run.skipLeadIn(engine);
    expect(engine.getTick()).toBe(tick);
    run.stop();
    run.skipLeadIn(engine);
    expect(engine.getTick()).toBe(tick);
  });
});

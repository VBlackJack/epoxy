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

import { loadTestConfigs } from '../test/loadTestConfigs';
import { idleTicks, playHeld, playMove } from '../test/cc2Play';
import { room, ROOM_ROW, type RoomMode } from '../test/cc2Room';
import { GameEngine } from './GameEngine';
import type { CompiledLevel, Direction } from './types';

/** Ticks run after the last input so that a win the tick tells has come. */
const SETTLE_TICKS = 60;
/** Ticks run between two inputs of a replay so that the step wait has elapsed. */
const STEP_WAIT_TICKS = 12;

interface Told {
  steps: number;
  moves: Direction[];
  levelId: string;
}

const MODES: readonly RoomMode[] = ['native', 'cc', 'cc2'];

function track(level: CompiledLevel): { engine: GameEngine; told: Told[] } {
  const engine = new GameEngine();
  const told: Told[] = [];
  engine.setOnWinCallback((levelId, _time, steps, _score, moves) => told.push({ steps, moves, levelId }));
  engine.loadLevel(level);
  return { engine, told };
}

/** Plays the moves one input at a time, waiting out the step between them, then settles. */
function playAll(engine: GameEngine, moves: readonly Direction[]): void {
  for (const dir of moves) {
    playMove(engine, dir);
    idleTicks(engine, STEP_WAIT_TICKS);
  }
  idleTicks(engine, SETTLE_TICKS);
}

/** What the callback told must be what the engine finally holds, told once, and its replay wins. */
function expectTold(level: CompiledLevel, engine: GameEngine, told: Told[]): void {
  expect(told).toHaveLength(1);
  expect(told[0].steps).toBe(engine.getStepsCount());
  expect(told[0].moves).toEqual(engine.getMoveHistory());
  const fresh = new GameEngine();
  fresh.loadLevel(level);
  playAll(fresh, told[0].moves);
  expect(fresh.isLevelCompleted()).toBe(true);
}

describe('the win is told once its last move is counted', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  const cases: ReadonlyArray<{ name: string; terrain: Record<string, string>; startX?: number }> = [
    { name: 'a step onto the exit', terrain: { [`3,${ROOM_ROW}`]: 'exit' } },
    { name: 'an ice slide into the exit', terrain: { [`3,${ROOM_ROW}`]: 'ice', [`4,${ROOM_ROW}`]: 'ice', [`5,${ROOM_ROW}`]: 'exit' } },
    { name: 'a teleport next to the exit', terrain: { [`3,${ROOM_ROW}`]: 'teleport', [`8,${ROOM_ROW}`]: 'teleport', [`9,${ROOM_ROW}`]: 'exit' } }
  ];

  for (const mode of MODES) {
    for (const c of cases) {
      it(`${mode}: ${c.name}`, () => {
        const level = room({ mode, terrain: c.terrain });
        const { engine, told } = track(level);
        playAll(engine, ['E', 'E', 'E']);
        expectTold(level, engine, told);
      });
    }

    it(`${mode}: two keys held onto the exit`, () => {
      const level = room({ mode, terrain: { [`3,${ROOM_ROW}`]: 'exit' } });
      const { engine, told } = track(level);
      playHeld(engine, ['E', 'N']);
      idleTicks(engine, SETTLE_TICKS);
      expectTold(level, engine, told);
    });
  }

  it('tells a laser-receiver win once, with the count of the move that came before', () => {
    const level = room({ mode: 'native', terrain: { [`2,${ROOM_ROW - 2}`]: 'laser_emitter_e', [`8,${ROOM_ROW - 2}`]: 'laser_receiver_red' } });
    level.winRule = 'receivers';
    const { engine, told } = track(level);
    engine.attemptPlayerMove('E');
    idleTicks(engine, SETTLE_TICKS);
    expect(engine.isLevelCompleted()).toBe(true);
    expectTold(level, engine, told);
  });

  it('refuses undo after the win and tells again after a restart', () => {
    const level = room({ mode: 'native', terrain: { [`3,${ROOM_ROW}`]: 'exit' } });
    const { engine, told } = track(level);
    playAll(engine, ['E']);
    expect(told).toHaveLength(1);
    expect(engine.canUndo()).toBe(false);
    expect(engine.undo()).toBe(false);
    idleTicks(engine, SETTLE_TICKS);
    expect(told).toHaveLength(1);
    engine.loadLevel(level);
    playAll(engine, ['E']);
    expect(told).toHaveLength(2);
    expect(told[1].steps).toBe(engine.getStepsCount());
  });

  it('tells nothing for a win that a restored state took back', () => {
    const level = room({ mode: 'native', terrain: { [`3,${ROOM_ROW}`]: 'exit' } });
    const { engine, told } = track(level);
    const before = engine.captureState();
    engine.attemptPlayerMove('E');
    expect(told).toHaveLength(1);
    engine.restoreState(before);
    idleTicks(engine, SETTLE_TICKS);
    expect(told).toHaveLength(1);
    expect(engine.isLevelCompleted()).toBe(false);
  });
});

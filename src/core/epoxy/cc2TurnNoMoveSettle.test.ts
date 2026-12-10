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

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { room, ROOM_ROW, type RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import type { EpoxyContext } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

/** Calls `sample` right after the player's turn of each pass (the real call of the pass, so the order of the pass is the real one). */
function sampleAfterTurn(engine: GameEngine, sample: () => void): void {
  const ctx = (engine as unknown as { ctx: EpoxyContext }).ctx;
  const playTurn = ctx.cc2PlayerActs;
  expect(playTurn).toBeTypeOf('function');
  ctx.cc2PlayerActs = () => {
    playTurn?.();
    sample();
  };
}

const BLACK_BUTTON = 'black_button';
const PURPLE_WALL = 'purple_wall';
const PURPLE_FLOOR = 'purple_floor';
const BUTTON = { x: 3, y: ROOM_ROW };
const SINK = { x: 8, y: 3 };
const PINK_PLATE = 'signal_plate';
/** Ticks from the tick of a step to the one that shows its black button emitting. */
const STEP_READ_TICKS = 4;
const SETTLE_TICKS = 6;

function load(mode: RoomMode): GameEngine {
  const level = room({ mode, terrain: { [`${BUTTON.x},${BUTTON.y}`]: BLACK_BUTTON, [`${SINK.x},${SINK.y}`]: PURPLE_WALL } });
  const engine = new GameEngine();
  engine.loadLevel({ ...level, signalLinks: [{ fromX: BUTTON.x, fromY: BUTTON.y, toX: SINK.x, toY: SINK.y }] });
  return engine;
}

const sinkTile = (engine: GameEngine): string => engine.getTerrain()[SINK.y][SINK.x];

describe('CC2 engine, actor order: the move of the player\'s turn settles no wire', () => {
  it('leaves the wire it pressed as it was for the rest of the pass, and the settle of the tick reads it', () => {
    const engine = load('cc2');
    expect(engine.playsInActorOrder()).toBe(true);
    // A CC2 wired sink starts off: the black button, powered while nothing presses it, flips the wall at the first settle.
    engine.tick();
    engine.tick();
    expect(sinkTile(engine)).toBe(PURPLE_FLOOR);
    let afterTurn: string | undefined;
    let movedAtTurn = false;
    sampleAfterTurn(engine, () => {
      afterTurn = sinkTile(engine);
      movedAtTurn = engine.getPlayer().x === BUTTON.x;
    });
    expect(engine.attemptPlayerMove('E')).toBe(true);
    engine.tick();
    expect(movedAtTurn).toBe(true);
    // Lexy runs no wire phase between the actions of a frame: the black button the step pressed cuts the wire at the wire phase.
    expect(afterTurn).toBe(PURPLE_FLOOR);
    // A step played in tick T is read at T + 4 (frame 1) and emitted at frame 2 (rules 76): the wall holds after T to T + 3 and falls after T + 4.
    expect(sinkTile(engine)).toBe(PURPLE_FLOOR);
    for (let after = 1; after <= STEP_READ_TICKS - 1; after++) {
      engine.tick();
      expect(sinkTile(engine), `after T + ${after}`).toBe(PURPLE_FLOOR);
    }
    engine.tick();
    expect(sinkTile(engine)).toBe(PURPLE_WALL);
  });

  it('settles the departure from a pink plate at the end of the tick, not with the move of the turn', () => {
    const level = room({ mode: 'cc2', startX: BUTTON.x, terrain: { [`${BUTTON.x},${BUTTON.y}`]: PINK_PLATE, [`${SINK.x},${SINK.y}`]: PURPLE_WALL } });
    const engine = new GameEngine();
    engine.loadLevel({ ...level, signalLinks: [{ fromX: BUTTON.x, fromY: BUTTON.y, toX: SINK.x, toY: SINK.y }] });
    for (let i = 0; i < SETTLE_TICKS; i++) engine.tick();
    expect(sinkTile(engine)).toBe(PURPLE_FLOOR);
    let afterTurn: string | undefined;
    sampleAfterTurn(engine, () => {
      afterTurn = sinkTile(engine);
    });
    expect(engine.attemptPlayerMove('E')).toBe(true);
    engine.tick();
    expect(afterTurn).toBe(PURPLE_FLOOR);
    expect(sinkTile(engine)).toBe(PURPLE_WALL);
  });
});

describe('a level that does not play in actor order', () => {
  it('settles the wires with the move itself, as before', () => {
    const engine = load('native');
    expect(engine.playsInActorOrder()).toBe(false);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    expect(sinkTile(engine)).toBe(PURPLE_FLOOR);
  });
});

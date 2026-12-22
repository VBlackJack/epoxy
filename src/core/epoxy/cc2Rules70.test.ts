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
 * CC2 rules 70: two black buttons wired to one sink act as an OR (the sink falls only while both are held, and rises once when
 * one is released), and a block at rest that takes a queued push holds its arrival like a main-pass step (Lexy decides and steps
 * in the same tic, game.js:1992-1994, 1703-1710).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { RuntimeEntity } from '../types';
import type { EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const BLACK_BUTTON = 'black_button';
const PURPLE_WALL = 'purple_wall';
const PURPLE_FLOOR = 'purple_floor';
const FIRST_BUTTON = { x: 3, y: ROOM_ROW };
const SECOND_BUTTON = { x: 4, y: ROOM_ROW };
const SINK = { x: 8, y: 3 };
const START_X = 2;
const SETTLE_TICKS = 4;
const MAX_TICKS = 40;

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;
const sinkTile = (engine: GameEngine): string => engine.getTerrain()[SINK.y][SINK.x];

/** Two black buttons next to each other, both wired to one purple wall; a dirt block rests on the second one. */
function loadChained(withBlock: boolean): GameEngine {
  const level = room({
    mode: 'cc2',
    startX: START_X,
    terrain: {
      [`${FIRST_BUTTON.x},${FIRST_BUTTON.y}`]: BLACK_BUTTON,
      [`${SECOND_BUTTON.x},${SECOND_BUTTON.y}`]: BLACK_BUTTON,
      [`${SINK.x},${SINK.y}`]: PURPLE_WALL
    },
    entities: withBlock ? [{ type: 'dirt_block', x: SECOND_BUTTON.x, y: SECOND_BUTTON.y, dir: 'E' }] : []
  });
  const engine = new GameEngine();
  engine.loadLevel({
    ...level,
    signalLinks: [
      { fromX: FIRST_BUTTON.x, fromY: FIRST_BUTTON.y, toX: SINK.x, toY: SINK.y },
      { fromX: SECOND_BUTTON.x, fromY: SECOND_BUTTON.y, toX: SINK.x, toY: SINK.y }
    ]
  });
  return engine;
}

/** Ticks until the player can move again. */
function settle(engine: GameEngine): void {
  for (let waited = 0; engine.getPlayer().moveCooldown !== 0; waited++) {
    if (waited > MAX_TICKS) throw new Error('the player never became able to move');
    engine.tick();
  }
}

describe('two chained black buttons on one sink', () => {
  it('gives no edge for one held, falls with both held, and rises exactly once when one is released', () => {
    const engine = loadChained(true);
    const history: string[] = [];
    const run = (ticks: number): void => {
      for (let i = 0; i < ticks; i++) {
        engine.tick();
        history.push(sinkTile(engine));
      }
    };
    // The block holds the second button: the first one is free and still powers the sink.
    run(SETTLE_TICKS);
    expect(history.every((tile) => tile === PURPLE_FLOOR)).toBe(true);
    // The player steps onto the first button: both are held, the sink falls.
    expect(engine.attemptPlayerMove('E')).toBe(true);
    history.length = 0;
    run(SETTLE_TICKS);
    settle(engine);
    expect(engine.getPlayer().x).toBe(FIRST_BUTTON.x);
    // A black button emits one wire phase after it reads (rules 76): the step is read at the frame the player is at rest, emitted a phase later.
    expect(sinkTile(engine)).toBe(PURPLE_FLOOR);
    engine.tick();
    expect(sinkTile(engine)).toBe(PURPLE_WALL);
    // He steps back: the first button powers the sink again, one rising edge.
    history.length = 0;
    expect(engine.attemptPlayerMove('W')).toBe(true);
    run(SETTLE_TICKS);
    const edges = history.filter((tile, i) => tile === PURPLE_FLOOR && (i === 0 ? PURPLE_WALL : history[i - 1]) === PURPLE_WALL);
    expect(edges).toHaveLength(1);
    expect(sinkTile(engine)).toBe(PURPLE_FLOOR);
  });
});

const BLOCK_X = 5;
const WALL_X = BLOCK_X + 1;
const ICE_X = 3;
const BLOCK_TYPE = 'dirt_block';
/** A plain step started in frame 2 ends 11 frames later: 4 ticks of wait, in frame 1. */
const HELD_WAIT_TICKS = 4;
const HELD_FRAME = 1;

const blockOf = (engine: GameEngine): RuntimeEntity => world(engine).entities.find((e) => e.type === BLOCK_TYPE) as RuntimeEntity;

/** A dirt block on an east force floor, jammed against a wall, holding a queued push to the south onto plain floor. */
function loadJammed(mode: RoomMode): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode,
      startX: START_X,
      terrain: { [`${BLOCK_X},${ROOM_ROW}`]: 'force_e', [`${WALL_X},${ROOM_ROW}`]: 'wall' },
      entities: [{ type: BLOCK_TYPE, x: BLOCK_X, y: ROOM_ROW, dir: 'E' }]
    })
  );
  // At rest, its last move having landed it on the force floor (the jammed case of the player's decision), not drifting.
  const block = blockOf(engine);
  block.isSliding = false;
  block.cooldownTicks = 0;
  block.cc2SlideArrived = true;
  delete block.cc2SlideFrame;
  delete block.cc2SlideDue;
  block.cc2PendingPush = 'S';
  return engine;
}

describe('a resting block that takes a queued push holds its arrival', () => {
  it('waits for frame 1 of the fourth tick after, like a main-pass step', () => {
    const engine = loadJammed('cc2');
    engine.tick();
    const block = blockOf(engine);
    expect({ x: block.x, y: block.y }).toEqual({ x: BLOCK_X, y: ROOM_ROW + 1 });
    expect(block.cc2PendingPush).toBeUndefined();
    expect(block.arrivalTicks).toBeDefined();
    expect(block.cc2ArrivalWait).toBe(HELD_WAIT_TICKS);
    expect(block.cc2ArrivalFrame).toBe(HELD_FRAME);
    for (let i = 0; i < HELD_WAIT_TICKS; i++) engine.tick();
    expect(block.arrivalTicks).toBeUndefined();
    expect(block.cc2ArrivalWait).toBeUndefined();
  });

  it('holds a push queued on a sliding block once, not twice', () => {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode: 'cc2',
        startX: START_X,
        terrain: { [`${ICE_X},${ROOM_ROW}`]: 'ice' },
        entities: [{ type: BLOCK_TYPE, x: ICE_X, y: ROOM_ROW, dir: 'N' }]
      })
    );
    settle(engine);
    const block = blockOf(engine);
    block.isSliding = true;
    block.cooldownTicks = 0;
    block.cc2PendingPush = 'E';
    engine.tick();
    expect(block.x).toBe(ICE_X + 1);
    expect(block.cc2ArrivalWait).toBe(HELD_WAIT_TICKS);
    expect(block.cc2ArrivalFrame).toBe(HELD_FRAME);
  });

  it('holds nothing when the queued push is refused by a wall ahead', () => {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode: 'cc2',
        startX: START_X,
        terrain: { [`${BLOCK_X},${ROOM_ROW}`]: 'force_e', [`${WALL_X},${ROOM_ROW}`]: 'wall', [`${BLOCK_X},${ROOM_ROW + 1}`]: 'wall' },
        entities: [{ type: BLOCK_TYPE, x: BLOCK_X, y: ROOM_ROW, dir: 'E' }]
      })
    );
    const block = blockOf(engine);
    block.isSliding = false;
    block.cooldownTicks = 0;
    block.cc2SlideArrived = true;
    delete block.cc2SlideFrame;
    delete block.cc2SlideDue;
    block.cc2PendingPush = 'S';
    engine.tick();
    expect({ x: block.x, y: block.y }).toEqual({ x: BLOCK_X, y: ROOM_ROW });
    expect(block.cc2ArrivalWait).toBeUndefined();
  });

  it('leaves the native, classic and CC3D-pace levels as they were', () => {
    for (const mode of ['cc', 'native'] as const) {
      const engine = loadJammed(mode);
      engine.tick();
      const block = blockOf(engine);
      expect(block.cc2ArrivalWait, mode).toBeUndefined();
      expect(block.cc2ArrivalFrame, mode).toBeUndefined();
    }
    const paced = loadJammed('cc2');
    world(paced).cc3dPace = true;
    // Play is begun: on a converted CC3D level nothing acts before the first step.
    paced.beginPlayForTests();
    paced.tick();
    const block = blockOf(paced);
    expect(block.cc2ArrivalWait).toBeUndefined();
    expect(block.cc2ArrivalFrame).toBeUndefined();
  });
});

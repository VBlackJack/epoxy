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
 * CC2 rules 67 (CC2LP1 179):
 * - the gray button press of the controlled player waits for his slot in frame 1 as the red one does (Lexy step_on_cell in his own
 *   action, game.js 2358, do_gray_button 2928);
 * - a block cannot be pushed while its own arrival press runs (Lexy _being_pushed, game.js 2356-2358, checked at 1944);
 * - his push of a block sliding on ice between two steps is queued as a pending push (Lexy must_pending_push, game.js 1985).
 * Epoxy rules, the classic flavour and the CC3D pace keep the old behaviour.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { playMove } from '../../test/cc2Play';
import { GameEngine } from '../GameEngine';
import type { EpoxyContext, EpoxyWorld } from './epoxyWorld';
import { attemptPushBlock, settleBlockArrival } from './epoxyBlocks';
import { decisionPush, deferPlayerClonePress } from './epoxyPlayer';

beforeEach(() => {
  loadTestConfigs();
});

const PLAYER_X = 2;
const BUTTON_X = 3;
const WALL_X = 4;
const WALL_Y = ROOM_ROW - 1;
const BLOCK = 'ice_block';
const BLOCK_X = 3;
const SECOND_BLOCK_X = 8;
const SLIDE_COOLDOWN_TICKS = 2;
const MAX_TICKS = 40;
const GRAY_ACTION = 'pulse_wired_area';

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;
const contextOf = (engine: GameEngine): EpoxyContext => (engine as unknown as { ctx: EpoxyContext }).ctx;

function settle(engine: GameEngine): void {
  for (let waited = 0; engine.getPlayer().moveCooldown !== 0; waited++) {
    if (waited > MAX_TICKS) throw new Error('the player never became able to move');
    engine.tick();
  }
}

describe('gray button press of the player', () => {
  function loadGray(mode: RoomMode): GameEngine {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode,
        startX: PLAYER_X,
        terrain: { [`${BUTTON_X},${ROOM_ROW}`]: 'button_gray_area', [`${WALL_X},${WALL_Y}`]: 'toggle_wall_closed' }
      })
    );
    settle(engine);
    return engine;
  }
  const wallOf = (engine: GameEngine): string => engine.getTerrain()[WALL_Y][WALL_X];

  it('waits for his frame-1 slot of the next tick on the CC2 engine', () => {
    const engine = loadGray('cc2');
    expect(playMove(engine, 'E').accepted).toBe(true);
    let guard = 0;
    while (engine.getPlayer().moveCooldown > 0 && guard++ < MAX_TICKS) engine.tick();
    // The step has ended and nothing has acted yet.
    expect(wallOf(engine)).toBe('toggle_wall_closed');
    engine.attemptPlayerMove('N');
    engine.flushPendingStepEnd();
    // The flush no longer fires it: the press waits for the pre-pass of the tick.
    expect(wallOf(engine)).toBe('toggle_wall_closed');
    engine.tick();
    expect(wallOf(engine)).toBe('toggle_wall_open');
  });

  it('is deferred for the gray button alone, and not on the CC3D pace nor off the CC2 engine', () => {
    const engine = loadGray('cc2');
    const w = world(engine);
    expect(deferPlayerClonePress(w, w.player, GRAY_ACTION)).toBe(true);
    expect(deferPlayerClonePress(w, w.player, 'toggle_green')).toBe(false);
    w.cc3dPace = true;
    expect(deferPlayerClonePress(w, w.player, GRAY_ACTION)).toBe(false);
    for (const mode of ['cc', 'native'] as const) {
      const other = world(loadGray(mode));
      expect(deferPlayerClonePress(other, other.player, GRAY_ACTION)).toBe(false);
    }
  });

  it('presses at the step start off the CC2 engine, as before', () => {
    const engine = loadGray('native');
    engine.attemptPlayerMove('E');
    expect(wallOf(engine)).toBe('toggle_wall_open');
  });
});

describe('a block pressing a button', () => {
  function loadBlocks(mode: RoomMode): GameEngine {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode,
        terrain: { [`${BLOCK_X},${ROOM_ROW}`]: 'button_gray_area', [`${SECOND_BLOCK_X},${ROOM_ROW}`]: 'button_gray_area' },
        entities: [
          { type: BLOCK, x: BLOCK_X, y: ROOM_ROW, dir: 'E' },
          { type: BLOCK, x: SECOND_BLOCK_X, y: ROOM_ROW, dir: 'E' }
        ]
      })
    );
    settle(engine);
    return engine;
  }
  const blocksOf = (engine: GameEngine) => world(engine).entities.filter((e) => e.type === BLOCK);

  /** Settles the first block onto its button while the press tries to push it east, and returns what the push did. */
  function pushDuringPress(mode: RoomMode): { pushed: boolean; during: number | undefined; after: number | undefined } {
    const engine = loadBlocks(mode);
    const ctx = contextOf(engine);
    const [block] = blocksOf(engine);
    let pushed = false;
    let during: number | undefined;
    ctx.triggerButton = () => {
      during = world(engine).cc2PressingBlockUid;
      pushed = attemptPushBlock(ctx, block, 'E');
      return true;
    };
    settleBlockArrival(ctx, block, 'E', false);
    return { pushed, during, after: world(engine).cc2PressingBlockUid };
  }

  it('cannot be pushed by the output of its own press on the CC2 engine, and the guard is gone after', () => {
    const engine = loadBlocks('cc2');
    const [block] = blocksOf(engine);
    const result = pushDuringPress('cc2');
    expect(result.pushed).toBe(false);
    expect(result.during).toBe(block.uid);
    expect(result.after).toBeUndefined();
    // Outside the press the same push goes through.
    expect(attemptPushBlock(contextOf(engine), block, 'E')).toBe(true);
  });

  it('keeps the outer guard when a nested arrival presses a second button, and clears it at the end', () => {
    const engine = loadBlocks('cc2');
    const ctx = contextOf(engine);
    const [outer, inner] = blocksOf(engine);
    const seen: Array<number | undefined> = [];
    let nested = false;
    ctx.triggerButton = () => {
      seen.push(world(engine).cc2PressingBlockUid);
      if (nested) return true;
      nested = true;
      settleBlockArrival(ctx, inner, 'E', false);
      seen.push(world(engine).cc2PressingBlockUid);
      return true;
    };
    settleBlockArrival(ctx, outer, 'E', false);
    expect(seen).toEqual([outer.uid, inner.uid, outer.uid]);
    expect(world(engine).cc2PressingBlockUid).toBeUndefined();
  });

  it('clears the guard when the press throws', () => {
    const engine = loadBlocks('cc2');
    const ctx = contextOf(engine);
    const [block] = blocksOf(engine);
    ctx.triggerButton = () => {
      throw new Error('press failed');
    };
    expect(() => settleBlockArrival(ctx, block, 'E', false)).toThrow('press failed');
    expect(world(engine).cc2PressingBlockUid).toBeUndefined();
  });

  it('keeps the old behaviour on the native engine, the classic flavour and the CC3D pace', () => {
    for (const mode of ['native', 'cc'] as const) {
      const result = pushDuringPress(mode);
      expect(result.during).toBeUndefined();
      expect(result.after).toBeUndefined();
    }
    const engine = loadBlocks('cc2');
    world(engine).cc3dPace = true;
    const ctx = contextOf(engine);
    const [block] = blocksOf(engine);
    let during: number | undefined = -1;
    ctx.triggerButton = () => {
      during = world(engine).cc2PressingBlockUid;
      return true;
    };
    settleBlockArrival(ctx, block, 'E', false);
    expect(during).toBeUndefined();
  });
});

describe('a push onto a block sliding on ice between two steps', () => {
  function loadIce(mode: RoomMode): GameEngine {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode,
        terrain: { [`${BLOCK_X},${ROOM_ROW}`]: 'ice' },
        entities: [{ type: BLOCK, x: BLOCK_X, y: ROOM_ROW, dir: 'N' }]
      })
    );
    settle(engine);
    return engine;
  }
  const blockOf = (engine: GameEngine) => world(engine).entities.find((e) => e.type === BLOCK)!;

  function slide(engine: GameEngine) {
    const block = blockOf(engine);
    block.isSliding = true;
    block.cooldownTicks = SLIDE_COOLDOWN_TICKS;
    return block;
  }

  it('is queued, not pushed, and turns the block when its cooldown reaches 0', () => {
    const engine = loadIce('cc2');
    const block = slide(engine);
    const moving = new Set<number>();
    decisionPush(contextOf(engine), ['E'], moving);
    expect(block.x).toBe(BLOCK_X);
    expect(block.cc2PendingPush).toBe('E');
    expect(moving.has(block.uid)).toBe(true);
    // The pending push is kept while the cooldown runs, then turns the next move east instead of north.
    let guard = 0;
    while (block.cc2PendingPush !== undefined && guard++ < MAX_TICKS) {
      expect(block.x).toBe(BLOCK_X);
      engine.tick();
    }
    expect(block.cc2PendingPush).toBeUndefined();
    for (guard = 0; block.x === BLOCK_X && guard < MAX_TICKS; guard++) engine.tick();
    expect(block.x).toBeGreaterThan(BLOCK_X);
    expect(block.y).toBe(ROOM_ROW);
  });

  it('is not queued for a block that arrives, nor for one at rest', () => {
    const engine = loadIce('cc2');
    const block = slide(engine);
    block.arrivalTicks = 3;
    decisionPush(contextOf(engine), ['E'], new Set<number>());
    expect(block.cc2PendingPush).toBeUndefined();
    const rest = loadIce('cc2');
    decisionPush(contextOf(rest), ['E'], new Set<number>());
    expect(blockOf(rest).cc2PendingPush).toBeUndefined();
    expect(blockOf(rest).x).toBeGreaterThan(BLOCK_X);
  });

  it('queues nothing on the native engine, the classic flavour and the CC3D pace', () => {
    for (const mode of ['native', 'cc'] as const) {
      const engine = loadIce(mode);
      const block = slide(engine);
      decisionPush(contextOf(engine), ['E'], new Set<number>());
      expect(block.cc2PendingPush).toBeUndefined();
    }
    const engine = loadIce('cc2');
    world(engine).cc3dPace = true;
    const block = slide(engine);
    decisionPush(contextOf(engine), ['E'], new Set<number>());
    expect(block.cc2PendingPush).toBeUndefined();
  });
});

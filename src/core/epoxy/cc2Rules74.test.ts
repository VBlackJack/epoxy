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
 * CC2 rules 74: on the CC2 engine the hook pulls a block on a successful step, a forced one included (ice, force floor, pad exit:
 * Lexy check_movement, game.js:2122-2142; a step that pushes a block does not pull yet), and a trailing block that slides with its movement cooldown spent holds the hooked player
 * back no more (the hold-back tests only the cooldown, game.js:2127-2132). Native, classic and CC3D-pace levels keep their rules.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { idleTicks, playMove } from '../../test/cc2Play';
import { CC2_TEST_RECORD, ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { EntityPlacement, RuntimeEntity } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const key = (x: number): string => `${x},${ROOM_ROW}`;
const DIRT = (x: number): EntityPlacement => ({ type: 'dirt_block', x, y: ROOM_ROW, dir: 'E' });
const SETTLE_TICKS = 40;

interface Options {
  mode?: RoomMode;
  startX: number;
  dir?: 'E' | 'W';
  terrain: Record<string, string>;
  blocks: number[];
  hook?: boolean;
  paced?: boolean;
}

function load(o: Options): GameEngine {
  const base = room({
    mode: o.mode ?? 'cc2',
    startX: o.startX,
    dir: o.dir,
    terrain: o.terrain,
    entities: o.blocks.map(DIRT)
  });
  const level = { ...base, cc2: base.cc2 ?? CC2_TEST_RECORD };
  const engine = new GameEngine();
  engine.loadLevel(o.mode === 'cc' || o.mode === 'native' ? base : level);
  if (o.paced === true) (engine as unknown as { w: { cc3dPace: boolean } }).w.cc3dPace = true;
  if (o.hook !== false) engine.getPlayer().boots.add('boots_pull');
  return engine;
}

const blocks = (engine: GameEngine): number[] => engine.getEntities().map((e) => e.x).sort((a, b) => a - b);
const playerX = (engine: GameEngine): number => engine.getPlayer().x;

/** Ticks until the player has left `fromX` (a forced step is taken on its own), returning the blocks of that moment. */
function blocksOnceLeft(engine: GameEngine, fromX: number): number[] {
  for (let waited = 0; playerX(engine) === fromX; waited++) {
    if (waited > SETTLE_TICKS) throw new Error('the player never left the cell');
    engine.tick();
  }
  return blocks(engine);
}

/** East: a force floor under him at the start, a block behind him. West: the mirror image. */
const FORCE = {
  E: { startX: 3, terrain: { [key(3)]: 'force_e' }, block: 2, left: 3, pulledTo: 3, unpulled: 2 },
  W: { startX: 9, terrain: { [key(9)]: 'force_w' }, block: 10, left: 9, pulledTo: 9, unpulled: 10 }
} as const;

function forceLoad(dir: 'E' | 'W', extra: Partial<Options> = {}): GameEngine {
  const f = FORCE[dir];
  return load({ startX: f.startX, dir, terrain: f.terrain, blocks: [f.block], ...extra });
}

describe('the hook on a step forced by a force floor', () => {
  it('pulls the block behind him, eastward and westward', () => {
    for (const dir of ['E', 'W'] as const) {
      const f = FORCE[dir];
      expect(blocksOnceLeft(forceLoad(dir), f.left), dir).toEqual([f.pulledTo]);
    }
  });

  it('pulls the same whatever the order the blocks are listed in', () => {
    const far = 2;
    const west = FORCE.W;
    const orders = [[west.block, far], [far, west.block]];
    for (const order of orders) {
      const engine = load({ startX: west.startX, dir: 'W', terrain: west.terrain, blocks: order });
      expect(blocksOnceLeft(engine, west.left), order.join()).toEqual([far, west.pulledTo]);
    }
  });

  it('leaves the block where it is without the hook', () => {
    for (const dir of ['E', 'W'] as const) {
      const f = FORCE[dir];
      expect(blocksOnceLeft(forceLoad(dir, { hook: false }), f.left), dir).toEqual([f.unpulled]);
    }
  });

  it('pulls a block off a brown button too', () => {
    const f = FORCE.E;
    const engine = load({ startX: f.startX, terrain: { ...f.terrain, [key(f.block)]: 'button_brown' }, blocks: [f.block] });
    expect(blocksOnceLeft(engine, f.left)).toEqual([f.pulledTo]);
  });
});

describe('the hook on a step forced by ice', () => {
  const ICE = { startX: 2, terrain: { [key(3)]: 'ice' }, blocks: [1] };

  it('pulls the block behind him on the slide step after his own step', () => {
    const engine = load(ICE);
    engine.attemptPlayerMove('E');
    expect(blocksOnceLeft(engine, ICE.startX)).toEqual([2]);
    expect(blocksOnceLeft(engine, 3)).toEqual([3]);
  });

  it('leaves the block where it is without the hook, his own step included', () => {
    const engine = load({ ...ICE, hook: false });
    engine.attemptPlayerMove('E');
    blocksOnceLeft(engine, ICE.startX);
    expect(blocksOnceLeft(engine, 3)).toEqual([1]);
  });

  it('pulls nothing on the slide step of a native, classic or CC3D-pace level (his own step still does)', () => {
    for (const extra of [{ mode: 'native' }, { mode: 'cc' }, { paced: true }] as Partial<Options>[]) {
      const engine = load({ ...ICE, ...extra });
      engine.attemptPlayerMove('E');
      blocksOnceLeft(engine, ICE.startX);
      expect(blocksOnceLeft(engine, 3), JSON.stringify(extra)).toEqual([2]);
    }
  });

  it('undo restores the state before the pull', () => {
    const engine = load(ICE);
    playMove(engine, 'E');
    idleTicks(engine, SETTLE_TICKS);
    expect(blocks(engine)).not.toEqual([1]);
    expect(engine.undo()).toBe(true);
    expect(blocks(engine)).toEqual([1]);
    expect(playerX(engine)).toBe(ICE.startX);
  });
});

describe('the hook on a pad exit', () => {
  it('pulls the block behind him on the forced exit step, eastward and westward', () => {
    const east = load({ startX: 2, terrain: { [key(3)]: 'teleport_blue' }, blocks: [1] });
    playMove(east, 'E');
    idleTicks(east, SETTLE_TICKS);
    expect([playerX(east), ...blocks(east)]).toEqual([4, 3]);
    const west = load({ startX: 9, dir: 'W', terrain: { [key(8)]: 'teleport_blue' }, blocks: [10] });
    playMove(west, 'W');
    idleTicks(west, SETTLE_TICKS);
    expect([playerX(west), ...blocks(west)]).toEqual([7, 8]);
  });

  it('leaves the block where it is without the hook, the pad entry included', () => {
    const engine = load({ startX: 2, terrain: { [key(3)]: 'teleport_blue' }, blocks: [1], hook: false });
    playMove(engine, 'E');
    idleTicks(engine, SETTLE_TICKS);
    expect([playerX(engine), ...blocks(engine)]).toEqual([4, 1]);
  });

  it('pulls a block off a brown button, and nothing on a native, classic or CC3D-pace level past the pad', () => {
    const brown = load({ startX: 2, terrain: { [key(3)]: 'teleport_blue', [key(1)]: 'button_brown' }, blocks: [1] });
    playMove(brown, 'E');
    idleTicks(brown, SETTLE_TICKS);
    expect(blocks(brown)).toEqual([3]);
    for (const extra of [{ mode: 'native' }, { mode: 'cc' }, { paced: true }] as Partial<Options>[]) {
      const engine = load({ startX: 2, terrain: { [key(3)]: 'teleport_blue' }, blocks: [1], ...extra });
      playMove(engine, 'E');
      idleTicks(engine, SETTLE_TICKS);
      expect(blocks(engine), JSON.stringify(extra)).not.toContain(3);
    }
  });
});

describe('a trailing block that slides with its cooldown spent', () => {
  // He holds the hook and steps east with a block west of him. The state set by hand (sliding, cooldown spent) occurs on ice or a force
  // floor between two slide steps, not at rest on plain floor; the floor here only keeps the scene simple. That block is loaded before
  // him, so in the pass it has not had its turn yet when he decides: the flags set by hand are the ones he reads.
  const START_X = 5;
  const BLOCK_X = 4;

  function step(setup: (block: RuntimeEntity) => void): { moved: boolean; x: number } {
    const engine = load({ startX: START_X, terrain: {}, blocks: [BLOCK_X] });
    setup(engine.getEntities()[0]);
    const played = playMove(engine, 'E');
    return { moved: played.moved, x: playerX(engine) };
  }

  it('does not hold him back', () => {
    const result = step((b) => {
      b.isSliding = true;
      b.cooldownTicks = 0;
      b.arrivalTicks = undefined;
    });
    expect(result).toEqual({ moved: true, x: START_X + 1 });
  });

  it('holds him back while it is in mid-step (cooldown above 0)', () => {
    const result = step((b) => {
      b.isSliding = true;
      b.cooldownTicks = 2;
      b.arrivalTicks = undefined;
    });
    expect(result).toEqual({ moved: false, x: START_X });
  });

  it('holds him back while its arrival is under way', () => {
    const result = step((b) => {
      b.isSliding = true;
      b.cooldownTicks = 0;
      b.arrivalTicks = 2;
    });
    expect(result).toEqual({ moved: false, x: START_X });
  });
});

describe('a block hooked by a step of the pre-pass', () => {
  // Two players: no actor order, the forced step of the controlled player is made at the end of a tick, before the next pass. A block
  // listed after him has not had its turn in that pass yet, so it takes the pull inside the next tick (Lexy pending_push, game.js:1703).
  const terrain = { [key(9)]: 'force_w', [key(8)]: 'force_w' };

  function twoPlayers(): GameEngine {
    const base = room({ mode: 'cc2', startX: 9, dir: 'W', terrain, entities: [DIRT(10)] });
    const engine = new GameEngine();
    engine.loadLevel({
      ...base,
      cc2: base.cc2 ?? CC2_TEST_RECORD,
      extraPlayers: [{ x: 8, y: ROOM_ROW, dir: 'W', character: 'chip' }]
    });
    engine.getPlayer().boots.add('boots_pull');
    return engine;
  }

  it('moves a block listed after him on the next tick, not the one after', () => {
    const engine = twoPlayers();
    engine.tick();
    expect([playerX(engine), ...blocks(engine)]).toEqual([8, 10]);
    engine.tick();
    expect(blocks(engine)).toEqual([9]);
  });
});

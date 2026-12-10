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
 * CC2 rules 73: a player whose jump on a blue or green pad finds no exit still walks off the pad in the direction he entered it
 * (Lexy attempt_teleport sets the slide whether or not it jumped, game.js:2437-2454); a blocked exit is one attempt, after which he
 * rests on the pad, free. The hook also pulls a block when the player steps onto a teleporter (Lexy's pull never looks at the
 * destination tile, game.js:2122-2142). Native, classic and CC3D-pace levels keep their rules.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { idleTicks, playMove } from '../../test/cc2Play';
import { CC2_TEST_RECORD, ROOM_ROW, ROOM_SIZE, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { EntityPlacement } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const START_X = 2;
const PAD = { x: 3, y: ROOM_ROW };
const OUT = { x: PAD.x + 1, y: ROOM_ROW };
const BLOCK_CELL = { x: 1, y: ROOM_ROW };
const SETTLE_TICKS = 12;
const MAX_WAIT_TICKS = 40;
const cell = (c: { x: number; y: number }): number => c.y * ROOM_SIZE + c.x;
const key = (c: { x: number; y: number }): string => `${c.x},${c.y}`;
const DIRT = (c: { x: number; y: number }): EntityPlacement => ({ type: 'dirt_block', x: c.x, y: c.y, dir: 'E' });
const FAR_BLOCK = DIRT({ x: 9, y: 2 });

interface Options {
  mode?: RoomMode;
  pad?: string;
  terrain?: Record<string, string>;
  entities?: EntityPlacement[];
  nets?: number[][];
  paced?: boolean;
  boots?: boolean;
}

function load(opts: Options = {}): GameEngine {
  const base = room({
    mode: opts.mode ?? 'cc2',
    startX: START_X,
    terrain: { [key(PAD)]: opts.pad ?? 'teleport_blue', ...opts.terrain },
    entities: opts.entities ?? []
  });
  const level = opts.nets === undefined ? base : { ...base, cc2: { ...(base.cc2 ?? CC2_TEST_RECORD), teleportNets: opts.nets } };
  const engine = new GameEngine();
  engine.loadLevel(level);
  if (opts.paced === true) (engine as unknown as { w: { cc3dPace: boolean } }).w.cc3dPace = true;
  if (opts.boots === true) engine.getPlayer().boots.add('boots_pull');
  return engine;
}

/** Steps east onto the pad and lets the jump and the exit settle. */
function enter(engine: GameEngine): void {
  expect(playMove(engine, 'E').moved).toBe(true);
  idleTicks(engine, SETTLE_TICKS);
}

const where = (engine: GameEngine): { x: number; y: number } => ({ x: engine.getPlayer().x, y: engine.getPlayer().y });
const blocks = (engine: GameEngine): number[] => engine.getEntities().map((e) => e.x);

/** Ticks until the player holds a forced exit, returning the engine key of that moment. */
function keyWhilePending(engine: GameEngine): string {
  for (let waited = 0; engine.getPlayer().teleportExit === undefined; waited++) {
    if (waited > MAX_WAIT_TICKS) throw new Error('no forced exit was ever pending');
    engine.tick();
  }
  return engine.getRuntimeKeyExtra();
}

describe('a jump that finds no exit', () => {
  it('lets a lone unwired blue pad walk him out the far side', () => {
    const engine = load();
    enter(engine);
    expect(where(engine)).toEqual(OUT);
  });

  it('lets a lone wired blue pad walk him out the far side', () => {
    const others = [{ x: 9, y: 2 }, { x: 9, y: 8 }];
    const engine = load({
      terrain: { [key(others[0])]: 'teleport_blue', [key(others[1])]: 'teleport_blue' },
      nets: [[cell(PAD)], others.map(cell)]
    });
    enter(engine);
    expect(where(engine)).toEqual(OUT);
  });

  it('lets a lone green pad walk him out the far side', () => {
    const engine = load({ pad: 'teleport_green' });
    enter(engine);
    expect(where(engine)).toEqual(OUT);
  });

  it('leaves a lone red pad as it was: it jumps onto itself and he leaves it', () => {
    for (const pad of ['teleport_red_cc2', 'teleport_red_cc2_off']) {
      const engine = load({ pad });
      enter(engine);
      expect(where(engine), pad).toEqual(OUT);
    }
  });

  it('makes one attempt when the exit is blocked: he stays on the pad, then is free to move', () => {
    const engine = load({ terrain: { [key(OUT)]: 'wall' } });
    enter(engine);
    expect(where(engine)).toEqual(PAD);
    expect(engine.getPlayer().teleportExit).toBeUndefined();
    expect(playMove(engine, 'N').moved).toBe(true);
    idleTicks(engine, SETTLE_TICKS);
    expect(where(engine)).toEqual({ x: PAD.x, y: PAD.y - 1 });
  });

  it('pushes a block standing at the exit on his way out', () => {
    const engine = load({ entities: [DIRT(OUT)] });
    enter(engine);
    expect(where(engine)).toEqual(OUT);
    expect(blocks(engine)).toEqual([OUT.x + 1]);
  });

  it('is undone with the step that entered the pad', () => {
    const engine = load();
    expect(playMove(engine, 'E').moved).toBe(true);
    keyWhilePending(engine);
    expect(engine.getPlayer().teleportExit).toBe('E');
    expect(engine.undo()).toBe(true);
    expect(where(engine)).toEqual({ x: START_X, y: ROOM_ROW });
    expect(engine.getPlayer().teleportExit).toBeUndefined();
    idleTicks(engine, SETTLE_TICKS);
    expect(where(engine)).toEqual({ x: START_X, y: ROOM_ROW });
  });

  it('tells a pending exit from a free rest on the same pad in the state key', () => {
    const engine = load({ terrain: { [key(OUT)]: 'wall' } });
    expect(playMove(engine, 'E').moved).toBe(true);
    const pending = keyWhilePending(engine);
    expect(pending).toContain('X0E');
    idleTicks(engine, SETTLE_TICKS);
    expect(where(engine)).toEqual(PAD);
    const resting = engine.getRuntimeKeyExtra();
    expect(resting).not.toContain('X');
    expect(resting).not.toBe(pending);
  });

  it('leaves the lone pad of a native, classic or CC3D-pace level as it was: he stays on it', () => {
    for (const options of [{ mode: 'native' }, { mode: 'cc' }, { paced: true }] as Options[]) {
      const engine = load(options);
      enter(engine);
      expect(where(engine), JSON.stringify(options)).toEqual(PAD);
    }
  });
});

describe('the hook onto a teleporter', () => {
  const pulled = (pad: string, entities: EntityPlacement[], terrain: Record<string, string> = {}): number[] => {
    const engine = load({ pad, entities, terrain, boots: true });
    enter(engine);
    return blocks(engine);
  };

  it('pulls the block behind him when he steps onto a blue, a red, an inactive red or a green pad', () => {
    for (const pad of ['teleport_blue', 'teleport_red_cc2', 'teleport_red_cc2_off', 'teleport_green']) {
      expect(pulled(pad, [DIRT(BLOCK_CELL), FAR_BLOCK]), pad).toEqual([START_X, FAR_BLOCK.x]);
    }
  });

  it('pulls it whether the block is listed before or after the player', () => {
    expect(pulled('teleport_blue', [FAR_BLOCK, DIRT(BLOCK_CELL)])).toEqual([FAR_BLOCK.x, START_X]);
    expect(pulled('teleport_blue', [DIRT(BLOCK_CELL), FAR_BLOCK])).toEqual([START_X, FAR_BLOCK.x]);
  });

  it('pulls a block off a brown button', () => {
    expect(pulled('teleport_blue', [DIRT(BLOCK_CELL)], { [key(BLOCK_CELL)]: 'button_brown' })).toEqual([START_X]);
  });

  it('still pulls onto plain floor', () => {
    expect(pulled('floor', [DIRT(BLOCK_CELL)])).toEqual([START_X]);
  });

  it('leaves the block where it was on a native, classic or CC3D-pace level', () => {
    for (const options of [{ mode: 'native' }, { mode: 'cc' }, { paced: true }] as Options[]) {
      const engine = load({ ...options, entities: [DIRT(BLOCK_CELL)], boots: true });
      enter(engine);
      expect(blocks(engine), JSON.stringify(options)).toEqual([BLOCK_CELL.x]);
    }
  });
});

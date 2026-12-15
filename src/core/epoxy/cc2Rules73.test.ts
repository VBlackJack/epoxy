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
 * CC2 rules 73: a player whose jump on a blue pad finds no exit still walks off the pad in the direction he entered it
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
const GREEN = 'teleport_random';

interface Options {
  mode?: RoomMode;
  pad?: string;
  terrain?: Record<string, string>;
  entities?: EntityPlacement[];
  nets?: number[][];
  paced?: boolean;
  boots?: boolean;
  startX?: number;
  dir?: 'E' | 'W';
}

function load(opts: Options = {}): GameEngine {
  const base = room({
    mode: opts.mode ?? 'cc2',
    startX: opts.startX ?? START_X,
    dir: opts.dir,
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

/**
 * The tics after the one that played the step onto the pad, up to the last of them: the jump is not made yet (it is made in his slot of the
 * frame after the step ended, Lexy attempt_teleport from do_actor_idle, game.js:1346-1373), so the pad holds him with the jump pending, and
 * the engine key of that moment tells it (the arrival record `ca0:-:-:3.5E`). Lexy (steam-strict), the same room: on the pad through call 4.
 */
const PENDING_JUMP_TICKS = 3;
const PENDING_JUMP_KEY = 'ca0:-:-:3.5E';

/** Plays the tics up to the last one the jump is pending in, returning the engine key of that moment. */
function keyWhilePending(engine: GameEngine): string {
  idleTicks(engine, PENDING_JUMP_TICKS);
  expect(engine.getPlayer().teleportExit).toBeUndefined();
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

  // A CC2 import maps its green pad to teleport_random (cc2Mapping.ts), not to the native teleport_green.
  it('leaves a lone green pad (teleport_random) as it was: he walks out the far side', () => {
    const engine = load({ pad: GREEN });
    enter(engine);
    expect(where(engine)).toEqual(OUT);
  });

  it('leaves a green pad (teleport_random) whose exits are closed as it was: he stays on it (rules 73 changes nothing there)', () => {
    const closed = { [key(OUT)]: 'wall', [key({ x: PAD.x, y: PAD.y - 1 })]: 'wall', [key({ x: PAD.x, y: PAD.y + 1 })]: 'wall' };
    const engine = load({ pad: GREEN, terrain: closed });
    enter(engine);
    expect(where(engine)).toEqual(PAD);
    expect(engine.getPlayer().teleportExit).toBeUndefined();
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

  it('kills him when the exit cell is deadly', () => {
    const engine = load({ terrain: { [key(OUT)]: 'fire' } });
    enter(engine);
    expect(engine.getPlayer().alive).toBe(false);
  });

  it('lets him slide onto a lone pad and walk off it', () => {
    const engine = load({ startX: 1, terrain: { [key({ x: 2, y: ROOM_ROW })]: 'ice' } });
    enter(engine);
    expect(where(engine)).toEqual(OUT);
  });

  it('is undone with the step that entered the pad', () => {
    const engine = load();
    expect(playMove(engine, 'E').moved).toBe(true);
    expect(keyWhilePending(engine)).toContain(PENDING_JUMP_KEY);
    expect(where(engine)).toEqual(PAD);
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
    expect(pending).toContain(PENDING_JUMP_KEY);
    idleTicks(engine, SETTLE_TICKS);
    expect(where(engine)).toEqual(PAD);
    const resting = engine.getRuntimeKeyExtra();
    expect(resting).not.toContain(PENDING_JUMP_KEY);
    expect(resting).not.toBe(pending);
  });

  // The failed jump writes the forced exit mark (the `X0E` part of the state key) and the exit step consumes it in the same tic, so the
  // mark is read at its assignment; once settled no `X` part is left and the pad holds him free.
  it('writes the forced exit mark when the jump finds no exit, and leaves no mark once settled', () => {
    const engine = load({ terrain: { [key(OUT)]: 'wall' } });
    const player = engine.getPlayer() as unknown as { teleportExit?: string };
    const written: (string | undefined)[] = [];
    let current = player.teleportExit;
    Object.defineProperty(player, 'teleportExit', {
      get: () => current,
      set: (value: string | undefined) => {
        written.push(value);
        current = value;
      },
      configurable: true
    });
    expect(playMove(engine, 'E').moved).toBe(true);
    expect(written).toEqual([]);
    idleTicks(engine, SETTLE_TICKS);
    expect(written).toContain('E');
    expect(where(engine)).toEqual(PAD);
    expect(engine.getPlayer().teleportExit).toBeUndefined();
    expect(engine.getRuntimeKeyExtra()).not.toContain('X');
  });

  it('tells a parked player with a pending exit from one at rest in the state key', () => {
    const base = room({ mode: 'cc2', startX: START_X });
    const engine = new GameEngine();
    engine.loadLevel({ ...base, extraPlayers: [{ x: 8, y: ROOM_ROW, dir: 'W' as const, character: 'chip' as const }] });
    const parked = (engine as unknown as { w: { parked: { teleportExit?: string }[] } }).w.parked[0];
    const resting = engine.getRuntimeKeyExtra();
    parked.teleportExit = 'E';
    const pending = engine.getRuntimeKeyExtra();
    expect(pending).not.toBe(resting);
    expect(pending).toContain(',eE');
    delete parked.teleportExit;
    expect(engine.getRuntimeKeyExtra()).toBe(resting);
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
  // The forced exit step pulls too since rules 74 (cc2Rules74.test.ts). These tests still read the block on the last tick he stands
  // on the pad, before that exit step, so they pin the pull of the step onto the pad alone.
  const WEST_PAD = { x: 7, y: ROOM_ROW };
  const WEST_BLOCK = { x: 9, y: ROOM_ROW };
  const WEST_START = 8;

  function pulledBeforeExit(engine: GameEngine, dir: 'E' | 'W', padX: number): number[] {
    expect(playMove(engine, dir).moved).toBe(true);
    let last = blocks(engine);
    for (let waited = 0; waited < MAX_WAIT_TICKS && engine.getPlayer().x === padX; waited++) {
      last = blocks(engine);
      engine.tick();
    }
    expect(engine.getPlayer().x).not.toBe(padX);
    return last;
  }

  const pulled = (pad: string, entities: EntityPlacement[], terrain: Record<string, string> = {}): number[] =>
    pulledBeforeExit(load({ pad, entities, terrain, boots: true }), 'E', PAD.x);

  it('pulls the block behind him when he steps onto a blue, a red, an inactive red or a green pad', () => {
    for (const pad of ['teleport_blue', 'teleport_red_cc2', 'teleport_red_cc2_off', GREEN]) {
      expect(pulled(pad, [DIRT(BLOCK_CELL), FAR_BLOCK]), pad).toEqual([START_X, FAR_BLOCK.x]);
    }
  });

  it('pulls it from either side of the pad: a block loaded before him, after him, or east of him walking west', () => {
    expect(pulled('teleport_blue', [FAR_BLOCK, DIRT(BLOCK_CELL)])).toEqual([FAR_BLOCK.x, START_X]);
    const west = load({
      startX: WEST_START,
      dir: 'W',
      boots: true,
      entities: [DIRT(WEST_BLOCK)],
      terrain: { [key(PAD)]: 'floor', [key(WEST_PAD)]: 'teleport_blue' }
    });
    expect(pulledBeforeExit(west, 'W', WEST_PAD.x)).toEqual([WEST_START]);
  });

  it('pulls a block off a brown button', () => {
    expect(pulled('teleport_blue', [DIRT(BLOCK_CELL)], { [key(BLOCK_CELL)]: 'button_brown' })).toEqual([START_X]);
  });

  it('still pulls onto plain floor', () => {
    const engine = load({ pad: 'floor', entities: [DIRT(BLOCK_CELL)], boots: true });
    enter(engine);
    expect(blocks(engine)).toEqual([START_X]);
  });

  it('leaves the block where it was on a native, classic or CC3D-pace level', () => {
    for (const options of [{ mode: 'native' }, { mode: 'cc' }, { paced: true }] as Options[]) {
      const engine = load({ ...options, entities: [DIRT(BLOCK_CELL)], boots: true });
      enter(engine);
      expect(blocks(engine), JSON.stringify(options)).toEqual([BLOCK_CELL.x]);
    }
  });
});

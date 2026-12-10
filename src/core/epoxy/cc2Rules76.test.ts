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
 * CC2 rules 76: on the CC2 engine a black button is pressed by an actor at rest only, and it is a two-bit register (Lexy, every wire
 * phase: emitting = next; next = not pressed, and the circuits read emitting, tiletypes.js 2415-2441, game.js 2626, 2657). It emits one
 * wire phase after it reads, and a button held at load emits on in frame 0 and off in frame 1. A step played in tick T is read at
 * T + 4 (frame 1) and emitted at frame 2. The CC3D pace, the native levels and the classic .DAT levels keep the direct reading.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { EpoxyContext } from './epoxyWorld';
import type { EntityPlacement, ExtraPlayerStart, SignalLink } from '../types';
import { cc2HiddenStateKey, type EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const BLACK_BUTTON = 'black_button';
const PURPLE_WALL = 'purple_wall';
const PURPLE_FLOOR = 'purple_floor';
const OR_GATE = 'signal_gate_or_cc2';
const CLONE_MACHINE = 'clone_machine';
const CLONE_TYPE = 'ice_block';
const HELD_TYPE = 'dirt_block';
const BUTTON = { x: 3, y: ROOM_ROW };
const SINK = { x: 8, y: 3 };
const GATE = { x: 5, y: 3 };
const CLONER = { x: 6, y: 8 };
const START_X = 2;
/** The tick (counted from the tick T of the step) after which the wall is up. */
const EMIT_TICK = 4;
const LOAD_TICKS = 6;
const WATCH_TICKS = 12;
const ONE_TICK = 1;
const MAX_UNDO_TICKS = 9;

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;
const sinkTile = (engine: GameEngine): string => engine.getTerrain()[SINK.y][SINK.x];
const cloneCount = (engine: GameEngine): number => engine.getEntities().filter((e) => e.type === CLONE_TYPE).length;

interface Scene {
  mode?: RoomMode;
  /** The CC3D pace flag. */
  paced?: boolean;
  /** An OR gate between the button and the wall. */
  gate?: boolean;
  startX?: number;
  extraPlayers?: ExtraPlayerStart[];
  entities?: EntityPlacement[];
  /** A cloner fed by the button instead of the wall. */
  cloner?: boolean;
}

function load(scene: Scene = {}): GameEngine {
  const terrain: Record<string, string> = { [`${BUTTON.x},${BUTTON.y}`]: BLACK_BUTTON };
  const links: SignalLink[] = [];
  const entities: EntityPlacement[] = [...(scene.entities ?? [])];
  if (scene.cloner === true) {
    terrain[`${CLONER.x},${CLONER.y}`] = CLONE_MACHINE;
    entities.push({ type: CLONE_TYPE, x: CLONER.x, y: CLONER.y, dir: 'E' });
    links.push({ fromX: BUTTON.x, fromY: BUTTON.y, toX: CLONER.x, toY: CLONER.y });
  } else {
    terrain[`${SINK.x},${SINK.y}`] = PURPLE_WALL;
    if (scene.gate === true) {
      terrain[`${GATE.x},${GATE.y}`] = OR_GATE;
      links.push({ fromX: BUTTON.x, fromY: BUTTON.y, toX: GATE.x, toY: GATE.y }, { fromX: GATE.x, fromY: GATE.y, toX: SINK.x, toY: SINK.y });
    } else {
      links.push({ fromX: BUTTON.x, fromY: BUTTON.y, toX: SINK.x, toY: SINK.y });
    }
  }
  const level = room({ mode: scene.mode ?? 'cc2', startX: scene.startX ?? START_X, terrain, entities });
  const engine = new GameEngine();
  engine.loadLevel({ ...level, signalLinks: links, ...(scene.extraPlayers !== undefined ? { extraPlayers: scene.extraPlayers } : {}) });
  if (scene.paced === true) world(engine).cc3dPace = true;
  return engine;
}

/** Plays `ticks` ticks and returns the wall after each. */
function watch(engine: GameEngine, ticks: number): string[] {
  const seen: string[] = [];
  for (let i = 0; i < ticks; i++) {
    engine.tick();
    seen.push(sinkTile(engine));
  }
  return seen;
}

/** Steps east onto the button in tick T, then returns the wall after T, T + 1, ... T + ticks - 1. */
function stepOn(engine: GameEngine, ticks: number): string[] {
  expect(engine.attemptPlayerMove('E')).toBe(true);
  return watch(engine, ticks);
}

describe('a black button read by an actor at rest', () => {
  it('emits at T + 4 for a step onto it, and the wall holds before', () => {
    const engine = load();
    watch(engine, LOAD_TICKS);
    expect(sinkTile(engine)).toBe(PURPLE_FLOOR);
    const seen = stepOn(engine, WATCH_TICKS);
    expect(seen.slice(0, EMIT_TICK)).toEqual(Array(EMIT_TICK).fill(PURPLE_FLOOR));
    expect(seen[EMIT_TICK]).toBe(PURPLE_WALL);
  });

  it('walking across without stopping: the wall is up at the end of T + 4 and down after T + 5', () => {
    const engine = load();
    watch(engine, LOAD_TICKS);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    const seen: string[] = [];
    for (let k = 0; k <= EMIT_TICK + 2; k++) {
      engine.tick();
      seen.push(sinkTile(engine));
      // He walks on as soon as he can move again.
      if (engine.getPlayer().moveCooldown === 0) engine.attemptPlayerMove('E');
    }
    expect(seen[EMIT_TICK]).toBe(PURPLE_WALL);
    expect(seen[EMIT_TICK + 1]).toBe(PURPLE_FLOOR);
  });
});

describe('a black button held at load', () => {
  it('feeds a cloner exactly one clone in tic 0 and no more later', () => {
    const engine = load({ cloner: true, entities: [{ type: HELD_TYPE, x: BUTTON.x, y: BUTTON.y, dir: 'E' }] });
    engine.tick();
    // The machine's own template plus the one clone.
    expect(cloneCount(engine)).toBe(2);
    for (let i = 0; i < WATCH_TICKS * 2; i++) engine.tick();
    expect(cloneCount(engine)).toBe(2);
  });
});

describe('a black button, a gate and a sink', () => {
  it('delays the wall by one more phase through the OR gate than straight', () => {
    const direct = load();
    watch(direct, LOAD_TICKS);
    const straight = stepOn(direct, WATCH_TICKS);
    const gated = load({ gate: true });
    watch(gated, LOAD_TICKS);
    const through = stepOn(gated, WATCH_TICKS);
    const first = (seen: string[]): number => seen.indexOf(PURPLE_WALL);
    expect(first(straight)).toBe(EMIT_TICK);
    expect(first(through)).toBe(EMIT_TICK + ONE_TICK);
  });
});

describe('undo between the press and the emission', () => {
  it('restores both bits of the register after a step onto the button, at every tick boundary', () => {
    for (let k = 0; k <= MAX_UNDO_TICKS; k++) {
      const engine = load();
      watch(engine, LOAD_TICKS);
      const before = engine.getSignalState();
      const restKey = cc2HiddenStateKey(world(engine));
      stepOn(engine, k);
      expect(engine.undo(), `undo after ${k} ticks`).toBe(true);
      expect(engine.getSignalState(), `after ${k} ticks`).toEqual(before);
      expect(cc2HiddenStateKey(world(engine))).toBe(restKey);
      expect(watch(engine, WATCH_TICKS).every((tile) => tile === PURPLE_FLOOR)).toBe(true);
    }
  });

  it('restores both bits of the register after a step off the button, at every tick boundary', () => {
    for (let k = 0; k <= MAX_UNDO_TICKS; k++) {
      const engine = load();
      watch(engine, LOAD_TICKS);
      stepOn(engine, WATCH_TICKS);
      expect(sinkTile(engine)).toBe(PURPLE_WALL);
      const before = engine.getSignalState();
      const key = cc2HiddenStateKey(world(engine));
      expect(engine.attemptPlayerMove('E')).toBe(true);
      watch(engine, k);
      expect(engine.undo(), `undo after ${k} ticks`).toBe(true);
      expect(engine.getSignalState(), `after ${k} ticks`).toEqual(before);
      expect(cc2HiddenStateKey(world(engine))).toBe(key);
      expect(watch(engine, WATCH_TICKS).every((tile) => tile === PURPLE_WALL)).toBe(true);
    }
  });
});

describe('the state key of a black button', () => {
  it('differs on each bit and is empty while both are on', () => {
    const engine = load();
    watch(engine, LOAD_TICKS);
    const w = world(engine);
    const signals = w.signals as NonNullable<EpoxyWorld['signals']>;
    const index = signals.network.indexOfCell.get(BUTTON.y * w.level.terrain[0].length + BUTTON.x) as number;
    const keyOf = (emitted: boolean, next: boolean | undefined): string[] => {
      signals.state.lastOutputs[index] = emitted;
      if (next === undefined) delete signals.state.blackNext;
      else (signals.state.blackNext ??= signals.network.nodes.map(() => true))[index] = next;
      return cc2HiddenStateKey(w).split(';');
    };
    const isRegisterPart = (part: string): boolean => /^K[01]{2}/.test(part);
    // Both bits on: the register adds nothing to the key.
    expect(keyOf(true, true).some(isRegisterPart)).toBe(false);
    expect(keyOf(true, undefined).some(isRegisterPart)).toBe(false);
    expect(keyOf(false, true)).toContain('K01');
    expect(keyOf(true, false)).toContain('K10');
    expect(keyOf(false, false)).toContain('K00');
  });
});

describe('two players, a move settle', () => {
  it('keeps a button held by the parked player down while the other walks', () => {
    const engine = load({
      startX: START_X,
      extraPlayers: [{ x: BUTTON.x, y: BUTTON.y, dir: 'E', character: 'chip' }]
    });
    const seen = watch(engine, LOAD_TICKS);
    const rest = seen[seen.length - 1];
    expect(rest).toBe(PURPLE_WALL);
    const edgesBefore = { ...engine.getSignalEdgeCounts() };
    // The controlled player walks back and forth at the other end of the room, settling a move after every step.
    for (let step = 0; step < LOAD_TICKS; step++) {
      expect(engine.attemptPlayerMove(step % 2 === 0 ? 'N' : 'S')).toBe(true);
      for (let t = 0; t < WATCH_TICKS; t++) {
        engine.tick();
        expect(sinkTile(engine)).toBe(rest);
      }
    }
    expect(engine.getSignalEdgeCounts()).toEqual(edgesBefore);
  });
});

describe('the CC3D pace', () => {
  it('keeps the state key of a pressed black button as it was', () => {
    const engine = load({ paced: true });
    watch(engine, LOAD_TICKS);
    const rest = cc2HiddenStateKey(world(engine));
    stepOn(engine, WATCH_TICKS);
    expect(engine.getPlayer().x).toBe(BUTTON.x);
    expect(cc2HiddenStateKey(world(engine))).toBe(rest);
  });
});

describe('a black button pressed by a glider', () => {
  it('is pressed by a monster at rest as well as by the player (Lexy get_actor)', () => {
    const engine = load({ startX: 1, entities: [{ type: 'glider', x: BUTTON.x + 3, y: BUTTON.y, dir: 'W' }] });
    expect(watch(engine, WATCH_TICKS * 2).includes(PURPLE_WALL)).toBe(true);
  });
});

describe('a blasted black button', () => {
  it('emits off at once, in the tick of the blast, and keeps the wall up', () => {
    const engine = load();
    watch(engine, LOAD_TICKS);
    expect(sinkTile(engine)).toBe(PURPLE_FLOOR);
    const w = world(engine);
    w.hasDynamite = true;
    // The blast comes in the middle of the pass, after the player's turn, not between two ticks.
    const ctx = (engine as unknown as { ctx: EpoxyContext }).ctx;
    const playTurn = ctx.cc2PlayerActs;
    expect(playTurn).toBeTypeOf('function');
    ctx.cc2PlayerActs = () => {
      playTurn?.();
      w.terrain[BUTTON.y][BUTTON.x] = 'floor';
    };
    engine.tick();
    ctx.cc2PlayerActs = playTurn;
    expect(sinkTile(engine)).toBe(PURPLE_WALL);
    expect(watch(engine, WATCH_TICKS).every((tile) => tile === PURPLE_WALL)).toBe(true);
  });
});

describe('the levels that keep the direct reading', () => {
  const record = (scene: Scene): string[] => {
    const engine = load(scene);
    const seen = [sinkTile(engine), ...watch(engine, LOAD_TICKS)];
    seen.push(...stepOn(engine, WATCH_TICKS));
    return seen;
  };

  it('plays a native level as before', () => {
    expect(record({ mode: 'native' })).toEqual(NATIVE_HISTORY);
  });

  it('plays a classic .DAT level as before', () => {
    expect(record({ mode: 'cc' })).toEqual(CLASSIC_HISTORY);
  });

  it('plays the CC3D pace of a CC2 level as before', () => {
    expect(record({ paced: true })).toEqual(PACED_HISTORY);
  });
});

/** The wall at load and after each load tick, then after each tick from the step onto the button (the direct reading: it answers the step at once). */
const NATIVE_HISTORY: string[] = [...Array(LOAD_TICKS + 1).fill(PURPLE_WALL), ...Array(WATCH_TICKS).fill(PURPLE_FLOOR)];
const CLASSIC_HISTORY: string[] = NATIVE_HISTORY;
/** The CC3D pace of a CC2 level: the wall falls at load, then rises with the step. */
const PACED_HISTORY: string[] = [PURPLE_WALL, ...Array(LOAD_TICKS).fill(PURPLE_FLOOR), ...Array(WATCH_TICKS).fill(PURPLE_WALL)];

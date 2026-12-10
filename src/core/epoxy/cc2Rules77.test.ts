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
 * CC2 rules 77: on the CC2 engine a settle between two ticks (the one that follows the move of a level with several players, the one
 * of tick 1) matches no Lexy wire phase, so it keeps what every source emitted at the last wire phase, whatever its readers: a door
 * wired to a pink button does not follow the step off it before the wire phase of the tick. An orange button (Lexy works its flame jet in
 * the action phase) and a pulse source are sampled as they always were. The CC3D pace, the native levels and the classic .DAT levels keep
 * the direct reading. The counter output wired to its own input (cc2.selfWires) is played on the CC2 engine only.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, ROOM_SIZE, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { Cc2SelfWire, EntityPlacement, SignalLink } from '../types';
import { cc2HiddenStateKey, type EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const PINK = 'signal_plate';
const BLACK = 'black_button';
const SWITCH = 'toggle_switch_off';
const ORANGE = 'button_orange_cc2';
const JET_OFF = 'flame_jet_cc2_off';
const JET_ON = 'flame_jet_cc2_on';
const COUNTER_0 = 'signal_counter_0_cc2';
const COUNTER_9 = 'signal_counter_9_cc2';
const DOOR_CLOSED = 'hold_door_red_closed';
const DOOR_OPEN = 'hold_door_red_open';
const PURPLE_WALL = 'purple_wall';
const PURPLE_FLOOR = 'purple_floor';
const CLONE_MACHINE = 'clone_machine';
const CLONE_TYPE = 'ice_block';
const SOURCE = { x: 3, y: ROOM_ROW };
const COUNTER = { x: 6, y: 3 };
const SINK = { x: 8, y: 3 };
const PARKED = { x: 10, y: 10 };
const START_ON = 3;
const START_OFF = 2;
const SEED = 3;
/** Ticks that let the load settle, a tick of the first step, and the span watched after a step. */
const LOAD_TICKS = 4;
const WATCH_TICKS = 12;
const MAX_UNDO_TICKS = 9;
const SECOND_SOURCE = { x: 5, y: 7 };
const MONSTER_START = { x: 9, y: 7 };
const WALK_TICKS = 40;

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;
const tileAt = (engine: GameEngine, at: { x: number; y: number }): string => engine.getTerrain()[at.y][at.x];
const cellOf = (at: { x: number; y: number }): number => at.y * ROOM_SIZE + at.x;
const countOf = (engine: GameEngine): number | undefined => engine.getCounterValues()?.get(cellOf(COUNTER));
const cloneCount = (engine: GameEngine): number => engine.getEntities().filter((e) => e.type === CLONE_TYPE).length;
const keyParts = (engine: GameEngine): string[] => cc2HiddenStateKey(world(engine)).split(';');

/** The level this source emitted at its last wire phase (the output bit the gates read at their next step). */
function emitted(engine: GameEngine, at: { x: number; y: number } = SOURCE): boolean {
  const w = world(engine);
  const signals = w.signals as NonNullable<EpoxyWorld['signals']>;
  return signals.state.lastOutputs[signals.network.indexOfCell.get(cellOf(at)) as number] === true;
}

type Reader = 'counter' | 'door' | 'wall' | 'cloner';

interface Scene {
  mode?: RoomMode;
  paced?: boolean;
  source?: string;
  readers?: Reader[];
  /** The player starts on the source (a button held at load). */
  startOn?: boolean;
  /** One parked player: the level plays with several players, so every move settles the wires between two ticks. */
  twoPlayers?: boolean;
  entities?: EntityPlacement[];
  extraTerrain?: Record<string, string>;
  extraLinks?: SignalLink[];
}

function load(scene: Scene = {}): GameEngine {
  const terrain: Record<string, string> = { [`${SOURCE.x},${SOURCE.y}`]: scene.source ?? PINK, ...(scene.extraTerrain ?? {}) };
  const links: SignalLink[] = [...(scene.extraLinks ?? [])];
  const entities: EntityPlacement[] = [...(scene.entities ?? [])];
  const readers = scene.readers ?? ['counter'];
  const wire = (to: { x: number; y: number }): void => {
    links.push({ fromX: SOURCE.x, fromY: SOURCE.y, toX: to.x, toY: to.y });
  };
  if (readers.includes('counter')) {
    terrain[`${COUNTER.x},${COUNTER.y}`] = COUNTER_0;
    wire(COUNTER);
  }
  if (readers.includes('door')) {
    terrain[`${SINK.x},${SINK.y}`] = DOOR_CLOSED;
    wire(SINK);
  }
  if (readers.includes('wall')) {
    terrain[`${SINK.x},${SINK.y}`] = PURPLE_WALL;
    wire(SINK);
  }
  if (readers.includes('cloner')) {
    terrain[`${SINK.x},${SINK.y}`] = CLONE_MACHINE;
    entities.push({ type: CLONE_TYPE, x: SINK.x, y: SINK.y, dir: 'E' });
    wire(SINK);
  }
  const level = room({ mode: scene.mode ?? 'cc2', startX: scene.startOn === true ? START_ON : START_OFF, terrain, entities });
  level.signalLinks = links;
  if (scene.twoPlayers !== false) level.extraPlayers = [{ x: PARKED.x, y: PARKED.y, dir: 'E', character: 'chip' }];
  const engine = new GameEngine();
  engine.loadLevel(level, SEED);
  if (scene.paced === true) world(engine).cc3dPace = true;
  return engine;
}

function settle(engine: GameEngine, ticks: number = LOAD_TICKS): void {
  for (let i = 0; i < ticks; i++) engine.tick();
}

/** What a scene shows between the move of a step and the tick that follows it, then after that tick. */
interface Step {
  afterMove: string[];
  afterTick: string[];
}

/** The tiles and counts of a scene, as text. */
const look = (engine: GameEngine): string[] => [tileAt(engine, SINK), String(countOf(engine)), String(cloneCount(engine)), String(emitted(engine))];

function step(engine: GameEngine, dir: 'E' | 'W'): Step {
  expect(engine.attemptPlayerMove(dir)).toBe(true);
  const afterMove = look(engine);
  engine.tick();
  return { afterMove, afterTick: look(engine) };
}

describe('a pink button between a move and the tick', () => {
  it('feeding a counter: the step off it keeps the output the gate reads, until the tick', () => {
    const engine = load({ startOn: true });
    settle(engine);
    expect(countOf(engine)).toBe(1);
    expect(emitted(engine)).toBe(true);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    // The settle of the move is no wire phase: the button still emits, the count stands.
    expect(emitted(engine)).toBe(true);
    expect(countOf(engine)).toBe(1);
    expect(keyParts(engine)).toContain('H1');
    engine.tick();
    expect(emitted(engine)).toBe(false);
    expect(countOf(engine)).toBe(1);
    expect(keyParts(engine).some((part) => part.startsWith('H'))).toBe(false);
  });

  it('feeding a counter, a step onto the button: the count follows the wire phases only', () => {
    const engine = load();
    settle(engine);
    expect(countOf(engine)).toBe(0);
    const counts: (number | undefined)[] = [];
    expect(engine.attemptPlayerMove('E')).toBe(true);
    for (let i = 0; i < WATCH_TICKS; i++) {
      engine.tick();
      counts.push(countOf(engine));
    }
    expect(counts).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1]);
  });

  // Level 159: the active player stops on the button and leaves before the next tick. The button first emits at the frame-1 wire phase run
  // at the end of the tick that follows his arrival; the counter has not read it yet, and the settle of the move that leaves samples it off.
  // Kept at its last emitted level the button still reaches the counter. Four ticks is the span in which the press is read at the wire
  // phase but not yet emitted: after 5 or 6 ticks the count is 1 with or without the fix.
  it('feeding a counter, a step on and off four ticks later: the press is still counted', () => {
    const engine = load();
    settle(engine);
    expect(countOf(engine)).toBe(0);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    settle(engine, 4);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    engine.tick();
    expect(countOf(engine)).toBe(1);
    settle(engine, 5);
    expect(countOf(engine)).toBe(1);
  });

  it('feeding a counter and a door (mixed readers): the door stays open until the wire phase, the count is not touched', () => {
    const engine = load({ startOn: true, readers: ['counter', 'door'] });
    settle(engine);
    expect(tileAt(engine, SINK)).toBe(DOOR_OPEN);
    const first = step(engine, 'E');
    expect(first.afterMove).toEqual([DOOR_OPEN, '1', '0', 'true']);
    expect(first.afterTick).toEqual([DOOR_CLOSED, '1', '0', 'false']);
  });

  it('feeding a door only: it closes at the wire phase of the tick, not at the move', () => {
    const engine = load({ startOn: true, readers: ['door'] });
    settle(engine);
    const first = step(engine, 'E');
    expect(first.afterMove[0]).toBe(DOOR_OPEN);
    expect(first.afterTick[0]).toBe(DOOR_CLOSED);
  });

  it('feeding a purple wall, a monster crossing a second pink button: the wall follows the wire phases', () => {
    const engine = load({
      startOn: true,
      readers: ['wall'],
      extraTerrain: { [`${SECOND_SOURCE.x},${SECOND_SOURCE.y}`]: PINK },
      extraLinks: [{ fromX: SECOND_SOURCE.x, fromY: SECOND_SOURCE.y, toX: SINK.x, toY: SINK.y }],
      entities: [{ type: 'glider', x: MONSTER_START.x, y: MONSTER_START.y, dir: 'W' }]
    });
    settle(engine);
    expect(tileAt(engine, SINK)).toBe(PURPLE_FLOOR);
    const first = step(engine, 'E');
    expect(first.afterMove[0]).toBe(PURPLE_FLOOR);
    const seen: string[] = [];
    for (let i = 0; i < WALK_TICKS; i++) {
      engine.tick();
      seen.push(tileAt(engine, SINK));
    }
    // The wall drops for the one tick in which the glider rests on the second button (a wire phase read), and is up in every other tick.
    expect(seen.map((tile) => (tile === PURPLE_FLOOR ? 'F' : 'W')).join('')).toBe('WWWWWWWWWWFWWWWWWWWWWWWWWWWWWWWWWWWWWWWW');
    expect(engine.getSignalEdgeCounts()).toEqual({ rising: 2, falling: 2 });
  });
});

describe('the other sources between a move and the tick', () => {
  it('a black button feeding a cloner: the register steps in the wire phases only', () => {
    const engine = load({ source: BLACK, readers: ['cloner'], startOn: true });
    settle(engine);
    const before = cloneCount(engine);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    expect(cloneCount(engine)).toBe(before);
    const seen: string[] = [];
    for (let i = 0; i < WATCH_TICKS; i++) {
      engine.tick();
      seen.push(`${cloneCount(engine)}${emitted(engine) ? 'T' : 'f'}`);
    }
    expect(before).toBe(2);
    expect(seen).toEqual(['2T', '3T', '3T', '3T', '3T', '3T', '3T', '3T', '3T', '3T', '3T', '3T']);
  });

  it('a light switch feeding a wall: the step flips the switch, the wall waits for the wire phases', () => {
    const engine = load({ source: SWITCH, readers: ['wall'] });
    settle(engine);
    expect(tileAt(engine, SINK)).toBe(PURPLE_WALL);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    expect(tileAt(engine, SINK)).toBe(PURPLE_WALL);
    const seen: string[] = [];
    for (let i = 0; i < WATCH_TICKS; i++) {
      engine.tick();
      seen.push(tileAt(engine, SINK));
    }
    expect(seen.slice(0, 4)).toEqual(Array(4).fill(PURPLE_WALL));
    expect(seen.slice(4)).toEqual(Array(8).fill(PURPLE_FLOOR));
  });

  it('an orange button still works its flame jet at the move, sampled as before', () => {
    const jet = { x: 8, y: 3 };
    const engine = load({
      source: ORANGE,
      readers: [],
      extraTerrain: { [`${jet.x},${jet.y}`]: JET_OFF },
      extraLinks: [{ fromX: SOURCE.x, fromY: SOURCE.y, toX: jet.x, toY: jet.y }]
    });
    settle(engine);
    expect(tileAt(engine, jet)).toBe(JET_OFF);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    const seen: string[] = [tileAt(engine, jet)];
    for (let i = 0; i < WATCH_TICKS; i++) {
      engine.tick();
      seen.push(tileAt(engine, jet));
    }
    expect(seen.slice(0, 4)).toEqual(Array(4).fill(JET_OFF));
    expect(seen.slice(4)).toEqual(Array(9).fill(JET_ON));
  });
});

describe('the state key with one player', () => {
  it('one player: H tells apart two states that diverge', () => {
    const run = (wait: number): GameEngine => {
      const level = room({
        mode: 'cc2',
        startX: 2,
        terrain: { '3,5': PINK, '4,8': SWITCH, '6,3': 'signal_gate_dlatch_cc2', '7,3': 'signal_gate_not_cc2', '8,3': DOOR_CLOSED },
        entities: [{ type: 'glider', x: 5, y: 8, dir: 'W' }]
      });
      const wire = (fromX: number, fromY: number, toX: number, port?: string): SignalLink => ({ fromX, fromY, toX, toY: 3, ...(port ? { port } : {}) });
      level.signalLinks = [wire(3, 5, 6), wire(4, 8, 6, 'in1'), wire(6, 3, 7), wire(7, 3, 8)];
      const engine = new GameEngine();
      engine.loadLevel(level, SEED);
      for (let t = 0; t < 5; t++) {
        if (t === wait) expect(engine.attemptPlayerMove('E')).toBe(true);
        engine.tick();
      }
      return engine;
    };
    const [a, b] = [run(0), run(1)];
    const rest = (e: GameEngine): string[] => keyParts(e).filter((p) => !p.startsWith('H'));
    expect(rest(a)).toEqual(rest(b));
    expect(a.getTerrain()).toEqual(b.getTerrain());
    expect(keyParts(a)).toContain('H11');
    expect(keyParts(b)).toContain('H01');
    a.tick();
    b.tick();
    expect(tileAt(a, SINK)).not.toBe(tileAt(b, SINK));
  });
});

describe('the settle of tick 1', () => {
  // A regression guard only: a single-player level with a move before tick 1 gives the same result with and without the kept levels.
  it('keeps the load edge of a door wired to a button held at load', () => {
    const engine = load({ twoPlayers: false, readers: ['door', 'counter'], entities: [{ type: 'dirt_block', x: SOURCE.x, y: SOURCE.y, dir: 'E' }] });
    expect(tileAt(engine, SINK)).toBe(DOOR_CLOSED);
    expect(engine.attemptPlayerMove('W')).toBe(true);
    engine.tick();
    engine.tick();
    expect(tileAt(engine, SINK)).toBe(DOOR_OPEN);
    settle(engine);
    expect(countOf(engine)).toBe(1);
  });
});

describe('undo and the state key between a move and a tick', () => {
  it('restores the output and the key of the source at every tick boundary', () => {
    for (let k = 0; k <= MAX_UNDO_TICKS; k++) {
      const engine = load({ startOn: true, readers: ['counter', 'door'] });
      settle(engine);
      const before = engine.getSignalState();
      const restKey = cc2HiddenStateKey(world(engine));
      expect(engine.attemptPlayerMove('E')).toBe(true);
      expect(keyParts(engine), `after the move, ${k}`).toContain('H1');
      settle(engine, k);
      expect(engine.undo(), `undo after ${k} ticks`).toBe(true);
      expect(engine.getSignalState(), `after ${k} ticks`).toEqual(before);
      expect(cc2HiddenStateKey(world(engine))).toBe(restKey);
      expect(emitted(engine)).toBe(true);
    }
  });

  it('the key of a position reached by a move differs from the same position after the tick', () => {
    const engine = load({ startOn: true, readers: ['counter'] });
    settle(engine);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    const moved = cc2HiddenStateKey(world(engine));
    engine.tick();
    expect(cc2HiddenStateKey(world(engine))).not.toBe(moved);
  });

  it('a source nothing delayed reads adds nothing to the key', () => {
    const engine = load({ startOn: true, readers: ['door'] });
    settle(engine);
    expect(keyParts(engine).some((part) => part.startsWith('H'))).toBe(false);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    expect(keyParts(engine).some((part) => part.startsWith('H'))).toBe(false);
  });
});

describe('the levels that keep the direct reading', () => {
  const record = (scene: Scene): string[][] => {
    const engine = load({ startOn: true, readers: ['door'], ...scene });
    const seen: string[][] = [look(engine)];
    seen.push(step(engine, 'E').afterMove, look(engine));
    for (let i = 0; i < 2; i++) {
      engine.tick();
      seen.push(look(engine));
    }
    return seen;
  };

  it('plays the CC3D pace of a CC2 level without a kept source', () => {
    const engine = load({ startOn: true, readers: ['counter'], paced: true });
    settle(engine);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    expect(emitted(engine)).toBe(false);
    expect(keyParts(engine).some((part) => part.startsWith('H'))).toBe(false);
  });

  it('plays a native level as before: the door follows the step at once', () => {
    const seen = record({ mode: 'native' });
    expect(seen[1][0]).toBe(DOOR_CLOSED);
  });

  it('plays a classic .DAT level as before: the door follows the step at once', () => {
    const seen = record({ mode: 'cc' });
    expect(seen[1][0]).toBe(DOOR_CLOSED);
  });

  it('plays a single-player CC2 level as before: a step is settled at the tick', () => {
    const engine = load({ startOn: true, readers: ['door'], twoPlayers: false });
    settle(engine);
    expect(tileAt(engine, SINK)).toBe(DOOR_OPEN);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    expect(tileAt(engine, SINK)).toBe(DOOR_OPEN);
    engine.tick();
    expect(tileAt(engine, SINK)).toBe(DOOR_CLOSED);
  });
});

/** A counter at (6, 5) fed up (or down) by the pink button at (3, 5) and wired to its own input by `selfWires`. */
function counterLane(tile: string, selfWires: Cc2SelfWire[] | undefined, port?: string): GameEngine {
  const at = { x: 5, y: ROOM_ROW };
  const level = room({ mode: 'cc2', startX: START_OFF, terrain: { [`${SOURCE.x},${SOURCE.y}`]: PINK, [`${at.x},${at.y}`]: tile } });
  level.signalLinks = [{ fromX: SOURCE.x, fromY: SOURCE.y, toX: at.x, toY: at.y, ...(port === undefined ? {} : { port }) }];
  if (selfWires !== undefined) level.cc2 = { ...(level.cc2 as NonNullable<typeof level.cc2>), selfWires };
  const engine = new GameEngine();
  engine.loadLevel(level, SEED);
  return engine;
}

const COUNTER_CELL = ROOM_ROW * ROOM_SIZE + 5;
const wireOf = (port: string): Cc2SelfWire => ({ cell: COUNTER_CELL, port });

/** The count (and a star while the counter is lit) after each tick of 22, the step onto the button played in the third. */
function counts(engine: GameEngine): string[] {
  const seen: string[] = [];
  for (let t = 0; t < 22; t++) {
    if (t === 2) expect(engine.attemptPlayerMove('E')).toBe(true);
    engine.tick();
    seen.push(`${engine.getCounterValues()?.get(COUNTER_CELL)}${engine.getPoweredSignalCells()?.has(COUNTER_CELL) === true ? '*' : ''}`);
  }
  return seen;
}

describe('a counter wired to its own input (cc2.selfWires)', () => {
  it('at 9, the overflow wired to the count-down input: 0 with the overflow pulse, then 9 with the underflow held', () => {
    const seen = counts(counterLane(COUNTER_9, [wireOf('out0>in1')]));
    expect(seen.slice(0, 5)).toEqual(['9', '9', '9', '9', '9']);
    expect(seen.slice(5, 9)).toEqual(['9', '0*', '9*', '9*']);
    expect(seen[seen.length - 1]).toBe('9*');
  });

  it('at 9 without the field: the counter stays at 0 after the overflow', () => {
    const seen = counts(counterLane(COUNTER_9, undefined));
    expect(seen.slice(5, 9)).toEqual(['9', '0*', '0', '0']);
    expect(seen[seen.length - 1]).toBe('0');
  });

  it('at 0, the underflow wired to the count-up input: 9 with the underflow, then 0', () => {
    const seen = counts(counterLane(COUNTER_0, [wireOf('out1>in0')], 'in1'));
    expect(seen.slice(5, 9)).toEqual(['0', '9*', '0', '0']);
    const without = counts(counterLane(COUNTER_0, undefined, 'in1'));
    expect(without.slice(5, 9)).toEqual(['0', '9*', '9*', '9*']);
  });

  it('at 0, the overflow wired to the count-down input is never raised by a count up', () => {
    const seen = counts(counterLane(COUNTER_0, [wireOf('out0>in1')]));
    expect(seen[seen.length - 1]).toBe('1');
    expect(counts(counterLane(COUNTER_0, undefined))).toEqual(seen);
  });

  it('both inputs together at 9: the same as the count-down wire alone', () => {
    const both = counts(counterLane(COUNTER_9, [wireOf('out0>in0'), wireOf('out0>in1')]));
    expect(both).toEqual(counts(counterLane(COUNTER_9, [wireOf('out0>in1')])));
  });

  it('a wire on a cell that holds no counter is skipped alone', () => {
    const engine = counterLane(COUNTER_9, [{ cell: SOURCE.y * ROOM_SIZE + SOURCE.x, port: 'out0>in1' }, wireOf('out0>in1')]);
    expect(counts(engine).slice(5, 9)).toEqual(['9', '0*', '9*', '9*']);
  });
});

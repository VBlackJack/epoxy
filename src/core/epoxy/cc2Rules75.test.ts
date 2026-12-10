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
 * CC2 rules 75: on the CC2 engine the outputs of one wire phase fire from the last cell to the first (Lexy fires the wired sinks in one
 * loop over wired_outputs, sorted by descending x + y * size_x, game.js 743, 2678-2685), and the wire phases keep their order. Two cloners
 * that face each other share an exit cell: the one that fires first fills it, the other finds it taken. The CC3D pace and the native and
 * classic levels keep the order they had.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, ROOM_SIZE, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import { cc2HiddenStateKey, type EpoxyWorld } from './epoxyWorld';
import type { Direction, EntityPlacement, SignalLink } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const OR_GATE = 'signal_gate_or_cc2';
const PLATE = 'signal_plate';
const CLONE_MACHINE = 'clone_machine';
const PLATE_X = 3;
const PLAYER_X = PLATE_X - 1;
const GATE_ROW = 2;
const SECOND_GATE_ROW = 3;
const MAX_TICKS = 40;
const SEED = 3;
const TYPE_LOW = 'dirt_block';
const TYPE_HIGH = 'ice_block';

interface Cloner {
  x: number;
  y: number;
  dir: Direction;
  type: string;
  /** The OR gates between the plate and the cloner (0: wired straight). */
  gates: number;
  gateRow: number;
}

/** Two cloners facing each other over the cell (EXIT_X, EXIT_Y): the low one has the smaller cell index. */
const EXIT = { x: 8, y: 8 };
const HORIZONTAL = {
  low: { x: EXIT.x - 1, y: EXIT.y, dir: 'E' as Direction },
  high: { x: EXIT.x + 1, y: EXIT.y, dir: 'W' as Direction }
};
const VERTICAL = {
  low: { x: EXIT.x, y: EXIT.y - 1, dir: 'S' as Direction },
  high: { x: EXIT.x, y: EXIT.y + 1, dir: 'N' as Direction }
};
type Layout = typeof HORIZONTAL;

interface Scene {
  layout: Layout;
  lowGates?: number;
  highGates?: number;
  mode?: RoomMode;
  paced?: boolean;
  /** The template types trade places: the type of the high cell is the low one. */
  swapTemplates?: boolean;
  /** The source tile the player steps onto (default: a plate). */
  source?: string;
  /** A block rests on the plate at load (the wires are powered at tic 0). */
  heldAtLoad?: boolean;
}

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

function build(scene: Scene): GameEngine {
  const cloners: Cloner[] = [
    { ...scene.layout.low, type: scene.swapTemplates === true ? TYPE_HIGH : TYPE_LOW, gates: scene.lowGates ?? 0, gateRow: GATE_ROW },
    { ...scene.layout.high, type: scene.swapTemplates === true ? TYPE_LOW : TYPE_HIGH, gates: scene.highGates ?? 0, gateRow: SECOND_GATE_ROW }
  ];
  const terrain: Record<string, string> = { [`${PLATE_X},${ROOM_ROW}`]: scene.source ?? PLATE };
  const links: SignalLink[] = [];
  const entities: EntityPlacement[] = [];
  const link = (fromX: number, fromY: number, toX: number, toY: number): void => {
    links.push({ fromX, fromY, toX, toY });
  };
  for (const c of cloners) {
    terrain[`${c.x},${c.y}`] = CLONE_MACHINE;
    entities.push({ type: c.type, x: c.x, y: c.y, dir: c.dir });
    let fromX = PLATE_X;
    let fromY = ROOM_ROW;
    for (let g = 0; g < c.gates; g++) {
      const gx = 5 + g;
      terrain[`${gx},${c.gateRow}`] = OR_GATE;
      link(fromX, fromY, gx, c.gateRow);
      fromX = gx;
      fromY = c.gateRow;
    }
    link(fromX, fromY, c.x, c.y);
  }
  if (scene.heldAtLoad === true) entities.push({ type: 'dirt_block', x: PLATE_X, y: ROOM_ROW, dir: 'E' });
  const level = room({ mode: scene.mode ?? 'cc2', startX: PLAYER_X, terrain, entities });
  level.signalLinks = links;
  const engine = new GameEngine();
  engine.loadLevel(level, SEED);
  if (scene.paced === true) world(engine).cc3dPace = true;
  return engine;
}

const atExit = (engine: GameEngine): string | undefined => engine.getEntities().find((e) => e.x === EXIT.x && e.y === EXIT.y)?.type;

/** The type of the first clone seen on the exit cell, the player stepping onto the plate first unless it is held at load. */
function winner(engine: GameEngine, step: boolean): string | undefined {
  if (step) engine.attemptPlayerMove('E');
  for (let t = 0; t < MAX_TICKS; t++) {
    engine.tick();
    const seen = atExit(engine);
    if (seen !== undefined) return seen;
  }
  return undefined;
}

describe('two cloners wired straight to one plate', () => {
  it('fire from the higher cell: it fills the shared exit, horizontal and vertical', () => {
    for (const layout of [HORIZONTAL, VERTICAL]) {
      expect(winner(build({ layout }), true), JSON.stringify(layout)).toBe(TYPE_HIGH);
    }
  });

  it('follow the cell, not the template, when the templates swap places', () => {
    for (const layout of [HORIZONTAL, VERTICAL]) {
      expect(winner(build({ layout, swapTemplates: true }), true), JSON.stringify(layout)).toBe(TYPE_LOW);
    }
  });
});

describe('two cloners fed through gates', () => {
  it('in one sub-settle, the higher cell fires first', () => {
    for (const layout of [HORIZONTAL, VERTICAL]) {
      expect(winner(build({ layout, lowGates: 1, highGates: 1 }), true), JSON.stringify(layout)).toBe(TYPE_HIGH);
    }
  });

  it('across sub-settles, the earlier settle wins even from the lower cell', () => {
    // One gate is the frame-2 wire phase, two gates the frame-0 one: the low cell is first, whatever the cell order says.
    for (const layout of [HORIZONTAL, VERTICAL]) {
      expect(winner(build({ layout, lowGates: 1, highGates: 2 }), true), JSON.stringify(layout)).toBe(TYPE_LOW);
    }
  });

  it('across sub-settles, the earlier settle of the higher cell wins as well', () => {
    for (const layout of [HORIZONTAL, VERTICAL]) {
      expect(winner(build({ layout, lowGates: 2, highGates: 1 }), true), JSON.stringify(layout)).toBe(TYPE_HIGH);
    }
  });
});

describe('two cloners powered at load (tic 0)', () => {
  it('fire from the higher cell', () => {
    for (const layout of [HORIZONTAL, VERTICAL]) {
      expect(winner(build({ layout, heldAtLoad: true }), false), JSON.stringify(layout)).toBe(TYPE_HIGH);
    }
  });
});

describe('the deferred edges and undo', () => {
  const cellOf = (c: { x: number; y: number }): number => c.y * ROOM_SIZE + c.x;
  const HIGH_FIRST = [cellOf(HORIZONTAL.high), cellOf(HORIZONTAL.low)];
  const queueOf = (engine: GameEngine): number[] | undefined => engine.getCc2WaveState()?.deferredSinkEdges?.map((e) => e.cell);

  /** A level whose edges wait in the queue in `order` at the moment of the input (the direct ones fire from it before the next pass). */
  function queued(order: number[]): GameEngine {
    const engine = build({ layout: HORIZONTAL });
    world(engine).cc2DeferredSinkEdges = order.map((cell) => ({ cell, rising: true }));
    return engine;
  }

  it('fire in the order of the queue, which the sort of the settle decides', () => {
    expect(winner(queued(HIGH_FIRST), false)).toBe(TYPE_HIGH);
    expect(winner(queued([...HIGH_FIRST].reverse()), false)).toBe(TYPE_LOW);
  });

  /**
   * A real scene: the player steps onto a light switch wired straight to both cloners. It flips at the start of the tick after the step
   * (the toggle), the frame-2 phase of that tick end lets the new level in, and the direct cloner edges are queued past the tick end.
   */
  function queuedAcrossTick(): { engine: GameEngine; queued: number[] } {
    const engine = build({ layout: HORIZONTAL, source: 'toggle_switch_off' });
    engine.attemptPlayerMove('E');
    const trace: string[] = [];
    for (let t = 0; t < MAX_TICKS; t++) {
      engine.tick();
      const queue = queueOf(engine) ?? [];
      trace.push(`${t}:[${queue.join(',')}]`);
      if (queue.length > 0) return { engine, queued: queue };
    }
    throw new Error(`no edge queued across a tick end: ${trace.join(' ')}`);
  }

  it('hold the edges of a real scene across the tick end, from the higher cell to the lower', () => {
    const { engine, queued: queue } = queuedAcrossTick();
    expect(queue).toEqual(HIGH_FIRST);
    expect(atExit(engine)).toBeUndefined();
  });

  it('come back in the same order and with the same key after an undo, and replay the same way', () => {
    const { engine, queued: queue } = queuedAcrossTick();
    const waitingKey = cc2HiddenStateKey(world(engine));
    engine.attemptPlayerMove('E');
    const first = winner(engine, false);
    expect(first).toBe(TYPE_HIGH);
    expect(queueOf(engine)).toBeUndefined();
    expect(engine.undo()).toBe(true);
    expect(queueOf(engine)).toEqual(queue);
    expect(cc2HiddenStateKey(world(engine))).toBe(waitingKey);
    engine.attemptPlayerMove('E');
    expect(winner(engine, false)).toBe(first);
  });
});

describe('two cloners powered at load through gates of different phases', () => {
  it('fire phase by phase: the NOT of an empty plate (frame 0) before the OR of a held plate (frame 1), whatever the cells', () => {
    const NOT_GATE = 'signal_gate_not_cc2';
    const terrain: Record<string, string> = {
      [`${PLATE_X},${ROOM_ROW}`]: PLATE,
      [`${PLATE_X},${ROOM_ROW + 1}`]: PLATE,
      [`5,${GATE_ROW}`]: NOT_GATE,
      [`5,${SECOND_GATE_ROW}`]: OR_GATE,
      [`${HORIZONTAL.low.x},${HORIZONTAL.low.y}`]: CLONE_MACHINE,
      [`${HORIZONTAL.high.x},${HORIZONTAL.high.y}`]: CLONE_MACHINE
    };
    const entities: EntityPlacement[] = [
      { type: TYPE_LOW, ...HORIZONTAL.low },
      { type: TYPE_HIGH, ...HORIZONTAL.high },
      { type: 'dirt_block', x: PLATE_X, y: ROOM_ROW + 1, dir: 'E' }
    ];
    const level = room({ mode: 'cc2', startX: PLAYER_X, terrain, entities });
    level.signalLinks = [
      { fromX: PLATE_X, fromY: ROOM_ROW, toX: 5, toY: GATE_ROW },
      { fromX: 5, fromY: GATE_ROW, toX: HORIZONTAL.low.x, toY: HORIZONTAL.low.y },
      { fromX: PLATE_X, fromY: ROOM_ROW + 1, toX: 5, toY: SECOND_GATE_ROW },
      { fromX: 5, fromY: SECOND_GATE_ROW, toX: HORIZONTAL.high.x, toY: HORIZONTAL.high.y }
    ];
    const engine = new GameEngine();
    engine.loadLevel(level, SEED);
    expect(winner(engine, false)).toBe(TYPE_LOW);
  });
});

describe('the order of the other rule sets', () => {
  it('is unchanged under the CC3D pace and on a native level', () => {
    // Off the CC2 engine the plain edge order stays: the lower cell fires first and fills the exit.
    expect(winner(build({ layout: HORIZONTAL, paced: true }), true)).toBe(TYPE_LOW);
    expect(winner(build({ layout: VERTICAL, paced: true }), true)).toBe(TYPE_LOW);
    expect(winner(build({ layout: HORIZONTAL, mode: 'native' }), true)).toBe(TYPE_LOW);
    expect(winner(build({ layout: HORIZONTAL, mode: 'cc' }), true)).toBe(TYPE_LOW);
  });
});

describe('a flip tile after the burning of a player in the same wire phase', () => {
  // One plate lit by a glider lights two flame jets; the higher cell fires first and burns the player parked on it. Lexy tells every
  // wired sink of the phase whoever has died (game.js 2678-2685), so the lower jet still lights.
  const JET_OFF = 'flame_jet_cc2_off';
  const JET_ON = 'flame_jet_cc2_on';
  const LOW_JET = { x: 3, y: ROOM_ROW };
  const HIGH_JET = { x: 9, y: 8 };
  const PLATE_AT = { x: 6, y: 7 };

  function load(mode: RoomMode, edit?: (level: ReturnType<typeof room>) => void): GameEngine {
    const level = {
      ...room({
        mode,
        startX: PLAYER_X,
        terrain: { [`${LOW_JET.x},${LOW_JET.y}`]: JET_OFF, [`${HIGH_JET.x},${HIGH_JET.y}`]: JET_OFF, [`${PLATE_AT.x},${PLATE_AT.y}`]: PLATE },
        entities: [{ type: 'glider', x: PLATE_AT.x + 1, y: PLATE_AT.y, dir: 'W' }]
      }),
      extraPlayers: [{ x: HIGH_JET.x, y: HIGH_JET.y, dir: 'E' as Direction, character: 'chip' as const }]
    };
    level.signalLinks = [
      { fromX: PLATE_AT.x, fromY: PLATE_AT.y, toX: LOW_JET.x, toY: LOW_JET.y },
      { fromX: PLATE_AT.x, fromY: PLATE_AT.y, toX: HIGH_JET.x, toY: HIGH_JET.y }
    ];
    edit?.(level);
    const engine = new GameEngine();
    engine.loadLevel(level, SEED);
    return engine;
  }

  function lowJetLit(engine: GameEngine): boolean {
    for (let t = 0; t < MAX_TICKS; t++) {
      engine.tick();
      if (world(engine).terrain[LOW_JET.y][LOW_JET.x] === JET_ON) return true;
    }
    return false;
  }

  it('still flips the lower jet', () => {
    const engine = load('cc2');
    expect(lowJetLit(engine)).toBe(true);
    const burned = [world(engine).player, ...world(engine).parked].some((p) => p.x === HIGH_JET.x && !p.alive);
    expect(burned).toBe(true);
  });

  // The same plate feeds both jets and a cloner through one OR gate, so the three edges rise in one phase: the cloner stands between the
  // jets in the firing order. Lexy fires every remaining sink of the phase after the death (fail() only sets the state); here the dead
  // player skips the cloner (a deliberate difference, nothing is cloned) and the lower jet is still lit.
  it('still flips the lower jet when a gate-fed cloner stands between the two jets, and clones nothing', () => {
    const MIDDLE = { x: 6, y: 8 };
    const GATE_AT = { x: 5, y: 3 };
    const engine = load('cc2', (level) => {
      level.terrain[MIDDLE.y][MIDDLE.x] = CLONE_MACHINE;
      level.terrain[GATE_AT.y][GATE_AT.x] = OR_GATE;
      level.entities.push({ type: 'dirt_block', x: MIDDLE.x, y: MIDDLE.y, dir: 'S' });
      level.signalLinks = [
        { fromX: PLATE_AT.x, fromY: PLATE_AT.y, toX: GATE_AT.x, toY: GATE_AT.y },
        { fromX: GATE_AT.x, fromY: GATE_AT.y, toX: LOW_JET.x, toY: LOW_JET.y },
        { fromX: GATE_AT.x, fromY: GATE_AT.y, toX: MIDDLE.x, toY: MIDDLE.y },
        { fromX: GATE_AT.x, fromY: GATE_AT.y, toX: HIGH_JET.x, toY: HIGH_JET.y }
      ];
    });
    expect(lowJetLit(engine)).toBe(true);
    const burned = [world(engine).player, ...world(engine).parked].some((p) => p.x === HIGH_JET.x && !p.alive);
    expect(burned).toBe(true);
    expect(engine.getEntities().filter((e) => e.type === 'dirt_block')).toHaveLength(1);
  });
});

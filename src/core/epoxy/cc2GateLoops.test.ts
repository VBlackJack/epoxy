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
 * CC2 engine, rules 42: a loop of logic gates is played. Each gate reads the wires of the last wire phase (Lexy logic_gate), so a ring
 * of OR gates fed once by a plate keeps the level going round after the plate is let go (CC2LP1 170, Circuit City). A native level
 * still plays a loop of gates as off.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction, SignalLink } from '../types';
import type { EpoxyWorld } from './epoxyWorld';

const SIZE = 9;
const PLATE = { x: 2, y: 2 };
const GATE_A = { x: 4, y: 5 };
const GATE_B = { x: 6, y: 5 };
const CLONER = { x: 6, y: 7 };
const SETTLE_TICKS = 8;
const MAX_WAIT_TICKS = 40;

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

beforeEach(() => {
  loadTestConfigs();
});

/** A plate into OR gate A, A into OR gate B, B back into A and on to a clone machine; the player starts on the plate. */
function level(cc2: boolean): CompiledLevel {
  const gate = cc2 ? 'signal_gate_or_cc2' : 'signal_gate_or';
  const terrain: string[][] = Array.from({ length: SIZE }, (_, y) =>
    Array.from({ length: SIZE }, (_, x) => (x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1 ? 'wall' : 'floor'))
  );
  terrain[PLATE.y][PLATE.x] = 'signal_plate';
  terrain[GATE_A.y][GATE_A.x] = gate;
  terrain[GATE_B.y][GATE_B.x] = gate;
  terrain[CLONER.y][CLONER.x] = 'clone_machine';
  const link = (from: { x: number; y: number }, to: { x: number; y: number }, port?: string): SignalLink => ({
    fromX: from.x,
    fromY: from.y,
    toX: to.x,
    toY: to.y,
    ...(port === undefined ? {} : { port })
  });
  return {
    id: 'cc2_gate_loops',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { ...PLATE, dir: 'S' },
    terrain,
    items: Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => null)),
    entities: [],
    trapLinks: [],
    cloneLinks: [],
    signalLinks: [link(PLATE, GATE_A, 'in0'), link(GATE_A, GATE_B, 'in0'), link(GATE_B, GATE_A, 'in1'), link(GATE_B, CLONER)],
    ...(cc2 ? { rulesFlavor: 'cc' as const, cc2: {} as never } : {})
  };
}

function ticks(engine: GameEngine, count: number): void {
  for (let i = 0; i < count; i++) engine.tick();
}

function step(engine: GameEngine, dir: Direction): void {
  for (let waited = 0; waited <= MAX_WAIT_TICKS; waited++) {
    if (engine.getPlayer().moveCooldown === 0) {
      engine.attemptPlayerMove(dir);
      return;
    }
    engine.tick();
  }
  throw new Error('the player never became able to move');
}

/** The output of gate B after the plate was held, then let go. */
function ringAfterRelease(cc2: boolean): boolean {
  const engine = new GameEngine();
  engine.loadLevel(level(cc2));
  ticks(engine, SETTLE_TICKS);
  step(engine, 'E');
  ticks(engine, SETTLE_TICKS);
  expect(engine.getPlayer().x).not.toBe(PLATE.x);
  const signals = world(engine).signals;
  if (signals === undefined) throw new Error('the level has no signal network');
  const index = signals.network.nodes.findIndex((node) => node.cell === GATE_B.y * SIZE + GATE_B.x);
  return signals.state.lastOutputs[index] === true;
}

describe('CC2 engine: a loop of logic gates', () => {
  it('keeps a ring of OR gates on after the plate that fed it is let go', () => {
    expect(ringAfterRelease(true)).toBe(true);
  });

  it('stays off on a native level, where a loop of gates outputs nothing', () => {
    expect(ringAfterRelease(false)).toBe(false);
  });
});

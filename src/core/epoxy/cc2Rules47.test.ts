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
 * CC2 rules 47: on a gate-delay network (CC2 engine) a NOT or NAND gate with no wire into it outputs on (Lexy tiletypes.js 2554
 * `output0 = !input0`, 2584 the NAND). The other gates with no input stay off, and a native network keeps "a gate with no input is
 * unpowered".
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, room } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, EntityPlacement, SignalLink } from '../types';
import { buildSignalNetwork, createSignalState, settleSignals, type SignalNetwork, type SignalNodeKind, type SignalState } from './signalNetwork';

beforeEach(() => {
  loadTestConfigs();
});

const SOURCE = 10;
const GATE = 20;
const SINK = 30;
const SETTLES_AFTER_PRIME = 4;
const NOT_GATE = 'signal_gate_not_cc2';
const CLONE_MACHINE = 'clone_machine';
const BLOCK = 'dirt_block';
const GATE_X = 5;
const CLONE_MACHINE_X = 8;
const CLONE_X = CLONE_MACHINE_X + 1;
const START_X = 2;
const SEED = 47;
const LANE_TICKS = 12;
/** The template block of the clone machine plus the one clone it makes. */
const BLOCKS_AFTER_ONE_CLONE = 2;

const levels = (...on: number[]): Map<number, boolean> => new Map<number, boolean>(on.map((cell) => [cell, true]));

/** A gate of `kind` with no wire into it, feeding one sink. */
function unwired(kind: SignalNodeKind, gateDelay: boolean): SignalNetwork {
  return buildSignalNetwork(
    [
      { cell: GATE, kind },
      { cell: SINK, kind: 'sink' }
    ],
    [{ from: GATE, to: SINK }],
    gateDelay ? { gateDelay: true } : {}
  );
}

/** The gate and sink levels after the prime settle and after each of the next settles, all sources off. */
function sinkTrace(network: SignalNetwork): { gate: boolean[]; sink: boolean[] } {
  let state: SignalState = createSignalState(network);
  const gate: boolean[] = [];
  const sink: boolean[] = [];
  for (let i = 0; i <= SETTLES_AFTER_PRIME; i++) {
    const result = settleSignals(network, state, levels(), i === 0);
    state = result.state;
    sink.push(result.sinkOutputs[0].on);
    gate.push(result.state.lastOutputs[network.nodes.findIndex((node) => node.cell === GATE)]);
  }
  return { gate, sink };
}

const ALL_ON = Array.from({ length: SETTLES_AFTER_PRIME + 1 }, () => true);
const ALL_OFF = Array.from({ length: SETTLES_AFTER_PRIME + 1 }, () => false);

describe('an unwired inverting gate on a gate-delay network is on (Lexy 2554, 2584)', () => {
  it('drives its sink on after the prime and after a normal settle, for a NOT', () => {
    expect(sinkTrace(unwired('not', true)).sink).toEqual(ALL_ON);
  });

  it('drives its sink on after the prime and after a normal settle, for a NAND', () => {
    expect(sinkTrace(unwired('nand', true)).sink).toEqual(ALL_ON);
  });

  it('keeps an unwired AND, OR and XOR off', () => {
    for (const kind of ['and', 'or', 'xor'] as const) expect(sinkTrace(unwired(kind, true)).sink, kind).toEqual(ALL_OFF);
  });

  it('keeps an unwired NOT and NAND off on a native network', () => {
    expect(sinkTrace(unwired('not', false)).sink).toEqual(ALL_OFF);
    expect(sinkTrace(unwired('nand', false)).sink).toEqual(ALL_OFF);
  });

  it('gives an unwired NOT the outputs, settle by settle, of a NOT wired to a source that is never on', () => {
    const wired = buildSignalNetwork(
      [
        { cell: SOURCE, kind: 'source' },
        { cell: GATE, kind: 'not' },
        { cell: SINK, kind: 'sink' }
      ],
      [
        { from: SOURCE, to: GATE },
        { from: GATE, to: SINK }
      ],
      { gateDelay: true }
    );
    expect(sinkTrace(unwired('not', true))).toEqual(sinkTrace(wired));
  });
});

describe('an unwired NOT wired to a clone machine in a CC2 level', () => {
  function lane(): GameEngine {
    const level: CompiledLevel = room({
      mode: 'cc2',
      startX: START_X,
      terrain: { [`${GATE_X},${ROOM_ROW}`]: NOT_GATE, [`${CLONE_MACHINE_X},${ROOM_ROW}`]: CLONE_MACHINE },
      entities: [{ type: BLOCK, x: CLONE_MACHINE_X, y: ROOM_ROW, dir: 'E' } as EntityPlacement]
    });
    const wire: SignalLink = { fromX: GATE_X, fromY: ROOM_ROW, toX: CLONE_MACHINE_X, toY: ROOM_ROW };
    level.signalLinks = [wire];
    const engine = new GameEngine();
    engine.loadLevel(level, SEED);
    return engine;
  }

  it('fires the clone machine once at tic 0 and no more after the load prime', () => {
    const engine = lane();
    engine.tick();
    expect(engine.getEntities().filter((e) => e.type === BLOCK && e.x === CLONE_X)).toHaveLength(1);
    for (let i = 0; i < LANE_TICKS; i++) engine.tick();
    expect(engine.getEntities().filter((e) => e.type === BLOCK)).toHaveLength(BLOCKS_AFTER_ONE_CLONE);
  });
});

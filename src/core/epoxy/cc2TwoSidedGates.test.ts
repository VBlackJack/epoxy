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
 * CC2 engine, rules 42: a two-input logic gate reads one input per side (Lexy logic_gate, _gate_types). The wires meeting a side
 * are one net, on when any of them is on, and a side no wire reaches is off. A CC2 import names the side of each link (`in0`,
 * `in1`); a native level, or a CC2 level imported before the sides were named, still reads every wire on its own (CC2LP1 167).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, SignalLink } from '../types';
import type { EpoxyWorld } from './epoxyWorld';

const SIZE = 9;
const PLATE = 'signal_plate';
const BLOCK = 'dirt_block';
/** The player stands on plate A, a block holds plate B, plate C is free. */
const PLATE_A = { x: 2, y: 2 };
const PLATE_B = { x: 4, y: 2 };
const PLATE_C = { x: 6, y: 2 };
const GATE = { x: 4, y: 5 };
const CLONER = { x: 4, y: 7 };
const SETTLE_TICKS = 6;

/** The port of a plate's link: undefined for a link without port text, null for no link at all. */
type Port = 'in0' | 'in1' | undefined | null;

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

beforeEach(() => {
  loadTestConfigs();
});

/** A room with three plates wired into one gate (a port per plate, see Port), the gate feeding a clone machine. */
function level(gate: string, ports: readonly [Port, Port, Port], cc2: boolean): CompiledLevel {
  const terrain: string[][] = Array.from({ length: SIZE }, (_, y) =>
    Array.from({ length: SIZE }, (_, x) => (x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1 ? 'wall' : 'floor'))
  );
  for (const p of [PLATE_A, PLATE_B, PLATE_C]) terrain[p.y][p.x] = PLATE;
  terrain[GATE.y][GATE.x] = gate;
  terrain[CLONER.y][CLONER.x] = 'clone_machine';
  const links: SignalLink[] = [];
  [PLATE_A, PLATE_B, PLATE_C].forEach((p, i) => {
    const port = ports[i];
    if (port === null) return;
    links.push({ fromX: p.x, fromY: p.y, toX: GATE.x, toY: GATE.y, ...(port === undefined ? {} : { port }) });
  });
  links.push({ fromX: GATE.x, fromY: GATE.y, toX: CLONER.x, toY: CLONER.y });
  return {
    id: 'cc2_two_sided_gates',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { ...PLATE_A, dir: 'S' },
    terrain,
    items: Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => null)),
    entities: [{ type: BLOCK, x: PLATE_B.x, y: PLATE_B.y, dir: 'S' }],
    trapLinks: [],
    cloneLinks: [],
    signalLinks: links,
    ...(cc2 ? { rulesFlavor: 'cc' as const, cc2: {} as never } : {})
  };
}

/** The output of the gate once the plates have settled. */
function gateOutput(gate: string, ports: readonly [Port, Port, Port], cc2: boolean = true): boolean {
  const engine = new GameEngine();
  engine.loadLevel(level(gate, ports, cc2));
  for (let i = 0; i < SETTLE_TICKS; i++) engine.tick();
  const signals = world(engine).signals;
  if (signals === undefined) throw new Error('the level has no signal network');
  const width = SIZE;
  const index = signals.network.nodes.findIndex((node) => node.cell === GATE.y * width + GATE.x);
  return signals.state.lastOutputs[index] === true;
}

describe('CC2 engine: a two-input gate reads one net per side', () => {
  it('an AND is on when each side has one wire on, though a wire of one side is off', () => {
    expect(gateOutput('signal_gate_and_cc2', ['in0', 'in1', 'in0'])).toBe(true);
  });

  it('an AND with one side free of any wire stays off, though every wire it has is on', () => {
    expect(gateOutput('signal_gate_and_cc2', ['in0', 'in0', null])).toBe(false);
  });

  it('a XOR reads two wires on the same side as one input', () => {
    expect(gateOutput('signal_gate_xor_cc2', ['in0', 'in0', 'in1'])).toBe(true);
  });

  it('a NAND is off only when both sides are on', () => {
    expect(gateOutput('signal_gate_nand_cc2', ['in0', 'in1', 'in0'])).toBe(false);
    expect(gateOutput('signal_gate_nand_cc2', ['in0', 'in0', 'in1'])).toBe(true);
  });

  it('reads a link naming no side as the first side once another link of the gate names one (a link added in the editor)', () => {
    expect(gateOutput('signal_gate_and_cc2', ['in1', undefined, undefined])).toBe(true);
  });

  it('keeps every wire apart when the links name no side (an import made before the sides were named)', () => {
    expect(gateOutput('signal_gate_and_cc2', [undefined, undefined, undefined])).toBe(false);
  });

  it('keeps every wire apart on a native level, whatever the ports say', () => {
    expect(gateOutput('signal_gate_and', ['in0', 'in1', 'in0'], false)).toBe(false);
  });
});

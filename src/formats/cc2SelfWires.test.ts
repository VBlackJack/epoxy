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
 * CC2 rules 77 and 92: a counter, a latch, an AND, a XOR or a NAND gate whose output wire reaches one of its own inputs keeps that wire in
 * the cc2 record (Cc2LevelData.selfWires: the cell and the full port text), never in signalLinks and never in selfLinks (an older build
 * would drop that whole list, the OR and NOT gates with it). OR and NOT keep selfLinks; the diode (Lexy type 6, imported as OR) keeps
 * neither. The wire is added to the signal spec on the CC2 engine only, for a gate of those kinds already on the network.
 * Lexy reference: game.js do_wire_phase (a gate's output powers its circuit); tiletypes.js 2541-2640 (the gates and the counter).
 */

import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { isSelfWireList, stripInvalidTextFields } from '../config/ConfigValidation';
import { registryTileLookup } from '../core/epoxy/epoxySignals';
import { buildSignalNetwork } from '../core/epoxy/signalNetwork';
import { compileSignalSpec } from '../core/signalLinks';
import type { Cc2SelfWire, CompiledLevel } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { cc2GridHash, convertCc2Map } from './cc2ToEpoxy';
import type { Cc2ConvertOptions } from './cc2ToEpoxy';
import { buildCc2Wires } from './cc2Wires';
import { FLOOR_CODE, makeMap, modTile, player, put } from './cc2TestMaps';

const OPTIONS: Cc2ConvertOptions = { file: 'one.c2m', order: 3, sha256: 'ab'.repeat(32) };
const PINK = 0x5e;
const GATE = 0x5c;
const COUNTER_AT_NINE = 0x27;
const N = 0x1;
const E = 0x2;
const S = 0x4;
const W = 0x8;
const NAND_EAST = 0x15;
const AND_EAST = 0x05;
const XOR_EAST = 0x0d;
const OR_EAST = 0x09;
const DIODE_EAST = 0x19;
const LATCH_CW_EAST = 0x11;
const LATCH_CCW_EAST = 0x41;
const WIDTH = 6;
const HEIGHT = 5;
const COUNTER_X = 2;
const COUNTER_Y = 2;
const COUNTER_CELL = COUNTER_Y * WIDTH + COUNTER_X;
const OTHER_CELL = 0;
const LOOP_WIDTH = 5;
const LOOP_HEIGHT = 3;
const GATE_CELL = LOOP_WIDTH + 1;

beforeAll(() => {
  loadTestConfigs();
});

const wire = (x: number, y: number, mod: number) => put(x, y, modTile(FLOOR_CODE, mod));

/**
 * A counter at (2,2): the overflow output on its west side, the count-down input on its south, the count-up input on its east (fed by a
 * pink button at (3,2)). The wire from the west side runs round to the south side.
 */
function downLoopMap() {
  return makeMap(WIDTH, HEIGHT, [
    player(5, 4),
    put(3, COUNTER_Y, modTile(PINK, W)),
    put(COUNTER_X, COUNTER_Y, modTile(GATE, COUNTER_AT_NINE)),
    wire(1, 2, E | S),
    wire(1, 3, N | E),
    wire(2, 3, N | W)
  ]);
}

/**
 * The same counter with both inputs on the wire of its overflow output: the loop also runs over the top to the east side, where the pink
 * button at (4,2) feeds the same net.
 */
function bothLoopMap() {
  return makeMap(WIDTH, HEIGHT, [
    player(5, 4),
    put(4, COUNTER_Y, modTile(PINK, W)),
    put(COUNTER_X, COUNTER_Y, modTile(GATE, COUNTER_AT_NINE)),
    wire(3, 2, W | E | N),
    wire(3, 1, S | W),
    wire(2, 1, E | W),
    wire(1, 1, E | S),
    wire(1, 2, N | E | S),
    wire(1, 3, N | E),
    wire(2, 3, N | W)
  ]);
}

/** A two-input gate facing east at (1,1) wired to its own input (the loop of cc2SelfLinks.test.ts). */
function gateLoopMap(gateMod: number) {
  return makeMap(LOOP_WIDTH, LOOP_HEIGHT, [
    player(4, 2),
    put(1, 2, modTile(PINK, N)),
    put(1, 1, modTile(GATE, gateMod)),
    wire(2, 1, W | N | E),
    wire(2, 0, S | W),
    wire(1, 0, E | S)
  ]);
}

/** The loop of gateLoopMap run round to the south input instead: a pink button over the gate feeds its north input. */
function gateSouthLoopMap(gateMod: number) {
  return makeMap(LOOP_WIDTH, LOOP_HEIGHT + 1, [
    player(4, 3),
    put(1, 0, modTile(PINK, S)),
    put(1, 1, modTile(GATE, gateMod)),
    wire(2, 1, W | S),
    wire(2, 2, N | W),
    wire(1, 2, E | N)
  ]);
}

describe('cc2Wires counter self wires', () => {
  it('records the overflow wired to the count-down input, outside the links and selfLinks', () => {
    const result = buildCc2Wires(downLoopMap());
    expect(result.selfWires).toEqual([{ cell: COUNTER_CELL, port: 'out0>in1' }]);
    expect(result.selfLinks).toBeUndefined();
    expect(result.links.some((l) => l.fromX === l.toX && l.fromY === l.toY)).toBe(false);
  });

  it('records both inputs when the wire of the overflow reaches both, sorted by port', () => {
    const result = buildCc2Wires(bothLoopMap());
    expect(result.selfWires).toEqual([
      { cell: COUNTER_CELL, port: 'out0>in0' },
      { cell: COUNTER_CELL, port: 'out0>in1' }
    ]);
    expect(result.selfLinks).toBeUndefined();
  });

  it('records nothing for a counter that reads no output of its own', () => {
    const map = makeMap(WIDTH, HEIGHT, [put(3, COUNTER_Y, modTile(PINK, W)), put(COUNTER_X, COUNTER_Y, modTile(GATE, COUNTER_AT_NINE))]);
    expect(buildCc2Wires(map).selfWires).toBeUndefined();
  });

  it('keeps an OR gate in selfLinks, with no self wire', () => {
    const result = buildCc2Wires(gateLoopMap(OR_EAST));
    expect(result.selfLinks).toEqual([GATE_CELL]);
    expect(result.selfWires).toBeUndefined();
  });

  it('keeps an AND, XOR or NAND self wire with its port, outside selfLinks', () => {
    for (const mod of [AND_EAST, XOR_EAST, NAND_EAST]) {
      const result = buildCc2Wires(gateLoopMap(mod));
      expect(result.selfLinks, `0x${mod.toString(16)}`).toBeUndefined();
      expect(result.selfWires, `0x${mod.toString(16)}`).toEqual([{ cell: GATE_CELL, port: 'out0>in1' }]);
    }
  });

  it('keeps a latch self wire with the port of its rotation: the clock is on the side after the facing, clockwise', () => {
    const ports = (mod: number, south: boolean) => buildCc2Wires((south ? gateSouthLoopMap : gateLoopMap)(mod)).selfWires;
    expect(ports(LATCH_CW_EAST, false)).toEqual([{ cell: GATE_CELL, port: 'out0>in0' }]);
    expect(ports(LATCH_CCW_EAST, false)).toEqual([{ cell: GATE_CELL, port: 'out0>in1' }]);
    expect(ports(LATCH_CW_EAST, true)).toEqual([{ cell: GATE_CELL, port: 'out0>in1' }]);
    expect(ports(LATCH_CCW_EAST, true)).toEqual([{ cell: GATE_CELL, port: 'out0>in0' }]);
  });

  it('keeps no self wire for the diode, which is in neither list', () => {
    const result = buildCc2Wires(gateLoopMap(DIODE_EAST));
    expect(result.selfLinks).toBeUndefined();
    expect(result.selfWires).toBeUndefined();
  });
});

describe('the cc2 record of a counter self wire', () => {
  it('carries the wire, leaves signalLinks, the grid hash and the level id alone', () => {
    const { level } = convertCc2Map(downLoopMap(), OPTIONS);
    expect(level.cc2?.selfWires).toEqual([{ cell: COUNTER_CELL, port: 'out0>in1' }]);
    expect(level.cc2?.selfLinks).toBeUndefined();
    expect((level.signalLinks ?? []).some((l) => l.fromX === l.toX && l.fromY === l.toY)).toBe(false);
    // The hash reads the grid parts only, so it matches the stored one and does not depend on the field.
    expect(cc2GridHash(level)).toBe(level.cc2?.gridHash);
    const { cc2: _record, ...grid } = level;
    expect(cc2GridHash(grid)).toBe(level.cc2?.gridHash);
    expect(level.id).toBe('cc2_level_3');
  });

  it('has no field for a level without a counter loop', () => {
    const { level } = convertCc2Map(makeMap(WIDTH, HEIGHT, [player(0, 0)]), OPTIONS);
    expect(level.cc2 !== undefined && 'selfWires' in level.cc2).toBe(false);
  });

  it('keeps a good list and drops a malformed one alone, the other fields with it', () => {
    const { level } = convertCc2Map(downLoopMap(), OPTIONS);
    const record = level.cc2 as NonNullable<CompiledLevel['cc2']>;
    expect(stripInvalidTextFields(level)).toBe(level);
    const wire = (cell: number, port: string): Cc2SelfWire => ({ cell, port });
    const bads: unknown[] = [
      'x',
      [],
      [{ cell: 1 }],
      [{ port: 'out0>in1' }],
      [wire(-1, 'out0>in1')],
      [wire(1.5, 'out0>in1')],
      [wire(1, 'in1')],
      [wire(1, 'out0')],
      [wire(1, 'out0>in2')],
      [wire(1, 'in1>out0')],
      [wire(1, 'out0>in1>x')],
      [wire(5, 'out0>in1'), wire(2, 'out0>in1')],
      [wire(2, 'out0>in1'), wire(2, 'out0>in0')],
      [wire(2, 'out0>in1'), wire(2, 'out0>in1')],
      [null]
    ];
    for (const bad of bads) {
      const kept = stripInvalidTextFields({ ...level, cc2: { ...record, selfLinks: [3], selfWires: bad as Cc2SelfWire[] } });
      expect(kept.cc2 !== undefined && 'selfWires' in kept.cc2, JSON.stringify(bad)).toBe(false);
      // The OR and NOT list is checked on its own: it survives.
      expect(kept.cc2?.selfLinks, JSON.stringify(bad)).toEqual([3]);
      expect(kept.cc2?.gridHash).toBe(record.gridHash);
      expect(kept.cc2?.sha256).toBe(record.sha256);
    }
    expect(isSelfWireList([wire(2, 'out0>in0'), wire(2, 'out0>in1'), wire(7, 'out1>in0')])).toBe(true);
  });

  it('a malformed selfLinks list does not take the good selfWires down', () => {
    const { level } = convertCc2Map(downLoopMap(), OPTIONS);
    const kept = stripInvalidTextFields({ ...level, cc2: { ...(level.cc2 as NonNullable<CompiledLevel['cc2']>), selfLinks: [4, 4] } });
    expect(kept.cc2?.selfLinks).toBeUndefined();
    expect(kept.cc2?.selfWires).toEqual([{ cell: COUNTER_CELL, port: 'out0>in1' }]);
  });
});

describe('compileSignalSpec counter self wires', () => {
  const compile = (level: CompiledLevel) => compileSignalSpec(level, registryTileLookup);
  const selfIn = (level: CompiledLevel) => (compile(level)?.links ?? []).filter((l) => l.from === l.to);

  it('adds the wire of a counter on the CC2 engine, with its port, after the other links', () => {
    const { level } = convertCc2Map(downLoopMap(), OPTIONS);
    const spec = compile(level);
    expect(selfIn(level)).toEqual([{ from: COUNTER_CELL, to: COUNTER_CELL, port: 'out0>in1' }]);
    expect(spec?.links[spec.links.length - 1]).toEqual({ from: COUNTER_CELL, to: COUNTER_CELL, port: 'out0>in1' });
  });

  it('adds both inputs of a counter, one link each', () => {
    const { level } = convertCc2Map(bothLoopMap(), OPTIONS);
    expect(selfIn(level)).toEqual([
      { from: COUNTER_CELL, to: COUNTER_CELL, port: 'out0>in0' },
      { from: COUNTER_CELL, to: COUNTER_CELL, port: 'out0>in1' }
    ]);
  });

  it('never adds it to a level without the cc2 record (a native level)', () => {
    const { level } = convertCc2Map(downLoopMap(), OPTIONS);
    const { cc2: _cc2, ...native } = level;
    expect(selfIn(native as CompiledLevel)).toEqual([]);
  });

  it('skips a cell that is not a counter, outside the grid, without a full port, or listed twice', () => {
    const { level } = convertCc2Map(downLoopMap(), OPTIONS);
    const record = level.cc2 as NonNullable<CompiledLevel['cc2']>;
    const withWires = (selfWires: unknown): CompiledLevel => ({ ...level, cc2: { ...record, selfWires: selfWires as Cc2SelfWire[] } });
    expect(selfIn(withWires([{ cell: 3 * 0 + 3, port: 'out0>in1' }]))).toEqual([]);
    expect(selfIn(withWires([{ cell: OTHER_CELL, port: 'out0>in1' }]))).toEqual([]);
    expect(selfIn(withWires([{ cell: WIDTH * HEIGHT, port: 'out0>in1' }]))).toEqual([]);
    expect(selfIn(withWires([{ cell: COUNTER_CELL, port: 'in1' }]))).toEqual([]);
    expect(selfIn(withWires([{ cell: COUNTER_CELL, port: 'out0>in1' }, { cell: COUNTER_CELL, port: 'out0>in1' }]))).toHaveLength(1);
    expect(selfIn(withWires('x'))).toEqual([]);
  });

  it('adds the wire of an AND, XOR or NAND gate and of a latch, with its port', () => {
    for (const mod of [AND_EAST, XOR_EAST, NAND_EAST]) {
      const { level } = convertCc2Map(gateLoopMap(mod), OPTIONS);
      expect(selfIn(level), `0x${mod.toString(16)}`).toEqual([{ from: GATE_CELL, to: GATE_CELL, port: 'out0>in1' }]);
    }
    const latch = convertCc2Map(gateLoopMap(LATCH_CCW_EAST), OPTIONS).level;
    expect(selfIn(latch)).toEqual([{ from: GATE_CELL, to: GATE_CELL, port: 'out0>in1' }]);
  });

  it('does not add an OR gate twice: its selfLinks entry is the one link, a self wire entry on it is skipped', () => {
    const { level } = convertCc2Map(gateLoopMap(OR_EAST), OPTIONS);
    const record = level.cc2 as NonNullable<CompiledLevel['cc2']>;
    expect(selfIn(level)).toEqual([{ from: GATE_CELL, to: GATE_CELL }]);
    const forced: CompiledLevel = { ...level, cc2: { ...record, selfWires: [{ cell: GATE_CELL, port: 'out0>in1' }] } };
    expect(selfIn(forced)).toEqual([{ from: GATE_CELL, to: GATE_CELL }]);
  });

  it('skips an AND gate wire on a cell that is not a gate of those kinds, outside the grid or without a full port', () => {
    const { level } = convertCc2Map(gateLoopMap(AND_EAST), OPTIONS);
    const record = level.cc2 as NonNullable<CompiledLevel['cc2']>;
    const withWires = (selfWires: unknown): CompiledLevel => ({ ...level, cc2: { ...record, selfWires: selfWires as Cc2SelfWire[] } });
    expect(selfIn(withWires([{ cell: OTHER_CELL, port: 'out0>in1' }]))).toEqual([]);
    expect(selfIn(withWires([{ cell: LOOP_WIDTH * LOOP_HEIGHT, port: 'out0>in1' }]))).toEqual([]);
    expect(selfIn(withWires([{ cell: GATE_CELL, port: 'in1' }]))).toEqual([]);
    expect(selfIn(withWires([{ cell: GATE_CELL, port: 'out0>in1' }, { cell: GATE_CELL, port: 'out0>in1' }]))).toHaveLength(1);
  });

  it('downgrade: with the field removed the spec holds every other link', () => {
    const { level } = convertCc2Map(downLoopMap(), OPTIONS);
    const record = { ...(level.cc2 as NonNullable<CompiledLevel['cc2']>) };
    const full = compile(level)?.links ?? [];
    delete record.selfWires;
    const stripped = compile({ ...level, cc2: record })?.links ?? [];
    expect(stripped).toEqual(full.filter((l) => l.from !== l.to));
    expect(stripped.length).toBeGreaterThan(0);
  });

  it('builds an acyclic network with the gate-delay option, a cycle without it', () => {
    const { level } = convertCc2Map(downLoopMap(), OPTIONS);
    const spec = compile(level) as NonNullable<ReturnType<typeof compile>>;
    expect(buildSignalNetwork(spec.nodes, spec.links, { gateDelay: true }).cycles).toEqual([]);
    expect(buildSignalNetwork(spec.nodes, spec.links).cycles).toHaveLength(1);
  });
});

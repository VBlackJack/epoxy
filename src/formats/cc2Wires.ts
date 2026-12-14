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

import { compareCodeUnits } from '../core/compareCodeUnits';
import { formatSignalPort } from '../core/signalPorts';
import { SELF_LOOP_KINDS } from '../core/epoxy/signalNetwork';
import type { Cc2SelfWire, SignalLink } from '../core/types';
import type { Cc2Map } from './cc2Model';
import { Cc2Layer } from './cc2Model';
import { cc2TileInfo } from './cc2TileTable';
import { TRACK_SWITCH_FLAG } from './cc2Tracks';

/**
 * CC2 wires as topology. A wire is an overlay on a cell: the low nibble of the cell modifier names the sides the wire
 * leaves by (N, E, S, W = 1, 2, 4, 8) and the high nibble marks the sides that dive into a tunnel. The network of a
 * wire is the flood fill of wire cells joined side to side; a cell with all four sides is a crossing, whose two axes
 * stay apart; a tunnel joins two cells of the same row or column the way brackets match. The devices on the networks
 * are the sources (pink button), the gates, and the sinks. Only the connections are modelled, never the timing: a
 * level with wires is approximate in coverage, and a replay decides whether that is enough.
 *
 * Facts checked on the 200 official levels: tunnel bits are always a subset of the wire bits of the cell; a gate has
 * its output on the side it faces and its inputs on the two sides next to it (a NOT gate: the side behind it); the
 * gate modifier is the gate kind plus the facing (N, E, S, W = 0..3). The kind values below are read from the shape of
 * the neighbouring wires and are not verified against a CC2 reference; the unknown ones are kept as opaque gates.
 */

/** The four sides, in the order of the wire bits. */
export const SIDE_COUNT = 4;
const SIDE_N = 0;
const SIDE_E = 1;
const SIDE_S = 2;
const SIDE_W = 3;
const SIDE_OFFSETS_X: readonly number[] = [0, 1, 0, -1];
const SIDE_OFFSETS_Y: readonly number[] = [-1, 0, 1, 0];
const OPPOSITE_STEP = 2;
const RIGHT_STEP = 1;
const LEFT_STEP = 3;
const WIRE_NIBBLE_MASK = 0x0f;
const TUNNEL_SHIFT = 4;
const ALL_SIDES_MASK = 0x0f;
/** Axis groups of a crossing: north-south and east-west. */
const GROUP_MAIN = 0;
const GROUP_CROSS = 1;
const GROUPS_PER_CELL = 2;

/** Tile codes that carry a wire mask as their modifier. */
const CODE_FLOOR = 0x01;
const CODE_STEEL_WALL = 0x50;
const CODE_PINK_BUTTON = 0x5e;
const CODE_BLACK_BUTTON = 0x87;
const CODE_TOGGLE_SWITCH_OFF = 0x88;
const CODE_TOGGLE_SWITCH_ON = 0x89;
const CODE_LOGIC_GATE = 0x5c;
const CODE_TELEPORT_FIRST = 0x10;
const CODE_TELEPORT_RED = 0x10;
const CODE_TELEPORT_BLUE = 0x11;
const CODE_TELEPORT_LAST = 0x13;
const CODE_TRANSMOGRIFIER = 0x4e;
/** The railroad tile; its modifier holds the track bits, and the switch flag marks a switch a wire can advance. */
const CODE_TRACK = 0x4f;
/** Sinks and devices that take a wire from any side (no mask of their own). */
const CODE_CLONER_CC1 = 0x43;
const CODE_CLONER = 0x44;
const CODE_TRAP = 0x42;
const CODE_OPEN_TRAP = 0x41;
const CODE_FLAME_JET_OFF = 0x5f;
const CODE_FLAME_JET_ON = 0x60;
const CODE_PURPLE_FLOOR = 0x72;
const CODE_PURPLE_WALL = 0x73;
/** Force floors (north, east, south, west) and the green toggle floor and wall: tiles that flip when a wire end powers them. */
const CODE_POWER_FLIP_FIRST = 0x0a;
const CODE_POWER_FLIP_LAST = 0x0f;
/** The four swivel doors. */
const CODE_SWIVEL_FIRST = 0x48;
const CODE_SWIVEL_LAST = 0x4b;

/** Kinds of a logic gate, as the modifier names them. */
export type Cc2GateKind = 'not' | 'and' | 'or' | 'xor' | 'latch' | 'nand' | 'diode' | 'counter' | 'unknown';

/** Gate kind values: the modifier with its two low bits (the facing) cleared. */
const GATE_BASE_NOT = 0x00;
const GATE_BASE_AND = 0x04;
const GATE_BASE_OR = 0x08;
const GATE_BASE_XOR = 0x0c;
/** Clockwise latch: type (modifier >> 2) 4. */
const GATE_BASE_LATCH = 0x10;
const GATE_BASE_NAND = 0x14;
/** Diode: type 6, a one-input gate that passes its input to its output. */
const GATE_BASE_DIODE = 0x18;
/** Counter-clockwise latch: type 16, modifiers 0x40..0x43. */
const GATE_BASE_LATCH_CCW = 0x40;
const GATE_FACING_MASK = 0x03;
const GATE_BASE_MASK = 0xfc;
/** The counter gates are the ten values 0x1e..0x27 (the digit shown), and have no facing. */
const GATE_COUNTER_FIRST = 0x1e;
const GATE_COUNTER_LAST = 0x27;

const GATE_BASE_KIND: ReadonlyMap<number, Cc2GateKind> = new Map<number, Cc2GateKind>([
  [GATE_BASE_NOT, 'not'],
  [GATE_BASE_AND, 'and'],
  [GATE_BASE_OR, 'or'],
  [GATE_BASE_XOR, 'xor'],
  [GATE_BASE_LATCH, 'latch'],
  [GATE_BASE_NAND, 'nand'],
  [GATE_BASE_DIODE, 'diode'],
  [GATE_BASE_LATCH_CCW, 'latch']
]);

export interface Cc2Gate {
  kind: Cc2GateKind;
  /** Side the gate outputs to (0 N, 1 E, 2 S, 3 W); undefined for a counter or an unknown kind. */
  facing?: number;
}

/** Decodes the modifier of a logic gate tile (none means 0: a NOT gate facing north). */
export function decodeCc2Gate(mod: number | undefined): Cc2Gate {
  const value = mod ?? 0;
  if (value >= GATE_COUNTER_FIRST && value <= GATE_COUNTER_LAST) return { kind: 'counter' };
  const kind = GATE_BASE_KIND.get(value & GATE_BASE_MASK);
  return kind === undefined ? { kind: 'unknown' } : { kind, facing: value & GATE_FACING_MASK };
}

/** Whether the modifier of a gate is the counter-clockwise latch (data on the first input, clock on the second). */
export function isCc2CounterClockwiseLatch(mod: number | undefined): boolean {
  return ((mod ?? 0) & GATE_BASE_MASK) === GATE_BASE_LATCH_CCW;
}

/** What a cell is to the wires. */
type Role = 'wire' | 'source' | 'gate' | 'sink';

/** What a node is in a report. */
export type Cc2WireNodeKind =
  | 'pink_button'
  | 'toggle_switch'
  | 'black_button'
  | 'logic_gate'
  | 'cloner'
  | 'trap'
  | 'flame_jet'
  | 'purple'
  | 'power_flip'
  | 'teleport'
  | 'transmogrifier'
  | 'track';

interface CellInfo {
  role: Role;
  kind?: Cc2WireNodeKind;
  /** Whether Epoxy plays this node (so a link may start or end there). */
  supported: boolean;
  /** Wire sides the device uses; ALL_SIDES_MASK for a device that takes a wire from any side. */
  mask: number;
  tunnels: number;
  gate?: Cc2Gate;
  /** A latch gate only: the counter-clockwise rotation. */
  latchCcw?: boolean;
  /** A plain floor (not a steel wall) that carries a wire: a player holding the lightning bolt powers its nets from here. */
  floor?: boolean;
  /**
   * A source only: how the device carries a wire through itself. 'cross' (the black button in Lexy) conducts between opposite
   * wired sides, north with south and east with west; an absent value means the device only starts or ends a wire.
   */
  conducts?: 'cross';
}

/** A device the wires touch that Epoxy cannot play as a link end. */
export interface Cc2UnsupportedNode {
  x: number;
  y: number;
  kind: Cc2WireNodeKind;
  /** 'source' feeds a network, 'sink' is fed by one. */
  end: 'source' | 'sink';
}

export interface Cc2WireResult {
  /** Signal links in canonical order, from supported sources and gates to supported gates and sinks. */
  links: SignalLink[];
  /** Whether any cell carries a wire. */
  hasWires: boolean;
  /** Whether any cell carries a tunnel bit. */
  hasTunnels: boolean;
  /** Cells of the devices a wire reaches as an input (sinks), sorted by place: the cells whose tile may need its wired form. */
  wiredSinks: Array<{ x: number; y: number }>;
  /**
   * The wire floors a player holding the lightning bolt powers, sorted by place; filled only when asked for (see
   * Cc2WireOptions) and only for floors on a net that something reads. Each is a source of the links.
   */
  chargeFloors?: Array<{ x: number; y: number }>;
  /** Devices on a network that Epoxy cannot play, sorted by place. */
  unsupported: Cc2UnsupportedNode[];
  /** Human-readable notes (tunnel without a partner, gate of unknown kind). */
  warnings: string[];
  /**
   * The wired blue teleports grouped by wire network: cell indices, ascending inside a list, lists ordered by their first
   * cell. Absent when the map holds no blue pad with a wire nibble.
   */
  teleportNets?: number[][];
  /**
   * Cell indices (ascending) of the supported OR and NOT gates whose output wire reaches one of their own inputs (Lexy powers the
   * circuit from the gate's output, so the input reads it one wire phase later: an OR gate latches). Never in the links; absent
   * when there is none.
   */
  selfLinks?: number[];
  /**
   * The supported counters, latches, AND, XOR and NAND gates whose output wire reaches one of their own inputs, one entry per output
   * and input pair: the cell index and the full port text (`out1>in0`). Sorted by cell, then by port text. Never in the links; absent
   * when there is none. The OR and NOT gates keep selfLinks. The diode (Lexy type 6, imported as OR) is in neither list: its
   * self wire is still dropped.
   */
  selfWires?: Cc2SelfWire[];
}

function terrainTile(cell: { tiles: { code: number; mod?: number }[] }): { code: number; mod?: number } | undefined {
  for (let i = cell.tiles.length - 1; i >= 0; i--) {
    if (cc2TileInfo(cell.tiles[i].code)?.layer === Cc2Layer.Terrain) return cell.tiles[i];
  }
  return undefined;
}

function classify(code: number, mod: number | undefined): CellInfo | null {
  const wires = (mod ?? 0) & WIRE_NIBBLE_MASK;
  const tunnels = ((mod ?? 0) >> TUNNEL_SHIFT) & WIRE_NIBBLE_MASK;
  if (code === CODE_FLOOR || code === CODE_STEEL_WALL) {
    return wires === 0 ? null : { role: 'wire', supported: true, mask: wires, tunnels, ...(code === CODE_FLOOR ? { floor: true } : {}) };
  }
  if (code === CODE_PINK_BUTTON) return { role: 'source', kind: 'pink_button', supported: true, mask: wires, tunnels: 0 };
  if (code === CODE_TOGGLE_SWITCH_OFF || code === CODE_TOGGLE_SWITCH_ON) {
    return { role: 'source', kind: 'toggle_switch', supported: true, mask: wires, tunnels: 0 };
  }
  if (code === CODE_BLACK_BUTTON) return { role: 'source', kind: 'black_button', supported: true, mask: wires, tunnels: 0, conducts: 'cross' };
  if (code === CODE_LOGIC_GATE) {
    const gate = decodeCc2Gate(mod);
    const supported = gate.kind !== 'unknown';
    return { role: 'gate', kind: 'logic_gate', supported, mask: ALL_SIDES_MASK, tunnels: 0, gate, latchCcw: isCc2CounterClockwiseLatch(mod) };
  }
  if (code === CODE_CLONER || code === CODE_CLONER_CC1) {
    // The modifier of a clone machine holds its arrow, not wires: it takes a wire from any side.
    return { role: 'sink', kind: 'cloner', supported: true, mask: ALL_SIDES_MASK, tunnels: 0 };
  }
  // A wire end that touches a force floor, a green toggle floor or wall or a swivel door powers it (Lexy: any tile with an
  // on_power action): the force floor reverses, the toggle flips and the swivel turns clockwise on the rising edge. The tile
  // takes a wire from any side (its modifier holds no wire bits that matter here).
  if ((code >= CODE_POWER_FLIP_FIRST && code <= CODE_POWER_FLIP_LAST) || (code >= CODE_SWIVEL_FIRST && code <= CODE_SWIVEL_LAST)) {
    return { role: 'sink', kind: 'power_flip', supported: true, mask: ALL_SIDES_MASK, tunnels: 0 };
  }
  if (code === CODE_TRAP || code === CODE_OPEN_TRAP) {
    return { role: 'sink', kind: 'trap', supported: true, mask: ALL_SIDES_MASK, tunnels: 0 };
  }
  if (code === CODE_FLAME_JET_OFF || code === CODE_FLAME_JET_ON) {
    return { role: 'sink', kind: 'flame_jet', supported: true, mask: ALL_SIDES_MASK, tunnels: 0 };
  }
  if (code === CODE_PURPLE_FLOOR || code === CODE_PURPLE_WALL) {
    return { role: 'sink', kind: 'purple', supported: true, mask: ALL_SIDES_MASK, tunnels: 0 };
  }
  if (code >= CODE_TELEPORT_FIRST && code <= CODE_TELEPORT_LAST) {
    // Only the red pad follows its wire (the powered twin pair); a wired blue, yellow or green pad is not played as a link end.
    return wires === 0 ? null : { role: 'sink', kind: 'teleport', supported: code === CODE_TELEPORT_RED, mask: wires, tunnels: 0 };
  }
  if (code === CODE_TRANSMOGRIFIER) {
    // The Epoxy transmogrifier pair follows its input: a wire switches it on and off.
    return wires === 0 ? null : { role: 'sink', kind: 'transmogrifier', supported: true, mask: wires, tunnels: 0 };
  }
  if (code === CODE_TRACK) {
    // A track switch takes a wire from any side (the modifier holds track bits, not wires). The Epoxy track cell is a
    // flip sink: it advances its switch on the rising edge of its input and a wired switch moves by wire only.
    return ((mod ?? 0) & TRACK_SWITCH_FLAG) === 0
      ? null
      : { role: 'sink', kind: 'track', supported: true, mask: ALL_SIDES_MASK, tunnels: 0 };
  }
  return null;
}

/** Minimal union-find over small integers. */
class DisjointSet {
  private readonly parent: number[];

  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, i) => i);
  }

  find(a: number): number {
    let root = a;
    while (this.parent[root] !== root) root = this.parent[root];
    let cursor = a;
    while (this.parent[cursor] !== root) {
      const next = this.parent[cursor];
      this.parent[cursor] = root;
      cursor = next;
    }
    return root;
  }

  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent[ra] = rb;
  }
}

/**
 * The gates whose own output wire reaching one of their inputs is kept as a self wire, with its ports: a counter, a latch and the
 * two-input gates the OR self link does not cover. Lexy powers the circuit from the gate's output in the same wire phase, and every
 * logic_gate reads its inputs from the last wire phase (game.js do_wire_phase, tiletypes.js update_power_emission), so such a wire is a
 * one-phase feedback: an AND fed back to one side holds itself on while its other side stays on.
 */
const SELF_WIRE_GATE_KINDS: ReadonlySet<Cc2GateKind> = new Set<Cc2GateKind>(['counter', 'latch', 'and', 'xor', 'nand']);

/** The CC2 gates with two inputs, one on each side next to the facing one (Lexy and, or, xor, nand). */
const TWO_SIDED_GATE_KINDS: ReadonlySet<Cc2GateKind> = new Set<Cc2GateKind>(['and', 'or', 'xor', 'nand']);

/**
 * The sides of a counter gate, which has no facing: it reads as if facing north, the overflow output on the west, the
 * underflow output on the north, the count-up input on the east and the count-down input on the south [Lexy's Labyrinth
 * logic_gate _gate_types, counter].
 */
const COUNTER_PORT_SIDES: ReadonlyMap<number, string> = new Map<number, string>([
  [SIDE_W, 'out0'],
  [SIDE_N, 'out1'],
  [SIDE_E, 'in0'],
  [SIDE_S, 'in1']
]);

/**
 * The port a data latch, a counter or a two-input gate reads or drives on a side, as an Epoxy port name (see signalPorts.ts),
 * or undefined for a device without ordered ports. The Epoxy data latch takes its data on in0 and its clock on in1; a clockwise CC2
 * latch has its clock on the side after its facing and its data on the side before, a counter-clockwise one the reverse.
 */
function devicePortName(info: CellInfo, side: number): string | undefined {
  if (info.role !== 'gate' || info.gate === undefined) return undefined;
  if (info.gate.kind === 'counter') return COUNTER_PORT_SIDES.get(side);
  if (TWO_SIDED_GATE_KINDS.has(info.gate.kind) && info.gate.facing !== undefined) {
    // Lexy _gate_types: clockwise from the facing side come out0, in0, nothing, in1. Each side is one input, the wires
    // meeting it are one net, so the gate reads that net and not every wire on its own.
    if (side === (info.gate.facing + RIGHT_STEP) % SIDE_COUNT) return 'in0';
    if (side === (info.gate.facing + LEFT_STEP) % SIDE_COUNT) return 'in1';
    return undefined;
  }
  if (info.gate.kind !== 'latch' || info.gate.facing === undefined) return undefined;
  const afterFacing = (info.gate.facing + RIGHT_STEP) % SIDE_COUNT;
  const clockwiseClock = side === afterFacing;
  return clockwiseClock === (info.latchCcw !== true) ? 'in1' : 'in0';
}

/** The output half of a port name (`out0`, `out1`), as a port pair; empty for an input name. */
function outPortOf(name: string): { out?: 0 | 1 } {
  return name === 'out0' ? { out: 0 } : name === 'out1' ? { out: 1 } : {};
}

/** The input half of a port name (`in0`, `in1`), as a port pair; empty for an output name. */
function inPortOf(name: string): { in?: 0 | 1 } {
  return name === 'in0' ? { in: 0 } : name === 'in1' ? { in: 1 } : {};
}

/** A way a device meets a network: it drives it (output) or reads it (input). */
type PortKind = 'out' | 'in';

/**
 * The sides of a device with the direction of each: a source outputs on its mask; a sink reads on its mask; a gate
 * outputs on the side it faces and reads on the sides next to it (a NOT gate: behind it).
 */
function devicePorts(info: CellInfo): Map<number, PortKind> {
  const ports = new Map<number, PortKind>();
  if (info.role === 'gate') {
    if (info.gate?.kind === 'counter') {
      for (const [side, port] of COUNTER_PORT_SIDES) ports.set(side, port.startsWith('out') ? 'out' : 'in');
      return ports;
    }
    const facing = info.gate?.facing;
    if (facing === undefined) return ports;
    ports.set(facing, 'out');
    if (info.gate?.kind === 'not' || info.gate?.kind === 'diode') ports.set((facing + OPPOSITE_STEP) % SIDE_COUNT, 'in');
    else {
      ports.set((facing + LEFT_STEP) % SIDE_COUNT, 'in');
      ports.set((facing + RIGHT_STEP) % SIDE_COUNT, 'in');
    }
    return ports;
  }
  const kind: PortKind = info.role === 'source' ? 'out' : 'in';
  for (let side = 0; side < SIDE_COUNT; side++) if ((info.mask & (1 << side)) !== 0) ports.set(side, kind);
  return ports;
}

/** Whether a cell carries wire nets of its own sides: a wire, or a device that conducts a wire through itself. */
function hasSideNets(info: CellInfo | null | undefined): info is CellInfo {
  return info !== null && info !== undefined && (info.role === 'wire' || info.conducts !== undefined);
}

/** What buildCc2Wires is asked for besides the wires. */
export interface Cc2WireOptions {
  /** Make every wire floor on a net that something reads a source of that net (the lightning bolt powers the cell it stands on). */
  chargeFloors?: boolean;
}

/**
 * Builds the wire networks of a map and the signal links between its devices. Pure and deterministic.
 */
export function buildCc2Wires(map: Cc2Map, options: Cc2WireOptions = {}): Cc2WireResult {
  const { width, height } = map;
  const cells: (CellInfo | null)[] = map.cells.map((cell) => {
    const tile = terrainTile(cell);
    return tile === undefined ? null : classify(tile.code, tile.mod);
  });
  const warnings: string[] = [];
  const unsupported: Cc2UnsupportedNode[] = [];
  const result: Cc2WireResult = { links: [], hasWires: false, hasTunnels: false, wiredSinks: [], unsupported, warnings };
  const total = width * height;
  if (map.cells.length !== total) return result;

  // Net ids: one per cell and axis group. A non-crossing wire cell uses the main group for every side.
  const netOf = (index: number, side: number): number | undefined => {
    const info = cells[index];
    if (!hasSideNets(info)) return undefined;
    if ((info.mask & (1 << side)) === 0) return undefined;
    // A wire splits its axes only as a full crossing; a conducting device always keeps its two axes apart.
    const crossing = info.mask === ALL_SIDES_MASK || info.conducts === 'cross';
    const group = crossing && (side === SIDE_E || side === SIDE_W) ? GROUP_CROSS : GROUP_MAIN;
    return index * GROUPS_PER_CELL + group;
  };

  const nets = new DisjointSet(total * GROUPS_PER_CELL);
  // Attachments of devices to nets, and direct device-to-device links, resolved after the unions.
  const attachments: Array<{ net: number; node: number; port: PortKind; name?: string }> = [];
  const direct: Array<{ from: number; to: number; fromName?: string; toName?: string }> = [];

  for (let index = 0; index < total; index++) {
    const info = cells[index];
    if (info === null || info === undefined) continue;
    if (info.role === 'wire') result.hasWires = true;
    if (info.tunnels !== 0) result.hasTunnels = true;
    if (info.role === 'source' || info.role === 'gate') {
      if (info.mask !== 0) result.hasWires = true;
    }
  }

  // A device that conducts is also a driver of every net of its wired sides.
  for (let index = 0; index < total; index++) {
    const info = cells[index];
    if (info === null || info === undefined || info.conducts === undefined) continue;
    for (let side = 0; side < SIDE_COUNT; side++) {
      const net = netOf(index, side);
      if (net !== undefined) attachments.push({ net, node: index, port: 'out' });
    }
  }

  // Side-by-side connections.
  for (let index = 0; index < total; index++) {
    const info = cells[index];
    if (info === null || info === undefined) continue;
    const x = index % width;
    const y = Math.floor(index / width);
    const ports = info.role === 'wire' ? undefined : devicePorts(info);
    for (let side = 0; side < SIDE_COUNT; side++) {
      const tunnelBit = 1 << side;
      if (info.role === 'wire' && (info.tunnels & tunnelBit) !== 0) continue;
      const nx = x + SIDE_OFFSETS_X[side];
      const ny = y + SIDE_OFFSETS_Y[side];
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const neighbourIndex = ny * width + nx;
      const neighbour = cells[neighbourIndex];
      if (neighbour === null || neighbour === undefined) continue;
      const back = (side + OPPOSITE_STEP) % SIDE_COUNT;
      if (neighbour.role === 'wire' && (neighbour.tunnels & (1 << back)) !== 0) continue;
      const mine = hasSideNets(info) ? netOf(index, side) : ports?.has(side) ? ports.get(side) : undefined;
      if (mine === undefined) continue;
      const theirs =
        hasSideNets(neighbour) ? netOf(neighbourIndex, back) : devicePorts(neighbour).get(back);
      if (theirs === undefined) continue;
      if (typeof mine === 'number' && typeof theirs === 'number') nets.union(mine, theirs);
      else if (typeof theirs === 'number' && typeof mine === 'string') {
        const name = devicePortName(info, side);
        attachments.push({ net: theirs, node: index, port: mine, ...(name === undefined ? {} : { name }) });
      } else if (typeof mine === 'string' && typeof theirs === 'string' && mine === 'out' && theirs === 'in') {
        const fromName = devicePortName(info, side);
        const toName = devicePortName(neighbour, back);
        direct.push({
          from: index,
          to: neighbourIndex,
          ...(fromName === undefined ? {} : { fromName }),
          ...(toName === undefined ? {} : { toName })
        });
      }
      // The wire-side half of a device meeting is recorded from the device's own turn above.
    }
  }

  // Tunnels: open on the east and south sides, close on the west and north sides, like brackets in a row or column.
  const pairTunnels = (openSide: number, closeSide: number, lines: number, length: number, cellAt: (line: number, i: number) => number): void => {
    for (let line = 0; line < lines; line++) {
      const stack: number[] = [];
      for (let i = 0; i < length; i++) {
        const index = cellAt(line, i);
        const info = cells[index];
        if (info === null || info === undefined || info.role !== 'wire') continue;
        if ((info.tunnels & (1 << closeSide)) !== 0) {
          const opener = stack.pop();
          const here = netOf(index, closeSide);
          const there = opener === undefined ? undefined : netOf(opener, openSide);
          if (opener === undefined || here === undefined || there === undefined) {
            warnings.push(`tunnel without a partner at ${index % width},${Math.floor(index / width)}`);
          } else nets.union(here, there);
        }
        if ((info.tunnels & (1 << openSide)) !== 0) stack.push(index);
      }
      for (const left of stack) warnings.push(`tunnel without a partner at ${left % width},${Math.floor(left / width)}`);
    }
  };
  pairTunnels(SIDE_E, SIDE_W, height, width, (line, i) => line * width + i);
  pairTunnels(SIDE_S, SIDE_N, width, height, (line, i) => i * width + line);

  // Devices per net root.
  interface Attached {
    node: number;
    name?: string;
  }
  const drivers = new Map<number, Attached[]>();
  const readers = new Map<number, Attached[]>();
  for (const attachment of attachments) {
    const root = nets.find(attachment.net);
    const table = attachment.port === 'out' ? drivers : readers;
    const list = table.get(root);
    const attached: Attached = { node: attachment.node, ...(attachment.name === undefined ? {} : { name: attachment.name }) };
    if (list === undefined) table.set(root, [attached]);
    else if (!list.some((other) => other.node === attached.node && other.name === attached.name)) list.push(attached);
  }

  // The lightning bolt: a player holding it powers every net of the floor cell they stand on, so each wire floor of a net
  // that something reads becomes a driver of that net (a crossing floor drives both of its axes).
  if (options.chargeFloors === true) {
    const charged = new Set<number>();
    for (let index = 0; index < total; index++) {
      const info = cells[index];
      if (info === null || info === undefined || info.floor !== true) continue;
      const groups = info.mask === ALL_SIDES_MASK ? [GROUP_MAIN, GROUP_CROSS] : [GROUP_MAIN];
      for (const group of groups) {
        const root = nets.find(index * GROUPS_PER_CELL + group);
        if ((readers.get(root) ?? []).length === 0) continue;
        const list = drivers.get(root);
        if (list === undefined) drivers.set(root, [{ node: index }]);
        else if (!list.some((other) => other.node === index)) list.push({ node: index });
        charged.add(index);
      }
    }
    result.chargeFloors = [...charged].sort((a, b) => a - b).map((index) => ({ x: index % width, y: Math.floor(index / width) }));
  }

  const seen = new Set<string>();
  const selfLinks = new Set<number>();
  const selfWires = new Map<string, Cc2SelfWire>();
  const unsupportedSeen = new Set<string>();
  const links: SignalLink[] = [];
  const note = (index: number, end: 'source' | 'sink'): void => {
    const info = cells[index] as CellInfo;
    const key = `${index}:${end}`;
    if (unsupportedSeen.has(key) || info.kind === undefined) return;
    unsupportedSeen.add(key);
    unsupported.push({ x: index % width, y: Math.floor(index / width), kind: info.kind, end });
    if (info.kind === 'logic_gate' && info.gate !== undefined) {
      warnings.push(`gate of kind ${info.gate.kind} at ${index % width},${Math.floor(index / width)} is not played`);
    }
  };
  const emit = (from: number, to: number, fromName?: string, toName?: string): void => {
    if (from === to) {
      // Only a supported OR or NOT gate keeps its self link, and a supported counter, latch, AND, XOR or NAND its self wires; the other kinds drop it.
      const own = cells[from] as CellInfo;
      if (own.role === 'gate' && own.supported && SELF_LOOP_KINDS.has(own.gate?.kind as string)) selfLinks.add(from);
      else if (own.role === 'gate' && own.supported && own.gate !== undefined && SELF_WIRE_GATE_KINDS.has(own.gate.kind)) {
        const port = formatSignalPort({ out: outPortOf(fromName ?? '').out ?? 0, in: inPortOf(toName ?? '').in ?? 0 }) as string;
        selfWires.set(`${from}:${port}`, { cell: from, port });
      }
      return;
    }
    const source = cells[from] as CellInfo;
    const sink = cells[to] as CellInfo;
    if (!source.supported) {
      note(from, 'source');
      return;
    }
    if (!sink.supported) {
      note(to, 'sink');
      return;
    }
    // A port is named only where the device has ordered ports; the other links keep no port, as before.
    const port = formatSignalPort({
      ...(fromName === undefined ? {} : outPortOf(fromName)),
      ...(toName === undefined ? {} : inPortOf(toName))
    });
    const key = `${from}>${to}:${port ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    links.push({
      fromX: from % width,
      fromY: Math.floor(from / width),
      toX: to % width,
      toY: Math.floor(to / width),
      ...(port === undefined ? {} : { port })
    });
  };

  for (const [root, from] of drivers) {
    for (const source of from) {
      for (const sink of readers.get(root) ?? []) emit(source.node, sink.node, source.name, sink.name);
    }
  }
  for (const edge of direct) emit(edge.from, edge.to, edge.fromName, edge.toName);
  if (selfLinks.size > 0) result.selfLinks = [...selfLinks].sort((a, b) => a - b);
  if (selfWires.size > 0) result.selfWires = [...selfWires.values()].sort((a, b) => a.cell - b.cell || compareCodeUnits(a.port, b.port));

  // Every sink a wire touches, whether or not a source feeds it: such a device is played in its wired form.
  const reached = new Set<number>();
  for (const list of readers.values()) for (const attached of list) reached.add(attached.node);
  for (const edge of direct) reached.add(edge.to);
  result.wiredSinks = [...reached]
    .filter((index) => (cells[index] as CellInfo).role === 'sink')
    .sort((a, b) => a - b)
    .map((index) => ({ x: index % width, y: Math.floor(index / width) }));

  // A wired blue pad conducts: pads that share a net, directly or through another pad, are one network
  // [Lexy's Labyrinth tiletypes.js teleport_blue teleport_dest_order]. A pad whose wire meets nothing is a network of its own.
  const padCells: number[] = [];
  for (let index = 0; index < total; index++) {
    const tile = terrainTile(map.cells[index]);
    if (tile !== undefined && tile.code === CODE_TELEPORT_BLUE && cc2WireMask(tile.mod) !== 0) padCells.push(index);
  }
  if (padCells.length > 0) {
    const padSlot = new Map<number, number>(padCells.map((cell, slot) => [cell, slot]));
    const padGroups = new DisjointSet(padCells.length);
    const firstPadOfRoot = new Map<number, number>();
    for (const [root, list] of readers) {
      for (const attached of list) {
        const slot = padSlot.get(attached.node);
        if (slot === undefined) continue;
        const first = firstPadOfRoot.get(root);
        if (first === undefined) firstPadOfRoot.set(root, slot);
        else padGroups.union(first, slot);
      }
    }
    // Two pads side by side whose wire sides face each other conduct into one another.
    padCells.forEach((cell, slot) => {
      const mask = cc2WireMask(terrainTile(map.cells[cell])?.mod);
      for (let side = 0; side < SIDE_COUNT; side++) {
        if ((mask & (1 << side)) === 0) continue;
        const nx = (cell % width) + SIDE_OFFSETS_X[side];
        const ny = Math.floor(cell / width) + SIDE_OFFSETS_Y[side];
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const neighbour = padSlot.get(ny * width + nx);
        if (neighbour === undefined) continue;
        const back = (side + OPPOSITE_STEP) % SIDE_COUNT;
        if ((cc2WireMask(terrainTile(map.cells[padCells[neighbour]])?.mod) & (1 << back)) !== 0) padGroups.union(slot, neighbour);
      }
    });
    const byGroup = new Map<number, number[]>();
    padCells.forEach((cell, slot) => {
      const group = padGroups.find(slot);
      const list = byGroup.get(group);
      if (list === undefined) byGroup.set(group, [cell]);
      else list.push(cell);
    });
    result.teleportNets = [...byGroup.values()].sort((a, b) => a[0] - b[0]);
  }

  links.sort((a, b) => a.fromY - b.fromY || a.fromX - b.fromX || a.toY - b.toY || a.toX - b.toX);
  unsupported.sort((a, b) => a.y - b.y || a.x - b.x || compareCodeUnits(a.end, b.end));
  result.links = links;
  return result;
}

/** Wire sides of the modifier of a tile that carries wires: the low nibble. */
export function cc2WireMask(mod: number | undefined): number {
  return (mod ?? 0) & WIRE_NIBBLE_MASK;
}

/** Tunnel sides of the modifier of a wire tile: the high nibble. */
export function cc2TunnelMask(mod: number | undefined): number {
  return ((mod ?? 0) >> TUNNEL_SHIFT) & WIRE_NIBBLE_MASK;
}

/** Direction names of the four sides, for reports. */
export const CC2_SIDE_NAMES: readonly string[] = ['N', 'E', 'S', 'W'];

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

import { describe, expect, it } from 'vitest';
import { buildCc2Wires, decodeCc2Gate } from './cc2Wires';
import { FLOOR_CODE, makeMap, modTile, put } from './cc2TestMaps';

const PINK = 0x5e;
const CLONER = 0x44;
const GATE = 0x5c;
const TOGGLE_SWITCH = 0x88;
const PURPLE_WALL = 0x73;
const BLACK_BUTTON = 0x87;
const TOGGLE_WALL = 0x0e;
const N = 0x1;
const E = 0x2;
const S = 0x4;
const W = 0x8;
const TUNNEL_E = 0x20;
const TUNNEL_W = 0x80;
const ALL_SIDES = 0xf;

const wire = (x: number, y: number, mod: number) => put(x, y, modTile(FLOOR_CODE, mod));
const button = (x: number, y: number, mod: number) => put(x, y, modTile(PINK, mod));
const cloner = (x: number, y: number) => put(x, y, modTile(CLONER, E));

const link = (fromX: number, fromY: number, toX: number, toY: number) => ({ fromX, fromY, toX, toY });
/** A link into one side of a two-input gate: `in0` clockwise after its facing, `in1` the other side (Lexy _gate_types). */
const sideLink = (fromX: number, fromY: number, toX: number, toY: number, port: 'in0' | 'in1') => ({ fromX, fromY, toX, toY, port });

describe('gate modifier', () => {
  it('reads the kind and the facing', () => {
    expect(decodeCc2Gate(undefined)).toEqual({ kind: 'not', facing: 0 });
    expect(decodeCc2Gate(0x05)).toEqual({ kind: 'and', facing: 1 });
    expect(decodeCc2Gate(0x0a)).toEqual({ kind: 'or', facing: 2 });
    expect(decodeCc2Gate(0x0f)).toEqual({ kind: 'xor', facing: 3 });
    expect(decodeCc2Gate(0x11)).toEqual({ kind: 'latch', facing: 1 });
    expect(decodeCc2Gate(0x16)).toEqual({ kind: 'nand', facing: 2 });
  });

  it('reads the diode and both latch rotations', () => {
    expect(decodeCc2Gate(0x18)).toEqual({ kind: 'diode', facing: 0 });
    expect(decodeCc2Gate(0x1b)).toEqual({ kind: 'diode', facing: 3 });
    for (const mod of [0x40, 0x41, 0x42, 0x43]) expect(decodeCc2Gate(mod)).toEqual({ kind: 'latch', facing: mod & 3 });
  });

  it('keeps the values between the known gates unknown', () => {
    for (const mod of [0x1c, 0x28, 0x44, 0x7c]) expect(decodeCc2Gate(mod)).toEqual({ kind: 'unknown' });
  });

  it('reads counters and unknown values as gates without a facing', () => {
    expect(decodeCc2Gate(0x1e)).toEqual({ kind: 'counter' });
    expect(decodeCc2Gate(0x27)).toEqual({ kind: 'counter' });
    expect(decodeCc2Gate(0x1c)).toEqual({ kind: 'unknown' });
  });
});

describe('wire networks', () => {
  it('links a pink button to a clone machine along a plain wire', () => {
    const map = makeMap(5, 1, [button(0, 0, E), wire(1, 0, E | W), wire(2, 0, E | W), cloner(3, 0)]);
    const result = buildCc2Wires(map);
    expect(result.links).toEqual([link(0, 0, 3, 0)]);
    expect(result.hasWires).toBe(true);
    expect(result.hasTunnels).toBe(false);
  });

  it('does not link across a gap in the wire', () => {
    const map = makeMap(5, 1, [button(0, 0, E), wire(1, 0, E | W), cloner(3, 0)]);
    expect(buildCc2Wires(map).links).toEqual([]);
  });

  it('feeds every sink of the network, a green toggle wall included (Lexy powers any tile with an on_power action)', () => {
    const map = makeMap(3, 3, [
      button(1, 0, S),
      wire(1, 1, N | E | W),
      put(0, 1, { code: TOGGLE_WALL }),
      cloner(2, 1)
    ]);
    const result = buildCc2Wires(map);
    expect(result.links).toEqual([link(1, 0, 0, 1), link(1, 0, 2, 1)]);
    expect(result.unsupported).toEqual([]);
  });

  it('joins two sources of the same network to the same sink', () => {
    const map = makeMap(5, 1, [button(0, 0, E), wire(1, 0, E | W), wire(2, 0, E | W), button(4, 0, W), cloner(3, 0)]);
    // The second button reaches the clone machine directly, side by side.
    expect(buildCc2Wires(map).links).toEqual([link(0, 0, 3, 0), link(4, 0, 3, 0)]);
    expect(buildCc2Wires(makeMap(3, 1, [button(0, 0, E), wire(1, 0, E | W), button(2, 0, W)])).links).toEqual([]);
  });

  it('joins a tunnel to the cell that closes it', () => {
    // Wire in a tunnel from x=1 to x=4; the cells in between are not part of the network.
    const map = makeMap(6, 1, [
      button(0, 0, E),
      wire(1, 0, E | W | TUNNEL_E),
      wire(4, 0, E | W | TUNNEL_W),
      cloner(5, 0)
    ]);
    const result = buildCc2Wires(map);
    expect(result.links).toEqual([link(0, 0, 5, 0)]);
    expect(result.hasTunnels).toBe(true);
    expect(result.warnings).toEqual([]);
  });

  it('matches nested tunnels like brackets', () => {
    // A tunnels x=1 to x=4 and B tunnels x=2 to x=3: the inner pair must not be taken by the outer wire.
    const map = makeMap(5, 2, [
      button(0, 0, E),
      wire(1, 0, E | W | TUNNEL_E),
      wire(2, 0, S | E | TUNNEL_E),
      wire(3, 0, S | W | TUNNEL_W),
      wire(4, 0, S | W | TUNNEL_W),
      button(2, 1, N),
      cloner(3, 1),
      cloner(4, 1)
    ]);
    const links = buildCc2Wires(map).links;
    expect(links).toEqual([link(0, 0, 4, 1), link(2, 1, 3, 1)]);
  });

  it('matches tunnels along a column', () => {
    const map = makeMap(1, 6, [
      button(0, 0, S),
      put(0, 1, modTile(FLOOR_CODE, S | N | 0x40)),
      put(0, 4, modTile(FLOOR_CODE, S | N | 0x10)),
      cloner(0, 5)
    ]);
    expect(buildCc2Wires(map).links).toEqual([link(0, 0, 0, 5)]);
  });

  it('warns about a tunnel without a partner and keeps the cell a dead end', () => {
    const map = makeMap(4, 1, [button(0, 0, E), wire(1, 0, E | W | TUNNEL_E), cloner(3, 0)]);
    const result = buildCc2Wires(map);
    expect(result.links).toEqual([]);
    expect(result.warnings.length).toBe(1);
  });

  it('keeps the two axes of a four-wire crossing apart', () => {
    const map = makeMap(3, 3, [
      button(0, 1, E),
      wire(1, 1, ALL_SIDES),
      cloner(2, 1),
      button(1, 0, S),
      cloner(1, 2)
    ]);
    expect(buildCc2Wires(map).links).toEqual([link(1, 0, 1, 2), link(0, 1, 2, 1)]);
  });

  it('joins the sides of a three-wire junction', () => {
    const map = makeMap(3, 3, [button(0, 1, E), wire(1, 1, W | E | S), cloner(2, 1), cloner(1, 2)]);
    expect(buildCc2Wires(map).links).toEqual([link(0, 1, 2, 1), link(0, 1, 1, 2)]);
  });
});

describe('logic gates', () => {
  it('links the inputs of an AND gate to it and it to its output', () => {
    // An AND gate facing east: inputs on its north and south sides, the south one first (clockwise after the facing).
    const map = makeMap(3, 3, [button(1, 0, S), button(1, 2, N), put(1, 1, modTile(GATE, 0x05)), cloner(2, 1)]);
    expect(buildCc2Wires(map).links).toEqual([sideLink(1, 0, 1, 1, 'in1'), link(1, 1, 2, 1), sideLink(1, 2, 1, 1, 'in0')]);
  });

  it('reads a NOT gate from behind only', () => {
    // A NOT gate facing east takes its input from the west, not from the north.
    const map = makeMap(3, 3, [button(0, 1, E), button(1, 0, S), put(1, 1, modTile(GATE, 0x01)), cloner(2, 1)]);
    expect(buildCc2Wires(map).links).toEqual([link(0, 1, 1, 1), link(1, 1, 2, 1)]);
  });

  it('passes a gate output through a wire to a sink', () => {
    const map = makeMap(5, 3, [
      button(1, 0, S),
      button(1, 2, N),
      put(1, 1, modTile(GATE, 0x05)),
      wire(2, 1, E | W),
      cloner(3, 1)
    ]);
    expect(buildCc2Wires(map).links).toEqual([sideLink(1, 0, 1, 1, 'in1'), link(1, 1, 3, 1), sideLink(1, 2, 1, 1, 'in0')]);
  });

  it('links a NAND gate like the other two-input gates, now that Epoxy plays it', () => {
    const map = makeMap(3, 3, [button(0, 1, E), put(1, 1, modTile(GATE, 0x16)), cloner(1, 2)]);
    const result = buildCc2Wires(map);
    expect(result.links).toEqual([sideLink(0, 1, 1, 1, 'in0'), link(1, 1, 1, 2)]);
    expect(result.unsupported).toEqual([]);
  });
});

describe('wired devices Epoxy plays', () => {
  it('links a pink button to a purple wall', () => {
    const map = makeMap(5, 1, [button(0, 0, E), wire(1, 0, E | W), put(2, 0, { code: PURPLE_WALL }), cloner(3, 0)]);
    const result = buildCc2Wires(map);
    expect(result.links).toEqual([link(0, 0, 2, 0)]);
    expect(result.unsupported).toEqual([]);
    expect(result.wiredSinks).toEqual([{ x: 2, y: 0 }]);
  });

  it('links a pink button to a wired trap and a wired flame jet', () => {
    const map = makeMap(3, 3, [button(1, 0, S), wire(1, 1, N | E | W), put(0, 1, { code: 0x42 }), put(2, 1, { code: 0x5f })]);
    const result = buildCc2Wires(map);
    expect(result.links).toEqual([link(1, 0, 0, 1), link(1, 0, 2, 1)]);
    expect(result.unsupported).toEqual([]);
    expect(result.wiredSinks).toEqual([{ x: 0, y: 1 }, { x: 2, y: 1 }]);
  });

  it('counts a toggle switch and a black button as sources', () => {
    const toggle = makeMap(3, 1, [put(0, 0, modTile(TOGGLE_SWITCH, E)), wire(1, 0, E | W), cloner(2, 0)]);
    expect(buildCc2Wires(toggle).links).toEqual([link(0, 0, 2, 0)]);
    const black = makeMap(3, 1, [put(0, 0, modTile(BLACK_BUTTON, E)), wire(1, 0, E | W), cloner(2, 0)]);
    const result = buildCc2Wires(black);
    expect(result.links).toEqual([link(0, 0, 2, 0)]);
    expect(result.unsupported).toEqual([]);
  });

  it('marks a trap that a wire reaches even when nothing feeds the wire, and not a trap with no wire', () => {
    const map = makeMap(4, 1, [put(0, 0, { code: 0x42 }), wire(1, 0, W), put(3, 0, { code: 0x42 })]);
    const result = buildCc2Wires(map);
    expect(result.links).toEqual([]);
    expect(result.wiredSinks).toEqual([{ x: 0, y: 0 }]);
  });
});

describe('which sinks a wire reaches', () => {
  it('leaves a device plain when the side bit of the neighbouring wire does not point at it', () => {
    const map = makeMap(3, 2, [button(0, 0, E), wire(1, 0, W | S), put(2, 0, { code: 0x42 })]);
    const result = buildCc2Wires(map);
    expect(result.wiredSinks).toEqual([]);
    expect(result.links).toEqual([]);
  });

  it('reaches a device through a tunnel', () => {
    const map = makeMap(5, 1, [button(0, 0, E), wire(1, 0, W | E | TUNNEL_E), wire(3, 0, W | E | TUNNEL_W), put(4, 0, { code: 0x42 })]);
    const result = buildCc2Wires(map);
    expect(result.links).toEqual([link(0, 0, 4, 0)]);
    expect(result.wiredSinks).toEqual([{ x: 4, y: 0 }]);
  });
});

describe('devices Epoxy does not play', () => {
  it('reports a wired blue, yellow or green teleport sink', () => {
    for (const code of [0x11, 0x12, 0x13]) {
      const map = makeMap(5, 1, [button(0, 0, E), wire(1, 0, E | W), put(2, 0, modTile(code, W)), cloner(3, 0)]);
      const result = buildCc2Wires(map);
      expect(result.links, `0x${code.toString(16)}`).toEqual([]);
      expect(result.unsupported, `0x${code.toString(16)}`).toEqual([{ x: 2, y: 0, kind: 'teleport', end: 'sink' }]);
    }
  });

  it('links a wired red teleport and a wired transmogrifier as sinks of the wire', () => {
    for (const code of [0x10, 0x4e]) {
      const map = makeMap(5, 1, [button(0, 0, E), wire(1, 0, E | W), put(2, 0, modTile(code, W)), cloner(3, 0)]);
      const result = buildCc2Wires(map);
      expect(result.links, `0x${code.toString(16)}`).toEqual([link(0, 0, 2, 0)]);
      expect(result.unsupported, `0x${code.toString(16)}`).toEqual([]);
      expect(result.wiredSinks, `0x${code.toString(16)}`).toEqual([{ x: 2, y: 0 }]);
    }
  });

  it('gives a map with no wire no link', () => {
    const result = buildCc2Wires(makeMap(4, 4));
    expect(result).toEqual({ links: [], hasWires: false, hasTunnels: false, wiredSinks: [], unsupported: [], warnings: [] });
  });
});

describe('wired blue pad networks', () => {
  const BLUE = 0x11;
  const RED = 0x10;
  const pad = (x: number, y: number, mod: number) => put(x, y, modTile(BLUE, mod));
  const NS = N | S;
  const EW = E | W;

  it('keeps two crossing networks apart (Lexy teleport_blue teleport_dest_order, the lesson 6 shape)', () => {
    // A horizontal wire y=2 and a vertical wire x=2 cross at (2,2): each carries two pads and the networks stay apart.
    const map = makeMap(5, 5, [
      pad(0, 2, E),
      wire(1, 2, EW),
      wire(2, 2, ALL_SIDES),
      wire(3, 2, EW),
      pad(4, 2, W),
      pad(2, 0, S),
      wire(2, 1, NS),
      wire(2, 3, NS),
      pad(2, 4, N)
    ]);
    expect(buildCc2Wires(map).teleportNets).toEqual([
      [2, 22],
      [10, 14]
    ]);
  });

  it('gives a pad whose wire meets nothing a network of its own', () => {
    const map = makeMap(4, 1, [pad(0, 0, E), pad(3, 0, W), wire(1, 0, EW)]);
    // The wire at (1,0) reaches the pad at (0,0) only: the pad at (3,0) has a wire nibble with no wire to meet.
    expect(buildCc2Wires(map).teleportNets).toEqual([[0], [3]]);
  });

  it('joins two networks that meet at one pad, which conducts', () => {
    const map = makeMap(5, 1, [pad(0, 0, E), wire(1, 0, EW), pad(2, 0, EW), wire(3, 0, EW), pad(4, 0, W)]);
    expect(buildCc2Wires(map).teleportNets).toEqual([[0, 2, 4]]);
  });

  it('joins two touching pads whose wire sides face each other, and only then', () => {
    expect(buildCc2Wires(makeMap(2, 1, [pad(0, 0, E), pad(1, 0, W)])).teleportNets).toEqual([[0, 1]]);
    expect(buildCc2Wires(makeMap(2, 1, [pad(0, 0, E), pad(1, 0, N)])).teleportNets).toEqual([[0], [1]]);
    expect(buildCc2Wires(makeMap(2, 1, [pad(0, 0, N), pad(1, 0, W)])).teleportNets).toEqual([[0], [1]]);
    expect(buildCc2Wires(makeMap(1, 2, [pad(0, 0, S), pad(0, 1, N)])).teleportNets).toEqual([[0, 1]]);
  });

  it('carries no field without a wired blue pad', () => {
    expect(buildCc2Wires(makeMap(3, 1, [put(0, 0, { code: BLUE }), put(2, 0, { code: BLUE })])).teleportNets).toBeUndefined();
    expect(buildCc2Wires(makeMap(3, 1, [put(0, 0, modTile(RED, E)), wire(1, 0, EW)])).teleportNets).toBeUndefined();
    expect(buildCc2Wires(makeMap(3, 1, [button(0, 0, E), wire(1, 0, EW), cloner(2, 0)])).teleportNets).toBeUndefined();
  });
});

describe('a black button conducts straight through (Lexy wire_propagation_mode cross)', () => {
  const black = (x: number, y: number, mod: number) => put(x, y, modTile(BLACK_BUTTON, mod));
  const pairs = (map: ReturnType<typeof makeMap>) => buildCc2Wires(map).links.map((l) => `${l.fromX},${l.fromY}>${l.toX},${l.toY}`).sort();

  it('lets two black buttons in a row both drive the sink', () => {
    const map = makeMap(3, 1, [black(0, 0, E), black(1, 0, E | W), cloner(2, 0)]);
    expect(pairs(map)).toEqual(['0,0>2,0', '1,0>2,0']);
  });

  it('joins adjacent black buttons whose wired sides face each other, with no wire between them', () => {
    const map = makeMap(4, 1, [black(0, 0, E), black(1, 0, W | E), black(2, 0, W | E), cloner(3, 0)]);
    expect(pairs(map)).toEqual(['0,0>3,0', '1,0>3,0', '2,0>3,0']);
    // Without the facing side the two stay apart.
    const apart = makeMap(3, 1, [black(0, 0, N), black(1, 0, W | E), cloner(2, 0)]);
    expect(pairs(apart)).toEqual(['1,0>2,0']);
  });

  it('keeps north-south and east-west apart with every side wired', () => {
    // A wire east of the button reaches a sink to the south only through the button if the axes mixed: they must not.
    const map = makeMap(3, 3, [black(1, 1, ALL_SIDES), wire(2, 1, W | E), cloner(0, 1), cloner(1, 0), cloner(1, 2)]);
    expect(pairs(map)).toEqual(['1,1>0,1', '1,1>1,0', '1,1>1,2']);
    const carried = makeMap(3, 3, [button(1, 0, S), black(1, 1, ALL_SIDES), cloner(1, 2), cloner(0, 1), cloner(2, 1)]);
    // The pink button drives the north-south axis only: it feeds the sink to the south, not the sinks east and west.
    expect(pairs(carried)).toContain('1,0>1,2');
    expect(pairs(carried)).not.toContain('1,0>0,1');
    expect(pairs(carried)).not.toContain('1,0>2,1');
  });

  it('does not conduct around a corner (an L-shaped mask)', () => {
    const map = makeMap(3, 3, [button(1, 0, S), black(1, 1, N | E), cloner(2, 1)]);
    // The pink button reaches the north side only; the sink on the east side is fed by the black button itself, not by the pink one.
    expect(pairs(map)).toEqual(['1,1>2,1']);
  });

  it('conducts a pink button through a black button to a sink', () => {
    const map = makeMap(3, 1, [button(0, 0, E), black(1, 0, E | W), cloner(2, 0)]);
    expect(pairs(map)).toEqual(['0,0>2,0', '1,0>2,0']);
  });

  it('does not conduct through a pink button', () => {
    const map = makeMap(4, 1, [black(0, 0, E), button(1, 0, E | W), cloner(2, 0)]);
    expect(pairs(map)).toEqual(['1,0>2,0']);
    const behind = makeMap(3, 1, [black(0, 0, E), button(1, 0, E | W), wire(2, 0, W)]);
    expect(pairs(behind)).toEqual([]);
  });
});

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
 * CC2 rules 92: the import keeps the self wire of an AND, XOR, NAND or latch gate (its output wired to one of its own inputs), with
 * its port, and the gate reads its own output one wire phase later, as Lexy does (game.js do_wire_phase powers the circuit from the
 * gate; tiletypes.js logic_gate reads the powered edges of the last phase). Each room below is one gate fed back to a side, with a ball
 * or a glider rolling over pink buttons; the outputs per tic are the ones Lexy's Labyrinth gives (steam-strict) for the same room, as
 * the tic where the gate output changes and its cell. Rooms 43, 120, 124, 164 and 318 are reductions of random rooms that failed
 * without the rule; the bird room is the LittleBird case: a pulse of the pink button held by an AND gate through its self wire.
 * Without the self wires (what the import did before) every room differs from Lexy.
 */

import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { expandRuns, gateOutputs } from '../../test/cc2GateRoom';
import { loadTestConfigs } from '../../test/loadTestConfigs';

const TICS = 140;

interface LexyRoom {
  rows: string[];
  /** Lexy's gate outputs: [tic, cells on from that tic]. */
  lexy: Array<[number, string]>;
}

const ROOMS: Record<string, LexyRoom> = {
  'room 43 (NAND east, ball west)': {
    rows: ['###########', '#P#########', '###########', '###########', '###########', '#######6c##', '#######N9##', '#######5###', '#####L.p###', '###########'],
    lexy: [[0, '73'], [8, ''], [9, '73'], [24, ''], [25, '73'], [40, ''], [41, '73'], [56, ''], [57, '73'], [72, ''], [73, '73'], [88, ''], [89, '73'], [104, ''], [105, '73'], [120, ''], [121, '73'], [136, ''], [137, '73']]
  },
  'room 120 (NAND north, ball east)': {
    rows: ['###########', '#P#########', '###########', '###########', '###########', '#6c########', '#3ne#######', '###d#######', '###p....R##', '###########'],
    lexy: [[0, '68'], [20, ''], [21, '68'], [60, ''], [61, '68'], [100, ''], [101, '68']]
  },
  'room 124 (XOR east, glider west)': {
    rows: ['###########', '#P#########', '###########', '###########', '###########', '###########', '##Xc#######', '##7d#######', '##l########', '###########'],
    lexy: [[0, '68']]
  },
  'room 164 (XOR east, ball east)': {
    rows: ['###########', '#P#########', '###########', '###########', '###########', '####6c#####', '####X9#####', '####5######', '####p.R####', '###########'],
    lexy: [[0, ''], [8, '70'], [24, ''], [40, '70'], [56, ''], [72, '70'], [88, ''], [104, '70'], [120, ''], [136, '70']]
  },
  'room 318 (NAND east, glider east)': {
    rows: ['###########', '#P#########', '###########', '###########', '####6c#####', '####N9#####', '####d######', '####5######', '##r.p######', '###########'],
    lexy: [[0, '59'], [8, ''], [9, '59'], [48, ''], [49, '59'], [64, ''], [65, '59'], [104, ''], [105, '59'], [120, ''], [121, '59']]
  },
  'LittleBird: an AND gate holds a pulse of a pink button through its self wire': {
    rows: ['#########', '#oqec..##', '###A9####', '###Q#####', '#########'],
    lexy: [[0, ''], [4, '21']]
  }
};

beforeAll(() => {
  loadTestConfigs();
});

describe('CC2 engine: the self wire of an AND, XOR or NAND gate', () => {
  for (const [name, room] of Object.entries(ROOMS)) {
    it(`${name} follows Lexy, and does not without the self wire`, () => {
      const lexy = expandRuns(room.lexy, TICS);
      expect(gateOutputs(room.rows, TICS, true)).toEqual(lexy);
      expect(gateOutputs(room.rows, TICS, false)).not.toEqual(lexy);
    });
  }

  it('keeps the AND gate on after the pulse, with the second input held (the LittleBird hold)', () => {
    const { rows } = ROOMS['LittleBird: an AND gate holds a pulse of a pink button through its self wire'];
    const withWire = gateOutputs(rows, TICS, true);
    const without = gateOutputs(rows, TICS, false);
    expect(withWire.slice(4).every((on) => on === '21')).toBe(true);
    expect(without.slice(4).some((on) => on === '')).toBe(true);
  });
});

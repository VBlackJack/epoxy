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

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { loadTestConfigs } from '../test/loadTestConfigs';
import { LevelValidator } from './LevelValidator';
import type { Cc2LevelData, CompiledLevel, SignalLink, ValidationIssue } from './types';

const SIZE = 11;
const KEY_PREFIX = 'validator.issues.';
const SIGNAL_KEY_MARK = 'signal_';
const PLATE = 'signal_plate';
const AND = 'signal_gate_and';
const OR = 'signal_gate_or';
const NOT = 'signal_gate_not';
const XOR = 'signal_gate_xor';
const LATCH = 'signal_latch_off';
const DOOR = 'hold_door_red_closed';

type Cell = { x: number; y: number };
const P1: Cell = { x: 2, y: 8 };
const P2: Cell = { x: 4, y: 8 };
const GATE: Cell = { x: 3, y: 6 };
const GATE_B: Cell = { x: 5, y: 6 };
const DOOR_CELL: Cell = { x: 3, y: 4 };
const EMITTER: Cell = { x: 1, y: 2 };
const BEAM_DOOR: Cell = { x: 3, y: 2 };
const RECEIVER: Cell = { x: 5, y: 2 };
const EXIT_CELL: Cell = { x: 9, y: 9 };
const START: Cell = { x: 8, y: 8 };

const link = (from: Cell, to: Cell): SignalLink => ({ fromX: from.x, fromY: from.y, toX: to.x, toY: to.y });

function room(terrain: Array<[Cell, string]>, links: SignalLink[], ruleset: 'epoxy' | 'lynx' = 'epoxy'): CompiledLevel {
  const grid: string[][] = Array.from({ length: SIZE }, (_, y) =>
    Array.from({ length: SIZE }, (_, x) => (x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1 ? 'wall' : 'floor'))
  );
  grid[EXIT_CELL.y][EXIT_CELL.x] = 'exit';
  for (const [cell, id] of terrain) grid[cell.y][cell.x] = id;
  return {
    id: 'signal_validator_room',
    number: 1,
    password: 'TEST',
    ruleset,
    timeLimitSeconds: 100,
    chipsRequired: 0,
    playerStart: { ...START, dir: 'E' },
    terrain: grid,
    items: Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => null)),
    entities: [],
    trapLinks: [],
    cloneLinks: [],
    signalLinks: links
  };
}

function issuesOf(level: CompiledLevel): ValidationIssue[] {
  return LevelValidator.validate(level).issues;
}

function find(level: CompiledLevel, key: string): ValidationIssue | undefined {
  return issuesOf(level).find((issue) => issue.i18nKey === `${KEY_PREFIX}${key}.label`);
}

const signalIssues = (level: CompiledLevel): ValidationIssue[] =>
  issuesOf(level).filter((issue) => issue.i18nKey.includes(SIGNAL_KEY_MARK));

beforeEach(() => loadTestConfigs());

describe('signal wiring checks', () => {
  it('reports nothing on a clean plate, AND gate and door wiring', () => {
    const level = room(
      [[P1, PLATE], [P2, PLATE], [GATE, AND], [DOOR_CELL, DOOR]],
      [link(P1, GATE), link(P2, GATE), link(GATE, DOOR_CELL)]
    );
    expect(signalIssues(level)).toEqual([]);
    expect(issuesOf(level).filter((i) => i.i18nKey.includes('hold_door'))).toEqual([]);
  });

  it('refuses a hold door with more than one input, located', () => {
    const level = room([[P1, PLATE], [P2, PLATE], [DOOR_CELL, DOOR]], [link(P1, DOOR_CELL), link(P2, DOOR_CELL)]);
    const issue = find(level, 'signal_sink_inputs');
    expect(issue?.severity).toBe('error');
    expect(issue?.params).toMatchObject({ x: DOOR_CELL.x, y: DOOR_CELL.y, count: 1 });
  });

  it('refuses a colour that has both pressure plates and signal doors', () => {
    const level = room([[P1, PLATE], [DOOR_CELL, DOOR], [{ x: 7, y: 7 }, 'pressure_plate_red']], [link(P1, DOOR_CELL)]);
    const issue = find(level, 'signal_colour_mixed');
    expect(issue?.severity).toBe('error');
    expect(issue?.params).toMatchObject({ x: DOOR_CELL.x, y: DOOR_CELL.y });
  });

  it('refuses a NOT gate without exactly one input', () => {
    const none = room([[GATE, NOT], [DOOR_CELL, DOOR]], [link(GATE, DOOR_CELL)]);
    expect(find(none, 'signal_not_inputs')?.severity).toBe('error');
    expect(find(none, 'signal_gate_no_input')).toBeUndefined();
    const two = room(
      [[P1, PLATE], [P2, PLATE], [GATE, NOT], [DOOR_CELL, DOOR]],
      [link(P1, GATE), link(P2, GATE), link(GATE, DOOR_CELL)]
    );
    expect(find(two, 'signal_not_inputs')?.severity).toBe('error');
    const one = room([[P1, PLATE], [GATE, NOT], [DOOR_CELL, DOOR]], [link(P1, GATE), link(GATE, DOOR_CELL)]);
    expect(find(one, 'signal_not_inputs')).toBeUndefined();
  });

  it('refuses an AND, OR, XOR or latch gate with no input', () => {
    for (const gate of [AND, OR, XOR, LATCH]) {
      const level = room([[GATE, gate], [DOOR_CELL, DOOR]], [link(GATE, DOOR_CELL)]);
      const issue = find(level, 'signal_gate_no_input');
      expect(issue?.severity, gate).toBe('error');
      expect(issue?.params, gate).toMatchObject({ x: GATE.x, y: GATE.y, count: 1 });
    }
  });

  it('refuses a cycle between two gates', () => {
    const level = room(
      [[P1, PLATE], [GATE, OR], [GATE_B, OR], [DOOR_CELL, DOOR]],
      [link(P1, GATE), link(GATE, GATE_B), link(GATE_B, GATE), link(GATE_B, DOOR_CELL)]
    );
    const issue = find(level, 'signal_cycle');
    expect(issue?.severity).toBe('error');
    expect(issue?.params).toMatchObject({ x: GATE.x, y: GATE.y, count: 2 });
  });

  it('warns about a link whose ends are not devices', () => {
    const level = room([[P1, PLATE], [DOOR_CELL, DOOR]], [link(P1, DOOR_CELL), link({ x: 6, y: 6 }, DOOR_CELL)]);
    const issue = find(level, 'signal_link_dangling');
    expect(issue?.severity).toBe('warning');
    expect(issue?.params).toMatchObject({ x: 6, y: 6, count: 1 });
  });

  it('warns about a signal plate that drives nothing', () => {
    const level = room([[P1, PLATE], [P2, PLATE], [DOOR_CELL, DOOR]], [link(P1, DOOR_CELL)]);
    const issue = find(level, 'signal_source_unlinked');
    expect(issue?.severity).toBe('warning');
    expect(issue?.params).toMatchObject({ x: P2.x, y: P2.y, count: 1 });
  });

  it('checks nothing under the Lynx rules', () => {
    const level = room([[P1, PLATE], [P2, PLATE], [DOOR_CELL, DOOR]], [link(P1, DOOR_CELL), link(P2, DOOR_CELL)], 'lynx');
    expect(signalIssues(level)).toEqual([]);
  });
});

/** An emitter beams east through a hold door at BEAM_DOOR to a receiver; the receiver drives that door. */
function worldLoop(path: 'direct' | 'not' | 'xor' | 'and' | 'latch'): CompiledLevel {
  const terrain: Array<[Cell, string]> = [[EMITTER, 'laser_emitter_e'], [BEAM_DOOR, DOOR], [RECEIVER, 'laser_receiver_red']];
  if (path === 'direct') return room(terrain, [link(RECEIVER, BEAM_DOOR)]);
  const gate = { not: NOT, xor: XOR, and: AND, latch: LATCH }[path];
  return room([...terrain, [GATE, gate]], [link(RECEIVER, GATE), link(GATE, BEAM_DOOR)]);
}

describe('signal world loops through a laser receiver', () => {
  it('warns when the loop does not invert (the receiver holds its own door open)', () => {
    for (const path of ['direct', 'and'] as const) {
      const level = worldLoop(path);
      const even = find(level, 'signal_world_loop_even');
      expect(even?.severity, path).toBe('warning');
      expect(even?.params, path).toMatchObject({ x: RECEIVER.x, y: RECEIVER.y, count: 1 });
      expect(find(level, 'signal_world_loop_odd'), path).toBeUndefined();
    }
  });

  it('refuses a loop that inverts through a NOT gate (the door would flicker)', () => {
    const level = worldLoop('not');
    const odd = find(level, 'signal_world_loop_odd');
    expect(odd?.severity).toBe('error');
    expect(odd?.params).toMatchObject({ x: RECEIVER.x, y: RECEIVER.y, count: 1 });
    expect(find(level, 'signal_world_loop_even')).toBeUndefined();
  });

  it('counts a path through a XOR gate as an error', () => {
    expect(find(worldLoop('xor'), 'signal_world_loop_odd')?.severity).toBe('error');
  });

  it('gives only the warning for a path through a latch, which is edge-triggered and settles', () => {
    const level = worldLoop('latch');
    expect(find(level, 'signal_world_loop_odd')).toBeUndefined();
    expect(find(level, 'signal_world_loop_even')?.severity).toBe('warning');
  });

  it('gives the same result for two receivers that reach the same door colour', () => {
    const second: Cell = { x: 5, y: 3 };
    const emitter2: Cell = { x: 1, y: 3 };
    const level = room(
      [[EMITTER, 'laser_emitter_e'], [BEAM_DOOR, DOOR], [RECEIVER, 'laser_receiver_red'], [{ x: 3, y: 3 }, DOOR],
        [emitter2, 'laser_emitter_e'], [second, 'laser_receiver_red'], [GATE, NOT]],
      [link(RECEIVER, GATE), link(second, GATE), link(GATE, BEAM_DOOR)]
    );
    const odd = find(level, 'signal_world_loop_odd');
    expect(odd?.severity).toBe('error');
    expect(odd?.params).toMatchObject({ x: RECEIVER.x, y: RECEIVER.y, count: 2 });
  });

  it('reports nothing when the door is not on the beam of its receiver', () => {
    const level = room(
      [[EMITTER, 'laser_emitter_e'], [RECEIVER, 'laser_receiver_red'], [GATE, NOT], [DOOR_CELL, DOOR]],
      [link(RECEIVER, GATE), link(GATE, DOOR_CELL)]
    );
    expect(find(level, 'signal_world_loop_odd')).toBeUndefined();
    expect(find(level, 'signal_world_loop_even')).toBeUndefined();
  });
});

describe('signal-driven doors count as openable', () => {
  const GATED_DOOR: Cell = { x: 6, y: 8 };

  /** A wall column with one hold door in it, between the player and the exit. */
  function gated(links: SignalLink[]): CompiledLevel {
    const wall: Array<[Cell, string]> = [];
    for (let y = 1; y < SIZE - 1; y++) wall.push([{ x: 6, y }, 'wall']);
    return room([...wall, [GATED_DOOR, DOOR], [P1, PLATE]], links);
  }

  it('reports no unreachable exit and no plate-less door when a signal drives the door', () => {
    const level = gated([link(P1, GATED_DOOR)]);
    level.playerStart = { x: 5, y: 8, dir: 'E' };
    const keys = issuesOf(level).map((i) => i.i18nKey);
    expect(keys).not.toContain(`${KEY_PREFIX}unreachable_exit.label`);
    expect(keys).not.toContain(`${KEY_PREFIX}hold_door_no_plate.label`);
    expect(keys).not.toContain(`${KEY_PREFIX}hold_door_wrong_start.label`);
  });

  it('still reports the unreachable exit and the plate-less door when nothing drives the door', () => {
    const level = gated([]);
    level.playerStart = { x: 5, y: 8, dir: 'E' };
    const keys = issuesOf(level).map((i) => i.i18nKey);
    expect(keys).toContain(`${KEY_PREFIX}hold_door_no_plate.label`);
    expect(keys).toContain(`${KEY_PREFIX}unreachable_exit.label`);
  });
});

describe('pulse buttons and edge sinks', () => {
  const PULSE = 'signal_button';
  const LAUNCHER = 'shot_launcher_e';
  const CLONER = 'clone_machine';
  const SINK: Cell = { x: 7, y: 3 };

  it('warns when a pulse button drives a hold door with no latch in between', () => {
    const direct = room([[P1, PULSE], [DOOR_CELL, DOOR]], [link(P1, DOOR_CELL)]);
    const issue = find(direct, 'signal_pulse_door');
    expect(issue?.severity).toBe('warning');
    expect(issue?.params).toMatchObject({ x: P1.x, y: P1.y, count: 1 });
    for (const gate of [NOT, XOR, OR, AND]) {
      const level = room([[P1, PULSE], [GATE, gate], [DOOR_CELL, DOOR]], [link(P1, GATE), link(GATE, DOOR_CELL)]);
      expect(find(level, 'signal_pulse_door')?.severity, gate).toBe('warning');
    }
  });

  it('does not warn when a latch holds the pulse, or for a held plate', () => {
    const latched = room([[P1, PULSE], [GATE, LATCH], [DOOR_CELL, DOOR]], [link(P1, GATE), link(GATE, DOOR_CELL)]);
    expect(find(latched, 'signal_pulse_door')).toBeUndefined();
    const viaGateAndLatch = room(
      [[P1, PULSE], [GATE, NOT], [GATE_B, LATCH], [DOOR_CELL, DOOR]],
      [link(P1, GATE), link(GATE, GATE_B), link(GATE_B, DOOR_CELL)]
    );
    expect(find(viaGateAndLatch, 'signal_pulse_door')).toBeUndefined();
    const plate = room([[P1, PLATE], [DOOR_CELL, DOOR]], [link(P1, DOOR_CELL)]);
    expect(find(plate, 'signal_pulse_door')).toBeUndefined();
  });

  it('does not warn for a pulse that drives a launcher, and keeps the link', () => {
    const level = room([[P1, PULSE], [SINK, LAUNCHER]], [link(P1, SINK)]);
    expect(signalIssues(level)).toEqual([]);
    const cloner = room([[P1, PULSE], [SINK, CLONER]], [link(P1, SINK)]);
    expect(signalIssues(cloner)).toEqual([]);
  });

  it('refuses more than one input on an edge sink', () => {
    const level = room([[P1, PULSE], [P2, PULSE], [SINK, LAUNCHER]], [link(P1, SINK), link(P2, SINK)]);
    expect(find(level, 'signal_sink_inputs')?.severity).toBe('error');
  });

  it('warns when a clone machine spawns its clone on a pulse button that drives it', () => {
    const feeding = room([[SINK, CLONER], [{ x: 8, y: 3 }, PULSE]], [link({ x: 8, y: 3 }, SINK)]);
    feeding.entities = [{ type: 'dirt_block', x: SINK.x, y: SINK.y, dir: 'E' }];
    const issue = find(feeding, 'signal_cloner_self_feed');
    expect(issue?.severity).toBe('warning');
    expect(issue?.params).toMatchObject({ x: SINK.x, y: SINK.y, count: 1 });
    // The clone appears elsewhere, or the button there drives something else.
    const away = room([[SINK, CLONER], [P1, PULSE]], [link(P1, SINK)]);
    away.entities = [{ type: 'dirt_block', x: SINK.x, y: SINK.y, dir: 'E' }];
    expect(find(away, 'signal_cloner_self_feed')).toBeUndefined();
    const other = room([[SINK, CLONER], [{ x: 8, y: 3 }, PULSE], [P1, PULSE], [{ x: 7, y: 5 }, LAUNCHER]], [
      link(P1, SINK),
      link({ x: 8, y: 3 }, { x: 7, y: 5 })
    ]);
    other.entities = [{ type: 'dirt_block', x: SINK.x, y: SINK.y, dir: 'E' }];
    expect(find(other, 'signal_cloner_self_feed')).toBeUndefined();
  });

  it('takes the template direction of the clone link of the machine', () => {
    const feeding = room([[SINK, CLONER], [{ x: 7, y: 4 }, PULSE]], [link({ x: 7, y: 4 }, SINK)]);
    feeding.cloneLinks = [{ buttonX: 2, buttonY: 2, clonerX: SINK.x, clonerY: SINK.y, templateType: 'dirt_block', templateDir: 'S' }];
    expect(find(feeding, 'signal_cloner_self_feed')?.severity).toBe('warning');
  });

  it('does not count a launcher sink in the parity of a world loop (no spurious flicker error)', () => {
    // The receiver holds its own door open (an even loop) and also feeds a launcher through a NOT gate.
    const level = room(
      [[EMITTER, 'laser_emitter_e'], [BEAM_DOOR, DOOR], [RECEIVER, 'laser_receiver_red'], [GATE, NOT], [SINK, LAUNCHER]],
      [link(RECEIVER, BEAM_DOOR), link(RECEIVER, GATE), link(GATE, SINK)]
    );
    expect(find(level, 'signal_world_loop_odd')).toBeUndefined();
    expect(find(level, 'signal_world_loop_even')?.severity).toBe('warning');
  });
});

describe('launchers driven by a signal link', () => {
  it('does not report a launcher that only a signal link drives as never firing', () => {
    const sink: Cell = { x: 7, y: 3 };
    const level = room([[P1, 'signal_button'], [sink, 'shot_launcher_e']], [link(P1, sink)]);
    expect(find(level, 'shot_launcher_unlinked')).toBeUndefined();
    const alone = room([[sink, 'shot_launcher_e']], []);
    expect(find(alone, 'shot_launcher_unlinked')?.severity).toBe('warning');
  });
});

describe('reach walk with signal-driven clone machines and shot launchers', () => {
  const PULSE = 'signal_button';
  const BUTTON_CELL: Cell = { x: 2, y: 3 };
  const MACHINE: Cell = { x: 2, y: 5 };
  const GAP: Cell = { x: 5, y: 5 };
  const FAR_EXIT: Cell = { x: 8, y: 5 };
  const WEST_START: Cell = { x: 2, y: 8 };

  /** A wall column across the room with a one-cell gap, the start on the west and the exit on the east. */
  function divided(terrain: Array<[Cell, string]>, links: SignalLink[]): CompiledLevel {
    const column: Array<[Cell, string]> = [];
    for (let y = 1; y < SIZE - 1; y++) if (y !== GAP.y) column.push([{ x: GAP.x, y }, 'wall']);
    const level = room([...column, [EXIT_CELL, 'floor'], [FAR_EXIT, 'exit'], ...terrain], links);
    level.playerStart = { ...WEST_START, dir: 'E' };
    return level;
  }

  const unreachableKeys = (level: CompiledLevel): string[] =>
    issuesOf(level)
      .map((issue) => issue.i18nKey)
      .filter((key) => key.startsWith(`${KEY_PREFIX}unreachable_`));

  it('counts the blocks of a clone machine fired by a pulse button', () => {
    const level = divided([[BUTTON_CELL, PULSE], [MACHINE, 'clone_machine'], [GAP, 'water']], [link(BUTTON_CELL, MACHINE)]);
    level.entities = [{ type: 'dirt_block', x: MACHINE.x, y: MACHINE.y, dir: 'E' }];
    expect(unreachableKeys(level)).toEqual([]);
  });

  it('removes the bomb a pulse-fired launcher shoots along its row', () => {
    const level = divided([[BUTTON_CELL, PULSE], [MACHINE, 'shot_launcher_e']], [link(BUTTON_CELL, MACHINE)]);
    level.items[GAP.y][GAP.x] = 'bomb';
    expect(unreachableKeys(level)).toEqual([]);
  });

  it('still reports the unreachable exit when no signal links the launcher', () => {
    const level = divided([[MACHINE, 'shot_launcher_e']], []);
    level.items[GAP.y][GAP.x] = 'bomb';
    expect(unreachableKeys(level)).toContain(`${KEY_PREFIX}unreachable_exit.label`);
  });

  it('still fills the water with a block once the bomb and the cloner are signal driven', () => {
    const launcher: Cell = { x: 2, y: 4 };
    const cloner: Cell = { x: 2, y: 6 };
    const water: Cell = { x: 7, y: 5 };
    const second: Array<[Cell, string]> = [];
    for (let y = 1; y < SIZE - 1; y++) if (y !== water.y) second.push([{ x: water.x, y }, 'wall']);
    const level = divided(
      [
        [BUTTON_CELL, PULSE],
        [launcher, 'shot_launcher_e'],
        [cloner, 'clone_machine'],
        ...second,
        [water, 'water']
      ],
      [link(BUTTON_CELL, launcher), link(BUTTON_CELL, cloner)]
    );
    level.items[GAP.y][GAP.x] = 'bomb';
    level.items[FAR_EXIT.y][FAR_EXIT.x] = 'chip';
    level.chipsRequired = 1;
    // The only block is the one the signal-driven cloner holds: it must fill the water once the launcher cleared the bomb.
    level.entities = [{ type: 'dirt_block', x: cloner.x, y: cloner.y, dir: 'E' }];
    expect(unreachableKeys(level)).toEqual([]);
    level.solution = 'EEEEE';
    expect(unreachableKeys(level)).toEqual([]);
  });
});

describe('gates wired to their own input on a CC2 level (wave 17)', () => {
  const CC2_RECORD = { v: 1, sha256: 'ab'.repeat(32), file: 'one.c2m', order: 1, gridHash: 'x' } as Cc2LevelData;
  const cellIndex = (cell: Cell): number => cell.y * SIZE + cell.x;
  /** The level as a CC2 import: the cc2 record, with the self links of the listed gate cells. */
  const cc2 = (level: CompiledLevel, selfLinks?: Cell[]): CompiledLevel => ({
    ...level,
    cc2: { ...CC2_RECORD, ...(selfLinks === undefined ? {} : { selfLinks: selfLinks.map(cellIndex) }) }
  });

  it('reports no cycle for an OR gate that reads its own output (a latch)', () => {
    const level = room([[P1, PLATE], [GATE, OR], [DOOR_CELL, DOOR]], [link(P1, GATE), link(GATE, DOOR_CELL)]);
    expect(find(cc2(level, [GATE]), 'signal_cycle')).toBeUndefined();
    expect(signalIssues(cc2(level, [GATE]))).toEqual([]);
  });

  // Rules 42: on the CC2 engine every gate reads the wires of the last wire phase, so a ring of gates steps instead of looping.
  it('reports the cycle of two gates on a native level, not on a CC2 import', () => {
    const loop = room(
      [[P1, PLATE], [GATE, OR], [GATE_B, OR], [DOOR_CELL, DOOR]],
      [link(P1, GATE), link(GATE, GATE_B), link(GATE_B, GATE), link(GATE_B, DOOR_CELL)]
    );
    expect(find(loop, 'signal_cycle')?.severity).toBe('error');
    expect(find(cc2(loop, [GATE]), 'signal_cycle')).toBeUndefined();
  });

  // Lexy plays a NOT wired to its own output as a clock: its only input is that wire (crazy1d shape).
  it('accepts an unwired CC2 NOT, and counts the self link of a CC2 NOT as its one input', () => {
    const level = room([[GATE, NOT], [DOOR_CELL, DOOR]], [link(GATE, DOOR_CELL)]);
    expect(find(level, 'signal_not_inputs')?.severity).toBe('error');
    expect(find(cc2(level), 'signal_not_inputs')).toBeUndefined();
    expect(signalIssues(cc2(level))).toEqual([]);
    expect(find(cc2(level, [GATE]), 'signal_not_inputs')).toBeUndefined();
    expect(find(cc2(level, [GATE]), 'signal_cycle')).toBeUndefined();
  });

  it('accepts an unwired NAND on a CC2 level only, and still refuses an unwired AND there', () => {
    const NAND = 'signal_gate_nand';
    const nand = room([[GATE, NAND], [DOOR_CELL, DOOR]], [link(GATE, DOOR_CELL)]);
    expect(find(nand, 'signal_gate_no_input')?.severity).toBe('error');
    expect(find(cc2(nand), 'signal_gate_no_input')).toBeUndefined();
    expect(signalIssues(cc2(nand))).toEqual([]);
    const and = room([[GATE, AND], [DOOR_CELL, DOOR]], [link(GATE, DOOR_CELL)]);
    expect(find(cc2(and), 'signal_gate_no_input')?.severity).toBe('error');
  });

  it('skips the self link when the CC2 NOT has another input, and still refuses two', () => {
    const one = room([[P1, PLATE], [GATE, NOT], [DOOR_CELL, DOOR]], [link(P1, GATE), link(GATE, DOOR_CELL)]);
    expect(find(cc2(one, [GATE]), 'signal_not_inputs')).toBeUndefined();
    const two = room(
      [[P1, PLATE], [P2, PLATE], [GATE, NOT], [DOOR_CELL, DOOR]],
      [link(P1, GATE), link(P2, GATE), link(GATE, DOOR_CELL)]
    );
    expect(find(cc2(two, [GATE]), 'signal_not_inputs')?.severity).toBe('error');
  });

  it('leaves a native NOT with no input an error, whatever a stray cc2-less field says', () => {
    const level = room([[GATE, NOT], [DOOR_CELL, DOOR]], [link(GATE, DOOR_CELL)]);
    expect(find(level, 'signal_not_inputs')?.severity).toBe('error');
    // A stray self link list on the level itself (outside any cc2 record) is not read either.
    const stray = { ...level, selfLinks: [cellIndex(GATE)] } as unknown as CompiledLevel;
    expect(find(stray, 'signal_not_inputs')?.severity).toBe('error');
  });
});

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

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { shotsStateKey } from '../epoxy/epoxyShots';
import type { Direction, RuntimeEntity } from '../types';
import { device } from './cc3dEvidenceRig';
import { cc3dLevel } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';
import { convertCc3dLevel } from './cc3dToEpoxy';
import { DifferentialPair } from './cc3dToEpoxyDifferential';
import { classifyLevel } from './epoxyCoverage';
import type { Cc3dMobKind } from './model';

/**
 * The speed orb on a converted level against the CC3D engine, compared after every tick (player, level state, terrain,
 * items, blocks and monsters) and pinned to literal ticks. What the real game was observed to do is stated in
 * cc3dSpeedOrb.test.ts; presses are made while the player is at rest.
 */

beforeEach(() => {
  loadTestConfigs();
});

const SEED = 1;
type Press = readonly [tick: number, dir: Direction];

interface Run {
  /** The first tick the engines differed at, with what differed; null when they agreed on every tick. */
  mismatch: string | null;
  /** The converted level's entities after each tick. */
  entities: RuntimeEntity[][];
  pair: DifferentialPair;
}

function play(rows: string[], glyphs: Record<string, GlyphMeaning>, presses: readonly Press[], ticks: number): Run {
  const source = cc3dLevel(rows, { glyphs });
  const pair = new DifferentialPair(source, convertCc3dLevel(source).level, SEED);
  const run: Run = { mismatch: null, entities: [], pair };
  for (let tick = 0; tick < ticks; tick++) {
    for (const [at, dir] of presses) {
      if (at !== tick) continue;
      pair.rig.press(dir);
      pair.epoxy.attemptPlayerMove(dir);
    }
    pair.rig.tick(1);
    pair.epoxy.tick();
    const found = pair.compare({ entities: true, items: true });
    if (found && run.mismatch === null) run.mismatch = `tick ${tick} ${found.field}: ${found.detail}`;
    run.entities.push(pair.epoxy.getEntities().map((e) => ({ ...e })));
  }
  return run;
}

const mob = (kind: Cc3dMobKind, dir: Direction = 'E', mirror?: string): GlyphMeaning => ({ mob: { kind, dir, mirror } });
/** The orb cell of a map, or plain floor for the same map without it. */
const ORB = 's';
const NO_ORB = '.';

/** `x,y:cooldown` of the first mob after each tick, as the converted level counts it (whole ticks left at full speed). */
const trail = (run: Run, type?: string): string[] =>
  run.entities.map((all) => {
    const e = type === undefined ? all[0] : all.find((each) => each.type === type);
    return e === undefined ? '-' : `${e.x},${e.y}:${e.cooldownTicks}`;
  });
/** The first tick the mob left the cell it stood on after tick `from`. */
const leaves = (run: Run, from: number): number =>
  run.entities.findIndex((all, tick) => tick > from && (all[0].x !== run.entities[from][0].x || all[0].y !== run.entities[from][0].y));

/** A walker with a long corridor, and the player one cell from the orb in a row of his own. */
const corridor = (orb: string, presses: readonly Press[], ticks: number): Run =>
  play(['#M.......#', '##########', `#@${orb}#######`], { M: mob('bouncer') }, presses, ticks);

describe('taking the orb at each phase of a monster step', () => {
  // The walker's steps start at ticks 0, 4 and 8 at full speed.
  it.each([0, 1, 2, 3, 4, 5, 6, 7])('agrees on every tick when pressed before tick %i', (p) => {
    const run = corridor(ORB, [[p, 'E']], 40);
    expect(run.mismatch).toBeNull();
    expect(run.pair.epoxy.getToolBelt()).toContain('slow_time');
    // The step under way when the orb is taken lasts one tick more for each of its ticks still to run.
    const free = corridor(NO_ORB, [[p, 'E']], 40);
    const step = p - (p % 4);
    expect([leaves(free, step), leaves(run, step)]).toEqual([step + 4, step + 8 - (p % 4)]);
  });
});

describe('each kind of monster with the orb', () => {
  const ROWS = ['##########', '#..M.....#', '#........#', '#........#', '#.....#..#', '#........#', '##########', '#@s#######'];
  const KINDS = ['walker', 'legs_green', 'legs_red', 'blinky', 'baby_blinky', 'limpa', 'limpy', 'bouncer', 'omni', 'screamer', 'baby_screamer', 'snappy', 'nibble', 'golem_blue', 'golem_yellow', 'bot_static', 'bot_cw', 'bot_ccw', 'bot_multi', 'reflector'] as const;

  it.each(KINDS)('agrees on every tick for a %s', (kind) => {
    for (const orb of [ORB, NO_ORB]) {
      const rows = ROWS.map((row) => row.replace('s', orb));
      const run = play(rows, { M: mob(kind, 'E', kind === 'reflector' ? 'LU' : undefined) }, [[2, 'E']], 120);
      expect(run.mismatch).toBeNull();
    }
  });
});

describe('monsters on floors, devices and clone machines with the orb', () => {
  const machine: GlyphMeaning = { stack: [{ kind: 'floor' }, { kind: 'clone_machine', dir: 'E' }], mob: { kind: 'bouncer', dir: 'E' } };
  const b = device('clone_switch');
  /** The player takes the orb in a row of his own, at the phase of the other row's monster the case names. */
  const own = (row: string): string[] => [row, '##########', '#@s#######'];
  const cases: [string, string[], Record<string, GlyphMeaning>, Press[]][] = [
    ['a walker over ice', own('#MIIII...#'), { M: mob('bouncer') }, []],
    ['a walker over force floors', own('#M>>>>...#'), { M: mob('bouncer') }, []],
    ['a Snappy over force floors', own('#M>>>>...#'), { M: mob('snappy') }, []],
    ['a Nibble carried into a wall on ice', own('#MIII#...#'), { M: mob('nibble') }, []],
    ['a clone the player releases', ['#m.......#', '##########', '#@sb######'], { m: machine, b }, [[8, 'E']]],
    ['a clone a monster releases', ['#m.......#', '#M...b...#', '##########', '#@s#######'], { m: machine, M: mob('bouncer'), b }, []],
    ['a walker that presses a toggle button', own('#M..Y..J.#'), { M: mob('bouncer'), Y: device('toggle_control', { color: 'green' }), J: device('toggle_door', { color: 'green', open: false }) }, []]
  ];

  it.each(cases)('agrees on every tick for %s', (_name, rows, glyphs, more) => {
    for (const at of [0, 1, 2, 3]) {
      const run = play(rows, glyphs, [[at, 'E'], ...more], 100);
      expect([at, run.mismatch]).toEqual([at, null]);
      expect(run.pair.epoxy.getToolBelt()).toContain('slow_time');
    }
  });
});

describe('blocks with the orb', () => {
  const machine = (kind: 'block_dirt' | 'block_ice'): GlyphMeaning => ({ stack: [{ kind: 'floor' }, { kind: 'clone_machine', dir: 'E' }], mob: { kind } });
  const b = device('clone_switch');
  const m = machine('block_dirt');
  const cases: [string, string[], Record<string, GlyphMeaning>, Press[]][] = [
    ['pushes onto plain floor', ['#@sK.....#'], {}, [[0, 'E'], [4, 'E'], [8, 'E'], [12, 'E'], [20, 'E']]],
    ['a push into water', ['#@sKW....#'], {}, [[0, 'E'], [4, 'E']]],
    ['a push onto ice', ['#@sKIIII..#'], {}, [[0, 'E'], [4, 'E']]],
    ['a push onto force floors', ['#@sK>>>>..#'], {}, [[0, 'E'], [4, 'E']]],
    ['a slide into a wall on force floors', ['#@sK>>#'], {}, [[0, 'E'], [4, 'E']]],
    ['two ice blocks', ['#@sZZ....#'], {}, [[0, 'E'], [4, 'E']]],
    ['a sliding ice block that pushes another along ice', ['#@sZIIIZIII..#'], {}, [[0, 'E'], [4, 'E']]],
    ['a clone the player releases onto plain floor', ['#m.......#', '##########', '#@sb######'], { m, b }, [[0, 'E'], [8, 'E']]],
    ['a clone the player releases onto ice', ['#mIIII...#', '##########', '#@sb######'], { m, b }, [[0, 'E'], [8, 'E']]],
    ['a clone a monster releases', ['#m.......#', '#M...b...#', '##########', '#@s#######'], { m, M: mob('bouncer'), b }, [[0, 'E']]],
    ['a clone the player releases into water', ['#mW......#', '##########', '#@sb######'], { m, b }, [[0, 'E'], [8, 'E']]],
    ['a clone a monster releases onto ice', ['#mIIII...#', '#M...b...#', '##########', '#@s#######'], { m, M: mob('bouncer'), b }, [[0, 'E']]]
  ];

  it.each(cases)('agrees on every tick for %s', (_name, rows, glyphs, presses) => {
    const run = play(rows, glyphs, presses, 80);
    expect(run.mismatch).toBeNull();
    expect(run.pair.epoxy.getToolBelt()).toContain('slow_time');
  });

  // The player pushes the block east onto ice, then steps south onto the orb at the tick the case names.
  it.each([4, 5, 6, 7, 8, 9])('agrees on every tick when a sliding block is under way at tick %i', (at) => {
    const run = play(['#@KIIIIIIIIIIII..#', '##s###############'], {}, [[0, 'E'], [at, 'S']], 60);
    expect(run.mismatch).toBeNull();
    expect(run.pair.epoxy.getToolBelt()).toContain('slow_time');
  });

  // The walker works the clone switch at tick 12; the player takes the orb before, during and after the copy's step.
  it.each([12, 13, 14, 15])('agrees on every tick when the orb is taken at tick %i of a cloned block step', (at) => {
    const run = play(['#m.......#', '#M...b...#', '##########', '#@s#######'], { m, M: mob('bouncer'), b }, [[at, 'E']], 80);
    expect(run.mismatch).toBeNull();
    expect(run.pair.epoxy.getToolBelt()).toContain('slow_time');
  });

  it('gives a pushed block eight ticks for its step', () => {
    const run = play(['#@sK.....#'], {}, [[0, 'E'], [4, 'E']], 16);
    // Eight half ticks of the step, one of them taken in each of the ticks 4 to 11: the step ends in tick 11.
    expect(run.entities.slice(4, 13).map((all) => all[0].arrivalTicks)).toEqual([4, 3, 3, 2, 2, 1, 1, undefined, undefined]);
  });
});

describe('a monster that teleports or meets a bomb with the orb', () => {
  const own = (row: string): string[] => [row, '##########', '#@s#######'];

  it.each([0, 1, 2, 3])('agrees on every tick through a teleporter pair, orb taken at tick %i', (at) => {
    const run = play(['#M.O...O...#', '############', '#@s#########'], { M: mob('bouncer'), O: device('teleport_blue') }, [[at, 'E']], 100);
    expect(run.mismatch).toBeNull();
    expect(run.pair.epoxy.getToolBelt()).toContain('slow_time');
  });

  it.each([0, 1, 2, 3])('agrees on every tick when a walker steps onto a bomb, orb taken at tick %i', (at) => {
    const run = play(own('#M...B...#'), { M: mob('bouncer'), B: device('bomb') }, [[at, 'E']], 60);
    expect(run.mismatch).toBeNull();
    expect(run.entities[59]).toEqual([]);
  });
});

/**
 * The cells of the shots after each tick in both engines, with the player's cell and life. The terrain is not compared:
 * the converted level holds a launcher tile under the shooter.
 */
function shotTrail(rows: string[], glyphs: Record<string, GlyphMeaning>, presses: readonly Press[], ticks: number): { cc3d: string[]; epoxy: string[]; tools: string[] } {
  const source = cc3dLevel(rows, { glyphs });
  const pair = new DifferentialPair(source, convertCc3dLevel(source).level, SEED);
  const out = { cc3d: [] as string[], epoxy: [] as string[], tools: [] as string[] };
  const line = (player: { x: number; y: number; alive: boolean }, shots: { x: number; y: number }[]): string =>
    `${player.x},${player.y}${player.alive ? '' : ' dead'} ${shots.map((shot) => `${shot.x},${shot.y}`).join(' ')}`;
  for (let tick = 0; tick < ticks; tick++) {
    for (const [at, dir] of presses) {
      if (at !== tick) continue;
      pair.rig.press(dir);
      pair.epoxy.attemptPlayerMove(dir);
    }
    pair.rig.tick(1);
    pair.epoxy.tick();
    out.cc3d.push(line(pair.rig.player, pair.rig.entities.filter((e) => e.type === 'cc3d_shot')));
    out.epoxy.push(line(pair.epoxy.getPlayer(), [...(pair.epoxy.getShots() ?? [])]));
  }
  out.tools = [...(pair.epoxy.getToolBelt() ?? [])];
  return out;
}

describe('laser shots with the orb', () => {
  const L = mob('laser_shooter');
  const c = device('laser_controller');
  const lane = '#L...............#';
  const bar = '##################';
  const expectSameShots = (run: ReturnType<typeof shotTrail>): void => {
    expect(run.epoxy).toEqual(run.cc3d);
    expect(run.tools).toContain('slow_time');
    expect(run.cc3d.some((line) => line.split(' ').length > 1 && line.split(' ')[1] !== '')).toBe(true);
  };

  it.each([0, 1, 2, 3])('agrees on every tick for a shot fired after the orb is taken, orb at tick %i', (at) => {
    expectSameShots(shotTrail([lane, bar, '#@sc##############'], { L, c }, [[at, 'E'], [at + 4, 'E']], 80));
  });

  // The player works the controller, then walks on to the orb while the shot flies.
  it.each([4, 5, 6, 7])('agrees on every tick for a shot under way when the orb is taken at tick %i', (at) => {
    expectSameShots(shotTrail([lane, bar, '#@cs##############'], { L, c }, [[0, 'E'], [at, 'E']], 80));
  });

  it.each([0, 1, 2, 3])('agrees on every tick for a shot a walker fires, orb taken at tick %i', (at) => {
    expectSameShots(shotTrail([lane, '#M...c...........#', bar, '#@s###############'], { L, c, M: mob('bouncer') }, [[at, 'E']], 80));
  });

  it('tells a shot with a half tick taken from one without in its state key', () => {
    const shot = { x: 1, y: 1, dir: 'E' as const, cooldown: 1 };
    expect(shotsStateKey([{ ...shot, cc3dHalfStep: true }])).toBe(`${shotsStateKey([shot])}h`);
  });
});

describe('losing the orb in the middle of a step', () => {
  // The converted engine takes the tools as the step onto the gate starts, the CC3D engine as it ends, three ticks later (a
  // known difference), so the ticks after the loss are those of the converted level alone.
  const gate = (): Run => play(['#M.......#', '##########', '#@sN######'], { M: mob('bouncer') }, [[0, 'E'], [11, 'E']], 24);

  it('rounds an odd remainder up to a whole tick', () => {
    const run = gate();
    expect(run.mismatch).toMatch(/^tick 11 /);
    // Five halves are left after tick 10; the loss tick takes two, the next one two, and a last tick takes the odd half.
    expect(trail(run).slice(8, 15)).toEqual(['3,0:4', '3,0:3', '3,0:3', '3,0:2', '3,0:1', '3,0:0', '4,0:3']);
    expect(run.entities[11][0].cc3dHalfStep).toBe(true);
    expect(run.entities[13][0].cc3dHalfStep).toBeUndefined();
  });

  it('is slowed again by a second pickup after an odd remainder', () => {
    const rows = ['#M...........#', '##############', '#@saofw.######'];
    const presses: Press[] = [[0, 'E'], [4, 'E'], [8, 'E'], [12, 'E'], [21, 'E'], [27, 'W'], [31, 'E']];
    const run = play(rows, { M: mob('bouncer') }, presses, 48);
    const steps = trail(run);
    // The fifth tool drops the orb at tick 21, when three halves of the step are left: one tick and a last odd half.
    expect(steps.slice(20, 24)).toEqual(['4,0:2', '4,0:1', '4,0:0', '5,0:3']);
    // The player steps back onto it at tick 31: the walker's step of that tick is slowed again.
    expect(steps.slice(31, 40)).toEqual(['7,0:4', '7,0:3', '7,0:3', '7,0:2', '7,0:2', '7,0:1', '7,0:1', '7,0:0', '8,0:4']);
    expect(run.pair.epoxy.getToolBelt()).toContain('slow_time');
  });
});

describe('the coverage verdict of the speed orb', () => {
  const verdict = (rows: string[], glyphs: Record<string, GlyphMeaning> = {}): string[] => classifyLevel(cc3dLevel(rows, { glyphs }).cc3d as never).approx;
  const onMachine = (kind: Cc3dMobKind): GlyphMeaning => ({ stack: [{ kind: 'floor' }, { kind: 'clone_machine', dir: 'E' }], mob: { kind, dir: 'E' } });

  it('is exact beside one pushed block and four orbs', () => {
    expect(verdict(['#@s...K.afw#'])).toEqual([]);
  });

  it.each([
    ['a laser shooter', '#@sc.L#', { L: mob('laser_shooter'), c: device('laser_controller') }],
    ['a reflector', '#@s.r.#', { r: mob('reflector', 'E', 'LU') }],
    ['a block on a clone machine', '#@s.m.#', { m: onMachine('block_dirt') }],
    ['a bot on a clone machine', '#@s.m.#', { m: onMachine('bot_static') }],
    ['a yellow golem with its control', '#@sY.G#', { Y: device('golem_control_yellow'), G: mob('golem_yellow') }],
    ['a teleporter beside a block', '#@sOKO#', { O: device('teleport_blue') }],
    ['an ice block with another block', '#@sZ.K#', {}],
    ['a tool gate', '#@s..N#', {}],
    ['five tools', '#@safow#', {}],
    ['a walking monster', '#@s.M.#', { M: mob('bouncer') }]
  ] as [string, string, Record<string, GlyphMeaning>][])('is approximate with %s', (_name, row, glyphs) => {
    expect(verdict([row], glyphs)).toContain('orb_speed');
  });
});

describe('a push right after a block slid off onto plain floor with the orb', () => {
  // The third press is made from tick 10, when the player is at rest again, and sends him over the ice into the block.
  it.each(Array.from({ length: 9 }, (_, i) => i + 10))('agrees when the player comes back for the block at tick %i', (at) => {
    for (const orb of [ORB, NO_ORB]) {
      const run = play([`#@${orb}KI....#`], {}, [[0, 'E'], [4, 'E'], [at, 'E']], 70);
      expect(run.mismatch).toBeNull();
      expect(run.entities.at(-1)?.[0].x).toBe(6);
    }
  });
});

describe('a clone let out onto a device with the orb', () => {
  const b = device('clone_switch');
  const machine = (kind: Cc3dMobKind): GlyphMeaning => ({ stack: [{ kind: 'floor' }, { kind: 'clone_machine', dir: 'E' }], mob: { kind, dir: 'E' } });
  // The exit cell of the machine holds the device; a toggle door or the second pad stands further along.
  const exits: [string, string, Record<string, GlyphMeaning>][] = [
    ['a toggle button', '#mx....J.#', { x: device('toggle_control', { color: 'green' }), J: device('toggle_door', { color: 'green', open: false }) }],
    ['a teleporter', '#mx....x.#', { x: device('teleport_blue') }],
    ['a bomb', '#mx......#', { x: device('bomb') }]
  ];
  // A cloned block is not released onto the teleporter: the engines differ there with or without the orb.
  const released: [Cc3dMobKind, typeof exits][] = [
    ['bouncer', exits],
    ['block_dirt', exits.filter(([name]) => name !== 'a teleporter')]
  ];

  describe.each(released)('a %s', (kind, onto) => {
    describe.each(onto)('onto %s', (_name, row, glyphs) => {
      const all = { ...glyphs, m: machine(kind), M: mob('bouncer'), b };

      it.each([4, 5, 6, 7, 9])('agrees when the player releases it at tick %i', (at) => {
        for (const orb of [ORB, NO_ORB]) expect(play([row, '##########', `#@${orb}b######`], all, [[0, 'E'], [at, 'E']], 100).mismatch).toBeNull();
      });

      it.each(['#M...b...#', '#M..b....#'])('agrees when a monster listed after the machine releases it (%s)', (walk) => {
        for (const orb of [ORB, NO_ORB]) expect(play([row, walk, '##########', `#@${orb}#######`], all, [[0, 'E']], 100).mismatch).toBeNull();
      });

      it.each(['#M...b...#', '#M..b....#'])('agrees when a monster listed before the machine releases it (%s)', (walk) => {
        for (const orb of [ORB, NO_ORB]) expect(play([walk, row, '##########', `#@${orb}#######`], all, [[0, 'E']], 100).mismatch).toBeNull();
      });
    });
  });
});

describe('a Snappy or Nibble whose step loses the orb on an odd half tick', () => {
  const CELLS = 14;
  /** The CC3D engine hands out a copy of its player; the held tools are changed on its own world. */
  const toolsOf = (pair: DifferentialPair): string[] => (pair.rig.engine as unknown as { sim: { world: { player: { tools: string[] } } } }).sim.world.player.tools;
  /** Whether both engines put the monster in the same cell after every tick while the orb is held on, off and on again. */
  const agrees = (kind: Cc3dMobKind, on: number, off: number, again: number, forceAt?: number): boolean => {
    // A Snappy heads for the player and a Nibble away from him: each gets him on the side that sends it east.
    const start = kind === 'snappy' ? 1 : 4;
    const cells = `#${'.'.repeat(start - 1)}S${'.'.repeat(CELLS + 1 - start)}#`;
    const monsterRow = forceAt === undefined ? cells : `${cells.slice(0, forceAt)}>${cells.slice(forceAt + 1)}`;
    const playerRow = kind === 'snappy' ? `${'#'.repeat(CELLS - 1)}@..##` : `#@..${'#'.repeat(CELLS - 1)}`;
    const source = cc3dLevel([monsterRow, '#'.repeat(CELLS + 3), playerRow], { glyphs: { S: mob(kind) } });
    const pair = new DifferentialPair(source, convertCc3dLevel(source).level, SEED);
    for (let tick = 0; tick < 96; tick++) {
      if (tick === on || tick === again) {
        toolsOf(pair).push('orb_speed');
        pair.epoxy.getPlayer().boots.add('slow_time');
      }
      if (tick === off) {
        toolsOf(pair).length = 0;
        pair.epoxy.getPlayer().boots.delete('slow_time');
      }
      // The monsters wait for the player's first move.
      if (tick === 0) {
        pair.rig.press('E');
        pair.epoxy.attemptPlayerMove('E');
      }
      pair.rig.tick(1);
      pair.epoxy.tick();
      if (pair.rig.entities[0].x !== pair.epoxy.getEntities()[0].x) return false;
    }
    expect(pair.rig.entities[0].x).toBeGreaterThan(start + 1);
    return true;
  };

  it.each(['snappy', 'nibble'] as Cc3dMobKind[])('rests a %s in full from the end of its step, at every timing', (kind) => {
    expect(agrees(kind, 1, 2, 5)).toBe(true);
    const differing: string[] = [];
    for (let on = 0; on < 8; on++) {
      for (let held = 1; held <= 8; held++) {
        for (let free = 1; free <= 9; free++) if (!agrees(kind, on, on + held, on + held + free)) differing.push(`${on}/${on + held}/${on + held + free}`);
      }
    }
    expect(differing).toEqual([]);
  });

  // The step the force floor makes starts no rest: the rest running beside it is owed nothing when that step wastes a half.
  it.each(Array.from({ length: 12 }, (_, i) => i + 8))('leaves a running rest as it is when a step the floor made loses the orb taken at tick %i', (on) => {
    const differing: string[] = [];
    for (let held = 1; held <= 12; held++) {
      for (let free = 1; free <= 12; free++) if (!agrees('nibble', on, on + held, on + held + free, 7)) differing.push(`${on}/${on + held}/${on + held + free}`);
    }
    expect(differing).toEqual([]);
  });
});

describe('an undo in the middle of a slowed step', () => {
  it('plays the same ticks again', () => {
    const source = cc3dLevel(['#M.......#', '##########', '#@s#######'], { glyphs: { M: mob('bouncer') } });
    const engine = new DifferentialPair(source, convertCc3dLevel(source).level, SEED).epoxy;
    const ticks = (count: number): string[] =>
      Array.from({ length: count }, () => {
        engine.tick();
        return JSON.stringify([engine.getPlayer(), engine.getEntities(), engine.getToolBelt()]);
      });
    ticks(2);
    engine.attemptPlayerMove('E');
    // The player's step ends and leaves the walker with half a tick taken from its countdown.
    const straight = ticks(12);
    expect(engine.undo()).toBe(true);
    expect(engine.getToolBelt()).not.toContain('slow_time');
    expect(engine.getEntities()[0].cc3dHalfStep).toBeUndefined();
    engine.attemptPlayerMove('E');
    expect(ticks(12)).toEqual(straight);
  });
});

describe('two yellow controls in a row with the orb (a difference that stays)', () => {
  const glyphs = { Y: device('golem_control_yellow'), G: mob('golem_yellow') };
  /** The player walks over the two controls, a press every four ticks; where the golem stands once all is still. */
  const golemEnds = (orb: string): { cc3d: number; epoxy: number } => {
    const run = play([`#@${orb}YY.....#`, '##########', '#G.......#'], glyphs, [[0, 'E'], [4, 'E'], [8, 'E']], 40);
    return { cc3d: run.pair.rig.entities[0].x, epoxy: run.pair.epoxy.getEntities()[0].x };
  };

  it('loses the second order in the CC3D engine, where the golem still walks, and takes it in the converted one', () => {
    expect(golemEnds(NO_ORB)).toEqual({ cc3d: 3, epoxy: 3 });
    // The converted golem steps in the tick of the press, so it is never still walking at the next control.
    expect(golemEnds(ORB)).toEqual({ cc3d: 2, epoxy: 3 });
  });
});

describe('a Snappy or Nibble refused on a force floor', () => {
  it.each(['snappy', 'nibble'] as const)('does not start its rest again: a %s decides as soon as it is off the floor', (kind: Cc3dMobKind) => {
    const glyphs = {
      m: { stack: [{ kind: 'force' as const, dir: 'E' as const }], mob: { kind } },
      J: device('toggle_door', { color: 'green', open: false }),
      Y: device('toggle_control', { color: 'green' })
    };
    const run = play(['########', '#mJ...##', '##.#####', '#@Y...##', '########'], glyphs, [[0, 'E']], 40);
    expect(run.mismatch).toBeNull();
  });
});

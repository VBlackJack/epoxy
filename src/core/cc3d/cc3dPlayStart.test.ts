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

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { CC3D_XML_EXTENSION, decodeCc3dFiles } from '../../formats/Cc3dXmlCodec';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction } from '../types';
import { device, room, stack, withMob } from './cc3dEvidenceRig';
import { cc3dLevel, terrain } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';
import { convertCc3dLevel } from './cc3dToEpoxy';
import { DifferentialPair } from './cc3dToEpoxyDifferential';
import { KEY_START_AT_LOAD, classifyLevel } from './epoxyCoverage';

/**
 * Nothing acts before the player's first step, on the CC3D engine and on a converted level. Every run here starts for real (the rigs do
 * not begin play), is compared tick by tick in absolute ticks, and reads "after tick k" as the state once k + 1 ticks have run. A press
 * "before tick k" is made when k ticks have run.
 */

beforeEach(() => {
  loadTestConfigs();
});

const SEED = 1;

type Mob = NonNullable<GlyphMeaning['mob']>;
type Press = readonly [tick: number, dir: Direction];

const BOUNCER: Mob = { kind: 'bouncer', dir: 'E' };
const ON_FLOOR = (mob: Mob): GlyphMeaning => withMob(terrain('floor'), mob);

/** A bouncer at (1,1) in its own corridor, the player in a room of his own below. */
const CORRIDOR_ROWS = ['############', '#b.........#', '############', '#@....######', '############'];
const CORRIDOR_GLYPHS: Record<string, GlyphMeaning> = { b: ON_FLOOR(BOUNCER) };

interface Run {
  pair: DifferentialPair;
  ticks: number;
}

function startRun(rows: string[], glyphs: Record<string, GlyphMeaning>): Run & { converted: CompiledLevel } {
  const source = cc3dLevel(rows, { glyphs });
  const converted = convertCc3dLevel(source).level;
  return { pair: new DifferentialPair(source, converted, SEED, false), converted, ticks: 0 };
}

const isBotType = (type: string): boolean => type.startsWith('turret_');

/** The player, and every monster and block (a bot with its facing) of the CC3D engine, with the ice cells of each row. */
function cc3dView(pair: DifferentialPair): string {
  const world = (pair.rig.engine as unknown as { sim: { world: { mobs: Array<{ kind: string; x: number; y: number; dir: Direction }> } } }).sim.world;
  const p = pair.rig.player;
  const bodies = world.mobs.map((m) => `${m.x},${m.y}${m.kind.startsWith('bot_') ? `:${m.dir}` : ''}`).sort();
  const ice = pair.rig.engine.getTerrain().map((row) => row.filter((id) => id.includes('ice')).length);
  return `P${p.x},${p.y}${p.alive ? '' : 'x'} ${bodies.join(' ')} ice:${ice.join('')}`;
}

/** The same view of a converted level. */
function epoxyView(engine: GameEngine): string {
  const p = engine.getPlayer();
  const bodies = engine
    .getEntities()
    .map((e) => `${e.x},${e.y}${isBotType(e.type) ? `:${e.facing ?? e.dir}` : ''}`)
    .sort();
  const ice = engine.getTerrain().map((row) => row.filter((id) => id.includes('ice')).length);
  return `P${p.x},${p.y}${p.alive ? '' : 'x'} ${bodies.join(' ')} ice:${ice.join('')}`;
}

/** A view with the facing of every bot blanked. */
const unfaced = (view: string): string => view.replace(/:[NESW]/g, ':');

/**
 * Plays both engines up to and including tick `last`, with the presses, and asserts that they show the same state after every tick. On
 * the ticks of `facingApart` the facing of the bots is left out (see the test that uses it).
 */
function playTo(run: Run, last: number, presses: readonly Press[] = [], facingApart: readonly number[] = []): string[] {
  const frames: string[] = [];
  for (; run.ticks <= last; run.ticks++) {
    for (const [at, dir] of presses) {
      if (at !== run.ticks) continue;
      run.pair.rig.press(dir);
      run.pair.epoxy.attemptPlayerMove(dir);
    }
    run.pair.rig.tick(1);
    run.pair.epoxy.tick();
    const epoxy = epoxyView(run.pair.epoxy);
    const read = facingApart.includes(run.ticks) ? unfaced : (view: string): string => view;
    expect({ tick: run.ticks, view: read(epoxy) }).toEqual({ tick: run.ticks, view: read(cc3dView(run.pair)) });
    frames[run.ticks] = epoxy;
  }
  return frames;
}

/** The column of the only body of a converted level. */
function monsterX(engine: GameEngine): number {
  return engine.getEntities()[0].x;
}

/** The column of the only body after each of the ticks. */
function columnsAfter(frames: readonly string[], ticks: readonly number[]): number[] {
  return ticks.map((tick) => Number(frames[tick].split(' ')[1].split(',')[0]));
}

/** A frame without the player: what the rest of the world shows. */
const world = (frame: string): string => frame.slice(frame.indexOf(' '));

describe('a converted CC3D level before the first step', () => {
  it('holds a monster until the step, which it takes in the same tick', () => {
    const run = startRun(CORRIDOR_ROWS, CORRIDOR_GLYPHS);
    const frames = playTo(run, 18, [[10, 'E']]);
    expect(columnsAfter(frames, [0, 9, 10, 13, 14, 17, 18])).toEqual([1, 1, 2, 2, 3, 3, 4]);
  });

  it('is not started by a refused press', () => {
    const run = startRun(CORRIDOR_ROWS, CORRIDOR_GLYPHS);
    const frames = playTo(run, 16, [[0, 'N'], [6, 'N'], [12, 'E']]);
    expect(columnsAfter(frames, [0, 6, 11, 12, 15, 16])).toEqual([1, 1, 1, 2, 2, 3]);
  });

  it('is started by the floor that carries the player, and the bots turn then', () => {
    const rows = ['#########', '#b......#', '#########', '#@>>>.###', '#########', '#z#######', '#########'];
    const glyphs: Record<string, GlyphMeaning> = {
      b: ON_FLOOR(BOUNCER),
      '@': terrain('force', { dir: 'E' }),
      z: ON_FLOOR({ kind: 'bot_cw', dir: 'E' })
    };
    const run = startRun(rows, glyphs);
    // A remaining difference: after the start turn, the converted level turns a bot at the end of the tick before the one CC3D turns it
    // on, at the start of the tick. So the facing differs after ticks 59 and 119, with a carried start as with a chosen step.
    const beforeTurn = [59, 119];
    const frames = playTo(run, 120, [], beforeTurn);
    const bot = (tick: number): string => /1,5:([NESW])/.exec(frames[tick])?.[1] ?? '';
    expect(frames[0].startsWith('P2,3 ')).toBe(true);
    expect(frames[0]).toContain(' 2,1 ');
    expect([0, 58, 60, 118, 120].map(bot)).toEqual(['S', 'S', 'W', 'W', 'N']);
    expect(beforeTurn.map(bot)).toEqual(['W', 'N']);
    expect(cc3dView(run.pair)).toContain('1,5:N');
  });

  it('turns a bot a tick before CC3D does after a chosen first step too', () => {
    const rows = ['#######', '#@..###', '#######', '#z#####', '#######'];
    const run = startRun(rows, { z: ON_FLOOR({ kind: 'bot_cw', dir: 'E' }) });
    const frames = playTo(run, 70, [[0, 'E']], [59]);
    expect([frames[58], frames[59], frames[60]].map((f) => /1,3:([NESW])/.exec(f)?.[1])).toEqual(['S', 'W', 'W']);
  });

  it('keeps play started across an undo in mid-game', () => {
    const run = startRun(CORRIDOR_ROWS, CORRIDOR_GLYPHS);
    playTo(run, 22, [[10, 'E'], [20, 'E']]);
    expect(run.pair.epoxy.undo()).toBe(true);
    expect(run.pair.rig.engine.undo()).toBe(true);
    expect(monsterX(run.pair.epoxy)).toBe(4);
    playTo(run, 34);
    expect(monsterX(run.pair.epoxy)).toBe(7);
  });

  it('waits again after the first step is undone', () => {
    const run = startRun(CORRIDOR_ROWS, CORRIDOR_GLYPHS);
    playTo(run, 15, [[10, 'E']]);
    expect(run.pair.epoxy.undo()).toBe(true);
    expect(run.pair.rig.engine.undo()).toBe(true);
    expect(monsterX(run.pair.epoxy)).toBe(1);
    playTo(run, 36);
    expect(monsterX(run.pair.epoxy)).toBe(1);
  });

  it('is copied with play started', () => {
    const run = startRun(CORRIDOR_ROWS, CORRIDOR_GLYPHS);
    playTo(run, 4, [[0, 'E']]);
    const copy = new GameEngine();
    copy.loadLevel(run.converted, SEED);
    copy.restoreState(run.pair.epoxy.captureState());
    for (let i = 0; i < 12; i++) copy.tick();
    playTo(run, 16);
    expect(monsterX(copy)).toBe(6);
    expect(monsterX(run.pair.epoxy)).toBe(6);
  });

  it('holds the screamer of a clone machine and a block on a force floor', () => {
    const rows = ['########', '#mZ....#', '########', '#c....##', '########', '#@....##', '########'];
    const glyphs: Record<string, GlyphMeaning> = {
      m: withMob(device('clone_machine', { dir: 'E' }), { kind: 'screamer', dir: 'E' }),
      c: withMob(terrain('force', { dir: 'E' }), { kind: 'block_dirt' })
    };
    const run = startRun(rows, glyphs);
    const loaded = world(epoxyView(run.pair.epoxy));
    const frames = playTo(run, 20, [[7, 'E']]);
    expect(frames.slice(0, 7).map(world)).toEqual(Array.from({ length: 7 }, () => loaded));
    expect(world(frames[7])).not.toBe(loaded);
  });
});

describe('a level that is not a converted CC3D one', () => {
  const corridor = (flavor: 'native' | 'cc'): CompiledLevel => {
    const wall = Array.from({ length: 8 }, () => 'wall');
    const row = ['wall', 'floor', 'floor', 'floor', 'floor', 'floor', 'floor', 'wall'];
    const terrainRows = [wall, row, wall, row, wall];
    return {
      id: 'no_wait',
      number: 1,
      password: 'TEST',
      timeLimitSeconds: 0,
      chipsRequired: 0,
      playerStart: { x: 1, y: 3, dir: 'E' },
      terrain: terrainRows,
      items: terrainRows.map((r) => r.map(() => null)),
      entities: [{ type: 'bouncer', x: 1, y: 1, dir: 'E' }],
      trapLinks: [],
      cloneLinks: [],
      ...(flavor === 'cc' ? { rulesFlavor: 'cc' as const } : {})
    };
  };

  it.each(['native', 'cc'] as const)('%s: a monster walks with no press, and the test hook changes nothing', (flavor) => {
    const plain = new GameEngine();
    plain.loadLevel(corridor(flavor), SEED);
    const hooked = new GameEngine();
    hooked.loadLevel(corridor(flavor), SEED);
    hooked.beginPlayForTests();
    for (let i = 0; i < 24; i++) {
      plain.tick();
      hooked.tick();
      expect(hooked.captureState()).toEqual(plain.captureState());
    }
    expect(monsterX(plain)).toBeGreaterThan(1);
    expect('playStartTick' in plain.captureState()).toBe(false);
  });
});

describe('the bots that wake on the first press', () => {
  const BOT: GlyphMeaning = ON_FLOOR({ kind: 'bot_static', dir: 'N' });
  const GLYPHS: Record<string, GlyphMeaning> = { m: ON_FLOOR(BOUNCER), z: BOT };
  /** A bouncer in the line of a bot, the player in a pocket below. */
  const POCKET = ['#######', '#..m..#', '#.....#', '#..z..#', '#######', '#@..###', '#######'];
  /** The player stands in that line himself, between the two. */
  const IN_THE_BEAM = ['#######', '#..m..#', '#..@..#', '#..z..#', '#######'];
  const BEHIND_HIM = ['#######', '#..m..#', '#.....#', '#..@..#', '#..z..#', '#######'];
  const bodies = (run: Run): string => world(epoxyView(run.pair.epoxy));

  it.each([0, 3, 9])('let a monster walk out of their line when the press comes before tick %i', (at) => {
    const run = startRun(POCKET, GLYPHS);
    const frames = playTo(run, at + 2, [[at, 'E']]);
    expect(frames[at]).toContain(' 4,1 ');
  });

  it.each([0, 3, 9])('let it walk out when the player leaves the line with that press, before tick %i', (at) => {
    const run = startRun(IN_THE_BEAM, GLYPHS);
    const frames = playTo(run, at + 2, [[at, 'W']]);
    expect(frames[at].startsWith('P2,2 ')).toBe(true);
    expect(frames[at]).toContain(' 4,1 ');
  });

  it('kill at the end of that tick the player who stays in their line, once the monsters have stepped', () => {
    const run = startRun(BEHIND_HIM, GLYPHS);
    const frames = playTo(run, 2, [[0, 'N']]);
    expect(frames[0].startsWith('P3,2x ')).toBe(true);
    expect(bodies(run)).toContain(' 4,1 ');
  });

  it('wait for the press again after it is undone', () => {
    const run = startRun(POCKET, GLYPHS);
    playTo(run, 4, [[3, 'E']]);
    expect(run.pair.epoxy.undo()).toBe(true);
    expect(run.pair.rig.engine.undo()).toBe(true);
    run.ticks = run.pair.epoxy.getTick();
    const at = run.ticks + 3;
    const frames = playTo(run, at + 2, [[at, 'E']]);
    expect(frames[at - 1]).toContain(' 3,1 ');
    expect(frames[at]).toContain(' 4,1 ');
  });
});

describe('a press made once play has begun', () => {
  const GLYPHS: Record<string, GlyphMeaning> = { z: ON_FLOOR({ kind: 'bot_static', dir: 'S' }), m: ON_FLOOR(BOUNCER) };
  /** The beam of the bot runs down the column of the cell the player steps into; the bouncer walks into its first cell then. */
  const ROWS = ['########', '#....z.#', '#..m...#', '#......#', '#..@...#', '########'];

  it('leaves the beams to the end of its tick, so the monster that steps takes the beam first; undone, it does the same', () => {
    const run = startRun(ROWS, GLYPHS);
    const presses: readonly Press[] = [[0, 'E'], [4, 'E']];
    const frames = playTo(run, 5, presses);
    expect(frames[4].startsWith('P5,4 ')).toBe(true);
    expect(frames[4]).not.toContain('4,2');
    expect(frames[5].startsWith('P5,4x ')).toBe(true);
    expect(run.pair.epoxy.undo()).toBe(true);
    expect(run.pair.rig.engine.undo()).toBe(true);
    run.ticks = run.pair.epoxy.getTick();
    const at = run.ticks;
    const again = playTo(run, at + 1, [[at, 'E']]);
    expect(again[at].startsWith('P5,4 ')).toBe(true);
    expect(again[at + 1].startsWith('P5,4x ')).toBe(true);
  });
});

describe('a monster loaded on ice', () => {
  const OPEN_ICE = ['#########', '#.......#', '#.......#', '#...m...#', '#.......#', '#.......#', '#########', '#@.######', '#########'];

  it.each(['N', 'E', 'S', 'W'] as const)('decides and steps as on CC3D, facing %s', (dir) => {
    const run = startRun(OPEN_ICE, { m: withMob(terrain('ice'), { kind: 'bouncer', dir }) });
    playTo(run, 24, [[0, 'E']]);
  });

  it.each(['limpa', 'snappy', 'baby_blinky'] as const)('a %s does too, whatever it faces', (kind) => {
    for (const dir of ['N', 'E', 'S', 'W'] as const) {
      playTo(startRun(OPEN_ICE, { m: withMob(terrain('ice'), { kind, dir }) }), 24, [[0, 'E']]);
    }
  });
});

describe('a monster loaded on a random force floor', () => {
  const OPEN_ROOM = ['#########', '#.......#', '#.......#', '#...m...#', '#.......#', '#.......#', '#########', '#@.######', '#########'];

  /** The cell of the bouncer after ticks 0, 3, 4, 7 and 8: the floor has no way yet, so it walks at its own pace. */
  it.each([
    ['N', ['4,2', '4,2', '4,1', '4,1', '4,2']],
    ['E', ['5,3', '5,3', '6,3', '6,3', '7,3']],
    ['S', ['4,4', '4,4', '4,5', '4,5', '4,4']],
    ['W', ['3,3', '3,3', '2,3', '2,3', '1,3']]
  ] as const)('decides and steps as on CC3D, facing %s', (dir, cells) => {
    const run = startRun(OPEN_ROOM, { m: withMob(terrain('force_random'), { kind: 'bouncer', dir }) });
    const frames = playTo(run, 24, [[0, 'E']]);
    expect([0, 3, 4, 7, 8].map((tick) => frames[tick].split(' ')[1])).toEqual(cells);
  });
});

describe('the legs on a coloured plate', () => {
  type Way = 'F' | 'R' | 'L' | 'B';
  type Plate = 'red' | 'green' | 'blue' | 'yellow' | null;
  /** The cell each way leads to from the middle (3,3) of the room, for legs facing east. */
  const AHEAD: Record<Way, readonly [number, number]> = { F: [4, 3], R: [3, 4], L: [3, 2], B: [2, 3] };
  const ROWS = ['#######', '#.....#', '#.....#', '#..m..#', '#.....#', '#.....#', '#######', '#@.####', '#######'];
  const TABLE: ReadonlyArray<readonly ['legs_green' | 'legs_red', Plate, string]> = [
    ['legs_green', null, 'FRLB'], ['legs_green', 'red', 'RFLB'], ['legs_green', 'green', 'LFRB'], ['legs_green', 'yellow', 'BLFR'],
    ['legs_red', null, 'FLRB'], ['legs_red', 'red', 'LFRB'], ['legs_red', 'green', 'RFL'], ['legs_red', 'yellow', 'BRFL']
  ];

  /** The legs in the middle of the room, facing east, with walls on the neighbours of `shut`. */
  const room = (kind: 'legs_green' | 'legs_red', plate: Plate, shut: readonly Way[]) => {
    const rows = ROWS.map((row, y) => [...row].map((glyph, x) => (shut.some((way) => AHEAD[way][0] === x && AHEAD[way][1] === y) ? '#' : glyph)).join(''));
    const under = plate === null ? terrain('floor') : terrain('plate', { color: plate });
    return startRun(rows, { m: withMob(under, { kind, dir: 'E' }) });
  };
  /** The cell of the only monster in each engine. */
  const cells = (pair: DifferentialPair): string[] => {
    const sim = (pair.rig.engine as unknown as { sim: { world: { mobs: Array<{ x: number; y: number }> } } }).sim;
    return [sim.world.mobs[0], pair.epoxy.getEntities()[0]].map((m) => `${m.x},${m.y}`);
  };
  /** The first cell each engine has the legs in after they left the middle, within `ticks` ticks of the start. */
  const firstSteps = (run: Run, ticks: number): Array<string | undefined> => {
    const seen: Array<string | undefined> = [undefined, undefined];
    run.pair.rig.press('E');
    run.pair.epoxy.attemptPlayerMove('E');
    for (let tick = 0; tick < ticks; tick++) {
      run.pair.rig.tick(1);
      run.pair.epoxy.tick();
      cells(run.pair).forEach((cell, engine) => {
        if (cell !== '3,3') seen[engine] ??= cell;
      });
    }
    return seen;
  };
  const PATIENCE = 200;

  it.each(TABLE)('%s on %s tries %s in order, in both engines', (kind, plate, order) => {
    const ways = [...order] as Way[];
    ways.forEach((way, i) => {
      const cell = AHEAD[way].join(',');
      expect(firstSteps(room(kind, plate, ways.slice(0, i)), 1), `${i}`).toEqual([cell, cell]);
    });
  });

  it('red legs on a green plate never go back', () => {
    expect(firstSteps(room('legs_red', 'green', ['F', 'R', 'L']), PATIENCE)).toEqual([undefined, undefined]);
  });

  it.each(['legs_green', 'legs_red'] as const)('%s on a blue plate draws until it finds the only way open', (kind) => {
    const cell = AHEAD.B.join(',');
    expect(firstSteps(room(kind, 'blue', ['F', 'R', 'L']), PATIENCE)).toEqual([cell, cell]);
  });

  it.each(['legs_green', 'legs_red'] as const)('%s on blue plates with two ways open draws one way at each decision, as on CC3D', (kind) => {
    const rows = ['###########', '#BBBBmBBBB#', '###########', '#@.########', '###########'];
    const blue = terrain('plate', { color: 'blue' });
    const run = startRun(rows, { B: blue, m: withMob(blue, { kind, dir: 'E' }) });
    const frames = playTo(run, 200, [[0, 'E']]);
    expect(columnsAfter(frames, [0, 4, 8, 12, 16, 20])).toEqual([5, 4, 3, 4, 4, 5]);
  });

  it.each(['legs_green', 'legs_red'] as const)('%s walks over plates as on CC3D, tick by tick', (kind) => {
    const rows = ['#########', '#mr.g.y.#', '#.......#', '#y.r.g..#', '#.......#', '#g.y.r..#', '#########', '#@.######', '#########'];
    const plate = (color: 'red' | 'green' | 'yellow'): GlyphMeaning => terrain('plate', { color });
    const run = startRun(rows, { m: ON_FLOOR({ kind, dir: 'E' }), r: plate('red'), g: plate('green'), y: plate('yellow') });
    playTo(run, 200, [[0, 'E']]);
  });
});

describe('the speed orb beside a walking monster', () => {
  it('meets the monster at the same point of its walk in both engines, however late the first step comes', () => {
    const rows = ['############', '#b.........#', '############', '#@.s.....###', '############'];
    const run = startRun(rows, CORRIDOR_GLYPHS);
    const frames = playTo(run, 80, [[21, 'E'], [25, 'E']]);
    expect(columnsAfter(frames, [20, 21, 80])).toEqual([1, 2, 9]);
  });
});

/** The cell and facing of the only monster in each engine. */
function facings(pair: DifferentialPair): [string, string] {
  const cc3d = (pair.rig.engine as unknown as { sim: { world: { mobs: Array<{ x: number; y: number; dir: Direction }> } } }).sim.world.mobs[0];
  const epoxy = pair.epoxy.getEntities()[0];
  return [`${cc3d.x},${cc3d.y}:${cc3d.dir}`, `${epoxy.x},${epoxy.y}:${epoxy.dir}`];
}

/** Plays both engines with one press at tick 0, asserting equal cells and facing; returns the ticks on which the monster moved. */
function walkWithFacing(run: Run, last: number, press: Direction): number[] {
  const steps: number[] = [];
  let [before] = facings(run.pair);
  for (let tick = 0; tick <= last; tick++) {
    playTo(run, tick, [[0, press]]);
    const [cc3d, epoxy] = facings(run.pair);
    expect({ tick, monster: epoxy }).toEqual({ tick, monster: cc3d });
    if (cc3d.split(':')[0] !== before.split(':')[0]) steps.push(tick);
    before = cc3d;
  }
  return steps;
}

describe('a monster that reveals an appearing wall', () => {
  const APPEARING = stack({ kind: 'floor' }, { kind: 'appearing_wall' });
  /** An open room with the monster in the middle and the player in a pocket below. */
  const openRoom = (wallAt: readonly [number, number]): string[] => {
    const rows = ['#########', '#.......#', '#.......#', '#.......#', '#...m...#', '#.......#', '#.......#', '#.......#', '#########', '#@.######', '#########'];
    return rows.map((row, y) => (y === wallAt[1] ? `${row.slice(0, wallAt[0])}V${row.slice(wallAt[0] + 1)}` : row));
  };
  const SIDES: ReadonlyArray<readonly [Direction, readonly [number, number]]> = [['N', [4, 3]], ['E', [5, 4]], ['S', [4, 5]], ['W', [3, 4]]];

  /** A limpa tries its left first: facing a quarter turn past the wall, it has to turn to reveal it. */
  const PAST: Record<Direction, Direction> = { N: 'E', E: 'S', S: 'W', W: 'N' };

  it.each(SIDES)('turns to it as on CC3D, from the %s', (side, wallAt) => {
    const run = startRun(openRoom(wallAt), { m: ON_FLOOR({ kind: 'limpa', dir: PAST[side] }), V: APPEARING });
    walkWithFacing(run, 30, 'E');
  });

  it('turns back one tick later than on CC3D when ice carried it into the wall', () => {
    const rows = ['##########', '#.m.IV...#', '##########', '#@.#######', '##########'];
    const run = startRun(rows, { m: ON_FLOOR({ kind: 'bouncer', dir: 'E' }), V: APPEARING, I: terrain('ice') });
    run.pair.rig.press('E');
    run.pair.epoxy.attemptPlayerMove('E');
    const columns: Array<[string, string]> = [];
    for (let tick = 0; tick <= 7; tick++) {
      run.pair.rig.tick(1);
      run.pair.epoxy.tick();
      const [cc3d, epoxy] = facings(run.pair);
      columns[tick] = [cc3d.split(',')[0], epoxy.split(',')[0]];
    }
    expect([columns[4], columns[6], columns[7]]).toEqual([['4', '4'], ['3', '4'], ['3', '3']]);
  });

  it('leaves a snappy free to step on the next tick', () => {
    const rows = ['##########', '#mV......#', '#........#', '#........#', '#......@.#', '##########'];
    const run = startRun(rows, { m: ON_FLOOR({ kind: 'snappy', dir: 'E' }), V: APPEARING });
    expect(walkWithFacing(run, 17, 'E')).toEqual([1, 9, 17]);
  });
});

/** Where each engine says play started: -1 while it waits. */
function startTicks(pair: DifferentialPair): [number, number] {
  const sim = (pair.rig.engine as unknown as { sim: { world: { playStart: number } } }).sim;
  return [sim.world.playStart, (pair.epoxy as unknown as { w: { playStartTick: number } }).w.playStartTick];
}

const AT_LOAD = [0, 0];
const WAITING = [-1, -1];

describe('a level with no first step that leaves the player alive', () => {
  /** A screamer east of the player and walls on his three other sides. */
  const ROWS = ['#######', '#@!...#', '#######'];
  const GLYPHS: Record<string, GlyphMeaning> = { '!': ON_FLOOR({ kind: 'screamer', dir: 'E' }) };

  it('starts as it loads, in both engines', () => {
    const run = startRun(ROWS, GLYPHS);
    expect(startTicks(run.pair)).toEqual(AT_LOAD);
    const frames = playTo(run, 8);
    expect(columnsAfter(frames, [0, 4, 8])).toEqual([3, 4, 5]);
  });

  it('lets the player follow the monster once it has left', () => {
    const run = startRun(ROWS, GLYPHS);
    const frames = playTo(run, 8, [[1, 'E']]);
    expect(frames[8].startsWith('P2,1 ')).toBe(true);
  });

  it('kills the player who steps into the monster at once', () => {
    const run = startRun(ROWS, GLYPHS);
    const frames = playTo(run, 0, [[0, 'E']]);
    expect(frames[0].startsWith('P1,1x ')).toBe(true);
  });

  it('stays started after the first step is undone', () => {
    const run = startRun(ROWS, GLYPHS);
    playTo(run, 1, [[1, 'E']]);
    expect(run.pair.epoxy.undo()).toBe(true);
    expect(run.pair.rig.engine.undo()).toBe(true);
    run.ticks = run.pair.epoxy.getTick();
    const frames = playTo(run, 8);
    expect(columnsAfter(frames, [4, 8])).toEqual([4, 5]);
  });

  it('starts the bots with their first turn', () => {
    const rows = ['######', '#@!..#', '######', '#z####', '######'];
    const run = startRun(rows, { ...GLYPHS, z: ON_FLOOR({ kind: 'bot_cw', dir: 'E' }) });
    expect(startTicks(run.pair)).toEqual(AT_LOAD);
    expect(epoxyView(run.pair.epoxy)).toContain('1,3:S');
    expect(epoxyView(run.pair.epoxy)).toBe(cc3dView(run.pair));
  });

  it('is told by its coverage key, and only then', () => {
    const coverage = (rows: string[], glyphs: Record<string, GlyphMeaning>): string[] => classifyLevel(cc3dLevel(rows, { glyphs }).cc3d!).approx;
    expect(coverage(ROWS, GLYPHS)).toContain(KEY_START_AT_LOAD);
    expect(coverage(CORRIDOR_ROWS, CORRIDOR_GLYPHS)).not.toContain(KEY_START_AT_LOAD);
  });

  const WATER = { kind: 'water' } as const;
  const FIRE = { kind: 'fire' } as const;
  /** What stands east of the player, walls on his other sides, and whether the level starts as it loads. */
  const CASES: ReadonlyArray<readonly [string, GlyphMeaning, boolean]> = [
    ['water', stack(WATER), true],
    ['water that holds a water orb', { ...stack(WATER), item: { kind: 'orb_water' } }, false],
    ['water that holds a fire orb', { ...stack(WATER), item: { kind: 'orb_fire' } }, true],
    // A block authored on water does not float: it is pushed off and the player drowns.
    ['water under a colour block', withMob(stack(WATER), { kind: 'block_color', color: 'blue' }), true],
    ['fire', stack(FIRE), true],
    ['fire that holds a fire orb', { ...stack(FIRE), item: { kind: 'orb_fire' } }, false],
    ['slime', stack({ kind: 'slime' }), true],
    ['a bomb', stack({ kind: 'floor' }, { kind: 'bomb' }), true],
    ['a bomb lying on dirt', stack({ kind: 'floor' }, { kind: 'bomb' }, { kind: 'dirt' }), true],
    ['a bomb under a false wall', stack({ kind: 'floor' }, { kind: 'bomb' }, { kind: 'false_wall' }), false],
    ['a wall', terrain('wall'), false],
    ['floor', terrain('floor'), false],
    ['dirt', terrain('dirt'), false],
    ['an appearing wall', stack({ kind: 'floor' }, { kind: 'appearing_wall' }), false],
    ['a monster', ON_FLOOR({ kind: 'screamer', dir: 'N' }), true],
    ['a block that can be pushed', ON_FLOOR({ kind: 'block_dirt' }), false]
  ];

  it.each(CASES)('%s east', (_name, east, startsAtLoad) => {
    const run = startRun(room('@e..'), { e: east });
    expect(startTicks(run.pair)).toEqual(startsAtLoad ? AT_LOAD : WAITING);
  });

  /** Water west of the player, a hold door east of him, and the plate of the door in a room of its own. */
  const DOOR_ROWS = ['######', '#W@h.#', '######', '#q####', '######'];
  const doorLevel = (open: boolean, plate: GlyphMeaning): Record<string, GlyphMeaning> => ({
    h: stack({ kind: 'floor' }, { kind: 'hold_door', color: 'green', open }),
    q: plate
  });
  const GREEN_PLATE = terrain('plate', { color: 'green' });

  it.each([
    ['a closed door held open by a block on its plate', false, withMob(GREEN_PLATE, { kind: 'block_dirt' }), WAITING, false],
    ['an open door whose plate is free', true, GREEN_PLATE, AT_LOAD, true]
  ] as const)('reads the doors as they settle at load: %s', (_name, open, plate, ticks, keyed) => {
    const glyphs = doorLevel(open, plate);
    expect(startTicks(startRun(DOOR_ROWS, glyphs).pair)).toEqual(ticks);
    expect(classifyLevel(cc3dLevel(DOOR_ROWS, { glyphs }).cc3d!).approx.includes(KEY_START_AT_LOAD)).toBe(keyed);
  });

  it('starts a player loaded on a random floor with only deadly steps: that floor has no way yet', () => {
    const run = startRun(['#####', '#W@W#', '#####'], { '@': terrain('force_random') });
    expect(startTicks(run.pair)).toEqual(AT_LOAD);
  });

  it('does not start a level whose floor carries the player, which the floor starts', () => {
    const run = startRun(room('@W'), { '@': terrain('force', { dir: 'N' }) });
    expect(startTicks(run.pair)).toEqual(WAITING);
  });
});

/** The CC3D level files of the community corpus, kept outside the repository. */
const CORPUS_DIR = process.env.CC3D_CORPUS_DIR;
const CORPUS_TIMEOUT_MS = 600_000;
const CORPUS_MAPS = 485;
const TICKS_PER_LETTER = 4;
/** The maps the rule starts at load, by file name. */
const STARTED_AT_LOAD = ['15743', '16794', '17565'];
const SOLVED_MAP = '17565';
const SOLUTION = '.EEEEEEEEEENWWWWWWWWWWNNNNNNNNNWSSSSSWWSSSSSWWWWWWWSEEEEEESSESEEESSSSSSENNNENEEEEE';
const SOLUTION_WIN_TICK = 324;
const WALLED_MAP = '16794';
const WALLED_MAP_PRESS_TICK = 63;
const WALLED_MAP_CELL = { x: 7, y: 22 };

describe.skipIf(!CORPUS_DIR)('the corpus before the first step', () => {
  const load = (name: string): CompiledLevel => {
    const bytes = new Uint8Array(readFileSync(join(CORPUS_DIR as string, name)));
    const { levels, failures } = decodeCc3dFiles([{ name, bytes }], 'corpus');
    expect(failures).toEqual([]);
    return levels[0];
  };
  const files = (): string[] => readdirSync(CORPUS_DIR as string).filter((name) => name.toLowerCase().endsWith(CC3D_XML_EXTENSION));
  const fileOf = (map: string): CompiledLevel => load(files().find((name) => name.includes(map)) as string);

  it('starts the same three maps as they load in both engines', () => {
    const cc3d: string[] = [];
    const epoxy: string[] = [];
    const names = files();
    expect(names).toHaveLength(CORPUS_MAPS);
    for (const name of names) {
      const source = load(name);
      const pair = new DifferentialPair(source, convertCc3dLevel(source).level, SEED, false);
      const [a, b] = startTicks(pair);
      const id = STARTED_AT_LOAD.find((map) => name.includes(map)) ?? name;
      if (a >= 0) cc3d.push(id);
      if (b >= 0) epoxy.push(id);
    }
    expect(cc3d.sort()).toEqual(STARTED_AT_LOAD);
    expect(epoxy.sort()).toEqual(STARTED_AT_LOAD);
  }, CORPUS_TIMEOUT_MS);

  it('lets the player of the walled map live by waiting', () => {
    const source = fileOf(WALLED_MAP);
    const pair = new DifferentialPair(source, convertCc3dLevel(source).level, SEED, false);
    for (let tick = 0; tick <= WALLED_MAP_PRESS_TICK; tick++) {
      if (tick === WALLED_MAP_PRESS_TICK) {
        pair.rig.press('N');
        pair.epoxy.attemptPlayerMove('N');
      }
      pair.rig.tick(1);
      pair.epoxy.tick();
    }
    for (const player of [pair.rig.player, pair.epoxy.getPlayer()]) expect([player.x, player.y, player.alive]).toEqual([WALLED_MAP_CELL.x, WALLED_MAP_CELL.y, true]);
  });

  it('can be won where every first step was deadly', () => {
    const engine = new GameEngine();
    engine.loadLevel(convertCc3dLevel(fileOf(SOLVED_MAP)).level, SEED);
    for (let tick = 0; tick < SOLUTION.length * TICKS_PER_LETTER && !engine.isLevelCompleted(); tick++) {
      const letter = tick % TICKS_PER_LETTER === 0 ? SOLUTION[tick / TICKS_PER_LETTER] : '.';
      if (letter !== '.') engine.attemptPlayerMove(letter as Direction);
      engine.tick();
    }
    expect([engine.isLevelCompleted(), engine.getTick()]).toEqual([true, SOLUTION_WIN_TICK]);
  });
});

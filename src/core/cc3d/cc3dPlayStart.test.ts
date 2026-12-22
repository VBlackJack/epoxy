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
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction } from '../types';
import { device, withMob } from './cc3dEvidenceRig';
import { cc3dLevel, terrain } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';
import { convertCc3dLevel } from './cc3dToEpoxy';
import { DifferentialPair } from './cc3dToEpoxyDifferential';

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

describe('a monster loaded on ice', () => {
  const OPEN_ICE = ['#########', '#.......#', '#.......#', '#...m...#', '#.......#', '#.......#', '#########', '#@.######', '#########'];

  it.each(['N', 'E', 'S', 'W'] as const)('decides and steps as on CC3D, facing %s', (dir) => {
    const run = startRun(OPEN_ICE, { m: withMob(terrain('ice'), { kind: 'bouncer', dir }) });
    playTo(run, 24, [[0, 'E']]);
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

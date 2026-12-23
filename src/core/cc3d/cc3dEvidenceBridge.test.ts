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
import { device, playShots, playTicks, room, stack, withMob } from './cc3dEvidenceRig';
import type { EvidenceScenario, TickRun } from './cc3dEvidenceRig';
import { cc3dLevel } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';
import { convertCc3dLevel } from './cc3dToEpoxy';
import { DifferentialPair } from './cc3dToEpoxyDifferential';
import type { Cc3dMobKind } from './model';

/**
 * The bridge a colour block leaves in water, played on the CC3D engine and on its conversion and compared after every
 * tick: it is plain floor for every mover, a further block rests on it and is pushed on, and shots and beams pass over
 * it. That a further block is admitted follows from community maps that cannot be finished otherwise [D]; monsters,
 * shots and beams on a bridge are not observed in the game [U].
 */

beforeEach(() => {
  loadTestConfigs();
});

const SEED = 1;
/** Ticks between two presses, and after the last one: enough for a push, a slide or a teleport exit to end. */
const SPACING = 8;
const REST_TICKS = 16;
const BRIDGE = 'floating_block_blue';
const colorBlock: GlyphMeaning = { mob: { kind: 'block_color', color: 'blue' } };

/** Plays both engines with one press per window and asserts they agree at every tick. */
function same(scenario: EvidenceScenario, moves: string, ticks = moves.length * SPACING + REST_TICKS): TickRun {
  const run = playTicks(scenario, [...moves].map((dir, index) => `${dir}${index * SPACING}`).join(' '), ticks);
  run.cc3d.forEach((frame, tick) => expect(run.epoxy[tick], `tick ${tick}`).toEqual(frame));
  return run;
}

/** The cells of a frame that hold the given id, as `x,y`. */
function cellsOf(cells: string, id: string): string[] {
  return cells.split(' ').filter((entry) => entry.endsWith(`:${id}`)).map((entry) => entry.split(':')[0]);
}

function last<T>(list: readonly T[]): T {
  return list[list.length - 1];
}

interface Shown {
  player: string;
  bodies: string;
  terrain: string;
  items: string;
}

function shown(
  player: { x: number; y: number; alive: boolean },
  entities: ReadonlyArray<{ type: string; x: number; y: number }>,
  terrain: ReadonlyArray<ReadonlyArray<string>>,
  items: ReadonlyArray<ReadonlyArray<string | null>>
): Shown {
  return {
    player: `${player.x},${player.y} ${player.alive}`,
    bodies: entities.map((e) => `${e.type}@${e.x},${e.y}`).sort().join(' '),
    terrain: terrain.map((row) => row.join()).join(';'),
    items: items.map((row) => row.join()).join(';')
  };
}

/** Plays the moves on both engines, then undoes each one and compares with the exact state its engine had before it. */
function expectUndo(scenario: EvidenceScenario, moves: string): void {
  const source = cc3dLevel(scenario.rows, { glyphs: scenario.glyphs });
  const pair = new DifferentialPair(source, convertCc3dLevel(source).level, SEED, false);
  const cc3dNow = (): Shown => shown(pair.rig.player, pair.rig.entities, pair.rig.engine.getTerrain(), pair.rig.engine.getItems());
  const epoxyNow = (): Shown => shown(pair.epoxy.getPlayer(), pair.epoxy.getEntities(), pair.epoxy.getTerrain(), pair.epoxy.getItems());
  const before: Array<{ cc3d: Shown; epoxy: Shown }> = [];
  for (const letter of moves) {
    const snapshot = { cc3d: cc3dNow(), epoxy: epoxyNow() };
    pair.rig.press(letter as Direction);
    pair.epoxy.attemptPlayerMove(letter as Direction);
    for (let tick = 0; tick < SPACING; tick++) {
      pair.rig.tick(1);
      pair.epoxy.tick();
    }
    // A refused press makes no undo step.
    if (cc3dNow().player !== snapshot.cc3d.player) before.push(snapshot);
  }
  expect(before.length).toBeGreaterThan(0);
  for (let index = before.length - 1; index >= 0; index--) {
    expect(pair.rig.engine.undo(), `cc3d undo ${index}`).toBe(true);
    expect(pair.epoxy.undo(), `epoxy undo ${index}`).toBe(true);
    expect(cc3dNow(), `cc3d before move ${index}`).toEqual(before[index].cc3d);
    expect(epoxyNow(), `epoxy before move ${index}`).toEqual(before[index].epoxy);
  }
}

describe('three blocks over three cells of water in a row', () => {
  const scenario: EvidenceScenario = { rows: room('..........', '@.C.C.CWWWX'), glyphs: { C: colorBlock }, moves: '' };
  // Each block is taken from the far end; the second and third are pushed over the bridges already laid.
  const toLastBridge = 'NEEEEESE' + 'NWWWSEEEE' + 'NWWWWWWSEEEEEEE';

  it('lays the three bridges and is walked over to the exit', () => {
    const presses = [...`${toLastBridge}EE`].map((dir, index) => `${dir}${index * SPACING}`).join(' ');
    const run = playTicks(scenario, presses, `${toLastBridge}EE`.length * SPACING + REST_TICKS);
    // Epoxy completes the level as the last step starts and CC3D as it ends, on the bridge or not: only the flag differs.
    const unflagged = run.epoxy.map((frame) => ({ ...frame, player: frame.player.replace('W', '') }));
    expect(unflagged).toEqual(run.cc3d.map((frame) => ({ ...frame, player: frame.player.replace('W', '') })));
    expect(last(run.epoxy).player).toBe('11,2W');
    expect(cellsOf(last(run.cc3d).terrain, BRIDGE)).toEqual(['8,2', '9,2', '10,2']);
    expect(last(run.cc3d).bodies).toBe('');
    expect(last(run.cc3d).player).toBe('11,2W');
    expectUndo(scenario, `${toLastBridge}E`);
  });
});

describe('a block pushed onto a bridge', () => {
  const rows = room('.....', '..B..', '@CW..', '.....', '..W..');
  // The colour block lays the bridge, then the second block is pushed south onto it, off it, and into the next water.
  const moves = 'ENNESSS';

  it.each([
    ['dirt', 'block_dirt', 'dirt_block_3d', 'dirt_3d', ''],
    ['ice', 'block_ice', 'ice_block_3d', 'ice', ''],
    ['colour', 'block_color', 'color_block_3d_blue', BRIDGE, '3,3 ']
  ] as const)('%s: it rests there, is pushed on, and fills the next water', (_name, kind, displayed, filled, before) => {
    const second: GlyphMeaning = { mob: { kind, ...(kind === 'block_color' ? { color: 'blue' as const } : {}) } };
    const scenario: EvidenceScenario = { rows, glyphs: { C: colorBlock, B: second }, moves: '' };
    const run = same(scenario, moves);
    const resting = run.cc3d[5 * SPACING - 1];
    expect(resting.bodies).toBe(`${displayed}@3,3`);
    expect(cellsOf(resting.terrain, BRIDGE)).toEqual(['3,3']);
    expect(last(run.cc3d).bodies).toBe('');
    expect(cellsOf(last(run.cc3d).terrain, filled).join(' ')).toBe(`${before}3,5`);
    expect(last(run.cc3d).player).toBe('3,4');
    expectUndo(scenario, moves);
  });

  it('by an ice block pushing a chain over it', () => {
    const scenario: EvidenceScenario = { rows: room('@ZKCW....'), glyphs: { C: colorBlock }, moves: '' };
    const run = same(scenario, 'EEE');
    expect(last(run.cc3d).bodies).toBe('dirt_block_3d@6,1 ice_block_3d@5,1');
    expect(cellsOf(last(run.cc3d).terrain, BRIDGE)).toEqual(['5,1']);
    expectUndo(scenario, 'EEE');
  });

  it.each([
    ['ice', 'I'],
    ['a force floor', 'v']
  ])('sliding from %s: it comes to rest on it', (_name, floor) => {
    const scenario: EvidenceScenario = { rows: room('.....', '..K..', `..${floor}..`, '@CW..', '.....'), glyphs: { C: colorBlock }, moves: '' };
    const run = same(scenario, 'ENNNES');
    expect(last(run.cc3d).bodies).toBe('dirt_block_3d@3,4');
    expect(cellsOf(last(run.cc3d).terrain, BRIDGE)).toEqual(['3,4']);
    expectUndo(scenario, 'ENNNES');
  });

  it('out of a clone machine', () => {
    const glyphs = { C: colorBlock, M: withMob(device('clone_machine', { dir: 'N' }), { kind: 'block_dirt' }), Y: device('clone_switch') };
    const scenario: EvidenceScenario = { rows: room('@CW..', '..M..', '..Y..'), glyphs, moves: '' };
    const run = same(scenario, 'ESSE');
    expect(last(run.cc3d).bodies).toBe('dirt_block_3d@3,1 dirt_block_3d@3,2');
    expectUndo(scenario, 'ESSE');
  });
});

describe('the player and a bridge', () => {
  // A guard: the player could leave a teleporter onto the block that floated too.
  it('leaves a teleporter onto it', () => {
    const scenario: EvidenceScenario = { rows: room('@CW..', '..k..', '.....', '.....', '..k..', '.....'), glyphs: { C: colorBlock }, moves: '' };
    const run = same(scenario, 'ESSSSSEN');
    expect(last(run.cc3d).player).toBe('3,1');
    expectUndo(scenario, 'ESSSSSEN');
  });

  // A guard: the walls of a cell held before the block became part of it too.
  it('is held by the thin walls of the cell', () => {
    const glyphs = { C: colorBlock, U: { stack: [{ kind: 'water' as const }], panels: ['N' as const, 'E' as const] } };
    const scenario: EvidenceScenario = { rows: room('.....', '@CU..', '.....'), glyphs, moves: '' };
    const run = same(scenario, 'EEENSNW');
    const after = [...'EEENSNW'].map((_, index) => run.cc3d[(index + 1) * SPACING - 1].player);
    expect(after).toEqual(['2,2', '3,2', '3,2', '3,2', '3,3', '3,2', '2,2']);
    expectUndo(scenario, 'EEENSNW');
  });
});

/**
 * A corridor running south over the water, with a monster at its far end. The colour block stands on gravel, which no
 * monster enters, so the monster stays in the corridor once the player has pushed it.
 */
const CORRIDOR = room('###m', '###.', '.@CW', '###.', '###.');
const ON_GRAVEL = withMob(device('gravel'), { kind: 'block_color', color: 'blue' });
const BRIDGE_CELL = '4,3';
const CROSSING_TICKS = 160;

/** Whether some frame shows a body of the type on the bridge cell of the corridor. */
function stoodOnBridge(run: TickRun, type: string): boolean {
  return run.cc3d.some((frame) => frame.bodies.split(' ').includes(`${type}@${BRIDGE_CELL}`));
}

describe('monsters on a bridge', () => {
  const walking: Cc3dMobKind[] = [
    'walker', 'legs_green', 'legs_red', 'blinky', 'baby_blinky', 'limpa', 'limpy', 'bouncer', 'screamer',
    'baby_screamer', 'snappy', 'golem_blue'
  ];

  it.each(walking)('a %s steps onto it', (kind) => {
    const scenario: EvidenceScenario = { rows: CORRIDOR, glyphs: { C: ON_GRAVEL, m: { mob: { kind, dir: 'S' } } }, moves: '' };
    const run = same(scenario, 'E', CROSSING_TICKS);
    expect(stoodOnBridge(run, kind === 'walker' ? 'walker_3d' : kind)).toBe(true);
    expect(last(run.cc3d).player).toBe('3,3');
    expectUndo(scenario, 'E');
  });

  // A Nibble flees, so it crosses only once the player has walked round to its other side.
  it('a nibble steps onto it', () => {
    const rows = room('.###', '.###', '.##m', '.##.', '.@CW', '###.', '###.');
    const scenario: EvidenceScenario = { rows, glyphs: { C: ON_GRAVEL, m: { mob: { kind: 'nibble', dir: 'S' } } }, moves: '' };
    const run = same(scenario, 'EWWNNNN', CROSSING_TICKS);
    expect(run.cc3d.some((frame) => frame.bodies.split(' ').includes('nibble@4,5'))).toBe(true);
    expectUndo(scenario, 'EWWNNNN');
  });

  it('an omni crosses it and leaves no slime on it', () => {
    const omni = withMob(stack({ kind: 'slime' }), { kind: 'omni', dir: 'S' });
    const scenario: EvidenceScenario = { rows: CORRIDOR, glyphs: { C: ON_GRAVEL, m: omni }, moves: '' };
    const run = same(scenario, 'E', CROSSING_TICKS * 2);
    expect(stoodOnBridge(run, 'omni')).toBe(true);
    expect(run.cc3d.some((frame) => frame.bodies.includes('@4,4'))).toBe(true);
    expect(cellsOf(last(run.cc3d).terrain, 'slime_3d').length).toBeGreaterThan(1);
    expect(cellsOf(last(run.cc3d).terrain, BRIDGE)).toEqual([BRIDGE_CELL]);
    expectUndo(scenario, 'E');
  });

  it('a yellow golem steered by its control steps onto it', () => {
    const glyphs = { C: colorBlock, Y: withMob(device('floor'), { kind: 'golem_yellow', dir: 'N' }), c: device('golem_control_yellow') };
    const scenario: EvidenceScenario = { rows: room('@CW..', '..Y..', '..c..', '.....'), glyphs, moves: '' };
    const run = same(scenario, 'ESSSEN');
    expect(last(run.cc3d).bodies).toContain('golem_yellow@3,1');
    expect(cellsOf(last(run.cc3d).terrain, BRIDGE)).toEqual(['3,1']);
    expectUndo(scenario, 'ESSSEN');
  });

  it('one that reaches the player on it kills him', () => {
    const scenario: EvidenceScenario = {
      rows: room('###m', '###.', '###.', '###.', '.@CW'),
      glyphs: { C: ON_GRAVEL, m: { mob: { kind: 'bouncer', dir: 'S' } } },
      moves: ''
    };
    const run = playTicks(scenario, `E0 E${SPACING}`, CROSSING_TICKS);
    // From the death on, Epoxy shows the monster on the player's cell and CC3D leaves it on the cell it struck from, as on
    // any floor: everything else agrees at every tick.
    run.cc3d.forEach((frame, tick) => {
      const dead = frame.player.endsWith('x');
      expect(run.epoxy[tick], `tick ${tick}`).toEqual(dead ? { ...frame, bodies: run.epoxy[tick].bodies } : frame);
    });
    expect(last(run.cc3d).player).toBe('4,5x');
    expect(last(run.cc3d).bodies).toBe('bouncer@4,4');
    expect(last(run.epoxy).bodies).toBe('bouncer@4,5');
    expectUndo(scenario, 'EE');
  });
});

describe('beams and shots over a bridge', () => {
  it('a robot beam covers the bridge and kills the player who steps onto it', () => {
    const glyphs = { C: colorBlock, B: { mob: { kind: 'bot_static' as const, dir: 'N' as const } } };
    const scenario: EvidenceScenario = { rows: room('.....', '@CW..', '.....', '..B..'), glyphs, moves: '' };
    const run = same(scenario, 'EE');
    const laid = run.cc3d[SPACING - 1];
    expect(laid.beam.split(' ')).toEqual(expect.arrayContaining(['3,1', '3,2', '3,3']));
    expect(laid.player).toBe('2,2');
    expect(last(run.cc3d).player).toBe('3,2x');
    expectUndo(scenario, 'EE');
  });

  it('a robot beam crosses the bridge and kills the player who laid it, in the same tick in both engines', () => {
    const glyphs = { C: colorBlock, B: { mob: { kind: 'bot_static' as const, dir: 'E' as const } } };
    const scenario: EvidenceScenario = { rows: room('BWC@.'), glyphs, moves: '' };
    const run = same(scenario, 'W');
    for (const engine of [run.cc3d, run.epoxy]) {
      expect(engine.findIndex((frame) => frame.player.endsWith('x'))).toBe(3);
      expect(engine[3].beam.split(' ')).toEqual(expect.arrayContaining(['2,1', '3,1']));
    }
    expectUndo(scenario, 'W');
  });

  const shooter = withMob(device('floor'), { kind: 'laser_shooter', dir: 'N' });

  it('a shot melts an ice block on it, which leaves the bridge, and the next shot passes over', () => {
    const rows = room('.....', '..Z..', '@CW..', '.c...', '..S..');
    const scenario: EvidenceScenario = { rows, glyphs: { C: colorBlock, c: device('laser_controller'), S: shooter }, moves: '' };
    const presses = 'ENNESWSSWE';
    const run = playShots(scenario, presses, presses.length * SPACING + REST_TICKS, 'ticks', SPACING, {
      started: false,
      skipPending: ['player', 'bodies']
    });
    expect(run.mismatch).toBeNull();
    const end = last(run.frames).cc3d;
    expect(end.bodies).toBe('');
    expect(cellsOf(end.terrain, BRIDGE)).toEqual(['3,3']);
    expect(end.terrain).not.toContain(':water');
    const secondShot = run.frames.slice(9 * SPACING);
    expect(secondShot.some((frame) => frame.cc3d.shots.startsWith('3,2:') && frame.epoxy.shots.startsWith('3,2:'))).toBe(true);
    expectUndo(scenario, presses);
  });

  it('a screamer melts an ice block pushed onto it, which leaves the bridge', () => {
    const glyphs = { C: colorBlock, T: withMob(device('trap'), { kind: 'screamer', dir: 'W' }), q: device('trap_control') };
    const scenario: EvidenceScenario = { rows: room('.....', '..Z..', '@CWT.', '.....', '....q'), glyphs, moves: '' };
    const run = same(scenario, 'ENNES');
    expect(last(run.cc3d).bodies).not.toContain('ice_block');
    expect(cellsOf(last(run.cc3d).terrain, BRIDGE)).toEqual(['3,3']);
    expectUndo(scenario, 'ENNES');
  });
});

/** A level of Epoxy's own blocks: a colour block beside water, and a dirt block that can be pushed south onto it. */
function twoBlockLevel(id: string): CompiledLevel {
  const rows = ['#######', '#.....#', '#.....#', '#..W..#', '#######'];
  const tiles: Record<string, string> = { '#': 'wall', '.': 'floor', W: 'water' };
  return {
    id,
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { x: 1, y: 3, dir: 'E' },
    terrain: rows.map((row) => [...row].map((glyph) => tiles[glyph])),
    items: rows.map((row) => [...row].map(() => null)),
    entities: [
      { x: 2, y: 3, type: 'color_block_blue', dir: 'S' },
      { x: 3, y: 2, type: 'dirt_block', dir: 'S' }
    ],
    trapLinks: [],
    cloneLinks: []
  };
}

/** Lays the bridge, walks round above the dirt block and pushes it south; returns the blocks left. */
function pushSecondBlock(level: CompiledLevel): string[] {
  const engine = new GameEngine();
  engine.loadLevel(level, SEED);
  for (const letter of 'ENNES') {
    engine.attemptPlayerMove(letter as Direction);
    for (let tick = 0; tick < SPACING; tick++) engine.tick();
  }
  expect(engine.getTerrain()[3][3]).toBe(BRIDGE);
  return engine.getEntities().map((e) => `${e.type}@${e.x},${e.y}`);
}

describe('the second block on the converted rules and on a native level', () => {
  // A guard: the refusal of a native level is what it was before.
  it('is refused on a native level', () => {
    expect(pushSecondBlock(twoBlockLevel('native_bridge'))).toEqual(['dirt_block@3,2']);
  });

  it('is admitted on a converted level stored without its CC3D source', () => {
    const level = twoBlockLevel('converted_bridge~epoxy');
    expect(level.cc3dSource).toBeUndefined();
    expect(pushSecondBlock(level)).toEqual(['dirt_block@3,3']);
  });
});

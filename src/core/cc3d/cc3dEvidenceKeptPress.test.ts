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
import { buildTestLevel } from '../../test/buildTestLevel';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction } from '../types';
import { room, stack } from './cc3dEvidenceRig';
import { cc3dLevel, terrain } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';
import { convertCc3dLevel } from './cc3dToEpoxy';
import { DifferentialPair } from './cc3dToEpoxyDifferential';

/**
 * Presses and holds as the page gives them (one report of the held direction before each tick), to a converted level and to the
 * CC3D engine at the same ticks: the player's cell is compared tick by tick from a real start. This compares our two engines only.
 */

const SEED = 1;

type Presses = Readonly<Record<number, Direction>>;
/** A held direction from a tick (included) to another (excluded). */
type Holds = ReadonlyArray<readonly [number, number, Direction]>;

interface Played {
  cc3d: string[];
  epoxy: string[];
  converted: CompiledLevel;
  pair: DifferentialPair;
}

function play(rows: string[], glyphs: Record<string, GlyphMeaning>, presses: Presses, ticks: number, holds: Holds = []): Played {
  const source = cc3dLevel(room(...rows), { glyphs });
  const converted = convertCc3dLevel(source).level;
  const pair = new DifferentialPair(source, converted, SEED, false);
  const played: Played = { cc3d: [], epoxy: [], converted, pair };
  for (let tick = 0; tick < ticks; tick++) {
    const held = holds.find(([from, to]) => tick >= from && tick < to)?.[2] ?? null;
    const press = presses[tick];
    if (press !== undefined) {
      pair.rig.press(press);
      pair.epoxy.attemptPlayerMove(press);
    }
    pair.rig.engine.holdPlayerDirection(held);
    pair.epoxy.holdPlayerDirection?.(held);
    pair.rig.engine.tick();
    pair.epoxy.tick();
    const cc3d = pair.rig.player;
    const epoxy = pair.epoxy.getPlayer();
    played.cc3d.push(`${cc3d.x},${cc3d.y}`);
    played.epoxy.push(`${epoxy.x},${epoxy.y}`);
  }
  return played;
}

function same(rows: string[], glyphs: Record<string, GlyphMeaning>, presses: Presses, ticks: number, holds: Holds = []): string[] {
  const played = play(rows, glyphs, presses, ticks, holds);
  expect(played.epoxy).toEqual(played.cc3d);
  return played.cc3d;
}

const ICE: GlyphMeaning = stack({ kind: 'ice' });
const FORCE_EAST: GlyphMeaning = terrain('force', { dir: 'E' });
const EXIT_PAIR = ['@.k......', '..k......'];

beforeEach(() => loadTestConfigs());

describe('a press made during a step is kept until the player is free', () => {
  it('takes the second step when the first ends', () => {
    expect(same(['@.....'], {}, { 0: 'E', 1: 'E' }, 9)[4]).toBe('3,1');
  });

  it('wins over the held direction', () => {
    for (const at of [1, 2, 3]) expect(same(['@.....', '......'], {}, { 0: 'E', [at]: 'S' }, 9, [[0, 8, 'E']])[4]).toBe('2,2');
  });

  it('is taken as soon as the forced step is over on a force floor, not before', () => {
    expect(same(['@>>>>.', '......'], {}, { 0: 'E', 1: 'S' }, 9)[2]).toBe('2,2');
    same(['@>....', '......'], {}, { 0: 'E', 3: 'E', 5: 'S' }, 12);
  });

  it('is kept while a corner of ice turns the player back', () => {
    const corner = terrain('ice_corner', { corner: ['N', 'W'] });
    expect(same(['K#', '@.'], { K: corner }, { 0: 'N', 3: 'S' }, 10)[3]).toBe('1,2');
  });

  it('gives way to a newer press of a free player that is refused', () => {
    // E at tick 1, W kept during that step, N into the wall once free: the W is not played after it.
    expect(same(['@.....', '......'], {}, { 1: 'E', 4: 'W', 5: 'N' }, 14)[13]).toBe('2,1');
  });

  it('is free at once after ice refuses both ways', () => {
    same(['@%#'], { '%': ICE }, { 0: 'E', 3: 'E', 6: 'W' }, 14);
  });
});

describe('a press that is not kept', () => {
  it('made while ice slides the player', () => {
    expect(same(['@%%%..', '......'], { '%': ICE }, { 0: 'E', 2: 'S', 3: 'S' }, 14)[13]).toBe('5,1');
  });

  it.each([9, 10, 11])('made at tick %i, before a teleporter exit', (at) => {
    same(EXIT_PAIR, {}, { 0: 'E', 4: 'S', 8: 'E', [at]: 'E' }, 18);
  });

  it('nor does a held direction released during a step give another one', () => {
    expect(same(['@.....'], {}, { 0: 'E' }, 12, [[0, 2, 'E']])[11]).toBe('2,1');
    same(['@.....'], {}, { 0: 'E' }, 14, [[0, 6, 'E']]);
  });
});

describe('a force floor at rest', () => {
  it.each([1, 2, 3])('carries the player pressed along it, and a press at tick %i follows alike', (at) => {
    same(['@....', '.....'], { '@': FORCE_EAST }, { 0: 'E', [at]: 'S' }, 10);
  });

  it('refuses a press against it and along it while the player is carried', () => {
    const glyphs = { v: terrain('force', { dir: 'S' }) };
    const rows = ['@.....', 'v.....', '......', '......'];
    same(rows, glyphs, { 3: 'N' }, 14, [[0, 3, 'S']]);
    same(rows, glyphs, { 3: 'S' }, 14, [[0, 3, 'S']]);
  });

  it('refuses a press against it while it carries the player', () => {
    same(['@>>>>.'], {}, { 0: 'E', 1: 'W', 2: 'W', 3: 'W', 4: 'W' }, 9);
  });
});

describe('what stays outside the kept press', () => {
  const converted = (): GameEngine => {
    const engine = new GameEngine();
    engine.loadLevel(convertCc3dLevel(cc3dLevel(room('@.....', '......'))).level, SEED);
    return engine;
  };

  it('a native level offers no held direction, so the page keeps telling it the key every tick', () => {
    const engine = new GameEngine();
    engine.loadLevel(buildTestLevel(['######', '#@...#', '######']), SEED);
    expect(engine.holdPlayerDirection).toBeUndefined();
  });

  it('a press during a step is dropped when no held direction is ever reported (a replay, a tapped walk, a prover)', () => {
    const engine = converted();
    engine.attemptPlayerMove('E');
    engine.attemptPlayerMove('E');
    for (let tick = 0; tick < 12; tick++) engine.tick();
    expect(engine.getPlayer().x).toBe(2);
  });

  it('waits while the game is paused', () => {
    const source = cc3dLevel(room('@.....', '......'), {});
    const engine = new GameEngine();
    engine.loadLevel(convertCc3dLevel(source).level, 1);
    const tick = (): void => {
      engine.holdPlayerDirection?.(null);
      engine.tick();
    };
    engine.attemptPlayerMove('E');
    tick();
    engine.attemptPlayerMove('E');
    for (let i = 0; i < 3; i++) tick();
    engine.setPaused(true);
    for (let i = 0; i < 4; i++) tick();
    engine.setPaused(false);
    for (let i = 0; i < 4; i++) tick();
    expect(engine.getPlayer().x).toBe(3);
  });

  it('undo forgets the kept press', () => {
    const engine = converted();
    engine.attemptPlayerMove('E');
    engine.attemptPlayerMove('S');
    engine.holdPlayerDirection?.(null);
    engine.tick();
    expect(engine.undo()).toBe(true);
    for (let tick = 0; tick < 6; tick++) {
      engine.holdPlayerDirection?.(null);
      engine.tick();
    }
    expect([engine.getPlayer().x, engine.getPlayer().y]).toEqual([1, 1]);
  });

  it('a recorded game with a kept press replays to the same cell, tick by tick', () => {
    const played = play(['@.....', '......'], {}, { 0: 'E', 1: 'S' }, 12, [[6, 11, 'E']]);
    const moves = played.pair.epoxy.getTimedMoveHistory();
    const replay = new GameEngine();
    replay.loadLevel(played.converted, SEED);
    const cells: string[] = [];
    for (let tick = 0; tick < 12; tick++) {
      for (const move of moves.filter((m) => m.tick === tick)) replay.attemptPlayerMove(move.dir);
      replay.tick();
      cells.push(`${replay.getPlayer().x},${replay.getPlayer().y}`);
    }
    expect(cells).toEqual(played.epoxy);
  });
});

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
import { buildTestLevel } from '../../test/buildTestLevel';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import { device, playShots, room, withMob } from './cc3dEvidenceRig';
import type { ShotFrame, ShotRun } from './cc3dEvidenceRig';
import type { GlyphMeaning } from './cc3dTestMaps';

/**
 * A CC3D reflector is a block: the converted level plays it as the CC3D engine does, tick by tick, from a real start
 * (play has not begun when the first press is made). What this compares is the CC3D engine of this project; the laser
 * system was never observed firing in the real game.
 */

const RUN_TICKS = 30;
const SPACING = 8;

const reflector: GlyphMeaning = withMob({}, { kind: 'reflector', dir: 'N', mirror: 'LU' });
const golem: GlyphMeaning = withMob({}, { kind: 'golem_yellow', dir: 'N' });
const shooter: GlyphMeaning = withMob({}, { kind: 'laser_shooter', dir: 'E' });

/** Plays a map tick by tick from a real start and asserts the two engines showed the same frames. */
function same(rows: string[], glyphs: Record<string, GlyphMeaning>, presses = 'E', ticks = RUN_TICKS, spacing = SPACING): ShotRun {
  // CC3D takes a press at the next tick, Epoxy at once: the player and what he pushes are not compared on that one tick.
  const run = playShots({ rows: room(...rows), glyphs, moves: '' }, presses, ticks, 'ticks', spacing, { started: false, skipPending: ['player', 'bodies'] });
  expect(run.mismatch, JSON.stringify(run.mismatch)).toBeNull();
  return run;
}

const at = (run: ShotRun, tick: number): ShotFrame => run.frames[tick].cc3d;

beforeEach(() => loadTestConfigs());

describe('a pushed reflector refuses what a CC3D block refuses', () => {
  const R = reflector;

  it('gravel: nothing moves', () => {
    const run = same(['@RG...'], { R });
    expect(at(run, RUN_TICKS).player).toBe('1,1');
    expect(at(run, RUN_TICKS).bodies).toBe('one_sided_mirror_sw@2,1');
  });

  it('a chain pushed by an ice block onto gravel: nothing moves', () => {
    const run = same(['@ZRG...'], { R });
    expect(at(run, RUN_TICKS).player).toBe('1,1');
    expect(at(run, RUN_TICKS).bodies).toContain('one_sided_mirror_sw@3,1');
  });

  it('a cell holding a fish', () => {
    expect(at(same(['@Ri...'], { R }), RUN_TICKS).bodies).toBe('one_sided_mirror_sw@2,1');
  });

  it('the open blue gate, sand, turtle, water, dirt and slime admit or refuse it as CC3D does', () => {
    for (const cell of ['S', 'A', 'T', 'W', 'D', 'L']) same([`@R${cell}...`], { R });
  });

  it('fire', () => {
    expect(at(same(['@RF...'], { R }), RUN_TICKS).bodies).toBe('one_sided_mirror_sw@2,1');
  });
});

describe('a pushed reflector takes its step, then the cell acts', () => {
  const R = reflector;

  it('onto a controller: the shot comes when the step ends', () => {
    const run = same(['@Rc....', '.S.....'], { R, c: device('laser_controller'), S: shooter });
    expect(at(run, 3).shots).toBe('');
    expect(at(run, 4).shots).not.toBe('');
  });

  it('onto a green plate that holds a door', () => {
    same(['@RP..H.'], { R, P: device('plate', { color: 'green' }), H: device('hold_door', { color: 'green', open: false }) });
  });

  it('onto a bomb', () => {
    same(['@RO...'], { R });
  });

  it('a slide on ice ends against a second block, without a bounce', () => {
    const run = same(['@RIIIR...'], { R });
    expect(at(run, RUN_TICKS).bodies).toContain('one_sided_mirror_sw@5,1');
  });

  it('a slide on ice into a wall stops there', () => {
    same(['@RIII'], { R });
  });

  it('a slide on ice crushes the monster in the way', () => {
    const run = same(['@RIIY..'], { R, Y: golem });
    expect(at(run, RUN_TICKS).bodies).not.toContain('golem_yellow');
  });

  it('a slide on a force floor into a gravel cell', () => {
    same(['@R>G...'], { R });
  });
});

describe('a native one-sided mirror keeps the Epoxy rules', () => {
  it('is pushed onto gravel', () => {
    const level = buildTestLevel(['######', '#@...#', '######'], { entities: [{ type: 'one_sided_mirror_sw', x: 2, y: 1, dir: 'N' }] });
    level.terrain[1][3] = 'gravel';
    const engine = new GameEngine();
    engine.loadLevel(level);
    engine.attemptPlayerMove('E');
    expect(engine.getEntities().map((e) => `${e.type}@${e.x},${e.y}`)).toEqual(['one_sided_mirror_sw@3,1']);
  });
});

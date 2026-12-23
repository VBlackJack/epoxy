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
import { device, playShots, room, stack, withMob } from './cc3dEvidenceRig';
import type { ShotFrame, ShotRun, ShotTiming } from './cc3dEvidenceRig';
import type { GlyphMeaning } from './cc3dTestMaps';

/**
 * A block through a teleporter, compared with the CC3D engine tick by tick from a real start: it goes through when its step ends
 * and steps out of the destination pad on its next turn. This compares our two engines only.
 */

const RUN_TICKS = 20;

const reflector: GlyphMeaning = withMob({}, { kind: 'reflector', dir: 'N', mirror: 'LU' });
const shooter: GlyphMeaning = withMob({}, { kind: 'laser_shooter', dir: 'E' });

function same(rows: string[], glyphs: Record<string, GlyphMeaning> = {}, timing: ShotTiming = {}, press = 'E'): ShotRun {
  // CC3D takes a press at the next tick, Epoxy at once: what the press moves is not compared on that one tick.
  const run = playShots({ rows: room(...rows), glyphs, moves: '' }, press, RUN_TICKS, 'ticks', RUN_TICKS, { started: false, skipPending: ['player', 'bodies'], ...timing });
  expect(run.mismatch, JSON.stringify(run.mismatch)).toBeNull();
  return run;
}

const at = (run: ShotRun, tick: number): ShotFrame => run.frames[tick].cc3d;

beforeEach(() => loadTestConfigs());

describe('a pushed block goes through a teleporter at the end of its step', () => {
  it.each([
    ['a blue pair', ['@Kk.....', '.....k..']],
    ['a red pair', ['@Kt.....', '.....t..']]
  ])('%s: on the pad with the fourth tick, out on the next', (_name, rows) => {
    const run = same(rows);
    expect(at(run, 3).bodies).toContain('@3,1');
    expect(at(run, 4).bodies).toContain('@6,2');
  });

  it('works a laser controller beyond the exit only when it gets there', () => {
    const run = same(['@Kk......', '.....kc..', 'S........'], { c: device('laser_controller'), S: shooter }, { skipPending: ['player', 'bodies', 'shots'] });
    expect(at(run, 0).shots).toBe('');
  });

  it.each([
    ['ice', ['@Kk.....', '.....k%..'], { '%': stack({ kind: 'ice' }) }],
    ['a force floor', ['@Kk.....', '.....k>>..'], {}],
    ['water', ['@Kk.....', '.....k~..'], { '~': stack({ kind: 'water' }) }],
    ['a bomb', ['@Kk.....', '.....kB..'], { B: stack({ kind: 'floor' }, { kind: 'bomb' }) }],
    ['another teleporter', ['@Kk.....', '.....kk..', '..k.......'], {}],
    ['another block', ['@Kk.....', '.....kK..'], {}],
    ['a wall', ['@Kk.....', '.....k#..'], {}]
  ] as ReadonlyArray<[string, string[], Record<string, GlyphMeaning>]>)('with %s beyond the exit', (_name, rows, glyphs) => {
    same(rows, glyphs);
  });

  it('owes no exit any more once it is pushed off the pad before its turn', () => {
    const run = playShots({ rows: room('@Kk..', '.k...', '.....', '.....'), moves: '' }, 'ES', RUN_TICKS, 'ticks', 4, { started: false, skipPending: ['player', 'bodies'] });
    expect(run.mismatch, JSON.stringify(run.mismatch)).toBeNull();
    expect(at(run, RUN_TICKS).bodies).toBe('dirt_block_3d@2,3');
  });

  it('that crushes a monster as it steps out of the pad is under way until its step ends', () => {
    const glyphs = { m: withMob({}, { kind: 'limpa', dir: 'N' }), l: reflector };
    same(['.m..t', 'tkkl@'], glyphs, {}, 'W');
  });

  it('a reflector goes the same way', () => {
    const run = same(['@Rk.....', '.....k..'], { R: reflector });
    expect(at(run, 4).bodies).toContain('@6,2');
  });
});

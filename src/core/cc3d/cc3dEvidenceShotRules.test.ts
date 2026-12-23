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
import type { Cc3dTerrain } from './model';

/**
 * What a shot does to what it meets, compared with the CC3D engine tick by tick from a real start. The laser system was never
 * observed firing in the real game: this compares our two engines only.
 */

const RUN_TICKS = 30;
const PRESS_SPACING = 8;

const controller: GlyphMeaning = device('laser_controller');
const shooter = (dir: 'N' | 'E' = 'E'): GlyphMeaning => withMob({}, { kind: 'laser_shooter', dir });

/** Plays a map tick by tick from a real start and asserts the two engines showed the same frames. */
function same(rows: string[], glyphs: Record<string, GlyphMeaning>, presses = 'E', options: { ticks?: number; spacing?: number; timing?: ShotTiming } = {}): ShotRun {
  // CC3D takes a press at the next tick, Epoxy at once: what the press moves or spends is not compared on that one tick.
  const run = playShots({ rows: room(...rows), glyphs, moves: '' }, presses, options.ticks ?? RUN_TICKS, 'ticks', options.spacing ?? PRESS_SPACING, {
    started: false,
    skipPending: ['player', 'bodies', 'shots'],
    ...options.timing
  });
  expect(run.mismatch, JSON.stringify(run.mismatch)).toBeNull();
  return run;
}

const at = (run: ShotRun, tick: number): ShotFrame => run.frames[tick].cc3d;

beforeEach(() => loadTestConfigs());

describe('a monster does not choose a cell that holds a shot', () => {
  it.each(['walker', 'bouncer'] as const)('a %s waits and crosses once the shot has left', (kind) => {
    const run = same(['@c......', '.SX.....', '........'], { c: controller, S: shooter(), X: withMob({}, { kind, dir: 'N' }) }, 'E', { ticks: 8, timing: { fields: ['shots', 'bodies'] } });
    expect(at(run, 4).shots).toBe('3,2:E');
    expect(at(run, 4).bodies).toContain('@3,1');
  });
});

describe('a monster a teleporter put on a pad leaves it by a forced step, into a shot too', () => {
  it('a golem', () => {
    const glyphs = {
      Y: withMob({}, { kind: 'laser_shooter', dir: 'S' }),
      m: withMob({}, { kind: 'limpa', dir: 'N' }),
      x: withMob({}, { kind: 'golem_blue', dir: 'W' })
    };
    // Nothing is pressed: every first step here is refused or deadly, so play starts as the level loads.
    same(['Ytm@', '.tcx'], { ...glyphs, c: controller }, '', { ticks: 8 });
  });
});

describe('a shot melts an ice block on any floor', () => {
  const ON = (terrain: Cc3dTerrain): GlyphMeaning => ({ ...stack(terrain), mob: { kind: 'block_ice' } });
  const MAP = ['@c......', '.S..Y...'];

  it.each([
    ['ice', { kind: 'ice' }],
    ['a force floor', { kind: 'force', dir: 'S' }],
    ['gravel', { kind: 'gravel' }],
    ['sand', { kind: 'sand' }],
    ['dirt', { kind: 'dirt' }],
    ['a turtle', { kind: 'turtle' }],
    ['a teleporter', { kind: 'teleport_blue' }]
  ] as const)('%s becomes water', (_name, terrain) => {
    const run = same(MAP, { c: controller, S: shooter(), Y: ON(terrain) });
    expect(at(run, RUN_TICKS).terrain).toContain('5,2:water');
  });

  it.each([
    ['a trap', { kind: 'trap' }],
    ['an open toggle door', { kind: 'toggle_door', color: 'green', open: true }],
    ['a laser controller', { kind: 'laser_controller' }]
  ] as const)('%s stays', (_name, terrain) => {
    const run = same(MAP, { c: controller, S: shooter(), Y: ON(terrain) });
    expect(at(run, RUN_TICKS).terrain).not.toContain('5,2:water');
  });
});

describe('a player who steps into a shot dies where he stands', () => {
  it('on floor', () => {
    const run = same(['@c...', '.....', '..S..'], { c: controller, S: shooter('N') }, 'EE', { spacing: 6 });
    expect(at(run, RUN_TICKS).player).toContain('2,1x');
  });

  it.each(['LU', 'UR'] as const)('and leaves the reflector (%s) he would have pushed', (mirror) => {
    const R = withMob({}, { kind: 'reflector', dir: 'N', mirror });
    const run = same(['....@cR....', '...........', '......S....'], { c: controller, R, S: shooter('N') }, 'EE', { spacing: 6 });
    expect(at(run, RUN_TICKS).player).toContain('6,1x');
    expect(at(run, RUN_TICKS).bodies).toContain('@7,1');
  });
});

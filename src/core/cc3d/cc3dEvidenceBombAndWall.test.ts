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
import { playShots, room, stack, withMob } from './cc3dEvidenceRig';
import type { ShotRun } from './cc3dEvidenceRig';
import type { GlyphMeaning } from './cc3dTestMaps';
import type { Cc3dMobKind, Cc3dTerrainKind as TerrainKind } from './model';

/**
 * A bomb lying on a slide floor and a push-up wall under a monster, compared with the CC3D engine tick by tick from a real start.
 */

const RUN_TICKS = 30;
/** A monster reaches the player after this: where his killer then stands is its own, older, difference between the engines. */
const WALL_TICKS = 16;

const bombOnIce: GlyphMeaning = stack({ kind: 'ice' }, { kind: 'bomb' });
const bombOnForce: GlyphMeaning = stack({ kind: 'force', dir: 'E' }, { kind: 'bomb' });
const reflector: GlyphMeaning = withMob({}, { kind: 'reflector', dir: 'N', mirror: 'LU' });
const onWall = (kind: Cc3dMobKind): GlyphMeaning => withMob(stack({ kind: 'floor' }, { kind: 'push_up_wall' }), { kind, dir: 'E' });

/** Plays a map tick by tick from a real start and asserts the two engines showed the same frames. */
function same(rows: string[], glyphs: Record<string, GlyphMeaning>, ticks = RUN_TICKS): ShotRun {
  // CC3D takes the press at the next tick, Epoxy at once: the player and what he pushes are not compared on that one tick.
  const run = playShots({ rows: room(...rows), glyphs, moves: '' }, 'E', ticks, 'ticks', ticks + 1, { started: false, skipPending: ['player', 'bodies'] });
  expect(run.mismatch, JSON.stringify(run.mismatch)).toBeNull();
  return run;
}

beforeEach(() => loadTestConfigs());

describe('a bomb on a slide floor acts when the step onto it ends', () => {
  it.each([['ice', bombOnIce], ['a force floor', bombOnForce]] as const)('%s: a pushed dirt block is there while its step lasts', (_name, cell) => {
    const run = same(['@KB....'], { B: cell });
    expect(run.frames[1].cc3d.bodies).toContain('dirt_block_3d@3,1');
    expect(run.frames[RUN_TICKS].cc3d.bodies).toBe('');
  });

  it.each([['dirt block', '@KIB....'], ['reflector', '@RIB....']] as const)('a %s that slides off ice onto it is there at tick 2', (_name, row) => {
    const run = same([row], { B: bombOnIce, R: reflector });
    expect(run.frames[2].cc3d.bodies).not.toBe('');
    expect(run.frames[RUN_TICKS].cc3d.bodies).toBe('');
  });
});

const block = (kind: Cc3dMobKind): GlyphMeaning => withMob({}, { kind, color: 'blue' });
const bombOn = (kind: TerrainKind): GlyphMeaning => stack({ kind }, { kind: 'bomb' });

describe('a bomb acts for its whole cell: the floor under it refuses no block', () => {
  it.each([
    ['reflector', 'gravel'], ['reflector', 'fire'], ['reflector', 'water'], ['reflector', 'slime'], ['reflector', 'exit'],
    ['block_dirt', 'fire'], ['block_dirt', 'exit'], ['block_color', 'fire'], ['block_color', 'exit'], ['block_ice', 'exit']
  ] as const)('a pushed %s goes onto a bomb over %s', (kind, under) => {
    const pushed = kind === 'reflector' ? reflector : block(kind);
    const run = same(['@MB..'], { M: pushed, B: bombOn(under) });
    expect(run.frames[1].cc3d.player).toBe('2,1');
    expect(run.frames[RUN_TICKS].cc3d.bodies).toBe('');
  });
});

describe('a push-up wall rises behind the monster that leaves it', () => {
  it.each(['blinky', 'baby_blinky', 'bouncer', 'golem_blue'] as const)('a %s', (kind) => {
    const run = same(['@....', '.....', '.M...'], { M: onWall(kind) }, WALL_TICKS);
    expect(run.frames[1].cc3d.terrain).toContain('2,3:wall');
  });
});

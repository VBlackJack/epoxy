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

import { beforeEach, describe, expect, it } from 'vitest';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { playTicks, stack, withMob, device, room } from './cc3dEvidenceRig';
import type { TickRun } from './cc3dEvidenceRig';
import type { GlyphMeaning } from './cc3dTestMaps';

/**
 * A key, a tool or an orb is taken when the step onto it starts, on the CC3D engine as on the converted level: it
 * protects the player before the hazard of the cell is judged. Each case compares both engines at every tick.
 */

beforeEach(() => {
  loadTestConfigs();
});

/** An orb lying on the floor it protects from. */
function onOwnFloor(kind: 'water' | 'fire' | 'ice', orb: 'orb_water' | 'orb_fire' | 'orb_ice'): GlyphMeaning {
  return { ...stack({ kind }), item: { kind: orb } };
}

function expectSameTicks(run: TickRun): void {
  expect(run.epoxy).toEqual(run.cc3d);
}

describe('items taken as the step starts', () => {
  it.each([
    ['water', 'orb_water', 'boots_water'],
    ['fire', 'orb_fire', 'boots_fire']
  ] as const)('an orb lying on %s lets the player cross it', (floor, orb, boots) => {
    const run = playTicks({ rows: room('@U...'), glyphs: { U: onOwnFloor(floor, orb) }, moves: '' }, 'E0 E4', 8);
    expectSameTicks(run);
    expect(run.cc3d[0].inventory).toContain(boots);
    expect(run.cc3d[4].player).toBe('3,1');
  });

  it('a monster walks onto the cell the player takes a key from, at once', () => {
    const rows = room('.d...', '@k...');
    const glyphs: Record<string, GlyphMeaning> = {
      d: withMob(device('floor'), { kind: 'bouncer', dir: 'S' }),
      k: { item: { kind: 'key', color: 'red' } }
    };
    const run = playTicks({ rows, glyphs, moves: '' }, 'E0', 4);
    // The level ends there: the cell the monster is drawn on once it has killed him is not compared.
    expect(run.epoxy.map((frame) => frame.player)).toEqual(run.cc3d.map((frame) => frame.player));
    expect(run.cc3d[0].player).toBe('2,2x');
  });

  it('an ice orb taken on ice makes that very step a normal one', () => {
    const run = playTicks({ rows: room('@VII.', '.....'), glyphs: { V: onOwnFloor('ice', 'orb_ice') }, moves: '' }, 'E0 S4', 8);
    expectSameTicks(run);
    expect(run.cc3d[0].inventory).toContain('boots_ice');
    expect(run.cc3d[4].player).toBe('2,2');
  });

  it('a fish is taken when the step ends', () => {
    const run = playTicks({ rows: room('@i..'), moves: '' }, 'E0', 5);
    expectSameTicks(run);
    expect(run.cc3d[0].items).toContain('2,1:chip');
    expect(run.cc3d[3].items).toBe('');
  });
});

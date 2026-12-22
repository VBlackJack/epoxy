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
import { playTicks, room } from './cc3dEvidenceRig';
import type { GlyphMeaning } from './cc3dTestMaps';

/**
 * A monster that rests between its steps and is sent through a teleporter: the rest does not keep it on the pad it comes
 * out of. Each case compares where the monsters are in both engines at every tick.
 */

beforeEach(() => {
  loadTestConfigs();
});

describe('a resting monster on a teleport pad', () => {
  // The snappy walks toward the player and the nibble away from him: each is sent through the pads again and again.
  it.each([
    ['snappy', room('@.####', '######', 'bt..t.'), 'E', 'E0', 'snappy@2,3'],
    ['nibble', room('.....@', '######', 't.b.t.'), 'W', 'W0', 'nibble@5,3']
  ] as const)('%s leaves the pad as CC3D has it leave', (kind, rows, dir, press, last) => {
    const glyphs: Record<string, GlyphMeaning> = { b: { mob: { kind, dir } } };
    const run = playTicks({ rows, glyphs, moves: '' }, press, 60);
    expect(run.epoxy.map((frame) => frame.bodies)).toEqual(run.cc3d.map((frame) => frame.bodies));
    // It has left the pad it came out of and gone round again.
    expect(run.epoxy[59].bodies).toBe(last);
  });
});

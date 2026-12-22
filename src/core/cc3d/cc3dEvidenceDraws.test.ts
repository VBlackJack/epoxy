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
 * The monsters that draw their way at random: from the same seed, the converted level makes the same moves as our CC3D
 * engine. The order of the draws in the original game is not known.
 */

beforeEach(() => {
  loadTestConfigs();
});

describe('a monster that draws its way, in an open room', () => {
  // Guards, both cases: the two engines already drew alike.
  it.each(['walker', 'omni'] as const)('a %s walks the same way in both engines', (kind) => {
    const glyphs: Record<string, GlyphMeaning> = { m: { mob: { kind, dir: 'E' } } };
    const rows = room('@.#....', '###....', '...m...', '.......', '.......');
    const run = playTicks({ rows, glyphs, moves: '' }, 'E0', 200);
    expect(new Set(run.cc3d.map((frame) => frame.bodies)).size).toBeGreaterThan(5);
    expect(run.epoxy.map((frame) => frame.bodies)).toEqual(run.cc3d.map((frame) => frame.bodies));
  });
});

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
import { stacked } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';
import type { Cc3dTerrain } from './model';

/**
 * A monster that steps onto a bomb lying on top of its cell: the floor under the bomb does not refuse it, and the bomb
 * acts when the step ends. Each case compares both engines at every tick.
 */

beforeEach(() => {
  loadTestConfigs();
});

const UNDER: Array<[string, Cc3dTerrain]> = [
  ['dirt', { kind: 'dirt' }],
  ['gravel', { kind: 'gravel' }],
  ['sand', { kind: 'sand' }],
  ['fire', { kind: 'fire' }],
  ['water', { kind: 'water' }],
  ['ice', { kind: 'ice' }],
  ['a force floor', { kind: 'force', dir: 'E' }]
];

describe('a monster onto a bomb', () => {
  it.each(UNDER)('over %s', (_name, under) => {
    const glyphs: Record<string, GlyphMeaning> = { X: stacked(under, { kind: 'bomb' }), b: { mob: { kind: 'bouncer', dir: 'E' } } };
    const run = playTicks({ rows: room('@.####', '######', 'b..X..'), glyphs, moves: '' }, 'E0', 30);
    run.cc3d.forEach((frame, tick) => expect([run.epoxy[tick].bodies, run.epoxy[tick].items], `tick ${tick}`).toEqual([frame.bodies, frame.items]));
    // The bomb has taken the monster.
    expect(run.epoxy[29].bodies).toBe('');
  });
});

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
import { playTicks, room, withMob, device } from './cc3dEvidenceRig';
import { terrain } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';

/**
 * The beam of a robot passes the closed sides of a corner of ice, as a shot does; only a thin wall stops it. Each case
 * compares the cells of the beam in both engines at every tick.
 */

beforeEach(() => {
  loadTestConfigs();
});

const bot = withMob(device('floor'), { kind: 'bot_static', dir: 'E' });

describe('a beam at a corner of ice', () => {
  it.each([['N', 'E'], ['S', 'E'], ['S', 'W'], ['N', 'W']] as const)('passes the corner closed %s and %s', (a, b) => {
    const glyphs: Record<string, GlyphMeaning> = { c: terrain('ice_corner', { corner: [a, b] }), s: bot };
    const run = playTicks({ rows: room('@.....', '######', 's.c...'), glyphs, moves: '' }, 'E0', 4);
    expect(run.cc3d[3].beam).toContain('4,3');
    expect(run.epoxy.map((frame) => frame.beam)).toEqual(run.cc3d.map((frame) => frame.beam));
  });

  it('leaves a corner it starts on', () => {
    const glyphs: Record<string, GlyphMeaning> = { s: { stack: [{ kind: 'ice_corner', corner: ['N', 'E'] }], mob: { kind: 'bot_static', dir: 'E' } } };
    const run = playTicks({ rows: room('@.....', '######', 's.....'), glyphs, moves: '' }, 'E0', 4);
    expect(run.epoxy.map((frame) => frame.beam)).toEqual(run.cc3d.map((frame) => frame.beam));
  });
});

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
import { playTicks, room, withMob } from './cc3dEvidenceRig';
import type { TickRun } from './cc3dEvidenceRig';
import { terrain } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';

/** A screamer of a converted CC3D level melts an ice block as the CC3D one does: when, and what it leaves. */

beforeEach(() => {
  loadTestConfigs();
});

const SCREAMERS = ['screamer', 'baby_screamer'] as const;
const TICKS = 12;

function expectSameTicks(run: TickRun): void {
  run.cc3d.forEach((frame, tick) => expect(run.epoxy[tick], `tick ${tick}`).toEqual(frame));
}

describe('the ice block a screamer melts', () => {
  const screamer = (kind: (typeof SCREAMERS)[number]): GlyphMeaning => withMob({}, { kind, dir: 'W' });
  const ice = (under: GlyphMeaning): GlyphMeaning => withMob(under, { kind: 'block_ice' });

  it.each(SCREAMERS)('is one that rests: the %s waits for the end of the step of a pushed block', (kind) => {
    const run = playTicks({ rows: room('....c#', '...Z#.', '...@..'), glyphs: { c: screamer(kind), Z: ice({}) }, moves: '' }, 'N0', TICKS);
    expectSameTicks(run);
    expect(run.epoxy[0].bodies).toContain('ice_block_3d@4,1');
    expect(run.epoxy[TICKS - 1].bodies).not.toContain('ice_block_3d');
    expect(run.epoxy[TICKS - 1].terrain).toContain('4,1:water');
  });

  // The map as written, outer walls included.
  const atRest = (rows: string[], glyphs: Record<string, GlyphMeaning>, press: string): TickRun => {
    const run = playTicks({ rows, glyphs, moves: '' }, press, TICKS);
    expectSameTicks(run);
    return run;
  };

  it('is one a force floor holds against a wall', () => {
    const run = atRest(['#######', '#.@#.f#', '#..#E.#', '#######'], { f: ice(terrain('force', { dir: 'E' })), E: screamer('screamer') }, 'W0');
    expect(run.epoxy[TICKS - 1].bodies).not.toContain('ice_block_3d');
  });

  it('is one that rests between two steps of its slide', () => {
    const run = atRest(['#######', '#c#...#', '#IZ@..#', '#######'], { c: screamer('screamer'), I: terrain('ice'), Z: ice({}) }, 'W1');
    expect(run.epoxy[TICKS - 1].bodies).not.toContain('ice_block_3d');
  });

  it.each([
    ['ice', terrain('ice')],
    ['gravel', terrain('gravel')],
    ['sand', terrain('sand')],
    ['dirt', terrain('dirt')],
    ['turtle', terrain('turtle')]
  ] as const)('leaves water over %s', (_, under) => {
    const run = playTicks({ rows: room('Zc#', '##@.'), glyphs: { c: screamer('screamer'), Z: ice(under) }, moves: '' }, 'E0', TICKS);
    expectSameTicks(run);
    expect(run.epoxy[TICKS - 1].bodies).not.toContain('ice_block_3d');
    expect(run.epoxy[TICKS - 1].terrain).toContain('1,1:water');
  });
});

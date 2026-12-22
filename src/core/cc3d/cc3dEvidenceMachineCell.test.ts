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
import { device, playTicks, room, withMob } from './cc3dEvidenceRig';
import type { GlyphMeaning } from './cc3dTestMaps';

/**
 * The model on a clone machine is not pushed off it: a push asks whether the pusher could enter the cell the model stands on,
 * and no block enters a machine. Each case compares both engines at every tick.
 */

beforeEach(() => {
  loadTestConfigs();
});

const machine = (kind: 'block_ice' | 'block_dirt'): GlyphMeaning => withMob(device('clone_machine', { dir: 'E' }), { kind, dir: 'E' });

const GLYPHS: Record<string, GlyphMeaning> = {
  Z: { mob: { kind: 'block_ice' } },
  K: { mob: { kind: 'block_dirt' } },
  M: machine('block_ice'),
  N: machine('block_dirt')
};

describe('the model on a clone machine', () => {
  it.each([
    ['an ice block sliding into an ice model', '@ZIIM.'],
    ['an ice block pushed into an ice model', '@.ZM..'],
    ['an ice block sliding into a dirt model', '@ZIIN.'],
    ['an ice block pushed into a dirt model', '@.ZN..'],
    // A guard: a dirt block could not push an ice model off before either.
    ['a dirt block pushed into an ice model', '@.KM..']
  ])('%s leaves it on its machine', (_name, row) => {
    const run = playTicks({ rows: room(row), glyphs: GLYPHS, moves: '' }, 'E0 E4 E8', 30);
    run.cc3d.forEach((frame, tick) => expect(run.epoxy[tick], `tick ${tick}`).toEqual(frame));
  });
});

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

/**
 * The random force floors of a level share one turn: a monster the floor does not carry takes it too. Both engines are
 * compared at every tick.
 */

beforeEach(() => {
  loadTestConfigs();
});

describe('the shared turn of the random force floors', () => {
  it.each(['blinky', 'screamer'] as const)('is taken by a %s, so the next one on a floor is sent the next way', (kind) => {
    // The monster walks onto the first floor before the player reaches the second one.
    const rows = room('mf....', '######', '......', '@..f..', '......');
    const glyphs = { f: device('force_random'), m: withMob({}, { kind, dir: 'E' }) };
    const run = playTicks({ rows, glyphs, moves: '' }, 'E0 E4 E8', 24);
    run.cc3d.forEach((frame, tick) => expect(run.epoxy[tick], `tick ${tick}`).toEqual(frame));
    // The second turn sends the player south.
    expect(run.epoxy[23].player).toBe('4,5');
  });
});

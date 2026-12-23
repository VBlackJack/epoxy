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
import { device, playTicks, room } from './cc3dEvidenceRig';
import type { GlyphMeaning } from './cc3dTestMaps';

/**
 * A player leaving a teleport pad onto a door whose key he holds, or onto a socket no fish bars: the exit is free to him,
 * as on the CC3D engine. Each case compares both engines at every tick.
 */

beforeEach(() => {
  loadTestConfigs();
});

describe('the exit of a teleport pad', () => {
  it.each([
    ['a door whose key he holds', device('door', { color: 'red' }), '@rt#tG.'],
    ['a socket with no fish left', device('socket'), '@.t#tG.']
  ] as Array<[string, GlyphMeaning, string]>)('lets the player out onto %s', (_name, meaning, row) => {
    const run = playTicks({ rows: room(row, '.......'), glyphs: { G: meaning }, moves: '' }, 'E0 E4 E8 E12 E16', 30);
    expect(run.cc3d.at(-1)?.player).toBe('7,1');
    // Items and tools are not compared: the two engines take them at different moments of the step.
    expect(run.epoxy.map((frame) => [frame.player, frame.terrain])).toEqual(run.cc3d.map((frame) => [frame.player, frame.terrain]));
  });
});

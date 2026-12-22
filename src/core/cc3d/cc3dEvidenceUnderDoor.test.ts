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
import { playTicks, room, stack } from './cc3dEvidenceRig';
import type { GlyphMeaning } from './cc3dTestMaps';

/**
 * A red socket under a key door: the player who walks through the door with no fish left stands on the socket without
 * opening it; it opens at his next step onto the cell. Both engines are compared at every tick.
 */

beforeEach(() => {
  loadTestConfigs();
});

describe('a red socket under a door', () => {
  it('stays until the player steps onto it again', () => {
    const glyphs: Record<string, GlyphMeaning> = {
      k: { item: { kind: 'key', color: 'red' } },
      D: stack({ kind: 'socket_red' }, { kind: 'door', color: 'red' })
    };
    const run = playTicks({ rows: room('@kD..'), glyphs, moves: '' }, 'E0 E4 E8 W12', 20);
    run.cc3d.forEach((frame, tick) => expect(run.epoxy[tick], `tick ${tick}`).toEqual(frame));
    expect(run.epoxy[11].terrain).toContain('3,1:socket');
    expect(run.epoxy[19].terrain).not.toContain('3,1:socket');
  });
});

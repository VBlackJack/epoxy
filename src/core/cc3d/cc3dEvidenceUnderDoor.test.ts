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
import { playTicks, room, stack, withMob } from './cc3dEvidenceRig';
import type { TickRun } from './cc3dEvidenceRig';
import type { GlyphMeaning } from './cc3dTestMaps';

/**
 * What a step uncovers under a key door: the player who walks through the door with no fish left stands on a socket of
 * either colour without opening it; it opens at his next step onto the cell. Both engines are compared at every tick.
 */

beforeEach(() => {
  loadTestConfigs();
});

const KEY: GlyphMeaning = { item: { kind: 'key', color: 'red' } };
const under = (kind: 'socket' | 'socket_red'): GlyphMeaning => stack({ kind }, { kind: 'door', color: 'red' });

/** Plays the presses and compares both engines at every tick. */
function play(rows: string[], glyphs: Record<string, GlyphMeaning>, presses: string, ticks: number): TickRun {
  const run = playTicks({ rows, glyphs, moves: '' }, presses, ticks);
  run.cc3d.forEach((frame, tick) => expect(run.epoxy[tick], `tick ${tick}`).toEqual(frame));
  return run;
}

describe('a socket under a door', () => {
  it.each(['socket_red', 'socket'] as const)('%s stays until the player steps onto it again', (socket) => {
    const run = play(room('@kD..'), { k: KEY, D: under(socket) }, 'E0 E4 E8 W12', 20);
    expect(run.epoxy[11].terrain).toContain('3,1:');
    expect(run.epoxy[19].terrain).not.toContain('3,1:');
  });

  it.each(['door', 'socket'] as const)('leaves the dirt under a %s until the next step onto it', (top) => {
    const D = stack({ kind: 'dirt' }, { kind: top, color: 'red' });
    const run = play(room('@kD..'), { k: KEY, D }, 'E0 E4 E8 W12', 20);
    expect(run.epoxy[11].terrain).toContain('3,1:dirt_3d');
    expect(run.epoxy[19].terrain).not.toContain('3,1:');
  });

  it('stays under the block the player pushes off the door', () => {
    const glyphs = { k: KEY, D: withMob(under('socket_red'), { kind: 'block_dirt' }) };
    const run = play(room('@kD..'), glyphs, 'E0 E4', 12);
    expect(run.epoxy[11].player).toBe('3,1');
    expect(run.epoxy[11].terrain).toContain('3,1:socket');
  });
});

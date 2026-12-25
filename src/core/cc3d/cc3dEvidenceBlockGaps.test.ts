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

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { playTimeline, room } from './cc3dEvidenceRig';
import type { GlyphMeaning } from './cc3dTestMaps';

/**
 * Two points of the CC3D blocks (dirt_block_3d, ice_block_3d, color_block_3d_<colour>), played on the CC3D engine and on
 * its conversion: a block that a force floor carries into the player stops in front of him instead of crushing him, and
 * a block that arrives on slime cleans it and stays on the cleaned cell. The slide on ice against the player is played on the Epoxy
 * engine alone (cc3dBlockStopsAtPlayer.test.ts), as no CC3D map sends a block back along its own ice lane.
 */

beforeEach(() => {
  loadTestConfigs();
});

const BLOCKS: Array<[string, string]> = [
  ['dirt block', 'K'],
  ['ice block', 'Z'],
  ['colour block', 'R']
];

const GLYPHS: Record<string, GlyphMeaning> = {
  R: { mob: { kind: 'block_color', color: 'red' } }
};

/** The row of each case (x is the block) and the presses played, one per 16 ticks. */
const FORCE_CASES: Array<[string, string, string]> = [
  ['the player stands as the block is pushed onto the force floor', '@x<<.', 'E'],
  ['the player stands next to a single force cell', '@x<.', 'E'],
  ['the player steps into the lane first', '@.x<.', 'EE'],
  ['the player walks back out of the lane', '@.x<<.', 'EEW'],
  ['the player is carried back by the force floor', '@.x<<.', 'EEE'],
  ['a block behind the pushed block, the player behind both', '@xK<.', 'E'],
  ['a cycling force floor under the block', '@.x?.', 'EE']
];

describe('a CC3D block that a force floor carries into the player stops in front of him, as in CC3D', () => {
  for (const [blockName, glyph] of BLOCKS) {
    for (const [caseName, pattern, presses] of FORCE_CASES) {
      it(`${blockName}: ${caseName}`, () => {
        const t = playTimeline({ rows: room(pattern.replace('x', glyph)), moves: '', glyphs: GLYPHS }, presses);
        expect(t.sameSequence, `${blockName} ${pattern} ${presses}`).toBe(true);
        expect(t.sameFinal, `${blockName} ${pattern} ${presses}`).toBe(true);
        // The player lives: the last state of each engine carries no dead-player mark.
        expect(t.pair.rig.player.alive).toBe(true);
        expect(t.pair.epoxy.getPlayer().alive).toBe(true);
      });
    }
  }
});

describe('a CC3D block that arrives on slime cleans it and rests there, as in CC3D', () => {
  const LANES = [
    ['a force floor', '@x>>L.'],
    ['ice', '@xIIL.'],
    ['ice after a random force floor', '@xII?IIL.'],
    ['a chain pushed by the ice block', '@ZxL.']
  ];
  for (const [blockName, glyph] of BLOCKS) {
    for (const [laneName, pattern] of LANES) {
      it(`${blockName} over ${laneName}`, () => {
        const t = playTimeline({ rows: room(pattern.replace('x', glyph)), moves: '', glyphs: GLYPHS }, 'E');
        expect(t.sameSequence, `${blockName} ${pattern}`).toBe(true);
        expect(t.sameFinal, `${blockName} ${pattern}`).toBe(true);
        // The room is walled: the cell of the slime is one column right of its place in the pattern.
        const slimeX = pattern.indexOf('L') + 1;
        expect(t.pair.rig.entities.map((e) => e.x), pattern).toContain(slimeX);
        expect(t.pair.epoxy.getEntities().map((e) => e.x), pattern).toContain(slimeX);
        expect(t.cc3d.terrain.at(-1), pattern).not.toContain('slime');
        expect(t.epoxy.terrain.at(-1), pattern).not.toContain('slime');
      });
    }
  }
});

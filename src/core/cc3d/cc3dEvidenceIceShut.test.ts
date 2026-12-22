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
import { convertCc3dLevel } from './cc3dToEpoxy';
import { DifferentialPair } from './cc3dToEpoxyDifferential';
import { playTicks, room } from './cc3dEvidenceRig';
import { cc3dLevel, terrain } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';

/**
 * A monster shut in on ice: both the way of its slide and the way back are refused. It stops sliding and, from its next
 * turn, decides as on plain floor. Each case compares both engines at every tick.
 */

beforeEach(() => {
  loadTestConfigs();
});

/** Closed on its south and east sides: a slide going east enters through the west side and leaves north, into the wall. */
const CORNER = terrain('ice_corner', { corner: ['S', 'E'] });

describe('a monster shut in on a corner of ice', () => {
  it('is free again after an undo of the move during which it was shut in', () => {
    const source = cc3dLevel(room('@.###', '#####', 'bIIc#'), { glyphs: { c: CORNER, b: { mob: { kind: 'limpa', dir: 'E' } } } });
    const pair = new DifferentialPair(source, convertCc3dLevel(source).level, 1, false);
    const limpa = (): string => pair.epoxy.getEntities().filter((e) => e.type === 'limpa').map((e) => `${e.x},${e.y} ${e.dir} ${e.atLoadCell === true}`).join();
    const before = limpa();
    const stepOnce = (): string[] => {
      expect(pair.epoxy.attemptPlayerMove('E')).toBe(true);
      return Array.from({ length: 30 }, () => {
        pair.epoxy.holdPlayerDirection?.(null);
        pair.epoxy.tick();
        return limpa();
      });
    };
    const first = stepOnce();
    expect(first.some((state) => state.endsWith('true'))).toBe(true);
    expect(pair.epoxy.undo()).toBe(true);
    expect(limpa()).toBe(before);
    expect(stepOnce()).toEqual(first);
  });

  it.each([
    ['bouncer', 'bouncer@4,3'],
    ['golem_blue', 'golem_blue@4,3'],
    ['nibble', 'nibble@1,3'],
    ['limpa', 'limpa@2,3']
  ] as const)('%s is played as CC3D plays it', (kind, last) => {
    const glyphs: Record<string, GlyphMeaning> = { c: CORNER, b: { mob: { kind, dir: 'E' } } };
    const run = playTicks({ rows: room('@.###', '#####', 'bIIc#'), glyphs, moves: '' }, 'E0', 40);
    run.cc3d.forEach((frame, tick) => expect(run.epoxy[tick], `tick ${tick}`).toEqual(frame));
    // Where it stands in the end: shut on the corner, at home, or walking again.
    expect(run.epoxy[39].bodies).toBe(last);
  });
});

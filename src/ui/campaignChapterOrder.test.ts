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

import { describe, expect, it } from 'vitest';
import gameConfig from '../../public/configs/game.json';
import { BUILTIN_PACK_IDS, CAMPAIGN_CHAPTER_PACK_IDS } from '../config/constants';
import { campaignEnd, campaignOrderOf, endOrderFor } from './campaignOrder';

const LEVELS = [{ id: 'a' }, { id: 'b' }];
const SOLVED = { a: { minSteps: 3 }, b: { minSteps: 4 } };
const CONFIGURED = campaignOrderOf(gameConfig);

function end(packId: string, records: Record<string, { minSteps: number }> = SOLVED) {
  const order = endOrderFor(packId, CAMPAIGN_CHAPTER_PACK_IDS, CONFIGURED);
  return campaignEnd({ order, packId, levels: LEVELS, records, isAvailable: () => true });
}

describe('the end of a campaign chapter', () => {
  it('leads from each chapter to the next one', () => {
    expect(end(BUILTIN_PACK_IDS.DUNGEON)).toEqual({ kind: 'nextPack', packId: BUILTIN_PACK_IDS.ICEFIELD, levels: 2, steps: 7 });
    expect(end(BUILTIN_PACK_IDS.ICEFIELD)).toMatchObject({ kind: 'nextPack', packId: BUILTIN_PACK_IDS.OBSERVATORY });
    expect(end(BUILTIN_PACK_IDS.OBSERVATORY)).toMatchObject({ kind: 'nextPack', packId: BUILTIN_PACK_IDS.WORKS });
    expect(end(BUILTIN_PACK_IDS.WORKS)).toMatchObject({ kind: 'nextPack', packId: BUILTIN_PACK_IDS.VOLCANO });
    expect(end(BUILTIN_PACK_IDS.VOLCANO)).toMatchObject({ kind: 'nextPack', packId: BUILTIN_PACK_IDS.MARSH });
    expect(end(BUILTIN_PACK_IDS.MARSH)).toMatchObject({ kind: 'nextPack', packId: BUILTIN_PACK_IDS.STATION });
    expect(end(BUILTIN_PACK_IDS.STATION)).toMatchObject({ kind: 'nextPack', packId: BUILTIN_PACK_IDS.POWER });
    expect(end(BUILTIN_PACK_IDS.POWER)).toMatchObject({ kind: 'nextPack', packId: BUILTIN_PACK_IDS.LABORATORY });
    expect(end(BUILTIN_PACK_IDS.LABORATORY)).toMatchObject({ kind: 'nextPack', packId: BUILTIN_PACK_IDS.TREASURE });
  });

  it('ends on the endless mode after the last chapter', () => {
    expect(end(BUILTIN_PACK_IDS.TREASURE)).toEqual({ kind: 'endless', levels: 2, steps: 7 });
  });

  it('leads to the first unsolved level of the chapter while some are missing', () => {
    expect(end(BUILTIN_PACK_IDS.DUNGEON, { b: { minSteps: 4 } })).toEqual({ kind: 'remaining', count: 1, index: 0 });
  });

  it('leaves the other packs on the configured order', () => {
    expect(endOrderFor(BUILTIN_PACK_IDS.CAMPAIGN, CAMPAIGN_CHAPTER_PACK_IDS, CONFIGURED)).toBe(CONFIGURED);
    expect(end(BUILTIN_PACK_IDS.CITADEL)).toMatchObject({ kind: 'endless' });
    expect(end('imported')).toBeNull();
  });
});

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
import { BUILTIN_PACK_IDS } from '../config/constants';
import { campaignEnd, campaignOrderOf, type CampaignEndInput } from './campaignOrder';

const LEVELS = Array.from({ length: 30 }, (_, i) => ({ id: `l${i}` }));
const solved = (count: number): CampaignEndInput['records'] =>
  Object.fromEntries(LEVELS.slice(0, count).map((level) => [level.id, { minSteps: 10 }]));
const ORDER = campaignOrderOf(gameConfig);

function end(over: Partial<CampaignEndInput> = {}): ReturnType<typeof campaignEnd> {
  return campaignEnd({ order: ORDER, packId: BUILTIN_PACK_IDS.CAMPAIGN, levels: LEVELS, records: solved(30), isAvailable: () => true, ...over });
}

describe('the end of an own campaign', () => {
  it('is configured in play order: campaign, sanctuaries, citadel', () => {
    expect(ORDER).toEqual([BUILTIN_PACK_IDS.CAMPAIGN, BUILTIN_PACK_IDS.EXCAVATION, BUILTIN_PACK_IDS.CITADEL]);
  });

  it('leads to the first unsolved level while levels are missing', () => {
    expect(end({ records: solved(27) })).toEqual({ kind: 'remaining', count: 3, index: 27 });
  });

  it('leads to the next campaign with a summary once all are solved', () => {
    expect(end()).toEqual({ kind: 'nextPack', packId: BUILTIN_PACK_IDS.EXCAVATION, levels: 30, steps: 300 });
  });

  it('skips a campaign that cannot be played, and ends on the endless mode', () => {
    expect(end({ isAvailable: (id) => id !== BUILTIN_PACK_IDS.EXCAVATION })).toMatchObject({ packId: BUILTIN_PACK_IDS.CITADEL });
    expect(end({ packId: BUILTIN_PACK_IDS.CITADEL })).toMatchObject({ kind: 'endless' });
  });

  it('is nothing for another pack or without a configured order', () => {
    expect(end({ packId: 'imported' })).toBeNull();
    expect(campaignOrderOf({})).toEqual([]);
  });
});

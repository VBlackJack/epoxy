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

import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { CompiledLevel } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { ConfigRegistry } from './ConfigRegistry';
import { hasNoCrushHazard, scanHazards } from '../test/pilotHazardScan';

/** Ceiling of the exhaustive pass: the whole graph holds about 1,600 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const ONE_WAY_LEVEL = 'epoxy_p_45';

/** The scan reaches the same states as the exhaustive graph of the main proof. */
const EXPECTED_STATES = 1609;

function levelById(id: string): CompiledLevel {
  const level = ConfigRegistry.getPilotLevels().find((l) => l.id === id);
  if (!level) throw new Error(`no pilot level ${id}`);
  return level;
}

describe('pilot level 45 One Way hazard scan', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('has no block bounce, no crush, no unsettled ride and no death at all: every mistake leaves the player alive in a closed pocket', () => {
    const scan = scanHazards(levelById(ONE_WAY_LEVEL), { allowDrops: true, maxStates: STATE_CAP });
    expect(scan.truncated).toBe(false);
    expect(scan.unsettled).toBe(0);
    expect(scan.states).toBe(EXPECTED_STATES);
    expect(scan.blockBounces).toBe(0);
    expect(hasNoCrushHazard(scan)).toBe(true);
    expect(scan.deaths).toEqual([]);
  }, PROOF_TIMEOUT_MS);
});

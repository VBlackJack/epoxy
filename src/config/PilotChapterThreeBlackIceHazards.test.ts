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

/** Ceiling of each exhaustive pass: the whole graph holds about 63,000 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const ICE_LEVEL = 'epoxy_p_44';

/** The lane is row 6. The lake is two cells: the water X, then the fire F. */
const LANE_ROW = 6;
const WATER_X = 15;
const FIRE_X = 16;

function levelById(id: string): CompiledLevel {
  const level = ConfigRegistry.getPilotLevels().find((l) => l.id === id);
  if (!level) throw new Error(`no pilot level ${id}`);
  return level;
}

const DEATH_WATER = 'hud.messages.death_water';
const DEATH_FIRE = 'hud.messages.death_fire';
/** The scan reaches the same states as the exhaustive graph of the main proof. */
const EXPECTED_STATES = 62938;

describe('pilot level 44 Black Ice hazard scan', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('has no block bounce and no unsettled state, and the only deaths are the lake steps the player sees coming', () => {
    const scan = scanHazards(levelById(ICE_LEVEL), { allowDrops: true, maxStates: STATE_CAP });
    expect(scan.truncated).toBe(false);
    expect(scan.unsettled).toBe(0);
    expect(scan.states).toBe(EXPECTED_STATES);
    expect(scan.blockBounces).toBe(0);
    expect(hasNoCrushHazard(scan)).toBe(true);
    // Stepping into the water, stepping into the fire, and sliding into either: one visible step or slide each, never a block that moves by itself.
    expect(scan.deaths.map((d) => `${d.reason}@${d.x},${d.y}`).sort()).toEqual(
      [
        `${DEATH_FIRE}@${FIRE_X},${LANE_ROW}`,
        `${DEATH_WATER}@${WATER_X},${LANE_ROW}`,
        `${DEATH_WATER}@${FIRE_X},${LANE_ROW}`
      ].sort()
    );
  }, PROOF_TIMEOUT_MS);
});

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
import { scanSealedStates } from '../test/pilotSealedScan';

const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_58';
const EXPECTED_STATES = 4125;
/** The only settled death: the player walking into the water before a block has filled it. */
const WATER_DEATH_REASON = 'hud.messages.death_water';
const WATER_DEATH_CELL = '7,5';
const DOOR_CELL = '9,5';

type Cell = readonly [number, number];

function levelById(id: string): CompiledLevel {
  const level = ConfigRegistry.getPilotLevels().find((l) => l.id === id);
  if (!level) throw new Error(`no pilot level ${id}`);
  return level;
}

function withTerrain(level: CompiledLevel, changes: ReadonlyArray<readonly [Cell, string]>): CompiledLevel {
  const terrain = level.terrain.map((row) => [...row]);
  for (const [[x, y], id] of changes) terrain[y][x] = id;
  return { ...level, terrain };
}

describe('pilot level 58 Dead Weight hazard scan', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('has no bounce, no crush and no unsettled ride in any settled state, and its only death is the water walked into before a block has filled it', () => {
    const scan = scanHazards(levelById(LEVEL_ID), { allowDrops: true, maxStates: STATE_CAP });
    expect(scan.truncated).toBe(false);
    expect(scan.unsettled).toBe(0);
    expect(scan.states).toBe(EXPECTED_STATES);
    expect(scan.blockBounces).toBe(0);
    expect(hasNoCrushHazard(scan)).toBe(true);
    expect(scan.deaths.map((d) => `${d.reason}@${d.x},${d.y}`)).toEqual([`${WATER_DEATH_REASON}@${WATER_DEATH_CELL}`]);
  }, PROOF_TIMEOUT_MS);

  it('seals no block in a shut door, a toggle wall or a trap: the plate sits at the top of a one-way lane, so a block that holds it never leaves it and the door never shuts on anything', () => {
    const scan = scanSealedStates(levelById(LEVEL_ID), { stateCap: STATE_CAP });
    expect(scan.states).toBe(EXPECTED_STATES);
    expect(scan.sealed).toEqual([]);
    expect(scan.sealedDead).toEqual([]);
  }, PROOF_TIMEOUT_MS);

  it('would see a block shut in the door if the plate were one cell lower and the water were floor: the scan is not blind to the door (control)', () => {
    // A block can be pushed up off a plate that has a cell above it, and the water no longer eats the block that would stand in the doorway.
    const level = withTerrain(levelById(LEVEL_ID), [
      [[1, 1], 'floor'],
      [[1, 2], 'pressure_plate_red'],
      [[7, 5], 'floor']
    ]);
    const scan = scanSealedStates(level, { stateCap: STATE_CAP });
    expect(scan.sealed.length).toBeGreaterThan(0);
    expect(scan.sealed.every((s) => s.situations.every((x) => x.kind === 'block_in_hold_door' && `${x.x},${x.y}` === DOOR_CELL))).toBe(true);
    expect(scan.sealedDead.length).toBe(scan.sealed.length);
  }, PROOF_TIMEOUT_MS);

  it('has a plate that cannot be left by a block: nothing lies beyond it, so a block on it is a block held for good (the lane ends in a wall)', () => {
    const level = levelById(LEVEL_ID);
    expect(level.terrain[0][1]).toBe('wall');
    expect(level.terrain[1][1]).toBe('pressure_plate_red');
  });
});

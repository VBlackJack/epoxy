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

import { GameEngine } from '../core/GameEngine';
import { CompiledLevel } from '../core/types';
import { decodeActions, PieceSolver } from '../generator/PieceSolver';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { ConfigRegistry } from './ConfigRegistry';
import { hasNoCrushHazard, scanHazards } from '../test/pilotHazardScan';
import { scanSealedStates } from '../test/pilotSealedScan';
import { exploreStateGraph } from '../test/pilotStateGraph';

const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_57';
const EXPECTED_STATES = 1977;
const EXPECTED_DEAD = 410;
/** The only settled death: the player walking into the water before the block has filled it. */
const WATER_DEATH_REASON = 'hud.messages.death_water';
const WATER_DEATH_CELL = '10,5';
/** States with the block sealed in the shut gate: every one of them is one step off the button and back on from a free block. */
const EXPECTED_SEALED = 80;
const GATE_CELL = '8,5';
/** Stored actions: after 30 the player has pushed the block off the button into the gate and the gate has shut on it. */
const BLOCK_SEALED_IN_GATE = 30;
/** Moves the stored solution still needs from there: off the button, back on, and the rest of the way. */
const REMAINING_AFTER_SEAL = 9;

function levelById(id: string): CompiledLevel {
  const level = ConfigRegistry.getPilotLevels().find((l) => l.id === id);
  if (!level) throw new Error(`no pilot level ${id}`);
  return level;
}

function engineFor(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

describe('pilot level 57 Proxy hazard scan', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('has no bounce, no crush and no unsettled ride in any settled state, and its only death is the water walked into before the block has filled it', () => {
    const scan = scanHazards(levelById(LEVEL_ID), { allowDrops: true, maxStates: STATE_CAP });
    expect(scan.truncated).toBe(false);
    expect(scan.unsettled).toBe(0);
    expect(scan.states).toBe(EXPECTED_STATES);
    expect(scan.blockBounces).toBe(0);
    expect(hasNoCrushHazard(scan)).toBe(true);
    expect(scan.deaths.map((d) => `${d.reason}@${d.x},${d.y}`)).toEqual([`${WATER_DEATH_REASON}@${WATER_DEATH_CELL}`]);
  }, PROOF_TIMEOUT_MS);

  it('seals a block only in the shut gate, and every sealed state is still winnable: one step off the button and back on opens the gate again, so the dead states are plain wrong branches lost in the open', () => {
    const level = levelById(LEVEL_ID);
    const scan = scanSealedStates(level, { stateCap: STATE_CAP });
    expect(scan.states).toBe(EXPECTED_STATES);
    expect(scan.sealed).toHaveLength(EXPECTED_SEALED);
    expect(scan.sealed.every((s) => s.situations.every((x) => x.kind === 'block_in_toggle_wall' && `${x.x},${x.y}` === GATE_CELL))).toBe(true);
    expect(scan.sealed.every((s) => s.canWin)).toBe(true);
    expect(scan.sealedDead).toEqual([]);
    const dead = exploreStateGraph(engineFor(level), { stateCap: STATE_CAP, allowDrops: true });
    expect(dead.dead).toBe(EXPECTED_DEAD);
  }, PROOF_TIMEOUT_MS);

  it('frees the sealed block with the stored moves: from the shut gate the stored solution still wins in the nine moves it has left', () => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    const solution = decodeActions(level.solution ?? '');
    solution.slice(0, BLOCK_SEALED_IN_GATE).forEach((action) => PieceSolver.play(engine, action));
    expect(engine.getEntities().filter((e) => e.kind === 'block').map((e) => `${e.x},${e.y}`)).toEqual([GATE_CELL]);
    expect(engine.getTerrain()[5][8]).toBe('toggle_wall_closed');
    expect(solution.length - BLOCK_SEALED_IN_GATE).toBe(REMAINING_AFTER_SEAL);
    solution.slice(BLOCK_SEALED_IN_GATE).forEach((action, i) => expect(PieceSolver.play(engine, action), `move ${i + 1} after the seal`).toBe(true));
    expect(engine.isLevelCompleted()).toBe(true);
  }, PROOF_TIMEOUT_MS);
});

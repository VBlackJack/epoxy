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
import { loadTestConfigs } from '../test/loadTestConfigs';
import { ConfigRegistry } from './ConfigRegistry';
import { exploreStateGraph } from '../test/pilotStateGraph';
import { hasNoCrushHazard, scanHazards } from '../test/pilotHazardScan';
import { scanSealedStates } from '../test/pilotSealedScan';

const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_60';
const EXPECTED_STATES = 2767;
/** States where the plug sits in the closed trap (the only sealed situation of the level), and those of them from which no win remains. */
const EXPECTED_SEALED = 1725;
const EXPECTED_SEALED_DEAD = 1312;
const TRAP_CELL = '3,5';
/** The spur row, and the cells of it from which the key block can still be pushed east onto the button (the button, at x 8, included). */
const SPUR_ROW = 2;
const PUSHABLE_FIRST = 2;
const BUTTON_X = 8;
const EXPECTED_LOST = 1360;

/** The key block is the first block of the entity list (the plug is the second, and leaves the list when it sinks). */
function keyCanReachButton(engine: GameEngine): boolean {
  const block = engine.getEntities().find((e) => e.kind === 'block');
  if (!block) throw new Error('no block left');
  return block.y === SPUR_ROW && block.x >= PUSHABLE_FIRST && block.x <= BUTTON_X;
}

function levelById(id: string): CompiledLevel {
  const level = ConfigRegistry.getPilotLevels().find((l) => l.id === id);
  if (!level) throw new Error(`no pilot level ${id}`);
  return level;
}

describe('pilot level 60 Snare hazard scan', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('has no bounce, no crush, no unsettled move and no death at all in any settled state: nothing in the level kills, and nothing rides', () => {
    const scan = scanHazards(levelById(LEVEL_ID), { allowDrops: true, maxStates: STATE_CAP });
    expect(scan.truncated).toBe(false);
    expect(scan.unsettled).toBe(0);
    expect(scan.states).toBe(EXPECTED_STATES);
    expect(scan.blockBounces).toBe(0);
    expect(hasNoCrushHazard(scan)).toBe(true);
    expect(scan.deaths).toEqual([]);
  }, PROOF_TIMEOUT_MS);

  it('never leaves the player in a closed trap: no state has the player held, so no state is an unannounced soft-lock of the player', () => {
    const scan = scanSealedStates(levelById(LEVEL_ID), { stateCap: STATE_CAP });
    expect(scan.states).toBe(EXPECTED_STATES);
    expect(scan.sealed.flatMap((s) => s.situations).filter((s) => s.kind === 'player_in_trap')).toEqual([]);
  }, PROOF_TIMEOUT_MS);

  it('seals one thing only, the plug in the closed trap, and every state that can no longer win is one where the key block has been lost in plain view', () => {
    const scan = scanSealedStates(levelById(LEVEL_ID), { stateCap: STATE_CAP });
    expect(scan.sealed).toHaveLength(EXPECTED_SEALED);
    expect(scan.sealed.every((s) => s.situations.every((x) => x.kind === 'block_in_trap' && `${x.x},${x.y}` === TRAP_CELL))).toBe(true);
    expect(scan.sealedDead).toHaveLength(EXPECTED_SEALED_DEAD);
    expect(scan.sealed.length - scan.sealedDead.length).toBeGreaterThan(0);
    // The rule, over every state of the graph and exactly: a state cannot win when, and only when, the key block is off the spur row
    // from x 2 to the button at x 8 (so it can no longer be pushed onto the button). The plug in the water does not change that.
    let states = 0;
    let lost = 0;
    let mismatches = 0;
    exploreStateGraph(
      (() => {
        const engine = new GameEngine();
        engine.loadLevel(levelById(LEVEL_ID));
        return engine;
      })(),
      {
        stateCap: STATE_CAP,
        allowDrops: true,
        onResolved: (engine, canWin) => {
          states++;
          if (!canWin) lost++;
          if (canWin !== keyCanReachButton(engine)) mismatches++;
        }
      }
    );
    expect(states).toBe(EXPECTED_STATES);
    expect(lost).toBe(EXPECTED_LOST);
    expect(mismatches).toBe(0);
  }, PROOF_TIMEOUT_MS);

  it('would see a player held in the trap if nothing stood in it: with the plug removed from the trap the player can step in while it is closed and never leaves (control)', () => {
    const level = levelById(LEVEL_ID);
    const empty = { ...level, entities: level.entities.filter((e) => `${e.x},${e.y}` !== TRAP_CELL) };
    const scan = scanSealedStates(empty, { stateCap: STATE_CAP });
    const held = scan.sealed.filter((s) => s.situations.some((x) => x.kind === 'player_in_trap'));
    expect(held.length).toBeGreaterThan(0);
    expect(held.every((s) => !s.canWin)).toBe(true);
  }, PROOF_TIMEOUT_MS);
});

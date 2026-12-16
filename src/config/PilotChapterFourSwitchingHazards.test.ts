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
import { CompiledLevel, Direction, UndoSnapshot } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { ConfigRegistry } from './ConfigRegistry';
import { hasNoCrushHazard, scanHazards } from '../test/pilotHazardScan';
import { exploreStateGraph } from '../test/pilotStateGraph';

const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_51';
const BLOCK_TYPE = 'dirt_block';

const EXPECTED_STATES = 5821;
/** The only death: the player who walks into the departure pad from the west before the pit is bridged comes out on the water. */
const WATER_DEATH_CELLS = ['12,5'];
const DEATH_WATER_REASON = 'hud.messages.death_water';
const DEATH_BLOCK_REASON = 'hud.messages.death_block';

/** Ticks the real-time pass lets pass between two inputs (half the player's move cooldown), and how many inputs it follows after a push. */
const REAL_TIME_TICKS_PER_STEP = 2;
const REAL_TIME_STEPS = 6;
const REAL_TIME_NODE_CAP = 4000;
/** Pushes that send a block through the departure pad (it changes cell by more than one, or sinks), over every settled state. */
const EXPECTED_REAL_TIME_STARTS = 16;
const DIRECTIONS: readonly Direction[] = ['N', 'E', 'S', 'W'];

function levelById(id: string): CompiledLevel {
  const level = ConfigRegistry.getPilotLevels().find((l) => l.id === id);
  if (!level) throw new Error(`no pilot level ${id}`);
  return level;
}

describe('pilot level 51 Switching hazard scan', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('has no block bounce, no crush and no unsettled ride: the only way to die is to walk into the departure pad from the west while the pit is still water', () => {
    const scan = scanHazards(levelById(LEVEL_ID), { allowDrops: true, maxStates: STATE_CAP });
    expect(scan.truncated).toBe(false);
    expect(scan.unsettled).toBe(0);
    expect(scan.states).toBe(EXPECTED_STATES);
    expect(scan.blockBounces).toBe(0);
    expect(hasNoCrushHazard(scan)).toBe(true);
    expect(scan.deaths.map((d) => d.reason)).toEqual(Array(WATER_DEATH_CELLS.length).fill(DEATH_WATER_REASON));
    expect(scan.deaths.map((d) => `${d.x},${d.y}`).sort()).toEqual(WATER_DEATH_CELLS);
  }, PROOF_TIMEOUT_MS);

  it('has no crush while a block comes out of a pad, whatever the player does and however fast: every push through a pad is followed by every sequence of inputs, one every two ticks, and the only death is the settled one (the player who walks into the departure pad from the west comes out on the water at 12,5)', () => {
    // The settled scan waits for every move to finish before the next one, so it cannot see the player act while a pushed block
    // is still arriving. Here every settled state is taken, every move that sends a block through a pad is played, and from there
    // the player may press any direction or nothing every two ticks for a few steps: no state may crush him, and the only death is the water one.
    const level = levelById(LEVEL_ID);
    const settled: UndoSnapshot[] = [];
    const engine = new GameEngine();
    engine.loadLevel(level);
    exploreStateGraph(engine, { stateCap: STATE_CAP, allowDrops: true, onState: (e) => settled.push(e.captureState()) });
    expect(settled).toHaveLength(EXPECTED_STATES);
    let starts = 0;
    let crushes = 0;
    let nodes = 0;
    const deaths = new Map<string, number>();
    const world = new GameEngine();
    world.loadLevel(level);
    // A restored snapshot always comes back with a living player, so a death is read right after the ticks that cause it.
    const recordDeath = (): boolean => {
      if (world.getPlayer().alive) return false;
      const reason = world.getPlayer().deathReasonKey;
      if (reason === DEATH_BLOCK_REASON) crushes++;
      const death = `${reason}@${world.getPlayer().x},${world.getPlayer().y}`;
      deaths.set(death, (deaths.get(death) ?? 0) + 1);
      return true;
    };
    const advance = (from: UndoSnapshot, input: Direction | null): UndoSnapshot | null => {
      world.restoreState(from);
      if (input !== null) world.attemptPlayerMove(input);
      for (let i = 0; i < REAL_TIME_TICKS_PER_STEP && world.getPlayer().alive; i++) world.tick();
      return recordDeath() ? null : world.captureState();
    };
    const blocksNow = (): string[] =>
      world
        .getEntities()
        .filter((b) => b.type === BLOCK_TYPE)
        .map((b) => `${b.x},${b.y}`);
    for (const state of settled) {
      for (const dir of DIRECTIONS) {
        world.restoreState(state);
        const before = world
          .getEntities()
          .filter((b) => b.type === BLOCK_TYPE)
          .map((b) => [b.x, b.y]);
        world.attemptPlayerMove(dir);
        world.tick();
        if (recordDeath()) continue;
        const after = blocksNow();
        // A push through a pad: the block left its cell for another that is not next to it, or it sank.
        const jumped =
          before.length > 0 &&
          (after.length < before.length || after.some((cell) => before.every(([bx, by]) => Math.abs(Number(cell.split(',')[0]) - bx) + Math.abs(Number(cell.split(',')[1]) - by) > 1)));
        if (!jumped) continue;
        starts++;
        let layer: UndoSnapshot[] = [world.captureState()];
        const seen = new Set<string>();
        for (let step = 0; step < REAL_TIME_STEPS && layer.length > 0; step++) {
          const next: UndoSnapshot[] = [];
          for (const current of layer) {
            world.restoreState(current);
            const id = JSON.stringify([Object.entries(current.player), current.entities.map((b) => [b.x, b.y, b.cooldownTicks, b.isSliding])]);
            if (seen.has(id)) continue;
            seen.add(id);
            nodes++;
            for (const input of [null, ...DIRECTIONS]) {
              const advanced = advance(current, input);
              if (advanced !== null) next.push(advanced);
            }
          }
          layer = next;
          expect(seen.size, 'the real-time search of one push stays under its cap').toBeLessThanOrEqual(REAL_TIME_NODE_CAP);
        }
      }
    }
    expect(starts).toBe(EXPECTED_REAL_TIME_STARTS);
    expect(nodes).toBeGreaterThan(0);
    expect(crushes).toBe(0);
    expect([...deaths.keys()].filter((d) => d.startsWith(DEATH_BLOCK_REASON))).toEqual([]);
    expect([...deaths.keys()].sort()).toEqual([`${DEATH_WATER_REASON}@12,5`]);
  }, PROOF_TIMEOUT_MS);
});

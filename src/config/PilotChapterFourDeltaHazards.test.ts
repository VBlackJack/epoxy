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

const LEVEL_ID = 'epoxy_p_53';

const EXPECTED_STATES = 42996;
/** The only settled deaths: coming out of a pad onto water, south of pad A (the basin) or south of pad B before the bridge. */
const WATER_DEATH_CELLS = ['4,14', '8,4'];
const DEATH_WATER_REASON = 'hud.messages.death_water';
const DEATH_BLOCK_REASON = 'hud.messages.death_block';

/** Ticks the real-time pass lets pass between two inputs (half the player's move cooldown), and the most inputs it follows. */
const REAL_TIME_TICKS_PER_STEP = 2;
const REAL_TIME_NODE_CAP = 4000;
/** Pushes that send a block riding the ring, over every settled state. */
const EXPECTED_REAL_TIME_STARTS = 102;
const DIRECTIONS: readonly Direction[] = ['N', 'E', 'S', 'W'];

function levelById(id: string): CompiledLevel {
  const level = ConfigRegistry.getPilotLevels().find((l) => l.id === id);
  if (!level) throw new Error(`no pilot level ${id}`);
  return level;
}

describe('pilot level 53 Delta hazard scan', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('has no block bounce, no crush and no unsettled ride: the only way to die is to come out of a pad onto water', () => {
    const scan = scanHazards(levelById(LEVEL_ID), { allowDrops: true, maxStates: STATE_CAP });
    expect(scan.truncated).toBe(false);
    expect(scan.unsettled).toBe(0);
    expect(scan.states).toBe(EXPECTED_STATES);
    expect(scan.blockBounces).toBe(0);
    expect(hasNoCrushHazard(scan)).toBe(true);
    expect(scan.deaths.map((d) => d.reason)).toEqual(Array(WATER_DEATH_CELLS.length).fill(DEATH_WATER_REASON));
    expect(scan.deaths.map((d) => `${d.x},${d.y}`).sort()).toEqual(WATER_DEATH_CELLS);
  }, PROOF_TIMEOUT_MS);

  it('has no crush while a block rides the ring, whatever the player does and however fast: the whole real-time window after every feed is searched, and the only deaths in it are the same water deaths as when settled (out of a pad onto the island water before the block bridges it, or onto the basin)', () => {
    // The settled scan waits for every block to land before the next move, so it cannot see the player act while a block is on
    // the ring. Here every settled state is taken, every move that sends a block riding is played, and from there the player may
    // press any direction or nothing every two ticks until nothing moves any more.
    const level = levelById(LEVEL_ID);
    const settled: UndoSnapshot[] = [];
    const engine = new GameEngine();
    engine.loadLevel(level);
    exploreStateGraph(engine, { stateCap: STATE_CAP, allowDrops: true, onState: (e) => settled.push(e.captureState()) });
    expect(settled).toHaveLength(EXPECTED_STATES);
    let starts = 0;
    let nodes = 0;
    const deaths = new Map<string, number>();
    const world = new GameEngine();
    world.loadLevel(level);
    // A restored snapshot always comes back with a living player, so a death is read right after the ticks that cause it.
    const recordDeath = (): boolean => {
      if (world.getPlayer().alive) return false;
      const death = `${world.getPlayer().deathReasonKey}@${world.getPlayer().x},${world.getPlayer().y}`;
      deaths.set(death, (deaths.get(death) ?? 0) + 1);
      return true;
    };
    const advance = (from: UndoSnapshot, input: Direction | null): UndoSnapshot | null => {
      world.restoreState(from);
      if (input !== null) world.attemptPlayerMove(input);
      for (let i = 0; i < REAL_TIME_TICKS_PER_STEP && world.getPlayer().alive; i++) world.tick();
      return recordDeath() ? null : world.captureState();
    };
    for (const state of settled) {
      for (const dir of DIRECTIONS) {
        world.restoreState(state);
        world.attemptPlayerMove(dir);
        world.tick();
        if (recordDeath() || !world.getEntities().some((b) => b.isSliding)) continue;
        starts++;
        const seen = new Set<string>();
        const stack: UndoSnapshot[] = [world.captureState()];
        while (stack.length > 0 && seen.size <= REAL_TIME_NODE_CAP) {
          const current = stack.pop() as UndoSnapshot;
          world.restoreState(current);
          if (!world.getEntities().some((b) => b.isSliding || b.arrivalTicks !== undefined)) continue;
          const id = JSON.stringify([Object.entries(current.player), current.entities.map((b) => [b.x, b.y, b.cooldownTicks, b.isSliding]), current.terrain]);
          if (seen.has(id)) continue;
          seen.add(id);
          nodes++;
          for (const input of [null, ...DIRECTIONS]) {
            const next = advance(current, input);
            if (next !== null) stack.push(next);
          }
        }
        expect(seen.size, 'the real-time search of one feed stays under its cap').toBeLessThanOrEqual(REAL_TIME_NODE_CAP);
      }
    }
    expect(starts).toBe(EXPECTED_REAL_TIME_STARTS);
    expect(nodes).toBeGreaterThan(0);
    expect([...deaths.keys()].filter((d) => d.startsWith(DEATH_BLOCK_REASON))).toEqual([]);
    expect([...deaths.keys()].sort()).toEqual([`${DEATH_WATER_REASON}@4,14`, `${DEATH_WATER_REASON}@8,4`]);
  }, PROOF_TIMEOUT_MS);
});

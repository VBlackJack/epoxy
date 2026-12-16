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
import { scanSealedStates } from '../test/pilotSealedScan';
import { exploreStateGraph } from '../test/pilotStateGraph';

const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_59';
const EXPECTED_STATES = 12388;
const RED_DOOR_CELL = '9,8';
const DEATH_BLOCK_REASON = 'hud.messages.death_block';

/** Ticks the real-time pass lets pass between two inputs (half the player's move cooldown), and the most inputs it follows. */
const REAL_TIME_TICKS_PER_STEP = 2;
const REAL_TIME_NODE_CAP = 4000;
/** Settled states where one more move sends a block riding: the player stands in the push cell with a block on the near red plate (the rider at the start, the weight at the end; his facing and the alcove chip, taken or not, tell them apart), and nothing else. */
const EXPECTED_REAL_TIME_STARTS = 12;
const DIRECTIONS: readonly Direction[] = ['N', 'E', 'S', 'W'];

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

describe('pilot level 59 Hands Full hazard scan', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('has no bounce, no crush, no unsettled ride and no death at all in any settled state: nothing in the level kills', () => {
    const scan = scanHazards(levelById(LEVEL_ID), { allowDrops: true, maxStates: STATE_CAP });
    expect(scan.truncated).toBe(false);
    expect(scan.unsettled).toBe(0);
    expect(scan.states).toBe(EXPECTED_STATES);
    expect(scan.blockBounces).toBe(0);
    expect(hasNoCrushHazard(scan)).toBe(true);
    expect(scan.deaths).toEqual([]);
  }, PROOF_TIMEOUT_MS);

  it('seals no block in a shut door, a toggle wall or a trap: the blue door never closes again once the first block rests on the blue plate, and no block can reach the red door', () => {
    const scan = scanSealedStates(levelById(LEVEL_ID), { stateCap: STATE_CAP });
    expect(scan.states).toBe(EXPECTED_STATES);
    expect(scan.sealed).toEqual([]);
    expect(scan.sealedDead).toEqual([]);
  }, PROOF_TIMEOUT_MS);

  it('would see a block shut in the red door if the red plate beside the start were plain floor: the door then opens for the plate in the corridor alone, a block can be pushed into it, and it closes on the block when the player steps off the plate (control)', () => {
    const level = withTerrain(levelById(LEVEL_ID), [[[3, 1], 'floor']]);
    const scan = scanSealedStates(level, { stateCap: STATE_CAP });
    expect(scan.sealed.length).toBeGreaterThan(0);
    expect(scan.sealed.every((s) => s.situations.every((x) => x.kind === 'block_in_hold_door' && `${x.x},${x.y}` === RED_DOOR_CELL))).toBe(true);
  }, PROOF_TIMEOUT_MS);

  it('has no crush while a block is still riding, whatever the player does and however fast: the whole real-time window after every push is searched, and nothing dies in it', () => {
    // The settled scan waits for every block to land before the next move, so it cannot see the player act while a block is in flight.
    // Here every settled state is taken, every move that sends a block riding is played, and from there the player may press any
    // direction or nothing every two ticks until nothing moves any more.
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
          const id = JSON.stringify([Object.entries(current.player), current.entities.map((b) => [b.x, b.y, b.cooldownTicks, b.isSliding])]);
          if (seen.has(id)) continue;
          seen.add(id);
          nodes++;
          for (const input of [null, ...DIRECTIONS]) {
            const next = advance(current, input);
            if (next !== null) stack.push(next);
          }
        }
        expect(seen.size, 'the real-time search of one push stays under its cap').toBeLessThanOrEqual(REAL_TIME_NODE_CAP);
      }
    }
    expect(starts).toBe(EXPECTED_REAL_TIME_STARTS);
    expect(nodes).toBeGreaterThan(0);
    expect(crushes).toBe(0);
    expect([...deaths.keys()]).toEqual([]);
  }, PROOF_TIMEOUT_MS);
});

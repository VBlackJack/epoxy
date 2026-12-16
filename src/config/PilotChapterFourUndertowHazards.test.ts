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

const LEVEL_ID = 'epoxy_p_55';
const BOOTS_ITEM = 'boots_force';

const EXPECTED_STATES = 40008;
/** The only settled death: riding the lane to the boots quarter before a block has bridged the water at its end. */
const WATER_DEATH = 'hud.messages.death_water@3,1';
const DEATH_BLOCK_REASON = 'hud.messages.death_block';

/** Ticks the real-time passes let pass between two inputs (half the player's move cooldown), and the most inputs they follow from one start. */
const REAL_TIME_TICKS_PER_STEP = 2;
const REAL_TIME_NODE_CAP = 8000;
/** Moves that send a block riding, and moves that start a ride of the player, over every settled state. */
const EXPECTED_BLOCK_STARTS = 331;
const EXPECTED_RIDE_STARTS = 17553;
/**
 * The cells where a ride of the player can stop, whatever keys are pressed during it: the end of every lane, and two lane
 * cells where a block left at rest ahead stops him (a block pushed back up the lane by the player with the boots on).
 */
const RIDE_ENDS = ['1,1', '12,15', '12,8', '14,9', '3,1', '5,1', '6,13', '7,13', '9,10'];
const DIRECTIONS: readonly Direction[] = ['N', 'E', 'S', 'W'];

function levelById(id: string): CompiledLevel {
  const level = ConfigRegistry.getPilotLevels().find((l) => l.id === id);
  if (!level) throw new Error(`no pilot level ${id}`);
  return level;
}

interface RealTimePass {
  starts: number;
  nodes: number;
  /** The most new moments one start needed. */
  maxNodes: number;
  deaths: string[];
  ends: string[];
  /** Cells where the player stands in some settled state of the graph. */
  settledCells: Set<string>;
}

/**
 * Takes every settled state of the graph, plays every move from it, and keeps the moves after which `starts` holds. From
 * there the player may press any direction or nothing every two ticks, as long as anything still moves (his ride, a
 * sliding block or a block on its way out of a pad). Returns the deaths met on the way and the cells where the player
 * stood once everything had stopped. A moment already searched from an earlier start is not searched again: it is told
 * apart by the player, the blocks, the terrain, where the boots lie and how many chips are left (two moments that differ
 * only in where the other chips lie move the same way).
 */
function realTimePass(starts: (world: GameEngine) => boolean): RealTimePass {
  const level = levelById(LEVEL_ID);
  const settled: UndoSnapshot[] = [];
  const engine = new GameEngine();
  engine.loadLevel(level);
  exploreStateGraph(engine, { stateCap: STATE_CAP, allowDrops: true, onState: (e) => settled.push(e.captureState()) });
  expect(settled).toHaveLength(EXPECTED_STATES);
  const settledCells = new Set(settled.map((s) => `${s.player.x},${s.player.y}`));
  const world = new GameEngine();
  world.loadLevel(level);
  const moving = (): boolean => world.getPlayer().isSliding || world.getEntities().some((b) => b.isSliding || b.arrivalTicks !== undefined);
  const deaths = new Set<string>();
  const ends = new Set<string>();
  // A restored snapshot always comes back with a living player, so a death is read right after the ticks that cause it.
  const recordDeath = (): boolean => {
    if (world.getPlayer().alive) return false;
    deaths.add(`${world.getPlayer().deathReasonKey}@${world.getPlayer().x},${world.getPlayer().y}`);
    return true;
  };
  const advance = (from: UndoSnapshot, input: Direction | null): UndoSnapshot | null => {
    world.restoreState(from);
    if (input !== null) world.attemptPlayerMove(input);
    for (let i = 0; i < REAL_TIME_TICKS_PER_STEP && world.getPlayer().alive; i++) world.tick();
    return recordDeath() ? null : world.captureState();
  };
  const bootsCells = (snapshot: UndoSnapshot): string[] => {
    const cells: string[] = [];
    snapshot.items.forEach((row, y) => row.forEach((id, x) => id === BOOTS_ITEM && cells.push(`${x},${y}`)));
    return cells;
  };
  const seen = new Set<string>();
  let startCount = 0;
  let nodes = 0;
  let maxNodes = 0;
  for (const state of settled) {
    for (const dir of DIRECTIONS) {
      world.restoreState(state);
      world.attemptPlayerMove(dir);
      world.tick();
      if (recordDeath() || !starts(world)) continue;
      startCount++;
      const before = seen.size;
      const stack: UndoSnapshot[] = [world.captureState()];
      while (stack.length > 0 && seen.size - before <= REAL_TIME_NODE_CAP) {
        const current = stack.pop() as UndoSnapshot;
        world.restoreState(current);
        if (!moving()) {
          ends.add(`${world.getPlayer().x},${world.getPlayer().y}`);
          continue;
        }
        const id = JSON.stringify([
          Object.entries(current.player),
          current.entities.map((b) => [b.x, b.y, b.cooldownTicks, b.isSliding, b.arrivalTicks]),
          current.terrain,
          bootsCells(current),
          current.chipsRemaining
        ]);
        if (seen.has(id)) continue;
        seen.add(id);
        nodes++;
        for (const input of [null, ...DIRECTIONS]) {
          const next = advance(current, input);
          if (next !== null) stack.push(next);
        }
      }
      expect(seen.size - before, 'the real-time search of one start stays under its cap').toBeLessThanOrEqual(REAL_TIME_NODE_CAP);
      maxNodes = Math.max(maxNodes, seen.size - before);
    }
  }
  return { starts: startCount, nodes, maxNodes, deaths: [...deaths].sort(), ends: [...ends].sort(), settledCells };
}

describe('pilot level 55 Undertow hazard scan', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('has no bounce, no crush and no unsettled ride: the only way to die is to ride the lane to the boots quarter before the water at its end is bridged', () => {
    const scan = scanHazards(levelById(LEVEL_ID), { allowDrops: true, maxStates: STATE_CAP });
    expect(scan.truncated).toBe(false);
    expect(scan.unsettled).toBe(0);
    expect(scan.states).toBe(EXPECTED_STATES);
    expect(scan.blockBounces).toBe(0);
    expect(hasNoCrushHazard(scan)).toBe(true);
    expect(scan.deaths.map((d) => `${d.reason}@${d.x},${d.y}`)).toEqual([WATER_DEATH]);
  }, PROOF_TIMEOUT_MS);

  it('has no crush while a block rides the lane or comes out of a pad, whatever the player does and however fast: the whole real-time window after every push is searched, and it holds no death at all', () => {
    // The settled scan waits for every block to land before the next move, so it cannot see the player act while a block is
    // on the lane (about thirty ticks to the water) or on its way out of pad B.
    const pass = realTimePass((world) => world.getEntities().some((b) => b.isSliding || b.arrivalTicks !== undefined));
    expect(pass.starts).toBe(EXPECTED_BLOCK_STARTS);
    expect(pass.nodes).toBeGreaterThan(0);
    expect(pass.deaths.filter((d) => d.startsWith(DEATH_BLOCK_REASON))).toEqual([]);
    expect(pass.deaths).toEqual([]);
    expect(pass.maxNodes).toBeLessThanOrEqual(REAL_TIME_NODE_CAP);
    expect(pass.ends.length).toBeGreaterThan(0);
    expect(pass.ends.filter((cell) => !pass.settledCells.has(cell))).toEqual([]);
  }, PROOF_TIMEOUT_MS);

  it('has no death on any ride of the player but the unbridged water, whatever he presses during it and however fast, and every ride stops where the settled search lets it stop', () => {
    // The settled scan lets every ride end before the next move, so it cannot see a key pressed while the floor carries the
    // player (a corner lets him step back onto the cell that feeds it).
    const pass = realTimePass((world) => world.getPlayer().isSliding);
    expect(pass.starts).toBe(EXPECTED_RIDE_STARTS);
    expect(pass.nodes).toBeGreaterThan(0);
    expect(pass.deaths).toEqual([WATER_DEATH]);
    expect(pass.maxNodes).toBeLessThanOrEqual(REAL_TIME_NODE_CAP);
    expect(pass.ends).toEqual([...RIDE_ENDS].sort());
    expect(pass.ends.filter((cell) => !pass.settledCells.has(cell))).toEqual([]);
  }, PROOF_TIMEOUT_MS);
});

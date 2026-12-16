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

const LEVEL_ID = 'epoxy_p_56';
const EXPECTED_STATES = 546;
const EXPECTED_DEAD = 246;

/** Ticks the real-time pass lets pass between two inputs (half the player's move cooldown), and the most inputs it follows from one start. */
const REAL_TIME_TICKS_PER_STEP = 2;
const REAL_TIME_NODE_CAP = 8000;
/**
 * Moves that start a ride of the player over every settled state: the step from the button onto the lane (12 states, the
 * walls flipped), and the step west from the hall into the lane head, which the floor sends straight back (35 states, 27 of
 * them with the walls flipped and 8 before the press).
 */
const EXPECTED_RIDE_STARTS = 47;
/** The only cell where a ride can stop, whatever keys are pressed during it: the hall cell at the end of the lane. */
const RIDE_ENDS = ['8,5'];
/** The walls beside the button, of the chip wing and of the socket wing, as flipped by the one press. */
const BUTTON_WALL = [2, 4] as const;
const WING_WALL = [8, 2] as const;
const SOCKET_WALL = [8, 6] as const;
const DIRECTIONS: readonly Direction[] = ['N', 'E', 'S', 'W'];

function levelById(id: string): CompiledLevel {
  const level = ConfigRegistry.getPilotLevels().find((l) => l.id === id);
  if (!level) throw new Error(`no pilot level ${id}`);
  return level;
}

function wallsOf(snapshot: UndoSnapshot): string {
  return [BUTTON_WALL, WING_WALL, SOCKET_WALL].map(([x, y]) => (snapshot.terrain[y][x] === 'toggle_wall_open' ? 'o' : 'c')).join('');
}

interface RealTimePass {
  starts: number;
  nodes: number;
  /** The most new moments one start needed. */
  maxNodes: number;
  deaths: string[];
  ends: string[];
  /** Wall states met at the start of a ride, and how many nodes of a ride had the walls changed since its start (the lane never flips a wall: only the button does). */
  walls: string[];
  wallChanges: number;
  /** Cells where the player stands in some settled state of the graph. */
  settledCells: Set<string>;
}

/**
 * Takes every settled state of the graph, plays every move from it, and keeps the moves after which the player is carried.
 * From there the player may press any direction or nothing every two ticks, as long as he is still being carried. Returns
 * the deaths met on the way and the cells where he stood once the floor had stopped carrying him.
 */
function realTimePass(): RealTimePass {
  const level = levelById(LEVEL_ID);
  const settled: UndoSnapshot[] = [];
  const engine = new GameEngine();
  engine.loadLevel(level);
  exploreStateGraph(engine, { stateCap: STATE_CAP, allowDrops: true, onState: (e) => settled.push(e.captureState()) });
  expect(settled).toHaveLength(EXPECTED_STATES);
  const settledCells = new Set(settled.map((s) => `${s.player.x},${s.player.y}`));
  const world = new GameEngine();
  world.loadLevel(level);
  const deaths = new Set<string>();
  const ends = new Set<string>();
  const walls = new Set<string>();
  let wallChanges = 0;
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
  const seen = new Set<string>();
  let startCount = 0;
  let nodes = 0;
  let maxNodes = 0;
  for (const state of settled) {
    for (const dir of DIRECTIONS) {
      world.restoreState(state);
      world.attemptPlayerMove(dir);
      world.tick();
      if (recordDeath() || !world.getPlayer().isSliding) continue;
      startCount++;
      const before = seen.size;
      const first = world.captureState();
      const startWalls = wallsOf(first);
      walls.add(startWalls);
      const stack: UndoSnapshot[] = [first];
      while (stack.length > 0 && seen.size - before <= REAL_TIME_NODE_CAP) {
        const current = stack.pop() as UndoSnapshot;
        world.restoreState(current);
        if (wallsOf(current) !== startWalls) wallChanges++;
        if (!world.getPlayer().isSliding) {
          ends.add(`${world.getPlayer().x},${world.getPlayer().y}`);
          continue;
        }
        const id = JSON.stringify([Object.entries(current.player), current.terrain, current.chipsRemaining]);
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
  return { starts: startCount, nodes, maxNodes, deaths: [...deaths].sort(), ends: [...ends].sort(), walls: [...walls].sort(), wallChanges, settledCells };
}

describe('pilot level 56 Flip Side hazard scan', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('has no death, no bounce, no crush and no unsettled ride in any settled state', () => {
    const scan = scanHazards(levelById(LEVEL_ID), { allowDrops: true, maxStates: STATE_CAP });
    expect(scan.truncated).toBe(false);
    expect(scan.unsettled).toBe(0);
    expect(scan.states).toBe(EXPECTED_STATES);
    expect(scan.blockBounces).toBe(0);
    expect(hasNoCrushHazard(scan)).toBe(true);
    expect(scan.deaths).toEqual([]);
  }, PROOF_TIMEOUT_MS);

  it('seals nothing: no block can be shut in a closed wall, and no player stands in a trap, so no state is sealed and every dead state is a branch lost in the open', () => {
    const scan = scanSealedStates(levelById(LEVEL_ID), { stateCap: STATE_CAP });
    expect(scan.states).toBe(EXPECTED_STATES);
    expect(scan.sealed).toEqual([]);
    expect(scan.sealedDead).toEqual([]);
    // Every sealed state would be a lost branch or still winnable: there is none, and the dead states are all the plain wrong branches (the button pressed with the wing full).
    for (const state of scan.sealed) expect(state.canWin || state.situations.length > 0).toBe(true);
    const dead = exploreStateGraph(
      (() => {
        const engine = new GameEngine();
        engine.loadLevel(levelById(LEVEL_ID));
        return engine;
      })(),
      { stateCap: STATE_CAP, allowDrops: true }
    );
    expect(dead.dead).toBe(EXPECTED_DEAD);
  }, PROOF_TIMEOUT_MS);

  it('lets the player do nothing during the ride that changes it: whatever he presses and however fast, every ride ends in the hall, no wall changes during a ride and nobody dies', () => {
    // The settled scan lets every ride end before the next move, so it cannot see a key pressed while the lane carries the player.
    const pass = realTimePass();
    expect(pass.starts).toBe(EXPECTED_RIDE_STARTS);
    expect(pass.nodes).toBeGreaterThan(0);
    expect(pass.deaths).toEqual([]);
    expect(pass.maxNodes).toBeLessThanOrEqual(REAL_TIME_NODE_CAP);
    expect(pass.ends).toEqual(RIDE_ENDS);
    expect(pass.ends.filter((cell) => !pass.settledCells.has(cell))).toEqual([]);
    expect(pass.walls).toEqual(['cco', 'ooc']);
    expect(pass.wallChanges).toBe(0);
  }, PROOF_TIMEOUT_MS);
});

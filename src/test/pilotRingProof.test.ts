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

vi.mock('../audio/AudioManager', () => import('./silentAudio'));

import { GameEngine } from '../core/GameEngine';
import { CompiledLevel, EntityPlacement } from '../core/types';
import { loadTestConfigs } from './loadTestConfigs';
import { DEATH_BLOCK_REASON } from './pilotHazardScan';
import { applySearchAction, searchActions, searchStateKey } from './pilotSearch';
import { hashStateKey, isClockwise, ringProof, RingProofOptions } from './pilotRingProof';

const STATE_CAP = 20000;
const UNIT_TIMEOUT_MS = 60000;
const REFERENCE_STATE_CAP = 200000;

/** Centre used by the hand-built rooms when the rotation does not matter. */
const FAR_CENTRE = { x: 50, y: 50 };

const TERRAIN_CODES: Record<string, string> = {
  '#': 'wall',
  '.': 'floor',
  P: 'floor',
  $: 'floor',
  '%': 'floor',
  B: 'floor',
  W: 'water',
  F: 'fire',
  I: 'ice',
  E: 'exit'
};

/** Rows: # wall, . floor, P player, $ dirt block, % ice block, B bug facing south, W water, F fire, I ice, E exit. */
function room(rows: string[]): CompiledLevel {
  let start = { x: 0, y: 0 };
  const entities: EntityPlacement[] = [];
  const terrain = rows.map((row, y) =>
    [...row].map((ch, x) => {
      if (ch === 'P') start = { x, y };
      if (ch === '$') entities.push({ type: 'dirt_block', x, y, dir: 'S' });
      if (ch === '%') entities.push({ type: 'ice_block', x, y, dir: 'S' });
      if (ch === 'B') entities.push({ type: 'bug', x, y, dir: 'S' });
      return TERRAIN_CODES[ch];
    })
  );
  return {
    id: 'ring_proof_room',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { ...start, dir: 'E' },
    terrain,
    items: rows.map((row) => [...row].map(() => null)),
    entities,
    trapLinks: [],
    cloneLinks: []
  };
}

function engineFor(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

function options(island: { x: number; y: number }, extra: Partial<RingProofOptions> = {}): RingProofOptions {
  return { centre: FAR_CENTRE, island, stateCap: STATE_CAP, ...extra };
}

/** Counts the settled states reached through applySearchAction, the reference the proof's own stepper must match. */
function referenceStateCount(level: CompiledLevel): number {
  const engine = engineFor(level);
  const seen = new Set<string>([searchStateKey(engine)]);
  let layer = [engine.captureState()];
  while (layer.length > 0) {
    const next: typeof layer = [];
    for (const snapshot of layer) {
      engine.restoreState(snapshot);
      for (const action of searchActions(engine, false, true)) {
        engine.restoreState(snapshot);
        if (!applySearchAction(engine, action)) continue;
        if (engine.isLevelCompleted()) continue;
        const key = searchStateKey(engine);
        if (seen.has(key)) continue;
        seen.add(key);
        next.push(engine.captureState());
      }
    }
    layer = next;
  }
  return seen.size;
}

describe('pilot ring proof helper', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('classifies a heading as clockwise on the four sides and the four corners', () => {
    const centre = { x: 5, y: 5 };
    const cases: Array<[number, number, string, boolean]> = [
      [5, 3, 'E', true],
      [5, 3, 'W', false],
      [7, 5, 'S', true],
      [7, 5, 'N', false],
      [5, 7, 'W', true],
      [5, 7, 'E', false],
      [3, 5, 'N', true],
      [3, 5, 'S', false],
      [3, 3, 'E', true],
      [7, 3, 'S', true],
      [7, 7, 'W', true],
      [3, 7, 'N', true],
      [3, 3, 'S', false],
      [7, 3, 'W', false],
      [7, 7, 'N', false],
      [3, 7, 'E', false]
    ];
    for (const [x, y, dir, expected] of cases) {
      expect(isClockwise(x, y, dir, centre.x, centre.y), `${x},${y} ${dir}`).toBe(expected);
    }
    // A zero cross product counts as clockwise.
    expect(isClockwise(5, 5, 'N', centre.x, centre.y)).toBe(true);
  });

  it('hashes equal keys equally and different keys differently', () => {
    expect(hashStateKey('abc')).toBe(hashStateKey('abc'));
    expect(hashStateKey('abc')).not.toBe(hashStateKey('abd'));
    expect(hashStateKey('abc')).not.toBe(hashStateKey('abcd'));
    expect(hashStateKey('abc')).toMatch(/^\d+\.\d+$/);
  });

  it(
    'marks every state of a dead end as dead',
    () => {
      // The exit is walled off: the player can only walk the corridor, so no state can win.
      const proof = ringProof(engineFor(room(['######', '#P..##', '####E#', '######'])), options({ x: 1, y: 1 }));
      expect(proof.states).toBeGreaterThanOrEqual(3);
      expect(proof.shortestWin).toBeNull();
      expect(proof.dead).toBe(proof.states);
      expect(proof.winsWithBugAlive).toBe(0);
    },
    UNIT_TIMEOUT_MS
  );

  it(
    'finds the shortest win and no dead state when the exit is open',
    () => {
      const proof = ringProof(engineFor(room(['#####', '#P.E#', '#####'])), options({ x: 1, y: 1 }));
      expect(proof.shortestWin).toBe(2);
      expect(proof.dead).toBe(0);
    },
    UNIT_TIMEOUT_MS
  );

  it(
    'counts a release as winnable when the exit stays reachable and dead when the meltwater cuts it off',
    () => {
      // The ice block is pushed east into the fire; the bug is sealed in a walled cell so it cannot move.
      const open = room(['#######', '#P%F###', '#...E##', '#######', '#B#####', '#######']);
      const closed = room(['#########', '#P%F.E###', '#########', '#B#######', '#########']);
      const island = { x: 3, y: 1 };

      // The bug is at x 1 heading south: a centre on its column gives a zero cross product, counted clockwise.
      const openProof = ringProof(engineFor(open), options(island, { centre: { x: 1, y: 4 } }));
      expect(openProof.releases.length).toBeGreaterThan(0);
      expect(openProof.releases.every((r) => r.winnable)).toBe(true);
      expect(openProof.releases.every((r) => r.clockwise)).toBe(true);

      // A centre east of the bug turns the same heading counterclockwise; the meltwater cuts the exit off.
      const closedProof = ringProof(engineFor(closed), options(island, { centre: { x: 6, y: 3 } }));
      expect(closedProof.releases.length).toBeGreaterThan(0);
      expect(closedProof.releases.every((r) => !r.winnable)).toBe(true);
      expect(closedProof.releases.every((r) => !r.clockwise)).toBe(true);
    },
    UNIT_TIMEOUT_MS
  );

  it(
    'records the bounce and the crush of a block pushed into an ice lane that ends on a wall',
    () => {
      const proof = ringProof(engineFor(room(['#######', '#P$III#', '#######'])), options({ x: 1, y: 1 }));
      expect(proof.bounces.length).toBeGreaterThan(0);
      expect([...proof.playerDeaths.keys()].some((k) => k.startsWith(`${DEATH_BLOCK_REASON}@`))).toBe(true);
    },
    UNIT_TIMEOUT_MS
  );

  it(
    'records no bounce and no unsettled action when the lane ends on water',
    () => {
      const proof = ringProof(engineFor(room(['#######', '#P$IIW#', '#######'])), options({ x: 1, y: 1 }));
      expect(proof.bounces).toEqual([]);
      expect(proof.unsettled).toBe(0);
    },
    UNIT_TIMEOUT_MS
  );

  it(
    'counts a watched terrain change only while its condition cell holds',
    () => {
      const level = room(['#####', '#P$W#', '#####']);
      const watch = (terrain: string): RingProofOptions['watch'] => [
        { x: 3, y: 1, from: 'water', to: 'dirt', label: 'fill', while: { x: 1, y: 1, terrain } }
      ];
      const holding = ringProof(engineFor(level), options({ x: 1, y: 1 }, { watch: watch('floor') }));
      expect(holding.watched.get('fill')?.count).toBeGreaterThan(0);
      const failing = ringProof(engineFor(level), options({ x: 1, y: 1 }, { watch: watch('water') }));
      expect(failing.watched.get('fill')).toBeUndefined();
    },
    UNIT_TIMEOUT_MS
  );

  it(
    'throws when the state cap is exceeded',
    () => {
      expect(() => ringProof(engineFor(room(['#####', '#P..#', '#...#', '#####'])), options({ x: 1, y: 1 }, { stateCap: 2 }))).toThrow(
        /exceeded 2 states/
      );
    },
    UNIT_TIMEOUT_MS
  );

  it(
    'reaches the same graph as applySearchAction',
    () => {
      const rooms = [room(['#####', '#P.$#', '#B.E#', '#####']), room(['#######', '#P$IIW#', '#######'])];
      for (const level of rooms) {
        const proof = ringProof(engineFor(level), options({ x: 1, y: 1 }, { stateCap: REFERENCE_STATE_CAP }));
        expect(proof.states, level.id).toBe(referenceStateCount(level));
      }
    },
    UNIT_TIMEOUT_MS
  );
});

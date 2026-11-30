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
import { LevelValidator } from '../core/LevelValidator';
import { CompiledLevel } from '../core/types';
import { storedSolutionWins } from '../generator/SolutionReplay';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { DEATH_BLOCK_REASON } from '../test/pilotHazardScan';
import { RingProof, ringProof } from '../test/pilotRingProof';
import { ConfigRegistry } from './ConfigRegistry';

/** Ceiling of the one proof pass: the graph holds about 241,000 states. */
const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const BACKFIRE_LEVEL = 'epoxy_p_43';
/** Position of the level in chapter 3 (zero-based): the thirteenth level. */
const CAMPAIGN_INDEX = 12;

/** The fire the plug melts, and the centre of the ring round it. */
const ISLAND = { x: 11, y: 5 };
/** The pool under the pool-lane head, and the exit fire the second dirt block fills. */
const POOL = { x: 7, y: 3 };
const EXIT_FIRE = { x: 9, y: 7 };

const PROVEN_SHORTEST_WIN = 92;
/** Measured with the hashed proof. The earlier start (11,1) gave 241215, cross-checked against the raw-key count from applySearchAction (no hashing); this start was not re-cross-checked. */
const EXPECTED_STATES = 241051;
const EXPECTED_ALIVE_STATES = 27506;
const EXPECTED_DEAD_WITH_BUG = 22380;
const EXPECTED_CLOCKWISE_RELEASES = 426;
const EXPECTED_COUNTER_RELEASES = 132;
const EXPECTED_ICE_INTO_POOL = 66;
const EXPECTED_DIRT_INTO_EXIT_FIRE = 4;
const EXPECTED_DEAD = 222627;
const EXPECTED_BUG_DEATHS: Record<string, number> = { '11,6,E': 771, '12,5,N': 125, '11,4,W': 54 };

const ICE_INTO_POOL = 'ice_into_pool';
const DIRT_INTO_EXIT_FIRE = 'dirt_into_exit_fire_over_pool';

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

function validatorIssues(level: CompiledLevel, withSolution: boolean): string[] {
  return LevelValidator.validate(level, withSolution ? storedSolutionWins : undefined).issues.map((i) => `${i.severity}:${i.i18nKey}`);
}

describe('pilot level 43 Backfire', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('sits at the thirteenth place of chapter 3', () => {
    const chapter = ConfigRegistry.getPilotChapters().find((c) => c.id === 'pilot_chapter_3');
    expect(chapter?.levels[CAMPAIGN_INDEX]).toBe(BACKFIRE_LEVEL);
  });

  it('replays its stored solution to a win and passes the validator', () => {
    const level = levelById(BACKFIRE_LEVEL);
    expect(storedSolutionWins(level)).toBe(true);
    expect(validatorIssues(level, true)).toEqual([]);
    expect(validatorIssues(level, false)).toEqual([]);
  });

  describe('one proof pass over the whole state graph', () => {
    let proof: RingProof;

    beforeAll(() => {
      proof = ringProof(engineFor(levelById(BACKFIRE_LEVEL)), {
        centre: ISLAND,
        island: ISLAND,
        stateCap: STATE_CAP,
        watch: [
          { x: POOL.x, y: POOL.y, from: 'water', to: 'ice', label: ICE_INTO_POOL },
          { x: EXIT_FIRE.x, y: EXIT_FIRE.y, from: 'water', to: 'dirt', label: DIRT_INTO_EXIT_FIRE, while: { ...POOL, terrain: 'water' } }
        ]
      });
    }, PROOF_TIMEOUT_MS);

    it('is won in 92 moves at best, never with the bug alive', () => {
      expect(proof.shortestWin).toBe(PROVEN_SHORTEST_WIN);
      expect(proof.winsWithBugAlive).toBe(0);
      expect(proof.states).toBe(EXPECTED_STATES);
      expect(proof.dead).toBe(EXPECTED_DEAD);
      expect(proof.aliveStates).toBe(EXPECTED_ALIVE_STATES);
      expect(proof.deadWithBug).toBe(EXPECTED_DEAD_WITH_BUG);
    });

    it('kills the bug only counterclockwise, beside the island fire', () => {
      expect(Object.fromEntries([...proof.deaths].map(([cell, d]) => [cell, d.count]))).toEqual(EXPECTED_BUG_DEATHS);
      expect([...proof.deaths.values()].every((d) => !d.clockwise)).toBe(true);
    });

    it('closes the release window: clockwise releases are dead, counterclockwise ones stay winnable', () => {
      const clockwise = proof.releases.filter((r) => r.clockwise);
      const counter = proof.releases.filter((r) => !r.clockwise);
      expect(clockwise.length).toBe(EXPECTED_CLOCKWISE_RELEASES);
      expect(counter.length).toBe(EXPECTED_COUNTER_RELEASES);
      expect(clockwise.every((r) => !r.winnable)).toBe(true);
      expect(counter.every((r) => r.winnable)).toBe(true);
    });

    it('loses every ice block dropped into the pool', () => {
      const iceIntoPool = proof.watched.get(ICE_INTO_POOL);
      expect(iceIntoPool?.count).toBe(EXPECTED_ICE_INTO_POOL);
      expect(iceIntoPool?.winnable).toBe(0);
    });

    it('loses the first dirt block sent into the exit fire while the pool is still water', () => {
      const dirtIntoFire = proof.watched.get(DIRT_INTO_EXIT_FIRE);
      expect(dirtIntoFire?.count).toBe(EXPECTED_DIRT_INTO_EXIT_FIRE);
      expect(dirtIntoFire?.winnable).toBe(0);
    });

    it('has no crush death, no block bounce and no unsettled action', () => {
      expect([...proof.playerDeaths.keys()].filter((k) => k.startsWith(`${DEATH_BLOCK_REASON}@`))).toEqual([]);
      expect(proof.bounces).toEqual([]);
      expect(proof.unsettled).toBe(0);
    });
  });
});

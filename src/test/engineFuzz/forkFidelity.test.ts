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

/**
 * Fork fidelity: an engine that loads the same level and restores a captured state of another engine must go on exactly like it. Both
 * receive the same seeded inputs after the fork point and are compared tick by tick on the full digest (captured state plus the
 * search keys beyond the grid), not on the public getters.
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../silentAudio'));

import { ORDERED_DIRECTIONS } from '../../config/constants';
import { GameEngine } from '../../core/GameEngine';
import type { Direction } from '../../core/types';
import { loadTestConfigs } from '../loadTestConfigs';
import { ciCorpus } from './corpora';
import type { FuzzCapabilities, FuzzOp } from './fuzzAdapter';
import { generateOps } from './fuzzInputs';
import { digestOfEngine } from './gameEngineAdapter';

/** Small plain-rules levels: no CC2 engine, so no pending decision can sit between two ticks. */
const LEVEL_IDS: readonly string[] = ['epoxy_c_1', 'epoxy_c_8', 'epoxy_t_r_ice'];
const WALK_SEED = 'fork-1';
const WALK_STEPS = 400;
const LEVEL_LOAD_SEED = 1;
/** Inputs both engines receive after a fork. */
const INPUTS_AFTER_FORK = 50;
/** Number of fork points per level, spread over the walk. */
const FORK_POINTS = 4;
const CAPABILITIES: FuzzCapabilities = { directions: ORDERED_DIRECTIONS, hold: true, drop: true, swap: true, cycle: true, undo: true };

function apply(engine: GameEngine, op: FuzzOp): void {
  switch (op.kind) {
    case 'move':
      engine.attemptPlayerMove(op.dir as Direction);
      break;
    case 'hold':
      engine.attemptPlayerMoveHeld(op.dirs as readonly Direction[]);
      break;
    case 'tick':
      engine.tick();
      engine.flushPendingStepEnd();
      break;
    case 'drop': {
      const held = engine.getHeldItems();
      if (held.length > 0) engine.dropItem(held[0]);
      break;
    }
    case 'swap':
      engine.swapPlayer();
      break;
    case 'cycle':
      engine.cycleInventory();
      break;
    case 'undo':
      engine.undo();
      break;
  }
}

loadTestConfigs();
const corpus = ciCorpus();

describe('fork fidelity: loadLevel + restoreState(captureState)', () => {
  for (const id of LEVEL_IDS) {
    it(`forks of ${id} stay in step with the original`, async () => {
      const entry = corpus.find((candidate) => candidate.id === id);
      expect(entry, `${id} is in the CI sample`).toBeDefined();
      const level = await entry!.load();
      const ops = generateOps(WALK_SEED, id, CAPABILITIES, WALK_STEPS + INPUTS_AFTER_FORK);
      const a = new GameEngine();
      a.loadLevel(level, LEVEL_LOAD_SEED);
      const stride = Math.floor(WALK_STEPS / FORK_POINTS);
      let forks = 0;
      let nextFork = stride;
      for (let i = 0; i < ops.length; i++) {
        if (i >= nextFork && i < WALK_STEPS && ops[i - 1].kind === 'tick') {
          forks++;
          nextFork = i + stride;
          const b = new GameEngine();
          b.loadLevel(level, LEVEL_LOAD_SEED);
          b.restoreState(a.captureState());
          expect(digestOfEngine(b), `fork at input ${i}: digest right after restore`).toBe(digestOfEngine(a));
          const end = Math.min(i + INPUTS_AFTER_FORK, ops.length);
          for (let j = i; j < end; j++) {
            // A fork starts with an empty undo stack by design (restoreState carries no history), so an undo would differ legitimately.
            if (ops[j].kind === 'undo') continue;
            apply(a, ops[j]);
            apply(b, ops[j]);
            expect(digestOfEngine(b), `fork at input ${i}, input ${j} (${ops[j].kind})`).toBe(digestOfEngine(a));
          }
          // The original has consumed these inputs already: the walk goes on after them.
          i = end - 1;
          continue;
        }
        apply(a, ops[i]);
      }
      expect(forks).toBeGreaterThanOrEqual(FORK_POINTS - 1);
    });
  }
});

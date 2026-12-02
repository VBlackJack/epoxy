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
 * CI tier of the Cc3dEngine fuzz: the synthetic CC3D maps, one `it` per map. Each map is walked with seeded inputs (taps, held keys,
 * waits, undo bursts) and checked at every input for throws, state rules, the undo oracle (modelled on how Cc3dEngine takes and keeps
 * its snapshots), the redo differential, the sounds of a replayed tick and determinism (see fuzzRunner.ts). The deep tier is
 * tools/engineFuzz.report.ts (`npm run report:fuzz`).
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../silentAudio'));

import { ConfigRegistry } from '../../config/ConfigRegistry';
import { ORDERED_DIRECTIONS } from '../../config/constants';
import { loadTestConfigs } from '../loadTestConfigs';
import { Cc3dFuzzAdapter } from './cc3dEngineAdapter';
import { buildCc3dFuzzMap, cc3dFuzzCorpus } from './cc3dFuzzMaps';
import type { FuzzOp } from './fuzzAdapter';
import { generateOps, levelSeed } from './fuzzInputs';
import { executeOps, fuzzLevel } from './fuzzRunner';

/** Seed of the CI walk; the walk of a map is drawn from it and the map id. */
const CI_SEED = 'cc3d-ci-1';
/** Inputs of the walk of one map in the CI tier. */
const CI_STEPS = 500;
/** Seed and size of the walk that runs with a lowered undo cap. */
const CAP_SEED = 'cc3d-cap-1';
const CAP_STEPS = 300;
/** The lowered undo cap: small enough that a walk fills the stack and shifts the oldest out. */
const LOW_UNDO_CAP = 3;
/** Time one map may take in the CI tier. */
const MAP_TIMEOUT_MS = 60_000;
/** The map a short scripted walk reaches the exit of. */
const EXIT_MAP_ID = 'cc3d_fuzz_exit';
/** Ticks a step of the player lasts at normal pace, with a margin. */
const STEP_WAIT_TICKS = 6;
/** The scripted route from the start of the exit map to its exit. */
const EXIT_ROUTE: readonly string[] = ['E', 'E', 'E', 'E', 'S', 'S', 'W'];
/** The move the throwing adapter fails on. */
const THROW_ON_MOVE = 5;

loadTestConfigs();
const corpus = cc3dFuzzCorpus();

describe('engine fuzz: Cc3dEngine, synthetic maps', () => {
  for (const entry of corpus) {
    it(`${entry.group}/${entry.id}`, async () => {
      const level = await entry.load();
      const outcome = fuzzLevel(() => new Cc3dFuzzAdapter(level), entry.id, { seed: CI_SEED, steps: CI_STEPS });
      if (outcome.message !== undefined) throw new Error(outcome.message);
      expect(outcome.stats.ops).toBeGreaterThan(0);
      const before = ConfigRegistry.getGame().timing.maxUndoSnapshots;
      const capped = fuzzLevel(() => new Cc3dFuzzAdapter(level, { undoCap: LOW_UNDO_CAP }), entry.id, { seed: CAP_SEED, steps: CAP_STEPS });
      if (capped.message !== undefined) throw new Error(capped.message);
      expect(ConfigRegistry.getGame().timing.maxUndoSnapshots, 'the undo cap is put back').toBe(before);
    }, MAP_TIMEOUT_MS);
  }
});

describe('engine fuzz: Cc3dEngine, the harness itself', () => {
  it('walks a map to the same inputs and the same hashes twice, with undos and replays', () => {
    const level = buildCc3dFuzzMap('cc3d_fuzz_floors');
    const adapter = (): Cc3dFuzzAdapter => new Cc3dFuzzAdapter(level);
    const ops = generateOps(CI_SEED, level.id, adapter().capabilities, CI_STEPS);
    const first = executeOps(adapter(), ops, levelSeed(CI_SEED, level.id));
    const second = executeOps(adapter(), ops, levelSeed(CI_SEED, level.id));
    expect(first.failure, first.failure?.detail).toBeUndefined();
    expect(second.hashes).toEqual(first.hashes);
    expect(first.stats.undos, 'the walk takes inputs back').toBeGreaterThan(0);
    expect(first.stats.replays, 'the redo differential ran').toBeGreaterThan(0);
  });

  it('catches an undo that does not restore the state, and a throw', () => {
    const level = buildCc3dFuzzMap('cc3d_fuzz_walkers');
    class BrokenUndo extends Cc3dFuzzAdapter {
      public undo(): boolean {
        const ok = super.undo();
        if (ok) this.tick();
        return ok;
      }
    }
    class Throwing extends Cc3dFuzzAdapter {
      private moves = 0;
      public move(dir: string): boolean {
        if (++this.moves === THROW_ON_MOVE) throw new Error('boom');
        return super.move(dir);
      }
    }
    const broken = fuzzLevel(() => new BrokenUndo(level), level.id, { seed: CI_SEED, steps: CI_STEPS });
    expect(broken.failure?.kind).toBe('undo');
    expect(broken.message).toContain('engine=Cc3dEngine');
    const thrown = fuzzLevel(() => new Throwing(level), level.id, { seed: CI_SEED, steps: CI_STEPS });
    expect(thrown.failure?.kind).toBe('throw');
    expect(thrown.failure?.detail).toContain('boom');
  });

  it('keeps a won map final: undo, a tick and a move change nothing', () => {
    const level = buildCc3dFuzzMap(EXIT_MAP_ID);
    const ops: FuzzOp[] = [];
    for (const dir of EXIT_ROUTE) {
      ops.push({ kind: 'move', dir });
      for (let i = 0; i < STEP_WAIT_TICKS; i++) ops.push({ kind: 'tick' });
    }
    const result = executeOps(new Cc3dFuzzAdapter(level), ops, levelSeed(CI_SEED, level.id));
    expect(result.failure, result.failure?.detail).toBeUndefined();
    expect(result.stats.stoppedByWin, 'the scripted route reaches the exit').toBe(true);
  });

  it('offers the four directions the engine plays', () => {
    expect(new Cc3dFuzzAdapter(buildCc3dFuzzMap(EXIT_MAP_ID)).capabilities.directions).toEqual(ORDERED_DIRECTIONS);
  });
});

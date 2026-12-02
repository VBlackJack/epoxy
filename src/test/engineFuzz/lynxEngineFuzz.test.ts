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
 * CI tier of the fuzz of the Lynx family: CclpEngine on a fixed sample of the bundled .DAT packs, the plain LynxEngine on two of them, and
 * Cc2Engine on a sample of the tracked CC2 lanes, one `it` per level. Lynx and CCLP walks check throws, the state rules, the undo oracle
 * (one snapshot per step-starting tick, see lynxEngineAdapter.ts), the redo differential and a restore probe; Cc2Engine refuses undo and keeps its
 * time limit outside the world, so it is walked for throws, state rules and determinism only. The deep tier is tools/engineFuzz.report.ts.
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../silentAudio'));

import { ConfigRegistry } from '../../config/ConfigRegistry';
import { Cc2Engine } from '../../core/cc2/Cc2Engine';
import { loadTestConfigs } from '../loadTestConfigs';
import { KNOWN_WORLD_KEYS, LynxFuzzAdapter } from './lynxEngineAdapter';
import { CC2_LANE_CI_NAMES, DAT_CI_LEVEL_IDS, PLAIN_LYNX_LEVEL_IDS, datCiCorpus, laneCiCorpus } from './lynxCorpus';
import { executeOps, fuzzLevel } from './fuzzRunner';
import { generateOps, levelSeed } from './fuzzInputs';
import type { FuzzOp } from './fuzzAdapter';

/** Seed of the CI walk; the walk of a level is drawn from it and the level id. */
const CI_SEED = 'lynx-ci-1';
/** Inputs of the walk of one level (a step lasts four ticks, so this is a few thousand ticks). */
const CI_STEPS = 350;
/** Inputs of a CC2 lane walk. */
const LANE_STEPS = 400;
/** Seed and size of the walks that run with a lowered undo cap. */
const CAP_SEED = 'lynx-cap-1';
const CAP_STEPS = 350;
/** The lowered undo cap: small enough that a walk fills the stack and drops its oldest snapshots. */
const LOW_UNDO_CAP = 3;
/** Levels walked with the lowered cap. */
const CAP_LEVEL_IDS: readonly string[] = ['cclp1_level_53', 'cclp5_level_77'];
/** Time one level may take in the CI tier. */
const LEVEL_TIMEOUT_MS = 60_000;
/** Size of the walk that must catch a broken undo, and the shrink runs spent on it. */
const BROKEN_UNDO_STEPS = 150;
const BROKEN_UNDO_SHRINK_RUNS = 30;
/** Ticks the lane check plays to try undo on Cc2Engine. */
const UNDO_TRY_TICKS = 40;

loadTestConfigs();
const datCorpus = datCiCorpus();
const laneCorpus = laneCiCorpus();

describe('lynx fuzz: CclpEngine on the bundled DAT packs, CI sample', () => {
  for (const entry of datCorpus) {
    it(`${entry.id}`, async () => {
      const level = await entry.load();
      const outcome = fuzzLevel(() => new LynxFuzzAdapter('cclp', level), entry.id, { seed: CI_SEED, steps: CI_STEPS });
      if (outcome.message !== undefined) throw new Error(outcome.message);
      expect(outcome.stats.ops).toBeGreaterThan(0);
    }, LEVEL_TIMEOUT_MS);
  }
});

describe('lynx fuzz: the plain LynxEngine', () => {
  for (const id of PLAIN_LYNX_LEVEL_IDS) {
    it(`${id}`, async () => {
      const entry = datCorpus.find((candidate) => candidate.id === id);
      expect(entry, `${id} is in the DAT sample`).toBeDefined();
      const level = await (entry as NonNullable<typeof entry>).load();
      const outcome = fuzzLevel(() => new LynxFuzzAdapter('lynx', level), id, { seed: CI_SEED, steps: CI_STEPS });
      if (outcome.message !== undefined) throw new Error(outcome.message);
      expect(outcome.stats.ops).toBeGreaterThan(0);
    }, LEVEL_TIMEOUT_MS);
  }
});

describe('lynx fuzz: lowered undo cap', () => {
  for (const id of CAP_LEVEL_IDS) {
    it(`cap ${LOW_UNDO_CAP} on ${id}`, async () => {
      const entry = datCorpus.find((candidate) => candidate.id === id);
      expect(entry, `${id} is in the DAT sample`).toBeDefined();
      const level = await (entry as NonNullable<typeof entry>).load();
      const before = ConfigRegistry.getGame().timing.maxUndoSnapshots;
      const outcome = fuzzLevel(() => new LynxFuzzAdapter('cclp', level, { undoCap: LOW_UNDO_CAP }), id, { seed: CAP_SEED, steps: CAP_STEPS });
      if (outcome.message !== undefined) throw new Error(outcome.message);
      expect(ConfigRegistry.getGame().timing.maxUndoSnapshots, 'the undo cap is put back').toBe(before);
    }, LEVEL_TIMEOUT_MS);
  }
});

describe('lynx fuzz: Cc2Engine on the tracked CC2 lanes, CI sample', () => {
  for (const entry of laneCorpus) {
    it(`${entry.id}`, async () => {
      const level = await entry.load();
      const outcome = fuzzLevel(() => new LynxFuzzAdapter('cc2', level), entry.id, { seed: CI_SEED, steps: LANE_STEPS });
      if (outcome.message !== undefined) throw new Error(outcome.message);
      expect(outcome.stats.ops).toBeGreaterThan(0);
    }, LEVEL_TIMEOUT_MS);
  }
});

describe('lynx fuzz: the harness itself', () => {
  it('samples exist and keep the sizes the CI time budget assumes', () => {
    expect(datCorpus).toHaveLength(DAT_CI_LEVEL_IDS.length);
    expect(laneCorpus).toHaveLength(CC2_LANE_CI_NAMES.length);
  });

  it('knows every field of the world: a new field must be hashed or excluded on purpose', async () => {
    const level = await datCorpus[0].load();
    const adapter = new LynxFuzzAdapter('cclp', level);
    adapter.load(levelSeed(CI_SEED, level.id));
    const world = adapter.captureWorld();
    expect(Object.keys(world).sort()).toEqual([...KNOWN_WORLD_KEYS].sort());
  });

  it('walks a level to the same inputs and the same hashes twice, and undoes and replays', async () => {
    const level = await datCorpus[2].load();
    const adapter = (): LynxFuzzAdapter => new LynxFuzzAdapter('cclp', level);
    const ops = generateOps(CI_SEED, level.id, adapter().capabilities, CI_STEPS);
    const first = executeOps(adapter(), ops, levelSeed(CI_SEED, level.id));
    const second = executeOps(adapter(), ops, levelSeed(CI_SEED, level.id));
    expect(first.failure, first.failure?.detail).toBeUndefined();
    expect(second.hashes).toEqual(first.hashes);
    expect(first.stats.undos, 'the walk takes steps back').toBeGreaterThan(0);
    expect(first.stats.replays, 'the redo differential ran').toBeGreaterThan(0);
    expect(first.stats.probes, 'the restore probe ran').toBeGreaterThan(0);
  });

  it('catches an undo that does not restore the state', async () => {
    const level = await datCorpus[0].load();
    class BrokenUndo extends LynxFuzzAdapter {
      public undo(): boolean {
        const ok = super.undo();
        if (ok) this.tick();
        return ok;
      }
    }
    const outcome = fuzzLevel(() => new BrokenUndo('cclp', level), level.id, { seed: CI_SEED, steps: BROKEN_UNDO_STEPS, maxShrinkRuns: BROKEN_UNDO_SHRINK_RUNS });
    expect(outcome.failure?.kind).toBe('undo');
    expect(outcome.message).toContain('engine=CclpEngine');
    expect(outcome.message).toContain(`level=${level.id}`);
  }, LEVEL_TIMEOUT_MS);

  it('refuses undo on Cc2Engine, which the CC2 walks rely on', async () => {
    const level = await laneCorpus[0].load();
    const engine = new Cc2Engine({ effect: () => undefined, step: () => undefined });
    engine.loadLevel(level, levelSeed(CI_SEED, level.id));
    const ops: FuzzOp[] = [{ kind: 'move', dir: 'N' }, ...Array.from({ length: UNDO_TRY_TICKS }, (): FuzzOp => ({ kind: 'tick' }))];
    for (const op of ops) {
      if (op.kind === 'move') engine.attemptPlayerMove(op.dir as 'N');
      else engine.tick();
    }
    expect(engine.canUndo()).toBe(false);
    expect(engine.undo()).toBe(false);
    expect(new LynxFuzzAdapter('cc2', level).capabilities.undo).toBe(false);
  });
});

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
 * CI tier of the import fuzz: mutated bytes of the bundled .DAT packs, of tracked CC2 lanes and of a pack JSON file, and structure
 * mutations of that JSON, pushed through the real import paths (see importFuzzCore.ts). Every mutant must be refused cleanly or load
 * and survive a short play. The deep tier is tools/engineFuzz.report.ts.
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../silentAudio'));

import { loadTestConfigs } from '../loadTestConfigs';
import { CI_LANE_NAMES } from './corpora';
import { c2mFamily, datFamily, formatFailures, importStats, packJsonBytesFamily, packJsonStructFamily, runFamily } from './importFuzzCore';

/** Fixed seeds of the CI tier. */
const CI_SEEDS: readonly string[] = ['import-ci-1'];
/** Mutants per file in the CI tier. */
const DAT_MUTANTS_PER_FILE = 12;
const C2M_MUTANTS_PER_FILE = 4;
const JSON_BYTE_MUTANTS = 120;
const JSON_STRUCT_MUTANTS = 120;
/** Mutants per file of the self-contained sample that proves the mutants reach both outcomes. */
const SAMPLE_DAT_MUTANTS_PER_FILE = 3;
const SAMPLE_JSON_STRUCT_MUTANTS = 30;
/** Time one family may take in the CI tier. The mutant counts are fixed, so the coverage does not depend on the clock. */
const FAMILY_TIMEOUT_MS = 90_000;

loadTestConfigs();

describe('import fuzz: mutated level files', () => {
  it('.DAT packs are refused cleanly or play', async () => {
    const outcome = await runFamily(await datFamily(), CI_SEEDS, DAT_MUTANTS_PER_FILE);
    expect(outcome.mutants).toBeGreaterThan(0);
    expect(outcome.failures.length, formatFailures(outcome.failures)).toBe(0);
  }, FAMILY_TIMEOUT_MS);

  it('.c2m lanes are refused cleanly or play', async () => {
    const outcome = await runFamily(await c2mFamily(CI_LANE_NAMES), CI_SEEDS, C2M_MUTANTS_PER_FILE);
    expect(outcome.mutants).toBeGreaterThan(0);
    expect(outcome.failures.length, formatFailures(outcome.failures)).toBe(0);
  }, FAMILY_TIMEOUT_MS);

  it('pack JSON bytes are refused cleanly or play', async () => {
    const outcome = await runFamily(await packJsonBytesFamily(), CI_SEEDS, JSON_BYTE_MUTANTS);
    expect(outcome.mutants).toBeGreaterThan(0);
    expect(outcome.failures.length, formatFailures(outcome.failures)).toBe(0);
  }, FAMILY_TIMEOUT_MS);

  it('pack JSON structure mutations are refused cleanly or play', async () => {
    const outcome = await runFamily(await packJsonStructFamily(), CI_SEEDS, JSON_STRUCT_MUTANTS);
    expect(outcome.mutants).toBeGreaterThan(0);
    expect(outcome.failures.length, formatFailures(outcome.failures)).toBe(0);
  }, FAMILY_TIMEOUT_MS);
});

it('the mutants exercise both outcomes', async () => {
  const before = { ...importStats };
  await runFamily(await datFamily(), CI_SEEDS, SAMPLE_DAT_MUTANTS_PER_FILE);
  await runFamily(await packJsonStructFamily(), CI_SEEDS, SAMPLE_JSON_STRUCT_MUTANTS);
  console.log(`import fuzz CI sample: refused ${importStats.refused - before.refused}, accepted ${importStats.accepted - before.accepted}, played ${importStats.played - before.played}`);
  expect(importStats.refused - before.refused).toBeGreaterThan(0);
  expect(importStats.accepted - before.accepted).toBeGreaterThan(0);
  expect(importStats.played - before.played).toBeGreaterThan(0);
}, FAMILY_TIMEOUT_MS);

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
 * Deep tier of the GameEngine fuzz: every level of the epoxy families (campaign, pilot, citadel, excavation, tutorial, ideas, dungeon, ice field, observatory, works, volcano, marsh, station, power, laboratory, treasure), every showcase
 * fixture and every tracked CC2 lane, with several seeds, longer walks, and one more pass per level with a lowered undo cap. It does
 * not stop at a failure: each failing walk is shrunk and listed. The CI tier is src/test/engineFuzz/engineFuzz.test.ts.
 *
 *   ENGINE_FUZZ_SEEDS      seeds per level (default 3)
 *   ENGINE_FUZZ_STEPS      inputs per walk (default 2500)
 *   ENGINE_FUZZ_CAP_STEPS  inputs per walk of the lowered-cap pass (default 1200); 0 turns the pass off
 *   ENGINE_FUZZ_BUDGET_MS  time after which no new walk starts (default 3000000, fifty minutes)
 *   ENGINE_FUZZ_GROUPS     comma list of families to walk (default all): campaign, pilot, citadel, excavation, tutorial, showcase, cc2-lane, ideas, dungeon, icefield, observatory, works, volcano, marsh, station, power, laboratory, treasure
 *   ENGINE_FUZZ_OUT_DIR    where the report goes (default: local/engine-fuzz under the repository)
 *
 * Run with:
 *   npm run report:fuzz
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';

vi.mock('../src/audio/AudioManager', () => import('../src/test/silentAudio'));

import type { CompiledLevel } from '../src/core/types';
import { loadTestConfigs } from '../src/test/loadTestConfigs';
import { Cc3dFuzzAdapter } from '../src/test/engineFuzz/cc3dEngineAdapter';
import { cc3dFuzzCorpus } from '../src/test/engineFuzz/cc3dFuzzMaps';
import { fullCorpus, type CorpusEntry } from '../src/test/engineFuzz/corpora';
import type { FuzzEngineAdapter } from '../src/test/engineFuzz/fuzzAdapter';
import { fuzzLevel, type FuzzStats } from '../src/test/engineFuzz/fuzzRunner';
import { GameEngineFuzzAdapter } from '../src/test/engineFuzz/gameEngineAdapter';
import { LynxFuzzAdapter } from '../src/test/engineFuzz/lynxEngineAdapter';
import { datFullCorpus, laneFullCorpus } from '../src/test/engineFuzz/lynxCorpus';
import { table } from './reportUtil';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT_DIR = resolve(ROOT, 'local', 'engine-fuzz');
const REPORT_FILE = 'engine-fuzz-report.md';
const NEWLINE = String.fromCharCode(10);
const DEFAULT_SEED_COUNT = 3;
const DEFAULT_STEPS = 2500;
const DEFAULT_CAP_STEPS = 1200;
const DEFAULT_BUDGET_MS = 3_000_000;
const LOW_UNDO_CAP = 3;
const CAP_SEED = 'cap-deep';
const MS_PER_SECOND = 1000;
const FAILURE_LINES_SHOWN = 60;
const DEFAULT_IMPORT_SEED_COUNT = 3;
const DEFAULT_IMPORT_BUDGET_MS = 540_000;
const IMPORT_DAT_MUTANTS_PER_FILE = 60;
const IMPORT_C2M_MUTANTS_PER_FILE = 6;
const IMPORT_JSON_BYTE_MUTANTS = 1500;
const IMPORT_JSON_STRUCT_MUTANTS = 1500;
const IMPORT_TEST_TIMEOUT_MS = 900_000;
const IMPORT_REPORT_FILE = 'import-fuzz-report.md';
const IMPORT_SEED_PREFIX = 'import-deep-';

function numberFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const parsed = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** One engine the deep tier fuzzes: its name, its corpus and how it builds an adapter for a level (with an optional lowered undo cap). */
interface FuzzTarget<L> {
  engineName: string;
  corpus: () => CorpusEntry<L>[];
  factory: (level: L, undoCap?: number) => FuzzEngineAdapter;
  /** Whether the factory applies the lowered undo cap; a target that ignores it gets no cap pass. */
  honoursUndoCap: boolean;
}

/** A target with its level type erased, so targets of different engines share one list. */
interface ErasedTarget {
  engineName: string;
  corpus: () => CorpusEntry<unknown>[];
  factory: (level: unknown, undoCap?: number) => FuzzEngineAdapter;
  honoursUndoCap: boolean;
}

const erase = <L>(target: FuzzTarget<L>): ErasedTarget => target as unknown as ErasedTarget;

/** The engines of the deep tier; later lots add theirs here. */
const TARGETS: readonly ErasedTarget[] = [
  erase<CompiledLevel>({
    engineName: 'GameEngine',
    corpus: fullCorpus,
    factory: (level, undoCap) => new GameEngineFuzzAdapter(level, undoCap === undefined ? {} : { undoCap }),
    honoursUndoCap: true
  }),
  erase<CompiledLevel>({
    engineName: 'Cc3dEngine',
    corpus: cc3dFuzzCorpus as unknown as () => CorpusEntry<CompiledLevel>[],
    factory: (level, undoCap) => new Cc3dFuzzAdapter(level, undoCap === undefined ? {} : { undoCap }),
    honoursUndoCap: true
  }),
  erase<CompiledLevel>({
    engineName: 'CclpEngine',
    corpus: datFullCorpus as unknown as () => CorpusEntry<CompiledLevel>[],
    factory: (level, undoCap) => new LynxFuzzAdapter('cclp', level, undoCap === undefined ? {} : { undoCap }),
    honoursUndoCap: true
  }),
  erase<CompiledLevel>({
    engineName: 'Cc2Engine',
    corpus: laneFullCorpus as unknown as () => CorpusEntry<CompiledLevel>[],
    factory: (level) => new LynxFuzzAdapter('cc2', level),
    honoursUndoCap: false
  })
];

interface Totals extends FuzzStats {
  walks: number;
  failures: number;
}

const emptyTotals = (): Totals => ({ ops: 0, undos: 0, replays: 0, probes: 0, stoppedByWin: false, walks: 0, failures: 0 });

it('fuzzes every level of every engine corpus', async () => {
  loadTestConfigs();
  const started = Date.now();
  const seedCount = numberFromEnv('ENGINE_FUZZ_SEEDS', DEFAULT_SEED_COUNT);
  const steps = numberFromEnv('ENGINE_FUZZ_STEPS', DEFAULT_STEPS);
  const capSteps = numberFromEnv('ENGINE_FUZZ_CAP_STEPS', DEFAULT_CAP_STEPS);
  const budgetMs = numberFromEnv('ENGINE_FUZZ_BUDGET_MS', DEFAULT_BUDGET_MS);
  const groups = process.env.ENGINE_FUZZ_GROUPS?.split(',').map((g) => g.trim());
  const outDir = process.env.ENGINE_FUZZ_OUT_DIR ?? DEFAULT_OUT_DIR;

  const byGroup = new Map<string, Totals>();
  let levelCount = 0;
  const failures: string[] = [];
  const failureKinds = new Map<string, number>();
  const skipped: string[] = [];
  let wins = 0;
  let walked = 0;

  for (const target of TARGETS) {
    const corpus = target.corpus().filter((entry) => groups === undefined || groups.includes(entry.group));
    levelCount += corpus.length;
    for (const entry of corpus) {
      if (Date.now() - started > budgetMs) {
        skipped.push(`${entry.group}/${entry.id}`);
        continue;
      }
      let level;
      try {
        level = await entry.load();
      } catch (error) {
        failures.push(`${entry.group}/${entry.id}: could not load: ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      const rowKey = `${target.engineName} ${entry.group}`;
      const totals = byGroup.get(rowKey) ?? emptyTotals();
      byGroup.set(rowKey, totals);
      const walks: Array<{ seed: string; steps: number; cap?: number }> = [];
      for (let i = 1; i <= seedCount; i++) walks.push({ seed: `deep-${i}`, steps });
      if (capSteps > 0 && target.honoursUndoCap) walks.push({ seed: CAP_SEED, steps: capSteps, cap: LOW_UNDO_CAP });
      for (const walk of walks) {
        const outcome = fuzzLevel(() => target.factory(level, walk.cap), entry.id, { seed: walk.seed, steps: walk.steps });
        totals.walks++;
        totals.ops += outcome.stats.ops;
        totals.undos += outcome.stats.undos;
        totals.replays += outcome.stats.replays;
        totals.probes += outcome.stats.probes;
        if (outcome.stats.stoppedByWin) wins++;
        walked++;
        if (outcome.message !== undefined) {
          totals.failures++;
          const kind = outcome.failure?.kind ?? 'unknown';
          failureKinds.set(kind, (failureKinds.get(kind) ?? 0) + 1);
          failures.push(`${target.engineName} ${entry.group}/${entry.id} seed=${walk.seed}${walk.cap === undefined ? '' : ` cap=${walk.cap}`}${NEWLINE}${outcome.message}`);
        }
      }
    }
  }

  const seconds = Math.round((Date.now() - started) / MS_PER_SECOND);
  const rows = [...byGroup].map(([group, t]) => [group, t.walks, t.ops, t.undos, t.replays, t.probes, t.failures]);
  const lines = [
    '# Engine fuzz, deep tier',
    '',
    `Levels in the corpora: ${levelCount}; walks played: ${walked}; walks that ended on a win: ${wins}; time: ${seconds} s.`,
    `Seeds per level: ${seedCount}; inputs per walk: ${steps}; lowered-cap pass: ${capSteps > 0 ? `${capSteps} inputs at cap ${LOW_UNDO_CAP}` : 'off'}.`,
    skipped.length > 0 ? `Not reached before the time budget (${budgetMs} ms): ${skipped.length} levels, from ${skipped[0]}.` : 'Every level of the corpus was reached.',
    '',
    ...table(['engine and family', 'walks', 'inputs', 'undos', 'redo replays', 'probes', 'failures'], rows),
    '',
    `Failures by kind: ${failureKinds.size === 0 ? 'none' : [...failureKinds].map(([kind, count]) => `${kind} ${count}`).join(', ')}.`,
    '',
    ...failures.slice(0, FAILURE_LINES_SHOWN).flatMap((failure) => ['```', failure, '```', ''])
  ];
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, REPORT_FILE), lines.join(NEWLINE), 'utf8');
  console.log(lines.slice(0, rows.length + 9).join(NEWLINE));
  expect(failures, `see ${join(outDir, REPORT_FILE)}`).toEqual([]);
});

/**
 * Deep tier of the import fuzz (Lot D): every .DAT pack, every tracked CC2 lane and the pack JSON file, with several seeds.
 *
 *   IMPORT_FUZZ_SEEDS     seeds (default 3)
 *   IMPORT_FUZZ_BUDGET_MS time after which no new mutant starts (default 540000, nine minutes)
 */
it('fuzzes the import paths with mutated level files', async () => {
  loadTestConfigs();
  const core = await import('../src/test/engineFuzz/importFuzzCore');
  const { allLaneNames } = await import('../src/test/engineFuzz/corpora');
  const seedCount = numberFromEnv('IMPORT_FUZZ_SEEDS', DEFAULT_IMPORT_SEED_COUNT);
  const budgetMs = numberFromEnv('IMPORT_FUZZ_BUDGET_MS', DEFAULT_IMPORT_BUDGET_MS);
  const runOptions = { deadline: Date.now() + budgetMs, failOnSlow: true };
  const seeds = Array.from({ length: seedCount }, (_, i) => `${IMPORT_SEED_PREFIX}${i + 1}`);
  const outDir = process.env.ENGINE_FUZZ_OUT_DIR ?? DEFAULT_OUT_DIR;
  const failures: string[] = [];
  const rows: Array<Array<string | number>> = [];
  const lines: string[] = ['# Import fuzz, deep tier', ''];
  const record = (name: string, outcome: { failures: Array<{ family: string; file: string; seed: string; message: string }>; mutants: number }): void => {
    rows.push([name, outcome.mutants, outcome.failures.length]);
    for (const f of outcome.failures) failures.push(`${f.family} ${f.file} seed=${f.seed}${NEWLINE}${f.message}`);
  };
  record('dat', await core.runFamily(await core.datFamily(), seeds, IMPORT_DAT_MUTANTS_PER_FILE, runOptions));
  record('c2m', await core.runFamily(await core.c2mFamily(allLaneNames()), seeds, IMPORT_C2M_MUTANTS_PER_FILE, runOptions));
  record('pack-json-bytes', await core.runFamily(await core.packJsonBytesFamily(), seeds, IMPORT_JSON_BYTE_MUTANTS, runOptions));
  record('pack-json-struct', await core.runFamily(await core.packJsonStructFamily(), seeds, IMPORT_JSON_STRUCT_MUTANTS, runOptions));
  lines.push(`Seeds: ${seedCount}; refused ${core.importStats.refused}, accepted ${core.importStats.accepted}, levels played ${core.importStats.played}.`, '');
  lines.push(...table(['family', 'mutants', 'failures'], rows), '', ...failures.slice(0, FAILURE_LINES_SHOWN).flatMap((failure) => ['```', failure, '```', '']));
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, IMPORT_REPORT_FILE), lines.join(NEWLINE), 'utf8');
  console.log(lines.slice(0, rows.length + 6).join(NEWLINE));
  expect(failures, `see ${join(outDir, IMPORT_REPORT_FILE)}`).toEqual([]);
}, IMPORT_TEST_TIMEOUT_MS);

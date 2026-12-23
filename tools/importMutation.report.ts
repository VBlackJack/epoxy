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
 * Import mutation tool: damages a seeded sample of the free packs, drives the real import entry point with each case and
 * says what the player got. Local only: the report holds counts, verdicts and message keys, never a map.
 *
 *   MUTATION_LEVELS_DIR  free packs (default: local/levels/free; absent: the tool says so and ends)
 *   MUTATION_OUT_DIR     where the reports go (default: local/reports)
 *   MUTATION_FORMATS     formats to run, comma separated (default: all); the table covers every format run so far
 *   MUTATION_LABEL       name of the run, so a before and an after stay side by side (default: current)
 *
 *   npm run report:import-mutations
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { FAILURES, FORMATS, type CaseResult, type Format, type Verdict } from './importMutation/config';
import { bundleWorker, removeWorker, ROOT, runWorker } from './importMutation/runner';
import { table } from './reportUtil';

const LEVELS_DIR = resolve(process.env.MUTATION_LEVELS_DIR ?? join(ROOT, 'local', 'levels', 'free'));
const OUT_DIR = resolve(process.env.MUTATION_OUT_DIR ?? join(ROOT, 'local', 'reports'));
const LABEL = process.env.MUTATION_LABEL ?? 'current';
const WANTED = (process.env.MUTATION_FORMATS?.split(',') ?? [...FORMATS]) as Format[];
const UNDETECTABLE_NOTE =
  '"undetectable loss": boards of a .xsb or .sok file, which holds no board count, lost to a cut or to a flip between two boards, when every board the damaged file still shows was imported or told.';
const COLUMNS: readonly Verdict[] = ['no change', 'whole', 'partial told', 'told without a count', 'clear', 'cancelled', 'undetectable loss', ...FAILURES];

it('damages the free packs and records what the player is told', async () => {
  if (!existsSync(LEVELS_DIR)) {
    console.log(`No free packs at ${LEVELS_DIR}: nothing to do.`);
    return;
  }
  const dir = join(OUT_DIR, `import-mutations-${LABEL}`);
  mkdirSync(dir, { recursive: true });
  const worker = await bundleWorker();
  try {
    for (const format of WANTED) {
      const results: CaseResult[] = [];
      const started = Date.now();
      const total = await runWorker(
        worker,
        { mode: 'mutate', levelsDir: LEVELS_DIR, format, start: 0 },
        { progressFile: join(dir, 'progress.log'), onResult: (result) => results.push(result) }
      );
      expect(total, `no case for ${format}`).toBeGreaterThan(0);
      expect(results.length, `cases without a result for ${format}`).toBe(total);
      writeFileSync(join(dir, `${format}.json`), JSON.stringify(results, null, 1));
      console.log(`${format}: ${total} cases in ${Date.now() - started} ms`);
    }
  } finally {
    removeWorker(worker);
  }

  const rows: string[][] = [];
  const failures: string[] = [];
  for (const format of FORMATS) {
    const file = join(dir, `${format}.json`);
    if (!existsSync(file)) continue;
    const results = JSON.parse(readFileSync(file, 'utf8')) as CaseResult[];
    const count = (verdict: Verdict): string => String(results.filter((result) => result.verdict === verdict).length);
    rows.push([format, String(results.length), ...COLUMNS.map(count), String(results.filter((r) => r.changed).length)]);
    for (const result of results.filter((r) => FAILURES.includes(r.verdict))) {
      failures.push(`- ${result.verdict} | ${result.name} | ${result.imported}+${result.told}/${result.expected} | ${result.detail.replace(/\s+/g, ' ')}`);
    }
  }
  const report = ['# Import mutations', '', UNDETECTABLE_NOTE, '', ...table(['format', 'cases', ...COLUMNS, 'content changed'], rows), '', '## Failures', '', ...failures, ''].join('\n');
  writeFileSync(join(dir, 'summary.md'), report);
  console.log(report.slice(0, report.indexOf('## Failures')));
});

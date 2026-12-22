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
 * Imports every free pack undamaged and keeps the number of levels and a hash of each. The first run saves the baseline;
 * later runs fail when a pack no longer gives the same levels. Same environment as the mutation tool.
 *
 *   npm run report:import-undamaged
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { FORMATS } from './importMutation/config';
import { bundleWorker, ROOT, runWorker } from './importMutation/runner';

const LEVELS_DIR = resolve(process.env.MUTATION_LEVELS_DIR ?? join(ROOT, 'local', 'levels', 'free'));
const OUT_DIR = resolve(process.env.MUTATION_OUT_DIR ?? join(ROOT, 'local', 'reports'));
const BASELINE = join(OUT_DIR, 'import-undamaged-baseline.json');

it('imports the free packs as before', async () => {
  if (!existsSync(LEVELS_DIR)) {
    console.log(`No free packs at ${LEVELS_DIR}: nothing to do.`);
    return;
  }
  mkdirSync(OUT_DIR, { recursive: true });
  const found: Record<string, string[]> = {};
  const failed: string[] = [];
  await runWorker(
    await bundleWorker(),
    { mode: 'undamaged', levelsDir: LEVELS_DIR, format: FORMATS[0], start: 0 },
    { progressFile: join(OUT_DIR, 'import-undamaged-progress.log'), onUndamaged: (name, levels) => (found[name] = levels), onResult: (r) => failed.push(`${r.verdict} ${r.name}`) }
  );
  // A selection that hangs or runs out of memory has no levels to compare: it fails the run.
  expect(failed).toEqual([]);
  const levels = Object.values(found).reduce((sum, hashes) => sum + hashes.length, 0);
  console.log(`${Object.keys(found).length} selections, ${levels} levels`);
  if (!existsSync(BASELINE)) {
    writeFileSync(BASELINE, JSON.stringify(found, null, 1));
    console.log(`Baseline saved to ${BASELINE}`);
    return;
  }
  expect(found).toEqual(JSON.parse(readFileSync(BASELINE, 'utf8')));
});

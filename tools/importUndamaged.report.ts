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
 * later runs fail when a pack no longer gives the same levels. The baseline records the commit of the sources it was made
 * from: a run of that same commit is refused, since it would compare the sources with themselves. Same environment as
 * the mutation tool, plus:
 *
 *   MUTATION_SOURCE_COMMIT  the commit src holds, when it is not HEAD (default: HEAD). To make a baseline from an older
 *                           commit, with nothing uncommitted: git restore --source=<commit> --staged --worktree -- src,
 *                           run, then git restore --source=HEAD --staged --worktree -- src
 *
 *   npm run report:import-undamaged
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { FORMATS } from './importMutation/config';
import { bundleWorker, removeWorker, ROOT, runWorker } from './importMutation/runner';

const LEVELS_DIR = resolve(process.env.MUTATION_LEVELS_DIR ?? join(ROOT, 'local', 'levels', 'free'));
const OUT_DIR = resolve(process.env.MUTATION_OUT_DIR ?? join(ROOT, 'local', 'reports'));
const BASELINE = join(OUT_DIR, 'import-undamaged-baseline.json');
const SOURCE_COMMIT = process.env.MUTATION_SOURCE_COMMIT ?? 'HEAD';

interface Baseline {
  readonly commit: string;
  readonly srcClean: boolean;
  readonly selections: Record<string, string[]>;
}

const git = (...args: string[]): string => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

/** The commit src stands for, and whether src holds exactly its files. */
function sourceState(): { commit: string; srcClean: boolean } {
  const commit = git('rev-parse', `${SOURCE_COMMIT}^{commit}`);
  const differing = git('diff', '--name-only', commit, '--', 'src') + git('ls-files', '--others', '--exclude-standard', '--', 'src');
  return { commit, srcClean: differing === '' };
}

it('imports the free packs as before', async () => {
  if (!existsSync(LEVELS_DIR)) {
    console.log(`No free packs at ${LEVELS_DIR}: nothing to do.`);
    return;
  }
  mkdirSync(OUT_DIR, { recursive: true });
  const source = sourceState();
  const baseline = existsSync(BASELINE) ? (JSON.parse(readFileSync(BASELINE, 'utf8')) as Baseline) : null;
  if (baseline) {
    expect(baseline.commit, 'the baseline comes from the commit under test: make it from an older one').not.toBe(source.commit);
    // Another commit name can hold the same sources.
    expect(git('diff', '--name-only', baseline.commit, '--', 'src'), 'src is as in the baseline: it would be compared with itself').not.toBe('');
    expect(baseline.srcClean, 'the baseline was made with uncommitted changes in src').toBe(true);
  }
  const found: Record<string, string[]> = {};
  const failed: string[] = [];
  const worker = await bundleWorker();
  try {
    await runWorker(
      worker,
      { mode: 'undamaged', levelsDir: LEVELS_DIR, format: FORMATS[0], start: 0 },
      { progressFile: join(OUT_DIR, 'import-undamaged-progress.log'), onUndamaged: (name, levels) => (found[name] = levels), onResult: (r) => failed.push(`${r.verdict} ${r.name}`) }
    );
  } finally {
    removeWorker(worker);
  }
  // A selection that hangs or runs out of memory has no levels to compare: it fails the run.
  expect(failed).toEqual([]);
  const levels = Object.values(found).reduce((sum, hashes) => sum + hashes.length, 0);
  console.log(`${Object.keys(found).length} selections, ${levels} levels`);
  if (!baseline) {
    writeFileSync(BASELINE, JSON.stringify({ ...source, selections: found }, null, 1));
    console.log(`Baseline of ${source.commit} (src clean: ${source.srcClean}) saved to ${BASELINE}`);
    return;
  }
  console.log(`Compared ${source.commit} (src clean: ${source.srcClean}) with ${baseline.commit}`);
  expect(found).toEqual(baseline.selections);
});

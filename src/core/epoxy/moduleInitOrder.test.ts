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
 * Behaviour must not depend on the order the modules are imported in. The epoxy modules import each other in cycles, so a module-level
 * initialiser that reads a value another module of the cycle exports reads it before it is set when that module happens to be loaded
 * first. A bundler that turns top-level `const` into `var` (esbuild) then computes NaN silently, which once made CC2LP1 level 160 die at
 * tick 1163 after one import line was added at the top of GameEngine.ts.
 *
 * Each entry module is bundled alone with its top-level declarations as `let` (the temporal dead zone of real ES modules is back) and
 * evaluated: any module-level read of a value of a module that is not initialised yet throws.
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..', '..');
const BUNDLE_TIMEOUT_MS = 120_000;
const SILENT_AUDIO = join(ROOT, 'src', 'test', 'silentAudio.ts');
const TOP_LEVEL_VAR = /^var /gm;

/** Entry modules of the cycle (the files a first import can start from). */
const ENTRIES = ['src/core/epoxy/epoxyMonsters.ts', 'src/core/epoxy/epoxySignals.ts', 'src/core/epoxy/epoxyDevices.ts', 'src/core/epoxy/epoxyFrames.ts', 'src/core/GameEngine.ts'];

async function evaluatesWithoutEarlyRead(entry: string): Promise<void> {
  const result = await build({
    stdin: { contents: `import './${entry}';`, resolveDir: ROOT, loader: 'ts' },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
    define: { 'import.meta.env': '{}' },
    loader: { '.DAT': 'binary' },
    plugins: [{ name: 'silent-audio', setup: (b) => b.onResolve({ filter: /AudioManager$/ }, () => ({ path: SILENT_AUDIO })) }]
  });
  const dir = mkdtempSync(join(tmpdir(), 'epoxy-init-order-'));
  try {
    const file = join(dir, 'bundle.mjs');
    writeFileSync(file, result.outputFiles[0].text.replace(TOP_LEVEL_VAR, 'let '));
    await import(/* @vite-ignore */ pathToFileURL(file).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('module initialisation does not depend on the import order', () => {
  it.each(ENTRIES)('%s evaluates first without reading a value that is not set yet', async (entry) => {
    await expect(evaluatesWithoutEarlyRead(entry)).resolves.toBeUndefined();
  }, BUNDLE_TIMEOUT_MS);
});

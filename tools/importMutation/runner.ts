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

/** Bundles the worker and runs it, stopping and restarting it around a case that hangs or runs out of memory. */

import { appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { build, type Plugin } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { FOLDER_LIMIT_MS, HANG_LIMIT_MS, WORKER_HEAP_MB, type CaseResult, type WorkerMessage, type WorkerRequest } from './config';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, '..', '..');
const SOURCE = join(ROOT, 'src');

/** Every catch of the sources reports what it caught, so an error the code swallows is still seen by its type. */
const instrumentCatches: Plugin = {
  name: 'instrument-catches',
  setup(bundle) {
    bundle.onResolve({ filter: /(^|\/)choiceDialog$/ }, () => ({ path: join(HERE, 'stubs', 'choiceDialog.ts') }));
    bundle.onLoad({ filter: /\.ts$/ }, async (args) => {
      if (!args.path.startsWith(SOURCE)) return undefined;
      const source = await readFile(args.path, 'utf8');
      const file = relative(SOURCE, args.path);
      let fn = '';
      const lines = source.split('\n').map((line, index) => {
        const declared = /function (\w+)/.exec(line);
        if (declared) fn = declared[1];
        const site = JSON.stringify(`${file}:${fn}:${index + 1}`);
        return line
          .replace(/\bcatch\s*\((\w+)\)\s*\{/, (_m, name: string) => `catch (${name}) { (globalThis as any).__caught?.(${name}, ${site});`)
          .replace(/\bcatch\s*\{/, () => `catch (__e) { (globalThis as any).__caught?.(__e, ${site});`);
      });
      return { contents: lines.join('\n'), loader: 'ts' };
    });
  }
};

export async function bundleWorker(): Promise<string> {
  const outfile = join(mkdtempSync(join(tmpdir(), 'import-mutations-')), 'worker.cjs');
  await build({
    entryPoints: [join(HERE, 'worker.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    logLevel: 'error',
    define: { 'import.meta.env': '{}', 'import.meta.url': '"file:///worker"', __APP_VERSION__: '"tool"' },
    plugins: [instrumentCatches]
  });
  return outfile;
}

/** Removes the temporary folder `bundleWorker` made for this worker. */
export function removeWorker(worker: string): void {
  rmSync(dirname(worker), { recursive: true, force: true });
}

export interface RunHooks {
  readonly progressFile: string;
  onResult?(result: CaseResult): void;
  onUndamaged?(name: string, levels: string[]): void;
}

/** Runs every case of a request. A case over the limit is tried once more; over it twice it is a hang. */
export async function runWorker(worker: string, request: WorkerRequest, hooks: RunHooks): Promise<number> {
  let start = request.start;
  let total = 0;
  let retried = -1;
  const limit = request.mode === 'undamaged' ? FOLDER_LIMIT_MS : HANG_LIMIT_MS;
  for (;;) {
    const next = await new Promise<number | null>((done) => {
      const thread = new Worker(worker, {
        workerData: { ...request, start },
        resourceLimits: { maxOldGenerationSizeMb: WORKER_HEAP_MB }
      });
      let current = { index: start, name: '' };
      let timer: NodeJS.Timeout | undefined;
      const stop = (value: number | null): void => {
        clearTimeout(timer);
        thread.removeAllListeners();
        void thread.terminate().then(() => done(value));
      };
      const fail = (verdict: 'HANG' | 'CRASH', detail: string): void => {
        hooks.onResult?.({
          name: current.name,
          mutation: current.name.split('/').slice(2).join('/'),
          verdict,
          changed: false,
          expected: 0,
          imported: 0,
          told: 0,
          keys: [],
          detail
        });
      };
      thread.on('message', (message: WorkerMessage) => {
        if (message.type === 'plan') total = message.total;
        else if (message.type === 'start') {
          current = message;
          appendFileSync(hooks.progressFile, `${message.name}\n`);
          clearTimeout(timer);
          timer = setTimeout(() => {
            if (retried !== current.index) {
              retried = current.index;
              stop(current.index);
            } else {
              fail('HANG', `over ${limit} ms twice`);
              stop(current.index + 1);
            }
          }, limit);
        } else if (message.type === 'result') hooks.onResult?.(message.result);
        else if (message.type === 'undamaged') hooks.onUndamaged?.(message.name, message.levels);
        else stop(null);
      });
      thread.on('error', (error) => {
        if (current.name === '') throw error;
        fail('CRASH', String(error).slice(0, 200));
        stop(current.index + 1);
      });
    });
    if (next === null) return total;
    start = next;
  }
}

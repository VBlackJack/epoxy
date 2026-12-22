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

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import type { FuzzReport } from './report';

/** What a fuzz run reads from its environment before it plays anything. */

/** A whole number of zero or more from an environment variable; unset or empty gives the fallback, anything else is refused. */
export function numberFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  if (!/^\s*\d+\s*$/.test(raw) || !Number.isSafeInteger(parsed)) throw new Error(`${name} must be a whole number of zero or more, not "${raw}"`);
  return parsed;
}

function canonical(path: string): string {
  const full = existsSync(path) ? realpathSync.native(path) : resolve(path);
  return process.platform === 'win32' ? full.toLowerCase() : full;
}

/**
 * The baseline report, read before the run writes or removes anything. A baseline that is one of the run's own output
 * files is refused: the run would be compared with itself.
 */
export function readBaseline(path: string | undefined, outputs: readonly string[]): FuzzReport | null {
  if (!path) return null;
  const wanted = canonical(path);
  if (outputs.some((output) => canonical(output) === wanted)) {
    throw new Error(`The baseline ${path} is an output of this run; give another output directory (CC3D_FUZZ_OUT_DIR)`);
  }
  return JSON.parse(readFileSync(path, 'utf8')) as FuzzReport;
}

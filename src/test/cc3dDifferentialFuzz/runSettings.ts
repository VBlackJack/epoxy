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

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { FuzzReport, GateSettings } from './report';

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

function listFromEnv(name: string, accepts: (entry: string) => boolean): Set<string> {
  const entries = (process.env[name] ?? '').split(',').map((entry) => entry.trim()).filter((entry) => entry !== '');
  const bad = entries.filter((entry) => !accepts(entry));
  if (bad.length > 0) throw new Error(`${name} does not take: ${bad.join(', ')}`);
  return new Set(entries);
}

/** The settings of the comparison: see the header of tools/cc3dFuzz.report.ts. */
export function gateFromEnv(families: readonly string[]): GateSettings {
  const required = process.env.CC3D_FUZZ_REQUIRE_START ?? '';
  if (!['', '0', '1'].includes(required)) throw new Error(`CC3D_FUZZ_REQUIRE_START must be 0 or 1, not "${required}"`);
  return {
    expectedLeft: listFromEnv('CC3D_FUZZ_EXPECTED_LEFT', (entry) => /^([a-z-]+:)?\d+$/.test(entry)),
    watch: listFromEnv('CC3D_FUZZ_WATCH', (entry) => families.includes(entry)),
    requireStart: required === '1'
  };
}

/** A replay compares nothing: asked together with a baseline, one of the two was left in the environment by mistake. */
export function refuseReplayWithBaseline(): void {
  if (process.env.CC3D_FUZZ_REPLAY && process.env.CC3D_FUZZ_BASELINE) {
    throw new Error('CC3D_FUZZ_REPLAY compares nothing: unset it or CC3D_FUZZ_BASELINE');
  }
}

/**
 * The families report beside a baseline, or null when the families are not played. A missing one is refused: the run
 * would pass with the families unchecked.
 */
export function familiesBaselinePath(baselinePath: string, fileName: string, familiesPlayed: boolean): string | null {
  if (!familiesPlayed) return null;
  const path = join(dirname(baselinePath), fileName);
  if (!existsSync(path)) throw new Error(`No ${fileName} beside the baseline; set CC3D_FUZZ_FAMILY_SEEDS=0 to leave the families out`);
  return path;
}

/**
 * True when a marker file holds this run's process id and is not older than the run. A process id is reused by the
 * system, so the id alone could take a marker of an earlier run for one of this run.
 */
export function isMarkerOfRun(path: string, run: number, runStartedMs: number): boolean {
  return existsSync(path) && readFileSync(path, 'utf8') === String(run) && statSync(path).mtimeMs >= runStartedMs;
}

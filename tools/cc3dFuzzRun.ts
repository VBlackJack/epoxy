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


/** The body of the two report files of the CC3D differential fuzz (see cc3dFuzz.report.ts); registers no test. */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { replaySeed } from '../src/test/cc3dDifferentialFuzz/replay';
import { compareReports, comparisonMarkdown, toJson, toMarkdown, type FuzzReport } from '../src/test/cc3dDifferentialFuzz/report';
import { DEFAULT_FUZZ_MOVES, FUZZ_MODES, fuzzSeed, type FuzzMode, type MapRecord } from '../src/test/cc3dDifferentialFuzz/runner';
import { loadTestConfigs } from '../src/test/loadTestConfigs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT_DIR = resolve(ROOT, 'local', 'cc3d-fuzz');
const JSON_FILE = 'cc3d-fuzz.json';
const SUMMARY_FILE = 'cc3d-fuzz.md';
const COMPARISON_FILE = 'cc3d-fuzz-compare.md';
const DEFAULT_SEED_START = 1;
const DEFAULT_SEED_COUNT = 2000;
export const SHARD_COUNT = 2;

function numberFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const parsed = raw === undefined || raw === '' ? Number.NaN : Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

function modesFromEnv(fallback: readonly FuzzMode[]): FuzzMode[] {
  const raw = process.env.CC3D_FUZZ_MODES;
  if (!raw) return [...fallback];
  const asked = raw.split(',').map((mode) => mode.trim());
  const unknown = asked.filter((mode) => !(FUZZ_MODES as readonly string[]).includes(mode));
  if (unknown.length > 0) throw new Error(`Unknown fuzz mode: ${unknown.join(', ')}`);
  return FUZZ_MODES.filter((mode) => asked.includes(mode));
}

/** One shard's maps, and the vitest run it belongs to (its parent process), so a shard left by an earlier run is not merged. */
interface Shard {
  run: number;
  report: FuzzReport;
}

function shardPath(outDir: string, index: number): string {
  return join(outDir, `shard-${index}.json`);
}

/** The other shards of this run, or null while one is still missing. */
function otherShards(outDir: string, own: number, wanted: Omit<FuzzReport, 'maps'>): FuzzReport[] | null {
  const found: FuzzReport[] = [];
  for (let index = 0; index < SHARD_COUNT; index++) {
    if (index === own) continue;
    const path = shardPath(outDir, index);
    if (!existsSync(path)) return null;
    const shard = JSON.parse(readFileSync(path, 'utf8')) as Shard;
    const { maps: _maps, ...head } = shard.report;
    if (shard.run !== process.ppid || JSON.stringify(head) !== JSON.stringify(wanted)) return null;
    found.push(shard.report);
  }
  return found;
}

function writeReport(outDir: string, report: FuzzReport): void {
  writeFileSync(join(outDir, JSON_FILE), toJson(report), 'utf8');
  const summary = toMarkdown(report);
  writeFileSync(join(outDir, SUMMARY_FILE), summary, 'utf8');
  console.log(summary);
  const baselinePath = process.env.CC3D_FUZZ_BASELINE;
  if (!baselinePath) return;
  const comparison = comparisonMarkdown(compareReports(JSON.parse(readFileSync(baselinePath, 'utf8')) as FuzzReport, report));
  writeFileSync(join(outDir, COMPARISON_FILE), comparison, 'utf8');
  console.log(comparison);
}

/** Plays shard `index` of the seed range (or, for shard 0, the replay asked for). */
export function runShard(index: number): void {
  loadTestConfigs();
  const outDir = process.env.CC3D_FUZZ_OUT_DIR || DEFAULT_OUT_DIR;
  const moves = numberFromEnv('CC3D_FUZZ_MOVES', DEFAULT_FUZZ_MOVES);
  mkdirSync(outDir, { recursive: true });
  if (process.env.CC3D_FUZZ_REPLAY) {
    if (index !== 0) return;
    const seed = Number(process.env.CC3D_FUZZ_REPLAY);
    const mode = modesFromEnv(['lockstep'])[0];
    const text = replaySeed(seed, mode, moves);
    writeFileSync(join(outDir, `replay-${seed}-${mode}.txt`), text, 'utf8');
    console.log(text);
    return;
  }
  const seedStart = numberFromEnv('CC3D_FUZZ_SEED_START', DEFAULT_SEED_START);
  const seedCount = numberFromEnv('CC3D_FUZZ_SEEDS', DEFAULT_SEED_COUNT);
  const head = { seedStart, seedCount, moves, modes: modesFromEnv(FUZZ_MODES) };
  const maps: MapRecord[] = [];
  for (let seed = seedStart + index; seed < seedStart + seedCount; seed += SHARD_COUNT) maps.push(fuzzSeed(seed, head.modes, moves));
  const own: Shard = { run: process.ppid, report: { ...head, maps } };
  const path = shardPath(outDir, index);
  // Written whole and then renamed, so the other shard never reads half a file.
  writeFileSync(`${path}.part`, JSON.stringify(own), 'utf8');
  renameSync(`${path}.part`, path);
  const others = otherShards(outDir, index, head);
  if (others === null) return;
  const merged = [...maps, ...others.flatMap((report) => report.maps)].sort((a, b) => a.seed - b.seed);
  expect(merged.length).toBe(seedCount);
  writeReport(outDir, { ...head, maps: merged });
}

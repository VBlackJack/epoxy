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

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { replaySeed } from '../src/test/cc3dDifferentialFuzz/replay';
import { blockingOf, compareReports, comparisonMarkdown, toJson, toMarkdown, type FuzzReport } from '../src/test/cc3dDifferentialFuzz/report';
import { DEFAULT_FUZZ_MOVES, FUZZ_MODES, fuzzSeed, type FuzzMode, type MapRecord } from '../src/test/cc3dDifferentialFuzz/runner';
import { numberFromEnv, readBaseline } from '../src/test/cc3dDifferentialFuzz/runSettings';
import { loadTestConfigs } from '../src/test/loadTestConfigs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT_DIR = resolve(ROOT, 'local', 'cc3d-fuzz');
const JSON_FILE = 'cc3d-fuzz.json';
const SUMMARY_FILE = 'cc3d-fuzz.md';
const COMPARISON_FILE = 'cc3d-fuzz-compare.md';
/** Holds the run that merged the shards, so that only one shard does. */
const MERGE_FILE = 'merged.run';
const DEFAULT_SEED_START = 1;
const DEFAULT_SEED_COUNT = 2000;
export const SHARD_COUNT = 2;
/** How long a finished shard waits for the other one to have started. */
const SHARD_START_WAIT_MS = 30_000;
const SHARD_START_POLL_MS = 250;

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

function startedPath(outDir: string, index: number): string {
  return join(outDir, `shard-${index}.started`);
}

/** True when a marker file was written by this run. */
function ofThisRun(path: string): boolean {
  return existsSync(path) && readFileSync(path, 'utf8') === String(process.ppid);
}

/** The other shards of this run, or null while one is still missing. */
function otherShards(outDir: string, own: number, wanted: Omit<FuzzReport, 'maps'>): FuzzReport[] | null {
  const found: FuzzReport[] = [];
  for (let index = 0; index < SHARD_COUNT; index++) {
    if (index === own) continue;
    const path = shardPath(outDir, index);
    let shard: Shard;
    try {
      shard = JSON.parse(readFileSync(path, 'utf8')) as Shard;
    } catch (error) {
      // Not written yet, or already merged and removed by the other shard.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    const { maps: _maps, ...head } = shard.report;
    if (shard.run !== process.ppid || JSON.stringify(head) !== JSON.stringify(wanted)) return null;
    found.push(shard.report);
  }
  return found;
}

/** True for the one shard that gets to merge. */
function claimMerge(outDir: string): boolean {
  try {
    writeFileSync(join(outDir, MERGE_FILE), String(process.ppid), { encoding: 'utf8', flag: 'wx' });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw error;
  }
}

/**
 * Throws when some shard of this run never starts (one report file asked alone, or a single worker): the run would
 * end without a report and still pass.
 */
async function requireOtherShardsStarted(outDir: string, own: number): Promise<void> {
  const missing = (): boolean =>
    Array.from({ length: SHARD_COUNT }, (_, index) => index).some((index) => index !== own && !ofThisRun(startedPath(outDir, index)));
  for (let waited = 0; missing() && !ofThisRun(join(outDir, MERGE_FILE)); waited += SHARD_START_POLL_MS) {
    if (waited >= SHARD_START_WAIT_MS) throw new Error('No report written: run both cc3dFuzz report files with --maxWorkers=2');
    await new Promise((done) => setTimeout(done, SHARD_START_POLL_MS));
  }
}

function writeReport(outDir: string, report: FuzzReport, baseline: FuzzReport | null): void {
  writeFileSync(join(outDir, JSON_FILE), toJson(report), 'utf8');
  const summary = toMarkdown(report);
  writeFileSync(join(outDir, SUMMARY_FILE), summary, 'utf8');
  console.log(summary);
  if (!baseline) return;
  const comparison = compareReports(baseline, report);
  const text = comparisonMarkdown(comparison);
  writeFileSync(join(outDir, COMPARISON_FILE), text, 'utf8');
  console.log(text);
  expect(blockingOf(comparison), 'blocking differences against the baseline').toEqual([]);
}

/** Plays shard `index` of the seed range (or, for shard 0, the replay asked for). */
export async function runShard(index: number): Promise<void> {
  loadTestConfigs();
  const outDir = process.env.CC3D_FUZZ_OUT_DIR || DEFAULT_OUT_DIR;
  const moves = numberFromEnv('CC3D_FUZZ_MOVES', DEFAULT_FUZZ_MOVES);
  mkdirSync(outDir, { recursive: true });
  if (process.env.CC3D_FUZZ_REPLAY) {
    if (index !== 0) return;
    const seed = numberFromEnv('CC3D_FUZZ_REPLAY', DEFAULT_SEED_START);
    const mode = modesFromEnv(['lockstep'])[0];
    const text = replaySeed(seed, mode, moves);
    writeFileSync(join(outDir, `replay-${seed}-${mode}.txt`), text, 'utf8');
    console.log(text);
    return;
  }
  const seedStart = numberFromEnv('CC3D_FUZZ_SEED_START', DEFAULT_SEED_START);
  const seedCount = numberFromEnv('CC3D_FUZZ_SEEDS', DEFAULT_SEED_COUNT);
  const head = { seedStart, seedCount, moves, modes: modesFromEnv(FUZZ_MODES) };
  const outputs = [JSON_FILE, SUMMARY_FILE, COMPARISON_FILE].map((file) => join(outDir, file));
  const baseline = readBaseline(process.env.CC3D_FUZZ_BASELINE, outputs);
  // Nothing of an earlier run is left to be read as the result of this one.
  for (const path of [...outputs, shardPath(outDir, index), startedPath(outDir, index)]) rmSync(path, { force: true });
  if (!ofThisRun(join(outDir, MERGE_FILE))) rmSync(join(outDir, MERGE_FILE), { force: true });
  writeFileSync(startedPath(outDir, index), String(process.ppid), 'utf8');

  const maps: MapRecord[] = [];
  for (let seed = seedStart + index; seed < seedStart + seedCount; seed += SHARD_COUNT) maps.push(fuzzSeed(seed, head.modes, moves));
  const own: Shard = { run: process.ppid, report: { ...head, maps } };
  const path = shardPath(outDir, index);
  // Written whole and then renamed, so the other shard never reads half a file.
  writeFileSync(`${path}.part`, JSON.stringify(own), 'utf8');
  renameSync(`${path}.part`, path);
  await requireOtherShardsStarted(outDir, index);
  if (ofThisRun(join(outDir, MERGE_FILE))) return;
  const others = otherShards(outDir, index, head);
  if (others === null || !claimMerge(outDir)) return;
  const merged = [...maps, ...others.flatMap((report) => report.maps)].sort((a, b) => a.seed - b.seed);
  expect(merged.length).toBe(seedCount);
  for (let shard = 0; shard < SHARD_COUNT; shard++) {
    rmSync(shardPath(outDir, shard), { force: true });
    rmSync(startedPath(outDir, shard), { force: true });
  }
  writeReport(outDir, { ...head, maps: merged }, baseline);
}

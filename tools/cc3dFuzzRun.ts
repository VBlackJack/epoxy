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
import { REPORT_FORMAT, blockingOf, compareReports, comparisonMarkdown, toJson, toMarkdown, type FuzzReport, type GateSettings } from '../src/test/cc3dDifferentialFuzz/report';
import { FUZZ_FAMILIES, type FuzzFamily } from '../src/test/cc3dDifferentialFuzz/generator';
import { BASE_MODES, DEFAULT_FUZZ_MOVES, FUZZ_MODES, fuzzSeed, type FuzzMode, type MapRecord } from '../src/test/cc3dDifferentialFuzz/runner';
import { familiesBaselinePath, gateFromEnv, isMarkerOfRun, numberFromEnv, readBaseline, refuseReplayWithBaseline } from '../src/test/cc3dDifferentialFuzz/runSettings';
import { loadTestConfigs } from '../src/test/loadTestConfigs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT_DIR = resolve(ROOT, 'local', 'cc3d-fuzz');
/** The base set and the families are reported apart, so that a baseline of the base set stays valid. */
interface SetFiles {
  json: string;
  summary: string;
  comparison: string;
}
const BASE_FILES: SetFiles = { json: 'cc3d-fuzz.json', summary: 'cc3d-fuzz.md', comparison: 'cc3d-fuzz-compare.md' };
const FAMILY_FILES: SetFiles = { json: 'cc3d-fuzz-families.json', summary: 'cc3d-fuzz-families.md', comparison: 'cc3d-fuzz-families-compare.md' };
/** Holds the run that merged the shards, so that only one shard does. */
const MERGE_FILE = 'merged.run';
const DEFAULT_SEED_START = 1;
const DEFAULT_SEED_COUNT = 2000;
const DEFAULT_FAMILY_SEED_COUNT = 200;
const FAMILY_SEED_START = 1;
const SHARD_COUNT = 2;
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

/** What a run plays: the base set and, unless their count is zero, the families. */
interface Reports {
  base: FuzzReport;
  families: FuzzReport | null;
}

type Head = Omit<FuzzReport, 'maps'>;

/** One shard's maps, and the vitest run it belongs to (its parent process), so a shard left by an earlier run is not merged. */
interface Shard {
  run: number;
  reports: Reports;
}

function shardPath(outDir: string, index: number): string {
  return join(outDir, `shard-${index}.json`);
}

function startedPath(outDir: string, index: number): string {
  return join(outDir, `shard-${index}.started`);
}

/** True when a marker file was written by this run. */
function ofThisRun(path: string): boolean {
  return isMarkerOfRun(path, process.ppid, performance.timeOrigin - SHARD_START_WAIT_MS);
}

function headOf(report: FuzzReport | null): Head | null {
  if (!report) return null;
  const { maps: _maps, ...head } = report;
  return head;
}

function headsOf(reports: Reports): string {
  return JSON.stringify([headOf(reports.base), headOf(reports.families)]);
}

/** The other shards of this run, or null while one is still missing. */
function otherShards(outDir: string, own: number, wanted: string): Reports[] | null {
  const found: Reports[] = [];
  for (let index = 0; index < SHARD_COUNT; index++) {
    if (index === own) continue;
    let shard: Shard;
    try {
      shard = JSON.parse(readFileSync(shardPath(outDir, index), 'utf8')) as Shard;
    } catch (error) {
      // Not written yet, or already merged and removed by the other shard.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    if (shard.run !== process.ppid || headsOf(shard.reports) !== wanted) return null;
    found.push(shard.reports);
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

/** Writes a set's files and returns what blocks against its baseline. */
function writeReport(outDir: string, files: SetFiles, report: FuzzReport, baseline: FuzzReport | null, gate: GateSettings, notes: readonly string[] = []): string[] {
  writeFileSync(join(outDir, files.json), toJson(report), 'utf8');
  const summary = toMarkdown(report);
  writeFileSync(join(outDir, files.summary), summary, 'utf8');
  console.log(summary);
  if (!baseline) return [];
  const comparison = compareReports(baseline, report);
  const text = comparisonMarkdown(comparison, gate, notes);
  writeFileSync(join(outDir, files.comparison), text, 'utf8');
  console.log(text);
  return blockingOf(comparison, gate);
}

/** The maps of shard `index`: every `SHARD_COUNT`th seed of the base range and of each family. */
function playShard(index: number, base: Head, families: Head | null): Reports {
  const play = (head: Head, family?: FuzzFamily): MapRecord[] => {
    const maps: MapRecord[] = [];
    for (let seed = head.seedStart + index; seed < head.seedStart + head.seedCount; seed += SHARD_COUNT) maps.push(fuzzSeed(seed, head.modes, head.moves, family));
    return maps;
  };
  return {
    base: { ...base, maps: play(base) },
    families: families ? { ...families, maps: FUZZ_FAMILIES.flatMap((family) => play(families, family)) } : null
  };
}

function familyRank(map: MapRecord): number {
  return map.family === undefined ? 0 : FUZZ_FAMILIES.indexOf(map.family);
}

/** One report from the shards of a set, in family then seed order; throws when a map is missing. */
function mergeSet(reports: readonly FuzzReport[], expected: number): FuzzReport {
  const maps = reports.flatMap((report) => report.maps).sort((a, b) => familyRank(a) - familyRank(b) || a.seed - b.seed);
  expect(maps.length).toBe(expected);
  return { ...reports[0], maps };
}

/** `replay` is a seed, or `family:seed`. */
function replayTarget(raw: string): { seed: number; family?: FuzzFamily } {
  const match = /^(?:([a-z-]+):)?(\d+)$/.exec(raw);
  const family = FUZZ_FAMILIES.find((name) => name === match?.[1]);
  if (!match || (match[1] !== undefined && family === undefined)) throw new Error(`CC3D_FUZZ_REPLAY must be a seed or family:seed, not "${raw}"`);
  return { seed: Number(match[2]), ...(family ? { family } : {}) };
}

/** Plays shard `index` of the seed ranges (or, for shard 0, the replay asked for). */
export async function runShard(index: number): Promise<void> {
  loadTestConfigs();
  const outDir = process.env.CC3D_FUZZ_OUT_DIR || DEFAULT_OUT_DIR;
  const moves = numberFromEnv('CC3D_FUZZ_MOVES', DEFAULT_FUZZ_MOVES);
  mkdirSync(outDir, { recursive: true });
  refuseReplayWithBaseline();
  const gate = gateFromEnv(FUZZ_FAMILIES);
  if (process.env.CC3D_FUZZ_REPLAY) {
    if (index !== 0) return;
    const { seed, family } = replayTarget(process.env.CC3D_FUZZ_REPLAY);
    const mode = modesFromEnv(['lockstep'])[0];
    const text = replaySeed(seed, mode, moves, family);
    writeFileSync(join(outDir, `replay-${family ? `${family}-` : ''}${seed}-${mode}.txt`), text, 'utf8');
    console.log(text);
    return;
  }
  const seedStart = numberFromEnv('CC3D_FUZZ_SEED_START', DEFAULT_SEED_START);
  const seedCount = numberFromEnv('CC3D_FUZZ_SEEDS', DEFAULT_SEED_COUNT);
  const familyCount = numberFromEnv('CC3D_FUZZ_FAMILY_SEEDS', DEFAULT_FAMILY_SEED_COUNT);
  const base: Head = { format: REPORT_FORMAT, seedStart, seedCount, moves, modes: modesFromEnv(BASE_MODES) };
  const families: Head | null = familyCount === 0 ? null : { format: REPORT_FORMAT, seedStart: FAMILY_SEED_START, seedCount: familyCount, moves, modes: modesFromEnv(FUZZ_MODES) };
  const sets = [BASE_FILES, FAMILY_FILES];
  const outputs = sets.flatMap((files) => [files.json, files.summary, files.comparison]).map((file) => join(outDir, file));
  const baselinePath = process.env.CC3D_FUZZ_BASELINE;
  const baseline = readBaseline(baselinePath, outputs);
  const familyPath = baselinePath ? familiesBaselinePath(baselinePath, FAMILY_FILES.json, families !== null) : null;
  const familyBaseline = familyPath ? readBaseline(familyPath, outputs) : null;
  const notes = families ? [] : ['The families were not played (CC3D_FUZZ_FAMILY_SEEDS=0): they are not compared.'];
  // Nothing of an earlier run is left to be read as the result of this one.
  for (const path of [...outputs, shardPath(outDir, index), startedPath(outDir, index)]) rmSync(path, { force: true });
  if (!ofThisRun(join(outDir, MERGE_FILE))) rmSync(join(outDir, MERGE_FILE), { force: true });
  writeFileSync(startedPath(outDir, index), String(process.ppid), 'utf8');

  const own: Shard = { run: process.ppid, reports: playShard(index, base, families) };
  const path = shardPath(outDir, index);
  // Written whole and then renamed, so the other shard never reads half a file.
  writeFileSync(`${path}.part`, JSON.stringify(own), 'utf8');
  renameSync(`${path}.part`, path);
  await requireOtherShardsStarted(outDir, index);
  if (ofThisRun(join(outDir, MERGE_FILE))) return;
  const others = otherShards(outDir, index, headsOf(own.reports));
  if (others === null || !claimMerge(outDir)) return;
  const shards = [own.reports, ...others];
  const mergedBase = mergeSet(shards.map((shard) => shard.base), seedCount);
  const mergedFamilies = families
    ? mergeSet(shards.flatMap((shard) => shard.families ?? []), familyCount * FUZZ_FAMILIES.length)
    : null;
  for (let shard = 0; shard < SHARD_COUNT; shard++) {
    rmSync(shardPath(outDir, shard), { force: true });
    rmSync(startedPath(outDir, shard), { force: true });
  }
  const blocking = writeReport(outDir, BASE_FILES, mergedBase, baseline, gate, notes);
  if (mergedFamilies) blocking.push(...writeReport(outDir, FAMILY_FILES, mergedFamilies, familyBaseline, gate));
  expect(blocking, 'blocking differences against the baseline').toEqual([]);
}

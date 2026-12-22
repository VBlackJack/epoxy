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

/** Settings of the import mutation tool: every number of a run is named here. */

export const FORMATS = ['dat', 'ccl', 'dac', 'ccx', 'tws', 'c2m', 'c2g', 'xml', 'zip', 'json', 'har', 'xsb', 'sok'] as const;
export type Format = (typeof FORMATS)[number];

/** Seed of the sampling and of the random bytes. */
export const SEED = 0x1f2e3d4c;
/** A case past this is a hang (checked twice). */
export const HANG_LIMIT_MS = 5000;
/** A whole free folder, hundreds of levels, is compared undamaged: the hang limit of one file does not apply. */
export const FOLDER_LIMIT_MS = 180000;
/** A worker past this heap is a crash. */
export const WORKER_HEAP_MB = 700;
/** Files sampled per folder on top of the smallest, the median and the largest. */
export const EXTRA_SAMPLES = 2;
/** Ticks each changed level is played for. */
export const PLAY_TICKS = 20;
/** Changed levels of one case that are played (the first and the last ones). */
export const PLAYED_LEVELS_MAX = 6;

/** What the worker is asked to run. */
export interface WorkerRequest {
  readonly mode: 'mutate' | 'undamaged';
  readonly levelsDir: string;
  readonly format: Format;
  /** Position of the first case to run. */
  readonly start: number;
}

export type Verdict =
  // The mutation left the bytes as they were, so there was nothing to import: counted apart.
  | 'no change'
  | 'whole'
  | 'clear'
  | 'cancelled'
  | 'partial told'
  // The player is warned that part of the file was not read, with no number of lost levels.
  | 'told without a count'
  | 'undetectable loss'
  | 'SILENT LOSS'
  | 'CRASH'
  | 'HANG'
  | 'BROKEN PACK'
  | 'BAD MESSAGE';

export const FAILURES: readonly Verdict[] = ['SILENT LOSS', 'CRASH', 'HANG', 'BROKEN PACK', 'BAD MESSAGE'];

export interface CaseResult {
  readonly name: string;
  readonly mutation: string;
  readonly verdict: Verdict;
  /** A valid level came in whose content differs, with nothing the format could tell it by. */
  readonly changed: boolean;
  readonly expected: number;
  readonly imported: number;
  readonly told: number;
  readonly keys: readonly string[];
  readonly detail: string;
}

export type WorkerMessage =
  | { type: 'plan'; total: number }
  | { type: 'start'; index: number; name: string }
  | { type: 'result'; index: number; result: CaseResult }
  | { type: 'undamaged'; name: string; levels: string[] }
  | { type: 'done' };

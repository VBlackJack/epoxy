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

import { SeededRandom } from './Random';
import type { CompiledLevel } from './types';

/** Largest engine seed: the generators read it as an unsigned 32-bit integer (see SeededRandom). */
export const LEVEL_SEED_MAX = 0xffffffff;

/** The fields left out of the content hash: the id (scoped per import), the number (renumbered) and the seed itself. */
const SEED_EXCLUDED_FIELDS: ReadonlySet<string> = new Set(['id', 'number', 'seed']);

/** True for a stored level seed: an integer a 32-bit generator reads as it is. */
export function isLevelSeed(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= LEVEL_SEED_MAX;
}

/** The fields of the CC2 source record that name where a file came from (its place, its game), not what it holds. */
const CC2_PROVENANCE_FIELDS: ReadonlySet<string> = new Set(['file', 'order', 'sourceGame']);

/** JSON text with the keys of every object in code unit order, so equal content gives equal text on every engine. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((entry) => (entry === undefined ? 'null' : canonicalJson(entry))).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const parts = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
    return `{${parts.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * The seed of an imported level: a content hash of the compiled level that leaves the id, the number and any seed out, so
 * the same level bytes give the same seed on every import and every device, whatever id the import scopes them to.
 */
export function contentSeedOf(level: CompiledLevel): number {
  const content: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(level)) {
    if (!SEED_EXCLUDED_FIELDS.has(key)) content[key] = value;
  }
  // Where the source file sat (its name, its place in a folder, its game) is not part of the level.
  if (level.cc2 !== undefined) {
    content.cc2 = Object.fromEntries(Object.entries(level.cc2).filter(([key]) => !CC2_PROVENANCE_FIELDS.has(key)));
  }
  return SeededRandom.seedFromString(canonicalJson(content));
}

/** The level with its content seed: levels that already carry a valid one are returned as they are. */
export function withContentSeed(level: CompiledLevel): CompiledLevel {
  return isLevelSeed(level.seed) ? level : { ...level, seed: contentSeedOf(level) };
}

/** The seed an engine starts a level with when the caller gives none: the level seed, else a hash of its id. */
export function defaultLevelSeed(level: Pick<CompiledLevel, 'id' | 'seed'>): number {
  return isLevelSeed(level.seed) ? level.seed : SeededRandom.seedFromString(level.id);
}

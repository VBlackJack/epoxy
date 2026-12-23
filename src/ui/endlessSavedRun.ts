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

import { SEED_MAX_VALUE } from './proceduralPack';

/** The stored form of the endless run in progress, so that a reload brings the player back into it. */

/** Version of the stored form; a record of any other version is dropped. */
export const SAVED_RUN_FORMAT = 1;
/** Appended to the storage key of the endless resume point. */
export const SAVED_RUN_KEY_SUFFIX = '_run';
/** The level number that ends a generated level id. */
const LEVEL_ID_NUMBER = /_\d+$/;

export interface SavedEndlessRun {
  seed: number;
  /** Level of the run to start again. */
  levelNumber: number;
  /** Total score as the HUD showed it. */
  totalScore: number;
  generatorVersion: number;
  /** A level id of the run without its number: it changes when the same seed builds other levels. */
  contentKey: string;
}

export function contentKeyOf(levelId: string): string {
  return levelId.replace(LEVEL_ID_NUMBER, '');
}

export function serializeSavedRun(run: SavedEndlessRun): string {
  return JSON.stringify({ format: SAVED_RUN_FORMAT, ...run });
}

function isWholeNumber(value: unknown, min: number, max: number = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

/** The stored run; null when absent, damaged or written in another form. */
export function readSavedRun(raw: string | null): SavedEndlessRun | null {
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (parsed?.format !== SAVED_RUN_FORMAT) return null;
    const { seed, levelNumber, totalScore, generatorVersion, contentKey } = parsed;
    if (!isWholeNumber(seed, 0, SEED_MAX_VALUE)) return null;
    if (!isWholeNumber(levelNumber, 1) || !isWholeNumber(totalScore, 0) || !isWholeNumber(generatorVersion, 0)) return null;
    if (typeof contentKey !== 'string' || contentKey === '') return null;
    return { seed, levelNumber, totalScore, generatorVersion, contentKey };
  } catch {
    return null;
  }
}

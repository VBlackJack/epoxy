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

import { describe, expect, it } from 'vitest';
import { contentKeyOf, readSavedRun, SAVED_RUN_FORMAT, SavedEndlessRun, serializeSavedRun } from './endlessSavedRun';

const run: SavedEndlessRun = {
  seed: 4294967295,
  levelNumber: 12,
  totalScore: 5400,
  generatorVersion: 1,
  contentKey: 'endless_abc123_4294967295'
};

describe('stored endless run', () => {
  it('reads back what was written', () => {
    expect(readSavedRun(serializeSavedRun(run))).toEqual(run);
  });

  it('drops an absent or damaged record without an error', () => {
    for (const raw of [null, '', '{', 'null', '3', '"run"', '[]', '{}']) {
      expect(readSavedRun(raw), String(raw)).toBeNull();
    }
  });

  it('drops a record with an unknown value', () => {
    const bad: Partial<Record<keyof SavedEndlessRun, unknown>>[] = [
      { seed: -1 },
      { seed: 4294967296 },
      { levelNumber: 0 },
      { levelNumber: 1.5 },
      { totalScore: -1 },
      { totalScore: '10' },
      { generatorVersion: null },
      { contentKey: '' }
    ];
    for (const change of bad) {
      expect(readSavedRun(serializeSavedRun({ ...run, ...change } as SavedEndlessRun)), JSON.stringify(change)).toBeNull();
    }
  });

  it('drops a record of another format version', () => {
    expect(readSavedRun(JSON.stringify({ ...run, format: SAVED_RUN_FORMAT + 1 }))).toBeNull();
    expect(readSavedRun(JSON.stringify(run))).toBeNull();
  });

  it('keys a level id by everything but its level number', () => {
    expect(contentKeyOf('endless_abc123_77_12')).toBe('endless_abc123_77');
    expect(contentKeyOf('endless_abc123_77_13')).toBe(contentKeyOf('endless_abc123_77_1'));
    expect(contentKeyOf('endless_zzz999_77_12')).not.toBe(contentKeyOf('endless_abc123_77_12'));
  });
});

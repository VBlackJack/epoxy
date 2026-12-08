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
import { ConfigRegistry } from './ConfigRegistry';
import { ConfigLoadError, findImportZipConfigErrors } from './ConfigValidation';
import { createTestBundle } from '../test/loadTestConfigs';

describe('findImportZipConfigErrors', () => {
  const valid = { maxArchiveBytes: 1048576, maxEntries: 100, maxTotalUncompressedBytes: 2097152, maxCompressionRatio: 50 };

  it('accepts the shipped section', () => {
    expect(findImportZipConfigErrors(createTestBundle().game.import.zip)).toEqual([]);
    expect(findImportZipConfigErrors(valid)).toEqual([]);
  });

  it('requires the section: missing or not an object', () => {
    expect(findImportZipConfigErrors(undefined)).toEqual(['import.zip: not an object']);
    expect(findImportZipConfigErrors('x')).toEqual(['import.zip: not an object']);
    expect(findImportZipConfigErrors(null)).toEqual(['import.zip: not an object']);
  });

  it('names each limit that is not a positive integer', () => {
    expect(findImportZipConfigErrors({ ...valid, maxEntries: 0 })).toEqual(['import.zip.maxEntries: not a positive integer']);
    expect(findImportZipConfigErrors({ ...valid, maxCompressionRatio: 1.5, maxArchiveBytes: -1 })).toEqual([
      'import.zip.maxArchiveBytes: not a positive integer',
      'import.zip.maxCompressionRatio: not a positive integer'
    ]);
    expect(findImportZipConfigErrors({ maxArchiveBytes: 1 })).toEqual([
      'import.zip.maxEntries: not a positive integer',
      'import.zip.maxTotalUncompressedBytes: not a positive integer',
      'import.zip.maxCompressionRatio: not a positive integer'
    ]);
  });

  it('makes the config load fail when the section is absent', () => {
    const bundle = createTestBundle();
    delete (bundle.game.import as unknown as Record<string, unknown>).zip;
    expect(() => ConfigRegistry.applyConfigs(bundle)).toThrow(ConfigLoadError);
  });
});

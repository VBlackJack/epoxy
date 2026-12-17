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
import { createTestBundle } from '../test/loadTestConfigs';
import { findImportDatSetConfigErrors } from './ConfigValidation';

describe('findImportDatSetConfigErrors', () => {
  it('accepts the shipped import section', () => {
    expect(findImportDatSetConfigErrors(createTestBundle().game.import)).toEqual([]);
  });

  it('names each limit that is missing or not a positive integer', () => {
    expect(findImportDatSetConfigErrors(undefined)).toEqual(['import: not an object']);
    expect(findImportDatSetConfigErrors({ datSetChoiceMax: 0, dacMaxLines: 1.5 })).toEqual([
      'import.datSetChoiceMax: not a positive integer',
      'import.dacMaxLines: not a positive integer',
      'import.dacMaxLineChars: not a positive integer'
    ]);
  });
});

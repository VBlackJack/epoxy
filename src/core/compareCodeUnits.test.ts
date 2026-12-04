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
import { compareCodeUnits } from './compareCodeUnits';

describe('compareCodeUnits', () => {
  it('orders upper case before lower case', () => {
    expect(compareCodeUnits('B', 'a')).toBe(-1);
    expect(compareCodeUnits('a', 'B')).toBe(1);
  });

  it('orders the underscore against letters by code unit', () => {
    expect(compareCodeUnits('_', 'a')).toBe(-1);
    expect(compareCodeUnits('_', 'A')).toBe(1);
  });

  it('returns zero for equal strings', () => {
    expect(compareCodeUnits('floors_2', 'floors_2')).toBe(0);
    expect(compareCodeUnits('', '')).toBe(0);
  });

  it('keeps floors_2 and floors_02 distinct', () => {
    expect(compareCodeUnits('floors_2', 'floors_02')).toBe(1);
  });

  it('is antisymmetric', () => {
    const samples = ['', 'a', 'B', '_', 'floors_2', 'floors_02', 'z9'];
    for (const x of samples) {
      for (const y of samples) {
        expect(compareCodeUnits(x, y)).toBe(-compareCodeUnits(y, x) || 0);
      }
    }
  });
});

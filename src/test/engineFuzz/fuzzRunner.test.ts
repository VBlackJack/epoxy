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
import { violationShape } from './fuzzRunner';

const HASH = 'a1b2c3d4e5f6';

describe('violationShape', () => {
  it('strips a 12-hex hash so shrinking matches failures that carry one', () => {
    const first = violationShape(`state ${HASH} differs from ${HASH}`);
    const second = violationShape('state 0123456789ab differs from fedcba987654');
    expect(first).toBe('state # differs from #');
    expect(second).toBe(first);
  });

  it('cuts op serials and counts and keeps only the first violation', () => {
    expect(violationShape('op 17 broke rule 3; other 9')).toBe('op N broke rule N');
  });
});

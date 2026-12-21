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


import { beforeEach, describe, expect, it } from 'vitest';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { makeLevel } from '../test/packFixtures';
import { contentSeedOf } from './levelSeed';
import type { CompiledLevel } from './types';

describe('contentSeedOf and the CC2 provenance fields', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  const cc2: NonNullable<CompiledLevel['cc2']> = {
    v: 1,
    sha256: 'e'.repeat(64),
    file: 'a.c2m',
    order: 1,
    gridHash: 'h',
    coverage: { verdict: 'exact', lost: [], approx: [] }
  };

  it('gives the same seed with and without the source game', () => {
    const plain = { ...makeLevel('a'), cc2 };
    const marked = { ...makeLevel('a'), cc2: { ...cc2, sourceGame: 'cc1' as const } };
    expect(contentSeedOf(marked)).toBe(contentSeedOf(plain));
  });

  it('gives the same seed whatever the file name and place', () => {
    const plain = { ...makeLevel('a'), cc2 };
    expect(contentSeedOf({ ...plain, cc2: { ...cc2, file: 'b.c2m', order: 7 } })).toBe(contentSeedOf(plain));
  });
});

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
import { ConfigRegistry } from '../config/ConfigRegistry';
import { PACK_JSON_FORMAT, PACK_JSON_VERSION } from '../config/constants';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { makeLevel } from '../test/packFixtures';
import { parsePackJson } from './packJson';

const NOW = 7000;
const PACK_NAME = 'Dropped';
const EXPECTED_DROPPED = 1;

function fileWith(levels: unknown[]): string {
  return JSON.stringify({ format: PACK_JSON_FORMAT, version: PACK_JSON_VERSION, name: PACK_NAME, levels });
}

function parse(text: string) {
  return parsePackJson(text, ConfigRegistry.getLevelSizeBounds(), new Set<string>(), () => NOW);
}

describe('parsePackJson dropped count', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  it('reports one dropped level when one of two fails validation', () => {
    const result = parse(fileWith([makeLevel('good'), { id: 'bad' }]));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dropped).toBe(EXPECTED_DROPPED);
    expect(result.levels).toHaveLength(1);
  });

  it('leaves the field out when every level is valid', () => {
    const result = parse(fileWith([makeLevel('a'), makeLevel('b')]));
    expect(result.ok).toBe(true);
    expect('dropped' in result).toBe(false);
  });
});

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

import { beforeAll, describe, expect, it } from 'vitest';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { levelSizeBoundsOf } from '../config/ConfigValidation';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { parsePackJson, serializePack } from './packJson';

/** Strict parsing must keep every level the exporter writes: a drop here is a share link or pack that loses levels. */
describe('pack JSON round trip of the bundled packs', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('has bundled packs to check', () => {
    expect(ConfigRegistry.getAllPacks().filter((p) => p.levels.length > 0).length).toBeGreaterThan(0);
  });

  it('exports and strictly re-reads every bundled pack without dropping a level', () => {
    const bounds = levelSizeBoundsOf(ConfigRegistry.getGame().grid);
    const textLimits = ConfigRegistry.getGame().levelText;
    for (const pack of ConfigRegistry.getAllPacks()) {
      if (pack.levels.length === 0) continue;
      const text = serializePack(pack.name, pack.levels);
      const result = parsePackJson(text, bounds, new Set(), Date.now, undefined, textLimits);
      expect(result.ok, pack.id).toBe(true);
      if (!result.ok) continue;
      expect(result.dropped, pack.id).toBeUndefined();
      expect(result.levels, pack.id).toHaveLength(pack.levels.length);
    }
  });
});

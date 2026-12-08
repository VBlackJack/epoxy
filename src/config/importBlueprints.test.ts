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
import { ConfigRegistry } from './ConfigRegistry';
import { ImportLimitError } from './ConfigValidation';
import type { LevelBlueprint } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';

/** Characters added past the configured limit of a text field. */
const OVERSHOOT = 50;

function blueprint(overrides: Partial<LevelBlueprint> = {}): LevelBlueprint {
  return {
    id: 'import_level',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 100,
    chipsRequired: 0,
    playerStart: { x: 1, y: 1, dir: 'S' },
    entities: [],
    trapLinks: [],
    cloneLinks: [],
    ...overrides
  };
}

beforeEach(() => {
  loadTestConfigs();
});

describe('import.maxLevels', () => {
  it('is a positive integer in the game config', () => {
    const { maxLevels } = ConfigRegistry.getGame().import;
    expect(Number.isInteger(maxLevels) && maxLevels > 0).toBe(true);
  });

  it('refuses a list longer than the limit before compiling any of it', () => {
    const { maxLevels } = ConfigRegistry.getGame().import;
    // Entries that would throw if compiled: the refusal must come first.
    const poison = Array.from({ length: maxLevels + 1 }, () => ({}) as LevelBlueprint);
    expect(() => ConfigRegistry.compileImportedBlueprints(poison)).toThrow(ImportLimitError);
  });

  it('accepts a list of exactly the limit', () => {
    const { maxLevels } = ConfigRegistry.getGame().import;
    const list = Array.from({ length: maxLevels }, (_, i) => blueprint({ id: `l${i}`, number: i + 1 }));
    expect(ConfigRegistry.compileImportedBlueprints(list)).toHaveLength(maxLevels);
  });
});

describe('imported blueprint text and terrain', () => {
  it('cuts the text fields to the level text limits', () => {
    const limits = ConfigRegistry.getLevelTextLimits();
    const compiled = ConfigRegistry.compileImportedBlueprint(
      blueprint({
        customTitle: 'T'.repeat(limits.titleMaxLength + OVERSHOOT),
        customHint: 'H'.repeat(limits.hintMaxLength + OVERSHOOT),
        author: 'A'.repeat(limits.authorMaxLength + OVERSHOOT),
        password: 'P'.repeat(limits.passwordMaxLength + OVERSHOOT)
      })
    );
    expect(compiled.customTitle).toHaveLength(limits.titleMaxLength);
    expect(compiled.customHint).toHaveLength(limits.hintMaxLength);
    expect(compiled.author).toHaveLength(limits.authorMaxLength);
    expect(compiled.password).toHaveLength(limits.passwordMaxLength);
  });

  it('turns a non-string terrain cell into floor', () => {
    const terrain = [
      ['wall', 7, null],
      [{ id: 'wall' }, 'wall', ['wall']],
      ['floor', 'floor', 'floor']
    ] as unknown as string[][];
    const compiled = ConfigRegistry.compileImportedBlueprint(blueprint({ terrain }));
    expect(compiled.terrain).toEqual([
      ['wall', 'floor', 'floor'],
      ['floor', 'wall', 'floor'],
      ['floor', 'floor', 'floor']
    ]);
  });

  it('turns non-string item cells and terrain override ids into empty and ignored', () => {
    const terrain = [
      ['floor', 'floor', 'floor'],
      ['floor', 'floor', 'floor'],
      ['floor', 'floor', 'floor']
    ];
    const itemGrid = [
      [null, 5, 'chip'],
      [{}, '', null],
      [null, null, null]
    ] as unknown as (string | null)[][];
    const terrainOverrides = [{ x: 0, y: 0, id: 3 }, { x: 1, y: 0, id: 'wall' }] as unknown as LevelBlueprint['terrainOverrides'];
    const compiled = ConfigRegistry.compileImportedBlueprint(blueprint({ terrain, itemGrid, terrainOverrides }));
    expect(compiled.items[0]).toEqual([null, null, 'chip']);
    expect(compiled.items[1]).toEqual([null, null, null]);
    expect(compiled.terrain[0]).toEqual(['floor', 'wall', 'floor']);
  });

  it('a compiled level re-imported as bare JSON is unchanged', () => {
    const original = ConfigRegistry.compileBlueprint(
      blueprint({
        customTitle: 'My level',
        customHint: 'Push the block',
        author: 'Someone',
        terrain: [
          ['wall', 'wall', 'wall'],
          ['wall', 'floor', 'wall'],
          ['wall', 'wall', 'wall']
        ]
      })
    );
    // The export writes the compiled level as bare JSON; the import reads it back as a blueprint.
    const reread = JSON.parse(JSON.stringify(original)) as LevelBlueprint;
    const single = ConfigRegistry.compileImportedBlueprint(reread);
    const [listed] = ConfigRegistry.compileImportedBlueprints([reread]);
    expect(single).toEqual(original);
    expect(listed).toEqual(original);
  });
});

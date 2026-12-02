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
/** A migrated CC3D level keeps the level seed of the level it replaces. */

import { beforeEach, describe, expect, it } from 'vitest';
import { decodeCc3dFiles } from '../formats/Cc3dXmlCodec';
import { isLevelSeed } from '../core/levelSeed';
import type { CompiledLevel, LevelPack } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { migrateCc3dPack } from './cc3dMigration';

const CELL = 64;
const PLAYER_TYPE = 22;
const FISH_TYPE = 42;
const LEVEL_SEED = 123456789;

function levelXml(): string {
  const tiles = [
    { type: PLAYER_TYPE, x: 0, y: 0 },
    { type: FISH_TYPE, x: 2, y: 2 }
  ]
    .map(
      (t) =>
        `<tile image_index="${t.type}" x="${t.x * CELL}" y="${t.y * CELL}" direction="0" type="${t.type}"><attributes flags="0" editor_category="0" name="Seed" /></tile>`
    )
    .join('');
  return `<?xml version="1.0" encoding="utf-8"?><map name="Valid" author="A" width="5" height="5" background="0"><tiles>${tiles}</tiles></map>`;
}

function importedLevel(): CompiledLevel {
  const bytes = new TextEncoder().encode(levelXml()).buffer as ArrayBuffer;
  return decodeCc3dFiles([{ name: '1.xml', bytes }], 'Seed').levels[0];
}

function packOf(level: CompiledLevel): LevelPack {
  return { id: 'user_seed', name: 'Seed', builtIn: false, userCreated: true, levels: [level] };
}

describe('migrateCc3dPack and the level seed', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  it('carries the seed of a converted level', () => {
    const result = migrateCc3dPack(packOf({ ...importedLevel(), seed: LEVEL_SEED }));
    expect(result.converted).toBe(1);
    expect(result.pack.levels[0].seed).toBe(LEVEL_SEED);
  });

  it('leaves a level without a seed without one', () => {
    const source = importedLevel();
    const result = migrateCc3dPack(packOf({ ...source, seed: undefined }));
    expect(result.converted).toBe(1);
    expect(isLevelSeed(result.pack.levels[0].seed)).toBe(false);
    expect('seed' in result.pack.levels[0]).toBe(false);
  });
});

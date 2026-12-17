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

/** The decision shared by the CC3D import and the load-time migration: what stays on the CC3D engine, and that a reload never changes it. */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn(), playStep: vi.fn() }
}));

import * as Converter from '../core/cc3d/cc3dToEpoxy';
import type { CompiledLevel, LevelPack } from '../core/types';
import { decodeCc3dFiles } from '../formats/Cc3dXmlCodec';
import { replaySignature } from '../storage/replaySignature';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { convertImportedLevels, importCc3dSelection, type ImportableFile } from '../ui/cc3dImport';
import { convertOrKeepCc3dLevel, migrateCc3dPack } from './cc3dMigration';

const CELL = 64;
const PLAYER_TYPE = 22;
const FISH_TYPE = 42;
const MAX_BYTES = 1024;

const XML = `<?xml version="1.0" encoding="utf-8"?><map name="Valid" author="A" width="5" height="5" background="0"><tiles>${[
  { type: PLAYER_TYPE, x: 0, y: 0 },
  { type: FISH_TYPE, x: 2, y: 2 }
]
  .map(
    (t) =>
      `<tile image_index="${t.type}" x="${t.x * CELL}" y="${t.y * CELL}" direction="0" type="${t.type}"><attributes flags="0" editor_category="0" name="Stored" /></tile>`
  )
  .join('')}</tiles></map>`;
const BYTES = new TextEncoder().encode(XML).buffer as ArrayBuffer;

function file(name: string): ImportableFile {
  return { name, size: 1, arrayBuffer: async () => new TextEncoder().encode(XML).buffer as ArrayBuffer };
}

function decoded(count = 1): CompiledLevel[] {
  return decodeCc3dFiles(Array.from({ length: count }, (_, i) => ({ name: `${i + 1}.xml`, bytes: BYTES })), 'Pack').levels;
}

function packOf(levels: CompiledLevel[]): LevelPack {
  return { id: 'user_pack', name: 'Pack', builtIn: false, userCreated: true, levels };
}

/** Makes the converter report a lost mechanic for the levels `isLost` accepts, and throw for the ones `isThrowing` accepts. */
function mockConverter(isLost: (level: CompiledLevel) => boolean, isThrowing: (level: CompiledLevel) => boolean = () => false) {
  const real = Converter.convertCc3dLevel;
  return vi.spyOn(Converter, 'convertCc3dLevel').mockImplementation((source) => {
    if (isThrowing(source)) throw new Error('boom');
    const result = real(source);
    return isLost(source) ? { ...result, report: { ...result.report, lost: [{ key: 'test.lost', reason: 'lost' }] } } : result;
  });
}

beforeEach(() => {
  loadTestConfigs();
});

describe('convertOrKeepCc3dLevel', () => {
  it('converts a level whose report holds nothing lost', () => {
    expect(convertOrKeepCc3dLevel(decoded()[0]).kind).toBe('converted');
  });

  it('keeps a level whose report holds a lost mechanic', () => {
    const spy = mockConverter(() => true);
    const outcome = convertOrKeepCc3dLevel(decoded()[0]);
    spy.mockRestore();
    expect(outcome).toEqual({ kind: 'kept', reason: 'lost' });
  });

  it('keeps a level whose conversion throws', () => {
    const spy = mockConverter(() => false, () => true);
    const outcome = convertOrKeepCc3dLevel(decoded()[0]);
    spy.mockRestore();
    expect(outcome).toEqual({ kind: 'kept', reason: 'failed' });
  });
});

describe('import and migration take the same decision', () => {
  it('keeps the same levels on the CC3D engine in both paths', () => {
    const levels = decoded(3);
    const spy = mockConverter((l) => l.number === 2, (l) => l.number === 3);
    const imported = convertImportedLevels(levels).levels;
    const migrated = migrateCc3dPack(packOf(levels));
    spy.mockRestore();
    expect(imported.map((l) => l.ruleset)).toEqual(['epoxy', 'cc3d', 'cc3d']);
    expect(migrated.pack.levels.map((l) => l.ruleset)).toEqual(['epoxy', 'cc3d', 'cc3d']);
    expect(migrated.kept).toBe(2);
  });

  it('imports a pack even when every level throws', async () => {
    const spy = mockConverter(() => false, () => true);
    const result = await importCc3dSelection([file('1.xml'), file('2.xml')], MAX_BYTES, 'Pack');
    spy.mockRestore();
    expect(result.levels).toHaveLength(2);
    expect(result.levels.every((l) => l.ruleset === 'cc3d' && l.cc3d !== undefined)).toBe(true);
    expect(result.summary.failedLevels).toHaveLength(2);
  });

  it('keeps the engine and the replay signature of an imported level through a reload', async () => {
    const spy = mockConverter((l) => l.number === 2);
    const { levels } = await importCc3dSelection([file('1.xml'), file('2.xml')], MAX_BYTES, 'Pack');
    const reloaded = migrateCc3dPack(packOf(levels));
    spy.mockRestore();
    // The exact level is already an Epoxy level and the lost one is kept: the migration has nothing to convert.
    expect(reloaded.converted).toBe(0);
    expect(reloaded.pack.levels).toEqual(levels);
    expect(levels.map((l) => l.ruleset)).toEqual(['epoxy', 'cc3d']);
    levels.forEach((level, index) => {
      expect(reloaded.pack.levels[index].ruleset).toBe(level.ruleset);
      expect(replaySignature(reloaded.pack.levels[index])).toBe(replaySignature(level));
    });
  });
});

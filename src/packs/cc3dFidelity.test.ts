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


/** The fidelity of a converted CC3D level is read again from its stored source, and equals what the import counted. */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn(), playStep: vi.fn() }
}));

import * as Converter from '../core/cc3d/cc3dToEpoxy';
import type { CompiledLevel } from '../core/types';
import { decodeCc3dFiles } from '../formats/Cc3dXmlCodec';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { convertImportedLevels } from '../ui/cc3dImport';
import { cc3dFidelityOf, rememberCc3dFidelity } from './cc3dMigration';

const CELL = 64;
const PLAYER_TYPE = 22;
const FISH_TYPE = 42;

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

function decoded(count: number): CompiledLevel[] {
  return decodeCc3dFiles(Array.from({ length: count }, (_, i) => ({ name: `${i + 1}.xml`, bytes: BYTES })), 'Pack').levels;
}

/** Makes the converter report an approximated mechanic for the levels `isApprox` accepts. */
function mockApprox(isApprox: (level: CompiledLevel) => boolean) {
  const real = Converter.convertCc3dLevel;
  return vi.spyOn(Converter, 'convertCc3dLevel').mockImplementation((source) => {
    const result = real(source);
    return isApprox(source) ? { ...result, report: { ...result.report, approx: [{ key: 'test.approx', reason: 'close' }] } } : result;
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
  loadTestConfigs();
});

describe('cc3dFidelityOf', () => {
  it('is exact for a level whose report approximates nothing', () => {
    const [level] = convertImportedLevels(decoded(1)).levels;
    expect(cc3dFidelityOf(level)).toBe('exact');
  });

  it('is approx when the report holds an approximated mechanic', () => {
    mockApprox(() => true);
    const [level] = convertImportedLevels(decoded(1)).levels;
    expect(cc3dFidelityOf(level)).toBe('approx');
  });

  it('equals the verdict the import counted, level by level', () => {
    const source = decoded(5);
    const approximated = new Set(source.filter((_, index) => index % 2 === 1).map((level) => level.cc3d));
    mockApprox((level) => approximated.has(level.cc3d));
    const { levels, summary } = convertImportedLevels(source);
    const verdicts = levels.map(cc3dFidelityOf);
    expect(verdicts.filter((v) => v === 'exact')).toHaveLength(summary.exact);
    expect(verdicts.filter((v) => v === 'approx')).toHaveLength(summary.approx);
    expect(summary.approx).toBeGreaterThan(0);
    expect(summary.exact).toBeGreaterThan(0);
  });

  it('is null for a level that is not a converted CC3D level, and stored nowhere', () => {
    const [kept] = decoded(1);
    expect(cc3dFidelityOf(kept)).toBeNull();
    const [converted] = convertImportedLevels(decoded(1)).levels;
    expect(Object.keys(converted)).not.toContain('cc3dFidelity');
  });

  it('is lost when the source now converts with a lost mechanic or throws', () => {
    const [level] = convertImportedLevels(decoded(1)).levels;
    const real = Converter.convertCc3dLevel;
    vi.spyOn(Converter, 'convertCc3dLevel').mockImplementation((source) => {
      const result = real(source);
      return { ...result, report: { ...result.report, lost: [{ key: 'test.lost', reason: 'lost' }] } };
    });
    expect(cc3dFidelityOf({ ...level, cc3dSource: structuredClone(level.cc3dSource)! })).toBe('lost');
    vi.spyOn(Converter, 'convertCc3dLevel').mockImplementation(() => {
      throw new Error('boom');
    });
    expect(cc3dFidelityOf({ ...level, cc3dSource: structuredClone(level.cc3dSource)! })).toBe('lost');
  });

  it('costs no conversion after the import, which remembered its own verdict', () => {
    const { levels } = convertImportedLevels(decoded(2));
    const spy = vi.spyOn(Converter, 'convertCc3dLevel');
    expect(levels.map(cc3dFidelityOf)).toEqual(['exact', 'exact']);
    expect(spy).not.toHaveBeenCalled();
    const payload = structuredClone(levels[0].cc3dSource)!;
    rememberCc3dFidelity(payload, 'approx');
    expect(cc3dFidelityOf({ ...levels[0], cc3dSource: payload })).toBe('approx');
    expect(spy).not.toHaveBeenCalled();
  });

  it('converts a payload once, however often it is asked', () => {
    const [imported] = convertImportedLevels(decoded(1)).levels;
    // A payload read back from storage is a new object: the import's remembered verdict does not apply to it.
    const level = { ...imported, cc3dSource: structuredClone(imported.cc3dSource)! };
    const spy = vi.spyOn(Converter, 'convertCc3dLevel');
    cc3dFidelityOf(level);
    cc3dFidelityOf(level);
    cc3dFidelityOf({ ...level });
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

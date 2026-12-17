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

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../i18n/I18nManager', () => ({
  t: (key: string, params?: Record<string, unknown>) => (params ? `${key}|${JSON.stringify(params)}` : key)
}));
vi.mock('./choiceDialog', () => ({ choiceDialog: vi.fn(() => Promise.resolve(null)) }));

import { ConfigRegistry } from '../config/ConfigRegistry';
import { DatCodec } from '../formats/DatCodec';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { buildTestLevel } from '../test/buildTestLevel';
import { bytesOf } from '../test/zipFixtures';
import type { CompiledLevel } from '../core/types';
import { choiceDialog } from './choiceDialog';
import { decodeCompanionText, planDatSet, type ReadDac } from './datSetImport';
import { handleImportedFiles, type PackImportHost } from './packImport';

const LEVEL_ROWS = ['#####', '#@..#', '#####'];
const SECOND_LEVEL_NUMBER = 2;
const PGCHIP_MAGIC = 0x0003aaac;
const UNKNOWN_MAGIC = 0x12345678;
const HEADER_BYTES = 6;
const LATIN1_E_ACUTE = 0xe9;

/** A two level .dat made on the spot: level one without an author, level two with one. */
function datBytes(seedTitle = 'Room'): Uint8Array {
  const first = { ...buildTestLevel(LEVEL_ROWS), number: 1, customTitle: `${seedTitle} 1` };
  const second = { ...buildTestLevel(LEVEL_ROWS), number: SECOND_LEVEL_NUMBER, customTitle: `${seedTitle} 2`, author: 'Original' };
  return DatCodec.encodeLevels([first, second]);
}

function headerBytes(magic: number): Uint8Array {
  const bytes = new Uint8Array(HEADER_BYTES);
  new DataView(bytes.buffer).setUint32(0, magic, true);
  return bytes;
}

const file = (name: string, content: Uint8Array | string): File =>
  new File([(typeof content === 'string' ? bytesOf(content) : content).slice().buffer as ArrayBuffer], name);

const dac = (target: string, extra = ''): string => `file = ${target}\n${extra}`;
const CCX = '<levelset author="Ada" description="A set" copyright="(c) Someone"><level number="1" author="Bob"/><level number="2" author="Cy"/></levelset>';

describe('handleImportedFiles with a dat set', () => {
  beforeEach(() => {
    loadTestConfigs();
    vi.mocked(choiceDialog).mockClear();
    vi.mocked(choiceDialog).mockImplementation(() => Promise.resolve(null));
  });

  function hostOf() {
    return {
      showStatus: vi.fn<(message: string) => void>(),
      finishPackImport: vi.fn<PackImportHost['finishPackImport']>(() => Promise.resolve()),
      tryImportPackFile: vi.fn<PackImportHost['tryImportPackFile']>(() => Promise.resolve(false))
    } satisfies PackImportHost;
  }

  const levelsOf = (host: ReturnType<typeof hostOf>): CompiledLevel[] => host.finishPackImport.mock.calls[0][1];

  it('imports the .dat a .dac names, under the .dat stem, without asking', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [file('Set.DAT', datBytes()), file('set.dac', dac('SET.dat'))]);
    expect(host.showStatus).not.toHaveBeenCalled();
    expect(vi.mocked(choiceDialog)).not.toHaveBeenCalled();
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(host.finishPackImport.mock.calls[0][0]).toBe('Set');
    expect(levelsOf(host)).toHaveLength(2);
  });

  it('gives the pack the author and description of a .ccx, and a level its author only where the .dat has none', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [file('Set.dat', datBytes()), file('Set.ccx', CCX)]);
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(host.finishPackImport.mock.calls[0][4]).toEqual({ author: 'Ada', description: 'A set\n(c) Someone' });
    const levels = levelsOf(host);
    expect(levels[0].author).toBe('Bob');
    expect(levels[1].author).toBe('Original');
  });

  it('takes the only .ccx whatever its name, and ignores a .ccx that does not read', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [file('Set.dat', datBytes()), file('other.ccx', CCX)]);
    expect(host.finishPackImport.mock.calls[0][4]).toMatchObject({ author: 'Ada' });
    const broken = hostOf();
    await handleImportedFiles(broken, [file('Set.dat', datBytes()), file('Set.ccx', '<levelset')]);
    expect(broken.finishPackImport).toHaveBeenCalledTimes(1);
    expect(broken.finishPackImport.mock.calls[0][4]).toEqual({});
    expect(String(vi.mocked(choiceDialog).mock.calls.at(-1)?.[0].message)).toContain('app.packs.dat_set.report.unreadable.label');
  });

  it('does not let a .ccx change the seed of a level (D1)', async () => {
    const plain = hostOf();
    await handleImportedFiles(plain, [file('Set.dat', datBytes()), file('set.dac', dac('Set.dat'))]);
    const withCcx = hostOf();
    await handleImportedFiles(withCcx, [file('Set.dat', datBytes()), file('Set.ccx', CCX)]);
    const seeds = (host: ReturnType<typeof hostOf>): Array<number | undefined> => levelsOf(host).map((level) => level.seed);
    expect(seeds(plain).every((seed) => typeof seed === 'number')).toBe(true);
    expect(seeds(withCcx)).toEqual(seeds(plain));
    expect(levelsOf(withCcx)[0].author).toBe('Bob');
    expect(levelsOf(plain)[0].author).toBeUndefined();
  });

  it('reads the author of a .ccx saved as windows-1252 (D9)', async () => {
    const host = hostOf();
    const latin1 = new Uint8Array([...bytesOf('<levelset author="Jos'), LATIN1_E_ACUTE, ...bytesOf('"/>')]);
    await handleImportedFiles(host, [file('Set.dat', datBytes()), file('Set.ccx', latin1)]);
    expect(host.finishPackImport.mock.calls[0][4]).toEqual({ author: 'José' });
  });

  it('asks which pack to import when two .dat files come without a .dac, and imports the one picked', async () => {
    vi.mocked(choiceDialog).mockImplementationOnce(() => Promise.resolve('1'));
    const host = hostOf();
    await handleImportedFiles(host, [file('One.dat', datBytes('One')), file('Two.dat', datBytes('Two'))]);
    const request = vi.mocked(choiceDialog).mock.calls[0][0];
    expect(request.options.map((option) => option.label)).toEqual(['One.dat', 'Two.dat']);
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(host.finishPackImport.mock.calls[0][0]).toBe('Two');
    expect(levelsOf(host)[0].customTitle).toBe('Two 1');
  });

  it('does not give the only .ccx to a pack it is not named for when several packs were on offer', async () => {
    vi.mocked(choiceDialog).mockImplementationOnce(() => Promise.resolve('1'));
    const host = hostOf();
    await handleImportedFiles(host, [file('one.dat', datBytes('One')), file('two.dat', datBytes('Two')), file('one.ccx', CCX)]);
    expect(host.finishPackImport.mock.calls[0][0]).toBe('two');
    expect(host.finishPackImport.mock.calls[0][4]).toEqual({});
    expect(levelsOf(host)[0].author).toBeUndefined();
  });

  it('ignores a .ccx over the size limit and says so', async () => {
    const host = hostOf();
    const huge = new Uint8Array(ConfigRegistry.getGame().import.maxFileBytes + 1);
    await handleImportedFiles(host, [file('Set.dat', datBytes()), file('Set.ccx', huge)]);
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(host.finishPackImport.mock.calls[0][4]).toEqual({});
    expect(String(vi.mocked(choiceDialog).mock.calls.at(-1)?.[0].message)).toContain('app.packs.dat_set.report.unreadable.label');
  });

  it('answers companions with no level file or .dac with a lone message', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [file('a.ccx', CCX), file('b.tws', 'x')]);
    expect(host.showStatus).toHaveBeenCalledWith('app.packs.dat_set.error.lone_ccx.label');
  });

  it('imports nothing when the player cancels the choice', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [file('One.dat', datBytes('One')), file('Two.dat', datBytes('Two'))]);
    expect(vi.mocked(choiceDialog)).toHaveBeenCalledTimes(1);
    expect(host.finishPackImport).not.toHaveBeenCalled();
    expect(host.showStatus).not.toHaveBeenCalled();
  });

  it('lists the .dat a .dac names first, then the others', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [file('A.dat', datBytes('A')), file('B.dat', datBytes('B')), file('x.dac', dac('b.DAT'))]);
    const labels = vi.mocked(choiceDialog).mock.calls[0][0].options.map((option) => option.label);
    expect(labels).toEqual(['B.dat', 'A.dat']);
  });

  it('refuses more packs than the choice can list', async () => {
    const host = hostOf();
    const many = Array.from({ length: 13 }, (_, i) => file(`P${i}.dat`, datBytes()));
    await handleImportedFiles(host, many);
    expect(String(host.showStatus.mock.calls[0][0])).toContain('app.packs.dat_set.error.too_many_packs.label');
    expect(vi.mocked(choiceDialog)).not.toHaveBeenCalled();
  });

  it('answers a lone .dac, .ccx or .tws with its own message', async () => {
    for (const [name, key] of [
      ['set.dac', 'lone_dac'],
      ['set.ccx', 'lone_ccx'],
      ['set.tws', 'lone_tws']
    ]) {
      const host = hostOf();
      await handleImportedFiles(host, [file(name, name.endsWith('.dac') ? 'no file line here' : 'x')]);
      expect(host.showStatus).toHaveBeenCalledWith(`app.packs.dat_set.error.${key}.label`);
      expect(host.finishPackImport).not.toHaveBeenCalled();
    }
  });

  it('names the .dat a .dac asks for when it is not in the selection', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [file('set.dac', dac('Ghost.dat')), file('set.ccx', CCX)]);
    expect(host.showStatus).toHaveBeenCalledWith('app.packs.dat_set.error.dac_missing_dat.label|{"name":"Ghost.dat"}');
    expect(host.finishPackImport).not.toHaveBeenCalled();
  });

  it('imports the .dat that is there and reports a .dac that names an absent one', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [file('Set.dat', datBytes()), file('set.dac', dac('Ghost.dat'))]);
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(String(vi.mocked(choiceDialog).mock.calls.at(-1)?.[0].message)).toContain('app.packs.dat_set.report.dac_missing_dat.label');
  });

  it('reports a set made for the MS rules, and a solution file that cannot be loaded', async () => {
    const host = hostOf();
    host.finishPackImport.mockImplementation((name, levels) => Promise.resolve({ id: 'pack_set', name, builtIn: false, levels }));
    await handleImportedFiles(host, [file('Set.dat', datBytes()), file('set.dac', dac('Set.dat', 'ruleset = ms\n')), file('Set.tws', 'x')]);
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    const message = String(vi.mocked(choiceDialog).mock.calls.at(-1)?.[0].message);
    expect(message).toContain('app.packs.dat_set.report.ms_rules.label');
    expect(message).toContain('app.packs.dat_set.report.tws_refused.label');
    expect(message).not.toContain('app.packs.dat_set.report.tws_ignored.label');
  });

  it('treats a .dac whose file name holds a folder as unreadable, and goes on', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [file('Set.dat', datBytes()), file('set.dac', dac('../Set.dat'))]);
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(String(vi.mocked(choiceDialog).mock.calls.at(-1)?.[0].message)).toContain('app.packs.dat_set.report.unreadable.label');
  });
});

describe('pack headers', () => {
  beforeEach(() => {
    loadTestConfigs();
    vi.mocked(choiceDialog).mockClear();
  });

  function hostOf() {
    return {
      showStatus: vi.fn<(message: string) => void>(),
      finishPackImport: vi.fn<PackImportHost['finishPackImport']>(() => Promise.resolve()),
      tryImportPackFile: vi.fn<PackImportHost['tryImportPackFile']>(() => Promise.resolve(false))
    } satisfies PackImportHost;
  }

  it('answers the 0x0003AAAC header with its own message', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [file('ice.dat', headerBytes(PGCHIP_MAGIC))]);
    expect(host.showStatus).toHaveBeenCalledWith('app.packs.dat_header.pgchip.label|{"magic":"0x0003AAAC"}');
    expect(host.finishPackImport).not.toHaveBeenCalled();
  });

  it('answers any other header with the unknown header message', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [file('odd.dat', headerBytes(UNKNOWN_MAGIC))]);
    expect(host.showStatus).toHaveBeenCalledWith('app.packs.dat_header.unknown.label|{"magic":"0x12345678"}');
  });

  it('answers the same way inside a dat set', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [file('ice.dat', headerBytes(PGCHIP_MAGIC)), file('ice.dac', dac('ice.dat'))]);
    expect(host.showStatus).toHaveBeenCalledWith('app.packs.dat_header.pgchip.label|{"magic":"0x0003AAAC"}');
  });
});

describe('planDatSet', () => {
  const read = (name: string, target: string): ReadDac => ({ name, result: { ok: true, config: { file: target } } });

  it('keeps one choice per .dat a .dac names, then the unnamed ones, and lists absent targets', () => {
    const plan = planDatSet(['a.dat', 'B.dat', 'c.ccl'], [read('1.dac', 'b.dat'), read('2.dac', 'B.DAT'), read('3.dac', 'gone.dat')]);
    expect(plan.choices.map((choice) => choice.levelIndex)).toEqual([1, 0, 2]);
    expect(plan.choices[0].dac?.name).toBe('1.dac');
    expect(plan.missing).toEqual([{ dacName: '3.dac', target: 'gone.dat' }]);
  });

  it('offers both level files of the same name that a .dac names, none dropped', () => {
    const plan = planDatSet(['a.dat', 'a.dat', 'b.dat'], [read('x.dac', 'A.DAT')]);
    expect(plan.choices.map((choice) => choice.levelIndex)).toEqual([0, 1, 2]);
    expect(plan.choices[1].dac?.name).toBe('x.dac');
  });

  it('sets aside a .dac that did not read', () => {
    const plan = planDatSet(['a.dat'], [{ name: 'bad.dac', result: { ok: false, error: 'missing_file' } }]);
    expect(plan.choices).toHaveLength(1);
    expect(plan.unreadable.map((entry) => entry.name)).toEqual(['bad.dac']);
  });
});

describe('decodeCompanionText', () => {
  it('reads UTF-8, drops a byte order mark, and falls back to windows-1252', () => {
    const utf8 = new Uint8Array([0xef, 0xbb, 0xbf, ...bytesOf('caf'), 0xc3, 0xa9]);
    expect(decodeCompanionText(utf8.buffer as ArrayBuffer)).toBe('café');
    const latin1 = new Uint8Array([...bytesOf('caf'), LATIN1_E_ACUTE]);
    expect(decodeCompanionText(latin1.buffer as ArrayBuffer)).toBe('café');
  });
});

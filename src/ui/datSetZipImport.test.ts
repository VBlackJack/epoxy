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

import { DatCodec } from '../formats/DatCodec';
import { buildTestLevel } from '../test/buildTestLevel';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { buildZip, bytesOf, nodeInflater, zipSource, type FixtureEntry } from '../test/zipFixtures';
import { choiceDialog } from './choiceDialog';
import { handleImportedFiles, type PackImportHost } from './packImport';
import { expandZipFile, extractChosenZipEntry, type ZipImportLimits } from './zipImport';

const KIB = 1024;
const LIMITS: ZipImportLimits = {
  maxArchiveBytes: 64 * KIB * KIB,
  maxEntries: 100,
  maxTotalUncompressedBytes: 64 * KIB * KIB,
  maxCompressionRatio: 200,
  maxFileBytes: 4 * KIB * KIB,
  datSet: { maxFileBytes: 4 * KIB * KIB, choiceMax: 3, dac: { maxLines: 64, maxLineChars: 256 } }
};
const LEVEL_ROWS = ['#####', '#@..#', '#####'];
const CCX = '<levelset author="Ada" description="A set"><level number="1" author="Bob"/></levelset>';

function datBytes(title: string): Uint8Array {
  return DatCodec.encodeLevels([{ ...buildTestLevel(LEVEL_ROWS), number: 1, customTitle: title }]);
}

const entry = (name: string, data: Uint8Array | string): FixtureEntry => ({ name, data: typeof data === 'string' ? bytesOf(data) : data });

function expand(entries: FixtureEntry[], name = 'Pack.zip', limits: Partial<ZipImportLimits> = {}) {
  return expandZipFile(zipSource(name, buildZip(entries)), { ...LIMITS, ...limits }, nodeInflater);
}

describe('expandZipFile with a dat set', () => {
  beforeEach(() => loadTestConfigs());

  it('returns the .dat with its companions from nested folders, and ignores the other files', async () => {
    const result = await expand([
      entry('Pack/Set/chips.dat', datBytes('One')),
      entry('Pack/Set/chips.dac', 'file = CHIPS.DAT\nruleset = lynx\n'),
      entry('Pack/Notes/chips.ccx', CCX),
      entry('Pack/Solutions/chips.tws', 'x'),
      entry('Pack/readme.txt', 'hello')
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.group).toBe('single');
    expect(result.packName).toBe('Pack');
    expect(result.files.map((f) => f.name)).toEqual(['chips.dat', 'chips.dac', 'chips.ccx', 'chips.tws']);
    expect(result.report.entries.find((e) => e.path.endsWith('readme.txt'))?.outcome).toBe('ignored');
  });

  it('asks for a choice when several .dat files could import, and inflates none of them yet', async () => {
    const result = await expand([entry('a/one.dat', datBytes('One')), entry('b/two.dat', datBytes('Two')), entry('one.ccx', CCX)]);
    expect(result.ok).toBe(false);
    if (result.ok || result.error !== 'needs_choice') throw new Error('expected needs_choice');
    expect(result.candidates.map((c) => c.label)).toEqual(['one.dat', 'two.dat']);
    const outcomes = Object.fromEntries(result.report.entries.map((e) => [e.path, e.outcome]));
    expect(outcomes['a/one.dat']).toBe('ignored');
    expect(outcomes['b/two.dat']).toBe('ignored');
    expect(outcomes['one.ccx']).toBe('routed');
  });

  it('extracts only the entry chosen, and reports the others ignored', async () => {
    const result = await expand([entry('one.dat', datBytes('One')), entry('two.dat', datBytes('Two')), entry('two.ccx', CCX)]);
    if (result.ok || result.error !== 'needs_choice') throw new Error('expected needs_choice');
    const chosen = await extractChosenZipEntry(result.pending, 1);
    expect(chosen.ok).toBe(true);
    if (!chosen.ok) return;
    expect(chosen.files.map((f) => f.name)).toEqual(['two.dat', 'two.ccx']);
    const outcomes = Object.fromEntries(chosen.report.entries.map((e) => [e.path, e.outcome]));
    expect(outcomes['one.dat']).toBe('ignored');
    expect(outcomes['two.dat']).toBe('routed');
  });

  it('lists the .dat a .dac names before the others, and drops a .dac that names another pack from the chosen one', async () => {
    const result = await expand([
      entry('a.dat', datBytes('A')),
      entry('b.dat', datBytes('B')),
      entry('b.dac', 'file = b.dat\n'),
      entry('a.dac', 'file = a.dat\n')
    ]);
    if (result.ok || result.error !== 'needs_choice') throw new Error('expected needs_choice');
    expect(result.candidates.map((c) => c.label)).toEqual(['b.dat', 'a.dat']);
    const chosen = await extractChosenZipEntry(result.pending, 0);
    if (!chosen.ok) throw new Error('expected ok');
    expect(chosen.files.map((f) => f.name)).toEqual(['b.dat', 'b.dac']);
  });

  it('tells two .dat of the same name apart by their path', async () => {
    const result = await expand([entry('x/same.dat', datBytes('X')), entry('y/same.dat', datBytes('Y'))]);
    if (result.ok || result.error !== 'needs_choice') throw new Error('expected needs_choice');
    expect(result.candidates.map((c) => c.label)).toEqual(['x/same.dat', 'y/same.dat']);
  });

  it('refuses more packs than the choice can list', async () => {
    const result = await expand(['a', 'b', 'c', 'd'].map((n) => entry(`${n}.dat`, datBytes(n))));
    expect(result).toMatchObject({ ok: false, error: 'too_many_packs', count: 4 });
  });

  it('inflates only the solutions of the chosen pack, and reports a .dac left out as ignored', async () => {
    const result = await expand([
      entry('a.dat', datBytes('A')),
      entry('b.dat', datBytes('B')),
      entry('a.dac', 'file = a.dat\n'),
      entry('b.dac', 'file = b.dat\n'),
      entry('a.tws', 'solution bytes')
    ]);
    if (result.ok || result.error !== 'needs_choice') throw new Error('expected needs_choice');
    const chosen = await extractChosenZipEntry(result.pending, 0);
    if (!chosen.ok) throw new Error('expected ok');
    const outcomes = Object.fromEntries(chosen.report.entries.map((e) => [e.path, e.outcome]));
    expect(outcomes['a.tws']).toBe('routed');
    expect(outcomes['b.dac']).toBe('ignored');
    expect(outcomes['a.dac']).toBe('routed');
    const tws = chosen.files.find((f) => f.name === 'a.tws');
    expect(tws?.size).toBe('solution bytes'.length);
  });

  it('inflates a solution file of a single-pack archive, and leaves the solutions of another pack unread', async () => {
    const only = await expand([entry('Sol/a.dat', datBytes('A')), entry('Sol/anything.tws', 'sol')]);
    if (!only.ok) throw new Error('expected ok');
    expect(only.files.find((f) => f.name === 'anything.tws')?.size).toBe('sol'.length);

    const several = await expand([entry('a.dat', datBytes('A')), entry('b.dat', datBytes('B')), entry('a.tws', 'aa'), entry('b.tws', 'bbb'), entry('z.tws', 'z')]);
    if (several.ok || several.error !== 'needs_choice') throw new Error('expected needs_choice');
    const chosen = await extractChosenZipEntry(several.pending, 1);
    if (!chosen.ok) throw new Error('expected ok');
    expect(chosen.files.filter((f) => f.name.endsWith('.tws')).map((f) => [f.name, f.size])).toEqual([['b.tws', 3]]);
    const outcomes = Object.fromEntries(chosen.report.entries.map((e) => [e.path, e.outcome]));
    expect(outcomes).toMatchObject({ 'a.tws': 'ignored', 'b.tws': 'routed', 'z.tws': 'ignored' });
  });

  it('refuses a solution file over the solution file limit, and still imports the pack', async () => {
    const result = await expand([entry('a.dat', datBytes('A')), entry('a.tws', 'solution bytes')], 'Pack.zip', { twsMaxFileBytes: 4 });
    if (!result.ok) throw new Error('expected ok');
    expect(result.files.map((f) => f.name)).toEqual(['a.dat']);
    expect(result.report.entries.find((e) => e.path === 'a.tws')).toMatchObject({ outcome: 'refused', reason: 'too_large' });
  });

  it('keeps an unreadable .dac and one naming an absent .dat after a choice, so the report can name them', async () => {
    const result = await expand([
      entry('a.dat', datBytes('A')),
      entry('b.dat', datBytes('B')),
      entry('bad.dac', 'nothing useful'),
      entry('ghost.dac', 'file = ghost.dat')
    ]);
    if (result.ok || result.error !== 'needs_choice') throw new Error('expected needs_choice');
    const chosen = await extractChosenZipEntry(result.pending, 1);
    if (!chosen.ok) throw new Error('expected ok');
    expect(chosen.files.map((f) => f.name)).toEqual(['b.dat', 'bad.dac', 'ghost.dac']);
  });

  it('answers an index out of range, and a second extraction, with no_levels', async () => {
    const result = await expand([entry('one.dat', datBytes('One')), entry('two.dat', datBytes('Two'))]);
    if (result.ok || result.error !== 'needs_choice') throw new Error('expected needs_choice');
    expect(await extractChosenZipEntry(result.pending, 2)).toMatchObject({ ok: false, error: 'no_levels' });
    expect(await extractChosenZipEntry(result.pending, -1)).toMatchObject({ ok: false, error: 'no_levels' });
    expect((await extractChosenZipEntry(result.pending, 0)).ok).toBe(true);
    expect(await extractChosenZipEntry(result.pending, 1)).toMatchObject({ ok: false, error: 'no_levels' });
  });

  it('passes on only the .ccx of the chosen pack, and reports the others ignored', async () => {
    const entries = [entry('one.dat', datBytes('One')), entry('two.dat', datBytes('Two')), entry('one.ccx', CCX)];
    const result = await expand(entries);
    if (result.ok || result.error !== 'needs_choice') throw new Error('expected needs_choice');
    const second = await extractChosenZipEntry(result.pending, 1);
    if (!second.ok) throw new Error('expected ok');
    expect(second.files.map((f) => f.name)).toEqual(['two.dat']);
    expect(second.report.entries.find((e) => e.path === 'one.ccx')?.outcome).toBe('ignored');
    const again = await expand(entries);
    if (again.ok || again.error !== 'needs_choice') throw new Error('expected needs_choice');
    const first = await extractChosenZipEntry(again.pending, 0);
    if (!first.ok) throw new Error('expected ok');
    expect(first.files.map((f) => f.name)).toEqual(['one.dat', 'one.ccx']);
  });

  it('puts the companions back to ignored when there are too many packs', async () => {
    const result = await expand([...['a', 'b', 'c', 'd'].map((n) => entry(`${n}.dat`, datBytes(n))), entry('a.dac', 'file = a.dat'), entry('a.ccx', CCX)]);
    if (result.ok || result.error !== 'too_many_packs' || !result.report) throw new Error('expected too_many_packs');
    expect(result.report.counts.routed).toBe(0);
  });

  it('finds no level in an archive of companions only', async () => {
    const result = await expand([entry('set.dac', 'file = a.dat'), entry('set.ccx', CCX)]);
    expect(result).toMatchObject({ ok: false, error: 'no_levels' });
  });
});

describe('handleImportedFiles with an archive holding a dat set', () => {
  beforeEach(() => {
    loadTestConfigs();
    vi.mocked(choiceDialog).mockReset();
    vi.mocked(choiceDialog).mockImplementation(() => Promise.resolve(null));
  });

  function hostOf() {
    return {
      showStatus: vi.fn<(message: string) => void>(),
      finishPackImport: vi.fn<PackImportHost['finishPackImport']>(() => Promise.resolve()),
      tryImportPackFile: vi.fn<PackImportHost['tryImportPackFile']>(() => Promise.resolve(false))
    } satisfies PackImportHost;
  }

  const zipFile = (name: string, entries: FixtureEntry[]): File => new File([buildZip(entries).slice().buffer], name);

  it('imports the .dat with the author of its .ccx, under the archive name', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [
      zipFile('My Pack.zip', [entry('deep/er/chips.dat', datBytes('One')), entry('deep/chips.dac', 'file = chips.dat'), entry('chips.ccx', CCX)])
    ]);
    expect(host.showStatus).not.toHaveBeenCalled();
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(host.finishPackImport.mock.calls[0][0]).toBe('My Pack');
    expect(host.finishPackImport.mock.calls[0][4]).toEqual({ author: 'Ada', description: 'A set' });
    expect(host.finishPackImport.mock.calls[0][1][0].author).toBe('Bob');
  });

  it('gives a .ccx of another pack no part in the metadata of the pack picked', async () => {
    vi.mocked(choiceDialog).mockImplementationOnce(() => Promise.resolve('1'));
    const host = hostOf();
    await handleImportedFiles(host, [zipFile('Many.zip', [entry('one.dat', datBytes('One')), entry('two.dat', datBytes('Two')), entry('one.ccx', CCX)])]);
    expect(host.finishPackImport.mock.calls[0][4]).toBeUndefined();
    expect(host.finishPackImport.mock.calls[0][1][0].author).toBeUndefined();
  });

  it('asks which pack to import and imports the one chosen', async () => {
    vi.mocked(choiceDialog).mockImplementationOnce(() => Promise.resolve('1'));
    const host = hostOf();
    await handleImportedFiles(host, [zipFile('Many.zip', [entry('one.dat', datBytes('One')), entry('two.dat', datBytes('Two'))])]);
    expect(vi.mocked(choiceDialog).mock.calls[0][0].options.map((o) => o.label)).toEqual(['one.dat', 'two.dat']);
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(host.finishPackImport.mock.calls[0][0]).toBe('two');
    expect(host.finishPackImport.mock.calls[0][1][0].customTitle).toBe('Two');
  });

  it('imports nothing when the player cancels the choice', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [zipFile('Many.zip', [entry('one.dat', datBytes('One')), entry('two.dat', datBytes('Two'))])]);
    expect(host.finishPackImport).not.toHaveBeenCalled();
    expect(host.showStatus).not.toHaveBeenCalled();
  });
});

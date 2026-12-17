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
import { buildZip, bytesOf, nodeInflater, zipSource, type FixtureEntry } from '../test/zipFixtures';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { choiceDialog } from './choiceDialog';
import { handleImportedFiles, type PackImportHost } from './packImport';
import {
  chooseZipGroup,
  expandZipFile,
  isZipFileName,
  normalizeZipPath,
  zipGroupOfName,
  zipReportLines,
  ZIP_REPORT_REFUSED_LISTED_MAX,
  type ZipImportLimits
} from './zipImport';

const KIB = 1024;
const LIMITS: ZipImportLimits = {
  maxArchiveBytes: 64 * KIB * KIB,
  maxEntries: 100,
  maxTotalUncompressedBytes: 64 * KIB * KIB,
  maxCompressionRatio: 200,
  maxFileBytes: 4 * KIB * KIB,
  datSet: { maxFileBytes: 4 * KIB * KIB, choiceMax: 3, dac: { maxLines: 64, maxLineChars: 256 } }
};
const XSB_PUZZLE = 'Title: Tiny\n######\n#@$.-#\n######\n';
const BOMB_BYTES = 5 * KIB * KIB;

function expand(entries: FixtureEntry[], name = 'pack.zip', limits: Partial<ZipImportLimits> = {}) {
  return expandZipFile(zipSource(name, buildZip(entries)), { ...LIMITS, ...limits }, nodeInflater);
}

const text = (name: string, content = 'x'): FixtureEntry => ({ name, data: bytesOf(content) });

describe('normalizeZipPath', () => {
  it('uses forward slashes and drops leading slashes, drive prefixes, dot and empty segments', () => {
    expect(normalizeZipPath('a\\b\\c.c2m')).toBe('a/b/c.c2m');
    expect(normalizeZipPath('/abs/level.c2m')).toBe('abs/level.c2m');
    expect(normalizeZipPath('C:\\dir\\level.c2m')).toBe('dir/level.c2m');
    expect(normalizeZipPath('./a//b/./c.c2m')).toBe('a/b/c.c2m');
  });

  it('refuses a parent segment, a NUL character and a path without a name', () => {
    expect(normalizeZipPath('../evil.c2m')).toBeNull();
    expect(normalizeZipPath('a/../../evil.c2m')).toBeNull();
    expect(normalizeZipPath('a/b\u0000.c2m')).toBeNull();
    expect(normalizeZipPath('')).toBeNull();
    expect(normalizeZipPath('/')).toBeNull();
    expect(normalizeZipPath('./.')).toBeNull();
  });
});

describe('group choice', () => {
  it('names the group of a file name', () => {
    expect(zipGroupOfName('level.C2M')).toBe('cc2');
    expect(zipGroupOfName('set.c2g')).toBe('cc2');
    expect(zipGroupOfName('level.xml')).toBe('cc3d');
    expect(zipGroupOfName('floors_1.json')).toBe('diggy');
    expect(zipGroupOfName('floors.har')).toBe('diggy');
    expect(zipGroupOfName('chips.dat')).toBe('single');
    expect(zipGroupOfName('pack.json')).toBe('single');
    expect(zipGroupOfName('puzzles.xsb')).toBe('single');
    expect(zipGroupOfName('readme.txt')).toBeNull();
    expect(zipGroupOfName('replay.tws')).toBe('companion');
    expect(zipGroupOfName('set.DAC')).toBe('companion');
    expect(zipGroupOfName('set.ccx')).toBe('companion');
    expect(isZipFileName('PACK.ZIP')).toBe(true);
    expect(isZipFileName('pack.zip.txt')).toBe(false);
  });

  it('prefers CC2, then CC3D, then Diggy floors, then exactly one single-format file', () => {
    const counts = (cc2: number, cc3d: number, diggy: number, single: number) => ({ cc2, cc3d, diggy, single });
    expect(chooseZipGroup(counts(1, 2, 3, 4))).toBe('cc2');
    expect(chooseZipGroup(counts(0, 2, 3, 4))).toBe('cc3d');
    expect(chooseZipGroup(counts(0, 0, 3, 0))).toBe('diggy');
    expect(chooseZipGroup(counts(0, 0, 0, 1))).toBe('single');
    expect(chooseZipGroup(counts(0, 0, 0, 2))).toBe('several_files');
    expect(chooseZipGroup(counts(0, 0, 2, 1))).toBe('mixed_formats');
    expect(chooseZipGroup(counts(0, 0, 0, 0))).toBe('no_levels');
  });
});

describe('expandZipFile', () => {
  it('imports the CC2 group and reports every other entry', async () => {
    const result = await expand([
      text('Pack/one.c2m'),
      text('Pack/two.c2m'),
      text('Pack/set.c2g'),
      text('Pack/index.html'),
      text('Pack/style.css'),
      text('Pack/notes.txt'),
      text('Pack/extra.dat'),
      text('Pack/__MACOSX/x.c2m'),
      text('Pack/._one.c2m')
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.group).toBe('cc2');
    expect(result.files.map((f) => f.name)).toEqual(['one.c2m', 'two.c2m', 'set.c2g']);
    expect(result.report.counts).toEqual({ routed: 3, ignored: 4, junk: 2, refused: 0 });
    const byPath = new Map(result.report.entries.map((e) => [e.path, e.outcome]));
    expect(byPath.get('Pack/extra.dat')).toBe('ignored');
    expect(byPath.get('Pack/._one.c2m')).toBe('junk');
  });

  it('sets the relative path only for entries that have a folder, and names the pack after the archive', async () => {
    const result = await expand([text('top.c2m'), text('sub/deep.c2m')], 'My Levels.zip');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.packName).toBe('My Levels');
    const [top, deep] = result.files;
    expect(top.webkitRelativePath).toBeUndefined();
    expect(top.name).toBe('top.c2m');
    expect(deep.webkitRelativePath).toBe('sub/deep.c2m');
    expect(deep.name).toBe('deep.c2m');
    expect(new TextDecoder().decode(await deep.arrayBuffer())).toBe('x');
    expect(await deep.text()).toBe('x');
    expect(deep.size).toBe(1);
  });

  it('keeps the first of two entries with the same normalised path', async () => {
    const result = await expand([text('a/one.c2m', 'first'), text('a\\one.c2m', 'second'), text('two.c2m')]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.files).toHaveLength(2);
    expect(await result.files[0].text()).toBe('first');
    expect(result.report.entries.filter((e) => e.reason === 'duplicate')).toHaveLength(1);
  });

  it('refuses an entry whose path leaves the archive', async () => {
    const result = await expand([text('../escape.c2m'), text('ok.c2m')]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.files.map((f) => f.name)).toEqual(['ok.c2m']);
    expect(result.report.entries[0]).toMatchObject({ outcome: 'refused', reason: 'path' });
  });

  it('chooses CC3D over the single formats, and ignores the files of the other groups', async () => {
    const result = await expand([text('a.xml'), text('b.xml'), text('chips.dat'), text('levels.c2m')]);
    expect(result.ok && result.group).toBe('cc2');
    const cc3d = await expand([text('a.xml'), text('b.xml'), text('chips.dat')]);
    expect(cc3d.ok && cc3d.group).toBe('cc3d');
    if (cc3d.ok) expect(cc3d.report.entries.find((e) => e.path === 'chips.dat')?.outcome).toBe('ignored');
  });

  it('imports Diggy floors together and a lone single-format file by itself', async () => {
    const diggy = await expand([text('floors_1.json'), text('floors_2.json'), text('readme.txt')]);
    expect(diggy.ok && diggy.group).toBe('diggy');
    const single = await expand([text('puzzles.xsb'), text('readme.txt')]);
    expect(single.ok && single.group).toBe('single');
  });

  it('refuses Diggy floors mixed with single-format files with its own reason', async () => {
    const mixed = await expand([text('floors_1.json'), text('chips.dat')]);
    expect(mixed).toMatchObject({ ok: false, error: 'mixed_formats' });
  });

  it('refuses several single-format files with their count, and an archive with no level', async () => {
    const several = await expand([text('a.dat'), text('b.xsb'), text('c.json')]);
    expect(several).toMatchObject({ ok: false, error: 'several_files', count: 3 });
    const none = await expand([text('readme.txt'), text('pic.png')]);
    expect(none).toMatchObject({ ok: false, error: 'no_levels' });
  });

  it('reports the reason of each refused entry and keeps importing the others', async () => {
    const result = await expand([
      text('good.c2m', 'good'),
      { name: 'bomb.c2m', data: new Uint8Array(BOMB_BYTES) },
      { name: 'secret.c2m', data: bytesOf('s'), flags: 1 },
      { name: 'weird.c2m', data: bytesOf('w'), method: 14, rawData: bytesOf('w') },
      { name: 'bad.c2m', data: bytesOf('b'), declaredCrc: 5 }
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.files.map((f) => f.name)).toEqual(['good.c2m']);
    const reasons = Object.fromEntries(result.report.entries.map((e) => [e.path, e.reason]));
    expect(reasons).toMatchObject({ 'bomb.c2m': 'ratio', 'secret.c2m': 'encrypted', 'weird.c2m': 'method', 'bad.c2m': 'crc' });
  });

  it('refuses an archive over the size limit before reading it, and one without an inflater', async () => {
    const zip = buildZip([text('a.c2m')]);
    const read = vi.fn(() => Promise.resolve(zip.slice().buffer));
    const big = await expandZipFile({ name: 'a.zip', size: zip.length, arrayBuffer: read }, { ...LIMITS, maxArchiveBytes: zip.length - 1 }, nodeInflater);
    expect(big).toMatchObject({ ok: false, error: 'archive_too_large' });
    expect(read).not.toHaveBeenCalled();
    const bare = await expandZipFile(zipSource('a.zip', zip), LIMITS, undefined);
    expect(bare).toMatchObject({ ok: false, error: 'unsupported' });
  });

  it('refuses a file that is not an archive and too many entries', async () => {
    const junk = await expandZipFile(zipSource('a.zip', bytesOf('plain text, not a zip file')), LIMITS, nodeInflater);
    expect(junk).toMatchObject({ ok: false, error: 'not_zip' });
    const many = await expand([text('a.c2m'), text('b.c2m')], 'a.zip', { maxEntries: 1 });
    expect(many).toMatchObject({ ok: false, error: 'too_many_entries' });
  });

  it('stops inflating once the archive total is passed', async () => {
    const one = new Uint8Array(100);
    const result = await expand([{ name: 'a.c2m', data: one }, { name: 'b.c2m', data: one }], 'a.zip', {
      maxTotalUncompressedBytes: 150,
      maxCompressionRatio: 1_000_000
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.files).toHaveLength(1);
    expect(result.report.entries[1]).toMatchObject({ outcome: 'refused', reason: 'total' });
  });
});

describe('zipReportLines', () => {
  it('counts the outcomes, tallies ignored files by extension and names refused entries up to the cap', async () => {
    const entries: FixtureEntry[] = [text('a.c2m'), text('p.html'), text('q.html'), text('s.css'), text('._j.c2m')];
    for (let i = 0; i <= ZIP_REPORT_REFUSED_LISTED_MAX; i++) entries.push({ name: `e${i}.c2m`, data: bytesOf('e'), flags: 1 });
    const result = await expand(entries);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const lines = zipReportLines(result.report);
    expect(lines[0]).toContain('app.packs.zip.report.summary.label');
    expect(lines[0]).toContain(`"refused":${ZIP_REPORT_REFUSED_LISTED_MAX + 1}`);
    expect(lines[1]).toContain('.html 2, .css 1');
    expect(lines.filter((l) => l.includes('refused_item'))).toHaveLength(ZIP_REPORT_REFUSED_LISTED_MAX);
    expect(lines.filter((l) => l.includes('refused_item'))[0]).toContain('app.packs.zip.reason.encrypted.label');
    expect(lines[lines.length - 1]).toContain('app.packs.zip.report.refused_more.label|{"count":1}');
  });
});

describe('handleImportedFiles with an archive', () => {
  beforeEach(() => {
    loadTestConfigs();
    vi.mocked(choiceDialog).mockClear();
  });

  function hostOf() {
    return {
      showStatus: vi.fn<(message: string) => void | Promise<void>>(),
      finishPackImport: vi.fn<PackImportHost['finishPackImport']>(() => Promise.resolve()),
      tryImportPackFile: vi.fn<PackImportHost['tryImportPackFile']>(() => Promise.resolve(false))
    } satisfies PackImportHost;
  }

  function zipFile(name: string, entries: FixtureEntry[]): File {
    return new File([buildZip(entries).slice().buffer], name);
  }

  it('imports a single-format level file under the archive name, then shows the report', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [zipFile('Tiny Puzzles.zip', [{ name: 'inner/puzzles.xsb', data: bytesOf(XSB_PUZZLE) }, text('readme.txt')])]);
    expect(ConfigRegistry.getGame().import.zip.maxEntries).toBeGreaterThan(0);
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(host.finishPackImport.mock.calls[0][0]).toBe('Tiny Puzzles');
    expect(vi.mocked(choiceDialog)).toHaveBeenCalledTimes(1);
  });

  it('ignores a companion file picked with the archive', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [zipFile('Tiny.zip', [{ name: 'puzzles.xsb', data: bytesOf(XSB_PUZZLE) }]), new File(['x'], '._Tiny.zip')]);
    expect(host.showStatus).not.toHaveBeenCalled();
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
  });

  it('shows no imported report when the import itself failed and nothing was refused', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [zipFile('Bad.zip', [{ name: 'puzzles.xsb', data: bytesOf('not a puzzle') }])]);
    expect(host.finishPackImport).not.toHaveBeenCalled();
    expect(vi.mocked(choiceDialog)).not.toHaveBeenCalled();
  });

  it('folds a refused archive and its refused entries into one status, awaited before anything else opens', async () => {
    const host = hostOf();
    let settled = false;
    host.showStatus.mockImplementation(async () => {
      await Promise.resolve();
      expect(vi.mocked(choiceDialog)).not.toHaveBeenCalled();
      settled = true;
    });
    await handleImportedFiles(host, [zipFile('mixed.zip', [text('readme.txt'), text('../evil.xsb')])]);
    expect(host.showStatus).toHaveBeenCalledTimes(1);
    expect(String(host.showStatus.mock.calls[0][0])).toContain('app.packs.zip.report.refused_item.label');
    expect(settled).toBe(true);
    expect(vi.mocked(choiceDialog)).not.toHaveBeenCalled();
    expect(host.finishPackImport).not.toHaveBeenCalled();
  });

  it('refuses an archive picked together with other files', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [zipFile('a.zip', [text('a.c2m')]), new File(['x'], 'b.dat')]);
    expect(host.showStatus).toHaveBeenCalledWith('app.packs.zip.error.with_other_files.label');
    expect(host.finishPackImport).not.toHaveBeenCalled();
  });

  it('says so when the archive holds no level', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [zipFile('docs.zip', [text('readme.txt')])]);
    expect(host.showStatus).toHaveBeenCalledTimes(1);
    expect(String(host.showStatus.mock.calls[0][0])).toContain('app.packs.zip.error.no_levels.label');
    expect(host.finishPackImport).not.toHaveBeenCalled();
  });
});

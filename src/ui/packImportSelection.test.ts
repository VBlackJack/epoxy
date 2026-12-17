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

import { c2mFileBytes, makeMap, player } from '../formats/cc2TestMaps';
import { DatCodec } from '../formats/DatCodec';
import { buildTestLevel } from '../test/buildTestLevel';
import { buildZip, bytesOf, type FixtureEntry } from '../test/zipFixtures';
import { loadTestConfigs } from '../test/loadTestConfigs';
import type { ImportFileLike } from './cc3dImport';
import { choiceDialog } from './choiceDialog';
import { handleImportedFiles, type PackImportHost } from './packImport';

const NO_RECOGNIZED_KEY = 'app.packs.import_no_recognized_files.label';
const MIXED_KEY = 'app.packs.import_mixed_formats.label';
const IGNORED_ARGUMENT_INDEX = 5;
const LEVEL_ROWS = ['#####', '#@..#', '#####'];
const XSB_PUZZLE = 'Title: Tiny\n######\n#@$.-#\n######\n';

function fileOf(path: string, bytes: Uint8Array | string): ImportFileLike {
  const data = typeof bytes === 'string' ? bytesOf(bytes) : bytes;
  const name = path.slice(path.lastIndexOf('/') + 1);
  return {
    name,
    size: data.length,
    ...(path.includes('/') ? { webkitRelativePath: path } : {}),
    arrayBuffer: () => Promise.resolve(data.slice().buffer as ArrayBuffer),
    text: () => Promise.resolve(new TextDecoder().decode(data))
  };
}

const c2m = (path: string): ImportFileLike => fileOf(path, c2mFileBytes(makeMap(4, 3, [player(1, 1)]), 'Level'));
const dat = (path: string): ImportFileLike => fileOf(path, DatCodec.encodeLevels([{ ...buildTestLevel(LEVEL_ROWS), number: 1 }]));

function hostOf() {
  return {
    showStatus: vi.fn<(message: string) => void | Promise<void>>(),
    finishPackImport: vi.fn<PackImportHost['finishPackImport']>(() => Promise.resolve()),
    tryImportPackFile: vi.fn<PackImportHost['tryImportPackFile']>(() => Promise.resolve(false))
  } satisfies PackImportHost;
}

describe('a selection that holds more than level files', () => {
  beforeEach(() => {
    loadTestConfigs();
    vi.mocked(choiceDialog).mockClear();
  });

  it('imports the CC2 pack and leaves a readme out, counting it', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [c2m('a.c2m'), fileOf('game.c2g', 'game "G"\n'), fileOf('readme.txt', 'hi')]);
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(host.finishPackImport.mock.calls[0][1]).toHaveLength(1);
    expect(host.finishPackImport.mock.calls[0][IGNORED_ARGUMENT_INDEX]).toBe(1);
  });

  it('imports a dat set and leaves a readme out', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [dat('pack.dat'), fileOf('pack.dac', 'file = pack.dat\n'), fileOf('readme.txt', 'hi')]);
    expect(host.showStatus).not.toHaveBeenCalled();
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(host.finishPackImport.mock.calls[0][IGNORED_ARGUMENT_INDEX]).toBe(1);
  });

  it('passes no count when every file was a level file', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [dat('pack.dat')]);
    expect(host.finishPackImport.mock.calls[0]).toHaveLength(4);
  });

  it('says no level file was recognized when nothing is left', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [fileOf('readme.txt', 'hi')]);
    expect(String(host.showStatus.mock.calls[0][0])).toContain(NO_RECOGNIZED_KEY);
    expect(host.finishPackImport).not.toHaveBeenCalled();
  });

  it('gives a real mix of formats its own message', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [dat('a.dat'), c2m('a.c2m')]);
    expect(host.showStatus).toHaveBeenCalledWith(MIXED_KEY);
    expect(host.finishPackImport).not.toHaveBeenCalled();
  });
});

describe('files that are not level files beside a pack file or an archive', () => {
  beforeEach(() => {
    loadTestConfigs();
    vi.mocked(choiceDialog).mockClear();
  });

  it('hands the count of left-out files to the pack file import', async () => {
    const host = hostOf();
    host.tryImportPackFile.mockResolvedValue(true);
    await handleImportedFiles(host, [fileOf('pack.json', '{}'), fileOf('readme.txt', 'hi')]);
    expect(host.tryImportPackFile).toHaveBeenCalledWith('{}', 1);
  });

  it('imports an archive that comes with a readme', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [
      fileOf('Tiny.zip', buildZip([{ name: 'puzzles.xsb', data: bytesOf(XSB_PUZZLE) }])),
      fileOf('readme.txt', 'hi')
    ]);
    expect(host.showStatus).not.toHaveBeenCalled();
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
  });

  it('still refuses an archive beside a level file', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [fileOf('Tiny.zip', buildZip([])), dat('a.dat')]);
    expect(host.showStatus).toHaveBeenCalledWith('app.packs.zip.error.with_other_files.label');
  });
});

describe('a folder', () => {
  beforeEach(() => {
    loadTestConfigs();
    vi.mocked(choiceDialog).mockClear();
  });

  it('imports its CC2 group even when it also holds a .dat, and names the pack after the folder', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [c2m('Pack/a.c2m'), c2m('Pack/b.c2m'), dat('Pack/old.dat'), fileOf('Pack/readme.txt', 'hi')], { folder: true });
    expect(host.showStatus).not.toHaveBeenCalled();
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(host.finishPackImport.mock.calls[0][0]).toBe('Pack');
    expect(host.finishPackImport.mock.calls[0][IGNORED_ARGUMENT_INDEX]).toBe(2);
  });

  it('imports a dat set with its solutions and leaves its readme out', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [dat('P/set.dat'), fileOf('P/set.tws', 'x'), fileOf('P/readme.txt', 'hi')], { folder: true });
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(host.finishPackImport.mock.calls[0][IGNORED_ARGUMENT_INDEX]).toBe(1);
  });

  it('answers a folder with no level file with the neutral message', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [fileOf('P/readme.txt', 'hi'), fileOf('P/cover.png', 'x')], { folder: true });
    expect(String(host.showStatus.mock.calls[0][0])).toContain(NO_RECOGNIZED_KEY);
  });
});

describe('an archive report', () => {
  beforeEach(() => {
    loadTestConfigs();
    vi.mocked(choiceDialog).mockClear();
  });

  const zipOf = (name: string, entries: FixtureEntry[]): ImportFileLike => fileOf(name, buildZip(entries));

  it('is skipped when every entry was imported', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [zipOf('Tiny.zip', [{ name: 'puzzles.xsb', data: bytesOf(XSB_PUZZLE) }])]);
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(vi.mocked(choiceDialog)).not.toHaveBeenCalled();
  });

  it('is shown when an entry was left out', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [
      zipOf('Tiny.zip', [{ name: 'puzzles.xsb', data: bytesOf(XSB_PUZZLE) }, { name: 'readme.txt', data: bytesOf('hi') }])
    ]);
    expect(vi.mocked(choiceDialog)).toHaveBeenCalledTimes(1);
  });
});

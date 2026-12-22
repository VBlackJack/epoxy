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
import { bytesOf, buildZip } from '../test/zipFixtures';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { t } from '../i18n/I18nManager';
import { handleImportedFiles, type PackImportHost } from './packImport';
import type { ImportFileLike } from './cc3dImport';

/** Damaged files that once crashed the importer, imported part of a file as the whole of it, or said nothing. */

function fileOf(name: string, text: string): ImportFileLike {
  const bytes = new TextEncoder().encode(text);
  return { name, size: bytes.length, arrayBuffer: () => Promise.resolve(bytes.slice().buffer), text: () => Promise.resolve(text) };
}

const LEVEL = { number: 1, playerStart: { x: 1, y: 1 }, rows: ['#####', '#   #', '#####', '#####', '#####'] };

let host: {
  showStatus: ReturnType<typeof vi.fn<(message: string) => void>>;
  finishPackImport: ReturnType<typeof vi.fn<PackImportHost['finishPackImport']>>;
  tryImportPackFile: ReturnType<typeof vi.fn<PackImportHost['tryImportPackFile']>>;
};

beforeEach(() => {
  loadTestConfigs();
  host = {
    showStatus: vi.fn<(message: string) => void>(),
    finishPackImport: vi.fn<PackImportHost['finishPackImport']>(() => Promise.resolve()),
    tryImportPackFile: vi.fn<PackImportHost['tryImportPackFile']>(() => Promise.resolve(false))
  };
});

describe('a JSON file with a null where a record belongs', () => {
  it.each([
    ['a level of a list', JSON.stringify([LEVEL, null]), '#2'],
    ['a level of a pack', JSON.stringify({ levels: [null] }), '#1'],
    ['an entity', JSON.stringify([{ ...LEVEL, id: 'room', entities: [null] }]), 'room'],
    ['an item', JSON.stringify([{ ...LEVEL, id: 'room', items: [null] }]), 'room'],
    ['a trap link', JSON.stringify([{ ...LEVEL, id: 'room', trapLinks: [null] }]), 'room'],
    ['a terrain override', JSON.stringify([{ ...LEVEL, id: 'room', terrainOverrides: [null] }]), 'room']
  ])('names the level that cannot be read when it is %s', async (_where, text, id) => {
    await handleImportedFiles(host, [fileOf('broken.json', text)]);
    expect(host.showStatus).toHaveBeenCalledWith(t('app.packs.invalid_level_error.label', { id }));
    expect(host.finishPackImport).not.toHaveBeenCalled();
  });

  it('still imports a level whose lists hold records', async () => {
    await handleImportedFiles(host, [fileOf('good.json', JSON.stringify([LEVEL]))]);
    expect(host.showStatus).not.toHaveBeenCalled();
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
  });
});

describe('a JSON file that holds no level', () => {
  it.each([
    ['an empty list', '[]'],
    ['a pack with an empty list', '{"levels":[]}'],
    ['a bare null', 'null'],
    ['a number', '12'],
    ['an object that is no level', '{"levels":{"a":1}}']
  ])('imports no pack and says so for %s', async (_what, text) => {
    await handleImportedFiles(host, [fileOf('empty.json', text)]);
    expect(host.finishPackImport).not.toHaveBeenCalled();
    expect(host.showStatus).toHaveBeenCalledTimes(1);
    expect(host.showStatus.mock.calls[0][0]).toContain(t('app.packs.import_error.label'));
  });
});

describe('a selection made only of macOS companion files', () => {
  it('says that no level file was picked', async () => {
    await handleImportedFiles(host, [fileOf('._rooms.json', 'junk')]);
    expect(host.showStatus).toHaveBeenCalledTimes(1);
    expect(host.showStatus.mock.calls[0][0]).toContain(t('app.packs.import_no_recognized_files.label'));
  });

  it('stays quiet for an empty selection', async () => {
    await handleImportedFiles(host, []);
    expect(host.showStatus).not.toHaveBeenCalled();
  });
});

describe('an archive whose end record lists fewer entries than its directory holds', () => {
  it('is refused instead of importing the entries it lists', async () => {
    const level = bytesOf('#####\n#@$.#\n#####\n');
    const bytes = buildZip([
      { name: 'one.xsb', data: level },
      { name: 'readme.txt', data: bytesOf('hello') }
    ]);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // Entries on this disk and in total, both 8 and 10 bytes into the 22 byte end record.
    view.setUint16(bytes.length - 14, 1, true);
    view.setUint16(bytes.length - 12, 1, true);
    const file: ImportFileLike = { name: 'rooms.zip', size: bytes.length, arrayBuffer: () => Promise.resolve(bytes.slice().buffer), text: () => Promise.resolve('') };
    await handleImportedFiles(host, [file]);
    expect(host.finishPackImport).not.toHaveBeenCalled();
    expect(host.showStatus).toHaveBeenCalledWith(t('app.packs.zip.error.invalid.label'));
  });
});

describe('a game script that is not text', () => {
  it('is reported unreadable instead of read as a script with no map', async () => {
    await handleImportedFiles(host, [fileOf('game.c2g', 'CC2M\u0000\u0000\u0002')]);
    expect(host.showStatus).toHaveBeenCalledWith(t('cc2.import.error.unreadable'));
  });
});

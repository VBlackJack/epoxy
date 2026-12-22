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
import { ConfigRegistry } from '../config/ConfigRegistry';
import type { LevelBlueprint } from '../core/types';
import { EditorFileImport, type EditorFileImportHost } from '../editor/editorFileImport';
import { c2mFileBytes, makeMap, player } from '../formats/cc2TestMaps';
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
    ['a terrain override', JSON.stringify([{ ...LEVEL, id: 'room', terrainOverrides: [null] }]), 'room'],
    ['a clone link', JSON.stringify([{ ...LEVEL, id: 'room', cloneLinks: [null] }]), 'room']
  ])('names the level that cannot be read when it is %s', async (_where, text, id) => {
    await handleImportedFiles(host, [fileOf('broken.json', text)]);
    expect(host.showStatus).toHaveBeenCalledWith(t('app.packs.unreadable_level_error.label', { id }));
    expect(host.finishPackImport).not.toHaveBeenCalled();
  });

  it('still imports a level whose lists hold records', async () => {
    const level = { ...LEVEL, entities: [{ type: 'block', x: 2, y: 1 }], items: [{ id: 'key_red', x: 3, y: 1 }] };
    await handleImportedFiles(host, [fileOf('good.json', JSON.stringify([level]))]);
    expect(host.showStatus).not.toHaveBeenCalled();
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    const [imported] = host.finishPackImport.mock.calls[0][1];
    expect(imported.entities.map((entity) => [entity.type, entity.x, entity.y])).toEqual([['block', 2, 1]]);
    expect(imported.items[1][3]).toBe('key_red');
  });

  it('imports a lone level document', async () => {
    await handleImportedFiles(host, [fileOf('room.json', JSON.stringify(LEVEL))]);
    expect(host.showStatus).not.toHaveBeenCalled();
    expect(host.finishPackImport.mock.calls[0][1]).toHaveLength(1);
  });

  it.each([
    ['two levels', [{ ...LEVEL, id: '#1' }, { ...LEVEL, id: '#2', number: 2 }]],
    ['one level', [{ ...LEVEL, id: '#1' }]]
  ])('imports %s whose id looks like a place in the list', async (_what, levels) => {
    await handleImportedFiles(host, [fileOf('ids.json', JSON.stringify(levels))]);
    expect(host.showStatus).not.toHaveBeenCalled();
    expect(host.finishPackImport.mock.calls[0][1]).toHaveLength(levels.length);
  });
});

describe('what is said of a level that is refused', () => {
  it('says a level with no start on the grid has no player start', async () => {
    await handleImportedFiles(host, [fileOf('start.json', JSON.stringify([{ ...LEVEL, id: 'room', playerStart: { x: 99, y: 1 } }]))]);
    expect(host.showStatus).toHaveBeenCalledWith(t('app.packs.invalid_level_error.label', { id: 'room' }));
  });

  it('says a level whose number is no number cannot be read', async () => {
    await handleImportedFiles(host, [fileOf('number.json', JSON.stringify([{ ...LEVEL, id: 'room', number: 'one' }]))]);
    expect(host.showStatus).toHaveBeenCalledWith(t('app.packs.unreadable_level_error.label', { id: 'room' }));
  });

  it.each([
    ['holds a null', { ...LEVEL, id: 'room', entities: [null] }, 'app.packs.unreadable_level_error.label'],
    ['has no start on the grid', { ...LEVEL, id: 'room', playerStart: { x: 99, y: 1 } }, 'editor.palette.status.invalid_level.label']
  ])('tells the editor the same when the level %s', async (_what, level, key) => {
    const editor: EditorFileImportHost = {
      setStatusText: vi.fn(),
      notify: vi.fn(),
      importAsPack: vi.fn(),
      confirmDiscardIfDirty: vi.fn(),
      loadCompiledLevel: vi.fn()
    };
    await new EditorFileImport(editor).importFile(fileOf('room.json', JSON.stringify(level)) as File);
    expect(editor.setStatusText).toHaveBeenCalledWith(t(key, { id: 'room' }));
    expect(editor.notify).toHaveBeenCalledWith(t(key, { id: 'room' }));
  });
});

describe('a list of a level that is no list', () => {
  it.each([
    ['terrain is a number', { terrain: 5 }],
    ['rows is a text', { rows: '#####' }],
    ['rows is a number', { rows: 5 }],
    ['entities is an object', { entities: {} }],
    ['items is a number', { items: 3 }],
    ['a terrain row is null', { terrain: [null] }],
    ['a row is null', { rows: ['#####', null] }],
    ['a row has no length', { rows: ['#####', 7] }]
  ])('refuses an imported level whose %s', async (_what, fields) => {
    await handleImportedFiles(host, [fileOf('lists.json', JSON.stringify([{ ...LEVEL, id: 'room', ...fields }]))]);
    expect(host.showStatus).toHaveBeenCalledWith(t('app.packs.unreadable_level_error.label', { id: 'room' }));
    expect(host.finishPackImport).not.toHaveBeenCalled();
  });

  it.each([
    ['a number', 5],
    ['a text', 'text'],
    ['a list with a null', [null]]
  ])('imports whole a level with a terrain and rows that are %s, which are not read', async (_what, rows) => {
    const terrain = [
      ['wall', 'wall', 'wall'],
      ['wall', 'floor', 'wall'],
      ['wall', 'wall', 'wall']
    ];
    await handleImportedFiles(host, [fileOf('terrain.json', JSON.stringify([{ ...LEVEL, terrain, rows }]))]);
    expect(host.showStatus).not.toHaveBeenCalled();
    expect(host.finishPackImport.mock.calls[0][1].map((level) => level.terrain)).toEqual([terrain]);
  });

  it.each([
    ['terrain and rows that are null', { terrain: null, rows: null }],
    ['a cell that is no text', { terrain: [[7, 'wall', 'wall'], ['wall', 'floor', 'wall'], ['wall', 'wall', 'wall']] }],
    ['a grid of items with a missing row', { items: [[null, null, null, null, null], null] }]
  ])('still imports a level with %s', async (_what, fields) => {
    await handleImportedFiles(host, [fileOf('lists.json', JSON.stringify([{ ...LEVEL, ...fields }]))]);
    expect(host.showStatus).not.toHaveBeenCalled();
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
  });

  it('leaves the compiler of built-in and stored levels as it was', () => {
    const level = { ...LEVEL, id: 'room', entities: {} } as unknown as LevelBlueprint;
    expect(() => ConfigRegistry.compileBlueprint(level)).not.toThrow();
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
  it('says that no level file was picked when it is a folder', async () => {
    await handleImportedFiles(host, [fileOf('game/._a.c2m', 'junk'), fileOf('game/._rooms.json', 'junk')], { folder: true });
    expect(host.showStatus).toHaveBeenCalledTimes(1);
    expect(host.showStatus.mock.calls[0][0]).toContain(t('app.packs.import_no_recognized_files.label'));
  });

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

function bytesFile(name: string, bytes: Uint8Array): ImportFileLike {
  return { name, size: bytes.length, arrayBuffer: () => Promise.resolve(bytes.slice().buffer), text: () => Promise.resolve('') };
}

const zipOf = (bytes: Uint8Array) => bytesFile('rooms.zip', bytes);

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
    await handleImportedFiles(host, [zipOf(bytes)]);
    expect(host.finishPackImport).not.toHaveBeenCalled();
    expect(host.showStatus).toHaveBeenCalledWith(t('app.packs.zip.error.invalid.label'));
  });

  it('is refused when the declared directory size covers the listed entry only', async () => {
    const bytes = buildZip([
      { name: 'one.xsb', data: bytesOf('#####\n#@$.#\n#####\n') },
      { name: 'readme.txt', data: bytesOf('hello') }
    ]);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const end = bytes.length - 22;
    const directory = view.getUint32(end + 16, true);
    const firstLength = 46 + view.getUint16(directory + 28, true) + view.getUint16(directory + 30, true) + view.getUint16(directory + 32, true);
    view.setUint16(end + 8, 1, true);
    view.setUint16(end + 10, 1, true);
    view.setUint32(end + 12, firstLength, true);
    await handleImportedFiles(host, [zipOf(bytes)]);
    expect(host.finishPackImport).not.toHaveBeenCalled();
    expect(host.showStatus).toHaveBeenCalledWith(t('app.packs.zip.error.invalid.label'));
  });

  it('still imports an archive with a digital signature after its directory', async () => {
    const bytes = buildZip([{ name: 'one.xsb', data: bytesOf('#####\n#@$.#\n#####\n') }]);
    const end = bytes.length - 22;
    // Signature, a two byte length and that many bytes of signature data.
    const signature = [0x50, 0x4b, 0x05, 0x05, 2, 0, 0xaa, 0xbb];
    const signed = Uint8Array.from([...bytes.subarray(0, end), ...signature, ...bytes.subarray(end)]);
    await handleImportedFiles(host, [zipOf(signed)]);
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
  });

  it('still imports an archive whose declared directory size counts its digital signature', async () => {
    const bytes = buildZip([{ name: 'one.xsb', data: bytesOf('#####\n#@$.#\n#####\n') }]);
    const end = bytes.length - 22;
    const signature = [0x50, 0x4b, 0x05, 0x05, 2, 0, 0xaa, 0xbb];
    const signed = Uint8Array.from([...bytes.subarray(0, end), ...signature, ...bytes.subarray(end)]);
    const view = new DataView(signed.buffer);
    const sizeAt = end + signature.length + 12;
    view.setUint32(sizeAt, view.getUint32(sizeAt, true) + signature.length, true);
    await handleImportedFiles(host, [zipOf(signed)]);
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
  });
});

describe('a zip holding one damaged file that passes its checksum', () => {
  it('tells the player why nothing was imported', async () => {
    const bytes = buildZip([{ name: 'rooms.json', data: bytesOf('[{"number":1') }]);
    await handleImportedFiles(host, [zipOf(bytes)]);
    expect(host.finishPackImport).not.toHaveBeenCalled();
    expect(host.showStatus).toHaveBeenCalledTimes(1);
    expect(host.showStatus.mock.calls[0][0]).toContain(t('app.packs.import_error.label'));
  });
});

describe('a game script beside maps', () => {
  const mapFile = () => bytesFile('game/a.c2m', c2mFileBytes(makeMap(4, 3, [player(1, 1)]), 'Alpha'));
  const scriptFile = (bytes: number[]) => bytesFile('game/main.c2g', Uint8Array.from(bytes));
  const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

  it('imports the maps and reports a script that is a binary file', async () => {
    await handleImportedFiles(host, [scriptFile(ascii('CC2M\u0000\u0000\u0002')), mapFile()]);
    expect(host.finishPackImport.mock.calls[0][1]).toHaveLength(1);
    expect(host.finishPackImport.mock.calls[0][2]).toBe(1);
  });

  it('reads an accented name from a script', async () => {
    await handleImportedFiles(host, [scriptFile([...ascii('game "Caf'), 0xe9, ...ascii('"\nmap "a.c2m"\n')]), mapFile()]);
    expect(host.finishPackImport.mock.calls[0][0]).toBe('Café');
  });

  // The script lists b before a, so the order of the levels shows that it was read. A script that places no map gives
  // neither an order nor its name to the pack; that it was read shows in nothing being reported.
  it.each([
    ['a game name and maps', 'game "Named"\nmap "b.c2m"\nmap "a.c2m"\n\u0000', 'Named', ['Bravo', 'Alpha']],
    ['maps only', 'map "b.c2m"\nmap "a.c2m"\n\u0000', null, ['Bravo', 'Alpha']],
    ['a game name and no map', 'game "Named"\n\u0000', null, ['Alpha', 'Bravo']]
  ])('still reads a script with NUL bytes that gives %s', async (_what, text, packName, titles) => {
    const second = bytesFile('game/b.c2m', c2mFileBytes(makeMap(4, 3, [player(1, 1)]), 'Bravo'));
    await handleImportedFiles(host, [scriptFile(ascii(text)), mapFile(), second]);
    const [name, levels, skipped] = host.finishPackImport.mock.calls[0];
    expect(name).toBe(packName ?? t('app.packs.cc2_default_name.label'));
    expect(levels.map((level) => level.customTitle)).toEqual(titles);
    expect(skipped).toBe(0);
  });
});

describe('a game script that is not text', () => {
  it('is reported unreadable instead of read as a script with no map', async () => {
    await handleImportedFiles(host, [fileOf('game.c2g', 'CC2M\u0000\u0000\u0002')]);
    expect(host.showStatus).toHaveBeenCalledWith(t('cc2.import.error.unreadable'));
  });
});

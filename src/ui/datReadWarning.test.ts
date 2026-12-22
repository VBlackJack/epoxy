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

/** A .dat import that leaves part of the file out says so, whatever door the file came through. */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../i18n/I18nManager', () => ({
  t: (key: string, params?: Record<string, unknown>) => (params ? `${key}|${JSON.stringify(params)}` : key)
}));
vi.mock('./choiceDialog', () => ({ choiceDialog: vi.fn(() => Promise.resolve(null)) }));

import { EditorFileImport, type EditorFileImportHost } from '../editor/editorFileImport';
import { DatCodec } from '../formats/DatCodec';
import { buildTestLevel } from '../test/buildTestLevel';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { choiceDialog } from './choiceDialog';
import { handleImportedFiles, type PackImportHost } from './packImport';

const LEVEL_ROWS = ['#####', '#@..#', '#####'];
/** Bytes cut from the end of a two level pack: the second record no longer fits. */
const CUT_BYTES = 4;
const HEADER_COUNT_OFFSET = 4;
const PACK_HEADER_BYTES = 6;
/** Bytes of the length word before each record. */
const LENGTH_BYTES = 2;
/** A record of two bytes: too short to be a level. */
const SHORT_RECORD = [2, 0, 0, 0];
/** A length word and the smallest record of a level. */
const SMALLEST_TAIL = 16;
const MISSING_KEY = 'app.packs.dat_set.report.records_missing.label';
const EXTRA_KEY = 'app.packs.dat_set.report.extra_data.label';

function twoLevels(): Uint8Array {
  return DatCodec.encodeLevels([1, 2].map((number) => ({ ...buildTestLevel(LEVEL_ROWS), number })));
}

const cutPack = (): Uint8Array => twoLevels().slice(0, -CUT_BYTES);

/** A pack whose header announces one level although two records follow. */
function understatedPack(): Uint8Array {
  const bytes = twoLevels().slice();
  new DataView(bytes.buffer).setUint16(HEADER_COUNT_OFFSET, 1, true);
  return bytes;
}

const file = (name: string, content: Uint8Array | string): File =>
  new File([typeof content === 'string' ? content : (content.slice().buffer as ArrayBuffer)], name);

const messages = (): string[] => vi.mocked(choiceDialog).mock.calls.map(([request]) => request.message);

function hostOf() {
  return {
    showStatus: vi.fn<(message: string) => void>(),
    finishPackImport: vi.fn<PackImportHost['finishPackImport']>(() => Promise.resolve()),
    tryImportPackFile: vi.fn<PackImportHost['tryImportPackFile']>(() => Promise.resolve(false))
  } satisfies PackImportHost;
}

function editorHost() {
  return {
    setStatusText: vi.fn(),
    notify: vi.fn(),
    importAsPack: vi.fn(() => Promise.resolve()),
    confirmDiscardIfDirty: vi.fn(() => Promise.resolve(false)),
    loadCompiledLevel: vi.fn(() => true)
  } satisfies EditorFileImportHost;
}

beforeEach(() => {
  loadTestConfigs();
  vi.mocked(choiceDialog).mockClear();
});

describe('a .dat that is not read whole', () => {
  const cases: Array<[string, () => Uint8Array, string]> = [
    ['cut short', cutPack, `${MISSING_KEY}|{"announced":2,"read":1}`],
    ['with data after the last announced level', understatedPack, `${EXTRA_KEY}|{"announced":1}`]
  ];

  it.each(cases)('is told on import: %s', async (_name, bytes, message) => {
    const host = hostOf();
    await handleImportedFiles(host, [file('Set.dat', bytes())]);
    expect(host.finishPackImport.mock.calls[0][1]).toHaveLength(1);
    expect(messages()).toEqual([message]);
  });

  it('is told in the report of a dat set', async () => {
    const host = hostOf();
    await handleImportedFiles(host, [file('Set.dat', cutPack()), file('Set.dac', 'file = Set.dat\n')]);
    expect(messages().join()).toContain(MISSING_KEY);
  });

  it('is told when the editor opens the file', async () => {
    await new EditorFileImport(editorHost()).importFile(file('Set.dat', cutPack()));
    expect(messages()).toEqual([`${MISSING_KEY}|{"announced":2,"read":1}`]);
  });

  /** Over the level limit of the format, so that a count capped at it would not be the announced one. */
  const OVER_THE_LIMIT = 1500;

  it('gives the count the header announces, even over the level limit', async () => {
    const bytes = twoLevels().slice();
    new DataView(bytes.buffer).setUint16(HEADER_COUNT_OFFSET, OVER_THE_LIMIT, true);
    await handleImportedFiles(hostOf(), [file('Set.dat', bytes)]);
    expect(messages()).toEqual([`${MISSING_KEY}|{"announced":${OVER_THE_LIMIT},"read":2}`]);
  });

  it('counts a record too short to be a level, between two that are read', async () => {
    const whole = twoLevels();
    const secondStart = PACK_HEADER_BYTES + LENGTH_BYTES + new DataView(whole.buffer, whole.byteOffset).getUint16(PACK_HEADER_BYTES, true);
    const bytes = Uint8Array.from([...whole.slice(0, secondStart), ...SHORT_RECORD, ...whole.slice(secondStart)]);
    new DataView(bytes.buffer).setUint16(HEADER_COUNT_OFFSET, 3, true);
    const host = hostOf();
    await handleImportedFiles(host, [file('Set.dat', bytes)]);
    expect(host.finishPackImport.mock.calls[0][1]).toHaveLength(2);
    expect(messages()).toEqual([`${MISSING_KEY}|{"announced":3,"read":2}`]);
  });

  it.each([
    ['a zero byte', [0x00]],
    ['an end of file mark', [0x1a]],
    ['one byte less than the smallest record', Array<number>(SMALLEST_TAIL - 1).fill(0)]
  ])('says nothing about a tail that can hold no level: %s', async (_name, tail) => {
    await handleImportedFiles(hostOf(), [file('Set.dat', Uint8Array.from([...twoLevels(), ...tail]))]);
    expect(messages()).toEqual([]);
  });

  it('tells of a tail just long enough to hold a level', async () => {
    const tail = Array<number>(SMALLEST_TAIL).fill(0);
    await handleImportedFiles(hostOf(), [file('Set.dat', Uint8Array.from([...twoLevels(), ...tail]))]);
    expect(messages()).toEqual([`${EXTRA_KEY}|{"announced":2}`]);
  });

  it('is told by the editor before it asks what to do with several levels', async () => {
    const three = DatCodec.encodeLevels([1, 2, 3].map((number) => ({ ...buildTestLevel(LEVEL_ROWS), number })));
    await new EditorFileImport(editorHost()).importFile(file('Set.dat', three.slice(0, -CUT_BYTES)));
    expect(messages()).toEqual([`${MISSING_KEY}|{"announced":3,"read":2}`, 'editor.pack.import_multi.message.label|{"count":2}']);
  });

  it('says nothing about a whole file', async () => {
    await handleImportedFiles(hostOf(), [file('Set.dat', twoLevels())]);
    expect(messages()).toEqual([]);
  });
});

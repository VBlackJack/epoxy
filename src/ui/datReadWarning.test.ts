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
    const host = {
      setStatusText: vi.fn(),
      notify: vi.fn(),
      importAsPack: vi.fn(() => Promise.resolve()),
      confirmDiscardIfDirty: vi.fn(() => Promise.resolve(false)),
      loadCompiledLevel: vi.fn(() => true)
    } satisfies EditorFileImportHost;
    await new EditorFileImport(host).importFile(file('Set.dat', cutPack()));
    expect(messages()).toEqual([`${MISSING_KEY}|{"announced":2,"read":1}`]);
  });

  it('says nothing about a whole file', async () => {
    await handleImportedFiles(hostOf(), [file('Set.dat', twoLevels())]);
    expect(messages()).toEqual([]);
  });
});

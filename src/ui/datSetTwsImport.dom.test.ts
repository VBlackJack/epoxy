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

// @vitest-environment happy-dom
// DOM tests opt in with the line above; the default environment stays node (see vitest.config.ts).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../i18n/I18nManager', () => ({
  t: (key: string, params?: Record<string, unknown>) => (params ? `${key}|${JSON.stringify(params)}` : key)
}));
vi.mock('./choiceDialog', () => ({ choiceDialog: vi.fn(() => Promise.resolve(null)) }));

import { lynxLevel } from '../core/lynx/lynxTestMaps';
import type { CompiledLevel, LevelPack } from '../core/types';
import { DatCodec } from '../formats/DatCodec';
import { TwsFiles } from '../storage/TwsFiles';
import { buildTestLevel } from '../test/buildTestLevel';
import { FakeKeyedIndexedDb } from '../test/FakeKeyedIndexedDb';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { twsFileBytes, twsSolutionRecord } from '../test/twsTestBytes';
import { bytesOf } from '../test/zipFixtures';
import { choiceDialog } from './choiceDialog';
import { decodeImportedDat } from '../packs/datProfiles';
import { pickTwsFiles } from './datSetImport';
import { handleImportedFiles, type PackImportHost } from './packImport';

const fake = new FakeKeyedIndexedDb();
const LEVEL_ROWS = ['#####', '#@..#', '#####'];
const LYNX_RULESET = 1;
const MS_RULESET = 2;
const PACK_LEVEL_NUMBERS = [1, 2, 3];
const SIGNATURE_BYTES = [1, 2, 3, 4, 5, 6, 7, 8];
const REPORT_KEY = 'app.packs.dat_set.report';
let packCounter = 0;

function datBytes(): Uint8Array {
  const first = { ...buildTestLevel(LEVEL_ROWS), number: 1, customTitle: 'One' };
  const second = { ...buildTestLevel(LEVEL_ROWS), number: 2, customTitle: 'Two' };
  return DatCodec.encodeLevels([first, second]);
}

/** A solution file with one record per level number given. */
function twsBytes(numbers: number[], ruleset = LYNX_RULESET): Uint8Array {
  return twsFileBytes(ruleset, numbers.map((number) => twsSolutionRecord({ number, password: 'TEST', moves: [] })));
}

const file = (name: string, content: Uint8Array | string): File =>
  new File([(typeof content === 'string' ? bytesOf(content) : content).slice().buffer as ArrayBuffer], name);

/** The pack the shell registers: three Tile World levels, so a solution file can match them. */
function packOf(id: string): LevelPack {
  const levels = PACK_LEVEL_NUMBERS.map((number) => ({ ...lynxLevel(['###', '#@#', '###'], { number }), rulesProfile: 'cclp' }) as CompiledLevel);
  return { id, name: id, builtIn: false, levels };
}

function hostOf() {
  const registered: LevelPack[] = [];
  const host = {
    showStatus: vi.fn<(message: string) => void>(),
    finishPackImport: vi.fn<PackImportHost['finishPackImport']>(() => {
      const pack = packOf(`pack_test_${++packCounter}`);
      registered.push(pack);
      return Promise.resolve(pack);
    }),
    tryImportPackFile: vi.fn<PackImportHost['tryImportPackFile']>(() => Promise.resolve(false))
  } satisfies PackImportHost;
  return { host, registered };
}

const reportMessage = (): string => String(vi.mocked(choiceDialog).mock.calls.at(-1)?.[0].message);

beforeEach(() => {
  (globalThis as { indexedDB?: unknown }).indexedDB = fake;
  fake.records.clear();
  loadTestConfigs();
  vi.mocked(choiceDialog).mockReset();
  vi.mocked(choiceDialog).mockImplementation(() => Promise.resolve(null));
});

afterEach(() => {
  delete (globalThis as { indexedDB?: unknown }).indexedDB;
});

describe('pickTwsFiles', () => {
  const named = (...names: string[]) => names.map((name) => ({ name }));

  it('takes the files with the stem of the level file, reading through the set suffix of a Tile World name', () => {
    expect(pickTwsFiles('CCLP1.dat', named('cclp1.tws', 'cclp2.tws'), false)).toEqual(named('cclp1.tws'));
    expect(pickTwsFiles('CCLP1.dat', named('CCLP1.dac.tws', 'Other.tws'), false)).toEqual(named('CCLP1.dac.tws'));
  });

  it('takes every file when the level file is the only pack and no name matches, none when several packs are on offer', () => {
    expect(pickTwsFiles('a.dat', named('x.tws', 'y.tws'), true)).toEqual(named('x.tws', 'y.tws'));
    expect(pickTwsFiles('a.dat', named('x.tws'), false)).toEqual([]);
  });

  it('counts a variant after a dash as named, so a Lynx and an MS file of one set both go with it', () => {
    expect(pickTwsFiles('CCLP1.dat', named('CCLP1.dac.tws', 'CCLP1-lynx.dac.tws', 'CCLP11.tws'), false)).toEqual(
      named('CCLP1.dac.tws', 'CCLP1-lynx.dac.tws')
    );
  });
});

describe('a dat set that comes with solutions', () => {
  it('loads the solutions of the pack and reports how many levels they play', async () => {
    const { host, registered } = hostOf();
    await handleImportedFiles(host, [file('Set.dat', datBytes()), file('Set.tws', twsBytes([1, 2]))]);
    expect(host.showStatus).not.toHaveBeenCalled();
    expect(TwsFiles.peek(registered[0].id)).toMatchObject({ kind: 'ready', fileName: 'Set.tws' });
    expect(reportMessage()).toContain(`${REPORT_KEY}.tws_loaded.label|{"name":"Set.tws","matched":2,"total":3}`);
    expect(reportMessage()).not.toContain('tws_ignored');
  });

  it('takes a solution file named like a Tile World set (set.dac.tws) among several', async () => {
    const { host, registered } = hostOf();
    await handleImportedFiles(host, [file('Set.dat', datBytes()), file('Set.dac.tws', twsBytes([1])), file('Other.tws', twsBytes([2]))]);
    expect(vi.mocked(choiceDialog).mock.calls.every((call) => !String(call[0].title).includes('tws_choice'))).toBe(true);
    expect(TwsFiles.peek(registered[0].id)).toMatchObject({ kind: 'ready', fileName: 'Set.dac.tws' });
  });

  it('asks which file to load when several could go with the pack, and loads the one chosen', async () => {
    const { host, registered } = hostOf();
    vi.mocked(choiceDialog).mockImplementationOnce(() => Promise.resolve('1'));
    await handleImportedFiles(host, [file('Set.dat', datBytes()), file('a.tws', twsBytes([1])), file('b.tws', twsBytes([1, 2, 3]))]);
    const asked = vi.mocked(choiceDialog).mock.calls[0][0];
    expect(asked.title).toBe('app.packs.dat_set.tws_choice.title.label');
    expect(asked.options.map((option) => option.label)).toEqual(['a.tws', 'b.tws']);
    expect(TwsFiles.peek(registered[0].id)).toMatchObject({ fileName: 'b.tws' });
    expect(reportMessage()).toContain('"name":"b.tws","matched":3,"total":3');
  });

  it('loads nothing when the player skips the choice, and still imports the pack', async () => {
    const { host, registered } = hostOf();
    await handleImportedFiles(host, [file('Set.dat', datBytes()), file('a.tws', twsBytes([1])), file('b.tws', twsBytes([2]))]);
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(TwsFiles.peek(registered[0].id)).toBeUndefined();
  });

  it('refuses a solution file of MS solutions with its reason, and still imports the pack', async () => {
    const { host, registered } = hostOf();
    await handleImportedFiles(host, [file('Set.dat', datBytes()), file('Set.tws', twsBytes([1], MS_RULESET))]);
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(reportMessage()).toContain(`${REPORT_KEY}.tws_refused.label`);
    expect(reportMessage()).toContain('hud.messages.tws_ms_ruleset.label');
    expect(TwsFiles.peek(registered[0].id)).toBeUndefined();
  });

  it('refuses a solution file that plays none of the levels of the pack, and still imports the pack', async () => {
    const { host, registered } = hostOf();
    await handleImportedFiles(host, [file('Set.dat', datBytes()), file('Set.tws', twsBytes([40, 41]))]);
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(reportMessage()).toContain('app.errors.tws.no_match.label');
    expect(TwsFiles.peek(registered[0].id)).toBeUndefined();
  });

  it('refuses a corrupt solution file with its reason, and still imports the pack', async () => {
    const { host, registered } = hostOf();
    await handleImportedFiles(host, [file('Set.dat', datBytes()), file('Set.tws', new Uint8Array(SIGNATURE_BYTES))]);
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(reportMessage()).toContain(`${REPORT_KEY}.tws_refused.label`);
    expect(reportMessage()).toContain('app.errors.tws.signature.label');
    expect(TwsFiles.peek(registered[0].id)).toBeUndefined();
  });

  it('loads only the solutions that go with the chosen pack among several, by name', async () => {
    const { host, registered } = hostOf();
    vi.mocked(choiceDialog).mockImplementationOnce(() => Promise.resolve('1'));
    await handleImportedFiles(host, [
      file('A.dat', datBytes()),
      file('B.dat', datBytes()),
      file('A.tws', twsBytes([1])),
      file('B.tws', twsBytes([1, 2])),
      file('Stray.tws', twsBytes([1]))
    ]);
    expect(TwsFiles.peek(registered[0].id)).toMatchObject({ fileName: 'B.tws' });
    expect(reportMessage()).toContain(`${REPORT_KEY}.tws_unmatched.label|{"name":"Stray.tws"}`);
    expect(reportMessage()).toContain(`${REPORT_KEY}.tws_other_pack.label|{"name":"A.tws"}`);
  });

  it('loads solutions made for the levels the import itself decoded, through the real .dat chain', async () => {
    const bytes = datBytes();
    const decoded = await decodeImportedDat(bytes.slice().buffer as ArrayBuffer, 'Set');
    const records = decoded.map((level) => twsSolutionRecord({ number: level.number, password: level.password ?? '', moves: [] }));
    const { host } = hostOf();
    host.finishPackImport.mockImplementation((name, levels) => Promise.resolve({ id: 'pack_real_chain', name, builtIn: false, levels }));
    await handleImportedFiles(host, [file('Set.dat', bytes), file('Set.tws', twsFileBytes(LYNX_RULESET, records))]);
    expect(TwsFiles.peek('pack_real_chain')).toMatchObject({ kind: 'ready', fileName: 'Set.tws' });
    expect(reportMessage()).toContain(`${REPORT_KEY}.tws_loaded.label|{"name":"Set.tws","matched":2,"total":2}`);
  });

  it('prefers the Lynx file when a set comes with an MS file and a Lynx file, without asking', async () => {
    const { host, registered } = hostOf();
    await handleImportedFiles(host, [
      file('Set.dat', datBytes()),
      file('Set.dac.tws', twsBytes([1, 2], MS_RULESET)),
      file('Set-lynx.dac.tws', twsBytes([1, 2]))
    ]);
    expect(vi.mocked(choiceDialog).mock.calls.every((call) => call[0].options.length === 0)).toBe(true);
    expect(TwsFiles.peek(registered[0].id)).toMatchObject({ kind: 'ready', fileName: 'Set-lynx.dac.tws' });
  });

  it('keeps a lone solution file refused, with the message that names the buttons', async () => {
    const { host } = hostOf();
    await handleImportedFiles(host, [file('Set.tws', twsBytes([1]))]);
    expect(host.showStatus).toHaveBeenCalledWith('app.packs.dat_set.error.lone_tws.label');
    expect(host.finishPackImport).not.toHaveBeenCalled();
  });

  it('imports a pack whose host returns no pack, and leaves the solutions alone', async () => {
    const { host } = hostOf();
    host.finishPackImport.mockImplementation(() => Promise.resolve());
    await handleImportedFiles(host, [file('Set.dat', datBytes()), file('Set.tws', twsBytes([1]))]);
    expect(host.finishPackImport).toHaveBeenCalledTimes(1);
    expect(vi.mocked(choiceDialog)).not.toHaveBeenCalled();
    expect(fake.records.size).toBe(0);
  });
});

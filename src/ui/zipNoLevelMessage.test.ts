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

/** An archive with no level file says what it held and what can be imported. */

import { beforeEach, describe, expect, it } from 'vitest';
import { i18n, t } from '../i18n/I18nManager';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { handleImportedFiles } from './packImport';
import { expandZipFile, ZIP_CONTENT_TYPES_LISTED_MAX, ZIP_NESTED_LISTED_MAX } from './zipImport';

/** A compression method the reader does not know: the entry is refused. */
const UNSUPPORTED_METHOD = 99;
import { buildZip, bytesOf, nodeInflater } from '../test/zipFixtures';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { datSetLimitsFrom } from './datSetImport';

const zipFile = (name: string, names: readonly string[]): File =>
  new File([buildZip(names.map((entry) => ({ name: entry, data: bytesOf('x') }))).slice().buffer as ArrayBuffer], name);

async function messageFor(names: readonly string[]): Promise<string> {
  const messages: string[] = [];
  await handleImportedFiles(
    {
      showStatus: (message) => void messages.push(message),
      finishPackImport: () => Promise.resolve(),
      tryImportPackFile: () => Promise.resolve(false)
    },
    [zipFile('docs.zip', names)]
  );
  expect(messages).toHaveLength(1);
  return messages[0];
}

beforeEach(() => {
  loadTestConfigs();
  i18n.setLocale('en');
});

describe('the message of an archive with no level file', () => {
  it('counts what it held by type and lists the accepted formats', async () => {
    const message = await messageFor(['a.txt', 'b.txt', 'pic.png']);
    expect(message).toContain('It holds, by type: .txt 2, .png 1.');
    expect(message).toContain(t('app.packs.import_formats.label'));
  });

  it('names the archives inside it, a few of them, and counts the rest', async () => {
    const names = Array.from({ length: ZIP_NESTED_LISTED_MAX + 2 }, (_, i) => `inner${i}.zip`);
    const message = await messageFor(names);
    expect(message).toContain('The archives inside it are not opened: inner0.zip, inner1.zip, inner2.zip and 2 others.');
    expect(message).not.toContain('by type');
  });

  it('caps the list of types', async () => {
    const names = Array.from({ length: ZIP_CONTENT_TYPES_LISTED_MAX + 1 }, (_, i) => `file.x${i}`);
    expect(await messageFor(names)).toContain('and 1 other type.');
  });

  it('tells one sentence per line, the accepted formats after a lead-in', async () => {
    const lines = (await messageFor(['a.txt', 'one.zip'])).split('\n');
    expect(lines).toHaveLength(5);
    expect(lines[3]).toBe('You can import:');
    expect(lines[4]).toBe(t('app.packs.import_formats.label'));
  });

  it('adds the refused entries only, never a second list by type', async () => {
    const message = await messageFor(['a.txt', '../out.txt']);
    expect(message).toContain('Refused ../out.txt');
    expect(message).not.toContain('Ignored by type');
    expect(message.indexOf('Refused')).toBeGreaterThan(message.indexOf('You can import:'));
  });

  it('cuts a long archive name and a long type', async () => {
    const message = await messageFor([`dir/${'n'.repeat(60)}.zip`, `a.${'x'.repeat(60)}`]);
    expect(message).toContain(`: ${'n'.repeat(40)}....`);
    expect(message).toContain(`.${'x'.repeat(39)}... 1.`);
    expect(message).not.toContain('dir/');
  });

  it('is not the message of an archive whose level file was refused', async () => {
    const damaged = buildZip([{ name: 'level.xsb', data: bytesOf('#####'), method: UNSUPPORTED_METHOD }, { name: 'a.txt', data: bytesOf('x') }]);
    const source = new File([damaged.slice().buffer as ArrayBuffer], 'docs.zip');
    const config = ConfigRegistry.getGame().import;
    const limits = { ...config.zip, maxFileBytes: config.maxFileBytes, datSet: datSetLimitsFrom(config) };
    const result = await expandZipFile(source, limits, nodeInflater);
    expect(result).toMatchObject({ ok: false, error: 'no_levels' });
    expect(!result.ok && result.error !== 'needs_choice' && result.noCandidate).toBeUndefined();
  });

  it('writes the same in French', async () => {
    i18n.setLocale('fr');
    const message = await messageFor(['a.txt', 'one.zip']);
    expect(message).toContain('Elle contient, par type : .txt 1.');
    expect(message).toContain("L'archive qu'elle contient n'est pas ouverte : one.zip.");
    i18n.setLocale('en');
  });
});

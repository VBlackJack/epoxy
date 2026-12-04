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

import { describe, expect, it } from 'vitest';
import enLocale from '../locales/en.json';
import frLocale from '../locales/fr.json';
import { i18n, t } from '../i18n/I18nManager';

type Node = { [key: string]: Node | string };

function lookup(root: unknown, key: string): string {
  let node = root as Node | string;
  for (const part of key.split('.')) node = (node as Node)[part];
  return node as string;
}

const KEYS: Array<{ key: string; placeholders: string[] }> = [
  { key: 'editor.connections.name_with_kind', placeholders: ['{name}', '{kind}'] },
  { key: 'app.packs.manager.library_pack_with_count.label', placeholders: ['{label}', '{count'] }
];

describe('single-key labels with placeholders', () => {
  it.each(KEYS)('$key exists in both locales with its placeholders', ({ key, placeholders }) => {
    for (const locale of [enLocale, frLocale]) {
      const text = lookup(locale, key);
      for (const placeholder of placeholders) expect(text).toContain(placeholder);
    }
  });

  it.each(['en', 'fr'])('builds the same text as the old concatenation in %s', (locale) => {
    i18n.setLocale(locale);
    const kind = t('editor.connections.kind.link');
    expect(t('editor.connections.name_with_kind', { name: 'Trap', kind })).toBe(`Trap (${kind})`);
    for (const count of [0, 1, 2]) {
      const old = `Alpha (${t('app.packs.manager.library.count.label', { count })})`;
      expect(t('app.packs.manager.library_pack_with_count.label', { label: 'Alpha', count })).toBe(old);
    }
  });
});

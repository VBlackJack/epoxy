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
import { deletionToastKey } from './packManagerModel';
import enLocale from '../locales/en.json';
import frLocale from '../locales/fr.json';

const DONE = 'app.packs.delete_all_done.label';
const FAILED = 'app.packs.manager.toast.failed.label';
const SESSION_ONLY = 'app.packs.manager.toast.session_only.label';

describe('deletionToastKey', () => {
  it('returns the done key when every deletion was stored', () => {
    expect(deletionToastKey([{ ok: true, persisted: true }, { ok: true, persisted: true }], DONE)).toBe(DONE);
  });

  it('returns the session-only key when a deletion was not stored', () => {
    expect(deletionToastKey([{ ok: true, persisted: true }, { ok: true, persisted: false }], DONE)).toBe(SESSION_ONLY);
  });

  it('returns the failed key when a deletion changed nothing, even if another was not stored', () => {
    expect(deletionToastKey([{ ok: true, persisted: false }, { ok: false, persisted: false }], DONE)).toBe(FAILED);
  });

  it('returns the done key for an empty batch', () => {
    expect(deletionToastKey([], DONE)).toBe(DONE);
  });
});

/** The done key reaches t() as a variable, so the locale scan cannot see it: check it here. */
function lookup(locale: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], locale);
}

describe('deletion toast keys', () => {
  it.each([DONE, FAILED, SESSION_ONLY])('%s exists in both locales', (key) => {
    for (const locale of [enLocale, frLocale]) expect(typeof lookup(locale, key)).toBe('string');
  });
});

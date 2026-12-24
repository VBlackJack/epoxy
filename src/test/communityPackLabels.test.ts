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
import en from '../locales/en.json';
import fr from '../locales/fr.json';

/** A short list cuts a long name: this many characters must tell two community packs apart. */
const DISTINCT_PREFIX_LENGTH = 8;
const COMMUNITY_PACKS = ['ccup_cclp1', 'ccup_cclp2', 'ccup_cclxp2', 'ccup_cclp3', 'ccup_cclp4', 'ccup_cclp5'] as const;

describe('Community pack labels', () => {
  it.each([['fr', fr], ['en', en]] as const)('differ within their first characters in %s', (_locale, messages) => {
    const prefixes = COMMUNITY_PACKS.map((id) => messages.app.packs[id].label.slice(0, DISTINCT_PREFIX_LENGTH));
    expect(new Set(prefixes).size).toBe(COMMUNITY_PACKS.length);
  });
});

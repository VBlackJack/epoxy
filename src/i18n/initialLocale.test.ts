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
import { pickInitialLocale } from './initialLocale';

const SUPPORTED = ['fr', 'en'];

describe('pickInitialLocale', () => {
  it('keeps a saved supported locale whatever the browser says', () => {
    expect(pickInitialLocale('fr', SUPPORTED, 'fr', ['en-US'])).toBe('fr');
    expect(pickInitialLocale('en', SUPPORTED, 'fr', ['fr-FR'])).toBe('en');
  });

  it('follows the browser language on a first visit', () => {
    expect(pickInitialLocale(undefined, SUPPORTED, 'fr', ['en-US'])).toBe('en');
    expect(pickInitialLocale(undefined, SUPPORTED, 'fr', ['EN'])).toBe('en');
    expect(pickInitialLocale(undefined, SUPPORTED, 'fr', ['fr-CA', 'en'])).toBe('fr');
  });

  it('skips unsupported browser languages and takes the first supported one', () => {
    expect(pickInitialLocale(undefined, SUPPORTED, 'fr', ['de-DE', 'en-GB'])).toBe('en');
  });

  it('falls back to the default when nothing matches', () => {
    expect(pickInitialLocale(undefined, SUPPORTED, 'fr', ['de-DE', 'ja'])).toBe('fr');
    expect(pickInitialLocale(undefined, SUPPORTED, 'fr', [])).toBe('fr');
  });

  it('ignores a saved locale that is no longer supported', () => {
    expect(pickInitialLocale('it', SUPPORTED, 'fr', ['en-US'])).toBe('en');
  });
});

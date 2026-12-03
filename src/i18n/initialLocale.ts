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

/** Separator between the language and the region in a BCP 47 tag ("en-GB"). */
const LANGUAGE_TAG_SEPARATOR = '-';

/**
 * Chooses the locale shown at startup.
 *
 * A locale the player chose before always wins. On a first visit, the first
 * browser language whose primary subtag is supported is used ("en-GB" gives
 * "en"). Otherwise the configured default applies.
 */
export function pickInitialLocale(
  saved: string | undefined,
  supported: readonly string[],
  fallback: string,
  browserLanguages: readonly string[]
): string {
  if (saved && supported.includes(saved)) return saved;
  for (const tag of browserLanguages) {
    const primary = tag.split(LANGUAGE_TAG_SEPARATOR)[0]?.toLowerCase();
    if (primary && supported.includes(primary)) return primary;
  }
  return fallback;
}

/** The browser's preferred languages, most preferred first; empty outside a browser. */
export function browserLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return [];
  if (navigator.languages && navigator.languages.length > 0) return navigator.languages;
  return navigator.language ? [navigator.language] : [];
}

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

/** Search folding for the player-facing lists. The editor has its own copy: it is lazy-loaded and this module is not. */

/** The Unicode combining diacritical marks block, written as code points so the source stays ASCII. */
const COMBINING_MARKS_FIRST = 0x300;
const COMBINING_MARKS_LAST = 0x36f;
const COMBINING_MARKS = new RegExp(`[${String.fromCharCode(COMBINING_MARKS_FIRST)}-${String.fromCharCode(COMBINING_MARKS_LAST)}]`, 'g');
const WHITESPACE_RUNS = /\s+/g;
const WORD_SEPARATOR = ' ';

/** Lower case, accents removed, runs of spaces collapsed to one and the ends trimmed. */
export function foldForSearch(text: string): string {
  return text.normalize('NFD').replace(COMBINING_MARKS, '').toLowerCase().replace(WHITESPACE_RUNS, WORD_SEPARATOR).trim();
}

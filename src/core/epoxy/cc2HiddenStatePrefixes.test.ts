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

/**
 * Each part of the hidden state key opens with its own prefix (HIDDEN_KEY_PREFIX). Two parts with one prefix read as one part, so two
 * worlds that differ in one of them could share a key and a search would merge them. The key is read only in memory by the searches
 * (nothing stores it), so a prefix may change; it may not be shared.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { HIDDEN_KEY_PREFIX } from './epoxyWorld';

const SOURCE_FILE = new URL('./epoxyWorld.ts', import.meta.url);
const KEY_FUNCTION_START = 'export function cc2HiddenStateKey(';
const KEY_FUNCTION_END = "return parts.join(';');";
/** The one push that takes its prefix from STEP_FRAME_MARK_PARTS, itself written with the table. */
const STEP_FRAME_PUSH = 'parts.push(`${prefix}';

/** The prefixes held by more than one part, each with the names of the parts. */
function sharedPrefixes(table: Readonly<Record<string, string>>): Array<[string, string[]]> {
  const byPrefix = new Map<string, string[]>();
  for (const [name, prefix] of Object.entries(table)) byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), name]);
  return [...byPrefix].filter(([, names]) => names.length > 1);
}

function keyFunctionBody(): string {
  const source = readFileSync(fileURLToPath(SOURCE_FILE), 'utf8').replace(/\r\n/g, '\n');
  const start = source.indexOf(KEY_FUNCTION_START);
  const end = source.indexOf(KEY_FUNCTION_END, start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe('the prefixes of the hidden state key parts', () => {
  it('are one per part', () => {
    expect(sharedPrefixes(HIDDEN_KEY_PREFIX)).toEqual([]);
  });

  it('the check sees two parts that share one', () => {
    expect(sharedPrefixes({ padHeld: 'h', trapHeld: 'h', other: 'o' })).toEqual([['h', ['padHeld', 'trapHeld']]]);
  });

  it('are the only way a part of the key is opened', () => {
    const body = keyFunctionBody();
    const pushes = body.split('\n').filter((line) => line.includes('parts.push('));
    expect(pushes.length).toBeGreaterThan(Object.keys(HIDDEN_KEY_PREFIX).length - 3);
    for (const line of pushes) {
      const call = line.slice(line.indexOf('parts.push('));
      const fromTable = call.startsWith('parts.push(`${HIDDEN_KEY_PREFIX.') || call.startsWith('parts.push(HIDDEN_KEY_PREFIX.') || call.startsWith(STEP_FRAME_PUSH);
      expect(fromTable, `a part of the key is opened without the table: ${line.trim()}`).toBe(true);
    }
  });

  it('are each used by a part of the key', () => {
    const source = readFileSync(fileURLToPath(SOURCE_FILE), 'utf8');
    for (const name of Object.keys(HIDDEN_KEY_PREFIX)) {
      expect(source.includes(`HIDDEN_KEY_PREFIX.${name}`), `the prefix ${name} opens no part`).toBe(true);
    }
  });
});

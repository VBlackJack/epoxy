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
 *
 * The source of cc2HiddenStateKey is audited: every part is one `parts.push` with one argument that opens with a table name, each
 * table name is used exactly once, and nothing else touches `parts`. Each way the audit must refuse is proved on a mutated copy.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { HIDDEN_KEY_PREFIX } from './epoxyWorld';

const SOURCE_FILE = new URL('./epoxyWorld.ts', import.meta.url);
const KEY_FUNCTION_START = 'export function cc2HiddenStateKey(';
const KEY_FUNCTION_END = "return parts.join(';');";
const TABLE_REF = 'HIDDEN_KEY_PREFIX.';
const PUSH_CALL = 'parts.push(';
/** The one push that takes its prefix from STEP_FRAME_MARK_PARTS, itself written with the table. */
const STEP_FRAME_PUSH = 'parts.push(`${prefix}';
/** The declaration of the list, the only other use of `parts` the key function may hold. */
const PARTS_DECLARATION = 'const parts: string[] = [];';
const STRING_QUOTES = ["'", '"'];
const MIN_PUSH_COUNT_MARGIN = 3;

/** The prefixes held by more than one part, each with the names of the parts. */
function sharedPrefixes(table: Readonly<Record<string, string>>): Array<[string, string[]]> {
  const byPrefix = new Map<string, string[]>();
  for (const [name, prefix] of Object.entries(table)) byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), name]);
  return [...byPrefix].filter(([, names]) => names.length > 1);
}

/** A scanner frame: code (with its bracket depth, and whether a template expression opened it), a template text, or a quoted string. */
type Frame = { kind: 'code'; depth: number; inTemplate: boolean } | { kind: 'template' } | { kind: 'string'; quote: string };

/** How many top-level arguments the call opened just before `from` has, and the index of its closing parenthesis. */
function callShape(src: string, from: number): { args: number; end: number } {
  const stack: Frame[] = [{ kind: 'code', depth: 0, inTemplate: false }];
  let commas = 0;
  let sawArgument = false;
  for (let i = from; i < src.length; i++) {
    const ch = src[i];
    const frame = stack[stack.length - 1];
    if (frame.kind === 'string') {
      if (ch === '\\') i++;
      else if (ch === frame.quote) stack.pop();
    } else if (frame.kind === 'template') {
      if (ch === '\\') i++;
      else if (ch === '`') stack.pop();
      else if (ch === '$' && src[i + 1] === '{') {
        stack.push({ kind: 'code', depth: 0, inTemplate: true });
        i++;
      }
    } else if (ch === '`') {
      if (stack.length === 1) sawArgument = true;
      stack.push({ kind: 'template' });
    } else if (STRING_QUOTES.includes(ch)) {
      if (stack.length === 1) sawArgument = true;
      stack.push({ kind: 'string', quote: ch });
    } else if (ch === '(' || ch === '[' || ch === '{') {
      frame.depth++;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      if (frame.depth === 0) {
        if (ch === '}' && frame.inTemplate) stack.pop();
        else if (ch === ')' && stack.length === 1) return { args: sawArgument ? commas + 1 : 0, end: i };
        else throw new Error('unbalanced source');
      } else frame.depth--;
    } else if (ch === ',' && stack.length === 1 && frame.depth === 0) {
      commas++;
    } else if (stack.length === 1 && frame.depth === 0 && !/\s/.test(ch)) {
      sawArgument = true;
    }
  }
  throw new Error('a push call is never closed');
}

/** Every reason the source of the key function and its table break the rule; empty when it holds. */
function auditKeySource(source: string, names: readonly string[]): string[] {
  const problems: string[] = [];
  const start = source.indexOf(KEY_FUNCTION_START);
  const end = source.indexOf(KEY_FUNCTION_END, start);
  if (start < 0 || end < start) return ['the key function is not found'];
  const body = source.slice(start, end);

  // Every use of `parts` is a push of one argument, or the declaration.
  let rest = body.replace(PARTS_DECLARATION, '');
  let pushes = 0;
  for (let at = rest.indexOf(PUSH_CALL); at >= 0; at = rest.indexOf(PUSH_CALL, at + 1)) {
    pushes++;
    const shape = callShape(rest, at + PUSH_CALL.length);
    const call = rest.slice(at, shape.end + 1);
    if (shape.args !== 1) problems.push(`a push has ${shape.args} arguments: ${call.slice(0, 80)}`);
    const opensWithTable = call.startsWith(`${PUSH_CALL}\`\${${TABLE_REF}`) || call.startsWith(`${PUSH_CALL}${TABLE_REF}`) || call.startsWith(STEP_FRAME_PUSH);
    if (!opensWithTable) problems.push(`a part is opened without the table: ${call.slice(0, 80)}`);
    if (call.split(TABLE_REF).length - 1 > 1) problems.push(`a push names the table twice: ${call.slice(0, 80)}`);
    rest = rest.slice(0, at) + ' '.repeat(shape.end + 1 - at) + rest.slice(shape.end + 1);
  }
  if (pushes < names.length - MIN_PUSH_COUNT_MARGIN) problems.push(`only ${pushes} pushes for ${names.length} names`);
  for (const use of rest.matchAll(/\bparts\b[^\n]*/g)) problems.push(`parts is used other than by a push: ${use[0].slice(0, 80)}`);

  // Each name is used exactly once in the file (the STEP_FRAME_MARK_PARTS list holds the two step-end ones).
  for (const name of names) {
    const uses = source.split(`${TABLE_REF}${name}`).length - 1;
    if (uses !== 1) problems.push(`the prefix ${name} is used ${uses} times`);
  }
  return problems;
}

const readSource = (): string => readFileSync(fileURLToPath(SOURCE_FILE), 'utf8').replace(/\r\n/g, '\n');
const NAMES = Object.keys(HIDDEN_KEY_PREFIX);

/** Replaces `from` by `to` once; a mutation that changes nothing would prove nothing, so it throws. */
function mutate(source: string, from: string, to: string): string {
  if (!source.includes(from)) throw new Error(`the mutation target is gone: ${from}`);
  return source.replace(from, () => to);
}

describe('the prefixes of the hidden state key parts', () => {
  it('are one per part', () => {
    expect(sharedPrefixes(HIDDEN_KEY_PREFIX)).toEqual([]);
  });

  it('the check sees two parts that share one', () => {
    expect(sharedPrefixes({ padHeld: 'h', trapHeld: 'h', other: 'o' })).toEqual([['h', ['padHeld', 'trapHeld']]]);
  });

  it('are the only way a part of the key is opened, one use per name', () => {
    expect(auditKeySource(readSource(), NAMES)).toEqual([]);
  });

  describe('the audit refuses', () => {
    const source = readSource();

    it('a table name used by two pushes', () => {
      const twice = mutate(source, '`${HIDDEN_KEY_PREFIX.pulses}${pulses.join', '`${HIDDEN_KEY_PREFIX.pulled}${pulses.join');
      expect(auditKeySource(twice, NAMES).some((p) => p.includes('is used 2 times'))).toBe(true);
    });

    it('a second argument to push', () => {
      const second = mutate(source, 'parts.push(`${HIDDEN_KEY_PREFIX.modifier}${modifier}`)', "parts.push(`${HIDDEN_KEY_PREFIX.modifier}${modifier}`, 'extra')");
      expect(auditKeySource(second, NAMES).some((p) => p.includes('2 arguments'))).toBe(true);
    });

    it('an unshift', () => {
      const front = mutate(source, 'parts.push(HIDDEN_KEY_PREFIX.prePassDone)', 'parts.unshift(HIDDEN_KEY_PREFIX.prePassDone)');
      expect(auditKeySource(front, NAMES).some((p) => p.includes('other than by a push'))).toBe(true);
    });

    it('a part opened without the table', () => {
      const bare = mutate(source, 'parts.push(HIDDEN_KEY_PREFIX.prePassDone)', "parts.push('Q')");
      expect(auditKeySource(bare, NAMES).length).toBeGreaterThan(0);
    });
  });
});

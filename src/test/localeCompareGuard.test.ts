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

/// <reference types="node" />

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Locale guard: a `localeCompare` call without a locale follows the browser
 * locale, so the order of deterministic data (ids, tags, ports) would differ
 * between machines. Use compareCodeUnits, or pass a fixed locale.
 */

/** Directories whose orderings must not depend on the user's locale. */
const GUARDED_DIRECTORIES: readonly string[] = ['src/core/', 'src/generator/', 'src/formats/'];

/** Nested directories a recursive scan must reach, or the guard is not scanning what it claims. */
const REQUIRED_NESTED_PATH_PREFIXES: readonly string[] = ['src/core/lynx/', 'src/core/cc3d/'];

/** Test files only sort their own expectations (one orders a pinned snapshot), so the guard covers production code. */
const TEST_FILE_SUFFIX = '.test.ts';

/** Reading every tracked file is slow on a cold file system cache. */
const SCAN_TIMEOUT_MS = 60_000;

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** `localeCompare(`, tolerating whitespace and optional chaining before the parenthesis. */
const LOCALE_COMPARE_CALL = /localeCompare\s*(?:\?\.)?\s*\(/g;
/** `Intl.Collator(` and `new Intl.Collator(`. */
const COLLATOR_CALL = /\bIntl\.Collator\s*\(/g;
/** The value that makes a locale argument fall back to the user's default locale. */
const DEFAULT_LOCALE_LITERAL = 'undefined';
/** Index of the locale argument: after the compared value for localeCompare, first for Collator. */
const LOCALE_COMPARE_LOCALE_INDEX = 1;
const COLLATOR_LOCALE_INDEX = 0;
const OPEN_BRACKETS = '([{';
const CLOSE_BRACKETS = ')]}';
const QUOTES = '\'"`';
const ARGUMENT_SEPARATOR = ',';
const ESCAPE = String.fromCharCode(0x5c);

/** Trimmed top-level arguments of the call whose argument list starts at `start`. */
function readArguments(source: string, start: number): string[] {
  const args: string[] = [];
  let depth = 0;
  let quote = '';
  let current = '';
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      current += ch;
      if (ch === ESCAPE) {
        i++;
        current += source[i] ?? '';
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (QUOTES.includes(ch)) {
      quote = ch;
    } else if (OPEN_BRACKETS.includes(ch)) {
      depth++;
    } else if (CLOSE_BRACKETS.includes(ch)) {
      if (depth === 0) break;
      depth--;
    } else if (ch === ARGUMENT_SEPARATOR && depth === 0) {
      args.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  args.push(current.trim());
  // An empty argument list yields a single empty string; drop it.
  return args.length === 1 && args[0] === '' ? [] : args;
}

/** Whether the argument at `localeIndex` is missing, empty or the literal `undefined`. */
function lacksLocale(args: readonly string[], localeIndex: number): boolean {
  const locale = args[localeIndex];
  return locale === undefined || locale === '' || locale === DEFAULT_LOCALE_LITERAL;
}

/** 1-based line numbers of the matches of `pattern` whose arguments carry no fixed locale. */
function findCalls(source: string, pattern: RegExp, localeIndex: number): number[] {
  const lines: number[] = [];
  for (const match of source.matchAll(pattern)) {
    const start = match.index + match[0].length;
    if (lacksLocale(readArguments(source, start), localeIndex)) {
      lines.push(source.slice(0, match.index).split('\n').length);
    }
  }
  return lines;
}

/** 1-based line numbers of the localeCompare calls and Intl.Collator constructions that carry no fixed locale. */
function findLocaleLessCalls(source: string): number[] {
  const lines = [
    ...findCalls(source, LOCALE_COMPARE_CALL, LOCALE_COMPARE_LOCALE_INDEX),
    ...findCalls(source, COLLATOR_CALL, COLLATOR_LOCALE_INDEX),
  ];
  return lines.sort((a, b) => a - b);
}

function listGuardedFiles(): string[] {
  const output = execFileSync('git', ['ls-files', '-z'], { cwd: REPO_ROOT, encoding: 'utf8' });
  return output
    .split('\0')
    .filter((path) => extname(path) === '.ts' && !path.endsWith(TEST_FILE_SUFFIX) && GUARDED_DIRECTORIES.some((dir) => path.startsWith(dir)));
}

describe('localeCompare guard', () => {
  it('finds no localeCompare call without a locale in core, generator and formats', () => {
    const hits = listGuardedFiles().flatMap((path) =>
      findLocaleLessCalls(readFileSync(resolve(REPO_ROOT, path), 'utf8')).map((line) => `${path}:${line}`)
    );
    expect(hits).toEqual([]);
  }, SCAN_TIMEOUT_MS);

  it('scans files in nested directories', () => {
    const files = listGuardedFiles();
    for (const prefix of REQUIRED_NESTED_PATH_PREFIXES) {
      expect(files.some((path) => path.startsWith(prefix))).toBe(true);
    }
  }, SCAN_TIMEOUT_MS);

  it('flags a call without a locale', () => {
    expect(findLocaleLessCalls('a.sort((x, y) => x.name.localeCompare(y.name));')).toEqual([1]);
    expect(findLocaleLessCalls('x\n(a ?? \'\').localeCompare(fn(b, c))')).toEqual([2]);
  });

  it('flags an undefined locale argument', () => {
    expect(findLocaleLessCalls('a.localeCompare(b, undefined, { numeric: true })')).toEqual([1]);
    expect(findLocaleLessCalls('a.localeCompare(b, undefined)')).toEqual([1]);
  });

  it('flags calls written with whitespace or optional chaining', () => {
    expect(findLocaleLessCalls('a.localeCompare (b)')).toEqual([1]);
    expect(findLocaleLessCalls('a.localeCompare?.(b)')).toEqual([1]);
    expect(findLocaleLessCalls('a.localeCompare ?. (b, undefined)')).toEqual([1]);
  });

  it('flags an Intl.Collator without a locale', () => {
    expect(findLocaleLessCalls('const c = new Intl.Collator();')).toEqual([1]);
    expect(findLocaleLessCalls('const c = Intl.Collator();')).toEqual([1]);
    expect(findLocaleLessCalls('const c = new Intl.Collator(undefined, { numeric: true });')).toEqual([1]);
    expect(findLocaleLessCalls('x\nconst c = new Intl.Collator (undefined);')).toEqual([2]);
  });

  it('does not flag a call with a locale', () => {
    expect(findLocaleLessCalls("a.localeCompare(b, 'en', { numeric: true })")).toEqual([]);
    expect(findLocaleLessCalls('a.localeCompare(b, SORT_LOCALE)')).toEqual([]);
    expect(findLocaleLessCalls("a.localeCompare(b, 'en')")).toEqual([]);
    expect(findLocaleLessCalls('a.localeCompare(b, SOME_LOCALE, { numeric: true })')).toEqual([]);
    expect(findLocaleLessCalls("a.localeCompare?.(b, 'en')")).toEqual([]);
  });

  it('does not flag an Intl.Collator with a locale', () => {
    expect(findLocaleLessCalls("const c = new Intl.Collator('en');")).toEqual([]);
    expect(findLocaleLessCalls('const c = new Intl.Collator(SOME_LOCALE, { numeric: true });')).toEqual([]);
  });
});

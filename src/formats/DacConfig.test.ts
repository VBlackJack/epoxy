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
import { parseDac, type DacLimits } from './DacConfig';

const LIMITS: DacLimits = { maxChars: 4096, maxLines: 8, maxLineChars: 40 };

describe('parseDac', () => {
  it('reads the file name and the known settings', () => {
    const result = parseDac('file = Set.dat\nLastLevel = 149\nRuleset = MS\nUsePasswords = n\n', LIMITS);
    expect(result).toEqual({ ok: true, config: { file: 'Set.dat', ruleset: 'ms', lastLevel: 149, usePasswords: false } });
  });

  it('accepts CRLF line breaks, a byte order mark, comments and blank lines before the file line', () => {
    const result = parseDac('\uFEFF# a comment\r\n\r\nfile=Set.dat\r\nruleset=lynx\r\nusepasswords=y\r\n', LIMITS);
    expect(result).toEqual({ ok: true, config: { file: 'Set.dat', ruleset: 'lynx', usePasswords: true } });
  });

  it('skips unknown keys, lines without an equal sign and values that do not read', () => {
    const result = parseDac('file = Set.dat\nfixlynx = y\nnonsense\nlastlevel = zero\nruleset = other\nusepasswords = maybe', LIMITS);
    expect(result).toEqual({ ok: true, config: { file: 'Set.dat' } });
  });

  it('refuses a first line that is not the file line, and a text without one', () => {
    expect(parseDac('ruleset = ms\nfile = Set.dat', LIMITS)).toEqual({ ok: false, error: 'missing_file' });
    expect(parseDac('# only a comment\n\n', LIMITS)).toEqual({ ok: false, error: 'missing_file' });
    expect(parseDac('', LIMITS)).toEqual({ ok: false, error: 'missing_file' });
  });

  it('refuses a file name that holds a folder separator or a parent segment', () => {
    for (const name of ['sub/Set.dat', 'sub\\Set.dat', '../Set.dat', '..', '']) {
      expect(parseDac(`file = ${name}`, LIMITS)).toEqual({ ok: false, error: 'bad_file_name' });
    }
  });

  it('enforces the size, line count and line length limits', () => {
    expect(parseDac('file = Set.dat', { ...LIMITS, maxChars: 5 })).toEqual({ ok: false, error: 'too_large' });
    expect(parseDac('file = Set.dat\n'.repeat(9), LIMITS)).toEqual({ ok: false, error: 'too_many_lines' });
    expect(parseDac(`file = ${'a'.repeat(40)}.dat`, LIMITS)).toEqual({ ok: false, error: 'line_too_long' });
  });

  it('ignores a last level that is not a positive integer', () => {
    expect(parseDac('file = a.dat\nlastlevel = 0', LIMITS)).toEqual({ ok: true, config: { file: 'a.dat' } });
    expect(parseDac('file = a.dat\nlastlevel = -3', LIMITS)).toEqual({ ok: true, config: { file: 'a.dat' } });
  });
});

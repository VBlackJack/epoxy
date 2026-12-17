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
 * Reader of the Tile World `.dac` series description file: a short text file whose first line names the `.dat` it
 * describes (`file = NAME`) and whose other lines are `key = value` settings. The reader is tolerant, unlike Tile World:
 * unknown keys, lines without `=`, comments and blank lines are skipped, so a player's file still imports.
 */

/** Extension of the series description files. */
export const DAC_EXTENSION = '.dac';

/** Rules a series was made for. */
export type DacRuleset = 'ms' | 'lynx';

/** What a `.dac` file says; only `file` is always present. */
export interface DacConfig {
  /** Base name of the `.dat` the series description is for, as written (compare it without regard to case). */
  file: string;
  ruleset?: DacRuleset;
  /** Last level of the series that is played in order (Tile World stops there). Read, not acted upon. */
  lastLevel?: number;
  usePasswords?: boolean;
}

/** Limits that keep a hostile file from costing anything. */
export interface DacLimits {
  /** Longest text read, in characters. */
  maxChars: number;
  maxLines: number;
  maxLineChars: number;
}

/** Why a `.dac` file was not read. */
export type DacErrorCode = 'too_large' | 'too_many_lines' | 'line_too_long' | 'missing_file' | 'bad_file_name';

export type DacParseResult = { ok: true; config: DacConfig } | { ok: false; error: DacErrorCode };

const BOM_CHAR = '\uFEFF';
const LINE_BREAK = /\r\n|\r|\n/;
const COMMENT_PREFIX = '#';
const ASSIGNMENT = '=';
const KEY_FILE = 'file';
const KEY_RULESET = 'ruleset';
const KEY_LAST_LEVEL = 'lastlevel';
const KEY_USE_PASSWORDS = 'usepasswords';
const VALUE_YES = 'y';
const VALUE_NO = 'n';
const DIGITS_ONLY = /^\d+$/;
const PATH_CHARACTERS = /[\\/]/;
const PARENT_SEGMENT = '..';
const RULESETS: readonly DacRuleset[] = ['ms', 'lynx'];

function readRuleset(value: string): DacRuleset | undefined {
  const lower = value.toLowerCase();
  return RULESETS.find((ruleset) => ruleset === lower);
}

function readLastLevel(value: string): number | undefined {
  if (!DIGITS_ONLY.test(value)) return undefined;
  const level = Number(value);
  return Number.isSafeInteger(level) && level > 0 ? level : undefined;
}

function readYesNo(value: string): boolean | undefined {
  const lower = value.toLowerCase();
  if (lower === VALUE_YES) return true;
  if (lower === VALUE_NO) return false;
  return undefined;
}

/** True for a name that is a plain file name: no folder separator and no parent segment. */
function isPlainFileName(name: string): boolean {
  return name !== '' && !PATH_CHARACTERS.test(name) && !name.includes(PARENT_SEGMENT);
}

/**
 * Reads a `.dac` text. The first line that is neither blank nor a comment must be `file = NAME`, NAME being a plain
 * file name; the keys after it are case-insensitive and a value that does not read is left out.
 */
export function parseDac(text: string, limits: DacLimits): DacParseResult {
  if (text.length > limits.maxChars) return { ok: false, error: 'too_large' };
  const body = text.startsWith(BOM_CHAR) ? text.slice(1) : text;
  const lines = body.split(LINE_BREAK);
  if (lines.length > limits.maxLines) return { ok: false, error: 'too_many_lines' };
  if (lines.some((line) => line.length > limits.maxLineChars)) return { ok: false, error: 'line_too_long' };

  let config: DacConfig | null = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (line === '' || line.startsWith(COMMENT_PREFIX)) continue;
    const at = line.indexOf(ASSIGNMENT);
    const key = at < 0 ? '' : line.slice(0, at).trim().toLowerCase();
    const value = at < 0 ? '' : line.slice(at + ASSIGNMENT.length).trim();
    if (config === null) {
      if (key !== KEY_FILE) return { ok: false, error: 'missing_file' };
      if (!isPlainFileName(value)) return { ok: false, error: 'bad_file_name' };
      config = { file: value };
      continue;
    }
    if (key === KEY_RULESET) {
      const ruleset = readRuleset(value);
      if (ruleset !== undefined) config.ruleset = ruleset;
    } else if (key === KEY_LAST_LEVEL) {
      const lastLevel = readLastLevel(value);
      if (lastLevel !== undefined) config.lastLevel = lastLevel;
    } else if (key === KEY_USE_PASSWORDS) {
      const usePasswords = readYesNo(value);
      if (usePasswords !== undefined) config.usePasswords = usePasswords;
    }
  }
  return config === null ? { ok: false, error: 'missing_file' } : { ok: true, config };
}

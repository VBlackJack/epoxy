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

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const CSS = readFileSync(resolve(__dirname, '../style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function ruleBody(selector: string): string {
  const start = CSS.indexOf(`\n${selector} {`);
  if (start < 0) throw new Error(`Missing rule ${selector}`);
  return CSS.slice(CSS.indexOf('{', start) + 1, CSS.indexOf('}', start));
}

describe('Editor palette scrolling', () => {
  it('keeps a focused tile clear of the description box stuck at the bottom of the panel', () => {
    expect(ruleBody('.editor-tile-description')).toMatch(/position:\s*sticky/);
    expect(ruleBody('.editor-palette-panel')).toMatch(/scroll-padding-bottom:\s*calc\(var\(--editor-description-height\)/);
  });
});

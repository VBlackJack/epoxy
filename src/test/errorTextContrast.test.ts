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

const CSS = readFileSync(resolve(__dirname, '../style.css'), 'utf8');

/** WCAG minimum for normal text. */
const TEXT_MIN_RATIO = 4.5;

/** Body of the first rule whose selector line is exactly `selector`, searched from `from`. */
function ruleBody(selector: string, text = CSS): string {
  const start = text.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`Rule not found: ${selector}`);
  return text.slice(text.indexOf('{', start) + 1, text.indexOf('}', start));
}

/** The whole `@media` block that opens with `prelude`, up to its matching closing brace. */
function mediaBlock(prelude: string): string {
  const start = CSS.indexOf(prelude);
  if (start < 0) throw new Error(`Media block not found: ${prelude}`);
  let depth = 0;
  for (let i = CSS.indexOf('{', start); i < CSS.length; i++) {
    if (CSS[i] === '{') depth++;
    else if (CSS[i] === '}' && --depth === 0) return CSS.slice(start, i + 1);
  }
  throw new Error(`Unclosed media block: ${prelude}`);
}

function declared(body: string, property: string): string | undefined {
  return new RegExp(String.raw`(?:^|[;\s])${property}\s*:\s*([^;]+)`).exec(body)?.[1].trim();
}

function rgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`Unsupported color: ${hex}`);
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) as [number, number, number];
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('error text contrast', () => {
  const dangerText = declared(ruleBody(':root'), '--danger-text');
  const dialogBackground = declared(ruleBody('.modal-dialog'), 'background');

  it('defines a dedicated text token for danger red', () => {
    expect(dangerText).toBeDefined();
    expect(dialogBackground).toBeDefined();
  });

  it('paints .error-text with the text token, not the fill token', () => {
    expect(declared(ruleBody('.error-text'), 'color')).toBe('var(--danger-text)');
  });

  it('reaches the WCAG 1.4.3 ratio on the modal dialog background', () => {
    expect(contrast(dangerText ?? '', dialogBackground ?? '')).toBeGreaterThanOrEqual(TEXT_MIN_RATIO);
  });
});

describe('landscape and library list rules', () => {
  const LANDSCAPE = mediaBlock(
    '@media (max-width: 980px) and (orientation: landscape) and (not ((max-width: 699px) and (pointer: fine))),',
  );

  it('keeps the level code badge at least 24 px tall in landscape', () => {
    const badge = ruleBody('  #hud-password-badge', LANDSCAPE);
    expect(declared(badge, 'min-height')).toBe('24px');
  });

  it('collapses an empty library list', () => {
    expect(declared(ruleBody('.packs-list:empty'), 'display')).toBe('none');
  });
});

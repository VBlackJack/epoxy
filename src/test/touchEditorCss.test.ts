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
import { TOUCH_OVERLAY_MAX_SHORT_SIDE_PX } from '../ui/touchOverlay';

const CSS = readFileSync(resolve(__dirname, '../style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const HTML = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');

interface Rule {
  selectors: string[];
  media: string;
  body: string;
  order: number;
}

/** Style rules with their enclosing @media prelude, in source order. Other at-rules are skipped. */
function parseRules(css: string): Rule[] {
  const rules: Rule[] = [];
  let media = '';
  const token = /(@media[^{]*)\{|([^{}]+)\{([^{}]*)\}|\}/g;
  for (let match = token.exec(css); match; match = token.exec(css)) {
    if (match[1]) media = match[1].replace(/\s+/g, ' ').trim();
    else if (match[2]) {
      const selectors = match[2].split(',').map((s) => s.trim());
      rules.push({ selectors, media, body: match[3], order: match.index });
    } else media = '';
  }
  return rules;
}

const RULES = parseRules(CSS);

function rulesFor(selector: string, declaration: RegExp): Rule[] {
  return RULES.filter((rule) => rule.selectors.includes(selector) && declaration.test(rule.body));
}

function classesOf(id: string): string[] {
  const row = new RegExp(`class="([^"]*)">\\s*<(?:label for|button id)="${id}"`).exec(HTML);
  if (row) return row[1].split(' ');
  const own = new RegExp(`<div id="${id}" class="([^"]*)"`).exec(HTML);
  if (!own) throw new Error(`No row for ${id}`);
  return own[1].split(' ');
}

describe('Options that only act on a phone', () => {
  const [hiding] = rulesFor('.drawer-section .phone-control-row', /display:\s*none/);

  it('marks the pad side and control type rows, and not the vibration row', () => {
    for (const id of ['dpad-side-select', 'touch-control-select']) {
      expect(classesOf(id)).toEqual(expect.arrayContaining(['touch-setting-row', 'phone-control-row']));
    }
    expect(classesOf('haptics-setting-row')).not.toContain('phone-control-row');
  });

  it('hides them for a finger only, past the short side of the phone overlay', () => {
    const limit = TOUCH_OVERLAY_MAX_SHORT_SIDE_PX + 1;
    expect(hiding.media).toBe(`@media (pointer: coarse) and (min-width: ${limit}px) and (min-height: ${limit}px)`);
  });

  it('hides them after the rule that shows the touch rows, which it overrides', () => {
    const [showing] = rulesFor('.drawer-section .touch-setting-row', /display:\s*flex/);
    expect(hiding.order).toBeGreaterThan(showing.order);
  });
});

describe('Editor palette on a finger screen', () => {
  const defaults = rulesFor(':root', /--editor-description-height:/)[0];
  const overrides: ReadonlyArray<[string, RegExp]> = [
    ['.editor-palette-panel .editor-panel-title', /clip-path/],
    ['.editor-tile-description p', /display:\s*inline/],
    ["#editor-view:not([data-layout='one'])", /--editor-description-height/],
    ["#editor-view:not([data-layout='one']) .editor-tile-description:focus", /height:\s*var\(--editor-description-open-height\)/],
    ["#editor-view[data-layout='one'] .editor-tile-description", /position:\s*static/],
    [':root', /--editor-stage-compact-height:\s*52dvh/],
    ['.editor-category-tabs', /flex-wrap:\s*nowrap/],
    ['.editor-tab-btn', /flex:\s*0 0 auto/]
  ];

  it.each(overrides)('overrides the defaults for a finger only: %s', (selector, declaration) => {
    const found = rulesFor(selector, declaration);
    expect(found.length).toBeGreaterThan(0);
    for (const rule of found) {
      expect(rule.media).toContain('(pointer: coarse)');
      expect(rule.order).toBeGreaterThan(defaults.order);
    }
  });

  it('gives a portrait tablet its stage height after the default it overrides', () => {
    const [fallback] = rulesFor(':root', /--editor-stage-compact-height:\s*60dvh/);
    const [finger] = rulesFor(':root', /--editor-stage-compact-height:\s*52dvh/);
    expect(finger.order).toBeGreaterThan(fallback.order);
  });

  it('keeps the scrolling tab row from shrinking away in a short landscape panel', () => {
    const [row] = rulesFor('.editor-category-tabs', /flex-wrap:\s*nowrap/);
    expect(row.media).toContain('(max-height: 600px)');
    expect(row.body).toMatch(/flex-shrink:\s*0/);
  });

  it('balances the drawer labels for a finger only', () => {
    const balanced = rulesFor('.drawer-section .lang-box label', /text-wrap:\s*balance/);
    expect(balanced.map((rule) => rule.media)).toEqual(['@media (pointer: coarse)']);
  });

  it('keeps the description box in the flow in the one column layout only', () => {
    const still = RULES.filter((rule) => rule.selectors.some((s) => s.includes('.editor-tile-description')) && /position:\s*static/.test(rule.body));
    expect(still.map((rule) => rule.selectors)).toEqual([["#editor-view[data-layout='one'] .editor-tile-description"]]);
  });
});

describe('New pack form on a finger screen', () => {
  it('moves to the top of the library column for a finger only', () => {
    const ordered = RULES.filter((rule) => rule.selectors.some((s) => s.startsWith('.packs-library')) && /(^|[;\s])order:/.test(rule.body));
    expect(ordered.map((rule) => [rule.selectors[0], rule.media, /order:\s*(-?\d+)/.exec(rule.body)?.[1]])).toEqual([
      ['.packs-library > h4', '@media (pointer: coarse)', '-2'],
      ['.packs-library > .packs-new-form', '@media (pointer: coarse)', '-1']
    ]);
  });
});

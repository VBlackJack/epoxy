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

interface Rule {
  selectors: string[];
  media: string[];
  body: string;
}

/** Minimal scanner: style rules with their enclosing @media/@supports prelude. Keyframes are skipped. */
function parseRules(css: string): Rule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: Rule[] = [];
  const stack: string[] = [];
  let prelude = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '{') {
      const head = prelude.replace(/\s+/g, ' ').trim();
      prelude = '';
      if (head.startsWith('@media') || head.startsWith('@supports')) {
        stack.push(head);
        i++;
        continue;
      }
      let depth = 1;
      let j = i + 1;
      while (j < text.length && depth > 0) {
        if (text[j] === '{') depth++;
        else if (text[j] === '}') depth--;
        j++;
      }
      if (!head.startsWith('@')) {
        rules.push({
          selectors: head.split(',').map((x) => x.trim()),
          media: [...stack],
          body: text.slice(i + 1, j - 1),
        });
      }
      i = j;
    } else if (ch === '}') {
      stack.pop();
      prelude = '';
      i++;
    } else {
      prelude += ch;
      i++;
    }
  }
  return rules;
}

const RULES = parseRules(CSS);

const PORTRAIT_MEDIA = '(max-width: 980px) and (orientation: portrait)';

/** Style rules whose selector list mentions the given selector text. */
function rulesFor(selector: string) {
  return RULES.filter((r) => r.selectors.some((s) => s.includes(selector)));
}

/** Declaration value of a property in a rule body, or null. */
function decl(body: string, property: string): string | null {
  const match = new RegExp(String.raw`(?:^|[;\s])${property}\s*:\s*([^;]+)`).exec(body);
  return match ? match[1].trim().replace(/\s+/g, ' ') : null;
}

describe('landscape board layout (text checks)', () => {
  it('the scanner reaches rules inside media queries', () => {
    expect(rulesFor('.viewport-wrapper').some((r) => r.media.length > 0)).toBe(true);
  });

  it('no wrapper rule outside the classic portrait query keeps a square aspect ratio', () => {
    const offenders = rulesFor('.viewport-wrapper').filter((r) => {
      const ratio = decl(r.body, 'aspect-ratio');
      return ratio !== null && /^1(\s*\/\s*1)?$/.test(ratio) && !r.media.some((m) => m.includes(PORTRAIT_MEDIA));
    });
    expect(offenders).toEqual([]);
  });

  it('the classic portrait query keeps the board square', () => {
    const portrait = rulesFor('.viewport-wrapper').filter((r) => r.media.some((m) => m.includes(PORTRAIT_MEDIA)));
    expect(portrait.length).toBeGreaterThan(0);
    for (const rule of portrait) expect(decl(rule.body, 'aspect-ratio')).toBe('1');
  });

  it('the landscape phone board size variable is gone', () => {
    expect(CSS).not.toContain('--land-board-size');
  });

  it('the wrapper and the overlay screen paint the board backdrop variable', () => {
    const wrapper = RULES.find((r) => r.selectors.includes('.viewport-wrapper') && r.media.length === 0);
    expect(wrapper && decl(wrapper.body, 'background')).toBe('var(--board-backdrop, #000)');
    const overlay = RULES.find((r) => r.selectors.includes('body.touch-overlay .play-shell .lcd-screen'));
    expect(overlay && decl(overlay.body, 'background')).toBe('var(--board-backdrop, #000)');
  });

  it('the desktop board has an explicit clamped width and a height from one variable chain', () => {
    const desktop = RULES.find((r) => r.selectors.includes('.play-shell .viewport-wrapper') && r.media.length === 0);
    expect(desktop).toBeDefined();
    const body = desktop!.body;
    expect(decl(body, 'height')).toBe('var(--board-h)');
    const width = decl(body, 'width') ?? '';
    expect(width).toMatch(/^clamp\(/);
    expect(width).toContain('var(--board-fit-width)');
    expect(width).not.toBe('auto');
    expect(decl(body, 'aspect-ratio')).toBeNull();
    expect(decl(body, '--board-h')).toContain('3 / 4');
  });

  it('the classic landscape chrome height covers the real top chrome', () => {
    expect(CSS).toMatch(/--land-chrome-height:\s*51px;/);
  });

  it('the classic landscape phone grid gives the board the flexible column', () => {
    const grid = RULES.find((r) => r.selectors.includes('.lcd-screen') && decl(r.body, 'grid-template-columns') !== null && r.media.some((m) => m.includes('orientation: landscape')));
    expect(grid && decl(grid.body, 'grid-template-columns')).toBe(
      'var(--land-pad-col) minmax(0, 1fr) var(--land-hud-min)',
    );
  });

  it('the hint banner and the status toast are capped and centred', () => {
    for (const selector of ['.hint-banner', '.status-toast']) {
      const rule = RULES.find((r) => r.selectors.includes(selector) && r.media.length === 0);
      expect(rule, selector).toBeDefined();
      expect(decl(rule!.body, 'max-width'), selector).toBe('min(calc(100% - 16px), 40rem)');
      expect(decl(rule!.body, 'margin-inline'), selector).toBe('auto');
    }
  });
});

describe('phone screens (text checks)', () => {
  const inMedia = (selector: string, ...queries: string[]) =>
    RULES.filter((r) => r.selectors.includes(selector) && queries.every((q) => r.media.some((m) => m.includes(q))));
  const value = (selector: string, property: string, ...queries: string[]) =>
    inMedia(selector, ...queries)
      .map((r) => decl(r.body, property))
      .filter((found) => found !== null)
      .pop();

  const COARSE = '(pointer: coarse)';
  const LANDSCAPE_PHONE = '(max-height: 600px)';

  it('lets the level list scroll with its dialog on a phone on its side, Close pinned', () => {
    expect(value('.scores-table-wrapper', 'max-height', COARSE, LANDSCAPE_PHONE)).toBe('none');
    expect(value('.scores-table-wrapper', 'overflow-y', COARSE, LANDSCAPE_PHONE)).toBe('visible');
    expect(value('.scores-table-wrapper', 'flex', COARSE, LANDSCAPE_PHONE)).toBe('none');
    expect(value('.scores-footer', 'position', COARSE, LANDSCAPE_PHONE)).toBe('sticky');
  });

  it('keeps the compact editor buttons on a phone on its side', () => {
    expect(value('#editor-view .hud-btn', 'min-height', COARSE, LANDSCAPE_PHONE)).toBe('32px');
  });

  it('keeps the pinned actions off the inventory of a phone on its side', () => {
    const panel = 'body:not(.touch-overlay) .play-shell .hud-panel';
    expect(value(`${panel} .inventory-section`, 'padding-block', COARSE, LANDSCAPE_PHONE)).toBe('0');
    expect(CSS.replace(/\s+/g, ' ')).toContain(`${panel} :is(.hud-Quick-actions, .hud-action-grid) { gap: 0.1rem; }`);
  });

  it('leaves the first line of a portrait full screen editor to the button that leaves full screen', () => {
    const toolbar = 'body.fullscreen-mode.editor-mode .editor-toolbar';
    expect(value(toolbar, 'margin-top', COARSE, 'orientation: portrait')).toBe('calc(44px + 0.4rem)');
  });

  it('wraps the last editor toolbar group', () => {
    expect(value('.editor-toolbar-end', 'flex-wrap')).toBe('wrap');
  });

  it('gives dialog text fields the touch height and dialog buttons the 12px floor', () => {
    const field = ".modal-dialog input:not([type='checkbox'], [type='radio'], [type='range'], [type='file'])";
    // The selector list splitter breaks the :not() list, so the field is looked up in the source.
    expect(CSS.replace(/\s+/g, ' ')).toContain(`.modal-dialog select, ${field}, .appearance-card button`);
    for (const selector of ['.modal-dialog .hud-btn', '#appearance-close']) {
      expect(value(selector, 'font-size', COARSE), selector).toBe('max(12px, 0.75rem)');
    }
  });

  it('keeps the detail of a pack reachable in "My packs" on a phone, upright or on its side', () => {
    expect(value('.packs-layout > *', 'flex', '(max-width: 720px)')).toBe('none');
    expect(value('.packs-detail', 'overflow', '(max-width: 720px)')).toBe('visible');
    expect(value('.modal-dialog.wide-dialog.packs-dialog', 'overflow-y', COARSE, LANDSCAPE_PHONE)).toBe('auto');
    expect(value('.packs-layout', 'flex', COARSE, LANDSCAPE_PHONE)).toBe('none');
    expect(value('.packs-layout', 'overflow', COARSE, LANDSCAPE_PHONE)).toBe('visible');
    expect(value('.packs-detail', 'overflow', COARSE, LANDSCAPE_PHONE)).toBe('visible');
  });

  it('scrolls the library column of "My packs" on a short screen, the list keeping two rows', () => {
    expect(value('.packs-library', 'overflow-y')).toBe('auto');
    expect(value('.packs-library > *', 'flex-shrink')).toBe('0');
    expect(value('.packs-library > .packs-list', 'flex-shrink')).toBe('1');
    expect(value('.packs-library > .packs-list:has(> li + li)', 'min-height')).toBe('11.25rem');
  });

  it('unpins the actions where the panel of a phone on its side is shorter than its content', () => {
    const actions = 'body:not(.touch-overlay) .play-shell .hud-panel .hud-Quick-actions';
    expect(value(actions, 'position', COARSE, 'orientation: landscape', '(max-height: 374px)')).toBe('static');
    // The last rule wins: it has to come after the one that pins them.
    expect(inMedia(actions, COARSE, 'orientation: landscape').map((r) => decl(r.body, 'position'))).toEqual(['sticky', 'static']);
  });

  it('sticks the column titles of the level list to the edge of its dialog on a phone on its side', () => {
    const padding = value('.modal-dialog', 'padding');
    expect(padding).toBe('1.4rem');
    expect(value('.scores-table th', 'top', COARSE, LANDSCAPE_PHONE)).toBe(`-${padding}`);
  });

  it('also leaves that line to the button on a tablet on its side', () => {
    const toolbar = 'body.fullscreen-mode.editor-mode .editor-toolbar';
    expect(value(toolbar, 'margin-top', '(pointer: coarse) and (min-height: 601px)')).toBe('calc(44px + 0.4rem)');
  });

  it('keeps the full screen editor tools clear of that button on a short screen on its side', () => {
    const toolbar = 'body.fullscreen-mode.editor-mode .editor-toolbar';
    const short = [COARSE, 'orientation: landscape', LANDSCAPE_PHONE];
    expect(value(toolbar, 'display', ...short)).toBe('block');
    expect(value(`${toolbar}::before`, 'float', ...short)).toBe('right');
    expect(value(`${toolbar}::before`, 'width', ...short)).toBe('10rem');
    expect(value(`${toolbar} .editor-toolbar-group`, 'display', ...short)).toBe('contents');
    expect(value(`${toolbar} .editor-toolbar-end`, 'display', ...short)).toBe('contents');
    const menu = 'body.fullscreen-mode.editor-mode .editor-stamps-menu';
    expect(value(menu, 'max-height', ...short)).toBe('calc(100dvh - 6rem)');
    expect(value(menu, 'overflow-y', ...short)).toBe('auto');
  });
});

describe('tablet on its side (text checks)', () => {
  const TABLET = '(pointer: coarse) and (orientation: landscape) and (min-width: 981px) and (min-height: 601px)';
  const SCOPE = 'body:not(.touch-overlay)';
  const value = (selector: string, property: string) =>
    RULES.filter((r) => r.selectors.includes(selector) && r.media.length === 1 && r.media[0] === `@media ${TABLET}`)
      .map((r) => decl(r.body, property))
      .pop();

  it('stands the level panel and the pad in one column beside the board', () => {
    const screen = `${SCOPE} .play-shell .lcd-screen`;
    expect(value(screen, 'grid-template-columns')).toBe('minmax(0, 1fr) var(--tablet-column)');
    expect(value(`${SCOPE} .viewport-wrapper`, 'grid-row')).toBe('1 / -1');
    expect(value(`${SCOPE} .play-shell .hud-panel`, 'grid-column')).toBe('2');
    expect(value(`${SCOPE} .play-shell .mobile-touch-bar`, 'grid-column')).toBe('2');
  });

  it('sizes the screen from the window so that only the panel scrolls', () => {
    expect(value(`${SCOPE} .play-shell .lcd-screen`, 'height')).toContain('100dvh - var(--top-bar-height)');
    expect(value(`${SCOPE} .play-shell .hud-panel`, 'overflow-y')).toBe('auto');
  });

  it('gives the slots a finger-sized height, lower only for many kinds on the shortest screens', () => {
    expect(value(':root', '--tablet-slot')).toBe('44px');
    expect(value(':root', '--tablet-slot-many')).toBe('44px');
    const lowered = RULES.filter(
      (r) => r.media.some((m) => m.includes(TABLET)) && r.selectors.includes(':root') && r.media[0] !== `@media ${TABLET}`,
    );
    expect(lowered.map((r) => r.media[0])).toEqual([`@media ${TABLET} and (max-height: 720px)`]);
    expect(decl(lowered[0].body, '--tablet-slot')).toBeNull();
    expect(decl(lowered[0].body, '--tablet-slot-many')).toBe('28px');
  });

  it('lets the keyboard follow the order the panel shows', () => {
    expect(value(`${SCOPE} .play-shell .hud-panel`, 'reading-flow')).toBe('flex-visual');
  });

  it('does not show twice the buttons that stand beside the pad', () => {
    for (const id of ['#hud-btn-undo', '#hud-btn-objective', '#hud-btn-restart']) {
      expect(value(`${SCOPE} ${id}`, 'display'), id).toBe('none');
    }
  });

  it('keeps this layout in full screen, only the header rules leaving it out', () => {
    const inTablet = RULES.filter((r) => r.media.some((m) => m.includes(TABLET)));
    const header = /\.top-bar|\.brand-subtitle|\.top-controls|\.pack-box|#pack-select/;
    const play = inTablet.flatMap((r) => r.selectors).filter((s) => !header.test(s));
    expect(play).toContain(`${SCOPE} .play-shell .lcd-screen`);
    expect(play.filter((s) => s.includes(':not(.fullscreen-mode)'))).toEqual([]);
  });

  it('counts no header height in full screen', () => {
    expect(value('body.fullscreen-mode', '--top-bar-height')).toBe('0px');
  });

  it('leaves the line of the button that leaves full screen above the level panel', () => {
    const panel = 'body.fullscreen-mode:not(.touch-overlay) .play-shell .hud-panel';
    expect(value(panel, 'margin-top')).toBe('calc(44px + 0.4rem)');
  });
});

describe('the button that leaves full screen and its neighbours (text checks)', () => {
  it('has its room reserved at the end of the strip of an upright page', () => {
    const strip = 'body.fullscreen-mode:not(.touch-overlay) .play-shell .lcd-screen .touch-strip';
    const rule = RULES.find((r) => r.selectors.includes(strip) && r.media.some((m) => m.includes(PORTRAIT_MEDIA)));
    expect(rule && decl(rule.body, 'padding-right')).toBe('var(--fs-exit-reserve)');
    const root = RULES.find((r) => r.selectors.includes(':root') && decl(r.body, '--fs-exit-reserve') !== null);
    expect(root && decl(root.body, '--fs-exit-reserve')).toBe('10.5rem');
  });

  it('centers the labels of the buttons that are 44px high under a finger', () => {
    for (const selector of ['.mobile-menu-toggle', '.mobile-fs-toggle', '.floating-fs-exit', '#hud-btn-options-drawer']) {
      const rules = RULES.filter((r) => r.selectors.includes(selector) && r.media.length === 0);
      expect(rules.some((r) => decl(r.body, 'align-items') === 'center'), selector).toBe(true);
      expect(rules.some((r) => decl(r.body, 'justify-content') === 'center'), selector).toBe(true);
    }
  });
});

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

// @vitest-environment happy-dom

/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ScoresModal } from '../ui/scoresModal';

const CSS = readFileSync(resolve(process.cwd(), 'src/style.css'), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');

const BAR_CONTROLS = [
  'pack-select',
  'btn-levels-modal',
  'btn-mode-play',
  'btn-mode-editor',
  'btn-fullscreen-toggle',
  'btn-help-top',
  'btn-options-menu'
];

const PHONE_CONTROLS = ['btn-mobile-levels', 'btn-mobile-fullscreen', 'btn-mobile-menu'];

const REMOVED = [
  'btn-header-packs',
  'btn-procedural-pack',
  'btn-import-pack',
  'btn-appearance',
  'procedural-seed-box',
  'btn-copy-seed'
];

/** Declarations of the top level rules written with exactly this selector. */
function topLevel(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...CSS.matchAll(new RegExp(`^${escaped} \\{\\n([^}]*)\\}`, 'gm'))].map((match) => match[1]).join('');
}

describe('the title bar', () => {
  beforeEach(() => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
    const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? '';
    document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/gi, '');
  });

  const ids = (selector: string): string[] => [...document.querySelectorAll(selector)].map((el) => el.id);

  it('holds seven controls, and three on a phone', () => {
    expect(ids('.top-controls :is(button, select)')).toEqual(BAR_CONTROLS);
    expect(ids('.mobile-header-actions button')).toEqual(PHONE_CONTROLS);
    expect(ids('.top-bar :is(button, select)')).toHaveLength(BAR_CONTROLS.length + PHONE_CONTROLS.length);
    for (const id of REMOVED) expect(document.getElementById(id), id).toBeNull();
    expect(document.querySelector('.brand-subtitle')).toBeNull();
  });

  it('names both full screen icon buttons without any text', () => {
    for (const id of ['btn-fullscreen-toggle', 'btn-mobile-fullscreen']) {
      const button = document.getElementById(id) as HTMLElement;
      expect(button.getAttribute('data-i18n-aria-label'), id).toBe('app.header.fullscreen_toggle.action');
      expect(button.getAttribute('data-i18n-title'), id).toBe('app.header.fullscreen_toggle.hint');
      expect(button.hasAttribute('data-i18n'), id).toBe(false);
      expect(button.textContent?.trim(), id).toBe('');
      expect(button.querySelector('svg')?.getAttribute('aria-hidden'), id).toBe('true');
    }
  });

  it('keeps the file inputs the import paths click', () => {
    for (const id of ['pack-file-input', 'pack-folder-input', 'tws-file-input']) {
      expect(document.getElementById(id), id).not.toBeNull();
    }
  });

  it('leaves in the menu what it no longer shows', () => {
    for (const id of ['btn-drawer-appearance', 'btn-drawer-packs', 'btn-drawer-procedural', 'btn-drawer-import', 'drawer-seed-box']) {
      expect(document.getElementById(id)?.closest('#options-drawer'), id).not.toBeNull();
    }
    expect(document.getElementById('btn-drawer-import')?.getAttribute('data-i18n-title')).toBe('app.packs.import_formats.label');
  });

  it('opens the level list from the phone button as from the other one', () => {
    const openModal = vi.fn();
    new ScoresModal({ openModal, closeModal: vi.fn(), bindBackdropClose: vi.fn() } as never).bind();
    document.getElementById('btn-levels-modal')?.click();
    document.getElementById('btn-mobile-levels')?.click();
    expect(openModal).toHaveBeenCalledTimes(2);
  });
});

describe('the title bar styles (text checks)', () => {
  const SHOWN = 'body:not(.fullscreen-mode):not(.touch-overlay)';

  it('never wraps, and only lets the pack select shrink', () => {
    expect(topLevel('.top-bar')).toContain('flex-wrap: nowrap;');
    expect(CSS).not.toMatch(/\.top-bar \{[^}]*flex-wrap: wrap/);
    expect(topLevel('.top-bar .nav-btn')).toContain('flex: none;');
    expect(topLevel('.top-bar .nav-btn')).toContain('white-space: nowrap;');
    expect(topLevel('#pack-select')).toContain('flex: 0 1 16rem;');
    expect(topLevel('#pack-select')).toContain('min-width: 7rem;');
  });

  it('gives way to the phone buttons at 42em only', () => {
    expect(CSS).toMatch(/@media \(max-width: 42em\) \{(?:[^{}]*\{[^}]*\})*?\s*\.top-controls \{\s*display: none;/);
    expect(CSS.match(/\.top-controls \{\s*display: none;/g)).toHaveLength(1);
  });

  it('keeps the import formats in the menu for a pointer that cannot hover', () => {
    expect(CSS).toContain(`@media (hover: hover) and (not (max-width: 42em)) {\n  ${SHOWN} .import-formats-hint {`);
    expect(CSS.match(/\.import-formats-hint \{\s*display: none;/g)).toHaveLength(1);
  });

  it('hides the repeated menu entries only while the header is on screen', () => {
    expect(topLevel('#btn-drawer-levels')).toContain('display: none;');
    expect(CSS).toContain('body.fullscreen-mode #btn-drawer-levels,\nbody.touch-overlay #btn-drawer-levels {\n  display: block;');
    const repeated = `${SHOWN} :is(.drawer-pack-block, .drawer-mode-switch, #btn-help-modal)`;
    expect(CSS).toContain(`@media not all and (max-width: 42em) {\n  ${repeated} {\n    display: none;\n  }\n}`);
    // No other rule may hide them: in full screen and under the touch overlay the menu is the only way.
    expect(CSS).not.toMatch(/(?:^|\n)\s*(?:\.drawer-pack-block|#btn-help-modal) \{[^}]*display: none/);
  });
});

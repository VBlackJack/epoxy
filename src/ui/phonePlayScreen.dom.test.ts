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

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHeldStrip } from './inventoryHud';
import { watchSecondFinger } from './joystick';
import { COARSE_POINTER_QUERY, isTouchInput, MOUSE_QUERY, syncInputClass, TOUCH_INPUT_CLASS } from './touchOverlay';
import { HUD_BUMP_CLASS } from './uiConstants';

const HTML = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
const CSS = readFileSync(resolve(process.cwd(), 'src/style.css'), 'utf8');

function mountPage(): void {
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(HTML)?.[1] ?? '';
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/gi, '');
  document.body.className = '';
}

/** A window that matches exactly the given media queries. */
function windowMatching(...queries: string[]): Window {
  return { matchMedia: (query: string) => ({ matches: queries.includes(query) }) } as unknown as Window;
}

describe('texts by input type', () => {
  it('is touch only when the pointer is coarse and no mouse is there', () => {
    expect(isTouchInput(windowMatching(COARSE_POINTER_QUERY))).toBe(true);
    // A pen digitizer: fine but without hover, so the mouse query does not match.
    expect(isTouchInput(windowMatching(COARSE_POINTER_QUERY, '(any-pointer: fine)'))).toBe(true);
    expect(isTouchInput(windowMatching(COARSE_POINTER_QUERY, MOUSE_QUERY))).toBe(false);
    expect(isTouchInput(windowMatching(MOUSE_QUERY))).toBe(false);
    expect(isTouchInput(windowMatching())).toBe(false);
    expect(MOUSE_QUERY).toBe('(any-pointer: fine) and (any-hover: hover)');
    syncInputClass(windowMatching('(pointer: coarse)'), document.body);
    expect(document.body.classList.contains(TOUCH_INPUT_CLASS)).toBe(true);
    syncInputClass(windowMatching(), document.body);
    expect(document.body.classList.contains(TOUCH_INPUT_CLASS)).toBe(false);
  });

  it('gives the first card a short touch list with no key and a keys list of at most four lines', () => {
    mountPage();
    const touch = document.querySelectorAll('#onboarding-modal .touch-only li');
    const keys = document.querySelectorAll('#onboarding-modal .keys-only li');
    expect(touch.length).toBe(3);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.length).toBeLessThanOrEqual(4);
    for (const locale of ['en', 'fr']) {
      const messages = JSON.parse(readFileSync(resolve(process.cwd(), `src/locales/${locale}.json`), 'utf8'));
      const lines = Object.values(messages.hud.onboarding_modal.touch).map((line) => (line as { label: string }).label);
      expect(lines.join(' ')).not.toMatch(/\b(U|R|H|WASD|ZQSD)\b/);
    }
  });
});

describe('page markup', () => {
  beforeEach(mountPage);

  it('keeps one full screen button and puts Solution in the menu, not in the action row', () => {
    expect(document.getElementById('mobile-btn-fullscreen')).toBeNull();
    expect(document.getElementById('btn-mobile-fullscreen')).not.toBeNull();
    expect(document.getElementById('mobile-btn-solution')?.closest('#options-drawer')).not.toBeNull();
  });

  it('holds the held items line inside the status strip', () => {
    expect(document.getElementById('touch-strip-held')?.parentElement?.id).toBe('touch-strip');
  });

  it('never lets a drawer rule show a hidden inventory slot', () => {
    const selectors = CSS.match(/body\.touch-overlay\.touch-drawers \.hud-panel \.inv-slot[^,{]*(?=[,{])/g) ?? [];
    const sizing = selectors.filter((selector) => !/\bimg\b/.test(selector) && !/:not\(\.owned\)\s*$/.test(selector.trim()));
    expect(sizing.length).toBeGreaterThan(0);
    for (const selector of sizing) expect(selector).toContain(':not(.inv-slot-hidden)');
  });
});

describe('held items line', () => {
  const boots = { id: 'boots_water', name: 'Flippers', badge: '', iconUrl: 'data:,' };
  const key = { id: 'key_red', name: 'Red key', badge: 'x2', iconUrl: 'data:,' };
  let line: HTMLElement;

  beforeEach(() => {
    mountPage();
    line = document.getElementById('touch-strip-held') as HTMLElement;
  });

  it('takes no room until something is held, then shows icon and count', () => {
    renderHeldStrip(line, [], 'none', false);
    expect(line.classList.contains('hidden')).toBe(true);
    renderHeldStrip(line, [key], 'held', false);
    expect(line.classList.contains('hidden')).toBe(false);
    expect(line.querySelectorAll('.held-item img')).toHaveLength(1);
    expect(line.textContent).toBe('x2');
    expect(line.getAttribute('aria-label')).toBe('held');
  });

  it('redraws the icons of a new render style without a pulse', () => {
    renderHeldStrip(line, [boots], 'a', false);
    renderHeldStrip(line, [{ ...boots, iconUrl: 'data:,new' }], 'a', true);
    expect(line.querySelector('img')?.getAttribute('src')).toBe('data:,new');
    expect(line.querySelectorAll(`.${HUD_BUMP_CLASS}`)).toHaveLength(0);
    expect(line.classList.contains(HUD_BUMP_CLASS)).toBe(false);
  });

  it('pulses what is picked up, and the line when something is used', () => {
    renderHeldStrip(line, [boots], 'a', false);
    renderHeldStrip(line, [key, boots], 'b', true);
    const chips = line.querySelectorAll('.held-item');
    expect(chips[0].classList.contains(HUD_BUMP_CLASS)).toBe(true);
    expect(chips[1].classList.contains(HUD_BUMP_CLASS)).toBe(false);
    renderHeldStrip(line, [boots], 'c', true);
    expect(line.classList.contains(HUD_BUMP_CLASS)).toBe(true);
  });
});

describe('a second finger on the board', () => {
  let screen: HTMLElement;
  let board: HTMLElement;
  let button: HTMLElement;
  let reached: number[];
  let onSecond: ReturnType<typeof vi.fn<() => void>>;
  let stop: () => void;

  const down = (target: HTMLElement, pointerId: number, isPrimary: boolean): void => {
    target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId, pointerType: 'touch', isPrimary }));
  };
  const up = (pointerId: number): void => {
    board.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId, pointerType: 'touch' }));
  };

  beforeEach(() => {
    document.body.innerHTML = '<div id="s"><div class="joystick-zone"></div><button type="button">x</button></div>';
    screen = document.getElementById('s') as HTMLElement;
    board = screen.firstElementChild as HTMLElement;
    button = screen.lastElementChild as HTMLElement;
    reached = [];
    board.addEventListener('pointerdown', (e) => reached.push(e.pointerId));
    onSecond = vi.fn<() => void>();
    stop = watchSecondFinger(screen, onSecond);
  });

  afterEach(() => stop());

  it('cancels and keeps the second finger from the board', () => {
    down(board, 1, true);
    down(board, 2, false);
    expect(onSecond).toHaveBeenCalledTimes(1);
    expect(reached).toEqual([1]);
  });

  it('leaves a thumb on a button and the next single finger alone', () => {
    down(button, 1, true);
    down(board, 2, false);
    up(2);
    down(board, 3, false);
    expect(onSecond).not.toHaveBeenCalled();
    expect(reached).toEqual([2, 3]);
  });
});

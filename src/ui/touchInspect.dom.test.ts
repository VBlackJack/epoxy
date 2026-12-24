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
import { getFocusableElements } from './dialog';
import { bindBoardInspect, TouchInspect } from './touchInspect';
import {
  FULLSCREEN_CLASS,
  TOUCH_OVERLAY_MAX_SHORT_SIDE_PX,
  pauseCardLeadsToMenus,
  syncMenuExitFullscreen
} from './touchOverlay';
import { TOUCH_INSPECT_MS } from './uiConstants';

const MAIN = readFileSync(resolve(process.cwd(), 'src/main.ts'), 'utf8');

describe('inspection from a tap', () => {
  const show = vi.fn();
  const clear = vi.fn();
  let inspect: TouchInspect<number>;

  beforeEach(() => {
    vi.useFakeTimers();
    show.mockReset();
    clear.mockReset();
    inspect = new TouchInspect<number>(show, clear, TOUCH_INSPECT_MS);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows at once and clears after the delay', () => {
    inspect.inspect(1);
    expect(show).toHaveBeenCalledWith(1);
    vi.advanceTimersByTime(TOUCH_INSPECT_MS - 1);
    expect(clear).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('starts the delay over on each new tap', () => {
    inspect.inspect(1);
    vi.advanceTimersByTime(TOUCH_INSPECT_MS - 1);
    inspect.inspect(2);
    vi.advanceTimersByTime(TOUCH_INSPECT_MS - 1);
    expect(clear).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('clears at once on a flush, only while a tap inspection runs', () => {
    inspect.flush();
    expect(clear).not.toHaveBeenCalled();
    inspect.inspect(1);
    inspect.flush();
    vi.advanceTimersByTime(TOUCH_INSPECT_MS);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('leaves the inspection to a mouse that took over, also at a level load', () => {
    inspect.inspect(1);
    inspect.cancel();
    inspect.flush();
    vi.advanceTimersByTime(TOUCH_INSPECT_MS);
    expect(clear).not.toHaveBeenCalled();
  });

  it('is wired to the tap, the mouse, the level load and the editor in main.ts', () => {
    expect(MAIN).toContain('if (inspect) this.touchInspect.inspect(gridPt);');
    expect(MAIN).toContain('bindBoardInspect(this.gameCanvas, this.touchInspect, {');
    expect(MAIN.match(/this\.touchInspect\.flush\(\);/g)).toHaveLength(2);
  });
});

describe('inspection by the board events', () => {
  const hover = vi.fn();
  let canvas: HTMLCanvasElement;
  let inspect: TouchInspect<number>;

  const pointer = (type: string, pointerType: string): void => {
    canvas.dispatchEvent(new PointerEvent(type, { pointerType }));
  };
  const mouse = (type: string): void => {
    canvas.dispatchEvent(new MouseEvent(type));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    hover.mockReset();
    canvas = document.createElement('canvas');
    inspect = new TouchInspect<number>(hover, () => hover(null), TOUCH_INSPECT_MS);
    bindBoardInspect(canvas, inspect, { isActive: () => true, cellAt: () => 1, hover });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('ends the inspection of a slow still touch after the delay', () => {
    pointer('pointerdown', 'touch');
    mouse('mousemove');
    expect(hover).toHaveBeenLastCalledWith(1);
    vi.advanceTimersByTime(TOUCH_INSPECT_MS);
    expect(hover).toHaveBeenLastCalledWith(null);
  });

  it('ends it at once on a flush', () => {
    pointer('pointerdown', 'touch');
    mouse('mousemove');
    inspect.flush();
    expect(hover).toHaveBeenLastCalledWith(null);
  });

  it.each(['mouse', 'pen'])('keeps a %s hover with no timer', (type) => {
    pointer('pointermove', type);
    mouse('mousemove');
    vi.advanceTimersByTime(TOUCH_INSPECT_MS);
    inspect.flush();
    expect(hover.mock.calls).toEqual([[1]]);
  });

  it('keeps the inspection when a mouse takes over a pending tap', () => {
    inspect.inspect(1);
    pointer('pointermove', 'mouse');
    mouse('mousemove');
    vi.advanceTimersByTime(TOUCH_INSPECT_MS);
    expect(hover).not.toHaveBeenCalledWith(null);
  });

  it('clears when the mouse leaves', () => {
    pointer('pointermove', 'mouse');
    mouse('mousemove');
    mouse('mouseleave');
    expect(hover).toHaveBeenLastCalledWith(null);
  });
});

describe('pause card way to levels and options', () => {
  it('is what main.ts asks, with the short side of the window', () => {
    expect(MAIN).toMatch(/pauseCardLeadsToMenus\(\{\s*overlayActive: this\.touchOverlayActive,\s*touchInput: isTouchInput\(window\),\s*shortSide: Math\.min\(window\.innerWidth, window\.innerHeight\)\s*\}\)/);
    expect(MAIN).toContain("byId('overlay-btn-levels')?.classList.toggle('hidden', !menuPause);");
    expect(MAIN).toContain('syncMenuExitFullscreen(document);');
  });

  const PHONE = TOUCH_OVERLAY_MAX_SHORT_SIDE_PX;
  const TABLET = TOUCH_OVERLAY_MAX_SHORT_SIDE_PX + 1;

  it('is there with keys or a mouse, and on a touch tablet', () => {
    expect(pauseCardLeadsToMenus({ overlayActive: false, touchInput: false, shortSide: PHONE })).toBe(true);
    expect(pauseCardLeadsToMenus({ overlayActive: false, touchInput: true, shortSide: TABLET })).toBe(true);
  });

  it('is not there on a touch phone or in the overlay layout', () => {
    expect(pauseCardLeadsToMenus({ overlayActive: false, touchInput: true, shortSide: PHONE })).toBe(false);
    expect(pauseCardLeadsToMenus({ overlayActive: true, touchInput: true, shortSide: PHONE })).toBe(false);
    expect(pauseCardLeadsToMenus({ overlayActive: true, touchInput: false, shortSide: TABLET })).toBe(false);
  });
});

describe('game menu exit full screen button', () => {
  beforeEach(() => {
    document.body.className = '';
    document.body.innerHTML =
      '<div id="menu"><button id="other"></button><button id="touch-menu-exit-fullscreen"></button></div>';
    // happy-dom has no layout: every element counts as rendered.
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const button = (): HTMLElement => document.getElementById('touch-menu-exit-fullscreen') as HTMLElement;

  it('shows only in full screen mode', () => {
    syncMenuExitFullscreen(document);
    expect(button().classList.contains('hidden')).toBe(true);
    document.body.classList.add(FULLSCREEN_CLASS);
    syncMenuExitFullscreen(document);
    expect(button().classList.contains('hidden')).toBe(false);
  });

  it('drops out of the focus order of the menu while hidden', () => {
    syncMenuExitFullscreen(document);
    const menu = document.getElementById('menu') as HTMLElement;
    expect(getFocusableElements(menu).map((el) => el.id)).toEqual(['other']);
  });
});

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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DelayedReveal } from './delayedReveal';

const DELAY = 600;

describe('a card held back', () => {
  const shown = vi.fn();
  let reveal: DelayedReveal;
  let button: HTMLButtonElement;
  const pressed = vi.fn();
  const reachedGame = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    document.body.innerHTML = '<button></button>';
    button = document.querySelector('button') as HTMLButtonElement;
    button.addEventListener('click', pressed);
    reveal = new DelayedReveal(window, shown);
    window.addEventListener('keydown', reachedGame);
  });

  afterEach(() => {
    reveal.cancel();
    window.removeEventListener('keydown', reachedGame);
    vi.useRealTimers();
  });

  const key = (code: string, repeat = false): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { code, key: code, repeat, bubbles: true, cancelable: true });
    button.dispatchEvent(event);
    return event;
  };

  it('shows after the delay, and at once without one', () => {
    reveal.start(DELAY);
    expect(reveal.pending).toBe(true);
    vi.advanceTimersByTime(DELAY);
    expect(shown).toHaveBeenCalledTimes(1);
    reveal.start(0);
    expect(reveal.pending).toBe(false);
  });

  it('a key shows it at once and does nothing else, nor do its repeats', () => {
    reveal.start(DELAY);
    expect(key('Enter').defaultPrevented).toBe(true);
    expect(shown).toHaveBeenCalledTimes(1);
    expect(key('Enter', true).defaultPrevented).toBe(true);
    expect(reachedGame).not.toHaveBeenCalled();
    expect(key('Enter').defaultPrevented).toBe(false);
  });

  it('a movement key still held from the last step does not count', () => {
    reveal.start(DELAY);
    key('ArrowRight', true);
    expect(shown).not.toHaveBeenCalled();
    expect(reveal.pending).toBe(true);
  });

  it('the click of the press that showed it reaches no button; the next one does', () => {
    reveal.start(DELAY);
    button.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));
    expect(shown).toHaveBeenCalledTimes(1);
    button.click();
    expect(pressed).not.toHaveBeenCalled();
    button.click();
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it('shows nothing once cancelled', () => {
    reveal.start(DELAY);
    reveal.cancel();
    vi.advanceTimersByTime(DELAY);
    expect(shown).not.toHaveBeenCalled();
  });
});

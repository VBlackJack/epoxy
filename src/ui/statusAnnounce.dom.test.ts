// @vitest-environment happy-dom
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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n, t } from '../i18n/I18nManager';
import { emptyForReannounce, presentStatus, STATUS_REANNOUNCE_DELAY_MS } from './statusAnnounce';

describe('announcing a message again', () => {
  afterEach(() => {
    i18n.setLocale('fr');
  });

  it('empties a live region that already shows the message, so that putting it back is a change', () => {
    const region = document.createElement('div');
    region.textContent = 'Next goal: Exit';
    expect(emptyForReannounce(region, 'Next goal: Exit')).toBe(true);
    expect(region.textContent).toBe('');
  });

  it('leaves a region that shows another message', () => {
    const region = document.createElement('div');
    region.textContent = 'Something else';
    expect(emptyForReannounce(region, 'Next goal: Exit')).toBe(false);
    expect(region.textContent).toBe('Something else');
  });

  it('has a message for a hint with no goal left, in both languages', () => {
    for (const locale of ['en', 'fr']) {
      i18n.setLocale(locale);
      const text = t('hud.messages.objective_none.label');
      expect(text).not.toBe('hud.messages.objective_none.label');
      expect(text.length).toBeGreaterThan(0);
    }
  });
});

describe('presenting a status message', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** What the toast holds after each change, as a screen reader would see them. */
  function watch(region: HTMLElement): string[] {
    const seen: string[] = [];
    new MutationObserver(() => seen.push(region.textContent ?? '')).observe(region, { childList: true, characterData: true, subtree: true });
    return seen;
  }

  async function press(region: HTMLElement, message: string, reannounce: boolean): Promise<void> {
    presentStatus(
      region,
      message,
      reannounce,
      () => {
        if (region.textContent !== message) region.textContent = message;
      },
      (task, delayMs) => void setTimeout(task, delayMs)
    );
    await vi.advanceTimersByTimeAsync(STATUS_REANNOUNCE_DELAY_MS + 1);
  }

  it('reads an identical hint again: the toast is emptied, then filled', async () => {
    const region = document.createElement('div');
    const seen = watch(region);
    await press(region, 'Next goal: Exit', true);
    await press(region, 'Next goal: Exit', true);
    expect(seen).toEqual(['Next goal: Exit', '', 'Next goal: Exit']);
  });

  it('does not blink a message that is not asked again', async () => {
    const region = document.createElement('div');
    const seen = watch(region);
    await press(region, 'Something', false);
    await press(region, 'Something', false);
    expect(seen).toEqual(['Something']);
  });
});

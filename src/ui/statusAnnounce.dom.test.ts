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

  /** The shell as main has it: the message the toast shows, and an update of the HUD that writes it (updateStatusToast) at every tick. */
  function shell(region: HTMLElement): { custom: { message: string | null }; press: (message: string, reannounce: boolean) => void; tick: () => void } {
    const custom: { message: string | null } = { message: null };
    const tick = (): void => {
      if (custom.message !== null && region.textContent !== custom.message) region.textContent = custom.message;
    };
    const press = (message: string, reannounce: boolean): void =>
      presentStatus(
        region,
        message,
        reannounce,
        {
          show: () => {
            custom.message = message;
            tick();
          },
          hold: () => {
            custom.message = null;
          }
        },
        (task, delayMs) => void setTimeout(task, delayMs)
      );
    return { custom, press, tick };
  }

  it('reads an identical hint again: the toast stays empty through the gap, whatever the HUD updates, then is filled', async () => {
    const region = document.createElement('div');
    const seen = watch(region);
    const { press, tick } = shell(region);
    press('Next goal: Exit', true);
    await vi.advanceTimersByTimeAsync(1);
    press('Next goal: Exit', true);
    // The HUD updates at every tick, and right after the key press: the toast must not be refilled in the gap.
    tick();
    await vi.advanceTimersByTimeAsync(STATUS_REANNOUNCE_DELAY_MS / 2);
    tick();
    expect(region.textContent).toBe('');
    await vi.advanceTimersByTimeAsync(STATUS_REANNOUNCE_DELAY_MS);
    tick();
    expect(seen).toEqual(['Next goal: Exit', '', 'Next goal: Exit']);
  });

  it('does not blink a message that is not asked again', async () => {
    const region = document.createElement('div');
    const seen = watch(region);
    const { press } = shell(region);
    press('Something', false);
    press('Something', false);
    await vi.advanceTimersByTimeAsync(STATUS_REANNOUNCE_DELAY_MS + 1);
    expect(seen).toEqual(['Something']);
  });
});

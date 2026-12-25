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

// DOM tests opt in with the line above; the default environment stays node (see vitest.config.ts).

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/I18nManager';
import { parseTimeLimitEnabled, TimeLimitControl } from './timeLimitControl';

const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
const button = (): HTMLButtonElement => document.getElementById('btn-time-limit-toggle') as HTMLButtonElement;

beforeEach(() => {
  // The head is left out: happy-dom would try to load the stylesheet.
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)?.[1] ?? '';
  document.body.innerHTML = body.replace(/<script\b[\s\S]*?<\/script>/g, '');
  i18n.setLocale('en');
});

describe('the time limit setting', () => {
  it('is on unless the stored value is exactly false', () => {
    expect(parseTimeLimitEnabled(false)).toBe(false);
    for (const other of [undefined, null, true, 0, 'false']) expect(parseTimeLimitEnabled(other)).toBe(true);
  });

  it('starts on, saves what the button chooses and reads it back', () => {
    const save = vi.fn();
    const control = new TimeLimitControl(() => save(control.enabled));
    control.bind();
    expect(control.enabled).toBe(true);
    expect(button().textContent).toBe('Time limit: on');
    expect(button().classList.contains('active')).toBe(true);
    button().click();
    expect(save).toHaveBeenLastCalledWith(false);
    expect(button().textContent).toBe('Time limit: off');
    expect(button().classList.contains('active')).toBe(false);
    const next = new TimeLimitControl(() => undefined);
    next.load(save.mock.calls[0][0]);
    next.sync();
    expect(next.enabled).toBe(false);
    expect(button().textContent).toBe('Time limit: off');
  });

  it('has a note linked to the button, shown on a computer too', () => {
    const note = document.getElementById(button().getAttribute('aria-describedby') ?? '');
    expect(note?.getAttribute('data-i18n')).toBe('app.header.time_limit_toggle.note');
    expect(button().closest('.touch-setting-row')).toBeNull();
    for (const locale of ['en', 'fr']) {
      i18n.setLocale(locale);
      expect(i18n.t('app.header.time_limit_toggle.note')).not.toContain('time_limit_toggle');
    }
  });
});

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

import { afterEach, describe, expect, it } from 'vitest';
import { i18n, t } from '../i18n/I18nManager';
import { emptyForReannounce } from './statusAnnounce';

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

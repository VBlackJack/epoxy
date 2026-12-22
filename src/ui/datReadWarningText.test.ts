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

import { describe, expect, it } from 'vitest';
import { i18n, t } from '../i18n/I18nManager';

describe('the French warning about data after the announced levels', () => {
  it('reads as French for one level and for several', () => {
    i18n.setLocale('fr');
    const text = (announced: number): string => t('app.packs.dat_set.report.extra_data.label', { announced });
    expect(text(1)).toContain('après le seul niveau annoncé.');
    expect(text(2)).toContain('après ses 2 niveaux annoncés.');
    i18n.setLocale('en');
  });
});

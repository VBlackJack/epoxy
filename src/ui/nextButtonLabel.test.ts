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
import { nextButtonKeys, type NextButtonContext } from './nextButtonLabel';

const LAST: NextButtonContext = { onLastLevel: true, levelCount: 30, testPlaying: false, endless: false, tutorialEnd: false };

describe('the next-level button', () => {
  afterEach(() => {
    i18n.setLocale('fr');
  });

  it('says it goes back to level 1 on the last level of a pack, in both languages', () => {
    const keys = nextButtonKeys(LAST);
    i18n.setLocale('en');
    expect(t(keys.label)).toBe('Back to level 1');
    expect(t(keys.hint)).toContain('Back to level 1');
    i18n.setLocale('fr');
    expect(t(keys.label)).toBe('Revenir au niveau 1');
    expect(t(keys.hint)).toContain('Revenir au niveau 1');
  });

  it('keeps "next level" elsewhere', () => {
    const next = nextButtonKeys({ ...LAST, onLastLevel: false });
    expect(next.label).toBe('hud.messages.next_action.action');
    for (const context of [
      { ...LAST, testPlaying: true },
      { ...LAST, endless: true },
      { ...LAST, tutorialEnd: true }
    ]) {
      expect(nextButtonKeys(context)).toEqual(next);
    }
  });

  it('says it plays the level again on a pack of one level, in both languages', () => {
    const keys = nextButtonKeys({ ...LAST, levelCount: 1 });
    i18n.setLocale('en');
    expect(t(keys.label)).toBe('Play the level again');
    i18n.setLocale('fr');
    expect(t(keys.label)).toBe('Rejouer le niveau');
    expect(t(keys.hint)).toContain('Rejouer le niveau');
  });
});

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

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { i18n, revealPage } from '../i18n/I18nManager';
import { showFatalErrorScreen } from './fatalErrorScreen';

const PENDING_CLASS = 'i18n-pending';

describe('Fatal error screen', () => {
  beforeEach(() => {
    i18n.setLocale('en');
    document.documentElement.classList.add(PENDING_CLASS);
    document.body.innerHTML = '<div id="app"></div>';
  });

  afterEach(() => {
    document.documentElement.classList.remove(PENDING_CLASS);
    document.body.innerHTML = '';
  });

  it('shows itself at once: the page is no longer waiting for its first translation', () => {
    showFatalErrorScreen(new Error('boom'));
    expect(document.documentElement.classList.contains(PENDING_CLASS)).toBe(false);
  });

  it('puts the focus on the retry button', () => {
    showFatalErrorScreen(new Error('boom'));
    expect(document.activeElement?.tagName).toBe('BUTTON');
  });

  it('reveals the page on request', () => {
    revealPage();
    expect(document.documentElement.classList.contains(PENDING_CLASS)).toBe(false);
  });
});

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

import { describe, expect, it, vi } from 'vitest';

vi.mock('../i18n/I18nManager', () => ({
  t: (key: string) => key
}));

import { importFailureRequest, importFeedbackChannel } from './importFeedback';

describe('importFeedbackChannel', () => {
  it('uses the line of the window while the pack manager is open', () => {
    expect(importFeedbackChannel(true)).toBe('window');
  });

  it('uses the toast when the pack manager is closed', () => {
    expect(importFeedbackChannel(false)).toBe('toast');
  });
});

describe('importFailureRequest', () => {
  it('is a dialog with the message, a titled header and only a close button', () => {
    const request = importFailureRequest('Could not read this file.');
    expect(request.title).toBe('app.packs.import_failed.title.label');
    expect(request.message).toBe('Could not read this file.');
    expect(request.cancelLabel).toBe('app.packs.manager.convert.saved.close.action');
    expect(request.options).toHaveLength(0);
  });
});

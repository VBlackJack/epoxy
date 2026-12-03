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
import { createStorageFailureNotice } from './storageNotice';

describe('createStorageFailureNotice', () => {
  it('gives false when nothing is pending', () => {
    const notice = createStorageFailureNotice();
    expect(notice.take(false)).toBe(false);
  });

  it('waits for the dialog to close, then gives true once', () => {
    const notice = createStorageFailureNotice();
    notice.noteFailure();
    expect(notice.take(true)).toBe(false);
    expect(notice.take(false)).toBe(true);
    expect(notice.take(false)).toBe(false);
    expect(notice.take(true)).toBe(false);
  });

  it('stays silent for a failure noted after it was shown', () => {
    const notice = createStorageFailureNotice();
    notice.noteFailure();
    expect(notice.take(false)).toBe(true);
    notice.noteFailure();
    expect(notice.take(false)).toBe(false);
  });
});

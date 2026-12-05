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
import { copyTextToClipboard } from './proceduralPack';
import { SHARE_COPY_TIMEOUT_MS } from './uiConstants';

const SAMPLE_SEED = '12345';
const BUTTON_ID = 'seed-copy-button';

let writeText: ReturnType<typeof vi.fn>;
let execCommand: ReturnType<typeof vi.fn>;
let button: HTMLButtonElement;

function stubClipboard(impl: () => Promise<void>): void {
  writeText = vi.fn(impl);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = `<button id="${BUTTON_ID}">copy</button>`;
  button = document.getElementById(BUTTON_ID) as HTMLButtonElement;
  button.focus();
  execCommand = vi.fn(() => true);
  (document as unknown as { execCommand: unknown }).execCommand = execCommand;
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('copyTextToClipboard', () => {
  it('a writeText that never settles falls back within the timeout and keeps the focus', async () => {
    stubClipboard(() => new Promise<void>(() => undefined));
    const pending = copyTextToClipboard(SAMPLE_SEED);
    await vi.advanceTimersByTimeAsync(SHARE_COPY_TIMEOUT_MS);
    await expect(pending).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(document.activeElement).toBe(button);
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('a rejected writeText falls back as well', async () => {
    stubClipboard(() => Promise.reject(new Error('denied')));
    await expect(copyTextToClipboard(SAMPLE_SEED)).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(document.activeElement).toBe(button);
  });

  it('a resolved writeText does not fall back and leaves no timer behind', async () => {
    stubClipboard(() => Promise.resolve());
    await expect(copyTextToClipboard(SAMPLE_SEED)).resolves.toBe(true);
    expect(execCommand).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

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
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOP_BAR_HEIGHT_VAR, watchTopBarHeight } from './boardFit';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('watchTopBarHeight', () => {
  it('writes the header height on the root each time it changes, until stopped', () => {
    let notify = (): void => undefined;
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          notify = callback;
        }
        observe(): void {}
        disconnect = disconnect;
      }
    );
    const bar = document.createElement('header');
    let height = 53;
    Object.defineProperty(bar, 'offsetHeight', { get: () => height });
    const stop = watchTopBarHeight(bar, document.documentElement);
    notify();
    expect(document.documentElement.style.getPropertyValue(TOP_BAR_HEIGHT_VAR)).toBe('53px');
    height = 142;
    notify();
    expect(document.documentElement.style.getPropertyValue(TOP_BAR_HEIGHT_VAR)).toBe('142px');
    stop();
    expect(disconnect).toHaveBeenCalled();
  });

  it('does nothing without ResizeObserver', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const root = document.createElement('div');
    watchTopBarHeight(document.createElement('header'), root)();
    expect(root.getAttribute('style')).toBeNull();
  });
});

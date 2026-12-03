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
// DOM tests opt in with the line above; the default environment stays node (see vitest.config.ts).

import { afterEach, describe, expect, it, vi } from 'vitest';
import { replayAnimation } from './motion';

function stubReducedMotion(reduced: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced, media: query }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('replayAnimation', () => {
  it('adds no class and no listener under reduced motion, and clears a class left on', () => {
    stubReducedMotion(true);
    const el = document.createElement('div');
    const add = vi.spyOn(el, 'addEventListener');
    el.classList.add('pulse');
    replayAnimation(el, 'pulse');
    expect(el.classList.contains('pulse')).toBe(false);
    expect(add).not.toHaveBeenCalled();
  });

  it('keeps one listener after two quick calls and drops the class when the animation ends', () => {
    stubReducedMotion(false);
    const el = document.createElement('div');
    const add = vi.spyOn(el, 'addEventListener');
    const remove = vi.spyOn(el, 'removeEventListener');
    replayAnimation(el, 'pulse');
    replayAnimation(el, 'pulse');
    expect(add).toHaveBeenCalledTimes(2);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove.mock.calls[0][1]).toBe(add.mock.calls[0][1]);
    expect(el.classList.contains('pulse')).toBe(true);
    el.dispatchEvent(new Event('animationend'));
    expect(el.classList.contains('pulse')).toBe(false);
  });

  it('removes a pending listener when a later call runs under reduced motion', () => {
    stubReducedMotion(false);
    const el = document.createElement('div');
    const add = vi.spyOn(el, 'addEventListener');
    const remove = vi.spyOn(el, 'removeEventListener');
    replayAnimation(el, 'pulse');
    expect(add).toHaveBeenCalledTimes(1);
    expect(remove).not.toHaveBeenCalled();
    stubReducedMotion(true);
    replayAnimation(el, 'pulse');
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove.mock.calls[0][1]).toBe(add.mock.calls[0][1]);
    expect(el.classList.contains('pulse')).toBe(false);
  });
});

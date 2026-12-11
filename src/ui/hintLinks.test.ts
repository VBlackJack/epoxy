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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HINT_LINKS_DEFAULT_SECONDS } from '../config/constants';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { HintLinks } from './hintLinks';

const MS_PER_SECOND = 1000;
const FADE_SECONDS = 8;
/** A moment before the fade, and one after. */
const BEFORE_FADE_MS = FADE_SECONDS * MS_PER_SECOND - 1;
const PAST_FADE_MS = 2;

function build(): { hint: HintLinks; shown: () => boolean; calls: string[] } {
  let on = false;
  const calls: string[] = [];
  const hint = new HintLinks(
    {
      show: () => {
        on = true;
        calls.push('show');
      },
      hide: () => {
        on = false;
        calls.push('hide');
      }
    },
    () => FADE_SECONDS
  );
  return { hint, shown: () => on, calls };
}

describe('the hint links', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('are shown by every press, which never hides them', () => {
    const { hint, shown } = build();
    hint.press();
    expect(shown()).toBe(true);
    hint.press();
    expect(shown()).toBe(true);
  });

  it('fade after the configured time', () => {
    const { hint, shown } = build();
    hint.press();
    vi.advanceTimersByTime(BEFORE_FADE_MS);
    expect(shown()).toBe(true);
    vi.advanceTimersByTime(PAST_FADE_MS);
    expect(shown()).toBe(false);
  });

  it('are shown again by another press, and the fade starts over', () => {
    const { hint, shown } = build();
    hint.press();
    vi.advanceTimersByTime(BEFORE_FADE_MS);
    hint.press();
    vi.advanceTimersByTime(BEFORE_FADE_MS);
    expect(shown()).toBe(true);
    vi.advanceTimersByTime(PAST_FADE_MS);
    expect(shown()).toBe(false);
    hint.press();
    expect(shown()).toBe(true);
  });

  it('go at once when the level changes, and leave no timer behind', () => {
    const { hint, shown, calls } = build();
    hint.press();
    hint.clear();
    expect(shown()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(PAST_FADE_MS + BEFORE_FADE_MS);
    expect(calls).toEqual(['show', 'hide']);
  });
});

describe('the hint fade time', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  it('is held in the configuration, with the same fallback', () => {
    expect(ConfigRegistry.getGame().timing.hintLinksSeconds).toBe(HINT_LINKS_DEFAULT_SECONDS);
  });
});

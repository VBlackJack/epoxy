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
import { MAX_NOTIFIED_ERRORS, createErrorReporter, createFrameLoop, createTickGuard } from './runtimeGuard';

describe('the frame loop', () => {
  it('asks for the next frame after a frame that threw', () => {
    const queue: Array<() => void> = [];
    const onError = vi.fn();
    let calls = 0;
    const start = createFrameLoop({
      renderFrame: () => {
        calls += 1;
        if (calls === 1) throw new Error('draw failed');
      },
      schedule: (frame) => queue.push(frame),
      onError
    });
    start();
    queue.shift()!();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(queue).toHaveLength(1);
    queue.shift()!();
    expect(calls).toBe(2);
    expect(queue).toHaveLength(1);
  });
});

describe('the tick guard', () => {
  it('pauses and announces once per level, however often the tick throws', () => {
    let level = { id: 1 };
    const pause = vi.fn();
    const onFirstFailure = vi.fn();
    const tick = createTickGuard({
      tick: () => {
        throw new Error('tick failed');
      },
      currentKey: () => level,
      pause,
      onFirstFailure
    });
    tick();
    tick();
    tick();
    expect(pause).toHaveBeenCalledTimes(3);
    expect(onFirstFailure).toHaveBeenCalledTimes(1);
    level = { id: 2 };
    tick();
    expect(onFirstFailure).toHaveBeenCalledTimes(2);
  });

  it('does not throw even when pausing throws, and runs a healthy tick untouched', () => {
    const onFirstFailure = vi.fn();
    const ok = vi.fn();
    const healthy = createTickGuard({ tick: ok, currentKey: () => 0, pause: vi.fn(), onFirstFailure });
    healthy();
    expect(ok).toHaveBeenCalledTimes(1);
    expect(onFirstFailure).not.toHaveBeenCalled();
    const broken = createTickGuard({
      tick: () => {
        throw new Error('x');
      },
      currentKey: () => 0,
      pause: () => {
        throw new Error('pause failed');
      },
      onFirstFailure
    });
    expect(() => broken()).not.toThrow();
    expect(onFirstFailure).toHaveBeenCalledTimes(1);
  });
});

describe('the error reporter', () => {
  it('logs and announces an error once, however often it repeats', () => {
    const notify = vi.fn();
    const log = vi.fn();
    const report = createErrorReporter({ notify, log });
    for (let i = 0; i < 5; i += 1) report('promise', new Error('same'));
    expect(log).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('caps the announcements of distinct errors but still logs them', () => {
    const notify = vi.fn();
    const log = vi.fn();
    const report = createErrorReporter({ notify, log });
    const total = MAX_NOTIFIED_ERRORS + 2;
    for (let i = 0; i < total; i += 1) report('window', new Error(`e${i}`));
    expect(notify).toHaveBeenCalledTimes(MAX_NOTIFIED_ERRORS);
    expect(log).toHaveBeenCalledTimes(total);
  });

  it('ignores the harmless layout observer notice and accepts non-error reasons', () => {
    const notify = vi.fn();
    const report = createErrorReporter({ notify, log: vi.fn() });
    report('window', 'ResizeObserver loop completed with undelivered notifications.');
    expect(notify).not.toHaveBeenCalled();
    report('promise', 'plain string');
    expect(notify).toHaveBeenCalledTimes(1);
  });
});

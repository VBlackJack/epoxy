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
import { createImportGuard } from './importGuard';

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('the import guard', () => {
  it('refuses a second import while the first waits, and tells the busy state', async () => {
    const changes: boolean[] = [];
    const guard = createImportGuard((busy) => changes.push(busy));
    const first = deferred();
    const refused = vi.fn();
    const second = vi.fn(() => Promise.resolve());

    const running = guard.run(() => first.promise, refused);
    expect(guard.isBusy()).toBe(true);
    expect(await guard.run(second, refused)).toBe(false);
    expect(second).not.toHaveBeenCalled();
    expect(refused).toHaveBeenCalledTimes(1);

    first.resolve();
    expect(await running).toBe(true);
    expect(guard.isBusy()).toBe(false);
    expect(changes).toEqual([true, false]);
  });

  it('accepts the next import once the first has ended', async () => {
    const guard = createImportGuard();
    const task = vi.fn(() => Promise.resolve());
    await guard.run(task, vi.fn());
    expect(await guard.run(task, vi.fn())).toBe(true);
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('is released when the import throws', async () => {
    const guard = createImportGuard();
    await expect(guard.run(() => Promise.reject(new Error('boom')), vi.fn())).rejects.toThrow('boom');
    expect(guard.isBusy()).toBe(false);
  });

  it('keeps the first import in charge while its error dialog waits (the race of a drop on an open dialog)', async () => {
    const guard = createImportGuard();
    const dialogOpen = deferred();
    const shown: string[] = [];
    const importA = guard.run(async () => {
      shown.push('A dialog');
      await dialogOpen.promise;
      shown.push('A report');
    }, vi.fn());
    const refusedB = vi.fn(() => shown.push('B refused'));
    const importB = guard.run(() => {
      shown.push('B dialog');
      return Promise.resolve();
    }, refusedB);
    expect(await importB).toBe(false);
    dialogOpen.resolve();
    await importA;
    expect(shown).toEqual(['A dialog', 'B refused', 'A report']);
  });
});

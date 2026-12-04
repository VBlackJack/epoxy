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
import type { ConfigBundle } from '../config/ConfigRegistry';
import type { CompiledLevel, LevelValidationReport } from '../core/types';
import { BlockCheckRunner, BlockCheckWorkerLike } from './blockCheckRunner';
import { LevelCheckResult, LevelCheckRunner, LevelCheckWorkerLike } from './levelCheckRunner';

const TIMEOUT_MS = 1000;
const bundle = {} as ConfigBundle;
const REPORT = { valid: true, issues: [] } as unknown as LevelValidationReport;

class FakeLevelWorker implements LevelCheckWorkerLike {
  public onmessage: LevelCheckWorkerLike['onmessage'] = null;
  public onerror: LevelCheckWorkerLike['onerror'] = null;
  public onmessageerror: LevelCheckWorkerLike['onmessageerror'] = null;
  public terminated = false;
  public postMessage(): void {}
  public terminate(): void {
    this.terminated = true;
  }
}

class FakeBlockWorker implements BlockCheckWorkerLike {
  public onmessage: BlockCheckWorkerLike['onmessage'] = null;
  public onerror: BlockCheckWorkerLike['onerror'] = null;
  public onmessageerror: BlockCheckWorkerLike['onmessageerror'] = null;
  public terminated = false;
  public postMessage(): void {}
  public terminate(): void {
    this.terminated = true;
  }
}

describe('LevelCheckRunner messageerror', () => {
  const makeRunner = (workers: FakeLevelWorker[], validate: () => LevelValidationReport): LevelCheckRunner =>
    new LevelCheckRunner({
      createWorker: () => {
        const worker = new FakeLevelWorker();
        workers.push(worker);
        return worker;
      },
      getBundle: () => bundle,
      getLocale: () => 'en',
      validate
    });

  it('settles a pending check like onerror does once the worker has answered', () => {
    const workers: FakeLevelWorker[] = [];
    const results: LevelCheckResult[] = [];
    const runner = makeRunner(workers, () => REPORT);
    runner.run({ id: 'a' } as CompiledLevel, TIMEOUT_MS, (r) => void results.push(r));
    workers[0].onmessage?.({ data: { type: 'ready' } });
    workers[0].onmessageerror?.({});
    expect(results).toEqual([{ kind: 'error' }]);
    expect(workers[0].terminated).toBe(true);
    expect(runner.isRunning()).toBe(false);
  });

  it('checks inline when the first reply of a new worker cannot be read', () => {
    const workers: FakeLevelWorker[] = [];
    const results: LevelCheckResult[] = [];
    const validate = vi.fn(() => REPORT);
    const runner = makeRunner(workers, validate);
    runner.run({ id: 'a' } as CompiledLevel, TIMEOUT_MS, (r) => void results.push(r));
    workers[0].onmessageerror?.({});
    expect(results).toEqual([{ kind: 'report', report: REPORT }]);
    expect(validate).toHaveBeenCalledTimes(1);
  });
});

describe('BlockCheckRunner messageerror', () => {
  const makeRunner = (workers: FakeBlockWorker[]): BlockCheckRunner =>
    new BlockCheckRunner({
      createWorker: () => {
        const worker = new FakeBlockWorker();
        workers.push(worker);
        return worker;
      },
      getBundle: () => bundle,
      timeoutMs: TIMEOUT_MS
    });

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports not checked and drops the worker, like onerror', async () => {
    const workers: FakeBlockWorker[] = [];
    const runner = makeRunner(workers);
    const promise = runner.check({ id: 'a' } as CompiledLevel);
    workers[0].onmessageerror?.({});
    await expect(promise).resolves.toEqual({ kind: 'not_checked' });
    expect(workers[0].terminated).toBe(true);
  });

  it('ignores late events from a worker that was replaced', async () => {
    const workers: FakeBlockWorker[] = [];
    const runner = makeRunner(workers);
    const first = runner.check({ id: 'a' } as CompiledLevel);
    const second = runner.check({ id: 'b' } as CompiledLevel);
    await expect(first).resolves.toBeNull();
    // The first worker was terminated: its late events must not touch the second check.
    workers[0].onmessage?.({ data: { type: 'verdict', id: 2, verdict: { kind: 'unsolvable' } } });
    workers[0].onmessageerror?.({});
    workers[1].onmessage?.({ data: { type: 'verdict', id: 2, verdict: { kind: 'unsolvable' } } });
    await expect(second).resolves.toEqual({ kind: 'unsolvable' });
  });
});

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

import { CompiledLevel } from '../core/types';

/** Developer log: the pack decoded to another level count than its index announced. */
const LAZY_COUNT_MISMATCH_MESSAGE = 'Lazy level pack decoded to a different level count than indexed';
/** Developer log: the deferred decode of a pack threw, its level list stays empty. */
const LAZY_DECODE_FAILED_MESSAGE = 'Lazy level pack failed to decode, its level list stays empty';

/** The decode state of each lazy level list, so tests and the idle warm-up can ask without triggering it. */
const decodedState = new WeakMap<object, { done: boolean; force: () => void }>();

/**
 * A level array whose length is known up front and whose levels are decoded on first access.
 * Reading `length` never decodes. Any other read or write decodes once, in place, so the array
 * stays the same object and behaves as a plain array afterwards. A decode that throws leaves it empty.
 */
export function createLazyLevels(count: number, decode: () => CompiledLevel[]): CompiledLevel[] {
  let pendingDecode: (() => CompiledLevel[]) | null = decode;
  const target: CompiledLevel[] = new Array<CompiledLevel>(count);
  let done = false;

  const force = (): void => {
    if (done) return;
    done = true;
    // Released once run, so what the closure holds (the pack bytes) can be freed
    const run = pendingDecode;
    pendingDecode = null;
    try {
      if (!run) return;
      const decoded = run();
      if (decoded.length !== count) {
        console.warn(`${LAZY_COUNT_MISMATCH_MESSAGE}: indexed ${count}, decoded ${decoded.length}`);
      }
      target.length = 0;
      target.push(...decoded);
    } catch (err) {
      console.warn(`${LAZY_DECODE_FAILED_MESSAGE}: ${String(err)}`);
      target.length = 0;
    }
    state.done = true;
  };

  const state = { done: false, force };

  const proxy = new Proxy(target, {
    get(t, prop, receiver) {
      if (prop === 'length') return t.length;
      force();
      return Reflect.get(t, prop, receiver);
    },
    has(t, prop) {
      force();
      return Reflect.has(t, prop);
    },
    ownKeys(t) {
      force();
      return Reflect.ownKeys(t);
    },
    getOwnPropertyDescriptor(t, prop) {
      force();
      return Reflect.getOwnPropertyDescriptor(t, prop);
    },
    set(t, prop, value, receiver) {
      force();
      return Reflect.set(t, prop, value, receiver);
    },
    deleteProperty(t, prop) {
      force();
      return Reflect.deleteProperty(t, prop);
    },
    defineProperty(t, prop, descriptor) {
      force();
      return Reflect.defineProperty(t, prop, descriptor);
    }
  });
  decodedState.set(proxy, state);
  return proxy;
}

/** True when the list is not lazy, or its levels are already decoded. */
export function isLazyLevelsDecoded(levels: readonly CompiledLevel[]): boolean {
  return decodedState.get(levels)?.done ?? true;
}

/** Decodes a lazy level list now. Does nothing for a plain array or an already decoded list. */
export function decodeLazyLevels(levels: readonly CompiledLevel[]): void {
  decodedState.get(levels)?.force();
}

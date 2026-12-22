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

/** IndexedDB and localStorage in memory, enough for the three stores an import writes; writes can be made to fail. */

type Row = { id?: string; packId?: string; sha256?: string };

interface Request {
  result?: unknown;
  error: unknown;
  onsuccess?: () => void;
  onerror?: () => void;
  onupgradeneeded?: () => void;
}

const stores = new Map<string, Map<string, unknown>>();
const local = new Map<string, string>();

export const memory = {
  failWrites: false,
  clear(): void {
    for (const rows of stores.values()) rows.clear();
    local.clear();
  }
};

function transaction(name: string, mode: string) {
  const rows = stores.get(name) ?? new Map<string, unknown>();
  stores.set(name, rows);
  const tx: { error: unknown; oncomplete?: () => void; onabort?: () => void; onerror?: () => void; objectStore: () => unknown } = {
    error: null,
    objectStore: () => store
  };
  let pending = 0;
  let settled = false;
  const settle = (): void => {
    setImmediate(() => {
      if (pending > 0 || settled) return;
      settled = true;
      if (mode === 'readwrite' && memory.failWrites) {
        tx.error = new DOMException('full', 'QuotaExceededError');
        tx.onabort?.();
      } else tx.oncomplete?.();
    });
  };
  const run = (work: () => unknown): Request => {
    const request: Request = { error: null };
    pending++;
    queueMicrotask(() => {
      request.result = work();
      request.onsuccess?.();
      pending--;
      settle();
    });
    return request;
  };
  const store = {
    put: (value: Row) =>
      run(() => {
        if (!memory.failWrites) rows.set(value.id ?? value.packId ?? value.sha256 ?? '', value);
      }),
    get: (key: string) => run(() => rows.get(key)),
    getAll: () => run(() => [...rows.values()]),
    delete: (key: string) => run(() => rows.delete(key)),
    clear: () => run(() => rows.clear())
  };
  return tx;
}

export function installMemoryStorage(): void {
  const db = {
    objectStoreNames: { contains: () => true },
    transaction: transaction,
    close: () => undefined
  };
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.indexedDB = {
    open: () => {
      const request: Request = { error: null };
      queueMicrotask(() => {
        request.result = db;
        request.onsuccess?.();
      });
      return request;
    }
  };
  globals.localStorage = {
    getItem: (key: string) => local.get(key) ?? null,
    setItem: (key: string, value: string) => void local.set(key, value),
    removeItem: (key: string) => void local.delete(key),
    clear: () => local.clear()
  };
}

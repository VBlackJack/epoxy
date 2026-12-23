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

/**
 * Filling the cache of a new worker. A built file under assets/ carries the digest of its content in its name, so a
 * copy held by an older cache of the app is the same file: it is copied instead of downloaded again. Everything else
 * is fetched past the HTTP cache.
 */

/** Name the build gives a bundled file: its folder, a name, a content hash and an extension. */
const HASHED_ASSET = /^assets\/.+-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+$/;

export function isHashedAsset(entry: string): boolean {
  return HASHED_ASSET.test(entry);
}

/** The few members of the cache storage the precache uses, so a test can stand in for it. */
export interface PrecacheCache {
  addAll(requests: Request[]): Promise<void>;
  match(url: string, options?: { ignoreVary: boolean }): Promise<Response | undefined>;
  put(url: string, response: Response): Promise<void>;
}

export interface PrecacheStorage {
  keys(): Promise<string[]>;
  open(name: string): Promise<PrecacheCache>;
}

export interface PrecacheJob {
  readonly cacheName: string;
  /** Start of the name of every cache of the app. */
  readonly cachePrefix: string;
  readonly entries: readonly string[];
  readonly scopeUrl: string;
}

export async function fillPrecache(storage: PrecacheStorage, job: PrecacheJob): Promise<void> {
  const cache = await storage.open(job.cacheName);
  const olderNames = (await storage.keys()).filter((name) => name.startsWith(job.cachePrefix) && name !== job.cacheName);
  const older = await Promise.all(olderNames.map((name) => storage.open(name)));
  const wanted: Request[] = [];
  await Promise.all(
    job.entries.map(async (entry) => {
      const url = new URL(entry, job.scopeUrl).href;
      if (isHashedAsset(entry)) {
        for (const source of older) {
          const held = await source.match(url, { ignoreVary: true });
          if (held?.ok) {
            await cache.put(url, held);
            return;
          }
        }
      }
      wanted.push(new Request(url, { cache: 'reload' }));
    })
  );
  await cache.addAll(wanted);
}

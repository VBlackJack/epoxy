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

/** The precache of a new worker: unchanged hashed assets are copied from an older cache, the rest is fetched. */

import { describe, expect, it } from 'vitest';
import { fillPrecache, isHashedAsset, type PrecacheCache, type PrecacheStorage } from './swPrecache';

const SCOPE = 'https://example.test/app/';
const PREFIX = 'shell-';
const ART = 'assets/terrain-Ab3_x-9Q.webp';
const NEW_BUNDLE = 'assets/index-NEWHASH1.js';
const PAGE = 'index.html';
const CONFIG = 'configs/game.json';

interface FakeCache extends PrecacheCache {
  readonly held: Map<string, Response>;
  readonly fetched: string[];
}

function fakeCache(initial: readonly string[] = [], ok = true): FakeCache {
  const held = new Map<string, Response>(
    initial.map((entry) => [new URL(entry, SCOPE).href, new Response(entry, { status: ok ? 200 : 404 })])
  );
  const fetched: string[] = [];
  return {
    held,
    fetched,
    addAll: async (requests) => {
      for (const request of requests) {
        expect(request.cache).toBe('reload');
        fetched.push(request.url.slice(SCOPE.length));
      }
    },
    match: async (url) => held.get(url)?.clone(),
    put: async (url, response) => {
      held.set(url, response);
    }
  };
}

function storageOf(caches: Record<string, FakeCache>): PrecacheStorage {
  return {
    keys: async () => Object.keys(caches),
    open: async (name) => (caches[name] ??= fakeCache())
  };
}

const job = (entries: readonly string[]) => ({ cacheName: `${PREFIX}2`, cachePrefix: PREFIX, entries, scopeUrl: SCOPE });

describe('precache of a new worker', () => {
  it('knows the hashed files of the build from the files whose name does not change with their content', () => {
    for (const entry of [ART, NEW_BUNDLE, 'assets/levelCheck.worker-CKm2ux_1.js']) expect(isHashedAsset(entry), entry).toBe(true);
    for (const entry of [PAGE, CONFIG, 'sprites/sokoban/ground_06.png', 'assets/plain.js', './']) {
      expect(isHashedAsset(entry), entry).toBe(false);
    }
  });

  it('copies an unchanged hashed asset from an older cache and fetches everything else', async () => {
    const old = fakeCache([ART, PAGE, CONFIG]);
    const caches: Record<string, FakeCache> = { [`${PREFIX}1`]: old };
    await fillPrecache(storageOf(caches), job([ART, NEW_BUNDLE, PAGE, CONFIG]));
    const made = caches[`${PREFIX}2`];
    expect([...made.fetched].sort()).toEqual([CONFIG, NEW_BUNDLE, PAGE].sort());
    expect(await made.held.get(new URL(ART, SCOPE).href)?.text()).toBe(ART);
  });

  it('fetches a hashed asset held only by another application or held as a failed response', async () => {
    const caches: Record<string, FakeCache> = { 'other-1': fakeCache([ART]), [`${PREFIX}1`]: fakeCache([NEW_BUNDLE], false) };
    await fillPrecache(storageOf(caches), job([ART, NEW_BUNDLE]));
    expect([...caches[`${PREFIX}2`].fetched].sort()).toEqual([NEW_BUNDLE, ART].sort());
  });
});

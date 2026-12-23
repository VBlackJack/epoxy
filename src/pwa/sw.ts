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

import { fillPrecache } from './swPrecache';
import { routeFor, SHELL_PAGE, SKIP_WAITING_MESSAGE, SW_CACHE_PREFIX } from './swRoutes';

/**
 * Replaced at build time (see src/build/pwa.ts) by the array of files to
 * precache. The worker is a single file with no imports, so it cannot read a
 * manifest: the build writes the list into it.
 */
const PRECACHE_LIST = '__EPOXY_PRECACHE__' as unknown as readonly string[];
/** Replaced at build time by a digest of the precached files, so any change renames the cache. */
const BUILD_DIGEST = '__EPOXY_BUILD_DIGEST__';
const CACHE_NAME = [SW_CACHE_PREFIX + (__APP_VERSION__ ?? 'dev'), BUILD_DIGEST].join('-');

interface SwEvent {
  waitUntil(promise: Promise<unknown>): void;
}
interface SwMessageEvent extends SwEvent {
  data: { type?: string } | null;
}
interface SwFetchEvent extends SwEvent {
  request: Request;
  respondWith(response: Promise<Response>): void;
}
/** The few members of the worker global scope this file uses (the DOM lib has no worker types). */
interface SwScope {
  registration: { scope: string };
  clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', listener: (event: SwEvent) => void): void;
  addEventListener(type: 'message', listener: (event: SwMessageEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: SwFetchEvent) => void): void;
}

const scope = self as unknown as SwScope;
const scopeUrl = scope.registration.scope;

async function precache(): Promise<void> {
  await fillPrecache(caches, { cacheName: CACHE_NAME, cachePrefix: SW_CACHE_PREFIX, entries: PRECACHE_LIST, scopeUrl });
}

async function dropOldCaches(): Promise<void> {
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name.startsWith(SW_CACHE_PREFIX) && name !== CACHE_NAME).map((name) => caches.delete(name)));
  await scope.clients.claim();
}

async function answer(request: Request, shell: boolean): Promise<Response> {
  const cached = shell
    ? await caches.match(new URL(SHELL_PAGE, scopeUrl).href, { ignoreSearch: true })
    : await caches.match(request);
  return cached ?? fetch(request);
}

scope.addEventListener('install', (event) => event.waitUntil(precache()));
scope.addEventListener('activate', (event) => event.waitUntil(dropOldCaches()));
scope.addEventListener('message', (event) => {
  if (event.data?.type === SKIP_WAITING_MESSAGE) void scope.skipWaiting();
});
scope.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const route = routeFor(request.url, scopeUrl, request.mode === 'navigate');
  if (route === 'network') return;
  event.respondWith(answer(request, route === 'shell'));
});

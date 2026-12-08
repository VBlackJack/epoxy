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

/** Prefix of every cache the worker owns; older caches with this prefix are deleted on activation. */
export const SW_CACHE_PREFIX = 'epoxy-shell-';
/** Message that tells a waiting worker to take over. */
export const SKIP_WAITING_MESSAGE = 'epoxy-skip-waiting';
/** The page the app is served from, relative to the scope. */
export const SHELL_PAGE = './index.html';
/** Music is large and streamed with range requests: it is never cached. */
const UNCACHED_PREFIXES: readonly string[] = ['audio/music/'];

export type SwRoute = 'shell' | 'cached' | 'network';

/**
 * Decides how a GET request is answered. Navigations inside the scope get the
 * cached shell page, other same-origin requests inside the scope are served
 * from the cache first, and everything else (other origins, outside the scope,
 * music) is left to the network.
 */
export function routeFor(url: string, scopeUrl: string, isNavigation: boolean): SwRoute {
  const target = new URL(url);
  const scope = new URL(scopeUrl);
  if (target.origin !== scope.origin) return 'network';
  if (!target.pathname.startsWith(scope.pathname)) return 'network';
  const relative = target.pathname.slice(scope.pathname.length);
  if (UNCACHED_PREFIXES.some((prefix) => relative.startsWith(prefix))) return 'network';
  return isNavigation ? 'shell' : 'cached';
}

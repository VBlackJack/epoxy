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

import { describe, expect, it } from 'vitest';
import { PWA_CONFIG } from '../config/constants';
import { routeFor, SKIP_WAITING_MESSAGE, SW_CACHE_PREFIX } from './swRoutes';

const ROOT_SCOPE = 'https://epoxy.example/';
const SUBPATH_SCOPE = 'https://example.github.io/Epoxy/';

describe('routeFor', () => {
  it('answers a navigation inside the scope with the shell', () => {
    expect(routeFor(ROOT_SCOPE, ROOT_SCOPE, true)).toBe('shell');
    expect(routeFor(`${ROOT_SCOPE}index.html?x=1`, ROOT_SCOPE, true)).toBe('shell');
  });

  it('serves built files, configs, packs, sprites and effects from the cache', () => {
    for (const path of ['assets/index-abc.js', 'configs/game.json', 'packs/a.DAT', 'sprites/a.png', 'audio/sfx/step.ogg']) {
      expect(routeFor(`${ROOT_SCOPE}${path}`, ROOT_SCOPE, false)).toBe('cached');
    }
  });

  it('leaves music to the network', () => {
    expect(routeFor(`${ROOT_SCOPE}audio/music/theme.ogg`, ROOT_SCOPE, false)).toBe('network');
  });

  it('leaves other origins to the network', () => {
    expect(routeFor('https://cdn.example/assets/a.js', ROOT_SCOPE, false)).toBe('network');
    expect(routeFor('https://cdn.example/', ROOT_SCOPE, true)).toBe('network');
  });

  it('works in a scope below the site root', () => {
    expect(routeFor(SUBPATH_SCOPE, SUBPATH_SCOPE, true)).toBe('shell');
    expect(routeFor(`${SUBPATH_SCOPE}configs/game.json`, SUBPATH_SCOPE, false)).toBe('cached');
    expect(routeFor(`${SUBPATH_SCOPE}audio/music/theme.ogg`, SUBPATH_SCOPE, false)).toBe('network');
    expect(routeFor('https://example.github.io/Other/configs/game.json', SUBPATH_SCOPE, false)).toBe('network');
    expect(routeFor('https://example.github.io/configs/game.json', SUBPATH_SCOPE, false)).toBe('network');
  });
});

describe('worker constants', () => {
  it('keeps the page-side message equal to the worker-side one', () => {
    expect(PWA_CONFIG.SKIP_WAITING_MESSAGE).toBe(SKIP_WAITING_MESSAGE);
  });

  it('names the caches with a prefix the activation can recognise', () => {
    expect(SW_CACHE_PREFIX.length).toBeGreaterThan(0);
  });
});

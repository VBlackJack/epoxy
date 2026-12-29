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

/** The painted sheets of the circuit style. The only module that imports its images: workers must never reach it. */

import heroesManifest from './assets/heroes.json';
import heroesUrl from './assets/heroes.webp';
import slimesManifest from './assets/slimes.json';
import slimesUrl from './assets/slimes.webp';
import terrainManifest from './assets/terrain.json';
import terrainUrl from './assets/terrain.webp';
import wallsManifest from './assets/walls.json';
import wallsUrl from './assets/walls.webp';
import type { PaintedAtlas } from '../painted/atlasTypes';
import { createPaintedAtlasFrom, type PaintedSheets } from '../painted/rasterAtlas';

export const CIRCUIT_SHEETS: PaintedSheets = {
  terrain: { url: terrainUrl, manifest: terrainManifest },
  extras: { url: wallsUrl, manifest: wallsManifest },
  slimes: { url: slimesUrl, manifest: slimesManifest },
  heroes: { url: heroesUrl, manifest: heroesManifest }
};

/** The painted art of the circuit style; nothing is fetched until it is asked to load. */
export function createCircuitAtlas(): PaintedAtlas {
  return createPaintedAtlasFrom(CIRCUIT_SHEETS);
}

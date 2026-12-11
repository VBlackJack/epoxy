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
 * Test helper: the `x` and `y` of a RuntimeEntity are readonly, so a test that puts an entity somewhere goes through placeEntity,
 * as the engine does, and a cell index built on the world stays true to the position.
 */

import type { RuntimeEntity } from '../types';
import { placeEntity, type EpoxyWorld } from './epoxyWorld';

/** Where to put the entity; a coordinate left out stays as it is. */
export interface EntityPosition {
  x?: number;
  y?: number;
}

/** The world of an engine, read in place (it is private to GameEngine). */
function worldOfHost(host: EpoxyWorld | object): EpoxyWorld {
  return 'entities' in host ? (host as EpoxyWorld) : (host as { w: EpoxyWorld }).w;
}

/** Puts an entity at a position through placeEntity; `host` is the world or the engine that owns it. */
export function moveEntity(host: EpoxyWorld | object, entity: RuntimeEntity, position: EntityPosition): void {
  placeEntity(worldOfHost(host), entity, position.x ?? entity.x, position.y ?? entity.y);
}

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
 * The look-alikes of the terrain: tiles drawn as another tile (their model) with something over it. A tile in none of
 * the animated sets of a style would lose the moving part of its model, so each set is extended with the look-alikes of
 * its members. Pure module: no DOM.
 */

import { CHANNEL_COLORS } from '../core/coreConstants';
import { CC2_TERRAIN_VARIANTS } from './cc2Variants';

/** The tile a floating block is drawn on. */
const FLOATING_BLOCK_MODEL = 'water';

/** Colour of each floating block tile: water with the block faint under the surface. */
export const FLOATING_BLOCK_COLORS: Readonly<Record<string, string>> = Object.fromEntries(
  CHANNEL_COLORS.map((c) => [`floating_block_${c}`, c])
);

/** The model of each look-alike terrain id. */
export const LOOK_ALIKE_MODELS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(Object.entries(CC2_TERRAIN_VARIANTS).map(([id, variant]): [string, string] => [id, variant.base])),
  ...Object.fromEntries(Object.keys(FLOATING_BLOCK_COLORS).map((id): [string, string] => [id, FLOATING_BLOCK_MODEL]))
};

/** `ids` plus every look-alike whose model is in `ids`. */
export function withLookAlikes(ids: ReadonlySet<string>): ReadonlySet<string> {
  const lookAlikes = Object.entries(LOOK_ALIKE_MODELS).filter(([, model]) => ids.has(model));
  return new Set([...ids, ...lookAlikes.map(([id]) => id)]);
}

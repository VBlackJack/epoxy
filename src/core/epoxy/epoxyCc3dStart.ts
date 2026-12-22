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

import { ConfigRegistry } from '../../config/ConfigRegistry';
import { DIRECTION_VECTORS, ORDERED_DIRECTIONS } from '../../config/constants';
import type { Direction, TileDefinition } from '../types';
import { canPushBlock } from './epoxyBlocks';
import { isCarriedByForceFloor } from './epoxyPlayer';
import { EpoxyWorld, canPlayerEnter, getEntityAt, isCellClosedTrap, isDrawnForceFloor, isEdgeBlocked, isInBounds } from './epoxyWorld';

type FirstStep = 'refused' | 'deadly' | 'safe';

/** The tile a converted level plays the CC3D dirt as. */
const CC3D_DIRT_TILE_ID = 'dirt_3d';

/** Whether the floor of a cell kills a player who steps onto it holding nothing; the boots lying on it protect him. */
function isDeadlyFloor(w: EpoxyWorld, tile: TileDefinition, x: number, y: number): boolean {
  if (tile.requiresAllChips === true || tile.requiredKey !== undefined) return false;
  const item = w.items[y][x];
  const bomb = item !== null && ConfigRegistry.getTile(item).hazard === 'bomb';
  // A fake wall, a socket or a door covers what lies under it; dirt is a floor, so a bomb on it is what the step meets.
  if (tile.transformsToOnStep !== undefined) return bomb && tile.id === CC3D_DIRT_TILE_ID;
  if (bomb) return true;
  return tile.hazard !== undefined && !(tile.protectedByItem !== undefined && item === tile.protectedByItem);
}

/** What the first step toward `dir` would meet, read with the checks of the player's step; nothing is changed. */
function firstStep(w: EpoxyWorld, dir: Direction): FirstStep {
  const player = w.player;
  const vec = DIRECTION_VECTORS[dir];
  const x = player.x + vec.dx;
  const y = player.y + vec.dy;
  if (!isInBounds(w, x, y) || isEdgeBlocked(w, player.x, player.y, x, y, dir)) return 'refused';
  const tile = ConfigRegistry.getTile(w.terrain[y][x]);
  if (tile.revealsToOnTouch !== undefined || tile.requiredKey !== undefined) return 'refused';
  if (tile.requiresAllChips === true) {
    if (w.chipsRemaining > 0) return 'refused';
  } else if (!canPlayerEnter(w, tile, w.items[y][x])) return 'refused';
  const entity = getEntityAt(w, x, y);
  if (entity !== undefined) {
    if (entity.kind !== 'block') return 'deadly';
    if (!canPushBlock(w, entity, dir)) return 'refused';
  }
  return isDeadlyFloor(w, tile, x, y) ? 'deadly' : 'safe';
}

/**
 * The converted level of cc3d/cc3dStart.mustStartAtLoad: play starts as the level loads when the player has no safe
 * first step and at least one deadly one, and the floor does not carry him (cc3dPlayStart.test.ts). Read from the
 * world of this engine as loaded.
 */
export function mustStartCc3dAtLoad(w: EpoxyWorld): boolean {
  if (!w.cc3dPace) return false;
  const { x, y } = w.player;
  const here = ConfigRegistry.getTile(w.terrain[y][x]);
  // A random floor draws its way as it is entered: the one the player is loaded on has none yet and does not carry him.
  const undrawn = isDrawnForceFloor(here) && w.player.slideDir === null;
  if ((isCarriedByForceFloor(w, here) && !undrawn) || isCellClosedTrap(w, x, y)) return false;
  const steps = ORDERED_DIRECTIONS.map((dir) => firstStep(w, dir));
  return !steps.includes('safe') && steps.includes('deadly');
}

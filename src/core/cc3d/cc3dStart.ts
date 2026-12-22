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

import { CARDINAL_DIRECTIONS } from './cc3dConstants';
import { planStep } from './cc3dMovement';
import { forcedMoveOf } from './cc3dTerrainRules';
import { Cell, World, actingTerrain, cellOf, hasFloatingBlock, neighbour } from './cc3dWorld';

/** Whether the floor of a cell kills a player who steps onto it holding nothing; the orb of the cell protects him. */
function isDeadlyFloor(world: World, at: Cell): boolean {
  const cell = cellOf(world, at);
  switch (actingTerrain(cell).kind) {
    case 'bomb':
    case 'slime':
      return true;
    case 'water':
      return cell.item?.kind !== 'orb_water' && !hasFloatingBlock(world, at);
    case 'fire':
      return cell.item?.kind !== 'orb_fire';
    default:
      return false;
  }
}

/**
 * Whether play must start as the level loads: the player has no safe first step and at least one deadly one, so he
 * could never start it. Not observed in the game: a rule made so that such a level can be played, never used as
 * evidence. Only the player's cell and its four neighbours are read, with the step plan of play and no look-ahead;
 * a floor that carries the player starts play by itself.
 */
export function mustStartAtLoad(world: World): boolean {
  const player = world.player;
  if (forcedMoveOf(world, player) !== null) return false;
  let deadly = false;
  for (const dir of CARDINAL_DIRECTIONS) {
    const plan = planStep(world, player, player, dir);
    if (!plan.ok) continue;
    if (plan.hits === null && plan.shot === null && !isDeadlyFloor(world, neighbour(player, dir))) return false;
    deadly = true;
  }
  return deadly;
}

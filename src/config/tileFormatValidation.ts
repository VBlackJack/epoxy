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

import { PULSE_WIRED_ACTION, RELAY_TELEPORT_GROUP } from '../core/coreConstants';
import type { EntityDefinition, GameConfig, TileDefinition } from '../core/types';
import { isPlayerCharacter, isRecord } from './configValidationShared';

/** Bounds of the slowsMonsters factor: at least twice as slow, at most four times. */
const MIN_MONSTER_SLOWDOWN = 2;
const MAX_MONSTER_SLOWDOWN = 4;

/** Problems of the slowsMonsters field: an integer from 2 to 4, carried by boots only. Each entry names the tile. */
export function findSlowTimeConfigErrors(tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    if (tile.slowsMonsters === undefined) continue;
    const { slowsMonsters } = tile;
    const valid = Number.isInteger(slowsMonsters) && slowsMonsters >= MIN_MONSTER_SLOWDOWN && slowsMonsters <= MAX_MONSTER_SLOWDOWN;
    if (!valid) errors.push(`${tile.id}.slowsMonsters: expected an integer from ${MIN_MONSTER_SLOWDOWN} to ${MAX_MONSTER_SLOWDOWN}`);
    if (tile.collectible !== 'boot') errors.push(`${tile.id}.slowsMonsters: only boots (collectible "boot") may slow monsters`);
  }
  return errors;
}

/** The only hastesPlayer factor accepted until the move tween and the hold-to-move repeat are checked at other values. */
const SUPPORTED_PLAYER_HASTE = 2;

/** Problems of the hastesPlayer field: exactly 2 for now, carried by boots only. Each entry names the tile. */
export function findSpeedBootsConfigErrors(tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    if (tile.hastesPlayer === undefined) continue;
    if (tile.hastesPlayer !== SUPPORTED_PLAYER_HASTE) {
      errors.push(`${tile.id}.hastesPlayer: expected exactly ${SUPPORTED_PLAYER_HASTE}`);
    }
    if (tile.collectible !== 'boot') errors.push(`${tile.id}.hastesPlayer: only boots (collectible "boot") may haste the player`);
  }
  return errors;
}

/** Fields of a paired monster that would change how it is steered, what it moves or which plates it presses. */
const TRANSMOGRIFIER_FORBIDDEN_FIELDS = ['steeredBy', 'pushesBlocks', 'passesTiles', 'pressesPlates'] as const;

/** Transmogrifier config problems, split by the config file they belong to. */
export interface TransmogrifierConfigErrors {
  tiles: string[];
  monsters: string[];
}

/**
 * Problems of the transmogrifier fields: `transmogrifies` is true when present, and every `transmogrifiesTo`
 * names another existing monster that points back, moves at the same interval, flies or not alike, and
 * carries no override of steering, pushing, tile passing or plate pressing. Each entry names the entity or tile.
 */
export function findTransmogrifierConfigErrors(
  tiles: Record<string, TileDefinition>,
  entities: Record<string, EntityDefinition>
): TransmogrifierConfigErrors {
  const tileErrors: string[] = [];
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    if (tile.transmogrifies !== undefined && tile.transmogrifies !== true) tileErrors.push(`${tile.id}.transmogrifies: expected true`);
  }
  for (const entity of Object.values(entities)) {
    const target = entity.transmogrifiesTo;
    if (target === undefined) continue;
    const { id } = entity;
    if (entity.kind !== 'monster') errors.push(`${id}.transmogrifiesTo: only a monster may transmogrify`);
    if (typeof target !== 'string') {
      errors.push(`${id}.transmogrifiesTo: expected a monster id`);
      continue;
    }
    if (target === id) errors.push(`${id}.transmogrifiesTo: a monster cannot transmogrify into itself`);
    const other = entities[target];
    if (other === undefined) {
      errors.push(`${id}.transmogrifiesTo: unknown entity ${target}`);
      continue;
    }
    if (other.kind !== 'monster') errors.push(`${id}.transmogrifiesTo: ${target} is not a monster`);
    if (other.transmogrifiesTo !== id) errors.push(`${id}.transmogrifiesTo: ${target} must transmogrify back into ${id}`);
    if (entity.moveIntervalTicks !== other.moveIntervalTicks) {
      errors.push(`${id}.transmogrifiesTo: ${id} and ${target} must have the same moveIntervalTicks`);
    }
    if ((entity.flying === true) !== (other.flying === true)) {
      errors.push(`${id}.transmogrifiesTo: ${id} and ${target} must both fly or both walk`);
    }
    for (const side of [entity, other]) {
      for (const field of TRANSMOGRIFIER_FORBIDDEN_FIELDS) {
        if (side[field] !== undefined) errors.push(`${side.id}.${field}: a transmogrified monster must not override it`);
      }
    }
  }
  return { tiles: tileErrors, monsters: errors };
}

/** Problems of the pullsBlocks field: true when present, carried by boots only. Each entry names the tile. */
export function findPullBootsConfigErrors(tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    if (tile.pullsBlocks === undefined) continue;
    if (tile.pullsBlocks !== true) errors.push(`${tile.id}.pullsBlocks: expected true`);
    if (tile.collectible !== 'boot') errors.push(`${tile.id}.pullsBlocks: only boots (collectible "boot") may pull blocks`);
  }
  return errors;
}

/**
 * Problems of the blast charge fields: a charge (collectible "charge") names the lit form it turns into when
 * dropped, which must be a tile flagged litCharge; a lit charge is no collectible. Each entry names the tile.
 */
export function findChargeConfigErrors(tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    if (tile.collectible === 'charge') {
      if (typeof tile.dropsAs !== 'string' || tiles[tile.dropsAs]?.litCharge !== true) {
        errors.push(`${tile.id}.dropsAs: expected the id of a tile flagged litCharge`);
      }
    } else if (tile.dropsAs !== undefined) {
      errors.push(`${tile.id}.dropsAs: only a charge (collectible "charge") may name the item it drops as`);
    }
    if (tile.litCharge === undefined) continue;
    if (tile.litCharge !== true) errors.push(`${tile.id}.litCharge: expected true`);
    if (tile.collectible !== undefined) errors.push(`${tile.id}.litCharge: a lit charge cannot be collected`);
  }
  return errors;
}

/**
 * Problems of the pocket gate fields: a gate (collectible "gate") names the terrain it turns the floor into, which
 * must be a teleporter flagged portableTeleporter; only a gate names such a terrain, and the flag is for teleporters
 * only. The one exception is the picked-up yellow pad of a CC2 level (cc2YellowPadItem, a runtime-only gate), which
 * drops as a plain terrain teleporter that is not flagged portableTeleporter. Each entry names the tile.
 */
export function findGateConfigErrors(tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    if (tile.collectible === 'gate') {
      const pad = typeof tile.dropsAsTerrain === 'string' ? tiles[tile.dropsAsTerrain] : undefined;
      const yellowPadItem = tile.cc2YellowPadItem === true && tile.runtimeOnly === true;
      if ((pad?.portableTeleporter !== true && !yellowPadItem) || pad?.isTeleporter !== true || pad.layer !== 'terrain') {
        errors.push(`${tile.id}.dropsAsTerrain: expected the id of a terrain teleporter flagged portableTeleporter`);
      }
    } else if (tile.dropsAsTerrain !== undefined) {
      errors.push(`${tile.id}.dropsAsTerrain: only a pocket gate (collectible "gate") may name the terrain it drops as`);
    }
    if (tile.cc2YellowPadItem !== undefined) {
      if (tile.cc2YellowPadItem !== true) errors.push(`${tile.id}.cc2YellowPadItem: expected true`);
      if (tile.collectible !== 'gate') errors.push(`${tile.id}.cc2YellowPadItem: only a gate item has this field`);
      if (tile.runtimeOnly !== true) errors.push(`${tile.id}.cc2YellowPadItem: the picked-up yellow pad is runtime-only`);
    }
    if (tile.runtimeOnly !== undefined && tile.runtimeOnly !== true) errors.push(`${tile.id}.runtimeOnly: expected true`);
    if (tile.teleportJumpsAtStepStartCc2 !== undefined) {
      if (tile.teleportJumpsAtStepStartCc2 !== true) errors.push(`${tile.id}.teleportJumpsAtStepStartCc2: expected true`);
      if (tile.isTeleporter !== true) errors.push(`${tile.id}.teleportJumpsAtStepStartCc2: only a teleporter has this field`);
    }
    if (tile.teleportSoftCc2 !== undefined) {
      if (tile.teleportSoftCc2 !== true) errors.push(`${tile.id}.teleportSoftCc2: expected true`);
      if (tile.isTeleporter !== true && tile.teleportsToSelf !== true) errors.push(`${tile.id}.teleportSoftCc2: only a teleporter has this field`);
    }
    if (tile.portableTeleporter === undefined) continue;
    if (tile.portableTeleporter !== true) errors.push(`${tile.id}.portableTeleporter: expected true`);
    if (tile.isTeleporter !== true) errors.push(`${tile.id}.portableTeleporter: only a teleporter can be portable`);
  }
  return errors;
}

/** The exit orders a teleporter tile may name (the keys of the order table of epoxyTeleports.ts). */
const TELEPORT_EXIT_ORDERS: readonly string[] = ['forward_only', 'forward_right_left_back', 'random', 'cc2_red'];

/**
 * Problems of the fish gate and teleporter exit fields. A fish gate is a chip socket (requiresAllChips) on the terrain
 * layer that no mover enters before the chips are in, so its static passability flags stay false and the engine opens it
 * from the chip count; the flag is for such a socket only. An exit order is for a teleporter only, and names one of the
 * known orders. Each entry names the tile.
 */
export function findFishGateAndExitErrors(tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    if (tile.fishGate !== undefined) {
      if (tile.fishGate !== true) errors.push(`${tile.id}.fishGate: expected true`);
      if (tile.requiresAllChips !== true) errors.push(`${tile.id}.fishGate: a fish gate is a chip socket (requiresAllChips)`);
      if (tile.layer !== 'terrain') errors.push(`${tile.id}.fishGate: a fish gate is a terrain`);
      if (tile.passableByPlayer === true || tile.passableByMonster === true || tile.passableByBlock === true) {
        errors.push(`${tile.id}.fishGate: a fish gate opens from the chip count, so its static passability flags stay false`);
      }
    }
    if (tile.teleportExitOrder !== undefined) {
      if (!TELEPORT_EXIT_ORDERS.includes(tile.teleportExitOrder)) {
        errors.push(`${tile.id}.teleportExitOrder: expected one of ${TELEPORT_EXIT_ORDERS.join(', ')}`);
      }
      if (tile.isTeleporter !== true) errors.push(`${tile.id}.teleportExitOrder: only a teleporter names an exit order`);
    }
  }
  return errors;
}

/** Config problems of the format 14 fields, split by the config file they belong to. */
export interface Format14ConfigErrors {
  tiles: string[];
  monsters: string[];
}

/**
 * Problems of the fields format 14 added for the Chip's Challenge 2 mechanisms. On a tile: `clearedByBlocks` lists block
 * ids on a tile that has a `blockTransformsTo`; `barsMonsters` lists monster ids on a tile monsters may enter;
 * `burnsOccupants` is true on a tile whose hazard is fire; `transmogrifyTable` is "cc2" on a transmogrifier;
 * `shieldsFromContact` is true on boots. On an entity: `transmogrifiesToCc2` names another existing monster (on a
 * monster) or block (on a block) that no other entity of the table also becomes. Each entry names the tile or entity.
 */
export function findFormat14ConfigErrors(
  tiles: Record<string, TileDefinition>,
  entities: Record<string, EntityDefinition>
): Format14ConfigErrors {
  const tileErrors: string[] = [];
  const monsterErrors: string[] = [];
  for (const tile of Object.values(tiles)) {
    const { id } = tile;
    if (tile.clearedByBlocks !== undefined) {
      if (tile.blockTransformsTo === undefined) tileErrors.push(`${id}.clearedByBlocks: needs a blockTransformsTo terrain to clear into`);
      if (!Array.isArray(tile.clearedByBlocks) || tile.clearedByBlocks.length === 0) {
        tileErrors.push(`${id}.clearedByBlocks: expected a non-empty list of block ids`);
      } else {
        for (const blockId of tile.clearedByBlocks) {
          if (typeof blockId !== 'string' || entities[blockId]?.kind !== 'block') {
            tileErrors.push(`${id}.clearedByBlocks: "${String(blockId)}" is not the id of an existing block`);
          }
        }
      }
    }
    if (tile.cc2Twin !== undefined && (typeof tile.cc2Twin !== 'string' || tiles[tile.cc2Twin] === undefined)) {
      tileErrors.push(`${id}.cc2Twin: "${String(tile.cc2Twin)}" is not the id of an existing tile`);
    }
    if (tile.barsMonsters !== undefined) {
      if (tile.passableByMonster !== true) tileErrors.push(`${id}.barsMonsters: only a tile monsters may enter bars some of them`);
      if (!Array.isArray(tile.barsMonsters) || tile.barsMonsters.length === 0) {
        tileErrors.push(`${id}.barsMonsters: expected a non-empty list of monster ids`);
      } else {
        for (const monsterId of tile.barsMonsters) {
          if (typeof monsterId !== 'string' || entities[monsterId]?.kind !== 'monster') {
            tileErrors.push(`${id}.barsMonsters: "${String(monsterId)}" is not the id of an existing monster`);
          }
        }
      }
    }
    if (tile.burnsOccupants !== undefined) {
      if (tile.burnsOccupants !== true) tileErrors.push(`${id}.burnsOccupants: expected true`);
      if (tile.hazard !== 'fire') tileErrors.push(`${id}.burnsOccupants: only a tile with the hazard "fire" burns its occupants`);
    }
    if (tile.transmogrifyTable !== undefined) {
      if (tile.transmogrifyTable !== 'cc2') tileErrors.push(`${id}.transmogrifyTable: expected "cc2"`);
      if (tile.transmogrifies !== true) tileErrors.push(`${id}.transmogrifyTable: only a transmogrifier names a table`);
    }
    if (tile.shieldsFromContact !== undefined) {
      if (tile.shieldsFromContact !== true) tileErrors.push(`${id}.shieldsFromContact: expected true`);
      if (tile.collectible !== 'boot') tileErrors.push(`${id}.shieldsFromContact: only boots (collectible "boot") shield from contact`);
      if (tile.absorbsMonsterContact !== undefined) tileErrors.push(`${id}.shieldsFromContact: a boot does not also absorb monster contact`);
    }
  }
  const sources = new Map<string, string>();
  for (const entity of Object.values(entities)) {
    if (entity.transmogrifiesCc2EngineOnly !== undefined && (entity.transmogrifiesCc2EngineOnly !== true || entity.transmogrifiesToCc2 === undefined)) {
      monsterErrors.push(`${entity.id}.transmogrifiesCc2EngineOnly: expected true, beside transmogrifiesToCc2`);
    }
    const pool = entity.transmogrifiesToCc2Pool;
    if (pool !== undefined) {
      if (entity.kind !== 'monster') monsterErrors.push(`${entity.id}.transmogrifiesToCc2Pool: only a monster has a pool`);
      if (entity.transmogrifiesToCc2 !== undefined) monsterErrors.push(`${entity.id}.transmogrifiesToCc2Pool: exclusive with transmogrifiesToCc2`);
      if (!Array.isArray(pool) || pool.length === 0) {
        monsterErrors.push(`${entity.id}.transmogrifiesToCc2Pool: expected a non-empty list of monster ids`);
      } else {
        for (const member of pool) {
          if (typeof member !== 'string' || entities[member]?.kind !== 'monster') {
            monsterErrors.push(`${entity.id}.transmogrifiesToCc2Pool: "${String(member)}" is not the id of an existing monster`);
          }
        }
      }
    }
    const target = entity.transmogrifiesToCc2;
    if (target === undefined) continue;
    const { id } = entity;
    if (entity.kind !== 'monster' && entity.kind !== 'block') monsterErrors.push(`${id}.transmogrifiesToCc2: only a monster or a block may transmogrify`);
    if (typeof target !== 'string') {
      monsterErrors.push(`${id}.transmogrifiesToCc2: expected an entity id`);
      continue;
    }
    if (target === id) monsterErrors.push(`${id}.transmogrifiesToCc2: an entity cannot transmogrify into itself`);
    const other = entities[target];
    if (other === undefined) {
      monsterErrors.push(`${id}.transmogrifiesToCc2: unknown entity ${target}`);
      continue;
    }
    if (other.kind !== entity.kind) monsterErrors.push(`${id}.transmogrifiesToCc2: ${target} is not of the same kind`);
    const rival = sources.get(target);
    if (rival !== undefined) monsterErrors.push(`${id}.transmogrifiesToCc2: ${rival} already becomes ${target}`);
    sources.set(target, id);
  }
  return { tiles: tileErrors, monsters: monsterErrors };
}

/** Config problems of the format 15 fields, split by the config file they belong to. */
export interface Format15ConfigErrors {
  tiles: string[];
  monsters: string[];
}

/**
 * Problems of the fields format 15 added for the CC2 and CC3D mechanisms. On a tile: `blockClearsTo` names an existing
 * terrain and goes with a `keptBy` list of block ids on a tile blocks may enter; `barsBlocks` lists block ids on a tile
 * blocks may enter; `admitsMonsters` lists monster ids on a tile monsters may enter; `closesTo` names another trap on a
 * trap; `revealedByAny` is true on a tile that has `revealsToOnTouch`; `sparedByBoots` lists boots on a slime that has a
 * `blockTransformsTo` terrain; `poweredTwin` names a tile that names it back, exactly one of the two being live (a
 * teleporter or a transmogrifier). On an entity: `slidesOverTiles` lists existing tile ids on a block. Each entry names
 * the tile or entity.
 */
export function findFormat15ConfigErrors(
  tiles: Record<string, TileDefinition>,
  entities: Record<string, EntityDefinition>
): Format15ConfigErrors {
  const tileErrors: string[] = [];
  const errors: string[] = [];
  const isLive = (tile: TileDefinition): boolean => tile.isTeleporter === true || tile.transmogrifies === true;
  const idList = (id: string, field: string, value: unknown, accept: (entry: string) => boolean, what: string): void => {
    if (!Array.isArray(value) || value.length === 0) {
      tileErrors.push(`${id}.${field}: expected a non-empty list of ${what} ids`);
      return;
    }
    for (const entry of value) {
      if (typeof entry !== 'string' || !accept(entry)) tileErrors.push(`${id}.${field}: "${String(entry)}" is not the id of an existing ${what}`);
    }
  };
  for (const tile of Object.values(tiles)) {
    const { id } = tile;
    if (tile.blockClearsTo !== undefined) {
      if (tiles[tile.blockClearsTo]?.layer !== 'terrain') tileErrors.push(`${id}.blockClearsTo: "${String(tile.blockClearsTo)}" is not the id of an existing terrain`);
      if (tile.passableByBlock !== true) tileErrors.push(`${id}.blockClearsTo: only a tile blocks may enter clears for them`);
      if (tile.keptBy === undefined) tileErrors.push(`${id}.blockClearsTo: needs a keptBy list`);
    }
    if (tile.keptBy !== undefined) {
      if (tile.blockClearsTo === undefined) tileErrors.push(`${id}.keptBy: needs a blockClearsTo terrain`);
      if (!Array.isArray(tile.keptBy)) tileErrors.push(`${id}.keptBy: expected a list of block ids`);
      else for (const blockId of tile.keptBy) {
        if (typeof blockId !== 'string' || entities[blockId]?.kind !== 'block') tileErrors.push(`${id}.keptBy: "${String(blockId)}" is not the id of an existing block`);
      }
    }
    if (tile.barsBlocks !== undefined) {
      if (tile.passableByBlock !== true) tileErrors.push(`${id}.barsBlocks: only a tile blocks may enter bars some of them`);
      idList(id, 'barsBlocks', tile.barsBlocks, (entry) => entities[entry]?.kind === 'block', 'block');
    }
    if (tile.admitsMonsters !== undefined) {
      if (tile.passableByMonster !== true) tileErrors.push(`${id}.admitsMonsters: only a tile monsters may enter admits some of them`);
      idList(id, 'admitsMonsters', tile.admitsMonsters, (entry) => entities[entry]?.kind === 'monster', 'monster');
    }
    if (tile.closesTo !== undefined) {
      if (tile.isTrap !== true) tileErrors.push(`${id}.closesTo: only a trap closes`);
      const twin = tiles[tile.closesTo];
      if (twin === undefined || twin.isTrap !== true) tileErrors.push(`${id}.closesTo: "${String(tile.closesTo)}" is not the id of an existing trap`);
      else if (twin.closesTo !== undefined) tileErrors.push(`${id}.closesTo: "${tile.closesTo}" must be a trap that stays closed`);
    }
    if (tile.closesToWired !== undefined) {
      if (tile.closesTo === undefined) tileErrors.push(`${id}.closesToWired: needs a closesTo trap`);
      if (tile.wiredTrap !== true) tileErrors.push(`${id}.closesToWired: only a trap a wire may end on closes into a wired trap`);
      const wired = tiles[tile.closesToWired];
      if (wired === undefined || wired.isTrap !== true || wired.wiredTrap !== true || wired.closesTo !== undefined) {
        tileErrors.push(`${id}.closesToWired: "${String(tile.closesToWired)}" is not the id of an existing wired trap that stays closed`);
      }
    }
    if (tile.heldWhileOccupied !== undefined) {
      if (tile.heldWhileOccupied !== true) tileErrors.push(`${id}.heldWhileOccupied: expected true`);
      if (tile.transformsToOnLeave === undefined) tileErrors.push(`${id}.heldWhileOccupied: needs a transformsToOnLeave terrain`);
    }
    if (tile.revealedByAny !== undefined) {
      if (tile.revealedByAny !== true) tileErrors.push(`${id}.revealedByAny: expected true`);
      if (tile.revealsToOnTouch === undefined) tileErrors.push(`${id}.revealedByAny: needs a revealsToOnTouch terrain`);
    }
    if (tile.sparedByBoots !== undefined) {
      if (tile.hazard !== 'slime') tileErrors.push(`${id}.sparedByBoots: only a tile with the hazard "slime" spares its player`);
      if (tile.blockTransformsTo === undefined) tileErrors.push(`${id}.sparedByBoots: needs a blockTransformsTo terrain to clean the cell into`);
      idList(id, 'sparedByBoots', tile.sparedByBoots, (entry) => tiles[entry]?.collectible === 'boot', 'boots');
    }
    if (tile.poweredTwin !== undefined) {
      const twin = tiles[tile.poweredTwin];
      if (twin === undefined || tile.poweredTwin === id) tileErrors.push(`${id}.poweredTwin: "${String(tile.poweredTwin)}" is not the id of another tile`);
      else {
        if (twin.poweredTwin !== id) tileErrors.push(`${id}.poweredTwin: ${tile.poweredTwin} does not name it back`);
        if (isLive(tile) === isLive(twin)) tileErrors.push(`${id}.poweredTwin: exactly one of the two forms must be a teleporter or a transmogrifier`);
      }
    }
  }
  for (const entity of Object.values(entities)) {
    if (entity.chainPushesTransitive !== undefined) {
      if (entity.chainPushesTransitive !== true) errors.push(`${entity.id}.chainPushesTransitive: expected true`);
      if (entity.chainPushes === undefined) errors.push(`${entity.id}.chainPushesTransitive: needs a chainPushes list`);
    }
    if (entity.stopsAtWall !== undefined) {
      if (entity.stopsAtWall !== true) errors.push(`${entity.id}.stopsAtWall: expected true`);
      if (entity.slidesOnIce !== true) errors.push(`${entity.id}.stopsAtWall: only a block that slides on ice stops at a wall`);
    }
    if (entity.crushesMonsters !== undefined) {
      if (entity.crushesMonsters !== true) errors.push(`${entity.id}.crushesMonsters: expected true`);
      if (entity.kind !== 'block') errors.push(`${entity.id}.crushesMonsters: only a block crushes a monster`);
      if (entity.slidesOnIce !== true && entity.slidesOnForce !== true) {
        errors.push(`${entity.id}.crushesMonsters: only a block that slides crushes a monster`);
      }
    }
    if (entity.slidesOverTiles === undefined) continue;
    const { id } = entity;
    if (entity.kind !== 'block') errors.push(`${id}.slidesOverTiles: only a block slides over tiles`);
    if (!Array.isArray(entity.slidesOverTiles) || entity.slidesOverTiles.length === 0) {
      errors.push(`${id}.slidesOverTiles: expected a non-empty list of tile ids`);
      continue;
    }
    for (const tileId of entity.slidesOverTiles) {
      if (typeof tileId !== 'string' || tiles[tileId] === undefined) errors.push(`${id}.slidesOverTiles: "${String(tileId)}" is not the id of an existing tile`);
    }
  }
  return { tiles: tileErrors, monsters: errors };
}

/**
 * Problems of the fields format 16 added: `pressedByAnyActor` is true on a held signal source, and `teleportsToSelf` is
 * true on a tile that has a `poweredTwin` and is not a teleporter itself.
 */
export function findFormat16ConfigErrors(tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    const { id } = tile;
    if (tile.clearsOnArriveCc2 !== undefined) {
      if (tile.clearsOnArriveCc2 !== true) errors.push(`${id}.clearsOnArriveCc2: expected true`);
      if (tile.transformsToOnStep === undefined) errors.push(`${id}.clearsOnArriveCc2: needs a transformsToOnStep terrain`);
    }
    if (tile.pressedByAnyActor !== undefined) {
      if (tile.pressedByAnyActor !== true) errors.push(`${id}.pressedByAnyActor: expected true`);
      if (tile.signalSource !== 'held') errors.push(`${id}.pressedByAnyActor: only a held signal source is pressed`);
    }
    if (tile.teleportsToSelf !== undefined) {
      if (tile.teleportsToSelf !== true) errors.push(`${id}.teleportsToSelf: expected true`);
      if (tile.poweredTwin === undefined) errors.push(`${id}.teleportsToSelf: needs a poweredTwin`);
      if (tile.isTeleporter === true) errors.push(`${id}.teleportsToSelf: a teleporter has a destination of its own`);
    }
  }
  return errors;
}

/**
 * Problems of the field format 17 added: `sealedTrap` is true on a trap that is not an open trap (`closesTo`) and not a
 * wired trap (`wiredTrap`), since no control ever works a sealed trap.
 */
export function findFormat17ConfigErrors(tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    const { id } = tile;
    if (tile.cc3dCornerBounce !== undefined) {
      if (tile.cc3dCornerBounce !== true) errors.push(`${id}.cc3dCornerBounce: expected true`);
      if (tile.slideType !== 'ice') errors.push(`${id}.cc3dCornerBounce: only an ice tile bounces`);
      if (tile.deflectionMap === undefined) errors.push(`${id}.cc3dCornerBounce: a corner without a deflection map has no bounce to leave undeflected`);
    }
    if (tile.sealedTrap === undefined) continue;
    if (tile.sealedTrap !== true) errors.push(`${id}.sealedTrap: expected true`);
    if (tile.isTrap !== true) errors.push(`${id}.sealedTrap: only a trap is sealed`);
    if (tile.closesTo !== undefined) errors.push(`${id}.sealedTrap: an open trap closes, a sealed trap never opens`);
    if (tile.wiredTrap !== undefined) errors.push(`${id}.sealedTrap: a wired trap answers to its wire, a sealed trap to nothing`);
  }
  return errors;
}

/**
 * Problems of the relay pad fields: a pad is `dark` or `lit` and names its other form, which must be a relay pad of the
 * opposite form that names it back. The lit form is a teleporter of the group "relay" and the dark form is not one;
 * both are plain terrain that every mover can enter. Each entry names the tile.
 */
export function findRelayPadConfigErrors(tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    if (tile.relayPad === undefined) {
      if (tile.relayTwin !== undefined) errors.push(`${tile.id}.relayTwin: only a relay pad names a twin`);
      continue;
    }
    if (tile.relayPad !== 'dark' && tile.relayPad !== 'lit') {
      errors.push(`${tile.id}.relayPad: expected "dark" or "lit"`);
      continue;
    }
    const twin = typeof tile.relayTwin === 'string' ? tiles[tile.relayTwin] : undefined;
    if (twin === undefined || twin.relayTwin !== tile.id || twin.relayPad === tile.relayPad || twin.layer !== 'terrain') {
      errors.push(`${tile.id}.relayTwin: expected the id of the relay pad terrain of the other form, which names this tile back`);
    }
    if (tile.layer !== 'terrain') errors.push(`${tile.id}.relayPad: a relay pad is a terrain`);
    if (tile.teleportGroup !== RELAY_TELEPORT_GROUP) errors.push(`${tile.id}.teleportGroup: a relay pad belongs to the group "${RELAY_TELEPORT_GROUP}"`);
    if ((tile.isTeleporter === true) !== (tile.relayPad === 'lit')) {
      errors.push(`${tile.id}.isTeleporter: a lit relay pad is a teleporter and a dark one is not`);
    }
    if (tile.passableByPlayer !== true || tile.passableByMonster !== true || tile.passableByBlock !== true) {
      errors.push(`${tile.id}.relayPad: a relay pad must be passable by the player, monsters and blocks`);
    }
  }
  return errors;
}

/**
 * Problems of the CC2 per-character rules: each character named by `cc2Characters.keptKeyByCharacter` is a known
 * character and the key it keeps is a key item of the tile config.
 */
export function findCc2CharacterConfigErrors(game: GameConfig, tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  const kept = game.cc2Characters?.keptKeyByCharacter;
  if (game.cc2Characters === undefined) return errors;
  if (!isRecord(kept)) return ['cc2Characters.keptKeyByCharacter: expected an object keyed by character'];
  for (const [character, keyId] of Object.entries(kept)) {
    if (!isPlayerCharacter(character)) errors.push(`cc2Characters.keptKeyByCharacter.${character}: unknown character`);
    const key = typeof keyId === 'string' ? tiles[keyId] : undefined;
    if (key === undefined || key.collectible !== 'key') errors.push(`cc2Characters.keptKeyByCharacter.${character}: expected the id of a key item`);
  }
  return errors;
}

/**
 * Problems of the wired device fields: `wireTogglesTo` names a terrain that names this tile back (a purple wall, a purple
 * floor or a wired flame jet, which no button of the toggle families touches, so the tile carries neither togglesTo nor
 * flameTogglesTo nor a channel); `wiredTrap` sits on a trap; the gray area button is a plain terrain button. Each entry
 * names the tile. `grayFlipsTo` names a terrain that names this tile back (a force floor and its reverse).
 */
export function findWiredDeviceConfigErrors(tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    const { id } = tile;
    if (tile.wireTogglesTo !== undefined) {
      const twin = typeof tile.wireTogglesTo === 'string' ? tiles[tile.wireTogglesTo] : undefined;
      if (twin === undefined || twin.wireTogglesTo !== id || twin.layer !== 'terrain') {
        errors.push(`${id}.wireTogglesTo: expected the id of the terrain of the other form, which names this tile back`);
      }
      if (tile.layer !== 'terrain') errors.push(`${id}.wireTogglesTo: a wired flip tile is a terrain`);
      if (
        tile.togglesTo !== undefined ||
        tile.flameTogglesTo !== undefined ||
        tile.toggleChannel !== undefined ||
        tile.channelTogglesTo !== undefined ||
        tile.relayPad !== undefined
      ) {
        errors.push(`${id}.wireTogglesTo: a wired flip tile is in none of the button toggle families`);
      }
    }
    if (tile.grayFlipsTo !== undefined) {
      const twin = typeof tile.grayFlipsTo === 'string' ? tiles[tile.grayFlipsTo] : undefined;
      if (twin === undefined || twin.grayFlipsTo !== id || twin.layer !== 'terrain') {
        errors.push(`${id}.grayFlipsTo: expected the id of the terrain of the other form, which names this tile back`);
      }
      if (tile.layer !== 'terrain') errors.push(`${id}.grayFlipsTo: a gray button flips a terrain`);
    }
    if (tile.flipsOnPower !== undefined) {
      if (tile.flipsOnPower !== true) errors.push(`${id}.flipsOnPower: expected true`);
      if (tile.layer !== 'terrain') errors.push(`${id}.flipsOnPower: a powered flip is a terrain`);
      if (tile.grayFlipsTo === undefined && tile.swivelTurns === undefined) {
        errors.push(`${id}.flipsOnPower: expected grayFlipsTo or swivelTurns to name what the tile flips to`);
      }
    }
    if (tile.wiredTrap !== undefined && (tile.wiredTrap !== true || tile.isTrap !== true || tile.layer !== 'terrain')) {
      errors.push(`${id}.wiredTrap: expected true, on a terrain trap`);
    }
    if (tile.buttonAction === PULSE_WIRED_ACTION && tile.layer !== 'terrain') {
      errors.push(`${id}.buttonAction: a gray area button is a terrain`);
    }
  }
  return errors;
}

/** True for a tile that follows the signals at run time (a toggle switch, a black button, a wired flip tile or trap, a gray area button): nothing reveals one, so it is never hidden. */
export function isWiredDevice(tile: TileDefinition): boolean {
  return (
    tile.wireTogglesTo !== undefined ||
    tile.wiredTrap === true ||
    tile.signalSource === 'toggle' ||
    tile.signalSource === 'inverted' ||
    tile.buttonAction === PULSE_WIRED_ACTION
  );
}

/** Problems of the revealsHiddenWalls field: true when present, carried by boots only. Each entry names the tile. */
export function findEyeBootsConfigErrors(tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    if (tile.revealsHiddenWalls === undefined) continue;
    if (tile.revealsHiddenWalls !== true) errors.push(`${tile.id}.revealsHiddenWalls: expected true`);
    if (tile.collectible !== 'boot') errors.push(`${tile.id}.revealsHiddenWalls: only boots (collectible "boot") may reveal hidden walls`);
  }
  return errors;
}

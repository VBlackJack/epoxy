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

import {
  CC2_SWIVEL_RULE,
  CC_TEETH_ACTIVE_TICKS,
  CHANNEL_BUTTON_ACTIONS,
  CHANNEL_COLORS,
  CHASE_PLAYER_PATTERN,
  EMULATE_CYCLE_PATTERN,
  FLEE_PLAYER_PATTERN,
  FORWARD_ELSE_DRAW_PATTERN,
  LOCKED_ARROW_BLOCK_ID,
  MIRROR_FRONT_AXIS,
  PHASE_LINE_PATTERN,
  RANDOM_DRAW_PATTERN,
  ROLLING_BALL_PATTERN,
  SIGNAL_COUNTER_MAX,
  SIGNAL_GATE_CC2_ID_SUFFIX,
  STATIONARY_PATTERN,
  STEER_MONSTERS_ACTION
} from '../core/coreConstants';
import type { Direction, EntityDefinition, TileDefinition } from '../core/types';
import { isDirection, isPlayerCharacter, isRecord } from './configValidationShared';
import { ORDERED_DIRECTIONS } from './constants';

/** The side clockwise of each side around a cell. */
const CLOCKWISE_SIDE: Readonly<Record<Direction, Direction>> = { N: 'E', E: 'S', S: 'W', W: 'N' };

/** The edges of a cell turned a quarter turn clockwise, as a sorted string. */
function rotatedEdgesKey(edges: readonly Direction[], clockwise: boolean): string {
  const turn = (side: Direction): Direction =>
    clockwise ? CLOCKWISE_SIDE[side] : (ORDERED_DIRECTIONS.find((d) => CLOCKWISE_SIDE[d] === side) as Direction);
  return edges.map(turn).sort().join('');
}

/**
 * Problems of the swivel door fields of tiles.json: both turn targets must exist, be swivel doors
 * themselves, and carry the edges of the door turned a quarter turn clockwise and counter-clockwise.
 */
export function findSwivelConfigErrors(tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    const turns = tile.swivelTurns;
    const { id } = tile;
    if (tile.swivelRule !== undefined && tile.swivelRule !== CC2_SWIVEL_RULE) errors.push(`${id}.swivelRule: expected '${CC2_SWIVEL_RULE}' or absent`);
    if (turns === undefined) {
      if (tile.swivelRule !== undefined) errors.push(`${id}.swivelRule: only a swivel door has a swivel rule`);
      continue;
    }
    if (!isRecord(turns) || typeof turns.cw !== 'string' || typeof turns.ccw !== 'string') {
      errors.push(`${id}.swivelTurns: expected { cw, ccw } tile ids`);
      continue;
    }
    const closed = tile.blockedEdges ?? [];
    const adjacent =
      closed.length === 2 &&
      closed.filter((side) => side === 'N' || side === 'S').length === 1 &&
      closed.filter((side) => side === 'E' || side === 'W').length === 1;
    if (!adjacent) errors.push(`${id}.blockedEdges: a swivel door closes exactly two adjacent sides`);
    for (const [field, clockwise] of [['cw', true], ['ccw', false]] as const) {
      const target = tiles[turns[field]];
      if (!target) {
        errors.push(`${id}.swivelTurns.${field}: unknown tile ${turns[field]}`);
        continue;
      }
      if (target.swivelTurns === undefined) errors.push(`${id}.swivelTurns.${field}: ${target.id} is not a swivel door`);
      else if (target.swivelRule !== tile.swivelRule) errors.push(`${id}.swivelTurns.${field}: ${target.id} must follow the same swivel rule as ${id}`);
      const expected = rotatedEdgesKey(tile.blockedEdges ?? [], clockwise);
      if ([...(target.blockedEdges ?? [])].sort().join('') !== expected) {
        errors.push(`${id}.swivelTurns.${field}: ${target.id} must close the sides ${id} closes turned a quarter turn`);
      }
    }
  }
  return errors;
}

/**
 * Problems of the fields of the Chip's Challenge 2 items and character rules of tiles.json: an item that toggles names
 * another item that toggles back, a chip flag sits on a chip, a character barrier names a known character and a boot
 * item, a blast-proof tile is terrain, a foil turns only terrain walls into walls that stay shut, and the timer and
 * block flags sit on items. Each entry names the tile.
 */
export function findCharacterItemConfigErrors(tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    const { id } = tile;
    if (tile.itemTogglesTo !== undefined) {
      const other = tiles[tile.itemTogglesTo];
      if (tile.layer !== 'item') errors.push(`${id}.itemTogglesTo: only an item can toggle into another item`);
      else if (other === undefined || other.layer !== 'item') errors.push(`${id}.itemTogglesTo: ${tile.itemTogglesTo} is not an item`);
      else if (other.itemTogglesTo !== id) errors.push(`${id}.itemTogglesTo: ${other.id} does not toggle back to ${id}`);
    }
    if (tile.takenByNormalPickupCc2 !== undefined) {
      if (typeof tile.takenByNormalPickupCc2 !== 'boolean') errors.push(`${id}.takenByNormalPickupCc2: expected a boolean`);
      if (tile.collectible !== 'bonus') errors.push(`${id}.takenByNormalPickupCc2: only a bonus item (collectible "bonus") has this field`);
    }
    if (tile.countsAsChip !== undefined && tile.collectible !== 'chip') errors.push(`${id}.countsAsChip: only a chip item can count as a chip`);
    if (tile.blastProof !== undefined && tile.layer !== 'terrain') errors.push(`${id}.blastProof: only terrain can resist a blast`);
    if (tile.turnsWallsTo !== undefined) {
      if (tile.collectible !== 'boot') errors.push(`${id}.turnsWallsTo: only boots (collectible "boot") may turn walls`);
      for (const [from, to] of Object.entries(tile.turnsWallsTo)) {
        const source = tiles[from];
        const target = tiles[to];
        if (source === undefined || source.layer !== 'terrain') errors.push(`${id}.turnsWallsTo.${from}: ${from} is not a terrain`);
        else if (source.passableByPlayer !== false) errors.push(`${id}.turnsWallsTo.${from}: ${from} is not an impassable wall`);
        // The result must stay shut for the player, so a foil can never open a way (the validator reads it as no-op).
        if (target === undefined || target.layer !== 'terrain') errors.push(`${id}.turnsWallsTo.${from}: ${String(to)} is not a terrain`);
        else if (target.passableByPlayer !== false) errors.push(`${id}.turnsWallsTo.${from}: ${to} must be impassable`);
      }
    }
    if (tile.togglesTimer !== undefined && tile.layer !== 'item') errors.push(`${id}.togglesTimer: only an item can toggle the timer`);
    // On the floating colour block tile the bar holds on native levels only (epoxyBlocks).
    if (tile.blocksBlocks !== undefined) {
      if (typeof tile.blocksBlocks !== 'boolean') errors.push(`${id}.blocksBlocks: expected a boolean`);
      if (tile.layer !== 'item' && tile.floatingBlockColor === undefined) {
        errors.push(`${id}.blocksBlocks: only an item or a floating colour block tile can bar blocks`);
      }
    }
    if (tile.blocksDirtBlock !== undefined) {
      if (typeof tile.blocksDirtBlock !== 'boolean') errors.push(`${id}.blocksDirtBlock: expected a boolean`);
      if (tile.layer !== 'item') errors.push(`${id}.blocksDirtBlock: only an item can bar the dirt block`);
    }
    if (tile.characterOnly !== undefined) {
      if (!isPlayerCharacter(tile.characterOnly)) errors.push(`${id}.characterOnly: unknown character ${String(tile.characterOnly)}`);
      if (tile.layer !== 'terrain') errors.push(`${id}.characterOnly: only terrain can bar a character`);
    }
    if (tile.bootsForCharacter !== undefined) {
      if (tile.layer !== 'terrain') errors.push(`${id}.bootsForCharacter: only terrain can ask for boots`);
      for (const [character, boot] of Object.entries(tile.bootsForCharacter)) {
        if (!isPlayerCharacter(character)) errors.push(`${id}.bootsForCharacter: unknown character ${character}`);
        if (tiles[boot]?.collectible !== 'boot') errors.push(`${id}.bootsForCharacter.${character}: ${boot} is not a boot item`);
      }
    }
  }
  return errors;
}

/** Number of open sides a rail piece has. */
const RAIL_OPEN_SIDE_COUNT = 2;

/** Number of open sides the two forms of a rail switch share: they differ by one side each. */
const RAIL_SWITCH_SHARED_SIDES = 1;

/**
 * Problems of the rail fields of tiles.json: a rail piece lists exactly two distinct sides, is a terrain a walker
 * can enter and keeps no other edge rule of its own. A rail switch names the other form of its pair with togglesTo
 * (the green button flips it): the pair must point at each other and share exactly one open side. Only a rail
 * switch may toggle into a rail. Each entry names the tile.
 */
export function findRailConfigErrors(tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    const { id } = tile;
    const sides: unknown = tile.railSides;
    if (tile.railJunction !== undefined) {
      if (tile.railJunction !== true) errors.push(`${id}.railJunction: expected true or absent`);
      else if (tile.layer !== 'terrain') errors.push(`${id}.railJunction: a track cell is a terrain`);
      else if (tile.passableByPlayer !== true || tile.passableByMonster !== true || tile.passableByBlock !== true) {
        errors.push(`${id}.railJunction: a track cell must be passable by the player, monsters and blocks`);
      }
      if (tile.railSides !== undefined || tile.blockedEdges !== undefined || tile.blockedEntryDirections !== undefined || tile.togglesTo !== undefined) {
        errors.push(`${id}.railJunction: a track cell keeps its tracks in the level, not in railSides, edges or togglesTo`);
      }
    }
    if (sides === undefined) {
      const target = tile.togglesTo === undefined ? undefined : tiles[tile.togglesTo];
      if (target?.railSides !== undefined) errors.push(`${id}.togglesTo: only a rail switch may toggle into a rail`);
      continue;
    }
    const wellFormed =
      Array.isArray(sides) &&
      sides.length === RAIL_OPEN_SIDE_COUNT &&
      sides.every(isDirection) &&
      new Set(sides).size === RAIL_OPEN_SIDE_COUNT;
    if (!wellFormed) {
      errors.push(`${id}.railSides: expected ${RAIL_OPEN_SIDE_COUNT} distinct sides among N, E, S, W`);
      continue;
    }
    if (tile.layer !== 'terrain') errors.push(`${id}.railSides: a rail is a terrain`);
    if (tile.passableByPlayer !== true || tile.passableByMonster !== true || tile.passableByBlock !== true) {
      errors.push(`${id}.railSides: a rail must be passable by the player, monsters and blocks`);
    }
    if (tile.blockedEdges !== undefined || tile.blockedEntryDirections !== undefined || tile.swivelTurns !== undefined) {
      errors.push(`${id}.railSides: a rail closes its sides through railSides alone`);
    }
    if (tile.togglesTo === undefined) continue;
    const other = tiles[tile.togglesTo];
    if (other?.railSides === undefined) {
      errors.push(`${id}.togglesTo: ${tile.togglesTo} is not a rail`);
      continue;
    }
    if (other.togglesTo !== id) errors.push(`${id}.togglesTo: ${other.id} does not toggle back to ${id}`);
    const shared = (sides as Direction[]).filter((side) => other.railSides?.includes(side)).length;
    if (shared !== RAIL_SWITCH_SHARED_SIDES) {
      errors.push(`${id}.togglesTo: ${other.id} must share exactly ${RAIL_SWITCH_SHARED_SIDES} open side with ${id}`);
    }
  }
  return errors;
}

/**
 * Problems of the laser fields of tiles.json: an emitter needs a direction, a
 * receiver and a gate need a group, a gate needs the other form of its pair
 * (same group, opposite state), and the group of a gate has to be a group some
 * receiver drives. Empty when all is well; each entry names the offending tile.
 */
export function findLaserConfigErrors(tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  const receiverGroups = new Set<string>();
  for (const tile of Object.values(tiles)) {
    if (typeof tile.laserReceiverGroup === 'string' && tile.laserReceiverGroup.length > 0) {
      receiverGroups.add(tile.laserReceiverGroup);
    }
  }
  for (const tile of Object.values(tiles)) {
    const { id } = tile;
    if (tile.laserTransparent !== undefined && typeof tile.laserTransparent !== 'boolean') {
      errors.push(`${id}.laserTransparent: expected a boolean`);
    }
    if (tile.laserEmitter !== undefined && !isDirection(tile.laserEmitter)) {
      errors.push(`${id}.laserEmitter: expected a direction`);
    }
    if (tile.laserReceiverGroup !== undefined && !(typeof tile.laserReceiverGroup === 'string' && tile.laserReceiverGroup.length > 0)) {
      errors.push(`${id}.laserReceiverGroup: expected a non-empty group id`);
    }
    const isGate = tile.laserGateGroup !== undefined || tile.laserGateOpen !== undefined || tile.laserGateTogglesTo !== undefined;
    if (!isGate) continue;
    if (typeof tile.laserGateGroup !== 'string' || tile.laserGateGroup.length === 0) {
      errors.push(`${id}.laserGateGroup: expected a non-empty group id`);
      continue;
    }
    if (typeof tile.laserGateOpen !== 'boolean') {
      errors.push(`${id}.laserGateOpen: expected a boolean`);
      continue;
    }
    const pair = typeof tile.laserGateTogglesTo === 'string' ? tiles[tile.laserGateTogglesTo] : undefined;
    if (!pair) {
      errors.push(`${id}.laserGateTogglesTo: expected the id of an existing tile`);
    } else if (pair.laserGateGroup !== tile.laserGateGroup || pair.laserGateOpen !== !tile.laserGateOpen) {
      errors.push(`${id}.laserGateTogglesTo: expected the ${tile.laserGateOpen ? 'closed' : 'open'} form of group ${tile.laserGateGroup}`);
    } else if (pair.laserGateTogglesTo !== id) {
      errors.push(`${id}.laserGateTogglesTo: ${pair.id} does not point back`);
    }
    if (!receiverGroups.has(tile.laserGateGroup)) {
      errors.push(`${id}.laserGateGroup: no receiver drives the group ${tile.laserGateGroup}`);
    }
  }
  return errors;
}

/**
 * Problems of the colour channel fields: a plate colour is a channel colour, a hold door needs a colour,
 * an open or closed flag and the other form of its pair (same colour, opposite state, pointing back), a
 * colour toggle wall needs the other form of its pair in the same channel (never green: green walls are
 * the plain toggle walls), a colour toggle button names its channel, and a colour block names a colour.
 * Empty when all is well; each entry names the offending tile or entity.
 */
export function findColorChannelConfigErrors(
  tiles: Record<string, TileDefinition>,
  entities: Record<string, EntityDefinition> = {}
): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    const { id } = tile;
    if (tile.plateColor !== undefined && !CHANNEL_COLORS.includes(tile.plateColor)) {
      errors.push(`${id}.plateColor: expected a channel colour`);
    }
    if (tile.floatingBlockColor !== undefined && !CHANNEL_COLORS.includes(tile.floatingBlockColor)) {
      errors.push(`${id}.floatingBlockColor: expected a channel colour`);
    }
    if (tile.holdDoorClosesOnOccupant !== undefined && typeof tile.holdDoorClosesOnOccupant !== 'boolean') {
      errors.push(`${id}.holdDoorClosesOnOccupant: expected a boolean`);
    }
    const isHoldDoor =
      tile.holdDoorColor !== undefined || tile.holdDoorOpen !== undefined || tile.holdDoorTogglesTo !== undefined;
    if (isHoldDoor) {
      if (typeof tile.holdDoorColor !== 'string' || !CHANNEL_COLORS.includes(tile.holdDoorColor)) {
        errors.push(`${id}.holdDoorColor: expected a channel colour`);
      } else if (typeof tile.holdDoorOpen !== 'boolean') {
        errors.push(`${id}.holdDoorOpen: expected a boolean`);
      } else {
        const pair = typeof tile.holdDoorTogglesTo === 'string' ? tiles[tile.holdDoorTogglesTo] : undefined;
        if (!pair) {
          errors.push(`${id}.holdDoorTogglesTo: expected the id of an existing tile`);
        } else if (pair.holdDoorColor !== tile.holdDoorColor || pair.holdDoorOpen !== !tile.holdDoorOpen) {
          errors.push(
            `${id}.holdDoorTogglesTo: expected the ${tile.holdDoorOpen ? 'closed' : 'open'} form of colour ${tile.holdDoorColor}`
          );
        } else if (pair.holdDoorTogglesTo !== id) {
          errors.push(`${id}.holdDoorTogglesTo: ${pair.id} does not point back`);
        }
      }
    }
    if (tile.toggleChannel !== undefined || tile.channelTogglesTo !== undefined) {
      if (typeof tile.toggleChannel !== 'string' || !CHANNEL_COLORS.includes(tile.toggleChannel) || tile.toggleChannel === 'green') {
        errors.push(`${id}.toggleChannel: expected red, blue or yellow`);
      } else {
        const pair = typeof tile.channelTogglesTo === 'string' ? tiles[tile.channelTogglesTo] : undefined;
        if (!pair) {
          errors.push(`${id}.channelTogglesTo: expected the id of an existing tile`);
        } else if (pair.toggleChannel !== tile.toggleChannel) {
          errors.push(`${id}.channelTogglesTo: expected a tile of channel ${tile.toggleChannel}`);
        } else if (pair.channelTogglesTo !== id) {
          errors.push(`${id}.channelTogglesTo: ${pair.id} does not point back`);
        }
        if (tile.togglesTo !== undefined) {
          errors.push(`${id}.togglesTo: a colour wall uses channelTogglesTo, togglesTo is the green channel`);
        }
      }
    }
    const channelOfButton = Object.entries(CHANNEL_BUTTON_ACTIONS).find(([, action]) => action === tile.buttonAction);
    if (channelOfButton) {
      const hasWalls = Object.values(tiles).some((t) => t.toggleChannel === channelOfButton[0]);
      if (!hasWalls) errors.push(`${id}.buttonAction: no wall of channel ${channelOfButton[0]}`);
    }
  }
  for (const entity of Object.values(entities)) {
    if (entity.plateColor !== undefined && !CHANNEL_COLORS.includes(entity.plateColor)) {
      errors.push(`${entity.id}.plateColor: expected a channel colour`);
    }
    if (entity.pressesPlates !== undefined && typeof entity.pressesPlates !== 'boolean') {
      errors.push(`${entity.id}.pressesPlates: expected a boolean`);
    }
    if (entity.flying !== undefined && typeof entity.flying !== 'boolean') {
      errors.push(`${entity.id}.flying: expected a boolean`);
    }
  }
  return errors;
}

/** Bounds of a turret beam, in cells. */
const MIN_TURRET_BEAM_LENGTH = 1;
const MAX_TURRET_BEAM_LENGTH = 8;
/** Quarter turns a turret may make each period: fixed, clockwise or counter-clockwise. */
const TURRET_TURNS: readonly number[] = [-1, 0, 1];
/** Opacity modes of a turret beam. */
const TURRET_OPACITIES: readonly string[] = ['block', 'laser'];

/**
 * Problems of the turretBeam field of an entity: a block (never a monster) with a beam length of 1 to 8
 * cells, a turn of -1, 0 or 1, a turn period of at least one tick, boolean flags and a known opacity,
 * and no mirror axis (a turret is not a mirror). Each entry names the entity.
 */
export function findTurretConfigErrors(entities: Record<string, EntityDefinition>): string[] {
  const errors: string[] = [];
  for (const entity of Object.values(entities)) {
    const beam = entity.turretBeam;
    if (beam === undefined) continue;
    const { id } = entity;
    if (entity.kind !== 'block') errors.push(`${id}.turretBeam: only a block may be a turret`);
    if (entity.mirrorAxis !== undefined) errors.push(`${id}.turretBeam: a turret cannot also be a mirror`);
    const lengthValid =
      Number.isInteger(beam.length) && beam.length >= MIN_TURRET_BEAM_LENGTH && beam.length <= MAX_TURRET_BEAM_LENGTH;
    if (!lengthValid) {
      errors.push(`${id}.turretBeam.length: expected an integer from ${MIN_TURRET_BEAM_LENGTH} to ${MAX_TURRET_BEAM_LENGTH}`);
    }
    if (!TURRET_TURNS.includes(beam.turn)) errors.push(`${id}.turretBeam.turn: expected -1, 0 or 1`);
    if (!Number.isInteger(beam.turnPeriodTicks) || beam.turnPeriodTicks < 1) {
      errors.push(`${id}.turretBeam.turnPeriodTicks: expected an integer of at least 1`);
    }
    for (const flag of ['allSides', 'faceOnPush', 'firesAfterFirstStep'] as const) {
      if (beam[flag] !== undefined && typeof beam[flag] !== 'boolean') errors.push(`${id}.turretBeam.${flag}: expected a boolean`);
    }
    if (beam.opacity !== undefined && !TURRET_OPACITIES.includes(beam.opacity)) {
      errors.push(`${id}.turretBeam.opacity: expected "block" or "laser"`);
    }
  }
  return errors;
}

/** Quarter turns a turn plate may apply: clockwise or counter-clockwise. */
const FACING_TURN_VALUES: readonly unknown[] = [1, -1];

/** Problems of the facingTurn field of tiles.json: a terrain tile turns by exactly 1 or -1 quarter turns. */
export function findFacingTurnConfigErrors(tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    if (tile.facingTurn === undefined) continue;
    if (!FACING_TURN_VALUES.includes(tile.facingTurn)) errors.push(`${tile.id}.facingTurn: expected 1 or -1`);
    if (tile.layer !== 'terrain') errors.push(`${tile.id}.facingTurn: only a terrain tile may turn blocks`);
  }
  return errors;
}

/** The source kinds a signal source tile may declare. */
const SIGNAL_SOURCE_VALUES: readonly unknown[] = ['held', 'pulse', 'inverted', 'toggle', 'charged'];

/** The gate logics a signal gate tile may declare. */
const SIGNAL_GATE_VALUES: readonly unknown[] = ['and', 'or', 'not', 'xor', 'latch', 'nand', 'dlatch', 'counter'];

/**
 * True when the tile is the Chip's Challenge 2 passable form of a signal gate: its id is the id of an existing
 * impassable gate plus the CC2 suffix, with the same logic and the same counter start. Only these may be passable.
 */
function isPassableGateVariant(tile: TileDefinition, tiles: Record<string, TileDefinition>): boolean {
  if (!tile.id.endsWith(SIGNAL_GATE_CC2_ID_SUFFIX)) return false;
  const base = tiles[tile.id.slice(0, -SIGNAL_GATE_CC2_ID_SUFFIX.length)];
  return (
    base !== undefined &&
    base.signalGate === tile.signalGate &&
    base.signalCounterStart === tile.signalCounterStart &&
    !base.passableByPlayer &&
    !base.passableByMonster &&
    !base.passableByBlock
  );
}

/**
 * Problems of the signal fields of tiles.json: a source is 'held', 'pulse', 'inverted' or 'toggle' (a toggle source names its
 * other form); a gate is one of the five logics; the
 * latch start flag is true and sits on a latch; all of them belong to a terrain tile, a tile has one signal
 * role only (never mixed with a plate colour, a hold door or a laser receiver), and a gate is impassable.
 */
export function findSignalConfigErrors(tiles: Record<string, TileDefinition>): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    const { id } = tile;
    const hasSource = tile.signalSource !== undefined;
    const hasGate = tile.signalGate !== undefined;
    if (tile.signalLatchStartsOn !== undefined && tile.signalLatchStartsOn !== true) {
      errors.push(`${id}.signalLatchStartsOn: expected true`);
    }
    if (tile.signalLatchStartsOn !== undefined && tile.signalGate !== 'latch') {
      errors.push(`${id}.signalLatchStartsOn: only a latch gate may start on`);
    }
    if (tile.signalCounterStart !== undefined && tile.signalGate !== 'counter') {
      errors.push(`${id}.signalCounterStart: only a counter gate has a starting digit`);
    }
    if (
      tile.signalGate === 'counter' &&
      (!Number.isInteger(tile.signalCounterStart) || (tile.signalCounterStart as number) < 0 || (tile.signalCounterStart as number) > SIGNAL_COUNTER_MAX)
    ) {
      errors.push(`${id}.signalCounterStart: expected an integer from 0 to ${SIGNAL_COUNTER_MAX}`);
    }
    if (!hasSource && !hasGate) continue;
    if (hasSource && !SIGNAL_SOURCE_VALUES.includes(tile.signalSource)) {
      errors.push(`${id}.signalSource: expected "held", "pulse", "inverted", "toggle" or "charged"`);
    }
    if (tile.signalSource === 'toggle') {
      // A toggle switch has two forms, on and off, each naming the other back.
      const twin = typeof tile.signalToggleTwin === 'string' ? tiles[tile.signalToggleTwin] : undefined;
      if (
        typeof tile.signalToggleOn !== 'boolean' ||
        twin === undefined ||
        twin.signalSource !== 'toggle' ||
        twin.signalToggleTwin !== id ||
        twin.signalToggleOn === tile.signalToggleOn ||
        twin.layer !== 'terrain'
      ) {
        errors.push(`${id}.signalToggleTwin: a toggle source names a boolean signalToggleOn and the terrain of its other form, which names it back with the opposite value`);
      }
    } else if (tile.signalToggleOn !== undefined || tile.signalToggleTwin !== undefined) {
      errors.push(`${id}.signalToggleTwin: only a toggle source has a powered form and a twin`);
    }
    if (hasGate && !SIGNAL_GATE_VALUES.includes(tile.signalGate)) {
      errors.push(`${id}.signalGate: expected "and", "or", "not", "xor", "latch", "nand", "dlatch" or "counter"`);
    }
    if (tile.layer !== 'terrain') errors.push(`${id}: a signal source or gate must be a terrain tile`);
    if (hasSource && hasGate) errors.push(`${id}: a tile cannot be both a signal source and a signal gate`);
    if (tile.plateColor !== undefined || tile.holdDoorColor !== undefined || tile.laserReceiverGroup !== undefined) {
      errors.push(`${id}: a signal tile cannot also be a plate, a hold door or a laser receiver`);
    }
    if (hasGate && (tile.passableByPlayer || tile.passableByMonster || tile.passableByBlock) && !isPassableGateVariant(tile, tiles)) {
      errors.push(`${id}: a signal gate must be impassable`);
    }
  }
  return errors;
}

/** Relative sides an arrow block may show an arrow on. */
const PUSH_ARROW_TURNS: readonly string[] = ['FORWARD', 'RIGHT', 'BACK', 'LEFT'];

/**
 * Problems of the pushArrows field of an entity: a block (never a monster) with a non-empty list of
 * unique relative sides (FORWARD, RIGHT, BACK or LEFT); only the locked arrow block lists none. Each entry names the entity.
 */
export function findPushArrowConfigErrors(entities: Record<string, EntityDefinition>): string[] {
  const errors: string[] = [];
  for (const entity of Object.values(entities)) {
    const arrows = entity.pushArrows;
    if (arrows === undefined) continue;
    const { id } = entity;
    if (entity.kind !== 'block') errors.push(`${id}.pushArrows: only a block may show push arrows`);
    if (!Array.isArray(arrows) || (arrows.length === 0 && id !== LOCKED_ARROW_BLOCK_ID)) {
      errors.push(`${id}.pushArrows: expected a non-empty array`);
      continue;
    }
    for (const turn of arrows) {
      if (!PUSH_ARROW_TURNS.includes(turn)) errors.push(`${id}.pushArrows: "${String(turn)}" is not FORWARD, RIGHT, BACK or LEFT`);
    }
    if (new Set(arrows).size !== arrows.length) errors.push(`${id}.pushArrows: sides must be unique`);
  }
  return errors;
}

/**
 * Problems of the chainPushes field of an entity: a block (never a monster) with a non-empty list of unique
 * ids of existing blocks. Each entry names the entity.
 */
export function findChainPushConfigErrors(entities: Record<string, EntityDefinition>): string[] {
  const errors: string[] = [];
  for (const entity of Object.values(entities)) {
    const targets = entity.chainPushes;
    if (targets === undefined) continue;
    const { id } = entity;
    if (entity.kind !== 'block') errors.push(`${id}.chainPushes: only a block may push a chain of blocks`);
    if (!Array.isArray(targets) || targets.length === 0) {
      errors.push(`${id}.chainPushes: expected a non-empty array`);
      continue;
    }
    for (const target of targets) {
      if (typeof target !== 'string' || entities[target]?.kind !== 'block') {
        errors.push(`${id}.chainPushes: "${String(target)}" is not a known block`);
      }
    }
    if (new Set(targets).size !== targets.length) errors.push(`${id}.chainPushes: ids must be unique`);
  }
  return errors;
}

/** Corners a one-sided mirror may face; the axis must be the one that cuts the corner off. */
const MIRROR_CORNERS: readonly string[] = Object.keys(MIRROR_FRONT_AXIS);
/** What a flying shot may do to an entity it meets. */
const SHOT_EFFECTS: readonly string[] = ['stop', 'destroy', 'reflect', 'melt'];

/**
 * Problems of the shot fields. A tile: a launcher has a direction, a whole number of ticks per cell (at
 * least 1, the same on every launcher, since the level steps its shots together) and is neither passable
 * nor laser transparent. An entity: mirrorFrontCorner is on a mirror block, names a corner and agrees with
 * the mirror axis; shotEffect is a known effect, a melt needs a meltsInFireTo terrain and a reflect needs
 * a mirror axis. Each entry names the tile or entity.
 */
export function findShotConfigErrors(
  tiles: Record<string, TileDefinition>,
  entities: Record<string, EntityDefinition>
): string[] {
  const errors: string[] = [];
  const stepTicksSeen = new Set<number>();
  for (const tile of Object.values(tiles)) {
    const launcher = tile.shotLauncher;
    if (launcher === undefined) continue;
    const { id } = tile;
    if (!isRecord(launcher) || !isDirection(launcher.dir)) {
      errors.push(`${id}.shotLauncher.dir: expected a direction`);
      continue;
    }
    if (!Number.isInteger(launcher.stepTicks) || launcher.stepTicks < 1) {
      errors.push(`${id}.shotLauncher.stepTicks: expected an integer of at least 1`);
    } else {
      stepTicksSeen.add(launcher.stepTicks);
    }
    if (tile.passableByPlayer || tile.passableByMonster || tile.passableByBlock) {
      errors.push(`${id}.shotLauncher: a launcher cannot be passable`);
    }
    if (tile.laserTransparent === true) errors.push(`${id}.shotLauncher: a launcher cannot be laser transparent`);
  }
  if (stepTicksSeen.size > 1) errors.push('shotLauncher.stepTicks: every launcher must declare the same count');
  for (const entity of Object.values(entities)) {
    const { id } = entity;
    if (entity.mirrorFrontCorner !== undefined) {
      if (entity.kind !== 'block') errors.push(`${id}.mirrorFrontCorner: only a block may be a mirror`);
      if (!MIRROR_CORNERS.includes(entity.mirrorFrontCorner)) {
        errors.push(`${id}.mirrorFrontCorner: expected NE, NW, SE or SW`);
      } else if (entity.mirrorAxis !== MIRROR_FRONT_AXIS[entity.mirrorFrontCorner]) {
        errors.push(
          `${id}.mirrorFrontCorner: the corner ${entity.mirrorFrontCorner} needs the ${MIRROR_FRONT_AXIS[entity.mirrorFrontCorner]} axis`
        );
      }
    }
    if (entity.shotEffect !== undefined) {
      if (!SHOT_EFFECTS.includes(entity.shotEffect)) {
        errors.push(`${id}.shotEffect: expected stop, destroy, reflect or melt`);
      } else if (entity.shotEffect === 'reflect' && entity.mirrorAxis === undefined) {
        errors.push(`${id}.shotEffect: only a mirror reflects a shot`);
      } else if (entity.shotEffect === 'melt' && typeof entity.meltsInFireTo !== 'string') {
        errors.push(`${id}.shotEffect: a melt needs meltsInFireTo`);
      }
    }
  }
  return errors;
}

/** Movement patterns the monster engine knows; an entity that names another one would walk by its turn order. */
const KNOWN_MOVEMENT_PATTERNS: readonly string[] = [
  'left_wall',
  'right_wall',
  'bounce',
  'forward_else_random',
  CHASE_PLAYER_PATTERN,
  FLEE_PLAYER_PATTERN,
  STATIONARY_PATTERN,
  PHASE_LINE_PATTERN,
  EMULATE_CYCLE_PATTERN,
  RANDOM_DRAW_PATTERN,
  FORWARD_ELSE_DRAW_PATTERN,
  ROLLING_BALL_PATTERN,
  'left_skew',
  'right_skew',
  'tank_march',
  'pure_random'
];
/** Who may work a button, as a tile declares it. */
const BUTTON_WORKERS: readonly string[] = ['player'];

/** Problems of the stone items that become an actor when set down (CC2): the id must name a monster, and only a stone item has the field. Each entry names the tile. */
export function findDroppedActorConfigErrors(tiles: Record<string, TileDefinition>, entities: Record<string, EntityDefinition>): string[] {
  const errors: string[] = [];
  for (const tile of Object.values(tiles)) {
    if (tile.dropsAsActorCc2 === undefined) continue;
    const actor = typeof tile.dropsAsActorCc2 === 'string' ? entities[tile.dropsAsActorCc2] : undefined;
    if (actor === undefined || actor.kind !== 'monster') errors.push(`${tile.id}.dropsAsActorCc2: expected the id of a monster`);
    if (tile.collectible !== 'stone') errors.push(`${tile.id}.dropsAsActorCc2: only a stone item (collectible "stone") has this field`);
  }
  return errors;
}

/**
 * Problems of the steering fields. A tile: buttonWorkedBy is a known worker and sits on a button. An
 * entity: movementPattern is one the engine knows; steeredBy is only on a monster and names a button
 * action some tile carries; pushesBlocks is a boolean on a monster; passesTiles is a list of ids of
 * existing tiles on a monster. Each entry names the tile or the entity.
 */
export function findSteeringConfigErrors(
  tiles: Record<string, TileDefinition>,
  entities: Record<string, EntityDefinition>
): string[] {
  const errors: string[] = [];
  const usedActions = new Set(Object.values(tiles).map((tile) => tile.buttonAction));
  for (const tile of Object.values(tiles)) {
    if (tile.buttonWorkedBy === undefined) continue;
    if (!BUTTON_WORKERS.includes(tile.buttonWorkedBy)) errors.push(`${tile.id}.buttonWorkedBy: expected "player"`);
    if (tile.buttonAction === undefined) errors.push(`${tile.id}.buttonWorkedBy: only a button has a worker`);
  }
  for (const entity of Object.values(entities)) {
    const { id } = entity;
    if (entity.movementPattern !== undefined && !KNOWN_MOVEMENT_PATTERNS.includes(entity.movementPattern)) {
      errors.push(`${id}.movementPattern: unknown pattern "${entity.movementPattern}"`);
    }
    if (entity.steeredBy !== undefined) {
      if (entity.kind !== 'monster') errors.push(`${id}.steeredBy: only a monster may be steered`);
      if (entity.steeredBy !== STEER_MONSTERS_ACTION) {
        errors.push(`${id}.steeredBy: expected "${STEER_MONSTERS_ACTION}"`);
      } else if (!usedActions.has(entity.steeredBy)) {
        errors.push(`${id}.steeredBy: no tile carries the button action "${entity.steeredBy}"`);
      }
    }
    for (const flag of ['runtimeOnly', 'ccCadence', 'cc2Cadence', 'killsShieldedPlayer'] as const) {
      if (entity[flag] === undefined) continue;
      if (entity[flag] !== true) errors.push(`${id}.${flag}: expected true`);
      if (entity.kind !== 'monster') errors.push(`${id}.${flag}: only a monster has this field`);
    }
    if (entity.ccStepTicks !== undefined) {
      if (!Number.isInteger(entity.ccStepTicks) || entity.ccStepTicks < 1) errors.push(`${id}.ccStepTicks: expected a whole number of at least 1`);
      if (entity.ccCadence !== true && entity.cc2Cadence !== true) errors.push(`${id}.ccStepTicks: only a monster on the classic cadence has this field`);
    }
    if (entity.cc2DecisionCycleTicks !== undefined) {
      if (!Number.isInteger(entity.cc2DecisionCycleTicks) || entity.cc2DecisionCycleTicks < CC_TEETH_ACTIVE_TICKS) {
        errors.push(`${id}.cc2DecisionCycleTicks: expected a whole number of at least ${CC_TEETH_ACTIVE_TICKS}`);
      }
      if (entity.kind !== 'monster') errors.push(`${id}.cc2DecisionCycleTicks: only a monster has this field`);
      if (entity.cc2Cadence !== true) errors.push(`${id}.cc2DecisionCycleTicks: requires cc2Cadence`);
    }
    if (entity.runtimeOnly === true && entity.epoxyOnly !== true) errors.push(`${id}.runtimeOnly: a runtime-only entity is epoxyOnly`);
    if (entity.pushesBlocks !== undefined) {
      if (typeof entity.pushesBlocks !== 'boolean') errors.push(`${id}.pushesBlocks: expected a boolean`);
      if (entity.kind !== 'monster') errors.push(`${id}.pushesBlocks: only a monster pushes blocks`);
    }
    if (entity.passesTiles !== undefined) {
      if (entity.kind !== 'monster') errors.push(`${id}.passesTiles: only a monster passes tiles`);
      if (!Array.isArray(entity.passesTiles)) {
        errors.push(`${id}.passesTiles: expected a list of tile ids`);
      } else {
        for (const tileId of entity.passesTiles) {
          if (typeof tileId !== 'string' || tiles[tileId] === undefined) {
            errors.push(`${id}.passesTiles: "${String(tileId)}" is not the id of an existing tile`);
          }
        }
      }
    }
    if (entity.passesTilesNotCc2 !== undefined) {
      if (!Array.isArray(entity.passesTilesNotCc2)) {
        errors.push(`${id}.passesTilesNotCc2: expected a list of tile ids`);
      } else {
        for (const tileId of entity.passesTilesNotCc2) {
          if (typeof tileId !== 'string' || !Array.isArray(entity.passesTiles) || !entity.passesTiles.includes(tileId)) {
            errors.push(`${id}.passesTilesNotCc2: "${String(tileId)}" is not in passesTiles`);
          }
        }
      }
    }
  }
  return errors;
}

/** Hazards a tile may carry, as a monster definition may name them in `blockedByHazards`. */
const MONSTER_HAZARDS: readonly string[] = ['water', 'fire', 'bomb', 'slime'];

/** Boolean fields that only a monster may carry (the ghost and rover fields). */
const MONSTER_FLAG_FIELDS = [
  'passesSolidTiles',
  'ignoresCellEdges',
  'ignoresFloorEffects',
  'passesItems',
  'picksUpItems',
  'blockedByCanopy',
  'blockedBetweenCanopies',
  'ignoresSlidingFloors',
  'meltsIceBlocks',
  'meltsIceOnBumpCc2',
  'erasesHazardWithToolCc2',
  'passesCc2Hints',
  'immuneToSlime',
  'entersTurtles',
  'leavesTurtlesAfloat'
] as const;

/**
 * Problems of the monster behaviour fields: fleesCharacters lists known characters on a monster that chases or
 * flees the player; the flag fields are booleans on a monster; blockedByTiles names existing tiles and
 * blockedByHazards known hazards, both only on a monster that passes solid tiles; emulates lists other existing
 * monsters (none that emulates itself) and goes with the emulate_cycle pattern and a positive whole
 * emulationSwitchAttempts; mirrorsCharacter names a known character on a stationary monster and mirrorKey an existing key. Each entry names the entity.
 */
export function findMonsterBehaviourConfigErrors(
  tiles: Record<string, TileDefinition>,
  entities: Record<string, EntityDefinition>
): string[] {
  const errors: string[] = [];
  for (const entity of Object.values(entities)) {
    const { id } = entity;
    for (const field of MONSTER_FLAG_FIELDS) {
      if (entity[field] === undefined) continue;
      if (typeof entity[field] !== 'boolean') errors.push(`${id}.${field}: expected a boolean`);
      if (entity.kind !== 'monster') errors.push(`${id}.${field}: only a monster has this field`);
    }
    if (entity.waterBecomesFloorCc2 !== undefined) {
      if (typeof entity.waterBecomesFloorCc2 !== 'boolean') errors.push(`${id}.waterBecomesFloorCc2: expected a boolean`);
      if (entity.kind !== 'block') errors.push(`${id}.waterBecomesFloorCc2: only a block has this field`);
    }
    if (entity.trailTile !== undefined) {
      if (entity.kind !== 'monster') errors.push(`${id}.trailTile: only a monster leaves a trail`);
      if (typeof entity.trailTile !== 'string' || tiles[entity.trailTile] === undefined) {
        errors.push(`${id}.trailTile: "${String(entity.trailTile)}" is not the id of an existing tile`);
      }
    }
    if (entity.entersBarredTiles !== undefined) {
      if (entity.kind !== 'monster') errors.push(`${id}.entersBarredTiles: only a monster enters barred tiles`);
      if (!Array.isArray(entity.entersBarredTiles)) {
        errors.push(`${id}.entersBarredTiles: expected a list of tile ids`);
      } else {
        for (const tileId of entity.entersBarredTiles) {
          if (typeof tileId !== 'string' || tiles[tileId] === undefined) {
            errors.push(`${id}.entersBarredTiles: "${String(tileId)}" is not the id of an existing tile`);
          }
        }
      }
    }
    if (entity.entersBarredTilesCc2 !== undefined) {
      if (entity.kind !== 'monster') errors.push(`${id}.entersBarredTilesCc2: only a monster enters barred tiles`);
      if (!Array.isArray(entity.entersBarredTilesCc2)) {
        errors.push(`${id}.entersBarredTilesCc2: expected a list of tile ids`);
      } else {
        const seenCc2Tiles = new Set<string>();
        for (const tileId of entity.entersBarredTilesCc2) {
          if (typeof tileId !== 'string' || tiles[tileId] === undefined) {
            errors.push(`${id}.entersBarredTilesCc2: "${String(tileId)}" is not the id of an existing tile`);
          } else if (seenCc2Tiles.has(tileId)) {
            errors.push(`${id}.entersBarredTilesCc2: "${tileId}" is listed twice`);
          } else if (Array.isArray(entity.entersBarredTiles) && entity.entersBarredTiles.includes(tileId)) {
            errors.push(`${id}.entersBarredTilesCc2: "${tileId}" is already in entersBarredTiles`);
          }
          if (typeof tileId === 'string') seenCc2Tiles.add(tileId);
        }
      }
    }
    if (entity.refusesItems !== undefined) {
      if (typeof entity.refusesItems !== 'boolean') errors.push(`${id}.refusesItems: expected a boolean`);
      if (entity.kind !== 'block') errors.push(`${id}.refusesItems: only a block refuses items`);
    }
    if (entity.refusesHazards !== undefined && (entity.kind === 'monster' || entity.kind === 'block')) {
      if (!Array.isArray(entity.refusesHazards)) {
        errors.push(`${id}.refusesHazards: expected a list of hazards`);
      } else {
        for (const hazard of entity.refusesHazards) {
          if (!MONSTER_HAZARDS.includes(hazard)) errors.push(`${id}.refusesHazards: unknown hazard ${String(hazard)}`);
        }
      }
    }
    if (entity.fleesCharacters !== undefined) {
      if (entity.kind !== 'monster') errors.push(`${id}.fleesCharacters: only a monster flees a character`);
      if (entity.movementPattern !== CHASE_PLAYER_PATTERN && entity.movementPattern !== FLEE_PLAYER_PATTERN) {
        errors.push(`${id}.fleesCharacters: needs the pattern "${CHASE_PLAYER_PATTERN}" or "${FLEE_PLAYER_PATTERN}"`);
      }
      if (!Array.isArray(entity.fleesCharacters)) {
        errors.push(`${id}.fleesCharacters: expected a list of characters`);
      } else {
        for (const character of entity.fleesCharacters) {
          if (!isPlayerCharacter(character)) errors.push(`${id}.fleesCharacters: unknown character ${String(character)}`);
        }
      }
    }
    if (entity.blockedByTiles !== undefined) {
      if (entity.passesSolidTiles !== true) errors.push(`${id}.blockedByTiles: only a monster that passes solid tiles has this field`);
      if (!Array.isArray(entity.blockedByTiles)) {
        errors.push(`${id}.blockedByTiles: expected a list of tile ids`);
      } else {
        for (const tileId of entity.blockedByTiles) {
          if (typeof tileId !== 'string' || tiles[tileId] === undefined) {
            errors.push(`${id}.blockedByTiles: "${String(tileId)}" is not the id of an existing tile`);
          }
        }
      }
    }
    if (entity.blockedByHazards !== undefined) {
      if (entity.passesSolidTiles !== true) errors.push(`${id}.blockedByHazards: only a monster that passes solid tiles has this field`);
      if (!Array.isArray(entity.blockedByHazards)) {
        errors.push(`${id}.blockedByHazards: expected a list of hazards`);
      } else {
        for (const hazard of entity.blockedByHazards) {
          if (!MONSTER_HAZARDS.includes(hazard)) errors.push(`${id}.blockedByHazards: unknown hazard ${String(hazard)}`);
        }
      }
    }
    if (entity.mirrorsCharacter !== undefined) {
      if (entity.kind !== 'monster') errors.push(`${id}.mirrorsCharacter: only a monster mirrors a character`);
      if (!isPlayerCharacter(entity.mirrorsCharacter)) errors.push(`${id}.mirrorsCharacter: unknown character ${String(entity.mirrorsCharacter)}`);
      if (entity.movementPattern !== STATIONARY_PATTERN) {
        errors.push(`${id}.mirrorsCharacter: a mirror moves only with the player, so it needs the pattern "${STATIONARY_PATTERN}"`);
      }
      if (entity.steeredBy !== undefined) errors.push(`${id}.mirrorsCharacter: a mirror is not steered by a pad`);
      const key = entity.mirrorKey;
      if (key !== undefined && (typeof key !== 'string' || tiles[key]?.collectible !== 'key')) {
        errors.push(`${id}.mirrorKey: "${String(key)}" is not the id of an existing key`);
      }
    } else if (entity.mirrorKey !== undefined) {
      errors.push(`${id}.mirrorKey: only a mirror player has this field`);
    }
    const cycles = entity.movementPattern === EMULATE_CYCLE_PATTERN;
    if (cycles !== (entity.emulates !== undefined)) {
      errors.push(`${id}.emulates: goes with the pattern "${EMULATE_CYCLE_PATTERN}" and nothing else`);
    }
    if (entity.emulates !== undefined) {
      if (entity.kind !== 'monster') errors.push(`${id}.emulates: only a monster emulates others`);
      if (!Array.isArray(entity.emulates) || entity.emulates.length === 0) {
        errors.push(`${id}.emulates: expected a non-empty list of monster ids`);
      } else {
        for (const other of entity.emulates) {
          const target = typeof other === 'string' ? entities[other] : undefined;
          if (target === undefined || target.kind !== 'monster') {
            errors.push(`${id}.emulates: "${String(other)}" is not the id of an existing monster`);
          } else if (target.emulates !== undefined) {
            errors.push(`${id}.emulates: "${other}" emulates others itself`);
          }
        }
      }
      const attempts = entity.emulationSwitchAttempts;
      if (!Number.isInteger(attempts) || (attempts as number) < 1) {
        errors.push(`${id}.emulationSwitchAttempts: expected a whole number of at least 1`);
      }
    } else if (entity.emulationSwitchAttempts !== undefined) {
      errors.push(`${id}.emulationSwitchAttempts: only a monster that emulates others has this field`);
    }
  }
  return errors;
}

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
 * Validator checks of the placed mechanisms: steering pads and puppets, lurkers, phasing clones, cell hints, rail
 * tracks, shot launchers, buttons with no effect, gates and teleports, and the channel colours of doors and buttons.
 */

import { ConfigRegistry } from '../config/ConfigRegistry';
import { DIRECTION_VECTORS, ORDERED_DIRECTIONS } from '../config/constants';
import {
  FLOOR_TILE_ID,
  CELL_EDGE_BITS,
  OPPOSITE_DIRECTION,
  WALL_TILE_ID,
  CHANNEL_COLOR_NAME_KEY_PREFIX,
  channelOfButtonAction,
  FIRE_LAUNCHERS_ACTION
} from './coreConstants';
import { t } from '../i18n/I18nManager';
import { isClassicCc1Level, usesCcRules } from './epoxy/ccRules';
import { DEFAULT_TELEPORT_GROUP, entityPressesPlate } from './epoxy/epoxyWorld';
import { relativeTo } from './lynx/directions';
import { isArrowBlockEntityType, isPhasingEntityType, isSteeredEntityType, isSteeringTileId } from './RulesetFeatures';
import { cellEdgeMask, isEdgeBlockedAt } from './EdgeRules';
import { signalDrivenColors } from './signalChecks';
import { underlayMap } from './Underlays';
import { ChannelColor, CompiledLevel, Direction, EntityPlacement, GridPoint, TileDefinition, ValidationIssue } from './types';

/** Pocket pads it takes to make a link: gates reached plus pads the level places. */
export const MIN_POCKET_PADS = 2;

/** Relay pads it takes to make a pair: a group with fewer leads nowhere. */
const MIN_RELAY_PADS = 2;

/**
 * Tile ids that seal a swivel door side for good: a plain wall and an invisible wall. Laser emitters and receivers
 * also seal a side, but they are recognised by their tile properties, not by this set. Anything else a neighbour may
 * be (a door, a toggle wall, a clone machine, a shot launcher, another swivel) can change or be passed, so it never
 * counts as sealing.
 */
const SWIVEL_SEALING_TILE_IDS: ReadonlySet<string> = new Set([WALL_TILE_ID, 'invisible_wall']);

/**
 * Warnings about the steering pads: a puppet control with no puppet on the map or cloned to steer, and
 * a puppet with no control to move it (it can never step). A hidden pad counts like one in plain sight.
 */
export function checkSteering(level: CompiledLevel, issues: ValidationIssue[]): void {
  const underlays = underlayMap(level);
  const width = level.terrain[0]?.length ?? 0;
  const padCells: GridPoint[] = [];
  level.terrain.forEach((row, y) =>
    row.forEach((id, x) => {
      // One entry per cell, even when both the top tile and its hidden underlay are pads.
      const hiddenId = underlays?.get(y * width + x);
      if (isSteeringTileId(id) || (hiddenId !== undefined && isSteeringTileId(hiddenId))) padCells.push({ x, y });
    })
  );
  const puppetEntities = level.entities.filter((e) => isSteeredEntityType(e.type));
  // A puppet a clone machine makes is located at its machine.
  const puppetLinks = (level.cloneLinks ?? []).filter((link) => isSteeredEntityType(link.templateType));
  const puppets = puppetEntities.length > 0 || puppetLinks.length > 0;
  if (padCells.length > 0 && !puppets) {
    issues.push({
      severity: 'warning',
      i18nKey: 'validator.issues.steering_pad_no_puppet.label',
      params: locationParams(padCells)
    });
  }
  if (padCells.length === 0 && puppets) {
    const puppetCells = [
      ...puppetEntities.map((e) => ({ x: e.x, y: e.y })),
      ...puppetLinks.map((link) => ({ x: link.clonerX, y: link.clonerY }))
    ].filter((cell) => inGrid(level, cell));
    // With no puppet inside the grid there is no location to show: use the label variant without one.
    issues.push({
      severity: 'warning',
      i18nKey:
        puppetCells.length > 0
          ? 'validator.issues.puppet_no_steering_pad.label'
          : 'validator.issues.puppet_no_steering_pad_nowhere.label',
      params: locationParams(puppetCells)
    });
  }
}

/**
 * A sleeping lurker is drawn as plain floor with a faint tell; on any other tile (dirt, ice, a button, a floor
 * with something hidden under it) it cannot pass for floor, so each one off plain floor is reported.
 */
export function checkLurkers(level: CompiledLevel, issues: ValidationIssue[]): void {
  const underlays = underlayMap(level);
  const width = level.terrain[0]?.length ?? 0;
  const offFloor = level.entities.filter((entity) => {
    if (ConfigRegistry.getEntityDef(entity.type)?.wakesTo === undefined) return false;
    if (!inGrid(level, entity)) return false;
    return level.terrain[entity.y][entity.x] !== FLOOR_TILE_ID || underlays?.has(entity.y * width + entity.x) === true;
  });
  if (offFloor.length === 0) return;
  issues.push({
    severity: 'warning',
    i18nKey: 'validator.issues.lurker_not_on_floor.label',
    params: locationParams(offFloor.map((entity) => ({ x: entity.x, y: entity.y })))
  });
}

/**
 * A wisp is never a clone template: a clone machine holding one, or a clone link naming one, is an error. The
 * engine spawns nothing from such a link, so the level would play differently from how it reads.
 */
export function checkPhasingClones(level: CompiledLevel, issues: ValidationIssue[]): void {
  const cells: GridPoint[] = [];
  for (const entity of level.entities) {
    if (!isPhasingEntityType(entity.type) || !inGrid(level, entity)) continue;
    if (ConfigRegistry.getTile(level.terrain[entity.y][entity.x]).isCloneMachine) cells.push({ x: entity.x, y: entity.y });
  }
  for (const link of level.cloneLinks ?? []) {
    if (isPhasingEntityType(link.templateType)) cells.push({ x: link.clonerX, y: link.clonerY });
  }
  if (cells.length === 0) return;
  issues.push({
    severity: 'error',
    i18nKey: 'validator.issues.wisp_cloned.label',
    params: locationParams(cells)
  });
}

/**
 * Warning about a cell hint whose cell is not a hint tile: the text is never shown. One warning per cell. It reads
 * the cells only.
 */
export function checkCellHints(level: CompiledLevel, issues: ValidationIssue[]): void {
  for (const hint of level.cellHints ?? []) {
    const id = level.terrain[hint.y]?.[hint.x];
    if (id !== undefined && ConfigRegistry.getTile(id).showsHint === true) continue;
    issues.push({ severity: 'warning', i18nKey: 'validator.issues.cell_hint_off_tile.label', params: { x: hint.x, y: hint.y } });
  }
}

/**
 * Warning about a track cell (Chip's Challenge 2) that holds no track segment: no actor can enter it, so it is a wall
 * the author did not mean. One warning per cell. It reads the cells only; reachability is judged elsewhere.
 */
export function checkRailTrackCells(level: CompiledLevel, issues: ValidationIssue[]): void {
  const width = level.terrain[0]?.length ?? 0;
  const withTracks = new Set<number>();
  for (const track of level.railTracks ?? []) if (track.mask !== 0 || track.active !== undefined) withTracks.add(track.y * width + track.x);
  level.terrain.forEach((row, y) =>
    row.forEach((id, x) => {
      if (ConfigRegistry.getTile(id).railJunction === true && !withTracks.has(y * width + x)) {
        issues.push({ severity: 'warning', i18nKey: 'validator.issues.rail_track_empty.label', params: { x, y } });
      }
    })
  );
}

/**
 * Warnings about the shot devices: a trigger with no link fires nothing, a launcher no trigger is linked
 * to never fires, and a launcher facing a wall or the edge of the map fires into it at once.
 */
export function checkShotLaunchers(level: CompiledLevel, issues: ValidationIssue[]): void {
  const links = level.launcherLinks ?? [];
  const mask = cellEdgeMask(level);
  const underlays = underlayMap(level);
  const width = level.terrain[0]?.length ?? 0;
  level.terrain.forEach((row, y) =>
    row.forEach((topId, x) => {
      // A device hidden under a removable top is judged like one in plain sight: it works once the top is gone.
      const hiddenId = underlays?.get(y * width + x);
      for (const id of hiddenId === undefined ? [topId] : [topId, hiddenId]) {
        const tile = ConfigRegistry.getTile(id);
        if (tile.buttonAction === FIRE_LAUNCHERS_ACTION && !links.some((l) => l.buttonX === x && l.buttonY === y)) {
          issues.push({ severity: 'warning', i18nKey: 'validator.issues.shot_trigger_no_link.label', params: { x, y } });
        }
        if (!tile.shotLauncher) continue;
        const signalDriven = (level.signalLinks ?? []).some((l) => l.toX === x && l.toY === y);
        if (!signalDriven && !links.some((l) => l.launcherX === x && l.launcherY === y)) {
          issues.push({ severity: 'warning', i18nKey: 'validator.issues.shot_launcher_unlinked.label', params: { x, y } });
        }
        const dir = tile.shotLauncher.dir;
        const nx = x + DIRECTION_VECTORS[dir].dx;
        const ny = y + DIRECTION_VECTORS[dir].dy;
        // Raw edge check on purpose: a swivel launcher or target cell keeps its start orientation here.
        const ahead = level.terrain[ny]?.[nx];
        if (ahead === undefined || !ConfigRegistry.getTile(ahead).laserTransparent || isEdgeBlockedAt(level.terrain, mask, x, y, nx, ny, dir, true)) {
          issues.push({ severity: 'warning', i18nKey: 'validator.issues.shot_launcher_faces_wall.label', params: { x, y } });
        }
      }
    })
  );
}

/**
 * Info about brown and red buttons that cannot do anything on an Epoxy level: a brown button with no trap tile
 * anywhere, and a red button with no link of its own while no clone machine holds an entity template (the engine
 * fallback then has nothing to clone; on a classic CC1 level the fallback does not exist, so any unlinked red button
 * is flagged). Hidden underlays count like tiles in plain sight.
 */
export function checkButtonsWithoutEffect(level: CompiledLevel, issues: ValidationIssue[]): void {
  if (level.ruleset === 'lynx' || level.ruleset === 'cc3d') return;
  const underlays = underlayMap(level);
  const width = level.terrain[0]?.length ?? 0;
  const tilesAt = (x: number, y: number): TileDefinition[] => {
    const hiddenId = underlays?.get(y * width + x);
    const ids = hiddenId === undefined ? [level.terrain[y][x]] : [level.terrain[y][x], hiddenId];
    return ids.map((id) => ConfigRegistry.getTile(id));
  };
  const links = level.cloneLinks ?? [];
  let trapExists = false;
  const brownButtons: GridPoint[] = [];
  const redButtons: GridPoint[] = [];
  const machineCells: GridPoint[] = [];
  level.terrain.forEach((row, y) =>
    row.forEach((_id, x) => {
      for (const tile of tilesAt(x, y)) {
        if (tile.isTrap && tile.sealedTrap !== true) trapExists = true;
        if (tile.buttonAction === 'hold_trap') brownButtons.push({ x, y });
        if (tile.buttonAction === 'trigger_cloner') redButtons.push({ x, y });
        if (tile.isCloneMachine) machineCells.push({ x, y });
      }
    })
  );
  if (brownButtons.length > 0 && !trapExists) {
    issues.push({
      severity: 'info',
      i18nKey: 'validator.issues.trap_button_no_trap.label',
      params: locationParams(brownButtons)
    });
  }
  const templateOnMachine = machineCells.some((cell) =>
    (level.entities ?? []).some((e) => e.x === cell.x && e.y === cell.y)
  );
  // A classic CC1 level never fires a machine from an unlinked red button, templates or not.
  if (templateOnMachine && !isClassicCc1Level(level)) return;
  for (const button of redButtons) {
    if (links.some((l) => l.buttonX === button.x && l.buttonY === button.y)) continue;
    issues.push({ severity: 'info', i18nKey: 'validator.issues.clone_button_nothing.label', params: { x: button.x, y: button.y } });
  }
}

/** Whether a cell lies inside the terrain grid, as an integer position. */
function inGrid(level: CompiledLevel, cell: GridPoint): boolean {
  return (
    Number.isInteger(cell.x) &&
    Number.isInteger(cell.y) &&
    cell.x >= 0 &&
    cell.y >= 0 &&
    cell.y < level.terrain.length &&
    cell.x < (level.terrain[cell.y]?.length ?? 0)
  );
}

/**
 * The location params of an issue about several cells: the first one in row-major order and how many there are.
 * The cells must lie inside the grid. An empty list gives no params (the callers never pass one).
 */
function locationParams(cells: readonly GridPoint[], extra: Record<string, string | number> = {}): Record<string, string | number> {
  if (cells.length === 0) return extra;
  const first = cells.reduce((best, cell) => (cell.y < best.y || (cell.y === best.y && cell.x < best.x) ? cell : best));
  return { ...extra, x: first.x, y: first.y, count: cells.length };
}

/**
 * Hints and warnings about mechanisms that do nothing on an Epoxy level: a trap with no brown button, a trap on a
 * classic level that no brown button is linked to (it never opens there), a lone
 * teleporter, a laser gate whose group has no receiver (it stays closed), flame jets with no orange button and a
 * swivel door sealed on every side it opens on, and turn plates with no arrow block to turn. Hidden underlays count like tiles in plain sight.
 */
export function checkMechanisms(level: CompiledLevel, issues: ValidationIssue[]): void {
  if (level.ruleset === 'lynx' || level.ruleset === 'cc3d') return;
  const underlays = underlayMap(level);
  const width = level.terrain[0]?.length ?? 0;
  const trapCells: GridPoint[] = [];
  const jetCells: GridPoint[] = [];
  const swivelCells: GridPoint[] = [];
  const plateCells: GridPoint[] = [];
  const railSwitchCells: GridPoint[] = [];
  let greenButtons = 0;
  const gateCellsByGroup = new Map<string, GridPoint[]>();
  const teleportCellsByGroup = new Map<string, GridPoint[]>();
  const portableGroups = new Set<string>();
  const gateCells: GridPoint[] = [];
  level.items.forEach((row, y) =>
    row.forEach((id, x) => {
      if (id !== null && ConfigRegistry.getTile(id).collectible === 'gate') gateCells.push({ x, y });
    })
  );
  const hasGate = gateCells.length > 0;
  const receiverGroups = new Set<string>();
  let brownButtons = 0;
  let orangeButtons = 0;
  // The relay pads, lit or dark, and the dark ones no signal link ends on (they stay floor for good).
  const relayCells: GridPoint[] = [];
  const darkRelayCells: GridPoint[] = [];
  level.terrain.forEach((row, y) =>
    row.forEach((topId, x) => {
      const hiddenId = underlays?.get(y * width + x);
      const ids = hiddenId === undefined ? [topId] : [topId, hiddenId];
      for (const id of ids) {
        const tile = ConfigRegistry.getTile(id);
        // A wired trap that a signal link ends on has its own control.
        if (tile.isTrap && tile.sealedTrap !== true && !(tile.wiredTrap === true && (level.signalLinks ?? []).some((l) => l.toX === x && l.toY === y))) trapCells.push({ x, y });
        if (tile.buttonAction === 'hold_trap') brownButtons++;
        if (tile.buttonAction === 'toggle_flames') orangeButtons++;
        if (tile.flameTogglesTo !== undefined) jetCells.push({ x, y });
        if (tile.facingTurn !== undefined) plateCells.push({ x, y });
        if (tile.railSides !== undefined && tile.togglesTo !== undefined) railSwitchCells.push({ x, y });
        if (tile.buttonAction === 'toggle_walls') greenButtons++;
        if (tile.relayPad !== undefined) {
          relayCells.push({ x, y });
          if (tile.relayPad === 'dark' && !(level.signalLinks ?? []).some((l) => l.toX === x && l.toY === y)) darkRelayCells.push({ x, y });
        } else if (tile.isTeleporter) {
          const group = tile.teleportGroup ?? DEFAULT_TELEPORT_GROUP;
          teleportCellsByGroup.set(group, [...(teleportCellsByGroup.get(group) ?? []), { x, y }]);
          if (tile.portableTeleporter === true) portableGroups.add(group);
        }
        if (tile.laserGateGroup !== undefined) {
          gateCellsByGroup.set(tile.laserGateGroup, [...(gateCellsByGroup.get(tile.laserGateGroup) ?? []), { x, y }]);
        }
        if (tile.laserReceiverGroup !== undefined) receiverGroups.add(tile.laserReceiverGroup);
      }
      if (ConfigRegistry.getTile(topId).swivelTurns !== undefined && hiddenId === undefined) swivelCells.push({ x, y });
    })
  );

  if (trapCells.length > 0 && brownButtons === 0) {
    issues.push({ severity: 'info', i18nKey: 'validator.issues.trap_no_button.label', params: locationParams(trapCells) });
  }
  // A classic level has no "any brown button opens it" fallback: a trap that no link targets never opens.
  if (usesCcRules(level) && brownButtons > 0) {
    const links = level.trapLinks ?? [];
    const unlinked = trapCells.filter((cell) => !links.some((l) => l.trapX === cell.x && l.trapY === cell.y));
    if (unlinked.length > 0) {
      issues.push({ severity: 'info', i18nKey: 'validator.issues.trap_never_opens.label', params: locationParams(unlinked) });
    }
  }
  // Pocket pads link only with each other: gates and placed pads that cannot make a pair lead nowhere.
  const placedPadCount = teleportCellsByGroup.size === 0 ? 0 : [...portableGroups].reduce((n, g) => n + (teleportCellsByGroup.get(g)?.length ?? 0), 0);
  if (hasGate && gateCells.length + placedPadCount < MIN_POCKET_PADS) {
    issues.push({ severity: 'warning', i18nKey: 'validator.issues.gate_no_pair.label', params: locationParams(gateCells) });
  }
  for (const [group, cells] of teleportCellsByGroup) {
    if (cells.length !== 1) continue;
    // A single placed pad is the other end of a pad the player sets down, when the level gives a gate.
    if (portableGroups.has(group) && hasGate) continue;
    issues.push(
      group === DEFAULT_TELEPORT_GROUP || portableGroups.has(group)
        ? { severity: 'warning', i18nKey: 'validator.issues.teleport_alone_plain.label', params: locationParams(cells) }
        : {
            severity: 'warning',
            i18nKey: 'validator.issues.teleport_alone.label',
            params: locationParams(cells, { color: colorName(group as ChannelColor) })
          }
    );
  }
  // Relay pads link only with each other, and a dark pad no signal link powers never works.
  if (darkRelayCells.length > 0) {
    issues.push({ severity: 'info', i18nKey: 'validator.issues.relay_pad_dark_unlinked.label', params: locationParams(darkRelayCells) });
  }
  if (relayCells.length > 0 && relayCells.length < MIN_RELAY_PADS) {
    issues.push({ severity: 'info', i18nKey: 'validator.issues.relay_group_alone.label', params: locationParams(relayCells) });
  }
  for (const [group, cells] of gateCellsByGroup) {
    if (receiverGroups.has(group)) continue;
    issues.push({
      severity: 'warning',
      i18nKey: 'validator.issues.laser_gate_no_receiver.label',
      params: locationParams(cells, { group })
    });
  }
  if (jetCells.length > 0 && orangeButtons === 0) {
    issues.push({ severity: 'info', i18nKey: 'validator.issues.flame_jets_no_button.label', params: locationParams(jetCells) });
  }
  // A switch a signal wire ends on has its controller: only the others wait for a green button.
  const unwiredSwitches = railSwitchCells.filter((cell) => !(level.signalLinks ?? []).some((l) => l.toX === cell.x && l.toY === cell.y));
  if (unwiredSwitches.length > 0 && greenButtons === 0) {
    issues.push({ severity: 'info', i18nKey: 'validator.issues.rail_switch_no_button.label', params: locationParams(unwiredSwitches) });
  }
  const sealed = swivelCells.filter((cell) => isSwivelSealed(level, cell, underlays));
  if (sealed.length > 0) {
    issues.push({ severity: 'info', i18nKey: 'validator.issues.swivel_sealed.label', params: locationParams(sealed) });
  }
  // A turn plate only turns an arrow block: placed on the map or made by a cloner.
  const hasArrowBlock =
    (level.entities ?? []).some((entity) => isArrowBlockEntityType(entity.type)) ||
    (level.cloneLinks ?? []).some((link) => isArrowBlockEntityType(link.templateType));
  if (plateCells.length > 0 && !hasArrowBlock) {
    issues.push({ severity: 'info', i18nKey: 'validator.issues.turn_plate_idle.label', params: locationParams(plateCells) });
  }
  const lockedArrowBlocks = (level.entities ?? [])
    .filter((entity) => isArrowBlockLocked(level, entity, underlays))
    .map((entity) => ({ x: entity.x, y: entity.y }))
    .filter((cell) => inGrid(level, cell));
  if (lockedArrowBlocks.length > 0) {
    issues.push({
      severity: 'info',
      i18nKey: 'validator.issues.arrow_block_locked.label',
      params: locationParams(lockedArrowBlocks)
    });
  }
}

/**
 * Whether an arrow block can never be pushed: each side it shows an arrow on (read from its starting direction)
 * faces the map edge, a thin wall (a cell edge or a thin wall tile) or a plain or invisible wall. A neighbour
 * that hides an underlay, or any other tile, is judged open, so the check never flags a block that may move.
 */
function isArrowBlockLocked(level: CompiledLevel, entity: EntityPlacement, underlays: ReadonlyMap<number, string> | null): boolean {
  const arrows = ConfigRegistry.getEntityDef(entity.type)?.pushArrows;
  if (arrows === undefined || arrows.length === 0) return false;
  const width = level.terrain[0]?.length ?? 0;
  const mask = cellEdgeMask(level);
  const own = level.terrain[entity.y]?.[entity.x];
  if (own === undefined) return false;
  const ownTile = ConfigRegistry.getTile(own);
  // A swivel door turns, so its static closed sides prove nothing.
  const ownBlockedEdges = ownTile.swivelTurns !== undefined ? [] : (ownTile.blockedEdges ?? []);
  // A rail straight or bend closes its other sides for good; a switch flips, so it proves nothing.
  const ownRailClosed = (side: Direction): boolean =>
    ownTile.railSides !== undefined && ownTile.togglesTo === undefined && !ownTile.railSides.includes(side);
  return arrows.every((turn) => {
    const dir = relativeTo(entity.dir, turn);
    const nx = entity.x + DIRECTION_VECTORS[dir].dx;
    const ny = entity.y + DIRECTION_VECTORS[dir].dy;
    const neighbourId = level.terrain[ny]?.[nx];
    if (neighbourId === undefined) return true;
    if (ownBlockedEdges.includes(dir) || ownRailClosed(dir)) return true;
    const opposite = OPPOSITE_DIRECTION[dir];
    if (mask !== null) {
      if ((mask[entity.y * width + entity.x] & CELL_EDGE_BITS[dir]) !== 0) return true;
      if ((mask[ny * width + nx] & CELL_EDGE_BITS[opposite]) !== 0) return true;
    }
    if (underlays?.has(ny * width + nx)) return false;
    const neighbour = ConfigRegistry.getTile(neighbourId);
    if (neighbour.swivelTurns !== undefined) return false;
    if (neighbour.blockedEdges?.includes(opposite)) return true;
    if (neighbour.railSides !== undefined && neighbour.togglesTo === undefined && !neighbour.railSides.includes(opposite)) return true;
    return SWIVEL_SEALING_TILE_IDS.has(neighbourId);
  });
}

/**
 * Whether every side a swivel door opens on faces something that always blocks: the map edge, a thin wall (a
 * cell edge or a thin wall tile) or a plain wall, invisible wall, laser emitter or laser receiver. A neighbour
 * that hides an underlay, or any other tile, is judged open. One-way swivel traps stay unflagged.
 */
function isSwivelSealed(level: CompiledLevel, cell: GridPoint, underlays: ReadonlyMap<number, string> | null): boolean {
  const width = level.terrain[0]?.length ?? 0;
  const mask = cellEdgeMask(level);
  const swivel = ConfigRegistry.getTile(level.terrain[cell.y][cell.x]);
  const closedSides = swivel.blockedEdges ?? [];
  const openSides = ORDERED_DIRECTIONS.filter((dir) => !closedSides.includes(dir));
  if (openSides.length === 0) return false;
  return openSides.every((dir) => {
    const nx = cell.x + DIRECTION_VECTORS[dir].dx;
    const ny = cell.y + DIRECTION_VECTORS[dir].dy;
    const neighbourId = level.terrain[ny]?.[nx];
    if (neighbourId === undefined) return true;
    const opposite = OPPOSITE_DIRECTION[dir];
    if (mask !== null) {
      if ((mask[cell.y * width + cell.x] & CELL_EDGE_BITS[dir]) !== 0) return true;
      if ((mask[ny * width + nx] & CELL_EDGE_BITS[opposite]) !== 0) return true;
    }
    if (underlays?.has(ny * width + nx)) return false;
    const neighbour = ConfigRegistry.getTile(neighbourId);
    if (neighbour.swivelTurns !== undefined) return false;
    if (neighbour.blockedEdges?.includes(opposite)) return true;
    return (
      SWIVEL_SEALING_TILE_IDS.has(neighbourId) ||
      neighbour.laserEmitter !== undefined ||
      neighbour.laserReceiverGroup !== undefined
    );
  });
}

/** The localized name of a channel colour, as the colour warnings show it. */
function colorName(color: ChannelColor): string {
  return t(`${CHANNEL_COLOR_NAME_KEY_PREFIX}${color}`);
}

/**
 * Warnings about the colour channels: a hold door whose colour has no plate (it can never open), colour
 * walls with no button of their channel, a colour button with no wall to move, and a hold door placed
 * in the state its plates will not leave it in at the start (the engine corrects it when the level loads).
 */
export function checkColorChannels(level: CompiledLevel, issues: ValidationIssue[]): void {
  const platesByColor = new Map<ChannelColor, GridPoint[]>();
  const doorsByColor = new Map<ChannelColor, Array<GridPoint & { open: boolean }>>();
  const wallsByChannel = new Map<ChannelColor, GridPoint[]>();
  const buttonsByChannel = new Map<ChannelColor, number>();
  const push = <T>(map: Map<ChannelColor, T[]>, color: ChannelColor, value: T): void => {
    map.set(color, [...(map.get(color) ?? []), value]);
  };
  // Doors hidden under a removable top: their state is not judged against the plates, only their colour counts.
  const hiddenDoorCells = new Map<ChannelColor, GridPoint[]>();
  const underlays = underlayMap(level);
  const width = level.terrain[0]?.length ?? 0;
  level.terrain.forEach((row, y) =>
    row.forEach((id, x) => {
      const tile = ConfigRegistry.getTile(id);
      if (tile.plateColor !== undefined) push(platesByColor, tile.plateColor, { x, y });
      if (tile.holdDoorColor !== undefined) {
        push(doorsByColor, tile.holdDoorColor, { x, y, open: tile.holdDoorOpen === true });
      }
      if (tile.toggleChannel !== undefined) {
        push(wallsByChannel, tile.toggleChannel, { x, y });
      }
      const channel = channelOfButtonAction(tile.buttonAction);
      if (channel) buttonsByChannel.set(channel, (buttonsByChannel.get(channel) ?? 0) + 1);
      const hiddenId = underlays?.get(y * width + x);
      if (hiddenId === undefined) return;
      const hidden = ConfigRegistry.getTile(hiddenId);
      if (hidden.plateColor !== undefined) push(platesByColor, hidden.plateColor, { x, y });
      if (hidden.holdDoorColor !== undefined) push(hiddenDoorCells, hidden.holdDoorColor, { x, y });
      if (hidden.toggleChannel !== undefined) {
        push(wallsByChannel, hidden.toggleChannel, { x, y });
      }
      const hiddenChannel = channelOfButtonAction(hidden.buttonAction);
      if (hiddenChannel) buttonsByChannel.set(hiddenChannel, (buttonsByChannel.get(hiddenChannel) ?? 0) + 1);
    })
  );

  const pressedAtStart = (plate: GridPoint, color: ChannelColor): boolean =>
    (level.playerStart.x === plate.x && level.playerStart.y === plate.y) ||
    level.entities.some((e) => {
      if (e.x !== plate.x || e.y !== plate.y) return false;
      const kind = ConfigRegistry.getEntityDef(e.type)?.kind;
      return kind !== undefined && entityPressesPlate(e.type, kind, color);
    });

  // A colour whose doors a signal drives opens from the signals, not from plates.
  const signalColors = signalDrivenColors(level);
  for (const [color, cells] of hiddenDoorCells) {
    if (signalColors.has(color)) continue;
    if (!doorsByColor.has(color) && (platesByColor.get(color) ?? []).length === 0) {
      issues.push({
        severity: 'warning',
        i18nKey: 'validator.issues.hold_door_no_plate.label',
        params: locationParams(cells, { color: colorName(color) })
      });
    }
  }
  for (const [color, doors] of doorsByColor) {
    if (signalColors.has(color)) continue;
    const plates = platesByColor.get(color) ?? [];
    if (plates.length === 0) {
      issues.push({
        severity: 'warning',
        i18nKey: 'validator.issues.hold_door_no_plate.label',
        params: locationParams([...doors, ...(hiddenDoorCells.get(color) ?? [])], { color: colorName(color) })
      });
      continue;
    }
    const shouldBeOpen = plates.every((plate) => pressedAtStart(plate, color));
    if (doors.some((door) => door.open !== shouldBeOpen)) {
      issues.push({ severity: 'warning', i18nKey: 'validator.issues.hold_door_wrong_start.label', params: { color: colorName(color) } });
    }
  }
  for (const [channel, cells] of wallsByChannel) {
    if (!buttonsByChannel.has(channel) && cells.length > 0) {
      issues.push({
        severity: 'warning',
        i18nKey: 'validator.issues.channel_walls_no_button.label',
        params: locationParams(cells, { color: colorName(channel) })
      });
    }
  }
  for (const channel of buttonsByChannel.keys()) {
    if (!wallsByChannel.has(channel)) {
      issues.push({ severity: 'warning', i18nKey: 'validator.issues.channel_button_no_walls.label', params: { color: colorName(channel) } });
    }
  }
}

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

import { ConfigRegistry } from '../config/ConfigRegistry';
import { DIRECTION_VECTORS, ORDERED_DIRECTIONS } from '../config/constants';
import { isConvertedCc3dLevel } from './cc3d/cc3dConstants';
import { cc3dValidationReport } from './cc3d/cc3dValidator';
import {
  BLOCK_TARGET_TILE_ID,
  FLOOR_TILE_ID,
  OPPOSITE_DIRECTION,
  RAILROAD_SIGN_ITEM_ID,
  RAIL_DEFAULT_ENTRY,
  MECHANICS_PARAM,
  MECHANICS_SEPARATOR,
  channelOfButtonAction,
  DEFAULT_PLAYER_CHARACTER,
  ICE_TILE_ID,
  MELINDA_CHARACTER,
  TURTLE_TILE_ID
} from './coreConstants';
import { entityPressesPlate } from './epoxy/epoxyWorld';
import { hasTokenContent } from './RulesetFeatures';
import { cellEdgeMask } from './EdgeRules';
import { registryTileLookup } from './epoxy/epoxySignals';
import { checkSignalWiring, signalDrivenColors } from './signalChecks';
import { compileSignalSpec } from './signalLinks';
import { hiddenUnder, underlayMap } from './Underlays';
import {
  ChannelColor,
  CompiledLevel,
  Direction,
  GridPoint,
  LevelValidationReport,
  PlayerCharacter,
  TileDefinition,
  ValidationIssue
} from './types';
import {
  isEdgeBlocked,
  railTouchesSide,
  railExitRefused,
  simulateSlide,
  buildBootBits,
  characterBars,
  possibleCharacters as possibleCharactersOf,
  bootsOnArrival,
  openedTerrain,
  protectionOf,
  clearsHazard,
  NO_BOOTS,
  BootCheck
} from './validatorReach';
import {
  checkSteering,
  checkLurkers,
  checkPhasingClones,
  checkCellHints,
  checkRailTrackCells,
  checkShotLaunchers,
  checkButtonsWithoutEffect,
  checkMechanisms,
  checkColorChannels,
  MIN_POCKET_PADS
} from './mechanismChecks';
import { BlockSearchMode, ValidateWorkMeter } from './validatorTypes';
import {
  checkHiddenByBlocks,
  checkStartCell,
  checkSharedStarts,
  checkUnwiredTwins,
  checkLinkEndpoints,
  findSelfFeedingGateGroups,
  checkTargets,
  canReachExitWithoutSocket,
  wiredCells,
  isUnpoweredTwin
} from './structureChecks';
import {
  searchDoorOrders,
  rankDoors,
  RANK_STEP_BUDGET,
  DoorOrderSearchMode,
  BlockUse,
  ReachOutcome,
  DoorDecision,
  doorKey,
  DeferredDoor,
  QueuedCell
} from './doorOrderSearch';

export type { BlockSearchMode, ValidateWorkMeter };
export { DOOR_ORDER_MAX_WALKS, doorOrderAllowance } from './doorOrderSearch';
export type { DoorOrderSearchMode } from './doorOrderSearch';

/** Warning for chips out of reach on a level whose exit does not ask for them; tools count it apart. */
export const UNGATED_CHIPS_ISSUE_KEY = 'validator.issues.unreachable_chips_ungated.label';

/**
 * Upper bound on reachability passes. Each pass can unlock new cells (keys,
 * toggled walls, filled water); the loop stops earlier once a pass changes nothing.
 */
const MAX_FIXPOINT_PASSES = 60;

/** Rounds of the mover flood: each round may open walls the movers then cross, and a level has few such chains. */
const MOVER_FLOOD_MAX_ROUNDS = 8;

/** Blocks assumed available from a reachable cloner button that clones a block. */
const CLONER_BLOCK_ALLOWANCE = 10;

/**
 * Most origin tags a walk carries on a level with several players. Each start floods under its own tag bit (above the
 * boots bits); the starts past the limit share the last tag, which can only hide a stranded player, never invent one.
 */
const MAX_ORIGIN_TAGS = 3;

/**
 * Whether the reach walk may step onto a cell that just revealed a hidden terrain right away: only plain
 * ground. A hazard, a slide or a wall there is judged by the next pass, which reads the terrain as it now is.
 */
function isPlainGround(tile: TileDefinition): boolean {
  return tile.passableByPlayer === true && !tile.hazard && tile.slideType === undefined;
}

/**
 * The level the reach walk reads. With a green button in it, a green chip and a green bomb may be either at the moment
 * the player gets there, so both read as the chip form (picked up, counted, never lethal): an over-approximation that never
 * reports a false unreachable. A level with no green button keeps its green items as they stand.
 */
function mergeGreenItems(level: CompiledLevel): CompiledLevel {
  const isGreenButton = (id: string): boolean => ConfigRegistry.getTile(id).buttonAction === 'toggle_walls';
  const hasButton =
    level.terrain.some((row) => row.some(isGreenButton)) || (level.underlays ?? []).some((under) => isGreenButton(under.terrain));
  if (!hasButton) return level;
  let changed = false;
  const items = level.items.map((row) =>
    row.map((id) => {
      if (id === null) return id;
      const tile = ConfigRegistry.getTile(id);
      if (tile.itemTogglesTo === undefined || tile.collectible === 'chip') return id;
      const other = ConfigRegistry.getTile(tile.itemTogglesTo);
      if (other.collectible !== 'chip') return id;
      changed = true;
      return other.id;
    })
  );
  return changed ? { ...level, items } : level;
}

/**
 * The level the reach walk reads, with every unpowered twin a wire ends on (format 15) read as its powered form: a wire may
 * switch it on at some point of play, so the walk counts it as a teleporter or a transmogrifier (an over-approximation that
 * never reports a false unreachable). An unwired unpowered twin keeps the form it was placed in, as the engine loads it.
 */
function powerWiredTwins(level: CompiledLevel): CompiledLevel {
  if (!level.signalLinks || level.signalLinks.length === 0) return level;
  const width = level.terrain[0]?.length ?? 0;
  const wired = wiredCells(level);
  let terrain: string[][] | null = null;
  for (let y = 0; y < level.terrain.length; y++) {
    for (let x = 0; x < width; x++) {
      if (!wired.has(y * width + x)) continue;
      const tile = ConfigRegistry.getTile(level.terrain[y][x]);
      if (!isUnpoweredTwin(tile)) continue;
      terrain ??= level.terrain.map((row) => row.slice());
      terrain[y][x] = tile.poweredTwin as string;
    }
  }
  return terrain ? { ...level, terrain } : level;
}

/** Tells whether a level's stored solution wins in the real engine; supplied by callers that can replay it. */
export type SolutionWins = (level: CompiledLevel) => boolean;

export interface ValidateOptions {
  /**
   * Budget of the block search behind `targets_unsolvable`. 'watch' (default) spends the in-game
   * dead-end watch budget, cheap enough to run after every edit. 'exhaustive' spends the hint
   * budget, for a check the designer asked for. Either way, a level the solver does not model
   * exactly, a playfield above `watchMaxCells` or an exhausted budget gives no warning.
   */
  blockSearch?: BlockSearchMode;
  /**
   * Whether a reach walk that misses chips or the exit retries other orders for the scarce-key doors
   * (default true: up to 2 decisions changed, 32 walks, a small allowance, cheap enough for every edit).
   * The retries only ever add what a legal order reaches; false keeps the greedy walk alone. 'deep' widens
   * the search (3 decisions, 64 walks, about 200k steps on a small level) for a check that runs once.
   */
  doorOrderSearch?: DoorOrderSearchMode;
  /** Filled in by validate: counts the work done, for tests. It only observes and never changes any verdict. */
  meter?: ValidateWorkMeter;
}

/** The reserved ids (terrain, items, underlays, entities, clone templates) of mechanics Epoxy does not play, sorted and unique. */
export function unsupportedMechanicIds(level: Pick<CompiledLevel, 'terrain' | 'items' | 'entities'> & Partial<Pick<CompiledLevel, 'underlays' | 'cloneLinks'>>): string[] {
  const found = new Set<string>();
  const addTile = (id: string | null | undefined): void => {
    if (id && ConfigRegistry.getTile(id).unimplemented !== undefined) found.add(id);
  };
  const addEntity = (type: string): void => {
    if (ConfigRegistry.getEntityDef(type)?.unimplemented !== undefined) found.add(type);
  };
  for (const row of level.terrain) row.forEach(addTile);
  for (const row of level.items) row.forEach(addTile);
  for (const under of level.underlays ?? []) addTile(under.terrain);
  for (const entity of level.entities) addEntity(entity.type);
  for (const link of level.cloneLinks ?? []) addEntity(link.templateType);
  return [...found].sort();
}

/** The ids (terrain, items, underlays, entities, clone templates) only the engine may create, which a level file must not hold: sorted and unique. */
export function runtimeOnlyIds(level: Pick<CompiledLevel, 'terrain' | 'items' | 'entities'> & Partial<Pick<CompiledLevel, 'underlays' | 'cloneLinks'>>): string[] {
  const found = new Set<string>();
  const addTile = (id: string | null | undefined): void => {
    if (id && ConfigRegistry.getTile(id).runtimeOnly === true) found.add(id);
  };
  const addEntity = (type: string): void => {
    if (ConfigRegistry.getEntityDef(type)?.runtimeOnly === true) found.add(type);
  };
  for (const row of level.terrain) row.forEach(addTile);
  for (const row of level.items) row.forEach(addTile);
  for (const under of level.underlays ?? []) addTile(under.terrain);
  for (const entity of level.entities) addEntity(entity.type);
  for (const link of level.cloneLinks ?? []) addEntity(link.templateType);
  return [...found].sort();
}

export class LevelValidator {
  /**
   * Checks a level. `solutionWins` is the replay of the stored solution: when it confirms the
   * solution, a reachability miss of the simulator is downgraded to a warning.
   * `options.blockSearch` picks the block search effort (see `ValidateOptions`).
   */
  public static validate(
    checkedLevel: CompiledLevel,
    solutionWins?: SolutionWins,
    options: ValidateOptions = {}
  ): LevelValidationReport {
    // A CC3D level is checked by its own strict validator, not by the Epoxy tile rules.
    if (checkedLevel.ruleset === 'cc3d' && checkedLevel.cc3d) return cc3dValidationReport(checkedLevel);
    // The walk reads the green chips and bombs of a level with a green button as chips (see mergeGreenItems).
    const level = powerWiredTwins(mergeGreenItems(checkedLevel));
    // A transmogrifier lets the player be either character: every rule that depends on the character is read optimistically.
    const characters = possibleCharactersOf(level);
    const issues: ValidationIssue[] = [];
    const height = level.terrain.length;
    const width = level.terrain[0]?.length || 0;
    const edgeMask = cellEdgeMask(level);
    const underlays = underlayMap(level);

    const coversTargets = level.winRule === 'targets';
    const lightsReceivers = level.winRule === 'receivers';
    // Only the 'exit' rule asks for an exit and a way to reach it.
    const needsExit = !coversTargets && !lightsReceivers;
    let targetCount = 0;
    let emitterCount = 0;
    let receiverCount = 0;
    let gateCount = 0;
    // Groups with a receiver: their closed gates count as passable in the reachability walk, as a key barrier does.
    const receiverGroups = new Set<string>();
    let chipsPlaced = 0;
    let exitCount = 0;
    const consumingDoorCounts: Record<string, number> = {};
    const keepingDoorCounts: Record<string, number> = {};
    const keyCounts: Record<string, number> = {};

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const tDef = ConfigRegistry.getTile(level.terrain[y][x]);
        const iId = level.items[y][x];
        if (tDef.isLevelExit) {
          exitCount++;
        }
        if (level.terrain[y][x] === BLOCK_TARGET_TILE_ID) {
          targetCount++;
        }
        if (tDef.laserEmitter) emitterCount++;
        if (tDef.laserReceiverGroup !== undefined) {
          receiverCount++;
          receiverGroups.add(tDef.laserReceiverGroup);
        }
        if (tDef.laserGateGroup !== undefined) gateCount++;
        // What a removable top hides counts as part of the level: the exit, a target or a laser device
        // under a door is there to be found once the door is open.
        const hiddenId = underlays?.get(y * width + x);
        if (hiddenId !== undefined) {
          const hiddenDef = ConfigRegistry.getTile(hiddenId);
          if (hiddenDef.isLevelExit) exitCount++;
          if (hiddenId === BLOCK_TARGET_TILE_ID) targetCount++;
          if (hiddenDef.laserEmitter) emitterCount++;
          if (hiddenDef.laserReceiverGroup !== undefined) {
            receiverCount++;
            receiverGroups.add(hiddenDef.laserReceiverGroup);
          }
          if (hiddenDef.laserGateGroup !== undefined) gateCount++;
        }
        if (tDef.requiredKey) {
          const counts = tDef.consumesKey ? consumingDoorCounts : keepingDoorCounts;
          counts[tDef.requiredKey] = (counts[tDef.requiredKey] || 0) + 1;
        }
        if (iId) {
          const iDef = ConfigRegistry.getTile(iId);
          if (iDef.collectible === 'chip' && iDef.countsAsChip !== false) {
            chipsPlaced++;
          } else if (iDef.collectible === 'key') {
            keyCounts[iId] = (keyCounts[iId] || 0) + 1;
          }
        }
      }
    }

    // An id only the engine creates (a rolling ball, a picked-up yellow pad) has no place in a level file.
    const runtimeOnly = runtimeOnlyIds(level);
    if (runtimeOnly.length > 0) {
      issues.push({
        severity: 'error',
        i18nKey: 'validator.issues.runtime_only.label',
        params: { [MECHANICS_PARAM]: runtimeOnly.join(MECHANICS_SEPARATOR) }
      });
    }

    // A reserved id of a mechanic Epoxy does not play makes the level unplayable as imported: say which ones.
    const unsupported = unsupportedMechanicIds(level);
    if (unsupported.length > 0) {
      issues.push({
        severity: 'error',
        i18nKey: 'validator.issues.cc2_unsupported.label',
        params: { [MECHANICS_PARAM]: unsupported.join(MECHANICS_SEPARATOR) }
      });
    }

    if (coversTargets) {
      checkTargets(level, targetCount, issues, options.blockSearch ?? 'watch', options.meter);
    } else if (lightsReceivers) {
      if (emitterCount === 0) issues.push({ severity: 'error', i18nKey: 'validator.issues.no_emitter.label' });
      if (receiverCount === 0) issues.push({ severity: 'error', i18nKey: 'validator.issues.no_receiver.label' });
      // An exit tile still ends the level on touch, which would bypass the receivers.
      if (exitCount > 0) issues.push({ severity: 'warning', i18nKey: 'validator.issues.exit_on_receivers_level.label' });
    } else if (exitCount === 0) {
      issues.push({
        severity: 'error',
        i18nKey: 'validator.issues.no_exit.label'
      });
    }

    if (chipsPlaced < level.chipsRequired) {
      issues.push({
        severity: 'error',
        i18nKey: 'validator.issues.missing_chips.label',
        params: { placed: chipsPlaced, required: level.chipsRequired }
      });
    }

    if (gateCount > 0 && emitterCount > 0) {
      for (const group of findSelfFeedingGateGroups(level)) {
        issues.push({
          severity: 'warning',
          i18nKey: 'validator.issues.laser_gate_on_beam.label',
          params: { group }
        });
      }
    }

    checkColorChannels(level, issues);
    checkSteering(level, issues);
    checkLurkers(level, issues);
    checkPhasingClones(level, issues);
    checkShotLaunchers(level, issues);
    checkRailTrackCells(level, issues);
    checkCellHints(level, issues);
    checkButtonsWithoutEffect(level, issues);
    checkMechanisms(level, issues);
    checkSignalWiring(level, issues);

    // A consumed key opens one door; a kept key opens every door of its colour.
    // Fewer keys than doors only warns that the doors cannot all be opened: spare or decoy
    // doors are legitimate, and the reach walk decides whether the level can be won.
    // Known gap, accepted: on levels won by targets or receivers the walk ignores the exit, so a real
    // key shortage there gets only this warning. The severity stays fixed: making it depend on the
    // level would bring back the false errors on winnable levels with spare doors.
    for (const [keyId, doors] of Object.entries(consumingDoorCounts)) {
      const keys = keyCounts[keyId] || 0;
      if (doors > keys) {
        issues.push({
          severity: 'warning',
          i18nKey: 'validator.issues.fewer_keys_than_doors.label',
          params: { key: keyId, keys, doors }
        });
      }
    }
    // A mirror of the level's character opens the doors of its own key colour without a key: such doors are not left without one.
    // On the CC2 engine a mirror opens a door only with a key it picked up, so no door goes without a key because of a mirror.
    const mirrorKeys = new Set(
      (level.cc2 !== undefined ? [] : level.entities)
        .map((e) => ConfigRegistry.getEntityDef(e.type))
        .filter((def) => def?.mirrorsCharacter !== undefined && characters.includes(def.mirrorsCharacter))
        .map((def) => def?.mirrorKey)
        .filter((key): key is string => key !== undefined)
    );
    for (const [keyId, doors] of Object.entries(keepingDoorCounts)) {
      if ((keyCounts[keyId] || 0) === 0 && !mirrorKeys.has(keyId)) {
        // A CC3D level keeps doors that no key opens: they are walls of the source design, and the reach walk
        // still judges whether the level can be won without them.
        const decoy = isConvertedCc3dLevel(level);
        issues.push({
          severity: decoy ? 'warning' : 'error',
          i18nKey: decoy ? 'validator.issues.keyless_doors.label' : 'validator.issues.no_matching_key.label',
          params: { key: keyId, doors }
        });
      }
    }

    const sx = level.playerStart.x;
    const sy = level.playerStart.y;
    const startInGrid = Number.isInteger(sx) && Number.isInteger(sy) && sx >= 0 && sx < width && sy >= 0 && sy < height;
    if (level.missingStart || !startInGrid) {
      issues.push({
        severity: 'error',
        i18nKey: level.missingStart ? 'validator.issues.no_start.label' : 'validator.issues.invalid_start.label'
      });
      return {
        valid: false,
        issues,
        stats: {
          chipsPlaced,
          chipsRequired: level.chipsRequired,
          exitCount,
          reachableChips: 0,
          reachableExit: false,
          targetCount
        }
      };
    }

    checkStartCell(level, issues);
    checkSharedStarts(level, issues);
    checkLinkEndpoints(level, issues);
    checkUnwiredTwins(checkedLevel, issues);
    // A Lynx level is played by the Lynx engine, not by the Epoxy block rules this reach walk approximates.
    if (level.ruleset !== 'lynx') checkHiddenByBlocks(level, issues);

    // A level converted from CC3D is exempt: there the exit takes no chips and a socket is an optional gate.
    if (needsExit && exitCount > 0 && level.chipsRequired > 0 && !isConvertedCc3dLevel(level)) {
      if (canReachExitWithoutSocket(level)) {
        issues.push({
          severity: 'error',
          i18nKey: 'validator.issues.socket_bypass.label'
        });
      }
    }

    const holdDoorOpenable = this.openableHoldDoorColors(level);
    const bootBits = this.buildBootBits(characters);
    // Every start of a level with several players floods under its own tag bit, so the walk shares the inventory
    // (keys, chips, opened doors) between the players while it still tells which start reached an exit.
    const startPoints: GridPoint[] = [level.playerStart, ...(level.extraPlayers ?? [])].filter(
      (p) => Number.isInteger(p.x) && Number.isInteger(p.y) && p.x >= 0 && p.x < width && p.y >= 0 && p.y < height
    );
    const tagCount = startPoints.length > 1 ? Math.min(startPoints.length, MAX_ORIGIN_TAGS) : 0;
    const originShift = bootBits.size;
    const tagOf = (startIndex: number): number => (tagCount === 0 ? 0 : 1 << (originShift + Math.min(startIndex, tagCount - 1)));
    const originMask = tagCount === 0 ? 0 : ((1 << tagCount) - 1) << originShift;
    const maskCount = 1 << (bootBits.size + tagCount);
    // A level that places a toll token may pay any thief once, so the walk takes no thief as stealing (an
    // over-approximation: it never reports a false unreachable, at the price of missing a robbery the token covers).
    const tokenLevel = hasTokenContent({ terrain: level.terrain, items: level.items });
    // A character who never slides on ice holds the boots that stop the slide for good.
    const iceBoots = characters.includes(MELINDA_CHARACTER) ? ConfigRegistry.getTile(ICE_TILE_ID).protectedByItem : undefined;
    const holds = (boots: number, bootId: string): boolean => {
      if (bootId === iceBoots) return true;
      const bit = bootBits.get(bootId);
      return bit !== undefined && (boots & bit) !== 0;
    };
    const hasBoot: BootCheck = (boots, bootId) => {
      if (bootId === undefined) return false;
      return typeof bootId === 'string' ? bootId !== '' && holds(boots, bootId) : bootId.every((id) => holds(boots, id));
    };

    const blockTypes = new Set(
      Object.values(ConfigRegistry.getMonsters().entities)
        .filter((def) => def.kind === 'block')
        .map((def) => def.id)
    );
    const swimProtection = ConfigRegistry.getTile('water').protectedByItem;

    // A dark relay pad a signal link powers may be lit at some point of play, and the walk does not follow the
    // timing of the signals: it reads such a pad as lit from the start (an over-approximation, so it never reports a false
    // unreachable). A dark pad no link ends on stays plain floor for good.
    const poweredRelayCells = new Set<number>();
    for (const link of level.signalLinks ?? []) {
      const tile = ConfigRegistry.getTile(level.terrain[link.toY]?.[link.toX] ?? FLOOR_TILE_ID);
      if (tile.relayPad === 'dark') poweredRelayCells.add(link.toY * width + link.toX);
    }
    const teleporters: GridPoint[] = [];
    // The pocket pads the level places itself: pads the player sets down join them, so they are listed apart.
    const placedPads: GridPoint[] = [];
    for (let ty = 0; ty < height; ty++) {
      for (let tx = 0; tx < width; tx++) {
        if (ConfigRegistry.getTile(level.terrain[ty][tx]).isTeleporter || poweredRelayCells.has(ty * width + tx)) {
          teleporters.push({ x: tx, y: ty });
        }
        if (ConfigRegistry.getTile(level.terrain[ty][tx]).portableTeleporter === true) placedPads.push({ x: tx, y: ty });
        // A teleporter hidden under a removable top joins its group once the top is gone (checked at use).
        const hiddenId = underlays?.get(ty * width + tx);
        if (hiddenId !== undefined && ConfigRegistry.getTile(hiddenId).isTeleporter) teleporters.push({ x: tx, y: ty });
        if (hiddenId !== undefined && ConfigRegistry.getTile(hiddenId).portableTeleporter === true) placedPads.push({ x: tx, y: ty });
      }
    }

    // A level that places dynamite may have its walls, doors, hazards, ice and force floors blasted away, and its bombs
    // destroyed. The walk does not follow the blast: it reads every such cell as floor and drops every bomb from the
    // start (an over-approximation, so it never reports a false unreachable). What dynamite spares (see
    // survivesDynamite) and the exit stay as they are. Blocks are not removed: the walk does not treat them as obstacles.
    const dynamiteLevel = level.items.some((row) => row.some((id) => id !== null && ConfigRegistry.getTile(id).cc2Dynamite === true));
    const dynamiteBlastable = (id: string): boolean => {
      if (id === FLOOR_TILE_ID) return false;
      const tile = ConfigRegistry.getTile(id);
      if (tile.blastProof === true || tile.survivesDynamite === true || tile.isLevelExit === true) return false;
      return tile.passableByPlayer !== true || tile.hazard !== undefined || tile.slideType !== undefined || tile.forceDirection !== undefined;
    };

    // CC2 track cells: the segments each holds (a cell the level lists none for lets nobody in). Empty without track cells.
    const railMasks = new Map<number, number>();
    for (let ry = 0; ry < height; ry++) {
      for (let rx = 0; rx < width; rx++) {
        if (ConfigRegistry.getTile(level.terrain[ry][rx]).railJunction === true) railMasks.set(ry * width + rx, 0);
      }
    }
    const railEntries = new Map<number, Direction>();
    for (const cell of level.railTracks ?? []) {
      const index = cell.y * width + cell.x;
      if (railMasks.has(index)) railMasks.set(index, cell.mask);
      railEntries.set(index, cell.entry ?? RAIL_DEFAULT_ENTRY);
    }

    // A CC3D level is built on the play of its movers (blocks and monsters stop slides, work buttons after the walls
    // the player opened): the walk reads them optimistically there, an over-approximation of what they can do.
    const readsMoversOptimistically = isConvertedCc3dLevel(level) && (level.entities.length > 0 || level.cloneLinks.length > 0);
    const rankBudget = { left: RANK_STEP_BUDGET };
    const meter = options.meter;

    /** Walks the level once from the start: what the greedy reach finds, with the doors opened in ranked order. */
    const walkReach = (forced: readonly string[], stepLimit: number): ReachOutcome => {
      const work = { spent: 0, limit: stepLimit };
      if (meter) meter.walks++;
      const decisions: DoorDecision[] = [];
      const simTerrain = level.terrain.map((row) => [...row]);
      for (const cell of poweredRelayCells) {
        const x = cell % width;
        const y = Math.floor(cell / width);
        simTerrain[y][x] = ConfigRegistry.getTile(simTerrain[y][x]).relayTwin ?? simTerrain[y][x];
      }
      if (dynamiteLevel) {
        for (const row of simTerrain) {
          for (let cx = 0; cx < row.length; cx++) {
            if (dynamiteBlastable(row[cx])) row[cx] = FLOOR_TILE_ID;
          }
        }
      }
      const simItems = level.items.map((row) => [...row]);
      if (dynamiteLevel) {
        for (const row of simItems) {
          for (let cx = 0; cx < row.length; cx++) {
            const id = row[cx];
            if (id && ConfigRegistry.getTile(id).hazard === 'bomb') row[cx] = null;
          }
        }
      }
      if (meter) meter.cells += 2 * width * height;
      const ownedKeys: Record<string, number> = {};
      let collectedChips = 0;
      let reachableExit = false;
      let exitTags = 0;
      // Set once the walk reaches a railroad sign: its holder ignores the tracks, and the sign is not tracked per state
      // (it protects from nothing), so from then on every track cell is taken as open floor (over-approximation).
      let railSignReached = false;
      const tracksBind = (): boolean => railMasks.size > 0 && !railSignReached;

      // Reachable blocks are counted per type, globally and not by position. What a block can do to a hazard
      // depends on its type: a dirt block fills water, an ice block melts fire and turns water into ice, a mirror
      // refuses water. A hazard is accepted when the stock can cover it on its own and nothing is spent: the walk
      // meets hazards in no particular order, so a running total would charge blocks to dead-end branches. This
      // over-approximates: one block may cover several hazards here.
      const blockStock = new Map<string, number>();
      const stockBlocks = (type: string, count: number): void => {
        blockStock.set(type, (blockStock.get(type) ?? 0) + count);
      };
      const demandOf = (use: BlockUse): Record<BlockUse, number> => ({ water: 0, fire: 0, melt: 0, other: 0, [use]: 1 });
      /**
       * Whether the stock covers one demand on its own. Water needs a block that fills it; fire needs an ice block
       * (which melts) and a separate filler (for the water left); a melt needs only the ice block, because the
       * player swims the water left; slime and bombs take any block. With fillers F, ice blocks M and all blocks T:
       * water + fire <= F, fire + melt <= M and water + 2 * fire + melt + other <= T.
       */
      const fillsWater = (type: string): boolean => {
        const def = ConfigRegistry.getEntityDef(type);
        return !def?.refusesHazards?.includes('water') && def?.waterTransformsTo !== 'water'; // an ice block fills water too
      };
      const meltsFire = (type: string): boolean => {
        const def = ConfigRegistry.getEntityDef(type);
        return !!def?.meltsInFireTo && !!def.destroyedByFire;
      };
      // A CC2 transmogrifier turns a block into its pair (dirt to ice and back) when it is pushed over one, so a block there
      // may do what either of the two does (an over-approximation: a block is counted with the union of the pair's uses).
      const swapsBlocks = level.terrain.some((row) => row.some((id) => ConfigRegistry.getTile(id).transmogrifyTable === 'cc2')) ||
        (underlays !== null && [...underlays.values()].some((id) => ConfigRegistry.getTile(id).transmogrifyTable === 'cc2'));
      const pairOf = (type: string): string | undefined => {
        if (!swapsBlocks) return undefined;
        const target = ConfigRegistry.getEntityDef(type)?.transmogrifiesToCc2;
        return target !== undefined && ConfigRegistry.getEntityDef(target)?.kind === 'block' ? target : undefined;
      };
      const covers = (next: Record<BlockUse, number>): boolean => {
        let fillers = 0;
        let melters = 0;
        let total = 0;
        for (const [type, count] of blockStock) {
          if (count <= 0) continue;
          const pair = pairOf(type);
          total += count;
          if (fillsWater(type) || (pair !== undefined && fillsWater(pair))) fillers += count;
          if (meltsFire(type) || (pair !== undefined && meltsFire(pair))) melters += count;
        }
        return !(
          next.water + next.fire > fillers ||
          next.fire + next.melt > melters ||
          next.water + 2 * next.fire + next.melt + next.other > total
        );
      };
      const affords = (use: BlockUse): boolean => covers(demandOf(use));
      /** Whether the stock covers the blocks one hazard needs; the running total of earlier hazards is not kept. */
      const trySpend = affords;
      /** The CC2 slime is cleared by the blocks it lists (a pair swapped by a transmogrifier counts too) without spending them. */
      const sweepsSlime = (tile: TileDefinition): boolean =>
        (tile.clearedByBlocks ?? (tile.sparedByBoots !== undefined ? [...blockStock.keys()] : [])).some(
          (type) => clearsHazard(tile, type) && ((blockStock.get(type) ?? 0) > 0 || (pairOf(type) !== undefined && (blockStock.get(pairOf(type)!) ?? 0) > 0))
        );
      // Fires an ice block melted into water. The terrain grid is shared by every boot state and stays fire
      // there: writing water would make the cell harder for a state holding fire boots.
      const meltedFires = new Set<string>();
      /**
       * Deals with an unprotected fire reached by a state: 'pass' when it can cross the cell now (swimming the
       * melt), 'floor' when the cell just became ground (replayed on the next pass), 'blocked' otherwise.
       */
      const settleFire = (fx: number, fy: number, boots: number): 'pass' | 'floor' | 'blocked' => {
        const key = `${fx},${fy}`;
        const swims = hasBoot(boots, swimProtection);
        if (meltedFires.has(key)) {
          if (swims) return 'pass';
          // A bootless state needs the water filled: upgrade the melt to a full fire demand (filler included).
          if (!affords('fire')) return 'blocked';
          meltedFires.delete(key);
          simTerrain[fy][fx] = FLOOR_TILE_ID;
          changed = true;
          return 'floor';
        }
        if (swims) {
          if (!trySpend('melt')) return 'blocked';
          meltedFires.add(key);
          changed = true;
          return 'pass';
        }
        if (!trySpend('fire')) return 'blocked';
        simTerrain[fy][fx] = FLOOR_TILE_ID;
        changed = true;
        return 'floor';
      };
      const uncollectedBlocks = new Map<string, string>(
        level.entities.filter((e) => blockTypes.has(e.type)).map((e) => [`${e.x},${e.y}`, e.type])
      );
      // A button-fed cloner only supplies blocks once the player can reach its button (signal-driven ones: applySignalSinks)
      const grantedCloneLinks = new Set<number>();

      const appliedKeyThieves = new Set<string>();

      // Pocket gates the walk has picked up. A pad may be set down on any cell the walk reaches, and the pads link only
      // with each other, so once gates and placed pads can make a pair the walk over-approximates: every reached cell
      // and every placed pad link with each other (see linkPocketPads). Kept across passes: the item is gone from the grid by then.
      let gateCount = 0;
      // Hurl stones the walk has picked up. A stone sets off a bomb it is thrown at, so once one is reachable every bomb
      // is taken as passable (an over-approximation: the throw needs a clear line, and a stone is used up by one throw).
      // Kept across passes: the item is gone from the grid by then.
      let stoneCount = 0;

      // Signal sinks fire without the player reaching a button: applied once, before the fixpoint.
      this.applySignalSinks(level, blockTypes, stockBlocks, simItems, simTerrain);
      // Monsters and blocks reach buttons and bombs the player may not: applied before the fixpoint, and again on every
      // pass of a CC3D level, where the walls the player opens widen the way of the movers (an over-approximation).
      this.applyMovingThingEffects(level, blockTypes, grantedCloneLinks, stockBlocks, simItems, simTerrain);

      // The terrain the last mover flood ran on; the first flood ran before the walk.
      let lastFloodTerrain = simTerrain.map((row) => row.join(',')).join(';');
      let changed = true;
      let passes = 0;

      while (changed && passes < MAX_FIXPOINT_PASSES) {
        changed = false;
        passes++;
        if (passes > 1 && readsMoversOptimistically) {
          // The flood reads the terrain only: it runs again when the terrain differs from the one it last saw.
          const signature = simTerrain.map((row) => row.join(',')).join(';');
          if (signature !== lastFloodTerrain) {
            const floodChanged = this.applyMovingThingEffects(level, blockTypes, grantedCloneLinks, stockBlocks, simItems, simTerrain);
            lastFloodTerrain = simTerrain.map((row) => row.join(',')).join(';');
            if (floodChanged) changed = true;
          }
        }
        if (stoneCount > 0) {
          for (const row of simItems) {
            for (let cx = 0; cx < row.length; cx++) {
              const cell = row[cx];
              if (cell && ConfigRegistry.getTile(cell).hazard === 'bomb') {
                row[cx] = null;
                changed = true;
              }
            }
          }
        }
        if (meter) {
          meter.passes++;
          // The visited grid of every mask, then the closedDoors scan of the whole grid.
          meter.cells += maskCount * width * height + width * height;
        }

        const visited = new Uint8Array(maskCount * width * height);
        const queue: QueuedCell[] = [];
        // A track cell is reached once per side it was entered by: the side decides which segments lead out.
        const trackSeen = new Set<string>();
        const enqueue = (x: number, y: number, boots: number, entry?: Direction): void => {
          const idx = (boots * height + y) * width + x;
          if (tracksBind() && railMasks.has(y * width + x)) {
            const trackKey = `${idx}:${entry ?? ''}`;
            if (trackSeen.has(trackKey)) return;
            trackSeen.add(trackKey);
            visited[idx] = 1;
            queue.push({ x, y, boots, entry });
            return;
          }
          if (!visited[idx]) {
            visited[idx] = 1;
            queue.push({ x, y, boots });
          }
        };

        /** Adds the block that lies on a cell to the stock, once. */
        const collectBlockAt = (cx: number, cy: number): void => {
          const bKey = `${cx},${cy}`;
          const blockHere = uncollectedBlocks.get(bKey);
          if (blockHere === undefined) return;
          uncollectedBlocks.delete(bKey);
          stockBlocks(blockHere, 1);
          changed = true;
        };

        /**
         * Picks up what lies on a cell. Chips, keys and blocks are shared by
         * every state; a boot only extends the mask of the state standing there,
         * and stays on the grid for the states that arrive without it.
         */
        const collectAt = (cx: number, cy: number, boots: number): number => {
          collectBlockAt(cx, cy);
          const item = simItems[cy][cx];
          if (!item) return boots;
          const itemDef = ConfigRegistry.getTile(item);
          if (itemDef.collectible === 'chip') {
            if (itemDef.countsAsChip !== false) collectedChips++;
            simItems[cy][cx] = null;
            changed = true;
          } else if (itemDef.collectible === 'key') {
            ownedKeys[item] = (ownedKeys[item] || 0) + 1;
            simItems[cy][cx] = null;
            changed = true;
          } else if (itemDef.collectible === 'gate') {
            gateCount++;
            simItems[cy][cx] = null;
            changed = true;
          } else if (itemDef.collectible === 'stone') {
            stoneCount++;
            simItems[cy][cx] = null;
            changed = true;
          } else if (itemDef.collectible === 'boot') {
            if (item === RAILROAD_SIGN_ITEM_ID && !railSignReached) {
              railSignReached = true;
              changed = true;
            }
            return boots | (bootBits.get(item) ?? NO_BOOTS);
          }
          return boots;
        };

        const deferredDoors = new Map<string, DeferredDoor>();
        const deferDoor = (x: number, y: number, keyId: string, boots: number): void => {
          const known = deferredDoors.get(`${x},${y}`);
          if (known) known.boots |= boots;
          else deferredDoors.set(`${x},${y}`, { x, y, keyId, boots });
        };
        // Consumed-key doors still closed, per key: while the keys held cover them all, no order can go wrong.
        const closedDoors: Record<string, number> = {};
        for (const row of simTerrain) {
          for (const id of row) {
            const door = ConfigRegistry.getTile(id);
            if (door.requiredKey && door.consumesKey) {
              closedDoors[door.requiredKey] = (closedDoors[door.requiredKey] || 0) + 1;
            }
          }
        }
        startPoints.forEach((point, startIndex) => {
          enqueue(point.x, point.y, tagOf(startIndex), railEntries.get(point.y * width + point.x));
        });

        /**
         * Links the pocket pads once the gates reached and the placed pads can make a pair: every reached cell may hold
         * a pad, so each such cell and each placed pad is reached with every boots state seen on any of them. Done
         * whenever the queue runs dry, so the order the cells were reached in does not matter. True when it queued states.
         */
        const linkPocketPads = (): boolean => {
          if (gateCount === 0 || gateCount + placedPads.length < MIN_POCKET_PADS) return false;
          const known = queue.length;
          const masks = new Set<number>();
          const locations = new Map<number, GridPoint>();
          for (let i = 0; i < known; i++) {
            masks.add(queue[i].boots);
            locations.set(queue[i].y * width + queue[i].x, queue[i]);
          }
          for (const pad of placedPads) locations.set(pad.y * width + pad.x, pad);
          for (const location of locations.values()) {
            for (const mask of masks) enqueue(location.x, location.y, mask);
          }
          return queue.length > known;
        };

        for (let head = 0; head < queue.length || linkPocketPads(); head++) {
          // A walk that outruns its step limit is cut off and discarded by the caller.
          if (++work.spent > work.limit) return { collectedChips, reachableExit, exitTags, decisions, steps: work.spent, aborted: true };
          if (meter) meter.cells++;
          const curr = queue[head];
          const currTile = ConfigRegistry.getTile(simTerrain[curr.y][curr.x]);

          const pickedUp = collectAt(curr.x, curr.y, curr.boots);
          if (pickedUp !== curr.boots) {
            // Same cell, now holding the boot: continue from that state instead
            enqueue(curr.x, curr.y, pickedUp, curr.entry);
            continue;
          }

          if (currTile.isLevelExit) {
            exitTags |= curr.boots & originMask;
            reachableExit = originMask === 0 || (exitTags & originMask) === originMask;
          }

          // A key thief the player can reach is assumed to be crossed once: the keys held then are gone.
          // Later passes carry the keys picked up since, which the same thief must not rob again.
          // A CC3D level is the exception: its security gates are walked round as often as crossed, and the walk
          // cannot tell a gate on the only way from one beside it, so it takes none as crossed (an over-approximation).
          if (currTile.stealsKeys && !tokenLevel && !isConvertedCc3dLevel(level) && !appliedKeyThieves.has(`${curr.x},${curr.y}`)) {
            appliedKeyThieves.add(`${curr.x},${curr.y}`);
            for (const keyId of Object.keys(ownedKeys)) {
              if (ownedKeys[keyId] > 0) {
                ownedKeys[keyId] = 0;
                changed = true;
              }
            }
          }

          // A reachable button lets the player set its tiles to the open state: closed
          // toggle walls open, lit flame jets go out (off jets stay off, so both are passable).
          if (currTile.buttonAction === 'toggle_walls') {
            this.openToggledTiles(simTerrain, (tile) => (tile.passableByPlayer ? undefined : tile.togglesTo), () => {
              changed = true;
            });
          }
          // A colour button opens the closed walls of its own channel only; the green button leaves them shut.
          const buttonChannel = channelOfButtonAction(currTile.buttonAction);
          if (buttonChannel) {
            this.openToggledTiles(
              simTerrain,
              (tile) => (tile.toggleChannel === buttonChannel && !tile.passableByPlayer ? tile.channelTogglesTo : undefined),
              () => {
                changed = true;
              }
            );
          }
          if (currTile.buttonAction === 'toggle_flames') {
            this.openToggledTiles(simTerrain, (tile) => (tile.hazard ? tile.flameTogglesTo : undefined), () => {
              changed = true;
            });
          }

          if (currTile.buttonAction === 'trigger_cloner') {
            level.cloneLinks.forEach((link, linkIdx) => {
              if (
                link.buttonX === curr.x &&
                link.buttonY === curr.y &&
                blockTypes.has(link.templateType) &&
                !grantedCloneLinks.has(linkIdx)
              ) {
                grantedCloneLinks.add(linkIdx);
                stockBlocks(link.templateType, CLONER_BLOCK_ALLOWANCE);
                changed = true;
              }
            });
          }

          if (currTile.isTeleporter) {
            for (const t of teleporters) {
              const exitTile = ConfigRegistry.getTile(simTerrain[t.y][t.x]);
              if (!exitTile.isTeleporter || exitTile.teleportGroup !== currTile.teleportGroup) continue;
              enqueue(t.x, t.y, curr.boots);
            }
          }

          // Standing on an unprotected force floor, the player cannot walk against it
          const pushedAgainst: Direction | null =
            currTile.slideType === 'force' &&
            !hasBoot(curr.boots, currTile.protectedByItem) &&
            currTile.forceDirection &&
            currTile.forceDirection !== 'RANDOM'
              ? OPPOSITE_DIRECTION[currTile.forceDirection]
              : null;

          for (const dir of ORDERED_DIRECTIONS) {
            if (dir === pushedAgainst) continue;
            const vec = DIRECTION_VECTORS[dir];
            const nx = curr.x + vec.dx;
            const ny = curr.y + vec.dy;
            if (nx < 0 || nx >= width || ny < 0 || ny >= height) {
              continue;
            }

            if (isEdgeBlocked(simTerrain, edgeMask, curr.x, curr.y, nx, ny, dir)) {
              continue;
            }

            // Tracks: the cell left lets the walker out only along a segment joining the side it came in by, and the cell
            // entered needs a segment on the side the walker arrives by. Any segment counts, switches included.
            if (tracksBind()) {
              const leaving = railMasks.get(curr.y * width + curr.x);
              if (leaving !== undefined && railExitRefused(leaving, curr.entry, dir)) continue;
              const entering = railMasks.get(ny * width + nx);
              if (entering !== undefined && !railTouchesSide(entering, OPPOSITE_DIRECTION[dir])) continue;
            }

            let nextTile = ConfigRegistry.getTile(simTerrain[ny][nx]);

            if (nextTile.revealsToOnTouch && nextTile.revealsToOnTouch !== simTerrain[ny][nx]) {
              simTerrain[ny][nx] = nextTile.revealsToOnTouch;
              nextTile = ConfigRegistry.getTile(simTerrain[ny][nx]);
              changed = true;
            }

            // A top that goes away under the step shows what it hides before the step is judged.
            if (nextTile.transformsToOnStep) {
              const hidden = hiddenUnder(level, simTerrain, nx, ny);
              if (hidden !== undefined) {
                simTerrain[ny][nx] = hidden;
                nextTile = ConfigRegistry.getTile(hidden);
                changed = true;
              }
            }

            if (nextTile.requiredKey) {
              const keyId = nextTile.requiredKey;
              if ((ownedKeys[keyId] || 0) > 0) {
                if (nextTile.consumesKey && (ownedKeys[keyId] || 0) < (closedDoors[keyId] || 0)) {
                  // Keys are scarce: a spent key cannot be taken back, so the door waits until nothing
                  // else progresses, then the most rewarding one opens (see below).
                  deferDoor(nx, ny, keyId, curr.boots);
                } else {
                  if (nextTile.consumesKey) ownedKeys[keyId]--;
                  closedDoors[keyId] = Math.max((closedDoors[keyId] || 0) - 1, 0);
                  const hidden = hiddenUnder(level, simTerrain, nx, ny);
                  simTerrain[ny][nx] = openedTerrain(level, simTerrain, nx, ny, nextTile);
                  changed = true;
                  if (hidden === undefined || isPlainGround(ConfigRegistry.getTile(hidden))) enqueue(nx, ny, curr.boots);
                }
              }
              continue;
            }

            if (nextTile.requiresAllChips) {
              if (collectedChips >= level.chipsRequired) {
                const hidden = hiddenUnder(level, simTerrain, nx, ny);
                simTerrain[ny][nx] = openedTerrain(level, simTerrain, nx, ny, nextTile);
                changed = true;
                if (hidden === undefined || isPlainGround(ConfigRegistry.getTile(hidden))) enqueue(nx, ny, curr.boots);
              }
              continue;
            }

            const gateCanOpen =
              emitterCount > 0 && nextTile.laserGateGroup !== undefined && receiverGroups.has(nextTile.laserGateGroup);
            // A hold door can be passed when blocks can hold down every plate of its colour.
            const holdDoorCanOpen =
              nextTile.holdDoorColor !== undefined && holdDoorOpenable.has(nextTile.holdDoorColor);
            if (!nextTile.passableByPlayer && !gateCanOpen && !holdDoorCanOpen) {
              continue;
            }
            // A sign of the other character is a wall, and dirt or gravel asks Melinda for her boots.
            if (characterBars(nextTile, characters, curr.boots, bootBits)) continue;

            // A barrier against a held item is passable here: the item can be put down
            // before it and fetched later, so reachability stays optimistic about it. That covers the no-signs
            // on the item layer too (forbiddenItem on an item tile): keys are tracked as a shared count and
            // boots only when they protect, and a held item can be dropped, so blocking is not sound.

            const nextBoots = bootsOnArrival(curr.boots, nextTile, simItems[ny][nx], bootBits, tokenLevel);
            // A fire an ice block melted is water in the engine: only flippers protect there, not fire boots.
            const meltedHere = nextTile.hazard === 'fire' && meltedFires.has(`${nx},${ny}`);
            const protectedHere = hasBoot(nextBoots, meltedHere ? swimProtection : protectionOf(nextTile));

            // A block pushed in turns water or slime into ground the player can cross.
            // Known limits of this optimistic count: blocks are tallied per type and not by position, and the
            // demands are not ordered. Water needs a filler (a dirt block, or an ice block, which turns the water
            // into ice; a mirror refuses it), slime swallows any block, and fire costs an ice block plus a filler,
            // after which the cell is plain ground. A state holding flippers only pays the ice block (melt then
            // swim); the cell is remembered as melted. Any other state that later needs it, fire boots included
            // (the cell is water by then), upgrades that melt to a full fire demand.
            // The melt is committed greedily as soon as a flippers-only state reaches a fire, so where fire boots and
            // flippers cannot be held together, a fire-boots crossing that skips the melt can be missed: the verdict is
            // then pessimistic (unreachable). A dirt block on fire neither burns nor puts it out. A slide that ends in
            // water, slime, fire or a bomb is replayed on the next pass once the blocks are spent.
            if ((nextTile.hazard === 'water' || nextTile.hazard === 'slime') && !protectedHere) {
              if ((nextTile.hazard === 'slime' && sweepsSlime(nextTile)) || trySpend(nextTile.hazard === 'water' ? 'water' : 'other')) {
                simTerrain[ny][nx] = FLOOR_TILE_ID;
                changed = true;
              } else {
                continue;
              }
            }

            // An ice block melts the fire. A state with flippers swims the water left; any other state needs a
            // second block to fill it, and the cell then becomes ground.
            if (nextTile.hazard === 'fire' && !protectedHere) {
              if (settleFire(nx, ny, nextBoots) !== 'pass') continue;
            }

            const nextItem = simItems[ny][nx];
            if (nextItem && ConfigRegistry.getTile(nextItem).hazard === 'bomb') {
              if (trySpend('other')) {
                simItems[ny][nx] = null;
                changed = true;
              } else {
                continue;
              }
            }

            // Ice carries the player to where the slide really ends; a force floor ends the slide on its cell
            const landedTile = ConfigRegistry.getTile(simTerrain[ny][nx]);
            if (landedTile.slideType && !hasBoot(nextBoots, landedTile.protectedByItem)) {
              // Ice may carry the player through a hold door or laser gate the walk treats as openable. The door may be shut at
              // that moment, so such a slide is judged twice: through the door, and bounced off it.
              const slideOpensLater = (tile: TileDefinition): boolean =>
                (tile.holdDoorColor !== undefined && holdDoorOpenable.has(tile.holdDoorColor)) ||
                (emitterCount > 0 && tile.laserGateGroup !== undefined && receiverGroups.has(tile.laserGateGroup));
              const firstSlide = simulateSlide(
                simTerrain,
                simItems,
                nx,
                ny,
                dir,
                nextBoots,
                hasBoot,
                bootBits,
                edgeMask,
                ownedKeys,
                collectedChips,
                level.chipsRequired,
                meltedFires,
                swimProtection,
                tokenLevel,
                slideOpensLater
              );
              const slides = [firstSlide];
              if (firstSlide.passedOpenable) {
                const closedSlide = simulateSlide(
                  simTerrain,
                  simItems,
                  nx,
                  ny,
                  dir,
                  nextBoots,
                  hasBoot,
                  bootBits,
                  edgeMask,
                  ownedKeys,
                  collectedChips,
                  level.chipsRequired,
                  meltedFires,
                  swimProtection,
                  tokenLevel
                );
                slides.push(closedSlide);
              }
              for (const slide of slides) {
                if (meter) meter.cells += slide.path.length;
                if (slide.fatal) {
                  // A slide that dies still pushes the block on its path into the hazard, so that block is one the player can
                  // use (read for CC3D levels only: they are built on that play).
                  if (readsMoversOptimistically) {
                    for (const cell of slide.path) collectBlockAt(cell.x, cell.y);
                  }
                  // A slide that ends in a hazard a block can deal with is replayed on the next pass.
                  const lethal = slide.lethal;
                  if (lethal) {
                    if (lethal.hazard === 'fire') {
                      settleFire(lethal.x, lethal.y, slide.boots);
                    } else if ((lethal.hazard === 'slime' && sweepsSlime(ConfigRegistry.getTile(simTerrain[lethal.y][lethal.x]))) || trySpend(lethal.hazard === 'water' ? 'water' : 'other')) {
                      if (lethal.hazard === 'bomb') simItems[lethal.y][lethal.x] = null;
                      else simTerrain[lethal.y][lethal.x] = FLOOR_TILE_ID;
                      changed = true;
                    }
                  }
                  continue;
                }
                for (const passed of slide.path) {
                  collectAt(passed.x, passed.y, slide.boots);
                }
                if (slide.opened) {
                  // Mirrors the engine: the slide opens the door or socket it reaches and stops there.
                  const { x: ox, y: oy, keyId } = slide.opened;
                  const openedTile = ConfigRegistry.getTile(simTerrain[oy][ox]);
                  // Reachability is not purely growing across passes: once a key is held, a slide that used to
                  // bounce off its door now ends on it.
                  if (
                    keyId !== undefined &&
                    openedTile.consumesKey &&
                    (ownedKeys[keyId] || 0) < (closedDoors[keyId] || 0)
                  ) {
                    // Same rule as walking onto a scarce-key door: the door waits until nothing else progresses.
                    deferDoor(ox, oy, keyId, slide.boots);
                    continue;
                  }
                  if (keyId !== undefined) {
                    if (openedTile.consumesKey) {
                      ownedKeys[keyId] = Math.max((ownedKeys[keyId] || 0) - 1, 0);
                      closedDoors[keyId] = Math.max((closedDoors[keyId] || 0) - 1, 0);
                    }
                  }
                  const hidden = hiddenUnder(level, simTerrain, ox, oy);
                  simTerrain[oy][ox] = openedTerrain(level, simTerrain, ox, oy, openedTile);
                  changed = true;
                  // As for a door opened on foot: the engine lets the player enter whatever the opening reveals
                  // (ice carries on, water kills), so only plain ground is entered here; the next pass judges the rest.
                  if (hidden !== undefined && !isPlainGround(ConfigRegistry.getTile(hidden))) continue;
                }
                // A level whose movers (blocks, monsters) can come to rest on the ice may stop a slide on any cell of its path.
                // The walk does not follow them, so it reads every ice cell of the path as a possible stop (an
                // over-approximation, read for CC3D levels only: they are built on that play).
                if (readsMoversOptimistically) {
                  for (const cell of slide.path) {
                    if (ConfigRegistry.getTile(simTerrain[cell.y][cell.x]).slideType === 'ice') enqueue(cell.x, cell.y, slide.boots);
                  }
                }
                enqueue(slide.end.x, slide.end.y, slide.boots);
                continue;
              }
              continue;
            }

            enqueue(nx, ny, nextBoots, OPPOSITE_DIRECTION[dir]);
          }
        }

        if (!changed && deferredDoors.size > 0) {
          if (meter) meter.cells += maskCount * width * height;
          const reached = new Uint8Array(width * height);
          for (let mask = 0; mask < maskCount; mask++) {
            for (let cell = 0; cell < width * height; cell++) {
              if (visited[mask * width * height + cell]) reached[cell] = 1;
            }
          }
          // The first decisions of a re-walk are forced and skip the ranking; the rest is ranked as ever.
          const forcedKey = decisions.length < forced.length ? forced[decisions.length] : undefined;
          let best: DeferredDoor;
          let ranked: string[];
          if (forcedKey !== undefined) {
            const forcedDoor = deferredDoors.get(forcedKey);
            // A forced door that is not waiting means this order leads somewhere else: nothing to report.
            if (!forcedDoor) return { collectedChips, reachableExit, exitTags, decisions, steps: work.spent, aborted: true };
            best = forcedDoor;
            ranked = [forcedKey];
          } else {
            const order = rankDoors([...deferredDoors.values()], {
              level,
              terrain: simTerrain,
              items: simItems,
              edgeMask,
              bootBits,
              hasBoot,
              ownedKeys,
              collectedChips,
              chipsRequired: level.chipsRequired,
              meltedFires,
              swimProtection,
              hasToken: tokenLevel,
              affords,
              clears: sweepsSlime,
              reached,
              budget: rankBudget,
              work,
              meter
            });
            // A ranking cut short by the limit is not a ranking: the walk is discarded.
            if (work.spent > work.limit) return { collectedChips, reachableExit, exitTags, decisions, steps: work.spent, aborted: true };
            best = order[0];
            ranked = order.map(doorKey);
          }
          decisions.push({ chosen: doorKey(best), ranked });
          const doorTile = ConfigRegistry.getTile(simTerrain[best.y][best.x]);
          ownedKeys[best.keyId]--;
          simTerrain[best.y][best.x] = openedTerrain(level, simTerrain, best.x, best.y, doorTile);
          changed = true;
        }
      }
      return { collectedChips, reachableExit, exitTags, decisions, steps: work.spent, aborted: false };
    };

    const misses = (walk: ReachOutcome): number =>
      (walk.collectedChips < level.chipsRequired ? 1 : 0) +
      (needsExit && exitCount > 0 && !walk.reachableExit ? 1 : 0);
    // Walk 0 is the greedy walk: when it finds everything, nothing else is tried and the verdict is unchanged.
    let reported = walkReach([], Number.POSITIVE_INFINITY);
    const wrongAndSearchable =
      misses(reported) > 0 && options.doorOrderSearch !== false && reported.decisions.some((d) => d.ranked.length > 1);
    if (wrongAndSearchable) {
      reported = this.searchDoorOrders(reported, walkReach, misses, options.doorOrderSearch ?? true);
    }
    const { collectedChips, reachableExit } = reported;

    // The simulator is a conservative model: a stored solution that wins in the real engine is
    // stronger evidence, so a reachability miss then only warns (the simulator is what is wrong).
    const chipsMissed = collectedChips < level.chipsRequired;
    const exitMissed = needsExit && exitCount > 0 && !reachableExit;
    const provenSolvable = (chipsMissed || exitMissed) && this.storedSolutionWins(level, solutionWins);
    const missSeverity = provenSolvable ? 'warning' : 'error';

    if (chipsMissed) {
      // A converted CC3D level asks for no chips at the exit, neither in CC3D nor in its play: with the exit reached,
      // a chip miss does not stop the level from being finished.
      const ungated = !provenSolvable && reachableExit && isConvertedCc3dLevel(level);
      issues.push({
        severity: ungated ? 'warning' : missSeverity,
        i18nKey: provenSolvable
          ? 'validator.issues.unreachable_chips_proven.label'
          : ungated
            ? UNGATED_CHIPS_ISSUE_KEY
            : 'validator.issues.unreachable_chips.label',
        params: { reachable: collectedChips, required: level.chipsRequired }
      });
    }

    // On a level with several players, name the ones whose flood never met an exit when others did.
    const strandedTags = tagCount > 0 && (reported.exitTags ?? 0) !== 0 && !reported.aborted ? originMask & ~(reported.exitTags ?? 0) : 0;
    if (exitMissed && strandedTags !== 0 && !provenSolvable) {
      startPoints.forEach((_, startIndex) => {
        if ((tagOf(startIndex) & strandedTags) !== 0) {
          issues.push({
            severity: 'error',
            i18nKey: 'validator.issues.player_unreachable_exit.label',
            params: { player: startIndex + 1 }
          });
        }
      });
    } else if (exitMissed) {
      issues.push({
        severity: missSeverity,
        i18nKey: provenSolvable
          ? 'validator.issues.unreachable_exit_proven.label'
          : 'validator.issues.unreachable_exit.label'
      });
    }

    const hasErrors = issues.some((i) => i.severity === 'error');
    return {
      valid: !hasErrors,
      issues,
      stats: {
        chipsPlaced,
        chipsRequired: level.chipsRequired,
        exitCount,
        reachableChips: collectedChips,
        reachableExit,
        targetCount
      }
    };
  }

  /** One bit per boot type of the tile config, in a stable order. */
  private static buildBootBits(characters: readonly PlayerCharacter[] = [DEFAULT_PLAYER_CHARACTER]): Map<string, number> {
    return buildBootBits(characters);
  }

  /**
   * Applies the signal sinks that act on what the walk counts, as if the network had fired them. Same soundness
   * stance as the signal-driven hold doors: the sink is assumed to fire, whether or not the network ever does.
   * A clone machine holding a block grants the cloner allowance of that block type. A shot launcher removes every
   * bomb on the ray from its cell in its facing direction to the map edge, ignoring obstacles (an
   * over-approximation). A launcher is a terrain tile of its own, so no swivel can turn it: one direction.
   * A flip sink on a closed wall opens it (the green button's predicate: a tile the player cannot enter that has an
   * other form), so a wired wall with no green button is not reported unreachable. A rail switch is passable on both
   * forms and needs nothing. A wired flip tile (a purple wall, a wired flame jet) opens the same way, to its walkable
   * and harmless form.
   */
  private static applySignalSinks(
    level: CompiledLevel,
    blockTypes: ReadonlySet<string>,
    stockBlocks: (type: string, count: number) => void,
    simItems: (string | null)[][],
    simTerrain: string[][]
  ): void {
    const spec = level.ruleset !== 'lynx' && level.ruleset !== 'cc3d' ? compileSignalSpec(level, registryTileLookup) : undefined;
    if (spec === undefined) return;
    const width = level.terrain[0]?.length ?? 0;
    if (width === 0) return;
    const underlays = underlayMap(level);
    for (const node of spec.nodes) {
      if (node.kind !== 'sink' || node.fires === undefined) continue;
      const x = node.cell % width;
      const y = Math.floor(node.cell / width);
      if (node.fires === 'flip') {
        const tile = ConfigRegistry.getTile(simTerrain[y][x]);
        if (!tile.passableByPlayer && tile.togglesTo !== undefined) simTerrain[y][x] = tile.togglesTo;
        continue;
      }
      if (node.fires === 'flip_edges') {
        // A wired flip tile (a purple wall, a lit wired flame jet) changes on every change of its input: the walk reads
        // it in its walkable, harmless form whenever it has one.
        const tile = ConfigRegistry.getTile(simTerrain[y][x]);
        const other = tile.wireTogglesTo === undefined ? undefined : ConfigRegistry.getTile(tile.wireTogglesTo);
        if (other !== undefined && (!tile.passableByPlayer || tile.hazard !== undefined) && other.passableByPlayer && other.hazard === undefined) {
          simTerrain[y][x] = other.id;
        }
        continue;
      }
      if (node.fires === 'cloner') {
        const held = level.entities.find((e) => e.x === x && e.y === y && blockTypes.has(e.type));
        if (held) stockBlocks(held.type, CLONER_BLOCK_ALLOWANCE);
        continue;
      }
      const hiddenId = underlays?.get(node.cell);
      const launcher =
        ConfigRegistry.getTile(level.terrain[y][x]).shotLauncher ??
        (hiddenId === undefined ? undefined : ConfigRegistry.getTile(hiddenId).shotLauncher);
      if (!launcher) continue;
      const vec = DIRECTION_VECTORS[launcher.dir];
      for (let cx = x + vec.dx, cy = y + vec.dy; simItems[cy]?.[cx] !== undefined; cx += vec.dx, cy += vec.dy) {
        const item = simItems[cy][cx];
        if (item && ConfigRegistry.getTile(item).hazard === 'bomb') simItems[cy][cx] = null;
      }
    }
  }

  /**
   * Cells monsters and blocks can reach from their start cells. The flood follows each actor's tile passability
   * and the map bounds, and ignores timing, other actors and pushing. What stands on such a cell is taken as
   * triggered: a green button opens the closed toggle walls, a colour button the closed walls of its channel, a
   * flame button puts the flame jets out, a red button grants its block cloner, and a bomb is set off. A monster that
   * does not press plates (pressesPlates false) still sets off bombs but works no button. A monster enters the turtles
   * and the fire its definition lets it, and the flood is repeated while the buttons it presses open more walls.
   * Returns true when the call changed the terrain, the items or the cloner stock.
   * Accepted over-approximations: the flood walks past bombs, and a block used up on a bomb keeps flooding.
   * A ghost sets off no bomb in play, yet the flood removes the bombs it reaches: that can only turn a level the
   * walk finds winnable into a false winnable, never the reverse.
   * The player need not reach those cells, so this runs before the reach walk and never makes a reachable
   * exit unreachable.
   */
  private static applyMovingThingEffects(
    level: CompiledLevel,
    blockTypes: ReadonlySet<string>,
    grantedCloneLinks: Set<number>,
    stockBlocks: (type: string, count: number) => void,
    simItems: (string | null)[][],
    simTerrain: string[][]
  ): boolean {
    const width = simTerrain[0]?.length ?? 0;
    if (width === 0) return false;
    const possibleCharacters = possibleCharactersOf(level);
    const tally = { changed: false };
    // CC2 engine: a mirror opens a door of its colour only when a key of that colour lies on the map for it to pick up.
    const keysOnMap = new Set<string>();
    if (level.cc2 !== undefined) for (const row of level.items) for (const item of row) if (item !== null) keysOnMap.add(item);
    // Walls a button opens let the movers go further, so the flood is repeated until a round opens nothing new.
    for (let round = 0; round < MOVER_FLOOD_MAX_ROUNDS; round++) {
      if (!this.floodMovingThings(level, blockTypes, grantedCloneLinks, stockBlocks, simItems, simTerrain, possibleCharacters, keysOnMap, tally)) break;
    }
    return tally.changed;
  }

  /**
   * One flood of applyMovingThingEffects. True when it opened terrain, which can widen the next flood.
   */
  private static floodMovingThings(
    level: CompiledLevel,
    blockTypes: ReadonlySet<string>,
    grantedCloneLinks: Set<number>,
    stockBlocks: (type: string, count: number) => void,
    simItems: (string | null)[][],
    simTerrain: string[][],
    possibleCharacters: readonly PlayerCharacter[],
    keysOnMap: ReadonlySet<string>,
    tally: { changed: boolean }
  ): boolean {
    const height = simTerrain.length;
    const width = simTerrain[0]?.length ?? 0;
    if (width === 0) return false;
    const reached = new Uint8Array(width * height);
    const pressed = new Uint8Array(width * height);
    // Thin walls stop movers as they stop the player (a ghost passes solid tiles but still obeys edges, as in the engine).
    const edgeMask = cellEdgeMask(level);
    let terrainChanged = false;
    for (const entity of level.entities) {
      const def = ConfigRegistry.getEntityDef(entity.type);
      const kind = def?.kind;
      if (kind !== 'monster' && kind !== 'block') continue;
      const pressesButtons = !(kind === 'monster' && def?.pressesPlates === false);
      if (entity.x < 0 || entity.y < 0 || entity.x >= width || entity.y >= height) continue;
      const seen = new Uint8Array(width * height);
      const queue: GridPoint[] = [{ x: entity.x, y: entity.y }];
      seen[entity.y * width + entity.x] = 1;
      // Doors a mirror player opens on its way: they stay open for the player who follows.
      const mirrorOpened: GridPoint[] = [];
      for (let head = 0; head < queue.length; head++) {
        const { x, y } = queue[head];
        reached[y * width + x] = 1;
        if (pressesButtons) pressed[y * width + x] = 1;
        for (const dir of ORDERED_DIRECTIONS) {
          const nx = x + DIRECTION_VECTORS[dir].dx;
          const ny = y + DIRECTION_VECTORS[dir].dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height || seen[ny * width + nx]) continue;
          // The flood reads edges with the player's rule on purpose (swivels open everywhere): optimistic, it never hides a press.
          if (!(kind === 'monster' && def?.ignoresCellEdges === true) && isEdgeBlocked(simTerrain, edgeMask, x, y, nx, ny, dir)) continue;
          const destId = simTerrain[ny][nx];
          const dest = ConfigRegistry.getTile(destId);
          // A monster that walks through solid tiles (a ghost) reaches every cell but the ones it is barred from.
          const ghostly =
            kind === 'monster' &&
            def?.passesSolidTiles === true &&
            def.blockedByTiles?.includes(destId) !== true &&
            (dest.hazard === undefined || def.blockedByHazards?.includes(dest.hazard) !== true);
          // A mirror player walks the terrain its character walks (doors of its key colour open to it): the flood
          // reads every tile the player may enter as open, an over-approximation that never turns a level unwinnable.
          const mirrored = def?.mirrorsCharacter !== undefined && possibleCharacters.includes(def.mirrorsCharacter) && (dest.passableByPlayer || (dest.requiredKey === def.mirrorKey && (level.cc2 === undefined || keysOnMap.has(def.mirrorKey as string))));
          // A fish gate is read as open to a monster or a block (an over-approximation: it opens once the chips are in).
          const opensToMovers = dest.fishGate === true;
          // A monster may also enter what its definition passes: the turtles, the fire it is immune to, the tiles it names.
          const entersByDefinition =
            kind === 'monster' &&
            (def?.passesTiles?.includes(destId) === true ||
              (def?.entersTurtles === true && destId === TURTLE_TILE_ID) ||
              (dest.hazard === 'fire' && def?.immuneToFire === true));
          // An ice block of the CC3D crosses the tiles its definition names (the thieves) although blocks are refused there.
          const blockCrosses = kind === 'block' && def?.slidesOverTiles?.includes(destId) === true;
          if (kind === 'monster' ? !(dest.passableByMonster || ghostly || mirrored || opensToMovers || entersByDefinition) : dest.passableByBlock !== true && !opensToMovers && !blockCrosses) continue;
          if (mirrored && dest.requiredKey !== undefined) mirrorOpened.push({ x: nx, y: ny });
          seen[ny * width + nx] = 1;
          queue.push({ x: nx, y: ny });
        }
      }
      for (const door of mirrorOpened) {
        simTerrain[door.y][door.x] = ConfigRegistry.getTile(simTerrain[door.y][door.x]).transformsToOnUnlock || FLOOR_TILE_ID;
        terrainChanged = true;
        tally.changed = true;
      }
    }
    let opensToggleWalls = false;
    let opensFlames = false;
    const opensChannels = new Set<ChannelColor>();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!reached[y * width + x]) continue;
        const action = pressed[y * width + x] ? ConfigRegistry.getTile(simTerrain[y][x]).buttonAction : undefined;
        if (action === 'toggle_walls') opensToggleWalls = true;
        if (action === 'toggle_flames') opensFlames = true;
        const channel = channelOfButtonAction(action);
        if (channel !== undefined) opensChannels.add(channel);
        if (action === 'trigger_cloner') {
          level.cloneLinks.forEach((link, linkIdx) => {
            if (link.buttonX !== x || link.buttonY !== y || !blockTypes.has(link.templateType) || grantedCloneLinks.has(linkIdx)) return;
            grantedCloneLinks.add(linkIdx);
            stockBlocks(link.templateType, CLONER_BLOCK_ALLOWANCE);
            tally.changed = true;
          });
        }
        const item = simItems[y][x];
        if (item && ConfigRegistry.getTile(item).hazard === 'bomb') {
          simItems[y][x] = null;
          tally.changed = true;
        }
      }
    }
    const noteChange = (): void => {
      terrainChanged = true;
      tally.changed = true;
    };
    if (opensToggleWalls) {
      this.openToggledTiles(simTerrain, (tile) => (tile.passableByPlayer ? undefined : tile.togglesTo), noteChange);
    }
    // A colour button a mover works opens the closed walls of its own channel, as when the player works it.
    for (const channel of opensChannels) {
      this.openToggledTiles(
        simTerrain,
        (tile) => (tile.toggleChannel === channel && !tile.passableByPlayer ? tile.channelTogglesTo : undefined),
        noteChange
      );
    }
    if (opensFlames) {
      this.openToggledTiles(simTerrain, (tile) => (tile.hazard ? tile.flameTogglesTo : undefined), noteChange);
    }
    return terrainChanged;
  }

  /**
   * Colours whose hold doors the player can pass, as far as the level can tell: the colour has at least one
   * plate and at least as many things that can lie on a plate for good (blocks, monsters that press plates,
   * a cloned block) as it has plates. Walking monsters count as pressers (they press a plate when they stand on
   * it; only flying ones do not), which makes the "door not openable" warning deliberately more optimistic. The player cannot hold a plate and walk through the door too, except
   * when a plate of the colour touches a door of the colour: the player opens the door from the plate, steps
   * in, and the door shuts on the occupant, who may leave. Then the player counts as one presser.
   * A colour whose doors a signal sink drives is treated as openable. This is an optimistic heuristic: the
   * signal network may never open that door. The block solver bails on signal levels, so nothing checks it further.
   * Signal sinks that fire a clone machine or a shot launcher get the same stance in the reach walk (applySignalSinks).
   */
  private static openableHoldDoorColors(level: CompiledLevel): Set<ChannelColor> {
    const platesByColor = new Map<ChannelColor, number>();
    const doorColors = new Set<ChannelColor>();
    const adjacentColors = new Set<ChannelColor>();
    const underlays = underlayMap(level);
    const width = level.terrain[0]?.length ?? 0;
    level.terrain.forEach((row, y) => {
      row.forEach((id, x) => {
        // A plate or a door hidden under a removable top counts like one in plain sight.
        const hiddenId = underlays?.get(y * width + x);
        const hidden = hiddenId === undefined ? undefined : ConfigRegistry.getTile(hiddenId);
        for (const tile of hidden ? [ConfigRegistry.getTile(id), hidden] : [ConfigRegistry.getTile(id)]) {
          if (tile.plateColor !== undefined) platesByColor.set(tile.plateColor, (platesByColor.get(tile.plateColor) ?? 0) + 1);
          if (tile.holdDoorColor === undefined) continue;
          doorColors.add(tile.holdDoorColor);
          for (const dir of ORDERED_DIRECTIONS) {
            const vec = DIRECTION_VECTORS[dir];
            const neighbour = level.terrain[y + vec.dy]?.[x + vec.dx];
            if (neighbour !== undefined && ConfigRegistry.getTile(neighbour).plateColor === tile.holdDoorColor) {
              adjacentColors.add(tile.holdDoorColor);
            }
          }
        }
      });
    });
    const openable = new Set<ChannelColor>();
    // A colour whose doors a signal drives counts as openable: the signals open them, not plates.
    for (const color of signalDrivenColors(level)) if (doorColors.has(color)) openable.add(color);
    for (const color of doorColors) {
      const plates = platesByColor.get(color) ?? 0;
      if (plates === 0) continue;
      let pressers = 0;
      for (const entity of level.entities) {
        const kind = ConfigRegistry.getEntityDef(entity.type)?.kind;
        if (kind !== undefined && entityPressesPlate(entity.type, kind, color)) pressers++;
      }
      for (const link of level.cloneLinks) {
        if (ConfigRegistry.getEntityDef(link.templateType)?.kind === 'block' && entityPressesPlate(link.templateType, 'block', color)) {
          pressers += CLONER_BLOCK_ALLOWANCE;
        }
      }
      const playerPresses = adjacentColors.has(color) ? 1 : 0;
      if (pressers + playerPresses >= plates) openable.add(color);
    }
    return openable;
  }

  /** Replaces every tile for which `target` names a terrain, reporting each change. */
  private static openToggledTiles(
    simTerrain: string[][],
    target: (tile: TileDefinition) => string | undefined,
    onChange: () => void
  ): void {
    for (let ty = 0; ty < simTerrain.length; ty++) {
      for (let tx = 0; tx < simTerrain[ty].length; tx++) {
        const next = target(ConfigRegistry.getTile(simTerrain[ty][tx]));
        if (next && next !== simTerrain[ty][tx]) {
          simTerrain[ty][tx] = next;
          onChange();
        }
      }
    }
  }

  /** Retries the reach walk with other orders for the scarce-key doors, see `searchDoorOrders` in doorOrderSearch. */
  private static searchDoorOrders(
    walk0: ReachOutcome,
    walkReach: (forced: readonly string[], stepLimit: number) => ReachOutcome,
    misses: (walk: ReachOutcome) => number,
    mode: DoorOrderSearchMode
  ): ReachOutcome {
    return searchDoorOrders(walk0, walkReach, misses, mode);
  }

  /** Whether the level's stored solution replays to a win in the real engine. */
  private static storedSolutionWins(level: CompiledLevel, solutionWins?: SolutionWins): boolean {
    if (!level.solution || !solutionWins) return false;
    try {
      return solutionWins(level);
    } catch {
      return false;
    }
  }

}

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
  CELL_EDGE_BITS,
  CELL_EDGE_SIDE_ORDER,
  CC2_ID_PREFIX,
  CC2_UNIMPLEMENTED_SOURCE,
  FIRE_LAUNCHERS_ACTION,
  SIGNAL_LINKS_PER_CELL_MAX,
  EXTRA_PLAYERS_MAX,
  STATIONARY_PATTERN,
  SUNK_BLOCK_TILE_ID
} from '../core/coreConstants';
import {
  isDirection,
  isFiniteNumber,
  isInBounds,
  isPlayerCharacter,
  isRecord
} from './configValidationShared';
import { findLaserConfigErrors } from './tileMechanicsValidation';
import { isWiredDevice } from './tileFormatValidation';
import { isRemovableTop } from '../core/Underlays';
import { normalizeSignalLinks } from '../core/signalLinks';
import { formatSignalPort, parseSignalPort } from '../core/signalPorts';
import { compareCodeUnits } from '../core/compareCodeUnits';
import { isLevelSeed } from '../core/levelSeed';
import { ORDERED_DIRECTIONS } from './constants';
import { CELL_EDGE_CANOPY_BIT, RAIL_DEFAULT_ENTRY, RAIL_JUNCTION_TILE_ID, RAIL_TRACK_COUNT, RAIL_TRACK_MASK_ALL } from '../core/coreConstants';
import {
  BlockBudget,
  CampaignConfig,
  Cc2LevelData,
  CellEdge,
  ExtraPlayerStart,
  CellHint,
  RailTrackCell,
  CellUnderlay,
  CompiledLevel,
  DatFormatConfig,
  Direction,
  EntityDefinition,
  GameConfig,
  GridConfig,
  LauncherLink,
  LevelTextConfig,
  PlaytestConfig,
  Ruleset,
  SignalLink,
  TileDefinition,
  WinRule
} from '../core/types';

export { isDirection, isFiniteNumber, isInBounds, isPlayerCharacter, isRecord } from './configValidationShared';

export {
  findBlockPuzzleConfigErrors,
  findTwsReplayConfigErrors,
  findImportZipConfigErrors,
  findImportDatSetConfigErrors,
  findTouchConfigErrors,
  findGamepadConfigErrors,
  findCampaignGuardConfigErrors,
  findAudioConfigErrors
} from './sectionConfigValidation';

export {
  findSwivelConfigErrors,
  findCharacterItemConfigErrors,
  findRailConfigErrors,
  findLaserConfigErrors,
  findColorChannelConfigErrors,
  findTurretConfigErrors,
  findFacingTurnConfigErrors,
  findSignalConfigErrors,
  findPushArrowConfigErrors,
  findChainPushConfigErrors,
  findShotConfigErrors,
  findDroppedActorConfigErrors,
  findSteeringConfigErrors,
  findMonsterBehaviourConfigErrors
} from './tileMechanicsValidation';

export {
  findSlowTimeConfigErrors,
  findSpeedBootsConfigErrors,
  findTransmogrifierConfigErrors,
  findPullBootsConfigErrors,
  findChargeConfigErrors,
  findGateConfigErrors,
  findFishGateAndExitErrors,
  findFormat14ConfigErrors,
  findFormat15ConfigErrors,
  findFormat16ConfigErrors,
  findFormat17ConfigErrors,
  findRelayPadConfigErrors,
  findCc2CharacterConfigErrors,
  findWiredDeviceConfigErrors,
  findEyeBootsConfigErrors,
  type TransmogrifierConfigErrors,
  type Format14ConfigErrors,
  type Format15ConfigErrors
} from './tileFormatValidation';

/**
 * Problems in the campaign chapter list: every chapter needs a unique id, title
 * and subtitle keys, and at least one level; a level may sit in one chapter
 * only, and must exist among the campaign levels.
 */
export function findCampaignConfigErrors(campaign: CampaignConfig, levelIds: readonly string[]): string[] {
  const errors: string[] = [];
  if (!Array.isArray(campaign.chapters)) return ['chapters: expected a list'];
  const known = new Set(levelIds);
  const chapterIds = new Set<string>();
  const placedIn = new Map<string, string>();
  campaign.chapters.forEach((chapter, index) => {
    const label = `chapters[${index}]`;
    if (typeof chapter.id !== 'string' || chapter.id === '') errors.push(`${label}: id must be a non-empty string`);
    else if (chapterIds.has(chapter.id)) errors.push(`${label}: duplicate id ${chapter.id}`);
    else chapterIds.add(chapter.id);
    for (const field of ['titleKey', 'subtitleKey'] as const) {
      if (typeof chapter[field] !== 'string' || chapter[field] === '') errors.push(`${label}: ${field} must be a non-empty string`);
    }
    if (!Array.isArray(chapter.levels) || chapter.levels.length === 0) {
      errors.push(`${label}: levels must be a non-empty list`);
      return;
    }
    for (const id of chapter.levels) {
      if (!known.has(id)) errors.push(`${label}: unknown level ${String(id)}`);
      const first = placedIn.get(id);
      if (first !== undefined) errors.push(`${label}: level ${id} is already in ${first}`);
      else placedIn.set(id, String(chapter.id));
    }
  });
  return errors;
}

/**
 * Problems in an optional built-in pack (and in the pilot test levels): every level id carries the pack prefix, is
 * unique, and is not among the other ids given; the chapters follow the campaign chapter rules over these level ids.
 */
export function findPilotConfigErrors(
  levels: ReadonlyArray<{ id: string }>,
  chapters: CampaignConfig,
  campaignLevelIds: readonly string[],
  idPrefix: string
): string[] {
  const errors: string[] = [];
  if (!Array.isArray(levels)) return ['levels: expected a list'];
  const campaignIds = new Set(campaignLevelIds);
  const seen = new Set<string>();
  levels.forEach((level, index) => {
    const label = `levels[${index}]`;
    if (typeof level.id !== 'string' || !level.id.startsWith(idPrefix)) errors.push(`${label}: id must start with ${idPrefix}`);
    else if (campaignIds.has(level.id)) errors.push(`${label}: id ${level.id} is a campaign level`);
    if (seen.has(level.id)) errors.push(`${label}: duplicate id ${level.id}`);
    seen.add(level.id);
  });
  errors.push(...findCampaignConfigErrors(chapters, levels.map((level) => level.id)));
  return errors;
}

/**
 * Raised when a fetched configuration file is missing or does not match the
 * shape the engine relies on. The message carries the file name only, the UI
 * maps it to a localized error screen.
 */
export class ConfigLoadError extends Error {
  constructor(public readonly source: string, detail: string) {
    super(`${source}: ${detail}`);
    this.name = 'ConfigLoadError';
  }
}

/** Why a level was refused: its player start (or its size), or content that cannot be read at all. */
export type InvalidLevelKind = 'start' | 'unreadable';

/**
 * Raised when a level blueprint (built-in, imported or stored) cannot be
 * compiled into a playable level.
 */
export class InvalidLevelError extends Error {
  constructor(
    public readonly levelId: string,
    detail: string,
    public readonly kind: InvalidLevelKind = 'start'
  ) {
    super(`${levelId}: ${detail}`);
    this.name = 'InvalidLevelError';
  }
}

/** Thrown when a JSON import holds more levels than `import.maxLevels` allows. */
export class ImportLimitError extends Error {
  constructor(public readonly max: number) {
    super(`import holds more than ${max} levels`);
    this.name = 'ImportLimitError';
  }
}

/**
 * Checks that every listed top-level key exists on a parsed config object.
 * Only presence is checked: the goal is a clear failure at load time instead
 * of an undefined access deep inside the game loop.
 */
export function assertConfigShape(
  source: string,
  value: unknown,
  requiredKeys: readonly string[]
): void {
  if (!isRecord(value)) {
    throw new ConfigLoadError(source, 'not an object');
  }
  const missing = requiredKeys.filter((key) => !(key in value));
  if (missing.length > 0) {
    throw new ConfigLoadError(source, `missing keys ${missing.join(', ')}`);
  }
}

/** Whether `value` is a whole number of at least `min`. */
function isIntegerAtLeast(value: unknown, min: number): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
}

/** Whether `value` is a finite number in [0, 1]. */
function isUnitShare(value: unknown): boolean {
  return isFiniteNumber(value) && value >= 0 && value <= 1;
}

/** Smallest value of the endless dialog's start level bound: level 1 must stay reachable. */
const MIN_START_LEVEL_BOUND = 1;
const MIN_FALLBACK_CANDIDATES = 0;
/** Zero turns the endless piece cooldown off. */
const MIN_COOLDOWN_ATTEMPTS = 0;
const MIN_POSITIVE_STEP = 1;

/** Keys of the level text limits, each one a whole number of at least one. */
const LEVEL_TEXT_LIMIT_KEYS: ReadonlyArray<keyof LevelTextConfig> = [
  'titleMaxLength',
  'hintMaxLength',
  'authorMaxLength',
  'passwordMaxLength',
  'solutionMaxLength',
  'themeMaxLength',
  'keyMaxLength',
  'idMaxLength'
];

const PLAYTEST_COUNT_KEYS: ReadonlyArray<keyof PlaytestConfig> = [
  'maxSessions',
  'maxTraceLength',
  'maxDeathsPerSession',
  'maxStoredBytes',
  'noteMaxLength',
  'ratingMin'
];

/**
 * Checks the endless and procedural tunables that code relies on as whole
 * numbers or unit shares. Empty when all is well; each entry names the offending key.
 */
export function findGameTunableErrors(game: GameConfig): string[] {
  const errors: string[] = [];
  if (!isIntegerAtLeast(game.endlessUi?.maxStartLevel, MIN_START_LEVEL_BOUND)) {
    errors.push(`endlessUi.maxStartLevel: expected a whole number of at least ${MIN_START_LEVEL_BOUND}`);
  }
  if (typeof game.storage?.onboardingSeenKey !== 'string' || game.storage.onboardingSeenKey.length === 0) {
    errors.push('storage.onboardingSeenKey: expected a non-empty string');
  }
  if (typeof game.storage?.tutorialNoticeSeenKey !== 'string' || game.storage.tutorialNoticeSeenKey.length === 0) {
    errors.push('storage.tutorialNoticeSeenKey: expected a non-empty string');
  }
  if (typeof game.storage?.lastSaveDestinationKey !== 'string' || game.storage.lastSaveDestinationKey.length === 0) {
    errors.push('storage.lastSaveDestinationKey: expected a non-empty string');
  }
  if (typeof game.storage?.editorSectionsKey !== 'string' || game.storage.editorSectionsKey.length === 0) {
    errors.push('storage.editorSectionsKey: expected a non-empty string');
  }
  for (const key of ['authorMaxLength', 'descriptionMaxLength'] as const) {
    if (!isIntegerAtLeast(game.packMetadata?.[key], MIN_POSITIVE_STEP)) {
      errors.push(`packMetadata.${key}: expected a whole number of at least ${MIN_POSITIVE_STEP}`);
    }
  }
  for (const key of ['playtestEnabledKey', 'playtestSessionsKey'] as const) {
    if (typeof game.storage?.[key] !== 'string' || game.storage[key].length === 0) {
      errors.push(`storage.${key}: expected a non-empty string`);
    }
  }
  for (const key of PLAYTEST_COUNT_KEYS) {
    if (!isIntegerAtLeast(game.playtest?.[key], MIN_POSITIVE_STEP)) {
      errors.push(`playtest.${key}: expected a whole number of at least ${MIN_POSITIVE_STEP}`);
    }
  }
  if (
    isIntegerAtLeast(game.playtest?.ratingMin, MIN_POSITIVE_STEP) &&
    (!isIntegerAtLeast(game.playtest?.ratingMax, MIN_POSITIVE_STEP) || game.playtest.ratingMax <= game.playtest.ratingMin)
  ) {
    errors.push('playtest.ratingMax: expected a whole number above ratingMin');
  }
  for (const key of LEVEL_TEXT_LIMIT_KEYS) {
    if (!isIntegerAtLeast(game.levelText?.[key], MIN_POSITIVE_STEP)) {
      errors.push(`levelText.${key}: expected a whole number of at least ${MIN_POSITIVE_STEP}`);
    }
  }
  for (const key of ['maxLinkChars', 'maxDecodedBytes'] as const) {
    if (!isIntegerAtLeast(game.share?.[key], MIN_POSITIVE_STEP)) {
      errors.push(`share.${key}: expected a whole number of at least ${MIN_POSITIVE_STEP}`);
    }
  }
  const minLevelSize = game.grid?.minLevelSize;
  const maxLevelSize = game.grid?.maxLevelSize;
  if (!isIntegerAtLeast(minLevelSize, MIN_POSITIVE_STEP)) {
    errors.push(`grid.minLevelSize: expected a whole number of at least ${MIN_POSITIVE_STEP}`);
  }
  if (!isIntegerAtLeast(maxLevelSize, MIN_POSITIVE_STEP)) {
    errors.push(`grid.maxLevelSize: expected a whole number of at least ${MIN_POSITIVE_STEP}`);
  } else if (isIntegerAtLeast(minLevelSize, MIN_POSITIVE_STEP) && maxLevelSize < (minLevelSize as number)) {
    errors.push('grid.maxLevelSize: expected a whole number at least minLevelSize');
  }
  if (game.procedural) {
    const proc = game.procedural;
    if (!isIntegerAtLeast(proc.scoring?.fallbackCandidates, MIN_FALLBACK_CANDIDATES)) {
      errors.push(`procedural.scoring.fallbackCandidates: expected a whole number of at least ${MIN_FALLBACK_CANDIDATES}`);
    }
    if (!isIntegerAtLeast(proc.endless?.cooldownAttemptsPerTier, MIN_COOLDOWN_ATTEMPTS)) {
      errors.push(`procedural.endless.cooldownAttemptsPerTier: expected a whole number of at least ${MIN_COOLDOWN_ATTEMPTS}`);
    }
    const positiveSteps: Array<[string, unknown]> = [
      ['procedural.levelsPerExtraPiece', proc.levelsPerExtraPiece],
      ['procedural.endless.levelsPerExtraPiece', proc.endless?.levelsPerExtraPiece],
      ['procedural.endless.levelsPerExtraMotif', proc.endless?.levelsPerExtraMotif],
      ['procedural.endless.levelsPerExtraTier', proc.endless?.levelsPerExtraTier],
      ['procedural.endless.attemptsPerDroppedPiece', proc.endless?.attemptsPerDroppedPiece],
      ['procedural.hub.attemptsPerDroppedPiece', proc.hub?.attemptsPerDroppedPiece]
    ];
    for (const [name, value] of positiveSteps) {
      if (!isIntegerAtLeast(value, MIN_POSITIVE_STEP)) {
        errors.push(`${name}: expected a whole number of at least ${MIN_POSITIVE_STEP}`);
      }
    }
    const unitShares: Array<[string, unknown]> = [
      ['procedural.hub.outlineGrowth.freeAreaShare', proc.hub?.outlineGrowth?.freeAreaShare],
      ['procedural.hub.openChips.nearLaneShare', proc.hub?.openChips?.nearLaneShare]
    ];
    if (isRecord(proc.endless?.motifShares)) {
      for (const [motif, share] of Object.entries(proc.endless.motifShares)) {
        unitShares.push([`procedural.endless.motifShares.${motif}`, share]);
      }
    } else {
      errors.push('procedural.endless.motifShares: expected an object');
    }
    for (const [name, value] of unitShares) {
      if (!isUnitShare(value)) {
        errors.push(`${name}: expected a number in [0, 1]`);
      }
    }
  }
  return errors;
}

/**
 * Checks that a pack layer is large enough for its declared dimensions (the
 * game grid when none are set). Empty when all is well.
 */
export function findDatFormatErrors(datFormat: DatFormatConfig, grid: { mapWidth: number; mapHeight: number }): string[] {
  const width = datFormat.layerWidth ?? grid.mapWidth;
  const height = datFormat.layerHeight ?? grid.mapHeight;
  if (width * height > datFormat.layerByteLength) {
    return [`layerWidth * layerHeight (${width} * ${height}): expected at most layerByteLength (${datFormat.layerByteLength})`];
  }
  return [];
}

/** Smallest and largest width or height a level may have. */
export interface LevelSizeBounds {
  minSize: number;
  maxSize: number;
}

/** Width and height of a level, in cells. */
export interface GridSize {
  width: number;
  height: number;
}

/** Reads the level size bounds from the grid configuration. */
export function levelSizeBoundsOf(
  grid: Pick<GridConfig, 'minLevelSize' | 'maxLevelSize'>
): LevelSizeBounds {
  return { minSize: grid.minLevelSize, maxSize: grid.maxLevelSize };
}

export function isSizeWithinBounds(size: GridSize, bounds: LevelSizeBounds): boolean {
  return (
    Number.isInteger(size.width) &&
    Number.isInteger(size.height) &&
    size.width >= bounds.minSize &&
    size.width <= bounds.maxSize &&
    size.height >= bounds.minSize &&
    size.height <= bounds.maxSize
  );
}

function isGrid(value: unknown, width: number, height: number): boolean {
  return (
    Array.isArray(value) &&
    value.length === height &&
    value.every((row) => Array.isArray(row) && row.length === width)
  );
}

/** A rectangular grid whose every cell is a string, or null where `allowNull` is set. Ids are not checked against a known set. */
export function isCellGrid(value: unknown, width: number, height: number, allowNull: boolean): boolean {
  return (
    isGrid(value, width, height) &&
    (value as unknown[][]).every((row) => row.every((cell) => typeof cell === 'string' || (allowNull && cell === null)))
  );
}

/** An entity placement inside the grid: whole coordinates, a type name and, when present, a known direction and heading. */
function isEntityPlacementShape(entity: Record<string, unknown>, size: GridSize): boolean {
  return (
    typeof entity.type === 'string' &&
    isInBounds(entity.x, entity.y, size.width, size.height) &&
    (entity.dir === undefined || isDirection(entity.dir)) &&
    (entity.heading === undefined || isDirection(entity.heading))
  );
}

/**
 * Measures a rectangular grid: every row is an array of the same length and
 * both dimensions lie within the bounds. Returns null for anything else.
 */
export function measureGrid(value: unknown, bounds: LevelSizeBounds): GridSize | null {
  if (!Array.isArray(value) || value.length === 0 || !Array.isArray(value[0])) return null;
  const size = { width: value[0].length, height: value.length };
  if (!isSizeWithinBounds(size, bounds)) return null;
  return isGrid(value, size.width, size.height) ? size : null;
}

/** Cheap structural check of the cc3d field of a level: sizes, cell shapes, mobs and player inside the grid. */
export function isCc3dLevelShape(value: unknown, bounds: LevelSizeBounds, strict = false): boolean {
  if (!isRecord(value)) return false;
  const { width, height, cells, mobs, player } = value;
  if (value.mapId !== undefined && typeof value.mapId !== 'string') return false;
  if (!Number.isInteger(width) || !Number.isInteger(height)) return false;
  if (!isSizeWithinBounds({ width: width as number, height: height as number }, bounds)) return false;
  if (!Array.isArray(cells) || cells.length !== (width as number) * (height as number)) return false;
  const cellsOk = cells.every(
    (cell) =>
      isRecord(cell) &&
      Array.isArray(cell.terrain) &&
      cell.terrain.length > 0 &&
      cell.terrain.every((layer) => isRecord(layer) && typeof layer.kind === 'string') &&
      Array.isArray(cell.panels) &&
      (!strict || cell.panels.length <= ORDERED_DIRECTIONS.length) &&
      (cell.item === null || isRecord(cell.item))
  );
  const w = width as number;
  const h = height as number;
  return (
    cellsOk &&
    Array.isArray(mobs) &&
    (!strict || mobs.length <= cells.length) &&
    mobs.every((mob) => isRecord(mob) && isInBounds(mob.x, mob.y, w, h)) &&
    isRecord(player) &&
    isInBounds(player.x, player.y, w, h) &&
    (player.dir === undefined || isDirection(player.dir))
  );
}

/**
 * Problems of the cc3d tile definitions: an entry whose id differs from its key, one without a
 * name key, one that shadows a tile of tiles.json (the Lynx engine reads that file alone).
 */
export function findCc3dTileErrors(
  cc3dTiles: { tiles?: Record<string, TileDefinition> } | undefined,
  baseTiles: Record<string, TileDefinition>
): string[] {
  const tiles = cc3dTiles?.tiles;
  if (!isRecord(tiles)) return ['tiles: expected an object'];
  const errors: string[] = [];
  for (const [key, def] of Object.entries(tiles)) {
    if (!isRecord(def) || def.id !== key) errors.push(`${key}.id: expected the key of the entry`);
    else if (typeof def.i18nKey !== 'string' || def.i18nKey.length === 0) errors.push(`${key}.i18nKey: expected a key`);
    if (key in baseTiles) errors.push(`${key}: already defined in tiles.json`);
  }
  errors.push(...findLaserConfigErrors(tiles));
  return errors;
}

/**
 * Problems of the reserved Chip's Challenge 2 definitions: an entry whose id differs from its key or does not start
 * with the cc2 prefix, one without a name key, one not flagged unimplemented, one that shadows another config, a tile
 * a walker could enter on the terrain layer, and an entity that moves or can be pushed.
 */
export function findCc2Errors(
  cc2: { tiles?: Record<string, TileDefinition>; entities?: Record<string, EntityDefinition> } | undefined,
  baseTiles: Record<string, TileDefinition>,
  cc3dTiles: Record<string, TileDefinition>,
  baseEntities: Record<string, EntityDefinition>
): string[] {
  if (cc2 === undefined) return [];
  if (!isRecord(cc2.tiles) || !isRecord(cc2.entities)) return ['expected tiles and entities objects'];
  const errors: string[] = [];
  const check = (key: string, def: unknown): def is Record<string, unknown> => {
    if (!isRecord(def) || def.id !== key) {
      errors.push(`${key}.id: expected the key of the entry`);
      return false;
    }
    if (!key.startsWith(CC2_ID_PREFIX)) errors.push(`${key}: expected the ${CC2_ID_PREFIX} prefix`);
    if (typeof def.i18nKey !== 'string' || def.i18nKey.length === 0) errors.push(`${key}.i18nKey: expected a key`);
    if (def.unimplemented !== CC2_UNIMPLEMENTED_SOURCE) errors.push(`${key}.unimplemented: expected '${CC2_UNIMPLEMENTED_SOURCE}'`);
    if (key in baseTiles || key in cc3dTiles || key in baseEntities) errors.push(`${key}: already defined in another config`);
    return true;
  };
  for (const [key, def] of Object.entries(cc2.tiles)) {
    if (!check(key, def)) continue;
    // A reserved terrain is a wall and a reserved item is inert, so neither may open a way or have an effect.
    if (def.layer === 'terrain' && (def.passableByPlayer !== false || def.passableByMonster !== false || def.passableByBlock !== false)) {
      errors.push(`${key}: a reserved terrain must be impassable`);
    }
  }
  for (const [key, def] of Object.entries(cc2.entities)) {
    if (!check(key, def)) continue;
    if (def.epoxyOnly !== true) errors.push(`${key}.epoxyOnly: expected true`);
    if (def.pushable === true) errors.push(`${key}: a reserved entity must not be pushable`);
    if (def.kind === 'monster' && def.movementPattern !== STATIONARY_PATTERN) errors.push(`${key}: a reserved monster must be stationary`);
  }
  return errors;
}

/** A list of records no longer than the map has cells, each one accepted by `accept`. */
function isRecordList(
  value: unknown,
  size: GridSize,
  strict: boolean,
  accept: (entry: Record<string, unknown>) => boolean = () => true
): boolean {
  if (!Array.isArray(value)) return false;
  if (!strict) return true;
  return value.length <= size.width * size.height && value.every((entry) => isRecord(entry) && accept(entry));
}

/**
 * Structural check for a level read back from localStorage, IndexedDB or a
 * JSON import, where the data may be stale or hand-edited. The level sets
 * its own size: the terrain must be a rectangular grid within the bounds,
 * the items grid must match it and the player start must lie inside it.
 */
export function isCompiledLevelShape(value: unknown, bounds: LevelSizeBounds, strict = false): value is CompiledLevel {
  if (!isRecord(value)) return false;
  const size = measureGrid(value.terrain, bounds);
  if (!size) return false;
  const start = value.playerStart;
  return (
    typeof value.id === 'string' &&
    isFiniteNumber(value.number) &&
    isFiniteNumber(value.timeLimitSeconds) &&
    isFiniteNumber(value.chipsRequired) &&
    isRecord(start) &&
    isInBounds(start.x, start.y, size.width, size.height) &&
    isGrid(value.items, size.width, size.height) &&
    // Strict mode (shared links, imported packs) also checks the cells a renderer reads as strings; stored levels keep the loose check.
    (!strict || (isCellGrid(value.terrain, size.width, size.height, false) && isCellGrid(value.items, size.width, size.height, true))) &&
    isRecordList(value.entities, size, strict, (entity) => (strict ? isEntityPlacementShape(entity, size) : typeof entity.type === 'string')) &&
    isRecordList(value.trapLinks, size, strict) &&
    isRecordList(value.cloneLinks, size, strict) &&
    // The other players hold a handful of entries at most, by the same rule.
    (!strict || !Array.isArray(value.extraPlayers) || value.extraPlayers.length <= EXTRA_PLAYERS_MAX) &&
    // Cell edges hold one entry per cell at most; a longer list is not a level, whatever the entries hold.
    (!strict || !Array.isArray(value.cellEdges) || value.cellEdges.length <= size.width * size.height) &&
    // Cell hints hold one entry per cell at most, by the same rule.
    (!strict || !Array.isArray(value.cellHints) || value.cellHints.length <= size.width * size.height) &&
    // Track cells hold one entry per cell at most, by the same rule.
    (!strict || !Array.isArray(value.railTracks) || value.railTracks.length <= size.width * size.height) &&
    // Underlays hold one entry per cell at most, by the same rule.
    (!strict || !Array.isArray(value.underlays) || value.underlays.length <= size.width * size.height) &&
    // Launcher links hold one entry per cell at most, by the same rule.
    (!strict || !Array.isArray(value.launcherLinks) || value.launcherLinks.length <= size.width * size.height) &&
    // Signal links hold a few entries per cell at most, by the same rule.
    (!strict || !Array.isArray(value.signalLinks) || value.signalLinks.length <= size.width * size.height * SIGNAL_LINKS_PER_CELL_MAX) &&
    // A cc3d level carries its data, and no other level does: the cc3d engine reads nothing else.
    (value.ruleset === 'cc3d' ? isCc3dLevelShape(value.cc3d, bounds, strict) : value.cc3d === undefined)
  );
}

/**
 * The other players of a level with several, in canonical form: each one inside the grid, with a known direction and
 * character, on a cell no earlier player holds (the start included), at most EXTRA_PLAYERS_MAX of them. An entry that
 * breaks a rule is dropped. Null when nothing remains, so a level with one player carries no field at all.
 */
export function normalizeExtraPlayers(
  value: unknown,
  start: { x: number; y: number },
  width: number,
  height: number
): ExtraPlayerStart[] | null {
  if (!Array.isArray(value)) return null;
  const taken = new Set<string>([`${start.x},${start.y}`]);
  const kept: ExtraPlayerStart[] = [];
  for (const entry of value) {
    if (kept.length >= EXTRA_PLAYERS_MAX) break;
    if (!isRecord(entry) || !isInBounds(entry.x, entry.y, width, height)) continue;
    if (!isDirection(entry.dir) || !isPlayerCharacter(entry.character)) continue;
    const key = `${entry.x},${entry.y}`;
    if (taken.has(key)) continue;
    taken.add(key);
    kept.push({ x: entry.x as number, y: entry.y as number, dir: entry.dir, character: entry.character });
  }
  return kept.length > 0 ? kept : null;
}

/**
 * The cell hints of a level in canonical form: each one inside the grid with a non-empty text, one per cell (the last
 * one wins), sorted by row then column. An entry that breaks a rule is dropped. Null when nothing remains, so a level
 * without cell hints carries no field at all. Whether the cell holds a hint tile is not checked here: the validator
 * warns about it, so a hint tile can be placed after its text.
 */
export function normalizeCellHints(value: unknown, width: number, height: number): CellHint[] | null {
  if (!Array.isArray(value)) return null;
  const kept = new Map<string, CellHint>();
  for (const entry of value) {
    if (!isRecord(entry) || !isInBounds(entry.x, entry.y, width, height)) continue;
    if (typeof entry.text !== 'string' || entry.text.trim() === '') continue;
    kept.set(`${entry.y},${entry.x}`, { x: entry.x as number, y: entry.y as number, text: entry.text });
  }
  if (kept.size === 0) return null;
  return [...kept.values()].sort((a, b) => a.y - b.y || a.x - b.x);
}

/** Largest value of the CC2 option byte that steers the blobs. */
const CC2_BYTE_MAX = 255;

/** Optional text fields of a level; each one is kept only when it is a string. */
const LEVEL_TEXT_FIELDS = ['titleKey', 'customTitle', 'hintKey', 'customHint', 'author'] as const;

/** Win rules a level may declare; anything else in a stored level is dropped. */
export const WIN_RULES: readonly WinRule[] = ['exit', 'targets', 'receivers'];

/** True for a value that names a known win rule. */
export function isWinRule(value: unknown): value is WinRule {
  return typeof value === 'string' && (WIN_RULES as readonly string[]).includes(value);
}

/** True for a list of non-negative integers in strictly ascending order (cell indices). */
function isAscendingCellList(list: unknown): boolean {
  if (!Array.isArray(list)) return false;
  return list.every((cell, index) => Number.isInteger(cell) && (cell as number) >= 0 && (index === 0 || (cell as number) > (list[index - 1] as number)));
}

/**
 * True for a non-empty list of gate self wires (see Cc2LevelData.selfWires): each a non-negative integer cell and a full port text
 * (an output and an input, written as the importer writes it), sorted by cell then port text, no pair twice.
 */
export function isSelfWireList(value: unknown): boolean {
  if (!Array.isArray(value) || value.length === 0) return false;
  return value.every((entry, index) => {
    if (!isRecord(entry) || !Number.isInteger(entry.cell) || (entry.cell as number) < 0 || typeof entry.port !== 'string') return false;
    const pair = parseSignalPort(entry.port);
    if (pair.out === undefined || pair.in === undefined || formatSignalPort(pair) !== entry.port) return false;
    if (index === 0) return true;
    const before = value[index - 1] as { cell: number; port: string };
    return (entry.cell as number) > before.cell || (entry.cell === before.cell && compareCodeUnits(entry.port, before.port) > 0);
  });
}

/** True for a list of non-empty lists of non-negative integers (the wired blue teleport networks of a CC2 record). */
export function isTeleportNetList(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every((net) => Array.isArray(net) && net.length > 0 && net.every((cell) => Number.isInteger(cell) && (cell as number) >= 0))
  );
}

/**
 * Returns the CC2 record without its wired blue teleport networks, or without its self links, when that field is malformed: only
 * that field is dropped, never the record, so a level keeps its other CC2 data. The record is returned as is when the fields are
 * absent or well formed.
 */
export function withValidTeleportNets(cc2: Cc2LevelData): Cc2LevelData {
  let out = cc2;
  if (out.teleportNets !== undefined && !isTeleportNetList(out.teleportNets)) {
    const { teleportNets: _dropped, ...rest } = out;
    out = rest;
  }
  // A malformed self link list (empty, or not ascending non-negative integers) is dropped alone, like the networks.
  if (out.selfLinks !== undefined && !(isAscendingCellList(out.selfLinks) && out.selfLinks.length > 0)) {
    const { selfLinks: _droppedSelf, ...rest } = out;
    out = rest;
  }
  // The gate self wires are checked on their own: a malformed list never takes the OR and NOT self links down with it.
  if (out.selfWires !== undefined && !isSelfWireList(out.selfWires)) {
    const { selfWires: _droppedWires, ...rest } = out;
    out = rest;
  }
  // The source game is only ever 'cc1': any other value is dropped alone.
  if (out.sourceGame !== undefined && out.sourceGame !== 'cc1') {
    const { sourceGame: _droppedGame, ...rest } = out;
    out = rest;
  }
  return out;
}

/** True for a CC2 source record: version 1, text fields, a positive order and a coverage with a known verdict. */
export function isCc2LevelData(value: unknown): value is Cc2LevelData {
  if (!isRecord(value) || value.v !== 1) return false;
  const coverage = value.coverage;
  const isKeyList = (list: unknown): boolean => Array.isArray(list) && list.every((key) => typeof key === 'string');
  return (
    typeof value.sha256 === 'string' &&
    typeof value.file === 'string' &&
    Number.isInteger(value.order) && (value.order as number) >= 1 &&
    (value.music === undefined || typeof value.music === 'string') &&
    (value.useCc1Boots === undefined || typeof value.useCc1Boots === 'boolean') &&
    (value.blobBehavior === undefined || (Number.isInteger(value.blobBehavior) && (value.blobBehavior as number) >= 0 && (value.blobBehavior as number) <= CC2_BYTE_MAX)) &&
    (value.ghostBarCells === undefined || isAscendingCellList(value.ghostBarCells)) &&
    typeof value.gridHash === 'string' &&
    isRecord(coverage) &&
    (coverage.verdict === 'exact' || coverage.verdict === 'approx' || coverage.verdict === 'lost') &&
    isKeyList(coverage.lost) &&
    isKeyList(coverage.approx)
  );
}

/** True for a block budget made of two non-negative integers; anything else in a stored level is dropped. */
export function isBlockBudget(value: unknown): value is BlockBudget {
  if (typeof value !== 'object' || value === null) return false;
  const { waters, targets } = value as Record<string, unknown>;
  return Number.isInteger(waters) && (waters as number) >= 0 && Number.isInteger(targets) && (targets as number) >= 0;
}

/** Rulesets a level may declare; anything else in a stored level is dropped. */
export const RULESETS: readonly Ruleset[] = ['epoxy', 'lynx', 'cc3d'];

/** True for a value that names a known ruleset. */
export function isRuleset(value: unknown): value is Ruleset {
  return typeof value === 'string' && (RULESETS as readonly string[]).includes(value);
}

/**
 * The cell edges of a level in canonical form: only the Epoxy ruleset carries them; entries that
 * are not records, lie outside the grid or hold no valid side are dropped, the sides of a cell
 * are merged into one entry, and the entries are sorted by row, then column, with the sides in
 * N, E, S, W order. A cell flagged `canopy: true` is kept even with no side, and the flag is written
 * after the sides. Returns null when no edge is left.
 */
export function normalizeCellEdges(
  edges: unknown,
  terrain: readonly (readonly string[])[],
  ruleset: unknown
): CellEdge[] | null {
  if ((isRuleset(ruleset) ? ruleset : 'epoxy') !== 'epoxy' || !Array.isArray(edges)) return null;
  const height = terrain.length;
  const width = terrain[0]?.length ?? 0;
  const bitsByCell = new Map<number, number>();
  for (const entry of edges as unknown[]) {
    if (!isRecord(entry) || !isInBounds(entry.x, entry.y, width, height) || !Array.isArray(entry.sides)) continue;
    let bits = entry.canopy === true ? CELL_EDGE_CANOPY_BIT : 0;
    for (const side of entry.sides as unknown[]) {
      if (typeof side === 'string' && Object.prototype.hasOwnProperty.call(CELL_EDGE_BITS, side)) {
        bits |= CELL_EDGE_BITS[side as Direction];
      }
    }
    if (bits === 0) continue;
    const index = (entry.y as number) * width + (entry.x as number);
    bitsByCell.set(index, (bitsByCell.get(index) ?? 0) | bits);
  }
  if (bitsByCell.size === 0) return null;
  return [...bitsByCell.keys()]
    .sort((a, b) => a - b)
    .map((index) => ({
      x: index % width,
      y: Math.floor(index / width),
      sides: CELL_EDGE_SIDE_ORDER.filter((side) => ((bitsByCell.get(index) ?? 0) & CELL_EDGE_BITS[side]) !== 0),
      ...(((bitsByCell.get(index) ?? 0) & CELL_EDGE_CANOPY_BIT) !== 0 ? { canopy: true as const } : {})
    }));
}

/**
 * The track cells of a level in canonical form: only the Epoxy ruleset carries them; an entry that is not a record,
 * lies outside the grid, sits on a cell whose terrain is not the track cell tile, or holds neither a track nor a
 * switch is dropped. The mask keeps its six track bits, `active` (the switched segment, 0 to 5) is kept as a whole
 * number in range, and `entry` is kept only when it is a side other than the default one. A cell listed twice keeps
 * its first entry. Entries are sorted by row, then column. Returns null when no entry is left.
 */
export function normalizeRailTracks(
  tracks: unknown,
  terrain: readonly (readonly string[])[],
  ruleset: unknown
): RailTrackCell[] | null {
  if ((isRuleset(ruleset) ? ruleset : 'epoxy') !== 'epoxy' || !Array.isArray(tracks)) return null;
  const height = terrain.length;
  const width = terrain[0]?.length ?? 0;
  const byCell = new Map<number, RailTrackCell>();
  for (const entry of tracks as unknown[]) {
    if (!isRecord(entry) || !isInBounds(entry.x, entry.y, width, height)) continue;
    const x = entry.x as number;
    const y = entry.y as number;
    if (terrain[y]?.[x] !== RAIL_JUNCTION_TILE_ID) continue;
    const index = y * width + x;
    if (byCell.has(index)) continue;
    const mask = typeof entry.mask === 'number' && Number.isInteger(entry.mask) ? entry.mask & RAIL_TRACK_MASK_ALL : 0;
    const active =
      typeof entry.active === 'number' && Number.isInteger(entry.active) && entry.active >= 0 && entry.active < RAIL_TRACK_COUNT
        ? entry.active
        : undefined;
    if (mask === 0 && active === undefined) continue;
    byCell.set(index, {
      x,
      y,
      mask,
      ...(active !== undefined ? { active } : {}),
      ...(isDirection(entry.entry) && entry.entry !== RAIL_DEFAULT_ENTRY ? { entry: entry.entry } : {})
    });
  }
  if (byCell.size === 0) return null;
  return [...byCell.entries()].sort((a, b) => a[0] - b[0]).map(([, cell]) => cell);
}

/** Looks a tile of the Epoxy terrain layer up by id; undefined for an item, an unknown id or a foreign tile set. */
export type TerrainTileLookup = (id: string) => TileDefinition | undefined;

let registeredTerrainLookup: TerrainTileLookup | null = null;

/**
 * Registers the tile lookup the underlay checks use when none is passed. The registry calls it once at
 * load, so this module never imports the registry (which imports this one). Without a lookup the
 * underlays are only checked for shape.
 */
export function registerTerrainTileLookup(lookup: TerrainTileLookup | null): void {
  registeredTerrainLookup = lookup;
}

/** The tile lookup registered by the registry, or null before it loaded; for the checks that default to it. */
export function getRegisteredTerrainLookup(): TerrainTileLookup | null {
  return registeredTerrainLookup;
}

/** True for a top only the opening of a key door or a socket removes: nothing turns back into it. */
function isOpeningTop(tile: TileDefinition): boolean {
  return Boolean(tile.requiredKey || tile.requiresAllChips);
}

/**
 * True for a tile whose state a live device (plate, hold door, toggle wall) changes at run time. The engine
 * plays these hidden under a door or a socket only (it keeps a toggle parity and settles hold doors on the
 * reveal); under any other top they stay refused. Flame jets and laser gates are not listed: they are kept
 * under any removable top and show their current form when revealed (the flame parity, the lit receivers).
 */
function isLiveDevice(tile: TileDefinition): boolean {
  return Boolean(
    tile.plateColor ||
      tile.holdDoorColor ||
      tile.holdDoorTogglesTo ||
      tile.toggleChannel ||
      tile.channelTogglesTo ||
      tile.togglesTo
  );
}

/** Whether a removable top may be hidden under a door or a socket: a socket, dirt or a blue fake wall, never a key door. */
function isRemovableUnderlay(tile: TileDefinition): boolean {
  return !tile.requiredKey && isRemovableTop(tile);
}

/** Every terrain id a cell holding the tile can turn into by a block, a step off, an unlock or a toggle. */
function terrainsReachableFrom(tile: TileDefinition, lookup: TerrainTileLookup): Set<string> {
  const reached = new Set<string>();
  const pending: TileDefinition[] = [tile];
  while (pending.length > 0) {
    const current = pending.pop() as TileDefinition;
    const next = [
      current.blockTransformsTo ?? (current.hazard === 'water' ? SUNK_BLOCK_TILE_ID : undefined),
      current.transformsToOnLeave,
      current.transformsToOnUnlock,
      current.togglesTo,
      current.flameTogglesTo,
      current.swivelTurns?.cw,
      current.swivelTurns?.ccw
    ];
    for (const id of next) {
      if (id === undefined || reached.has(id)) continue;
      reached.add(id);
      const tileOfId = lookup(id);
      if (tileOfId) pending.push(tileOfId);
    }
  }
  return reached;
}

/**
 * The underlays of a level in canonical form: only the Epoxy ruleset carries them. Entries that are
 * not records, lie outside the grid or name no terrain of the terrain layer are dropped. With a tile
 * lookup, an entry is also dropped when the cell's top is not a removable top (a door, a socket, a fake
 * wall, dirt), when the underlay is itself a removable top, a plate, a hold door or a toggle wall (except
 * under a key door or a socket, which nothing turns back into: there a socket, dirt, a blue fake wall, a
 * plate, a hold door and a green or colour toggle wall are kept, never a key door and never the top's own
 * id), when the underlay is a rail, a relay pad or a wired device, or when the underlay can turn back into the cell's top (dirt over water: a block sunk there makes
 * dirt again; the engine reveals a cell at most once anyway, this keeps the level model simple). The first
 * entry of a cell wins, and the entries are sorted by row, then column.
 * Returns null when none is left.
 */
export function normalizeUnderlays(
  underlays: unknown,
  terrain: readonly (readonly string[])[],
  ruleset: unknown,
  lookup: TerrainTileLookup | null = registeredTerrainLookup
): CellUnderlay[] | null {
  if ((isRuleset(ruleset) ? ruleset : 'epoxy') !== 'epoxy' || !Array.isArray(underlays)) return null;
  const height = terrain.length;
  const width = terrain[0]?.length ?? 0;
  const byCell = new Map<number, string>();
  for (const entry of underlays as unknown[]) {
    if (!isRecord(entry) || !isInBounds(entry.x, entry.y, width, height)) continue;
    const id = entry.terrain;
    if (typeof id !== 'string') continue;
    if (lookup !== null) {
      const tile = lookup(id);
      const topId = terrain[entry.y as number][entry.x as number];
      const top = lookup(topId);
      if (!tile || !top || !isRemovableTop(top)) continue;
      // A rail only shapes a step on the cell it lies in: nothing reveals it, so it is never hidden.
      if (tile.railSides !== undefined) continue;
      // A relay pad swaps its form where it lies as the signals change: nothing reveals it, so it is never hidden.
      if (tile.relayPad !== undefined) continue;
      // A wired device follows the signals where it lies, and nothing reveals it: it is never hidden either.
      if (isWiredDevice(tile)) continue;
      // Under a door or a socket (which nothing turns back into) the engine also plays a socket, dirt, a blue
      // fake wall and the live devices; under any other top an underlay stays a plain, static terrain.
      const widened = isOpeningTop(top) && id !== topId && isRemovableUnderlay(tile);
      if (isRemovableTop(tile) ? !widened : isLiveDevice(tile) && !(isOpeningTop(top) && id !== topId)) continue;
      if (terrainsReachableFrom(tile, lookup).has(topId)) continue;
    }
    const index = (entry.y as number) * width + (entry.x as number);
    if (!byCell.has(index)) byCell.set(index, id);
  }
  if (byCell.size === 0) return null;
  return [...byCell.keys()]
    .sort((a, b) => a - b)
    .map((index) => ({ x: index % width, y: Math.floor(index / width), terrain: byCell.get(index) as string }));
}

/** Whether a cell can serve as one end of a launcher link: its top or the terrain hidden under it passes `test`. */
function cellHasDevice(
  terrain: readonly (readonly string[])[],
  hidden: ReadonlyMap<number, string>,
  x: number,
  y: number,
  lookup: TerrainTileLookup,
  test: (tile: TileDefinition) => boolean
): boolean {
  const width = terrain[0]?.length ?? 0;
  const ids = [terrain[y][x], hidden.get(y * width + x)];
  return ids.some((id) => {
    const tile = id === undefined ? undefined : lookup(id);
    return tile !== undefined && test(tile);
  });
}

/**
 * The launcher links of a level in canonical form: only the Epoxy ruleset carries them. Entries that are
 * not records, lie outside the grid or hold a non-integer coordinate are dropped. With a tile lookup, an
 * entry is also dropped unless its button cell holds a shot trigger and its launcher cell a shot launcher
 * (a device hidden under a removable top counts: it works once the top is gone). A link is kept once, and
 * the links are sorted by trigger row, trigger column, launcher row, then launcher column. Returns null
 * when none is left.
 */
export function normalizeLauncherLinks(
  links: unknown,
  terrain: readonly (readonly string[])[],
  ruleset: unknown,
  underlays: readonly CellUnderlay[] | null = null,
  lookup: TerrainTileLookup | null = registeredTerrainLookup
): LauncherLink[] | null {
  if ((isRuleset(ruleset) ? ruleset : 'epoxy') !== 'epoxy' || !Array.isArray(links)) return null;
  const height = terrain.length;
  const width = terrain[0]?.length ?? 0;
  const hidden = new Map<number, string>();
  for (const under of underlays ?? []) hidden.set(under.y * width + under.x, under.terrain);
  const kept = new Map<string, LauncherLink>();
  for (const entry of links as unknown[]) {
    if (!isRecord(entry)) continue;
    const { buttonX, buttonY, launcherX, launcherY } = entry;
    if (!isInBounds(buttonX, buttonY, width, height) || !isInBounds(launcherX, launcherY, width, height)) continue;
    const link: LauncherLink = {
      buttonX: buttonX as number,
      buttonY: buttonY as number,
      launcherX: launcherX as number,
      launcherY: launcherY as number
    };
    if (lookup !== null) {
      const isTrigger = (tile: TileDefinition): boolean => tile.buttonAction === FIRE_LAUNCHERS_ACTION;
      const isLauncher = (tile: TileDefinition): boolean => tile.shotLauncher !== undefined;
      if (!cellHasDevice(terrain, hidden, link.buttonX, link.buttonY, lookup, isTrigger)) continue;
      if (!cellHasDevice(terrain, hidden, link.launcherX, link.launcherY, lookup, isLauncher)) continue;
    }
    kept.set(`${link.buttonY},${link.buttonX},${link.launcherY},${link.launcherX}`, link);
  }
  if (kept.size === 0) return null;
  return [...kept.values()].sort(
    (a, b) => a.buttonY - b.buttonY || a.buttonX - b.buttonX || a.launcherY - b.launcherY || a.launcherX - b.launcherX
  );
}

/**
 * Returns the level without any optional text field that is not a string, and
 * without a win rule or ruleset that is not a known one, with its cell edges in canonical form (see
 * normalizeCellEdges), with its underlays, launcher links and signal links in canonical form (see normalizeUnderlays, normalizeLauncherLinks, normalizeSignalLinks), and with an empty password in place
 * of one that is not a string, so a stale or hand-edited record cannot hand a number to the
 * text pipeline or an unknown rule to the engine.
 * The input is never mutated.
 */
export function stripInvalidTextFields(level: CompiledLevel): CompiledLevel {
  const record = level as unknown as Record<string, unknown>;
  const bad: string[] = LEVEL_TEXT_FIELDS.filter((key) => key in record && typeof record[key] !== 'string');
  if ('winRule' in record && !isWinRule(record.winRule)) bad.push('winRule');
  if ('ruleset' in record && !isRuleset(record.ruleset)) bad.push('ruleset');
  if ('character' in record && !isPlayerCharacter(record.character)) bad.push('character');
  if ('blockBudget' in record && !isBlockBudget(record.blockBudget)) bad.push('blockBudget');
  if ('cc2' in record && !isCc2LevelData(record.cc2)) bad.push('cc2');
  const cc2Nets = 'cc2' in record && isCc2LevelData(record.cc2) ? withValidTeleportNets(record.cc2) : undefined;
  const badNets = cc2Nets !== undefined && cc2Nets !== record.cc2;
  if ('rulesFlavor' in record && record.rulesFlavor !== 'cc') bad.push('rulesFlavor');
  if ('seed' in record && !isLevelSeed(record.seed)) bad.push('seed');
  if ('rulesProfile' in record && (record.rulesProfile !== 'cclp' || record.ruleset !== 'lynx')) bad.push('rulesProfile');
  const badPassword = typeof record.password !== 'string';
  let edges: CellEdge[] | null = null;
  if ('cellEdges' in record) {
    edges = normalizeCellEdges(record.cellEdges, level.terrain, record.ruleset);
    if (edges === null || JSON.stringify(edges) !== JSON.stringify(record.cellEdges)) bad.push('cellEdges');
  }
  let others: ExtraPlayerStart[] | null = null;
  if ('extraPlayers' in record) {
    others = normalizeExtraPlayers(record.extraPlayers, level.playerStart, level.terrain[0]?.length ?? 0, level.terrain.length);
    if (others === null || JSON.stringify(others) !== JSON.stringify(record.extraPlayers)) bad.push('extraPlayers');
  }
  let hints: CellHint[] | null = null;
  if ('cellHints' in record) {
    hints = normalizeCellHints(record.cellHints, level.terrain[0]?.length ?? 0, level.terrain.length);
    if (hints === null || JSON.stringify(hints) !== JSON.stringify(record.cellHints)) bad.push('cellHints');
  }
  let rails: RailTrackCell[] | null = null;
  if ('railTracks' in record) {
    rails = normalizeRailTracks(record.railTracks, level.terrain, record.ruleset);
    if (rails === null || JSON.stringify(rails) !== JSON.stringify(record.railTracks)) bad.push('railTracks');
  }
  let hidden: CellUnderlay[] | null = null;
  if ('underlays' in record) {
    hidden = normalizeUnderlays(record.underlays, level.terrain, record.ruleset);
    if (hidden === null || JSON.stringify(hidden) !== JSON.stringify(record.underlays)) bad.push('underlays');
  }
  let links: LauncherLink[] | null = null;
  if ('launcherLinks' in record) {
    links = normalizeLauncherLinks(
      record.launcherLinks,
      level.terrain,
      record.ruleset,
      normalizeUnderlays(record.underlays, level.terrain, record.ruleset)
    );
    if (links === null || JSON.stringify(links) !== JSON.stringify(record.launcherLinks)) bad.push('launcherLinks');
  }
  let wires: SignalLink[] | null = null;
  if ('signalLinks' in record) {
    wires = normalizeSignalLinks(
      record.signalLinks,
      level.terrain,
      record.ruleset,
      normalizeUnderlays(record.underlays, level.terrain, record.ruleset),
      undefined,
      isCc2LevelData(record.cc2)
    );
    if (wires === null || JSON.stringify(wires) !== JSON.stringify(record.signalLinks)) bad.push('signalLinks');
  }
  if (bad.length === 0 && !badPassword && !badNets) return level;
  const copy: Record<string, unknown> = { ...record };
  for (const key of bad) delete copy[key];
  if (badNets) copy.cc2 = cc2Nets;
  if (edges !== null && bad.includes('cellEdges')) copy.cellEdges = edges;
  if (others !== null && bad.includes('extraPlayers')) copy.extraPlayers = others;
  if (hints !== null && bad.includes('cellHints')) copy.cellHints = hints;
  if (rails !== null && bad.includes('railTracks')) copy.railTracks = rails;
  if (hidden !== null && bad.includes('underlays')) copy.underlays = hidden;
  if (links !== null && bad.includes('launcherLinks')) copy.launcherLinks = links;
  if (wires !== null && bad.includes('signalLinks')) copy.signalLinks = wires;
  // The game upper-cases passwords, so a level always carries a string one.
  if (badPassword) copy.password = '';
  return copy as unknown as CompiledLevel;
}

function cutText(value: unknown, max: number): unknown {
  return typeof value === 'string' && value.length > max ? value.slice(0, max) : value;
}

/** Cuts every id of a grid to `max` characters; the grid is returned as is when none is longer. */
function cutIds<T extends string | null>(grid: readonly (readonly T[])[], max: number): T[][] | null {
  const tooLong = grid.some((row) => row.some((id) => typeof id === 'string' && id.length > max));
  return tooLong ? grid.map((row) => row.map((id) => (typeof id === 'string' ? (id.slice(0, max) as T) : id))) : null;
}

/**
 * Returns the level with its text fields cut to `limits`: the optional text fields, the password,
 * the tile and item ids and the entity types. A solution longer than its limit is dropped, since a
 * cut one would replay a wrong game. The input is never mutated, and the level is returned as is
 * when nothing is over a limit.
 */
export function clampLevelText(level: CompiledLevel, limits: LevelTextConfig): CompiledLevel {
  const copy: Record<string, unknown> = { ...(level as unknown as Record<string, unknown>) };
  const cutFields: Array<[string, number]> = [
    ['customTitle', limits.titleMaxLength],
    ['customHint', limits.hintMaxLength],
    ['author', limits.authorMaxLength],
    ['password', limits.passwordMaxLength],
    ['theme', limits.themeMaxLength],
    ['titleKey', limits.keyMaxLength],
    ['hintKey', limits.keyMaxLength]
  ];
  let changed = false;
  for (const [key, max] of cutFields) {
    const cut = cutText(copy[key], max);
    if (cut !== copy[key]) {
      copy[key] = cut;
      changed = true;
    }
  }
  if (typeof copy.solution === 'string' && copy.solution.length > limits.solutionMaxLength) {
    delete copy.solution;
    changed = true;
  }
  if (level.cellHints?.some((hint) => hint.text.length > limits.hintMaxLength)) {
    copy.cellHints = level.cellHints.map((hint) => ({ ...hint, text: hint.text.slice(0, limits.hintMaxLength) }));
    changed = true;
  }
  const terrain = cutIds(level.terrain, limits.idMaxLength);
  if (terrain) {
    copy.terrain = terrain;
    changed = true;
  }
  const items = cutIds(level.items, limits.idMaxLength);
  if (items) {
    copy.items = items;
    changed = true;
  }
  if (level.entities.some((entity) => entity.type.length > limits.idMaxLength)) {
    copy.entities = level.entities.map((entity) => ({ ...entity, type: entity.type.slice(0, limits.idMaxLength) }));
    changed = true;
  }
  return changed ? (copy as unknown as CompiledLevel) : level;
}

/** The level without its kept CC3D source, which did not hold a well-formed CC3D level. */
function withoutCc3dSource(level: CompiledLevel): CompiledLevel {
  const { cc3dSource: _dropped, ...rest } = level;
  return rest;
}

/**
 * Keeps the well-formed levels of a persisted list. A level with a non-string
 * text field stays and loses only that field. With `textLimits` the call is at a trust
 * boundary (a file or a link): entities and links must be well formed and bounded, and
 * the text of the levels that stay is cut to the limits (see clampLevelText). Stored data
 * is read without them, so a record written by an older version loads unchanged.
 */
export function sanitizeStoredLevels(
  values: readonly unknown[],
  bounds: LevelSizeBounds,
  textLimits?: LevelTextConfig
): CompiledLevel[] {
  const levels = values
    .filter((lvl): lvl is CompiledLevel => isCompiledLevelShape(lvl, bounds, textLimits !== undefined))
    .map(stripInvalidTextFields)
    .map((lvl) => (lvl.cc3dSource !== undefined && !isCc3dLevelShape(lvl.cc3dSource, bounds, textLimits !== undefined) ? withoutCc3dSource(lvl) : lvl));
  return textLimits ? levels.map((lvl) => clampLevelText(lvl, textLimits)) : levels;
}

/**
 * Gives every level a unique, non-empty id. A level without an id (or with a
 * non-string one) gets `<prefix>_<position>`; a repeated id gets a numeric
 * suffix. Levels keep their order and the first holder of an id keeps it.
 * New level objects are returned only where an id changed.
 */
export function ensureUniqueLevelIds(levels: readonly CompiledLevel[], fallbackPrefix: string): CompiledLevel[] {
  const reserved = new Set<string>();
  for (const lvl of levels) {
    if (typeof lvl.id === 'string' && lvl.id !== '') reserved.add(lvl.id);
  }
  const taken = new Set<string>();
  return levels.map((lvl, index) => {
    const original = typeof lvl.id === 'string' ? lvl.id : '';
    if (original !== '' && !taken.has(original)) {
      taken.add(original);
      return lvl;
    }
    const base = original !== '' ? original : `${fallbackPrefix}_${index + 1}`;
    let candidate = base;
    let suffix = 2;
    while (taken.has(candidate) || (candidate !== original && reserved.has(candidate))) {
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }
    taken.add(candidate);
    return { ...lvl, id: candidate };
  });
}

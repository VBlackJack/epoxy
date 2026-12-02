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
  CHASE_PLAYER_PATTERN,
  EMULATE_CYCLE_PATTERN,
  RANDOM_DRAW_PATTERN,
  FORWARD_ELSE_DRAW_PATTERN,
  FIRE_LAUNCHERS_ACTION,
  FLEE_PLAYER_PATTERN,
  MIRROR_FRONT_AXIS,
  SIGNAL_COUNTER_MAX,
  SIGNAL_LINKS_PER_CELL_MAX,
  EXTRA_PLAYERS_MAX,
  PHASE_LINE_PATTERN,
  ROLLING_BALL_PATTERN,
  STATIONARY_PATTERN,
  STEER_MONSTERS_ACTION,
  SUNK_BLOCK_TILE_ID
} from '../core/coreConstants';
import { isRemovableTop } from '../core/Underlays';
import { normalizeSignalLinks } from '../core/signalLinks';
import { isLevelSeed } from '../core/levelSeed';
import { GAMEPAD_DEFAULTS, ORDERED_DIRECTIONS, TOUCH_DEFAULTS } from './constants';
import { CC_TEETH_ACTIVE_TICKS, SIGNAL_GATE_CC2_ID_SUFFIX, CC2_SWIVEL_RULE, CELL_EDGE_CANOPY_BIT, CHANNEL_BUTTON_ACTIONS, CHANNEL_COLORS, LOCKED_ARROW_BLOCK_ID, PLAYER_CHARACTERS, PULSE_WIRED_ACTION, RAIL_DEFAULT_ENTRY, RAIL_JUNCTION_TILE_ID, RAIL_TRACK_COUNT, RAIL_TRACK_MASK_ALL, RELAY_TELEPORT_GROUP } from '../core/coreConstants';
import { isMusicMode, MUSIC_MODES } from '../audio/musicSelection';
import {
  AudioConfig,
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
  PlayerCharacter,
  PlaytestConfig,
  Ruleset,
  SignalLink,
  ThemePalette,
  TileDefinition,
  WinRule
} from '../core/types';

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
 * Problems in the pilot pack: every level id carries the pilot prefix, is
 * unique, and is not a campaign level id; the chapters follow the campaign
 * chapter rules over the pilot level ids.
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

/**
 * Raised when a level blueprint (built-in, imported or stored) cannot be
 * compiled into a playable level.
 */
export class InvalidLevelError extends Error {
  constructor(public readonly levelId: string, detail: string) {
    super(`${levelId}: ${detail}`);
    this.name = 'InvalidLevelError';
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isDirection(value: unknown): value is Direction {
  return typeof value === 'string' && (ORDERED_DIRECTIONS as readonly string[]).includes(value);
}

export function isInBounds(x: unknown, y: unknown, width: number, height: number): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    (x as number) >= 0 &&
    (y as number) >= 0 &&
    (x as number) < width &&
    (y as number) < height
  );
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

/** An entity placement inside the grid: whole coordinates, a type name and, when present, a known direction. */
function isEntityPlacementShape(entity: Record<string, unknown>, size: GridSize): boolean {
  return (
    typeof entity.type === 'string' &&
    isInBounds(entity.x, entity.y, size.width, size.height) &&
    (entity.dir === undefined || isDirection(entity.dir))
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

/** True for a value that names a known player character. */
export function isPlayerCharacter(value: unknown): value is PlayerCharacter {
  return typeof value === 'string' && (PLAYER_CHARACTERS as readonly string[]).includes(value);
}

/** True for a list of non-negative integers in strictly ascending order (cell indices). */
function isAscendingCellList(list: unknown): boolean {
  if (!Array.isArray(list)) return false;
  return list.every((cell, index) => Number.isInteger(cell) && (cell as number) >= 0 && (index === 0 || (cell as number) > (list[index - 1] as number)));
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

/** Problems of the game.json block puzzle section: the search budgets and the watch size limit must be positive integers. */
export function findBlockPuzzleConfigErrors(value: unknown): string[] {
  if (!isRecord(value)) return ['blockPuzzle: not an object'];
  return ['watchSearchBudget', 'hintSearchBudget', 'watchMaxCells']
    .filter((key) => !Number.isInteger(value[key]) || (value[key] as number) <= 0)
    .map((key) => `blockPuzzle.${key}: not a positive integer`);
}

/** Problems of the game.json twsReplay section: it is required and every limit must be a positive integer. */
export function findTwsReplayConfigErrors(value: unknown): string[] {
  if (!isRecord(value)) return ['twsReplay: not an object'];
  return ['maxFileBytes', 'maxSolutionTicks', 'graceTicks', 'maxSetNameChars']
    .filter((key) => !Number.isInteger(value[key]) || (value[key] as number) <= 0)
    .map((key) => `twsReplay.${key}: not a positive integer`);
}

/** touch fields that are pixel or millisecond lengths: finite numbers, zero or more. */
const TOUCH_LENGTH_KEYS = [
  'swipeDeadzonePx',
  'tapMaxDistancePx',
  'tapMaxDurationMs',
  'hapticPulseMs',
  'joystickDeadZonePx',
  'joystickReleaseRadiusPx',
  'joystickBaseFollowRadiusPx',
  'joystickKnobRadiusPx'
];
/** Smallest axis switch ratio: 1 means "any larger component wins"; below 1 the axis would flip back and forth. */
const MIN_JOYSTICK_AXIS_SWITCH_RATIO = 1;
/** touch fields that are not lengths: the axis switch ratio, the diagonal switch and the two diagonal ratios. */
const TOUCH_OTHER_KEYS = ['joystickAxisSwitchRatio', 'joystickDiagonals', 'joystickDiagonalPressRatio', 'joystickDiagonalReleaseRatio'];
/**
 * Largest joystick diagonal press ratio for an axis switch ratio r. The primary axis changes once the off-axis component
 * passes r times the primary one, and the finger stays within the base follow radius of the base, so the off-axis distance
 * never passes r / sqrt(1 + r^2) of that radius (0.78 for the default 1.25): a press ratio at or over it could never be reached.
 */
function maxJoystickDiagonalPressRatio(axisSwitchRatio: number): number {
  return axisSwitchRatio / Math.sqrt(1 + axisSwitchRatio * axisSwitchRatio);
}

/**
 * Problems of the optional game.json touch section. Every key is optional (the code falls back to
 * TOUCH_DEFAULTS), but a key that is present must be usable; the joystick release radius must stay
 * under the dead zone, or the stick could never release once engaged.
 */
export function findTouchConfigErrors(value: unknown): string[] {
  if (value === undefined) return [];
  if (!isRecord(value)) return ['touch: not an object'];
  const errors: string[] = [];
  for (const key of Object.keys(value)) {
    if (!TOUCH_LENGTH_KEYS.includes(key) && !TOUCH_OTHER_KEYS.includes(key)) errors.push(`touch.${key}: unknown key`);
  }
  for (const key of TOUCH_LENGTH_KEYS) {
    const v = value[key];
    if (v !== undefined && (!isFiniteNumber(v) || v < 0)) errors.push(`touch.${key}: not a non-negative number`);
  }
  const ratio = value.joystickAxisSwitchRatio;
  if (ratio !== undefined && (!isFiniteNumber(ratio) || ratio < MIN_JOYSTICK_AXIS_SWITCH_RATIO)) {
    errors.push(`touch.joystickAxisSwitchRatio: not a number of at least ${MIN_JOYSTICK_AXIS_SWITCH_RATIO}`);
  }
  const dead = value.joystickDeadZonePx;
  const release = value.joystickReleaseRadiusPx;
  if (isFiniteNumber(dead) && isFiniteNumber(release) && release > dead) {
    errors.push('touch.joystickReleaseRadiusPx: larger than joystickDeadZonePx');
  }
  errors.push(...findJoystickDiagonalErrors(value));
  return errors;
}

/**
 * The joystick diagonal settings, checked as they will be read: the touch section over TOUCH_DEFAULTS, so a section that sets
 * one ratio is judged against the default of the other. 0 < release < press < maxJoystickDiagonalPressRatio.
 */
function findJoystickDiagonalErrors(value: Record<string, unknown>): string[] {
  const merged: Record<string, unknown> = { ...TOUCH_DEFAULTS, ...value };
  const errors: string[] = [];
  const switchRatio = merged.joystickAxisSwitchRatio;
  // An unusable axis switch ratio is reported by the caller; the bound then reads the default.
  const maxPress = maxJoystickDiagonalPressRatio(
    isFiniteNumber(switchRatio) && switchRatio >= MIN_JOYSTICK_AXIS_SWITCH_RATIO ? switchRatio : TOUCH_DEFAULTS.joystickAxisSwitchRatio
  );
  if (typeof merged.joystickDiagonals !== 'boolean') errors.push('touch.joystickDiagonals: not a boolean');
  const press = merged.joystickDiagonalPressRatio;
  const release = merged.joystickDiagonalReleaseRatio;
  if (!isFiniteNumber(press) || press <= 0 || press >= maxPress) {
    errors.push(`touch.joystickDiagonalPressRatio: not a number in (0, ${maxPress.toFixed(3)})`);
  }
  if (!isFiniteNumber(release) || release <= 0) errors.push('touch.joystickDiagonalReleaseRatio: not a number above 0');
  if (errors.length > 0 || !isFiniteNumber(press) || !isFiniteNumber(release)) return errors;
  if (release >= press) errors.push('touch.joystickDiagonalReleaseRatio: not under joystickDiagonalPressRatio');
  return errors;
}

/** gamepad fields that are stick throws. */
const GAMEPAD_THROW_KEYS = ['stickPressThreshold', 'stickReleaseThreshold'] as const;

/**
 * Problems of the optional game.json gamepad section, checked on the settings as they will be read: the section over
 * GAMEPAD_DEFAULTS, so a section that sets one key is judged against the default of the other. Both throws are numbers
 * strictly between 0 and 1, and the release throw stays under the press throw (or a pressed key could never let go).
 */
export function findGamepadConfigErrors(value: unknown): string[] {
  if (value === undefined) return [];
  if (!isRecord(value)) return ['gamepad: not an object'];
  const merged: Record<string, unknown> = { ...GAMEPAD_DEFAULTS, ...value };
  const errors: string[] = [];
  for (const key of Object.keys(value)) {
    if (!(GAMEPAD_THROW_KEYS as readonly string[]).includes(key)) errors.push(`gamepad.${key}: unknown key`);
  }
  for (const key of GAMEPAD_THROW_KEYS) {
    const v = merged[key];
    if (!isFiniteNumber(v) || v <= 0 || v >= 1) errors.push(`gamepad.${key}: not a number in (0, 1)`);
  }
  if (errors.length > 0) return errors;
  if ((merged.stickReleaseThreshold as number) >= (merged.stickPressThreshold as number)) {
    errors.push('gamepad.stickReleaseThreshold: not under stickPressThreshold');
  }
  return errors;
}

/** campaignGuard fields that must be whole numbers of at least 1. */
const CAMPAIGN_GUARD_SIZE_KEYS = ['windowSize', 'largeWindowSize'];
/** campaignGuard fields that are shares or similarities, in (0, 1]. */
const CAMPAIGN_GUARD_RATIO_KEYS = ['maxJaccard', 'largeWindowMaxShare', 'maxRoomSimilarity', 'maxSokobanSimilarity'];

/** Problems of the game.json campaignGuard section; a missing threshold is an error, not a silent default. */
export function findCampaignGuardConfigErrors(value: unknown): string[] {
  if (!isRecord(value)) return ['campaignGuard: not an object'];
  const errors: string[] = [];
  for (const key of CAMPAIGN_GUARD_SIZE_KEYS) {
    if (!Number.isInteger(value[key]) || (value[key] as number) < 1) errors.push(`campaignGuard.${key}: not a positive integer`);
  }
  const content = value.largeWindowMinContent;
  if (!Number.isInteger(content) || (content as number) < 0) errors.push('campaignGuard.largeWindowMinContent: not a non-negative integer');
  for (const key of CAMPAIGN_GUARD_RATIO_KEYS) {
    const v = value[key];
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 1) errors.push(`campaignGuard.${key}: not a number in (0, 1]`);
  }
  if (
    Number.isInteger(value.windowSize) &&
    Number.isInteger(value.largeWindowSize) &&
    (value.largeWindowSize as number) < (value.windowSize as number)
  ) {
    errors.push('campaignGuard.largeWindowSize: smaller than windowSize');
  }
  return errors;
}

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
function isWiredDevice(tile: TileDefinition): boolean {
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

/** Problems of the optional sampled-file fields of the sound effects. */
function findSfxEffectErrors(effects: AudioConfig['effects'] | undefined): string[] {
  const errors: string[] = [];
  for (const [id, effect] of Object.entries(effects ?? {})) {
    const { files, maxDurationMs, fadeOutMs, gain, minIntervalMs } = effect;
    if (files !== undefined) {
      const valid = Array.isArray(files) && files.length > 0 && files.every((f) => typeof f === 'string' && f.length > 0);
      if (!valid) errors.push(`effects.${id}.files: expected a non-empty list of file names`);
    }
    const capValid = maxDurationMs !== undefined && isFiniteNumber(maxDurationMs) && maxDurationMs > 0;
    if (maxDurationMs !== undefined && !capValid) {
      errors.push(`effects.${id}.maxDurationMs: expected a finite number above 0`);
    }
    if (fadeOutMs !== undefined) {
      if (!(isFiniteNumber(fadeOutMs) && fadeOutMs >= 0)) {
        errors.push(`effects.${id}.fadeOutMs: expected a finite number of at least 0`);
      } else if (maxDurationMs === undefined) {
        errors.push(`effects.${id}.fadeOutMs: needs maxDurationMs`);
      } else if (capValid && fadeOutMs > maxDurationMs) {
        errors.push(`effects.${id}.fadeOutMs: expected at most maxDurationMs`);
      }
    }
    if (gain !== undefined && !(isFiniteNumber(gain) && gain >= 0)) {
      errors.push(`effects.${id}.gain: expected a finite number of at least 0`);
    }
    if (minIntervalMs !== undefined && !(isFiniteNumber(minIntervalMs) && minIntervalMs >= 0)) {
      errors.push(`effects.${id}.minIntervalMs: expected a finite number of at least 0`);
    }
    (Array.isArray(effect.notes) ? effect.notes : []).forEach((note, index) => {
      const at = `effects.${id}.notes[${index}]`;
      if (note.slideToFreq !== undefined && !(isFiniteNumber(note.slideToFreq) && note.slideToFreq > 0)) {
        errors.push(`${at}.slideToFreq: expected a finite number above 0`);
      }
      if (note.attackMs !== undefined) {
        const valid = isFiniteNumber(note.attackMs) && note.attackMs >= 0 && note.attackMs < note.durationMs;
        if (!valid) errors.push(`${at}.attackMs: expected a finite number of at least 0 and below durationMs`);
      }
    });
  }
  return errors;
}

/**
 * Problems of audio.json that would only show once a track is picked: track
 * ids must be unique, every track must be a file track with files, every
 * biome must point to a real track, and the default music mode must exist.
 */
export function findAudioConfigErrors(
  audio: AudioConfig,
  themes: Record<string, ThemePalette> | undefined,
  endlessTrackIds?: readonly unknown[]
): string[] {
  const errors: string[] = [];
  if (audio.defaultMusicMode !== undefined && !isMusicMode(audio.defaultMusicMode)) {
    errors.push(`defaultMusicMode: expected one of ${MUSIC_MODES.join(', ')}`);
  }
  const fadeIn: unknown = audio.musicMix?.fileFadeInMs;
  if (fadeIn !== undefined && !(isFiniteNumber(fadeIn) && fadeIn >= 0)) {
    errors.push('musicMix.fileFadeInMs: expected a finite number of at least 0');
  }
  errors.push(...findSfxEffectErrors(audio.effects));
  for (const [terrain, effectId] of Object.entries(audio.terrainStepEffects ?? {})) {
    if (typeof effectId !== 'string' || !Object.hasOwn(audio.effects, effectId)) {
      errors.push(`terrainStepEffects.${terrain}: expected the id of an existing effect`);
    }
  }
  const tracks = audio.tracks ?? [];
  const seen = new Set<string>();
  for (const track of tracks) {
    if (typeof track.id !== 'string' || track.id.length === 0) {
      errors.push('tracks: every track needs a non-empty id');
      continue;
    }
    if (seen.has(track.id)) errors.push(`tracks.${track.id}: duplicate id`);
    seen.add(track.id);
    // The JSON is untrusted: a leftover synth track must be refused, whatever the type says.
    const source: unknown = track.source;
    if (source !== 'file') {
      errors.push(`tracks.${track.id}.source: expected "file", synthesized music tracks are not supported`);
    }
    const validFiles =
      Array.isArray(track.files) && track.files.length > 0 && track.files.every((f) => typeof f === 'string' && f.length > 0);
    if (!validFiles) errors.push(`tracks.${track.id}.files: expected a non-empty list of file names`);
    if (track.gain !== undefined && !(isFiniteNumber(track.gain) && track.gain >= 0)) {
      errors.push(`tracks.${track.id}.gain: expected a finite number of at least 0`);
    }
  }
  for (const theme of Object.values(themes ?? {})) {
    if (theme.musicTrackId !== undefined && !seen.has(theme.musicTrackId)) {
      errors.push(`themes.${theme.id}.musicTrackId: no track with this id`);
    }
  }
  for (const id of endlessTrackIds ?? []) {
    if (typeof id !== 'string' || !seen.has(id)) {
      errors.push(`endlessUi.musicTrackIds: no track with the id ${JSON.stringify(id)}`);
    }
  }
  return errors;
}

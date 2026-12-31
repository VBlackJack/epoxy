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
  BUILTIN_PACK_IDS,
  CITADEL_LEVEL_ID_PREFIX,
  CONFIG_ENDPOINTS,
  CUSTOM_PACK_I18N_KEY,
  DEFAULT_LEVEL_PASSWORD,
  DUNGEON_LEVEL_ID_PREFIX,
  ENV_CONFIG,
  EXCAVATION_LEVEL_ID_PREFIX,
  ICEFIELD_LEVEL_ID_PREFIX,
  IDEAS_LEVEL_ID_PREFIX,
  OBSERVATORY_LEVEL_ID_PREFIX,
  WORKS_LEVEL_ID_PREFIX,
  VOLCANO_LEVEL_ID_PREFIX,
  MARSH_LEVEL_ID_PREFIX,
  STATION_LEVEL_ID_PREFIX,
  POWER_LEVEL_ID_PREFIX,
  LABORATORY_LEVEL_ID_PREFIX,
  TREASURE_LEVEL_ID_PREFIX,
  PLAYTEST_ONLY_PACK_IDS,
  RETIRED_PACK_IDS,
  TUTORIAL_LEVEL_ID_PREFIX,
  SAVE_SLOT_PACK_SEPARATOR,
  UNORDERED_PACK_RANK,
  CCLP_IMPORT_RELEASE_MS,
  CCLP_STORED_MOVE_VERSION,
  CUSTOM_PACK_FALLBACK_NAME
} from './constants';
import { FLAG_ON as PLAYTEST_FLAG_ON } from '../playtest/PlaytestStore';
import {
  assertConfigShape,
  ConfigLoadError,
  ensureUniqueLevelIds,
  findColorChannelConfigErrors,
  findLaserConfigErrors,
  findCc2CharacterConfigErrors,
  findCharacterItemConfigErrors,
  findSwivelConfigErrors,
  findRailConfigErrors,
  findSlowTimeConfigErrors,
  findSpeedBootsConfigErrors,
  findEyeBootsConfigErrors,
  findChargeConfigErrors,
  findGateConfigErrors,
  findFishGateAndExitErrors,
  findFormat14ConfigErrors,
  findFormat15ConfigErrors,
  findFormat16ConfigErrors,
  findFormat17ConfigErrors,
  findRelayPadConfigErrors,
  findWiredDeviceConfigErrors,
  findPullBootsConfigErrors,
  findTransmogrifierConfigErrors,
  findShotConfigErrors,
  findMonsterBehaviourConfigErrors,
  findDroppedActorConfigErrors,
  findSteeringConfigErrors,
  findFacingTurnConfigErrors,
  findSignalConfigErrors,
  findChainPushConfigErrors,
  findPushArrowConfigErrors,
  findTurretConfigErrors,
  sanitizeStoredLevels,
  isSizeWithinBounds,
  levelSizeBoundsOf,
  GridSize,
  LevelSizeBounds,
  findBlockPuzzleConfigErrors,
  findTwsReplayConfigErrors,
  findImportZipConfigErrors,
  findImportDatSetConfigErrors,
  clampLevelText,
  ImportLimitError,
  findCampaignGuardConfigErrors,
  findTouchConfigErrors,
  findGamepadConfigErrors,
  isDirection,
  isFiniteNumber,
  isRecord,
  isInBounds,
  isRuleset,
  isBlockBudget,
  normalizeCellEdges,
  normalizeExtraPlayers,
  normalizeCellHints,
  normalizeRailTracks,
  normalizeLauncherLinks,
  normalizeUnderlays,
  registerTerrainTileLookup,
  isPlayerCharacter,
  isWinRule,
  findAudioConfigErrors,
  findCampaignConfigErrors,
  findPilotConfigErrors,
  findCc2Errors,
  isCc2LevelData,
  withValidTeleportNets,
  findCc3dTileErrors,
  findDatFormatErrors,
  findGameTunableErrors,
  InvalidLevelError
} from './ConfigValidation';
import { DEFAULT_PLAYER_CHARACTER, DEFAULT_RULESET, registerCcCadenceLookup } from '../core/coreConstants';
import { normalizeSignalLinks } from '../core/signalLinks';
import { findGraphicsConfigErrors } from '../render/renderSettings';
import {
  AudioConfig,
  CampaignChapter,
  CampaignConfig,
  CompiledLevel,
  PilotLevelsConfig,
  DatFormatConfig,
  EntityDefinition,
  GameConfig,
  LevelBlueprint,
  LevelPack,
  LevelTextConfig,
  PlaytestConfig,
  LevelsConfig,
  MonstersConfig,
  TileDefinition,
  Cc2ReservedConfig,
  TilesConfig,
  UltimatePackDescriptor
} from '../core/types';
import { isConvertedCc3dLevel } from '../core/cc3d/cc3dConstants';
import { DatCodec } from '../formats/DatCodec';
import { applyRulesProfile } from '../packs/rulesProfile';
import { MotifAnnotations, MotifsConfig, PieceLegendEntry } from '../generator/PieceTypes';
import { clampPackMetadata, PackMetadata, PackMetadataLimits, withPackMetadata } from '../packs/packMetadata';
import { PackJsonError, parsePackJson, serializePack } from '../packs/packJson';
import { readSharedPack, SharedPackResult } from '../packs/shareLink';
import { createLazyLevels, decodeLazyLevels, isLazyLevelsDecoded } from '../packs/lazyLevels';
import { dedupeLevelIdsAcrossPacks, scopedLevelId, scopeLevelIds } from '../packs/levelIds';
import { withContentSeed } from '../core/levelSeed';
import * as userPacks from '../packs/userPacks';
import { Cc3dMigrationReport, migrateCc3dPack } from '../packs/cc3dMigration';
import { canonicalJson, CclpMoveReport, CclpReferenceSet, isKeptVerdict, parseCclpMoveRecord, planCclpPackMove } from '../packs/cclpMigration';
import { passwordSignature } from '../packs/passwordSignature';
import { isCclpStoredPackMoveEnabled } from './featureFlags';
import { Cc2SourceStorage, Cc2SourceRecord } from '../storage/Cc2SourceStorage';
import { base64ToBytes, cc2SourceHashes, sha256OfBytes } from '../storage/cc2Sources';
import { LevelPackStorage } from '../storage/LevelPackStorage';
import { TwsFiles } from '../storage/TwsFiles';

/** Top-level keys each config file must define. */
const REQUIRED_CONFIG_KEYS = {
  GAME: ['grid', 'timing', 'storage', 'import', 'locales', 'keybindings', 'palette', 'blockPuzzle', 'twsReplay'],
  TILES: ['tiles'],
  CC3D_TILES: ['tiles'],
  CC2_TILES: ['tiles', 'entities'],
  MONSTERS: ['entities'],
  AUDIO: ['masterVolume', 'sfxVolume', 'musicVolume', 'effects'],
  LEVELS: ['legend', 'levels'],
  CAMPAIGN: ['chapters'],
  EXCAVATION_LEVELS: ['levels'],
  EXCAVATION_CAMPAIGN: ['chapters'],
  CITADEL_LEVELS: ['levels'],
  CITADEL_CAMPAIGN: ['chapters'],
  IDEAS_LEVELS: ['levels'],
  IDEAS_CAMPAIGN: ['chapters'],
  DUNGEON_LEVELS: ['levels'],
  DUNGEON_CAMPAIGN: ['chapters'],
  ICEFIELD_LEVELS: ['levels'],
  ICEFIELD_CAMPAIGN: ['chapters'],
  OBSERVATORY_LEVELS: ['levels'],
  OBSERVATORY_CAMPAIGN: ['chapters'],
  WORKS_LEVELS: ['levels'],
  WORKS_CAMPAIGN: ['chapters'],
  VOLCANO_LEVELS: ['levels'],
  VOLCANO_CAMPAIGN: ['chapters'],
  MARSH_LEVELS: ['levels'],
  MARSH_CAMPAIGN: ['chapters'],
  STATION_LEVELS: ['levels'],
  STATION_CAMPAIGN: ['chapters'],
  POWER_LEVELS: ['levels'],
  POWER_CAMPAIGN: ['chapters'],
  LABORATORY_LEVELS: ['levels'],
  LABORATORY_CAMPAIGN: ['chapters'],
  TREASURE_LEVELS: ['levels'],
  TREASURE_CAMPAIGN: ['chapters'],
  TUTORIAL_LEVELS: ['levels'],
  TUTORIAL_CAMPAIGN: ['chapters'],
  DAT_FORMAT: ['magicHeaders', 'rleMarkerByte', 'layerByteLength', 'fieldCodes', 'byteToElement'],
  MOTIFS: ['legend', 'pieces', 'monsterPortTerrain'],
  MOTIF_ANNOTATIONS: []
} as const;

/** Direction given to a level start that does not define a valid one. */
const DEFAULT_START_DIRECTION = 'S';

export interface ConfigBundle {
  game: GameConfig;
  tiles: TilesConfig;
  /** Tiles of the cc3d ruleset: looked up by getTile, never listed by getTiles. */
  cc3dTiles: Pick<TilesConfig, 'tiles'>;
  /**
   * Reserved ids of the Chip's Challenge 2 mechanics Epoxy does not play: looked up by getTile and getEntityDef, never
   * listed by getTiles or getMonsters. Absent (a bundle built before the file existed) means none.
   */
  cc2Tiles?: Cc2ReservedConfig;
  monsters: MonstersConfig;
  audio: AudioConfig;
  levels: LevelsConfig;
  campaign: CampaignConfig;
  /** The levels of the excavation campaign pack; absent means no excavation pack. */
  excavationLevels?: PilotLevelsConfig;
  /** The chapters of the excavation campaign pack; absent means none. */
  excavationCampaign?: CampaignConfig;
  /** The levels of the citadel campaign pack; absent means no citadel pack. */
  citadelLevels?: PilotLevelsConfig;
  /** The chapters of the citadel campaign pack; absent means none. */
  citadelCampaign?: CampaignConfig;
  /** The levels of the ideas pack; absent means no ideas pack. */
  ideasLevels?: PilotLevelsConfig;
  /** The chapters of the ideas pack; absent means none. */
  ideasCampaign?: CampaignConfig;
  /** The levels of the dungeon pack; absent means no dungeon pack. */
  dungeonLevels?: PilotLevelsConfig;
  /** The chapters of the dungeon pack; absent means none. */
  dungeonCampaign?: CampaignConfig;
  /** The levels of the ice field pack; absent means no ice field pack. */
  icefieldLevels?: PilotLevelsConfig;
  /** The chapters of the ice field pack; absent means none. */
  icefieldCampaign?: CampaignConfig;
  /** The levels of the observatory pack; absent means no observatory pack. */
  observatoryLevels?: PilotLevelsConfig;
  /** The chapters of the observatory pack; absent means none. */
  observatoryCampaign?: CampaignConfig;
  /** The levels of the works pack; absent means no works pack. */
  worksLevels?: PilotLevelsConfig;
  /** The chapters of the works pack; absent means none. */
  worksCampaign?: CampaignConfig;
  /** The levels of the volcano pack; absent means no volcano pack. */
  volcanoLevels?: PilotLevelsConfig;
  /** The chapters of the volcano pack; absent means none. */
  volcanoCampaign?: CampaignConfig;
  /** The levels of the marsh pack; absent means no marsh pack. */
  marshLevels?: PilotLevelsConfig;
  /** The chapters of the marsh pack; absent means none. */
  marshCampaign?: CampaignConfig;
  /** The levels of the station pack; absent means no station pack. */
  stationLevels?: PilotLevelsConfig;
  /** The chapters of the station pack; absent means none. */
  stationCampaign?: CampaignConfig;
  /** The levels of the power pack; absent means no power pack. */
  powerLevels?: PilotLevelsConfig;
  /** The chapters of the power pack; absent means none. */
  powerCampaign?: CampaignConfig;
  /** The levels of the laboratory pack; absent means no laboratory pack. */
  laboratoryLevels?: PilotLevelsConfig;
  /** The chapters of the laboratory pack; absent means none. */
  laboratoryCampaign?: CampaignConfig;
  /** The levels of the treasure pack; absent means no treasure pack. */
  treasureLevels?: PilotLevelsConfig;
  /** The chapters of the treasure pack; absent means none. */
  treasureCampaign?: CampaignConfig;
  /** The levels of the tutorial pack; absent means no tutorial. */
  tutorialLevels?: PilotLevelsConfig;
  /** The chapters of the tutorial pack; absent means none. */
  tutorialCampaign?: CampaignConfig;
  datFormat: DatFormatConfig;
  motifs: MotifsConfig;
  motifAnnotations: MotifAnnotations;
}

interface FetchedPack {
  descriptor: UltimatePackDescriptor;
  buffer: ArrayBuffer;
}

/** Outcome of a change to a pack: whether it applied, and whether it reached storage. */
export interface PackOperationResult {
  /** False when nothing changed (unknown pack or level, blank name). */
  ok: boolean;
  /** False when the write was refused; the change then lasts for this session only. */
  persisted: boolean;
}

/** Result of saving a level into a pack. */
export interface SaveLevelResult extends PackOperationResult {
  /** Position of the level in its pack, -1 when nothing was saved. */
  index: number;
}

/** Result of an operation that creates or returns a pack. */
export interface PackResult extends PackOperationResult {
  pack?: LevelPack;
}

/** Result of an operation that produces a level. */
export interface LevelResult extends PackOperationResult {
  level?: CompiledLevel;
}

/** Keeps the raw CC2 sources of a pack file in the local sidecar; an entry whose bytes do not hash to its key is dropped. */
async function storeCc2Sources(sources: Readonly<Record<string, string>>): Promise<void> {
  const records: Cc2SourceRecord[] = [];
  for (const [hash, text] of Object.entries(sources)) {
    const bytes = base64ToBytes(text);
    if (!bytes) continue;
    try {
      if ((await sha256OfBytes(bytes)) === hash) records.push({ sha256: hash, bytes });
    } catch {
      // No digest in this context: the source cannot be verified, so it is not kept.
    }
  }
  await Cc2SourceStorage.putAll(records);
}

export type ImportPackJsonResult =
  | { ok: true; pack: LevelPack; persisted: boolean; dropped?: number }
  | { ok: false; error: PackJsonError };

const FAILED: PackOperationResult = { ok: false, persisted: false };

/** The levels of a legacy localStorage custom list, and whether some entries could not be kept. */
function parseLegacyCustomLevels(raw: string, bounds: LevelSizeBounds): { levels: CompiledLevel[]; dropped: boolean } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { levels: [], dropped: true };
  }
  if (!Array.isArray(parsed)) return { levels: [], dropped: true };
  const kept = sanitizeStoredLevels(parsed, bounds);
  return { levels: ensureUniqueLevelIds(kept, BUILTIN_PACK_IDS.CUSTOM), dropped: kept.length !== parsed.length };
}

/** The lists of a blueprint whose entries the compiler reads as records. */
const BLUEPRINT_RECORD_LISTS = ['entities', 'items', 'terrainOverrides', 'trapLinks', 'cloneLinks'] as const;
/** The fields of a blueprint that must be lists when a file gives them. */
const BLUEPRINT_LISTS = ['terrain', 'rows', 'entities', 'items'] as const;
/** The lists of a blueprint whose entries are the rows of the map. */
const BLUEPRINT_ROW_LISTS = ['terrain', 'rows'] as const;

/**
 * Refuses an imported level that is no record, or whose lists cannot be read, so the player is told which level it is:
 * by its id, else its number, else its place in the list. Built-in and stored levels do not come through here.
 */
function assertImportedBlueprint(bp: LevelBlueprint, position: string): void {
  if (!isRecord(bp)) throw new InvalidLevelError(position, 'not a level record', 'unreadable');
  const hasId = typeof bp.id === 'string';
  const hasNumber = isFiniteNumber(bp.number);
  const named = hasId ? bp.id : hasNumber ? String(bp.number) : position;
  const refuse = (detail: string) => new InvalidLevelError(named as string, detail, 'unreadable');
  if (!hasId && !hasNumber) throw refuse('neither a text id nor a level number');
  // The compiler reads `rows` only for a level with no `terrain`: beside one they are not looked at.
  const isRead = (key: keyof LevelBlueprint) => key !== 'rows' || bp.terrain == null;
  if (BLUEPRINT_LISTS.some((key) => isRead(key) && bp[key] != null && !Array.isArray(bp[key]))) throw refuse('a list that is no list');
  const hasNoLength = (row: unknown) => typeof (row as { length?: unknown } | null | undefined)?.length !== 'number';
  if (BLUEPRINT_ROW_LISTS.some((key) => isRead(key) && (bp[key] as unknown[] | null | undefined)?.some?.(hasNoLength))) {
    throw refuse('a row that is no row');
  }
  // `items` may be a grid, where a row that is missing was always read as empty.
  const holdsNull = BLUEPRINT_RECORD_LISTS.some(
    (key) => !(key === 'items' && isItemGrid(bp.items)) && (bp[key] as unknown[] | undefined)?.includes?.(null)
  );
  if (holdsNull) throw refuse('a null where a record belongs');
}

class ConfigRegistryService {
  private gameConfig!: GameConfig;
  private tilesConfig!: TilesConfig;
  private cc3dTilesConfig: Pick<TilesConfig, 'tiles'> = { tiles: {} };
  private cc2Config: Cc2ReservedConfig = { tiles: {}, entities: {} };
  private monstersConfig!: MonstersConfig;
  private audioConfig!: AudioConfig;
  private levelsConfig!: LevelsConfig;
  private campaignConfig: CampaignConfig = { chapters: [] };
  private excavationCampaignConfig: CampaignConfig = { chapters: [] };
  private excavationBlueprints: LevelBlueprint[] = [];
  private excavationLevels: CompiledLevel[] = [];
  private citadelCampaignConfig: CampaignConfig = { chapters: [] };
  private citadelBlueprints: LevelBlueprint[] = [];
  private citadelLevels: CompiledLevel[] = [];
  private ideasCampaignConfig: CampaignConfig = { chapters: [] };
  private ideasBlueprints: LevelBlueprint[] = [];
  private ideasLevels: CompiledLevel[] = [];
  private dungeonCampaignConfig: CampaignConfig = { chapters: [] };
  private dungeonBlueprints: LevelBlueprint[] = [];
  private dungeonLevels: CompiledLevel[] = [];
  private icefieldCampaignConfig: CampaignConfig = { chapters: [] };
  private icefieldBlueprints: LevelBlueprint[] = [];
  private icefieldLevels: CompiledLevel[] = [];
  private observatoryCampaignConfig: CampaignConfig = { chapters: [] };
  private observatoryBlueprints: LevelBlueprint[] = [];
  private observatoryLevels: CompiledLevel[] = [];
  private worksCampaignConfig: CampaignConfig = { chapters: [] };
  private worksBlueprints: LevelBlueprint[] = [];
  private worksLevels: CompiledLevel[] = [];
  private volcanoCampaignConfig: CampaignConfig = { chapters: [] };
  private volcanoBlueprints: LevelBlueprint[] = [];
  private volcanoLevels: CompiledLevel[] = [];
  private marshCampaignConfig: CampaignConfig = { chapters: [] };
  private marshBlueprints: LevelBlueprint[] = [];
  private marshLevels: CompiledLevel[] = [];
  private stationCampaignConfig: CampaignConfig = { chapters: [] };
  private stationBlueprints: LevelBlueprint[] = [];
  private stationLevels: CompiledLevel[] = [];
  private powerCampaignConfig: CampaignConfig = { chapters: [] };
  private powerBlueprints: LevelBlueprint[] = [];
  private powerLevels: CompiledLevel[] = [];
  private laboratoryCampaignConfig: CampaignConfig = { chapters: [] };
  private laboratoryBlueprints: LevelBlueprint[] = [];
  private laboratoryLevels: CompiledLevel[] = [];
  private treasureCampaignConfig: CampaignConfig = { chapters: [] };
  private treasureBlueprints: LevelBlueprint[] = [];
  private treasureLevels: CompiledLevel[] = [];
  private tutorialCampaignConfig: CampaignConfig = { chapters: [] };
  private tutorialBlueprints: LevelBlueprint[] = [];
  private tutorialLevels: CompiledLevel[] = [];
  /** The playtest-only packs (today the tutorial) are listed and playable only while this is true (Playtest mode on). */
  private playtestPacksVisible = false;
  private datFormatConfig!: DatFormatConfig;
  private motifsConfig!: MotifsConfig;
  private motifAnnotations: MotifAnnotations = {};

  private builtInLevels: CompiledLevel[] = [];
  private ultimatePacks: LevelPack[] = [];
  private proceduralLevels: CompiledLevel[] = [];
  /** The library read from IndexedDB: imported packs and the packs the player created. */
  private storedPacks: LevelPack[] = [];
  /** True while IndexedDB cannot be read: the custom pack then lives in localStorage. */
  private legacyCustomStore = false;
  /** Writes of a pack's levels in flight in this tab, by pack id: a merged write only refreshes memory when it is alone. */
  private readonly pendingPackWrites = new Map<string, number>();
  /** True when the legacy list could not be backed up: it must not be overwritten. */
  private legacyWriteBlocked = false;
  private cc3dMigrationReport: Cc3dMigrationReport | null = null;
  private cclpMoveReport: CclpMoveReport | null = null;
  /** The bytes of the bundled .DAT packs, kept for the load-time move of stored packs (read both ways on demand). */
  private bundledDatPacks: FetchedPack[] = [];
  /** The level ids of each lazily decoded bundled pack, known from its index before any decode. */
  private readonly indexedLevelIds = new WeakMap<LevelPack, readonly string[]>();
  /** True when a bundled .DAT pack the move needs as a reference was not fetched or could not be read this start. */
  private bundledDatMissing = false;
  private cclpReferencesIncomplete = false;
  private activePackId: string = BUILTIN_PACK_IDS.CAMPAIGN;

  public async loadAll(): Promise<void> {
    const gamePromise = this.fetchJson<GameConfig>(CONFIG_ENDPOINTS.GAME, REQUIRED_CONFIG_KEYS.GAME);
    // Pack downloads only need game.json, so they overlap with the other config fetches.
    const packsPromise = gamePromise.then(
      (game) => this.fetchUltimatePacks(game.ultimatePacks || []),
      () => [] as FetchedPack[]
    );

    const [game, tiles, cc3dTiles, cc2Tiles, monsters, audio, levels, campaign, excavation, citadel, ideas, dungeon, icefield, observatory, works, volcano, marsh, station, power, laboratory, treasure, tutorial, datFormat, motifs, motifAnnotations] = await Promise.all([
      gamePromise,
      this.fetchJson<TilesConfig>(CONFIG_ENDPOINTS.TILES, REQUIRED_CONFIG_KEYS.TILES),
      this.fetchJson<Pick<TilesConfig, 'tiles'>>(CONFIG_ENDPOINTS.CC3D_TILES, REQUIRED_CONFIG_KEYS.CC3D_TILES),
      this.fetchJson<Cc2ReservedConfig>(CONFIG_ENDPOINTS.CC2_TILES, REQUIRED_CONFIG_KEYS.CC2_TILES),
      this.fetchJson<MonstersConfig>(CONFIG_ENDPOINTS.MONSTERS, REQUIRED_CONFIG_KEYS.MONSTERS),
      this.fetchJson<AudioConfig>(CONFIG_ENDPOINTS.AUDIO, REQUIRED_CONFIG_KEYS.AUDIO),
      this.fetchJson<LevelsConfig>(CONFIG_ENDPOINTS.LEVELS, REQUIRED_CONFIG_KEYS.LEVELS),
      this.fetchOptionalCampaign(),
      this.fetchOptionalExcavation(),
      this.fetchOptionalCitadel(),
      this.fetchOptionalIdeas(),
      this.fetchOptionalDungeon(),
      this.fetchOptionalIcefield(),
      this.fetchOptionalObservatory(),
      this.fetchOptionalWorks(),
      this.fetchOptionalVolcano(),
      this.fetchOptionalMarsh(),
      this.fetchOptionalStation(),
      this.fetchOptionalPower(),
      this.fetchOptionalLaboratory(),
      this.fetchOptionalTreasure(),
      this.fetchOptionalTutorial(),
      this.fetchJson<DatFormatConfig>(CONFIG_ENDPOINTS.DAT_FORMAT, REQUIRED_CONFIG_KEYS.DAT_FORMAT),
      this.fetchJson<MotifsConfig>(CONFIG_ENDPOINTS.MOTIFS, REQUIRED_CONFIG_KEYS.MOTIFS),
      this.fetchJson<MotifAnnotations>(CONFIG_ENDPOINTS.MOTIF_ANNOTATIONS, REQUIRED_CONFIG_KEYS.MOTIF_ANNOTATIONS)
    ]);

    this.applyConfigs({
      game,
      tiles,
      cc3dTiles,
      cc2Tiles,
      monsters,
      audio,
      levels,
      campaign,
      excavationLevels: excavation.levels,
      excavationCampaign: excavation.campaign,
      citadelLevels: citadel.levels,
      citadelCampaign: citadel.campaign,
      ideasLevels: ideas.levels,
      ideasCampaign: ideas.campaign,
      dungeonLevels: dungeon.levels,
      dungeonCampaign: dungeon.campaign,
      icefieldLevels: icefield.levels,
      icefieldCampaign: icefield.campaign,
      observatoryLevels: observatory.levels,
      observatoryCampaign: observatory.campaign,
      worksLevels: works.levels,
      worksCampaign: works.campaign,
      volcanoLevels: volcano.levels,
      volcanoCampaign: volcano.campaign,
      marshLevels: marsh.levels,
      marshCampaign: marsh.campaign,
      stationLevels: station.levels,
      stationCampaign: station.campaign,
      powerLevels: power.levels,
      powerCampaign: power.campaign,
      laboratoryLevels: laboratory.levels,
      laboratoryCampaign: laboratory.campaign,
      treasureLevels: treasure.levels,
      treasureCampaign: treasure.campaign,
      tutorialLevels: tutorial.levels,
      tutorialCampaign: tutorial.campaign,
      datFormat,
      motifs,
      motifAnnotations
    });
    // Playtest mode decides whether the playtest-only packs exist for this page, before the saved pack is looked up.
    this.playtestPacksVisible = this.readStorage(game.storage.playtestEnabledKey) === PLAYTEST_FLAG_ON;
    const fetchedPacks = await packsPromise;
    this.bundledDatPacks = fetchedPacks;
    this.bundledDatMissing = (game.ultimatePacks ?? []).some(
      (d) => d.ruleset !== undefined && d.rulesProfile !== undefined && !fetchedPacks.some((f) => f.descriptor.id === d.id)
    );
    this.ultimatePacks = this.decodeUltimatePacks(fetchedPacks);
    // The store name and the level size bounds come from game.json, so the
    // stored packs are read only once the configs are installed.
    await this.loadStoredPacks();
    // The bytes were kept only for the stored pack move: release them.
    this.bundledDatPacks = [];

    const savedPackId = this.readStorage(this.gameConfig.storage.activePackKey);
    if (savedPackId && this.getAllPacks().some((p) => p.id === savedPackId && p.levels.length > 0)) {
      this.activePackId = savedPackId;
    } else if (savedPackId !== null && (PLAYTEST_ONLY_PACK_IDS.includes(savedPackId) || RETIRED_PACK_IDS.includes(savedPackId))) {
      // A retired pack, or a playtest-only one while Playtest mode is off: forget it as the saved pack.
      this.resetActivePack();
    }
    this.warmBundledPacksWhenIdle();
  }

  /**
   * Installs an already parsed config bundle and compiles the built-in levels.
   * Used by loadAll and by tests, which read the config files from disk.
   */
  public applyConfigs(bundle: ConfigBundle): void {
    const graphicsErrors = findGraphicsConfigErrors(
      bundle.game.graphics,
      bundle.game.palette,
      new Set(Object.keys(bundle.tiles.tiles)),
      new Set(Object.keys(bundle.monsters.entities))
    );
    if (graphicsErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.GAME, graphicsErrors.join('; '));
    }
    const maxFileBytes: unknown = bundle.game.import?.maxFileBytes;
    if (typeof maxFileBytes !== 'number' || !Number.isInteger(maxFileBytes) || maxFileBytes <= 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.GAME, 'import.maxFileBytes must be a positive integer');
    }
    const maxLevels: unknown = bundle.game.import.maxLevels;
    if (typeof maxLevels !== 'number' || !Number.isInteger(maxLevels) || maxLevels <= 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.GAME, 'import.maxLevels must be a positive integer');
    }
    const importZipErrors = findImportZipConfigErrors(bundle.game.import.zip);
    if (importZipErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.GAME, importZipErrors.join('; '));
    }
    const importDatSetErrors = findImportDatSetConfigErrors(bundle.game.import);
    if (importDatSetErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.GAME, importDatSetErrors.join('; '));
    }
    const blockPuzzleErrors = findBlockPuzzleConfigErrors(bundle.game.blockPuzzle);
    if (blockPuzzleErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.GAME, blockPuzzleErrors.join('; '));
    }
    const twsReplayErrors = findTwsReplayConfigErrors(bundle.game.twsReplay);
    if (twsReplayErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.GAME, twsReplayErrors.join('; '));
    }
    const campaignGuardErrors = findCampaignGuardConfigErrors(bundle.game.campaignGuard);
    if (campaignGuardErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.GAME, campaignGuardErrors.join('; '));
    }
    const touchErrors = [...findTouchConfigErrors(bundle.game.touch), ...findGamepadConfigErrors(bundle.game.gamepad)];
    if (touchErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.GAME, touchErrors.join('; '));
    }
    const tunableErrors = findGameTunableErrors(bundle.game);
    if (tunableErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.GAME, tunableErrors.join('; '));
    }
    const cc2CharacterErrors = findCc2CharacterConfigErrors(bundle.game, bundle.tiles.tiles);
    if (cc2CharacterErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.GAME, cc2CharacterErrors.join('; '));
    }
    const laserErrors = findLaserConfigErrors(bundle.tiles.tiles);
    if (laserErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, laserErrors.join('; '));
    }
    const swivelErrors = findSwivelConfigErrors(bundle.tiles.tiles);
    if (swivelErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, swivelErrors.join('; '));
    }
    const characterItemErrors = findCharacterItemConfigErrors(bundle.tiles.tiles);
    if (characterItemErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, characterItemErrors.join('; '));
    }
    const railErrors = findRailConfigErrors(bundle.tiles.tiles);
    if (railErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, railErrors.join('; '));
    }
    const facingTurnErrors = findFacingTurnConfigErrors(bundle.tiles.tiles);
    if (facingTurnErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, facingTurnErrors.join('; '));
    }
    const signalErrors = findSignalConfigErrors(bundle.tiles.tiles);
    if (signalErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, signalErrors.join('; '));
    }
    const colorErrors = findColorChannelConfigErrors(bundle.tiles.tiles, bundle.monsters.entities);
    if (colorErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, colorErrors.join('; '));
    }
    const slowTimeErrors = findSlowTimeConfigErrors(bundle.tiles.tiles);
    if (slowTimeErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, slowTimeErrors.join('; '));
    }
    const speedBootsErrors = findSpeedBootsConfigErrors(bundle.tiles.tiles);
    if (speedBootsErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, speedBootsErrors.join('; '));
    }
    const eyeBootsErrors = findEyeBootsConfigErrors(bundle.tiles.tiles);
    if (eyeBootsErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, eyeBootsErrors.join('; '));
    }
    const pullBootsErrors = findPullBootsConfigErrors(bundle.tiles.tiles);
    if (pullBootsErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, pullBootsErrors.join('; '));
    }
    const chargeErrors = findChargeConfigErrors(bundle.tiles.tiles);
    if (chargeErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, chargeErrors.join('; '));
    }
    const gateErrors = findGateConfigErrors(bundle.tiles.tiles);
    if (gateErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, gateErrors.join('; '));
    }
    const fishGateErrors = findFishGateAndExitErrors(bundle.tiles.tiles);
    if (fishGateErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, fishGateErrors.join('; '));
    }
    const format14Errors = findFormat14ConfigErrors(bundle.tiles.tiles, bundle.monsters.entities);
    if (format14Errors.tiles.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, format14Errors.tiles.join('; '));
    }
    if (format14Errors.monsters.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.MONSTERS, format14Errors.monsters.join('; '));
    }
    const format15Errors = findFormat15ConfigErrors(bundle.tiles.tiles, bundle.monsters.entities);
    if (format15Errors.tiles.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, format15Errors.tiles.join('; '));
    }
    if (format15Errors.monsters.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.MONSTERS, format15Errors.monsters.join('; '));
    }
    const format16Errors = findFormat16ConfigErrors(bundle.tiles.tiles);
    if (format16Errors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, format16Errors.join('; '));
    }
    const format17Errors = findFormat17ConfigErrors(bundle.tiles.tiles);
    if (format17Errors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, format17Errors.join('; '));
    }
    const relayErrors = findRelayPadConfigErrors(bundle.tiles.tiles);
    if (relayErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, relayErrors.join('; '));
    }
    const wiredErrors = findWiredDeviceConfigErrors(bundle.tiles.tiles);
    if (wiredErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, wiredErrors.join('; '));
    }
    const transmogrifierErrors = findTransmogrifierConfigErrors(bundle.tiles.tiles, bundle.monsters.entities);
    if (transmogrifierErrors.tiles.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.TILES, transmogrifierErrors.tiles.join('; '));
    }
    if (transmogrifierErrors.monsters.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.MONSTERS, transmogrifierErrors.monsters.join('; '));
    }
    const turretErrors = findTurretConfigErrors(bundle.monsters.entities);
    if (turretErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.MONSTERS, turretErrors.join('; '));
    }
    const pushArrowErrors = findPushArrowConfigErrors(bundle.monsters.entities);
    if (pushArrowErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.MONSTERS, pushArrowErrors.join('; '));
    }
    const chainPushErrors = findChainPushConfigErrors(bundle.monsters.entities);
    if (chainPushErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.MONSTERS, chainPushErrors.join('; '));
    }
    const steeringErrors = findSteeringConfigErrors(bundle.tiles.tiles, bundle.monsters.entities);
    if (steeringErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.MONSTERS, steeringErrors.join('; '));
    }
    const droppedActorErrors = findDroppedActorConfigErrors(bundle.tiles.tiles, bundle.monsters.entities);
    if (droppedActorErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.MONSTERS, droppedActorErrors.join('; '));
    }
    const behaviourErrors = findMonsterBehaviourConfigErrors(bundle.tiles.tiles, bundle.monsters.entities);
    if (behaviourErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.MONSTERS, behaviourErrors.join('; '));
    }
    const shotErrors = findShotConfigErrors(bundle.tiles.tiles, bundle.monsters.entities);
    if (shotErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.MONSTERS, shotErrors.join('; '));
    }
    const cc3dTileErrors = findCc3dTileErrors(bundle.cc3dTiles, bundle.tiles.tiles);
    if (cc3dTileErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.CC3D_TILES, cc3dTileErrors.join('; '));
    }
    const cc2Errors = findCc2Errors(bundle.cc2Tiles, bundle.tiles.tiles, bundle.cc3dTiles.tiles, bundle.monsters.entities);
    if (cc2Errors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.CC2_TILES, cc2Errors.join('; '));
    }
    const datFormatErrors = findDatFormatErrors(bundle.datFormat, bundle.game.grid);
    if (datFormatErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.DAT_FORMAT, datFormatErrors.join('; '));
    }
    const audioErrors = findAudioConfigErrors(bundle.audio, bundle.game.themes, bundle.game.endlessUi?.musicTrackIds);
    if (audioErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.AUDIO, audioErrors.join('; '));
    }
    const campaignErrors = findCampaignConfigErrors(
      bundle.campaign,
      bundle.levels.levels.map((level) => level.id)
    );
    if (campaignErrors.length > 0) {
      throw new ConfigLoadError(CONFIG_ENDPOINTS.CAMPAIGN, campaignErrors.join('; '));
    }
    this.gameConfig = bundle.game;
    this.tilesConfig = bundle.tiles;
    this.cc3dTilesConfig = bundle.cc3dTiles;
    this.cc2Config = bundle.cc2Tiles ?? { tiles: {}, entities: {} };
    this.monstersConfig = bundle.monsters;
    this.audioConfig = bundle.audio;
    this.levelsConfig = bundle.levels;
    this.campaignConfig = bundle.campaign;
    let excavationLevels = bundle.excavationLevels ?? { levels: [] };
    let excavationCampaign = bundle.excavationCampaign ?? { chapters: [] };
    const excavationErrors = findPilotConfigErrors(
      excavationLevels.levels,
      excavationCampaign,
      bundle.levels.levels.map((level) => level.id),
      EXCAVATION_LEVEL_ID_PREFIX
    );
    if (excavationErrors.length > 0) {
      console.warn(`Excavation pack ignored: ${excavationErrors.join('; ')}`);
      excavationLevels = { levels: [] };
      excavationCampaign = { chapters: [] };
    }
    this.excavationCampaignConfig = excavationCampaign;
    this.excavationBlueprints = excavationLevels.levels;
    let citadelLevels = bundle.citadelLevels ?? { levels: [] };
    let citadelCampaign = bundle.citadelCampaign ?? { chapters: [] };
    const citadelErrors = findPilotConfigErrors(
      citadelLevels.levels,
      citadelCampaign,
      [
        ...bundle.levels.levels.map((level) => level.id),
        ...excavationLevels.levels.map((level) => level.id)
      ],
      CITADEL_LEVEL_ID_PREFIX
    );
    if (citadelErrors.length > 0) {
      console.warn(`Citadel pack ignored: ${citadelErrors.join('; ')}`);
      citadelLevels = { levels: [] };
      citadelCampaign = { chapters: [] };
    }
    this.citadelCampaignConfig = citadelCampaign;
    this.citadelBlueprints = citadelLevels.levels;
    let ideasLevels = bundle.ideasLevels ?? { levels: [] };
    let ideasCampaign = bundle.ideasCampaign ?? { chapters: [] };
    const ideasErrors = findPilotConfigErrors(
      ideasLevels.levels,
      ideasCampaign,
      [
        ...bundle.levels.levels.map((level) => level.id),
        ...excavationLevels.levels.map((level) => level.id),
        ...citadelLevels.levels.map((level) => level.id)
      ],
      IDEAS_LEVEL_ID_PREFIX
    );
    if (ideasErrors.length > 0) {
      console.warn(`Ideas pack ignored: ${ideasErrors.join('; ')}`);
      ideasLevels = { levels: [] };
      ideasCampaign = { chapters: [] };
    }
    this.ideasCampaignConfig = ideasCampaign;
    this.ideasBlueprints = ideasLevels.levels;
    let dungeonLevels = bundle.dungeonLevels ?? { levels: [] };
    let dungeonCampaign = bundle.dungeonCampaign ?? { chapters: [] };
    const dungeonErrors = findPilotConfigErrors(
      dungeonLevels.levels,
      dungeonCampaign,
      [
        ...bundle.levels.levels.map((level) => level.id),
        ...excavationLevels.levels.map((level) => level.id),
        ...citadelLevels.levels.map((level) => level.id),
        ...ideasLevels.levels.map((level) => level.id)
      ],
      DUNGEON_LEVEL_ID_PREFIX
    );
    if (dungeonErrors.length > 0) {
      console.warn(`Dungeon pack ignored: ${dungeonErrors.join('; ')}`);
      dungeonLevels = { levels: [] };
      dungeonCampaign = { chapters: [] };
    }
    this.dungeonCampaignConfig = dungeonCampaign;
    this.dungeonBlueprints = dungeonLevels.levels;
    let icefieldLevels = bundle.icefieldLevels ?? { levels: [] };
    let icefieldCampaign = bundle.icefieldCampaign ?? { chapters: [] };
    const icefieldErrors = findPilotConfigErrors(
      icefieldLevels.levels,
      icefieldCampaign,
      [
        ...bundle.levels.levels.map((level) => level.id),
        ...excavationLevels.levels.map((level) => level.id),
        ...citadelLevels.levels.map((level) => level.id),
        ...ideasLevels.levels.map((level) => level.id),
        ...dungeonLevels.levels.map((level) => level.id)
      ],
      ICEFIELD_LEVEL_ID_PREFIX
    );
    if (icefieldErrors.length > 0) {
      console.warn(`Ice field pack ignored: ${icefieldErrors.join('; ')}`);
      icefieldLevels = { levels: [] };
      icefieldCampaign = { chapters: [] };
    }
    this.icefieldCampaignConfig = icefieldCampaign;
    this.icefieldBlueprints = icefieldLevels.levels;
    let observatoryLevels = bundle.observatoryLevels ?? { levels: [] };
    let observatoryCampaign = bundle.observatoryCampaign ?? { chapters: [] };
    const observatoryErrors = findPilotConfigErrors(
      observatoryLevels.levels,
      observatoryCampaign,
      [
        ...bundle.levels.levels.map((level) => level.id),
        ...excavationLevels.levels.map((level) => level.id),
        ...citadelLevels.levels.map((level) => level.id),
        ...ideasLevels.levels.map((level) => level.id),
        ...dungeonLevels.levels.map((level) => level.id),
        ...icefieldLevels.levels.map((level) => level.id)
      ],
      OBSERVATORY_LEVEL_ID_PREFIX
    );
    if (observatoryErrors.length > 0) {
      console.warn(`Observatory pack ignored: ${observatoryErrors.join('; ')}`);
      observatoryLevels = { levels: [] };
      observatoryCampaign = { chapters: [] };
    }
    this.observatoryCampaignConfig = observatoryCampaign;
    this.observatoryBlueprints = observatoryLevels.levels;
    let worksLevels = bundle.worksLevels ?? { levels: [] };
    let worksCampaign = bundle.worksCampaign ?? { chapters: [] };
    const worksErrors = findPilotConfigErrors(
      worksLevels.levels,
      worksCampaign,
      [
        ...bundle.levels.levels.map((level) => level.id),
        ...excavationLevels.levels.map((level) => level.id),
        ...citadelLevels.levels.map((level) => level.id),
        ...ideasLevels.levels.map((level) => level.id),
        ...dungeonLevels.levels.map((level) => level.id),
        ...icefieldLevels.levels.map((level) => level.id),
        ...observatoryLevels.levels.map((level) => level.id)
      ],
      WORKS_LEVEL_ID_PREFIX
    );
    if (worksErrors.length > 0) {
      console.warn(`Works pack ignored: ${worksErrors.join('; ')}`);
      worksLevels = { levels: [] };
      worksCampaign = { chapters: [] };
    }
    this.worksCampaignConfig = worksCampaign;
    this.worksBlueprints = worksLevels.levels;
    let volcanoLevels = bundle.volcanoLevels ?? { levels: [] };
    let volcanoCampaign = bundle.volcanoCampaign ?? { chapters: [] };
    const volcanoErrors = findPilotConfigErrors(
      volcanoLevels.levels,
      volcanoCampaign,
      [
        ...bundle.levels.levels.map((level) => level.id),
        ...excavationLevels.levels.map((level) => level.id),
        ...citadelLevels.levels.map((level) => level.id),
        ...ideasLevels.levels.map((level) => level.id),
        ...dungeonLevels.levels.map((level) => level.id),
        ...icefieldLevels.levels.map((level) => level.id),
        ...observatoryLevels.levels.map((level) => level.id),
        ...worksLevels.levels.map((level) => level.id)
      ],
      VOLCANO_LEVEL_ID_PREFIX
    );
    if (volcanoErrors.length > 0) {
      console.warn(`Volcano pack ignored: ${volcanoErrors.join('; ')}`);
      volcanoLevels = { levels: [] };
      volcanoCampaign = { chapters: [] };
    }
    this.volcanoCampaignConfig = volcanoCampaign;
    this.volcanoBlueprints = volcanoLevels.levels;
    let marshLevels = bundle.marshLevels ?? { levels: [] };
    let marshCampaign = bundle.marshCampaign ?? { chapters: [] };
    const marshErrors = findPilotConfigErrors(
      marshLevels.levels,
      marshCampaign,
      [
        ...bundle.levels.levels.map((level) => level.id),
        ...excavationLevels.levels.map((level) => level.id),
        ...citadelLevels.levels.map((level) => level.id),
        ...ideasLevels.levels.map((level) => level.id),
        ...dungeonLevels.levels.map((level) => level.id),
        ...icefieldLevels.levels.map((level) => level.id),
        ...observatoryLevels.levels.map((level) => level.id),
        ...worksLevels.levels.map((level) => level.id),
        ...volcanoLevels.levels.map((level) => level.id)
      ],
      MARSH_LEVEL_ID_PREFIX
    );
    if (marshErrors.length > 0) {
      console.warn(`Marsh pack ignored: ${marshErrors.join('; ')}`);
      marshLevels = { levels: [] };
      marshCampaign = { chapters: [] };
    }
    this.marshCampaignConfig = marshCampaign;
    this.marshBlueprints = marshLevels.levels;
    let stationLevels = bundle.stationLevels ?? { levels: [] };
    let stationCampaign = bundle.stationCampaign ?? { chapters: [] };
    const stationErrors = findPilotConfigErrors(
      stationLevels.levels,
      stationCampaign,
      [
        ...bundle.levels.levels.map((level) => level.id),
        ...excavationLevels.levels.map((level) => level.id),
        ...citadelLevels.levels.map((level) => level.id),
        ...ideasLevels.levels.map((level) => level.id),
        ...dungeonLevels.levels.map((level) => level.id),
        ...icefieldLevels.levels.map((level) => level.id),
        ...observatoryLevels.levels.map((level) => level.id),
        ...worksLevels.levels.map((level) => level.id),
        ...volcanoLevels.levels.map((level) => level.id),
        ...marshLevels.levels.map((level) => level.id)
      ],
      STATION_LEVEL_ID_PREFIX
    );
    if (stationErrors.length > 0) {
      console.warn(`Station pack ignored: ${stationErrors.join('; ')}`);
      stationLevels = { levels: [] };
      stationCampaign = { chapters: [] };
    }
    this.stationCampaignConfig = stationCampaign;
    this.stationBlueprints = stationLevels.levels;
    let powerLevels = bundle.powerLevels ?? { levels: [] };
    let powerCampaign = bundle.powerCampaign ?? { chapters: [] };
    const powerErrors = findPilotConfigErrors(
      powerLevels.levels,
      powerCampaign,
      [
        ...bundle.levels.levels.map((level) => level.id),
        ...excavationLevels.levels.map((level) => level.id),
        ...citadelLevels.levels.map((level) => level.id),
        ...ideasLevels.levels.map((level) => level.id),
        ...dungeonLevels.levels.map((level) => level.id),
        ...icefieldLevels.levels.map((level) => level.id),
        ...observatoryLevels.levels.map((level) => level.id),
        ...worksLevels.levels.map((level) => level.id),
        ...volcanoLevels.levels.map((level) => level.id),
        ...marshLevels.levels.map((level) => level.id),
        ...stationLevels.levels.map((level) => level.id)
      ],
      POWER_LEVEL_ID_PREFIX
    );
    if (powerErrors.length > 0) {
      console.warn(`Power pack ignored: ${powerErrors.join('; ')}`);
      powerLevels = { levels: [] };
      powerCampaign = { chapters: [] };
    }
    this.powerCampaignConfig = powerCampaign;
    this.powerBlueprints = powerLevels.levels;
    let laboratoryLevels = bundle.laboratoryLevels ?? { levels: [] };
    let laboratoryCampaign = bundle.laboratoryCampaign ?? { chapters: [] };
    const laboratoryErrors = findPilotConfigErrors(
      laboratoryLevels.levels,
      laboratoryCampaign,
      [
        ...bundle.levels.levels.map((level) => level.id),
        ...excavationLevels.levels.map((level) => level.id),
        ...citadelLevels.levels.map((level) => level.id),
        ...ideasLevels.levels.map((level) => level.id),
        ...dungeonLevels.levels.map((level) => level.id),
        ...icefieldLevels.levels.map((level) => level.id),
        ...observatoryLevels.levels.map((level) => level.id),
        ...worksLevels.levels.map((level) => level.id),
        ...volcanoLevels.levels.map((level) => level.id),
        ...marshLevels.levels.map((level) => level.id),
        ...stationLevels.levels.map((level) => level.id),
        ...powerLevels.levels.map((level) => level.id)
      ],
      LABORATORY_LEVEL_ID_PREFIX
    );
    if (laboratoryErrors.length > 0) {
      console.warn(`Laboratory pack ignored: ${laboratoryErrors.join('; ')}`);
      laboratoryLevels = { levels: [] };
      laboratoryCampaign = { chapters: [] };
    }
    this.laboratoryCampaignConfig = laboratoryCampaign;
    this.laboratoryBlueprints = laboratoryLevels.levels;
    let treasureLevels = bundle.treasureLevels ?? { levels: [] };
    let treasureCampaign = bundle.treasureCampaign ?? { chapters: [] };
    const treasureErrors = findPilotConfigErrors(
      treasureLevels.levels,
      treasureCampaign,
      [
        ...bundle.levels.levels.map((level) => level.id),
        ...excavationLevels.levels.map((level) => level.id),
        ...citadelLevels.levels.map((level) => level.id),
        ...ideasLevels.levels.map((level) => level.id),
        ...dungeonLevels.levels.map((level) => level.id),
        ...icefieldLevels.levels.map((level) => level.id),
        ...observatoryLevels.levels.map((level) => level.id),
        ...worksLevels.levels.map((level) => level.id),
        ...volcanoLevels.levels.map((level) => level.id),
        ...marshLevels.levels.map((level) => level.id),
        ...stationLevels.levels.map((level) => level.id),
        ...powerLevels.levels.map((level) => level.id),
        ...laboratoryLevels.levels.map((level) => level.id)
      ],
      TREASURE_LEVEL_ID_PREFIX
    );
    if (treasureErrors.length > 0) {
      console.warn(`Treasure pack ignored: ${treasureErrors.join('; ')}`);
      treasureLevels = { levels: [] };
      treasureCampaign = { chapters: [] };
    }
    this.treasureCampaignConfig = treasureCampaign;
    this.treasureBlueprints = treasureLevels.levels;
    let tutorialLevels = bundle.tutorialLevels ?? { levels: [] };
    let tutorialCampaign = bundle.tutorialCampaign ?? { chapters: [] };
    const tutorialErrors = findPilotConfigErrors(
      tutorialLevels.levels,
      tutorialCampaign,
      [
        ...bundle.levels.levels.map((level) => level.id),
        ...excavationLevels.levels.map((level) => level.id),
        ...citadelLevels.levels.map((level) => level.id),
        ...ideasLevels.levels.map((level) => level.id),
        ...dungeonLevels.levels.map((level) => level.id),
        ...icefieldLevels.levels.map((level) => level.id),
        ...observatoryLevels.levels.map((level) => level.id),
        ...worksLevels.levels.map((level) => level.id),
        ...volcanoLevels.levels.map((level) => level.id),
        ...marshLevels.levels.map((level) => level.id),
        ...stationLevels.levels.map((level) => level.id),
        ...powerLevels.levels.map((level) => level.id),
        ...laboratoryLevels.levels.map((level) => level.id),
        ...treasureLevels.levels.map((level) => level.id)
      ],
      TUTORIAL_LEVEL_ID_PREFIX
    );
    if (tutorialErrors.length > 0) {
      console.warn(`Tutorial pack ignored: ${tutorialErrors.join('; ')}`);
      tutorialLevels = { levels: [] };
      tutorialCampaign = { chapters: [] };
    }
    this.tutorialCampaignConfig = tutorialCampaign;
    this.tutorialBlueprints = tutorialLevels.levels;
    this.datFormatConfig = bundle.datFormat;
    this.motifsConfig = bundle.motifs;
    this.motifAnnotations = bundle.motifAnnotations;

    this.builtInLevels = bundle.levels.levels.map((bp) => this.compileBlueprint(bp));
    this.excavationLevels = this.excavationBlueprints.map((bp) => this.compileBlueprint(bp));
    this.citadelLevels = this.citadelBlueprints.map((bp) => this.compileBlueprint(bp));
    this.ideasLevels = this.ideasBlueprints.map((bp) => this.compileBlueprint(bp));
    this.dungeonLevels = this.dungeonBlueprints.map((bp) => this.compileBlueprint(bp));
    this.icefieldLevels = this.icefieldBlueprints.map((bp) => this.compileBlueprint(bp));
    this.observatoryLevels = this.observatoryBlueprints.map((bp) => this.compileBlueprint(bp));
    this.worksLevels = this.worksBlueprints.map((bp) => this.compileBlueprint(bp));
    this.volcanoLevels = this.volcanoBlueprints.map((bp) => this.compileBlueprint(bp));
    this.marshLevels = this.marshBlueprints.map((bp) => this.compileBlueprint(bp));
    this.stationLevels = this.stationBlueprints.map((bp) => this.compileBlueprint(bp));
    this.powerLevels = this.powerBlueprints.map((bp) => this.compileBlueprint(bp));
    this.laboratoryLevels = this.laboratoryBlueprints.map((bp) => this.compileBlueprint(bp));
    this.treasureLevels = this.treasureBlueprints.map((bp) => this.compileBlueprint(bp));
    this.tutorialLevels = this.tutorialBlueprints.map((bp) => this.compileBlueprint(bp));
    this.ultimatePacks = [];
    this.proceduralLevels = [];
    this.storedPacks = [];
    this.cc3dMigrationReport = null;
    this.legacyCustomStore = false;
    this.legacyWriteBlocked = false;
    this.activePackId = BUILTIN_PACK_IDS.CAMPAIGN;
  }

  private async fetchUltimatePacks(descriptors: UltimatePackDescriptor[]): Promise<FetchedPack[]> {
    const results = await Promise.all(
      descriptors.map(async (descriptor): Promise<FetchedPack | null> => {
        try {
          const response = await fetch(descriptor.url);
          if (!response.ok) return null;
          return { descriptor, buffer: await response.arrayBuffer() };
        } catch {
          return null;
        }
      })
    );
    return results.filter((r): r is FetchedPack => r !== null);
  }

  private decodeUltimatePacks(fetched: FetchedPack[]): LevelPack[] {
    const descriptors = this.gameConfig.ultimatePacks || [];
    const loaded: LevelPack[] = [];

    for (const { descriptor, buffer } of fetched) {
      try {
        const ruleset = descriptor.ruleset ?? DEFAULT_RULESET;
        // The index walks the records without building levels: the pack decodes when its levels are first read
        const ids = DatCodec.indexBuffer(buffer, descriptor.prefix);
        if (ids.length > 0) {
          const pack: LevelPack = {
            id: descriptor.id,
            name: descriptor.name,
            i18nKey: descriptor.i18nKey,
            builtIn: true,
            levels: createLazyLevels(ids.length, () => {
              const decoded = DatCodec.decodeBuffer(buffer, descriptor.prefix, ruleset);
              applyRulesProfile(decoded, descriptor.rulesProfile);
              return decoded;
            })
          };
          this.indexedLevelIds.set(pack, ids);
          loaded.push(pack);
        }
      } catch {
        // A corrupt bundled pack is skipped, the others stay playable
      }
    }

    const orderMap = new Map(descriptors.map((d, idx) => [d.id, idx]));
    loaded.sort(
      (a, b) =>
        (orderMap.get(a.id) ?? UNORDERED_PACK_RANK) - (orderMap.get(b.id) ?? UNORDERED_PACK_RANK)
    );
    return loaded;
  }

  /** The chapter list is optional: without it the game loads and the campaign shows as a flat list. */
  private async fetchOptionalCampaign(): Promise<CampaignConfig> {
    try {
      return await this.fetchJson<CampaignConfig>(CONFIG_ENDPOINTS.CAMPAIGN, REQUIRED_CONFIG_KEYS.CAMPAIGN);
    } catch (err) {
      console.warn(`Campaign chapters unavailable, the levels are listed without chapters: ${String(err)}`);
      return { chapters: [] };
    }
  }

  /** The excavation campaign pack is optional: without its files the game loads and the pack is simply absent. */
  private async fetchOptionalExcavation(): Promise<{ levels?: PilotLevelsConfig; campaign?: CampaignConfig }> {
    try {
      const [levels, campaign] = await Promise.all([
        this.fetchJson<PilotLevelsConfig>(CONFIG_ENDPOINTS.EXCAVATION_LEVELS, REQUIRED_CONFIG_KEYS.EXCAVATION_LEVELS),
        this.fetchJson<CampaignConfig>(CONFIG_ENDPOINTS.EXCAVATION_CAMPAIGN, REQUIRED_CONFIG_KEYS.EXCAVATION_CAMPAIGN)
      ]);
      return { levels, campaign };
    } catch (err) {
      console.warn(`Excavation pack unavailable: ${String(err)}`);
      return {};
    }
  }

  /** The citadel campaign pack is optional: without its files the game loads and the pack is simply absent. */
  private async fetchOptionalCitadel(): Promise<{ levels?: PilotLevelsConfig; campaign?: CampaignConfig }> {
    try {
      const [levels, campaign] = await Promise.all([
        this.fetchJson<PilotLevelsConfig>(CONFIG_ENDPOINTS.CITADEL_LEVELS, REQUIRED_CONFIG_KEYS.CITADEL_LEVELS),
        this.fetchJson<CampaignConfig>(CONFIG_ENDPOINTS.CITADEL_CAMPAIGN, REQUIRED_CONFIG_KEYS.CITADEL_CAMPAIGN)
      ]);
      return { levels, campaign };
    } catch (err) {
      console.warn(`Citadel pack unavailable: ${String(err)}`);
      return {};
    }
  }

  /** The ideas pack is optional: without its files the game loads and the pack is simply absent. */
  private async fetchOptionalIdeas(): Promise<{ levels?: PilotLevelsConfig; campaign?: CampaignConfig }> {
    try {
      const [levels, campaign] = await Promise.all([
        this.fetchJson<PilotLevelsConfig>(CONFIG_ENDPOINTS.IDEAS_LEVELS, REQUIRED_CONFIG_KEYS.IDEAS_LEVELS),
        this.fetchJson<CampaignConfig>(CONFIG_ENDPOINTS.IDEAS_CAMPAIGN, REQUIRED_CONFIG_KEYS.IDEAS_CAMPAIGN)
      ]);
      return { levels, campaign };
    } catch (err) {
      console.warn(`Ideas pack unavailable: ${String(err)}`);
      return {};
    }
  }

  /** The dungeon pack is optional: without its files the game loads and the pack is simply absent. */
  private async fetchOptionalDungeon(): Promise<{ levels?: PilotLevelsConfig; campaign?: CampaignConfig }> {
    try {
      const [levels, campaign] = await Promise.all([
        this.fetchJson<PilotLevelsConfig>(CONFIG_ENDPOINTS.DUNGEON_LEVELS, REQUIRED_CONFIG_KEYS.DUNGEON_LEVELS),
        this.fetchJson<CampaignConfig>(CONFIG_ENDPOINTS.DUNGEON_CAMPAIGN, REQUIRED_CONFIG_KEYS.DUNGEON_CAMPAIGN)
      ]);
      return { levels, campaign };
    } catch (err) {
      console.warn(`Dungeon pack unavailable: ${String(err)}`);
      return {};
    }
  }

  /** The ice field pack is optional: without its files the game loads and the pack is simply absent. */
  private async fetchOptionalIcefield(): Promise<{ levels?: PilotLevelsConfig; campaign?: CampaignConfig }> {
    try {
      const [levels, campaign] = await Promise.all([
        this.fetchJson<PilotLevelsConfig>(CONFIG_ENDPOINTS.ICEFIELD_LEVELS, REQUIRED_CONFIG_KEYS.ICEFIELD_LEVELS),
        this.fetchJson<CampaignConfig>(CONFIG_ENDPOINTS.ICEFIELD_CAMPAIGN, REQUIRED_CONFIG_KEYS.ICEFIELD_CAMPAIGN)
      ]);
      return { levels, campaign };
    } catch (err) {
      console.warn(`Ice field pack unavailable: ${String(err)}`);
      return {};
    }
  }

  /** The observatory pack is optional: without its files the game loads and the pack is simply absent. */
  private async fetchOptionalObservatory(): Promise<{ levels?: PilotLevelsConfig; campaign?: CampaignConfig }> {
    try {
      const [levels, campaign] = await Promise.all([
        this.fetchJson<PilotLevelsConfig>(CONFIG_ENDPOINTS.OBSERVATORY_LEVELS, REQUIRED_CONFIG_KEYS.OBSERVATORY_LEVELS),
        this.fetchJson<CampaignConfig>(CONFIG_ENDPOINTS.OBSERVATORY_CAMPAIGN, REQUIRED_CONFIG_KEYS.OBSERVATORY_CAMPAIGN)
      ]);
      return { levels, campaign };
    } catch (err) {
      console.warn(`Observatory pack unavailable: ${String(err)}`);
      return {};
    }
  }

  /** The works pack is optional: without its files the game loads and the pack is simply absent. */
  private async fetchOptionalWorks(): Promise<{ levels?: PilotLevelsConfig; campaign?: CampaignConfig }> {
    try {
      const [levels, campaign] = await Promise.all([
        this.fetchJson<PilotLevelsConfig>(CONFIG_ENDPOINTS.WORKS_LEVELS, REQUIRED_CONFIG_KEYS.WORKS_LEVELS),
        this.fetchJson<CampaignConfig>(CONFIG_ENDPOINTS.WORKS_CAMPAIGN, REQUIRED_CONFIG_KEYS.WORKS_CAMPAIGN)
      ]);
      return { levels, campaign };
    } catch (err) {
      console.warn(`Works pack unavailable: ${String(err)}`);
      return {};
    }
  }

  /** The volcano pack is optional: without its files the game loads and the pack is simply absent. */
  private async fetchOptionalVolcano(): Promise<{ levels?: PilotLevelsConfig; campaign?: CampaignConfig }> {
    try {
      const [levels, campaign] = await Promise.all([
        this.fetchJson<PilotLevelsConfig>(CONFIG_ENDPOINTS.VOLCANO_LEVELS, REQUIRED_CONFIG_KEYS.VOLCANO_LEVELS),
        this.fetchJson<CampaignConfig>(CONFIG_ENDPOINTS.VOLCANO_CAMPAIGN, REQUIRED_CONFIG_KEYS.VOLCANO_CAMPAIGN)
      ]);
      return { levels, campaign };
    } catch (err) {
      console.warn(`Volcano pack unavailable: ${String(err)}`);
      return {};
    }
  }

  /** The marsh pack is optional: without its files the game loads and the pack is simply absent. */
  private async fetchOptionalMarsh(): Promise<{ levels?: PilotLevelsConfig; campaign?: CampaignConfig }> {
    try {
      const [levels, campaign] = await Promise.all([
        this.fetchJson<PilotLevelsConfig>(CONFIG_ENDPOINTS.MARSH_LEVELS, REQUIRED_CONFIG_KEYS.MARSH_LEVELS),
        this.fetchJson<CampaignConfig>(CONFIG_ENDPOINTS.MARSH_CAMPAIGN, REQUIRED_CONFIG_KEYS.MARSH_CAMPAIGN)
      ]);
      return { levels, campaign };
    } catch (err) {
      console.warn(`Marsh pack unavailable: ${String(err)}`);
      return {};
    }
  }

  /** The station pack is optional: without its files the game loads and the pack is simply absent. */
  private async fetchOptionalStation(): Promise<{ levels?: PilotLevelsConfig; campaign?: CampaignConfig }> {
    try {
      const [levels, campaign] = await Promise.all([
        this.fetchJson<PilotLevelsConfig>(CONFIG_ENDPOINTS.STATION_LEVELS, REQUIRED_CONFIG_KEYS.STATION_LEVELS),
        this.fetchJson<CampaignConfig>(CONFIG_ENDPOINTS.STATION_CAMPAIGN, REQUIRED_CONFIG_KEYS.STATION_CAMPAIGN)
      ]);
      return { levels, campaign };
    } catch (err) {
      console.warn(`Station pack unavailable: ${String(err)}`);
      return {};
    }
  }

  /** The power pack is optional: without its files the game loads and the pack is simply absent. */
  private async fetchOptionalPower(): Promise<{ levels?: PilotLevelsConfig; campaign?: CampaignConfig }> {
    try {
      const [levels, campaign] = await Promise.all([
        this.fetchJson<PilotLevelsConfig>(CONFIG_ENDPOINTS.POWER_LEVELS, REQUIRED_CONFIG_KEYS.POWER_LEVELS),
        this.fetchJson<CampaignConfig>(CONFIG_ENDPOINTS.POWER_CAMPAIGN, REQUIRED_CONFIG_KEYS.POWER_CAMPAIGN)
      ]);
      return { levels, campaign };
    } catch (err) {
      console.warn(`Power pack unavailable: ${String(err)}`);
      return {};
    }
  }

  /** The laboratory pack is optional: without its files the game loads and the pack is simply absent. */
  private async fetchOptionalLaboratory(): Promise<{ levels?: PilotLevelsConfig; campaign?: CampaignConfig }> {
    try {
      const [levels, campaign] = await Promise.all([
        this.fetchJson<PilotLevelsConfig>(CONFIG_ENDPOINTS.LABORATORY_LEVELS, REQUIRED_CONFIG_KEYS.LABORATORY_LEVELS),
        this.fetchJson<CampaignConfig>(CONFIG_ENDPOINTS.LABORATORY_CAMPAIGN, REQUIRED_CONFIG_KEYS.LABORATORY_CAMPAIGN)
      ]);
      return { levels, campaign };
    } catch (err) {
      console.warn(`Laboratory pack unavailable: ${String(err)}`);
      return {};
    }
  }

  /** The treasure pack is optional: without its files the game loads and the pack is simply absent. */
  private async fetchOptionalTreasure(): Promise<{ levels?: PilotLevelsConfig; campaign?: CampaignConfig }> {
    try {
      const [levels, campaign] = await Promise.all([
        this.fetchJson<PilotLevelsConfig>(CONFIG_ENDPOINTS.TREASURE_LEVELS, REQUIRED_CONFIG_KEYS.TREASURE_LEVELS),
        this.fetchJson<CampaignConfig>(CONFIG_ENDPOINTS.TREASURE_CAMPAIGN, REQUIRED_CONFIG_KEYS.TREASURE_CAMPAIGN)
      ]);
      return { levels, campaign };
    } catch (err) {
      console.warn(`Treasure pack unavailable: ${String(err)}`);
      return {};
    }
  }

  /** The tutorial pack is optional: without its files the game loads and the pack is simply absent. */
  private async fetchOptionalTutorial(): Promise<{ levels?: PilotLevelsConfig; campaign?: CampaignConfig }> {
    try {
      const [levels, campaign] = await Promise.all([
        this.fetchJson<PilotLevelsConfig>(CONFIG_ENDPOINTS.TUTORIAL_LEVELS, REQUIRED_CONFIG_KEYS.TUTORIAL_LEVELS),
        this.fetchJson<CampaignConfig>(CONFIG_ENDPOINTS.TUTORIAL_CAMPAIGN, REQUIRED_CONFIG_KEYS.TUTORIAL_CAMPAIGN)
      ]);
      return { levels, campaign };
    } catch (err) {
      console.warn(`Tutorial pack unavailable: ${String(err)}`);
      return {};
    }
  }

  private async fetchJson<T>(url: string, requiredKeys: readonly string[]): Promise<T> {
    let response: Response;
    try {
      response = await fetch(url);
    } catch (err) {
      throw new ConfigLoadError(url, err instanceof Error ? err.message : String(err));
    }
    if (!response.ok) {
      throw new ConfigLoadError(url, `HTTP ${response.status}`);
    }
    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      throw new ConfigLoadError(url, 'malformed JSON');
    }
    assertConfigShape(url, parsed, requiredKeys);
    return parsed as T;
  }

  private readStorage(suffix: string): string | null {
    try {
      return localStorage.getItem(this.getStorageKey(suffix));
    } catch {
      // Storage blocked (privacy mode, sandboxed frame)
      return null;
    }
  }

  private writeStorage(suffix: string, value: string): void {
    try {
      localStorage.setItem(this.getStorageKey(suffix), value);
    } catch {
      // Storage blocked or full: the caller's work runs again next start
    }
  }

  public getGame(): GameConfig {
    return this.gameConfig;
  }

  public getTiles(): TilesConfig {
    return this.tilesConfig;
  }

  /** The cc3d tile definitions, for the bundle handed to the workers. */
  public getCc3dTiles(): Pick<TilesConfig, 'tiles'> {
    return this.cc3dTilesConfig;
  }

  /** The reserved Chip's Challenge 2 definitions, for the bundle handed to the workers. */
  public getCc2Tiles(): Cc2ReservedConfig {
    return this.cc2Config;
  }

  public getTile(id: string): TileDefinition {
    // Own-property lookups: an id such as "constructor" must not resolve to an Object.prototype member.
    const own = (tiles: Record<string, TileDefinition>): TileDefinition | undefined =>
      Object.hasOwn(tiles, id) ? tiles[id] : undefined;
    return own(this.tilesConfig.tiles) || own(this.cc3dTilesConfig.tiles) || own(this.cc2Config.tiles) || this.tilesConfig.tiles.floor;
  }

  /** True when the id names a tile of the terrain layer in the Epoxy tile set (items and unknown ids are not). */
  public isTerrainTile(id: string): boolean {
    // A reserved CC2 terrain counts: it sits on the terrain layer and acts as a wall.
    const def = Object.prototype.hasOwnProperty.call(this.tilesConfig.tiles, id)
      ? this.tilesConfig.tiles[id]
      : Object.prototype.hasOwnProperty.call(this.cc2Config.tiles, id)
        ? this.cc2Config.tiles[id]
        : undefined;
    return def?.layer === 'terrain';
  }

  public getMonsters(): MonstersConfig {
    return this.monstersConfig;
  }

  public getEntityDef(id: string): EntityDefinition | undefined {
    const { entities } = this.monstersConfig;
    if (Object.hasOwn(entities, id)) return entities[id];
    return Object.hasOwn(this.cc2Config.entities, id) ? this.cc2Config.entities[id] : undefined;
  }

  public getAudio(): AudioConfig {
    return this.audioConfig;
  }

  public getDatFormat(): DatFormatConfig {
    return this.datFormatConfig;
  }

  public getMotifs(): MotifsConfig {
    return this.motifsConfig;
  }

  public getMotifAnnotations(): MotifAnnotations {
    return this.motifAnnotations;
  }

  /** The levels.json legend extended, and overridden, by the motifs.json one. */
  public getPieceLegend(): Record<string, PieceLegendEntry> {
    return { ...this.levelsConfig.legend, ...this.motifsConfig.legend };
  }

  public getAllPacks(): LevelPack[] {
    const packs: LevelPack[] = [
      {
        id: BUILTIN_PACK_IDS.CAMPAIGN,
        name: 'Epoxy',
        i18nKey: 'app.packs.campaign.label',
        builtIn: true,
        levels: this.builtInLevels
      },
      ...this.tutorialPacks(),
      ...this.excavationPacks(),
      ...this.citadelPacks(),
      ...this.ideasPacks(),
      ...this.dungeonPacks(),
      ...this.icefieldPacks(),
      ...this.observatoryPacks(),
      ...this.worksPacks(),
      ...this.volcanoPacks(),
      ...this.marshPacks(),
      ...this.stationPacks(),
      ...this.powerPacks(),
      ...this.laboratoryPacks(),
      ...this.treasurePacks(),
      ...this.ultimatePacks,
      ...this.storedPacks
    ];
    if (this.proceduralLevels.length > 0) {
      packs.push({
        id: BUILTIN_PACK_IDS.PROCEDURAL,
        name: 'Procedural',
        i18nKey: 'app.packs.procedural.label',
        builtIn: true,
        levels: this.proceduralLevels
      });
    }
    return packs;
  }

  /** The tutorial pack, only while it is visible and holds a level. */
  private tutorialPacks(): LevelPack[] {
    if (!this.playtestPacksVisible || this.tutorialLevels.length === 0) return [];
    return [
      {
        id: BUILTIN_PACK_IDS.TUTORIAL,
        name: 'Tutorial',
        i18nKey: 'app.packs.tutorial.label',
        builtIn: true,
        levels: this.tutorialLevels
      }
    ];
  }

  /** The tutorial levels whether or not the pack is visible, for the authoring tools and tests. */
  public getTutorialLevels(): CompiledLevel[] {
    return this.tutorialLevels;
  }

  /** The tutorial level blueprints as loaded. */
  public getTutorialBlueprints(): LevelBlueprint[] {
    return this.tutorialBlueprints;
  }

  /** The chapters of the tutorial pack, in play order. */
  public getTutorialChapters(): CampaignChapter[] {
    return this.tutorialCampaignConfig.chapters;
  }

  /** The excavation campaign pack, when it holds at least one level. */
  private excavationPacks(): LevelPack[] {
    if (this.excavationLevels.length === 0) return [];
    return [
      {
        id: BUILTIN_PACK_IDS.EXCAVATION,
        name: 'Buried Sanctuaries',
        i18nKey: 'app.packs.excavation.label',
        builtIn: true,
        levels: this.excavationLevels
      }
    ];
  }

  /** The excavation campaign levels, for the authoring tools and tests. */
  public getExcavationLevels(): CompiledLevel[] {
    return this.excavationLevels;
  }

  /** The excavation campaign blueprints as loaded. */
  public getExcavationBlueprints(): LevelBlueprint[] {
    return this.excavationBlueprints;
  }

  /** The chapters of the excavation campaign pack, in play order. */
  public getExcavationChapters(): CampaignChapter[] {
    return this.excavationCampaignConfig.chapters;
  }

  /** The citadel campaign pack, when it holds at least one level. */
  private citadelPacks(): LevelPack[] {
    if (this.citadelLevels.length === 0) return [];
    return [
      {
        id: BUILTIN_PACK_IDS.CITADEL,
        name: 'Clockwork Citadel',
        i18nKey: 'app.packs.citadel.label',
        builtIn: true,
        levels: this.citadelLevels
      }
    ];
  }

  /** The citadel campaign levels, for the authoring tools and tests. */
  public getCitadelLevels(): CompiledLevel[] {
    return this.citadelLevels;
  }

  /** The citadel campaign blueprints as loaded. */
  public getCitadelBlueprints(): LevelBlueprint[] {
    return this.citadelBlueprints;
  }

  /** The chapters of the citadel campaign pack, in play order. */
  public getCitadelChapters(): CampaignChapter[] {
    return this.citadelCampaignConfig.chapters;
  }

  /** The ideas pack, when it holds at least one level. */
  private ideasPacks(): LevelPack[] {
    if (this.ideasLevels.length === 0) return [];
    return [
      {
        id: BUILTIN_PACK_IDS.IDEAS,
        name: 'One Idea at a Time',
        i18nKey: 'app.packs.ideas.label',
        builtIn: true,
        levels: this.ideasLevels
      }
    ];
  }

  /** The levels of the ideas pack, for the authoring tools and tests. */
  public getIdeasLevels(): CompiledLevel[] {
    return this.ideasLevels;
  }

  /** The blueprints of the ideas pack as loaded. */
  public getIdeasBlueprints(): LevelBlueprint[] {
    return this.ideasBlueprints;
  }

  /** The chapters of the ideas pack, in play order. */
  public getIdeasChapters(): CampaignChapter[] {
    return this.ideasCampaignConfig.chapters;
  }

  /** The dungeon pack, when it holds at least one level. */
  private dungeonPacks(): LevelPack[] {
    if (this.dungeonLevels.length === 0) return [];
    return [
      {
        id: BUILTIN_PACK_IDS.DUNGEON,
        name: 'Campaign Chapter 1: The Dungeon',
        i18nKey: 'app.packs.dungeon.label',
        builtIn: true,
        levels: this.dungeonLevels
      }
    ];
  }

  /** The levels of the dungeon pack, for the authoring tools and tests. */
  public getDungeonLevels(): CompiledLevel[] {
    return this.dungeonLevels;
  }

  /** The blueprints of the dungeon pack as loaded. */
  public getDungeonBlueprints(): LevelBlueprint[] {
    return this.dungeonBlueprints;
  }

  /** The chapters of the dungeon pack, in play order. */
  public getDungeonChapters(): CampaignChapter[] {
    return this.dungeonCampaignConfig.chapters;
  }

  /** The ice field pack, when it holds at least one level. */
  private icefieldPacks(): LevelPack[] {
    if (this.icefieldLevels.length === 0) return [];
    return [
      {
        id: BUILTIN_PACK_IDS.ICEFIELD,
        name: 'Campaign Chapter 2: The Ice Field',
        i18nKey: 'app.packs.icefield.label',
        builtIn: true,
        levels: this.icefieldLevels
      }
    ];
  }

  /** The levels of the ice field pack, for the authoring tools and tests. */
  public getIcefieldLevels(): CompiledLevel[] {
    return this.icefieldLevels;
  }

  /** The blueprints of the ice field pack as loaded. */
  public getIcefieldBlueprints(): LevelBlueprint[] {
    return this.icefieldBlueprints;
  }

  /** The chapters of the ice field pack, in play order. */
  public getIcefieldChapters(): CampaignChapter[] {
    return this.icefieldCampaignConfig.chapters;
  }

  /** The observatory pack, when it holds at least one level. */
  private observatoryPacks(): LevelPack[] {
    if (this.observatoryLevels.length === 0) return [];
    return [
      {
        id: BUILTIN_PACK_IDS.OBSERVATORY,
        name: 'Campaign Chapter 3: The Observatory',
        i18nKey: 'app.packs.observatory.label',
        builtIn: true,
        levels: this.observatoryLevels
      }
    ];
  }

  /** The levels of the observatory pack, for the authoring tools and tests. */
  public getObservatoryLevels(): CompiledLevel[] {
    return this.observatoryLevels;
  }

  /** The blueprints of the observatory pack as loaded. */
  public getObservatoryBlueprints(): LevelBlueprint[] {
    return this.observatoryBlueprints;
  }

  /** The chapters of the observatory pack, in play order. */
  public getObservatoryChapters(): CampaignChapter[] {
    return this.observatoryCampaignConfig.chapters;
  }

  /** The works pack, when it holds at least one level. */
  private worksPacks(): LevelPack[] {
    if (this.worksLevels.length === 0) return [];
    return [
      {
        id: BUILTIN_PACK_IDS.WORKS,
        name: 'Campaign Chapter 4: The Works',
        i18nKey: 'app.packs.works.label',
        builtIn: true,
        levels: this.worksLevels
      }
    ];
  }

  /** The levels of the works pack, for the authoring tools and tests. */
  public getWorksLevels(): CompiledLevel[] {
    return this.worksLevels;
  }

  /** The blueprints of the works pack as loaded. */
  public getWorksBlueprints(): LevelBlueprint[] {
    return this.worksBlueprints;
  }

  /** The chapters of the works pack, in play order. */
  public getWorksChapters(): CampaignChapter[] {
    return this.worksCampaignConfig.chapters;
  }

  /** The volcano pack, when it holds at least one level. */
  private volcanoPacks(): LevelPack[] {
    if (this.volcanoLevels.length === 0) return [];
    return [
      {
        id: BUILTIN_PACK_IDS.VOLCANO,
        name: 'Campaign Chapter 5: The Volcano',
        i18nKey: 'app.packs.volcano.label',
        builtIn: true,
        levels: this.volcanoLevels
      }
    ];
  }

  /** The levels of the volcano pack, for the authoring tools and tests. */
  public getVolcanoLevels(): CompiledLevel[] {
    return this.volcanoLevels;
  }

  /** The blueprints of the volcano pack as loaded. */
  public getVolcanoBlueprints(): LevelBlueprint[] {
    return this.volcanoBlueprints;
  }

  /** The chapters of the volcano pack, in play order. */
  public getVolcanoChapters(): CampaignChapter[] {
    return this.volcanoCampaignConfig.chapters;
  }

  /** The marsh pack, when it holds at least one level. */
  private marshPacks(): LevelPack[] {
    if (this.marshLevels.length === 0) return [];
    return [
      {
        id: BUILTIN_PACK_IDS.MARSH,
        name: 'Campaign Chapter 6: The Marsh',
        i18nKey: 'app.packs.marsh.label',
        builtIn: true,
        levels: this.marshLevels
      }
    ];
  }

  /** The levels of the marsh pack, for the authoring tools and tests. */
  public getMarshLevels(): CompiledLevel[] {
    return this.marshLevels;
  }

  /** The blueprints of the marsh pack as loaded. */
  public getMarshBlueprints(): LevelBlueprint[] {
    return this.marshBlueprints;
  }

  /** The chapters of the marsh pack, in play order. */
  public getMarshChapters(): CampaignChapter[] {
    return this.marshCampaignConfig.chapters;
  }

  /** The station pack, when it holds at least one level. */
  private stationPacks(): LevelPack[] {
    if (this.stationLevels.length === 0) return [];
    return [
      {
        id: BUILTIN_PACK_IDS.STATION,
        name: 'Campaign Chapter 7: The Station',
        i18nKey: 'app.packs.station.label',
        builtIn: true,
        levels: this.stationLevels
      }
    ];
  }

  /** The levels of the station pack, for the authoring tools and tests. */
  public getStationLevels(): CompiledLevel[] {
    return this.stationLevels;
  }

  /** The blueprints of the station pack as loaded. */
  public getStationBlueprints(): LevelBlueprint[] {
    return this.stationBlueprints;
  }

  /** The chapters of the station pack, in play order. */
  public getStationChapters(): CampaignChapter[] {
    return this.stationCampaignConfig.chapters;
  }

  /** The power pack, when it holds at least one level. */
  private powerPacks(): LevelPack[] {
    if (this.powerLevels.length === 0) return [];
    return [
      {
        id: BUILTIN_PACK_IDS.POWER,
        name: 'Campaign Chapter 8: The Power Station',
        i18nKey: 'app.packs.power.label',
        builtIn: true,
        levels: this.powerLevels
      }
    ];
  }

  /** The levels of the power pack, for the authoring tools and tests. */
  public getPowerLevels(): CompiledLevel[] {
    return this.powerLevels;
  }

  /** The blueprints of the power pack as loaded. */
  public getPowerBlueprints(): LevelBlueprint[] {
    return this.powerBlueprints;
  }

  /** The chapters of the power pack, in play order. */
  public getPowerChapters(): CampaignChapter[] {
    return this.powerCampaignConfig.chapters;
  }

  /** The laboratory pack, when it holds at least one level. */
  private laboratoryPacks(): LevelPack[] {
    if (this.laboratoryLevels.length === 0) return [];
    return [
      {
        id: BUILTIN_PACK_IDS.LABORATORY,
        name: 'Campaign Chapter 9: The Laboratory',
        i18nKey: 'app.packs.laboratory.label',
        builtIn: true,
        levels: this.laboratoryLevels
      }
    ];
  }

  /** The levels of the laboratory pack, for the authoring tools and tests. */
  public getLaboratoryLevels(): CompiledLevel[] {
    return this.laboratoryLevels;
  }

  /** The blueprints of the laboratory pack as loaded. */
  public getLaboratoryBlueprints(): LevelBlueprint[] {
    return this.laboratoryBlueprints;
  }

  /** The chapters of the laboratory pack, in play order. */
  public getLaboratoryChapters(): CampaignChapter[] {
    return this.laboratoryCampaignConfig.chapters;
  }

  /** The treasure pack, when it holds at least one level. */
  private treasurePacks(): LevelPack[] {
    if (this.treasureLevels.length === 0) return [];
    return [
      {
        id: BUILTIN_PACK_IDS.TREASURE,
        name: 'Campaign Chapter 10: The Treasure',
        i18nKey: 'app.packs.treasure.label',
        builtIn: true,
        levels: this.treasureLevels
      }
    ];
  }

  /** The levels of the treasure pack, for the authoring tools and tests. */
  public getTreasureLevels(): CompiledLevel[] {
    return this.treasureLevels;
  }

  /** The blueprints of the treasure pack as loaded. */
  public getTreasureBlueprints(): LevelBlueprint[] {
    return this.treasureBlueprints;
  }

  /** The chapters of the treasure pack, in play order. */
  public getTreasureChapters(): CampaignChapter[] {
    return this.treasureCampaignConfig.chapters;
  }

  /**
   * Shows or hides the playtest-only packs, today the tutorial (they follow Playtest mode). Hiding them while
   * one is the active pack falls back to the campaign. Returns whether the visibility changed.
   */
  public setPlaytestPacksVisible(visible: boolean): boolean {
    if (visible === this.playtestPacksVisible) return false;
    this.playtestPacksVisible = visible;
    if (!visible && PLAYTEST_ONLY_PACK_IDS.includes(this.activePackId)) this.resetActivePack();
    return true;
  }

  /**
   * Storage key of the resume point for a pack. Only the campaign keeps the historical slot; every other
   * pack has a slot of its own, so playing it never overwrites the campaign resume point.
   */
  public getSaveSlotKey(packId: string): string {
    const base = this.gameConfig.storage.saveSlotKey;
    const own = packId !== BUILTIN_PACK_IDS.CAMPAIGN;
    return this.getStorageKey(own ? `${base}${SAVE_SLOT_PACK_SEPARATOR}${packId}` : base);
  }

  /** The chapters of the pack being played; empty for a pack without chapters. */
  public getActivePackChapters(): CampaignChapter[] {
    if (this.activePackId === BUILTIN_PACK_IDS.CAMPAIGN) return this.campaignConfig.chapters;
    if (this.activePackId === BUILTIN_PACK_IDS.EXCAVATION) return this.excavationCampaignConfig.chapters;
    if (this.activePackId === BUILTIN_PACK_IDS.CITADEL) return this.citadelCampaignConfig.chapters;
    if (this.activePackId === BUILTIN_PACK_IDS.IDEAS) return this.ideasCampaignConfig.chapters;
    if (this.activePackId === BUILTIN_PACK_IDS.DUNGEON) return this.dungeonCampaignConfig.chapters;
    if (this.activePackId === BUILTIN_PACK_IDS.ICEFIELD) return this.icefieldCampaignConfig.chapters;
    if (this.activePackId === BUILTIN_PACK_IDS.OBSERVATORY) return this.observatoryCampaignConfig.chapters;
    if (this.activePackId === BUILTIN_PACK_IDS.WORKS) return this.worksCampaignConfig.chapters;
    if (this.activePackId === BUILTIN_PACK_IDS.VOLCANO) return this.volcanoCampaignConfig.chapters;
    if (this.activePackId === BUILTIN_PACK_IDS.MARSH) return this.marshCampaignConfig.chapters;
    if (this.activePackId === BUILTIN_PACK_IDS.STATION) return this.stationCampaignConfig.chapters;
    if (this.activePackId === BUILTIN_PACK_IDS.POWER) return this.powerCampaignConfig.chapters;
    if (this.activePackId === BUILTIN_PACK_IDS.LABORATORY) return this.laboratoryCampaignConfig.chapters;
    if (this.activePackId === BUILTIN_PACK_IDS.TREASURE) return this.treasureCampaignConfig.chapters;
    if (this.activePackId === BUILTIN_PACK_IDS.TUTORIAL) return this.tutorialCampaignConfig.chapters;
    return [];
  }

  public setProceduralLevels(levels: CompiledLevel[]): void {
    this.proceduralLevels = levels;
    this.setActivePackId(BUILTIN_PACK_IDS.PROCEDURAL);
  }

  public getActivePackId(): string {
    return this.activePackId;
  }

  public setActivePackId(packId: string): void {
    const found = this.getAllPacks().find((p) => p.id === packId);
    if (found && found.levels.length > 0) {
      this.activePackId = packId;
      try {
        localStorage.setItem(this.getStorageKey(this.gameConfig.storage.activePackKey), packId);
      } catch {
        // Ignore storage error
      }
    }
  }

  /** The chapters of the Epoxy campaign, in play order. */
  public getCampaignChapters(): CampaignChapter[] {
    return this.campaignConfig.chapters;
  }

  public getLevels(): CompiledLevel[] {
    const pack = this.getAllPacks().find((p) => p.id === this.activePackId);
    if (pack && pack.levels.length > 0) {
      // A bundled pack that turns out empty once decoded falls back like a missing one
      decodeLazyLevels(pack.levels);
      if (pack.levels.length > 0) return pack.levels;
    }
    return this.builtInLevels;
  }

  // ---------------------------------------------------------------------------
  // Library of stored packs: imported packs and the packs the player creates
  // ---------------------------------------------------------------------------

  /**
   * Reads the stored library, then moves the levels the editor used to keep in
   * localStorage into the custom pack. Called once the configs are installed.
   */
  public async loadStoredPacks(): Promise<void> {
    const stored = await LevelPackStorage.loadAllPacks();
    // null means unreadable, not empty: the custom pack then stays in localStorage.
    this.legacyCustomStore = stored === null;
    this.legacyWriteBlocked = false;
    this.storedPacks = stored ?? [];
    await this.migrateLegacyCustomLevels();
    await this.dedupeStoredLevelIds();
    await this.migrateStoredCc3dLevels();
    if (isCclpStoredPackMoveEnabled()) await this.moveStoredDatPacksToCclpSafely();
  }

  /**
   * The move rewrites stored player data once and must never stop the app from starting: any unexpected failure is logged,
   * leaves no record, and the move is tried again at the next start.
   */
  private async moveStoredDatPacksToCclpSafely(): Promise<void> {
    try {
      await this.moveStoredDatPacksToCclp();
    } catch (err) {
      console.warn(`Stored pack move to the CCLP engine failed, it will be tried again: ${String(err)}`);
      this.cclpMoveReport = null;
    }
  }

  /**
   * Packs imported from a .DAT file before community sets played the CCLP engine keep an older reading. Each one that
   * planCclpPackMove proves can move is written once, whole, with the same pack and level ids, through a read-check-write
   * transaction: a pack changed in storage since it was read (another tab) or one whose record lost a level to validation is
   * left as it is. The move runs until it completes once (every movable pack written), then only the record it left is read:
   * the version it ran at and the .DAT packs it kept, for the one-time notice.
   */
  private async moveStoredDatPacksToCclp(): Promise<void> {
    // An empty library has nothing to move: no plan, no decode, no record (a pack imported later is not an old import).
    this.cclpMoveReport = null;
    // An unreadable library is unknown, not empty: nothing is judged and nothing is recorded until it can be read.
    if (this.legacyCustomStore) return;
    if (!this.storedPacks.some((p) => p.builtIn !== true)) return;
    const recordKey = this.gameConfig.storage.cclpStoredMoveKey;
    const liveIds = new Set(this.storedPacks.map((p) => p.id));
    const record = recordKey ? parseCclpMoveRecord(this.readStorage(recordKey)) : null;
    if (record && record.version >= CCLP_STORED_MOVE_VERSION) {
      const kept = record.kept.filter((id) => liveIds.has(id));
      this.cclpMoveReport = kept.length > 0 ? { movedPacks: 0, keptPackIds: kept } : null;
      return;
    }
    let references: CclpReferenceSet[] | null = null;
    this.cclpReferencesIncomplete = false;
    const { mapWidth, mapHeight } = this.gameConfig.grid;
    const context = {
      isCloneMachine: (id: string) => this.tilesConfig.tiles[id]?.isCloneMachine === true,
      mapWidth,
      mapHeight,
      passwordSignature,
      officialSignatures: this.gameConfig.officialCc1Signatures ?? [],
      references: async () => (references ??= await this.cclpReferenceSets()),
      oldImportCutoffMs: CCLP_IMPORT_RELEASE_MS
    };
    let movedPacks = 0;
    let complete = true;
    const keptCandidates: string[] = [];
    for (const pack of this.storedPacks.filter((p) => p.builtIn !== true)) {
      const plan = await planCclpPackMove(pack, context);
      keptCandidates.push(...(isKeptVerdict(plan.verdict) ? [pack.id] : []));
      if (plan.verdict !== 'moved') continue;
      const read = canonicalJson(pack);
      const outcome = await LevelPackStorage.replacePackIfUnchanged(
        plan.pack,
        (stored, rawLevelCount) => stored !== null && rawLevelCount === pack.levels.length && canonicalJson(stored) === read
      );
      if (outcome !== 'written') {
        // Changed elsewhere, or not committed: memory keeps the pack as read, and the next start tries again.
        complete = false;
        continue;
      }
      this.upsertStoredPack(plan.pack);
      movedPacks++;
    }
    // A bundled reference that is missing (a failed fetch or decode) makes every "changed" or "unknown" verdict unsure: no
    // pack is reported as kept and no record is written, so the next start judges again.
    const referencesSure = !this.bundledDatMissing && !this.cclpReferencesIncomplete;
    if (!referencesSure) complete = false;
    const keptPackIds = referencesSure ? keptCandidates : [];
    if (complete && recordKey) this.writeStorage(recordKey, JSON.stringify({ version: CCLP_STORED_MOVE_VERSION, kept: keptPackIds }));
    this.cclpMoveReport = movedPacks > 0 || keptPackIds.length > 0 ? { movedPacks, keptPackIds } : null;
  }

  /** The bundled .DAT packs of the CCLP engine, read the classic way and the way a fresh import reads them today. */
  private async cclpReferenceSets(): Promise<CclpReferenceSet[]> {
    const sets: CclpReferenceSet[] = [];
    for (const { descriptor, buffer } of this.bundledDatPacks) {
      if (descriptor.rulesProfile === undefined || descriptor.ruleset === undefined) continue;
      try {
        const classic = DatCodec.decodeBuffer(buffer, descriptor.prefix, DEFAULT_RULESET);
        const lynx = DatCodec.decodeBuffer(buffer, descriptor.prefix, descriptor.ruleset);
        applyRulesProfile(lynx, descriptor.rulesProfile);
        sets.push({ signature: await passwordSignature(classic), classic, lynx });
      } catch {
        // A corrupt bundled pack is no reference: a stored copy of it stays as it is, and the run is not recorded
        this.cclpReferencesIncomplete = true;
      }
    }
    return sets;
  }

  /** What the load-time move of stored .DAT packs did, once: null when there is nothing to tell or it was already told. */
  public takeCclpMoveReport(): CclpMoveReport | null {
    const report = this.cclpMoveReport;
    this.cclpMoveReport = null;
    return report;
  }

  /**
   * Packs stored before CC3D imports became Epoxy levels hold 'cc3d' levels. Each is replaced by its Epoxy conversion
   * (same id, CC3D payload kept) and the pack is written once; a pack with no CC3D level left is not touched again.
   * A refused write keeps the stored pack as it was and the converted copy plays from memory; the next start retries.
   */
  private async migrateStoredCc3dLevels(): Promise<void> {
    let converted = 0;
    let kept = 0;
    for (const pack of this.storedPacks.filter((p) => p.builtIn !== true)) {
      const migration = migrateCc3dPack(pack);
      kept += migration.kept;
      if (migration.converted === 0) continue;
      this.upsertStoredPack(migration.pack);
      // Only a written pack is reported: after a refused write the next start converts again, and would announce again.
      if (await this.persistPack(migration.pack)) converted += migration.converted;
    }
    this.cc3dMigrationReport = converted > 0 ? { converted, kept } : null;
  }

  /** What the load-time CC3D migration did, once: null when it converted nothing or was already reported. */
  public takeCc3dMigrationReport(): Cc3dMigrationReport | null {
    const report = this.cc3dMigrationReport;
    this.cc3dMigrationReport = null;
    return report;
  }

  /**
   * Imports used to keep the ids from the file, so two packs could hold the same
   * level id and share its records. The first holder keeps its ids; a later pack
   * gets scoped ids and is written again. A failed write keeps the new ids in memory.
   */
  private async dedupeStoredLevelIds(): Promise<void> {
    const builtIn = this.getAllPacks().filter((p) => p.builtIn === true);
    const { packs, changed } = dedupeLevelIdsAcrossPacks(builtIn, this.storedPacks, (p) => this.packLevelIds(p));
    if (changed.length === 0) return;
    this.storedPacks = packs;
    // A refused write is not reported: the next start finds the same duplicates and renames them again.
    for (const pack of changed) await this.persistPack(pack);
  }

  /**
   * The legacy list is removed only after the custom pack holding it is
   * written; entries that fail validation are copied, raw, to a backup key
   * first. A failed write leaves localStorage untouched and the levels
   * playable from memory. Running it again changes nothing.
   */
  private async migrateLegacyCustomLevels(): Promise<void> {
    const key = this.getStorageKey(this.gameConfig.storage.customLevelsKey);
    let raw: string | null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      return;
    }
    if (!raw) return;
    const legacy = parseLegacyCustomLevels(raw, this.getLevelSizeBounds());

    if (this.legacyCustomStore) {
      // The first write to the legacy key replaces the entries that were dropped,
      // so the raw text is kept aside before anything can overwrite it.
      if (legacy.dropped && !this.backUpRawLegacy(raw)) this.legacyWriteBlocked = true;
      if (legacy.levels.length > 0) {
        const custom = userPacks.createLabelledPack(BUILTIN_PACK_IDS.CUSTOM, CUSTOM_PACK_I18N_KEY);
        this.storedPacks.push({ ...custom, levels: userPacks.renumberLevels(legacy.levels) });
      }
      return;
    }

    const existing = this.storedPacks.find((p) => p.id === BUILTIN_PACK_IDS.CUSTOM);
    const known = new Set(existing?.levels.map((l) => l.id));
    // A level the dedupe renamed in the custom pack is still known under its original id.
    const isKnown = (id: string) => known.has(id) || known.has(scopedLevelId(BUILTIN_PACK_IDS.CUSTOM, id));
    const fresh = legacy.levels.filter((l) => !isKnown(l.id));
    // The stored pack wins for an id both hold; the legacy version is kept aside when it differs.
    const overridden = legacy.levels.some((l) => {
      const held = existing?.levels.find((e) => e.id === l.id);
      return held !== undefined && !sameLevelContent(held, l);
    });
    if (fresh.length > 0) {
      const base = existing ?? userPacks.createLabelledPack(BUILTIN_PACK_IDS.CUSTOM, CUSTOM_PACK_I18N_KEY);
      const merged: LevelPack = { ...base, levels: userPacks.renumberLevels([...base.levels, ...fresh]) };
      this.upsertStoredPack(merged);
      if (!(await LevelPackStorage.savePack(merged))) return;
    }
    if ((legacy.dropped || overridden) && !this.backUpRawLegacy(raw)) return;
    try {
      localStorage.removeItem(key);
    } catch {
      // The legacy list stays; the next start finds nothing new to add and tries again.
    }
  }

  /** Copies the raw legacy text to the backup key. False when storage refused it. */
  private backUpRawLegacy(raw: string): boolean {
    try {
      localStorage.setItem(this.getStorageKey(this.gameConfig.storage.customLevelsBackupKey), raw);
      return true;
    } catch {
      return false;
    }
  }

  private findStoredPack(packId: string): LevelPack | undefined {
    return this.storedPacks.find((p) => p.id === packId);
  }

  private upsertStoredPack(pack: LevelPack): void {
    const index = this.storedPacks.findIndex((p) => p.id === pack.id);
    if (index >= 0) this.storedPacks[index] = pack;
    else this.storedPacks.push(pack);
  }

  /** Writes one pack; the custom pack goes to localStorage while IndexedDB is unreadable. */
  private async persistPack(pack: LevelPack): Promise<boolean> {
    if (this.legacyCustomStore && pack.id === BUILTIN_PACK_IDS.CUSTOM) {
      return this.writeLegacyCustom(pack.levels);
    }
    return LevelPackStorage.savePack(pack);
  }

  private async persistDeletion(packId: string): Promise<boolean> {
    this.beginPackWrite(packId);
    try {
      if (this.legacyCustomStore && packId === BUILTIN_PACK_IDS.CUSTOM) {
        return this.writeLegacyCustom([]);
      }
      return await LevelPackStorage.deletePack(packId);
    } finally {
      this.endPackWrite(packId);
    }
  }

  private writeLegacyCustom(levels: readonly CompiledLevel[]): boolean {
    if (this.legacyWriteBlocked) return false;
    try {
      const key = this.getStorageKey(this.gameConfig.storage.customLevelsKey);
      if (levels.length === 0) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(levels));
      return true;
    } catch {
      return false;
    }
  }

  /** Keeps the pack in memory whatever happens, then writes it. Returns whether the write committed. */
  private async commitPack(pack: LevelPack): Promise<boolean> {
    this.applyPack(pack);
    this.beginPackWrite(pack.id);
    try {
      return await this.persistPack(pack);
    } finally {
      this.endPackWrite(pack.id);
    }
  }

  /**
   * Like commitPack, for a change to the levels of a pack: the write is rebuilt from the stored pack, so a level another
   * tab saved since this one loaded is kept, and this tab picks it up. `rebase` applies the same change to the stored pack
   * and returns null when it cannot (the pack in memory is written as is). A failed read-transform-write falls back to
   * writing the pack in memory. Returns the pack as it is in memory after the write.
   */
  private async commitPackMerged(
    pack: LevelPack,
    rebase: (stored: LevelPack) => LevelPack | null
  ): Promise<{ persisted: boolean; pack: LevelPack }> {
    this.applyPack(pack);
    if (this.legacyCustomStore && pack.id === BUILTIN_PACK_IDS.CUSTOM) {
      // The legacy list may have been changed by another tab: merge into what it holds now
      const merged = this.rebaseOnLegacyStore(pack, rebase);
      this.applyPack(merged);
      return { persisted: await this.persistPack(merged), pack: merged };
    }
    this.beginPackWrite(pack.id);
    let abandoned = false;
    try {
      const written = await LevelPackStorage.updatePack(pack.id, (stored) => {
        // Deleted in this tab since the write was queued: nothing is written, so the pack is not brought back.
        if (!this.findStoredPack(pack.id)) {
          abandoned = true;
          throw new Error('pack deleted');
        }
        return stored ? (rebase(this.normalizeStoredPack(stored)) ?? pack) : pack;
      });
      if (abandoned) return { persisted: true, pack };
      if (!written) return { persisted: await this.persistPack(pack), pack };
      // While another write of this pack is in flight, memory already holds a newer state than this snapshot.
      if (this.pendingPackWrites.get(pack.id) === 1 && this.findStoredPack(pack.id)) this.applyPack(written);
      return { persisted: true, pack: written };
    } finally {
      this.endPackWrite(pack.id);
    }
  }

  /** A stored record with the load-time normalization applied (CC3D conversion, level ids unique across the library). */
  private normalizeStoredPack(stored: LevelPack): LevelPack {
    const converted = migrateCc3dPack(stored).pack;
    const builtIn = this.getAllPacks().filter((p) => p.builtIn === true);
    const library = this.storedPacks.some((p) => p.id === converted.id)
      ? this.storedPacks.map((p) => (p.id === converted.id ? converted : p))
      : [...this.storedPacks, converted];
    return dedupeLevelIdsAcrossPacks(builtIn, library, (p) => this.packLevelIds(p)).packs.find((p) => p.id === converted.id) ?? converted;
  }

  private beginPackWrite(packId: string): void {
    this.pendingPackWrites.set(packId, (this.pendingPackWrites.get(packId) ?? 0) + 1);
  }

  private endPackWrite(packId: string): void {
    const left = (this.pendingPackWrites.get(packId) ?? 1) - 1;
    if (left > 0) this.pendingPackWrites.set(packId, left);
    else this.pendingPackWrites.delete(packId);
  }

  /** The pack with its levels re-read from the legacy localStorage list, the change applied on top; the pack as is when unreadable. */
  private rebaseOnLegacyStore(pack: LevelPack, rebase: (stored: LevelPack) => LevelPack | null): LevelPack {
    try {
      const raw = localStorage.getItem(this.getStorageKey(this.gameConfig.storage.customLevelsKey));
      if (!raw) return pack;
      const legacy = parseLegacyCustomLevels(raw, this.getLevelSizeBounds());
      if (legacy.dropped || legacy.levels.length === 0) return pack;
      return rebase({ ...pack, levels: legacy.levels }) ?? pack;
    } catch {
      return pack;
    }
  }

  /** Puts the pack in memory, and leaves the campaign if that emptied the active pack. */
  private applyPack(pack: LevelPack): void {
    this.upsertStoredPack(pack);
    if (pack.levels.length === 0 && this.activePackId === pack.id) this.resetActivePack();
  }

  /** Writes what memory holds for a pack now, not an older snapshot; true when it was deleted since. */
  private async persistLatest(packId: string): Promise<boolean> {
    const latest = this.findStoredPack(packId);
    return latest ? this.persistPack(latest) : true;
  }

  /** Falls back to the campaign, for when the active pack disappears or empties. */
  private resetActivePack(): void {
    this.activePackId = BUILTIN_PACK_IDS.CAMPAIGN;
    try {
      localStorage.setItem(this.getStorageKey(this.gameConfig.storage.activePackKey), this.activePackId);
    } catch {
      // Ignore storage error
    }
  }

  private takenPackIds(): Set<string> {
    return new Set(this.getAllPacks().map((p) => p.id));
  }

  private takenLevelIds(): Set<string> {
    return new Set(this.getAllPacks().flatMap((p) => this.packLevelIds(p)));
  }

  /** The ids of a pack's levels; a bundled pack answers from its index without decoding. */
  private packLevelIds(pack: LevelPack): readonly string[] {
    return this.indexedLevelIds.get(pack) ?? pack.levels.map((l) => l.id);
  }

  /**
   * Decodes the bundled packs still undecoded, one per idle callback, so opening the pack manager later does not stall.
   * Does nothing where requestIdleCallback does not exist (tests, old browsers).
   */
  public warmBundledPacksWhenIdle(): void {
    if (typeof requestIdleCallback !== 'function') return;
    const pending = this.ultimatePacks.filter((p) => !isLazyLevelsDecoded(p.levels));
    const step = (): void => {
      const next = pending.shift();
      if (!next) return;
      // applyConfigs may have replaced the packs since this was queued: never decode a stale one
      if (this.ultimatePacks.includes(next)) decodeLazyLevels(next.levels);
      requestIdleCallback(step);
    };
    requestIdleCallback(step);
  }

  /** Ids of every level of every pack. */
  public getTakenLevelIds(): Set<string> {
    return this.takenLevelIds();
  }

  /** A level id no pack of the library holds. `from` is the level taking it: a converted one stays converted. */
  public newLevelId(from?: Pick<CompiledLevel, 'id' | 'cc3dSource'>): string {
    return userPacks.generateLevelId(this.takenLevelIds(), Date.now, from ? userPacks.keptIdSuffix(from) : '');
  }

  /** The packs the player can edit: every pack but the built-in ones, empty ones included. */
  public getEditablePacks(): LevelPack[] {
    return this.storedPacks.filter((p) => p.builtIn !== true);
  }

  public isEditablePack(packId: string): boolean {
    return this.getEditablePacks().some((p) => p.id === packId);
  }

  /**
   * Registers an imported pack for this session and persists it. Levels get
   * unique ids first. A failed write keeps the pack in memory: `persisted`
   * is false and the caller tells the user it lasts for this session only.
   */
  public async registerImportedPack(
    rawName: string,
    levels: CompiledLevel[],
    options: { scopeIds?: boolean; metadata?: PackMetadata; sourceHash?: string } = {}
  ): Promise<{ pack: LevelPack; persisted: boolean }> {
    // Every format is held to the limit of a pack name; only new packs are touched, stored ones keep their name and id.
    const name = userPacks.normalizePackName(rawName) || CUSTOM_PACK_FALLBACK_NAME;
    const baseId = `pack_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    const takenPacks = this.takenPackIds();
    let stamp = Date.now();
    while (takenPacks.has(`${baseId}_${stamp}`)) stamp += 1;
    const cleanId = `${baseId}_${stamp}`;
    const pack: LevelPack = {
      id: cleanId,
      name,
      builtIn: false,
      ...clampPackMetadata(options.metadata, this.gameConfig.packMetadata),
      ...(options.sourceHash ? { sourceHash: options.sourceHash } : {}),
      levels: ensureUniqueLevelIds(options.scopeIds === false ? levels : scopeLevelIds(levels.map(withContentSeed), cleanId), cleanId)
    };
    this.storedPacks.push(pack);
    const persisted = await this.persistPack(pack);
    this.setActivePackId(pack.id);
    return { pack, persisted };
  }

  /** Creates an empty pack the player owns. */
  public async createUserPack(name: string): Promise<PackResult> {
    const pack = userPacks.createUserPack(name, this.takenPackIds());
    if (!pack) return FAILED;
    return { ok: true, pack, persisted: await this.commitPack(pack) };
  }

  public async renamePack(packId: string, name: string): Promise<PackResult> {
    const pack = this.findStoredPack(packId);
    const renamed = pack ? userPacks.renamePack(pack, name) : null;
    if (!renamed) return FAILED;
    return { ok: true, pack: renamed, persisted: await this.commitPack(renamed) };
  }

  /** Sets the author and/or description of a pack; a blank value clears the field. */
  public async setPackMetadata(packId: string, patch: PackMetadata): Promise<PackResult> {
    const pack = this.findStoredPack(packId);
    if (!pack) return FAILED;
    const next = withPackMetadata(pack, patch, this.gameConfig.packMetadata);
    if (next === pack) return { ok: true, pack, persisted: true };
    return { ok: true, pack: next, persisted: await this.commitPack(next) };
  }

  /** Deletes any pack that is not built in. The active pack falls back to the campaign. */
  public async deletePack(packId: string): Promise<PackOperationResult> {
    const removed = this.findStoredPack(packId);
    if (!removed) return FAILED;
    this.storedPacks = this.storedPacks.filter((p) => p.id !== packId);
    if (this.activePackId === packId) this.resetActivePack();
    const persisted = await this.persistDeletion(packId);
    // A pack whose deletion was not stored comes back at the next start: it keeps its sidecars.
    if (persisted) {
      await this.releaseCc2Sources(removed);
      await TwsFiles.forget(packId);
      this.forgetSaveSlot(packId);
    }
    return { ok: true, persisted };
  }

  /** Removes the resume point of a deleted pack; the campaign slot is never touched. */
  private forgetSaveSlot(packId: string): void {
    if (packId === BUILTIN_PACK_IDS.CAMPAIGN) return;
    try {
      localStorage.removeItem(this.getSaveSlotKey(packId));
    } catch {
      // Storage blocked: the stale resume point is harmless and never matches another pack
    }
  }

  /** Drops the stored CC2 sources of a deleted pack that no remaining pack still names. */
  private async releaseCc2Sources(removed: LevelPack): Promise<void> {
    const hashes = cc2SourceHashes(removed.levels);
    if (hashes.length === 0) return;
    const kept = new Set(this.storedPacks.flatMap((pack) => cc2SourceHashes(pack.levels)));
    await Cc2SourceStorage.deleteMany(hashes.filter((hash) => !kept.has(hash)));
  }

  public async deleteImportedPack(packId: string): Promise<PackOperationResult> {
    return this.deletePack(packId);
  }

  /**
   * Saves a level into a pack: replaces the level holding the same id, else
   * appends it. The custom pack is created on first use. `number` is set from
   * the position in that pack.
   */
  public async saveLevelToPack(packId: string, level: CompiledLevel): Promise<SaveLevelResult> {
    let pack = this.findStoredPack(packId);
    if (!pack && packId === BUILTIN_PACK_IDS.CUSTOM) {
      pack = userPacks.createLabelledPack(BUILTIN_PACK_IDS.CUSTOM, CUSTOM_PACK_I18N_KEY);
    }
    if (!pack) return { ...FAILED, index: -1 };
    const next = userPacks.upsertLevel(pack, level);
    const committed = await this.commitPackMerged(next, (stored) => userPacks.upsertLevel(stored, level));
    return {
      ok: true,
      index: committed.pack.levels.findIndex((l) => l.id === level.id),
      persisted: committed.persisted
    };
  }

  public async removeLevelFromPack(packId: string, levelId: string): Promise<PackOperationResult> {
    const pack = this.findStoredPack(packId);
    if (!pack || !pack.levels.some((l) => l.id === levelId)) return FAILED;
    const committed = await this.commitPackMerged(userPacks.removeLevel(pack, levelId), (stored) =>
      userPacks.removeLevel(stored, levelId)
    );
    return { ok: true, persisted: committed.persisted };
  }

  /** Moves the level at index `from` so it ends up at index `to`. */
  public async moveLevelInPack(packId: string, from: number, to: number): Promise<PackOperationResult> {
    const pack = this.findStoredPack(packId);
    if (!pack) return FAILED;
    const next = userPacks.moveLevel(pack, from, to);
    if (next === pack) return FAILED;
    const movedId = pack.levels[from].id;
    const committed = await this.commitPackMerged(next, (stored) => userPacks.moveLevelTo(stored, movedId, to));
    return { ok: true, persisted: committed.persisted };
  }

  /** Moves the level with this id so it ends up at `index`; a level already there is a success with nothing to store. */
  public async moveLevelToIndex(packId: string, levelId: string, index: number): Promise<PackOperationResult> {
    const pack = this.findStoredPack(packId);
    if (!pack) return FAILED;
    const next = userPacks.moveLevelTo(pack, levelId, index);
    if (next === pack) return pack.levels[index]?.id === levelId ? { ok: true, persisted: true } : FAILED;
    const committed = await this.commitPackMerged(next, (stored) => userPacks.moveLevelTo(stored, levelId, index));
    return { ok: true, persisted: committed.persisted };
  }

  /** Inserts a copy of the level right after it, under a new id. */
  public async duplicateLevelInPack(packId: string, levelId: string): Promise<LevelResult> {
    const pack = this.findStoredPack(packId);
    const original = pack?.levels.find((l) => l.id === levelId);
    const next = pack && original ? userPacks.duplicateLevel(pack, levelId, this.newLevelId(original)) : null;
    if (!next || !pack) return FAILED;
    const index = pack.levels.findIndex((l) => l.id === levelId) + 1;
    const copy = next.levels[index];
    // The copy keeps its place after the original; when the original is gone from the stored pack it is appended.
    const committed = await this.commitPackMerged(next, (stored) =>
      stored.levels.some((l) => l.id === copy.id)
        ? stored
        : (userPacks.duplicateLevel(stored, levelId, copy.id) ?? userPacks.addLevel(stored, copy))
    );
    return { ok: true, level: copy, persisted: committed.persisted };
  }

  /** Appends a copy of a level to another pack, under a new id. */
  public async copyLevelToPack(fromPackId: string, levelId: string, toPackId: string): Promise<LevelResult> {
    const source = this.getAllPacks().find((p) => p.id === fromPackId);
    const destination = this.findStoredPack(toPackId);
    if (!source || !destination || fromPackId === toPackId) return FAILED;
    const original = source.levels.find((l) => l.id === levelId);
    if (!original) return FAILED;
    const next = userPacks.copyLevelToPack(source, levelId, destination, this.newLevelId(original));
    if (!next) return FAILED;
    const copy = next.levels[next.levels.length - 1];
    const committed = await this.commitPackMerged(next, (stored) =>
      stored.levels.some((l) => l.id === copy.id) ? stored : userPacks.addLevel(stored, copy)
    );
    return { ok: true, level: copy, persisted: committed.persisted };
  }

  /** Moves a level to another pack. It keeps its id unless the destination already holds it. */
  public async moveLevelToPack(fromPackId: string, levelId: string, toPackId: string): Promise<LevelResult> {
    const source = this.findStoredPack(fromPackId);
    const destination = this.findStoredPack(toPackId);
    if (!source || !destination || fromPackId === toPackId) return FAILED;
    const moved = userPacks.moveLevelToPack(source, levelId, destination);
    if (!moved) return FAILED;
    // Both packs change in memory before any write is awaited, and each write reads the pack as it is
    // then, so a save made during the first write is neither lost nor overwritten by a stale snapshot.
    // The destination is written first so a failure in between duplicates the level instead of losing it.
    this.applyPack(moved.destination);
    this.applyPack(moved.source);
    this.beginPackWrite(toPackId);
    this.beginPackWrite(fromPackId);
    let destinationOk: boolean;
    let sourceOk: boolean;
    try {
      destinationOk = await this.persistLatest(toPackId);
      sourceOk = await this.persistLatest(fromPackId);
    } finally {
      this.endPackWrite(toPackId);
      this.endPackWrite(fromPackId);
    }
    return {
      ok: true,
      level: moved.destination.levels[moved.destination.levels.length - 1],
      persisted: destinationOk && sourceOk
    };
  }

  /**
   * The pack as a shareable file, or null for an unknown or empty pack. The caller passes the
   * display name (the translated label of a pack that has an i18n key); it defaults to the pack name.
   */
  public exportPackJson(
    packId: string,
    displayName?: string,
    compact = false,
    cc2Sources?: Readonly<Record<string, string>>
  ): string | null {
    const pack = this.getAllPacks().find((p) => p.id === packId);
    return pack && pack.levels.length > 0
      ? serializePack(
          displayName?.trim() || pack.name,
          // The kept CC3D source stays on this device (like the raw CC2 files): a file or a link never carries it.
          // Where the source alone marks a converted level (a migrated one), the id of the file has to say it.
          pack.levels.map((stored) => {
            const { cc3dSource: _kept, ...level } = stored;
            return isConvertedCc3dLevel(level) ? level : { ...level, id: `${level.id}${userPacks.keptIdSuffix(stored)}` };
          }),
          { author: pack.author, description: pack.description },
          compact,
          cc2Sources
        )
      : null;
  }

  /** Reads the pack held by a share link, validated as a file import would be; nothing is stored. */
  public readSharedPack(hash: string): Promise<SharedPackResult> {
    return readSharedPack(hash, {
      bounds: this.getLevelSizeBounds(),
      takenLevelIds: this.takenLevelIds(),
      metadataLimits: this.gameConfig.packMetadata,
      textLimits: this.gameConfig.levelText,
      share: this.gameConfig.share
    });
  }

  /** The pack imported from the shared text with this hash, if the library still holds it. */
  public findPackBySourceHash(sourceHash: string): LevelPack | null {
    return this.getAllPacks().find((p) => p.sourceHash === sourceHash) ?? null;
  }

  /**
   * Adds the pack held by a file made with exportPackJson. `sourceHash` marks a pack that
   * came from a share link, so the same link can be recognised later.
   */
  public async importPackJson(text: string, options: { sourceHash?: string } = {}): Promise<ImportPackJsonResult> {
    const parsed = parsePackJson(
      text,
      this.getLevelSizeBounds(),
      this.takenLevelIds(),
      Date.now,
      this.gameConfig.packMetadata,
      this.gameConfig.levelText
    );
    if (!parsed.ok) return parsed;
    const { pack, persisted } = await this.registerImportedPack(parsed.name, parsed.levels, {
      scopeIds: false,
      metadata: { author: parsed.author, description: parsed.description },
      sourceHash: options.sourceHash
    });
    // A share link never brings raw sources, even a forged one that carries the field.
    if (parsed.cc2Sources && options.sourceHash === undefined) await storeCc2Sources(parsed.cc2Sources);
    return { ok: true, pack, persisted, ...(parsed.dropped ? { dropped: parsed.dropped } : {}) };
  }

  public getStorageKey(suffix: string): string {
    return `${ENV_CONFIG.STORAGE_PREFIX}${suffix}`;
  }

  /**
   * Compiles a blueprint into a playable level. Blueprints may come from an
   * imported file, so coordinates are bounds-checked: an invalid player start
   * rejects the level, out-of-grid entities and links are dropped.
   */
  public compileBlueprint(bp: LevelBlueprint): CompiledLevel {
    const levelId = typeof bp.id === 'string' ? bp.id : String(bp.number);
    const { width: mapWidth, height: mapHeight } = this.blueprintSize(bp, levelId);
    const inGrid = (x: unknown, y: unknown) => isInBounds(x, y, mapWidth, mapHeight);

    if (bp.ruleset === 'cc3d') {
      // A blueprint cannot carry the cc3d data the engine of that ruleset reads.
      throw new Error(`${levelId}: the cc3d ruleset cannot be declared by a JSON level`);
    }
    const start = bp.playerStart;
    if (!start || !inGrid(start.x, start.y)) {
      throw new InvalidLevelError(levelId, 'player start missing or outside the grid');
    }
    if (!isFiniteNumber(bp.number)) {
      throw new InvalidLevelError(levelId, 'level number is not a number', 'unreadable');
    }
    const terrain: string[][] = Array.from({ length: mapHeight }, () =>
      Array.from({ length: mapWidth }, () => 'floor')
    );
    const items: (string | null)[][] = Array.from({ length: mapHeight }, () =>
      Array.from({ length: mapWidth }, () => null)
    );

    // An exported level carries its items as a grid; a hand-written one as placements.
    const itemGrid = bp.itemGrid ?? (isItemGrid(bp.items) ? bp.items : undefined);
    const placements = isItemGrid(bp.items) ? undefined : bp.items;
    if (bp.terrain) {
      for (let y = 0; y < mapHeight; y++) {
        for (let x = 0; x < mapWidth; x++) {
          const cell: unknown = bp.terrain[y]?.[x];
          terrain[y][x] = typeof cell === 'string' && cell ? cell : 'floor';
          const item: unknown = itemGrid?.[y]?.[x];
          items[y][x] = typeof item === 'string' && item ? item : null;
        }
      }
    } else if (bp.rows) {
      for (let y = 0; y < Math.min(mapHeight, bp.rows.length); y++) {
        const row = bp.rows[y];
        for (let x = 0; x < Math.min(mapWidth, row.length); x++) {
          const ch = row[x];
          const entry = this.levelsConfig.legend[ch];
          if (entry) {
            terrain[y][x] = entry.terrain;
            if (entry.item) {
              items[y][x] = entry.item;
            }
          }
        }
      }
    }

    if (bp.terrainOverrides) {
      for (const ov of bp.terrainOverrides) {
        if (typeof ov.id === 'string' && ov.id && ov.y >= 0 && ov.y < mapHeight && ov.x >= 0 && ov.x < mapWidth) {
          terrain[ov.y][ov.x] = ov.id;
        }
      }
    }

    if (placements) {
      for (const it of placements) {
        if (it.y >= 0 && it.y < mapHeight && it.x >= 0 && it.x < mapWidth) {
          items[it.y][it.x] = it.id;
        }
      }
    }

    const extraPlayers = normalizeExtraPlayers(bp.extraPlayers, start, mapWidth, mapHeight);
    const cellEdges = normalizeCellEdges(bp.cellEdges, terrain, bp.ruleset);
    const cellHints = normalizeCellHints(bp.cellHints, mapWidth, mapHeight);
    const railTracks = normalizeRailTracks(bp.railTracks, terrain, bp.ruleset);
    const underlays = normalizeUnderlays(bp.underlays, terrain, bp.ruleset);
    const launcherLinks = normalizeLauncherLinks(bp.launcherLinks, terrain, bp.ruleset, underlays);
    const signalLinks = normalizeSignalLinks(bp.signalLinks, terrain, bp.ruleset, underlays, undefined, isCc2LevelData(bp.cc2));

    return {
      id: levelId,
      ...(typeof bp.theme === 'string' ? { theme: bp.theme } : {}),
      ...(typeof bp.solution === 'string' ? { solution: bp.solution } : {}),
      ...(isBlockBudget(bp.blockBudget) ? { blockBudget: { waters: bp.blockBudget.waters, targets: bp.blockBudget.targets } } : {}),
      ...(isCc2LevelData(bp.cc2) ? { cc2: withValidTeleportNets(bp.cc2) } : {}),
      ...(bp.rulesFlavor === 'cc' ? { rulesFlavor: bp.rulesFlavor } : {}),
      // The CCLP profile lives only on a Lynx level; anywhere else it is dropped.
      ...(bp.rulesProfile === 'cclp' && bp.ruleset === 'lynx' ? { rulesProfile: bp.rulesProfile } : {}),
      ...(isWinRule(bp.winRule) ? { winRule: bp.winRule } : {}),
      // Chip is the default character and stays unwritten, so a level played by Chip is the same record as before.
      ...(isPlayerCharacter(bp.character) && bp.character !== DEFAULT_PLAYER_CHARACTER ? { character: bp.character } : {}),
      ...(isRuleset(bp.ruleset) && bp.ruleset !== DEFAULT_RULESET ? { ruleset: bp.ruleset } : {}),
      number: bp.number,
      ...(typeof bp.titleKey === 'string' ? { titleKey: bp.titleKey } : {}),
      ...(typeof bp.customTitle === 'string' ? { customTitle: bp.customTitle } : {}),
      ...(typeof bp.hintKey === 'string' ? { hintKey: bp.hintKey } : {}),
      ...(typeof bp.customHint === 'string' ? { customHint: bp.customHint } : {}),
      ...(typeof bp.author === 'string' && bp.author.trim() ? { author: bp.author.trim() } : {}),
      password: (typeof bp.password === 'string' && bp.password
        ? bp.password
        : DEFAULT_LEVEL_PASSWORD
      ).toUpperCase(),
      timeLimitSeconds: toNonNegative(bp.timeLimitSeconds),
      chipsRequired: toNonNegative(bp.chipsRequired),
      playerStart: {
        x: start.x,
        y: start.y,
        dir: isDirection(start.dir) ? start.dir : DEFAULT_START_DIRECTION
      },
      terrain,
      items,
      ...(extraPlayers ? { extraPlayers } : {}),
      ...(cellEdges ? { cellEdges } : {}),
      ...(cellHints ? { cellHints } : {}),
      ...(railTracks ? { railTracks } : {}),
      ...(underlays ? { underlays } : {}),
      ...(launcherLinks ? { launcherLinks } : {}),
      ...(signalLinks ? { signalLinks } : {}),
      entities: asArray(bp.entities)
        .filter((e) => inGrid(e.x, e.y) && typeof e.type === 'string')
        .map((e) => ({ ...e, dir: isDirection(e.dir) ? e.dir : DEFAULT_START_DIRECTION })),
      trapLinks: asArray(bp.trapLinks)
        .filter((l) => inGrid(l.buttonX, l.buttonY) && inGrid(l.trapX, l.trapY))
        .map((l) => ({ ...l })),
      cloneLinks: asArray(bp.cloneLinks)
        .filter((l) => inGrid(l.buttonX, l.buttonY) && inGrid(l.clonerX, l.clonerY))
        .map((l) => ({ ...l }))
    };
  }

  /**
   * Compiles the blueprints of a JSON import. A list longer than `import.maxLevels` is refused
   * before any of it is compiled; the text of every compiled level is cut to the level text limits.
   */
  public compileImportedBlueprints(list: readonly LevelBlueprint[]): CompiledLevel[] {
    const max = this.gameConfig.import.maxLevels;
    if (list.length > max) throw new ImportLimitError(max);
    return list.map((bp, index) => this.compileImportedBlueprint(bp, index));
  }

  /** Compiles one imported blueprint at `index` of its file, its text fields cut to the level text limits. */
  public compileImportedBlueprint(bp: LevelBlueprint, index = 0): CompiledLevel {
    assertImportedBlueprint(bp, `#${index + 1}`);
    return clampLevelText(this.compileBlueprint(bp), this.gameConfig.levelText);
  }

  /** Longest author and description a pack keeps. */
  public getPackMetadataLimits(): PackMetadataLimits {
    return this.gameConfig.packMetadata;
  }

  /** Bounds of the Playtest recorder and of its rating form. */
  public getPlaytestConfig(): PlaytestConfig {
    return this.gameConfig.playtest;
  }

  /** Longest text fields a stored, imported or shared level keeps. */
  public getLevelTextLimits(): LevelTextConfig {
    return this.gameConfig.levelText;
  }

  /** Width and height a .json level or a custom pack may have. */
  public getLevelSizeBounds(): LevelSizeBounds {
    return levelSizeBoundsOf(this.gameConfig.grid);
  }

  /**
   * The size of a blueprint comes from its terrain grid when it has one, else
   * from its legend rows (their count and the widest row); a blueprint with
   * neither gets the default map size. A size outside the configured bounds
   * rejects the level.
   */
  private blueprintSize(bp: LevelBlueprint, levelId: string): GridSize {
    const grid = this.gameConfig.grid;
    const source: ReadonlyArray<{ length: number }> | null =
      Array.isArray(bp.terrain) && bp.terrain.length > 0
        ? bp.terrain
        : Array.isArray(bp.rows) && bp.rows.length > 0
          ? bp.rows
          : null;
    if (!source) {
      return { width: grid.mapWidth, height: grid.mapHeight };
    }
    const size = {
      width: source.reduce((widest, row) => Math.max(widest, row.length), 0),
      height: source.length
    };
    if (!isSizeWithinBounds(size, levelSizeBoundsOf(grid))) {
      throw new InvalidLevelError(
        levelId,
        `level size ${size.width}x${size.height} is outside ${grid.minLevelSize}..${grid.maxLevelSize}`
      );
    }
    return size;
  }
}

/** True when two levels hold the same data; their position in a pack (`number`) does not count. */
function sameLevelContent(a: CompiledLevel, b: CompiledLevel): boolean {
  return deepEqual({ ...a, number: 0 }, { ...b, number: 0 });
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every(
    (key) => key in b && deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
  );
}

function toNonNegative(value: unknown): number {
  return isFiniteNumber(value) && value > 0 ? Math.floor(value) : 0;
}

function isItemGrid(
  items: LevelBlueprint['items']
): items is (string | null)[][] {
  return Array.isArray(items) && Array.isArray(items[0]);
}

function asArray<T>(value: T[] | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

export const ConfigRegistry = new ConfigRegistryService();

registerTerrainTileLookup((id) => (ConfigRegistry.isTerrainTile(id) ? ConfigRegistry.getTile(id) : undefined));
registerCcCadenceLookup((type) => ConfigRegistry.getEntityDef(type));

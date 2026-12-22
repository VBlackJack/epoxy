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
import { isInBounds, normalizeUnderlays } from '../config/ConfigValidation';
import { DEFAULT_LEVEL_PASSWORD } from '../config/constants';
import { cellEdgeMask } from '../core/EdgeRules';
import { underlayMap } from '../core/Underlays';
import { hasColorChannelContent, hasEpoxyOnlyMonsterContent, hasLaserContent, hasSignalContent, isEpoxyOnlyItemId } from '../core/RulesetFeatures';
import {
  DEFAULT_CLONE_TEMPLATE_TYPE,
  DEFAULT_FACING,
  DEFAULT_RULESET,
  FLOOR_TILE_ID,
  WALL_TILE_ID,
  DEFAULT_PLAYER_CHARACTER
} from '../core/coreConstants';
import {
  CellUnderlay,
  CloneLink,
  CompiledLevel,
  DatElementMapping,
  DatFormatConfig,
  Direction,
  EntityPlacement,
  Ruleset,
  TrapLink
} from '../core/types';

/** Pack header: uint32 magic + uint16 level count. */
const PACK_HEADER_BYTES = 6;
const PACK_LEVEL_COUNT_OFFSET = 4;
/** Every length and numeric field of the format is a little-endian uint16. */
const UINT16_BYTES = 2;
/** Fixed level header: number, time limit, chips required, map detail. */
const LEVEL_FIXED_HEADER_BYTES = 8;
/** Length prefixes that follow the fixed header: layer 1, layer 2, optional area. */
const LEVEL_LENGTH_PREFIX_COUNT = 3;
/** Smallest level record that can hold every mandatory field. */
const MIN_LEVEL_RECORD_BYTES = LEVEL_FIXED_HEADER_BYTES + LEVEL_LENGTH_PREFIX_COUNT * UINT16_BYTES;
/** Value written in the map detail field, ignored on read. */
const MAP_DETAIL_DEFAULT = 1;
/** Level count used when dat_format.json does not set maxLevelCount. */
const DEFAULT_MAX_LEVEL_COUNT = 1000;

/** Header of the pgchip patch packs, whose ice block (code 0x38) the Lynx engines do not play: refused with its own message. */
const PGCHIP_MAGIC_HEADER = 0x0003aaac;
const HEX_RADIX = 16;
/** Hexadecimal digits of a uint32 header. */
const MAGIC_HEX_DIGITS = 8;

/** Why a pack header was refused: 'pgchip' for the known header the engines do not play, 'unknown' for any other. */
export type DatHeaderErrorCode = 'pgchip' | 'unknown';

/** Thrown when the first four bytes of a .DAT/.CCL pack are not a header the codec reads. */
export class DatHeaderError extends Error {
  constructor(
    public readonly code: DatHeaderErrorCode,
    /** The header as read, in hexadecimal, for the message shown to the player. */
    public readonly magicText: string
  ) {
    super(`Invalid .DAT/.CCL magic header: ${magicText}`);
    this.name = 'DatHeaderError';
  }
}

/** The error for a header the codec does not read. */
function datHeaderError(magic: number): DatHeaderError {
  const magicText = `0x${magic.toString(HEX_RADIX).toUpperCase().padStart(MAGIC_HEX_DIGITS, '0')}`;
  return new DatHeaderError(magic === PGCHIP_MAGIC_HEADER ? 'pgchip' : 'unknown', magicText);
}

/** Optional field header: one type byte, one length byte. */
const FIELD_HEADER_BYTES = 2;
/** The optional field length is a single byte. */
const MAX_FIELD_PAYLOAD_BYTES = 255;
/** Trap link record: button x/y, trap x/y, unused word. */
const TRAP_LINK_RECORD_BYTES = 10;
/** Clone link record: button x/y, cloner x/y. */
const CLONE_LINK_RECORD_BYTES = 8;
/** Monster list record: x and y as single bytes. */
const MONSTER_RECORD_BYTES = 2;
/** Text and password fields may be cut at any byte. */
const TEXT_RECORD_BYTES = 1;

/** RLE run: marker, count, value. Runs longer than this are written literally. */
const RLE_MIN_RUN_LENGTH = 4;
const RLE_MAX_RUN_LENGTH = 255;

/** Text fields are null terminated: this many characters plus the terminator fit one field. */
const MAX_TEXT_FIELD_CHARS = 120;
/** Passwords are four characters in the format. */
const PASSWORD_LENGTH = 4;
/** Highest code a text field keeps as is; anything above is written as REPLACEMENT_CHAR_CODE. */
const MAX_ASCII_CODE = 0x7e;
const MIN_PRINTABLE_CODE = 0x20;
const REPLACEMENT_CHAR_CODE = 0x3f;

/** Codes 0x33-0x3B are unused or sealed in the format: a pack that holds one is flagged on import. */
const UNUSED_CODE_FIRST = 0x33;
const UNUSED_CODE_LAST = 0x3b;
/** Codes from 112 up are not defined by the format. */
const UNDEFINED_CODE_FIRST = 112;

/** The swimming Chip codes, which mark the player start in community packs. */
const SWIMMING_CHIP_CODE_FIRST = 0x3c;
const SWIMMING_CHIP_CODE_LAST = 0x3f;

/** The ruleset whose reading of a .DAT follows Tile World's Lynx rules. */
const LYNX_RULESET: Ruleset = 'lynx';

/** The rules flavor of a level read with the Epoxy ruleset: the classic Chip's Challenge timing rules. */
const CC_RULES_FLAVOR = 'cc' as const;
/** Terrain the player can enter that turns into a wall when left: a wall under an item in the original files. */
const RECESSED_WALL_TILE_ID = 'recessed_wall';

/** The ruleset of the levels held as cc3d data, which the .DAT format cannot hold. */
const CC3D_LEVEL_RULESET: Ruleset = 'cc3d';

const FALLBACK_ELEMENT: DatElementMapping = { kind: 'terrain', id: FLOOR_TILE_ID };

/** Why a level could not be written to a .DAT pack. */
export type DatRefusalReason =
  | 'too_large'
  | 'player_out_of_range'
  | 'targets_win_rule'
  | 'melinda_character'
  | 'receivers_win_rule'
  | 'laser_content'
  | 'cc3d_ruleset'
  | 'signal_content'
  | 'color_channel_content'
  | 'cell_edges'
  | 'epoxy_only_items'
  | 'epoxy_only_monsters'
  | 'cell_underlays';

/**
 * True when the level places an item only the Epoxy engine plays: the boots that slow the monsters, haste the player
 * or reveal hidden walls, a blast charge, or a pocket gate. The pocket gate pad is terrain, so the terrain is read
 * too: left alone, the encoder would write the pad as a plain teleporter.
 */
function hasEpoxyOnlyItem(level: Pick<CompiledLevel, 'items' | 'terrain'>): boolean {
  return level.items.some((row) => row.some(isEpoxyOnlyItemId)) || level.terrain.some((row) => row.some(isEpoxyOnlyItemId));
}

/** What an import noticed in a level without refusing it. */
export type DatDiagnosticKind = 'no_player_start' | 'unused_code';

/** A non-fatal remark on one decoded level. */
export interface DatDiagnostic {
  levelNumber: number;
  kind: DatDiagnosticKind;
  /** For 'unused_code': the byte codes found, each once, ascending. */
  codes?: number[];
}

/** Levels of a decoded pack and the non-fatal remarks made while reading them. */
export interface DatDecodeResult {
  levels: CompiledLevel[];
  diagnostics: DatDiagnostic[];
  /** Number of levels the header announces, before the limit of the format is applied. */
  announcedLevelCount: number;
  /** True when every announced level record was walked and enough bytes remain after the last one to hold another. */
  hasTrailingBytes: boolean;
}

/** A level left out of the pack, with the reason. */
export interface DatRefusal {
  levelId: string;
  reason: DatRefusalReason;
}

/** Outcome of a .DAT encoding: the bytes and what the format could not carry. */
export interface DatEncodeResult {
  bytes: Uint8Array;
  /** Tiles written as their nearest coded tile. */
  replaced: string[];
  /** Tiles written as floor or left out. */
  lost: string[];
  /** Ids of the levels smaller than the format map, completed with wall. */
  padded: string[];
  /** Levels left out of the pack because the format cannot hold them. */
  refused: DatRefusal[];
  /** Number of levels written to the pack. */
  levelCount: number;
}

/**
 * Why the .DAT format cannot hold a level, or null when it can be written.
 * The encoder leaves a refused level out; the UI uses the same answer to
 * tell whether a pack has anything to export.
 */
export function datRefusalReason(level: CompiledLevel): DatRefusalReason | null {
  // A CC3D level is its cc3d data: the layers a .DAT would write are only a display of it, and its rules are not Tile World's.
  if (level.cc3d !== undefined || level.ruleset === CC3D_LEVEL_RULESET) return 'cc3d_ruleset';
  // Signal wires, sources and gates have no .DAT form: writing the level would drop its wiring and change its rules.
  if (hasSignalContent(level)) return 'signal_content';
  // The format has one player: a level played by Melinda would be written as Chip's and play differently.
  if (level.character !== undefined && level.character !== DEFAULT_PLAYER_CHARACTER) return 'melinda_character';
  // The format has no block target and no win by covering targets: writing the level would change its goal.
  if (level.winRule === 'targets') return 'targets_win_rule';
  // Nor does it have laser receivers, emitters, gates or mirrors: they would be written as floor or plain blocks.
  if (level.winRule === 'receivers') return 'receivers_win_rule';
  if (hasLaserContent(level)) return 'laser_content';
  // Nor plates, hold doors, colour toggle walls or colour blocks: they would be written as floor or plain blocks.
  if (hasColorChannelContent(level)) return 'color_channel_content';
  // Thin walls on any terrain have no .DAT form: writing the level would open them.
  if (cellEdgeMask(level) !== null) return 'cell_edges';
  // The format has no slow-time or speed boots: writing the level would drop them and change the pace of the play.
  if (hasEpoxyOnlyItem(level)) return 'epoxy_only_items';
  // Nor puppets, steering pads or skitters: a puppet would walk on its own and the pad would be written as floor.
  if (hasEpoxyOnlyMonsterContent(level)) return 'epoxy_only_monsters';
  // Terrain hidden under a door, a socket, a fake wall or dirt has no .DAT form: the stack would be flattened.
  if (underlayMap(level) !== null) return 'cell_underlays';
  const datCfg = ConfigRegistry.getDatFormat();
  const { mapWidth: gridWidth, mapHeight: gridHeight } = ConfigRegistry.getGame().grid;
  const layerWidth = datCfg.layerWidth ?? gridWidth;
  const layerHeight = datCfg.layerHeight ?? gridHeight;
  const levelHeight = level.terrain.length;
  const levelWidth = level.terrain.reduce((max, row) => Math.max(max, row.length), 0);
  if (levelWidth > layerWidth || levelHeight > layerHeight) return 'too_large';
  const { x: startX, y: startY } = level.playerStart;
  if (startX < 0 || startY < 0 || startX >= levelWidth || startY >= levelHeight) return 'player_out_of_range';
  return null;
}

/** What readLevelStructure reads from a level record before its optional fields. */
interface LevelStructure {
  levelNumber: number;
  timeLimitSeconds: number;
  chipsRequired: number;
  layer1: Uint8Array;
  layer2: Uint8Array;
  optionalBytesLen: number;
  cursor: number;
}

export class DatCodec {
  /**
   * Decodes a .DAT / .CCL pack. The header must be valid, but a malformed
   * level record is skipped instead of failing the whole pack: every read is
   * checked against the end of its own record. Every decoded level carries the
   * given ruleset, except the default one, which is left implicit.
   */
  public static decodeBuffer(buffer: ArrayBuffer, packPrefix: string = 'cclp', ruleset: Ruleset): CompiledLevel[] {
    return this.decodeBufferWithDiagnostics(buffer, packPrefix, ruleset).levels;
  }

  /** Same as decodeBuffer, and also returns the non-fatal remarks (unused codes, missing player start). */
  public static decodeBufferWithDiagnostics(
    buffer: ArrayBuffer,
    packPrefix: string = 'cclp',
    ruleset: Ruleset
  ): DatDecodeResult {
    const datCfg = ConfigRegistry.getDatFormat();
    const view = new DataView(buffer);

    if (buffer.byteLength < PACK_HEADER_BYTES) {
      throw new Error('Buffer too small for .DAT/.CCL header');
    }

    const magic = view.getUint32(0, true);
    if (!datCfg.magicHeaders.includes(magic)) {
      throw datHeaderError(magic);
    }

    const maxLevelCount = datCfg.maxLevelCount ?? DEFAULT_MAX_LEVEL_COUNT;
    const announcedLevelCount = view.getUint16(PACK_LEVEL_COUNT_OFFSET, true);
    const levelCount = Math.min(announcedLevelCount, maxLevelCount);
    const levels: CompiledLevel[] = [];
    const diagnostics: DatDiagnostic[] = [];
    const usedIds = new Set<string>();
    let offset = PACK_HEADER_BYTES;
    let recordsWalked = 0;

    for (let idx = 0; idx < levelCount; idx++) {
      if (offset + UINT16_BYTES > buffer.byteLength) break;
      const levelByteLength = view.getUint16(offset, true);
      offset += UINT16_BYTES;
      const levelEndOffset = offset + levelByteLength;
      if (levelEndOffset > buffer.byteLength) break;
      recordsWalked++;

      if (levelByteLength >= MIN_LEVEL_RECORD_BYTES) {
        const level = this.decodeLevel(buffer, offset, levelEndOffset, idx, packPrefix, datCfg, ruleset, diagnostics);
        if (level) {
          // A pack may repeat a level number: keep the first id, tell the others apart by record index
          while (usedIds.has(level.id)) {
            level.id = `${level.id}_${idx + 1}`;
          }
          if (ruleset !== DEFAULT_RULESET) level.ruleset = ruleset;
          // The Epoxy reading plays the original game's timing rules; the Lynx reading is its own engine
          if (ruleset === DEFAULT_RULESET) level.rulesFlavor = CC_RULES_FLAVOR;
          usedIds.add(level.id);
          levels.push(level);
        }
      }

      offset = levelEndOffset;
    }

    // A tail too short for a length word and the smallest record (padding, an end-of-file mark) can hold no level.
    const hasTrailingBytes = recordsWalked === announcedLevelCount && buffer.byteLength - offset >= UINT16_BYTES + MIN_LEVEL_RECORD_BYTES;
    return { levels, diagnostics, announcedLevelCount, hasTrailingBytes };
  }

  /**
   * Reads the structural part of a level record in [start, end): the level number, the header words and both
   * decompressed layers. Returns null in every case decodeLevel gives up on the record. The cursor is left on
   * the optional fields, after their length word.
   */
  private static readLevelStructure(
    buffer: ArrayBuffer,
    start: number,
    end: number,
    datCfg: DatFormatConfig
  ): LevelStructure | null {
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);

    let cursor = start;
    const levelNumber = view.getUint16(cursor, true);
    const timeLimitSeconds = view.getUint16(cursor + UINT16_BYTES, true);
    const chipsRequired = view.getUint16(cursor + 2 * UINT16_BYTES, true);
    cursor += LEVEL_FIXED_HEADER_BYTES; // the map detail word is ignored

    const readLayer = (): Uint8Array | null => {
      if (cursor + UINT16_BYTES > end) return null;
      const compressedLen = view.getUint16(cursor, true);
      cursor += UINT16_BYTES;
      if (cursor + compressedLen > end) return null;
      const layer = this.decompressLayer(
        bytes.subarray(cursor, cursor + compressedLen),
        datCfg.layerByteLength,
        datCfg.rleMarkerByte
      );
      cursor += compressedLen;
      return layer;
    };

    const layer1 = readLayer();
    if (!layer1) return null;
    const layer2 = readLayer();
    if (!layer2) return null;

    if (cursor + UINT16_BYTES > end) return null;
    const optionalBytesLen = view.getUint16(cursor, true);
    cursor += UINT16_BYTES;
    return { levelNumber, timeLimitSeconds, chipsRequired, layer1, layer2, optionalBytesLen, cursor };
  }

  /**
   * The ids decodeBuffer would give the levels of a pack, without building terrain, items or entities.
   * Walks the records exactly like decodeBufferWithDiagnostics (same header errors, same skipped records).
   */
  public static indexBuffer(buffer: ArrayBuffer, packPrefix: string): string[] {
    const datCfg = ConfigRegistry.getDatFormat();
    const view = new DataView(buffer);

    if (buffer.byteLength < PACK_HEADER_BYTES) {
      throw new Error('Buffer too small for .DAT/.CCL header');
    }

    const magic = view.getUint32(0, true);
    if (!datCfg.magicHeaders.includes(magic)) {
      throw datHeaderError(magic);
    }

    const maxLevelCount = datCfg.maxLevelCount ?? DEFAULT_MAX_LEVEL_COUNT;
    const levelCount = Math.min(view.getUint16(PACK_LEVEL_COUNT_OFFSET, true), maxLevelCount);
    const ids: string[] = [];
    const usedIds = new Set<string>();
    let offset = PACK_HEADER_BYTES;

    for (let idx = 0; idx < levelCount; idx++) {
      if (offset + UINT16_BYTES > buffer.byteLength) break;
      const levelByteLength = view.getUint16(offset, true);
      offset += UINT16_BYTES;
      const levelEndOffset = offset + levelByteLength;
      if (levelEndOffset > buffer.byteLength) break;

      if (levelByteLength >= MIN_LEVEL_RECORD_BYTES) {
        const structure = this.readLevelStructure(buffer, offset, levelEndOffset, datCfg);
        if (structure) {
          let id = `${packPrefix}_level_${structure.levelNumber || idx + 1}`;
          while (usedIds.has(id)) {
            id = `${id}_${idx + 1}`;
          }
          usedIds.add(id);
          ids.push(id);
        }
      }

      offset = levelEndOffset;
    }

    return ids;
  }

  /** Decodes one level record in [start, end). Returns null when the record is malformed. */
  private static decodeLevel(
    buffer: ArrayBuffer,
    start: number,
    end: number,
    idx: number,
    packPrefix: string,
    datCfg: DatFormatConfig,
    ruleset: Ruleset,
    diagnostics: DatDiagnostic[]
  ): CompiledLevel | null {
    const lynx = ruleset === LYNX_RULESET;
    const { mapWidth, mapHeight } = ConfigRegistry.getGame().grid;
    const bytes = new Uint8Array(buffer);

    const structure = this.readLevelStructure(buffer, start, end, datCfg);
    if (!structure) return null;
    const { levelNumber, timeLimitSeconds, chipsRequired, layer1, layer2, optionalBytesLen } = structure;
    let cursor = structure.cursor;
    const optionalEnd = Math.min(end, cursor + optionalBytesLen);

    let customTitle = `Level ${levelNumber}`;
    let customHint = '';
    let author = '';
    let password = DEFAULT_LEVEL_PASSWORD;
    const rawTrapLinks: TrapLink[] = [];
    const rawCloneLinks: Array<{
      buttonX: number;
      buttonY: number;
      clonerX: number;
      clonerY: number;
    }> = [];
    const monsterOrderCoords: Array<{ x: number; y: number }> = [];

    while (cursor + FIELD_HEADER_BYTES <= optionalEnd) {
      const fieldType = bytes[cursor];
      const fieldLen = bytes[cursor + 1];
      cursor += FIELD_HEADER_BYTES;
      if (cursor + fieldLen > optionalEnd) break;

      const fieldBytes = bytes.subarray(cursor, cursor + fieldLen);
      const fieldView = new DataView(buffer, cursor, fieldLen);

      if (fieldType === datCfg.fieldCodes.title) {
        customTitle = this.decodeAsciiString(fieldBytes);
      } else if (fieldType === datCfg.fieldCodes.hint) {
        customHint = this.decodeAsciiString(fieldBytes);
      } else if (
        datCfg.fieldCodes.author !== undefined &&
        fieldType === datCfg.fieldCodes.author
      ) {
        author = this.decodeAsciiString(fieldBytes).trim();
      } else if (fieldType === datCfg.fieldCodes.encryptedPassword) {
        password = this.decodeEncryptedPassword(fieldBytes, datCfg.passwordXorKey);
      } else if (fieldType === datCfg.fieldCodes.plainPassword) {
        password = this.decodeAsciiString(fieldBytes);
      } else if (fieldType === datCfg.fieldCodes.trapLinks) {
        for (let p = 0; p + TRAP_LINK_RECORD_BYTES <= fieldLen; p += TRAP_LINK_RECORD_BYTES) {
          rawTrapLinks.push({
            buttonX: fieldView.getUint16(p, true),
            buttonY: fieldView.getUint16(p + UINT16_BYTES, true),
            trapX: fieldView.getUint16(p + 2 * UINT16_BYTES, true),
            trapY: fieldView.getUint16(p + 3 * UINT16_BYTES, true)
          });
        }
      } else if (fieldType === datCfg.fieldCodes.cloneLinks) {
        for (let p = 0; p + CLONE_LINK_RECORD_BYTES <= fieldLen; p += CLONE_LINK_RECORD_BYTES) {
          rawCloneLinks.push({
            buttonX: fieldView.getUint16(p, true),
            buttonY: fieldView.getUint16(p + UINT16_BYTES, true),
            clonerX: fieldView.getUint16(p + 2 * UINT16_BYTES, true),
            clonerY: fieldView.getUint16(p + 3 * UINT16_BYTES, true)
          });
        }
      } else if (fieldType === datCfg.fieldCodes.monsterList && !lynx) {
        // Lynx plays monsters in reading order and ignores this list
        for (let p = 0; p + MONSTER_RECORD_BYTES <= fieldLen; p += MONSTER_RECORD_BYTES) {
          monsterOrderCoords.push({
            x: fieldBytes[p],
            y: fieldBytes[p + 1]
          });
        }
      }

      cursor += fieldLen;
    }

    const terrain: string[][] = Array.from({ length: mapHeight }, () =>
      Array.from({ length: mapWidth }, () => FLOOR_TILE_ID)
    );
    const items: (string | null)[][] = Array.from({ length: mapHeight }, () =>
      Array.from({ length: mapWidth }, () => null)
    );
    const entitiesMap = new Map<string, EntityPlacement>();
    const clonerTemplates = new Map<string, { type: string; dir: Direction }>();
    // Inert placeholder until a start is found; a level that keeps it is flagged, never given a real start
    let playerStart: { x: number; y: number; dir: Direction } = { x: 0, y: 0, dir: DEFAULT_FACING };
    let startFound = false;
    const setPlayerStart = (ps: { x: number; y: number; dir: Direction }): void => {
      playerStart = ps;
      startFound = true;
    };
    const unusedCodes = new Set<number>();
    const cloneMachineId = this.findCloneMachineTileId();

    // A layer longer than the grid would place cells outside the arrays: walk the overlap only
    // The row stride is the layer width, the same one encode writes with.
    const layerWidth = datCfg.layerWidth ?? mapWidth;
    const layerHeight = datCfg.layerHeight ?? mapHeight;
    const hiddenTerrain: CellUnderlay[] = [];
    const cellCount = Math.min(datCfg.layerByteLength, layerWidth * layerHeight);
    for (let cellIdx = 0; cellIdx < cellCount; cellIdx++) {
      const x = cellIdx % layerWidth;
      const y = Math.floor(cellIdx / layerWidth);
      if (!isInBounds(x, y, mapWidth, mapHeight)) continue;
      for (const code of [layer1[cellIdx], layer2[cellIdx]]) {
        if ((code >= UNUSED_CODE_FIRST && code <= UNUSED_CODE_LAST) || code >= UNDEFINED_CODE_FIRST) {
          unusedCodes.add(code);
        }
      }
      const topElem = this.elementOfCode(layer1[cellIdx], datCfg, lynx);
      const botElem = this.elementOfCode(layer2[cellIdx], datCfg, lynx);

      // Apply bottom layer first, then the top layer over it. Under Lynx the lower layer is only
      // the floor under a creature, terrain or item: with anything else on top, or a creature below, it is ignored.
      const topIsCreature = topElem.kind === 'entity' || topElem.kind === 'player';
      const botIsFloor = botElem.kind === 'terrain' || botElem.kind === 'item';
      let layers = !lynx ? [botElem, topElem] : topIsCreature && botIsFloor ? [botElem, topElem] : [topElem];
      if (!lynx && topElem.kind === 'item' && botElem.kind === 'terrain' && !this.playerCanEnter(botElem.id)) {
        // The top tile is what the player meets: an item over a wall is collectible, and the wall closes behind
        // the player once it is taken. A recessed wall plays exactly that; any other solid tile gives open floor.
        layers = botElem.id === WALL_TILE_ID ? [{ kind: 'terrain', id: RECESSED_WALL_TILE_ID }, topElem] : [topElem];
      } else if (!lynx && topElem.kind === 'terrain' && botElem.kind === 'terrain' && botElem.id !== FLOOR_TILE_ID) {
        // A removable top (a socket, a door, dirt, a fake wall) shows the terrain under it once it is gone
        hiddenTerrain.push({ x, y, terrain: botElem.id });
      }
      for (const elem of layers) {
        this.applyElementToCell(
          x,
          y,
          elem,
          terrain,
          items,
          entitiesMap,
          clonerTemplates,
          cloneMachineId,
          setPlayerStart
        );
      }
    }

    // Lynx reads the swimming Chip codes as water, but a level with no other start keeps them as its start
    if (lynx && !startFound) {
      for (let cellIdx = 0; cellIdx < cellCount; cellIdx++) {
        const code = layer1[cellIdx];
        if (code < SWIMMING_CHIP_CODE_FIRST || code > SWIMMING_CHIP_CODE_LAST) continue;
        const x = cellIdx % layerWidth;
        const y = Math.floor(cellIdx / layerWidth);
        if (!isInBounds(x, y, mapWidth, mapHeight)) continue;
        const startElem = datCfg.byteToElement[String(code)];
        if (!startElem || startElem.kind !== 'player') continue;
        const botElem = this.elementOfCode(layer2[cellIdx], datCfg, lynx);
        terrain[y][x] = FLOOR_TILE_ID;
        items[y][x] = null;
        const below = botElem.kind === 'terrain' || botElem.kind === 'item' ? [botElem, startElem] : [startElem];
        for (const elem of below) {
          this.applyElementToCell(x, y, elem, terrain, items, entitiesMap, clonerTemplates, cloneMachineId, setPlayerStart);
        }
      }
    }

    const reportedNumber = levelNumber || idx + 1;
    if (unusedCodes.size > 0) {
      diagnostics.push({
        levelNumber: reportedNumber,
        kind: 'unused_code',
        codes: [...unusedCodes].sort((a, b) => a - b)
      });
    }
    if (!startFound) diagnostics.push({ levelNumber: reportedNumber, kind: 'no_player_start' });

    // Order monsters according to Field 10 monster movement list if present
    const orderedEntities: EntityPlacement[] = [];
    const visitedKeys = new Set<string>();
    for (const coord of monsterOrderCoords) {
      const key = `${coord.x},${coord.y}`;
      const ent = entitiesMap.get(key);
      if (ent && !visitedKeys.has(key)) {
        orderedEntities.push(ent);
        visitedKeys.add(key);
      }
    }
    for (const [key, ent] of entitiesMap.entries()) {
      if (!visitedKeys.has(key)) {
        orderedEntities.push(ent);
      }
    }

    const inGrid = (x: number, y: number): boolean => isInBounds(x, y, mapWidth, mapHeight);

    // Build CloneLinks with resolved template types; links pointing outside the grid are dropped
    const cloneLinks: CloneLink[] = rawCloneLinks
      .filter((cl) => inGrid(cl.buttonX, cl.buttonY) && inGrid(cl.clonerX, cl.clonerY))
      .map((cl) => {
        const key = `${cl.clonerX},${cl.clonerY}`;
        const tpl = clonerTemplates.get(key) || entitiesMap.get(key);
        return {
          buttonX: cl.buttonX,
          buttonY: cl.buttonY,
          clonerX: cl.clonerX,
          clonerY: cl.clonerY,
          templateType: tpl ? tpl.type : DEFAULT_CLONE_TEMPLATE_TYPE,
          templateDir: tpl ? tpl.dir : DEFAULT_FACING
        };
      });
    const trapLinks = rawTrapLinks.filter(
      (tl) => inGrid(tl.buttonX, tl.buttonY) && inGrid(tl.trapX, tl.trapY)
    );

    // Only the Epoxy reading keeps what a removable top hides; the engine plays the entries the level model accepts
    const underlays = !lynx && ruleset === DEFAULT_RULESET ? normalizeUnderlays(hiddenTerrain, terrain, ruleset) : null;

    return {
      id: `${packPrefix}_level_${levelNumber || idx + 1}`,
      number: levelNumber || idx + 1,
      customTitle,
      customHint,
      ...(author ? { author } : {}),
      password: password || DEFAULT_LEVEL_PASSWORD,
      timeLimitSeconds,
      chipsRequired,
      playerStart,
      ...(startFound ? {} : { missingStart: true }),
      terrain,
      items,
      entities: orderedEntities,
      trapLinks,
      cloneLinks,
      ...(underlays ? { underlays } : {})
    };
  }

  /** Whether the player can walk onto the terrain: a wall under an item is not an obstacle to pick it up. */
  private static playerCanEnter(terrainId: string): boolean {
    return ConfigRegistry.getTile(terrainId).passableByPlayer !== false;
  }

  /** The element a byte code stands for under the given reading: Lynx overrides first, then the shared table. */
  private static elementOfCode(code: number, datCfg: DatFormatConfig, lynx: boolean): DatElementMapping {
    const key = String(code);
    const lynxCfg = lynx ? datCfg.lynx : undefined;
    if (lynxCfg) {
      const single = lynxCfg.byteOverrides[key];
      if (single) return single;
      const range = lynxCfg.byteRangeOverrides.find((r) => code >= r.first && code <= r.last);
      if (range) return range.element;
    }
    return datCfg.byteToElement[key] || lynxCfg?.fallbackElement || FALLBACK_ELEMENT;
  }

  private static findCloneMachineTileId(): string | null {
    const tile = Object.values(ConfigRegistry.getTiles().tiles).find((t) => t.isCloneMachine);
    return tile ? tile.id : null;
  }

  private static applyElementToCell(
    x: number,
    y: number,
    elem: DatElementMapping,
    terrain: string[][],
    items: (string | null)[][],
    entitiesMap: Map<string, EntityPlacement>,
    clonerTemplates: Map<string, { type: string; dir: Direction }>,
    cloneMachineId: string | null,
    setPlayerStart: (ps: { x: number; y: number; dir: Direction }) => void
  ): void {
    const key = `${x},${y}`;
    if (elem.kind === 'terrain') {
      if (elem.id !== FLOOR_TILE_ID || terrain[y][x] === FLOOR_TILE_ID) {
        terrain[y][x] = elem.id;
      }
    } else if (elem.kind === 'item') {
      items[y][x] = elem.id;
    } else if (elem.kind === 'player') {
      setPlayerStart({ x, y, dir: elem.dir || DEFAULT_FACING });
    } else if (elem.kind === 'entity') {
      if (elem.isClonerTemplate && cloneMachineId) {
        terrain[y][x] = cloneMachineId;
      }
      entitiesMap.set(key, { x, y, type: elem.id, dir: elem.dir || DEFAULT_FACING });
      clonerTemplates.set(key, { type: elem.id, dir: elem.dir || DEFAULT_FACING });
    }
  }

  private static decompressLayer(
    compressed: Uint8Array,
    targetLength: number,
    rleMarker: number
  ): Uint8Array {
    const output = new Uint8Array(targetLength);
    let outIdx = 0;
    let inIdx = 0;

    while (inIdx < compressed.length && outIdx < targetLength) {
      const byte = compressed[inIdx++];
      if (byte === rleMarker && inIdx + 1 < compressed.length) {
        const count = compressed[inIdx++];
        const val = compressed[inIdx++];
        for (let c = 0; c < count && outIdx < targetLength; c++) {
          output[outIdx++] = val;
        }
      } else {
        output[outIdx++] = byte;
      }
    }
    return output;
  }

  public static encodeLevels(levels: CompiledLevel[]): Uint8Array {
    return this.encodeLevelsWithReport(levels).bytes;
  }

  /**
   * Encodes the levels and reports what the format could not carry: a tile
   * without a byte code is `replaced` by its nearest coded tile (a colour
   * teleporter becomes the plain one) or, failing that, `lost` (terrain
   * written as floor, item left out). The lists hold tile ids, each once.
   */
  public static encodeLevelsWithReport(levels: CompiledLevel[]): DatEncodeResult {
    const datCfg = ConfigRegistry.getDatFormat();
    const { mapWidth: gridWidth, mapHeight: gridHeight } = ConfigRegistry.getGame().grid;
    const layerWidth = datCfg.layerWidth ?? gridWidth;
    const layerHeight = datCfg.layerHeight ?? gridHeight;
    const replaced = new Set<string>();
    const lost = new Set<string>();
    const padded: string[] = [];
    const refused: DatRefusal[] = [];

    // Build reverse lookup maps
    const terrainToByte = new Map<string, number>();
    const itemToByte = new Map<string, number>();
    const entityDirToByte = new Map<string, number>();
    const clonerDirToByte = new Map<string, number>();
    const playerDirToByte = new Map<Direction, number>();

    for (const [codeStr, mapping] of Object.entries(datCfg.byteToElement)) {
      if (mapping.decodeOnly) continue;
      const code = Number(codeStr);
      if (mapping.kind === 'terrain' && !terrainToByte.has(mapping.id)) {
        terrainToByte.set(mapping.id, code);
      } else if (mapping.kind === 'item' && !itemToByte.has(mapping.id)) {
        itemToByte.set(mapping.id, code);
      } else if (mapping.kind === 'entity') {
        const key = `${mapping.id}:${mapping.dir || DEFAULT_FACING}`;
        const table = mapping.isClonerTemplate ? clonerDirToByte : entityDirToByte;
        if (!table.has(key)) {
          table.set(key, code);
        }
      } else if (mapping.kind === 'player' && mapping.dir && !playerDirToByte.has(mapping.dir)) {
        playerDirToByte.set(mapping.dir, code);
      }
    }
    const floorByte = terrainToByte.get(FLOOR_TILE_ID) ?? 0;
    const wallByte = terrainToByte.get(WALL_TILE_ID) ?? floorByte;
    const cellCount = Math.min(datCfg.layerByteLength, layerWidth * layerHeight);
    const cloneMachineId = this.findCloneMachineTileId();

    /** Byte of a coded terrain that plays the same part as an uncoded one, if any. */
    const substituteTerrainByte = (tileId: string): number | undefined => {
      const tile = ConfigRegistry.getTile(tileId);
      if (tile.id !== tileId) return undefined;
      for (const [codedId, code] of terrainToByte) {
        const coded = ConfigRegistry.getTile(codedId);
        if (tile.isTeleporter && coded.isTeleporter && !coded.teleportGroup) return code;
      }
      return undefined;
    };
    const terrainByte = (tileId: string | undefined): number => {
      if (tileId === undefined) return floorByte;
      const code = terrainToByte.get(tileId);
      if (code !== undefined) return code;
      const substitute = substituteTerrainByte(tileId);
      if (substitute !== undefined) {
        replaced.add(tileId);
        return substitute;
      }
      lost.add(tileId);
      return floorByte;
    };
    const itemByte = (itemId: string | null | undefined): number | null => {
      if (!itemId) return null;
      const code = itemToByte.get(itemId);
      if (code === undefined) lost.add(itemId);
      return code ?? null;
    };

    const encodedLevelBlocks: Uint8Array[] = [];

    for (let idx = 0; idx < levels.length; idx++) {
      const lvl = levels[idx];
      const refusal = datRefusalReason(lvl);
      if (refusal) {
        refused.push({ levelId: lvl.id, reason: refusal });
        continue;
      }
      const levelHeight = lvl.terrain.length;
      const levelWidth = lvl.terrain.reduce((max, row) => Math.max(max, row.length), 0);
      if (levelWidth < layerWidth || levelHeight < layerHeight) {
        padded.push(lvl.id);
      }
      const layer1Raw = new Uint8Array(datCfg.layerByteLength);
      const layer2Raw = new Uint8Array(datCfg.layerByteLength);

      const entByCoord = new Map<string, EntityPlacement>();
      for (const e of lvl.entities) {
        entByCoord.set(`${e.x},${e.y}`, e);
      }

      for (let cellIdx = 0; cellIdx < cellCount; cellIdx++) {
        const x = cellIdx % layerWidth;
        const y = Math.floor(cellIdx / layerWidth);
        if (x >= levelWidth || y >= levelHeight) {
          // Outside the level: the map is closed with wall
          layer1Raw[cellIdx] = wallByte;
          layer2Raw[cellIdx] = floorByte;
          continue;
        }
        const terrainId = lvl.terrain[y]?.[x];
        const tCode = terrainByte(terrainId);
        const iCode = itemByte(lvl.items[y]?.[x]);
        const ent = entByCoord.get(`${x},${y}`);
        // A block standing on a clone machine is the cloner template: it has its own byte per direction
        const clonerCode =
          ent && cloneMachineId !== null && terrainId === cloneMachineId
            ? (clonerDirToByte.get(`${ent.type}:${ent.dir}`) ??
              clonerDirToByte.get(`${ent.type}:${DEFAULT_FACING}`))
            : undefined;
        const eCode = ent
          ? (clonerCode ??
            entityDirToByte.get(`${ent.type}:${ent.dir}`) ??
            entityDirToByte.get(`${ent.type}:${DEFAULT_FACING}`) ??
            null)
          : null;
        const isPlayer = !lvl.missingStart && lvl.playerStart.x === x && lvl.playerStart.y === y;
        const pCode = isPlayer
          ? (playerDirToByte.get(lvl.playerStart.dir) ?? playerDirToByte.get(DEFAULT_FACING) ?? null)
          : null;

        const topCode = pCode ?? eCode;
        // A cell has two layers: player, entity and item cannot all fit, nor can terrain under all three
        if (ent && pCode !== null) lost.add(ent.type);
        const terrainCovered =
          topCode !== null && iCode !== null && clonerCode === undefined && terrainId !== FLOOR_TILE_ID;
        if (terrainCovered && terrainId !== undefined) lost.add(terrainId);
        if (topCode !== null) {
          layer1Raw[cellIdx] = topCode;
          // The clone machine under a cloner block is always written: a Lynx reader needs it to tell a cloner from a block
          if (clonerCode !== undefined && iCode !== null) lost.add(lvl.items[y][x] as string);
          layer2Raw[cellIdx] = clonerCode !== undefined ? tCode : (iCode ?? tCode);
        } else if (iCode !== null) {
          layer1Raw[cellIdx] = iCode;
          layer2Raw[cellIdx] = tCode;
        } else {
          layer1Raw[cellIdx] = tCode;
          layer2Raw[cellIdx] = floorByte;
        }
      }

      const layer1Comp = this.compressLayer(layer1Raw, datCfg.rleMarkerByte);
      const layer2Comp = this.compressLayer(layer2Raw, datCfg.rleMarkerByte);
      const optionalBlock = this.encodeOptionalFields(lvl, datCfg);

      // Record size counts everything after its own length word
      const levelDataSize =
        LEVEL_FIXED_HEADER_BYTES +
        UINT16_BYTES + layer1Comp.length +
        UINT16_BYTES + layer2Comp.length +
        UINT16_BYTES + optionalBlock.length;
      const block = new Uint8Array(UINT16_BYTES + levelDataSize);
      const bView = new DataView(block.buffer);

      let pos = 0;
      bView.setUint16(pos, levelDataSize, true);
      pos += UINT16_BYTES;
      bView.setUint16(pos, lvl.number || idx + 1, true);
      pos += UINT16_BYTES;
      bView.setUint16(pos, lvl.timeLimitSeconds, true);
      pos += UINT16_BYTES;
      bView.setUint16(pos, lvl.chipsRequired, true);
      pos += UINT16_BYTES;
      bView.setUint16(pos, MAP_DETAIL_DEFAULT, true);
      pos += UINT16_BYTES;

      bView.setUint16(pos, layer1Comp.length, true);
      pos += UINT16_BYTES;
      block.set(layer1Comp, pos);
      pos += layer1Comp.length;

      bView.setUint16(pos, layer2Comp.length, true);
      pos += UINT16_BYTES;
      block.set(layer2Comp, pos);
      pos += layer2Comp.length;

      bView.setUint16(pos, optionalBlock.length, true);
      pos += UINT16_BYTES;
      block.set(optionalBlock, pos);

      encodedLevelBlocks.push(block);
    }

    const totalLen = PACK_HEADER_BYTES + encodedLevelBlocks.reduce((acc, b) => acc + b.length, 0);
    const out = new Uint8Array(totalLen);
    const outView = new DataView(out.buffer);
    outView.setUint32(0, datCfg.defaultMagicHeader, true);
    outView.setUint16(PACK_LEVEL_COUNT_OFFSET, encodedLevelBlocks.length, true);

    let writePos = PACK_HEADER_BYTES;
    for (const b of encodedLevelBlocks) {
      out.set(b, writePos);
      writePos += b.length;
    }

    return {
      bytes: out,
      replaced: [...replaced],
      lost: [...lost],
      padded,
      refused,
      levelCount: encodedLevelBlocks.length
    };
  }

  private static compressLayer(raw: Uint8Array, rleMarker: number): Uint8Array {
    const out: number[] = [];
    let i = 0;
    while (i < raw.length) {
      const val = raw[i];
      let runLen = 1;
      while (i + runLen < raw.length && raw[i + runLen] === val && runLen < RLE_MAX_RUN_LENGTH) {
        runLen++;
      }
      if (runLen >= RLE_MIN_RUN_LENGTH || val === rleMarker) {
        out.push(rleMarker, runLen, val);
      } else {
        for (let k = 0; k < runLen; k++) {
          out.push(val);
        }
      }
      i += runLen;
    }
    return new Uint8Array(out);
  }

  /**
   * Builds one optional field. The length is stored in a single byte, so a
   * payload over MAX_FIELD_PAYLOAD_BYTES is truncated to the largest number of
   * whole records that fits: a reader never sees half a link. Excess trap
   * links, clone links or monster order entries are dropped from the file.
   */
  private static buildField(fieldCode: number, payload: Uint8Array, recordBytes: number): Uint8Array {
    const maxBytes = Math.floor(MAX_FIELD_PAYLOAD_BYTES / recordBytes) * recordBytes;
    const kept = payload.length > maxBytes ? payload.subarray(0, maxBytes) : payload;
    const field = new Uint8Array(FIELD_HEADER_BYTES + kept.length);
    field[0] = fieldCode;
    field[1] = kept.length;
    field.set(kept, FIELD_HEADER_BYTES);
    return field;
  }

  private static encodeOptionalFields(lvl: CompiledLevel, datCfg: DatFormatConfig): Uint8Array {
    const { mapWidth, mapHeight } = ConfigRegistry.getGame().grid;
    const textRecord = TEXT_RECORD_BYTES;
    const chunks: Uint8Array[] = [];

    // Title (Field 3)
    const titleBytes = this.encodeAsciiNullTerminated(lvl.customTitle || lvl.id);
    chunks.push(this.buildField(datCfg.fieldCodes.title, titleBytes, textRecord));

    // Encrypted Password (Field 6)
    const passPlain = this.encodeAscii(
      (lvl.password || DEFAULT_LEVEL_PASSWORD).slice(0, PASSWORD_LENGTH).toUpperCase()
    );
    const passBytes = new Uint8Array(passPlain.length + 1);
    for (let i = 0; i < passPlain.length; i++) {
      passBytes[i] = passPlain[i] ^ datCfg.passwordXorKey;
    }
    chunks.push(this.buildField(datCfg.fieldCodes.encryptedPassword, passBytes, textRecord));

    // Hint (Field 7)
    if (lvl.customHint) {
      const hintBytes = this.encodeAsciiNullTerminated(lvl.customHint);
      chunks.push(this.buildField(datCfg.fieldCodes.hint, hintBytes, textRecord));
    }

    // Author (Field 9)
    if (datCfg.fieldCodes.author !== undefined && lvl.author) {
      const authorBytes = this.encodeAsciiNullTerminated(lvl.author);
      chunks.push(this.buildField(datCfg.fieldCodes.author, authorBytes, textRecord));
    }

    // Trap Links (Field 4)
    if (lvl.trapLinks.length > 0) {
      const trapBuf = new Uint8Array(lvl.trapLinks.length * TRAP_LINK_RECORD_BYTES);
      const tView = new DataView(trapBuf.buffer);
      lvl.trapLinks.forEach((tl, idx) => {
        const base = idx * TRAP_LINK_RECORD_BYTES;
        tView.setUint16(base, tl.buttonX, true);
        tView.setUint16(base + UINT16_BYTES, tl.buttonY, true);
        tView.setUint16(base + 2 * UINT16_BYTES, tl.trapX, true);
        tView.setUint16(base + 3 * UINT16_BYTES, tl.trapY, true);
        tView.setUint16(base + 4 * UINT16_BYTES, 0, true);
      });
      chunks.push(this.buildField(datCfg.fieldCodes.trapLinks, trapBuf, TRAP_LINK_RECORD_BYTES));
    }

    // Clone Links (Field 5)
    if (lvl.cloneLinks.length > 0) {
      const cloneBuf = new Uint8Array(lvl.cloneLinks.length * CLONE_LINK_RECORD_BYTES);
      const cView = new DataView(cloneBuf.buffer);
      lvl.cloneLinks.forEach((cl, idx) => {
        const base = idx * CLONE_LINK_RECORD_BYTES;
        cView.setUint16(base, cl.buttonX, true);
        cView.setUint16(base + UINT16_BYTES, cl.buttonY, true);
        cView.setUint16(base + 2 * UINT16_BYTES, cl.clonerX, true);
        cView.setUint16(base + 3 * UINT16_BYTES, cl.clonerY, true);
      });
      chunks.push(this.buildField(datCfg.fieldCodes.cloneLinks, cloneBuf, CLONE_LINK_RECORD_BYTES));
    }

    // Monster List (Field 10): coordinates are single bytes, so only in-grid monsters are listed
    const monsters = lvl.entities.filter(
      (e) =>
        ConfigRegistry.getEntityDef(e.type)?.kind === 'monster' &&
        isInBounds(e.x, e.y, mapWidth, mapHeight)
    );
    if (monsters.length > 0) {
      const mBuf = new Uint8Array(monsters.length * MONSTER_RECORD_BYTES);
      monsters.forEach((m, idx) => {
        mBuf[idx * MONSTER_RECORD_BYTES] = m.x;
        mBuf[idx * MONSTER_RECORD_BYTES + 1] = m.y;
      });
      chunks.push(this.buildField(datCfg.fieldCodes.monsterList, mBuf, MONSTER_RECORD_BYTES));
    }

    const total = chunks.reduce((s, c) => s + c.length, 0);
    const combined = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      combined.set(c, offset);
      offset += c.length;
    }
    return combined;
  }

  private static decodeAsciiString(bytes: Uint8Array): string {
    let end = bytes.indexOf(0);
    if (end < 0) end = bytes.length;
    let out = '';
    for (let i = 0; i < end; i++) {
      out += String.fromCharCode(bytes[i]);
    }
    return out.trim();
  }

  private static decodeEncryptedPassword(bytes: Uint8Array, xorKey: number): string {
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      if (bytes[i] === 0) break;
      out += String.fromCharCode(bytes[i] ^ xorKey);
    }
    return out.trim().toUpperCase();
  }

  /**
   * Converts text to printable ASCII. The format has no declared encoding, so
   * any other character (accents, emoji, control codes) becomes '?' instead of
   * being silently mangled into an unrelated byte.
   */
  private static encodeAscii(text: string): Uint8Array {
    const chars = Array.from(text);
    const out = new Uint8Array(chars.length);
    for (let i = 0; i < chars.length; i++) {
      const code = chars[i].codePointAt(0) ?? REPLACEMENT_CHAR_CODE;
      out[i] = code >= MIN_PRINTABLE_CODE && code <= MAX_ASCII_CODE ? code : REPLACEMENT_CHAR_CODE;
    }
    return out;
  }

  private static encodeAsciiNullTerminated(text: string): Uint8Array {
    const ascii = this.encodeAscii(text).subarray(0, MAX_TEXT_FIELD_CHARS);
    const out = new Uint8Array(ascii.length + 1);
    out.set(ascii, 0);
    out[ascii.length] = 0;
    return out;
  }
}

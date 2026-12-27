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
 * Import fuzz core: mutates the bytes (or the structure) of tracked level files and pushes them through the real import paths of the
 * app. The only acceptable outcomes are a clean refusal (the import returns its refusal result, or throws what its caller catches
 * and shows as an import error) or levels that load in their engine and survive a short seeded play without throwing.
 *
 * Entry points (as the UI calls them):
 *   .DAT / .CCL   decodeImportedDat (src/packs/datProfiles.ts), called inside try/catch by main.ts and LevelEditor.ts: any throw is a refusal.
 *   .c2m          importCc2Selection (src/ui/cc2Import.ts), which refuses a file by counting it as skipped; main.ts wraps it in try/catch.
 *   pack JSON     parsePackJson (src/packs/packJson.ts), which refuses by returning { ok: false }; ConfigRegistry.importPackJson wraps it
 *                 and its callers (packFlows.tryImportPackFile, main.ts) run inside try/catch.
 * Engines: EngineSelector.forLevel picks the engine of the level, as the page does.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ConfigRegistry } from '../../config/ConfigRegistry';
import { getPilotLevels } from '../pilotCorpus';
import { ORDERED_DIRECTIONS } from '../../config/constants';
import { EngineSelector } from '../../core/EngineSelector';
import { GameEngine } from '../../core/GameEngine';
import { SeededRandom } from '../../core/Random';
import type { CompiledLevel } from '../../core/types';
import { decodeC2m } from '../../formats/C2mCodec';
import { convertCc2File } from '../../formats/cc2ToEpoxy';
import { DatCodec } from '../../formats/DatCodec';
import { parsePackJson, serializePack } from '../../packs/packJson';
import { decodeImportedDat } from '../../packs/datProfiles';
import { applyRulesProfile } from '../../packs/rulesProfile';
import { CC1_DAT_RULES_PROFILE, CC1_DAT_RULESET } from '../../config/constants';
import { importCc2Selection } from '../../ui/cc2Import';
import { loadCc2Lane } from '../cc2LaneFixture';
import { shrinkOps } from './fuzzRunner';

/** Ticks played on every accepted level, then the extra seeded moves that follow. */
const PLAY_TICKS = 50;
const EXTRA_MOVES = 8;
const TICKS_AFTER_EXTRA_MOVE = 2;
/** Chance, per tick of the first phase, that a seeded move is made before the tick. */
const MOVE_CHANCE = 0.3;
const ENGINE_SEED_MAX = 0x7fffffff;
/** Most changed levels of one mutant that are played; the rest were not changed by the mutation or are the same kind. */
const MAX_PLAYED_LEVELS = 6;
/** A mutant that takes longer than this is a hang for the user (a failure only when RunOptions.failOnSlow is set: wall time is noisy on a loaded CI runner). */
const SLOW_MUTANT_MS = 8000;
/** Runs of the failing case one shrink may spend. */
const MAX_SHRINK_RUNS = 120;
const MAX_OPS_PER_MUTANT = 4;
const IMPORT_MAX_BYTES = 1 << 20;
const LANE_DIR = new URL('../../core/epoxy/__fixtures__/cc2-lanes/', import.meta.url);
const PACK_DIR = new URL('../../../public/packs/', import.meta.url);
export const DAT_FILE_NAMES: readonly string[] = ['CCLP1.DAT', 'CCLP2.DAT', 'CCLXP2.DAT', 'CCLP3.DAT', 'CCLP4.DAT', 'CCLP5.DAT', 'TW_INTRO.DAT'];
/** Levels of the tracked pack the JSON mutations start from: ids from the shipped families and the pilot test levels, plus a lane and a signals showcase. */
const JSON_BASE_LEVEL_COUNT = 2;
const JSON_BASE_LANE = 'w21_ff_water';
const HUGE_NUMBERS: readonly number[] = [1e9, 2 ** 31, 2 ** 32, 2 ** 53, 1e308];
const NEGATIVE_NUMBERS: readonly number[] = [-1, -255, -1e9, -(2 ** 31)];
const BIG_STRING_LENGTH = 100_000;
const MAX_JSON_PATH_DEPTH = 7;
const JSON_STOP_CHANCE = 0.12;
/** Values written by an extreme length field. */
const EXTREME_VALUES: readonly number[] = [0, 1, 0x7f, 0x80, 0xff, 0x100, 0x7fff, 0x8000, 0xffff, 0x7fffffff, 0x80000000, 0xffffffff];
const EXTREME_WIDTHS: readonly number[] = [1, 2, 4];
const FIELD_FOCUS_CHANCE = 0.6;
const MAX_DUP_BYTES = 256;
const IMPORT_PACK_SAMPLE_EVERY = 10;
const IMPORT_PACK_SAMPLE_MAX = 6;

/** Counts of what the mutants did, for the reports. */
export const importStats = { refused: 0, accepted: 0, played: 0 };

export type ByteOp =
  | { kind: 'flip'; offset: number; bit: number }
  | { kind: 'set'; offset: number; value: number }
  | { kind: 'truncate'; length: number }
  | { kind: 'extreme'; offset: number; width: number; value: number }
  | { kind: 'dup'; start: number; length: number; at: number };

export type StructMutation = 'null' | 'string' | 'bool' | 'array' | 'object' | 'huge' | 'negative' | 'zero' | 'float' | 'delete' | 'bigstring' | 'halve' | 'dupElem' | 'empty';

export interface StructOp {
  path: Array<string | number>;
  mutation: StructMutation;
  /** Index into the number tables, for the mutations that use one. */
  pick: number;
}

/** Where the length fields and the chunks of a valid file are, so the mutations can aim at them. */
export interface FileStructure {
  fields: number[];
  chunks: Array<[number, number]>;
}

export interface FuzzFailureRecord {
  family: string;
  file: string;
  seed: string;
  message: string;
}

/** What one family needs: its bases, how to build a mutant from ops, and the real and the synchronous checks. */
export interface Family<O> {
  name: string;
  files: string[];
  makeOps: (file: string, rng: SeededRandom) => O[];
  /** The real entry points. Returns a failure message, or undefined when the outcome is acceptable. */
  check: (file: string, ops: readonly O[]) => Promise<string | undefined>;
  /** A synchronous mirror used to shrink; verified against `check` at the end. */
  mirror: (file: string, ops: readonly O[]) => string | undefined;
  describe: (ops: readonly O[]) => string;
}

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function readU16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

/** Length fields and records of a valid .DAT file. */
export function datStructure(bytes: Uint8Array): FileStructure {
  const fields = [4];
  const chunks: Array<[number, number]> = [];
  const count = readU16(bytes, 4);
  let offset = 6;
  for (let i = 0; i < count && offset + 2 <= bytes.length; i++) {
    const length = readU16(bytes, offset);
    fields.push(offset);
    chunks.push([offset, 2 + length]);
    let cursor = offset + 2 + 8;
    for (let layer = 0; layer < 2 && cursor + 2 <= bytes.length; layer++) {
      fields.push(cursor);
      cursor += 2 + readU16(bytes, cursor);
    }
    if (cursor + 2 <= bytes.length) fields.push(cursor);
    offset += 2 + length;
  }
  return { fields, chunks };
}

/** Section headers (tag, length) and sections of a valid .c2m file. */
export function c2mStructure(bytes: Uint8Array): FileStructure {
  const fields: number[] = [];
  const chunks: Array<[number, number]> = [];
  let at = 0;
  while (at + 8 <= bytes.length) {
    const length = readU32(bytes, at + 4);
    fields.push(at + 4, at + 8);
    chunks.push([at, 8 + length]);
    at += 8 + length;
  }
  return { fields, chunks };
}

/** No known length fields: random ranges only. */
export function textStructure(bytes: Uint8Array): FileStructure {
  return { fields: [], chunks: [[0, Math.min(bytes.length, MAX_DUP_BYTES)]] };
}

export function makeByteOps(rng: SeededRandom, size: number, structure: FileStructure): ByteOp[] {
  const ops: ByteOp[] = [];
  const count = rng.nextInt(1, MAX_OPS_PER_MUTANT);
  const anyOffset = (): number => rng.nextInt(0, Math.max(0, size - 1));
  const fieldOffset = (): number => (structure.fields.length > 0 && rng.next() < FIELD_FOCUS_CHANCE ? structure.fields[rng.nextInt(0, structure.fields.length - 1)] : anyOffset());
  for (let i = 0; i < count; i++) {
    const roll = rng.next();
    if (roll < 0.28) ops.push({ kind: 'flip', offset: fieldOffset(), bit: rng.nextInt(0, 7) });
    else if (roll < 0.5) ops.push({ kind: 'set', offset: fieldOffset(), value: rng.nextInt(0, 255) });
    else if (roll < 0.6) ops.push({ kind: 'truncate', length: rng.nextInt(0, Math.max(0, size - 1)) });
    else if (roll < 0.85) {
      ops.push({ kind: 'extreme', offset: fieldOffset(), width: EXTREME_WIDTHS[rng.nextInt(0, EXTREME_WIDTHS.length - 1)], value: EXTREME_VALUES[rng.nextInt(0, EXTREME_VALUES.length - 1)] });
    } else {
      const [start, length] = structure.chunks.length > 0 ? structure.chunks[rng.nextInt(0, structure.chunks.length - 1)] : [0, 1];
      const kept = Math.min(length, MAX_DUP_BYTES * 16);
      ops.push({ kind: 'dup', start, length: kept, at: structure.chunks.length > 0 ? start + kept : anyOffset() });
    }
  }
  return ops;
}

export function applyByteOps(base: Uint8Array, ops: readonly ByteOp[]): Uint8Array {
  let bytes = Uint8Array.from(base);
  for (const op of ops) {
    if (op.kind === 'flip') {
      if (op.offset < bytes.length) bytes[op.offset] ^= 1 << op.bit;
    } else if (op.kind === 'set') {
      if (op.offset < bytes.length) bytes[op.offset] = op.value;
    } else if (op.kind === 'truncate') {
      bytes = bytes.slice(0, Math.min(op.length, bytes.length));
    } else if (op.kind === 'extreme') {
      for (let i = 0; i < op.width && op.offset + i < bytes.length; i++) bytes[op.offset + i] = Math.floor(op.value / 2 ** (8 * i)) & 0xff;
    } else if (op.start < bytes.length) {
      const piece = bytes.slice(op.start, Math.min(bytes.length, op.start + op.length));
      const at = Math.min(op.at, bytes.length);
      const joined = new Uint8Array(bytes.length + piece.length);
      joined.set(bytes.slice(0, at), 0);
      joined.set(piece, at);
      joined.set(bytes.slice(at), at + piece.length);
      bytes = joined;
    }
  }
  return bytes;
}

export function describeByteOps(ops: readonly ByteOp[]): string {
  return ops
    .map((op) => {
      if (op.kind === 'flip') return `flip@${op.offset}.${op.bit}`;
      if (op.kind === 'set') return `set@${op.offset}=${op.value}`;
      if (op.kind === 'truncate') return `truncate:${op.length}`;
      if (op.kind === 'extreme') return `extreme@${op.offset}/w${op.width}=0x${op.value.toString(16)}`;
      return `dup[${op.start}+${op.length}]@${op.at}`;
    })
    .join(' ');
}

type Json = unknown;

function childKeys(value: Json): Array<string | number> {
  if (Array.isArray(value)) return value.map((_, index) => index);
  if (value !== null && typeof value === 'object') return Object.keys(value as Record<string, unknown>);
  return [];
}

function getAt(root: Json, path: ReadonlyArray<string | number>): Json {
  let current: Json = root;
  for (const key of path) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string | number, unknown>)[key];
  }
  return current;
}

export function makeStructOps(rng: SeededRandom, base: Json): StructOp[] {
  const mutations: StructMutation[] = ['null', 'string', 'bool', 'array', 'object', 'huge', 'negative', 'zero', 'float', 'delete', 'bigstring', 'halve', 'dupElem', 'empty'];
  const ops: StructOp[] = [];
  const count = rng.nextInt(1, MAX_OPS_PER_MUTANT);
  for (let i = 0; i < count; i++) {
    const path: Array<string | number> = [];
    let node: Json = base;
    for (let depth = 0; depth < MAX_JSON_PATH_DEPTH; depth++) {
      const keys = childKeys(node);
      if (keys.length === 0 || (depth > 0 && rng.next() < JSON_STOP_CHANCE)) break;
      const key = keys[rng.nextInt(0, keys.length - 1)];
      path.push(key);
      node = (node as Record<string | number, unknown>)[key];
    }
    ops.push({ path, mutation: mutations[rng.nextInt(0, mutations.length - 1)], pick: rng.nextInt(0, 1000) });
  }
  return ops;
}

function replacement(op: StructOp, current: Json): Json | typeof DELETE {
  switch (op.mutation) {
    case 'null':
      return null;
    case 'string':
      return 'text';
    case 'bool':
      return true;
    case 'array':
      return [];
    case 'object':
      return {};
    case 'huge':
      return HUGE_NUMBERS[op.pick % HUGE_NUMBERS.length];
    case 'negative':
      return NEGATIVE_NUMBERS[op.pick % NEGATIVE_NUMBERS.length];
    case 'zero':
      return 0;
    case 'float':
      return 0.5 + (op.pick % 7);
    case 'delete':
      return DELETE;
    case 'bigstring':
      return 'x'.repeat(BIG_STRING_LENGTH);
    case 'halve':
      return Array.isArray(current) ? current.slice(0, Math.floor(current.length / 2)) : current;
    case 'dupElem':
      return Array.isArray(current) && current.length > 0 ? [...current, structuredClone(current[op.pick % current.length])] : current;
    default:
      return Array.isArray(current) ? [] : current !== null && typeof current === 'object' ? {} : '';
  }
}

const DELETE = Symbol('delete');

export function applyStructOps(base: Json, ops: readonly StructOp[]): string {
  const root = structuredClone(base) as Json;
  let rootValue: Json = root;
  for (const op of ops) {
    if (op.path.length === 0) {
      const next = replacement(op, rootValue);
      if (next !== DELETE) rootValue = next;
      continue;
    }
    const parent = getAt(rootValue, op.path.slice(0, -1));
    const key = op.path[op.path.length - 1];
    if (parent === null || typeof parent !== 'object') continue;
    const holder = parent as Record<string | number, unknown>;
    if (!(key in holder)) continue;
    const next = replacement(op, holder[key]);
    if (next === DELETE) {
      if (Array.isArray(holder)) holder.splice(Number(key), 1);
      else delete holder[key];
    } else holder[key] = next;
  }
  return JSON.stringify(rootValue);
}

export function describeStructOps(ops: readonly StructOp[]): string {
  return ops.map((op) => `${op.mutation}(${op.pick})@${op.path.join('.')}`).join(' | ');
}

/** Plays 50 ticks and a few seeded moves of a level in the engine the page would pick. Returns a failure message or undefined. */
export function playAccepted(level: CompiledLevel, seed: string): string | undefined {
  importStats.played++;
  const selector = new EngineSelector();
  const rng = new SeededRandom(SeededRandom.seedFromString(`${seed}:${level.id}`));
  try {
    const engine = selector.forLevel(level);
    engine.loadLevel(level, rng.nextInt(0, ENGINE_SEED_MAX));
    const flush = (): void => {
      if (engine instanceof GameEngine) engine.flushPendingStepEnd();
    };
    for (let i = 0; i < PLAY_TICKS; i++) {
      if (rng.next() < MOVE_CHANCE) engine.attemptPlayerMove(ORDERED_DIRECTIONS[rng.nextInt(0, ORDERED_DIRECTIONS.length - 1)]);
      engine.tick();
      flush();
    }
    for (let i = 0; i < EXTRA_MOVES; i++) {
      engine.attemptPlayerMove(ORDERED_DIRECTIONS[rng.nextInt(0, ORDERED_DIRECTIONS.length - 1)]);
      for (let t = 0; t < TICKS_AFTER_EXTRA_MOVE; t++) {
        engine.tick();
        flush();
      }
    }
  } catch (error) {
    return `engine-throw: level ${level.id} (ruleset ${level.ruleset ?? 'epoxy'}) threw in play: ${describeThrown(error)}`;
  }
  return undefined;
}

function describeThrown(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const stack = (error.stack ?? '').split('\n').slice(1, 4).map((line) => line.trim());
  return `${error.name}: ${error.message} at ${stack.join(' <- ')}`;
}

/** Plays the accepted levels that differ from the baseline (the others were not touched by the mutation), at most a few. */
export function playChanged(levels: readonly CompiledLevel[], baseline: ReadonlySet<string>, seed: string): string | undefined {
  let played = 0;
  for (const level of levels) {
    if (played >= MAX_PLAYED_LEVELS) break;
    if (baseline.has(JSON.stringify(level))) continue;
    played++;
    const failure = playAccepted(level, seed);
    if (failure !== undefined) return failure;
  }
  return undefined;
}

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer as ArrayBuffer;
}

function sha256Sync(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** The .DAT family: the six bundled packs, through decodeImportedDat. */
export async function datFamily(): Promise<Family<ByteOp>> {
  const bases = new Map<string, Uint8Array>();
  const structures = new Map<string, FileStructure>();
  const baselines = new Map<string, Set<string>>();
  for (const name of DAT_FILE_NAMES) {
    const bytes = new Uint8Array(readFileSync(fileURLToPath(new URL(name, PACK_DIR))));
    bases.set(name, bytes);
    structures.set(name, datStructure(bytes));
    baselines.set(name, new Set((await decodeImportedDat(toBuffer(bytes), 'fuzz')).map((level) => JSON.stringify(level))));
  }
  const mirrorDecode = (buffer: ArrayBuffer): CompiledLevel[] => {
    const levels = DatCodec.decodeBuffer(buffer, 'fuzz', CC1_DAT_RULESET);
    applyRulesProfile(levels, CC1_DAT_RULES_PROFILE);
    return levels;
  };
  return {
    name: 'dat',
    files: [...DAT_FILE_NAMES],
    makeOps: (file, rng) => makeByteOps(rng, (bases.get(file) as Uint8Array).length, structures.get(file) as FileStructure),
    check: async (file, ops) => {
      const bytes = applyByteOps(bases.get(file) as Uint8Array, ops);
      let levels: CompiledLevel[];
      try {
        levels = await decodeImportedDat(toBuffer(bytes), 'fuzz');
      } catch {
        importStats.refused++;
        return undefined;
      }
      importStats.accepted++;
      if (levels.length === 0) return undefined;
      return playChanged(levels, baselines.get(file) as Set<string>, file);
    },
    mirror: (file, ops) => {
      const bytes = applyByteOps(bases.get(file) as Uint8Array, ops);
      let levels: CompiledLevel[];
      try {
        levels = mirrorDecode(toBuffer(bytes));
      } catch {
        return undefined;
      }
      return playChanged(levels, baselines.get(file) as Set<string>, file);
    },
    describe: describeByteOps
  };
}

/** The .c2m family: tracked lanes, through importCc2Selection. */
export async function c2mFamily(laneNames: readonly string[]): Promise<Family<ByteOp>> {
  const bases = new Map<string, Uint8Array>();
  const structures = new Map<string, FileStructure>();
  const baselines = new Map<string, Set<string>>();
  const importBytes = async (name: string, bytes: Uint8Array): Promise<CompiledLevel[]> => {
    const file = { name: `${name}.c2m`, size: bytes.length, arrayBuffer: async () => toBuffer(bytes) };
    return (await importCc2Selection([file], IMPORT_MAX_BYTES, String, ConfigRegistry.getLevelSizeBounds())).levels;
  };
  for (const name of laneNames) {
    const bytes = new Uint8Array(readFileSync(fileURLToPath(new URL(`${name}.c2m`, LANE_DIR))));
    bases.set(name, bytes);
    structures.set(name, c2mStructure(bytes));
    baselines.set(name, new Set((await importBytes(name, bytes)).map((level) => JSON.stringify(level))));
  }
  return {
    name: 'c2m',
    files: [...laneNames],
    makeOps: (file, rng) => makeByteOps(rng, (bases.get(file) as Uint8Array).length, structures.get(file) as FileStructure),
    check: async (file, ops) => {
      const bytes = applyByteOps(bases.get(file) as Uint8Array, ops);
      let levels: CompiledLevel[];
      try {
        levels = await importBytes(file, bytes);
      } catch {
        importStats.refused++;
        return undefined;
      }
      importStats.accepted += levels.length > 0 ? 1 : 0;
      importStats.refused += levels.length === 0 ? 1 : 0;
      return playChanged(levels, baselines.get(file) as Set<string>, file);
    },
    mirror: (file, ops) => {
      const bytes = applyByteOps(bases.get(file) as Uint8Array, ops);
      let levels: CompiledLevel[];
      try {
        levels = [convertCc2File(decodeC2m(bytes), { file: `${file}.c2m`, order: 1, sha256: sha256Sync(bytes) }).level];
      } catch {
        return undefined;
      }
      return playChanged(levels, baselines.get(file) as Set<string>, file);
    },
    describe: describeByteOps
  };
}

interface PackJsonBase {
  text: string;
  parsed: Json;
  baseline: Set<string>;
}

async function buildJsonBase(): Promise<PackJsonBase> {
  const levels: CompiledLevel[] = [
    ...ConfigRegistry.getLevels().slice(0, JSON_BASE_LEVEL_COUNT),
    ...getPilotLevels().slice(0, JSON_BASE_LEVEL_COUNT),
    ...ConfigRegistry.getCitadelLevels().slice(0, 1),
    ...ConfigRegistry.getTutorialLevels().slice(0, 1),
    await loadCc2Lane(JSON_BASE_LANE, '')
  ];
  const text = serializePack('fuzz pack', levels, {}, true);
  const parsed = JSON.parse(text) as Json;
  const first = parseText(text);
  const baseline = new Set((first.ok ? first.levels : []).map((level) => JSON.stringify(level)));
  return { text, parsed, baseline };
}

function parseText(text: string): ReturnType<typeof parsePackJson> {
  return parsePackJson(text, ConfigRegistry.getLevelSizeBounds(), new Set<string>(), Date.now, ConfigRegistry.getPackMetadataLimits(), ConfigRegistry.getLevelTextLimits());
}

/** What the pack JSON checks share: parse (refusal is clean), play the changed accepted levels, and now and then register the pack. */
function packJsonCheck(base: PackJsonBase, text: string, seed: string): string | undefined {
  let result: ReturnType<typeof parsePackJson>;
  try {
    result = parseText(text);
  } catch {
    importStats.refused++;
    return undefined;
  }
  if (!result.ok) {
    importStats.refused++;
    return undefined;
  }
  importStats.accepted++;
  return playChanged(result.levels, base.baseline, seed);
}

let importSamples = 0;

/** The pack JSON family, as bytes, through parsePackJson and now and then ConfigRegistry.importPackJson. */
export async function packJsonBytesFamily(): Promise<Family<ByteOp>> {
  const base = await buildJsonBase();
  const bytes = utf8(base.text);
  const structure = textStructure(bytes);
  const file = 'pack.json';
  const textOf = (ops: readonly ByteOp[]): string => new TextDecoder().decode(applyByteOps(bytes, ops));
  return {
    name: 'pack-json-bytes',
    files: [file],
    makeOps: (_file, rng) => makeByteOps(rng, bytes.length, structure),
    check: async (_file, ops) => {
      const text = textOf(ops);
      const failure = packJsonCheck(base, text, file);
      if (failure !== undefined) return failure;
      if (++importSamples % IMPORT_PACK_SAMPLE_EVERY === 0 && importSamples / IMPORT_PACK_SAMPLE_EVERY <= IMPORT_PACK_SAMPLE_MAX) {
        try {
          await ConfigRegistry.importPackJson(text);
        } catch {
          return undefined;
        }
      }
      return undefined;
    },
    mirror: (_file, ops) => packJsonCheck(base, textOf(ops), file),
    describe: describeByteOps
  };
}

/** The pack JSON family, as structure: wrong types, huge numbers, negative sizes, missing fields. */
export async function packJsonStructFamily(): Promise<Family<StructOp>> {
  const base = await buildJsonBase();
  const file = 'pack.json';
  return {
    name: 'pack-json-struct',
    files: [file],
    makeOps: (_file, rng) => makeStructOps(rng, base.parsed),
    check: async (_file, ops) => {
      const text = applyStructOps(base.parsed, ops);
      const failure = packJsonCheck(base, text, file);
      if (failure !== undefined) return failure;
      if (++importSamples % IMPORT_PACK_SAMPLE_EVERY === 0 && importSamples / IMPORT_PACK_SAMPLE_EVERY <= IMPORT_PACK_SAMPLE_MAX) {
        try {
          await ConfigRegistry.importPackJson(text);
        } catch {
          return undefined;
        }
      }
      return undefined;
    },
    mirror: (_file, ops) => packJsonCheck(base, applyStructOps(base.parsed, ops), file),
    describe: describeStructOps
  };
}

function kindOf(message: string): string {
  return message.slice(0, message.indexOf(':'));
}

async function timed<T>(run: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const started = Date.now();
  const value = await run();
  return { value, ms: Date.now() - started };
}

/**
 * Runs `perFile` mutants of every file of a family for each seed. A failing mutant is shrunk over its operation list with shrinkOps
 * (on the synchronous mirror, then confirmed on the real entry point) and recorded; the run goes on. With `options.deadline` (a
 * Date.now() value) it stops starting new mutants once that time has passed; without it the mutant count is fixed. A slow mutant
 * is a failure only with `options.failOnSlow`.
 */
export interface RunOptions {
  deadline?: number;
  failOnSlow?: boolean;
}

export async function runFamily<O>(family: Family<O>, seeds: readonly string[], perFile: number, options: RunOptions = {}): Promise<{ failures: FuzzFailureRecord[]; mutants: number }> {
  const failures: FuzzFailureRecord[] = [];
  let mutants = 0;
  for (const seed of seeds) {
    for (const file of family.files) {
      for (let i = 0; i < perFile; i++) {
        if (options.deadline !== undefined && Date.now() > options.deadline) return { failures, mutants };
        const rng = new SeededRandom(SeededRandom.seedFromString(`${seed}:${family.name}:${file}:${i}`));
        const ops = family.makeOps(file, rng);
        mutants++;
        const { value, ms } = await timed(() => family.check(file, ops));
        const message = value ?? (options.failOnSlow === true && ms > SLOW_MUTANT_MS ? `slow: the import took ${ms} ms` : undefined);
        if (message === undefined) continue;
        const kind = kindOf(message);
        const minimal = shrinkOps(ops, (candidate) => {
          const mirrored = family.mirror(file, candidate);
          return mirrored !== undefined && kindOf(mirrored) === kind;
        }, MAX_SHRINK_RUNS);
        const confirmed = (await family.check(file, minimal)) !== undefined;
        const used = confirmed ? minimal : ops;
        failures.push({
          family: family.name,
          file,
          seed: `${seed} (mutant ${i})`,
          message: `${message}\nminimal mutation${confirmed ? '' : ' (shrink not confirmed on the real path, full list shown)'}: ${family.describe(used)}`
        });
      }
    }
  }
  return { failures, mutants };
}

export function formatFailures(failures: readonly FuzzFailureRecord[]): string {
  return failures.map((f) => `${f.family} ${f.file} seed=${f.seed}\n${f.message}`).join('\n\n');
}

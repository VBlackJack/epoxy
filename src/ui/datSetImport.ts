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

import { CCX_EXTENSION, parseCcx, type CcxData } from '../formats/CcxCodec';
import { DAC_EXTENSION, parseDac, type DacLimits, type DacParseResult } from '../formats/DacConfig';
import { withContentSeed } from '../core/levelSeed';
import type { CompiledLevel, ImportConfig } from '../core/types';
import type { PackMetadata } from '../packs/packMetadata';
import { readImportedDat } from '../packs/datProfiles';
import type { ImportFileLike } from './cc3dImport';
import { isImportSizeAllowed } from './importLimits';
import { isDatLevelFileName, TWS_EXTENSION } from './datSetFileNames';

/**
 * Import of a "dat set": level files of the Chip's Challenge 1 family (.dat, .ccl) with the files that describe them
 * (.dac series description, .ccx metadata) and the solutions made for them (.tws), picked together or found in one
 * archive. One pack is imported per run: the .dat a .dac names, else the only .dat, else the one the player picks.
 */

const FILE_EXTENSION_PATTERN = /\.[^.]+$/;
/** Joins a set name to the variant a solution file is for (cclp1-lynx.dac.tws). */
const TWS_VARIANT_SEPARATOR = '-';
const TWS_SET_SUFFIX_PATTERN = /\.(dat|ccl|dac)$/;
const UTF8_LABEL = 'utf-8';
const FALLBACK_TEXT_LABEL = 'windows-1252';
const LINE_SEPARATOR = '\n';
/** Most bytes one character takes in UTF-8. */
const MAX_UTF8_BYTES_PER_CHAR = 4;

/** i18n keys of the messages a dat set raises. */
export const DAT_SET_KEYS = {
  loneDac: 'app.packs.dat_set.error.lone_dac.label',
  loneCcx: 'app.packs.dat_set.error.lone_ccx.label',
  loneTws: 'app.packs.dat_set.error.lone_tws.label',
  dacMissingDat: 'app.packs.dat_set.error.dac_missing_dat.label',
  tooManyPacks: 'app.packs.dat_set.error.too_many_packs.label',
  reportMsRules: 'app.packs.dat_set.report.ms_rules.label',
  reportTwsLoaded: 'app.packs.dat_set.report.tws_loaded.label',
  reportTwsRefused: 'app.packs.dat_set.report.tws_refused.label',
  reportTwsUnmatched: 'app.packs.dat_set.report.tws_unmatched.label',
  reportTwsOtherPack: 'app.packs.dat_set.report.tws_other_pack.label',
  chooseTwsTitle: 'app.packs.dat_set.tws_choice.title.label',
  chooseTwsMessage: 'app.packs.dat_set.tws_choice.message.label',
  chooseTwsSkip: 'app.packs.dat_set.tws_choice.skip.action',
  reportUnreadable: 'app.packs.dat_set.report.unreadable.label',
  reportDacMissingDat: 'app.packs.dat_set.report.dac_missing_dat.label'
} as const;

/** The text of a small companion file: UTF-8, or windows-1252 when the bytes are not valid UTF-8. */
export function decodeCompanionText(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder(UTF8_LABEL, { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder(FALLBACK_TEXT_LABEL).decode(buffer);
  }
}

/** The limits a dat set reads under: the game.json import section. */
export interface DatSetLimits {
  /** Largest file read, in bytes (import.maxFileBytes). */
  maxFileBytes: number;
  /** Most packs the choice dialog lists. */
  choiceMax: number;
  dac: Pick<DacLimits, 'maxLines' | 'maxLineChars'>;
}

export function datSetLimitsFrom(config: ImportConfig): DatSetLimits {
  return {
    maxFileBytes: config.maxFileBytes,
    choiceMax: config.datSetChoiceMax,
    dac: { maxLines: config.dacMaxLines, maxLineChars: config.dacMaxLineChars }
  };
}

/** The files of a selection told apart by what they are. */
export interface DatSetFiles {
  levels: ImportFileLike[];
  dacs: ImportFileLike[];
  ccxs: ImportFileLike[];
  twss: ImportFileLike[];
}

export function splitDatSetFiles(files: readonly ImportFileLike[]): DatSetFiles {
  const lowerEnds = (file: ImportFileLike, ext: string): boolean => file.name.toLowerCase().endsWith(ext);
  return {
    levels: files.filter((file) => isDatLevelFileName(file.name)),
    dacs: files.filter((file) => lowerEnds(file, DAC_EXTENSION)),
    ccxs: files.filter((file) => lowerEnds(file, CCX_EXTENSION)),
    twss: files.filter((file) => lowerEnds(file, TWS_EXTENSION))
  };
}

/** A .dac file and what reading it gave. */
export interface ReadDac {
  name: string;
  result: DacParseResult;
}

/** Reads every .dac of a selection; one over the size limit or unreadable is kept with its error. */
export async function readDacFiles(dacs: readonly ImportFileLike[], limits: DatSetLimits): Promise<ReadDac[]> {
  const read: ReadDac[] = [];
  for (const file of dacs) {
    const maxChars = limits.dac.maxLines * limits.dac.maxLineChars;
    if (!isImportSizeAllowed(file.size, limits.maxFileBytes) || file.size > maxChars * MAX_UTF8_BYTES_PER_CHAR) {
      read.push({ name: file.name, result: { ok: false, error: 'too_large' } });
      continue;
    }
    const text = decodeCompanionText(await file.arrayBuffer());
    read.push({ name: file.name, result: parseDac(text, { ...limits.dac, maxChars }) });
  }
  return read;
}

/** One pack a dat set can import. */
export interface DatSetChoice {
  /** Position of the level file in the names given to the plan. */
  levelIndex: number;
  /** The .dac that named it; null when none did. */
  dac: ReadDac | null;
}

/** A .dac that names a .dat that is not among the level files. */
export interface MissingDacTarget {
  dacName: string;
  target: string;
}

export interface DatSetPlan {
  choices: DatSetChoice[];
  missing: MissingDacTarget[];
  /** The .dac files that could not be read. */
  unreadable: ReadDac[];
}

/**
 * What a dat set can import, from the names of its level files and its .dac files. One choice per distinct .dat a .dac
 * names (the first of two .dac naming the same .dat wins), then the level files no .dac names, in the order given.
 */
export function planDatSet(levelNames: readonly string[], dacs: readonly ReadDac[]): DatSetPlan {
  const lowerNames = levelNames.map((name) => name.toLowerCase());
  const choices: DatSetChoice[] = [];
  const missing: MissingDacTarget[] = [];
  const unreadable: ReadDac[] = [];
  const named = new Set<string>();
  for (const dac of dacs) {
    if (!dac.result.ok) {
      unreadable.push(dac);
      continue;
    }
    const target = dac.result.config.file.toLowerCase();
    if (named.has(target)) continue;
    named.add(target);
    // Two level files of the same name in different folders are both offered: none is dropped silently.
    const found = lowerNames.flatMap((lower, levelIndex) => (lower === target ? [levelIndex] : []));
    for (const levelIndex of found) choices.push({ levelIndex, dac });
    if (found.length === 0) missing.push({ dacName: dac.name, target: dac.result.config.file });
  }
  lowerNames.forEach((lower, levelIndex) => {
    if (!named.has(lower)) choices.push({ levelIndex, dac: null });
  });
  return { choices, missing, unreadable };
}

/** The file name without its extension, in lower case. */
export function stemOf(name: string): string {
  return name.replace(FILE_EXTENSION_PATTERN, '').toLowerCase();
}

/**
 * The .ccx that goes with a level file: the one with the same stem, else the only one when the level file is the only
 * pack on offer (with several packs a lone .ccx may belong to any of them).
 */
export function pickCcxFile(levelName: string, ccxs: readonly ImportFileLike[], onlyPack: boolean): ImportFileLike | null {
  const stem = stemOf(levelName);
  return ccxs.find((file) => stemOf(file.name) === stem) ?? (onlyPack && ccxs.length === 1 ? ccxs[0] : null);
}

/**
 * The .tws files that may be the solutions of a level file: the ones with its stem (a trailing .dat, .ccl or .dac in the
 * solution name is read through, as Tile World names its files `set.dac.tws`; a `-` and a suffix after the stem is a match
 * too, as in `set-lynx.dac.tws`), else all of them when the level file is the only pack on offer. With several packs, a .tws no name ties to one is left out: it may belong to any of them.
 */
export function pickTwsFiles<T extends { readonly name: string }>(levelName: string, twss: readonly T[], onlyPack: boolean): T[] {
  const stem = stemOf(levelName);
  const named = twss.filter((file) => {
    const twsStem = twsStemOf(file.name);
    return twsStem === stem || twsStem.startsWith(`${stem}${TWS_VARIANT_SEPARATOR}`);
  });
  return named.length > 0 ? named : onlyPack ? [...twss] : [];
}

/** The stem of a .tws name, without the .dat, .ccl or .dac of the set it was recorded for. */
function twsStemOf(name: string): string {
  return stemOf(name).replace(TWS_SET_SUFFIX_PATTERN, '');
}

/** A line of the report shown after the import: an i18n key and its values. */
export interface DatSetNote {
  key: string;
  params?: Record<string, string | number>;
}

export type DatSetPreparation =
  | { ok: false; key: string; params?: Record<string, string | number> }
  | { ok: true; files: DatSetFiles; choices: DatSetChoice[]; plan: DatSetPlan };

/** The names the player picks from: the file name, with its folder when two files share a name. */
export function datSetChoiceLabels(files: readonly ImportFileLike[], choices: readonly DatSetChoice[]): string[] {
  const counts = new Map<string, number>();
  for (const choice of choices) {
    const lower = files[choice.levelIndex].name.toLowerCase();
    counts.set(lower, (counts.get(lower) ?? 0) + 1);
  }
  return choices.map((choice) => {
    const file = files[choice.levelIndex];
    return (counts.get(file.name.toLowerCase()) ?? 0) > 1 && file.webkitRelativePath ? file.webkitRelativePath : file.name;
  });
}

/** Sorts a selection into what it imports, or says why it imports nothing. */
export async function prepareDatSet(files: readonly ImportFileLike[], limits: DatSetLimits): Promise<DatSetPreparation> {
  const split = splitDatSetFiles(files);
  const dacs = await readDacFiles(split.dacs, limits);
  const plan = planDatSet(
    split.levels.map((file) => file.name),
    dacs
  );
  if (split.levels.length === 0) {
    if (plan.missing.length > 0) return { ok: false, key: DAT_SET_KEYS.dacMissingDat, params: { name: plan.missing[0].target } };
    if (split.dacs.length > 0) return { ok: false, key: DAT_SET_KEYS.loneDac };
    return { ok: false, key: split.ccxs.length > 0 ? DAT_SET_KEYS.loneCcx : DAT_SET_KEYS.loneTws };
  }
  if (plan.choices.length > limits.choiceMax) {
    return { ok: false, key: DAT_SET_KEYS.tooManyPacks, params: { max: limits.choiceMax, count: plan.choices.length } };
  }
  return { ok: true, files: split, choices: plan.choices, plan };
}

/** What importing one pack of a dat set made. */
export interface DatSetImport {
  packName: string;
  levels: CompiledLevel[];
  metadata: PackMetadata;
  /** Lines for the report; empty when there is nothing to tell. */
  notes: DatSetNote[];
  /** The solution files that may belong to the pack: none, one, or several when the player has to pick. */
  twsCandidates: ImportFileLike[];
}

/** The pack author and description a .ccx gives: its author, and its description followed by its copyright. */
function metadataOf(data: CcxData | null): PackMetadata {
  if (data === null) return {};
  const description = [data.description, data.copyright].filter((part): part is string => part !== undefined).join(LINE_SEPARATOR);
  return { ...(data.author !== undefined ? { author: data.author } : {}), ...(description !== '' ? { description } : {}) };
}

/**
 * Decodes the chosen pack. Content seeds are set on the decoded levels first, so the author a .ccx adds afterwards never
 * changes a seed (and so a score or a saved state). Throws what the .dat decoder throws; a .ccx that does not read only
 * leaves a note.
 */
export async function importDatSetChoice(
  prepared: Extract<DatSetPreparation, { ok: true }>,
  choice: DatSetChoice,
  packName: string,
  limits: Pick<DatSetLimits, 'maxFileBytes'>
): Promise<DatSetImport> {
  const levelFile = prepared.files.levels[choice.levelIndex];
  const { levels: decoded, warning } = await readImportedDat(await levelFile.arrayBuffer(), packName);
  if (decoded.length === 0) throw new Error('Empty pack');
  const seeded = decoded.map(withContentSeed);

  const notes: DatSetNote[] = warning ? [warning] : [];
  const ccxFile = pickCcxFile(levelFile.name, prepared.files.ccxs, prepared.choices.length === 1);
  let ccx: CcxData | null = null;
  if (ccxFile) {
    ccx = isImportSizeAllowed(ccxFile.size, limits.maxFileBytes) ? parseCcx(decodeCompanionText(await ccxFile.arrayBuffer())) : null;
    if (ccx === null) notes.push({ key: DAT_SET_KEYS.reportUnreadable, params: { name: ccxFile.name } });
  }
  const levels = seeded.map((level) => {
    const author = ccx?.levelAuthors.get(level.number);
    return author !== undefined && !level.author ? { ...level, author } : level;
  });

  if (choice.dac?.result.ok && choice.dac.result.config.ruleset === 'ms') notes.push({ key: DAT_SET_KEYS.reportMsRules });
  for (const dac of prepared.plan.unreadable) notes.push({ key: DAT_SET_KEYS.reportUnreadable, params: { name: dac.name } });
  for (const entry of prepared.plan.missing) {
    notes.push({ key: DAT_SET_KEYS.reportDacMissingDat, params: { name: entry.dacName, target: entry.target } });
  }
  const onlyPack = prepared.choices.length === 1;
  const twsCandidates = pickTwsFiles(levelFile.name, prepared.files.twss, onlyPack);
  // A solution file left out is reported, not guessed: it belongs to another pack of the selection, or to none.
  for (const file of prepared.files.twss) {
    if (twsCandidates.includes(file)) continue;
    const tiedToAPack = prepared.files.levels.some((level) => pickTwsFiles(level.name, [file], false).length > 0);
    notes.push({ key: tiedToAPack ? DAT_SET_KEYS.reportTwsOtherPack : DAT_SET_KEYS.reportTwsUnmatched, params: { name: file.name } });
  }
  return { packName, levels, metadata: metadataOf(ccx), notes, twsCandidates };
}

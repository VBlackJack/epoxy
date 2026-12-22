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

import { CC2_LEVEL_EXTENSION, CC2_SCRIPT_EXTENSION } from '../config/constants';
import {
  extractZipEntry,
  readZipDirectory,
  ZipEntryError,
  ZipFormatError,
  type ZipEntry,
  type ZipEntryErrorCode,
  type ZipFormatErrorCode,
  type ZipInflaterFactory
} from '../formats/ZipReader';
import { CC3D_XML_EXTENSION } from '../formats/Cc3dXmlCodec';
import { isDiggyFloorFileName } from '../formats/DiggyCodec';
import { XSB_EXTENSIONS } from '../formats/XsbCodec';
import { t } from '../i18n/I18nManager';
import { isImportJunkPath } from './cc2Import';
import { cappedTitle, packNameFromFile, type ImportFileLike } from './cc3dImport';
import { isDatCompanionFileName, isDatLevelFileName } from './datSetFileNames';
import {
  pickTwsFiles,
  planDatSet,
  readDacFiles,
  stemOf,
  type DatSetChoice,
  type DatSetLimits,
  type ReadDac
} from './datSetImport';
import { CCX_EXTENSION } from '../formats/CcxCodec';
import { DAC_EXTENSION } from '../formats/DacConfig';
import { formatMegabytes } from './importLimits';

/**
 * Zip pack import. An archive is expanded into synthetic files that the existing importers read as if they had been
 * picked from disk. One archive imports one group of level files (CC2, CC3D, Diggy floors, or a single file of one of
 * the other formats); every other entry is reported, never imported. A single group made of .dat/.ccl files is a dat set:
 * the .dac, .ccx and .tws entries that go with it are read too, and when several .dat files could be imported the player
 * is asked which one before any of them is inflated.
 */

/** Extension of the archives the import opens. */
export const ZIP_EXTENSION = '.zip';
/** Most refused entries named one by one in the report; the rest is counted. */
export const ZIP_REPORT_REFUSED_LISTED_MAX = 10;
/** Most file types named when an archive holds no level file; the rest is counted. */
export const ZIP_CONTENT_TYPES_LISTED_MAX = 8;
/** Most archives found inside an archive named one by one; the rest is counted. */
export const ZIP_NESTED_LISTED_MAX = 3;
/** Between the sentences of a message told one per line. */
export const ZIP_MESSAGE_LINE_BREAK = '\n';

const PATH_SEPARATOR = '/';
const BACKSLASH_PATTERN = /\\/g;
const DRIVE_PREFIX_PATTERN = /^[A-Za-z]:/;
const NUL_CHARACTER = String.fromCharCode(0);
const CURRENT_SEGMENT = '.';
const PARENT_SEGMENT = '..';
const EXTENSION_PATTERN = /\.[^./]+$/;
const REPORT_LIST_SEPARATOR = ', ';
const REPORT_COUNT_SEPARATOR = ' ';
/** Extensions of the formats that import one file at a time (a Diggy floor is told apart by its name). */
const SINGLE_FORMAT_EXTENSIONS: readonly string[] = ['.dat', '.ccl', '.json', '.har', ...XSB_EXTENSIONS];
const CC2_EXTENSIONS: readonly string[] = [CC2_LEVEL_EXTENSION, CC2_SCRIPT_EXTENSION];

/** The group of level files an archive imports. */
export type ZipLevelGroup = 'cc2' | 'cc3d' | 'diggy' | 'single';

/** The group an entry belongs to: a level group, or a companion (.dac, .ccx, .tws) that goes with a dat set. */
export type ZipGroup = ZipLevelGroup | 'companion';

/** What happened to one entry of the archive. */
export type ZipOutcome = 'routed' | 'ignored' | 'junk' | 'refused';

/** Why an entry was refused. */
export type ZipRefusalReason = ZipEntryErrorCode | 'path' | 'duplicate';

export interface ZipReportEntry {
  /** Normalised path, or the path as stored when it could not be normalised. */
  path: string;
  outcome: ZipOutcome;
  /** Lower-case extension with its dot, empty when the name has none. */
  extension: string;
  reason?: ZipRefusalReason;
}

export interface ZipReport {
  entries: ZipReportEntry[];
  counts: Record<ZipOutcome, number>;
}

/** Limits of one expansion: the game.json import section. */
export interface ZipImportLimits {
  maxArchiveBytes: number;
  maxEntries: number;
  maxTotalUncompressedBytes: number;
  maxCompressionRatio: number;
  /** Largest single entry, in bytes (import.maxFileBytes). */
  maxFileBytes: number;
  /** Largest solution file (.tws) inflated, when smaller than the entry limit (twsReplay.maxFileBytes). */
  twsMaxFileBytes?: number;
  /** Limits of the dat set read from the archive. */
  datSet: DatSetLimits;
}

/** What the expansion needs of the archive file. */
export interface ZipSource {
  readonly name: string;
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** Why an archive could not be expanded. */
export type ZipExpandError =
  | ZipFormatErrorCode
  | 'archive_too_large'
  | 'unsupported'
  | 'no_levels'
  | 'several_files'
  | 'mixed_formats'
  | 'too_many_packs';

export interface ZipExpanded {
  ok: true;
  group: ZipLevelGroup;
  /** The level files; for a dat set, the .dat first and then its companions. */
  files: ImportFileLike[];
  packName: string;
  report: ZipReport;
}

export interface ZipFailure {
  ok: false;
  error: ZipExpandError;
  /** Level files found, for `several_files`. */
  count?: number;
  /** For `no_levels`: the archive holds no file that could be a level, so the message says what it holds instead. */
  noCandidate?: boolean;
  report?: ZipReport;
}

/** One pack the player may pick from an archive that holds several .dat files. */
export interface ZipChoiceCandidate {
  label: string;
}

/** The archive is read and nothing is inflated but the small companions: the player picks a pack, then `extractChosenZipEntry` goes on. */
export interface ZipNeedsChoice {
  ok: false;
  error: 'needs_choice';
  candidates: ZipChoiceCandidate[];
  pending: ZipChoicePending;
  report: ZipReport;
}

export type ZipExpansion = ZipExpanded | ZipFailure | ZipNeedsChoice;

type ExtractLimits = Parameters<typeof extractZipEntry>[2];

/** What `extractChosenZipEntry` needs to finish an expansion that waits for a choice. */
export interface ZipChoicePending {
  readonly bytes: Uint8Array;
  readonly extractLimits: ExtractLimits;
  readonly createInflater: ZipInflaterFactory;
  readonly packName: string;
  readonly entries: ReadonlyArray<{ candidate: Candidate; choice: DatSetChoice }>;
  /** Every .dac inflated, with the archive entry it came from. */
  readonly dacs: ReadonlyArray<{ file: ImportFileLike; candidate: Candidate }>;
  readonly readDacs: readonly ReadDac[];
  /** Lower-case names of every .dat/.ccl of the archive. */
  readonly levelNames: ReadonlySet<string>;
  /** Every .ccx inflated, with the archive entry it came from. */
  readonly ccxs: ReadonlyArray<{ file: ImportFileLike; candidate: Candidate }>;
  /** The .tws entries of the archive: only those that may go with the chosen pack are inflated. */
  readonly twss: readonly Candidate[];
  /** The limits a solution file inflates under: the entry limit, or the solution file limit when smaller. */
  readonly twsExtractLimits: ExtractLimits;
  readonly tally: () => ZipReport;
  /** Set once an extraction ran: a second one would charge the shared budget again. */
  state: { used: boolean };
}

/** i18n keys of the refusal reasons, spelled out so the key scan sees them. */
const REASON_KEYS: Record<ZipRefusalReason, string> = {
  too_large: 'app.packs.zip.reason.too_large.label',
  ratio: 'app.packs.zip.reason.ratio.label',
  method: 'app.packs.zip.reason.method.label',
  encrypted: 'app.packs.zip.reason.encrypted.label',
  crc: 'app.packs.zip.reason.crc.label',
  total: 'app.packs.zip.reason.total.label',
  corrupt: 'app.packs.zip.reason.corrupt.label',
  path: 'app.packs.zip.reason.path.label',
  duplicate: 'app.packs.zip.reason.duplicate.label'
};

/** i18n keys of the expansion failures. */
const ERROR_KEYS: Record<ZipExpandError, string> = {
  not_zip: 'app.packs.zip.error.invalid.label',
  corrupt: 'app.packs.zip.error.invalid.label',
  zip64: 'app.packs.zip.error.unsupported_archive.label',
  multi_disk: 'app.packs.zip.error.unsupported_archive.label',
  too_many_entries: 'app.packs.zip.error.too_many_entries.label',
  archive_too_large: 'app.packs.zip.error.archive_too_large.label',
  unsupported: 'app.packs.zip.error.unsupported.label',
  no_levels: 'app.packs.zip.error.no_levels.label',
  several_files: 'app.packs.zip.error.several_files.label',
  mixed_formats: 'app.packs.zip.error.mixed_formats.label',
  too_many_packs: 'app.packs.dat_set.error.too_many_packs.label'
};

/** True for a file that is a zip archive, by its name. */
export function isZipFileName(name: string): boolean {
  return name.toLowerCase().endsWith(ZIP_EXTENSION);
}

/**
 * The path of an entry with forward slashes and no way out of the archive root: a drive prefix, leading slashes and
 * `.` or empty segments are dropped. Null for a path that is refused: a `..` segment, a NUL character, or no name.
 */
export function normalizeZipPath(raw: string): string | null {
  if (raw.includes(NUL_CHARACTER)) return null;
  const segments = raw
    .replace(BACKSLASH_PATTERN, PATH_SEPARATOR)
    .replace(DRIVE_PREFIX_PATTERN, '')
    .split(PATH_SEPARATOR)
    .filter((segment) => segment !== '' && segment !== CURRENT_SEGMENT);
  if (segments.length === 0 || segments.includes(PARENT_SEGMENT)) return null;
  return segments.join(PATH_SEPARATOR);
}

function baseNameOf(path: string): string {
  return path.slice(path.lastIndexOf(PATH_SEPARATOR) + 1);
}

function extensionOf(path: string): string {
  return EXTENSION_PATTERN.exec(baseNameOf(path))?.[0].toLowerCase() ?? '';
}

/** The group a file name belongs to, or null when it is not a level file. */
export function zipGroupOfName(name: string): ZipGroup | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(CC3D_XML_EXTENSION)) return 'cc3d';
  if (CC2_EXTENSIONS.some((ext) => lower.endsWith(ext))) return 'cc2';
  if (isDiggyFloorFileName(name)) return 'diggy';
  if (isDatCompanionFileName(name)) return 'companion';
  if (SINGLE_FORMAT_EXTENSIONS.some((ext) => lower.endsWith(ext))) return 'single';
  return null;
}

/** The group of level files an archive imports, or the reason it imports none. */
export function chooseZipGroup(counts: Readonly<Record<ZipLevelGroup, number>>): ZipLevelGroup | 'several_files' | 'mixed_formats' | 'no_levels' {
  if (counts.cc2 > 0) return 'cc2';
  if (counts.cc3d > 0) return 'cc3d';
  if (counts.diggy > 0 && counts.single === 0) return 'diggy';
  if (counts.single === 1 && counts.diggy === 0) return 'single';
  if (counts.diggy > 0) return 'mixed_formats';
  return counts.single > 0 ? 'several_files' : 'no_levels';
}

/** A file of the archive as the importers see it. */
function entryFile(path: string, bytes: Uint8Array): ImportFileLike {
  const hasFolder = path.includes(PATH_SEPARATOR);
  const copy = (): ArrayBuffer => bytes.slice().buffer;
  return {
    name: baseNameOf(path),
    size: bytes.length,
    ...(hasFolder ? { webkitRelativePath: path } : {}),
    arrayBuffer: () => Promise.resolve(copy()),
    text: () => Promise.resolve(new TextDecoder('utf-8').decode(bytes))
  };
}

function emptyCounts(): Record<ZipOutcome, number> {
  return { routed: 0, ignored: 0, junk: 0, refused: 0 };
}

interface Candidate {
  entry: ZipEntry;
  path: string;
  report: ZipReportEntry;
}

/**
 * Reads an archive and returns the files of the group it imports, with a report of every entry. Entries of other
 * groups, non-level files and junk are never inflated; the chosen entries are inflated one after the other under one
 * shared budget.
 */
export async function expandZipFile(
  file: ZipSource,
  limits: ZipImportLimits,
  createInflater: ZipInflaterFactory | undefined
): Promise<ZipExpansion> {
  if (!Number.isFinite(file.size) || file.size > limits.maxArchiveBytes) return { ok: false, error: 'archive_too_large' };
  if (!createInflater) return { ok: false, error: 'unsupported' };
  const bytes = new Uint8Array(await file.arrayBuffer());
  let directory: ZipEntry[];
  try {
    directory = readZipDirectory(bytes, limits.maxEntries);
  } catch (err) {
    if (err instanceof ZipFormatError) return { ok: false, error: err.code };
    throw err;
  }

  const entries: ZipReportEntry[] = [];
  const byGroup: Record<ZipGroup, Candidate[]> = { cc2: [], cc3d: [], diggy: [], single: [], companion: [] };
  const seen = new Set<string>();
  for (const entry of directory) {
    const path = normalizeZipPath(entry.path);
    if (path === null) {
      entries.push({ path: entry.path, outcome: 'refused', extension: extensionOf(entry.path), reason: 'path' });
      continue;
    }
    const report: ZipReportEntry = { path, outcome: 'ignored', extension: extensionOf(path) };
    entries.push(report);
    if (seen.has(path)) {
      report.outcome = 'refused';
      report.reason = 'duplicate';
      continue;
    }
    seen.add(path);
    if (isImportJunkPath(path)) {
      report.outcome = 'junk';
      continue;
    }
    const group = zipGroupOfName(baseNameOf(path));
    if (group !== null) byGroup[group].push({ entry, path, report });
  }

  const counts = { cc2: byGroup.cc2.length, cc3d: byGroup.cc3d.length, diggy: byGroup.diggy.length, single: byGroup.single.length };
  const tally = (): ZipReport => {
    const outcomes = emptyCounts();
    for (const item of entries) outcomes[item.outcome]++;
    return { entries, counts: outcomes };
  };
  const budget = { used: 0, max: limits.maxTotalUncompressedBytes };
  const extractLimits: ExtractLimits = { maxEntryBytes: limits.maxFileBytes, maxCompressionRatio: limits.maxCompressionRatio, budget };
  const packName = packNameFromFile(file.name);

  // A group made only of .dat/.ccl files is a dat set: it may hold several packs, and its companions go with it.
  const isDatSet =
    counts.single > 0 && counts.cc2 === 0 && counts.cc3d === 0 && counts.diggy === 0 && byGroup.single.every((c) => isDatLevelFileName(baseNameOf(c.path)));
  if (isDatSet) {
    return expandDatSet({ bytes, byGroup, limits, extractLimits, createInflater, packName, tally });
  }

  const choice = chooseZipGroup(counts);
  if (choice === 'several_files' || choice === 'mixed_formats' || choice === 'no_levels') {
    return {
      ok: false,
      error: choice,
      count: counts.diggy + counts.single,
      ...(choice === 'no_levels' ? { noCandidate: true } : {}),
      report: tally()
    };
  }
  const files = (await inflateCandidates(byGroup[choice], bytes, extractLimits, createInflater)).map((inflated) => inflated.file);
  if (files.length === 0) return { ok: false, error: 'no_levels', report: tally() };
  return { ok: true, group: choice, files, packName, report: tally() };
}

/** Inflates the candidates one after the other under one shared budget; a refused entry is reported and left out. */
async function inflateCandidates(
  candidates: readonly Candidate[],
  bytes: Uint8Array,
  extractLimits: ExtractLimits,
  createInflater: ZipInflaterFactory
): Promise<Array<{ file: ImportFileLike; candidate: Candidate }>> {
  const files: Array<{ file: ImportFileLike; candidate: Candidate }> = [];
  for (const candidate of candidates) {
    const { entry, path, report } = candidate;
    try {
      const data = await extractZipEntry(bytes, entry, extractLimits, createInflater);
      files.push({ file: entryFile(path, data), candidate });
      report.outcome = 'routed';
    } catch (err) {
      if (!(err instanceof ZipEntryError)) throw err;
      report.outcome = 'refused';
      report.reason = err.code;
    }
  }
  return files;
}

interface DatSetExpansion {
  bytes: Uint8Array;
  byGroup: Record<ZipGroup, Candidate[]>;
  limits: ZipImportLimits;
  extractLimits: ExtractLimits;
  createInflater: ZipInflaterFactory;
  packName: string;
  tally: () => ZipReport;
}

const isDacCandidate = (candidate: Candidate): boolean => baseNameOf(candidate.path).toLowerCase().endsWith(DAC_EXTENSION);

/**
 * The expansion of an archive whose level files are .dat/.ccl: the companions are inflated (they are small, under the
 * same budget), the .dac files say which .dat each describes, and the level file imported is the only one, or the one the
 * player picks. The .dat files that are not imported are never inflated.
 */
async function expandDatSet(input: DatSetExpansion): Promise<ZipExpansion> {
  const { bytes, byGroup, limits, extractLimits, createInflater, packName, tally } = input;
  const levels = byGroup.single;
  const dacCandidates = byGroup.companion.filter(isDacCandidate);
  const ccxCandidates = byGroup.companion.filter((candidate) => baseNameOf(candidate.path).toLowerCase().endsWith(CCX_EXTENSION));
  const twsCandidates = byGroup.companion.filter((candidate) => !isDacCandidate(candidate) && !ccxCandidates.includes(candidate));
  const dacs = await inflateCandidates(dacCandidates, bytes, extractLimits, createInflater);
  const ccxs = await inflateCandidates(ccxCandidates, bytes, extractLimits, createInflater);
  const readDacs = await readDacFiles(
    dacs.map((inflated) => inflated.file),
    limits.datSet
  );
  const plan = planDatSet(
    levels.map((candidate) => baseNameOf(candidate.path)),
    readDacs
  );

  if (plan.choices.length > limits.datSet.choiceMax) {
    // Nothing is imported: the companions inflated for the plan go back to ignored.
    for (const { candidate } of [...dacs, ...ccxs]) candidate.report.outcome = 'ignored';
    return { ok: false, error: 'too_many_packs', count: plan.choices.length, report: tally() };
  }
  const entries = plan.choices.map((choice) => ({ candidate: levels[choice.levelIndex], choice }));
  const levelNames = new Set(levels.map((candidate) => baseNameOf(candidate.path).toLowerCase()));
  const pending: ZipChoicePending = {
    bytes,
    extractLimits,
    createInflater,
    packName,
    entries,
    dacs,
    readDacs,
    levelNames,
    ccxs,
    twss: twsCandidates,
    twsExtractLimits: { ...extractLimits, maxEntryBytes: Math.min(extractLimits.maxEntryBytes, limits.twsMaxFileBytes ?? extractLimits.maxEntryBytes) },
    tally,
    state: { used: false }
  };
  if (entries.length === 1) return finishDatSet(pending, 0, true);
  const labelCounts = new Map<string, number>();
  for (const { candidate } of entries) {
    const lower = baseNameOf(candidate.path).toLowerCase();
    labelCounts.set(lower, (labelCounts.get(lower) ?? 0) + 1);
  }
  const candidates = entries.map(({ candidate }) => {
    const name = baseNameOf(candidate.path);
    return { label: (labelCounts.get(name.toLowerCase()) ?? 0) > 1 ? candidate.path : name };
  });
  return { ok: false, error: 'needs_choice', candidates, pending, report: tally() };
}

/**
 * Inflates the .dat the player picked from a `needs_choice` expansion and returns it with its companions. The other .dat
 * files stay ignored and are never inflated.
 */
export async function extractChosenZipEntry(pending: ZipChoicePending, index: number): Promise<ZipExpansion> {
  if (pending.state.used || !Number.isInteger(index) || index < 0 || index >= pending.entries.length) {
    return { ok: false, error: 'no_levels', report: pending.tally() };
  }
  return finishDatSet(pending, index, false);
}

async function finishDatSet(pending: ZipChoicePending, index: number, keepAllDacs: boolean): Promise<ZipExpansion> {
  pending.state.used = true;
  const { candidate, choice } = pending.entries[index];
  const levelFiles = await inflateCandidates([candidate], pending.bytes, pending.extractLimits, pending.createInflater);
  if (levelFiles.length === 0) return { ok: false, error: 'no_levels', report: pending.tally() };
  // A .dac that names another pack of the archive says nothing about this one: leave it out (and report it ignored).
  // One that is unreadable, or names a .dat the archive does not hold, stays so the report can say so.
  const kept: ImportFileLike[] = [];
  pending.dacs.forEach(({ file, candidate: dacCandidate }, position) => {
    const read = pending.readDacs[position];
    const namesAbsent = read.result.ok && !pending.levelNames.has(read.result.config.file.toLowerCase());
    if (keepAllDacs || !read.result.ok || choice.dac === read || namesAbsent) kept.push(file);
    else dacCandidate.report.outcome = 'ignored';
  });
  // After a choice only the .ccx of the chosen pack goes on: a .ccx of another pack must not be taken for its own.
  const chosenStem = stemOf(levelFiles[0].file.name);
  const keptCcxs: ImportFileLike[] = [];
  for (const { file, candidate: ccxCandidate } of pending.ccxs) {
    if (keepAllDacs || stemOf(file.name) === chosenStem) keptCcxs.push(file);
    else ccxCandidate.report.outcome = 'ignored';
  }
  // Only the solutions that may go with this pack are inflated, by the rule the import applies to the files it receives.
  const twsFiles = await inflateCandidates(
    pickTwsFiles(levelFiles[0].file.name, pending.twss.map((twsCandidate) => ({ name: baseNameOf(twsCandidate.path), twsCandidate })), pending.entries.length === 1).map(
      ({ twsCandidate }) => twsCandidate
    ),
    pending.bytes,
    pending.twsExtractLimits,
    pending.createInflater
  );
  return {
    ok: true,
    group: 'single',
    files: [...levelFiles.map((inflated) => inflated.file), ...kept, ...keptCcxs, ...twsFiles.map((inflated) => inflated.file)],
    packName: pending.packName,
    report: pending.tally()
  };
}

/** The message that tells why an archive was not imported. */
export function zipExpandErrorMessage(
  result: ZipFailure,
  limits: Pick<ZipImportLimits, 'maxArchiveBytes' | 'maxEntries' | 'datSet'>
): string {
  const max =
    result.error === 'too_many_entries'
      ? limits.maxEntries
      : result.error === 'too_many_packs'
        ? limits.datSet.choiceMax
        : formatMegabytes(limits.maxArchiveBytes);
  const message = t(ERROR_KEYS[result.error], {
    max,
    count: result.count ?? 0
  });
  if (!result.noCandidate || !result.report) return message;
  const accepted = t('app.packs.zip.error.accepted.label', { formats: t('app.packs.import_formats.label') });
  return [message, ...heldContentLines(result.report), accepted].join(ZIP_MESSAGE_LINE_BREAK);
}

/** The first `max` items in one line; the rest is counted by the message of `moreKey`. */
function cappedList(items: readonly string[], max: number, moreKey: string): string {
  const list = items.slice(0, max).join(REPORT_LIST_SEPARATOR);
  return items.length > max ? t(moreKey, { list, count: items.length - max }) : list;
}

/** What an archive with no level file held: its files by type, and the archives inside it, which are not opened. */
function heldContentLines(report: ZipReport): string[] {
  const isNested = (item: ZipReportEntry): boolean => item.outcome === 'ignored' && item.extension === ZIP_EXTENSION;
  const nested = report.entries.filter(isNested).map((item) => cappedTitle(baseNameOf(item.path)));
  const types = ignoredByExtension({ ...report, entries: report.entries.filter((item) => !isNested(item)) }).map(
    ([label, count]) => `${label}${REPORT_COUNT_SEPARATOR}${count}`
  );
  const lines: string[] = [];
  if (types.length > 0) {
    lines.push(t('app.packs.zip.error.held.label', { list: cappedList(types, ZIP_CONTENT_TYPES_LISTED_MAX, 'app.packs.zip.error.held_more.label') }));
  }
  if (nested.length > 0) {
    const list = cappedList(nested, ZIP_NESTED_LISTED_MAX, 'app.packs.zip.error.nested_more.label');
    lines.push(t('app.packs.zip.error.nested.label', { count: nested.length, list }));
  }
  return lines;
}

/** The ignored entries counted by extension, most frequent first. */
function ignoredByExtension(report: ZipReport): Array<[string, number]> {
  const tallies = new Map<string, number>();
  for (const item of report.entries) {
    if (item.outcome !== 'ignored') continue;
    // What follows the last dot of a name can be a whole sentence.
    const label = item.extension === '' ? t('app.packs.zip.report.no_extension.label') : cappedTitle(item.extension);
    tallies.set(label, (tallies.get(label) ?? 0) + 1);
  }
  return [...tallies.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

/** The lines of the report dialog: counts by outcome, ignored files by extension, refused entries with their reason. */
export function zipReportLines(report: ZipReport): string[] {
  const lines = [t('app.packs.zip.report.summary.label', { ...report.counts })];
  const ignored = ignoredByExtension(report);
  if (ignored.length > 0) {
    const list = ignored.map(([label, count]) => `${label}${REPORT_COUNT_SEPARATOR}${count}`).join(REPORT_LIST_SEPARATOR);
    lines.push(t('app.packs.zip.report.ignored_list.label', { list }));
  }
  return [...lines, ...zipRefusedLines(report)];
}

/** One line per refused entry with its reason, the ones past the limit counted. */
export function zipRefusedLines(report: ZipReport): string[] {
  const lines: string[] = [];
  const refused = report.entries.filter((item) => item.outcome === 'refused');
  for (const item of refused.slice(0, ZIP_REPORT_REFUSED_LISTED_MAX)) {
    lines.push(t('app.packs.zip.report.refused_item.label', { path: item.path, reason: t(REASON_KEYS[item.reason ?? 'corrupt']) }));
  }
  if (refused.length > ZIP_REPORT_REFUSED_LISTED_MAX) {
    lines.push(t('app.packs.zip.report.refused_more.label', { count: refused.length - ZIP_REPORT_REFUSED_LISTED_MAX }));
  }
  return lines;
}

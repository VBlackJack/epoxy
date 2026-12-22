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

import { CC3D_XML_EXTENSION, Cc3dImportError, decodeCc3dFiles } from '../formats/Cc3dXmlCodec';
import { decodeDiggyFiles, isDiggyFloorFileName } from '../formats/DiggyCodec';
import { LevelValidator } from '../core/LevelValidator';
import type { CompiledLevel } from '../core/types';
import { t } from '../i18n/I18nManager';
import { convertOrKeepCc3dLevel, rememberCc3dFidelity } from '../packs/cc3dMigration';
import { isCc2FileName } from './cc2Import';
import { isDatCompanionFileName, isDatLevelFileName, isDatSetFileName } from './datSetFileNames';
import { DAC_EXTENSION } from '../formats/DacConfig';
import { formatMegabytes, isImportSizeAllowed } from './importLimits';

/** i18n key of the message for a file over the size limit. */
const TOO_LARGE_KEY = 'app.packs.import_too_large.label';
const FILE_EXTENSION_PATTERN = /\.[^.]+$/;
/** At most this many level numbers are named in one line of the import report; the rest is counted. */
const REPORT_LEVELS_LISTED_MAX = 12;
/** Separator of the levels named in a report line; a title may hold a comma, so it is not the separator. */
const REPORT_LEVEL_SEPARATOR = '; ';
/** A level title longer than this is cut in the report, and the ellipsis below is appended. */
const REPORT_TITLE_MAX_CHARS = 40;
const REPORT_TITLE_ELLIPSIS = '...';

/** What the import needs of a browser File; a plain object serves in tests. */
export interface ImportableFile {
  readonly name: string;
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** What every importer needs of a file: a browser File satisfies it, and so does an entry read out of a zip archive. */
export interface ImportFileLike extends ImportableFile {
  /** Path from the picked folder or archive root; absent for a file at the top level. */
  readonly webkitRelativePath?: string;
  text(): Promise<string>;
}

/** How a selection of files is to be imported. */
export type ImportSelectionKind = 'cc3d' | 'cc2' | 'diggy' | 'datSet' | 'single' | 'several' | 'mixed';

/** True for a level file of the cc3d ruleset. */
export function isCc3dFileName(name: string): boolean {
  return name.toLowerCase().endsWith(CC3D_XML_EXTENSION);
}

/**
 * XML files import together as one pack, so do CC2 level and script files (.c2m, .c2g), and multiple Diggy floor JSON files
 * (`floors_*.json` / `*.diggy.json`) import together as one pack. A selection made only of .dat/.ccl/.dac/.ccx/.tws
 * files (at least one level file or .dac) is a dat set, which imports one pack with its companions; so does a lone
 * .dac, .ccx or .tws (or any number of them with no level file), which gets its own message. Any other format imports one file at a time, so several of them or a
 * mixed selection are refused (nothing is imported).
 */
export function classifyImportSelection(names: readonly string[]): ImportSelectionKind {
  const xmlCount = names.filter(isCc3dFileName).length;
  if (xmlCount > 0) return xmlCount === names.length ? 'cc3d' : 'mixed';
  const cc2Count = names.filter(isCc2FileName).length;
  if (cc2Count > 0) return cc2Count === names.length ? 'cc2' : 'mixed';
  if (names.length > 0 && names.every(isDatCompanionFileName)) return 'datSet';
  if (names.length <= 1) return 'single';
  if (names.every(isDatSetFileName) && names.some((name) => isDatLevelFileName(name) || name.toLowerCase().endsWith(DAC_EXTENSION))) {
    return 'datSet';
  }
  const diggyCount = names.filter(isDiggyFloorFileName).length;
  if (diggyCount === names.length) return 'diggy';
  return diggyCount > 0 ? 'mixed' : 'several';
}

/** How the report names one level: its 1-based position in the pack and, when the file gives one, its title. */
export interface Cc3dLevelLabel {
  readonly number: number;
  readonly title?: string;
}

/** What the import made of the levels of a CC3D selection, by level label (the map id of the file, else the level number). Nothing is dropped without being named here. */
export interface Cc3dImportSummary {
  /** Levels imported: converted to Epoxy levels, or kept on the CC3D engine. */
  readonly imported: number;
  readonly exact: number;
  readonly approx: number;
  /** Imported levels the converter marks lost: they hold mechanics Epoxy cannot play and stay on the CC3D engine. */
  readonly lostLevels: readonly string[];
  /** Converted levels whose Epoxy form holds a validator error. */
  readonly invalidLevels: readonly string[];
  /** Imported levels whose conversion threw: they stay on the CC3D engine. */
  readonly failedLevels: readonly string[];
  /** Number and title of each level named above, keyed by its entry in those lists; an entry without one is written as it is. */
  readonly levelLabels?: ReadonlyMap<string, Cc3dLevelLabel>;
}

export interface Cc3dSelectionResult {
  readonly levels: CompiledLevel[];
  readonly summary: Cc3dImportSummary;
  /** Number of files that did not import (unreadable or over the size limit). */
  readonly skipped: number;
  /** Why the first of them failed; null when all imported. */
  readonly firstError: Cc3dImportError | null;
}

export interface DiggySelectionResult {
  readonly levels: CompiledLevel[];
  /** Number of files or floors that did not import (unreadable, oversized, or unsolvable). */
  readonly skipped: number;
  /** Formatted max megabytes when a file exceeded the size limit, else null. */
  readonly tooLargeMaxMb: string | null;
}

/**
 * Reads and decodes a selection of level files. Files over the size limit and
 * files that fail to decode are skipped and counted; the rest import.
 */
export async function importCc3dSelection(
  files: readonly ImportableFile[],
  maxBytes: number,
  packName: string
): Promise<Cc3dSelectionResult> {
  const readable: Array<{ name: string; bytes: ArrayBuffer }> = [];
  let firstError: Cc3dImportError | null = null;
  let skipped = 0;
  for (const file of files) {
    if (!isImportSizeAllowed(file.size, maxBytes)) {
      skipped++;
      firstError ??= new Cc3dImportError(TOO_LARGE_KEY, { max: formatMegabytes(maxBytes) });
      continue;
    }
    readable.push({ name: file.name, bytes: await file.arrayBuffer() });
  }
  const decoded = decodeCc3dFiles(readable, packName);
  skipped += decoded.failures.length;
  firstError ??= decoded.failures[0]?.error ?? null;
  const converted = convertImportedLevels(decoded.levels);
  return { levels: converted.levels, summary: converted.summary, skipped, firstError };
}

/**
 * Turns the decoded CC3D levels into native Epoxy levels, which the Epoxy engine plays with all its aids. The converted
 * level keeps the CC3D level it came from in `cc3dSource`, so it can be converted again when the converter improves.
 * A level whose conversion throws, or which the converter marks lost, stays as decoded on the CC3D engine (the decision
 * of `convertOrKeepCc3dLevel`, shared with the load-time migration) and is named in the summary; the others go on.
 */
export function convertImportedLevels(decoded: readonly CompiledLevel[]): { levels: CompiledLevel[]; summary: Cc3dImportSummary } {
  const levels: CompiledLevel[] = [];
  const lostLevels: string[] = [];
  const invalidLevels: string[] = [];
  const failedLevels: string[] = [];
  const levelLabels = new Map<string, Cc3dLevelLabel>();
  let exact = 0;
  let approx = 0;
  for (const source of decoded) {
    const cc3d = source.cc3d;
    if (!cc3d) continue;
    const label = cc3d.mapId ?? String(source.number);
    if (!levelLabels.has(label)) {
      levelLabels.set(label, { number: source.number, ...(source.customTitle ? { title: source.customTitle } : {}) });
    }
    const outcome = convertOrKeepCc3dLevel(source);
    if (outcome.kind === 'kept') {
      levels.push(source);
      (outcome.reason === 'lost' ? lostLevels : failedLevels).push(label);
      continue;
    }
    const { level, report } = outcome.result;
    levels.push({ ...level, cc3dSource: cc3d });
    if (report.approx.length > 0) approx++;
    else exact++;
    rememberCc3dFidelity(cc3d, report.approx.length > 0 ? 'approx' : 'exact');
    if (LevelValidator.validate(level).issues.some((issue) => issue.severity === 'error')) invalidLevels.push(label);
  }
  return { levels, summary: { imported: levels.length, exact, approx, lostLevels, invalidLevels, failedLevels, levelLabels } };
}

/** A title or a name cut to the report limit, with an ellipsis when it was cut. */
export function cappedTitle(title: string): string {
  const codePoints = Array.from(title);
  return codePoints.length > REPORT_TITLE_MAX_CHARS ? `${codePoints.slice(0, REPORT_TITLE_MAX_CHARS).join('').trimEnd()}${REPORT_TITLE_ELLIPSIS}` : title;
}

/** One level as the report names it: "number. title", the number alone without a title, the stored entry without a label. */
function levelEntryText(entry: string, labels: ReadonlyMap<string, Cc3dLevelLabel> | undefined): string {
  const label = labels?.get(entry);
  if (label === undefined) return entry;
  const title = label.title?.trim() ?? '';
  return title === '' ? String(label.number) : t('cc3d.import.report.level.label', { number: label.number, title: cappedTitle(title) });
}

function levelNumbersText(numbers: readonly string[], labels?: ReadonlyMap<string, Cc3dLevelLabel>): string {
  const listed = numbers
    .slice(0, REPORT_LEVELS_LISTED_MAX)
    .map((entry) => levelEntryText(entry, labels))
    .join(REPORT_LEVEL_SEPARATOR);
  const more = numbers.length - REPORT_LEVELS_LISTED_MAX;
  return more > 0 ? t('cc3d.import.report.more.label', { levels: listed, count: more }) : listed;
}

/** The lines of the import report: the counts first, then one line per kind of level that needs a word. */
export function cc3dImportReportLines(summary: Cc3dImportSummary): string[] {
  const lines = [
    t('cc3d.import.report.summary.label', {
      count: summary.imported,
      exact: summary.exact,
      approx: summary.approx,
      lost: summary.lostLevels.length + summary.failedLevels.length
    })
  ];
  if (summary.lostLevels.length > 0) lines.push(t('cc3d.import.report.lost.label', { levels: levelNumbersText(summary.lostLevels, summary.levelLabels) }));
  if (summary.invalidLevels.length > 0) lines.push(t('cc3d.import.report.invalid.label', { levels: levelNumbersText(summary.invalidLevels, summary.levelLabels) }));
  if (summary.failedLevels.length > 0) lines.push(t('cc3d.import.report.failed.label', { levels: levelNumbersText(summary.failedLevels, summary.levelLabels) }));
  return lines;
}

/**
 * Reads and decodes a selection of Diggy floor JSON files into one pack.
 */
export async function importDiggySelection(
  files: readonly ImportableFile[],
  maxBytes: number,
  packName: string
): Promise<DiggySelectionResult> {
  const readable: Array<{ name: string; text: string }> = [];
  let tooLargeMaxMb: string | null = null;
  let skipped = 0;
  const decoder = new TextDecoder('utf-8');
  for (const file of files) {
    if (!isImportSizeAllowed(file.size, maxBytes)) {
      skipped++;
      tooLargeMaxMb ??= formatMegabytes(maxBytes);
      continue;
    }
    readable.push({ name: file.name, text: decoder.decode(await file.arrayBuffer()) });
  }
  const decoded = decodeDiggyFiles(readable, packName);
  skipped += decoded.skipped.length;
  return { levels: decoded.levels, skipped, tooLargeMaxMb };
}

/** Name of a pack made from one file: the file name without its extension. */
export function packNameFromFile(fileName: string): string {
  return fileName.replace(FILE_EXTENSION_PATTERN, '');
}

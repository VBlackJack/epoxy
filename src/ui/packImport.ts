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

import { t } from '../i18n/I18nManager';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { ImportLimitError, InvalidLevelError, isRecord } from '../config/ConfigValidation';
import { readImportedDat, type DatReadWarning } from '../packs/datProfiles';
import { DatHeaderError } from '../formats/DatCodec';
import type { PackMetadata } from '../packs/packMetadata';
import { normalizePackName } from '../packs/userPacks';
import { decodeXsbCollection, XSB_EXTENSIONS } from '../formats/XsbCodec';
import { decodeDiggyJson, isDiggyJson } from '../formats/DiggyCodec';
import {
  cc3dImportReportLines,
  classifyImportSelection,
  importCc3dSelection,
  importDiggySelection,
  packNameFromFile,
  type ImportFileLike
} from './cc3dImport';
import { formatMegabytes, isImportSizeAllowed } from './importLimits';
import { invalidLevelMessage } from './invalidLevelMessage';
import { isRecognizedImportName, keepFolderFiles, keepLevelFiles } from './importSelection';
import { cc2PackNameFromFile, dropImportJunk, folderNameOf, importCc2Selection, CC2_ERROR_NO_LEVELS_KEY } from './cc2Import';
import { cc2ImportNoticeLines } from './cc2Display';
import { Cc2SourceStorage } from '../storage/Cc2SourceStorage';
import { choiceDialog } from './choiceDialog';
import { combineStatusMessages } from './levelFeedback';
import { browserStreams } from '../packs/shareLink';
import {
  expandZipFile,
  extractChosenZipEntry,
  isZipFileName,
  zipExpandErrorMessage,
  zipRefusedLines,
  zipReportLines,
  ZIP_MESSAGE_LINE_BREAK,
  type ZipExpansion,
  type ZipReport
} from './zipImport';
import {
  DAT_SET_KEYS,
  datSetChoiceLabels,
  datSetLimitsFrom,
  importDatSetChoice,
  prepareDatSet,
  type DatSetNote
} from './datSetImport';
import { parseTwsIndex } from '../formats/TwsCodec';
import { loadTwsFileForPack, TWS_NOT_STORED_KEY } from './twsLoadFlow';
import type { CompiledLevel, LevelBlueprint, LevelPack } from '../core/types';

const TWS_LYNX_RULESET = 'lynx';

/** Pack import from files: picks the importer for the selection, compiles the levels and hands the pack to the shell. */

/** What the import flow asks of the shell; every member is read when the flow acts. */
export interface PackImportHost {
  /** Tells the player an import failed; the shell may answer with a dialog, so every call is awaited. */
  showStatus(message: string): void | Promise<void>;
  /** Registers an imported pack, opens its first level and announces the result. */
  finishPackImport(
    packName: string,
    levels: CompiledLevel[],
    skippedCount: number,
    skippedKey: string,
    metadata?: PackMetadata,
    /** Files of the selection left out because they are not level files (a readme, a screenshot). */
    ignoredFiles?: number
  ): Promise<LevelPack | void>;
  /** True when the JSON text was a pack file and has been imported as such. */
  tryImportPackFile(text: string, ignoredFiles?: number): Promise<boolean>;
}

/** How the selection came to be: a folder (picked or dropped) imports one group of its files, whatever else it holds. */
export interface ImportSelectionOptions {
  readonly folder?: boolean;
}

/** The name of an imported pack: trimmed and cut to the pack name limit, a translated one when nothing is left (a file named ".dat"). */
export function importedPackName(rawName: string): string {
  return normalizePackName(rawName) || t('app.packs.cc3d_default_name.label');
}

/** The host with every pack name it receives made fit to show and to build an id from. */
function withImportedNames(host: PackImportHost): PackImportHost {
  return {
    ...host,
    finishPackImport: (...args) => {
      const [packName, ...rest] = args;
      return host.finishPackImport(importedPackName(packName), ...rest);
    }
  };
}

/**
 * Entry point of every import: files of the cc3d format import together as
 * one pack, any other format imports its first file, a mix is refused. Files that
 * are not level files are left out and counted; a selection with none refuses.
 */
export async function handleImportedFiles(
  shell: PackImportHost,
  files: readonly ImportFileLike[],
  options: ImportSelectionOptions = {}
): Promise<void> {
  const host = withImportedNames(shell);
  // The companion files a zip made on macOS leaves behind are never part of a selection.
  const selected = dropImportJunk(files);
  if (selected.length === 0) {
    // A pick of nothing but those files is answered too: the player chose something and would otherwise see nothing.
    if (files.length > 0) await host.showStatus(noRecognizedFilesMessage());
    return;
  }
  // An archive is expanded before anything else is looked at: it imports on its own or not at all. A folder never holds one.
  // Files that are not level files (a readme) do not count against it.
  const zipSide = options.folder ? [] : selected.filter((f) => isZipFileName(f.name) || isRecognizedImportName(f.name));
  if (zipSide.some((f) => isZipFileName(f.name))) {
    if (zipSide.length > 1) await host.showStatus(t('app.packs.zip.error.with_other_files.label'));
    else await handleZipFile(host, zipSide[0]);
    return;
  }
  const { files: kept, ignored } = options.folder ? keepFolderFiles(selected) : keepLevelFiles(selected);
  if (kept.length === 0) {
    await host.showStatus(noRecognizedFilesMessage());
    return;
  }
  const flowHost: PackImportHost =
    ignored > 0
      ? {
          ...host,
          finishPackImport: (packName, levels, skippedCount, skippedKey, metadata) =>
            host.finishPackImport(packName, levels, skippedCount, skippedKey, metadata, ignored),
          tryImportPackFile: (text) => host.tryImportPackFile(text, ignored)
        }
      : host;
  await importKeptFiles(flowHost, kept);
}

async function importKeptFiles(host: PackImportHost, files: readonly ImportFileLike[]): Promise<void> {
  switch (classifyImportSelection(files.map((f) => f.name))) {
    case 'cc3d':
      await handleCc3dFiles(host, files);
      return;
    case 'cc2':
      await handleCc2Files(host, files);
      return;
    case 'diggy':
      await handleDiggyFiles(host, files);
      return;
    case 'datSet':
      await handleDatSetFiles(host, files);
      return;
    case 'single':
      await handleImportedFile(host, files[0]);
      return;
    case 'several':
      await host.showStatus(t('app.packs.import_one_file_only.label'));
      return;
    case 'mixed':
      await host.showStatus(t('app.packs.import_mixed_formats.label'));
      return;
  }
}

/** `packNameOverride` replaces the pack name for CC3D, Diggy and single files; for CC2 it is the fallback after the script title. Each handler returns true when a pack was imported. */
async function handleCc3dFiles(host: PackImportHost, files: readonly ImportFileLike[], packNameOverride?: string): Promise<boolean> {
  const packName = packNameOverride ?? (files.length === 1 ? packNameFromFile(files[0].name) : (folderNameOf(files) ?? t('app.packs.cc3d_default_name.label')));
  try {
    const { levels, summary, skipped, firstError } = await importCc3dSelection(
      files,
      ConfigRegistry.getGame().import.maxFileBytes,
      packName
    );
    const showReport = (): Promise<unknown> =>
      choiceDialog({
        title: t('cc3d.import.report.title.label'),
        message: cc3dImportReportLines(summary).join(' '),
        cancelLabel: t('cc3d.import.report.close.label'),
        options: []
      });
    if (levels.length === 0) {
      await host.showStatus(firstError ? t(firstError.key, { ...firstError.params }) : importErrorMessage());
      return false;
    }
    // A level whose conversion threw stays in the pack on the CC3D engine, so only unreadable files are counted as skipped.
    await host.finishPackImport(packName, levels, skipped, 'app.packs.imported_files_skipped_toast.label');
    await showReport();
    return true;
  } catch (err) {
    console.error('CC3D import failed:', err);
    await host.showStatus(importErrorMessage());
    return false;
  }
}

/** CC2 levels and their game script import together as one pack, in the order of the script. */
async function handleCc2Files(host: PackImportHost, files: readonly ImportFileLike[], packNameOverride?: string): Promise<boolean> {
  try {
    const maxBytes = ConfigRegistry.getGame().import.maxFileBytes;
    const result = await importCc2Selection(files, maxBytes, formatMegabytes, ConfigRegistry.getLevelSizeBounds());
    if (result.levels.length === 0) {
      await host.showStatus(
        result.firstError ? t(result.firstError.key, result.firstError.params) : t(CC2_ERROR_NO_LEVELS_KEY)
      );
      return false;
    }
    // An empty script title or archive name is no name: the next one is tried.
    const packName =
      normalizePackName(result.packName ?? '') ||
      normalizePackName(packNameOverride ?? '') ||
      normalizePackName((files.length === 1 ? cc2PackNameFromFile(files[0].name) : folderNameOf(files)) ?? '') ||
      t('app.packs.cc2_default_name.label');
    // The raw files go to the local sidecar first, so a level never points at a source that was not kept.
    const sourcesKept = await Cc2SourceStorage.putAll(result.sources);
    const skipped = result.summary.skipped + result.summary.tooLarge;
    await host.finishPackImport(packName, result.levels, skipped, 'app.packs.imported_files_skipped_toast.label');
    const lines = cc2ImportNoticeLines(result.summary, sourcesKept);
    await choiceDialog({
      title: t('cc2.import.report.title.label'),
      message: lines.join(' '),
      cancelLabel: t('app.packs.manager.convert.saved.close.action'),
      options: []
    });
    return true;
  } catch (err) {
    console.error('CC2 import failed:', err);
    await host.showStatus(importErrorMessage());
    return false;
  }
}

async function handleDiggyFiles(host: PackImportHost, files: readonly ImportFileLike[], packNameOverride?: string): Promise<boolean> {
  const packName = packNameOverride ?? (files.length === 1 ? packNameFromFile(files[0].name) : (folderNameOf(files) ?? t('app.packs.cc3d_default_name.label')));
  try {
    const { levels, skipped, tooLargeMaxMb } = await importDiggySelection(
      files,
      ConfigRegistry.getGame().import.maxFileBytes,
      packName
    );
    if (levels.length === 0) {
      await host.showStatus(
        tooLargeMaxMb ? t('app.packs.import_too_large.label', { max: tooLargeMaxMb }) : importErrorMessage()
      );
      return false;
    }
    await host.finishPackImport(packName, levels, skipped, 'app.packs.imported_skipped_toast.label');
    return true;
  } catch (err) {
    console.error('Diggy import failed:', err);
    await host.showStatus(importErrorMessage());
    return false;
  }
}

async function handleImportedFile(host: PackImportHost, file: ImportFileLike, packNameOverride?: string): Promise<boolean> {
  const lower = file.name.toLowerCase();
  const packName = packNameOverride ?? packNameFromFile(file.name);

  const maxBytes = ConfigRegistry.getGame().import.maxFileBytes;
  if (!isImportSizeAllowed(file.size, maxBytes)) {
    await host.showStatus(t('app.packs.import_too_large.label', { max: formatMegabytes(maxBytes) }));
    return false;
  }

  try {
    let levels: CompiledLevel[];
    let skippedCount = 0;
    let datWarning: DatReadWarning | null = null;
    if (lower.endsWith('.dat') || lower.endsWith('.ccl')) {
      ({ levels, warning: datWarning } = await readImportedDat(await file.arrayBuffer(), packName));
      if (levels.length === 0) {
        throw new Error('Empty pack');
      }
    } else if (lower.endsWith('.json') || lower.endsWith('.har')) {
      const text = await file.text();
      if (await host.tryImportPackFile(text)) return true;
      const parsed = JSON.parse(text) as unknown;
      if (isDiggyJson(parsed)) {
        const decoded = decodeDiggyJson(parsed, packName);
        levels = decoded.levels;
        skippedCount = decoded.skipped.length;
        if (levels.length === 0) {
          throw new Error('Empty pack');
        }
      } else {
        levels = compileJsonLevels(parsed);
      }
    } else if (XSB_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      const decoded = decodeXsbCollection(await file.text(), packName);
      levels = decoded.levels;
      skippedCount = decoded.skipped.length;
      if (levels.length === 0) {
        throw new Error('Empty pack');
      }
    } else {
      await host.showStatus(importErrorMessage());
      return false;
    }
    await host.finishPackImport(packName, levels, skippedCount, 'app.packs.imported_skipped_toast.label');
    // A dialog, not the toast: the toast of a pack that could not be saved carries no detail.
    if (datWarning) await showDatSetReport([datWarning]);
    return true;
  } catch (err) {
    await host.showStatus(importFailureMessage(err));
    return false;
  }
}

/** The message for an import that threw: the header of a pack, a level, or a limit, else the generic one. */
function importFailureMessage(err: unknown): string {
  if (err instanceof DatHeaderError) {
    return err.code === 'pgchip'
      ? t('app.packs.dat_header.pgchip.label', { magic: err.magicText })
      : t('app.packs.dat_header.unknown.label', { magic: err.magicText });
  }
  if (err instanceof InvalidLevelError) return invalidLevelMessage(err, 'app.packs.invalid_level_error.label');
  if (err instanceof ImportLimitError) return t('app.packs.import_too_many_levels.label', { max: err.max });
  return importErrorMessage();
}

/** Files of a dat set (.dat/.ccl with their .dac, .ccx, .tws): imports one pack, asking which when several could be. `packNameOverride` is the archive name. */
async function handleDatSetFiles(host: PackImportHost, files: readonly ImportFileLike[], packNameOverride?: string): Promise<boolean> {
  const config = ConfigRegistry.getGame().import;
  const limits = datSetLimitsFrom(config);
  try {
    const prepared = await prepareDatSet(files, limits);
    if (!prepared.ok) {
      await host.showStatus(t(prepared.key, prepared.params));
      return false;
    }
    let position = 0;
    if (prepared.choices.length > 1) {
      const picked = await askWhichPack(datSetChoiceLabels(prepared.files.levels, prepared.choices));
      if (picked === null) return false;
      position = picked;
    }
    const choice = prepared.choices[position];
    const levelFile = prepared.files.levels[choice.levelIndex];
    if (!isImportSizeAllowed(levelFile.size, limits.maxFileBytes)) {
      await host.showStatus(t('app.packs.import_too_large.label', { max: formatMegabytes(limits.maxFileBytes) }));
      return false;
    }
    // A pack the player picked is named after its .dat; the only pack of an archive keeps the archive name.
    const packName = prepared.choices.length > 1 ? packNameFromFile(levelFile.name) : (packNameOverride ?? packNameFromFile(levelFile.name));
    const imported = await importDatSetChoice(prepared, choice, packName, limits);
    const pack = await host.finishPackImport(imported.packName, imported.levels, 0, 'app.packs.imported_skipped_toast.label', imported.metadata);
    const notes = [...imported.notes];
    if (pack && imported.twsCandidates.length > 0) notes.push(...(await loadPackSolutions(pack, imported.twsCandidates)));
    if (notes.length > 0) await showDatSetReport(notes);
    return true;
  } catch (err) {
    if (!(err instanceof DatHeaderError || err instanceof InvalidLevelError || err instanceof ImportLimitError)) {
      console.error('Dat set import failed:', err);
    }
    await host.showStatus(importFailureMessage(err));
    return false;
  }
}

/**
 * Loads the solutions that came with a pack, through the same flow as the "Load a file" button of the pack manager. The
 * pack stays imported whatever happens here: a file that is refused, unreadable or corrupt only leaves a line in the report.
 * With several candidate files the player picks one, or none.
 */
async function loadPackSolutions(pack: LevelPack, found: readonly ImportFileLike[]): Promise<DatSetNote[]> {
  const candidates = found.length > 1 ? await preferLynxFiles(found) : found;
  let file: ImportFileLike | undefined = candidates[0];
  if (candidates.length > 1) {
    const answer = await choiceDialog({
      title: t(DAT_SET_KEYS.chooseTwsTitle),
      message: t(DAT_SET_KEYS.chooseTwsMessage),
      cancelLabel: t(DAT_SET_KEYS.chooseTwsSkip),
      layout: 'grid',
      options: twsChoiceLabels(candidates).map((label, index) => ({ id: String(index), label }))
    });
    file = answer === null ? undefined : candidates[Number(answer)];
  }
  if (file === undefined) return [];
  try {
    const result = await loadTwsFileForPack(pack.id, pack.levels, file);
    if (!result.ok) {
      return [{ key: DAT_SET_KEYS.reportTwsRefused, params: { name: file.name, reason: t(result.errorKey, result.params) } }];
    }
    const notes: DatSetNote[] = [{ key: DAT_SET_KEYS.reportTwsLoaded, params: { name: file.name, matched: result.matched, total: result.total } }];
    if (!result.persisted) notes.push({ key: TWS_NOT_STORED_KEY });
    return notes;
  } catch (err) {
    console.error('Solutions load failed:', err);
    return [{ key: DAT_SET_KEYS.reportTwsRefused, params: { name: file.name, reason: t('app.errors.tws.unreadable.label') } }];
  }
}

/**
 * The Lynx files among several candidates, as the game plays the Lynx rules and refuses MS solutions (a set often comes
 * as `set.dac.tws` for MS and `set-lynx.dac.tws` for Lynx). All of them when none is Lynx or none can be read.
 */
async function preferLynxFiles(candidates: readonly ImportFileLike[]): Promise<readonly ImportFileLike[]> {
  const limits = ConfigRegistry.getGame().twsReplay;
  const lynx: ImportFileLike[] = [];
  for (const file of candidates) {
    if (file.size > limits.maxFileBytes) continue;
    try {
      if (parseTwsIndex(new Uint8Array(await file.arrayBuffer()), limits).ruleset === TWS_LYNX_RULESET) lynx.push(file);
    } catch {
      // A file that does not read is judged, and refused, when it is loaded.
    }
  }
  return lynx.length > 0 ? lynx : candidates;
}

/** The names the player picks a solution file from: the file name, with its folder when two files share a name. */
function twsChoiceLabels(files: readonly ImportFileLike[]): string[] {
  const counts = new Map<string, number>();
  for (const file of files) counts.set(file.name.toLowerCase(), (counts.get(file.name.toLowerCase()) ?? 0) + 1);
  return files.map((file) => ((counts.get(file.name.toLowerCase()) ?? 0) > 1 && file.webkitRelativePath ? file.webkitRelativePath : file.name));
}

/** Asks the player which of several packs to import; the position of the answer, or null when the player cancels. */
async function askWhichPack(labels: readonly string[]): Promise<number | null> {
  const answer = await choiceDialog({
    title: t('app.packs.dat_set.choice.title.label'),
    message: t('app.packs.dat_set.choice.message.label'),
    cancelLabel: t('app.packs.dat_set.choice.cancel.action'),
    layout: 'grid',
    options: labels.map((label, index) => ({ id: String(index), label }))
  });
  return answer === null ? null : Number(answer);
}

function showDatSetReport(notes: readonly DatSetNote[]): Promise<unknown> {
  return choiceDialog({
    title: t('app.packs.dat_set.report.title.label'),
    message: notes.map((note) => t(note.key, note.params)).join(' '),
    cancelLabel: t('app.packs.manager.convert.saved.close.action'),
    options: []
  });
}

/** One archive: expands it, imports the one group of level files it holds, then reports what became of every entry. */
async function handleZipFile(host: PackImportHost, file: ImportFileLike): Promise<void> {
  const config = ConfigRegistry.getGame().import;
  const limits = {
    ...config.zip,
    maxFileBytes: config.maxFileBytes,
    twsMaxFileBytes: ConfigRegistry.getGame().twsReplay.maxFileBytes,
    datSet: datSetLimitsFrom(config)
  };
  try {
    let chosenName: string | undefined;
    let result: ZipExpansion = await expandZipFile(file, limits, browserStreams().createDecompressor);
    if (!result.ok && result.error === 'needs_choice') {
      // Several packs in one archive: the player picks one, and only that one is inflated.
      const picked = await askWhichPack(result.candidates.map((candidate) => candidate.label));
      if (picked === null) return;
      chosenName = result.candidates[picked]?.label;
      result = await extractChosenZipEntry(result.pending, picked);
    }
    if (!result.ok) {
      if (result.error === 'needs_choice') return;
      // The error and the refused entries go in one dialog: a second one would replace the first.
      // An archive with no level already says what it held: only the refused entries are added to it.
      const { report, noCandidate } = result;
      const refusedLines = report && report.counts.refused > 0 ? (noCandidate ? zipRefusedLines(report) : zipReportLines(report)) : [];
      const message = zipExpandErrorMessage(result, limits);
      await host.showStatus(noCandidate ? [message, ...refusedLines].join(ZIP_MESSAGE_LINE_BREAK) : combineStatusMessages(message, ...refusedLines));
      return;
    }
    let imported: boolean;
    let singleName: string;
    switch (result.group) {
      case 'cc2':
        imported = await handleCc2Files(host, result.files, result.packName);
        break;
      case 'cc3d':
        imported = await handleCc3dFiles(host, result.files, result.packName);
        break;
      case 'diggy':
        imported = await handleDiggyFiles(host, result.files, result.packName);
        break;
      case 'single':
        // A level file with companions (.dac, .ccx, .tws) is a dat set; a lone file imports as itself.
        // A pack the player picked is named after its .dat, the only pack of an archive after the archive.
        singleName = chosenName === undefined ? result.packName : packNameFromFile(result.files[0].name);
        imported =
          result.files.length > 1
            ? await handleDatSetFiles(host, result.files, singleName)
            : await handleImportedFile(host, result.files[0], singleName);
        break;
    }
    // The report is told when it has something to say: an entry left out, set aside or refused. After a failed import only refused entries matter.
    const { ignored, junk, refused } = result.report.counts;
    if ((imported && ignored + junk + refused > 0) || refused > 0) await showZipReport(result.report);
  } catch (err) {
    console.error('Zip import failed:', err);
    await host.showStatus(importErrorMessage());
  }
}

function showZipReport(report: ZipReport): Promise<unknown> {
  return choiceDialog({
    title: t('app.packs.zip.report.title.label'),
    message: zipReportLines(report).join(' '),
    cancelLabel: t('app.packs.manager.convert.saved.close.action'),
    options: []
  });
}

/** A selection with no level file in it, followed by the accepted file types. */
export function noRecognizedFilesMessage(): string {
  return combineStatusMessages(t('app.packs.import_no_recognized_files.label'), t('app.packs.import_formats.label'));
}

/** Import failure in player terms, followed by the accepted file types. */
export function importErrorMessage(): string {
  return combineStatusMessages(t('app.packs.import_error.label'), t('app.packs.import_formats.label'));
}

/** The fields of which a level written alone holds at least one. */
const LEVEL_DOCUMENT_FIELDS = ['id', 'number', 'playerStart', 'rows', 'terrain'] as const;

function isLevelDocument(value: unknown): boolean {
  return isRecord(value) && LEVEL_DOCUMENT_FIELDS.some((field) => field in value);
}

/** Compiles every level of a JSON import; throws before anything is registered. */
function compileJsonLevels(parsed: unknown): CompiledLevel[] {
  const container = parsed as { levels?: unknown };
  const list = Array.isArray(parsed) ? parsed : Array.isArray(container?.levels) ? container.levels : null;
  // A lone document is a level only when it has something of one; an empty pack is never registered.
  if (list === null ? !isLevelDocument(parsed) : list.length === 0) throw new Error('Empty pack');
  const rawList = (list ?? [parsed]) as LevelBlueprint[];
  return ConfigRegistry.compileImportedBlueprints(rawList);
}

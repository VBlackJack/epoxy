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
 * Opening a level in the editor from outside it: a file the user picked (a single level, a pack, a cc3d .xml level, a
 * Lynx or Sokoban collection) and a procedurally generated level. Both end by putting the level in the editor as unsaved
 * work that belongs to no pack.
 */

import { CC2_LEVEL_EXTENSION } from '../config/constants';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { InvalidLevelError } from '../config/ConfigValidation';
import { ProceduralGenerationError, ProceduralGenerator } from '../core/ProceduralGenerator';
import type { CompiledLevel, LevelBlueprint } from '../core/types';
import { CC3D_XML_EXTENSION, decodeCc3dFiles } from '../formats/Cc3dXmlCodec';
import { decodeXsbCollection, XSB_EXTENSIONS } from '../formats/XsbCodec';
import { t } from '../i18n/I18nManager';
import { readImportedDat, type DatReadWarning } from '../packs/datProfiles';
import { parsePackJson } from '../packs/packJson';
import { Cc2SourceStorage } from '../storage/Cc2SourceStorage';
import { packNameFromFile } from '../ui/cc3dImport';
import { convertC2mBytes } from '../ui/cc2Import';
import { choiceDialog } from '../ui/choiceDialog';
import { formatMegabytes, isImportSizeAllowed } from '../ui/importLimits';
import { invalidLevelMessage } from '../ui/invalidLevelMessage';
import { EDITOR_GENERATOR_MAX_LEVEL, EDITOR_GENERATOR_MIN_LEVEL } from '../ui/uiConstants';
import { isEditableRuleset } from './metadataFields';
import type { LoadOptions } from './LevelEditor';
import { EXPORT_FALLBACK_FILE_NAME } from './editorLevelIo';
import { NO_SOURCE } from './saveTarget';

/** Answers of the multi-level-file question. */
const IMPORT_AS_PACK_CHOICE = 'pack';
const IMPORT_FIRST_CHOICE = 'first';

/** What the import and generation flows get from the editor. */
export interface EditorFileImportHost {
  /** Writes a line in the editor status bar. */
  setStatusText(text: string): void;
  /** Tells the application about a problem the status bar alone would not carry. */
  notify(message: string): void;
  /** Imports the levels of a file as a pack. */
  importAsPack(name: string, levels: CompiledLevel[], skipped: number): Promise<void>;
  /** Asks what to do with unsaved work; false when the user keeps it. */
  confirmDiscardIfDirty(): Promise<boolean>;
  /** Puts a level in the editor; false when the editor refused it. */
  loadCompiledLevel(level: CompiledLevel, options?: LoadOptions): boolean;
}

/** Opens files and generated levels in the editor. It keeps no state of its own. */
export class EditorFileImport {
  public constructor(private readonly host: EditorFileImportHost) {}

  /**
   * Opens a file in the editor. A file of several levels can be imported as a
   * pack instead; a cc3d .xml file holds one level and opens directly. The
   * level that opens is unsaved work and belongs to no pack.
   */
  public async importFile(file: File): Promise<void> {
    const maxBytes = ConfigRegistry.getGame().import.maxFileBytes;
    if (!isImportSizeAllowed(file.size, maxBytes)) {
      this.host.setStatusText(t('editor.palette.status.import_too_large.label', { max: formatMegabytes(maxBytes) }));
      return;
    }
    const lower = file.name.toLowerCase();
    if (lower.endsWith(CC3D_XML_EXTENSION)) {
      await this.importCc3dFile(file);
      return;
    }
    const baseName = file.name.replace(/\.[^.]+$/, '');
    let levels: CompiledLevel[];
    let packName = baseName;
    let skipped = 0;
    let datWarning: DatReadWarning | null = null;
    try {
      if (lower.endsWith('.dat') || lower.endsWith('.ccl')) {
        ({ levels, warning: datWarning } = await readImportedDat(await file.arrayBuffer(), baseName));
      } else if (lower.endsWith(CC2_LEVEL_EXTENSION)) {
        const converted = await convertC2mBytes(new Uint8Array(await file.arrayBuffer()), { file: file.name, order: 1, bounds: ConfigRegistry.getLevelSizeBounds() });
        if (!(await Cc2SourceStorage.putAll([converted.source]))) {
          const notKept = t('cc2.import.sources_not_kept.label');
          this.host.setStatusText(notKept);
          this.host.notify(notKept);
        }
        levels = [converted.level];
      } else if (XSB_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
        const decoded = decodeXsbCollection(await file.text(), baseName);
        levels = decoded.levels;
        skipped = decoded.skipped.length;
      } else {
        const text = await file.text();
        const pack = parsePackJson(
          text,
          ConfigRegistry.getLevelSizeBounds(),
          ConfigRegistry.getTakenLevelIds(),
          Date.now,
          ConfigRegistry.getPackMetadataLimits(),
          ConfigRegistry.getLevelTextLimits()
        );
        if (pack.ok) {
          levels = pack.levels;
          packName = pack.name;
          skipped = pack.dropped ?? 0;
        } else {
          levels = [ConfigRegistry.compileImportedBlueprint(JSON.parse(text) as LevelBlueprint)];
        }
      }
    } catch (err) {
      const message =
        err instanceof InvalidLevelError
          ? invalidLevelMessage(err, 'editor.palette.status.invalid_level.label')
          : t('editor.palette.status.import_error');
      this.host.setStatusText(message);
      if (err instanceof InvalidLevelError) this.host.notify(message);
      return;
    }
    if (levels.length === 0) {
      this.host.setStatusText(t('editor.palette.status.import_error'));
      return;
    }
    if (datWarning) {
      // Told before the player chooses what to open: the levels offered are not all the file announces.
      await choiceDialog({
        title: t('app.packs.dat_set.report.title.label'),
        message: t(datWarning.key, datWarning.params),
        cancelLabel: t('app.packs.manager.convert.saved.close.action'),
        options: []
      });
    }
    if (levels.length > 1) {
      const answer = await choiceDialog({
        title: t('app.confirm.title.label'),
        message: t('editor.pack.import_multi.message.label', { count: levels.length }),
        cancelLabel: t('app.confirm.cancel.action'),
        options: [
          { id: IMPORT_AS_PACK_CHOICE, label: t('editor.pack.import_multi.pack.action'), primary: true },
          { id: IMPORT_FIRST_CHOICE, label: t('editor.pack.import_multi.first.action') }
        ]
      });
      if (answer === null) return;
      if (answer === IMPORT_AS_PACK_CHOICE) {
        await this.host.importAsPack(packName, levels, skipped);
        return;
      }
    }
    if (!isEditableRuleset(levels[0].ruleset)) {
      this.host.setStatusText(t('editor.palette.status.not_editable.label'));
      return;
    }
    if (!(await this.host.confirmDiscardIfDirty())) return;
    this.host.loadCompiledLevel(levels[0], { source: NO_SOURCE, dirty: true });
    this.host.setStatusText(
      skipped > 0
        ? t('editor.palette.status.imported_skipped.label', { skipped })
        : t('editor.palette.status.imported')
    );
  }

  /** Opens one cc3d .xml level; a file that does not decode is reported and the document stays as it was. */
  private async importCc3dFile(file: File): Promise<void> {
    let bytes: ArrayBuffer;
    try {
      bytes = await file.arrayBuffer();
    } catch {
      this.host.setStatusText(t('editor.palette.status.import_error'));
      return;
    }
    // A file named only by its extension has no stem: the map id and the pack name fall back.
    const stem = packNameFromFile(file.name) || EXPORT_FALLBACK_FILE_NAME;
    const decoded = decodeCc3dFiles([{ name: `${stem}${CC3D_XML_EXTENSION}`, bytes }], stem);
    const failure = decoded.failures[0];
    if (failure) {
      this.host.setStatusText(t(failure.error.key, { ...failure.error.params }));
      return;
    }
    if (!(await this.host.confirmDiscardIfDirty())) return;
    if (!this.host.loadCompiledLevel(decoded.levels[0], { source: NO_SOURCE, dirty: true })) return;
    this.host.setStatusText(t('editor.palette.status.imported'));
  }

  /**
   * Fills the editor with a procedural level of the chosen difficulty. A blank
   * seed draws a fresh one, which is written back so the level can be found
   * again. The result is a starting point to retouch and save.
   */
  public async generate(): Promise<void> {
    if (!(await this.host.confirmDiscardIfDirty())) return;
    const levelInput = document.getElementById('editor-gen-level') as HTMLInputElement | null;
    const seedInput = document.getElementById('editor-gen-seed') as HTMLInputElement | null;
    const typedLevel = Number.parseInt(levelInput?.value ?? '', 10);
    const levelNumber = Math.min(
      EDITOR_GENERATOR_MAX_LEVEL,
      Math.max(EDITOR_GENERATOR_MIN_LEVEL, Number.isFinite(typedLevel) ? typedLevel : EDITOR_GENERATOR_MIN_LEVEL)
    );
    const typedSeed = Number.parseInt(seedInput?.value ?? '', 10);
    const seed = Number.isFinite(typedSeed) ? typedSeed >>> 0 : ProceduralGenerator.createSeed();
    if (levelInput) levelInput.value = String(levelNumber);
    if (seedInput) seedInput.value = String(seed);
    try {
      const generated = ProceduralGenerator.generateDetailed(levelNumber, seed);
      this.host.loadCompiledLevel(generated.level, { source: NO_SOURCE, dirty: true });
      this.host.setStatusText(
        t('editor.generator.status.generated.label', {
          number: levelNumber,
          seed,
          moves: generated.solution.length
        })
      );
    } catch (err) {
      if (!(err instanceof ProceduralGenerationError)) throw err;
      this.host.setStatusText(t('editor.generator.status.failed.label'));
    }
  }
}

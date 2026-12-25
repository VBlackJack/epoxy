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
 * Saving the level being edited: choosing the pack it goes to, asking before an imported pack is modified, storing
 * the level, and remembering the destination. What the editor must change once the level is stored stays with the
 * editor, behind the host.
 */

import { ConfigRegistry } from '../config/ConfigRegistry';
import type { CompiledLevel, LevelPack, ValidationIssue } from '../core/types';
import { LevelValidator } from '../core/LevelValidator';
import { storedSolutionWins } from '../generator/SolutionReplay';
import { t } from '../i18n/I18nManager';
import { choiceDialog } from '../ui/choiceDialog';
import { confirmDialog } from '../ui/confirmDialog';
import { askSaveInto } from '../ui/saveIntoDialog';
import type { SavedLevelInfo } from './LevelEditor';
import {
  decideSave,
  IMPORTED_MODIFY_CHOICE,
  keepsCc2Record,
  type LoadedTexts,
  mayRebindAfterSave,
  needsImportedConfirmation,
  pickSaveDestination,
  prepareLevelForSave,
  resolveSavedPassword,
  type SaveSource
} from './saveTarget';

/** Between two validator issues in a confirmation dialog: one line each. */
export const ISSUE_DIALOG_SEPARATOR = '\n';

/** Answer of the imported-pack question. */
const IMPORTED_COPY_CHOICE = 'copy';

/** Where a save puts the level: an existing pack or a pack to create, and whether it is stored as a new level. */
interface SaveDestination {
  packId: string | null;
  newPackName: string | null;
  asCopy: boolean;
}

/** What the save flow gets from the editor. Every member reads the editor's current state when called. */
export interface SaveFlowHost {
  /** True when the level being edited is a CC3D level. */
  isCc3d(): boolean;
  /** The level as the editor exports it. */
  exportCompiledLevel(): CompiledLevel;
  /** The text a list of validator issues is shown with. */
  formatIssues(issues: ValidationIssue[], separator?: string): string;
  /** Writes a line in the editor status bar. */
  setStatusText(text: string): void;
  /** Counts the levels the editor has loaded; a save compares it with its value when it started. */
  loadGeneration(): number;
  /** Where the level being edited is stored. */
  source(): SaveSource;
  /** The password typed in the metadata panel. */
  password(): string;
  /** The level as it was loaded or last saved; null when the content was never stored. */
  originalLevel(): CompiledLevel | null;
  /** The title and hint texts shown when the original level was loaded. */
  loadedTexts(): LoadedTexts | null;
  /** The name a pack is shown with. */
  packLabel(pack: LevelPack): string;
  /**
   * Binds the saved level to the editor: its source, id, original and texts, then the clean state unless an edit
   * was made since `revision`, then the draft. Called only when no other level was loaded meanwhile.
   */
  rebindAfterSave(packId: string, saved: CompiledLevel, persisted: boolean, revision: number): void;
  /** The revision of the edits, bumped by every edit and load. */
  editRevision(): number;
  /** Refreshes what the editor shows about the pack and level it holds. */
  refreshContext(): void;
  /** Tells the application a level was saved. */
  onLevelSaved(info: SavedLevelInfo): void;
}

/** Saves the level being edited. */
export class SaveFlow {
  private saving = false;
  /** Imported packs the player agreed to modify during this session. */
  private confirmedImportedPackIds = new Set<string>();

  public constructor(private readonly host: SaveFlowHost) {}

  /** Runs one save; a save asked for while another one is running is ignored. */
  public async run(forceCopy: boolean): Promise<void> {
    if (this.saving) return;
    this.saving = true;
    try {
      await this.performSave(forceCopy);
    } finally {
      this.saving = false;
    }
  }

  /**
   * A CC3D level with validator errors is saved only when the player confirms, as a level that
   * fails the check is tested: the errors are listed, and cancelling keeps the editor as it is.
   */
  private async confirmSaveDespiteErrors(): Promise<boolean> {
    if (!this.host.isCc3d()) return true;
    const report = LevelValidator.validate(this.host.exportCompiledLevel(), storedSolutionWins);
    if (report.valid) return true;
    const errors = report.issues.filter((issue) => issue.severity === 'error');
    this.host.setStatusText(this.host.formatIssues(errors));
    return confirmDialog({
      title: t('app.confirm.title.label'),
      message: t('editor.toolbar.confirm_save_invalid.label', { issues: this.host.formatIssues(errors, ISSUE_DIALOG_SEPARATOR) }),
      confirmLabel: t('editor.pack.save_anyway.action'),
      cancelLabel: t('app.confirm.cancel.action')
    });
  }

  /**
   * A level opened with a CC2 record loses it, and plays with CC1 rules, once its map changed: ask before saving
   * that. The player may still choose to modify the pack or to save a copy afterwards; cancelling stops the save.
   */
  private async confirmSaveDroppingCc2(): Promise<boolean> {
    const original = this.host.originalLevel();
    if (original?.cc2 === undefined) return true;
    const exported = this.host.exportCompiledLevel();
    if (keepsCc2Record(original, exported)) return true;
    return confirmDialog({
      title: t('app.confirm.title.label'),
      message: t('editor.toolbar.confirm_save_cc2_dropped.label'),
      confirmLabel: t('editor.pack.save_anyway.action'),
      cancelLabel: t('app.confirm.cancel.action')
    });
  }

  private async performSave(forceCopy: boolean): Promise<void> {
    if (!(await this.confirmSaveDespiteErrors())) return;
    if (!(await this.confirmSaveDroppingCc2())) return;
    const generation = this.host.loadGeneration();
    const decision = decideSave({
      source: this.host.source(),
      editablePacks: ConfigRegistry.getEditablePacks(),
      confirmedImportedPackIds: this.confirmedImportedPackIds,
      forceCopy
    });

    let destination: SaveDestination | null;
    if (decision.kind === 'in_place') {
      destination = { packId: decision.packId, newPackName: null, asCopy: false };
    } else if (decision.kind === 'confirm_imported') {
      const answer = await this.askModifyImported(decision.packId, true);
      if (answer === null) return;
      if (answer === IMPORTED_MODIFY_CHOICE) this.confirmedImportedPackIds.add(decision.packId);
      destination =
        answer === IMPORTED_MODIFY_CHOICE
          ? { packId: decision.packId, newPackName: null, asCopy: false }
          : await this.chooseDestination();
    } else {
      destination = await this.chooseDestination();
    }
    if (!destination) return;

    const revision = this.host.editRevision();
    let persisted = true;
    let packId = destination.packId;
    if (destination.newPackName !== null) {
      const created = await ConfigRegistry.createUserPack(destination.newPackName);
      if (!created.ok || !created.pack) {
        this.host.setStatusText(t('editor.pack.save_failed.label'));
        return;
      }
      persisted = created.persisted;
      packId = created.pack.id;
    }
    const targetPack = ConfigRegistry.getAllPacks().find((p) => p.id === packId);
    if (!packId || !targetPack) {
      this.host.setStatusText(t('editor.pack.save_failed.label'));
      return;
    }

    const keepsId = !destination.asCopy && this.host.source().levelId !== null;
    const exported = this.host.exportCompiledLevel();
    const draft = {
      ...exported,
      // A copy is judged on the draft, so it plays as the editor's Test does.
      id: keepsId ? (this.host.source().levelId as string) : ConfigRegistry.newLevelId(exported),
      password: resolveSavedPassword(this.host.password(), targetPack.levels)
    };
    const { level, mapChanged } = prepareLevelForSave(draft, this.host.originalLevel(), this.host.loadedTexts());
    const result = await ConfigRegistry.saveLevelToPack(packId, level);
    if (!result.ok) {
      this.host.setStatusText(t('editor.pack.save_failed.label'));
      return;
    }
    persisted = persisted && result.persisted;

    const stored = ConfigRegistry.getAllPacks().find((p) => p.id === packId);
    const saved = stored?.levels[result.index] ?? level;
    this.rememberDestination(packId);
    // Another level may have been loaded while the save was in flight: its source, texts and
    // original must stay its own, so the saved level is not bound to the editor then.
    const rebind = mayRebindAfterSave(generation, this.host.loadGeneration());
    if (rebind) this.host.rebindAfterSave(packId, saved, persisted, revision);
    const packName = stored ? this.host.packLabel(stored) : packId;
    this.host.setStatusText(
      t(persisted ? 'editor.pack.saved.label' : 'editor.pack.saved_session_only.label', {
        pack: packName,
        number: result.index + 1
      })
    );
    this.host.refreshContext();
    this.host.onLevelSaved({
      packId,
      packName,
      levelId: saved.id,
      index: result.index,
      persisted,
      recordsInvalidated: keepsId && mapChanged
    });
  }

  /**
   * Asks whether to modify an imported pack. Cancel (or Escape) answers null and
   * does nothing. With `offerCopy` the alternative "Save a copy instead" is its
   * own button; without it Cancel reads "Choose another pack".
   */
  private async askModifyImported(packId: string, offerCopy: boolean): Promise<string | null> {
    const pack = ConfigRegistry.getEditablePacks().find((p) => p.id === packId);
    const name = pack ? this.host.packLabel(pack) : packId;
    return choiceDialog({
      title: t('app.confirm.title.label'),
      message: t('editor.pack.confirm_imported.message.label', { name }),
      cancelLabel: offerCopy ? t('app.confirm.cancel.action') : t('editor.pack.confirm_imported.again.action'),
      options: [
        { id: IMPORTED_MODIFY_CHOICE, label: t('editor.pack.confirm_imported.modify.action', { name }), primary: true },
        ...(offerCopy ? [{ id: IMPORTED_COPY_CHOICE, label: t('editor.pack.confirm_imported.copy.action') }] : [])
      ]
    });
  }

  /** The "Save into" dialog, then the imported-pack question when the pack asks for it; null on cancel. */
  private async chooseDestination(): Promise<SaveDestination | null> {
    for (;;) {
      const editable = ConfigRegistry.getEditablePacks();
      const choice = await askSaveInto({
        packs: editable.map((pack) => ({ id: pack.id, label: this.host.packLabel(pack), levelCount: pack.levels.length })),
        preselectId: pickSaveDestination(editable, this.readRememberedDestination()),
        defaultNewName: t('editor.pack.save_into.default_name.label')
      });
      if (!choice) return null;
      if (choice.kind === 'new') return { packId: null, newPackName: choice.name, asCopy: true };
      const pack = editable.find((p) => p.id === choice.packId);
      if (needsImportedConfirmation(pack, this.confirmedImportedPackIds)) {
        if ((await this.askModifyImported(choice.packId, false)) !== IMPORTED_MODIFY_CHOICE) continue;
        this.confirmedImportedPackIds.add(choice.packId);
      }
      return { packId: choice.packId, newPackName: null, asCopy: true };
    }
  }

  private destinationStorageKey(): string {
    return ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.lastSaveDestinationKey);
  }

  private readRememberedDestination(): string | null {
    try {
      return localStorage.getItem(this.destinationStorageKey());
    } catch {
      // Storage blocked: no destination is preselected.
      return null;
    }
  }

  private rememberDestination(packId: string): void {
    try {
      localStorage.setItem(this.destinationStorageKey(), packId);
    } catch {
      // Storage blocked: the choice is not remembered.
    }
  }
}

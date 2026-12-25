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

import { ConfigRegistry, PackOperationResult } from '../config/ConfigRegistry';
import { PACK_NAME_MAX_LENGTH } from '../config/constants';
import { isForeignAuthoringEnabled } from '../config/featureFlags';
import { convertCc3dLevel } from '../core/cc3d/cc3dToEpoxy';
import { LevelValidator } from '../core/LevelValidator';
import { CompiledLevel, LevelPack } from '../core/types';
import { IMPORTED_MODIFY_CHOICE, needsImportedConfirmation, pickSaveDestination, resolveSavedPassword } from '../editor/saveTarget';
import { datRefusalReason } from '../formats/DatCodec';
import { i18n, t } from '../i18n/I18nManager';
import { cleanPackAuthor, cleanPackDescription, PackMetadataLimits } from '../packs/packMetadata';
import { normalizePackName } from '../packs/userPacks';
import { hasNoTimedWin, type StoredHighScore } from '../storage/persistedState';
import { medalIconKey, medalLabelKey, type MedalTier } from './medals';
import { choiceDialog } from './choiceDialog';
import { canShareNatively, copyShareLink, makeShareLink, shareEncodeErrorMessage, shareLinkNatively } from './shareActions';
import { confirmDialog } from './confirmDialog';
import { describeConversion, showConvertReport } from './convertReportDialog';
import { collectCc2Sources, hasCc2Levels } from './cc2Export';
import { cc2CoverageBadge } from './cc2Display';
import { appendFidelityBadgeLater } from './cc3dFidelityBadge';
import { bindBackdropDismiss, closeDialog, openDialog } from './dialog';
import { downloadBlob, MIME_JSON } from './download';
import { askSaveInto } from './saveIntoDialog';
import { TwsPackSection } from './twsPackSection';
import { TOAST_DURATION_MS } from './uiConstants';
import { ThumbnailBatch } from './levelThumbnailView';
import { formatValidationIssue } from './validatorIssueText';
import { isShareEncoderSupported } from '../packs/shareLink';
import {
  badgeLabelKey,
  buildLevelRows,
  buildLibraryRows,
  buildPackActions,
  convertedTitle,
  DEFAULT_LIBRARY_VIEW,
  dropSlotAt,
  dropTargetIndex,
  ENGINE_BADGES,
  EngineBadge,
  LevelRow,
  LibraryRow,
  LibrarySort,
  LibraryView,
  managerState,
  MEDAL_TIERS,
  ORIGIN_BADGES,
  OriginBadge,
  originBadgeLabelKey,
  packFileName,
  packProgress,
  PackProgress,
  resolveSelection,
  selectionAfterRemoval,
  SHARE_REFUSAL_KEYS,
  shareRefusal,
  transferTargets,
  viewLibraryRows
} from './packManagerModel';
import {
  PACK_DRAG_HANDLE_GLYPH,
  PACK_DRAG_SCROLL_EDGE_PX,
  PACK_DRAG_SCROLL_STEP_PX,
  PACK_DRAG_START_DISTANCE_PX,
  PACK_MANAGER_FOCUS_ATTRIBUTE,
  PACK_MOVE_DOWN_GLYPH,
  PACK_MOVE_UP_GLYPH,
  THUMBNAIL_LEVEL_BOX,
  THUMBNAIL_LIBRARY_BOX
} from './uiConstants';
import { byId } from './domLookup';

const MODAL_ID = 'packs-modal';
const STATUS_LINE_ID = 'packs-status';
/** Converts a finished/total ratio to the percentage the progress bar width uses. */
const PERCENT = 100;
const LIBRARY_SORTS: readonly LibrarySort[] = ['library', 'name', 'progress'];
const DELETE_CHOICE_ID = 'delete';
const EXPORT_CHOICE_ID = 'export';
const CONVERT_OPEN_CHOICE_ID = 'open';
const HIDDEN_CLASS = 'hidden';
const TRANSFER_COPY = 'copy';
const TRANSFER_MOVE = 'move';
const DRAG_FOCUS_ACTION = 'drag';
const DRAG_HANDLE_ATTRIBUTE = 'data-drag-handle';
const DRAGGING_CLASS = 'packs-level-dragging';
const DROP_BEFORE_CLASS = 'packs-drop-before';
const DROP_AFTER_CLASS = 'packs-drop-after';
const LIST_DRAGGING_CLASS = 'is-dragging';
const PRIMARY_BUTTON = 0;

type TransferMode = typeof TRANSFER_COPY | typeof TRANSFER_MOVE;
type RowAction = 'up' | 'down' | 'edit' | 'play' | 'convert' | 'duplicate' | 'transfer' | 'delete';
/** A converted level once stored: where it went and whether the write reached storage. */
interface SavedConversion {
  packId: string;
  level: CompiledLevel;
  persisted: boolean;
}
type MoveFocus = 'up' | 'down' | typeof DRAG_FOCUS_ACTION;
type MetadataField = 'author' | 'description';

/** A level row being dragged by its handle. It becomes `active` once the pointer has travelled far enough. */
interface DragState {
  pointerId: number;
  packId: string;
  levelId: string;
  fromIndex: number;
  startY: number;
  active: boolean;
  targetIndex: number;
  item: HTMLElement;
  handle: HTMLElement;
}

/** A field commit asked for while another was stored: its field, its pack and the text it held then. */
interface QueuedMetadata {
  field: MetadataField;
  packId: string;
  raw: string;
}

/** The text fields of the selected pack: leaving one commits it. */
const EDITED_FIELD_IDS: readonly string[] = ['packs-name-input', 'packs-author-input', 'packs-description-input'];

/** One queue entry per pack and field: a newer text replaces the older one, another pack keeps its own. */
function queueKey(packId: string, field: MetadataField): string {
  return `${field}:${packId}`;
}

/** What the manager needs from the application around it. */
export interface PackManagerHost {
  /** Starts a pack at a level (the pack becomes the active one); the manager closes. */
  playPack(packId: string, levelIndex: number): void;
  /** Opens a level in the editor, targeting its pack; true once it is open (the player may decline to discard work). */
  editLevel(packId: string, levelId: string): Promise<boolean>;
  /** Opens the editor on a blank map aimed at the pack; true once it is open. */
  newLevelInPack(packId: string): Promise<boolean>;
  /** Opens the file picker of the existing import flow. */
  importFile(): void;
  /** The existing "delete imported packs" flow, with its own confirmation. */
  deleteImportedPacks(): Promise<void>;
  exportCcl(pack: LevelPack): void;
  notify(message: string): void;
  /** Called after any change to the library, so selectors, tables and the editor catch up. */
  libraryChanged(change: { deletedPackIds: readonly string[] }): void;
  packDisplayName(pack: LevelPack): string;
  levelTitle(level: CompiledLevel): string;
  /** Stored high scores by level id. */
  records(): Readonly<Record<string, StoredHighScore>>;
  /** Medal earned for finishing with `timeRemaining` of `timeLimit` seconds; null when none. */
  medalTier(timeRemaining: number, timeLimit: number): MedalTier | null;
}

function countText(count: number): string {
  return t('app.packs.manager.library.count.label', { count });
}

/** Controller of the "My packs" modal: the library, the selected pack and its levels. */
export class PackManager {
  private selectedId: string | null = null;
  /** Pack the "include CC2 source" box was last shown for, so the box starts off for each pack. */
  private cc2SourcePackId: string | null = null;
  /** Level whose "Copy or move" panel is open. */
  private transferLevelId: string | null = null;
  /** Search, engine filter and order of the library list; kept in memory only. */
  private view: LibraryView = { ...DEFAULT_LIBRARY_VIEW };
  private renaming = false;
  private creating = false;
  /** True while an author or description change is being stored. */
  private metaCommitting = false;
  private drag: DragState | null = null;
  /** Vertical position of the pointer during a drag, for the auto-scroll loop. */
  private dragPointerY = 0;
  private scrollFrame: number | null = null;
  /** A redraw asked for during a drag, run when it ends so the rows under the pointer stay. */
  private renderPending: { focusKey: string | null } | null = null;
  /** Fields whose commit was asked for while another was being stored. */
  private readonly queuedMeta = new Map<string, QueuedMetadata>();
  private libraryThumbs: ThumbnailBatch | null = null;
  private levelThumbs: ThumbnailBatch | null = null;
  /** Packs with a change in flight: their row actions stay disabled until it resolves. */
  private readonly busyPackIds = new Set<string>();
  /** Imported packs the player agreed to modify while converting. */
  private readonly confirmedImportedPackIds = new Set<string>();
  /** Button to focus when the redraw that ends an operation is done. */
  private pendingFocus: string | null = null;

  /** The Tile World solution files of the CCLP engine packs. */
  private readonly tws: TwsPackSection;

  /** Timer that empties the status line of the window. */
  private statusTimer: number | null = null;

  public constructor(private readonly host: PackManagerHost) {
    this.tws = new TwsPackSection({
      isOpen: () => this.isOpen(),
      notify: (message) => this.host.notify(message),
      packDisplayName: (pack) => this.host.packDisplayName(pack)
    });
    this.bindEscapeGuard();
    this.bindStaticControls();
  }

  public isOpen(): boolean {
    const modal = byId(MODAL_ID);
    return modal !== null && !modal.classList.contains(HIDDEN_CLASS);
  }

  /** Opens the manager, on the given pack when it is in the library. */
  public open(packId: string | null = null, opener: HTMLElement | null = null): void {
    const modal = byId(MODAL_ID);
    if (!modal) return;
    this.transferLevelId = null;
    this.hideNewPackForm();
    this.select(resolveSelection(this.libraryRows(), packId));
    this.render();
    // One function reference: adding it again while it is bound does nothing.
    document.addEventListener('visibilitychange', this.commitOnPageHidden);
    if (this.isOpen()) return;
    openDialog(modal, opener ?? (document.activeElement as HTMLElement | null), {
      initialFocus: this.initialFocus()
    });
  }

  public close(): void {
    // First, while the window is whole: leaving a field is what saves it, and hiding a window does not always.
    this.blurEditedField();
    document.removeEventListener('visibilitychange', this.commitOnPageHidden);
    this.clearMessage();
    this.endDrag();
    this.libraryThumbs?.dispose();
    this.levelThumbs?.dispose();
    this.libraryThumbs = null;
    this.levelThumbs = null;
    closeDialog(byId(MODAL_ID));
  }

  /** Takes the focus off a pack field being edited, which commits it. Anything else keeps the focus. */
  private blurEditedField(): void {
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && EDITED_FIELD_IDS.includes(focused.id)) focused.blur();
  }

  /** Changes the selected pack. A field being edited is committed first, to the pack still selected. */
  private select(packId: string | null): void {
    if (packId !== this.selectedId) this.blurEditedField();
    this.selectedId = packId;
  }

  /** A page that is hidden may never come back: stores the author and description as leaving them does. */
  private readonly commitOnPageHidden = (): void => {
    if (document.visibilityState !== 'hidden' || !this.isOpen()) return;
    void this.commitMetadata('author');
    void this.commitMetadata('description');
  };

  /**
   * Shows a short message on the status line of the window, where the player is looking, and
   * clears it after the toast duration. Assistive technology reads it through the live region.
   */
  public showMessage(message: string): void {
    const line = byId(STATUS_LINE_ID);
    this.clearMessage();
    if (line) line.textContent = message;
    this.announce(message);
    this.statusTimer = window.setTimeout(() => this.clearMessage(), TOAST_DURATION_MS);
  }

  /** Empties the status line of the window. */
  public clearMessage(): void {
    if (this.statusTimer !== null) window.clearTimeout(this.statusTimer);
    this.statusTimer = null;
    const line = byId(STATUS_LINE_ID);
    if (line) line.textContent = '';
  }

  /** Redraws after a change made elsewhere (an import); selects the given pack when set. */
  public refresh(selectPackId: string | null = null): void {
    if (!this.isOpen()) return;
    const emptyImport = byId('packs-first-import-btn');
    const fromEmptyImport = emptyImport !== null && document.activeElement === emptyImport;
    this.select(resolveSelection(this.libraryRows(), selectPackId ?? this.selectedId));
    this.render();
    // The button that started the import leaves with the empty library: focus goes on to playing the new pack.
    if (fromEmptyImport && this.selectedId !== null) byId('packs-play-btn')?.focus();
  }

  // -- Data ---------------------------------------------------------------------

  private libraryRows(): LibraryRow[] {
    return buildLibraryRows(
      ConfigRegistry.getEditablePacks(),
      (pack) => this.host.packDisplayName(pack),
      (pack) => this.progressOf(pack)
    );
  }

  private progressOf(pack: LevelPack): PackProgress {
    return packProgress(pack.levels, this.host.records(), (rec, level) =>
      hasNoTimedWin(rec) ? null : this.host.medalTier(rec.bestTimeRemaining, level.timeLimitSeconds)
    );
  }

  private selectedPack(): LevelPack | undefined {
    return ConfigRegistry.getEditablePacks().find((pack) => pack.id === this.selectedId);
  }

  private initialFocus(): HTMLElement | null {
    return (
      document.querySelector<HTMLElement>('#packs-library-list .packs-row.selected') ??
      byId('packs-first-pack-btn') ??
      byId('packs-new-btn')
    );
  }

  /** Reports the outcome of a change: failure, session-only storage, or the success message. */
  private report(result: PackOperationResult, successMessage: string): boolean {
    if (!result.ok) {
      this.host.notify(t('app.packs.manager.toast.failed.label'));
      return false;
    }
    this.host.notify(result.persisted ? successMessage : t('app.packs.manager.toast.session_only.label'));
    return true;
  }

  // -- Static controls -------------------------------------------------------------

  /**
   * Escape in the pack fields (name, author, description) cancels the edit, and
   * Escape during a drag cancels the drag, instead of closing the
   * dialog. The dialog helper listens on window in the capture phase and binds
   * on its first use, after this constructor: this listener runs first and
   * stops the event.
   */
  private bindEscapeGuard(): void {
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Escape' || !this.isOpen()) return;
        if (this.drag) {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.endDrag();
          return;
        }
        const target = e.target as HTMLElement | null;
        if (target?.id === 'packs-name-input' || target?.id === 'packs-author-input' || target?.id === 'packs-description-input') {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.dropQueuedEdit(target.id);
          this.syncDetail(true);
        } else if (target?.id === 'packs-new-input') {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.cancelNewPackForm();
        }
      },
      true
    );
  }

  /** A cancelled edit is not stored later: forgets the queued text of the selected pack for that field. */
  private dropQueuedEdit(inputId: string): void {
    const field: MetadataField | null =
      inputId === 'packs-author-input' ? 'author' : inputId === 'packs-description-input' ? 'description' : null;
    if (field && this.selectedId !== null) this.queuedMeta.delete(queueKey(this.selectedId, field));
  }

  private bindStaticControls(): void {
    byId('packs-close-btn')?.addEventListener('click', () => this.close());
    const packsModal = byId(MODAL_ID);
    if (packsModal) bindBackdropDismiss(packsModal, () => this.close());

    byId<HTMLInputElement>('packs-search-input')?.addEventListener('input', (e) => {
      this.view.query = (e.target as HTMLInputElement).value;
      this.renderLibrary(this.libraryRows());
    });
    byId<HTMLSelectElement>('packs-engine-filter')?.addEventListener('change', (e) => {
      this.view.engine = (e.target as HTMLSelectElement).value as LibraryView['engine'];
      this.renderLibrary(this.libraryRows());
    });
    byId<HTMLSelectElement>('packs-origin-filter')?.addEventListener('change', (e) => {
      this.view.origin = (e.target as HTMLSelectElement).value as LibraryView['origin'];
      this.renderLibrary(this.libraryRows());
    });
    byId<HTMLSelectElement>('packs-sort')?.addEventListener('change', (e) => {
      this.view.sort = (e.target as HTMLSelectElement).value as LibrarySort;
      this.renderLibrary(this.libraryRows());
    });

    byId('packs-new-btn')?.addEventListener('click', () => this.toggleNewPackForm());
    byId('packs-first-pack-btn')?.addEventListener('click', () => this.showNewPackForm());
    byId('packs-new-cancel-btn')?.addEventListener('click', () => this.cancelNewPackForm());
    const newInput = byId<HTMLInputElement>('packs-new-input');
    if (newInput) newInput.maxLength = PACK_NAME_MAX_LENGTH;
    newInput?.addEventListener('input', () => newInput.removeAttribute('aria-invalid'));
    byId<HTMLFormElement>('packs-new-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.createPack();
    });

    byId('packs-import-btn')?.addEventListener('click', () => this.host.importFile());
    byId('packs-first-import-btn')?.addEventListener('click', () => this.host.importFile());
    byId('packs-delete-imported-btn')?.addEventListener('click', () => {
      void this.host.deleteImportedPacks().then(() => this.refresh());
    });

    const nameInput = byId<HTMLInputElement>('packs-name-input');
    if (nameInput) nameInput.maxLength = PACK_NAME_MAX_LENGTH;
    nameInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void this.commitRename();
      }
    });
    nameInput?.addEventListener('blur', () => void this.commitRename());

    const authorInput = byId<HTMLInputElement>('packs-author-input');
    authorInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void this.commitMetadata('author');
      }
    });
    authorInput?.addEventListener('blur', () => void this.commitMetadata('author'));
    const descriptionInput = byId<HTMLTextAreaElement>('packs-description-input');
    descriptionInput?.addEventListener('keydown', (e) => {
      // Enter adds a line; Ctrl+Enter (Cmd+Enter) commits.
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void this.commitMetadata('description');
      }
    });
    descriptionInput?.addEventListener('blur', () => void this.commitMetadata('description'));

    byId('packs-play-btn')?.addEventListener('click', () => {
      const pack = this.selectedPack();
      if (pack && pack.levels.length > 0) this.playFrom(pack.id, 0);
    });
    byId('packs-export-json-btn')?.addEventListener('click', () => {
      const pack = this.selectedPack();
      if (pack) void this.exportJsonWithOptions(pack);
    });
    byId('packs-export-ccl-btn')?.addEventListener('click', () => {
      const pack = this.selectedPack();
      if (pack) this.host.exportCcl(pack);
    });
    byId('packs-share-copy-btn')?.addEventListener('click', () => void this.shareSelected('copy'));
    byId('packs-share-more-btn')?.addEventListener('click', () => void this.shareSelected('native'));
    byId('packs-delete-btn')?.addEventListener('click', () => void this.deleteSelectedPack());
    byId('packs-new-level-btn')?.addEventListener('click', () => {
      const pack = this.selectedPack();
      if (pack) void this.host.newLevelInPack(pack.id).then((opened) => opened && this.close());
    });
  }

  // -- Rendering -------------------------------------------------------------------

  private render(focusKey: string | null = null): void {
    // The rows would be rebuilt under a drag in flight: wait for it to end.
    if (this.drag) {
      this.renderPending = { focusKey };
      return;
    }
    const rows = this.libraryRows();
    this.select(resolveSelection(rows, this.selectedId));
    this.renderLibrary(rows);
    this.syncDetail();
    this.renderLevels();
    this.tws.render();
    byId('packs-delete-imported-btn')?.classList.toggle(
      HIDDEN_CLASS,
      !rows.some((row) => row.imported)
    );
    if (focusKey) this.restoreFocus(focusKey);
  }

  private renderLibrary(rows: readonly LibraryRow[]): void {
    const list = byId('packs-library-list');
    if (!list) return;
    list.innerHTML = '';
    this.libraryThumbs?.dispose();
    const thumbs = new ThumbnailBatch();
    this.libraryThumbs = thumbs;
    const packs = ConfigRegistry.getEditablePacks();
    this.renderLibraryControls(rows.length);
    const shown = viewLibraryRows(rows, this.view, i18n.getLocale());
    byId('packs-library-empty')?.classList.toggle(HIDDEN_CLASS, rows.length === 0 || shown.length > 0);
    for (const row of shown) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `packs-row${row.id === this.selectedId ? ' selected' : ''}`;
      button.dataset.packId = row.id;
      if (row.id === this.selectedId) button.setAttribute('aria-current', 'true');
      const name = document.createElement('span');
      name.className = 'packs-row-name';
      name.textContent = row.label;
      const meta = document.createElement('span');
      meta.className = 'packs-row-meta';
      meta.textContent = countText(row.levelCount);
      const body = document.createElement('span');
      body.className = 'packs-row-body';
      body.append(name);
      if (row.author) {
        const author = document.createElement('span');
        author.className = 'packs-row-author';
        author.textContent = t('app.packs.manager.library.author.label', { author: row.author });
        body.appendChild(author);
      }
      body.append(meta, this.badgesElement(row.badges, row.origins));
      if (row.progress) this.appendProgress(body, row.progress);
      if (row.imported) {
        const tag = document.createElement('span');
        tag.className = 'packs-badge packs-badge-imported';
        tag.textContent = t('app.packs.manager.library.imported_tag.label');
        body.appendChild(tag);
      }
      const firstLevel = packs.find((p) => p.id === row.id)?.levels[0];
      button.append(firstLevel ? thumbs.add(firstLevel, THUMBNAIL_LIBRARY_BOX) : this.emptyThumbnail(THUMBNAIL_LIBRARY_BOX), body);
      button.addEventListener('click', () => {
        // A tap does not always take the focus: commit the edited field to the pack still selected.
        // The same row too: the redraw below puts the stored name back.
        this.blurEditedField();
        this.selectedId = row.id;
        this.transferLevelId = null;
        this.render();
      });
      item.appendChild(button);
      list.appendChild(item);
    }
  }

  /** Shows or hides the search and filter controls and refills the options of the two selects, keeping their values. */
  private renderLibraryControls(rowCount: number): void {
    byId('packs-library-filters')?.classList.toggle(HIDDEN_CLASS, rowCount === 0);
    const fill = (select: HTMLSelectElement | null, options: ReadonlyArray<[string, string]>, value: string): void => {
      if (!select) return;
      select.replaceChildren(
        ...options.map(([optionValue, text]) => {
          const option = document.createElement('option');
          option.value = optionValue;
          option.textContent = text;
          return option;
        })
      );
      select.value = value;
    };
    fill(
      byId<HTMLSelectElement>('packs-engine-filter'),
      [['all', t('app.packs.manager.library.engine_all.label')], ...ENGINE_BADGES.map((b): [string, string] => [b, t(badgeLabelKey(b))])],
      this.view.engine
    );
    fill(
      byId<HTMLSelectElement>('packs-origin-filter'),
      [['all', t('app.packs.manager.library.origin_all.label')], ...ORIGIN_BADGES.map((o): [string, string] => [o, t(originBadgeLabelKey(o))])],
      this.view.origin
    );
    fill(
      byId<HTMLSelectElement>('packs-sort'),
      LIBRARY_SORTS.map((sort): [string, string] => [sort, t(`app.packs.manager.library.sort_${sort}.label`)]),
      this.view.sort
    );
  }

  /** Progress line, bar and score summary of a library row. */
  private appendProgress(body: HTMLElement, progress: PackProgress): void {
    if (progress.total <= 0) return;
    const label = document.createElement('span');
    label.className = 'packs-row-progress';
    label.textContent = t('app.packs.manager.library.progress.label', { finished: progress.finished, total: progress.total });
    const bar = document.createElement('span');
    bar.className = 'packs-progress';
    bar.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('span');
    fill.className = 'packs-progress-fill';
    fill.style.width = `${Math.round((progress.finished * PERCENT) / progress.total)}%`;
    bar.appendChild(fill);
    body.append(label, bar);
    if (progress.finished <= 0) return;
    const scores = document.createElement('span');
    scores.className = 'packs-row-scores';
    for (const tier of MEDAL_TIERS) {
      if (progress.medals[tier] <= 0) continue;
      const medal = document.createElement('span');
      medal.className = 'packs-row-medal';
      medal.textContent = t('app.packs.manager.library.medal_count.label', {
        icon: t(medalIconKey(tier)),
        count: progress.medals[tier]
      });
      const tierLabel = t(medalLabelKey(tier));
      medal.title = tierLabel;
      medal.setAttribute(
        'aria-label',
        t('app.packs.manager.library.medal_aria.label', { medal: tierLabel, count: progress.medals[tier] })
      );
      scores.appendChild(medal);
    }
    if (progress.replays > 0) {
      const replays = document.createElement('span');
      replays.textContent = t('app.packs.manager.library.replays.label', { count: progress.replays });
      scores.appendChild(replays);
    }
    body.appendChild(scores);
  }

  /** Same-size blank in place of the thumbnail of a pack with no level, so the rows stay aligned. */
  private emptyThumbnail(box: number): HTMLElement {
    const blank = document.createElement('span');
    blank.className = 'packs-thumb packs-thumb-empty';
    blank.setAttribute('aria-hidden', 'true');
    blank.style.width = `${box}px`;
    blank.style.height = `${box}px`;
    return blank;
  }

  /** The engine badges of a level row and, for a level imported from CC2, its coverage badge. */
  private levelBadges(row: LevelRow, level: CompiledLevel | undefined): HTMLElement {
    const wrap = this.badgesElement(row.badges);
    const coverage = level ? cc2CoverageBadge(level) : null;
    if (coverage) wrap.appendChild(coverage);
    if (level) appendFidelityBadgeLater(wrap, level);
    return wrap;
  }

  /** The engine badges, then the origin badges when the pack or level has any (the engine badges are unchanged by them). */
  private badgesElement(badges: readonly EngineBadge[], origins: readonly OriginBadge[] = []): HTMLElement {
    const wrap = document.createElement('span');
    wrap.className = 'packs-badges';
    for (const badge of badges) {
      const el = document.createElement('span');
      el.className = `packs-badge packs-badge-${badge}`;
      el.textContent = t(badgeLabelKey(badge));
      wrap.appendChild(el);
    }
    for (const origin of origins) {
      const el = document.createElement('span');
      el.className = `packs-badge packs-badge-origin packs-badge-origin-${origin}`;
      el.textContent = t(originBadgeLabelKey(origin));
      el.title = t('app.packs.manager.origin.title.label');
      wrap.appendChild(el);
    }
    return wrap;
  }

  /** Header of the selected pack: name, badges, action states; or the empty library call to action. */
  /**
   * Sets a field the player may be typing in; a field that has focus keeps its text unless `force` is set.
   * A text of the selected pack still waiting to be stored is shown instead of the stored one.
   */
  private setFieldValue(
    input: HTMLInputElement | HTMLTextAreaElement | null,
    field: MetadataField,
    value: string,
    force: boolean
  ): void {
    // A field that has focus, or whose commit is queued, still holds text the player typed.
    if (!input || (!force && document.activeElement === input)) return;
    const queued = this.selectedId === null ? undefined : this.queuedMeta.get(queueKey(this.selectedId, field));
    input.value = queued?.raw ?? value;
  }

  private syncDetail(forceFields = false): void {
    const rows = this.libraryRows();
    const selectedRow = rows.find((row) => row.id === this.selectedId);
    const pack = this.selectedPack();
    const state = managerState(rows, selectedRow);
    byId('packs-empty-library')?.classList.toggle(HIDDEN_CLASS, state !== 'no_packs');
    byId('packs-selected')?.classList.toggle(HIDDEN_CLASS, state === 'no_packs' || !pack);
    byId('packs-empty-pack')?.classList.toggle(HIDDEN_CLASS, state !== 'empty_pack');
    if (!pack || !selectedRow) return;

    const nameInput = byId<HTMLInputElement>('packs-name-input');
    if (nameInput) nameInput.value = selectedRow.label;
    const limits = this.metadataLimits();
    const authorInput = byId<HTMLInputElement>('packs-author-input');
    if (authorInput) {
      this.setFieldValue(authorInput, 'author', pack.author ?? '', forceFields);
      if (limits) authorInput.maxLength = limits.authorMaxLength;
    }
    const descriptionInput = byId<HTMLTextAreaElement>('packs-description-input');
    if (descriptionInput) {
      this.setFieldValue(descriptionInput, 'description', pack.description ?? '', forceFields);
      if (limits) descriptionInput.maxLength = limits.descriptionMaxLength;
    }
    const badges = byId('packs-detail-badges');
    if (badges) {
      badges.innerHTML = '';
      badges.appendChild(this.badgesElement(selectedRow.badges, selectedRow.origins));
    }
    byId('packs-lynx-notice')?.classList.toggle(HIDDEN_CLASS, pack.userCreated === true || !pack.levels.some((level) => level.ruleset === 'lynx'));
    this.renderCc2SourceOption(pack);

    const actions = buildPackActions(pack.levels, (level) => datRefusalReason(level) === null);
    const play = byId<HTMLButtonElement>('packs-play-btn');
    if (play) {
      play.disabled = !actions.canPlay;
      this.setDisabledReason(play, !actions.canPlay, 'app.packs.manager.detail.play_empty.label');
    }
    const exportJson = byId<HTMLButtonElement>('packs-export-json-btn');
    if (exportJson) {
      exportJson.disabled = !actions.canExportJson;
      this.setDisabledReason(exportJson, !actions.canExportJson, 'app.packs.manager.detail.play_empty.label');
    }
    const exportCcl = byId<HTMLButtonElement>('packs-export-ccl-btn');
    if (exportCcl) {
      exportCcl.classList.toggle('hidden', !isForeignAuthoringEnabled());
      exportCcl.disabled = !actions.canExportCcl;
      this.setDisabledReason(exportCcl, !actions.canExportCcl, 'app.export.none_exportable.label');
    }
    this.renderShareControls(pack);
  }

  /** The "include CC2 source" box: shown for a pack that holds CC2 levels, and off again whenever another pack is selected. */
  private renderCc2SourceOption(pack: LevelPack): void {
    const box = byId('packs-export-cc2-source-box');
    const checkbox = byId<HTMLInputElement>('packs-export-cc2-source');
    box?.classList.toggle(HIDDEN_CLASS, !hasCc2Levels(pack.levels));
    if (checkbox && this.cc2SourcePackId !== pack.id) checkbox.checked = false;
    this.cc2SourcePackId = pack.id;
  }

  /** The share buttons: hidden where links cannot be made, disabled with a reason while the pack is empty or holds CC2 levels. */
  private renderShareControls(pack: LevelPack): void {
    const supported = isShareEncoderSupported();
    const refusal = shareRefusal(pack.levels);
    const copy = byId<HTMLButtonElement>('packs-share-copy-btn');
    const more = byId<HTMLButtonElement>('packs-share-more-btn');
    for (const [button, available] of [[copy, supported], [more, supported && canShareNatively()]] as const) {
      if (!button) continue;
      button.classList.toggle(HIDDEN_CLASS, !available);
      button.disabled = refusal !== null;
      this.setDisabledReason(button, refusal !== null, refusal ? SHARE_REFUSAL_KEYS[refusal] : '');
    }
    byId('packs-share-hint')?.classList.toggle(HIDDEN_CLASS, !supported);
    this.setShareStatus('');
  }

  /** Makes the link of the selected pack, then copies it or hands it to the system share sheet. */
  private async shareSelected(how: 'copy' | 'native'): Promise<void> {
    const pack = this.selectedPack();
    if (!pack || shareRefusal(pack.levels) !== null) return;
    this.setShareStatus('');
    const name = this.host.packDisplayName(pack);
    const link = await makeShareLink(pack, name);
    if (!link.ok) {
      this.setShareStatus(shareEncodeErrorMessage(link.error));
      this.host.notify(shareEncodeErrorMessage(link.error));
      return;
    }
    if (how === 'native') {
      await shareLinkNatively(link.url, name);
    } else if (await copyShareLink(link.url)) {
      // The toast sits behind this dialog: the line under the buttons is what the player sees.
      this.setShareStatus(t('app.packs.share.copied.label'));
      this.host.notify(t('app.packs.share.copied.label'));
    }
  }

  private setShareStatus(message: string): void {
    const status = byId('packs-share-status');
    if (status) status.textContent = message;
  }

  private setDisabledReason(button: HTMLElement, disabled: boolean, reasonKey: string): void {
    if (disabled) button.title = t(reasonKey);
    else button.removeAttribute('title');
  }

  private renderLevels(): void {
    const list = byId('packs-levels-list');
    if (!list) return;
    list.innerHTML = '';
    this.levelThumbs?.dispose();
    this.levelThumbs = new ThumbnailBatch();
    const pack = this.selectedPack();
    if (!pack) return;
    for (const row of buildLevelRows(pack.levels, (level) => this.host.levelTitle(level))) {
      list.appendChild(this.levelItem(pack, row));
    }
  }

  private levelItem(pack: LevelPack, row: LevelRow): HTMLLIElement {
    const item = document.createElement('li');
    item.className = 'packs-level';
    item.dataset.levelId = row.levelId;

    const number = document.createElement('span');
    number.className = 'packs-level-number';
    number.textContent = String(row.number);
    const title = document.createElement('span');
    title.className = 'packs-level-title';
    title.textContent = row.title;
    const actions = document.createElement('div');
    actions.className = 'packs-level-actions';
    const params = { number: row.number, title: row.title };

    const button = (
      action: RowAction,
      labelKey: string,
      ariaKey: string | null,
      disabled: boolean,
      onClick: () => void
    ): HTMLButtonElement => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hud-btn small';
      btn.textContent = t(labelKey);
      btn.setAttribute('aria-label', ariaKey ? t(ariaKey, params) : t(labelKey));
      btn.setAttribute(PACK_MANAGER_FOCUS_ATTRIBUTE, `${row.levelId}:${action}`);
      btn.disabled = disabled;
      btn.addEventListener('click', onClick);
      return btn;
    };
    const index = row.number - 1;
    const busy = this.busyPackIds.has(pack.id);

    const up = button('up', 'app.packs.manager.level.move_up.action', null, !row.canMoveUp || busy, () =>
      void this.moveLevel(pack.id, row.levelId, index - 1, 'up', () => ConfigRegistry.moveLevelInPack(pack.id, index, index - 1))
    );
    up.setAttribute('aria-label', t('app.packs.manager.level.move_up.aria', params));
    up.title = t('app.packs.manager.level.move_up.action');
    up.textContent = PACK_MOVE_UP_GLYPH;
    up.classList.add('packs-arrow-btn');
    const down = button('down', 'app.packs.manager.level.move_down.action', null, !row.canMoveDown || busy, () =>
      void this.moveLevel(pack.id, row.levelId, index + 1, 'down', () => ConfigRegistry.moveLevelInPack(pack.id, index, index + 1))
    );
    down.setAttribute('aria-label', t('app.packs.manager.level.move_down.aria', params));
    down.title = t('app.packs.manager.level.move_down.action');
    down.textContent = PACK_MOVE_DOWN_GLYPH;
    down.classList.add('packs-arrow-btn');
    const edit = button('edit', 'app.packs.manager.level.edit.action', 'app.packs.manager.level.aria.edit.label', !row.canEdit, () =>
      void this.host.editLevel(pack.id, row.levelId).then((opened) => opened && this.close())
    );
    const play = button('play', 'app.packs.manager.level.play.action', 'app.packs.manager.level.aria.play.label', false, () =>
      this.playFrom(pack.id, index)
    );
    const convert = button(
      'convert',
      'app.packs.manager.level.convert.action',
      'app.packs.manager.level.aria.convert.label',
      busy,
      () => void this.convertLevel(pack, row)
    );
    const duplicate = button(
      'duplicate',
      'app.packs.manager.level.duplicate.action',
      'app.packs.manager.level.aria.duplicate.label',
      busy,
      () => void this.duplicateLevel(pack.id, row.levelId)
    );
    const transfer = button(
      'transfer',
      'app.packs.manager.level.transfer.action',
      'app.packs.manager.level.aria.transfer.label',
      busy,
      () => this.toggleTransfer(row.levelId)
    );
    transfer.setAttribute('aria-expanded', String(this.transferLevelId === row.levelId));
    const remove = button(
      'delete',
      'app.packs.manager.level.delete.action',
      'app.packs.manager.level.aria.delete.label',
      busy,
      () => void this.deleteLevel(pack, row)
    );
    edit.classList.add('primary');
    const group = (className: string, ...buttons: HTMLButtonElement[]): HTMLElement => {
      const el = document.createElement('div');
      el.className = `packs-level-group ${className}`;
      el.append(...buttons);
      return el;
    };
    actions.append(
      group('packs-level-primary', edit, play),
      group('packs-level-order', up, down),
      group('packs-level-more', ...(row.canConvert ? [convert] : []), duplicate, transfer, remove)
    );

    const level = pack.levels[index];
    const thumbnail = level && this.levelThumbs ? this.levelThumbs.add(level, THUMBNAIL_LEVEL_BOX) : this.emptyThumbnail(THUMBNAIL_LEVEL_BOX);
    item.append(
      this.dragHandle(pack, row, item, busy),
      thumbnail,
      number,
      title,
      this.levelBadges(row, level),
      actions
    );
    if (!row.canEdit && row.editBlockedReasonKey) {
      const reason = document.createElement('p');
      reason.className = 'hint-text packs-level-reason';
      reason.textContent = t(row.editBlockedReasonKey);
      item.appendChild(reason);
    }
    if (this.transferLevelId === row.levelId) item.appendChild(this.transferPanel(pack, row));
    return item;
  }

  /**
   * The handle a level row is dragged by, and that also moves it with the
   * Up and Down keys. A pack with a single level has nothing to reorder: a
   * blank keeps the columns aligned.
   */
  private dragHandle(pack: LevelPack, row: LevelRow, item: HTMLElement, busy: boolean): HTMLElement {
    if (pack.levels.length < 2) {
      const spacer = document.createElement('span');
      spacer.className = 'packs-drag-spacer';
      spacer.setAttribute('aria-hidden', 'true');
      return spacer;
    }
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'hud-btn small packs-drag-handle';
    handle.textContent = PACK_DRAG_HANDLE_GLYPH;
    handle.title = t('app.packs.manager.level.drag.action');
    handle.setAttribute('aria-label', t('app.packs.manager.level.drag.aria', { number: row.number, title: row.title }));
    handle.setAttribute(DRAG_HANDLE_ATTRIBUTE, row.levelId);
    handle.disabled = busy;
    // A long press must start a drag on a touch screen, not open the context menu.
    handle.addEventListener('contextmenu', (e) => e.preventDefault());
    handle.addEventListener('pointerdown', (e) => this.beginDrag(e, pack, row, item, handle));
    handle.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      const index = row.number - 1;
      const to = e.key === 'ArrowUp' ? index - 1 : index + 1;
      if (to < 0 || to >= pack.levels.length) return;
      void this.moveLevel(pack.id, row.levelId, to, DRAG_FOCUS_ACTION, () =>
        ConfigRegistry.moveLevelInPack(pack.id, index, to)
      );
    });
    return handle;
  }

  // -- Drag and drop -----------------------------------------------------------------

  private beginDrag(e: PointerEvent, pack: LevelPack, row: LevelRow, item: HTMLElement, handle: HTMLElement): void {
    if (e.pointerType === 'mouse' && e.button !== PRIMARY_BUTTON) return;
    // A rename or metadata change in flight redraws the list when it ends.
    if (this.drag || this.renaming || this.metaCommitting || this.busyPackIds.has(pack.id)) return;
    this.drag = {
      pointerId: e.pointerId,
      packId: pack.id,
      levelId: row.levelId,
      fromIndex: row.number - 1,
      startY: e.clientY,
      active: false,
      targetIndex: row.number - 1,
      item,
      handle
    };
    handle.setPointerCapture?.(e.pointerId);
    handle.addEventListener('pointermove', this.onDragMove);
    handle.addEventListener('pointerup', this.onDragEnd);
    handle.addEventListener('pointercancel', this.onDragCancel);
  }

  private readonly onDragMove = (e: PointerEvent): void => {
    const drag = this.drag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.active) {
      if (Math.abs(e.clientY - drag.startY) < PACK_DRAG_START_DISTANCE_PX) return;
      drag.active = true;
      drag.item.classList.add(DRAGGING_CLASS);
      byId('packs-levels-list')?.classList.add(LIST_DRAGGING_CLASS);
    }
    e.preventDefault();
    this.dragPointerY = e.clientY;
    this.updateDropTarget(drag);
    this.ensureAutoScroll();
  };

  /** Finds the slot under the pointer and draws the drop line there. */
  private updateDropTarget(drag: DragState): void {
    const rows = this.levelRowElements();
    const slot = dropSlotAt(
      this.dragPointerY,
      rows.map((el) => {
        const box = el.getBoundingClientRect();
        return box.top + box.height / 2;
      })
    );
    drag.targetIndex = dropTargetIndex(drag.fromIndex, slot);
    this.showDropIndicator(rows, slot, drag.targetIndex !== drag.fromIndex);
  }

  private readonly onDragEnd = (e: PointerEvent): void => {
    const drag = this.drag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    this.endDrag();
    if (drag.active && drag.targetIndex !== drag.fromIndex) {
      const to = drag.targetIndex;
      void this.moveLevel(drag.packId, drag.levelId, to, DRAG_FOCUS_ACTION, () =>
        ConfigRegistry.moveLevelToIndex(drag.packId, drag.levelId, to)
      );
    }
  };

  private readonly onDragCancel = (e: PointerEvent): void => {
    if (this.drag && e.pointerId === this.drag.pointerId) this.endDrag();
  };

  /** Ends the drag in flight, if any, without moving anything. */
  private endDrag(): void {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    if (this.scrollFrame !== null && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(this.scrollFrame);
    this.scrollFrame = null;
    drag.handle.removeEventListener('pointermove', this.onDragMove);
    drag.handle.removeEventListener('pointerup', this.onDragEnd);
    drag.handle.removeEventListener('pointercancel', this.onDragCancel);
    if (drag.handle.hasPointerCapture?.(drag.pointerId)) drag.handle.releasePointerCapture(drag.pointerId);
    drag.item.classList.remove(DRAGGING_CLASS);
    byId('packs-levels-list')?.classList.remove(LIST_DRAGGING_CLASS);
    this.showDropIndicator(this.levelRowElements(), 0, false);
    const pending = this.renderPending;
    this.renderPending = null;
    if (pending) this.render(pending.focusKey);
  }

  private levelRowElements(): HTMLElement[] {
    return Array.from(document.querySelectorAll<HTMLElement>('#packs-levels-list > .packs-level'));
  }

  /** Draws the drop line before the row at `slot`, or after the last row when the slot is past it. */
  private showDropIndicator(rows: readonly HTMLElement[], slot: number, visible: boolean): void {
    for (const row of rows) row.classList.remove(DROP_BEFORE_CLASS, DROP_AFTER_CLASS);
    if (!visible || rows.length === 0) return;
    if (slot < rows.length) rows[slot].classList.add(DROP_BEFORE_CLASS);
    else rows[rows.length - 1].classList.add(DROP_AFTER_CLASS);
  }

  /** The nearest ancestor of the levels list that actually scrolls: the layout on narrow screens, else the detail column. */
  private dragScroller(): HTMLElement | null {
    let el = byId('packs-levels-list')?.parentElement ?? null;
    while (el && el !== document.body) {
      const overflow = getComputedStyle(el).overflowY;
      if ((overflow === 'auto' || overflow === 'scroll') && el.scrollHeight > el.clientHeight) return el;
      el = el.parentElement;
    }
    return byId('packs-detail');
  }

  /** Scroll step the pointer's position asks for: up near the top edge, down near the bottom one, else none. */
  private autoScrollStep(scroller: HTMLElement): number {
    const box = scroller.getBoundingClientRect();
    if (this.dragPointerY < box.top + PACK_DRAG_SCROLL_EDGE_PX) return -PACK_DRAG_SCROLL_STEP_PX;
    if (this.dragPointerY > box.bottom - PACK_DRAG_SCROLL_EDGE_PX) return PACK_DRAG_SCROLL_STEP_PX;
    return 0;
  }

  /** Starts the frame loop that keeps scrolling while the pointer rests at an edge. */
  private ensureAutoScroll(): void {
    if (this.scrollFrame !== null || typeof requestAnimationFrame === 'undefined') return;
    this.scrollFrame = requestAnimationFrame(this.autoScrollTick);
  }

  private readonly autoScrollTick = (): void => {
    this.scrollFrame = null;
    const drag = this.drag;
    const scroller = this.dragScroller();
    if (!drag?.active || !scroller) return;
    const step = this.autoScrollStep(scroller);
    if (step === 0) return;
    scroller.scrollTop += step;
    this.updateDropTarget(drag);
    this.ensureAutoScroll();
  };

  private transferPanel(pack: LevelPack, row: LevelRow): HTMLElement {
    const panel = document.createElement('div');
    panel.className = 'packs-transfer';
    const targets = transferTargets(this.libraryRows(), pack.id);
    if (targets.length === 0) {
      const none = document.createElement('p');
      none.className = 'hint-text';
      none.textContent = t('app.packs.manager.transfer.none.label');
      panel.appendChild(none);
      return panel;
    }
    const field = (labelKey: string, control: HTMLSelectElement): HTMLElement => {
      const wrap = document.createElement('label');
      wrap.className = 'packs-transfer-field';
      const text = document.createElement('span');
      text.textContent = t(labelKey);
      wrap.append(text, control);
      return wrap;
    };
    const destination = document.createElement('select');
    destination.className = 'editor-input';
    for (const target of targets) {
      const option = document.createElement('option');
      option.value = target.id;
      option.textContent = target.label;
      destination.appendChild(option);
    }
    const mode = document.createElement('select');
    mode.className = 'editor-input';
    for (const value of [TRANSFER_COPY, TRANSFER_MOVE] as const) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = t(`app.packs.manager.transfer.${value}.label`);
      mode.appendChild(option);
    }
    const apply = document.createElement('button');
    apply.type = 'button';
    apply.className = 'hud-btn small primary';
    apply.disabled = this.busyPackIds.has(pack.id);
    apply.textContent = t('app.packs.manager.transfer.apply.action');
    apply.addEventListener('click', () =>
      void this.transferLevel(pack.id, row.levelId, destination.value, mode.value as TransferMode)
    );
    panel.append(
      field('app.packs.manager.transfer.destination.label', destination),
      field('app.packs.manager.transfer.mode.label', mode),
      apply
    );
    return panel;
  }

  /** Puts focus back on the button a redraw replaced, or on the nearest one still enabled. */
  private restoreFocus(focusKey: string): void {
    if (!focusKey.includes(':')) {
      byId(focusKey)?.focus();
      return;
    }
    if (focusKey.endsWith(`:${DRAG_FOCUS_ACTION}`)) {
      const levelId = focusKey.slice(0, focusKey.lastIndexOf(':'));
      const handle = document.querySelector<HTMLButtonElement>(`[${DRAG_HANDLE_ATTRIBUTE}="${CSS.escape(levelId)}"]`);
      if (handle && !handle.disabled) {
        handle.focus();
        return;
      }
    }
    const find = (key: string): HTMLButtonElement | null =>
      document.querySelector<HTMLButtonElement>(`[${PACK_MANAGER_FOCUS_ATTRIBUTE}="${CSS.escape(key)}"]`);
    const direct = find(focusKey);
    if (direct && !direct.disabled) {
      direct.focus();
      return;
    }
    const levelId = focusKey.slice(0, focusKey.lastIndexOf(':'));
    const sibling = Array.from(
      document.querySelectorAll<HTMLButtonElement>(`#packs-levels-list [${PACK_MANAGER_FOCUS_ATTRIBUTE}^="${CSS.escape(levelId)}:"]`)
    ).find((btn) => !btn.disabled);
    (sibling ?? byId('packs-new-level-btn'))?.focus();
  }

  // -- Actions: packs --------------------------------------------------------------

  private showNewPackForm(): void {
    const form = byId('packs-new-form');
    const input = byId<HTMLInputElement>('packs-new-input');
    form?.classList.remove(HIDDEN_CLASS);
    byId('packs-new-btn')?.setAttribute('aria-expanded', 'true');
    if (input) {
      input.value = '';
      input.removeAttribute('aria-invalid');
      input.focus();
    }
  }

  private hideNewPackForm(): void {
    byId('packs-new-form')?.classList.add(HIDDEN_CLASS);
    byId('packs-new-btn')?.setAttribute('aria-expanded', 'false');
  }

  /** Escape and Cancel: closes the form and gives the focus back to the button that opens it. */
  private cancelNewPackForm(): void {
    this.hideNewPackForm();
    byId('packs-new-btn')?.focus();
  }

  private toggleNewPackForm(): void {
    if (byId('packs-new-form')?.classList.contains(HIDDEN_CLASS)) this.showNewPackForm();
    else this.hideNewPackForm();
  }

  private async createPack(): Promise<void> {
    if (this.creating) return;
    const input = byId<HTMLInputElement>('packs-new-input');
    const name = normalizePackName(input?.value ?? '');
    if (name === '') {
      input?.setAttribute('aria-invalid', 'true');
      input?.focus();
      return;
    }
    const createBtn = byId<HTMLButtonElement>('packs-new-create-btn');
    this.creating = true;
    if (createBtn) createBtn.disabled = true;
    let result: Awaited<ReturnType<typeof ConfigRegistry.createUserPack>>;
    try {
      result = await ConfigRegistry.createUserPack(name);
    } finally {
      this.creating = false;
      if (createBtn) createBtn.disabled = false;
    }
    if (!result.ok || !result.pack) {
      this.host.notify(t('app.packs.manager.toast.failed.label'));
      input?.focus();
      return;
    }
    this.hideNewPackForm();
    this.select(result.pack.id);
    this.transferLevelId = null;
    this.render();
    this.host.libraryChanged({ deletedPackIds: [] });
    this.report(result, t('app.packs.manager.toast.created.label', { name: result.pack.name }));
    byId('packs-new-level-btn')?.focus();
  }

  private async commitRename(): Promise<void> {
    const pack = this.selectedPack();
    const input = byId<HTMLInputElement>('packs-name-input');
    if (!pack || !input || this.renaming) return;
    const name = normalizePackName(input.value);
    if (name === '' || name === normalizePackName(this.host.packDisplayName(pack))) {
      input.value = this.host.packDisplayName(pack);
      return;
    }
    this.renaming = true;
    const renamedId = pack.id;
    try {
      const result = await ConfigRegistry.renamePack(renamedId, name);
      if (!result.ok) {
        // Restore the name of the pack that was renamed, not of whichever pack is selected now.
        const renamed = ConfigRegistry.getEditablePacks().find((p) => p.id === renamedId);
        if (renamed && this.selectedId === renamedId) input.value = this.host.packDisplayName(renamed);
        this.host.notify(t('app.packs.manager.toast.failed.label'));
      } else if (!result.persisted) {
        this.host.notify(t('app.packs.manager.toast.session_only.label'));
      }
    } finally {
      this.renaming = false;
    }
    this.render();
    this.host.libraryChanged({ deletedPackIds: [] });
  }

  /** Limits of the author and description fields; null while the game config is not loaded. */
  private metadataLimits(): PackMetadataLimits | null {
    return (ConfigRegistry.getGame() as { packMetadata?: PackMetadataLimits } | undefined)?.packMetadata ?? null;
  }

  /** The text of a metadata field as it would be stored: cleaned and cut to the configured length. */
  private cleanedMetadata(field: MetadataField, raw: string): string {
    const limits = this.metadataLimits();
    const clean = field === 'author' ? cleanPackAuthor(raw) : cleanPackDescription(raw);
    const max = field === 'author' ? limits?.authorMaxLength : limits?.descriptionMaxLength;
    return (max === undefined ? clean : clean.slice(0, max)).trim();
  }

  /**
   * Stores the author or description field of the selected pack when its text
   * changed. A commit asked for while another is running is queued with its
   * pack and text, so selecting another pack meanwhile cannot redirect it. Only
   * the saved field is reset afterwards: the other one may hold text being typed.
   */
  private async commitMetadata(field: MetadataField, queuedCommit?: QueuedMetadata): Promise<void> {
    const pack = queuedCommit
      ? ConfigRegistry.getEditablePacks().find((p) => p.id === queuedCommit.packId)
      : this.selectedPack();
    const input = byId<HTMLInputElement | HTMLTextAreaElement>(
      field === 'author' ? 'packs-author-input' : 'packs-description-input'
    );
    if (!pack || !input) return;
    const raw = queuedCommit?.raw ?? input.value;
    if (this.metaCommitting) {
      this.queuedMeta.set(queueKey(pack.id, field), { field, packId: pack.id, raw });
      return;
    }
    const text = this.cleanedMetadata(field, raw);
    if (text === (pack[field] ?? '')) {
      if (this.selectedId === pack.id) this.setFieldValue(input, field, pack[field] ?? '', false);
      return;
    }
    this.metaCommitting = true;
    const packId = pack.id;
    try {
      const result = await ConfigRegistry.setPackMetadata(packId, { [field]: text });
      if (!result.ok) {
        const current = ConfigRegistry.getEditablePacks().find((p) => p.id === packId);
        if (current && this.selectedId === packId) input.value = current[field] ?? '';
        this.host.notify(t('app.packs.manager.toast.failed.label'));
      } else if (!result.persisted) {
        this.host.notify(t('app.packs.manager.toast.session_only.label'));
      }
    } finally {
      this.metaCommitting = false;
    }
    this.render();
    const saved = ConfigRegistry.getEditablePacks().find((p) => p.id === packId);
    // The field keeps what the player typed since, but shows the stored form of what was saved.
    if (saved && this.selectedId === packId && this.cleanedMetadata(field, input.value) === text) {
      input.value = saved[field] ?? '';
    }
    // One entry at a time from the live queue: a newer text replaces its entry while an earlier one is stored.
    for (const [key, next] of this.queuedMeta) {
      this.queuedMeta.delete(key);
      await this.commitMetadata(next.field, next);
    }
  }

  private playFrom(packId: string, levelIndex: number): void {
    this.close();
    this.host.playPack(packId, levelIndex);
  }

  /** The pack file; the raw CC2 sources go in only when the player ticked the box of a pack that holds CC2 levels. */
  private async exportJsonWithOptions(pack: LevelPack): Promise<void> {
    const include = byId<HTMLInputElement>('packs-export-cc2-source')?.checked === true && hasCc2Levels(pack.levels);
    this.exportJson(pack, include ? await collectCc2Sources(pack.levels) : undefined);
  }

  private exportJson(pack: LevelPack, cc2Sources?: Readonly<Record<string, string>>): void {
    const name = this.host.packDisplayName(pack);
    const text = ConfigRegistry.exportPackJson(pack.id, name, false, cc2Sources);
    if (text === null) return;
    downloadBlob(new Blob([text], { type: MIME_JSON }), packFileName(name, pack.id));
    this.host.notify(t('app.packs.manager.toast.exported.label', { name }));
  }

  private async deleteSelectedPack(): Promise<void> {
    const pack = this.selectedPack();
    if (!pack || this.busyPackIds.has(pack.id)) return;
    const name = this.host.packDisplayName(pack);
    const answer = await choiceDialog({
      title: t('app.confirm.title.label'),
      message:
        pack.levels.length === 0
          ? t('app.packs.manager.delete_dialog.message_empty.label', { name })
          : t('app.packs.manager.delete_dialog.message.label', { name, count: pack.levels.length }),
      cancelLabel: t('app.confirm.cancel.action'),
      options: [
        ...(pack.levels.length > 0
          ? [
              {
                id: EXPORT_CHOICE_ID,
                label: t('app.packs.manager.delete_dialog.export.action'),
                keepOpen: true,
                onSelect: (): string => {
                  this.exportJson(pack);
                  return t('app.packs.manager.delete_dialog.exported.label');
                }
              }
            ]
          : []),
        { id: DELETE_CHOICE_ID, label: t('app.confirm.delete.action'), primary: true }
      ]
    });
    if (answer !== DELETE_CHOICE_ID) return;
    const nextId = selectionAfterRemoval(this.libraryRows(), pack.id);
    const result = await ConfigRegistry.deletePack(pack.id);
    if (!result.ok) {
      // Nothing was deleted: no follow-up for a pack that is still there.
      this.host.notify(t('app.packs.manager.toast.failed.label'));
      return;
    }
    this.select(nextId);
    this.transferLevelId = null;
    this.render();
    this.host.libraryChanged({ deletedPackIds: [pack.id] });
    this.report(result, t('app.packs.manager.toast.deleted.label', { name }));
    this.initialFocus()?.focus();
  }

  // -- Actions: levels -------------------------------------------------------------

  /**
   * Runs a change to a pack's levels with its row actions disabled, so a second
   * click cannot start a second change on stale data. The redraw that ends it
   * puts focus on `pendingFocus`.
   */
  private async runOp(packId: string, op: () => Promise<void>): Promise<void> {
    if (this.busyPackIds.has(packId)) return;
    this.busyPackIds.add(packId);
    this.pendingFocus = null;
    this.render();
    try {
      await op();
    } finally {
      this.busyPackIds.delete(packId);
      const focus = this.pendingFocus;
      this.pendingFocus = null;
      this.render(focus);
    }
  }

  /**
   * Moves a level to `to` through `change`, then puts focus on the control that
   * started the move (`focus`) and announces the new position.
   */
  private async moveLevel(
    packId: string,
    levelId: string,
    to: number,
    focus: MoveFocus,
    change: () => Promise<PackOperationResult>
  ): Promise<void> {
    const moved = this.selectedPack()?.levels.find((l) => l.id === levelId);
    const title = moved ? this.host.levelTitle(moved) : levelId;
    const count = this.selectedPack()?.levels.length ?? 0;
    await this.runOp(packId, async () => {
      const result = await change();
      if (!result.ok) {
        this.host.notify(t('app.packs.manager.toast.failed.label'));
        return;
      }
      if (!result.persisted) this.host.notify(t('app.packs.manager.toast.session_only.label'));
      this.pendingFocus = `${levelId}:${focus}`;
      this.announce(t('app.packs.manager.level.moved.label', { title, position: to + 1, count }));
      this.host.libraryChanged({ deletedPackIds: [] });
    });
  }

  /** Says something to assistive technology through the manager's live region. */
  private announce(message: string): void {
    const live = byId('packs-live');
    if (!live) return;
    live.textContent = '';
    live.textContent = message;
  }

  private async duplicateLevel(packId: string, levelId: string): Promise<void> {
    await this.runOp(packId, async () => {
      const result = await ConfigRegistry.duplicateLevelInPack(packId, levelId);
      if (!this.report(result, t('app.packs.manager.toast.duplicated.label'))) return;
      this.pendingFocus = `${result.level?.id ?? levelId}:duplicate`;
      this.host.libraryChanged({ deletedPackIds: [] });
    });
  }

  /**
   * Converts a CC3D level to a native Epoxy copy: report, then the pack to save into, then the save, then the
   * offer to open the copy in the editor. Cancel at any step changes nothing, and the original is never written.
   */
  private async convertLevel(pack: LevelPack, row: LevelRow): Promise<void> {
    if (this.busyPackIds.has(pack.id)) return;
    const source = pack.levels.find((level) => level.id === row.levelId);
    if (!source) return;
    let converted: ReturnType<typeof convertCc3dLevel>;
    try {
      converted = convertCc3dLevel(source);
    } catch {
      this.host.notify(t('app.packs.manager.convert.failed.label'));
      return;
    }
    const errors = LevelValidator.validate(converted.level, undefined, { doorOrderSearch: 'deep' })
      .issues.filter((issue) => issue.severity === 'error')
      .map((issue) => formatValidationIssue(issue));
    if (!(await showConvertReport(describeConversion(converted.report, this.host.levelTitle(source), errors)))) return;
    const destination = await this.askConvertDestination();
    if (!destination) return;

    const outcome: { saved: SavedConversion | null } = { saved: null };
    const store = async (): Promise<void> => {
      const saved = await this.saveConverted(converted.level, source, destination);
      if (!saved) {
        this.host.notify(t('app.packs.manager.toast.failed.label'));
        return;
      }
      outcome.saved = saved;
      this.rememberDestination(saved.packId);
      if (!saved.persisted) this.host.notify(t('app.packs.manager.toast.session_only.label'));
      this.pendingFocus = `${row.levelId}:convert`;
      this.host.libraryChanged({ deletedPackIds: [] });
    };
    // The destination pack is the one written, so it is locked; the source stays locked too when it differs.
    const lockId = destination.packId ?? pack.id;
    if (lockId !== pack.id) {
      if (this.busyPackIds.has(lockId)) return;
      await this.runOp(pack.id, () => this.runOp(lockId, store));
    } else {
      await this.runOp(lockId, store);
    }
    if (outcome.saved) await this.offerOpenConverted(outcome.saved);
  }

  /**
   * The editor's "Save into" question: every editable pack, the remembered destination preselected, and the
   * imported-pack confirmation before an imported pack is chosen; null on cancel.
   */
  private async askConvertDestination(): Promise<{ packId: string | null; newPackName: string | null } | null> {
    for (;;) {
      const editable = ConfigRegistry.getEditablePacks();
      const choice = await askSaveInto({
        packs: editable.map((p) => ({ id: p.id, label: this.host.packDisplayName(p), levelCount: p.levels.length })),
        preselectId: pickSaveDestination(editable, this.readRememberedDestination()),
        defaultNewName: t('editor.pack.save_into.default_name.label')
      });
      if (!choice) return null;
      if (choice.kind === 'new') return { packId: null, newPackName: choice.name };
      const target = editable.find((p) => p.id === choice.packId);
      if (needsImportedConfirmation(target, this.confirmedImportedPackIds)) {
        const answer = await choiceDialog({
          title: t('app.confirm.title.label'),
          message: t('editor.pack.confirm_imported.message.label', {
            name: target ? this.host.packDisplayName(target) : choice.packId
          }),
          cancelLabel: t('editor.pack.confirm_imported.again.action'),
          options: [
            {
              id: IMPORTED_MODIFY_CHOICE,
              label: t('editor.pack.confirm_imported.modify.action', {
                name: target ? this.host.packDisplayName(target) : choice.packId
              }),
              primary: true
            }
          ]
        });
        if (answer !== IMPORTED_MODIFY_CHOICE) continue;
        this.confirmedImportedPackIds.add(choice.packId);
      }
      return { packId: choice.packId, newPackName: null };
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

  /** Stores the converted level as a new level of the chosen pack (created first when new); null when it failed. */
  private async saveConverted(
    convertedLevel: CompiledLevel,
    source: CompiledLevel,
    destination: { packId: string | null; newPackName: string | null }
  ): Promise<SavedConversion | null> {
    let packId = destination.packId;
    let persisted = true;
    if (packId === null) {
      const created = await ConfigRegistry.createUserPack(destination.newPackName ?? '');
      if (!created.ok || !created.pack) return null;
      packId = created.pack.id;
      persisted = created.persisted;
    }
    const createdPackId = destination.packId === null ? packId : null;
    const discardCreated = async (): Promise<null> => {
      if (createdPackId !== null) await ConfigRegistry.deletePack(createdPackId);
      return null;
    };
    const target = ConfigRegistry.getAllPacks().find((p) => p.id === packId);
    if (!target) return discardCreated();
    const level: CompiledLevel = {
      ...convertedLevel,
      ...(source.seed !== undefined ? { seed: source.seed } : {}),
      id: ConfigRegistry.newLevelId(convertedLevel),
      customTitle: convertedTitle(this.host.levelTitle(source), ConfigRegistry.getLevelTextLimits().titleMaxLength),
      password: resolveSavedPassword(source.password ?? '', target.levels)
    };
    const result = await ConfigRegistry.saveLevelToPack(packId, level);
    if (!result.ok) return discardCreated();
    const stored = ConfigRegistry.getAllPacks().find((p) => p.id === packId)?.levels[result.index] ?? level;
    return { packId, level: stored, persisted: persisted && result.persisted };
  }

  /** After the save: says where the copy went and offers, never forces, opening it in the editor. */
  private async offerOpenConverted(saved: SavedConversion): Promise<void> {
    const target = ConfigRegistry.getAllPacks().find((p) => p.id === saved.packId);
    const answer = await choiceDialog({
      title: t('app.packs.manager.convert.saved.title.label'),
      message: t('app.packs.manager.convert.saved.message.label', {
        title: this.host.levelTitle(saved.level),
        name: target ? this.host.packDisplayName(target) : saved.packId
      }),
      cancelLabel: t('app.packs.manager.convert.saved.close.action'),
      options: [{ id: CONVERT_OPEN_CHOICE_ID, label: t('app.packs.manager.convert.saved.open.action'), primary: true }]
    });
    if (answer !== CONVERT_OPEN_CHOICE_ID) return;
    if (await this.host.editLevel(saved.packId, saved.level.id)) this.close();
  }

  private toggleTransfer(levelId: string): void {
    this.transferLevelId = this.transferLevelId === levelId ? null : levelId;
    this.render(`${levelId}:transfer`);
  }

  private async transferLevel(
    fromPackId: string,
    levelId: string,
    toPackId: string,
    mode: TransferMode
  ): Promise<void> {
    const destination = ConfigRegistry.getEditablePacks().find((pack) => pack.id === toPackId);
    if (!destination) return;
    const name = this.host.packDisplayName(destination);
    await this.runOp(fromPackId, async () => {
      const result =
        mode === TRANSFER_MOVE
          ? await ConfigRegistry.moveLevelToPack(fromPackId, levelId, toPackId)
          : await ConfigRegistry.copyLevelToPack(fromPackId, levelId, toPackId);
      const key = mode === TRANSFER_MOVE ? 'app.packs.manager.toast.moved.label' : 'app.packs.manager.toast.copied.label';
      if (!this.report(result, t(key, { name }))) return;
      this.transferLevelId = null;
      this.pendingFocus = `${levelId}:transfer`;
      this.host.libraryChanged({ deletedPackIds: [] });
    });
  }

  private async deleteLevel(pack: LevelPack, row: LevelRow): Promise<void> {
    if (this.busyPackIds.has(pack.id)) return;
    const confirmed = await confirmDialog({
      title: t('app.confirm.title.label'),
      message: t('app.packs.manager.delete_level.confirm.label', {
        number: row.number,
        title: row.title,
        name: this.host.packDisplayName(pack)
      }),
      confirmLabel: t('app.confirm.delete.action'),
      cancelLabel: t('app.confirm.cancel.action')
    });
    if (!confirmed) return;
    const neighbour = pack.levels[row.number] ?? pack.levels[row.number - 2];
    await this.runOp(pack.id, async () => {
      const result = await ConfigRegistry.removeLevelFromPack(pack.id, row.levelId);
      if (!this.report(result, t('app.packs.manager.toast.level_deleted.label'))) return;
      this.transferLevelId = null;
      this.pendingFocus = neighbour ? `${neighbour.id}:delete` : 'packs-new-level-btn';
      this.host.libraryChanged({ deletedPackIds: [] });
    });
  }
}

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
 * The autosaved draft of unsaved work: writing it after a pause in the edits, keeping it under this page's own
 * key, telling other pages the page is alive with a Web Lock, and offering the drafts earlier visits left behind.
 */

import { ConfigRegistry } from '../config/ConfigRegistry';
import { isPlayerCharacter, isRuleset, isWinRule, sanitizeStoredLevels } from '../config/ConfigValidation';
import type { CompiledLevel } from '../core/types';
import { t } from '../i18n/I18nManager';
import { choiceDialog } from '../ui/choiceDialog';
import { EDITOR_DRAFT_MAX_CHARS, EDITOR_DRAFT_STORAGE_PREFIX, EDITOR_DRAFT_WRITE_DELAY_MS } from '../ui/uiConstants';
import {
  DRAFT_VERSION,
  type DraftOffer,
  type EditorDraft,
  draftLevelOf,
  draftOffer,
  hydrateDraftLevel,
  levelFingerprint
} from './editorDraft';
import { type DraftWrite, EditorDraftStore } from './editorDraftStore';
import { type EditorDocument, sameDocument } from './editorDocument';
import { documentFromLevel } from './editorLevelIo';
import type { LoadOptions } from './LevelEditor';
import { isEditableRuleset } from './metadataFields';
import { type LoadedTexts, NO_SOURCE, type SaveSource } from './saveTarget';

/** Dialog answers of the draft offer. */
const DRAFT_RESTORE_CHOICE = 'restore';
const DRAFT_DISCARD_CHOICE = 'discard';
/** Base and skipped characters of the fallback tab id, for a browser without crypto.randomUUID. */
const DRAFT_TAB_ID_RADIX = 36;
const DRAFT_TAB_ID_SKIP = 2;

/** A stored draft of an earlier visit, read from its key. */
interface DraftCandidate {
  key: string;
  draft: EditorDraft;
  raw: string;
}

/** What reading a draft key for the offer found. */
type CandidateRead = ({ kind: 'draft' } & DraftCandidate) | { kind: 'invalid'; raw: string } | { kind: 'skip' };

/** The level a draft started from, with the pack and level it is stored as now. */
interface DraftSourceMatch {
  level: CompiledLevel;
  source: SaveSource;
}

/** Random id of a page; it names the page's draft key and its Web Lock. */
export function newDraftTabId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(DRAFT_TAB_ID_RADIX)}${Math.random().toString(DRAFT_TAB_ID_RADIX).slice(DRAFT_TAB_ID_SKIP)}`;
}

/** The names of the Web Locks held on this origin; empty when the browser has no Web Locks. */
export async function heldLockNames(): Promise<Set<string>> {
  const names = new Set<string>();
  try {
    if (typeof navigator === 'undefined' || !navigator.locks || typeof navigator.locks.query !== 'function') return names;
    const snapshot = await navigator.locks.query();
    for (const info of [...(snapshot.held ?? []), ...(snapshot.pending ?? [])]) if (info.name) names.add(info.name);
  } catch {
    // No answer: every draft is offered.
  }
  return names;
}

/** What the draft session gets from the editor. Every member reads the editor's current state when called. */
export interface DraftSessionHost {
  /** True once the editor was disposed. */
  isDisposed(): boolean;
  /** True when the map or its metadata changed since the last load or save. */
  isDirty(): boolean;
  /** True while a pointer stroke is running. */
  isStroking(): boolean;
  /** The document the draft holds: the one the running stroke started from, or the current one. */
  documentToStore(): EditorDocument;
  /** Compiles a document the way the editor exports its own. It may throw. */
  compileDocument(doc: EditorDocument): CompiledLevel;
  /** Where the level being edited is stored. */
  source(): SaveSource;
  /** The id of the level being edited. */
  currentLevelId(): string;
  /** The level as it was loaded or last saved; null when the content was never stored. */
  originalLevel(): CompiledLevel | null;
  /** Writes a line in the editor status bar. */
  setStatusText(text: string): void;
  /** Commits the text typed in the cell hint box. */
  flushCellHint(): void;
  /** Asks what to do with unsaved work; false when the user keeps it. */
  confirmDiscardIfDirty(): Promise<boolean>;
  /** Puts a level in the editor; false when the editor refused it. */
  loadCompiledLevel(level: CompiledLevel, options?: LoadOptions): boolean;
  /** Pushes the current document on the undo history. */
  pushHistory(): void;
  /** Puts a document in place of the current one. */
  restoreDocument(doc: EditorDocument): void;
  /** The title a level is shown with in the editor. */
  resolveLevelTitle(level: CompiledLevel): string;
}

/** The autosaved draft of one editor page. Every page writes and deletes only its own key. */
export class DraftSession {
  private readonly draftStore = new EditorDraftStore(EDITOR_DRAFT_MAX_CHARS);
  private draftOffered = false;
  private draftTimer: ReturnType<typeof setTimeout> | null = null;
  /** True after a failed or oversized write was reported, until a write succeeds. */
  private draftProblemReported = false;
  /** Drafts of earlier visits found at startup and not yet answered or removed. */
  private readonly waitingDraftKeys = new Set<string>();
  /** A restored draft whose own copy could not be written yet: removed once a write succeeds. */
  private adoptedDraft: { key: string; raw: string } | null = null;
  /** Releases this page's Web Lock; null when the browser has no Web Locks or the lock is not held yet. */
  private releaseDraftLock: (() => void) | null = null;
  /** The fingerprint of the original level, computed once per level it is for. */
  private baseHashCache: { level: CompiledLevel | null; hash: string } | null = null;

  /**
   * @param host what the session reads from the editor
   * @param tabId random id of this page; it names the page's draft key and its Web Lock
   * @param liveKeys keys whose Web Lock is held by a living page: those drafts are not abandoned, so they are not offered
   */
  public constructor(
    private readonly host: DraftSessionHost,
    private readonly tabId: string,
    private readonly liveKeys: () => Promise<Set<string>>
  ) {}

  private draftKeyPrefix(): string {
    return ConfigRegistry.getStorageKey(EDITOR_DRAFT_STORAGE_PREFIX);
  }

  /** The only key this page writes or deletes. */
  private ownDraftKey(): string {
    return ConfigRegistry.getStorageKey(`${EDITOR_DRAFT_STORAGE_PREFIX}${this.tabId}`);
  }

  /**
   * Holds a Web Lock named after the own key for the life of the page, so other pages see the draft as live.
   * A held Web Lock may make the page ineligible for the back-forward cache (performance only; the pageshow
   * rewrite keeps correctness).
   */
  public holdLock(): void {
    try {
      if (typeof navigator === 'undefined' || !navigator.locks) return;
      const held = new Promise<void>((resolve) => {
        this.releaseDraftLock = resolve;
      });
      void navigator.locks.request(this.ownDraftKey(), () => held).catch(() => undefined);
    } catch {
      // Without the lock every other page offers this page's draft: nothing is lost.
    }
  }

  /** Dirty work is written after a pause in the edits; a clean level removes this page's draft, and only that. */
  public sync(): void {
    if (this.host.isDisposed()) return;
    if (this.host.isDirty()) {
      this.scheduleDraftWrite();
      return;
    }
    this.cancelDraftTimer();
    this.draftStore.remove(this.ownDraftKey());
    if (this.adoptedDraft) {
      const adopted = this.adoptedDraft;
      this.draftStore.removeIfRaw(adopted.key, adopted.raw);
      this.waitingDraftKeys.delete(adopted.key);
      this.adoptedDraft = null;
    }
  }

  private cancelDraftTimer(): void {
    if (this.draftTimer === null) return;
    clearTimeout(this.draftTimer);
    this.draftTimer = null;
  }

  private scheduleDraftWrite(): void {
    this.cancelDraftTimer();
    this.draftTimer = setTimeout(() => {
      this.draftTimer = null;
      // Never in the middle of a stroke: wait for the next pause.
      if (this.host.isStroking()) this.scheduleDraftWrite();
      else this.writeDraft();
    }, EDITOR_DRAFT_WRITE_DELAY_MS);
  }

  /** Writes a pending draft now, when the page is hidden or the editor is left. */
  public flush(): void {
    // Text typed in the cell hint box is committed on blur only: a hidden page may never see that blur.
    this.host.flushCellHint();
    if (this.draftTimer === null) return;
    this.writeDraftNow();
  }

  private writeDraftNow(): DraftWrite | 'skipped' {
    this.cancelDraftTimer();
    return this.writeDraft();
  }

  /** The page is back (or restored from the back-forward cache) while dirty: a draft cleared meanwhile is rewritten. */
  private rewriteMissingDraft(): void {
    if (this.host.isDisposed() || !this.host.isDirty()) return;
    if (this.draftStore.read(this.ownDraftKey()).kind === 'none') this.writeDraftNow();
  }

  private baseHash(): string {
    const original = this.host.originalLevel();
    if (original === null) return '';
    if (this.baseHashCache?.level !== original) this.baseHashCache = { level: original, hash: levelFingerprint(original) };
    return this.baseHashCache.hash;
  }

  private writeDraft(): DraftWrite | 'skipped' {
    if (!this.host.isDirty() || this.host.isDisposed()) return 'skipped';
    let level: CompiledLevel;
    try {
      // Mid-stroke (the page is hidden while a stroke runs) the draft holds the document the stroke started from.
      level = draftLevelOf(this.host.compileDocument(this.host.documentToStore()));
    } catch {
      this.reportDraftProblem('editor.draft.status.export_failed.label');
      return 'failed';
    }
    const outcome = this.draftStore.write(this.ownDraftKey(), {
      v: DRAFT_VERSION,
      tabId: this.tabId,
      writtenAt: Date.now(),
      source: { ...this.host.source() },
      currentLevelId: this.host.currentLevelId(),
      baseHash: this.baseHash(),
      level
    });
    if (outcome === 'written') {
      this.draftProblemReported = false;
      if (this.adoptedDraft) {
        this.draftStore.removeIfRaw(this.adoptedDraft.key, this.adoptedDraft.raw);
        this.waitingDraftKeys.delete(this.adoptedDraft.key);
        this.adoptedDraft = null;
      }
      return outcome;
    }
    this.reportDraftProblem(outcome === 'too_large' ? 'editor.draft.status.too_large.label' : 'editor.draft.status.write_failed.label');
    return outcome;
  }

  /** One message per run of failures; editing goes on without a draft, and no other draft is touched. */
  private reportDraftProblem(key: string): void {
    if (this.draftProblemReported) return;
    this.draftProblemReported = true;
    const others = this.waitingDraftKeys.size > 0 ? ` ${t('editor.draft.status.others_waiting.label')}` : '';
    this.host.setStatusText(`${t(key)}${others}`);
  }

  /** Listens to the page events that write, rewrite or clear the draft, until the signal aborts. */
  public bind(signal: AbortSignal): void {
    window.addEventListener('pagehide', () => this.flush(), { signal });
    window.addEventListener('pageshow', () => this.rewriteMissingDraft(), { signal });
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState === 'hidden') this.flush();
        else this.rewriteMissingDraft();
      },
      { signal }
    );
    window.addEventListener('storage', (event) => this.onDraftStorage(event), { signal });
  }

  /** Stops the pending write and releases the Web Lock: the editor is no longer in use. */
  public dispose(): void {
    this.cancelDraftTimer();
    this.releaseDraftLock?.();
    this.releaseDraftLock = null;
  }

  /**
   * Another tab (or the player) removed this page's draft key, or cleared the whole storage, while this page
   * has unsaved work: the draft is rewritten at once. Other pages' keys are none of this page's business.
   */
  private onDraftStorage(event: StorageEvent): void {
    if (this.host.isDisposed() || !this.host.isDirty()) return;
    const cleared = event.key === null;
    if (!cleared && (event.key !== this.ownDraftKey() || event.newValue !== null)) return;
    this.writeDraftNow();
  }

  /**
   * Offers the work earlier visits left, once per page: called the first time the editor view is shown, after
   * it took the engine's level. Each draft is Restored, Discarded, or left for later (which stops the queue).
   */
  public async offerOnce(): Promise<void> {
    if (this.draftOffered) return;
    this.draftOffered = true;
    const keys = this.draftStore.listKeys(this.draftKeyPrefix()).filter((key) => key !== this.ownDraftKey());
    if (keys.length === 0) return;
    let live: Set<string>;
    try {
      live = await this.liveKeys();
    } catch {
      live = new Set();
    }
    // Everything is read before anything is removed.
    const candidates: DraftCandidate[] = [];
    let invalid = false;
    for (const key of keys) {
      if (live.has(key)) continue;
      const read = this.readCandidate(key);
      if (read.kind === 'draft') candidates.push(read);
      else if (read.kind === 'invalid') {
        this.draftStore.removeIfRaw(key, read.raw);
        invalid = true;
      }
    }
    candidates.sort((a, b) => b.draft.writtenAt - a.draft.writtenAt || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    this.waitingDraftKeys.clear();
    for (const candidate of candidates) this.waitingDraftKeys.add(candidate.key);
    const result = await this.walkDraftQueue(candidates);
    if ((invalid || result.invalid) && !result.restored) this.host.setStatusText(t('editor.draft.status.invalid.label'));
  }

  /** Reads a draft key for the offer: a text that is not a draft of this key's page is unreadable; other versions are left alone. */
  private readCandidate(key: string): CandidateRead {
    const found = this.draftStore.read(key);
    if (found.kind === 'invalid') return { kind: 'invalid', raw: found.raw };
    if (found.kind !== 'draft') return { kind: 'skip' };
    if (found.draft.tabId !== key.slice(this.draftKeyPrefix().length)) return { kind: 'invalid', raw: found.raw };
    return { kind: 'draft', key, draft: found.draft, raw: found.raw };
  }

  /** Removes a draft the player is done with, only while its key still holds the text that was read. */
  private dropDraft(key: string, raw: string): void {
    this.draftStore.removeIfRaw(key, raw);
    this.waitingDraftKeys.delete(key);
  }

  /** Walks the drafts newest first. "Later" and a restore stop the walk. */
  private async walkDraftQueue(candidates: readonly DraftCandidate[]): Promise<{ restored: boolean; invalid: boolean }> {
    let invalid = false;
    for (const candidate of candidates) {
      // The key may have gone, or changed, since it was listed (another page answered it).
      const read = this.readCandidate(candidate.key);
      if (read.kind === 'invalid') {
        this.dropDraft(candidate.key, read.raw);
        invalid = true;
        continue;
      }
      if (read.kind !== 'draft') {
        this.waitingDraftKeys.delete(candidate.key);
        continue;
      }
      const { key, draft, raw } = read;
      const level = this.validatedDraftLevel(draft);
      if (!level) {
        this.dropDraft(key, raw);
        invalid = true;
        continue;
      }
      const found = this.findDraftSource(draft);
      let offer = draftOffer(draft, found?.level);
      if (offer !== 'identical' && found && this.sameAsSource(level, found.level)) offer = 'identical';
      if (offer === 'identical') {
        this.dropDraft(key, raw);
        continue;
      }
      const choice = await this.askAboutDraft(level, offer);
      if (choice === DRAFT_DISCARD_CHOICE) {
        this.dropDraft(key, raw);
        continue;
      }
      if (choice !== DRAFT_RESTORE_CHOICE) return { restored: false, invalid };
      // Work the player started before answering is not thrown away without asking; refusing is "later".
      if (!(await this.host.confirmDiscardIfDirty())) return { restored: false, invalid };
      if (!this.applyDraft(draft, level, found)) {
        this.dropDraft(key, raw);
        invalid = true;
        continue;
      }
      this.host.setStatusText(t('editor.draft.status.restored.label'));
      // Written under this page's own key at once, so a crash right after still finds it.
      const outcome = this.writeDraftNow();
      if (outcome === 'written' || outcome === 'skipped') this.dropDraft(key, raw);
      else this.adoptedDraft = { key, raw };
      return { restored: true, invalid };
    }
    return { restored: false, invalid };
  }

  /**
   * The level a draft started from. The pack it names first; when that pack no longer holds the level,
   * the level is looked up by id in every pack (ids are unique), since it may have been moved.
   */
  private findDraftSource(draft: EditorDraft): DraftSourceMatch | undefined {
    const { packId, levelId } = draft.source;
    if (levelId === null) return undefined;
    const packs = ConfigRegistry.getAllPacks();
    const named = packId === null ? undefined : packs.find((pack) => pack.id === packId)?.levels.find((lvl) => lvl.id === levelId);
    if (named) return { level: named, source: { packId, levelId } };
    for (const pack of packs) {
      const level = pack.levels.find((lvl) => lvl.id === levelId);
      if (level) return { level, source: { packId: pack.id, levelId } };
    }
    return undefined;
  }

  /** True when both levels make the same editor document (the stored form of a level can differ in layout only). */
  private sameAsSource(level: CompiledLevel, sourceLevel: CompiledLevel): boolean {
    return sameDocument(documentFromLevel(level, this.draftTexts(level)), documentFromLevel(sourceLevel, this.draftTexts(sourceLevel)));
  }

  /** The draft's level when it passes the checks a stored level passes and the editor can hold it. */
  private validatedDraftLevel(draft: EditorDraft): CompiledLevel | null {
    // An unknown rule is refused here: the sanitizer below would drop it and restore the level as Epoxy.
    const raw = draft.level as unknown as Record<string, unknown>;
    if (raw.ruleset !== undefined && !isRuleset(raw.ruleset)) return null;
    if (raw.winRule !== undefined && !isWinRule(raw.winRule)) return null;
    if (raw.character !== undefined && !isPlayerCharacter(raw.character)) return null;
    try {
      const [valid] = sanitizeStoredLevels(
        [hydrateDraftLevel(draft.level)],
        ConfigRegistry.getLevelSizeBounds(),
        ConfigRegistry.getLevelTextLimits()
      );
      return valid && isEditableRuleset(valid.ruleset) ? valid : null;
    } catch {
      return null;
    }
  }

  private draftOfferMessage(offer: DraftOffer, title: string): string {
    if (offer === 'conflict') return t('editor.draft.offer.conflict.label', { title });
    if (offer === 'orphan') return t('editor.draft.offer.orphan.label', { title });
    return t('editor.draft.offer.restore.label', { title });
  }

  private askAboutDraft(level: CompiledLevel, offer: DraftOffer): Promise<string | null> {
    return choiceDialog({
      title: t('editor.draft.offer.title.label'),
      message: this.draftOfferMessage(offer, level.customTitle || level.id),
      cancelLabel: t('editor.draft.offer.later.action'),
      options: [
        { id: DRAFT_RESTORE_CHOICE, label: t('editor.draft.offer.restore.action'), primary: true },
        { id: DRAFT_DISCARD_CHOICE, label: t('editor.draft.offer.discard.action') }
      ]
    });
  }

  /**
   * Puts the draft in the editor. On top of its source, the clean source is the first undo step, so undo
   * returns to the stored version; a level with no source opens as unsaved work in the pack it came from.
   */
  private applyDraft(draft: EditorDraft, level: CompiledLevel, found: DraftSourceMatch | undefined): boolean {
    if (found && this.host.loadCompiledLevel(found.level, { source: found.source })) {
      this.host.pushHistory();
      // Dirty only when the draft differs from the source: restoreDocument decides.
      this.host.restoreDocument(documentFromLevel(level, this.draftTexts(level)));
      return true;
    }
    // No source, or the source cannot be edited: the draft opens as new unsaved work.
    const packExists = ConfigRegistry.getAllPacks().some((pack) => pack.id === draft.source.packId);
    const source: SaveSource = packExists ? { packId: draft.source.packId, levelId: null } : NO_SOURCE;
    return this.host.loadCompiledLevel(level, { source, dirty: true });
  }

  private draftTexts(level: CompiledLevel): LoadedTexts {
    return { title: this.host.resolveLevelTitle(level), hint: level.customHint || (level.hintKey ? t(level.hintKey) : '') };
  }
}

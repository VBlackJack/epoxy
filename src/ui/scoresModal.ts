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
import { isForeignAuthoringEnabled } from '../config/featureFlags';
import { datRefusalReason } from '../formats/DatCodec';
import type { CompiledLevel, TimedMove } from '../core/types';
import { hasNoTimedWin, type StoredHighScore } from '../storage/persistedState';
import { chapterOfLevel, groupLevelsByChapter, renderChapterView } from './campaignChapters';
import { cc2CoverageBadge } from './cc2Display';
import { appendFidelityBadgeLater } from './cc3dFidelityBadge';
import { isTimedLevel } from './levelFeedback';
import { medalIconKey, MedalTier } from './medals';
import { preferredScrollBehavior } from './motion';
import { packUsesPasswords } from './packPasswords';
import { foldForSearch } from './searchFold';
import { byId } from './domLookup';

/** The Levels modal: the table of levels with their records, its search and filter, and the play and replay buttons. */

/** Which levels the Levels table lists. */
type ScoresFilter = 'all' | 'unsolved' | 'completed';

/** What the Levels modal asks of the shell; every member is read when the modal acts. */
export interface ScoresModalHost {
  /** The high score records by level id, as they are now. */
  records(): Record<string, StoredHighScore>;
  currentLevelIndex(): number;
  resolveLevelTitle(level: CompiledLevel): string;
  isRemovablePackId(packId: string): boolean;
  updateManagerButton(): void;
  /** Opens the Levels modal, refreshed and with the search field focused. */
  openModal(): void;
  closeModal(): void;
  /** Closes the Levels modal on a click on its backdrop. */
  bindBackdropClose(): void;
  switchMode(mode: 'play' | 'editor'): void;
  startLevelByIndex(index: number, announce?: boolean): void;
  /** `untimed`: the moves were recorded with the time limit off. */
  startReplay(moves: TimedMove[], untimed: boolean): void;
  storedReplayFor(level: CompiledLevel): TimedMove[] | null;
  /** The stored replay of a level, repaired first when it misses its last move. */
  repairedReplayFor(level: CompiledLevel): TimedMove[] | null;
  getMedalTierFor(timeRemaining: number, timeLimit: number): MedalTier | null;
}

/** A cell of the Levels table with the title and, for a level imported from CC2 or converted from CC3D, its coverage or fidelity badge. */
export function levelTitleCell(title: string, level: CompiledLevel): HTMLTableCellElement {
  const td = document.createElement('td');
  td.textContent = title;
  const badge = cc2CoverageBadge(level);
  if (badge) td.append(' ', badge);
  appendFidelityBadgeLater(td, level);
  return td;
}

/** Translated medal text, empty when the level is untimed and earns no medal. */
export function medalText(tier: MedalTier | null, keyOf: (tier: MedalTier) => string): string {
  return tier ? t(keyOf(tier)) : '';
}

/** The check mark of a solved level, with its text for screen readers. */
function solvedMark(): HTMLElement {
  const mark = document.createElement('span');
  mark.className = 'scores-solved';
  const glyph = document.createElement('span');
  glyph.setAttribute('aria-hidden', 'true');
  glyph.textContent = '\u2713';
  const text = document.createElement('span');
  text.className = 'sr-only';
  text.textContent = t('hud.scores_modal.solved.label');
  mark.append(glyph, text);
  return mark;
}

export class ScoresModal {
  private filterMode: ScoresFilter = 'all';
  private searchQuery: string = '';
  /** Chapters stay open while a search or filter is active, so no match hides in a closed one. */
  private chaptersForcedOpen = false;
  /** How many levels the last populate left visible. */
  private shownCount = 0;
  /** Index of the first listed level that can be entered, -1 when none is listed. */
  private firstMatch = -1;

  constructor(private readonly host: ScoresModalHost) {}

  bind(): void {
    for (const id of ['btn-levels-modal', 'btn-mobile-levels']) {
      byId(id)?.addEventListener('click', () => {
        this.host.openModal();
      });
    }
    byId('scores-close-btn')?.addEventListener('click', () => {
      this.host.closeModal();
    });
    this.host.bindBackdropClose();

    const scoresSearchInput = byId<HTMLInputElement>('scores-search-input');
    scoresSearchInput?.addEventListener('input', () => {
      this.searchQuery = foldForSearch(scoresSearchInput.value);
      this.populate(false);
      this.announceShown();
    });

    scoresSearchInput?.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      // Also keeps the key from reaching the button that gets the focus back.
      e.preventDefault();
      if (this.searchQuery && this.firstMatch >= 0) this.play(this.firstMatch);
    });

    const filterBtns = document.querySelectorAll<HTMLButtonElement>('.scores-filter-pills button');
    filterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const filter = btn.getAttribute('data-filter') as ScoresFilter | null;
        if (!filter) return;
        this.filterMode = filter;
        filterBtns.forEach((b) => {
          b.classList.toggle('active', b === btn);
          b.setAttribute('aria-pressed', String(b === btn));
        });
        this.populate(false);
        this.announceShown();
      });
    });
  }

  /** Forgets the search once a level starts, so that the next opening takes a new one. */
  private clearSearch(): void {
    const input = byId<HTMLInputElement>('scores-search-input');
    if (input) input.value = '';
    this.searchQuery = '';
  }

  private play(index: number): void {
    this.clearSearch();
    this.host.closeModal();
    this.host.switchMode('play');
    this.host.startLevelByIndex(index);
  }

  populate(scrollToActive: boolean = false): void {
    const tbody = byId('scores-table-body');
    const progressEl = byId('scores-progress-summary');
    if (!tbody) return;
    tbody.innerHTML = '';

    byId('btn-delete-pack')?.classList.toggle(
      'hidden',
      !this.host.isRemovablePackId(ConfigRegistry.getActivePackId())
    );
    this.host.updateManagerButton();

    const levels = ConfigRegistry.getLevels();
    const showCodes = packUsesPasswords(levels);
    byId('scores-col-code')?.classList.toggle('hidden', !showCodes);
    // A pack with no timed level has no best time to show.
    const showTimes = levels.some((lvl) => isTimedLevel(lvl.timeLimitSeconds));
    byId('scores-col-time')?.classList.toggle('hidden', !showTimes);
    const exportBtn = byId<HTMLButtonElement>('btn-export-pack-ccl');
    if (exportBtn) {
      exportBtn.classList.toggle('hidden', !isForeignAuthoringEnabled());
      const exportable = levels.some((lvl) => datRefusalReason(lvl) === null);
      exportBtn.disabled = !exportable;
      if (exportable) exportBtn.removeAttribute('title');
      else exportBtn.title = t('app.export.none_exportable.label');
    }
    const completedCount = levels.filter((lvl) => Boolean(this.host.records()[lvl.id])).length;
    if (progressEl) {
      progressEl.textContent = t('hud.scores_modal.progress.label', {
        completed: completedCount,
        total: levels.length
      });
    }

    let activeRowEl: HTMLTableRowElement | null = null;

    const isShown = (lvl: CompiledLevel): boolean => {
      const rec = this.host.records()[lvl.id];
      if (this.filterMode === 'unsolved' && rec) return false;
      if (this.filterMode === 'completed' && !rec) return false;
      if (!this.searchQuery) return true;
      const hay = foldForSearch(`${lvl.number} ${this.host.resolveLevelTitle(lvl)} ${showCodes ? lvl.password : ''}`);
      return hay.includes(this.searchQuery);
    };

    this.shownCount = levels.filter((lvl) => isShown(lvl)).length;
    this.firstMatch = levels.findIndex((lvl) => isShown(lvl) && !lvl.missingStart);
    const filtering = this.filterMode !== 'all' || this.searchQuery !== '';
    byId('scores-empty')?.classList.toggle('hidden', !(filtering && this.shownCount === 0));
    if (scrollToActive) this.clearAnnouncement();

    const buildRow = (lvl: CompiledLevel, idx: number): HTMLTableRowElement => {
      const rec = this.host.records()[lvl.id];
      const title = this.host.resolveLevelTitle(lvl);
      const tr = document.createElement('tr');
      if (idx === this.host.currentLevelIndex()) {
        tr.classList.add('current-level-row');
        tr.setAttribute('aria-current', 'true');
        activeRowEl = tr;
      }

      const cell = (text: string, className?: string): HTMLTableCellElement => {
        const td = document.createElement('td');
        td.textContent = text;
        if (className) td.className = className;
        return td;
      };
      const noRecord = '-';

      const timeText =
        rec && isTimedLevel(lvl.timeLimitSeconds) && !hasNoTimedWin(rec)
          ? t('hud.scores_modal.best_time_cell.label', {
              medal: medalText(this.host.getMedalTierFor(rec.bestTimeRemaining, lvl.timeLimitSeconds), medalIconKey),
              seconds: rec.bestTimeRemaining
            }).trim()
          : noRecord;

      const tdAction = document.createElement('td');
      tdAction.appendChild(
        this.createScoresButton('hud-btn small primary', 'hud.scores_modal.play_btn.action', () => this.play(idx))
      );

      const replay = rec?.replayTimedMoves;
      if (replay && replay.length > 0) {
        const replayBtn = this.createScoresButton(
          'hud-btn small scores-replay-btn',
          'hud.scores_modal.replay_btn.action',
          () => {
            this.clearSearch();
            this.host.closeModal();
            this.host.switchMode('play');
            this.host.startLevelByIndex(idx, false);
            const moves = this.host.repairedReplayFor(lvl) ?? replay;
            // Read after the repair, which reads the table again.
            this.host.startReplay(moves, this.host.records()[lvl.id]?.replayUntimed === true);
          }
        );
        if (!this.host.storedReplayFor(lvl)) {
          // Recorded on another engine or rules version: the score stays, the replay is kept but not played.
          const reasonId = `scores-replay-reason-${idx}`;
          const reason = document.createElement('span');
          reason.id = reasonId;
          reason.className = 'scores-replay-reason';
          reason.textContent = t('hud.scores_modal.replay_btn.unavailable.label');
          replayBtn.setAttribute('aria-disabled', 'true');
          replayBtn.setAttribute('aria-describedby', reasonId);
          replayBtn.title = reason.textContent;
          replayBtn.classList.add('disabled');
          replayBtn.addEventListener('click', (e) => e.stopImmediatePropagation(), { capture: true });
          tdAction.append(replayBtn, reason);
        } else {
          tdAction.appendChild(replayBtn);
        }
      }

      const codeCell = cell(lvl.password, 'code-cell');
      codeCell.classList.toggle('hidden', !showCodes);
      const timeCell = cell(timeText);
      timeCell.classList.toggle('hidden', !showTimes);
      const numberCell = cell(String(lvl.number));
      if (rec) numberCell.append(solvedMark());
      tr.addEventListener('click', (e) => {
        // Controls and the text of an unavailable replay keep their clicks, and a drag that selected a code is not a click.
        const target = e.target as Element;
        if (target.closest('button, a, input, .scores-replay-reason')) return;
        if (window.getSelection()?.toString()) return;
        this.play(idx);
      });
      tr.append(
        numberCell,
        levelTitleCell(title, lvl),
        codeCell,
        timeCell,
        cell(rec ? String(rec.minSteps) : noRecord),
        tdAction
      );
      return tr;
    };

    // The packs with chapters (the Epoxy campaign and the pilot) list their levels under them; every other pack stays a flat list.
    const chapters = ConfigRegistry.getActivePackChapters();
    const chapterHost = byId('scores-chapters');
    const chapterStrip = byId('scores-chapter-strip');
    const chapterMode =
      chapters.length > 0 &&
      chapterHost !== null &&
      chapterStrip !== null;
    byId('scores-table')?.classList.toggle('hidden', chapterMode);
    chapterHost?.classList.toggle('hidden', !chapterMode);
    chapterStrip?.classList.toggle('hidden', !chapterMode);
    if (chapterMode && chapterHost && chapterStrip) {
      const wasForcedOpen = this.chaptersForcedOpen;
      this.chaptersForcedOpen = filtering;
      renderChapterView({
        host: chapterHost,
        strip: chapterStrip,
        tableHead: document.querySelector<HTMLTableSectionElement>('#scores-table thead'),
        groups: groupLevelsByChapter(levels, chapters, (lvl) => Boolean(this.host.records()[lvl.id]), isShown),
        buildRow: ({ level, index }) => buildRow(level, index),
        currentChapterId: chapterOfLevel(chapters, levels[this.host.currentLevelIndex()]?.id ?? '')?.id,
        openAll: filtering,
        keepState: !scrollToActive && !wasForcedOpen
      });
    } else {
      levels.forEach((lvl, idx) => {
        if (isShown(lvl)) tbody.appendChild(buildRow(lvl, idx));
      });
    }

    if (scrollToActive && activeRowEl) {
      requestAnimationFrame(() => {
        (activeRowEl as HTMLTableRowElement).scrollIntoView({
          block: 'center',
          behavior: preferredScrollBehavior()
        });
      });
    }
  }

  /** Tells a screen reader how many levels a search or filter change left; the modal opening says nothing. */
  private announceShown(): void {
    const live = byId('scores-live');
    if (live) live.textContent = t('hud.scores_modal.shown_count.label', { count: this.shownCount });
  }

  private clearAnnouncement(): void {
    const live = byId('scores-live');
    if (live) live.textContent = '';
  }

  private createScoresButton(className: string, labelKey: string, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.textContent = t(labelKey);
    btn.addEventListener('click', onClick);
    return btn;
  }
}

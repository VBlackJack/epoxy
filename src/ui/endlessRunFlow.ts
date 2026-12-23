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
import { ConfigBundle, ConfigRegistry } from '../config/ConfigRegistry';
import { BUILTIN_PACK_IDS } from '../config/constants';
import { GENERATOR_VERSION, ProceduralGenerator } from '../core/ProceduralGenerator';
import type { CompiledLevel } from '../core/types';
import { EndlessGenerator, EndlessWorkerLike } from './endlessGenerator';
import {
  copyTextToClipboard,
  EndlessProgress,
  parseSeedInput,
  parseStartLevelInput,
  readStoredEndlessProgress,
  readStoredSeed,
  recordReachedLevel,
  SEED_MAX_VALUE,
  suggestStartLevel
} from './proceduralPack';
import {
  contentKeyOf,
  readSavedRun,
  SAVED_RUN_KEY_SUFFIX,
  SavedEndlessRun,
  serializeSavedRun
} from './endlessSavedRun';
import { isDialogOpen, whenNoDialogOpen } from './dialog';
import { byId } from './domLookup';

/** The endless run: its dialog, its generator, the levels built so far and the resume point. */

/** Id prefixes of the procedural seed boxes: the header one and its drawer copy. */
const SEED_BOX_ID_PREFIXES = ['procedural', 'drawer'] as const;
export const SEED_COPY_BUTTON_IDS: Record<(typeof SEED_BOX_ID_PREFIXES)[number], string> = {
  procedural: 'btn-copy-seed',
  drawer: 'btn-drawer-copy-seed'
};

/** What the endless run asks of the shell; every member is read when the run acts. */
export interface EndlessRunFlowHost {
  /** Index of the level on screen in the pack being played. */
  currentLevelIndex(): number;
  showStatus(message: string): void;
  noteStorageFailure(): void;
  /** Opens the endless dialog, with the given control focused. */
  openModal(initialFocus: HTMLElement | null): void;
  closeModal(): void;
  bindBackdropClose(): void;
  refreshPackSelector(): void;
  /** Syncs the editor with the packs, when the editor was built. */
  refreshEditorContext(): void;
  switchMode(mode: 'play' | 'editor'): void;
  startLevelByIndex(index: number): void;
  /** False while the editor is on screen. */
  isPlayMode(): boolean;
  /** True while the game on screen is paused or the page hidden. */
  isOnHold?(): boolean;
  /** Pauses the level on screen. */
  pause?(): void;
  /** The configs the page loaded, for the generator worker. */
  captureConfigBundle(): ConfigBundle;
  /** Total score of the engine, as the HUD shows it. */
  totalScore(): number;
  restoreTotalScore(total: number): void;
}

export class EndlessRunFlow {
  constructor(private readonly host: EndlessRunFlowHost) {}

  private generatingPack = false;
  /** Seed of the procedural pack currently loaded, null before any generation. */
  private proceduralSeed: number | null = null;
  /** Last seed used this session, mirrored to localStorage. */
  private lastProceduralSeed: number | null = null;
  /** Levels generated so far for the endless run, in play order; the procedural pack grows with it. */
  private endlessLevels: CompiledLevel[] = [];
  /** Seed and highest level reached of the last endless run, mirrored to localStorage. */
  private endlessProgress: EndlessProgress | null = null;
  private endlessGenerator: EndlessGenerator | null = null;
  /** Bumped by every new run so late answers of an earlier run are dropped. */
  private endlessRun = 0;
  /** Number of the level being prefetched, null when none is. */
  private endlessFetching: number | null = null;
  /** The player asked for a level that is not built yet and waits for it. */
  private endlessWaiting = false;
  /** The player edited the start level field by hand, so a seed change no longer overwrites it. */
  private startLevelTouched = false;

  private loadLastProceduralSeed(): number | null {
    try {
      const key = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.lastProceduralSeedKey);
      return readStoredSeed(localStorage.getItem(key));
    } catch {
      // Storage blocked: the in-memory value still works for this session.
      return null;
    }
  }

  private rememberProceduralSeed(seed: number): void {
    this.lastProceduralSeed = seed;
    try {
      const key = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.lastProceduralSeedKey);
      localStorage.setItem(key, String(seed));
    } catch {
      // Storage blocked: keep the in-memory value only.
    }
  }

  /** Seed field placeholder: mentions the last seed used when there is one. */
  private proceduralSeedPlaceholder(): string {
    return this.lastProceduralSeed === null
      ? t('app.packs.procedural_dialog.seed_placeholder.label')
      : t('app.packs.procedural_dialog.seed_placeholder_last.label', { seed: this.lastProceduralSeed });
  }

  private loadEndlessProgress(): EndlessProgress | null {
    try {
      const key = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.lastEndlessKey);
      return readStoredEndlessProgress(localStorage.getItem(key));
    } catch {
      // Storage blocked: no run to resume.
      return null;
    }
  }

  private saveEndlessProgress(progress: EndlessProgress): void {
    this.endlessProgress = progress;
    try {
      const key = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.lastEndlessKey);
      localStorage.setItem(key, JSON.stringify(progress));
    } catch {
      // Storage blocked: keep the in-memory value only.
      this.host.noteStorageFailure();
    }
  }

  private savedRunKey(): string {
    return ConfigRegistry.getStorageKey(`${ConfigRegistry.getGame().storage.lastEndlessKey}${SAVED_RUN_KEY_SUFFIX}`);
  }

  /** The run that was being played when the page was left, null when there is none. */
  loadSavedRun(): SavedEndlessRun | null {
    try {
      return readSavedRun(localStorage.getItem(this.savedRunKey()));
    } catch {
      return null;
    }
  }

  private writeSavedRun(run: SavedEndlessRun): void {
    try {
      localStorage.setItem(this.savedRunKey(), serializeSavedRun(run));
    } catch {
      // A record left behind by a failed write would bring back an older level.
      this.forgetSavedRun();
      this.host.noteStorageFailure();
    }
  }

  /** The run is no longer what the player plays: a reload must not bring it back. */
  forgetSavedRun(): void {
    try {
      localStorage.removeItem(this.savedRunKey());
    } catch {
      // Storage blocked: nothing was saved either.
    }
  }

  private saveRunAt(level: CompiledLevel, levelNumber: number): void {
    if (!this.isEndlessActive() || this.proceduralSeed === null) return;
    this.writeSavedRun({
      seed: this.proceduralSeed,
      levelNumber,
      totalScore: this.host.totalScore(),
      generatorVersion: GENERATOR_VERSION,
      contentKey: contentKeyOf(level.id)
    });
  }

  /** A level of the run was won: the run goes on at the next one, even if the page is left on the win card. */
  noteEndlessLevelWon(level: CompiledLevel): void {
    this.saveRunAt(level, level.number + 1);
  }

  /**
   * Brings back the run of the last visit, at the start of its level. The caller has a level on screen: it stays
   * playable while the run's level is built.
   */
  async resumeSavedRun(saved: SavedEndlessRun): Promise<void> {
    if (saved.generatorVersion !== GENERATOR_VERSION) {
      this.dropOutdatedRun(saved);
      return;
    }
    // Starting the level on screen forgot the run: keep it while its level is built.
    this.writeSavedRun(saved);
    await this.startEndlessRun(saved.seed, saved.levelNumber, saved);
  }

  private dropOutdatedRun(saved: SavedEndlessRun): void {
    this.forgetSavedRun();
    this.host.showStatus(
      t('app.packs.procedural_outdated.label', { seed: saved.seed, level: saved.levelNumber })
    );
  }

  /** Highest start level the endless dialog accepts (validated when the configs are installed). */
  private endlessMaxStartLevel(): number {
    return ConfigRegistry.getGame().endlessUi.maxStartLevel;
  }

  /** Opens the endless dialog: the last run proposed again (seed and reached level), or random from level 1. */
  openProceduralModal(): void {
    if (this.generatingPack) return;
    const seedInput = byId<HTMLInputElement>('procedural-seed-input');
    const startInput = byId<HTMLInputElement>('procedural-start-input');
    this.lastProceduralSeed ??= this.loadLastProceduralSeed();
    this.endlessProgress ??= this.loadEndlessProgress();
    this.startLevelTouched = false;
    if (seedInput) {
      seedInput.value = this.endlessProgress ? String(this.endlessProgress.seed) : '';
      seedInput.setAttribute('aria-invalid', 'false');
      seedInput.placeholder = this.proceduralSeedPlaceholder();
    }
    byId('procedural-seed-error')?.classList.add('hidden');
    byId('procedural-start-error')?.classList.add('hidden');
    startInput?.setAttribute('aria-invalid', 'false');
    const maxStartLevel = this.endlessMaxStartLevel();
    const startHint = byId('procedural-start-hint');
    if (startHint) startHint.textContent = t('app.packs.procedural_dialog.start_level_hint.label', { max: maxStartLevel });
    if (startInput) {
      startInput.max = String(maxStartLevel);
      startInput.value = String(suggestStartLevel(this.endlessProgress, seedInput?.value ?? '', maxStartLevel));
    }
    this.host.openModal(seedInput);
  }

  /** Validates the dialog, then generates; an invalid seed or level keeps the dialog open. */
  private submitProceduralModal(): void {
    const seedInput = byId<HTMLInputElement>('procedural-seed-input');
    const startInput = byId<HTMLInputElement>('procedural-start-input');
    const errorEl = byId('procedural-seed-error');
    const startErrorEl = byId('procedural-start-error');
    const parsed = parseSeedInput(seedInput?.value ?? '');
    const startLevel = parseStartLevelInput(startInput?.value ?? '', this.endlessMaxStartLevel());
    errorEl?.classList.toggle('hidden', parsed.valid);
    startErrorEl?.classList.toggle('hidden', startLevel.valid);
    seedInput?.setAttribute('aria-invalid', String(!parsed.valid));
    startInput?.setAttribute('aria-invalid', String(!startLevel.valid));
    if (!startLevel.valid && startErrorEl) {
      startErrorEl.textContent = t('app.packs.procedural_dialog.start_level_invalid.label', { max: this.endlessMaxStartLevel() });
    }
    if (!parsed.valid) {
      if (errorEl) errorEl.textContent = t('app.packs.procedural_dialog.seed_invalid.label', { max: SEED_MAX_VALUE });
      seedInput?.focus();
      return;
    }
    if (!startLevel.valid) {
      startInput?.focus();
      return;
    }
    this.host.closeModal();
    void this.startEndlessRun(parsed.seed ?? ProceduralGenerator.createSeed(), startLevel.level);
  }

  private getEndlessGenerator(): EndlessGenerator {
    this.endlessGenerator ??= new EndlessGenerator({
      createWorker:
        typeof Worker === 'undefined'
          ? null
          : () =>
              new Worker(new URL('../workers/generator.worker.ts', import.meta.url), {
                type: 'module'
              }) as unknown as EndlessWorkerLike,
      getBundle: () => this.host.captureConfigBundle(),
      generateLocal: (seed, levelNumber) => ProceduralGenerator.generateEndlessLevel(levelNumber, seed).level,
      yieldToUi: () =>
        new Promise<void>((resolve) =>
          setTimeout(resolve, ConfigRegistry.getGame().endlessUi?.fallbackYieldMs ?? 0)
        )
    });
    return this.endlessGenerator;
  }

  /** True while the endless run is the pack being played. */
  isEndlessActive(): boolean {
    return (
      this.proceduralSeed !== null &&
      this.endlessLevels.length > 0 &&
      ConfigRegistry.getActivePackId() === BUILTIN_PACK_IDS.PROCEDURAL
    );
  }

  /** Cancels any pending endless level prefetch or waiting state. */
  cancelEndlessPrefetch(): void {
    this.endlessRun++;
    this.endlessFetching = null;
    this.endlessWaiting = false;
    if (this.endlessGenerator?.hasPending()) this.endlessGenerator.reset();
  }

  /** Builds only the start level, plays it, and prefetches the next ones as the player advances. */
  private async startEndlessRun(seed: number, startLevel: number, resumed: SavedEndlessRun | null = null): Promise<void> {
    if (this.generatingPack) return;
    this.generatingPack = true;
    // Prefetches of the run being left would keep the worker busy: drop them.
    this.cancelEndlessPrefetch();
    const run = this.endlessRun;
    this.host.showStatus(t('app.packs.procedural_progress.label', { level: startLevel }));
    const generator = this.getEndlessGenerator();
    let first: CompiledLevel;
    try {
      first = await generator.request(seed, startLevel);
    } catch (err) {
      // A run left on purpose (editor test, level picker) rejects its pending request: not an error.
      if (run !== this.endlessRun) return;
      console.error('Endless generation failed:', err);
      this.host.showStatus(t('app.packs.procedural_error.label'));
      return;
    } finally {
      this.generatingPack = false;
    }
    if (run !== this.endlessRun) return;
    if (resumed) {
      // The player asked for nothing: an open dialog still shows the level under it. Closing one may open the next.
      while (isDialogOpen()) await new Promise<void>((resolve) => whenNoDialogOpen(resolve));
      // Anything that leaves the run during that wait drops it; in the editor it stays stored for the next load.
      if (run !== this.endlessRun || !this.host.isPlayMode()) return;
      // Changed settings or pieces build another level from the same seed, with the generator version unchanged.
      if (contentKeyOf(first.id) !== resumed.contentKey) {
        this.dropOutdatedRun(resumed);
        return;
      }
      this.host.restoreTotalScore(resumed.totalScore);
    }
    this.proceduralSeed = seed;
    this.rememberProceduralSeed(seed);
    this.endlessLevels = [first];
    ConfigRegistry.setProceduralLevels(this.endlessLevels);
    this.host.refreshPackSelector();
    this.host.refreshEditorContext();
    this.host.switchMode('play');
    // A resume arrives unasked: a player who paused or left meanwhile must not find the clock running
    const hold = resumed !== null && this.host.isOnHold?.() === true;
    this.host.startLevelByIndex(0);
    if (hold) this.host.pause?.();
    const startKey = resumed ? 'app.packs.procedural_resumed.label' : 'app.packs.procedural_toast.label';
    this.host.showStatus(t(startKey, { seed, level: startLevel }));
  }

  /** Requests the level after the last built one, once the player stands on that last level. */
  prefetchNextEndlessLevel(): void {
    if (!this.isEndlessActive() || this.proceduralSeed === null) return;
    if (this.host.currentLevelIndex() !== this.endlessLevels.length - 1) return;
    const levelNumber = this.endlessLevels[this.endlessLevels.length - 1].number + 1;
    if (this.endlessFetching === levelNumber) return;
    this.endlessFetching = levelNumber;
    const run = this.endlessRun;
    this.getEndlessGenerator()
      .request(this.proceduralSeed, levelNumber)
      .then(
        (level) => {
          if (run !== this.endlessRun) return;
          this.endlessFetching = null;
          this.appendEndlessLevel(level);
        },
        (err: unknown) => {
          if (run !== this.endlessRun) return;
          console.error('Endless prefetch failed:', err);
          this.endlessFetching = null;
          if (this.endlessWaiting) {
            this.endlessWaiting = false;
            this.host.showStatus(t('app.packs.procedural_error.label'));
          }
        }
      );
  }

  /** Adds a prefetched level to the pack without changing which pack is active. */
  private appendEndlessLevel(level: CompiledLevel): void {
    this.endlessLevels = [...this.endlessLevels, level];
    const activePackId = ConfigRegistry.getActivePackId();
    ConfigRegistry.setProceduralLevels(this.endlessLevels);
    if (activePackId !== BUILTIN_PACK_IDS.PROCEDURAL) ConfigRegistry.setActivePackId(activePackId);
    this.host.refreshPackSelector();
    if (this.endlessWaiting && this.isEndlessActive() && this.host.currentLevelIndex() === this.endlessLevels.length - 2) {
      this.host.startLevelByIndex(this.host.currentLevelIndex() + 1);
    }
  }

  /** The player reached the end of what is built: wait for the prefetched level, with a progress message. */
  waitForNextEndlessLevel(): void {
    const nextNumber = this.endlessLevels[this.endlessLevels.length - 1].number + 1;
    this.endlessWaiting = true;
    this.host.showStatus(t('app.packs.procedural_progress.label', { level: nextNumber }));
    this.prefetchNextEndlessLevel();
  }

  /** Keeps the run in progress and the highest level number reached in it. */
  noteEndlessLevelReached(level: CompiledLevel): void {
    if (!this.isEndlessActive() || this.proceduralSeed === null) return;
    this.saveRunAt(level, level.number);
    // After a reload the dialog has not read the record yet: a lower level must not overwrite it.
    this.endlessProgress ??= this.loadEndlessProgress();
    const next = recordReachedLevel(this.endlessProgress, this.proceduralSeed, level.number);
    if (next.seed !== this.endlessProgress?.seed || next.reachedLevel !== this.endlessProgress.reachedLevel) {
      this.saveEndlessProgress(next);
    }
  }

  /** Shows the seed and its copy button only while the procedural pack is the active one. */
  updateProceduralSeedBox(): void {
    const seed = this.proceduralSeed;
    const visible = seed !== null && ConfigRegistry.getActivePackId() === BUILTIN_PACK_IDS.PROCEDURAL;
    // The header box and its drawer copy (reachable on phones and in fullscreen) show the same seed.
    for (const prefix of SEED_BOX_ID_PREFIXES) {
      const box = byId(`${prefix}-seed-box`);
      box?.classList.toggle('hidden', !visible);
      if (!visible) continue;
      const label = byId(`${prefix}-seed-label`);
      if (label) label.textContent = t('app.packs.procedural_seed.label', { seed });
      byId(SEED_COPY_BUTTON_IDS[prefix])?.setAttribute(
        'aria-label',
        t('app.packs.procedural_seed_copy_aria.label', { seed })
      );
    }
  }

  async copyProceduralSeed(): Promise<void> {
    if (this.proceduralSeed === null) return;
    const seed = this.proceduralSeed;
    const copied = await copyTextToClipboard(String(seed));
    this.host.showStatus(
      t(copied ? 'app.packs.procedural_seed_copied.label' : 'app.packs.procedural_seed_copy_failed.label', { seed })
    );
  }

  bindProceduralModal(): void {
    const seedInput = byId<HTMLInputElement>('procedural-seed-input');
    const startInput = byId<HTMLInputElement>('procedural-start-input');
    seedInput?.addEventListener('input', () => {
      byId('procedural-seed-error')?.classList.add('hidden');
      seedInput.setAttribute('aria-invalid', 'false');
      // The last run's seed brings back its reached level; any other seed starts at level 1.
      if (startInput && !this.startLevelTouched) {
        startInput.value = String(suggestStartLevel(this.endlessProgress, seedInput.value, this.endlessMaxStartLevel()));
      }
    });
    startInput?.addEventListener('input', () => {
      this.startLevelTouched = true;
      byId('procedural-start-error')?.classList.add('hidden');
      startInput.setAttribute('aria-invalid', 'false');
    });
    const submitOnEnter = (e: KeyboardEvent): void => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      this.submitProceduralModal();
    };
    seedInput?.addEventListener('keydown', submitOnEnter);
    startInput?.addEventListener('keydown', submitOnEnter);
    byId('procedural-submit-btn')?.addEventListener('click', () => {
      this.submitProceduralModal();
    });
    byId('procedural-cancel-btn')?.addEventListener('click', () => {
      this.host.closeModal();
    });
    this.host.bindBackdropClose();
  }

  /** Puts the last seed back in the seed field after the page was translated again (translateDOM resets the placeholder). */
  refreshSeedPlaceholder(): void {
    const seedInput = byId<HTMLInputElement>('procedural-seed-input');
    if (seedInput && this.lastProceduralSeed !== null) seedInput.placeholder = this.proceduralSeedPlaceholder();
  }

  /** The level being played is not an end of the built levels any more: stop waiting for a prefetch. */
  clearWaiting(): void {
    this.endlessWaiting = false;
  }
}

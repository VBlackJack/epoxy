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

import { ConfigRegistry } from '../config/ConfigRegistry';
import type { CompiledLevel, TimedMove } from '../core/types';
import { mergeHighScores } from './highScoreMerge';
import { emptyHighScores, sanitizeHighScores, StoredHighScore } from './persistedState';
import { checkReplay, isRepairableLevel, replayFingerprint } from './replayRepair';
import { isReplayPlayable, replaySignature, shouldReplaceReplay } from './replaySignature';

/** Milliseconds the check of a record may take at a win; a longer one waits for the "Revoir" of the level. */
export const REPAIR_WIN_BUDGET_MS = 150;

/** The best record and replay of every level of the open pack, kept in local storage. */
export class HighScoreStore {
  private scores: Record<string, StoredHighScore> = emptyHighScores();
  /** True when the last attempt to store the high scores failed, so the player is told. */
  private unsaved = false;

  /** The live records by level id; the object is replaced when the scores are loaded. */
  get records(): Record<string, StoredHighScore> {
    return this.scores;
  }

  /** True when the last attempt to store the high scores failed. */
  get isUnsaved(): boolean {
    return this.unsaved;
  }

  /** Forgets a failed save, before a save is attempted for a new win. */
  resetUnsaved(): void {
    this.unsaved = false;
  }

  /** The stored replay of a level when it was recorded on the engine and rules version the level has now. */
  storedReplayFor(level: CompiledLevel): TimedMove[] | null {
    const rec = this.scores[level.id];
    if (!rec?.replayTimedMoves || rec.replayTimedMoves.length === 0) return null;
    return isReplayPlayable(level, rec.replaySignature) ? rec.replayTimedMoves : null;
  }

  /**
   * Reads the table another tab of the page may have written since this one loaded it, and keeps the best of each level, so that a
   * write from this tab never takes a record away. `removed` is a level this tab just forgot, which stays forgotten.
   */
  private mergeStored(removed?: string): void {
    try {
      const key = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.highScoresKey);
      const raw = localStorage.getItem(key);
      if (!raw) return;
      this.scores = mergeHighScores(sanitizeHighScores(JSON.parse(raw)), this.scores);
      if (removed !== undefined) delete this.scores[removed];
    } catch {
      // Unreadable storage keeps this tab's table.
    }
  }

  persist(removed?: string): void {
    this.mergeStored(removed);
    try {
      const key = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.highScoresKey);
      localStorage.setItem(key, JSON.stringify(this.scores));
      this.unsaved = false;
    } catch {
      // Storage unavailable: the level-complete overlay tells the player the score was not kept.
      this.unsaved = true;
    }
  }

  /**
   * Gives a record its last move back when it was stored without it (a win told before its last move was counted): the replay gains
   * that move, and minSteps rises to the repaired count when it was the count of that replay. Nothing is ever deleted or lowered, and a
   * record that is sound, cannot be proven short of a move, or does not play is left as it is. Returns true when the record changed.
   */
  repairRecord(level: CompiledLevel, budgetMs?: number): boolean {
    this.mergeStored();
    const rec = this.scores[level.id];
    const stored = rec?.replayTimedMoves;
    if (!rec || !stored || stored.length === 0) return false;
    if (rec.countedSteps === rec.minSteps) return false;
    if (!isRepairableLevel(level) || !isReplayPlayable(level, rec.replaySignature)) return false;
    // A replay is checked once: the fingerprint stops matching when a build rewrites the replay or the steps.
    const before = replayFingerprint(rec.replaySignature, rec.minSteps, stored);
    if (rec.checkedFingerprint === before) return false;
    const outcome = checkReplay(level, stored, budgetMs);
    if (outcome.kind === 'aborted') return false;
    if (outcome.kind !== 'repaired') {
      this.scores[level.id] = { ...rec, checkedFingerprint: before };
      this.persist();
      return false;
    }
    const repaired = outcome.replay;
    const raisesSteps = repaired.stepsBefore === rec.minSteps;
    const minSteps = raisesSteps ? repaired.steps : rec.minSteps;
    const signature = replaySignature(level);
    this.scores[level.id] = {
      ...rec,
      replayTimedMoves: repaired.moves,
      replaySignature: signature,
      ...(raisesSteps ? { minSteps, countedSteps: minSteps } : {}),
      checkedFingerprint: replayFingerprint(signature, minSteps, repaired.moves)
    };
    this.persist();
    return true;
  }

  /** The stored replay of a level, repaired first when it misses its last move; null when it cannot play on the level now. */
  repairedReplayFor(level: CompiledLevel): TimedMove[] | null {
    this.repairRecord(level);
    return this.storedReplayFor(level);
  }

  /** Forgets the best record and replay of a level. */
  clear(levelId: string): void {
    if (!(levelId in this.scores)) return;
    delete this.scores[levelId];
    this.persist(levelId);
  }

  record(
    levelId: string,
    timeRemaining: number,
    steps: number,
    score: number,
    timedMoves: TimedMove[],
    level: CompiledLevel
  ): void {
    // Another tab may have saved this level since the page loaded: compare with what is stored now.
    this.mergeStored();
    // A record that misses its last move is repaired first, so that the same route ties with it.
    // The win must not pause: the check gives up after a short budget, and the record is checked again at its next replay.
    if (this.scores[levelId] !== undefined && level.id === levelId) this.repairRecord(level, REPAIR_WIN_BUDGET_MS);
    const existing = this.scores[levelId];
    const signature = replaySignature(level);
    const isBetterOrFirst = shouldReplaceReplay(
      level,
      existing,
      !existing || steps <= existing.minSteps || score >= existing.bestScore
    );
    this.scores[levelId] = {
      // Legacy fields of an older record stay as they were.
      ...existing,
      bestTimeRemaining: existing ? Math.max(existing.bestTimeRemaining, timeRemaining) : timeRemaining,
      minSteps: existing ? Math.min(existing.minSteps, steps) : steps,
      bestScore: existing ? Math.max(existing.bestScore, score) : score,
      replayTimedMoves: isBetterOrFirst ? timedMoves : existing.replayTimedMoves || timedMoves,
      replaySignature: isBetterOrFirst ? signature : existing.replaySignature
    };
    this.persist();
  }

  load(): void {
    try {
      const key = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.highScoresKey);
      const raw = localStorage.getItem(key);
      if (!raw) return;
      // Legacy records (untimed replayMoves only) keep their scores but lose
      // the replay button: untimed moves cannot replay faithfully.
      this.scores = sanitizeHighScores(JSON.parse(raw));
    } catch {
      // Ignore corrupt high scores
    }
  }
}

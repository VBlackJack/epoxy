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
import { untimedCopyOf } from '../core/timeLimitOption';
import type { CompiledLevel, TimedMove } from '../core/types';
import { emptyHighScores, sanitizeHighScores, serializeHighScores, StoredHighScore } from './persistedState';
import { checkReplay, isRepairableLevel, replayFingerprint } from './replayRepair';
import { isReplayPlayable, replaySignature, shouldReplaceReplay } from './replaySignature';

/** Milliseconds the check of a record may take at "Revoir"; a longer one leaves the record as it is, unmarked. */
export const REPAIR_BUDGET_MS = 1000;

/** What one write to the table changes: one level, or none (a mark). Kept in memory only while storage cannot be written. */
type Change =
  | { kind: 'win'; levelId: string; timeRemaining: number; steps: number; score: number; timedMoves: TimedMove[]; level: CompiledLevel; untimed: boolean }
  | { kind: 'clear'; levelId: string }
  | { kind: 'set'; levelId: string; expectedFingerprint: string; record: StoredHighScore };

/** True when `longer` is `shorter` with one move added at its end. */
function addsOneMove(shorter: readonly TimedMove[], longer: readonly TimedMove[]): boolean {
  return (
    longer.length === shorter.length + 1 &&
    shorter.every((m, i) => m.tick === longer[i].tick && m.dir === longer[i].dir && m.alt === longer[i].alt && m.drop === longer[i].drop)
  );
}

function fingerprintOf(rec: StoredHighScore): string {
  return replayFingerprint(rec.replaySignature, rec.minSteps, rec.replayTimedMoves ?? []);
}

/** The marks of a record that depend on the win: see noTimedWin and replayUntimed in StoredHighScore. */
function setUntimedMarks(record: StoredHighScore, noTimedWin: boolean, replayUntimed: boolean): void {
  if (noTimedWin && record.bestTimeRemaining <= 0) record.noTimedWin = true;
  else delete record.noTimedWin;
  if (replayUntimed) record.replayUntimed = true;
  else delete record.replayUntimed;
}

/** Puts the result of a win in the table: the best of the old record and the win, except for a win one move longer than the stored replay (see below). */
function applyWin(table: Record<string, StoredHighScore>, change: Extract<Change, { kind: 'win' }>): void {
  const { levelId, timeRemaining, steps, score, timedMoves, level, untimed } = change;
  const signature = replaySignature(level);
  const existing = table[levelId];
  // A win that is the stored replay with one move more may be that replay with its last move put back (a record one move short), or a
  // longer way home (a press more on a conveyor). The steps and the replay cannot tell which: the stored ones stay, only time and score
  // rise, and the "Revoir" of the level decides by playing the record.
  const stored = existing?.replayTimedMoves;
  if (existing && stored && stored.length > 0 && isRepairableLevel(level) && isReplayPlayable(level, existing.replaySignature) && addsOneMove(stored, timedMoves)) {
    table[levelId] = {
      ...existing,
      bestTimeRemaining: Math.max(existing.bestTimeRemaining, timeRemaining),
      bestScore: Math.max(existing.bestScore, score)
    };
    // The stored replay stays, and its mark with it.
    setUntimedMarks(table[levelId], untimed && existing.noTimedWin === true, existing.replayUntimed === true);
    return;
  }
  // A run without the limit takes the place of a timed replay that still plays only with fewer steps than the record.
  const keepsTimedReplay =
    untimed &&
    existing !== undefined &&
    !existing.replayUntimed &&
    (existing.replayTimedMoves?.length ?? 0) > 0 &&
    isReplayPlayable(level, existing.replaySignature);
  const isBetterRun =
    !existing || (keepsTimedReplay ? steps < existing.minSteps : steps <= existing.minSteps || score >= existing.bestScore);
  const isBetterOrFirst = shouldReplaceReplay(level, existing, isBetterRun);
  // The mark of the replay goes with the moves stored below.
  const storesNewMoves = isBetterOrFirst || !existing?.replayTimedMoves;
  table[levelId] = {
    // Legacy fields of an older record stay as they were.
    ...existing,
    bestTimeRemaining: existing ? Math.max(existing.bestTimeRemaining, timeRemaining) : timeRemaining,
    minSteps: existing ? Math.min(existing.minSteps, steps) : steps,
    bestScore: existing ? Math.max(existing.bestScore, score) : score,
    replayTimedMoves: isBetterOrFirst ? timedMoves : existing.replayTimedMoves || timedMoves,
    replaySignature: isBetterOrFirst ? signature : existing.replaySignature
  };
  setUntimedMarks(
    table[levelId],
    untimed && (!existing || existing.noTimedWin === true),
    storesNewMoves ? untimed : existing?.replayUntimed === true
  );
}

function applyChange(table: Record<string, StoredHighScore>, change: Change): void {
  if (change.kind === 'win') {
    applyWin(table, change);
  } else if (change.kind === 'clear') {
    delete table[change.levelId];
  } else {
    // The record is replaced only if it is still the one that was checked: another tab may have written the level since.
    const current = table[change.levelId];
    if (current && fingerprintOf(current) === change.expectedFingerprint) table[change.levelId] = change.record;
  }
}

/**
 * The best record and replay of every level of the open pack, kept in local storage. The stored table is the truth: every write
 * reads it again, changes the one level concerned and writes it at once, so that two tabs never overwrite each other. The table
 * in memory serves only to show it, and to hold this tab's changes when storage cannot be read or written (they are written with
 * the next write that works).
 */
export class HighScoreStore {
  private scores: Record<string, StoredHighScore> = emptyHighScores();
  /** True when the last attempt to store the high scores failed, so the player is told. */
  private unsaved = false;
  /** Changes made while storage could not be written; written, in order, by the next write that can. */
  private pending: Change[] = [];

  /** The live records by level id; the object is replaced when the scores are loaded or written. */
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

  private storageKey(): string {
    return ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.highScoresKey);
  }

  /** The table in storage, empty when there is none; null when it cannot be read. */
  private readStored(): Record<string, StoredHighScore> | null {
    try {
      const raw = localStorage.getItem(this.storageKey());
      return raw ? sanitizeHighScores(JSON.parse(raw)) : emptyHighScores();
    } catch {
      return null;
    }
  }

  /** Reads the table again, and shows it with this tab's unwritten changes on top. */
  private refresh(): void {
    const stored = this.readStored();
    if (stored === null) return;
    for (const change of this.pending) applyChange(stored, change);
    this.scores = stored;
  }

  /** Reads the stored table, applies the change to its one level and writes it back at once. */
  private commit(change: Change): void {
    const stored = this.readStored();
    // Storage unreadable: the table last shown, which already holds the pending changes, is the base.
    const table = stored ?? { ...this.scores };
    if (stored !== null) for (const earlier of this.pending) applyChange(table, earlier);
    applyChange(table, change);
    this.scores = Object.assign(emptyHighScores(), table);
    try {
      localStorage.setItem(this.storageKey(), serializeHighScores(this.scores));
      this.pending = [];
      this.unsaved = false;
    } catch {
      // Storage unavailable: the level-complete overlay tells the player the score was not kept; the change is kept for the next write.
      this.pending.push(change);
      this.unsaved = true;
    }
  }

  /**
   * Gives a record its last move back when it was stored without it, by playing it. Only for a record not yet checked: a replay is
   * checked once (the marker stops matching when a build rewrites the replay or the steps). The replay gains that move, and minSteps
   * rises by it only when it was the count of that replay. Nothing is lowered or lost. A check over REPAIR_BUDGET_MS leaves the
   * record as it is, unmarked. Returns true when the record changed.
   */
  repairRecord(level: CompiledLevel): boolean {
    this.refresh();
    const rec = this.scores[level.id];
    const stored = rec?.replayTimedMoves;
    if (!rec || !stored || stored.length === 0) return false;
    if (!isRepairableLevel(level) || !isReplayPlayable(level, rec.replaySignature)) return false;
    const before = fingerprintOf(rec);
    if (rec.checkedFingerprint === before) return false;
    // A replay recorded without the time limit is checked without it: on the timed level it may only run out of time.
    const outcome = checkReplay(rec.replayUntimed ? untimedCopyOf(level) : level, stored, REPAIR_BUDGET_MS);
    if (outcome.kind === 'aborted') return false;
    if (outcome.kind !== 'repaired') {
      this.commit({ kind: 'set', levelId: level.id, expectedFingerprint: before, record: { ...rec, checkedFingerprint: before } });
      return false;
    }
    const repaired = outcome.replay;
    const signature = replaySignature(level);
    const minSteps = repaired.stepsBefore === rec.minSteps ? repaired.steps : rec.minSteps;
    const record: StoredHighScore = {
      ...rec,
      replayTimedMoves: repaired.moves,
      replaySignature: signature,
      minSteps,
      checkedFingerprint: replayFingerprint(signature, minSteps, repaired.moves)
    };
    this.commit({ kind: 'set', levelId: level.id, expectedFingerprint: before, record });
    return true;
  }

  /** The stored replay of a level, repaired first when it misses its last move (the one place the engine plays a record); null when it cannot play now. */
  repairedReplayFor(level: CompiledLevel): TimedMove[] | null {
    this.repairRecord(level);
    return this.storedReplayFor(level);
  }

  /** Forgets the best record and replay of a level. */
  clear(levelId: string): void {
    this.refresh();
    if (!(levelId in this.scores) && this.pending.length === 0) return;
    this.commit({ kind: 'clear', levelId });
  }

  record(
    levelId: string,
    timeRemaining: number,
    steps: number,
    score: number,
    timedMoves: TimedMove[],
    level: CompiledLevel,
    untimed = false
  ): void {
    this.commit({ kind: 'win', levelId, timeRemaining, steps, score, timedMoves, level, untimed });
  }

  load(): void {
    const stored = this.readStored();
    // Legacy records (untimed replayMoves only) keep their scores but lose the replay button: untimed moves cannot replay faithfully.
    if (stored !== null) this.scores = stored;
  }
}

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

import { isFiniteNumber, isRecord } from '../config/ConfigValidation';
import { GraphicsStyle, LevelHighScore, TimedMove } from '../core/types';
import { parseRenderStyleId } from '../render/styles/renderStyles';
import { sanitizeTimedMoves } from '../ui/replaySchedule';
import { nextPlayableLevelIndex } from '../ui/testRun';
import { PACK_VERSION, packReplay, unpackReplay } from './replayPacking';
import { UNKNOWN_REPLAY_SIGNATURE } from './replaySignature';

/** High score as stored: legacy records may carry untimed replayMoves. */
export type StoredHighScore = LevelHighScore & {
  replayTimedMoves?: TimedMove[];
  /** Compact text form of the replay, the only one written (see replayPacking); in memory it is decoded into replayTimedMoves and dropped. */
  replayPacked?: string;
  /** Engine and rules version the replay was recorded on; absent on records made before the tag. */
  replaySignature?: string;
  /** Fingerprint of the replay and steps when the replay was last checked (see replayFingerprint): a replay is checked once. */
  checkedFingerprint?: string;
  /** The stored replay was recorded with the time limit turned off. */
  replayUntimed?: true;
  /** The level was never won within its time limit: there is no best time and no time medal to show. */
  noTimedWin?: true;
};

/** True when the record holds no win within the time limit. A timed win can leave 0 seconds, so 0 alone says nothing. */
export function hasNoTimedWin(rec: StoredHighScore): boolean {
  return rec.noTimedWin === true && rec.bestTimeRemaining <= 0;
}

/** An empty high score table with no prototype, so level ids such as "__proto__" or "constructor" are plain keys. */
export function emptyHighScores(): Record<string, StoredHighScore> {
  return Object.create(null) as Record<string, StoredHighScore>;
}

/**
 * Validates the high score table read from storage. A record that is not an
 * object with finite numeric scores is dropped on its own; the others are
 * kept, legacy fields included. A record whose timed replay is malformed
 * keeps its scores and loses only the replay.
 */
export function sanitizeHighScores(value: unknown): Record<string, StoredHighScore> {
  const result = emptyHighScores();
  if (!isRecord(value)) return result;
  for (const [levelId, rec] of Object.entries(value)) {
    if (
      !isRecord(rec) ||
      !isFiniteNumber(rec.bestTimeRemaining) ||
      !isFiniteNumber(rec.minSteps) ||
      !isFiniteNumber(rec.bestScore)
    ) {
      continue;
    }
    const record = { ...rec } as unknown as StoredHighScore;
    // A non-empty plain array wins over the packed text: it can only come from a tab running an older version that wrote after.
    const plain = sanitizeTimedMoves(rec.replayTimedMoves);
    const decoded = plain && plain.length > 0 ? undefined : unpackReplay(rec.replayPacked);
    record.replayTimedMoves = plain && plain.length > 0 ? plain : (decoded ?? plain);
    // The packed text goes once it is read, or when it is a version this build wrote and cannot read. A text of another version
    // (a newer build wrote it) stays as it is, so this tab does not erase it; it is never read as a replay here.
    const foreign = typeof rec.replayPacked === 'string' && !rec.replayPacked.startsWith(PACK_VERSION);
    if (plain && plain.length > 0 ? !foreign : decoded !== undefined || !foreign) delete record.replayPacked;
    if (rec.replaySignature === undefined) {
      delete record.replaySignature;
    } else if (typeof rec.replaySignature === 'string' && rec.replaySignature.length > 0) {
      record.replaySignature = rec.replaySignature;
    } else {
      // Present but malformed: never matches a level, so the replay is kept and not played.
      record.replaySignature = UNKNOWN_REPLAY_SIGNATURE;
    }
    if (typeof rec.checkedFingerprint !== 'string') delete record.checkedFingerprint;
    if (rec.replayUntimed !== true) delete record.replayUntimed;
    if (rec.noTimedWin !== true || rec.bestTimeRemaining > 0) delete record.noTimedWin;
    result[levelId] = record;
  }
  return result;
}

/**
 * The table as it is written to storage: each replay in its packed form (replayPacked) in place of the plain array. A replay that
 * cannot be packed without loss keeps its plain array. Nothing is changed in the table itself.
 */
export function serializeHighScores(table: Record<string, StoredHighScore>): string {
  const out = emptyHighScores();
  for (const [levelId, rec] of Object.entries(table)) {
    const packed = packReplay(rec.replayTimedMoves);
    if (packed === null) {
      out[levelId] = rec;
      continue;
    }
    const written: StoredHighScore = { ...rec, replayPacked: packed };
    delete written.replayTimedMoves;
    out[levelId] = written;
  }
  return JSON.stringify(out);
}

/**
 * Reads the level to resume from a saved progress record. Returns null when
 * the record is for another pack, or when its index is not an integer inside
 * the pack (a pack can shrink between releases).
 */
export function resolveSavedLevelIndex(
  saved: unknown,
  activePackId: string,
  levelCount: number
): number | null {
  if (!isRecord(saved) || saved.packId !== activePackId) return null;
  const index = saved.levelIndex;
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= levelCount) return null;
  return index;
}

/**
 * Position to resume at in the active pack. The saved level id wins, so a
 * reorder, an insert or a removal keeps the player on the same level; a save
 * without an id (or whose level left the pack) falls back to its index.
 */
export function resolveSavedLevel(
  saved: unknown,
  activePackId: string,
  levels: readonly { readonly id: string }[]
): number | null {
  if (!isRecord(saved) || saved.packId !== activePackId) return null;
  if (typeof saved.levelId === 'string') {
    const byId = levels.findIndex((l) => l.id === saved.levelId);
    if (byId >= 0) return byId;
  }
  return resolveSavedLevelIndex(saved, activePackId, levels.length);
}

/**
 * Picks the raw save to resume from. A pack has a slot of its own; before that slot existed every
 * pack but the isolated ones wrote the shared base slot, so when the own slot is empty the base slot
 * counts if it names this pack. A save for another pack in the base slot is never used.
 */
export function pickSavedRaw(ownRaw: string | null, baseRaw: string | null, packId: string): string | null {
  if (ownRaw) return ownRaw;
  if (!baseRaw) return null;
  try {
    const parsed: unknown = JSON.parse(baseRaw);
    return isRecord(parsed) && parsed.packId === packId ? baseRaw : null;
  } catch {
    return null;
  }
}

/** Level index to resume a pack at from its raw saves (own slot, else base slot), or null when none applies. */
export function resumeLevelIndex(
  packId: string,
  levels: readonly { readonly id: string }[],
  ownRaw: string | null,
  baseRaw: string | null
): number | null {
  const raw = pickSavedRaw(ownRaw, baseRaw, packId);
  if (!raw) return null;
  try {
    return resolveSavedLevel(JSON.parse(raw), packId, levels);
  } catch {
    return null;
  }
}

/**
 * Total score kept in the pack's save (own slot, else base slot), or null when there is none. It does not depend on the
 * saved level: a save whose level left the pack still gives its total.
 */
export function resumeTotalScore(packId: string, ownRaw: string | null, baseRaw: string | null): number | null {
  const raw = pickSavedRaw(ownRaw, baseRaw, packId);
  if (!raw) return null;
  try {
    const saved: unknown = JSON.parse(raw);
    if (!isRecord(saved) || saved.packId !== packId) return null;
    const total = saved.totalScore;
    if (!isFiniteNumber(total) || total < 0) return null;
    return Math.min(Math.floor(total), Number.MAX_SAFE_INTEGER);
  } catch {
    return null;
  }
}

/** Total score to boot with: a stored endless run exists only when it was played last, so it wins over the pack's save. */
export function totalScoreAtStart(savedRunTotal: number | null, savedTotal: number | null): number {
  return savedRunTotal ?? savedTotal ?? 0;
}

/** The level on screen and the pack it was started from, next to the active pack and its levels. */
export interface LevelOnScreen {
  levels: ReadonlyArray<{ readonly id: string; readonly missingStart?: boolean }>;
  currentIndex: number;
  levelId: string;
  playedPackId: string;
  activePackId: string;
}

/**
 * Whether the level on screen is the active pack's level at the current index, so the active pack's slot may be written for
 * it. The active pack can change under the level on screen (import only, emptied pack).
 */
export function isActivePackLevel(screen: LevelOnScreen): boolean {
  return screen.playedPackId === screen.activePackId && screen.levels[screen.currentIndex]?.id === screen.levelId;
}

/**
 * Level index to save after a win of the level on screen: the remaining unsolved level when there is one to go to, else the
 * next playable level with wrap. Null when nothing must be written: the slot belongs to another pack, or the target is the
 * won level itself (reopening on it would count its points twice).
 */
export function levelIndexAfterWin(screen: LevelOnScreen, remainingIndex: number | null): number | null {
  if (!isActivePackLevel(screen)) return null;
  const target = remainingIndex ?? nextPlayableLevelIndex(screen.levels, screen.currentIndex + 1, true);
  return target === screen.currentIndex ? null : target;
}

/** Returns the stored graphics style when it is a known one, else undefined. */
export function parseGraphicsStyle(value: unknown): GraphicsStyle | undefined {
  return parseRenderStyleId(value);
}

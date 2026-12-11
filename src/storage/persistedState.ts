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
import { UNKNOWN_REPLAY_SIGNATURE } from './replaySignature';

/** High score as stored: legacy records may carry untimed replayMoves. */
export type StoredHighScore = LevelHighScore & {
  replayTimedMoves?: TimedMove[];
  /** Engine and rules version the replay was recorded on; absent on records made before the tag. */
  replaySignature?: string;
  /**
   * The step count this record's minSteps had when a replay repair raised it (see repairRecord). It is trusted only while it equals
   * minSteps: a build that writes a lower minSteps leaves it behind, and the record is checked again.
   */
  countedSteps?: number;
  /** Fingerprint of the replay and steps when the replay was last checked (see replayFingerprint): a replay is checked once. */
  checkedFingerprint?: string;
};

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
    record.replayTimedMoves = sanitizeTimedMoves(rec.replayTimedMoves);
    if (rec.replaySignature === undefined) {
      delete record.replaySignature;
    } else if (typeof rec.replaySignature === 'string' && rec.replaySignature.length > 0) {
      record.replaySignature = rec.replaySignature;
    } else {
      // Present but malformed: never matches a level, so the replay is kept and not played.
      record.replaySignature = UNKNOWN_REPLAY_SIGNATURE;
    }
    if (!isFiniteNumber(rec.countedSteps)) delete record.countedSteps;
    if (typeof rec.checkedFingerprint !== 'string') delete record.checkedFingerprint;
    result[levelId] = record;
  }
  return result;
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

/** Returns the stored graphics style when it is a known one, else undefined. */
export function parseGraphicsStyle(value: unknown): GraphicsStyle | undefined {
  return parseRenderStyleId(value);
}

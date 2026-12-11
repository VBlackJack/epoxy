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

import type { TimedMove } from '../core/types';
import { emptyHighScores, type StoredHighScore } from './persistedState';

/** True when `longer` holds every move of `shorter` and more: the longer replay is the shorter one with its missing end put back. */
function extendsReplay(longer: readonly TimedMove[] | undefined, shorter: readonly TimedMove[] | undefined): boolean {
  if (!longer || !shorter || longer.length <= shorter.length) return false;
  return shorter.every((m, i) => m.tick === longer[i].tick && m.dir === longer[i].dir && m.alt === longer[i].alt);
}

/**
 * The best of two records of one level, as two tabs of the page may have written them. Time and score keep their best; the steps and
 * the replay come together from one record: the one whose replay is the other's with its end put back (a repair), else the one with
 * fewer steps (mine on a tie). A record without a replay takes the replay of the other.
 */
export function mergeRecords(other: StoredHighScore, mine: StoredHighScore): StoredHighScore {
  let chosen: StoredHighScore;
  if (extendsReplay(mine.replayTimedMoves, other.replayTimedMoves)) chosen = mine;
  else if (extendsReplay(other.replayTimedMoves, mine.replayTimedMoves)) chosen = other;
  else chosen = other.minSteps < mine.minSteps ? other : mine;
  const unchosen = chosen === mine ? other : mine;
  const merged: StoredHighScore = {
    ...unchosen,
    ...chosen,
    bestTimeRemaining: Math.max(other.bestTimeRemaining, mine.bestTimeRemaining),
    bestScore: Math.max(other.bestScore, mine.bestScore)
  };
  if (!chosen.replayTimedMoves || chosen.replayTimedMoves.length === 0) {
    if (unchosen.replayTimedMoves) {
      merged.replayTimedMoves = unchosen.replayTimedMoves;
      merged.replaySignature = unchosen.replaySignature;
    }
  }
  return merged;
}

/** Every level of both tables, the levels they share merged by mergeRecords. */
export function mergeHighScores(other: Record<string, StoredHighScore>, mine: Record<string, StoredHighScore>): Record<string, StoredHighScore> {
  const result = emptyHighScores();
  for (const [id, rec] of Object.entries(other)) result[id] = rec;
  for (const [id, rec] of Object.entries(mine)) result[id] = id in result ? mergeRecords(result[id], rec) : rec;
  return result;
}

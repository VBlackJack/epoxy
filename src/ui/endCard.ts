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

import type { CampaignChapter, TimedMove } from '../core/types';
import { chapterOfLevel } from './campaignChapters';
import type { OverlayButtons } from './testRun';

/** Who finished the level: the player, the game's solution, or a replay of the player's own record. */
export type WinSource = 'player' | 'solution' | 'record';

/** The part of a stored record the end card reads. */
export interface RecordSnapshot {
  minSteps: number;
  bestTimeRemaining: number;
  replayTimedMoves?: TimedMove[];
}

export interface WinInput {
  source: WinSource;
  steps: number;
  timed: boolean;
  timeRemaining: number;
  /** The win was offered to the records and the table could be written. */
  recorded: boolean;
  /** The record before this run, if any. */
  previous: RecordSnapshot | undefined;
  /** The record after this run was stored. */
  stored: RecordSnapshot | undefined;
  moves: TimedMove[];
}

/** What the end card says about a won run. */
export interface WinFacts {
  source: WinSource;
  steps: number;
  previousBestSteps: number | null;
  newRecord: boolean;
  savedSteps: number | null;
}

export function winFacts(input: WinInput): WinFacts {
  const { source, steps, previous, stored, recorded } = input;
  const own = source === 'player';
  const beaten =
    previous !== undefined &&
    (steps < previous.minSteps || (input.timed && input.timeRemaining > previous.bestTimeRemaining));
  let savedSteps: number | null = null;
  if (own && recorded && stored?.replayTimedMoves?.length) {
    // The stored replay is this run's, or an earlier one that stayed: then it is the best step count.
    savedSteps = stored.replayTimedMoves === input.moves ? steps : stored.minSteps;
  }
  return {
    source,
    steps,
    previousBestSteps: own && previous !== undefined ? previous.minSteps : null,
    newRecord: own && recorded && beaten,
    savedSteps
  };
}

/** A line of the card: a locale key and its parameters. */
export interface CardLine {
  key: string;
  params: Record<string, string | number>;
  highlight?: boolean;
}

export interface ProgressInput {
  levels: ReadonlyArray<{ id: string }>;
  chapters: readonly CampaignChapter[];
  levelId: string;
  solved: Readonly<Record<string, unknown>>;
  packName: string;
  translate: (key: string) => string;
}

/** Progress of the chapter of the level, or of the whole pack when it has no chapters. */
export function progressLine(input: ProgressInput): CardLine {
  const chapter = chapterOfLevel(input.chapters, input.levelId);
  const present = new Set(input.levels.map((level) => level.id));
  const ids = chapter ? chapter.levels.filter((id) => present.has(id)) : [...present];
  return {
    key: 'hud.messages.win_progress.label',
    params: {
      name: chapter ? input.translate(chapter.titleKey) : input.packName,
      solved: ids.filter((id) => Boolean(input.solved[id])).length,
      total: ids.length
    }
  };
}

/** The lines under the score, in reading order. A solution replay says nothing about the run. */
export function winLines(facts: WinFacts, progress: CardLine | null): CardLine[] {
  if (facts.source === 'solution') return [];
  const lines: CardLine[] = [{ key: 'hud.messages.win_steps.label', params: { steps: facts.steps } }];
  if (facts.previousBestSteps !== null) {
    lines.push({ key: 'hud.messages.win_previous_best.label', params: { steps: facts.previousBestSteps } });
  }
  if (facts.newRecord) lines.push({ key: 'hud.messages.win_new_record.label', params: {}, highlight: true });
  if (progress) lines.push(progress);
  if (facts.savedSteps !== null) {
    lines.push({ key: 'hud.messages.win_solution_saved.label', params: { steps: facts.savedSteps } });
  }
  return lines;
}

/** The actions of a won level, on top of the general ones of the overlay. */
export interface WinActions {
  /** "Your turn": restarts the level after its solution was watched. */
  tryIt: boolean;
  /** The way on after the last level of an own campaign. */
  campaign: boolean;
  next: boolean;
  nextIsMain: boolean;
  replay: boolean;
  retry: boolean;
  rate: boolean;
}

export function winActions(base: OverlayButtons, solution: boolean, campaignEnd: boolean): WinActions {
  return {
    tryIt: solution,
    campaign: campaignEnd && !solution,
    next: base.next,
    nextIsMain: !solution && !campaignEnd,
    replay: base.replay && !solution,
    retry: base.retry && !solution,
    rate: base.rate && !solution
  };
}

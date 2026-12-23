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

import { describe, expect, it } from 'vitest';
import { progressLine, winActions, winFacts, winLines, type WinInput } from './endCard';
import { overlayButtons } from './testRun';

const MOVES = [{ tick: 1, dir: 'E' as const }];
const PREVIOUS = { minSteps: 54, bestTimeRemaining: 100, replayTimedMoves: [] };

function input(over: Partial<WinInput> = {}): WinInput {
  return {
    source: 'player',
    steps: 54,
    timed: false,
    timeRemaining: 0,
    recorded: true,
    previous: undefined,
    stored: { minSteps: 54, bestTimeRemaining: 0, replayTimedMoves: MOVES },
    moves: MOVES,
    ...over
  };
}

const keys = (over: Partial<WinInput>): string[] => winLines(winFacts(input(over)), null).map((line) => line.key);

describe('what the end card says', () => {
  it('a first win gives the steps and the saved solution, and claims no record', () => {
    expect(winFacts(input())).toEqual({ source: 'player', steps: 54, previousBestSteps: null, newRecord: false, savedSteps: 54 });
    expect(keys({})).toEqual(['hud.messages.win_steps.label', 'hud.messages.win_solution_saved.label']);
  });

  it('a slower second win shows the best before it and no new record', () => {
    const facts = winFacts(input({ steps: 56, previous: PREVIOUS }));
    expect(facts.previousBestSteps).toBe(54);
    expect(facts.newRecord).toBe(false);
  });

  it('calls a record on fewer steps, or on more time left of a timed level', () => {
    expect(winFacts(input({ steps: 50, previous: PREVIOUS })).newRecord).toBe(true);
    expect(winFacts(input({ steps: 60, previous: PREVIOUS, timed: true, timeRemaining: 101 })).newRecord).toBe(true);
    expect(winFacts(input({ steps: 60, previous: PREVIOUS, timed: false, timeRemaining: 101 })).newRecord).toBe(false);
  });

  it('names no solution when this run did not replace the stored one', () => {
    const kept = { minSteps: 54, bestTimeRemaining: 0, replayTimedMoves: [{ tick: 9, dir: 'N' as const }] };
    expect(winFacts(input({ steps: 70, stored: kept, previous: PREVIOUS })).savedSteps).toBeNull();
  });

  it('claims nothing of a run that was not recorded', () => {
    const facts = winFacts(input({ steps: 40, recorded: false, previous: PREVIOUS }));
    expect(facts.newRecord).toBe(false);
    expect(facts.savedSteps).toBeNull();
  });

  it('says nothing about a watched solution, and only the steps of a replayed record', () => {
    expect(keys({ source: 'solution', recorded: false })).toEqual([]);
    expect(keys({ source: 'record', recorded: false, previous: PREVIOUS })).toEqual(['hud.messages.win_steps.label']);
  });

  it('counts the chapter of the level, or the whole pack without chapters', () => {
    const levels = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const chapter = { id: 'one', titleKey: 'title', subtitleKey: 'sub', levels: ['a', 'b'] };
    const base = { levels, levelId: 'a', solved: { a: 1, c: 1 }, packName: 'Pack', translate: (key: string) => `[${key}]` };
    expect(progressLine({ ...base, chapters: [chapter] }).params).toEqual({ name: '[title]', solved: 1, total: 2 });
    expect(progressLine({ ...base, chapters: [] }).params).toEqual({ name: 'Pack', solved: 2, total: 3 });
  });
});

describe('the actions of a won level', () => {
  const won = overlayButtons('complete', false, false, false, true);

  it('keeps Next as the main action of an ordinary win', () => {
    expect(winActions(won, false, false)).toMatchObject({ tryIt: false, campaign: false, nextIsMain: true, replay: true, retry: true });
  });

  it('after a watched solution offers to play the level and drops replay, retry and rating', () => {
    expect(winActions(won, true, true)).toEqual({
      tryIt: true,
      campaign: false,
      next: true,
      nextIsMain: false,
      replay: false,
      retry: false,
      rate: false
    });
  });

  it('after the last level of a campaign, Next steps back behind the way on', () => {
    expect(winActions(won, false, true)).toMatchObject({ campaign: true, next: true, nextIsMain: false });
  });
});

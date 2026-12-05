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
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AutoPauseState } from './testRun';
import { levelNavigationBlocked, nextLevelGoesToEditor, nextPlayableLevelIndex, overlayButtons, shouldAutoPauseOnHide, testRunKeyReturns, testRunStatus } from './testRun';

describe('overlayButtons', () => {
  it('shows Next and Replay on a normal win and no way back to the editor', () => {
    const b = overlayButtons('complete', false, false);
    expect(b).toMatchObject({ next: true, replay: true, backToEditor: false, retry: true });
  });

  it('hides Next and Replay on a won test run and offers the way back', () => {
    const b = overlayButtons('complete', true, false);
    expect(b).toMatchObject({ next: false, replay: false, backToEditor: true });
  });

  it('keeps Retry and Undo on a lost test run and offers the way back', () => {
    const b = overlayButtons('dead', true, true);
    expect(b).toMatchObject({ backToEditor: true, retry: true, undo: true, next: false });
  });

  it('does not offer the way back on a normal death or pause, nor while playing', () => {
    expect(overlayButtons('dead', false, true).backToEditor).toBe(false);
    expect(overlayButtons('paused', false, false).backToEditor).toBe(false);
    expect(overlayButtons('none', true, true)).toMatchObject({ backToEditor: false, retry: false, undo: false });
  });

  it('keeps the classic layout as it was: no way back while a test run is paused', () => {
    expect(overlayButtons('paused', true, false)).toMatchObject({ backToEditor: false, resume: true });
  });

  it('offers the way back while a test run is paused in the phone overlay layout, next to Resume', () => {
    expect(overlayButtons('paused', true, false, true)).toMatchObject({ backToEditor: true, resume: true });
    expect(overlayButtons('paused', false, false, true).backToEditor).toBe(false);
  });
});

describe('overlayButtons rating button', () => {
  it('shows only on a normal win when a rating can be given', () => {
    expect(overlayButtons('complete', false, false, false, true).rate).toBe(true);
    expect(overlayButtons('complete', false, false, false, false).rate).toBe(false);
    expect(overlayButtons('complete', true, false, false, true).rate).toBe(false);
    expect(overlayButtons('dead', false, false, false, true).rate).toBe(false);
    expect(overlayButtons('paused', false, false, false, true).rate).toBe(false);
  });
});

describe('test run key seams', () => {
  it('Escape returns only a finished test run', () => {
    expect(testRunKeyReturns('Escape', 'complete', true)).toBe(true);
    expect(testRunKeyReturns('Escape', 'dead', true)).toBe(true);
    expect(testRunKeyReturns('Escape', 'none', true)).toBe(false);
    expect(testRunKeyReturns('Escape', 'paused', true)).toBe(false);
    expect(testRunKeyReturns('Escape', 'complete', false)).toBe(false);
    expect(testRunKeyReturns('Enter', 'complete', true)).toBe(false);
  });

  it('next goes to the editor only for a completed test run', () => {
    expect(nextLevelGoesToEditor(true, true)).toBe(true);
    expect(nextLevelGoesToEditor(true, false)).toBe(false);
    expect(nextLevelGoesToEditor(false, true)).toBe(false);
  });

  it('level navigation is blocked only mid test run', () => {
    expect(levelNavigationBlocked(true, false)).toBe(true);
    expect(levelNavigationBlocked(true, true)).toBe(false);
    expect(levelNavigationBlocked(false, false)).toBe(false);
  });
});

describe('testRunStatus', () => {
  it('names the moves of a win when they are known', () => {
    expect(testRunStatus('complete', 12, null)).toEqual({
      key: 'editor.test_run.won_moves.label',
      params: { moves: 12 }
    });
  });

  it('falls back to a plain win without moves', () => {
    expect(testRunStatus('complete', 0, null)?.key).toBe('editor.test_run.won.label');
  });

  it('carries the death reason of a loss', () => {
    expect(testRunStatus('dead', 3, 'Burnt')).toEqual({
      key: 'editor.test_run.lost_reason.label',
      params: { reason: 'Burnt' }
    });
    expect(testRunStatus('dead', 3, null)?.key).toBe('editor.test_run.lost.label');
  });

  it('says nothing when the run did not end', () => {
    expect(testRunStatus('none', 5, null)).toBeNull();
    expect(testRunStatus('paused', 5, null)).toBeNull();
  });
});

describe('nextPlayableLevelIndex', () => {
  const levels = [{}, { missingStart: true }, { missingStart: true }, {}];

  it('skips levels without a start', () => {
    expect(nextPlayableLevelIndex(levels, 0, true)).toBe(0);
    expect(nextPlayableLevelIndex(levels, 1, true)).toBe(3);
  });

  it('wraps only when asked, and answers null when nothing can be played', () => {
    expect(nextPlayableLevelIndex([{}, { missingStart: true }], 1, true)).toBe(0);
    expect(nextPlayableLevelIndex([{}, { missingStart: true }], 1, false)).toBeNull();
    expect(nextPlayableLevelIndex([{ missingStart: true }], 0, true)).toBeNull();
  });

  it('walks backwards when asked, skipping levels without a start', () => {
    const ms = { missingStart: true };
    expect(nextPlayableLevelIndex([{}, ms, ms, {}], 2, true, undefined, -1)).toBe(0);
    expect(nextPlayableLevelIndex([{}, ms, ms, {}], 0, true, undefined, -1)).toBe(0);
    expect(nextPlayableLevelIndex([{}, ms, ms, {}], -1, true, undefined, -1)).toBe(3);
  });

  it('wraps backwards past the first level only when asked', () => {
    const ms = { missingStart: true };
    expect(nextPlayableLevelIndex([ms, {}, ms, {}], 0, true, undefined, -1)).toBe(3);
    expect(nextPlayableLevelIndex([ms, {}, ms, {}], 0, false, undefined, -1)).toBeNull();
  });

  it('skips the failed indexes walking backwards', () => {
    expect(nextPlayableLevelIndex(levels, 3, true, new Set([3]), -1)).toBe(0);
    expect(nextPlayableLevelIndex(levels, 3, true, new Set([0, 3]), -1)).toBeNull();
  });

  it('skips the indexes that failed to load and ends with null once all have failed', () => {
    expect(nextPlayableLevelIndex(levels, 0, true, new Set([0]))).toBe(3);
    expect(nextPlayableLevelIndex(levels, 0, true, new Set([0, 3]))).toBeNull();
    expect(nextPlayableLevelIndex(levels, 0, false, new Set([0, 3]))).toBeNull();
  });
});

describe('shouldAutoPauseOnHide', () => {
  const base: AutoPauseState = { hidden: true, playMode: true, dialogOpen: false, overlay: 'none', replaying: false };

  it('pauses a level in progress when the tab is hidden', () => {
    expect(shouldAutoPauseOnHide(base)).toBe(true);
  });

  it.each<[string, Partial<AutoPauseState>]>([
    ['the tab is visible', { hidden: false }],
    ['the editor is active', { playMode: false }],
    ['a dialog is open', { dialogOpen: true }],
    ['the paused overlay is up', { overlay: 'paused' }],
    ['the player is dead', { overlay: 'dead' }],
    ['the level is complete', { overlay: 'complete' }],
    ['a replay is running', { replaying: true }]
  ])('does nothing when %s', (_name, patch) => {
    expect(shouldAutoPauseOnHide({ ...base, ...patch })).toBe(false);
  });
});

describe('main.ts auto pause wiring', () => {
  const source = readFileSync(resolve(__dirname, '../main.ts'), 'utf8');

  it('calls autoPauseOnHide from the visibilitychange handling', () => {
    const from = source.search(/addEventListener\('visibilitychange', \(\) => \{\s+if \(!document\.hidden\) return;/);
    expect(from).toBeGreaterThan(-1);
    expect(source.slice(from, from + 300)).toContain('this.autoPauseOnHide()');
  });

  it('checks shouldAutoPauseOnHide before pausing the engine', () => {
    const body = source.slice(source.indexOf('private autoPauseOnHide(): void {'));
    const check = body.indexOf('shouldAutoPauseOnHide(');
    const pause = body.indexOf('this.engine.setPaused(true)');
    expect(check).toBeGreaterThan(-1);
    expect(pause).toBeGreaterThan(check);
  });
});

describe('main.ts pack select resume wiring', () => {
  const source = readFileSync(resolve(__dirname, '../main.ts'), 'utf8');

  it('starts the chosen pack at its saved level', () => {
    const from = source.indexOf('private choosePack(');
    expect(from).toBeGreaterThan(-1);
    const body = source.slice(from, from + 600);
    expect(body).toContain('this.startLevelByIndex(this.savedLevelIndex() ?? 0)');
  });
});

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

// @vitest-environment happy-dom
// DOM tests opt in with the line above; the default environment stays node (see vitest.config.ts).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigRegistry } from '../config/ConfigRegistry';
import type { CompiledLevel } from '../core/types';
import { i18n } from '../i18n/I18nManager';
import { mountModals } from '../test/domFixture';
import { ScoresModal, ScoresModalHost } from './scoresModal';

vi.mock('../formats/DatCodec', () => ({ datRefusalReason: () => 'test' }));

const TITLES: Record<string, string> = { a: '\u00c9l\u00e9ment', b: 'Garden', c: 'Maze' };
const LEVELS = ['a', 'b', 'c'].map((id, i) => ({ id, number: i + 1, password: id.toUpperCase(), timeLimitSeconds: 0 }) as unknown as CompiledLevel);

function host(): ScoresModalHost {
  return {
    records: () => ({}),
    currentLevelIndex: () => 0,
    resolveLevelTitle: (level) => TITLES[level.id],
    isRemovablePackId: () => false,
    updateManagerButton: () => undefined,
    openModal: () => undefined,
    closeModal: () => undefined,
    bindBackdropClose: () => undefined,
    switchMode: () => undefined,
    startLevelByIndex: () => undefined,
    startReplay: () => undefined,
    storedReplayFor: () => null,
    repairedReplayFor: () => null,
    getMedalTierFor: () => null
  };
}

function type(query: string): void {
  const input = document.getElementById('scores-search-input') as HTMLInputElement;
  input.value = query;
  input.dispatchEvent(new Event('input'));
}

const rows = (): number => document.querySelectorAll('#scores-table-body tr').length;
const empty = (): HTMLElement => document.getElementById('scores-empty') as HTMLElement;
const live = (): string => document.getElementById('scores-live')?.textContent ?? '';

beforeEach(() => {
  mountModals('scores-modal');
  i18n.setLocale('en');
  vi.spyOn(ConfigRegistry, 'getLevels').mockReturnValue(LEVELS);
  vi.spyOn(ConfigRegistry, 'getActivePackChapters').mockReturnValue([]);
  vi.spyOn(ConfigRegistry, 'getActivePackId').mockReturnValue('p');
  const modal = new ScoresModal(host());
  modal.bind();
  modal.populate(true);
});

afterEach(() => vi.restoreAllMocks());

describe('ScoresModal search (DOM)', () => {
  it('lists every level and says nothing when it opens', () => {
    expect(rows()).toBe(3);
    expect(empty().classList.contains('hidden')).toBe(true);
    expect(live()).toBe('');
  });

  it('matches without regard to accents, in both directions', () => {
    type('element');
    expect(rows()).toBe(1);
    type('\u00c9L\u00c9M');
    expect(rows()).toBe(1);
    expect(live()).toBe('1 level shown');
  });

  it('shows the empty line when nothing matches and hides it once the search is cleared', () => {
    type('zzz');
    expect(rows()).toBe(0);
    expect(empty().classList.contains('hidden')).toBe(false);
    expect(empty().textContent).toBe('No level matches this search or filter.');
    expect(live()).toBe('0 levels shown');
    type('');
    expect(rows()).toBe(3);
    expect(empty().classList.contains('hidden')).toBe(true);
    expect(live()).toBe('3 levels shown');
  });

  it('announces in French with the plural rule', () => {
    i18n.setLocale('fr');
    type('maze');
    expect(live()).toBe('1 niveau affich\u00e9');
  });
});

describe('ScoresModal level choice (DOM)', () => {
  let started: number[];
  let closed: number;

  const press = (key: string): void => {
    document.getElementById('scores-search-input')?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  };

  const mount = (records: ReturnType<ScoresModalHost['records']> = {}, levels: CompiledLevel[] = LEVELS): void => {
    mountModals('scores-modal');
    vi.spyOn(ConfigRegistry, 'getLevels').mockReturnValue(levels);
    started = [];
    closed = 0;
    const modal = new ScoresModal({
      ...host(),
      records: () => records,
      closeModal: () => void closed++,
      startLevelByIndex: (index) => void started.push(index)
    });
    modal.bind();
    modal.populate(true);
  };

  const row = (index: number): HTMLTableRowElement => document.querySelectorAll<HTMLTableRowElement>('#scores-table-body tr')[index];

  it('plays a level from a click anywhere on its row, once', () => {
    mount();
    row(1).cells[1].click();
    expect(started).toEqual([1]);
    row(2).querySelector('button')?.click();
    expect(started).toEqual([1, 2]);
    expect(closed).toBe(2);
    row(0).cells[row(0).cells.length - 1].click();
    expect(started).toEqual([1, 2, 0]);
  });

  it('empties the search once a level starts, so that the next one is typed afresh', () => {
    mount();
    const input = document.getElementById('scores-search-input') as HTMLInputElement;
    type('garden');
    press('Enter');
    expect(input.value).toBe('');
    // Enter without a new search starts nothing.
    press('Enter');
    expect(started).toEqual([1]);
    type('maze');
    press('Enter');
    expect(started).toEqual([1, 2]);
    type('garden');
    row(0).querySelector('button')?.click();
    expect(input.value).toBe('');
  });

  it('plays the first playable match on Enter in the search field, and nothing without a match or a search', () => {
    const levels = LEVELS.map((level, i) => (i < 2 ? ({ ...level, missingStart: true } as CompiledLevel) : level));
    mount({}, levels);
    press('Enter');
    type('zzz');
    press('Enter');
    expect(started).toEqual([]);
    type('a');
    // Every level matches; the first two cannot be entered.
    press('Enter');
    expect(started).toEqual([2]);
  });

  it('marks a solved level with a check mark and its text', () => {
    mount({ b: { bestTimeRemaining: 0, minSteps: 4, bestScore: 1 } });
    const mark = row(1).querySelector('.scores-solved');
    expect(mark?.querySelector('[aria-hidden="true"]')?.textContent).toBe('\u2713');
    expect(mark?.querySelector('.sr-only')?.textContent).toBe('Solved');
    expect(row(0).querySelector('.scores-solved')).toBeNull();
  });
});

describe('ScoresModal and the time limit (DOM)', () => {
  const timedLevel = { id: 'a', number: 1, password: 'A', timeLimitSeconds: 40 } as unknown as CompiledLevel;
  const moves = [{ tick: 1, dir: 'N' }] as const;

  function show(rec: Record<string, unknown>, overrides: Partial<ScoresModalHost> = {}): void {
    vi.spyOn(ConfigRegistry, 'getLevels').mockReturnValue([timedLevel]);
    const records = { a: { minSteps: 1, bestScore: 1, bestTimeRemaining: 0, replayTimedMoves: [...moves], ...rec } };
    new ScoresModal({ ...host(), records: () => records, getMedalTierFor: () => 'bronze', ...overrides }).populate(false);
  }

  const bestTime = (): string => document.querySelectorAll('#scores-table-body tr td')[3]?.textContent ?? '';

  it('shows no medal and no best time for a level never won within its limit', () => {
    show({});
    const timed = bestTime();
    show({ noTimedWin: true });
    expect(timed).not.toBe('-');
    expect(bestTime()).toBe('-');
  });

  it('plays a replay the way its record says it was made', () => {
    for (const replayUntimed of [true, undefined]) {
      const startReplay = vi.fn();
      show({ replayUntimed }, { startReplay, storedReplayFor: () => [...moves] });
      (document.querySelector('#scores-table-body .scores-replay-btn') as HTMLButtonElement).click();
      expect(startReplay).toHaveBeenCalledWith([...moves], replayUntimed === true);
    }
  });
});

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

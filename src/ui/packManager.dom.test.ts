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
import type { CompiledLevel, LevelPack } from '../core/types';
import { mountModals, pressKey, resetWindowListeners, trackWindowListeners, settleAsync, stubLayout } from '../test/domFixture';
import type { PackManagerHost } from './packManager';

/** A level reduced to what the manager reads; the 'targets' win rule skips the DAT size check. */
function level(id: string): CompiledLevel {
  return { id, winRule: 'targets' } as unknown as CompiledLevel;
}

function pack(id: string, name: string, userCreated: boolean, levelIds: string[] = []): LevelPack {
  return { id, name, builtIn: false, userCreated, levels: levelIds.map(level) } as unknown as LevelPack;
}

const OK = { ok: true, persisted: true };

let packs: LevelPack[];
let registry: (typeof import('../config/ConfigRegistry'))['ConfigRegistry'];
let manager: import('./packManager').PackManager;
let host: PackManagerHost;

function rowNames(): string[] {
  return Array.from(document.querySelectorAll('#packs-library-list .packs-row-name')).map((el) => el.textContent ?? '');
}

function levelButton(levelId: string, action: string): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>(`[data-focus-key="${levelId}:${action}"]`);
  if (!button) throw new Error(`No ${action} button for ${levelId}`);
  return button;
}

function levelOrder(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>('#packs-levels-list .packs-level')).map((el) => el.dataset.levelId ?? '');
}

function nameInput(): HTMLInputElement {
  return document.getElementById('packs-name-input') as HTMLInputElement;
}

function selectRow(label: string): void {
  const row = Array.from(document.querySelectorAll<HTMLButtonElement>('#packs-library-list .packs-row')).find(
    (el) => el.querySelector('.packs-row-name')?.textContent === label
  );
  if (!row) throw new Error(`No row ${label}`);
  row.click();
}

// The dialog helpers keep module-level state: load a fresh copy of the whole graph per test.
// The setup re-imports the modules and configs, the whole file passes alone in about 8 s, and only needs headroom when the whole suite runs in parallel.
const MODULE_RESET_HOOK_TIMEOUT_MS = 30_000;
beforeEach(async () => {
  trackWindowListeners();
  vi.resetModules();
  stubLayout();
  mountModals('packs-modal', 'choice-modal', 'confirm-modal');
  const { i18n } = await import('../i18n/I18nManager');
  i18n.setLocale('en');
  ({ ConfigRegistry: registry } = await import('../config/ConfigRegistry'));
  const { PackManager } = await import('./packManager');

  // Imported packs come first in the registry on purpose: the library must still list the player's packs first.
  packs = [pack('imp1', 'Imported one', false, ['i1']), pack('u1', 'Mine B', true, ['l1', 'l2', 'l3']), pack('u2', 'Mine A', true)];
  vi.spyOn(registry, 'getEditablePacks').mockImplementation(() => packs);
  vi.spyOn(registry, 'renamePack').mockImplementation(async (id, name) => {
    packs = packs.map((p) => (p.id === id ? ({ ...p, name } as LevelPack) : p));
    return OK;
  });
  vi.spyOn(registry, 'moveLevelInPack').mockImplementation(async (id, from, to) => {
    packs = packs.map((p) => {
      if (p.id !== id) return p;
      const levels = [...p.levels];
      levels.splice(to, 0, ...levels.splice(from, 1));
      return { ...p, levels } as LevelPack;
    });
    return OK;
  });
  vi.spyOn(registry, 'moveLevelToIndex').mockImplementation(async (id, levelId, to) => {
    packs = packs.map((p) => {
      if (p.id !== id) return p;
      const levels = [...p.levels];
      const [moved] = levels.splice(levels.findIndex((l) => l.id === levelId), 1);
      levels.splice(to, 0, moved);
      return { ...p, levels } as LevelPack;
    });
    return OK;
  });
  vi.spyOn(registry, 'setPackMetadata').mockImplementation(async (id, patch) => {
    packs = packs.map((p) => (p.id === id ? ({ ...p, ...patch } as LevelPack) : p));
    return OK;
  });
  vi.spyOn(registry, 'deletePack').mockImplementation(async (id) => {
    packs = packs.filter((p) => p.id !== id);
    return OK;
  });
  vi.spyOn(registry, 'removeLevelFromPack').mockImplementation(async (id, levelId) => {
    packs = packs.map((p) => (p.id === id ? ({ ...p, levels: p.levels.filter((l) => l.id !== levelId) } as LevelPack) : p));
    return OK;
  });

  host = {
    playPack: vi.fn(),
    editLevel: vi.fn(async () => true),
    newLevelInPack: vi.fn(async () => true),
    importFile: vi.fn(),
    deleteImportedPacks: vi.fn(async () => undefined),
    exportCcl: vi.fn(),
    notify: vi.fn(),
    libraryChanged: vi.fn(),
    packDisplayName: (p) => p.name,
    levelTitle: (l) => `Level ${l.id}`,
    records: () => ({}),
    medalTier: () => null
  };
  manager = new PackManager(host);
}, MODULE_RESET_HOOK_TIMEOUT_MS);

afterEach(() => {
  vi.restoreAllMocks();
  resetWindowListeners();
});

describe('PackManager (DOM)', () => {
  it('lists the packs the player created before the imported ones', () => {
    manager.open();
    expect(rowNames()).toEqual(['Mine B', 'Mine A', 'Imported one']);
  });

  it('selects the first pack on open and shows the pack clicked', () => {
    manager.open();
    expect(nameInput().value).toBe('Mine B');
    expect(levelOrder()).toEqual(['l1', 'l2', 'l3']);
    selectRow('Imported one');
    expect(nameInput().value).toBe('Imported one');
    expect(levelOrder()).toEqual(['i1']);
    expect(document.querySelector('#packs-library-list .packs-row.selected .packs-row-name')?.textContent).toBe('Imported one');
  });

  it('opens on the requested pack', () => {
    manager.open('u2');
    expect(nameInput().value).toBe('Mine A');
  });

  describe('progress and filters', () => {
    function search(text: string): void {
      const input = document.getElementById('packs-search-input') as HTMLInputElement;
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    it('shows the progress text and the bar width of a pack', () => {
      host.records = () => ({ l1: { bestTimeRemaining: 1, minSteps: 1, bestScore: 1 } });
      manager.open();
      const row = document.querySelector('#packs-library-list .packs-row') as HTMLElement;
      expect(row.querySelector('.packs-row-progress')?.textContent).toBe('1 / 3 finished');
      const fill = row.querySelector('.packs-progress .packs-progress-fill') as HTMLElement;
      expect(fill.style.width).toBe('33%');
      expect(row.querySelector('.packs-progress')?.getAttribute('aria-hidden')).toBe('true');
      expect(row.querySelector('.packs-row-scores')).not.toBeNull();
    });

    it('counts no medal for a level never won within its limit', () => {
      packs = [{ ...packs[1], levels: [{ ...level('l1'), timeLimitSeconds: 40 } as CompiledLevel] } as LevelPack];
      host.records = () => ({ l1: { bestTimeRemaining: 0, minSteps: 1, bestScore: 1, noTimedWin: true } });
      host.medalTier = () => 'bronze';
      manager.open();
      expect(document.querySelector('#packs-library-list .packs-row-medal')).toBeNull();
    });

    it('shows a medal count for each earned tier, with a label and the time arguments of the level', async () => {
      const { i18n } = await import('../i18n/I18nManager');
      const timeLimitSeconds = 40;
      const bestTimeRemaining = 7;
      packs = [{ ...packs[1], levels: [{ ...level('l1'), timeLimitSeconds } as CompiledLevel] } as LevelPack];
      host.records = () => ({ l1: { bestTimeRemaining, minSteps: 1, bestScore: 1 } });
      const calls: Array<[number, number]> = [];
      host.medalTier = (timeRemaining, timeLimit) => {
        calls.push([timeRemaining, timeLimit]);
        return 'gold';
      };
      manager.open();
      expect(calls).toContainEqual([bestTimeRemaining, timeLimitSeconds]);
      const medal = document.querySelector('#packs-library-list .packs-row-medal') as HTMLElement;
      const icon = i18n.t('hud.messages.medal_gold_icon.label');
      const tierLabel = i18n.t('hud.messages.medal_gold.label');
      expect(medal.textContent).toBe(`${icon} 1`);
      expect(medal.title).toBe(tierLabel);
      expect(medal.getAttribute('aria-label')).toBe(`${tierLabel}: 1`);
    });

    it('hides the scores of a pack with nothing finished', () => {
      manager.open();
      expect(document.querySelector('#packs-library-list .packs-row-scores')).toBeNull();
    });

    it('hides the rows that do not match the search, keeps the selected pack and shows a notice when none match', () => {
      manager.open();
      search('mine a');
      expect(rowNames()).toEqual(['Mine A']);
      expect(nameInput().value).toBe('Mine B');
      search('zzz');
      expect(rowNames()).toEqual([]);
      expect(document.getElementById('packs-library-empty')?.classList.contains('hidden')).toBe(false);
      expect(nameInput().value).toBe('Mine B');
      search('');
      expect(rowNames()).toEqual(['Mine B', 'Mine A', 'Imported one']);
      expect(document.getElementById('packs-library-empty')?.classList.contains('hidden')).toBe(true);
    });

    it('sorts by name from the sort control and keeps its value across redraws', () => {
      manager.open();
      const sort = document.getElementById('packs-sort') as HTMLSelectElement;
      sort.value = 'name';
      sort.dispatchEvent(new Event('change', { bubbles: true }));
      expect(rowNames()).toEqual(['Imported one', 'Mine A', 'Mine B']);
      selectRow('Mine A');
      expect((document.getElementById('packs-sort') as HTMLSelectElement).value).toBe('name');
    });

    it('does not capture Tab in the search field or the selects', () => {
      manager.open();
      // Closed, the dialog no longer traps Tab itself: only a handler of the controls could prevent it.
      manager.close();
      for (const id of ['packs-search-input', 'packs-engine-filter', 'packs-sort']) {
        const event = pressKey(document.getElementById(id) as HTMLElement, 'Tab', { code: 'Tab' });
        expect(event.defaultPrevented).toBe(false);
      }
    });

    it('hides the controls when the library is empty', () => {
      packs = [];
      manager.open();
      expect(document.getElementById('packs-library-filters')?.classList.contains('hidden')).toBe(true);
    });
  });

  describe('inline rename', () => {
    it('renames on Enter', async () => {
      manager.open('u1');
      nameInput().value = 'Renamed';
      pressKey(nameInput(), 'Enter');
      await settleAsync();
      expect(registry.renamePack).toHaveBeenCalledWith('u1', 'Renamed');
      expect(rowNames()).toContain('Renamed');
    });

    it('cancels on Escape: restores the name, renames nothing and keeps the dialog open', async () => {
      manager.open('u1');
      nameInput().focus();
      nameInput().value = 'Discarded';
      pressKey(nameInput(), 'Escape');
      await settleAsync();
      expect(nameInput().value).toBe('Mine B');
      expect(registry.renamePack).not.toHaveBeenCalled();
      expect(manager.isOpen()).toBe(true);
    });
  });

  describe('new pack form', () => {
    const formHidden = (): boolean => document.getElementById('packs-new-form')?.classList.contains('hidden') ?? false;

    it.each(['Escape', 'Cancel'])('closes on %s and gives the focus back to the New button', (how) => {
      manager.open('u1');
      document.getElementById('packs-new-btn')?.click();
      expect(formHidden()).toBe(false);
      const input = document.getElementById('packs-new-input') as HTMLInputElement;
      if (how === 'Escape') pressKey(input, 'Escape');
      else document.getElementById('packs-new-cancel-btn')?.click();
      expect(formHidden()).toBe(true);
      expect(document.activeElement?.id).toBe('packs-new-btn');
      expect(manager.isOpen()).toBe(true);
    });
  });

  describe('an edited field is never lost', () => {
    const description = (): HTMLTextAreaElement => document.getElementById('packs-description-input') as HTMLTextAreaElement;

    function edit(text: string): void {
      description().focus();
      description().value = text;
    }

    function hidePage(): void {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
    }

    function expectSavedOnce(text: string): void {
      expect(registry.setPackMetadata).toHaveBeenCalledTimes(1);
      expect(registry.setPackMetadata).toHaveBeenCalledWith('u1', { description: text });
    }

    it('saves it when the window is closed', async () => {
      // An opener that left the page: closing gives the focus to nothing, so only close() itself leaves the field.
      manager.open('u1', document.createElement('button'));
      edit('Closed');
      manager.close();
      await settleAsync();
      expectSavedOnce('Closed');
    });

    it('saves it to its own pack when another row is chosen', async () => {
      manager.open('u1');
      edit('Switched');
      selectRow('Mine A');
      await settleAsync();
      expectSavedOnce('Switched');
      expect(description().value).toBe('');
    });

    it('saves it once when the page is hidden, then left', async () => {
      manager.open('u1');
      edit('Hidden');
      hidePage();
      await settleAsync();
      // Saved by the hidden page itself, with the field still focused.
      expectSavedOnce('Hidden');
      description().blur();
      await settleAsync();
      expectSavedOnce('Hidden');
    });

    it('keeps a queued commit on its own pack when the selection changes while another is stored', async () => {
      let release: () => void = () => undefined;
      vi.mocked(registry.setPackMetadata).mockImplementationOnce(async (id, patch) => {
        await new Promise<void>((done) => (release = done));
        packs = packs.map((p) => (p.id === id ? ({ ...p, ...patch } as LevelPack) : p));
        return OK;
      });
      manager.open('u1');
      const author = document.getElementById('packs-author-input') as HTMLInputElement;
      author.focus();
      author.value = 'Someone';
      edit('Queued');
      selectRow('Mine A');
      release();
      await settleAsync();
      expect(vi.mocked(registry.setPackMetadata).mock.calls).toEqual([
        ['u1', { author: 'Someone' }],
        ['u1', { description: 'Queued' }]
      ]);
    });

    /** Holds the next metadata write until the returned function is called. */
    function holdNextWrite(): () => void {
      let release: () => void = () => undefined;
      vi.mocked(registry.setPackMetadata).mockImplementationOnce(async (id, patch) => {
        await new Promise<void>((done) => (release = done));
        packs = packs.map((p) => (p.id === id ? ({ ...p, ...patch } as LevelPack) : p));
        return OK;
      });
      return () => release();
    }

    function writes(): unknown[] {
      return vi.mocked(registry.setPackMetadata).mock.calls;
    }

    function author(): HTMLInputElement {
      return document.getElementById('packs-author-input') as HTMLInputElement;
    }

    function leaveWith(input: HTMLInputElement | HTMLTextAreaElement, text: string): void {
      input.focus();
      input.value = text;
      input.blur();
    }

    it('saves it to its own pack when an import selects another one', async () => {
      manager.open('u1');
      edit('Imported meanwhile');
      packs = [...packs, pack('imp2', 'Imported two', false)];
      manager.refresh('imp2');
      await settleAsync();
      description().blur();
      await settleAsync();
      expectSavedOnce('Imported meanwhile');
    });

    it('leaves the focus and the text alone on a refresh that keeps the pack', async () => {
      manager.open('u1');
      edit('Still typing');
      manager.refresh();
      await settleAsync();
      expect(document.activeElement).toBe(description());
      expect(description().value).toBe('Still typing');
      expect(registry.setPackMetadata).not.toHaveBeenCalled();
    });

    it('saves it to its own pack when the window is reopened on another one', async () => {
      manager.open('u1');
      edit('Reopened');
      manager.open('u2');
      await settleAsync();
      expectSavedOnce('Reopened');
    });

    it('stores it nowhere when its pack is deleted', async () => {
      let release: () => void = () => undefined;
      vi.mocked(registry.deletePack).mockImplementationOnce(async (id) => {
        await new Promise<void>((done) => (release = done));
        packs = packs.filter((p) => p.id !== id);
        return OK;
      });
      manager.open('u1');
      document.getElementById('packs-delete-btn')?.click();
      await settleAsync();
      Array.from(document.querySelectorAll<HTMLButtonElement>('#choice-modal button'))
        .find((button) => button.textContent === 'Delete')
        ?.click();
      await settleAsync();
      edit('Gone with its pack');
      release();
      await settleAsync();
      description().blur();
      await settleAsync();
      expect(registry.deletePack).toHaveBeenCalledWith('u1');
      expect(registry.setPackMetadata).not.toHaveBeenCalled();
    });

    it('saves it to its own pack when a new pack takes the selection', async () => {
      let release: () => void = () => undefined;
      vi.spyOn(registry, 'createUserPack').mockImplementation(async (name) => {
        await new Promise<void>((done) => (release = done));
        const created = pack('u3', name, true);
        packs = [...packs, created];
        return { ...OK, pack: created };
      });
      manager.open('u1');
      document.getElementById('packs-new-btn')?.click();
      (document.getElementById('packs-new-input') as HTMLInputElement).value = 'Mine C';
      document.getElementById('packs-new-create-btn')?.click();
      edit('Typed while creating');
      release();
      await settleAsync();
      description().blur();
      await settleAsync();
      expectSavedOnce('Typed while creating');
    });

    it('saves the edits of two packs made during one slow write', async () => {
      const release = holdNextWrite();
      manager.open('u1');
      leaveWith(author(), 'Someone');
      leaveWith(description(), 'First pack');
      selectRow('Mine A');
      leaveWith(description(), 'Second pack');
      release();
      await settleAsync();
      expect(writes()).toEqual([
        ['u1', { author: 'Someone' }],
        ['u1', { description: 'First pack' }],
        ['u2', { description: 'Second pack' }]
      ]);
    });

    it('stores the newest text last when it replaces a queued one', async () => {
      const releaseFirst = holdNextWrite();
      manager.open('u1');
      leaveWith(author(), 'First');
      leaveWith(author(), 'Second');
      leaveWith(description(), 'd1');
      // The queued author is stored slowly too, while the description still waits.
      const releaseSecond = holdNextWrite();
      releaseFirst();
      await settleAsync();
      leaveWith(description(), 'd2');
      releaseSecond();
      await settleAsync();
      expect(writes().at(-1)).toEqual(['u1', { description: 'd2' }]);
      expect(writes()).not.toContainEqual(['u1', { description: 'd1' }]);
    });

    it('does not store a queued edit cancelled with Escape', async () => {
      const release = holdNextWrite();
      manager.open('u1');
      leaveWith(author(), 'Someone');
      leaveWith(description(), 'Cancelled');
      description().focus();
      pressKey(description(), 'Escape');
      description().blur();
      release();
      await settleAsync();
      expect(writes()).toEqual([['u1', { author: 'Someone' }]]);
      expect(description().value).toBe('');
    });

    it('shows the waiting text when its pack is chosen again', async () => {
      const release = holdNextWrite();
      manager.open('u1');
      leaveWith(author(), 'Someone');
      leaveWith(description(), 'Waiting');
      selectRow('Mine A');
      expect(description().value).toBe('');
      selectRow('Mine B');
      expect(description().value).toBe('Waiting');
      release();
      await settleAsync();
    });

    it('describes the description field with one hint, worded for keys and for fingers', () => {
      manager.open('u1');
      const ids = description().getAttribute('aria-describedby')?.split(/\s+/) ?? [];
      expect(ids).toEqual(['packs-description-hint']);
      const hint = document.getElementById(ids[0]);
      expect(hint?.querySelectorAll(':scope > .keys-only')).toHaveLength(1);
      expect(hint?.querySelectorAll(':scope > .touch-only')).toHaveLength(1);
    });
  });

  describe('moving levels', () => {
    it('keeps focus on the moved row when moving down', async () => {
      manager.open('u1');
      levelButton('l1', 'down').click();
      await settleAsync();
      expect(levelOrder()).toEqual(['l2', 'l1', 'l3']);
      expect(document.activeElement).toBe(levelButton('l1', 'down'));
    });

    it('keeps focus on the moved row when moving up', async () => {
      manager.open('u1');
      levelButton('l3', 'up').click();
      await settleAsync();
      expect(levelOrder()).toEqual(['l1', 'l3', 'l2']);
      expect(document.activeElement).toBe(levelButton('l3', 'up'));
    });

    it('moves focus to a sibling control when the row reaches the end and its arrow is disabled', async () => {
      manager.open('u1');
      levelButton('l2', 'down').click();
      await settleAsync();
      expect(levelOrder()).toEqual(['l1', 'l3', 'l2']);
      // The disabled arrow cannot hold focus: it goes to the first enabled button of the same row.
      expect(levelButton('l2', 'down').disabled).toBe(true);
      expect(document.activeElement).toBe(levelButton('l2', 'edit'));
    });
  });

  describe('deleting', () => {
    it('asks before deleting a pack and does nothing on Cancel', async () => {
      manager.open('u1');
      document.getElementById('packs-delete-btn')?.click();
      await settleAsync();
      expect(document.getElementById('choice-modal')?.classList.contains('hidden')).toBe(false);
      expect(registry.deletePack).not.toHaveBeenCalled();
      pressKey(document.activeElement as Element, 'Escape');
      await settleAsync();
      expect(registry.deletePack).not.toHaveBeenCalled();
      expect(rowNames()).toContain('Mine B');
    });

    it('deletes the pack once the confirmation is accepted', async () => {
      manager.open('u1');
      document.getElementById('packs-delete-btn')?.click();
      await settleAsync();
      const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('#choice-modal-actions button')).find(
        (b) => b.classList.contains('primary')
      );
      confirm?.click();
      await settleAsync();
      expect(registry.deletePack).toHaveBeenCalledWith('u1');
      expect(rowNames()).not.toContain('Mine B');
      expect(host.libraryChanged).toHaveBeenCalledWith({ deletedPackIds: ['u1'] });
    });

    it('asks before deleting a level and does nothing on Cancel', async () => {
      manager.open('u1');
      levelButton('l2', 'delete').click();
      await settleAsync();
      expect(document.getElementById('confirm-modal')?.classList.contains('hidden')).toBe(false);
      document.getElementById('confirm-cancel-btn')?.click();
      await settleAsync();
      expect(registry.removeLevelFromPack).not.toHaveBeenCalled();
      expect(levelOrder()).toEqual(['l1', 'l2', 'l3']);
    });

    it('deletes the level once the confirmation is accepted', async () => {
      manager.open('u1');
      levelButton('l2', 'delete').click();
      await settleAsync();
      document.getElementById('confirm-ok-btn')?.click();
      await settleAsync();
      expect(registry.removeLevelFromPack).toHaveBeenCalledWith('u1', 'l2');
      expect(levelOrder()).toEqual(['l1', 'l3']);
    });
  });

  describe('dragging levels', () => {
    const ROW_HEIGHT = 100;

    /** happy-dom does no layout: give each level row a box so the pointer can be placed between rows. */
    function layoutRows(): void {
      document.querySelectorAll<HTMLElement>('#packs-levels-list > .packs-level').forEach((el, i) => {
        el.getBoundingClientRect = () =>
          ({ top: i * ROW_HEIGHT, bottom: (i + 1) * ROW_HEIGHT, height: ROW_HEIGHT, left: 0, right: 0, width: 0 }) as DOMRect;
      });
    }

    function handle(levelId: string): HTMLButtonElement {
      const el = document.querySelector<HTMLButtonElement>(`[data-drag-handle="${levelId}"]`);
      if (!el) throw new Error(`No handle for ${levelId}`);
      return el;
    }

    function pointer(target: Element, type: string, clientY: number): void {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, { pointerId: 1, pointerType: 'mouse', button: 0, clientY });
      target.dispatchEvent(event);
    }

    it('drops a level at the slot under the pointer, keeps focus on its handle and announces the position', async () => {
      manager.open('u1');
      layoutRows();
      pointer(handle('l1'), 'pointerdown', 50);
      pointer(handle('l1'), 'pointermove', 160);
      expect(document.querySelector('.packs-level-dragging')?.getAttribute('data-level-id')).toBe('l1');
      expect(document.querySelectorAll('.packs-drop-before')).toHaveLength(1);
      pointer(handle('l1'), 'pointermove', 260);
      expect(document.querySelectorAll('.packs-drop-after, .packs-drop-before')).toHaveLength(1);
      pointer(handle('l1'), 'pointerup', 260);
      await settleAsync();
      expect(registry.moveLevelToIndex).toHaveBeenCalledWith('u1', 'l1', 2);
      expect(levelOrder()).toEqual(['l2', 'l3', 'l1']);
      expect(document.activeElement).toBe(handle('l1'));
      expect(document.getElementById('packs-live')?.textContent).toBe('Level "Level l1" moved to position 3 of 3.');
      expect(document.querySelector('.packs-drop-before, .packs-drop-after, .packs-level-dragging')).toBeNull();
    });

    it('does nothing when dropped where it started or after a tiny move', async () => {
      manager.open('u1');
      layoutRows();
      pointer(handle('l2'), 'pointerdown', 150);
      pointer(handle('l2'), 'pointermove', 152);
      pointer(handle('l2'), 'pointerup', 152);
      pointer(handle('l2'), 'pointerdown', 150);
      pointer(handle('l2'), 'pointermove', 170);
      pointer(handle('l2'), 'pointerup', 170);
      await settleAsync();
      expect(registry.moveLevelToIndex).not.toHaveBeenCalled();
    });

    it('cancels on Escape without closing the dialog', async () => {
      manager.open('u1');
      layoutRows();
      pointer(handle('l1'), 'pointerdown', 50);
      pointer(handle('l1'), 'pointermove', 260);
      const event = pressKey(handle('l1'), 'Escape');
      expect(event.defaultPrevented).toBe(true);
      pointer(handle('l1'), 'pointerup', 260);
      await settleAsync();
      expect(registry.moveLevelToIndex).not.toHaveBeenCalled();
      expect(manager.isOpen()).toBe(true);
      expect(document.querySelector('.packs-drop-before, .packs-drop-after, .packs-level-dragging')).toBeNull();
      expect(levelOrder()).toEqual(['l1', 'l2', 'l3']);
    });

    it('offers no handle on a pack with a single level', () => {
      manager.open('imp1');
      expect(document.querySelector('[data-drag-handle]')).toBeNull();
      expect(document.querySelector('.packs-drag-spacer')).not.toBeNull();
    });

    it('does not start while a rename is being stored', async () => {
      let finish: (value: typeof OK) => void = () => undefined;
      vi.mocked(registry.renamePack).mockImplementation(() => new Promise((resolve) => (finish = resolve)));
      manager.open('u1');
      layoutRows();
      nameInput().value = 'Slow';
      pressKey(nameInput(), 'Enter');
      pointer(handle('l1'), 'pointerdown', 50);
      pointer(handle('l1'), 'pointermove', 260);
      pointer(handle('l1'), 'pointerup', 260);
      await settleAsync();
      expect(registry.moveLevelToIndex).not.toHaveBeenCalled();
      finish(OK);
      await settleAsync();
    });

    it('moves a level with the arrow keys on its handle and keeps focus there', async () => {
      manager.open('u1');
      pressKey(handle('l1'), 'ArrowDown');
      await settleAsync();
      expect(registry.moveLevelInPack).toHaveBeenCalledWith('u1', 0, 1);
      expect(levelOrder()).toEqual(['l2', 'l1', 'l3']);
      expect(document.activeElement).toBe(handle('l1'));
    });
  });

  describe('thumbnails', () => {
    const putImageData = vi.fn();

    beforeEach(() => {
      putImageData.mockClear();
      vi.stubGlobal('ImageData', class FakeImageData {
        public constructor(
          public data: Uint8ClampedArray,
          public width: number,
          public height: number
        ) {}
      });
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
        (() => ({ putImageData })) as unknown as HTMLCanvasElement['getContext']
      );
      const drawable = (id: string) =>
        ({ id, winRule: 'targets', terrain: [['floor', 'wall']], items: [[null, null]], entities: [], playerStart: { x: 0, y: 0 } }) as unknown as CompiledLevel;
      packs = [{ ...pack('u1', 'Mine B', true), levels: [drawable('l1'), drawable('l2')] } as LevelPack, pack('u2', 'Mine A', true)];
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('puts a decorative canvas on each level row and the first level on the library row', () => {
      manager.open('u1');
      const canvases = document.querySelectorAll<HTMLCanvasElement>('#packs-levels-list canvas');
      expect(canvases).toHaveLength(2);
      canvases.forEach((c) => expect(c.getAttribute('aria-hidden')).toBe('true'));
      expect(document.querySelectorAll('#packs-library-list canvas')).toHaveLength(1);
      expect(document.querySelectorAll('#packs-library-list .packs-thumb-empty')).toHaveLength(1);
      expect(document.querySelector('.packs-level-title')?.textContent).toBe('Level l1');
    });

    it('draws each canvas with one putImageData, at once without IntersectionObserver', () => {
      vi.stubGlobal('IntersectionObserver', undefined);
      manager.open('u1');
      expect(putImageData).toHaveBeenCalledTimes(3);
    });

    it('waits for a canvas to scroll into view when IntersectionObserver exists', () => {
      let notify: IntersectionObserverCallback = () => undefined;
      vi.stubGlobal('IntersectionObserver', class {
        public constructor(callback: IntersectionObserverCallback) {
          notify = callback;
        }
        public observe(): void {}
        public unobserve(): void {}
        public disconnect(): void {}
      });
      manager.open('u1');
      expect(putImageData).not.toHaveBeenCalled();
      const first = document.querySelector('#packs-levels-list canvas') as HTMLCanvasElement;
      notify([{ isIntersecting: true, target: first } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
      expect(putImageData).toHaveBeenCalledTimes(1);
    });
  });

  describe('pack metadata', () => {
    function authorInput(): HTMLInputElement {
      return document.getElementById('packs-author-input') as HTMLInputElement;
    }
    function descriptionInput(): HTMLTextAreaElement {
      return document.getElementById('packs-description-input') as HTMLTextAreaElement;
    }

    it('shows the stored author and description in the header', () => {
      packs = [{ ...pack('u1', 'Mine', true, ['l1']), author: 'Ann', description: 'Line 1\nLine 2' } as LevelPack];
      manager.open('u1');
      expect(authorInput().value).toBe('Ann');
      expect(descriptionInput().value).toBe('Line 1\nLine 2');
    });

    it('shows the author, muted, on the library row only when there is one', () => {
      packs = [{ ...pack('u1', 'Mine', true, ['l1']), author: 'Ann' } as LevelPack, pack('u2', 'Other', true)];
      manager.open('u1');
      const authors = Array.from(document.querySelectorAll('#packs-library-list .packs-row-author')).map((el) => el.textContent);
      expect(authors).toEqual(['by Ann']);
    });

    it('commits the author on Enter and on blur', async () => {
      manager.open('u1');
      authorInput().value = ' Ann ';
      pressKey(authorInput(), 'Enter');
      await settleAsync();
      expect(registry.setPackMetadata).toHaveBeenCalledWith('u1', { author: 'Ann' });
      expect(document.querySelector('#packs-library-list .packs-row-author')?.textContent).toBe('by Ann');
      authorInput().value = 'Bob';
      authorInput().dispatchEvent(new Event('blur'));
      await settleAsync();
      expect(registry.setPackMetadata).toHaveBeenLastCalledWith('u1', { author: 'Bob' });
    });

    it('does not store an unchanged field', async () => {
      manager.open('u1');
      authorInput().value = '   ';
      pressKey(authorInput(), 'Enter');
      await settleAsync();
      expect(registry.setPackMetadata).not.toHaveBeenCalled();
    });

    it('lets Enter add a line in the description and commits on Ctrl+Enter', async () => {
      manager.open('u1');
      descriptionInput().value = 'A\nB';
      const plain = pressKey(descriptionInput(), 'Enter');
      expect(plain.defaultPrevented).toBe(false);
      expect(registry.setPackMetadata).not.toHaveBeenCalled();
      const ctrl = pressKey(descriptionInput(), 'Enter', { ctrlKey: true });
      expect(ctrl.defaultPrevented).toBe(true);
      await settleAsync();
      expect(registry.setPackMetadata).toHaveBeenCalledWith('u1', { description: 'A\nB' });
    });

    it('cancels on Escape: restores the field, stores nothing and keeps the dialog open', async () => {
      packs = [{ ...pack('u1', 'Mine', true, ['l1']), author: 'Ann' } as LevelPack];
      manager.open('u1');
      authorInput().focus();
      authorInput().value = 'Discarded';
      pressKey(authorInput(), 'Escape');
      await settleAsync();
      expect(authorInput().value).toBe('Ann');
      expect(registry.setPackMetadata).not.toHaveBeenCalled();
      expect(manager.isOpen()).toBe(true);
    });

    it('reports a change that could not be stored', async () => {
      vi.mocked(registry.setPackMetadata).mockResolvedValue({ ok: false, persisted: false });
      manager.open('u1');
      authorInput().value = 'Ann';
      pressKey(authorInput(), 'Enter');
      await settleAsync();
      expect(host.notify).toHaveBeenCalled();
      expect(authorInput().value).toBe('');
    });
  });

  describe('metadata and drag interplay', () => {
    const ROW_HEIGHT = 100;
    const authorEl = () => document.getElementById('packs-author-input') as HTMLInputElement;
    const descriptionEl = () => document.getElementById('packs-description-input') as HTMLTextAreaElement;

    function pointer(target: Element, type: string, clientY: number): void {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, { pointerId: 1, pointerType: 'mouse', button: 0, clientY });
      target.dispatchEvent(event);
    }

    function layoutRows(): void {
      document.querySelectorAll<HTMLElement>('#packs-levels-list > .packs-level').forEach((el, i) => {
        el.getBoundingClientRect = () =>
          ({ top: i * ROW_HEIGHT, bottom: (i + 1) * ROW_HEIGHT, height: ROW_HEIGHT, left: 0, right: 0, width: 0 }) as DOMRect;
      });
    }

    it('keeps the text typed in the description while the author save completes', async () => {
      let finish: (value: typeof OK) => void = () => undefined;
      vi.mocked(registry.setPackMetadata).mockImplementationOnce(async (id, patch) => {
        await new Promise<typeof OK>((resolve) => (finish = resolve));
        packs = packs.map((p) => (p.id === id ? ({ ...p, ...patch } as LevelPack) : p));
        return OK;
      });
      manager.open('u1');
      authorEl().focus();
      authorEl().value = 'Ann';
      authorEl().dispatchEvent(new Event('blur'));
      descriptionEl().focus();
      descriptionEl().value = 'Being typed';
      finish(OK);
      await settleAsync();
      expect(registry.setPackMetadata).toHaveBeenCalledWith('u1', { author: 'Ann' });
      expect(descriptionEl().value).toBe('Being typed');
      expect(authorEl().value).toBe('Ann');
    });

    it('queues a blur that arrives while another field is being stored', async () => {
      let finish: (value: typeof OK) => void = () => undefined;
      vi.mocked(registry.setPackMetadata).mockImplementationOnce(async (id, patch) => {
        await new Promise<typeof OK>((resolve) => (finish = resolve));
        packs = packs.map((p) => (p.id === id ? ({ ...p, ...patch } as LevelPack) : p));
        return OK;
      });
      manager.open('u1');
      authorEl().value = 'Ann';
      authorEl().dispatchEvent(new Event('blur'));
      descriptionEl().value = 'Notes';
      descriptionEl().dispatchEvent(new Event('blur'));
      finish(OK);
      await settleAsync();
      expect(registry.setPackMetadata).toHaveBeenCalledTimes(2);
      expect(registry.setPackMetadata).toHaveBeenLastCalledWith('u1', { description: 'Notes' });
    });

    it('writes nothing when a field is focused and left while its stored form differs only by spacing or line ends', async () => {
      packs = [{ ...pack('u1', 'Mine', true, ['l1']), author: 'Ann Bob', description: 'a\nb' } as LevelPack];
      manager.open('u1');
      authorEl().value = 'Ann   Bob ';
      authorEl().dispatchEvent(new Event('blur'));
      descriptionEl().value = 'a \r\nb';
      descriptionEl().dispatchEvent(new Event('blur'));
      await settleAsync();
      expect(registry.setPackMetadata).not.toHaveBeenCalled();
    });

    it('lets a drag started right after editing a field survive the blur commit', async () => {
      manager.open('u1');
      layoutRows();
      authorEl().value = 'Ann';
      const handleEl = document.querySelector('[data-drag-handle="l1"]') as HTMLElement;
      pointer(handleEl, 'pointerdown', 50);
      authorEl().dispatchEvent(new Event('blur'));
      await settleAsync();
      pointer(handleEl, 'pointermove', 260);
      pointer(handleEl, 'pointerup', 260);
      await settleAsync();
      expect(registry.setPackMetadata).toHaveBeenCalledWith('u1', { author: 'Ann' });
      expect(registry.moveLevelToIndex).toHaveBeenCalledWith('u1', 'l1', 2);
    });

    it('ends a drag in flight when the manager closes', () => {
      manager.open('u1');
      layoutRows();
      const handleEl = document.querySelector('[data-drag-handle="l1"]') as HTMLElement;
      pointer(handleEl, 'pointerdown', 50);
      pointer(handleEl, 'pointermove', 260);
      manager.close();
      expect(document.querySelector('.packs-level-dragging')).toBeNull();
      pointer(handleEl, 'pointerup', 260);
      expect(registry.moveLevelToIndex).not.toHaveBeenCalled();
    });

    it('keeps scrolling while the pointer rests at the edge of the scrolling column, then stops on drop', () => {
      const frames: FrameRequestCallback[] = [];
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
      vi.stubGlobal('cancelAnimationFrame', () => frames.splice(0));
      manager.open('u1');
      layoutRows();
      const column = document.getElementById('packs-detail') as HTMLElement;
      column.getBoundingClientRect = () => ({ top: 0, bottom: 300, height: 300, left: 0, right: 0, width: 0 }) as DOMRect;
      const handleEl = document.querySelector('[data-drag-handle="l1"]') as HTMLElement;
      pointer(handleEl, 'pointerdown', 50);
      pointer(handleEl, 'pointermove', 295);
      const before = column.scrollTop;
      frames.shift()?.(0);
      frames.shift()?.(0);
      expect(column.scrollTop).toBeGreaterThan(before);
      expect(frames).toHaveLength(1);
      pointer(handleEl, 'pointerup', 295);
      expect(frames).toHaveLength(0);
      vi.unstubAllGlobals();
    });
  });

  describe('status line of the window', () => {
    it('shows a message in the window, tells the live region, and clears it when the window closes', () => {
      manager.open('u1');
      manager.showMessage('Could not save.');
      const line = document.getElementById('packs-status');
      expect(line?.textContent).toBe('Could not save.');
      expect(line?.getAttribute('aria-hidden')).toBe('true');
      expect(document.getElementById('packs-live')?.textContent).toBe('Could not save.');
      manager.close();
      expect(line?.textContent).toBe('');
    });

    it('clears the message after the toast duration', async () => {
      const { TOAST_DURATION_MS } = await import('./uiConstants');
      vi.useFakeTimers();
      try {
        manager.open('u1');
        manager.showMessage('Pack duplicated.');
        vi.advanceTimersByTime(TOAST_DURATION_MS - 1);
        expect(document.getElementById('packs-status')?.textContent).toBe('Pack duplicated.');
        vi.advanceTimersByTime(1);
        expect(document.getElementById('packs-status')?.textContent).toBe('');
      } finally {
        vi.useRealTimers();
      }
    });
  });
});

describe('origin of the packs (DOM)', () => {
  /** A level that carries only the field its origin is read from. */
  function originLevel(id: string, fields: Record<string, unknown>): CompiledLevel {
    return { id, winRule: 'targets', ...fields } as unknown as CompiledLevel;
  }

  function useOriginPacks(): void {
    packs = [
      { id: 'p-cc1', name: 'CC1 pack', builtIn: false, userCreated: false, levels: [originLevel('a', { ruleset: 'lynx' })] },
      { id: 'p-cc2', name: 'CC2 pack', builtIn: false, userCreated: false, levels: [originLevel('b', { cc2: { coverage: { verdict: 'exact', lost: [], approx: [] } } })] },
      { id: 'p-cc3d', name: 'CC3D pack', builtIn: false, userCreated: false, levels: [originLevel('c', { cc3dSource: {} })] },
      { id: 'p-own', name: 'Own pack', builtIn: false, userCreated: true, levels: [originLevel('d', {})] }
    ] as unknown as LevelPack[];
  }

  function chooseOrigin(value: string): void {
    const select = document.getElementById('packs-origin-filter') as HTMLSelectElement;
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function rowBadges(label: string): string[] {
    const row = Array.from(document.querySelectorAll<HTMLElement>('#packs-library-list .packs-row')).find(
      (el) => el.querySelector('.packs-row-name')?.textContent === label
    );
    return Array.from(row?.querySelectorAll('.packs-badge') ?? []).map((el) => el.textContent ?? '');
  }

  it('shows the origin next to the engine badge and leaves the engine badge as it was', () => {
    useOriginPacks();
    manager.open();
    expect(rowBadges('CC1 pack')).toEqual(expect.arrayContaining(['Lynx', 'CC1']));
    expect(rowBadges('CC2 pack')).toEqual(['Epoxy', 'Sokoban', 'CC2', 'imported']);
    expect(rowBadges('CC3D pack')).toEqual(['Epoxy', 'Sokoban', 'CC3D', 'imported']);
    expect(rowBadges('Own pack')).toEqual(['Epoxy', 'Sokoban']);
  });

  it('finds an imported CC2 or CC3D pack by its origin, which the engine filter could not', () => {
    useOriginPacks();
    manager.open();
    chooseOrigin('cc2');
    expect(rowNames()).toEqual(['CC2 pack']);
    chooseOrigin('cc3d');
    expect(rowNames()).toEqual(['CC3D pack']);
    chooseOrigin('cc1');
    expect(rowNames()).toEqual(['CC1 pack']);
    chooseOrigin('all');
    expect(rowNames()).toHaveLength(4);
  });

  it('words the Lynx notice for every Lynx pack, an MS pack included', () => {
    useOriginPacks();
    manager.open('p-cc1');
    const notice = document.getElementById('packs-lynx-notice');
    expect(notice?.classList.contains('hidden')).toBe(false);
    expect(notice?.textContent).toContain('MS rules');
    expect(notice?.textContent).not.toMatch(/not available/i);
  });
});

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

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RENDER_STYLES, type RenderStyleId } from '../render/styles/renderStyles';
import type { PlayerSkinId } from '../render/playerSkin';
import { mountModals, pressKey, resetWindowListeners, stubLayout, trackWindowListeners } from '../test/domFixture';

trackWindowListeners();

async function setup(style: RenderStyleId = 'classic90', skin: PlayerSkinId = 'default') {
  vi.resetModules();
  resetWindowListeners();
  mountModals('appearance-panel');
  const opener = document.createElement('button');
  const themes = document.createElement('select');
  themes.id = 'theme-select';
  themes.innerHTML = '<option value="auto">auto</option><option value="lab">lab</option>';
  document.body.append(opener, themes);
  stubLayout();
  const board = document.createElement('canvas');
  board.scrollIntoView = vi.fn();
  document.body.append(board);
  const { AppearancePanel } = await import('./appearancePanel');
  const state = { style, skin };
  const host = {
    style: () => state.style,
    playerSkin: () => state.skin,
    applyStyle: vi.fn((next: RenderStyleId) => {
      state.style = next;
    }),
    applySkin: vi.fn((next: PlayerSkinId) => {
      state.skin = next;
    }),
    applyTheme: vi.fn(),
    board: () => board,
    layoutChanged: vi.fn()
  };
  const panel = new AppearancePanel(host);
  panel.bind();
  return { panel, host, state, opener, board };
}

const layer = () => document.getElementById('appearance-panel') as HTMLElement;
const card = (group: 'styles' | 'heroes', id: string) =>
  layer().querySelector<HTMLButtonElement>(`#appearance-${group} [data-choice="${id}"]`) as HTMLButtonElement;
const pressed = (group: 'styles' | 'heroes') =>
  Array.from(layer().querySelectorAll<HTMLElement>(`#appearance-${group} [aria-pressed="true"]`), (el) => el.dataset.choice);
const message = () => document.getElementById('appearance-message')?.textContent;

describe('appearance panel', () => {
  beforeEach(() => {
    document.body.className = '';
  });

  it('asks for no picture before it is opened', async () => {
    await setup();
    expect(layer().querySelectorAll('img')).toHaveLength(0);
  });

  it('shows every style and hero with its name, its picture and a pressed state', async () => {
    const { panel, opener } = await setup();
    panel.open(opener);
    expect(layer().querySelectorAll('#appearance-styles button')).toHaveLength(RENDER_STYLES.length);
    expect(layer().querySelectorAll('#appearance-heroes button')).toHaveLength(14);
    for (const button of layer().querySelectorAll<HTMLButtonElement>('.appearance-choice')) {
      expect(button.textContent?.trim()).toBeTruthy();
      expect(button.hasAttribute('aria-pressed')).toBe(true);
      expect(button.querySelector('img')?.getAttribute('src')).toBeTruthy();
    }
    expect(pressed('styles')).toEqual(['classic90']);
    expect(pressed('heroes')).toEqual(['standard']);
    expect(document.activeElement).toBe(card('styles', 'classic90'));
  });

  it('brings the pressed card of a sideways row to the middle of it', async () => {
    const { panel, opener } = await setup();
    const box = (left: number, width: number) => ({ left, width, right: left + width }) as DOMRect;
    const rects = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      // The card moves with its row, as on screen.
      return this.getAttribute('aria-pressed') === 'true' ? box(500 - (this.parentElement?.scrollLeft ?? 0), 96) : box(0, 300);
    });
    panel.open(opener);
    expect(document.getElementById('appearance-styles')?.scrollLeft).toBe(398);
    expect(document.getElementById('appearance-heroes')?.scrollLeft).toBe(398);
    rects.mockRestore();
  });

  it('closes on Escape and gives focus back to the opener', async () => {
    const { panel, opener } = await setup();
    opener.focus();
    panel.open(opener);
    expect(document.body.classList.contains('appearance-open')).toBe(true);
    pressKey(document.activeElement as Element, 'Escape');
    expect(layer().classList.contains('hidden')).toBe(true);
    expect(document.body.classList.contains('appearance-open')).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it('as a lower sheet, brings the board to the top and gives the scroll position back', async () => {
    const { panel, host, opener, board } = await setup();
    const media = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    const root = document.documentElement;
    root.scrollTop = 0;
    board.scrollIntoView = vi.fn(() => {
      root.scrollTop = 300;
    });
    panel.open(opener);
    expect(board.scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
    expect(panel.lowerSheet()).toBe(layer().querySelector('.appearance-card'));
    expect(host.layoutChanged).toHaveBeenCalledTimes(1);
    pressKey(document.activeElement as Element, 'Escape');
    expect(root.scrollTop).toBe(0);
    expect(panel.lowerSheet()).toBeNull();
    expect(host.layoutChanged).toHaveBeenCalledTimes(2);
    media.mockRestore();
  });

  it('as a side panel, leaves the page where it is and covers nothing below the board', async () => {
    const { panel, opener, board } = await setup();
    const media = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false } as MediaQueryList);
    panel.open(opener);
    expect(board.scrollIntoView).not.toHaveBeenCalled();
    expect(panel.lowerSheet()).toBeNull();
    media.mockRestore();
  });

  it('moves between cards with the arrows', async () => {
    const { panel, opener } = await setup('modern');
    panel.open(opener);
    const first = card('styles', 'modern');
    pressKey(first, 'ArrowRight');
    expect(document.activeElement).toBe(card('styles', 'retro'));
    pressKey(document.activeElement as Element, 'ArrowLeft');
    expect(document.activeElement).toBe(first);
  });

  it('switches to the dungeon style for a painted hero and says so', async () => {
    const { panel, host, opener } = await setup('classic90');
    panel.open(opener);
    card('heroes', 'hero_dwarf').click();
    expect(host.applyStyle).toHaveBeenCalledWith('runeward_dungeon');
    expect(host.applySkin).toHaveBeenCalledWith('hero_dwarf');
    expect(pressed('styles')).toEqual(['runeward_dungeon']);
    expect(pressed('heroes')).toEqual(['hero_dwarf']);
    const { t } = await import('../i18n/I18nManager');
    expect(message()).toContain(t('app.header.graphics_runeward_dungeon.action'));
  });

  it('switches to the Circuit style for the explorer and says so', async () => {
    const { panel, host, opener } = await setup('retro');
    panel.open(opener);
    card('heroes', 'hero_explorer').click();
    expect(host.applyStyle).toHaveBeenCalledWith('circuit');
    expect(host.applySkin).toHaveBeenCalledWith('hero_explorer');
    expect(pressed('styles')).toEqual(['circuit']);
    expect(pressed('heroes')).toEqual(['hero_explorer']);
    const { t } = await import('../i18n/I18nManager');
    expect(message()).toContain(t('app.header.graphics_circuit.action'));
  });

  it('switches to the Toy style for the astronaut and says so', async () => {
    const { panel, host, opener } = await setup('retro');
    panel.open(opener);
    card('heroes', 'hero_astronaut').click();
    expect(host.applyStyle).toHaveBeenCalledWith('toy');
    expect(host.applySkin).toHaveBeenCalledWith('hero_astronaut');
    expect(pressed('styles')).toEqual(['toy']);
    expect(pressed('heroes')).toEqual(['hero_astronaut']);
    const { t } = await import('../i18n/I18nManager');
    expect(message()).toContain(t('app.header.graphics_toy.action'));
  });

  it('switches to the Space Saga style for the pilgrim and says so', async () => {
    const { panel, host, opener } = await setup('retro');
    panel.open(opener);
    card('heroes', 'hero_pilgrim').click();
    expect(host.applyStyle).toHaveBeenCalledWith('saga');
    expect(host.applySkin).toHaveBeenCalledWith('hero_pilgrim');
    expect(pressed('styles')).toEqual(['saga']);
    expect(pressed('heroes')).toEqual(['hero_pilgrim']);
    const { t } = await import('../i18n/I18nManager');
    expect(message()).toContain(t('app.header.graphics_saga.action'));
  });

  it('says nothing when the style does not change', async () => {
    const { panel, host, opener } = await setup('runeward_dungeon');
    panel.open(opener);
    card('heroes', 'hero_rogue').click();
    card('styles', 'runeward_dungeon').click();
    expect(host.applyStyle).not.toHaveBeenCalled();
    expect(message()).toBe('');
  });

  it('keeps the knight pressed from the dungeon style to HD Neon', async () => {
    const { panel, opener } = await setup('runeward_dungeon');
    panel.open(opener);
    card('heroes', 'hero_knight').click();
    card('styles', 'modern').click();
    expect(pressed('heroes')).toEqual(['hero_knight']);
  });

  it('disables the biome with its reason where it does nothing', async () => {
    const { panel, host, opener } = await setup('runeward');
    panel.open(opener);
    const select = document.getElementById('appearance-biome-select') as HTMLSelectElement;
    const reason = document.getElementById('appearance-biome-reason') as HTMLElement;
    expect(select.disabled).toBe(true);
    expect(reason.classList.contains('hidden')).toBe(false);
    expect(reason.textContent).toBeTruthy();
    card('styles', 'sepia').click();
    expect(select.disabled).toBe(false);
    expect(reason.classList.contains('hidden')).toBe(true);
    select.value = 'lab';
    select.dispatchEvent(new Event('change'));
    expect(host.applyTheme).toHaveBeenCalledWith('lab');
  });
});

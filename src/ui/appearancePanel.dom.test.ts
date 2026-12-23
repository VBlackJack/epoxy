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
    applyTheme: vi.fn()
  };
  const panel = new AppearancePanel(host);
  panel.bind();
  return { panel, host, state, opener };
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
    expect(layer().querySelectorAll('#appearance-heroes button')).toHaveLength(11);
    for (const button of layer().querySelectorAll<HTMLButtonElement>('.appearance-choice')) {
      expect(button.textContent?.trim()).toBeTruthy();
      expect(button.hasAttribute('aria-pressed')).toBe(true);
      expect(button.querySelector('img')?.getAttribute('src')).toBeTruthy();
    }
    expect(pressed('styles')).toEqual(['classic90']);
    expect(pressed('heroes')).toEqual(['standard']);
    expect(document.activeElement).toBe(card('styles', 'classic90'));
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

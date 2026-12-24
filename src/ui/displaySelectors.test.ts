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

/** The pictures drawn outside the board follow a theme change in the styles that draw with the theme. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => ({
  AudioManager: { setThemeTrack: vi.fn() }
}));

import type { GraphicsStyle } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { DisplaySelectors, type DisplaySelectorsHost } from './displaySelectors';

function themeChanged(style: GraphicsStyle) {
  const editor = { buildUI: vi.fn(), render: vi.fn() };
  const renderer = { getStyle: () => style, setThemeId: vi.fn(), getThemeId: () => 'magma_core', getThemeAccent: () => null };
  const calls = { rebuildHudIcons: vi.fn(), updateHUD: vi.fn(), editor };
  const host = {
    renderer: () => renderer,
    editor: () => editor,
    isEditorMode: () => true,
    syncBoardBackdrop: () => undefined,
    saveUserSettings: () => undefined,
    rebuildHudIcons: calls.rebuildHudIcons,
    updateHUD: calls.updateHUD
  } as unknown as DisplaySelectorsHost;
  new DisplaySelectors(host).applyTheme('magma_core');
  return calls;
}

describe('theme change outside the board', () => {
  beforeEach(() => {
    loadTestConfigs();
    vi.stubGlobal('document', { getElementById: () => null });
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each<GraphicsStyle>(['runeward_dungeon', 'retro'])('rebuilds the icons, HUD and editor in %s', (style) => {
    const { rebuildHudIcons, updateHUD, editor } = themeChanged(style);
    for (const call of [rebuildHudIcons, updateHUD, editor.buildUI, editor.render]) expect(call).toHaveBeenCalledTimes(1);
  });

  it('leaves them alone in a style whose pictures ignore the theme', () => {
    const { rebuildHudIcons, updateHUD, editor } = themeChanged('runeward');
    for (const call of [rebuildHudIcons, updateHUD, editor.buildUI, editor.render]) expect(call).not.toHaveBeenCalled();
  });

  it('leaves them alone in the Circuit style, whose painted art has no biome', () => {
    const { rebuildHudIcons, updateHUD, editor } = themeChanged('circuit');
    for (const call of [rebuildHudIcons, updateHUD, editor.buildUI, editor.render]) expect(call).not.toHaveBeenCalled();
  });

  it('leaves them alone in the Toy style, whose painted art has no biome', () => {
    const { rebuildHudIcons, updateHUD, editor } = themeChanged('toy');
    for (const call of [rebuildHudIcons, updateHUD, editor.buildUI, editor.render]) expect(call).not.toHaveBeenCalled();
  });

  it('leaves them alone in the Space Saga style, whose painted art has no biome', () => {
    const { rebuildHudIcons, updateHUD, editor } = themeChanged('saga');
    for (const call of [rebuildHudIcons, updateHUD, editor.buildUI, editor.render]) expect(call).not.toHaveBeenCalled();
  });
});

describe('character choice', () => {
  beforeEach(() => loadTestConfigs());
  afterEach(() => vi.unstubAllGlobals());

  it('rebuilds the HUD icons, which hold the portrait, and keeps a saved skin the style does not offer', () => {
    const options: { value?: string; selected?: boolean }[] = [];
    const select = { innerHTML: '', value: '', appendChild: (option: object) => options.push(option), onchange: null as null | (() => void) };
    vi.stubGlobal('document', { getElementById: () => select, createElement: () => ({}) });
    const renderer = {
      characterFamily: () => 'heroes',
      stockHero: () => 'hero_knight',
      getPlayerSkin: () => 'runeward_scribe',
      setPlayerSkin: vi.fn()
    };
    const calls = { rebuildHudIcons: vi.fn(), updateHUD: vi.fn() };
    const host = {
      renderer: () => renderer,
      isEditorMode: () => false,
      syncBoardBackdrop: () => undefined,
      saveUserSettings: () => undefined,
      ensurePaintedArt: () => undefined,
      ...calls
    } as unknown as DisplaySelectorsHost;
    new DisplaySelectors(host).setupPlayerSkinSelector();
    expect(options.filter((option) => option.selected).map((option) => option.value)).toEqual(['default']);
    expect(options.map((option) => option.value)).not.toContain('hero_knight');
    expect(renderer.setPlayerSkin).not.toHaveBeenCalled();
    select.value = 'hero_dwarf';
    select.onchange?.();
    expect(renderer.setPlayerSkin).toHaveBeenCalledWith('hero_dwarf');
    expect(calls.rebuildHudIcons).toHaveBeenCalledTimes(1);
    expect(calls.updateHUD).toHaveBeenCalledTimes(1);
  });

  it('rebuilds the editor, whose palette shows the character', () => {
    const select = { innerHTML: '', value: '', appendChild: () => undefined, onchange: null as null | (() => void) };
    vi.stubGlobal('document', { getElementById: () => select, createElement: () => ({}) });
    const editor = { buildUI: vi.fn(), render: vi.fn() };
    const host = {
      renderer: () => ({ characterFamily: () => 'heroes', stockHero: () => null, getPlayerSkin: () => 'default', setPlayerSkin: () => undefined }),
      isEditorMode: () => true,
      editor: () => editor,
      syncBoardBackdrop: () => undefined,
      saveUserSettings: () => undefined,
      rebuildHudIcons: () => undefined,
      updateHUD: () => undefined,
      ensurePaintedArt: () => undefined
    };
    new DisplaySelectors(host as unknown as DisplaySelectorsHost).setupPlayerSkinSelector();
    select.value = 'hero_dwarf';
    select.onchange?.();
    expect(editor.buildUI).toHaveBeenCalledTimes(1);
  });

  it('asks for the sheets of the hero once it is applied', () => {
    vi.stubGlobal('document', { getElementById: () => null });
    let applied = 'default';
    const asked: string[] = [];
    const host = {
      renderer: () => ({ setPlayerSkin: (skin: string) => (applied = skin) }),
      isEditorMode: () => false,
      syncBoardBackdrop: () => undefined,
      saveUserSettings: () => undefined,
      rebuildHudIcons: () => undefined,
      updateHUD: () => undefined,
      ensurePaintedArt: () => asked.push(applied)
    };
    new DisplaySelectors(host as unknown as DisplaySelectorsHost).applyPlayerSkin('hero_explorer');
    expect(asked).toEqual(['hero_explorer']);
  });
});

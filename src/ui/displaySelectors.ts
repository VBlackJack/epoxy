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

import { i18n, t } from '../i18n/I18nManager';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { AudioManager } from '../audio/AudioManager';
import type { CompiledLevel } from '../core/types';
import type { LevelEditor } from '../editor/LevelEditor';
import type { PixelRenderer } from '../render/PixelRenderer';
import { AUTO_QUALITY_ID, parseQuality, QUALITY_LEVELS } from '../render/renderSettings';
import { effectivePlayerSkin, parsePlayerSkin, playerSkinLabelKey, playerSkinsForStyle, type PlayerSkinId } from '../render/playerSkin';
import { getRenderStyle } from '../render/styles/renderStyles';
import { AUTO_THEME_ID, BIOME_ACCENT_CSS_VAR, DEFAULT_THEME_ID } from './uiConstants';
import { byId } from './domLookup';

/** The display selectors of the header and the drawer: viewport size, theme, quality, character and language. */

/** What the display selectors ask of the shell; every member is read when a selector acts. */
export interface DisplaySelectorsHost {
  renderer(): PixelRenderer;
  /** The level on screen, which changes with every level. */
  levelOnScreen(): CompiledLevel;
  updateHUD(): void;
  saveUserSettings(): void;
  syncBoardBackdrop(): void;
  syncCameraInsets(): void;
  rebuildHudIcons(): void;
  /** Asks for the sheets the screen needs, and says so when the chosen hero's cannot load. */
  ensurePaintedArt(): void;
  isEditorMode(): boolean;
  /** The editor when it was built, null before that. */
  editor(): LevelEditor | null;
}

export class DisplaySelectors {
  constructor(private readonly host: DisplaySelectorsHost) {}

  /** The theme follows each level instead of the player's pick. */
  private autoThemeOn = true;

  get autoTheme(): boolean {
    return this.autoThemeOn;
  }

  set autoTheme(value: boolean) {
    this.autoThemeOn = value;
  }

  setupFovSelector(presets: number[], defaultTiles: number): void {
    const select = byId<HTMLSelectElement>('fov-select');
    if (!select) return;
    select.innerHTML = '';
    for (const p of presets) {
      const opt = document.createElement('option');
      opt.value = String(p);
      opt.textContent = t('app.header.fov_option.label', { size: p });
      if (p === defaultTiles) {
        opt.selected = true;
      }
      select.appendChild(opt);
    }
    select.addEventListener('change', () => {
      const val = Number(select.value);
      if (val > 0) {
        this.host.renderer().setViewportTiles(val);
        // The half tile of air beside the pad depends on the tile size.
        this.host.syncCameraInsets();
        this.host.saveUserSettings();
      }
    });
  }

  setupThemeSelector(): void {
    const select = byId<HTMLSelectElement>('theme-select');
    const themes = ConfigRegistry.getGame().themes;
    if (!select || !themes) return;
    select.innerHTML = '';
    const auto = document.createElement('option');
    auto.value = AUTO_THEME_ID;
    auto.textContent = t('app.themes.auto.label');
    auto.selected = this.autoThemeOn;
    select.appendChild(auto);
    for (const theme of Object.values(themes)) {
      const opt = document.createElement('option');
      opt.value = theme.id;
      opt.textContent = t(theme.i18nKey);
      if (!this.autoThemeOn && theme.id === this.host.renderer().getThemeId()) {
        opt.selected = true;
      }
      select.appendChild(opt);
    }
    select.onchange = () => {
      this.applyTheme(select.value);
    };
  }

  setupQualitySelector(): void {
    const select = byId<HTMLSelectElement>('quality-select');
    if (!select) return;
    select.innerHTML = '';
    for (const quality of [AUTO_QUALITY_ID, ...QUALITY_LEVELS]) {
      const opt = document.createElement('option');
      opt.value = quality;
      opt.textContent = t(`app.graphics_quality.${quality}.label`);
      opt.selected = quality === this.host.renderer().getQuality();
      select.appendChild(opt);
    }
    select.onchange = () => {
      this.host.renderer().setQuality(parseQuality(select.value));
      this.host.saveUserSettings();
    };
  }

  /** Fills the character selector; called again when the language changes. */
  setupPlayerSkinSelector(): void {
    const select = byId<HTMLSelectElement>('player-skin-select');
    if (!select) return;
    select.innerHTML = '';
    // A style offers the skins of its family only; a saved skin of another one looks like the default.
    const family = this.host.renderer().characterFamily();
    const stockHero = this.host.renderer().stockHero();
    const shown = effectivePlayerSkin(this.host.renderer().getPlayerSkin(), family, stockHero);
    for (const skin of playerSkinsForStyle(family, stockHero)) {
      const opt = document.createElement('option');
      opt.value = skin;
      opt.textContent = t(playerSkinLabelKey(skin, family, stockHero));
      opt.selected = skin === shown;
      select.appendChild(opt);
    }
    select.onchange = () => {
      this.applyPlayerSkin(parsePlayerSkin(select.value));
    };
  }

  applyPlayerSkin(skin: PlayerSkinId): void {
    this.host.renderer().setPlayerSkin(skin);
    this.host.ensurePaintedArt();
    this.setupPlayerSkinSelector();
    this.host.syncBoardBackdrop();
    this.host.saveUserSettings();
    // The HUD portrait is drawn with the skin.
    this.host.rebuildHudIcons();
    this.host.updateHUD();
    // The palette buttons of the player start hold the character too.
    if (this.host.isEditorMode()) this.host.editor()?.buildUI();
  }

  applyTheme(themeId: string): void {
    this.autoThemeOn = themeId === AUTO_THEME_ID;
    const select = byId<HTMLSelectElement>('theme-select');
    if (select) {
      select.value = themeId;
    }
    if (this.autoThemeOn) {
      this.showLevelTheme(this.host.levelOnScreen());
    } else {
      this.showTheme(themeId);
    }
    if (this.drawsThemedPictures()) this.host.updateHUD();
    this.host.saveUserSettings();
  }

  private showTheme(themeId: string): void {
    this.host.renderer().setThemeId(themeId);
    this.syncThemeAccent();
    this.host.syncBoardBackdrop();
    this.refreshThemedIcons();
    AudioManager.setThemeTrack(this.currentThemeTrackId());
  }

  /** Music track of the biome on screen; it plays in the Default music mode only. */
  currentThemeTrackId(): string | undefined {
    return ConfigRegistry.getGame().themes?.[this.host.renderer().getThemeId()]?.musicTrackId;
  }

  /** True for the styles whose icons follow the theme: sprites take its palette, painted art its biome. */
  private drawsThemedPictures(): boolean {
    const style = getRenderStyle(this.host.renderer().getStyle());
    return style.sprite !== null || (style.rasterAtlas !== null && style.themedBoard);
  }

  private refreshThemedIcons(): void {
    if (!this.drawsThemedPictures()) return;
    this.host.rebuildHudIcons();
    if (this.host.isEditorMode()) {
      this.host.editor()?.buildUI();
      this.host.editor()?.render();
    }
  }

  /** Lets the HUD follow the biome: its accent colour becomes a CSS variable. */
  syncThemeAccent(): void {
    const accent = this.host.renderer().getThemeAccent();
    if (accent) document.documentElement.style.setProperty(BIOME_ACCENT_CSS_VAR, accent);
  }

  /** In automatic mode, shows the level's own theme, or the default one. */
  showLevelTheme(level: CompiledLevel): void {
    if (!this.autoThemeOn) return;
    const gameCfg = ConfigRegistry.getGame();
    const themeId =
      level.theme && gameCfg.themes?.[level.theme]
        ? level.theme
        : gameCfg.graphics?.defaultTheme || DEFAULT_THEME_ID;
    if (themeId !== this.host.renderer().getThemeId()) this.showTheme(themeId);
  }

  setupLocaleSelector(supported: string[], defaultLocale: string): void {
    const select = byId<HTMLSelectElement>('locale-select');
    if (!select) return;
    select.innerHTML = '';
    for (const loc of supported) {
      const opt = document.createElement('option');
      opt.value = loc;
      opt.textContent = t(`app.languages.${loc}.label`);
      opt.lang = loc;
      select.appendChild(opt);
    }
    select.value = defaultLocale;
    i18n.setLocale(defaultLocale);

    select.addEventListener('change', () => {
      i18n.setLocale(select.value);
      this.host.saveUserSettings();
    });
  }
}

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

import { t } from '../i18n/I18nManager';
import { AudioManager } from '../audio/AudioManager';
import { isMusicMode, MUSIC_MODES } from '../audio/musicSelection';
import { VOLUME_PERCENT_MAX, VOLUME_PERCENT_MIN, VOLUME_PERCENT_STEP } from '../audio/volumeSettings';
import type { UserSettings } from '../core/types';

/** The sound controls of the header and the drawer: toggles, volume sliders, music mode and custom track list. */

function byId<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/** What the sound controls ask of the shell; every member is read when a control acts. */
export interface AudioControlsHost {
  saveUserSettings(): void;
  showStatus(message: string): void;
  /** The music track that belongs to the theme on screen, or undefined when the theme has none. */
  currentThemeTrackId(): string | undefined;
}

export class AudioControls {
  constructor(private readonly host: AudioControlsHost) {}

  applyAudioSettings(savedSettings: UserSettings): void {
    if (typeof savedSettings.sfxEnabled === 'boolean') {
      AudioManager.setSfxEnabled(savedSettings.sfxEnabled);
    }
    // Invalid stored values are replaced in memory only; saveUserSettings writes from this state.
    AudioManager.setSfxVolumePercent(savedSettings.sfxVolumePercent);
    AudioManager.setMusicVolumePercent(savedSettings.musicVolumePercent);
    AudioManager.configureMusic(savedSettings.musicMode, savedSettings.musicCustomTracks);
    AudioManager.setThemeTrack(this.host.currentThemeTrackId());
    if (typeof savedSettings.musicEnabled === 'boolean') {
      AudioManager.setMusicEnabled(savedSettings.musicEnabled);
    }
    this.syncSoundControls();
  }

  /**
   * Brings the sound toggles in line with the audio state: the .active class, the on/off wording
   * in the label, and the music mode row, which only matters while the music plays. The label
   * already says the state, so aria-pressed is left off these buttons: a screen reader would
   * otherwise read "off, not pressed" for one setting.
   */
  syncSoundControls(): void {
    const sfxBtn = byId('btn-sfx-toggle');
    const sfxOn = AudioManager.isSfxEnabled();
    sfxBtn?.classList.toggle('active', sfxOn);
    if (sfxBtn) {
      sfxBtn.textContent = sfxOn ? t('app.header.audio_toggle.action_on') : t('app.header.audio_toggle.action_off');
    }
    const musicBtn = byId('btn-music-toggle');
    const musicOn = AudioManager.isMusicEnabled();
    musicBtn?.classList.toggle('active', musicOn);
    if (musicBtn) {
      musicBtn.textContent = musicOn ? t('app.header.music_toggle.action_on') : t('app.header.music_toggle.action_off');
    }
    byId('music-mode-row')?.classList.toggle('hidden', !musicOn);
    this.syncVolumeRow('sfx', sfxOn, AudioManager.getSfxVolumePercent());
    this.syncVolumeRow('music', musicOn, AudioManager.getMusicVolumePercent());
  }

  /** Shows a volume slider only while its toggle is on, and brings its value, text and aria-valuetext up to date. */
  private syncVolumeRow(kind: 'sfx' | 'music', visible: boolean, percent: number): void {
    byId(`${kind}-volume-row`)?.classList.toggle('hidden', !visible);
    const slider = byId<HTMLInputElement>(`${kind}-volume-slider`);
    if (slider) {
      slider.min = String(VOLUME_PERCENT_MIN);
      slider.max = String(VOLUME_PERCENT_MAX);
      slider.step = String(VOLUME_PERCENT_STEP);
      slider.value = String(percent);
    }
    this.showVolumeText(kind, percent);
  }

  private showVolumeText(kind: 'sfx' | 'music', percent: number): void {
    const text = t('app.header.volume_value.label', { percent });
    const output = byId(`${kind}-volume-output`);
    if (output) output.textContent = text;
    byId<HTMLInputElement>(`${kind}-volume-slider`)?.setAttribute('aria-valuetext', text);
  }

  toggleSfx(): void {
    AudioManager.toggleSfx();
    this.syncSoundControls();
    this.host.saveUserSettings();
  }

  /** Builds the music mode select and the custom track list; rebuilt when the language changes. */
  setupMusicControls(): void {
    const select = byId<HTMLSelectElement>('music-mode-select');
    const fieldset = byId<HTMLFieldSetElement>('music-custom-tracks');
    if (!select || !fieldset) return;

    select.innerHTML = '';
    for (const mode of MUSIC_MODES) {
      const opt = document.createElement('option');
      opt.value = mode;
      opt.textContent = t(`app.music.mode_${mode}.label`);
      opt.selected = mode === AudioManager.getMusicMode();
      select.appendChild(opt);
    }
    select.onchange = () => {
      if (!isMusicMode(select.value)) return;
      AudioManager.setMusicMode(select.value);
      fieldset.hidden = select.value !== 'custom';
      this.host.saveUserSettings();
    };

    fieldset.hidden = AudioManager.getMusicMode() !== 'custom';
    const list = fieldset.querySelector<HTMLElement>('.music-track-list');
    if (!list) return;
    list.innerHTML = '';
    const ticked = new Set(AudioManager.getCustomTrackIds());
    const boxes: HTMLInputElement[] = [];
    for (const track of AudioManager.getTrackOptions()) {
      const label = document.createElement('label');
      label.className = 'music-track-option';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = track.id;
      box.checked = ticked.has(track.id);
      box.addEventListener('change', () => {
        const chosen = boxes.filter((b) => b.checked).map((b) => b.value);
        if (chosen.length === 0) {
          // At least one track must stay ticked.
          box.checked = true;
          this.host.showStatus(t('app.music.custom_min_one.label'));
          return;
        }
        AudioManager.setCustomTracks(chosen);
        this.host.saveUserSettings();
      });
      boxes.push(box);
      const text = document.createElement('span');
      text.textContent = t(track.i18nKey);
      label.append(box, text);
      list.appendChild(label);
    }
  }

  /** Applies a slider while it moves ('input') and saves the setting once it is released ('change'). */
  private bindVolumeSliders(): void {
    const bind = (kind: 'sfx' | 'music', apply: (percent: number) => void, read: () => number): void => {
      const slider = byId<HTMLInputElement>(`${kind}-volume-slider`);
      if (!slider) return;
      slider.addEventListener('input', () => {
        apply(Number(slider.value));
        this.showVolumeText(kind, read());
      });
      slider.addEventListener('change', () => this.host.saveUserSettings());
    };
    bind('sfx', (p) => AudioManager.setSfxVolumePercent(p), () => AudioManager.getSfxVolumePercent());
    bind('music', (p) => AudioManager.setMusicVolumePercent(p), () => AudioManager.getMusicVolumePercent());
  }

  bindAudioToggles(): void {
    this.bindVolumeSliders();
    byId('btn-sfx-toggle')?.addEventListener('click', () => {
      this.toggleSfx();
    });

    byId('btn-music-toggle')?.addEventListener('click', () => {
      AudioManager.toggleMusic();
      this.syncSoundControls();
      this.host.saveUserSettings();
    });
  }
}

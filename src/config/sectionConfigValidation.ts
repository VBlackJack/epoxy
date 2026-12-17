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

import { isMusicMode, MUSIC_MODES } from '../audio/musicSelection';
import type { AudioConfig, ThemePalette } from '../core/types';
import { isFiniteNumber, isRecord } from './configValidationShared';
import { GAMEPAD_DEFAULTS, TOUCH_DEFAULTS } from './constants';

/** Problems of the game.json block puzzle section: the search budgets and the watch size limit must be positive integers. */
export function findBlockPuzzleConfigErrors(value: unknown): string[] {
  if (!isRecord(value)) return ['blockPuzzle: not an object'];
  return ['watchSearchBudget', 'hintSearchBudget', 'watchMaxCells']
    .filter((key) => !Number.isInteger(value[key]) || (value[key] as number) <= 0)
    .map((key) => `blockPuzzle.${key}: not a positive integer`);
}

/** Problems of the game.json twsReplay section: it is required and every limit must be a positive integer. */
export function findTwsReplayConfigErrors(value: unknown): string[] {
  if (!isRecord(value)) return ['twsReplay: not an object'];
  return ['maxFileBytes', 'maxSolutionTicks', 'graceTicks', 'maxSetNameChars']
    .filter((key) => !Number.isInteger(value[key]) || (value[key] as number) <= 0)
    .map((key) => `twsReplay.${key}: not a positive integer`);
}

/** Problems of the game.json import.zip section: it is required and every limit must be a positive integer. */
export function findImportZipConfigErrors(value: unknown): string[] {
  if (!isRecord(value)) return ['import.zip: not an object'];
  return ['maxArchiveBytes', 'maxEntries', 'maxTotalUncompressedBytes', 'maxCompressionRatio']
    .filter((key) => !Number.isInteger(value[key]) || (value[key] as number) <= 0)
    .map((key) => `import.zip.${key}: not a positive integer`);
}

/** Problems of the game.json import dat set limits (choice size, .dac line limits): each must be a positive integer. */
export function findImportDatSetConfigErrors(value: unknown): string[] {
  if (!isRecord(value)) return ['import: not an object'];
  return ['datSetChoiceMax', 'dacMaxLines', 'dacMaxLineChars']
    .filter((key) => !Number.isInteger(value[key]) || (value[key] as number) <= 0)
    .map((key) => `import.${key}: not a positive integer`);
}

/** touch fields that are pixel or millisecond lengths: finite numbers, zero or more. */
const TOUCH_LENGTH_KEYS = [
  'swipeDeadzonePx',
  'tapMaxDistancePx',
  'tapMaxDurationMs',
  'hapticPulseMs',
  'joystickDeadZonePx',
  'joystickReleaseRadiusPx',
  'joystickBaseFollowRadiusPx',
  'joystickKnobRadiusPx'
];
/** Smallest axis switch ratio: 1 means "any larger component wins"; below 1 the axis would flip back and forth. */
const MIN_JOYSTICK_AXIS_SWITCH_RATIO = 1;
/** touch fields that are not lengths: the axis switch ratio, the diagonal switch and the two diagonal ratios. */
const TOUCH_OTHER_KEYS = ['joystickAxisSwitchRatio', 'joystickDiagonals', 'joystickDiagonalPressRatio', 'joystickDiagonalReleaseRatio'];
/**
 * Largest joystick diagonal press ratio for an axis switch ratio r. The primary axis changes once the off-axis component
 * passes r times the primary one, and the finger stays within the base follow radius of the base, so the off-axis distance
 * never passes r / sqrt(1 + r^2) of that radius (0.78 for the default 1.25): a press ratio at or over it could never be reached.
 */
function maxJoystickDiagonalPressRatio(axisSwitchRatio: number): number {
  return axisSwitchRatio / Math.sqrt(1 + axisSwitchRatio * axisSwitchRatio);
}

/**
 * Problems of the optional game.json touch section. Every key is optional (the code falls back to
 * TOUCH_DEFAULTS), but a key that is present must be usable; the joystick release radius must stay
 * under the dead zone, or the stick could never release once engaged.
 */
export function findTouchConfigErrors(value: unknown): string[] {
  if (value === undefined) return [];
  if (!isRecord(value)) return ['touch: not an object'];
  const errors: string[] = [];
  for (const key of Object.keys(value)) {
    if (!TOUCH_LENGTH_KEYS.includes(key) && !TOUCH_OTHER_KEYS.includes(key)) errors.push(`touch.${key}: unknown key`);
  }
  for (const key of TOUCH_LENGTH_KEYS) {
    const v = value[key];
    if (v !== undefined && (!isFiniteNumber(v) || v < 0)) errors.push(`touch.${key}: not a non-negative number`);
  }
  const ratio = value.joystickAxisSwitchRatio;
  if (ratio !== undefined && (!isFiniteNumber(ratio) || ratio < MIN_JOYSTICK_AXIS_SWITCH_RATIO)) {
    errors.push(`touch.joystickAxisSwitchRatio: not a number of at least ${MIN_JOYSTICK_AXIS_SWITCH_RATIO}`);
  }
  const dead = value.joystickDeadZonePx;
  const release = value.joystickReleaseRadiusPx;
  if (isFiniteNumber(dead) && isFiniteNumber(release) && release > dead) {
    errors.push('touch.joystickReleaseRadiusPx: larger than joystickDeadZonePx');
  }
  errors.push(...findJoystickDiagonalErrors(value));
  return errors;
}

/**
 * The joystick diagonal settings, checked as they will be read: the touch section over TOUCH_DEFAULTS, so a section that sets
 * one ratio is judged against the default of the other. 0 < release < press < maxJoystickDiagonalPressRatio.
 */
function findJoystickDiagonalErrors(value: Record<string, unknown>): string[] {
  const merged: Record<string, unknown> = { ...TOUCH_DEFAULTS, ...value };
  const errors: string[] = [];
  const switchRatio = merged.joystickAxisSwitchRatio;
  // An unusable axis switch ratio is reported by the caller; the bound then reads the default.
  const maxPress = maxJoystickDiagonalPressRatio(
    isFiniteNumber(switchRatio) && switchRatio >= MIN_JOYSTICK_AXIS_SWITCH_RATIO ? switchRatio : TOUCH_DEFAULTS.joystickAxisSwitchRatio
  );
  if (typeof merged.joystickDiagonals !== 'boolean') errors.push('touch.joystickDiagonals: not a boolean');
  const press = merged.joystickDiagonalPressRatio;
  const release = merged.joystickDiagonalReleaseRatio;
  if (!isFiniteNumber(press) || press <= 0 || press >= maxPress) {
    errors.push(`touch.joystickDiagonalPressRatio: not a number in (0, ${maxPress.toFixed(3)})`);
  }
  if (!isFiniteNumber(release) || release <= 0) errors.push('touch.joystickDiagonalReleaseRatio: not a number above 0');
  if (errors.length > 0 || !isFiniteNumber(press) || !isFiniteNumber(release)) return errors;
  if (release >= press) errors.push('touch.joystickDiagonalReleaseRatio: not under joystickDiagonalPressRatio');
  return errors;
}

/** gamepad fields that are stick throws. */
const GAMEPAD_THROW_KEYS = ['stickPressThreshold', 'stickReleaseThreshold'] as const;

/**
 * Problems of the optional game.json gamepad section, checked on the settings as they will be read: the section over
 * GAMEPAD_DEFAULTS, so a section that sets one key is judged against the default of the other. Both throws are numbers
 * strictly between 0 and 1, and the release throw stays under the press throw (or a pressed key could never let go).
 */
export function findGamepadConfigErrors(value: unknown): string[] {
  if (value === undefined) return [];
  if (!isRecord(value)) return ['gamepad: not an object'];
  const merged: Record<string, unknown> = { ...GAMEPAD_DEFAULTS, ...value };
  const errors: string[] = [];
  for (const key of Object.keys(value)) {
    if (!(GAMEPAD_THROW_KEYS as readonly string[]).includes(key)) errors.push(`gamepad.${key}: unknown key`);
  }
  for (const key of GAMEPAD_THROW_KEYS) {
    const v = merged[key];
    if (!isFiniteNumber(v) || v <= 0 || v >= 1) errors.push(`gamepad.${key}: not a number in (0, 1)`);
  }
  if (errors.length > 0) return errors;
  if ((merged.stickReleaseThreshold as number) >= (merged.stickPressThreshold as number)) {
    errors.push('gamepad.stickReleaseThreshold: not under stickPressThreshold');
  }
  return errors;
}

/** campaignGuard fields that must be whole numbers of at least 1. */
const CAMPAIGN_GUARD_SIZE_KEYS = ['windowSize', 'largeWindowSize'];
/** campaignGuard fields that are shares or similarities, in (0, 1]. */
const CAMPAIGN_GUARD_RATIO_KEYS = ['maxJaccard', 'largeWindowMaxShare', 'maxRoomSimilarity', 'maxSokobanSimilarity'];

/** Problems of the game.json campaignGuard section; a missing threshold is an error, not a silent default. */
export function findCampaignGuardConfigErrors(value: unknown): string[] {
  if (!isRecord(value)) return ['campaignGuard: not an object'];
  const errors: string[] = [];
  for (const key of CAMPAIGN_GUARD_SIZE_KEYS) {
    if (!Number.isInteger(value[key]) || (value[key] as number) < 1) errors.push(`campaignGuard.${key}: not a positive integer`);
  }
  const content = value.largeWindowMinContent;
  if (!Number.isInteger(content) || (content as number) < 0) errors.push('campaignGuard.largeWindowMinContent: not a non-negative integer');
  for (const key of CAMPAIGN_GUARD_RATIO_KEYS) {
    const v = value[key];
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 1) errors.push(`campaignGuard.${key}: not a number in (0, 1]`);
  }
  if (
    Number.isInteger(value.windowSize) &&
    Number.isInteger(value.largeWindowSize) &&
    (value.largeWindowSize as number) < (value.windowSize as number)
  ) {
    errors.push('campaignGuard.largeWindowSize: smaller than windowSize');
  }
  return errors;
}

/** Problems of the optional sampled-file fields of the sound effects. */
function findSfxEffectErrors(effects: AudioConfig['effects'] | undefined): string[] {
  const errors: string[] = [];
  for (const [id, effect] of Object.entries(effects ?? {})) {
    const { files, maxDurationMs, fadeOutMs, gain, minIntervalMs } = effect;
    if (files !== undefined) {
      const valid = Array.isArray(files) && files.length > 0 && files.every((f) => typeof f === 'string' && f.length > 0);
      if (!valid) errors.push(`effects.${id}.files: expected a non-empty list of file names`);
    }
    const capValid = maxDurationMs !== undefined && isFiniteNumber(maxDurationMs) && maxDurationMs > 0;
    if (maxDurationMs !== undefined && !capValid) {
      errors.push(`effects.${id}.maxDurationMs: expected a finite number above 0`);
    }
    if (fadeOutMs !== undefined) {
      if (!(isFiniteNumber(fadeOutMs) && fadeOutMs >= 0)) {
        errors.push(`effects.${id}.fadeOutMs: expected a finite number of at least 0`);
      } else if (maxDurationMs === undefined) {
        errors.push(`effects.${id}.fadeOutMs: needs maxDurationMs`);
      } else if (capValid && fadeOutMs > maxDurationMs) {
        errors.push(`effects.${id}.fadeOutMs: expected at most maxDurationMs`);
      }
    }
    if (gain !== undefined && !(isFiniteNumber(gain) && gain >= 0)) {
      errors.push(`effects.${id}.gain: expected a finite number of at least 0`);
    }
    if (minIntervalMs !== undefined && !(isFiniteNumber(minIntervalMs) && minIntervalMs >= 0)) {
      errors.push(`effects.${id}.minIntervalMs: expected a finite number of at least 0`);
    }
    (Array.isArray(effect.notes) ? effect.notes : []).forEach((note, index) => {
      const at = `effects.${id}.notes[${index}]`;
      if (note.slideToFreq !== undefined && !(isFiniteNumber(note.slideToFreq) && note.slideToFreq > 0)) {
        errors.push(`${at}.slideToFreq: expected a finite number above 0`);
      }
      if (note.attackMs !== undefined) {
        const valid = isFiniteNumber(note.attackMs) && note.attackMs >= 0 && note.attackMs < note.durationMs;
        if (!valid) errors.push(`${at}.attackMs: expected a finite number of at least 0 and below durationMs`);
      }
    });
  }
  return errors;
}

/**
 * Problems of audio.json that would only show once a track is picked: track
 * ids must be unique, every track must be a file track with files, every
 * biome must point to a real track, and the default music mode must exist.
 */
export function findAudioConfigErrors(
  audio: AudioConfig,
  themes: Record<string, ThemePalette> | undefined,
  endlessTrackIds?: readonly unknown[]
): string[] {
  const errors: string[] = [];
  if (audio.defaultMusicMode !== undefined && !isMusicMode(audio.defaultMusicMode)) {
    errors.push(`defaultMusicMode: expected one of ${MUSIC_MODES.join(', ')}`);
  }
  const fadeIn: unknown = audio.musicMix?.fileFadeInMs;
  if (fadeIn !== undefined && !(isFiniteNumber(fadeIn) && fadeIn >= 0)) {
    errors.push('musicMix.fileFadeInMs: expected a finite number of at least 0');
  }
  errors.push(...findSfxEffectErrors(audio.effects));
  for (const [terrain, effectId] of Object.entries(audio.terrainStepEffects ?? {})) {
    if (typeof effectId !== 'string' || !Object.hasOwn(audio.effects, effectId)) {
      errors.push(`terrainStepEffects.${terrain}: expected the id of an existing effect`);
    }
  }
  const tracks = audio.tracks ?? [];
  const seen = new Set<string>();
  for (const track of tracks) {
    if (typeof track.id !== 'string' || track.id.length === 0) {
      errors.push('tracks: every track needs a non-empty id');
      continue;
    }
    if (seen.has(track.id)) errors.push(`tracks.${track.id}: duplicate id`);
    seen.add(track.id);
    // The JSON is untrusted: a leftover synth track must be refused, whatever the type says.
    const source: unknown = track.source;
    if (source !== 'file') {
      errors.push(`tracks.${track.id}.source: expected "file", synthesized music tracks are not supported`);
    }
    const validFiles =
      Array.isArray(track.files) && track.files.length > 0 && track.files.every((f) => typeof f === 'string' && f.length > 0);
    if (!validFiles) errors.push(`tracks.${track.id}.files: expected a non-empty list of file names`);
    if (track.gain !== undefined && !(isFiniteNumber(track.gain) && track.gain >= 0)) {
      errors.push(`tracks.${track.id}.gain: expected a finite number of at least 0`);
    }
  }
  for (const theme of Object.values(themes ?? {})) {
    if (theme.musicTrackId !== undefined && !seen.has(theme.musicTrackId)) {
      errors.push(`themes.${theme.id}.musicTrackId: no track with this id`);
    }
  }
  for (const id of endlessTrackIds ?? []) {
    if (typeof id !== 'string' || !seen.has(id)) {
      errors.push(`endlessUi.musicTrackIds: no track with the id ${JSON.stringify(id)}`);
    }
  }
  return errors;
}

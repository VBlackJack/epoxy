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

/** The parts of a keyboard event the shortcut guards read. */
export interface KeyChord {
  key: string;
  /** Physical key code; optional so callers without it keep the key-only match. */
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** Key value of the letters the editor and play chords use, compared lower case. */
const UNDO_KEY = 'z';
const REDO_KEY = 'y';
const UNDO_CODE = 'KeyZ';
const REDO_CODE = 'KeyY';

const PRINTABLE_ASCII = /^[\x21-\x7e]$/;

/**
 * True when the chord is the given letter. The produced character wins, which
 * keeps AZERTY working (key 'z' on code KeyW, and ',' on KeyM is not an M). A
 * layout whose key is not printable ASCII (Cyrillic, Greek) falls back to the
 * physical key code.
 */
export function matchesLetter(chord: KeyChord, letter: string, code: string): boolean {
  if (chord.key.toLowerCase() === letter) return true;
  return !PRINTABLE_ASCII.test(chord.key) && chord.code === code;
}

/**
 * True when Ctrl, Meta or Alt is held. Game shortcuts ignore such events so
 * browser and system chords (Ctrl+R, Alt+Left, Cmd+F) are never swallowed.
 */
export function hasCommandModifier(chord: KeyChord): boolean {
  return chord.ctrlKey || chord.metaKey || chord.altKey;
}

/**
 * Undo chord: Ctrl or Meta with the Z key. It matches the produced character
 * rather than the physical key, so it follows the keyboard layout (Z sits on
 * a different key on AZERTY and QWERTY); non-Latin layouts use the key code.
 * Shift is allowed.
 */
export function isUndoChord(chord: KeyChord): boolean {
  return (chord.ctrlKey || chord.metaKey) && matchesLetter(chord, UNDO_KEY, UNDO_CODE);
}

/** Keys that never stop a solution replay: modifiers, locks and keys without a character. */
const REPLAY_PASSIVE_KEYS: ReadonlySet<string> = new Set([
  'Tab', 'Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'Fn', 'NumLock', 'ScrollLock',
  'Dead', 'Unidentified', 'ContextMenu'
]);

/**
 * True when the key press must stop a running solution replay. Modifier and lock keys and
 * browser or system chords pass through; undo still interrupts.
 */
export function keyInterruptsReplay(chord: KeyChord): boolean {
  if (REPLAY_PASSIVE_KEYS.has(chord.key)) return false;
  if (hasCommandModifier(chord)) return isUndoChord(chord);
  return true;
}

export type EditorChordAction = 'undo' | 'redo';

/**
 * Editor history chord: Ctrl/Meta+Z undoes, Ctrl/Meta+Shift+Z and Ctrl/Meta+Y
 * redo. Returns null for any other key.
 */
export function getEditorChordAction(chord: KeyChord): EditorChordAction | null {
  if (isUndoChord(chord)) return chord.shiftKey ? 'redo' : 'undo';
  if ((chord.ctrlKey || chord.metaKey) && matchesLetter(chord, REDO_KEY, REDO_CODE)) return 'redo';
  return null;
}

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

import { describe, expect, it } from 'vitest';
import { keyInterruptsReplay, type KeyChord } from './inputGuards';

function chord(key: string, overrides: Partial<KeyChord> = {}): KeyChord {
  return { key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...overrides };
}

describe('keyInterruptsReplay', () => {
  it.each(['Tab', 'Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'Fn', 'NumLock', 'ScrollLock', 'Dead', 'Unidentified', 'ContextMenu'])(
    'lets %s pass without stopping the replay',
    (key) => {
      expect(keyInterruptsReplay(chord(key))).toBe(false);
    }
  );

  it('stops the replay on ordinary keys', () => {
    for (const key of ['ArrowUp', 'w', ' ', 'Escape', 'Enter']) expect(keyInterruptsReplay(chord(key))).toBe(true);
  });

  it('lets browser and system chords pass', () => {
    expect(keyInterruptsReplay(chord('r', { ctrlKey: true }))).toBe(false);
    expect(keyInterruptsReplay(chord('f', { metaKey: true }))).toBe(false);
    expect(keyInterruptsReplay(chord('ArrowLeft', { altKey: true }))).toBe(false);
  });

  it('still stops the replay on undo', () => {
    expect(keyInterruptsReplay(chord('z', { ctrlKey: true }))).toBe(true);
    expect(keyInterruptsReplay(chord('z', { metaKey: true, shiftKey: true }))).toBe(true);
  });
});

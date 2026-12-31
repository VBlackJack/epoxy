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
import enLocale from '../locales/en.json';
import frLocale from '../locales/fr.json';
import { TranslationNode } from './messageFormat';

const EN = enLocale as TranslationNode;
const FR = frLocale as TranslationNode;

/** Every leaf of a locale with its key path. */
function leaves(node: TranslationNode, prefix = ''): Array<[string, string]> {
  if (typeof node === 'string') return [[prefix, node]];
  return Object.entries(node).flatMap(([key, child]) => leaves(child, prefix ? `${prefix}.${key}` : key));
}

/** The words the glossary retired, with the word that replaces each. */
const RETIRED_FRENCH: ReadonlyArray<[RegExp, string]> = [
  [/\bsocle\b/i, 'verrou (the chip socket)'],
  [/serrure à puces/i, 'verrou de puces'],
  [/\brejeux?\b/i, 'replay'],
  [/\bparois? fines?\b/i, 'cloison fine'],
  [/\bmurs? fins?\b/i, 'cloison fine'],
  [/\bTap\b/, 'toucher'],
  [/\(A\*\)/, 'no algorithm name in a text for players']
];
const RETIRED_ENGLISH: ReadonlyArray<[RegExp, string]> = [
  [/\bpassword\b/i, 'code'],
  [/\bthin panel\b/i, 'thin wall'],
  [/\(A\*\)/, 'no algorithm name in a text for players']
];

describe('glossary', () => {
  it('keeps the retired French words out of every French text', () => {
    const found = leaves(FR).flatMap(([key, text]) => RETIRED_FRENCH.filter(([pattern]) => pattern.test(text)).map(([, use]) => `${key}: use ${use}`));
    expect(found).toEqual([]);
  });

  it("speaks to the player with tu in the game's own French voice", () => {
    // Interface texts keep vous; the levels, tutorial, pilot, excavation, citadel, ideas, dungeon, ice field, observatory, works, volcano, marsh, station, power, laboratory and treasure texts say tu.
    const GAME_VOICE_SECTIONS = ['levels', 'tutorial', 'pilot', 'excavation', 'citadel', 'ideas', 'dungeon', 'icefield', 'observatory', 'works', 'volcano', 'marsh', 'station', 'power', 'laboratory', 'treasure'];
    const VOUS_FORM = /\b(vous|votre|vos)\b/i;
    // Imperative in -ez ("Prenez", "Évitez"), minus the nouns and adverbs that end the same way.
    const VOUS_IMPERATIVE = /(?<![\p{L}-])(?!chez\b|assez\b|nez\b|rez\b)\p{L}+ez(?![\p{L}])/iu;
    const found = leaves(FR)
      .filter(([key]) => GAME_VOICE_SECTIONS.includes(key.split('.')[0]))
      .filter(([, text]) => VOUS_FORM.test(text) || VOUS_IMPERATIVE.test(text))
      .map(([key]) => key);
    expect(found).toEqual([]);
  });

  it('keeps the retired English words out of every English text', () => {
    // The CC1 "password" survives in the keys and in the pack format, never in a text the player reads.
    const found = leaves(EN).flatMap(([key, text]) => RETIRED_ENGLISH.filter(([pattern]) => pattern.test(text)).map(([, use]) => `${key}: use ${use}`));
    expect(found).toEqual([]);
  });

  it('names the two bomb signs without a colon, in both languages', () => {
    const names = (locale: TranslationNode): Record<string, string> =>
      Object.fromEntries(Object.entries((locale as unknown as { tiles: Record<string, { name: string }> }).tiles).map(([id, tile]) => [id, tile.name]));
    expect(names(FR).no_sign_bomb).toBe('Panneau Interdit (sur bombe)');
    expect(names(FR).no_sign_empty).toBe('Panneau Interdit (vide)');
    expect(names(EN).no_sign_bomb).toBe('No Sign (over a Bomb)');
    expect(names(EN).no_sign_empty).toBe('No Sign (Empty)');
  });

  it('puts a space before the colon of the palette tooltip in French only', () => {
    const separator = (locale: TranslationNode): string =>
      (locale as unknown as { editor: { palette: { name_separator: { label: string } } } }).editor.palette.name_separator.label;
    expect(separator(FR)).toBe(' : ');
    expect(separator(EN)).toBe(': ');
  });
});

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

/// <reference types="node" />

import { readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { PixelRenderer } from '../render/PixelRenderer';
import { RENDER_STYLES, SELECTABLE_RENDER_STYLES } from '../render/styles/renderStyles';
import { loadTestConfigs } from '../test/loadTestConfigs';
import {
  HERO_CHOICES,
  heroPicture,
  isBiomeUsed,
  pressedHeroId,
  styleCharacterFamily,
  styleDrawsHero,
  styleForHero,
  styleStockHero,
  stylePicture,
  type HeroChoice
} from './appearancePanel';
import { interfaceSkinFor } from './graphicsStyleControl';

const PICTURE_DIR = resolve(__dirname, 'assets/appearance');
const PICTURE_MAX_BYTES = 8 * 1024;
const PICTURES_MAX_TOTAL_BYTES = 100 * 1024;

function choice(id: string): HeroChoice {
  const found = HERO_CHOICES.find((entry) => entry.id === id);
  if (!found) throw new Error(`no hero card ${id}`);
  return found;
}

describe('appearance pictures', () => {
  it('has one for every render style and every hero card', () => {
    for (const { id } of RENDER_STYLES) expect(stylePicture(id), id).toBeTruthy();
    for (const { id } of HERO_CHOICES) expect(heroPicture(id), id).toBeTruthy();
  });

  it('stays within the weight budget', () => {
    const sizes = readdirSync(PICTURE_DIR).map((file) => statSync(resolve(PICTURE_DIR, file)).size);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(PICTURE_MAX_BYTES);
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBeLessThan(PICTURES_MAX_TOTAL_BYTES);
  });
});

describe('hero cards', () => {
  beforeAll(() => loadTestConfigs());

  it('agrees with the renderer on what each style offers', () => {
    const renderer = new PixelRenderer();
    for (const { id } of RENDER_STYLES) {
      renderer.setStyle(id);
      expect(styleCharacterFamily(id), id).toBe(renderer.characterFamily());
      expect(styleStockHero(id), id).toBe(renderer.stockHero());
    }
  });

  it('has a single knight card', () => {
    expect(HERO_CHOICES.filter((entry) => entry.id.includes('knight'))).toHaveLength(1);
  });

  it('gives every card a selectable style that draws it, from every style', () => {
    for (const { id: from } of SELECTABLE_RENDER_STYLES) {
      for (const card of HERO_CHOICES) {
        const target = styleForHero(card, from);
        expect(styleDrawsHero(card, target), `${card.id} from ${from}`).toBe(true);
        expect(pressedHeroId(card.skin, target), `${card.id} from ${from}`).toBe(card.id);
      }
    }
  });

  it('sends a painted hero to the dungeon style and keeps a style that already draws it', () => {
    expect(styleForHero(choice('hero_dwarf'), 'classic90')).toBe('runeward_dungeon');
    expect(styleForHero(choice('hero_dwarf'), 'modern')).toBe('modern');
    expect(styleForHero(choice('julien'), 'sepia')).toBe('sepia');
  });

  it('sends each painted hero to the style that holds its sheets', () => {
    expect(styleForHero(choice('hero_explorer'), 'retro')).toBe('circuit');
    expect(styleForHero(choice('hero_explorer'), 'runeward')).toBe('circuit');
    expect(styleForHero(choice('hero_knight'), 'retro')).toBe('runeward_dungeon');
    expect(styleForHero(choice('hero_explorer'), 'runeward_dungeon')).toBe('runeward_dungeon');
    expect(styleForHero(choice('hero_dwarf'), 'circuit')).toBe('circuit');
    expect(styleForHero(choice('hero_explorer'), 'modern')).toBe('modern');
    expect(styleForHero(choice('hero_astronaut'), 'retro')).toBe('toy');
    expect(styleForHero(choice('hero_astronaut'), 'runeward')).toBe('toy');
    expect(styleForHero(choice('hero_astronaut'), 'circuit')).toBe('circuit');
    expect(styleForHero(choice('hero_astronaut'), 'modern')).toBe('modern');
    expect(styleForHero(choice('hero_pilgrim'), 'retro')).toBe('saga');
    expect(styleForHero(choice('hero_pilgrim'), 'toy')).toBe('toy');
    expect(styleForHero(choice('hero_pilgrim'), 'modern')).toBe('modern');
  });

  it('presses the explorer for the default character of the Circuit style', () => {
    expect(pressedHeroId('default', 'circuit')).toBe('hero_explorer');
    expect(pressedHeroId('hero_explorer', 'circuit')).toBe('hero_explorer');
    expect(pressedHeroId('hero_knight', 'circuit')).toBe('hero_knight');
    expect(pressedHeroId('default', 'runeward_dungeon')).toBe('hero_knight');
  });

  it('presses the astronaut for the default character of the Toy style', () => {
    expect(pressedHeroId('default', 'toy')).toBe('hero_astronaut');
    expect(pressedHeroId('hero_astronaut', 'toy')).toBe('hero_astronaut');
    expect(pressedHeroId('hero_knight', 'toy')).toBe('hero_knight');
  });

  it('presses the pilgrim for the default character of the Space Saga style', () => {
    expect(pressedHeroId('default', 'saga')).toBe('hero_pilgrim');
    expect(pressedHeroId('hero_pilgrim', 'saga')).toBe('hero_pilgrim');
    expect(pressedHeroId('hero_knight', 'saga')).toBe('hero_knight');
  });

  it('sends the others to the nearest style that draws them', () => {
    expect(styleForHero(choice('runeward_scribe'), 'classic90')).toBe('runeward');
    expect(styleForHero(choice('mage'), 'runeward_dungeon')).toBe('runeward_parchment');
    expect(styleForHero(choice('standard'), 'runeward')).toBe('classic90');
  });

  it('presses the knight for the default character of the dungeon style only', () => {
    expect(pressedHeroId('default', 'runeward_dungeon')).toBe('hero_knight');
    expect(pressedHeroId('hero_knight', 'runeward_dungeon')).toBe('hero_knight');
    expect(pressedHeroId('hero_knight', 'modern')).toBe('hero_knight');
    expect(pressedHeroId('default', 'modern')).toBe('standard');
    expect(pressedHeroId('default', 'runeward')).toBe('mage');
    expect(pressedHeroId('hero_dwarf', 'retro')).toBe('standard');
  });
});

describe('biome and interface skin', () => {
  it('has no effect on the board of the two plain Runeward styles, Circuit, Toy and Space Saga only', () => {
    const unused = RENDER_STYLES.filter((style) => !isBiomeUsed(style.id)).map((style) => style.id);
    expect(unused).toEqual(['runeward', 'runeward_parchment', 'circuit', 'toy', 'saga']);
  });

  it('dresses the interface for the dungeon style only', () => {
    const dressed = RENDER_STYLES.filter((style) => interfaceSkinFor(style.id) !== null).map((style) => style.id);
    expect(dressed).toEqual(['runeward_dungeon']);
    expect(interfaceSkinFor('runeward_dungeon')).toBe('dungeon');
  });
});

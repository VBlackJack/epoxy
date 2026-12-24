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

/**
 * Optional looks of the player character. A skin only changes how the player is drawn: the
 * sprite name for the sprite styles, the vector drawing for HD Neon, the character for Runeward, the
 * painted hero in HD Neon and the painted styles. A skin draws only in the styles of its family: in every
 * other style it looks like the default skin. The default skin is the mage in Runeward and the stock hero
 * of its sheets in a painted style. Pure module: no DOM.
 */

import type { RasterAtlasId } from './styles/renderStyles';
import type { RunewardCharacterId } from './styles/runeward/runewardCharacter';

/** The painted heroes, in the order of the list. */
export const HERO_SKIN_IDS = ['hero_knight', 'hero_sorceress', 'hero_rogue', 'hero_ranger', 'hero_cleric', 'hero_dwarf', 'hero_explorer', 'hero_astronaut', 'hero_pilgrim'] as const;
export type HeroSkinId = (typeof HERO_SKIN_IDS)[number];

/** The hero each set of painted sheets draws for the default skin, and the locale name of that skin. */
export const PAINTED_ATLAS_HEROES: Readonly<Record<RasterAtlasId, { readonly stockHero: HeroSkinId; readonly defaultLabel: string }>> = {
  dungeon: { stockHero: 'hero_knight', defaultLabel: 'dungeon_default' },
  circuit: { stockHero: 'hero_explorer', defaultLabel: 'circuit_default' },
  toy: { stockHero: 'hero_astronaut', defaultLabel: 'toy_default' },
  saga: { stockHero: 'hero_pilgrim', defaultLabel: 'saga_default' }
};

/** Sheets that hold a hero, when they are not the Dungeon ones. */
const HERO_ATLAS: Readonly<Partial<Record<HeroSkinId, RasterAtlasId>>> = {
  hero_explorer: 'circuit',
  hero_astronaut: 'toy',
  hero_pilgrim: 'saga'
};

/** The set of painted sheets a hero is drawn from. */
export function heroAtlasOf(hero: HeroSkinId): RasterAtlasId {
  return HERO_ATLAS[hero] ?? 'dungeon';
}

/** Every skin the player can pick, the default first. */
export const PLAYER_SKIN_IDS = ['default', 'julien', 'runeward_scribe', 'runeward_adventurer', ...HERO_SKIN_IDS] as const;
export type PlayerSkinId = (typeof PLAYER_SKIN_IDS)[number];

/** Which skins of its own a style offers: the Runeward characters, the painted heroes or neither. */
export type CharacterFamily = 'runeward' | 'heroes' | 'none';

/** Skin used when nothing valid is stored. */
export const DEFAULT_PLAYER_SKIN: PlayerSkinId = 'default';

/** Prefix the sprite names of a skin start with in the sheet; the default skin has none. */
export const PLAYER_SKIN_SPRITE_PREFIX: Readonly<Record<PlayerSkinId, string>> = {
  default: '',
  julien: 'julien_',
  runeward_scribe: '',
  runeward_adventurer: '',
  hero_knight: '',
  hero_sorceress: '',
  hero_rogue: '',
  hero_ranger: '',
  hero_cleric: '',
  hero_dwarf: '',
  hero_explorer: '',
  hero_astronaut: '',
  hero_pilgrim: ''
};

/** The family a skin belongs to; a skin without one is offered everywhere. */
const SKIN_FAMILY: Readonly<Partial<Record<PlayerSkinId, CharacterFamily>>> = {
  runeward_scribe: 'runeward',
  runeward_adventurer: 'runeward',
  ...Object.fromEntries(HERO_SKIN_IDS.map((skin) => [skin, 'heroes' as const]))
};

/** Character a skin draws in the Runeward style; the default skin is the mage, Julien keeps the shared drawing. */
export const PLAYER_SKIN_RUNEWARD_CHARACTER: Readonly<Record<PlayerSkinId, RunewardCharacterId>> = {
  default: 'mage',
  julien: 'mage',
  runeward_scribe: 'scribe',
  runeward_adventurer: 'adventurer',
  hero_knight: 'mage',
  hero_sorceress: 'mage',
  hero_rogue: 'mage',
  hero_ranger: 'mage',
  hero_cleric: 'mage',
  hero_dwarf: 'mage',
  hero_explorer: 'mage',
  hero_astronaut: 'mage',
  hero_pilgrim: 'mage'
};

/** A flag stands for the Runeward family (true) or for no family (false). */
function familyOf(family: boolean | CharacterFamily): CharacterFamily {
  if (typeof family !== 'boolean') return family;
  return family ? 'runeward' : 'none';
}

function isOffered(skin: PlayerSkinId, family: CharacterFamily): boolean {
  const own = SKIN_FAMILY[skin];
  return own === undefined || own === family;
}

/** The painted hero a skin is, or null. */
export function heroSkinOf(skin: PlayerSkinId): HeroSkinId | null {
  return (HERO_SKIN_IDS as readonly PlayerSkinId[]).includes(skin) ? (skin as HeroSkinId) : null;
}

/**
 * The skins offered in a style. `stockHero` is the hero the default skin already draws there, which is
 * therefore not listed a second time.
 */
export function playerSkinsForStyle(family: boolean | CharacterFamily, stockHero: HeroSkinId | null = null): readonly PlayerSkinId[] {
  const shown = familyOf(family);
  return PLAYER_SKIN_IDS.filter((skin) => skin !== stockHero && isOffered(skin, shown));
}

/** The skin that is drawn: one the style does not offer means the default skin. */
export function effectivePlayerSkin(
  skin: PlayerSkinId,
  family: boolean | CharacterFamily,
  stockHero: HeroSkinId | null = null
): PlayerSkinId {
  return skin !== stockHero && isOffered(skin, familyOf(family)) ? skin : DEFAULT_PLAYER_SKIN;
}

/** Reads a stored or selected skin; anything unknown means the default skin. */
export function parsePlayerSkin(value: unknown): PlayerSkinId {
  return (PLAYER_SKIN_IDS as readonly unknown[]).includes(value) ? (value as PlayerSkinId) : DEFAULT_PLAYER_SKIN;
}

/** Locale name of the default skin in the Runeward style. */
export const RUNEWARD_DEFAULT_LABEL = 'runeward_mage';

/** Locale key of the label of a skin in the options drawer; the default skin is named after what it draws. */
export function playerSkinLabelKey(
  skin: PlayerSkinId,
  family: boolean | CharacterFamily = false,
  stockHero: HeroSkinId | null = null
): string {
  let name: string = skin;
  if (skin === DEFAULT_PLAYER_SKIN) {
    const painted = Object.values(PAINTED_ATLAS_HEROES).find((atlas) => atlas.stockHero === stockHero);
    if (painted) name = painted.defaultLabel;
    else if (familyOf(family) === 'runeward') name = RUNEWARD_DEFAULT_LABEL;
  }
  return `app.player_skin.${name}.label`;
}

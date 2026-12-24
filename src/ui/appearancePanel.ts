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
 * The Appearance panel: render style cards, hero cards and the biome choice, beside the board (below it on a
 * phone held upright). Choices apply at once; the panel is a dialog, so play waits while it is open.
 */

import './appearancePanel.css';
import { t } from '../i18n/I18nManager';
import {
  effectivePlayerSkin,
  heroAtlasOf,
  HERO_SKIN_IDS,
  heroSkinOf,
  PAINTED_ATLAS_HEROES,
  playerSkinsForStyle,
  type CharacterFamily,
  type HeroSkinId,
  type PlayerSkinId
} from '../render/playerSkin';
import {
  getRenderStyle,
  RENDER_STYLES,
  SELECTABLE_RENDER_STYLES,
  type RenderStyleId
} from '../render/styles/renderStyles';
import { bindBackdropDismiss, closeDialog, openDialog } from './dialog';
import { byId } from './domLookup';

/** The pictures are separate files, so nothing is fetched before a card shows them. */
const PICTURES = import.meta.glob('./assets/appearance/*.webp', {
  eager: true,
  query: '?no-inline',
  import: 'default'
}) as Record<string, string>;

const PICTURE_FOLDER = './assets/appearance/';
const HERO_PICTURE_PREFIX = 'hero_';
const OPEN_BODY_CLASS = 'appearance-open';
const CARD_GROUP_IDS = ['appearance-styles', 'appearance-heroes'] as const;
/** Where the panel is a sheet over the lower part of the screen; appearancePanel.css holds the same query. */
export const LOWER_SHEET_QUERY = '(max-width: 980px) and (orientation: portrait)';
/** The HD Neon style draws the painted heroes too, as PixelRenderer.characterFamily says. */
const HERO_VECTOR_STYLE_ID: RenderStyleId = 'modern';

export interface HeroChoice {
  readonly id: string;
  readonly skin: PlayerSkinId;
  readonly labelKey: string;
}

/** The default skin is the stock player in most styles and the mage in Runeward: each has its card. */
const STANDARD_CHOICE_ID = 'standard';
const MAGE_CHOICE_ID = 'mage';

function skinChoice(skin: PlayerSkinId): HeroChoice {
  return { id: skin, skin, labelKey: `app.player_skin.${skin}.label` };
}

export const HERO_CHOICES: readonly HeroChoice[] = [
  { id: STANDARD_CHOICE_ID, skin: 'default', labelKey: 'app.player_skin.default.label' },
  { id: MAGE_CHOICE_ID, skin: 'default', labelKey: 'app.player_skin.runeward_mage.label' },
  skinChoice('julien'),
  skinChoice('runeward_scribe'),
  skinChoice('runeward_adventurer'),
  ...HERO_SKIN_IDS.map(skinChoice)
];

export function styleCharacterFamily(style: RenderStyleId): CharacterFamily {
  const { id, rasterAtlas, painterSet } = getRenderStyle(style);
  if (rasterAtlas !== null) return 'heroes';
  if (painterSet === 'runeward') return 'runeward';
  return id === HERO_VECTOR_STYLE_ID ? 'heroes' : 'none';
}

export function styleStockHero(style: RenderStyleId): HeroSkinId | null {
  const { rasterAtlas } = getRenderStyle(style);
  return rasterAtlas !== null ? PAINTED_ATLAS_HEROES[rasterAtlas].stockHero : null;
}

export function styleDrawsHero(choice: HeroChoice, style: RenderStyleId): boolean {
  const family = styleCharacterFamily(style);
  const stock = styleStockHero(style);
  if (choice.id === STANDARD_CHOICE_ID) return family !== 'runeward' && stock === null;
  if (choice.id === MAGE_CHOICE_ID) return family === 'runeward';
  return choice.skin === stock || playerSkinsForStyle(family, stock).includes(choice.skin);
}

/** The painted style whose sheets hold the hero. */
function homeStyleOfHero(hero: HeroSkinId, fallback: RenderStyleId): RenderStyleId {
  const atlas = heroAtlasOf(hero);
  return SELECTABLE_RENDER_STYLES.find((style) => style.rasterAtlas === atlas)?.id ?? fallback;
}

/** The style a hero is chosen into: the current one if it draws it, the home style of a painted hero, else the nearest. */
export function styleForHero(choice: HeroChoice, current: RenderStyleId): RenderStyleId {
  if (styleDrawsHero(choice, current)) return current;
  const hero = heroSkinOf(choice.skin);
  if (hero !== null) return homeStyleOfHero(hero, current);
  const from = RENDER_STYLES.findIndex((style) => style.id === current);
  const distance = (id: RenderStyleId): number => Math.abs(RENDER_STYLES.findIndex((style) => style.id === id) - from);
  const candidates = SELECTABLE_RENDER_STYLES.filter((style) => styleDrawsHero(choice, style.id));
  return candidates.sort((a, b) => distance(a.id) - distance(b.id))[0]?.id ?? current;
}

/** The card of the character that is on screen. */
export function pressedHeroId(skin: PlayerSkinId, style: RenderStyleId): string {
  const family = styleCharacterFamily(style);
  const stock = styleStockHero(style);
  const shown = effectivePlayerSkin(skin, family, stock);
  if (shown !== 'default') return shown;
  return stock ?? (family === 'runeward' ? MAGE_CHOICE_ID : STANDARD_CHOICE_ID);
}

/** Whether the biome choice changes anything on the board of the style. */
export function isBiomeUsed(style: RenderStyleId): boolean {
  return getRenderStyle(style).themedBoard;
}

export function stylePicture(style: RenderStyleId): string | undefined {
  return PICTURES[`${PICTURE_FOLDER}style_${style}.webp`];
}

export function heroPicture(id: string): string | undefined {
  const name = id.startsWith(HERO_PICTURE_PREFIX) ? id : `${HERO_PICTURE_PREFIX}${id}`;
  return PICTURES[`${PICTURE_FOLDER}${name}.webp`];
}

/** What the panel asks of the shell; every member is read when the panel acts. */
export interface AppearanceHost {
  style(): RenderStyleId;
  playerSkin(): PlayerSkinId;
  applyStyle(style: RenderStyleId): void;
  applySkin(skin: PlayerSkinId): void;
  applyTheme(themeId: string): void;
  /** The board on screen, play or editor. */
  board(): HTMLElement | null;
  /** The panel has just covered or uncovered a part of the screen. */
  layoutChanged(): void;
}

export class AppearancePanel {
  constructor(private readonly host: AppearanceHost) {}

  private built = false;

  bind(): void {
    const layer = byId('appearance-panel');
    if (!layer) return;
    bindBackdropDismiss(layer, () => closeDialog(layer));
    byId('appearance-close')?.addEventListener('click', () => closeDialog(layer));
    byId<HTMLSelectElement>('appearance-biome-select')?.addEventListener('change', (e) => {
      this.host.applyTheme((e.target as HTMLSelectElement).value);
    });
    for (const id of CARD_GROUP_IDS) {
      const group = byId(id);
      group?.addEventListener('keydown', (e) => moveBetweenCards(group, e));
    }
  }

  open(opener: HTMLElement | null): void {
    const layer = byId('appearance-panel');
    if (!layer) return;
    this.build();
    this.refresh();
    this.say('');
    document.body.classList.add(OPEN_BODY_CLASS);
    let restoreScroll = (): void => {};
    openDialog(layer, opener, {
      initialFocus: layer.querySelector<HTMLElement>('#appearance-styles [aria-pressed="true"]'),
      onClose: () => {
        document.body.classList.remove(OPEN_BODY_CLASS);
        restoreScroll();
        this.host.layoutChanged();
      }
    });
    // Under the sheet the board must stand at the top of the screen to be seen.
    const board = this.lowerSheet() ? this.host.board() : null;
    if (board) {
      restoreScroll = keepScroll(board);
      board.scrollIntoView({ block: 'start' });
    }
    this.revealPressed();
    this.host.layoutChanged();
  }

  /** The card while it is open as a sheet over the lower part of the screen, else null. */
  lowerSheet(): HTMLElement | null {
    if (!document.body.classList.contains(OPEN_BODY_CLASS) || !window.matchMedia(LOWER_SHEET_QUERY).matches) return null;
    return byId('appearance-panel')?.querySelector<HTMLElement>('.appearance-card') ?? null;
  }

  /** Brings every label and pressed state in line with what is on screen; also after a language change. */
  refresh(): void {
    if (!this.built) return;
    const style = this.host.style();
    syncCards('appearance-styles', (id) => ({ pressed: id === style, label: t(getRenderStyle(id as RenderStyleId).labelKey) }));
    const hero = pressedHeroId(this.host.playerSkin(), style);
    syncCards('appearance-heroes', (id) => ({
      pressed: id === hero,
      label: t(HERO_CHOICES.find((choice) => choice.id === id)?.labelKey ?? id)
    }));
    this.refreshBiome(style);
    this.revealPressed();
  }

  /** Where a group is one row that scrolls sideways, brings its pressed card to the middle of it. */
  private revealPressed(): void {
    for (const id of CARD_GROUP_IDS) {
      const group = byId(id);
      const card = group?.querySelector('[aria-pressed="true"]');
      if (!group || !card) continue;
      const row = group.getBoundingClientRect();
      const box = card.getBoundingClientRect();
      if (box.left >= row.left && box.right <= row.right) continue;
      group.scrollLeft += box.left - row.left - (row.width - box.width) / 2;
    }
  }

  private refreshBiome(style: RenderStyleId): void {
    const select = byId<HTMLSelectElement>('appearance-biome-select');
    const source = byId<HTMLSelectElement>('theme-select');
    const reason = byId('appearance-biome-reason');
    if (!select || !source || !reason) return;
    select.innerHTML = source.innerHTML;
    select.value = source.value;
    const used = isBiomeUsed(style);
    select.disabled = !used;
    reason.textContent = used ? '' : t('app.appearance.biome.unused', { style: t(getRenderStyle(style).labelKey) });
    reason.classList.toggle('hidden', used);
  }

  /** The cards are made on the first opening: no picture is asked for before it. */
  private build(): void {
    if (this.built) return;
    const styles = byId('appearance-styles');
    const heroes = byId('appearance-heroes');
    if (!styles || !heroes) return;
    for (const { id } of SELECTABLE_RENDER_STYLES) {
      styles.appendChild(makeCard(id, stylePicture(id), () => this.chooseStyle(id)));
    }
    for (const choice of HERO_CHOICES) {
      heroes.appendChild(makeCard(choice.id, heroPicture(choice.id), () => this.chooseHero(choice)));
    }
    this.built = true;
  }

  private chooseStyle(style: RenderStyleId): void {
    const changed = style !== this.host.style();
    if (changed) this.host.applyStyle(style);
    this.refresh();
    this.say(changed ? t('app.appearance.message.style', { style: t(getRenderStyle(style).labelKey) }) : '');
  }

  private chooseHero(choice: HeroChoice): void {
    const current = this.host.style();
    const target = styleForHero(choice, current);
    if (target !== current) this.host.applyStyle(target);
    this.host.applySkin(choice.skin);
    this.refresh();
    this.say(
      target === current
        ? ''
        : t('app.appearance.message.hero_style', { hero: t(choice.labelKey), style: t(getRenderStyle(target).labelKey) })
    );
  }

  private say(message: string): void {
    const line = byId('appearance-message');
    if (line) line.textContent = message;
  }
}

/** Remembers how far every ancestor is scrolled: the editor scrolls its own body as well as the page. */
function keepScroll(element: HTMLElement): () => void {
  const kept: [Element, number][] = [];
  for (let parent = element.parentElement; parent; parent = parent.parentElement) kept.push([parent, parent.scrollTop]);
  return () => {
    for (const [parent, top] of kept) parent.scrollTop = top;
  };
}

function makeCard(id: string, picture: string | undefined, choose: () => void): HTMLButtonElement {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'appearance-choice';
  card.dataset.choice = id;
  const image = document.createElement('img');
  image.alt = '';
  image.loading = 'lazy';
  if (picture) image.src = picture;
  const name = document.createElement('span');
  card.append(image, name);
  card.addEventListener('click', choose);
  return card;
}

function syncCards(groupId: string, state: (id: string) => { pressed: boolean; label: string }): void {
  for (const card of byId(groupId)?.querySelectorAll<HTMLButtonElement>('.appearance-choice') ?? []) {
    const { pressed, label } = state(card.dataset.choice ?? '');
    card.setAttribute('aria-pressed', String(pressed));
    const name = card.querySelector('span');
    if (name) name.textContent = label;
  }
}

/** Left and Right step through the cards, Up and Down jump a row. */
function moveBetweenCards(group: HTMLElement, e: KeyboardEvent): void {
  const cards = Array.from(group.querySelectorAll<HTMLButtonElement>('.appearance-choice'));
  const index = cards.indexOf(document.activeElement as HTMLButtonElement);
  if (index < 0) return;
  const columns = Math.max(1, cards.filter((card) => card.offsetTop === cards[0].offsetTop).length);
  const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
  const step = steps[e.key];
  if (step === undefined) return;
  e.preventDefault();
  cards[index + step]?.focus();
}

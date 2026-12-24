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
 * The palette of the level editor: the category tabs, the grid of entries, the search field, the choosers of the
 * CC3D attributes, and the one Tab stop of the grid. Which entry is in hand, the tool and the direction stay with
 * the editor, behind the host; this module draws what they say and tells the editor what was chosen.
 */

import { ConfigRegistry } from '../config/ConfigRegistry';
import type { Direction, Ruleset } from '../core/types';
import { t } from '../i18n/I18nManager';
import type { PixelRenderer } from '../render/PixelRenderer';
import { EDITOR_CC3D_SWATCH_COLORS, EDITOR_PALETTE_SEARCH_COUNT_DELAY_MS } from '../ui/uiConstants';
import {
  CC3D_CATEGORIES,
  CC3D_CORNERS,
  CC3D_MIRRORS,
  type Cc3dAttribute,
  type Cc3dBrushAttributes,
  type Cc3dCategoryId,
  type Cc3dPaletteEntry,
  cc3dEntriesOf,
  entryDisplay,
  needsAttribute
} from './cc3dPalette';
import { entityHasFacing } from './entityFacing';
import { CANOPY_BRUSH_ID, CELL_EDGE_BRUSH_ID, EDITOR_PLAYER_BRUSH_ID, EXTRA_PLAYER_BRUSH_ID, type Brush } from './editorTools';
import { nameWithDescription, PALETTE_NAME_SEPARATOR_KEY, paletteDescription } from './paletteDescriptions';
import {
  type Availability,
  cellEdgeAvailability,
  editableRulesetOf,
  entityAvailability,
  extraPlayerAvailability,
  LYNX_RULESET,
  tileAvailability
} from './paletteAvailability';
import { arrangeMechanismSections, entityMechanismGroup, tileMechanismGroup, type MechanismGroupId } from './paletteGroups';
import { searchPalette, type SearchableEntry } from './paletteSearch';
import { familyKey, paletteTilesOf, variantFamilyOf } from './paletteVariants';
import { byId } from '../ui/domLookup';

const CC3D_ATTRS_ID = 'editor-cc3d-attrs';
/** Data attributes that name a rebuilt palette tab or CC3D attribute button, so the focus can return to it. */
const PALETTE_TAB_KEY_ATTRIBUTE = 'data-tab-key';
const CC3D_ATTRIBUTE_KEY_ATTRIBUTE = 'data-attr-key';
const PALETTE_GRID_ID = 'editor-palette-grid';
const PALETTE_SEARCH_INPUT_ID = 'editor-palette-search';
const PALETTE_SEARCH_COUNT_ID = 'editor-palette-search-count';
const PALETTE_SEARCH_EMPTY_CLASS = 'palette-search-empty';
const PALETTE_TAB_DIMMED_CLASS = 'is-dimmed';
/** Class of a palette entry the level's engine cannot use. */
const PALETTE_UNAVAILABLE_CLASS = 'is-unavailable';
/** The palette is one Tab stop: the entry in it has this tabindex, every other entry has the other one. */
const PALETTE_TAB_STOP_INDEX = 0;
const PALETTE_OFF_TAB_INDEX = -1;
const PALETTE_UP_KEY = 'ArrowUp';
/** How far each key moves the focus along the entries; Home and End jump to an end instead. */
const PALETTE_ARROW_STEPS: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
const PALETTE_HOME_KEY = 'Home';
const PALETTE_END_KEY = 'End';
/** keyCode some browsers report for a key press that belongs to an input method composition. */
const IME_COMPOSITION_KEY_CODE = 229;
const PALETTE_SEARCH_RESULTS_KEY = 'editor.palette.search.results.label';
const PALETTE_SEARCH_NO_MATCH_KEY = 'editor.palette.search.no_match.label';
const PALETTE_SEARCH_COUNT_KEY = 'editor.palette.search.count.label';
/** Data attribute value of the CC3D entries, whose id is the palette entry id. */
const CC3D_BRUSH_KIND = 'cc3d';
const CC3D_COLOR_LABEL_KEYS: Record<Cc3dBrushAttributes['color'], string> = {
  red: 'editor.cc3d.color.red',
  green: 'editor.cc3d.color.green',
  blue: 'editor.cc3d.color.blue',
  yellow: 'editor.cc3d.color.yellow'
};
const CC3D_ATTRIBUTE_LABEL_KEYS: Record<Exclude<Cc3dAttribute, 'dir'>, string> = {
  color: 'editor.cc3d.attr.color',
  corner: 'editor.cc3d.attr.corner',
  mirror: 'editor.cc3d.attr.mirror'
};
const MECHANISMS_CATEGORY = 'mechanisms';
const TERRAIN_CATEGORY = 'terrain';
/** Tile whose icon stands for the thin wall entry: a floor with a wall on its north side. */
const CELL_EDGE_ICON_TILE = 'thin_wall_n';
export const ENTITIES_CATEGORY = 'entities';

/** What the palette gets from the editor. Every member reads the editor's current state when called. */
export interface PaletteViewHost {
  /** True when the level being edited is a CC3D level. */
  isCc3d(): boolean;
  /** The ruleset the level being edited declares; undefined for the Epoxy rules. */
  ruleset(): Ruleset | undefined;
  /** The brush in hand. */
  brush(): Brush;
  /** The id of the selected CC3D palette entry. */
  cc3dEntryId(): string;
  /** The attributes the CC3D choosers hold. */
  cc3dAttrs(): Cc3dBrushAttributes;
  /** The selected CC3D palette entry, or null when the id names none. */
  cc3dEntry(): Cc3dPaletteEntry | null;
  /** The name of a CC3D palette entry, drawn with `display`. */
  cc3dEntryLabel(entry: Cc3dPaletteEntry, display: { kind: string; id: string }): string;
  /** The direction control. */
  activeDir(): Direction;
  /** The icon of the player start, drawn when the editor was built. */
  playerIconUrl(): string;
  /** The renderer palette icons are drawn with. */
  renderer(): PixelRenderer;
  /** Puts a brush in hand. */
  selectBrush(brush: Brush): void;
  /** Puts a CC3D entry in hand. */
  selectCc3dEntry(entry: Cc3dPaletteEntry): void;
  /** Changes the attributes the CC3D choosers hold. */
  setCc3dAttribute(patch: Partial<Cc3dBrushAttributes>): void;
  /** Records whether the last click on the palette came from the keyboard or from a pointer. */
  setLastInput(input: 'pointer' | 'keyboard'): void;
  /** Writes a line in the editor status bar. */
  setStatusText(text: string): void;
  /** True once the editor was disposed. */
  isDisposed(): boolean;
  /** Gives the keyboard focus to the map. */
  focusCanvas(options: FocusOptions): void;
}

/**
 * Runs a rebuild of `container` and gives the focus back to the rebuilt control that carries the same `attribute`
 * value as the focused one, so a rebuild on activation does not drop the focus on the body (WCAG 2.4.3).
 */
function rebuildKeepingFocus(container: HTMLElement, attribute: string, rebuild: () => void): void {
  const focused = document.activeElement;
  const key = focused instanceof HTMLElement && container.contains(focused) ? focused.getAttribute(attribute) : null;
  rebuild();
  if (key === null) return;
  Array.from(container.querySelectorAll<HTMLElement>(`[${attribute}]`))
    .find((el) => el.getAttribute(attribute) === key)
    ?.focus();
}

/**
 * On a tab row that scrolls sideways, brings the active tab into view: the category can change from the map.
 * Only the row moves (scrollIntoView would scroll the page too), by the least that shows the whole tab.
 */
function revealActiveTab(container: HTMLElement): void {
  const active = container.querySelector<HTMLElement>('.editor-tab-btn.active');
  if (!active) return;
  const row = container.getBoundingClientRect();
  const tab = active.getBoundingClientRect();
  if (tab.left < row.left) container.scrollLeft -= row.left - tab.left;
  else if (tab.right > row.right) container.scrollLeft += Math.min(tab.right - row.right, tab.left - row.left);
}

/** An Epoxy or Lynx palette entry before its button exists: what the search reads, and what building the button needs. */
interface EpoxyPaletteItem extends SearchableEntry {
  brush: Brush;
  group: MechanismGroupId | null;
  icon: () => string;
}

/** The palette's tabs, grid, search and CC3D choosers. Owns what the palette shows and where its Tab stop is. */
export class PaletteView {
  /** The Epoxy tab shown. */
  private activeCategory: string = 'terrain';
  /** The CC3D tab shown. */
  private cc3dCategory: Cc3dCategoryId = 'blockers';
  /** The palette search text: while it is not empty the palette shows the matches of every tab. Session only. */
  private paletteQuery = '';
  /** The palette entry that last held the focus: it stays the grid's Tab stop through redraws. Session only. */
  private paletteStop: { kind: string; id: string } | null = null;
  /** The variant each family button shows, keyed by familyKey: the last one in hand. */
  private readonly variantChoice = new Map<string, string>();
  /** How many entries the last search matched, and the count a screen reader was last told. */
  private searchMatchCount = 0;
  private searchCountAnnounced: number | null = null;
  private searchCountTimer: ReturnType<typeof setTimeout> | null = null;
  /** Palette icons by display id, so a direction change does not draw them all again. */
  private iconCache = new Map<string, string>();

  public constructor(private readonly host: PaletteViewHost) {}

  /** The Epoxy tab shown. */
  public get category(): string {
    return this.activeCategory;
  }

  /** Opens an Epoxy tab. The caller redraws the tabs and the grid. */
  public showCategory(id: string): void {
    this.activeCategory = id;
  }

  /** Opens a CC3D tab. The caller redraws the tabs and the grid. */
  public showCc3dCategory(id: Cc3dCategoryId): void {
    this.cc3dCategory = id;
  }

  /** Lets the grid's Tab stop fall back to the entry in hand on the next redraw. */
  public resetTabStop(): void {
    this.paletteStop = null;
  }

  /** Forgets the drawn icons: the graphics style changed. */
  public clearIconCache(): void {
    this.iconCache.clear();
  }

  /** The count a screen reader was told is in the old language: says it again in the new one. */
  public refreshSearchCountText(): void {
    const countRegion = byId(PALETTE_SEARCH_COUNT_ID);
    if (countRegion && this.paletteQuery !== '' && this.searchCountAnnounced !== null) {
      countRegion.textContent = t(PALETTE_SEARCH_COUNT_KEY, { count: this.searchMatchCount });
      this.searchCountAnnounced = this.searchMatchCount;
    }
  }

  /** True when the grid holds the focus, on the entry of that brush id. */
  public gridFocusIsOn(brushId: string): boolean {
    const grid = byId(PALETTE_GRID_ID);
    const focused = document.activeElement;
    return focused instanceof HTMLElement && grid !== null && grid.contains(focused) && focused.dataset.brushId === brushId;
  }

  /** Gives the focus back to the grid entry of that brush. */
  public focusGridEntry(kind: string, id: string): void {
    const grid = byId(PALETTE_GRID_ID);
    if (grid) this.restoreGridFocus(grid, kind, id);
  }

  /** Puts the keyboard focus in the palette search field, its text selected (the "/" key). */
  public focusSearch(): void {
    const input = byId<HTMLInputElement>(PALETTE_SEARCH_INPUT_ID);
    if (!input) return;
    input.focus();
    input.select();
  }

  /** Binds the search field and the grid. The grid's listeners end with `signal`; the search field's do not. */
  public bind(signal: AbortSignal): void {
    this.bindPaletteSearch();
    this.bindPaletteGrid(signal);
  }

  /** Redraws the category tab strip for the current ruleset. */
  public renderCategoryTabs(): void {
    const container = byId('editor-category-tabs');
    if (!container) return;
    rebuildKeepingFocus(container, PALETTE_TAB_KEY_ATTRIBUTE, () => this.buildCategoryTabs(container));
    revealActiveTab(container);
  }

  private buildCategoryTabs(container: HTMLElement): void {
    container.innerHTML = '';
    if (this.host.isCc3d()) {
      this.renderCc3dCategoryTabs(container);
      return;
    }

    const categories = ConfigRegistry.getTiles().categories;
    const active = categories.find((cat) => cat.id === this.activeCategory);
    const searching = this.paletteQuery !== '';
    byId(PALETTE_GRID_ID)?.setAttribute('aria-label', searching ? t(PALETTE_SEARCH_RESULTS_KEY) : active ? t(active.i18nKey) : '');
    for (const cat of categories) {
      const btn = document.createElement('button');
      btn.type = 'button';
      // While a search is on, the results come from every tab: no tab is the one showing.
      const shown = !searching && this.activeCategory === cat.id;
      btn.setAttribute('aria-pressed', String(shown));
      btn.className = `editor-tab-btn ${shown ? 'active' : ''}`;
      if (searching) btn.classList.add(PALETTE_TAB_DIMMED_CLASS);
      btn.textContent = t(cat.i18nKey);
      btn.setAttribute(PALETTE_TAB_KEY_ATTRIBUTE, cat.id);
      btn.addEventListener('click', () => {
        this.clearPaletteSearch();
        this.activeCategory = cat.id;
        this.renderCategoryTabs();
        this.renderPaletteItems();
      });
      container.appendChild(btn);
    }
  }

  private renderCc3dCategoryTabs(container: HTMLElement): void {
    const active = CC3D_CATEGORIES.find((cat) => cat.id === this.cc3dCategory);
    const searching = this.paletteQuery !== '';
    byId(PALETTE_GRID_ID)?.setAttribute('aria-label', searching ? t(PALETTE_SEARCH_RESULTS_KEY) : active ? t(active.labelKey) : '');
    for (const cat of CC3D_CATEGORIES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const shown = !searching && this.cc3dCategory === cat.id;
      btn.setAttribute('aria-pressed', String(shown));
      btn.className = `editor-tab-btn ${shown ? 'active' : ''}`;
      if (searching) btn.classList.add(PALETTE_TAB_DIMMED_CLASS);
      btn.textContent = t(cat.labelKey);
      btn.setAttribute(PALETTE_TAB_KEY_ATTRIBUTE, cat.id);
      btn.addEventListener('click', () => {
        this.clearPaletteSearch();
        this.cc3dCategory = cat.id;
        this.renderCategoryTabs();
        this.renderPaletteItems();
      });
      container.appendChild(btn);
    }
  }

  /** A palette icon, drawn once per display id until the graphics style changes. */
  private cachedIcon(kind: 'tile' | 'item' | 'entity' | 'player', id: string, dir?: Direction): string {
    const key = `${kind}|${id}|${dir ?? ''}`;
    let url = this.iconCache.get(key);
    if (url === undefined) {
      url = dir === undefined ? this.host.renderer().renderIconToDataUrl(kind, id) : this.host.renderer().renderIconToDataUrl(kind, id, dir);
      this.iconCache.set(key, url);
    }
    return url;
  }

  private renderCc3dPaletteItems(container: HTMLElement): void {
    const build = (entry: Cc3dPaletteEntry): HTMLButtonElement => {
      const display = entryDisplay(entry, this.host.cc3dAttrs(), this.host.activeDir());
      const button = this.createPaletteButton(
        this.host.cc3dEntryLabel(entry, display),
        this.cachedIcon(display.kind, display.id),
        entry.id === this.host.cc3dEntryId(),
        { available: true },
        () => this.host.selectCc3dEntry(entry)
      );
      button.dataset.brushKind = CC3D_BRUSH_KIND;
      button.dataset.brushId = entry.id;
      return button;
    };
    if (this.paletteQuery === '') {
      for (const entry of cc3dEntriesOf(this.cc3dCategory)) container.appendChild(build(entry));
    } else {
      // A search covers every tab. CC3D entries have no description: only the name is searched.
      const all = CC3D_CATEGORIES.flatMap((cat) => cc3dEntriesOf(cat.id)).map((entry) => ({
        kind: CC3D_BRUSH_KIND,
        id: entry.id,
        name: this.host.cc3dEntryLabel(entry, entryDisplay(entry, this.host.cc3dAttrs(), this.host.activeDir())),
        category: entry.category,
        entry
      }));
      this.appendSearchResults(container, searchPalette(all, this.paletteQuery), (match) => build(match.entry));
    }
    this.renderCc3dAttributes();
  }

  /** Puts the matches in the grid, or the line that says nothing matched. The count is kept for the screen reader region. */
  private appendSearchResults<T extends SearchableEntry>(
    container: HTMLElement,
    matches: readonly T[],
    build: (match: T) => HTMLButtonElement
  ): void {
    this.searchMatchCount = matches.length;
    if (matches.length === 0) {
      const none = document.createElement('p');
      none.className = PALETTE_SEARCH_EMPTY_CLASS;
      none.textContent = t(PALETTE_SEARCH_NO_MATCH_KEY, { query: this.paletteQuery.trim() });
      container.appendChild(none);
      return;
    }
    for (const match of matches) container.appendChild(build(match));
  }

  /** Gives the focus back to the entry that held it before the grid was rebuilt. */
  private restoreGridFocus(container: HTMLElement, kind: string | undefined, id: string | undefined): void {
    if (kind === undefined || id === undefined) return;
    const again = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (btn) => btn.dataset.brushKind === kind && btn.dataset.brushId === id
    );
    again?.focus();
  }

  /** A small button of the attribute choosers: an icon, a swatch or a word, pressed when it is the choice. */
  private attributeButton(key: string, label: string, title: string, pressed: boolean, onClick: () => void, iconUrl = '', swatch = ''): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute(CC3D_ATTRIBUTE_KEY_ATTRIBUTE, key);
    btn.className = 'hud-btn small editor-cc3d-choice';
    btn.setAttribute('aria-pressed', String(pressed));
    btn.title = title;
    btn.setAttribute('aria-label', title);
    if (swatch) {
      const dot = document.createElement('span');
      dot.className = 'editor-cc3d-swatch';
      dot.style.backgroundColor = swatch;
      btn.appendChild(dot);
    }
    if (iconUrl) {
      const img = document.createElement('img');
      img.src = iconUrl;
      img.alt = '';
      img.className = 'palette-item-icon';
      btn.appendChild(img);
    }
    if (label) btn.appendChild(document.createTextNode(label));
    btn.addEventListener('click', onClick);
    return btn;
  }

  /** The choosers of the attributes the selected entry needs: colour, ice corner, reflector mirror. */
  private renderCc3dAttributes(): void {
    const host = byId(CC3D_ATTRS_ID);
    if (!host) return;
    rebuildKeepingFocus(host, CC3D_ATTRIBUTE_KEY_ATTRIBUTE, () => this.buildCc3dAttributes(host));
  }

  private buildCc3dAttributes(host: HTMLElement): void {
    host.innerHTML = '';
    const entry = this.host.cc3dEntry();
    const needed = (['color', 'corner', 'mirror'] as const).filter((attribute) => entry !== null && needsAttribute(entry, attribute));
    host.classList.toggle('hidden', !this.host.isCc3d() || entry === null || needed.length === 0);
    if (!entry) return;
    for (const attribute of needed) {
      const group = document.createElement('div');
      group.className = 'editor-cc3d-attr-group';
      group.setAttribute('role', 'group');
      const caption = t(CC3D_ATTRIBUTE_LABEL_KEYS[attribute]);
      group.setAttribute('aria-label', caption);
      const title = document.createElement('span');
      title.className = 'editor-dir-label';
      title.textContent = caption;
      group.appendChild(title);
      if (attribute === 'color') {
        for (const color of Object.keys(CC3D_COLOR_LABEL_KEYS) as Array<Cc3dBrushAttributes['color']>) {
          const name = t(CC3D_COLOR_LABEL_KEYS[color]);
          group.appendChild(
            this.attributeButton(`color:${color}`, name, name, this.host.cc3dAttrs().color === color, () => this.host.setCc3dAttribute({ color }), '', EDITOR_CC3D_SWATCH_COLORS[color])
          );
        }
      } else if (attribute === 'corner') {
        for (const corner of CC3D_CORNERS) {
          const display = entryDisplay(entry, { ...this.host.cc3dAttrs(), corner }, this.host.activeDir());
          const name = this.host.cc3dEntryLabel(entry, display);
          const pressed = this.host.cc3dAttrs().corner[0] === corner[0] && this.host.cc3dAttrs().corner[1] === corner[1];
          group.appendChild(this.attributeButton(`corner:${corner[0]},${corner[1]}`, '', name, pressed, () => this.host.setCc3dAttribute({ corner }), this.cachedIcon(display.kind, display.id)));
        }
      } else {
        for (const mirror of CC3D_MIRRORS) {
          const display = entryDisplay(entry, { ...this.host.cc3dAttrs(), mirror }, this.host.activeDir());
          const name = this.host.cc3dEntryLabel(entry, display);
          group.appendChild(
            this.attributeButton(`mirror:${String(mirror)}`, '', name, this.host.cc3dAttrs().mirror === mirror, () => this.host.setCc3dAttribute({ mirror }), this.cachedIcon(display.kind, display.id))
          );
        }
      }
      host.appendChild(group);
    }
  }

  /** Whether the brush can be used in the level's engine. */
  public brushAvailability(brush: Brush): Availability {
    const ruleset = editableRulesetOf(this.host.ruleset());
    if (brush.kind === 'terrain' || brush.kind === 'item') return tileAvailability(ruleset, brush.id);
    if (brush.kind === 'entity') return entityAvailability(ruleset, brush.id);
    if (brush.kind === 'cell_edge') return cellEdgeAvailability(ruleset);
    if (brush.kind === 'extra_player_start') return extraPlayerAvailability(ruleset);
    return { available: true };
  }

  /** True when any tile or creature of the palette is unavailable in the level's engine. */
  private hasUnavailableItems(): boolean {
    const ruleset = editableRulesetOf(this.host.ruleset());
    if (ruleset !== LYNX_RULESET) return false;
    const tiles = Object.keys(ConfigRegistry.getTiles().tiles);
    const entities = Object.keys(ConfigRegistry.getMonsters().entities);
    return (
      tiles.some((id) => !tileAvailability(ruleset, id).available) ||
      entities.some((id) => !entityAvailability(ruleset, id).available)
    );
  }

  private isBrushSelected(brush: Brush): boolean {
    return this.host.brush().kind === brush.kind && this.host.brush().id === brush.id;
  }

  /** Redraws the palette entries of the active category, or the search results. */
  public renderPaletteItems(): void {
    const container = byId(PALETTE_GRID_ID);
    if (!container) return;
    // A click re-renders the palette: remember which entry held focus so it can get it back.
    const focused = document.activeElement;
    const focusedKind = focused instanceof HTMLElement && container.contains(focused) ? focused.dataset.brushKind : undefined;
    const focusedId = focused instanceof HTMLElement && container.contains(focused) ? focused.dataset.brushId : undefined;
    container.innerHTML = '';
    if (this.host.isCc3d()) {
      this.renderCc3dPaletteItems(container);
      this.syncPaletteTabStop(container);
      this.restoreGridFocus(container, focusedKind, focusedId);
      this.updateSwitchEngineButton();
      return;
    }
    byId(CC3D_ATTRS_ID)?.classList.add('hidden');

    if (this.paletteQuery !== '') {
      // A search covers every tab, in tab order then config order. The buttons are the ordinary ones: no duplicates, same gating.
      const everything = ConfigRegistry.getTiles().categories.flatMap((cat) => this.epoxyItemsOf(cat.id, false));
      this.appendSearchResults(container, searchPalette(everything, this.paletteQuery), (item) => this.epoxyPaletteButton(item));
    } else if (this.activeCategory === MECHANISMS_CATEGORY) {
      // Sub-headings only label the entries that follow them: they are not focusable and the tab order stays the button order.
      // An entry no rule places is still offered, under an Other heading shown only when there is one.
      const grouped = this.epoxyItemsOf(this.activeCategory).map((item) => ({ group: item.group, item: this.epoxyPaletteButton(item) }));
      for (const section of arrangeMechanismSections(grouped)) {
        const heading = document.createElement('h4');
        heading.className = 'palette-group-heading';
        heading.textContent = t(section.group.labelKey);
        container.appendChild(heading);
        for (const button of section.items) container.appendChild(button);
      }
    } else {
      for (const item of this.epoxyItemsOf(this.activeCategory)) container.appendChild(this.epoxyPaletteButton(item));
    }

    this.syncPaletteTabStop(container);
    this.restoreGridFocus(container, focusedKind, focusedId);
    this.updateSwitchEngineButton();
  }

  /**
   * Makes the grid one Tab stop: the entry that last held the focus, else the one in hand, else the first, takes
   * the Tab stop and every other entry leaves it. The arrow keys move along the entries (see bindPaletteGrid).
   */
  private syncPaletteTabStop(container: HTMLElement): void {
    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button'));
    const stop = this.paletteStop;
    const stopButton = stop === null ? undefined : buttons.find((btn) => btn.dataset.brushKind === stop.kind && btn.dataset.brushId === stop.id);
    const target =
      stopButton ?? buttons.find((btn) => btn.getAttribute('aria-pressed') === 'true') ?? buttons[0];
    for (const btn of buttons) btn.tabIndex = btn === target ? PALETTE_TAB_STOP_INDEX : PALETTE_OFF_TAB_INDEX;
  }

  /** The Tab stop follows the focus: the entry that just got it takes the stop from the one that had it. */
  private moveGridTabStop(container: HTMLElement, button: HTMLButtonElement): void {
    for (const btn of Array.from(container.querySelectorAll<HTMLButtonElement>('button'))) {
      btn.tabIndex = btn === button ? PALETTE_TAB_STOP_INDEX : PALETTE_OFF_TAB_INDEX;
    }
    const { brushKind, brushId } = button.dataset;
    this.paletteStop = brushKind !== undefined && brushId !== undefined ? { kind: brushKind, id: brushId } : null;
  }

  /**
   * Arrow keys, Home and End along the palette entries in reading order, no wrap, one listener on the grid. They are
   * taken here: the map cursor keys belong to the canvas, and the window shortcuts never see these. ArrowUp on the
   * first entry of a search goes back to the search field.
   */
  private bindPaletteGrid(signal: AbortSignal): void {
    const grid = byId(PALETTE_GRID_ID);
    if (!grid) return;
    grid.addEventListener(
      'focusin',
      (ev) => {
        const button = ev.target instanceof HTMLElement ? ev.target.closest('button') : null;
        if (button && grid.contains(button)) this.moveGridTabStop(grid, button);
      },
      { signal }
    );
    grid.addEventListener(
      'keydown',
      (ev) => {
        if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;
        const current = ev.target instanceof HTMLElement ? ev.target.closest('button') : null;
        if (!current || !grid.contains(current)) return;
        const step = PALETTE_ARROW_STEPS[ev.key];
        if (step === undefined && ev.key !== PALETTE_HOME_KEY && ev.key !== PALETTE_END_KEY) return;
        const buttons = Array.from(grid.querySelectorAll<HTMLButtonElement>('button'));
        const index = buttons.indexOf(current);
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.key === PALETTE_UP_KEY && index === 0 && this.paletteQuery !== '') {
          this.focusSearch();
          return;
        }
        const last = buttons.length - 1;
        let next: number;
        if (ev.key === PALETTE_HOME_KEY) next = 0;
        else if (ev.key === PALETTE_END_KEY) next = last;
        else next = Math.min(last, Math.max(0, index + (step ?? 0)));
        buttons[next]?.focus();
      },
      { signal }
    );
  }

  /**
   * The Epoxy and Lynx entries of one tab, in display order: tiles, creatures, then the thin wall (Terrain) and
   * the player start (Entities). Icons are drawn only for the buttons that get built.
   */
  private epoxyItemsOf(category: string, collapseFamilies = true): EpoxyPaletteItem[] {
    const mechanisms = category === MECHANISMS_CATEGORY;
    const items: EpoxyPaletteItem[] = [];
    const add = (brush: Brush, name: string, icon: () => string, group: MechanismGroupId | null = null): void => {
      items.push({
        kind: brush.kind,
        id: brush.id,
        name,
        description: paletteDescription(brush.kind, brush.id, t),
        category,
        brush,
        group,
        icon
      });
    };

    // A lit charge is what a dropped charge becomes during play, and a runtime-only tile or entity (a picked-up yellow pad, the
    // rolling ball) is made by the engine alone: none of them is placed by hand.
    // A variant family (the no signs, the counters) has one entry showing the variant in hand; a search still lists every variant.
    const placeable = Object.values(ConfigRegistry.getTiles().tiles).filter((candidate) => candidate.category === category && candidate.litCharge !== true && candidate.runtimeOnly !== true);
    const collapse = collapseFamilies && editableRulesetOf(this.host.ruleset()) !== LYNX_RULESET;
    for (const tile of collapse ? paletteTilesOf(placeable, category, this.variantChoice) : placeable) {
      add(
        { kind: tile.layer === 'item' ? 'item' : 'terrain', id: tile.id },
        t(tile.i18nKey),
        () => this.host.renderer().renderIconToDataUrl(tile.layer === 'item' ? 'item' : 'tile', tile.id),
        mechanisms ? tileMechanismGroup(tile) : null
      );
    }

    for (const ent of Object.values(ConfigRegistry.getMonsters().entities).filter((candidate) => candidate.category === category && candidate.runtimeOnly !== true)) {
      // A creature or turret is drawn facing the direction control, so the palette shows what a click will place.
      add(
        { kind: 'entity', id: ent.id },
        t(ent.i18nKey),
        () => (entityHasFacing(ent.id) ? this.cachedIcon('entity', ent.id, this.host.activeDir()) : this.cachedIcon('entity', ent.id)),
        mechanisms ? entityMechanismGroup(ent) : null
      );
    }

    if (category === TERRAIN_CATEGORY) {
      add({ kind: 'cell_edge', id: CANOPY_BRUSH_ID }, t('editor.palette.tools.canopy'), () =>
        this.host.renderer().renderIconToDataUrl('canopy', CANOPY_BRUSH_ID)
      );
      add({ kind: 'cell_edge', id: CELL_EDGE_BRUSH_ID }, t('editor.palette.tools.cell_edge'), () =>
        this.host.renderer().renderIconToDataUrl('tile', CELL_EDGE_ICON_TILE)
      );
    }

    if (category === ENTITIES_CATEGORY) {
      add({ kind: 'player_start', id: EDITOR_PLAYER_BRUSH_ID }, t('editor.palette.tools.player_start'), () => this.host.playerIconUrl());
      add({ kind: 'extra_player_start', id: EXTRA_PLAYER_BRUSH_ID }, t('editor.palette.tools.extra_player_start'), () => this.host.playerIconUrl());
    }
    return items;
  }

  /** The button of an Epoxy or Lynx entry. Choosing it also opens the tab it belongs to, which a search result needs. */
  private epoxyPaletteButton(item: EpoxyPaletteItem): HTMLButtonElement {
    const button = this.createPaletteButton(
      item.name,
      item.icon(),
      this.isBrushSelected(item.brush),
      this.brushAvailability(item.brush),
      () => {
        this.activeCategory = item.category;
        this.host.selectBrush(item.brush);
      },
      item.description
    );
    button.dataset.brushKind = item.brush.kind;
    button.dataset.brushId = item.brush.id;
    return button;
  }

  private createPaletteButton(
    label: string,
    iconUrl: string,
    selected: boolean,
    availability: Availability,
    onClick: () => void,
    description?: string
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `palette-item-btn ${selected ? 'active' : ''}`;
    btn.setAttribute('aria-pressed', String(selected));
    btn.title = nameWithDescription(label, description, t(PALETTE_NAME_SEPARATOR_KEY));
    if (description !== undefined) btn.setAttribute('aria-description', description);
    if (iconUrl) {
      const img = document.createElement('img');
      img.src = iconUrl;
      img.alt = '';
      img.className = 'palette-item-icon';
      btn.appendChild(img);
    }
    const span = document.createElement('span');
    span.className = 'palette-item-label';
    span.textContent = label;
    btn.appendChild(span);
    if (availability.available) {
      btn.addEventListener('click', (ev) => {
        // A click with no pointer detail comes from the keyboard (Enter or Space on the button).
        this.host.setLastInput(ev.detail === 0 ? 'keyboard' : 'pointer');
        onClick();
      });
    } else {
      const reason = t(availability.reasonKey);
      btn.classList.add(PALETTE_UNAVAILABLE_CLASS);
      btn.setAttribute('aria-disabled', 'true');
      btn.setAttribute('aria-description', reason);
      // The reason is what the player needs to know first; the description follows it on hover.
      const separator = t(PALETTE_NAME_SEPARATOR_KEY);
      btn.title = description === undefined ? `${label}${separator}${reason}` : `${label}${separator}${reason} ${description}`;
      btn.addEventListener('click', () => this.host.setStatusText(reason));
    }
    return btn;
  }

  /** Remembers the variant in hand as the one its family button shows. */
  public rememberVariant(brush: Brush): void {
    if (brush.kind !== 'terrain' && brush.kind !== 'item') return;
    const tile = ConfigRegistry.getTile(brush.id);
    const family = tile ? variantFamilyOf(tile) : null;
    if (tile && family !== null) this.variantChoice.set(familyKey(tile.category, family), tile.id);
  }

  public updateSwitchEngineButton(): void {
    byId('editor-switch-epoxy-btn')?.classList.toggle('hidden', this.host.isCc3d() || !this.hasUnavailableItems());
  }

  /** Ends the search: the field and the count region are emptied. The caller redraws the tabs and the grid. */
  public clearPaletteSearch(): void {
    this.paletteQuery = '';
    this.searchMatchCount = 0;
    this.searchCountAnnounced = null;
    this.cancelSearchCount();
    const input = byId<HTMLInputElement>(PALETTE_SEARCH_INPUT_ID);
    if (input) input.value = '';
    const region = byId(PALETTE_SEARCH_COUNT_ID);
    if (region) region.textContent = '';
  }

  public cancelSearchCount(): void {
    if (this.searchCountTimer === null) return;
    clearTimeout(this.searchCountTimer);
    this.searchCountTimer = null;
  }

  /** Redraws the palette for a new query. The focus stays in the field: typing never moves it. */
  private applyPaletteQuery(value: string): void {
    this.paletteQuery = value.trim();
    this.renderCategoryTabs();
    this.renderPaletteItems();
    this.scheduleSearchCount();
  }

  /** Tells a screen reader how many entries match once the typing has paused, and only when the number changed. */
  private scheduleSearchCount(): void {
    this.cancelSearchCount();
    const region = byId(PALETTE_SEARCH_COUNT_ID);
    if (!region) return;
    if (this.paletteQuery === '') {
      region.textContent = '';
      this.searchCountAnnounced = null;
      return;
    }
    this.searchCountTimer = setTimeout(() => {
      this.searchCountTimer = null;
      if (this.host.isDisposed() || this.paletteQuery === '') return;
      const count = this.searchMatchCount;
      if (count === this.searchCountAnnounced) return;
      this.searchCountAnnounced = count;
      region.textContent = t(PALETTE_SEARCH_COUNT_KEY, { count });
    }, EDITOR_PALETTE_SEARCH_COUNT_DELAY_MS);
  }

  /** Clicks the first match the level's engine allows, as a click on it would, then hands the keyboard back to the map. */
  private pickFirstSearchResult(): void {
    if (this.paletteQuery === '') return;
    const grid = byId(PALETTE_GRID_ID);
    const first = grid?.querySelector<HTMLButtonElement>(`button:not(.${PALETTE_UNAVAILABLE_CLASS})`);
    if (!first) return;
    first.click();
    this.clearPaletteSearch();
    this.renderCategoryTabs();
    this.renderPaletteItems();
    this.host.focusCanvas({ preventScroll: true });
  }

  private bindPaletteSearch(): void {
    const input = byId<HTMLInputElement>(PALETTE_SEARCH_INPUT_ID);
    if (!input) return;
    input.addEventListener('input', () => this.applyPaletteQuery(input.value));
    input.addEventListener('keydown', (ev) => {
      if (ev.isComposing || ev.keyCode === IME_COMPOSITION_KEY_CODE) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        if (input.value === '') {
          this.host.focusCanvas({ preventScroll: true });
          return;
        }
        this.clearPaletteSearch();
        this.renderCategoryTabs();
        this.renderPaletteItems();
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        this.pickFirstSearchResult();
      } else if (ev.key === 'ArrowDown') {
        const firstResult = byId(PALETTE_GRID_ID)?.querySelector<HTMLButtonElement>('button');
        if (!firstResult) return;
        ev.preventDefault();
        ev.stopPropagation();
        firstResult.focus();
      }
    });
  }
}

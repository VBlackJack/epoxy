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
import type { PlayEngine } from '../core/PlayEngine';
import { BRIBE_ITEM_ID, CHARGE_ITEM_ID, DYNAMITE_ITEM_ID, GATE_ITEM_ID, STEEL_FOIL_ITEM_ID, STONE_ITEM_ID, TOKEN_ITEM_ID } from '../core/coreConstants';
import { featuresFor, isEpoxyOnlyItemId } from '../core/RulesetFeatures';
import type { PlayerCharacter } from '../core/types';
import type { PixelRenderer } from '../render/PixelRenderer';
import { InventorySlotView } from './inventorySlots';
import { replayAnimation } from './motion';
import { HELD_STRIP_ID } from './touchOverlay';
import { engineToolBelt, isItemSelectable, selectableItemOrder } from './itemSelection';
import { playersState, renderPlayersHud } from './playerSwap';
import { HUD_BUMP_CLASS, INFINITE_KEY_IDS } from './uiConstants';
import { byId } from './domLookup';

/** The HUD inventory: key and boots slots, held item selection, the phone drop buttons and the players panel. */

const SLOW_TIME_ITEM_ID = 'slow_time';
const SPEED_BOOTS_ITEM_ID = 'boots_speed';
const EYE_BOOTS_ITEM_ID = 'boots_eye';
const PULL_BOOTS_ITEM_ID = 'boots_pull';
const WARD_ITEM_ID = 'ward';
/** Boots slots shown on every level; more slots (Epoxy-only boots placed) widen the grid. */
const BASE_BOOT_SLOT_COUNT = 4;
/** Phone strip buttons that drop a counted item: the id of the button and of the item it puts down. */
export const DROP_BUTTONS: ReadonlyArray<{ buttonId: string; itemId: string }> = [
  { buttonId: 'touch-btn-charge', itemId: CHARGE_ITEM_ID },
  { buttonId: 'touch-btn-gate', itemId: GATE_ITEM_ID },
  { buttonId: 'touch-btn-stone', itemId: STONE_ITEM_ID }
];
/** CSS variable that carries the number of columns of the boots grid. */
const BOOT_GRID_COLUMNS_VAR = '--inv-columns';

/** Body class while the status strip has a second line, so the messages under it move down. */
const STRIP_HOLDS_ITEMS_CLASS = 'strip-holds-items';

/** One owned entry of the status strip. */
export interface HeldItem {
  id: string;
  name: string;
  badge: string;
  iconUrl: string;
}

/**
 * Writes the owned items on the second line of the status strip, which takes no room while nothing is held.
 * `pulse` replays the pickup animation on what changed since the last call.
 */
export function renderHeldStrip(line: HTMLElement, items: readonly HeldItem[], label: string, pulse: boolean): void {
  const signature = items.map((item) => `${item.id}:${item.badge}`).join('|');
  const previous = line.dataset.held ?? '';
  // A change of render style keeps the items but draws new icons.
  const drawn = Array.from(line.querySelectorAll('img'), (img) => img.getAttribute('src'));
  const restyled = items.some((item, i) => item.iconUrl !== drawn[i]);
  const redraw = restyled || signature !== previous || line.getAttribute('aria-label') !== label;
  if (!redraw) return;
  line.dataset.held = signature;
  const before = new Set(previous.split('|'));
  const chips = items.map((item) => {
    const chip = line.ownerDocument.createElement('span');
    chip.className = 'held-item';
    chip.title = item.name;
    const icon = line.ownerDocument.createElement('img');
    icon.src = item.iconUrl;
    icon.alt = '';
    chip.append(icon, item.badge);
    return chip;
  });
  line.replaceChildren(...chips);
  line.classList.toggle('hidden', items.length === 0);
  line.setAttribute('aria-label', label);
  line.ownerDocument.body.classList.toggle(STRIP_HOLDS_ITEMS_CLASS, items.length > 0);
  if (!pulse || signature === previous) return;
  const fresh = chips.filter((_, i) => !before.has(`${items[i].id}:${items[i].badge}`));
  // Nothing new means something was used up: the line itself pulses.
  for (const el of fresh.length > 0 ? fresh : [line]) replayAnimation(el, HUD_BUMP_CLASS);
}

/** What the inventory HUD asks of the shell; every member is read when the HUD acts. */
export interface InventoryHudHost {
  /** The engine of the level on screen, which changes with every level. */
  engine(): PlayEngine;
  renderer(): PixelRenderer;
  isPlayMode(): boolean;
  replayActive(): boolean;
  stopAutoMoveAndReplay(): void;
  clearAutoMove(): void;
  updateHUD(): void;
  /** True while the aim toggle of the phone strip applies (the player turns in place). */
  turnsInPlace(): boolean;
  /** Shows or hides the aim toggle, and enables it while a hurl stone is held. */
  syncAim(visible: boolean, holdsStone: boolean): void;
}

export class InventoryHud {
  constructor(private readonly host: InventoryHudHost) {}

  private keyIconCache: Record<string, string> = {};
  private bootIconCache: Record<string, string> = {};
  /** HUD portraits of the characters of a level with several players, redrawn when the graphics change. */
  private playerPortraitCache: Partial<Record<PlayerCharacter, string>> = {};
  private keySlots: InventorySlotView[] = [];
  private bootSlots: InventorySlotView[] = [];
  private inventoryLabels: Record<string, string> = {};
  private inventoryLabelsLocale: string = '';
  private heldLevel: unknown = null;

  private readonly keyIds = ['key_red', 'key_blue', 'key_yellow', 'key_green'];
  /** The boots slots, then the blast charge and the pocket gate, counted items that share their grid. */
  private readonly bootIds = ['boots_water', 'boots_fire', 'boots_ice', 'boots_force', SLOW_TIME_ITEM_ID, SPEED_BOOTS_ITEM_ID, EYE_BOOTS_ITEM_ID, PULL_BOOTS_ITEM_ID, WARD_ITEM_ID, CHARGE_ITEM_ID, DYNAMITE_ITEM_ID, GATE_ITEM_ID, STONE_ITEM_ID, TOKEN_ITEM_ID, BRIBE_ITEM_ID, STEEL_FOIL_ITEM_ID];
  /** Held item the drop key puts down; null until the player holds something. */
  private selectedItemId: string | null = null;
  private epoxyBootsLevel: unknown = null;
  private epoxyBootsPlaced: ReadonlySet<string> = new Set();

  rebuildHudIcons(): void {
    this.playerPortraitCache = {};
    for (const k of this.keyIds) {
      this.keyIconCache[k] = this.host.renderer().renderIconToDataUrl('item', k, undefined, false);
    }
    for (const b of this.bootIds) {
      this.bootIconCache[b] = this.host.renderer().renderIconToDataUrl('item', b, undefined, false);
    }
  }

  buildInventorySlots(): void {
    const keysGrid = byId('hud-keys-grid');
    const bootsGrid = byId('hud-boots-grid');
    if (keysGrid) {
      keysGrid.innerHTML = '';
      this.keySlots = this.keyIds.map((id) => new InventorySlotView(keysGrid, () => this.dropHudItem(id)));
    }
    if (bootsGrid) {
      bootsGrid.innerHTML = '';
      this.bootSlots = this.bootIds.map((id) => new InventorySlotView(bootsGrid, () => this.dropHudItem(id), isEpoxyOnlyItemId(id))
      );
    }
  }

  /** The selected item, moved to the first held one when it is no longer held. */
  private resolveSelectedItem(): string | null {
    if (this.selectedItemId && this.host.engine().holdsItem(this.selectedItemId)) return this.selectedItemId;
    this.selectedItemId = null;
    for (const id of this.keyIds) {
      if (this.host.engine().holdsItem(id)) return (this.selectedItemId = id);
    }
    for (const id of selectableItemOrder([], this.bootIds, engineToolBelt(this.host.engine()))) {
      if (this.host.engine().holdsItem(id)) return (this.selectedItemId = id);
    }
    return null;
  }

  /** Selects the next held item, in inventory order (keys, then boots). */
  cycleSelectedItem(): void {
    const current = this.resolveSelectedItem();
    if (current === null) return;
    // A toll token is never set down, so the cycle skips it; on a belt level the bribe is set down and the belt orders the cycle.
    const order = selectableItemOrder(this.keyIds, this.bootIds, engineToolBelt(this.host.engine()));
    const from = order.indexOf(current);
    for (let step = 1; step <= order.length; step++) {
      const id = order[(from + step) % order.length];
      if (this.host.engine().holdsItem(id)) {
        this.selectedItemId = id;
        return;
      }
    }
  }

  /** Drops the selected item on the player's cell. */
  dropSelectedItem(): void {
    if (!featuresFor(this.host.engine().getLevel()).itemDrop) return;
    this.host.clearAutoMove();
    this.host.engine().dropItem(this.resolveSelectedItem());
  }

  /** Shows who is controlled and how many players remain, and the swap buttons, on a level with several players. */
  private updatePlayersHud(): boolean {
    const state = playersState(this.host.engine());
    let portrait = '';
    if (state !== null) {
      portrait = this.playerPortraitCache[state.character] ??= this.host.renderer().renderPlayerPortrait(state.character);
    }
    return renderPlayersHud(
      {
        container: byId('hud-players'),
        portrait: byId<HTMLImageElement>('hud-players-portrait'),
        current: byId('hud-players-current'),
        summary: byId('hud-players-summary'),
        swapButtons: [byId('hud-btn-swap'), byId('touch-btn-swap')]
      },
      state,
      t,
      portrait
    );
  }

  /** Drops the item of a clicked inventory slot, which becomes the selected one. */
  dropHudItem(itemId: string): void {
    if (!this.host.isPlayMode()) return;
    if (this.host.replayActive()) {
      this.host.stopAutoMoveAndReplay();
      this.host.updateHUD();
      return;
    }
    if (!featuresFor(this.host.engine().getLevel()).itemDrop) return;
    this.host.clearAutoMove();
    if (isItemSelectable(itemId, engineToolBelt(this.host.engine()))) this.selectedItemId = itemId;
    this.host.engine().dropItem(itemId);
    this.host.updateHUD();
  }

  /** Translated item names, recomputed only when the locale changes. */
  private getInventoryLabel(itemId: string): string {
    const locale = i18n.getLocale();
    if (locale !== this.inventoryLabelsLocale) {
      this.inventoryLabels = {};
      for (const id of [...this.keyIds, ...this.bootIds]) {
        this.inventoryLabels[id] = t(ConfigRegistry.getTile(id).i18nKey);
      }
      this.inventoryLabelsLocale = locale;
    }
    return this.inventoryLabels[itemId] ?? itemId;
  }

  /** Slot tooltip: the item's name, with the drop hint once it is held. */
  private slotLabel(itemId: string, owned: boolean): string {
    const name = this.getInventoryLabel(itemId);
    return owned && isItemSelectable(itemId, engineToolBelt(this.host.engine())) ? t('hud.inventory.slot_drop.label', { name }) : name;
  }

  /** The Epoxy-only boots the level places, which are the ones whose HUD slot shows. */
  private placedEpoxyBoots(): ReadonlySet<string> {
    const level = this.host.engine().getLevel();
    if (this.epoxyBootsLevel !== level) {
      this.epoxyBootsLevel = level;
      const placed = new Set<string>();
      for (const row of level.items ?? []) {
        for (const id of row) {
          if (id !== null && isEpoxyOnlyItemId(id)) placed.add(id);
        }
      }
      this.epoxyBootsPlaced = placed;
    }
    return this.epoxyBootsPlaced;
  }

  /** True for an inventory entry held as a count (the blast charge, the pocket gate, the hurl stone, the toll token) rather than as keys or boots. */
  private isCountedItem(itemId: string): boolean {
    const collectible = ConfigRegistry.getTile(itemId).collectible;
    return collectible === 'charge' || collectible === 'gate' || collectible === 'stone' || collectible === 'token';
  }

  /**
   * Shows the phone strip's drop button of each counted item the level places (a blast charge, a pocket gate, a hurl stone),
   * enabled while one is held. Any such button wraps the strip onto a second row, which the HUD makes room for.
   */
  private updateDropButtons(): void {
    let anyVisible = false;
    for (const { buttonId, itemId } of DROP_BUTTONS) {
      const button = byId<HTMLButtonElement>(buttonId);
      if (!button) continue;
      const levelHasItem = this.placedEpoxyBoots().has(itemId);
      button.classList.toggle('hidden', !levelHasItem);
      button.disabled = !this.host.engine().holdsItem(itemId);
      anyVisible = anyVisible || levelHasItem;
    }
    const aimVisible = this.host.turnsInPlace() && this.placedEpoxyBoots().has(STONE_ITEM_ID);
    this.host.syncAim(aimVisible, this.host.engine().holdsItem(STONE_ITEM_ID));
    anyVisible = anyVisible || aimVisible;
    // The swap button is one more button on the strip, so it wraps the row like a drop button does.
    anyVisible = this.updatePlayersHud() || anyVisible;
    document.body.classList.toggle('charge-button-visible', anyVisible);
  }

  updateInventory(): void {
    this.updateDropButtons();
    const player = this.host.engine().getPlayer();
    const selected = this.resolveSelectedItem();
    const held: HeldItem[] = [];
    this.keyIds.forEach((kId, i) => {
      const count = player.keys[kId] || 0;
      let badge = '';
      if (count > 0) {
        badge = INFINITE_KEY_IDS.has(kId)
          ? t('hud.inventory.infinite.label')
          : t('hud.inventory.count.label', { count });
      }
      if (count > 0) held.push({ id: kId, name: this.getInventoryLabel(kId), badge, iconUrl: this.keyIconCache[kId] });
      this.keySlots[i]?.update({
        owned: count > 0,
        badge,
        label: this.slotLabel(kId, count > 0),
        iconUrl: this.keyIconCache[kId],
        selected: selected === kId
      });
    });
    const placedEpoxyBoots = this.placedEpoxyBoots();
    const isHidden = (bId: string): boolean => isEpoxyOnlyItemId(bId) && !placedEpoxyBoots.has(bId);
    const bootsGrid = byId('hud-boots-grid');
    const columns = this.bootIds.filter((bId) => !isHidden(bId)).length;
    bootsGrid?.classList.toggle('inv-grid-wide', columns > BASE_BOOT_SLOT_COUNT);
    bootsGrid?.style.setProperty(BOOT_GRID_COLUMNS_VAR, String(columns));
    this.bootIds.forEach((bId, i) => {
      // A blast charge is a counted item that shares the grid with the boots.
      const count = this.isCountedItem(bId) ? player.keys[bId] || 0 : 0;
      const owned = this.isCountedItem(bId) ? count > 0 : player.boots.has(bId);
      // Tool-belt level: the extra pairs of a boot are counted in keys under its id, so the badge shows the pair worn plus them.
      const extraPairs = !this.isCountedItem(bId) && owned && engineToolBelt(this.host.engine()) !== undefined ? player.keys[bId] || 0 : 0;
      const badgeCount = extraPairs > 0 ? extraPairs + 1 : count;
      const badge = badgeCount > 0 ? t('hud.inventory.count.label', { count: badgeCount }) : '';
      if (owned) held.push({ id: bId, name: this.getInventoryLabel(bId), badge, iconUrl: this.bootIconCache[bId] });
      this.bootSlots[i]?.update({
        owned,
        badge,
        label: this.slotLabel(bId, owned),
        iconUrl: this.bootIconCache[bId],
        selected: selected === bId,
        hidden: isHidden(bId)
      });
    });
    this.updateHeldStrip(held);
  }

  private updateHeldStrip(held: readonly HeldItem[]): void {
    const line = byId(HELD_STRIP_ID);
    if (!line) return;
    const level = this.host.engine().getLevel();
    // A level just entered or restarted shows what it holds without a pulse.
    const pulse = this.heldLevel === level && this.host.engine().getStepsCount() > 0;
    this.heldLevel = level;
    const items = held.map((item) => [item.name, item.badge].filter(Boolean).join(' ')).join(', ');
    renderHeldStrip(line, held, t('hud.touch_overlay.held.label', { items }), pulse);
  }
}

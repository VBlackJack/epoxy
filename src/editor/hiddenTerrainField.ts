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

/** The hidden terrain field of the cell section: the select of the terrain a removable top hides, and its edit. */

import { ConfigRegistry } from '../config/ConfigRegistry';
import { normalizeUnderlays } from '../config/ConfigValidation';
import { isRemovableTop } from '../core/Underlays';
import { i18n, t } from '../i18n/I18nManager';
import { cloneDocument, sameDocument, type EditorDocument } from './editorDocument';
import { pruneLauncherLinks } from './editorLauncherLinks';
import { pruneSignalLinks } from './editorSignalLinks';
import { MESSAGE_LINKS_REMOVED, type ToolMessage } from './editorTools';
import { setUnderlayAt, underlayAt } from './editorUnderlays';
import { editableRulesetOf, LYNX_RULESET } from './paletteAvailability';

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

const HIDDEN_TERRAIN_FIELD_ID = 'editor-hidden-terrain-field';
export const HIDDEN_TERRAIN_INPUT_ID = 'editor-hidden-terrain';
const HIDDEN_TERRAIN_HINT_ID = 'editor-hidden-terrain-hint';
const HIDDEN_TERRAIN_UNAVAILABLE_ID = 'editor-hidden-terrain-unavailable';
/** Value of the "None" option of the hidden terrain select: no terrain is hidden under the cell. */
const HIDDEN_TERRAIN_NONE = '';
const SEPARATOR_BETWEEN_MESSAGES = ' ';

/** What the hidden terrain edit asks of the editor; every member is read when the edit acts. */
export interface HiddenTerrainEnv {
  doc(): EditorDocument;
  setDoc(doc: EditorDocument): void;
  cursorCell(): { x: number; y: number } | null;
  /** True while a stroke is under way or the level is a CC3D one: the edit does nothing. */
  busy(): boolean;
  recordChange(base: EditorDocument): void;
  refreshLayersList(): void;
  setStatus(text: string): void;
  render(): void;
}

/** The collator of the current locale, built once and rebuilt when the locale changes. */
let collatorCache: { locale: string; collator: Intl.Collator } | null = null;

function nameCollator(): Intl.Collator {
  const locale = i18n.getLocale();
  if (collatorCache?.locale !== locale) collatorCache = { locale, collator: new Intl.Collator(locale) };
  return collatorCache.collator;
}

/** The terrain tiles a cell of the Epoxy level can hide under its top, named and sorted by name. */
function hiddenTerrainChoices(doc: EditorDocument, x: number, y: number): Array<{ id: string; name: string }> {
  const choices: Array<{ id: string; name: string }> = [];
  for (const tile of Object.values(ConfigRegistry.getTiles().tiles)) {
    if (tile.layer !== 'terrain') continue;
    if (normalizeUnderlays([{ x, y, terrain: tile.id }], doc.terrain, 'epoxy') === null) continue;
    choices.push({ id: tile.id, name: t(tile.i18nKey) });
  }
  const collator = nameCollator();
  return choices.sort((a, b) => collator.compare(a.name, b.name));
}

/**
 * Fills the hidden terrain select for the cursor cell. Returns whether the section shows: there is a cursor
 * cell. The select is there when the cell's top is one the player removes, a short hint otherwise. The select
 * is disabled, with the reason, under Lynx rules.
 */
export function refreshHiddenTerrainField(doc: EditorDocument, cursor: { x: number; y: number } | null): boolean {
  const field = byId(HIDDEN_TERRAIN_FIELD_ID);
  const select = byId<HTMLSelectElement>(HIDDEN_TERRAIN_INPUT_ID);
  const hint = byId(HIDDEN_TERRAIN_HINT_ID);
  const at = cursor;
  const topId = at ? doc.terrain[at.y]?.[at.x] : undefined;
  const top = topId !== undefined && ConfigRegistry.isTerrainTile(topId) ? ConfigRegistry.getTile(topId) : undefined;
  const applies = Boolean(at && top && isRemovableTop(top));
  field?.classList.toggle('hidden', !applies);
  const unavailable = byId(HIDDEN_TERRAIN_UNAVAILABLE_ID);
  unavailable?.classList.toggle('hidden', applies || !at);
  if (unavailable) unavailable.textContent = t('editor.layout.layers.hidden_terrain.unavailable.label');
  if (!applies || !at || !select) return Boolean(at);
  select.innerHTML = '';
  const none = document.createElement('option');
  none.value = HIDDEN_TERRAIN_NONE;
  none.textContent = t('editor.layout.layers.hidden_terrain.none.label');
  select.appendChild(none);
  for (const choice of hiddenTerrainChoices(doc, at.x, at.y)) {
    const option = document.createElement('option');
    option.value = choice.id;
    option.textContent = choice.name;
    select.appendChild(option);
  }
  select.value = underlayAt(doc, at.x, at.y) ?? HIDDEN_TERRAIN_NONE;
  const lynx = editableRulesetOf(doc.ruleset) === LYNX_RULESET;
  select.disabled = lynx;
  if (hint) hint.textContent = t(lynx ? 'editor.layout.layers.hidden_terrain.lynx.label' : 'editor.layout.layers.hidden_terrain.hint.label');
  return true;
}

/** Sets or clears the terrain hidden under the cursor cell, as one undoable edit. */
export function applyHiddenTerrain(env: HiddenTerrainEnv, value: string): void {
  const at = env.cursorCell();
  if (!at || env.busy()) return;
  const doc = env.doc();
  if (editableRulesetOf(doc.ruleset) === LYNX_RULESET) {
    env.refreshLayersList();
    return;
  }
  const terrain = value === HIDDEN_TERRAIN_NONE ? null : value;
  if ((underlayAt(doc, at.x, at.y) ?? null) === terrain) return;
  const base = cloneDocument(doc);
  const next = cloneDocument(doc);
  setUnderlayAt(next, at.x, at.y, terrain);
  // A shot trigger may have been hidden here: a link whose end no longer holds one is dropped.
  const droppedLinks = pruneLauncherLinks(next) + pruneSignalLinks(next);
  if (sameDocument(base, next)) {
    env.refreshLayersList();
    return;
  }
  env.setDoc(next);
  env.recordChange(base);
  const messages: ToolMessage[] = [
    terrain === null
      ? { key: 'editor.layout.layers.hidden_terrain.cleared', params: { x: at.x, y: at.y } }
      : { key: 'editor.layout.layers.hidden_terrain.set', params: { x: at.x, y: at.y, name: t(ConfigRegistry.getTile(terrain).i18nKey) } }
  ];
  if (droppedLinks > 0) messages.push({ key: MESSAGE_LINKS_REMOVED, params: { count: droppedLinks } });
  env.setStatus(messages.map((message) => t(message.key, message.params)).join(SEPARATOR_BETWEEN_MESSAGES));
  env.render();
}

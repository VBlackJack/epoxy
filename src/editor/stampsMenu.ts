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

import { t } from '../i18n/I18nManager';
import type { ToolMessage } from './editorTools';
import type { MechanismStamp } from './mechanismStamps';

/** The Stamps menu of the level editor: the button, its list of stamps and how it opens and closes. */

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/** The key that closes the Stamps menu. */
const STAMPS_MENU_CLOSE_KEY = 'Escape';

/** What the Stamps menu asks of the editor; every member is read when the menu acts. */
export interface StampsMenuHost {
  /** The stamps the open level can place. */
  availableStamps(): MechanismStamp[];
  announce(messages: ToolMessage[]): void;
  /** Floats the stamp in place of a paste. */
  beginStamp(id: string): void;
  /** Aborts when the editor is disposed, to drop the page-level listener. */
  listenerSignal(): AbortSignal;
}

export function bindStampsMenu(host: StampsMenuHost): void {
  const button = byId('editor-stamps-btn');
  const menu = byId('editor-stamps-menu');
  if (!button || !menu) return;
  button.addEventListener('click', () => {
    if (menu.classList.contains('hidden')) openStampsMenu(host);
    else closeStampsMenu(true);
  });
  const wrapper = byId('editor-stamps') ?? menu;
  // Escape closes an open menu from the button or from an item; a closed menu leaves the key to the editor.
  wrapper.addEventListener('keydown', (ev) => {
    if (ev.key !== STAMPS_MENU_CLOSE_KEY || menu.classList.contains('hidden')) return;
    ev.preventDefault();
    ev.stopPropagation();
    closeStampsMenu(true);
  });
  // Tabbing out of the menu closes it.
  wrapper.addEventListener('focusout', (ev) => {
    if (menu.classList.contains('hidden')) return;
    if (ev.relatedTarget instanceof Node && wrapper.contains(ev.relatedTarget)) return;
    closeStampsMenu(false);
  });
  // A click anywhere else closes the menu. Page-level, so it goes when the editor is disposed.
  document.addEventListener(
    'click',
    (ev) => {
      if (menu.classList.contains('hidden')) return;
      if (ev.target instanceof Node && (menu.contains(ev.target) || button.contains(ev.target))) return;
      closeStampsMenu(false);
    },
    { signal: host.listenerSignal() }
  );
}

/** Lists the stamps of the level's ruleset, with a one-line description each, and moves the focus to the first. */
export function openStampsMenu(host: StampsMenuHost): void {
  const menu = byId('editor-stamps-menu');
  const button = byId('editor-stamps-btn');
  if (!menu || !button) return;
  const stamps = host.availableStamps();
  if (stamps.length === 0) {
    host.announce([{ key: 'editor.stamps.status.unavailable.label' }]);
    return;
  }
  menu.replaceChildren(
    ...stamps.map((stamp) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'editor-stamp-item';
      item.dataset.stamp = stamp.id;
      const name = document.createElement('span');
      name.className = 'editor-stamp-name';
      name.textContent = t(stamp.i18nKey);
      const desc = document.createElement('span');
      desc.className = 'editor-stamp-desc';
      desc.textContent = t(stamp.descI18nKey);
      item.append(name, desc);
      item.addEventListener('click', () => {
        closeStampsMenu(false);
        host.beginStamp(stamp.id);
      });
      return item;
    })
  );
  menu.classList.remove('hidden');
  button.setAttribute('aria-expanded', 'true');
  menu.querySelector<HTMLButtonElement>('.editor-stamp-item')?.focus();
}

export function closeStampsMenu(returnFocus: boolean): void {
  const menu = byId('editor-stamps-menu');
  const button = byId('editor-stamps-btn');
  if (!menu || menu.classList.contains('hidden')) return;
  menu.classList.add('hidden');
  button?.setAttribute('aria-expanded', 'false');
  if (returnFocus) button?.focus();
}

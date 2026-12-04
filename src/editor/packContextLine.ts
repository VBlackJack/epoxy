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

/** The pack context line above the canvas: the pack select, the position in the pack, the title and the dirty badge. */

import { ConfigRegistry } from '../config/ConfigRegistry';
import { t } from '../i18n/I18nManager';
import type { LevelPack } from '../core/types';
import { nextEditableIndex, type SaveSource } from './saveTarget';

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/** Value of the context pack select while the editor content belongs to no pack. */
const NO_PACK_OPTION_VALUE = '';

/** What the context line asks of the editor; every member is read when the line acts. */
export interface PackContextEnv {
  source(): SaveSource;
  /** The pack the open level belongs to, if any. */
  sourcePack(): LevelPack | undefined;
  /** The title of the open document. */
  title(): string;
  dirty(): boolean;
  openLevel(packId: string, levelId: string): Promise<boolean>;
  newLevelInPack(packId: string | null): Promise<boolean>;
  openManager(packId: string | null): void;
}

/** Display name of a pack. */
export function packLabel(pack: LevelPack): string {
  return pack.i18nKey ? t(pack.i18nKey) : pack.name;
}

/** Redraws the context line above the canvas: pack, position in the pack, title. */
export function refreshContextLine(env: PackContextEnv): void {
  fillContextPackSelect(env);
  const source = env.source();
  const pack = env.sourcePack();
  const index = pack && source.levelId ? pack.levels.findIndex((l) => l.id === source.levelId) : -1;
  const position = byId('editor-context-position');
  if (position) {
    position.textContent =
      index >= 0 && pack
        ? t('editor.pack.context.position.label', { number: index + 1, total: pack.levels.length })
        : t('editor.pack.context.new_level.label');
  }
  updateContextTitle(env.title());
  updateDirtyBadge(env.dirty());
  const prev = byId<HTMLButtonElement>('editor-context-prev');
  const next = byId<HTMLButtonElement>('editor-context-next');
  if (prev) prev.disabled = !pack || index < 0 || nextEditableIndex(pack.levels, index, -1) < 0;
  if (next) next.disabled = !pack || index < 0 || nextEditableIndex(pack.levels, index, 1) < 0;
}

function fillContextPackSelect(env: PackContextEnv): void {
  const select = byId<HTMLSelectElement>('editor-context-pack');
  if (!select) return;
  const source = env.source();
  select.innerHTML = '';
  const add = (value: string, text: string): void => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    select.appendChild(option);
  };
  if (source.packId === null) add(NO_PACK_OPTION_VALUE, t('editor.pack.context.no_pack.label'));
  const editable = ConfigRegistry.getEditablePacks();
  for (const pack of editable) add(pack.id, packLabel(pack));
  const editableIds = new Set(editable.map((pack) => pack.id));
  for (const pack of ConfigRegistry.getAllPacks()) {
    if (editableIds.has(pack.id) || pack.levels.length === 0) continue;
    add(pack.id, t('editor.pack.context.read_only_option.label', { name: packLabel(pack) }));
  }
  select.value = source.packId ?? NO_PACK_OPTION_VALUE;
}

export function updateContextTitle(docTitle: string): void {
  const title = docTitle.trim() || t('editor.metadata.default_title.label');
  const el = byId('editor-context-title');
  if (el) el.textContent = title;
}

export function updateDirtyBadge(dirty: boolean): void {
  byId('editor-context-dirty')?.classList.toggle('hidden', !dirty);
}

/** The pack select chose a pack: its first level the editor can open, or a blank map when it is empty. */
async function openPackFromContext(env: PackContextEnv, packId: string): Promise<void> {
  const pack = ConfigRegistry.getAllPacks().find((p) => p.id === packId);
  if (!pack) return;
  if (pack.levels.length === 0) {
    await env.newLevelInPack(pack.id);
    return;
  }
  await env.openLevel(pack.id, pack.levels[0].id);
}

async function stepLevel(env: PackContextEnv, step: 1 | -1): Promise<void> {
  const pack = env.sourcePack();
  const source = env.source();
  if (!pack || !source.levelId) return;
  const from = pack.levels.findIndex((l) => l.id === source.levelId);
  const target = nextEditableIndex(pack.levels, from, step);
  if (from >= 0 && target >= 0) await env.openLevel(pack.id, pack.levels[target].id);
}

export function bindContextEvents(env: PackContextEnv): void {
  const select = byId<HTMLSelectElement>('editor-context-pack');
  select?.addEventListener('change', () => {
    const packId = select.value;
    void (async () => {
      if (packId !== NO_PACK_OPTION_VALUE && packId !== env.source().packId) await openPackFromContext(env, packId);
      // Declined, refused or empty: the select shows what the editor holds again.
      fillContextPackSelect(env);
    })();
  });
  byId('editor-context-prev')?.addEventListener('click', () => void stepLevel(env, -1));
  byId('editor-context-next')?.addEventListener('click', () => void stepLevel(env, 1));
  byId('editor-context-open')?.addEventListener('click', () => {
    env.openManager(env.source().packId);
  });
}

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

/** The words of the selection and fill status lines, and the chrome that follows the kind of level. */

import { ConfigRegistry } from '../config/ConfigRegistry';
import { t } from '../i18n/I18nManager';
import { clonerTemplateMessage, clonersTemplateMessage } from './cellDescription';
import type { Cc3dClip } from './cc3dAreaEdits';
import { type Brush, type EditorTool, MESSAGE_UNDERLAYS_REMOVED, type ToolMessage } from './editorTools';
import type { Clip, FillRectResult, FillRefusal } from './selectionEdits';

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/** Status keys of a selection fill that cannot go ahead (their texts live in the locale files). */
const MESSAGE_FILL_REFUSED_CELL_EDGE = 'editor.selection.status.fill_refused_cell_edge';
const MESSAGE_FILL_REFUSED_CANOPY = 'editor.selection.status.fill_refused_canopy';
export const MESSAGE_FILL_REFUSED_ENTRY = 'editor.selection.status.fill_refused_entry';
export const MESSAGE_FILL_REFUSED_ATTRIBUTES = 'editor.selection.status.fill_refused_attributes';

/** What the clipboard holds: the cells of an Epoxy or Lynx level, or of a CC3D one. The two never mix. */
export type SelectionClipboard = { kind: 'epoxy'; clip: Clip } | { kind: 'cc3d'; clip: Cc3dClip };

/** The name of the Epoxy palette entry a brush stands for. */
export function brushLabel(brush: Brush): string {
  switch (brush.kind) {
    case 'terrain':
    case 'item': {
      const tile = ConfigRegistry.getTile(brush.id);
      return tile ? t(tile.i18nKey) : brush.id;
    }
    case 'entity': {
      const entity = ConfigRegistry.getEntityDef(brush.id);
      return entity ? t(entity.i18nKey) : brush.id;
    }
    case 'extra_player_start':
      return t('editor.palette.tools.extra_player_start');
    default:
      return brush.id;
  }
}

/** The status message that explains why an entry cannot fill a selection. */
export function fillRefusalMessage(refusal: FillRefusal): ToolMessage {
  switch (refusal.reason) {
    case 'unavailable':
      return { key: refusal.reasonKey };
    case 'cell_edge':
      return { key: MESSAGE_FILL_REFUSED_CELL_EDGE };
    case 'canopy':
      return { key: MESSAGE_FILL_REFUSED_CANOPY };
    case 'unsupported':
      return { key: MESSAGE_FILL_REFUSED_ENTRY };
  }
}

/** The message that refuses a paste of cells from the other kind of level, or null when the clipboard fits this one. */
export function clipboardRefusal(clipboard: SelectionClipboard, cc3d: boolean): ToolMessage | null {
  if (clipboard.kind === (cc3d ? 'cc3d' : 'epoxy')) return null;
  return { key: cc3d ? 'editor.selection.status.paste_refused_epoxy' : 'editor.selection.status.paste_refused_cc3d' };
}

/** The messages that follow a fill of an Epoxy level: what it dropped, skipped or kept. */
export function fillResultMessages(result: FillRectResult): ToolMessage[] {
  const messages: ToolMessage[] = [];
  if (result.droppedLinks > 0) messages.push({ key: 'editor.selection.status.links_dropped', params: { count: result.droppedLinks } });
  if (result.droppedUnderlays) messages.push({ key: MESSAGE_UNDERLAYS_REMOVED, params: { count: result.droppedUnderlays } });
  if (result.borderSkipped > 0) messages.push({ key: 'editor.selection.status.border_skipped', params: { count: result.borderSkipped } });
  if (result.playerStartKept) messages.push({ key: 'editor.selection.status.fill_start_kept' });
  const cloners = result.clonerTemplates ?? [];
  if (cloners.length === 1) messages.push(clonerTemplateMessage(cloners[0]));
  else if (cloners.length > 1) messages.push(clonersTemplateMessage(cloners.length, cloners[0].type, cloners[0].dir));
  return messages;
}

/**
 * The DOM part of the chrome that depends on the kind of level: on a CC3D level the eraser describes its two
 * modes, the export buttons follow the formats the level can take, and the fields that do not apply (win rule,
 * chips) give way to the layers of the cursor cell.
 */
export function paintCc3dChrome(cc3d: boolean, foreign: boolean): void {
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-tool]'))) {
    const tool = btn.dataset.tool as EditorTool;
    const defaultTitleKey = btn.dataset.i18nTitle ?? '';
    if (cc3d && tool === 'eraser') btn.title = t('editor.cc3d.eraser.title');
    else if (defaultTitleKey) btn.title = t(defaultTitleKey);
  }
  // A CC3D level is written to its XML file; the .CCL format cannot hold it.
  const ccl = byId<HTMLButtonElement>('editor-export-ccl-btn');
  if (ccl) {
    const reason = t('editor.toolbar.export_ccl.reason');
    ccl.disabled = cc3d;
    ccl.classList.toggle('is-unavailable', cc3d);
    if (cc3d) {
      ccl.setAttribute('aria-disabled', 'true');
      ccl.setAttribute('aria-description', reason);
      ccl.title = reason;
    } else {
      ccl.removeAttribute('aria-disabled');
      ccl.removeAttribute('aria-description');
      ccl.removeAttribute('title');
    }
  }
  // The .DAT and CC3D XML exports belong to foreign authoring: hidden while it is off.
  byId('editor-export-xml-btn')?.classList.toggle('hidden', !cc3d || !foreign);
  byId('editor-export-ccl-btn')?.classList.toggle('hidden', !foreign);
  for (const id of ['editor-field-winrule', 'editor-field-chips']) byId(id)?.classList.toggle('hidden', cc3d);
}

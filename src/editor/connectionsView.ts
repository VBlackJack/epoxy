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
import type { Ruleset, ValidationIssue } from '../core/types';
import {
  CHANNEL_NAME_KEYS,
  CONNECTIONS_KEYS,
  type ConnectionList,
  type ConnectionRow,
  type ConnectionSwap,
  type ConnectionUnlink,
  KIND_NAME_KEYS,
  connectionCellName,
  systemNameKey
} from './connectionRows';
import type { EditorDocument } from './editorDocument';
import { stripSeverityPrefix } from './issueList';
import {
  AUTHORING_HELP_ROWS,
  CC3D_MECHANISM_HELP_ROWS,
  MECHANISM_HELP_ROWS,
  MECHANISMS_HELP_CC3D_TOP_LAYER_KEY,
  MECHANISMS_HELP_KEYS_KEY,
  MECHANISMS_HELP_LYNX_KEY
} from './mechanismsHelp';
import { LYNX_RULESET } from './paletteAvailability';
import { PORT_ROLE_LABEL_KEYS, SIGNAL_PORT_KEYS } from './signalPortRoles';
import type { WirePortRoles } from './signalPortRoles';
import { byId } from '../ui/domLookup';

/**
 * DOM builders of the connections, mechanisms and issues sections of the level editor: the rows, their
 * buttons and the help card. The editor owns the state; what a row does goes back through a host of callbacks.
 */

/** Class of a connection row, and of its jump button (the other button of the row removes the link). */
export const CONNECTION_ROW_CLASS = 'editor-connection-row';
export const CONNECTION_GOTO_CLASS = 'editor-connection-goto';
const MECHANISMS_HELP_SECTION_ID = 'editor-mechanisms-help-section';
const MECHANISMS_HELP_LIST_ID = 'editor-mechanisms-help-list';
const MECHANISMS_HELP_KEYS_ID = 'editor-mechanisms-help-keys';
const MECHANISMS_HELP_LYNX_ID = 'editor-mechanisms-help-lynx';
const MECHANISMS_HELP_NAME_CLASS = 'editor-mechanism-help-name';
const CONNECTIONS_MORE_KEY = 'editor.connections.more';
const CONNECTIONS_ROW_KEY = 'editor.connections.row';
const LIST_SEPARATOR_KEY = 'editor.cell_speech.list_separator.label';
const ISSUE_JUMP_TITLE_KEY = 'editor.issues.jump.title';
const CONNECTIONS_UNLINK_ACTION_KEY = 'editor.connections.unlink.action';
const CONNECTIONS_UNLINK_ARIA_KEY = 'editor.connections.unlink.aria';

/** What the connection and issue rows ask of the editor; every member is read when a row is built or used. */
export interface ConnectionsViewHost {
  doc(): EditorDocument;
  /** Puts the cursor on the cell of a connection row. */
  jump(row: ConnectionRow): void;
  /** Marks (or clears) the cell of the row under the pointer or the focus. */
  mark(cell: { x: number; y: number } | null): void;
  unlink(unlink: ConnectionUnlink): void;
  swap(swap: ConnectionSwap): void;
  formatIssue(issue: ValidationIssue): string;
  severityGlyph(severity: ValidationIssue['severity']): string;
  jumpToIssue(issue: ValidationIssue): void;
}

/** One row of the layers list: a name and its remove button. */
export function layerRow(name: string, onRemove: (() => void) | null): HTMLLIElement {
  const row = document.createElement('li');
  row.className = 'editor-layer-row';
  const label = document.createElement('span');
  label.className = 'editor-layer-name';
  label.textContent = name;
  row.appendChild(label);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'hud-btn small';
  btn.textContent = t('editor.cc3d.layers.remove.action');
  btn.setAttribute('aria-label', t('editor.cc3d.layers.remove.aria', { name }));
  if (onRemove) btn.addEventListener('click', onRemove);
  else btn.disabled = true;
  row.appendChild(btn);
  return row;
}

/**
 * Writes the "How mechanisms work" card: one row per mechanism, rewritten when the locale or the ruleset changes.
 * `drawnFor` is what the card was last written for; the return value is what it shows now.
 */
export function paintMechanismsHelp(ruleset: Ruleset | undefined, cc3d: boolean, drawnFor: string, classic = false): string {
  const section = byId(MECHANISMS_HELP_SECTION_ID);
  const list = byId(MECHANISMS_HELP_LIST_ID);
  if (!section || !list) return drawnFor;
  section.classList.remove('hidden');
  const lynx = ruleset === LYNX_RULESET;
  const shownFor = `${i18n.getLocale()}:${cc3d ? 'cc3d' : lynx ? LYNX_RULESET : classic ? 'classic' : 'epoxy'}`;
  if (shownFor === drawnFor && list.childElementCount > 0) return drawnFor;
  list.innerHTML = '';
  const keys = byId(MECHANISMS_HELP_KEYS_ID);
  const lynxLine = byId(MECHANISMS_HELP_LYNX_ID);
  if (cc3d) {
    // A CC3D level has no links to make: one row per mechanism says how its parts find each other, then the top layer rule.
    for (const row of CC3D_MECHANISM_HELP_ROWS) {
      const item = document.createElement('li');
      item.dataset.system = row.system;
      const name = document.createElement('strong');
      name.className = MECHANISMS_HELP_NAME_CLASS;
      name.textContent = t(row.nameKey);
      const how = document.createElement('span');
      how.textContent = ` ${t(row.howKey)}`;
      item.append(name, how);
      list.appendChild(item);
    }
    // The editor keys line does not apply to CC3D (K links nothing there), so its element carries the top layer footer.
    if (keys) keys.textContent = t(MECHANISMS_HELP_CC3D_TOP_LAYER_KEY);
    if (lynxLine) lynxLine.textContent = '';
    return shownFor;
  }
  for (const row of MECHANISM_HELP_ROWS) {
    const item = document.createElement('li');
    item.dataset.system = row.system;
    const name = document.createElement('strong');
    name.className = MECHANISMS_HELP_NAME_CLASS;
    name.textContent = t('editor.connections.name_with_kind', { name: t(row.nameKey), kind: t(KIND_NAME_KEYS[row.kind]) });
    const how = document.createElement('span');
    // Under Lynx rules the Lynx line says what an unlinked trap or clone button does.
    // A classic CC import (CC1 and CC2) has its own unlinked sentence for traps and red buttons.
    const unlinkedKey = classic && row.classicUnlinkedKey !== undefined ? row.classicUnlinkedKey : row.unlinkedKey;
    const unlinked = lynx && row.lynxCoversUnlinked ? '' : ` ${t(unlinkedKey, row.params)}`;
    how.textContent = ` ${t(row.howKey, row.params)}${unlinked}`;
    item.append(name, how);
    list.appendChild(item);
  }
  // Track cells, gate ports, chain push, canopy and several players exist under Epoxy rules only.
  if (!lynx) {
    for (const row of AUTHORING_HELP_ROWS) {
      const item = document.createElement('li');
      item.dataset.authoring = row.id;
      const name = document.createElement('strong');
      name.className = MECHANISMS_HELP_NAME_CLASS;
      name.textContent = t(row.nameKey);
      const how = document.createElement('span');
      how.textContent = ` ${t(row.howKey)}`;
      item.append(name, how);
      list.appendChild(item);
    }
  }
  if (keys) keys.textContent = t(MECHANISMS_HELP_KEYS_KEY);
  if (lynxLine) lynxLine.textContent = t(MECHANISMS_HELP_LYNX_KEY);
  return shownFor;
}

export function fillConnectionList(host: ConnectionsViewHost, list: HTMLElement, data: ConnectionList): void {
  for (const row of data.rows) list.appendChild(connectionRowItem(host, row));
  if (data.more > 0) {
    const more = document.createElement('li');
    more.className = 'hint-text editor-connections-more';
    more.textContent = t(CONNECTIONS_MORE_KEY, { count: data.more });
    list.appendChild(more);
  }
  if (data.empty) {
    const none = document.createElement('li');
    none.className = 'hint-text';
    none.textContent = t(data.empty.key);
    list.appendChild(none);
  }
}

/** The words of a row: the other cell's name and place, how they are wired, which mechanism, which colour. */
function connectionRowText(row: ConnectionRow): string {
  const channel = row.channel === undefined ? [] : [CHANNEL_NAME_KEYS[row.channel] ? t(CHANNEL_NAME_KEYS[row.channel]) : row.channel];
  const ports = row.ports ? [portRolesText(row.ports)] : [];
  const ignored = row.ignored ? [t(CONNECTIONS_KEYS.ignored)] : [];
  const detail = [t(KIND_NAME_KEYS[row.fallback ? 'fallback' : row.kind]), t(row.systemNameKey ?? systemNameKey(row.system)), ...channel, ...ports, ...ignored].join(
    t(LIST_SEPARATOR_KEY)
  );
  return t(CONNECTIONS_ROW_KEY, { name: t(row.name.key, row.name.params), x: row.x, y: row.y, detail });
}

/** The words for the ports a signal wire joins: the output it leaves, the input it enters, or both. */
function portRolesText(ports: WirePortRoles): string {
  const out = ports.out === undefined ? undefined : t(PORT_ROLE_LABEL_KEYS[ports.out]);
  const input = ports.in === undefined ? undefined : t(PORT_ROLE_LABEL_KEYS[ports.in]);
  return out !== undefined && input !== undefined ? t(SIGNAL_PORT_KEYS.both, { output: out, input }) : (out ?? input ?? '');
}

function connectionRowItem(host: ConnectionsViewHost, row: ConnectionRow): HTMLLIElement {
  const item = document.createElement('li');
  item.className = CONNECTION_ROW_CLASS;
  const go = document.createElement('button');
  go.type = 'button';
  go.className = CONNECTION_GOTO_CLASS;
  go.dataset.kind = row.kind;
  go.textContent = connectionRowText(row);
  go.title = t(ISSUE_JUMP_TITLE_KEY, { x: row.x, y: row.y });
  go.addEventListener('click', () => host.jump(row));
  // The cell of the row the pointer or the focus is on is outlined thicker on the map.
  for (const [enter, leave] of [
    ['pointerenter', 'pointerleave'],
    ['focus', 'blur']
  ] as const) {
    go.addEventListener(enter, () => host.mark({ x: row.x, y: row.y }));
    go.addEventListener(leave, () => host.mark(null));
  }
  item.appendChild(go);
  const unlink = row.unlink;
  if (unlink) {
    const name = t(row.name.key, row.name.params);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hud-btn small';
    btn.textContent = t(CONNECTIONS_UNLINK_ACTION_KEY);
    btn.setAttribute('aria-label', t(CONNECTIONS_UNLINK_ARIA_KEY, { name, x: row.x, y: row.y }));
    btn.addEventListener('click', () => {
      // A click focuses its button in most browsers; do it where it does not, so the redraw knows where the focus was.
      btn.focus({ preventScroll: true });
      host.unlink(unlink);
    });
    item.appendChild(btn);
  }
  for (const swap of row.swaps ?? []) item.appendChild(swapPortsButton(host, swap));
  return item;
}

/** The Swap ports button of a row: turns the ports of one side of the data latch or counter the wire joins. */
function swapPortsButton(host: ConnectionsViewHost, swap: ConnectionSwap): HTMLButtonElement {
  const name = t(connectionCellName(host.doc(), swap.cell.x, swap.cell.y).key);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'hud-btn small';
  btn.dataset.action = 'swap-ports';
  btn.textContent = t(swap.side === 'input' ? SIGNAL_PORT_KEYS.swapActionInput : SIGNAL_PORT_KEYS.swapActionOutput);
  btn.setAttribute(
    'aria-label',
    t(swap.side === 'input' ? SIGNAL_PORT_KEYS.swapAriaInput : SIGNAL_PORT_KEYS.swapAriaOutput, { name, x: swap.cell.x, y: swap.cell.y })
  );
  btn.addEventListener('click', () => {
    btn.focus({ preventScroll: true });
    host.swap(swap);
  });
  return btn;
}

/** Fills the list with the issues of the shown cell, each as a glyph and its text, with no jump (it is the shown cell). */
export function fillConnectionIssues(host: ConnectionsViewHost, list: HTMLElement, issues: readonly ValidationIssue[]): void {
  for (const issue of issues) {
    const item = document.createElement('li');
    const row = document.createElement('div');
    row.className = 'editor-issue-row';
    row.dataset.severity = issue.severity;
    const glyph = document.createElement('span');
    glyph.className = 'editor-issue-glyph';
    glyph.setAttribute('aria-hidden', 'true');
    glyph.textContent = host.severityGlyph(issue.severity);
    const severity = document.createElement('span');
    severity.className = 'sr-only';
    severity.textContent = t(`editor.issues.severity.${issue.severity}.label`);
    const text = document.createElement('span');
    text.textContent = stripSeverityPrefix(host.formatIssue(issue), issue.severity);
    row.append(glyph, severity, text);
    item.appendChild(row);
    list.appendChild(item);
  }
}

/** One row of the issues list: a jump button when the issue names a cell, plain text otherwise. */
export function issueListItem(host: ConnectionsViewHost, issue: ValidationIssue, cell: { x: number; y: number } | null): HTMLLIElement {
  const item = document.createElement('li');
  const row = document.createElement(cell ? 'button' : 'div');
  row.className = 'editor-issue-row';
  row.dataset.severity = issue.severity;
  const glyph = document.createElement('span');
  glyph.className = 'editor-issue-glyph';
  glyph.setAttribute('aria-hidden', 'true');
  glyph.textContent = host.severityGlyph(issue.severity);
  const text = document.createElement('span');
  text.textContent = stripSeverityPrefix(host.formatIssue(issue), issue.severity);
  const severity = document.createElement('span');
  severity.className = 'sr-only';
  severity.textContent = t(`editor.issues.severity.${issue.severity}.label`);
  row.append(glyph, severity, text);
  if (cell && row instanceof HTMLButtonElement) {
    row.type = 'button';
    row.title = t('editor.issues.jump.title', { x: cell.x, y: cell.y });
    row.addEventListener('click', () => host.jumpToIssue(issue));
  }
  item.appendChild(row);
  return item;
}

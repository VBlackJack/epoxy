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

import { bindBackdropDismiss, closeDialog, isDialogOpen, openDialog } from './dialog';
import { byId } from './domLookup';

const MODAL_ID = 'choice-modal';
const TITLE_ID = 'choice-modal-title';
const MESSAGE_ID = 'choice-modal-message';
const NOTE_ID = 'choice-modal-note';
const ACTIONS_ID = 'choice-modal-actions';
const GRID_CLASS = 'choice-grid';
const WIDE_CLASS = 'wide-dialog';
const OPTION_CLASS = 'choice-option';
const OPTION_LABEL_CLASS = 'choice-option-label';
const OPTION_HINT_CLASS = 'choice-option-hint';
const OPTION_HINT_ID_PREFIX = 'choice-modal-option-hint-';
const CANCEL_CLASS = 'choice-cancel';

/** One answer other than "cancel". */
export interface ChoiceOption {
  id: string;
  label: string;
  /** One line under the label saying what the option does; linked to the button with aria-describedby. */
  description?: string;
  primary?: boolean;
  /** The dialog stays open after this option, e.g. an export done before a deletion. */
  keepOpen?: boolean;
  /** Runs when the option is chosen; a returned text is announced in the dialog. */
  onSelect?: () => string | void;
}

export interface ChoiceRequest {
  title: string;
  message: string;
  options: readonly ChoiceOption[];
  /** Label of the Cancel button; Cancel, Escape and the backdrop all answer null and do nothing else. */
  cancelLabel: string;
  /** 'grid' lays the options out as a wider grid of cards; the default is the compact row of buttons. */
  layout?: 'grid';
}

/** The option with this id, or null. */
export function findOption(options: readonly ChoiceOption[], id: string): ChoiceOption | null {
  return options.find((option) => option.id === id) ?? null;
}

/** True when choosing the option ends the dialog. */
export function closesDialog(option: ChoiceOption): boolean {
  return option.keepOpen !== true;
}

let pendingResolve: ((id: string | null) => void) | null = null;
let listenersBound = false;
let openedCount = 0;

function settle(id: string | null): void {
  const resolve = pendingResolve;
  pendingResolve = null;
  resolve?.(id);
}

function bindOnce(modal: HTMLElement): void {
  if (listenersBound) return;
  listenersBound = true;
  bindBackdropDismiss(modal, () => closeDialog(modal));
}

/**
 * Asks a question with several answers. Focus starts on Cancel; Cancel, Escape
 * and the backdrop resolve null and never trigger one of the options.
 */
export function choiceDialog(request: ChoiceRequest): Promise<string | null> {
  const modal = byId(MODAL_ID);
  const actions = byId(ACTIONS_ID);
  if (!modal || !actions) return Promise.resolve(null);
  bindOnce(modal);
  // A question still open is abandoned, never left hanging.
  settle(null);
  closeDialog(modal);

  const titleEl = byId(TITLE_ID);
  const messageEl = byId(MESSAGE_ID);
  const noteEl = byId(NOTE_ID);
  if (titleEl) titleEl.textContent = request.title;
  if (messageEl) messageEl.textContent = request.message;
  if (noteEl) noteEl.textContent = '';

  actions.innerHTML = '';
  const grid = request.layout === 'grid';
  actions.classList.toggle(GRID_CLASS, grid);
  actions.closest('.modal-dialog')?.classList.toggle(WIDE_CLASS, grid);
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = grid ? `action-btn ${CANCEL_CLASS}` : 'action-btn';
  cancel.textContent = request.cancelLabel;
  cancel.addEventListener('click', () => closeDialog(modal));
  actions.appendChild(cancel);
  request.options.forEach((option, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `action-btn${option.primary ? ' primary' : ''}`;
    if (option.description) {
      const hintId = `${OPTION_HINT_ID_PREFIX}${index}`;
      const label = document.createElement('span');
      label.className = OPTION_LABEL_CLASS;
      label.textContent = option.label;
      const hint = document.createElement('span');
      hint.className = OPTION_HINT_CLASS;
      hint.id = hintId;
      hint.textContent = option.description;
      button.classList.add(OPTION_CLASS);
      button.setAttribute('aria-describedby', hintId);
      button.append(label, hint);
    } else {
      button.textContent = option.label;
    }
    button.addEventListener('click', () => {
      const note = option.onSelect?.();
      if (noteEl && typeof note === 'string') noteEl.textContent = note;
      if (!closesDialog(option)) return;
      settle(option.id);
      closeDialog(modal);
    });
    actions.appendChild(button);
  });

  openedCount++;
  return new Promise<string | null>((resolve) => {
    pendingResolve = resolve;
    openDialog(modal, document.activeElement as HTMLElement | null, {
      initialFocus: cancel,
      onClose: () => settle(null)
    });
  });
}

/** Counts the questions opened so far, so a caller can tell whether the one on screen opened after a given moment. */
export function choiceDialogSerial(): number {
  return openedCount;
}

/**
 * Says a line in the question that is open, without replacing it (a second `choiceDialog` would abandon it). The line is
 * cleared and set on the next frame, so a repeated one is announced again. Only a question opened after `sinceSerial`
 * takes it. False when there is none, so the caller can use another channel.
 */
export function noteInOpenChoice(text: string, sinceSerial = 0): boolean {
  const modal = byId(MODAL_ID);
  const noteEl = byId(NOTE_ID);
  if (!modal || !noteEl || !isDialogOpen(modal) || openedCount <= sinceSerial) return false;
  noteEl.textContent = '';
  requestAnimationFrame(() => {
    noteEl.textContent = text;
  });
  return true;
}

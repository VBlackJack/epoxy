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

import { ConfigRegistry } from '../config/ConfigRegistry';
import { isForeignAuthoringEnabled } from '../config/featureFlags';
import { DEFAULT_PLAYER_CHARACTER, DEFAULT_RULESET, MELINDA_CHARACTER } from '../core/coreConstants';
import { hasEpoxyOnlyContent } from '../core/RulesetFeatures';
import type { WinRule } from '../core/types';
import { t } from '../i18n/I18nManager';
import { EDITOR_PASSWORD_LENGTH } from '../ui/uiConstants';
import { hasCellEdges } from './editorCellEdges';
import type { EditorDocument, EditorMetadata } from './editorDocument';
import { CC3D_RULESET, metadataForDocument } from './editorLevelIo';
import { hasUnderlays } from './editorUnderlays';
import { type InspectorSection, parseSectionState, type SectionState, serializeSectionState } from './inspectorSections';
import { parseCharacter, parseChipsRequired, parseRuleset, parseTimeLimit, parseWinRule, requiresEpoxyRules } from './metadataFields';
import { EPOXY_ONLY_REASON_KEY, editableRulesetOf, LYNX_RULESET, winRuleAvailability } from './paletteAvailability';
import { ANCHOR_STEPS, type ResizeAnchor, type ResizeAnchorStep, TOP_LEFT_ANCHOR } from './resizeAnchor';

/**
 * The metadata, size and inspector-section forms of the level editor: reading the fields into metadata, writing a
 * document into the fields, and the remembered open state of the inspector sections. The editor owns the document.
 */

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

const WIN_RULE_INPUT_ID = 'editor-meta-winrule';
const CHARACTER_INPUT_ID = 'editor-meta-character';
export const RULESET_INPUT_ID = 'editor-meta-ruleset';
/** Win rules offered by the select, to mark the ones the engine cannot play. */
const WIN_RULE_VALUES: readonly WinRule[] = ['exit', 'targets', 'receivers'];

/** The metadata the inputs show, over the document's own for a field that has no input. */
export function readMetadataInputs(doc: EditorDocument): EditorMetadata {
  const value = (id: string): string | null => byId<HTMLInputElement>(id)?.value ?? null;
  const title = value('editor-meta-title');
  const hint = value('editor-meta-hint');
  const author = value('editor-meta-author');
  const password = value('editor-meta-password');
  const time = value('editor-meta-time');
  const chips = value('editor-meta-chips');
  const winRule = value(WIN_RULE_INPUT_ID);
  const ruleset = value(RULESET_INPUT_ID);
  const character = value(CHARACTER_INPUT_ID);
  const next: EditorMetadata = {
    // A cleared field stays cleared: an empty title falls back to the default one when the level is stored.
    title: title === null ? doc.title : title.trim(),
    hint: hint === null ? doc.hint : hint.trim(),
    author: author === null ? doc.author : author.trim(),
    password: password === null ? doc.password : password.trim().toUpperCase().slice(0, EDITOR_PASSWORD_LENGTH),
    timeLimitSeconds: time === null ? doc.timeLimitSeconds : parseTimeLimit(time, doc.timeLimitSeconds),
    chipsRequired: chips === null ? doc.chipsRequired : parseChipsRequired(chips, doc.chipsRequired),
    winRule: winRule === null ? doc.winRule : parseWinRule(winRule, doc.winRule),
    ruleset: doc.ruleset
  };
  const chosenCharacter = character === null ? doc.character : parseCharacter(character, doc.character ?? DEFAULT_PLAYER_CHARACTER);
  // Chip is the default character and stays unset, so a level played by Chip is the same document as before.
  next.character = chosenCharacter !== undefined && chosenCharacter !== DEFAULT_PLAYER_CHARACTER ? chosenCharacter : undefined;
  if (ruleset !== null) {
    const parsed = parseRuleset(ruleset, doc.ruleset ?? DEFAULT_RULESET);
    next.ruleset = parsed === DEFAULT_RULESET ? undefined : parsed;
  }
  if (requiresEpoxyRules(next.winRule, hasEpoxyOnlyContent(doc) || hasCellEdges(doc) || hasUnderlays(doc))) next.ruleset = undefined;
  return metadataForDocument(doc, next);
}

// rulesFlavor is deliberately not compared: no metadata form field edits it, so the form's next metadata always
// carries the document's own value (see metadataForDocument).
export function sameMetadata(a: EditorMetadata, b: EditorMetadata): boolean {
  return (
    a.title === b.title &&
    a.hint === b.hint &&
    a.author === b.author &&
    a.password === b.password &&
    a.timeLimitSeconds === b.timeLimitSeconds &&
    a.chipsRequired === b.chipsRequired &&
    a.winRule === b.winRule &&
    a.ruleset === b.ruleset &&
    (a.character ?? DEFAULT_PLAYER_CHARACTER) === (b.character ?? DEFAULT_PLAYER_CHARACTER)
  );
}

/** Writes the metadata fields of the form from a document. */
export function writeMetadataFields(doc: EditorDocument): void {
  const set = (id: string, value: string): void => {
    const el = byId<HTMLInputElement | HTMLSelectElement>(id);
    if (el) el.value = value;
  };
  set('editor-meta-title', doc.title);
  set('editor-meta-hint', doc.hint);
  set('editor-meta-author', doc.author);
  set('editor-meta-password', doc.password);
  set('editor-meta-time', String(doc.timeLimitSeconds));
  set('editor-meta-chips', String(doc.chipsRequired));
  set(WIN_RULE_INPUT_ID, doc.winRule);
  set(CHARACTER_INPUT_ID, doc.character ?? DEFAULT_PLAYER_CHARACTER);
}

/**
 * Paints the ruleset, character and win rule controls for a document: the options each engine can take and why the
 * others cannot. `lynxLocked` is true when the level needs Epoxy rules, which locks the Lynx option.
 */
export function paintRulesetControls(rulesetEl: HTMLSelectElement, doc: EditorDocument, cc3d: boolean, lynxLocked: boolean): void {
  rulesetEl.value = doc.ruleset ?? DEFAULT_RULESET;
  // The engine of a level never changes into another one here: a CC3D level shows its own engine
  // read-only, and the other levels cannot take the CC3D option.
  rulesetEl.disabled = cc3d;
  const foreign = isForeignAuthoringEnabled();
  for (const option of Array.from(rulesetEl.options)) {
    // Without foreign authoring only the engine the level already has is listed besides Epoxy.
    // `hidden` alone leaves the option pickable in native pickers and by typing, so it is disabled too.
    const withheld = !foreign && option.value !== DEFAULT_RULESET && option.value !== (doc.ruleset ?? DEFAULT_RULESET);
    option.hidden = withheld;
    if (option.value === CC3D_RULESET) {
      option.disabled = !cc3d || withheld;
      option.title = cc3d ? '' : t('editor.metadata.ruleset_cc3d_unavailable.label');
      continue;
    }
    option.disabled = cc3d || (option.value === LYNX_RULESET && lynxLocked) || withheld;
    option.title = cc3d
      ? t('editor.metadata.ruleset_cc3d_locked.label')
      : option.value === LYNX_RULESET && lynxLocked
        ? t('editor.metadata.ruleset_lynx_unavailable.label')
        : '';
  }
  if (cc3d) rulesetEl.setAttribute('aria-description', t('editor.metadata.ruleset_cc3d_locked.label'));
  else rulesetEl.removeAttribute('aria-description');
  const description = byId('editor-ruleset-description');
  if (description) {
    description.textContent = t(
      cc3d
        ? 'editor.layout.rules.description.cc3d'
        : editableRulesetOf(doc.ruleset) === LYNX_RULESET
          ? 'editor.layout.rules.description.lynx'
          : 'editor.layout.rules.description.epoxy'
    );
  }
  const characterEl = byId<HTMLSelectElement>(CHARACTER_INPUT_ID);
  if (characterEl) {
    // Only the Epoxy rules play Melinda: the Lynx and CC3D engines have one player.
    const epoxy = !cc3d && editableRulesetOf(doc.ruleset) !== LYNX_RULESET;
    characterEl.disabled = cc3d;
    for (const option of Array.from(characterEl.options)) {
      const unavailable = option.value === MELINDA_CHARACTER && !epoxy && doc.character !== MELINDA_CHARACTER;
      option.disabled = unavailable;
      option.title = unavailable ? t(EPOXY_ONLY_REASON_KEY) : '';
    }
  }
  const winRuleEl = byId<HTMLSelectElement>(WIN_RULE_INPUT_ID);
  if (winRuleEl) {
    const ruleset = editableRulesetOf(doc.ruleset);
    for (const option of Array.from(winRuleEl.options)) {
      const rule = WIN_RULE_VALUES.find((value) => value === option.value);
      const availability = rule ? winRuleAvailability(ruleset, rule) : { available: true as const };
      option.disabled = !availability.available;
      option.title = availability.available ? '' : t(availability.reasonKey);
    }
  }
}

/** Writes the size fields of the form: their bounds, the current size and the allowed range. */
export function paintSizeInputs(mapWidth: number, mapHeight: number): void {
  const bounds = ConfigRegistry.getLevelSizeBounds();
  const width = byId<HTMLInputElement>('editor-size-width');
  const height = byId<HTMLInputElement>('editor-size-height');
  for (const input of [width, height]) {
    if (!input) continue;
    input.min = String(bounds.minSize);
    input.max = String(bounds.maxSize);
  }
  if (width) width.value = String(mapWidth);
  if (height) height.value = String(mapHeight);
  const range = byId('editor-size-range');
  if (range) range.textContent = t('editor.layout.size.range', { min: bounds.minSize, max: bounds.maxSize });
}

/** The anchor picked in the size section (session only); the top-left cell when none is checked. */
export function readSizeAnchor(): ResizeAnchor {
  const checked = document.querySelector<HTMLInputElement>('input[name="editor-size-anchor"]:checked');
  const [col, row] = (checked?.value ?? '').split(',').map((part) => Number.parseInt(part, 10));
  const valid = (step: number): step is ResizeAnchorStep => Number.isInteger(step) && step >= 0 && step < ANCHOR_STEPS;
  return valid(col) && valid(row) ? { col, row } : TOP_LEFT_ANCHOR;
}

function sectionsStorageKey(): string {
  return ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.editorSectionsKey);
}

export function readSectionState(): SectionState {
  try {
    return parseSectionState(localStorage.getItem(sectionsStorageKey()));
  } catch {
    // Storage blocked: the sections start in their default state.
    return parseSectionState(null);
  }
}

export function rememberSection(section: InspectorSection, open: boolean): void {
  const state = readSectionState();
  state[section] = open;
  try {
    localStorage.setItem(sectionsStorageKey(), serializeSectionState(state));
  } catch {
    // Storage blocked: the choice is not remembered.
  }
}

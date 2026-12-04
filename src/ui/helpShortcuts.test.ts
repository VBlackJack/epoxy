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

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../locales/en.json';
import fr from '../locales/fr.json';

const ROOT = resolve(__dirname, '..', '..');
const keybindings = (
  JSON.parse(readFileSync(resolve(ROOT, 'public/configs/game.json'), 'utf8')) as {
    keybindings: Record<string, string[]>;
  }
).keybindings;
const indexHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');

/** Help line (a key under hud.help_modal) that documents each keybinding action. */
const HELP_KEY_BY_ACTION: Record<string, string> = {
  moveUp: 'kb_move',
  moveDown: 'kb_move',
  moveLeft: 'kb_move',
  moveRight: 'kb_move',
  undo: 'kb_undo',
  restart: 'kb_restart',
  pause: 'kb_pause',
  toggleMute: 'kb_sound',
  toggleFullscreen: 'kb_fullscreen',
  toggleHelp: 'kb_help',
  nextLevel: 'kb_levels',
  prevLevel: 'kb_levels',
  toggleGraphics: 'kb_graphics',
  cycleTheme: 'kb_theme',
  generateProcedural: 'kb_procedural',
  showObjective: 'kb_objective',
  showSolution: 'kb_solution',
  dropItem: 'kb_items',
  cycleItem: 'kb_items',
  swapPlayer: 'kb_swap'
};

/** Actions deliberately absent from the help list; add one here with the reason it is left out. */
const NOT_LISTED: Record<string, string> = {};

function lookup(tree: unknown, path: string[]): unknown {
  return path.reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], tree);
}

describe('help shortcuts', () => {
  it('maps or explicitly excludes every keybinding action', () => {
    for (const action of Object.keys(keybindings)) {
      expect(action in HELP_KEY_BY_ACTION || action in NOT_LISTED, action).toBe(true);
    }
  });

  it('has no stale mapping for an action that no longer exists', () => {
    for (const action of [...Object.keys(HELP_KEY_BY_ACTION), ...Object.keys(NOT_LISTED)]) {
      expect(action in keybindings, action).toBe(true);
    }
  });

  it.each([...new Set(Object.values(HELP_KEY_BY_ACTION)), 'kb_next_after_win'])(
    '%s exists in both locales and in index.html',
    (key) => {
      for (const locale of [en, fr]) {
        expect(typeof lookup(locale, ['hud', 'help_modal', key, 'label']), key).toBe('string');
      }
      expect(indexHtml).toContain(`data-i18n="hud.help_modal.${key}.label"`);
    }
  );
});

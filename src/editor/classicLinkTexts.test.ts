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

import { beforeEach, describe, expect, it } from 'vitest';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { describeEditorCell } from './cellDescription';
import { CONNECTIONS_KEYS, connectionRows } from './connectionRows';
import type { EditorMap } from './editorDocument';
import { nudgeMessages, startLinkSession } from './linkSession';
import { MECHANISM_HELP_ROWS } from './mechanismsHelp';
import enLocale from '../locales/en.json';
import frLocale from '../locales/fr.json';
import type { CompiledLevel } from '../core/types';
import { CC2_TEST_RECORD } from '../test/cc2Room';

const WIDTH = 8;
const HEIGHT = 5;

function makeMap(): EditorMap {
  const terrain = Array.from({ length: HEIGHT }, () => Array<string>(WIDTH).fill('floor'));
  terrain[1][1] = 'button_brown';
  terrain[1][5] = 'trap';
  terrain[3][1] = 'button_red';
  terrain[3][5] = 'clone_machine';
  return {
    terrain,
    items: terrain.map((row) => row.map(() => null)),
    entities: [{ x: 5, y: 3, type: 'tank', dir: 'S' }],
    trapLinks: [],
    cloneLinks: [],
    playerStart: { x: 0, y: 0, dir: 'N' }
  };
}

const keysOf = (map: EditorMap & { rulesFlavor?: 'cc' }, x: number, y: number): string[] => describeEditorCell({ map, x, y }).map((p) => p.key);

const lookup = (locale: unknown, dotted: string): unknown => dotted.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], locale);

beforeEach(() => {
  loadTestConfigs();
});

describe('cell description of unlinked devices', () => {
  it('keeps the native wording on an Epoxy document', () => {
    const map = makeMap();
    expect(keysOf(map, 5, 1)).toContain('editor.cell_speech.opens_with_any.label');
    expect(keysOf(map, 1, 3)).toContain('editor.cell_speech.fires_any_cloner.label');
  });

  it('uses the classic wording on a CC document', () => {
    const map = { ...makeMap(), rulesFlavor: 'cc' as const };
    expect(keysOf(map, 5, 1)).toContain('editor.cell_speech.opens_with_none_classic.label');
    expect(keysOf(map, 1, 3)).toContain('editor.cell_speech.fires_nothing_classic.label');
  });
});

describe('cell description of unlinked devices on a CC2 level', () => {
  const cc2Map = { ...makeMap(), rulesFlavor: 'cc' as const, cc2: CC2_TEST_RECORD };

  it('keeps the classic wording for the trap: an unlinked trap stays shut', () => {
    expect(keysOf(cc2Map, 5, 1)).toContain('editor.cell_speech.opens_with_none_classic.label');
  });

  it('says an unlinked red button fires every clone machine with a creature', () => {
    expect(keysOf(cc2Map, 1, 3)).toContain('editor.cell_speech.fires_any_cloner.label');
    expect(keysOf(cc2Map, 1, 3)).not.toContain('editor.cell_speech.fires_nothing_classic.label');
  });

  it('falls back to the classic CC1 wording once the CC2 record is gone', () => {
    const dropped = { ...cc2Map, cc2: undefined };
    expect(keysOf(dropped, 1, 3)).toContain('editor.cell_speech.fires_nothing_classic.label');
  });
});

describe('connection notes of unlinked devices', () => {
  const levelOf = (flavor: boolean): CompiledLevel => ({
    id: 'classic_notes',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    ...makeMap(),
    ...(flavor ? { rulesFlavor: 'cc' as const } : {})
  });

  it('keeps the native notes on an Epoxy level', () => {
    expect(connectionRows(levelOf(false), 5, 1).note?.key).toBe(CONNECTIONS_KEYS.fallbackTrapUnlinked);
    expect(connectionRows(levelOf(false), 1, 3).note?.key).toBe(CONNECTIONS_KEYS.fallbackCloneAny);
    expect(connectionRows(levelOf(false), 1, 1).note?.key).toBe(CONNECTIONS_KEYS.fallbackTrapButton);
  });

  it('says an unlinked trap stays shut and an unlinked red button fires every clone machine on a CC2 level', () => {
    const level: CompiledLevel = { ...levelOf(true), cc2: CC2_TEST_RECORD };
    expect(connectionRows(level, 5, 1).note?.key).toBe(CONNECTIONS_KEYS.fallbackTrapUnlinkedClassic);
    expect(connectionRows(level, 1, 3).note?.key).toBe(CONNECTIONS_KEYS.fallbackCloneAny);
  });

  it('says an unlinked trap stays shut and an unlinked red button fires nothing on a classic level', () => {
    expect(connectionRows(levelOf(true), 5, 1).note?.key).toBe(CONNECTIONS_KEYS.fallbackTrapUnlinkedClassic);
    expect(connectionRows(levelOf(true), 1, 3).note?.key).toBe(CONNECTIONS_KEYS.fallbackCloneNoneClassic);
    expect(connectionRows(levelOf(true), 1, 1).note).toBeNull();
  });
});

describe('link session fallback wording', () => {
  it('uses the Lynx-style unlinked text for traps and red buttons on a classic document', () => {
    const classic = { ...makeMap(), rulesFlavor: 'cc' as const };
    expect(nudgeMessages(classic, 5, 1, 'epoxy').map((m) => m.key)).toContain('editor.link.fallback_lynx.trap.label');
    expect(startLinkSession(classic, 1, 3, 'epoxy').messages.map((m) => m.key)).toContain('editor.link.fallback_lynx.clone_button.label');
  });

  it('keeps the native red button and clone machine text on a CC2 document, and the classic one for the trap', () => {
    const cc2 = { ...makeMap(), rulesFlavor: 'cc' as const, cc2: CC2_TEST_RECORD };
    expect(nudgeMessages(cc2, 5, 1, 'epoxy').map((m) => m.key)).toContain('editor.link.fallback_lynx.trap.label');
    const buttonKeys = startLinkSession(cc2, 1, 3, 'epoxy').messages.map((m) => m.key);
    expect(buttonKeys).toContain('editor.link.fallback.clone_button.label');
    expect(buttonKeys).not.toContain('editor.link.fallback_lynx.clone_button.label');
    expect(nudgeMessages(cc2, 1, 3, 'epoxy').map((m) => m.key)).toContain('editor.link.fallback.clone_button.label');
    expect(nudgeMessages(cc2, 5, 3, 'epoxy').map((m) => m.key)).toContain('editor.link.fallback.clone_machine.label');
  });

  it('keeps the native text on an Epoxy document', () => {
    expect(nudgeMessages(makeMap(), 5, 1, 'epoxy').map((m) => m.key)).toContain('editor.link.fallback.trap.label');
  });
});

describe('classic locale keys', () => {
  const keys = [
    'editor.cell_speech.opens_with_none_classic.label',
    'editor.cell_speech.fires_nothing_classic.label',
    CONNECTIONS_KEYS.fallbackTrapUnlinkedClassic,
    CONNECTIONS_KEYS.fallbackCloneNoneClassic,
    'editor.connections.unlink.suffix_trap_classic',
    'editor.connections.unlink.suffix_clone_classic',
    ...MECHANISM_HELP_ROWS.flatMap((row) => (row.classicUnlinkedKey ? [row.classicUnlinkedKey] : []))
  ];

  it('are written in English and French', () => {
    expect(keys.length).toBe(8);
    for (const key of keys) {
      expect(typeof lookup(enLocale, key), `en ${key}`).toBe('string');
      expect(typeof lookup(frLocale, key), `fr ${key}`).toBe('string');
    }
  });
});

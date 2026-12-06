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
import { nudgeMessages, sessionClick, startLinkSession } from './linkSession';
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
    'editor.connections.unlink.suffix_takeover',
    CONNECTIONS_KEYS.ignored,
    'editor.cell_speech.ignored_links.label',
    'editor.link.ignored_classic.label',
    'validator.issues.link_ignored_classic.label',
    ...MECHANISM_HELP_ROWS.flatMap((row) => (row.classicUnlinkedKey ? [row.classicUnlinkedKey] : []))
  ];

  it('are written in English and French', () => {
    expect(keys.length).toBe(13);
    for (const key of keys) {
      expect(typeof lookup(enLocale, key), `en ${key}`).toBe('string');
      expect(typeof lookup(frLocale, key), `fr ${key}`).toBe('string');
    }
  });
});

describe('links the game ignores on a classic CC1 document', () => {
  const IGNORED_LINKS_KEY = 'editor.cell_speech.ignored_links.label';
  const IGNORED_SESSION_KEY = 'editor.link.ignored_classic.label';
  const SECOND_TRAP = { x: 6, y: 2 };
  const SECOND_MACHINE = { x: 6, y: 4 };

  /** Both buttons linked to two targets each: the second link of each button is ignored on a classic CC1 level. */
  function doubleLinkedMap(): EditorMap {
    const map = makeMap();
    map.terrain[SECOND_TRAP.y][SECOND_TRAP.x] = 'trap';
    map.terrain[SECOND_MACHINE.y][SECOND_MACHINE.x] = 'clone_machine';
    map.trapLinks = [
      { buttonX: 1, buttonY: 1, trapX: 5, trapY: 1 },
      { buttonX: 1, buttonY: 1, trapX: SECOND_TRAP.x, trapY: SECOND_TRAP.y }
    ];
    map.cloneLinks = [
      { buttonX: 1, buttonY: 3, clonerX: 5, clonerY: 3, templateType: 'tank', templateDir: 'E' },
      { buttonX: 1, buttonY: 3, clonerX: SECOND_MACHINE.x, clonerY: SECOND_MACHINE.y, templateType: 'tank', templateDir: 'E' }
    ];
    return map;
  }
  const classicLevel = (): CompiledLevel => ({
    id: 'classic_ignored',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    ...doubleLinkedMap(),
    rulesFlavor: 'cc' as const
  });
  const partOf = (map: EditorMap & { rulesFlavor?: 'cc' }, x: number, y: number, key: string) =>
    describeEditorCell({ map, x, y }).find((p) => p.key === key);

  it('leaves the ignored links out of the counts and speaks them apart', () => {
    const map = { ...doubleLinkedMap(), rulesFlavor: 'cc' as const };
    expect(partOf(map, 1, 1, 'editor.cell_speech.opens_traps.label')?.params).toEqual({ count: 1 });
    expect(partOf(map, 1, 1, IGNORED_LINKS_KEY)?.params).toEqual({ count: 1 });
    expect(partOf(map, 1, 3, 'editor.cell_speech.fires_cloners.label')?.params).toEqual({ count: 1 });
    expect(partOf(map, 1, 3, IGNORED_LINKS_KEY)?.params).toEqual({ count: 1 });
    expect(partOf(map, SECOND_TRAP.x, SECOND_TRAP.y, IGNORED_LINKS_KEY)?.params).toEqual({ count: 1 });
    expect(keysOf(map, SECOND_TRAP.x, SECOND_TRAP.y)).toContain('editor.cell_speech.opens_with_none_classic.label');
    expect(partOf(map, SECOND_MACHINE.x, SECOND_MACHINE.y, 'editor.cell_speech.cloner_fired_by.label')?.params).toEqual({ count: 0 });
  });

  it('counts every link and says nothing about ignored ones on a native document', () => {
    const map = doubleLinkedMap();
    expect(partOf(map, 1, 1, 'editor.cell_speech.opens_traps.label')?.params).toEqual({ count: 2 });
    expect(partOf(map, 1, 1, IGNORED_LINKS_KEY)).toBeUndefined();
  });

  it('flags the ignored row, keeps its Unlink, and falls back to the no-link note when every link is ignored', () => {
    const level = classicLevel();
    const rows = connectionRows(level, 1, 1).controls?.rows ?? [];
    expect(rows.map((r) => r.ignored === true)).toEqual([false, true]);
    expect(rows[1].unlink).toEqual({ system: 'trap', button: { x: 1, y: 1 }, target: SECOND_TRAP });
    expect(connectionRows(level, 5, 1).note?.key).toBe(CONNECTIONS_KEYS.fallbackTrapLinked);
    const trapView = connectionRows(level, SECOND_TRAP.x, SECOND_TRAP.y);
    expect(trapView.controlledBy?.rows.map((r) => r.ignored === true)).toEqual([true]);
    expect(trapView.controlledBy?.rows[0].unlink).not.toBeNull();
    expect(trapView.note?.key).toBe(CONNECTIONS_KEYS.fallbackTrapUnlinkedClassic);
  });

  it('says nothing on a CC2 level or under the Lynx ruleset when a session adds a second link', () => {
    const base = { ...doubleLinkedMap(), rulesFlavor: 'cc' as const };
    base.trapLinks = [{ buttonX: 1, buttonY: 1, trapX: 5, trapY: 1 }];
    base.cloneLinks = [base.cloneLinks[0]];
    const trapSession = { system: 'trap' as const, end: 'button' as const, x: 1, y: 1 };
    const cloneSession = { system: 'clone' as const, end: 'button' as const, x: 1, y: 3 };
    const cc2 = { ...base, cc2: CC2_TEST_RECORD };
    for (const [session, cell] of [[trapSession, SECOND_TRAP], [cloneSession, SECOND_MACHINE]] as const) {
      expect(sessionClick(cc2, session, cell, 'E', 'epoxy').messages.map((m) => m.key)).not.toContain(IGNORED_SESSION_KEY);
      expect(sessionClick(base, session, cell, 'E', 'epoxy').messages.map((m) => m.key)).toContain(IGNORED_SESSION_KEY);
      expect(sessionClick(base, session, cell, 'E', 'lynx').messages.map((m) => m.key)).not.toContain(IGNORED_SESSION_KEY);
    }
  });

  it('says so when a link session adds a link the game ignores, and only then', () => {
    const base = { ...makeMap(), rulesFlavor: 'cc' as const };
    base.terrain[SECOND_TRAP.y][SECOND_TRAP.x] = 'trap';
    base.trapLinks = [{ buttonX: 1, buttonY: 1, trapX: 5, trapY: 1 }];
    const session = { system: 'trap' as const, end: 'button' as const, x: 1, y: 1 };
    const second = sessionClick(base, session, SECOND_TRAP, 'E', 'epoxy');
    expect(second.messages.map((m) => m.key)).toContain(IGNORED_SESSION_KEY);
    const first = sessionClick({ ...base, trapLinks: [] }, session, { x: 5, y: 1 }, 'E', 'epoxy');
    expect(first.messages.map((m) => m.key)).not.toContain(IGNORED_SESSION_KEY);
    const native = sessionClick({ ...base, rulesFlavor: undefined }, session, SECOND_TRAP, 'E', 'epoxy');
    expect(native.messages.map((m) => m.key)).not.toContain(IGNORED_SESSION_KEY);
  });
});

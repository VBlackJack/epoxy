// @vitest-environment happy-dom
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

/**
 * A CC2 level opened in the editor: the rules notice says whether its CC2 rules still apply, and what an unlinked
 * red button does (hover, Connections, link session) follows the rules the level plays with: every clone machine
 * with a creature on CC2, nothing once a map edit turned it into a CC1 level.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../ui/confirmDialog', () => ({ confirmDialog: vi.fn() }));
vi.mock('../ui/saveIntoDialog', () => ({ askSaveInto: vi.fn() }));

import { ConfigRegistry } from '../config/ConfigRegistry';
import type { CompiledLevel } from '../core/types';
import { i18n, t } from '../i18n/I18nManager';
import { LevelPackStorage } from '../storage/LevelPackStorage';
import { CC2_TEST_RECORD } from '../test/cc2Room';
import { FakeIndexedDb } from '../test/FakeIndexedDb';
import { mountModals } from '../test/domFixture';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { CONNECTIONS_KEYS, connectionCellName } from './connectionRows';
import { LevelEditor } from './LevelEditor';
import { EDITOR_CHECK_DEBOUNCE_MS } from '../ui/uiConstants';

const WIDTH = 10;
const HEIGHT = 7;
const CELL_PX = 10;
const MECHANISMS_CATEGORY = 'mechanisms';
const NOTICE_ID = 'editor-ruleset-cc2-notice';
const NOTICE_KEPT_KEY = 'editor.layout.rules.cc2_notice';
const NOTICE_DROPPED_KEY = 'editor.layout.rules.cc2_notice_dropped';
const STATUS_DROPPED_KEY = 'editor.toolbar.cc2_rules_dropped.label';
const STATUS_RESTORED_KEY = 'editor.toolbar.cc2_rules_restored.label';
const UNLINK_TAKEOVER_KEY = 'editor.connections.unlink.suffix_takeover';
const RED_BUTTON = { x: 2, y: 2 };
const MACHINE = { x: 6, y: 2 };
const TRAP = { x: 4, y: 2 };
const SECOND_RED_BUTTON = { x: 2, y: 4 };
const FREE = { x: 4, y: 4 };

const fake = new FakeIndexedDb();
let editor: LevelEditor;
let canvas: HTMLCanvasElement;

const noopContext = (): CanvasRenderingContext2D =>
  new Proxy(() => undefined, { get: () => noopContext(), set: () => true, apply: () => undefined }) as unknown as CanvasRenderingContext2D;

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element ${id}`);
  return el as T;
}

const notice = (): HTMLElement => byId(NOTICE_ID);
const badge = (): string => byId('editor-coords-badge').textContent ?? '';
const connectionsNote = (): string => byId('editor-connections-note').textContent ?? '';
const status = (): string => byId('editor-status-bar').textContent ?? '';

/** A CC2 import: the CC flavour with its CC2 record, an unlinked red button, a clone machine holding a creature, a trap. */
function cc2Room(withRecord = true): CompiledLevel {
  const terrain: string[][] = Array.from({ length: HEIGHT }, (_, y) =>
    Array.from({ length: WIDTH }, (_, x) => (x === 0 || y === 0 || x === WIDTH - 1 || y === HEIGHT - 1 ? 'wall' : 'floor'))
  );
  terrain[RED_BUTTON.y][RED_BUTTON.x] = 'button_red';
  terrain[MACHINE.y][MACHINE.x] = 'clone_machine';
  terrain[TRAP.y][TRAP.x] = 'trap';
  terrain[SECOND_RED_BUTTON.y][SECOND_RED_BUTTON.x] = 'button_red';
  return {
    id: 'lvl_cc2_rules_dom',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    customTitle: 'CC2 rules room',
    rulesFlavor: 'cc',
    ...(withRecord ? { cc2: CC2_TEST_RECORD } : {}),
    playerStart: { x: 1, y: 1, dir: 'S' },
    terrain,
    items: terrain.map((row) => row.map(() => null as string | null)),
    entities: [{ x: MACHINE.x, y: MACHINE.y, type: 'tank', dir: 'S' }],
    trapLinks: [],
    cloneLinks: []
  };
}

function pointer(type: string, cell: { x: number; y: number }, buttons = 0): void {
  canvas.dispatchEvent(
    new MouseEvent(type, { bubbles: true, cancelable: true, clientX: (cell.x + 0.5) * CELL_PX, clientY: (cell.y + 0.5) * CELL_PX, buttons })
  );
}

function release(): void {
  window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
}

function click(cell: { x: number; y: number }): void {
  pointer('pointerdown', cell);
  release();
}

function hover(cell: { x: number; y: number }): void {
  pointer('pointermove', cell);
}

function pick(tileId: string): void {
  const index = ConfigRegistry.getTiles().categories.findIndex((cat) => cat.id === MECHANISMS_CATEGORY);
  document.querySelectorAll<HTMLButtonElement>('#editor-category-tabs button')[index].click();
  const label = t(`tiles.${tileId}.name`);
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>('#editor-palette-grid button')).find(
    (btn) => btn.querySelector('.palette-item-label')?.textContent === label
  );
  if (!found) throw new Error(`Missing palette entry ${label}`);
  found.click();
}

/** A map edit on a free cell, as one history step. */
function editMap(): void {
  pick('trap');
  click(FREE);
}

function cursorTo(cell: { x: number; y: number }): void {
  editor['moveCursorTo'](cell, false);
}

const rulesLevel = (): ReturnType<LevelEditor['exportCompiledLevel']> & { cc2?: unknown } => editor['rulesLevel']() as never;

beforeEach(() => {
  loadTestConfigs();
  i18n.setLocale('en');
  fake.records.clear();
  const store = new Map<string, string>();
  vi.stubGlobal('indexedDB', fake);
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => store.get(name) ?? null,
    setItem: (name: string, value: string) => void store.set(name, value),
    removeItem: (name: string) => void store.delete(name)
  });
  mountModals('editor-view');
  canvas = byId<HTMLCanvasElement>('editor-canvas');
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => noopContext()) as unknown as HTMLCanvasElement['getContext']);
  canvas.setPointerCapture = () => undefined;
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: WIDTH * CELL_PX, bottom: HEIGHT * CELL_PX, width: WIDTH * CELL_PX, height: HEIGHT * CELL_PX, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  const renderer = {
    getAppearanceKey: vi.fn(() => 'look'),
    renderIconToDataUrl: vi.fn(() => 'data:,'),
    drawTile: vi.fn(),
    drawItem: vi.fn(),
    drawEntity: vi.fn(),
    drawPlayer: vi.fn(),
    drawCellOverlay: vi.fn(),
    setHiddenLayerMarkers: vi.fn()
  };
  const hooks = { onTestPlay: vi.fn(), onLevelSaved: vi.fn(), onNotify: vi.fn(), openManager: vi.fn(), importAsPack: vi.fn(), getConfigBundle: vi.fn() };
  editor = new LevelEditor(canvas, renderer as never, hooks as never);
  editor.buildUI();
  editor.loadCompiledLevel(cc2Room());
});

afterEach(async () => {
  editor.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  i18n.setLocale('en');
  await LevelPackStorage.closeConnection();
});

describe('the CC2 rules notice', () => {
  it('shows the kept text on a freshly opened CC2 level, then the dropped text after a map edit, then the kept text after an undo', () => {
    expect(notice().classList.contains('hidden')).toBe(false);
    expect(notice().textContent).toBe(t(NOTICE_KEPT_KEY));
    editMap();
    expect(notice().classList.contains('hidden')).toBe(false);
    expect(notice().textContent).toBe(t(NOTICE_DROPPED_KEY));
    editor.undo();
    expect(notice().textContent).toBe(t(NOTICE_KEPT_KEY));
    editor.redo();
    expect(notice().textContent).toBe(t(NOTICE_DROPPED_KEY));
  });

  it('keeps the right text through a language switch', () => {
    editMap();
    i18n.setLocale('fr');
    expect(notice().textContent).toBe(t(NOTICE_DROPPED_KEY));
    expect(notice().textContent).toContain('plus ses règles CC2');
    editor.undo();
    expect(notice().textContent).toBe(t(NOTICE_KEPT_KEY));
    i18n.setLocale('en');
    expect(notice().textContent).toBe(t(NOTICE_KEPT_KEY));
  });

  it('stays hidden for a level with no CC2 record', () => {
    editor.loadCompiledLevel(cc2Room(false));
    expect(notice().classList.contains('hidden')).toBe(true);
    editMap();
    expect(notice().classList.contains('hidden')).toBe(true);
  });
});

describe('the status line when the CC2 rules drop and come back', () => {
  /** Lets the debounced check run, as it does a moment after an edit. */
  const runCheck = (): void => void vi.advanceTimersByTime(EDITOR_CHECK_DEBOUNCE_MS + 1);
  const statusCalls = (key: string): number => statusSpy.mock.calls.filter((call: unknown[]) => call[0] === t(key)).length;
  let statusSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers();
    statusSpy = vi.spyOn(editor as never, 'setStatusText' as never);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('says the rules are dropped after an edit and back after the undo', () => {
    editor.loadCompiledLevel(cc2Room());
    runCheck();
    editMap();
    runCheck();
    expect(status()).toBe(t(STATUS_DROPPED_KEY));
    editor.undo();
    runCheck();
    expect(status()).toBe(t(STATUS_RESTORED_KEY));
  });

  it('says nothing more when the undo and the redo both land inside the debounce window', () => {
    editor.loadCompiledLevel(cc2Room());
    runCheck();
    editMap();
    runCheck();
    expect(statusCalls(STATUS_DROPPED_KEY)).toBe(1);
    editor.undo();
    editor.redo();
    runCheck();
    expect(statusCalls(STATUS_RESTORED_KEY)).toBe(0);
    expect(statusCalls(STATUS_DROPPED_KEY)).toBe(1);
  });

  it('never says the rules are back on a level with no CC2 record', () => {
    editor.loadCompiledLevel(cc2Room(false));
    runCheck();
    editMap();
    runCheck();
    editor.undo();
    runCheck();
    expect(statusCalls(STATUS_RESTORED_KEY)).toBe(0);
    expect(status()).not.toContain(t(STATUS_RESTORED_KEY));
  });

  it('shows no restored text on a fresh load', () => {
    editor.loadCompiledLevel(cc2Room());
    runCheck();
    expect(statusCalls(STATUS_RESTORED_KEY)).toBe(0);
    expect(status()).not.toContain(t(STATUS_RESTORED_KEY));
  });
});

describe('what an unlinked red button does on a CC2 level', () => {
  const firesAny = (): string => t('editor.cell_speech.fires_any_cloner.label');
  const firesNothing = (): string => t('editor.cell_speech.fires_nothing_classic.label');

  it('is described with the CC2 wording before a map edit and the CC1 wording after, and again CC2 after the undo', () => {
    hover(RED_BUTTON);
    expect(badge()).toContain(firesAny());
    editMap();
    hover(RED_BUTTON);
    expect(badge()).toContain(firesNothing());
    editor.undo();
    hover(RED_BUTTON);
    expect(badge()).toContain(firesAny());
  });

  it('is noted by the Connections section the same way', () => {
    cursorTo(RED_BUTTON);
    expect(connectionsNote()).toBe(t(CONNECTIONS_KEYS.fallbackCloneAny));
    editMap();
    cursorTo(RED_BUTTON);
    expect(connectionsNote()).toBe(t(CONNECTIONS_KEYS.fallbackCloneNoneClassic));
    editor.undo();
    cursorTo(RED_BUTTON);
    expect(connectionsNote()).toBe(t(CONNECTIONS_KEYS.fallbackCloneAny));
  });

  it('starts a link session with the unlinked text of the CC2 rules', () => {
    editor['startLinkAt'](RED_BUTTON);
    expect(status()).toContain(t('editor.link.fallback.clone_button.label'));
  });
});

describe('a link session that moves to another unlinked red button', () => {
  it('says what it does under the CC2 rules before a map edit, and under the CC1 rules after', () => {
    editor['startLinkAt'](RED_BUTTON);
    editor['sessionAct'](SECOND_RED_BUTTON);
    expect(editor['linkSession']).toMatchObject(SECOND_RED_BUTTON);
    expect(status()).toContain(t('editor.link.fallback.clone_button.label'));
    editor['endLinkSession'](false);
    editMap();
    editor['startLinkAt'](RED_BUTTON);
    editor['sessionAct'](SECOND_RED_BUTTON);
    expect(status()).toContain(t('editor.link.fallback_lynx.clone_button.label'));
  });
});

describe('rulesLevel', () => {
  it('answers the same object for the same document, across an undo and a redo', () => {
    const loaded = rulesLevel();
    expect(loaded.cc2).toBeDefined();
    expect(rulesLevel()).toBe(loaded);
    editMap();
    const edited = rulesLevel();
    expect(edited.cc2).toBeUndefined();
    expect(rulesLevel()).toBe(edited);
    // The history hands back snapshots, so a restored document is a new object: answered once, then the same again.
    editor.undo();
    const undone = rulesLevel();
    expect(undone.cc2).toBe(loaded.cc2);
    expect(rulesLevel()).toBe(undone);
    editor.redo();
    const redone = rulesLevel();
    expect(redone.cc2).toBeUndefined();
    expect(rulesLevel()).toBe(redone);
  });

  it('is not recomputed for a document it has already answered', () => {
    const compile = vi.spyOn(editor as never as { compileDocument: () => unknown }, 'compileDocument');
    rulesLevel();
    expect(compile).not.toHaveBeenCalled();
    editMap();
    const calls = compile.mock.calls.length;
    for (let i = 0; i < 5; i++) rulesLevel();
    hover(RED_BUTTON);
    expect(compile.mock.calls.length).toBe(calls);
  });

  it('is not computed while a stroke is in progress', () => {
    const compile = vi.spyOn(editor as never as { compileDocument: () => unknown }, 'compileDocument');
    pick('trap');
    pointer('pointerdown', FREE);
    const calls = compile.mock.calls.length;
    expect(editor['stroke']).not.toBeNull();
    expect(rulesLevel().cc2).toBeUndefined();
    pointer('pointermove', FREE, 1);
    expect(editor['rulesLevel']()).toBe(editor['doc']);
    expect(compile.mock.calls.length).toBe(calls);
    release();
    expect(editor['stroke']).toBeNull();
    expect(rulesLevel().cc2).toBeUndefined();
  });
});

describe('links the game ignores on a classic CC1 level', () => {
  const BROWN_BUTTON = { x: 2, y: 5 };
  const SECOND_TRAP = { x: 6, y: 4 };

  /** A classic CC1 level (CC flavour, no CC2 record): one brown button linked to two traps, the second link is ignored. */
  function twoTrapLinks(): CompiledLevel {
    const level = cc2Room(false);
    level.terrain[BROWN_BUTTON.y][BROWN_BUTTON.x] = 'button_brown';
    level.terrain[SECOND_TRAP.y][SECOND_TRAP.x] = 'trap';
    level.trapLinks = [
      { buttonX: BROWN_BUTTON.x, buttonY: BROWN_BUTTON.y, trapX: TRAP.x, trapY: TRAP.y },
      { buttonX: BROWN_BUTTON.x, buttonY: BROWN_BUTTON.y, trapX: SECOND_TRAP.x, trapY: SECOND_TRAP.y }
    ];
    return level;
  }

  const cellName = (cell: { x: number; y: number }): string => {
    const name = connectionCellName(editor['doc'], cell.x, cell.y);
    return t(name.key, name.params);
  };
  const controlRows = (): HTMLElement[] => Array.from(byId('editor-connections-controls').querySelectorAll<HTMLElement>('.editor-connection-row'));

  it('marks the ignored link in the Connections row, and Unlink removes it', () => {
    editor.loadCompiledLevel(twoTrapLinks());
    cursorTo(BROWN_BUTTON);
    const rows = controlRows();
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).not.toContain(t(CONNECTIONS_KEYS.ignored));
    expect(rows[1].textContent).toContain(t(CONNECTIONS_KEYS.ignored));
    const unlink = rows[1].querySelector<HTMLButtonElement>('button.hud-btn');
    expect(unlink).not.toBeNull();
    unlink?.click();
    const after = controlRows();
    expect(after).toHaveLength(1);
    expect(after[0].textContent).not.toContain(t(CONNECTIONS_KEYS.ignored));
  });

  it('says which link takes over when the working link is unlinked, and nothing for an ignored one', () => {
    editor.loadCompiledLevel(twoTrapLinks());
    cursorTo(BROWN_BUTTON);
    controlRows()[0].querySelector<HTMLButtonElement>('button.hud-btn')?.click();
    expect(status()).toContain(t(UNLINK_TAKEOVER_KEY, { target: cellName(SECOND_TRAP), targetX: SECOND_TRAP.x, targetY: SECOND_TRAP.y }));
    editor.loadCompiledLevel(twoTrapLinks());
    cursorTo(BROWN_BUTTON);
    controlRows()[1].querySelector<HTMLButtonElement>('button.hud-btn')?.click();
    expect(status()).not.toContain(t(UNLINK_TAKEOVER_KEY, { target: cellName(SECOND_TRAP), targetX: SECOND_TRAP.x, targetY: SECOND_TRAP.y }));
  });

  it('marks nothing on a level that keeps its CC2 rules', () => {
    const level = twoTrapLinks();
    editor.loadCompiledLevel({ ...level, cc2: CC2_TEST_RECORD });
    cursorTo(BROWN_BUTTON);
    expect(controlRows().every((row) => !row.textContent?.includes(t(CONNECTIONS_KEYS.ignored)))).toBe(true);
  });
});

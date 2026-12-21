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
import { CompiledLevel, LevelPack } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { makeLevel, makeUserPack } from '../test/packFixtures';
import {
  badgeLabelKey,
  buildLevelRows,
  buildLibraryRows,
  buildPackActions,
  CONVERTED_TITLE_SUFFIX,
  convertedTitle,
  DEFAULT_LIBRARY_VIEW,
  dropSlotAt,
  dropTargetIndex,
  engineBadgesOf,
  LibraryRow,
  managerState,
  movedLevelIndex,
  originBadgeLabelKey,
  originBadgesOf,
  originOf,
  packFileName,
  packProgress,
  PackProgress,
  resolveSelection,
  selectionAfterRemoval,
  SHARE_REFUSAL_KEYS,
  shareRefusal,
  transferTargets,
  viewLibraryRows
} from './packManagerModel';
import type { MedalTier } from './medals';
import type { StoredHighScore } from '../storage/persistedState';

const name = (pack: LevelPack): string => pack.name;

describe('engineBadgesOf', () => {
  it('maps a missing ruleset to Epoxy and lists each badge once, in a fixed order', () => {
    expect(engineBadgesOf([{}, { ruleset: 'epoxy' }])).toEqual(['epoxy']);
    expect(engineBadgesOf([{ ruleset: 'cc3d' }, { ruleset: 'lynx' }, {}])).toEqual(['epoxy', 'lynx', 'cc3d']);
  });

  it('adds Sokoban for the targets win rule', () => {
    expect(engineBadgesOf([{ winRule: 'targets' }])).toEqual(['epoxy', 'sokoban']);
    expect(engineBadgesOf([{ ruleset: 'lynx', winRule: 'targets' }])).toEqual(['lynx', 'sokoban']);
  });

  it('is empty for no levels', () => {
    expect(engineBadgesOf([])).toEqual([]);
  });

  it('gives each badge a translation key', () => {
    expect(badgeLabelKey('sokoban')).toBe('app.packs.manager.badge.sokoban.label');
  });
});

describe('library rows', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  let imported: LevelPack;
  let mineA: LevelPack;
  let mineB: LevelPack;
  beforeEach(() => {
    imported = { id: 'imp', name: 'Imported', builtIn: false, levels: [makeLevel('i1')] };
    mineA = makeUserPack('a', ['a1', 'a2']);
    mineB = makeUserPack('b', []);
  });

  it('lists the packs the player created first, then the imported ones', () => {
    const rows = buildLibraryRows([imported, mineA, mineB], name);
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'imp']);
    expect(rows.map((r) => r.imported)).toEqual([false, false, true]);
  });

  it('treats the custom pack as the player\'s own even without the flag', () => {
    const custom: LevelPack = { id: 'epoxy_custom', name: 'Custom', builtIn: false, levels: [makeLevel('c1')] };
    const rows = buildLibraryRows([imported, custom], name);
    expect(rows.map((r) => r.id)).toEqual(['epoxy_custom', 'imp']);
    expect(rows[0].imported).toBe(false);
  });

  it('carries the display name, count and badges', () => {
    const [row] = buildLibraryRows([mineA], (p) => `Name of ${p.id}`);
    expect(row).toMatchObject({ id: 'a', label: 'Name of a', levelCount: 2, badges: ['epoxy'] });
  });

  it('gives an empty pack no badge', () => {
    expect(buildLibraryRows([mineB], name)[0].badges).toEqual([]);
  });

  it('derives the manager state', () => {
    const rows = buildLibraryRows([mineA, mineB], name);
    expect(managerState([], undefined)).toBe('no_packs');
    expect(managerState(rows, rows[0])).toBe('pack');
    expect(managerState(rows, rows[1])).toBe('empty_pack');
  });

  it('keeps a wanted selection that exists, else takes the first row', () => {
    const rows = buildLibraryRows([mineA, mineB], name);
    expect(resolveSelection(rows, 'b')).toBe('b');
    expect(resolveSelection(rows, 'gone')).toBe('a');
    expect(resolveSelection(rows, null)).toBe('a');
    expect(resolveSelection([], 'a')).toBeNull();
  });

  it('moves the selection to the neighbour of a removed pack', () => {
    const rows = buildLibraryRows([mineA, mineB, imported], name);
    expect(selectionAfterRemoval(rows, 'a')).toBe('b');
    expect(selectionAfterRemoval(rows, 'imp')).toBe('b');
    expect(selectionAfterRemoval(buildLibraryRows([mineA], name), 'a')).toBeNull();
  });

  it('lists every other pack as a transfer target', () => {
    const rows = buildLibraryRows([mineA, mineB, imported], name);
    expect(transferTargets(rows, 'a').map((t) => t.id)).toEqual(['b', 'imp']);
  });
});

describe('level rows', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  let levels: CompiledLevel[];
  beforeEach(() => {
    levels = [
      makeLevel('l1'),
      { ...makeLevel('l2'), ruleset: 'cc3d' as const },
      { ...makeLevel('l3'), ruleset: 'lynx' as const }
    ];
  });

  it('numbers the rows and bounds the move buttons', () => {
    const rows = buildLevelRows(levels, (l) => `T ${l.id}`);
    expect(rows.map((r) => r.number)).toEqual([1, 2, 3]);
    expect(rows.map((r) => r.title)).toEqual(['T l1', 'T l2', 'T l3']);
    expect(rows.map((r) => r.canMoveUp)).toEqual([false, true, true]);
    expect(rows.map((r) => r.canMoveDown)).toEqual([true, true, false]);
  });

  it('lets the editor open every level, a cc3d one included, with no blocking reason', () => {
    const rows = buildLevelRows(levels, () => '');
    expect(rows.map((r) => r.canEdit)).toEqual([true, true, true]);
    expect(rows.map((r) => r.editBlockedReasonKey)).toEqual([null, null, null]);
    const everyRuleset = [undefined, 'epoxy', 'lynx', 'cc3d'].map((ruleset, i) => ({ ...makeLevel(`r${i}`), ...(ruleset ? { ruleset: ruleset as 'epoxy' | 'lynx' | 'cc3d' } : {}) }));
    expect(buildLevelRows(everyRuleset, () => '').every((r) => r.canEdit && r.editBlockedReasonKey === null)).toBe(true);
  });

  it('shows one engine badge set per level', () => {
    const rows = buildLevelRows(levels, () => '');
    expect(rows.map((r) => r.badges)).toEqual([['epoxy'], ['cc3d'], ['lynx']]);
  });

  it('has no row for an empty pack', () => {
    expect(buildLevelRows([], () => '')).toEqual([]);
  });

  it('computes the index a moved row ends at', () => {
    expect(movedLevelIndex(2, 'up')).toBe(1);
    expect(movedLevelIndex(2, 'down')).toBe(3);
  });
});

describe('pack actions', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  it('disables play and exports for an empty pack', () => {
    expect(buildPackActions([], () => true)).toEqual({ canPlay: false, canExportJson: false, canExportCcl: false });
  });

  it('enables .CCL export only when some level can be exported', () => {
    const levels = [makeLevel('a')];
    expect(buildPackActions(levels, () => false)).toEqual({ canPlay: true, canExportJson: true, canExportCcl: false });
    expect(buildPackActions(levels, () => true).canExportCcl).toBe(true);
  });
});

describe('packFileName', () => {
  it('reduces a name to lower case letters, digits and underscores', () => {
    expect(packFileName('My Levels #2!', 'id')).toBe('my_levels_2.json');
  });

  it('drops accents', () => {
    expect(packFileName('Énigmes déjà vues', 'id')).toBe('enigmes_deja_vues.json');
  });

  it('falls back to the id, then to a fixed name, when nothing usable is left', () => {
    expect(packFileName('???', 'user_pack_1')).toBe('user_pack_1.json');
    expect(packFileName('???', '!!!')).toBe('pack.json');
  });
});

describe('drag and drop slots', () => {
  const mids = [50, 150, 250];

  it('finds the insertion slot from the row midpoints', () => {
    expect(dropSlotAt(10, mids)).toBe(0);
    expect(dropSlotAt(100, mids)).toBe(1);
    expect(dropSlotAt(200, mids)).toBe(2);
    expect(dropSlotAt(999, mids)).toBe(3);
    expect(dropSlotAt(10, [])).toBe(0);
  });

  it('turns a slot into the index the row ends up at', () => {
    // Dragging the first of three rows.
    expect([0, 1, 2, 3].map((slot) => dropTargetIndex(0, slot))).toEqual([0, 0, 1, 2]);
    // Dragging the last.
    expect([0, 1, 2, 3].map((slot) => dropTargetIndex(2, slot))).toEqual([0, 1, 2, 2]);
  });
});

describe('library rows and author', () => {
  it('carries the author of a pack and leaves the field out when there is none', () => {
    const withAuthor = { ...makeUserPack('a', ['x']), author: 'Ann' };
    const [row] = buildLibraryRows([withAuthor], name);
    expect(row.author).toBe('Ann');
    const [plain] = buildLibraryRows([makeUserPack('b', ['x'])], name);
    expect('author' in plain).toBe(false);
  });
});

describe('canConvert', () => {
  const titleOf = (level: CompiledLevel): string => level.id;
  const cc3dStub = { cc3d: { width: 1, height: 1 } } as unknown as Partial<CompiledLevel>;
  const rowFor = (level: Partial<CompiledLevel>) => buildLevelRows([{ ...makeLevel('x'), ...level }], titleOf)[0];

  it('is true for a CC3D level that holds its cell data', () => {
    expect(rowFor({ ruleset: 'cc3d', ...cc3dStub }).canConvert).toBe(true);
  });

  it('is false for an Epoxy level, a Lynx level and a CC3D level without cell data', () => {
    expect(rowFor({}).canConvert).toBe(false);
    expect(rowFor({ ruleset: 'epoxy' }).canConvert).toBe(false);
    expect(rowFor({ ruleset: 'lynx' }).canConvert).toBe(false);
    expect(rowFor({ ruleset: 'cc3d' }).canConvert).toBe(false);
  });

  it('is false for an Epoxy level that happens to carry cc3d data', () => {
    expect(rowFor({ ruleset: 'epoxy', ...cc3dStub }).canConvert).toBe(false);
  });
});

describe('convertedTitle', () => {
  const MAX = 120;
  const ROOM = MAX - CONVERTED_TITLE_SUFFIX.length;

  it('adds the same suffix to a short title', () => {
    expect(convertedTitle('Tutorial', MAX)).toBe(`Tutorial${CONVERTED_TITLE_SUFFIX}`);
    expect(CONVERTED_TITLE_SUFFIX).toBe(' (Epoxy)');
  });

  it('cuts the base name so the whole title fits the limit, keeping the suffix', () => {
    const title = convertedTitle('x'.repeat(500), MAX);
    expect(title).toHaveLength(MAX);
    expect(title.endsWith(CONVERTED_TITLE_SUFFIX)).toBe(true);
  });

  it('keeps a base that fits exactly', () => {
    const base = 'y'.repeat(ROOM);
    expect(convertedTitle(base, MAX)).toBe(`${base}${CONVERTED_TITLE_SUFFIX}`);
  });

  it('never splits a character made of two UTF-16 units, and drops the space left by the cut', () => {
    const emoji = String.fromCodePoint(0x1f600);
    expect(convertedTitle(`${'a'.repeat(ROOM - 1)}${emoji}b`, MAX)).toBe(`${'a'.repeat(ROOM - 1)}${CONVERTED_TITLE_SUFFIX}`);
    expect(convertedTitle(`${'a'.repeat(ROOM - 1)} tail`, MAX)).toBe(`${'a'.repeat(ROOM - 1)}${CONVERTED_TITLE_SUFFIX}`);
  });

  it('trims the base and stays inside a limit smaller than the suffix', () => {
    expect(convertedTitle('  Tutorial  ', MAX)).toBe(`Tutorial${CONVERTED_TITLE_SUFFIX}`);
    expect(convertedTitle('Tutorial', 3)).toHaveLength(3);
    expect(convertedTitle('Tutorial', 0)).toBe('');
  });
});

describe('shareRefusal', () => {
  const FAKE_CC2: NonNullable<CompiledLevel['cc2']> = {
    v: 1,
    sha256: 'f'.repeat(64),
    file: 'synthetic.c2m',
    order: 1,
    gridHash: 'h',
    coverage: { verdict: 'exact', lost: [], approx: [] }
  };

  it('refuses an empty pack', () => {
    expect(shareRefusal([])).toBe('empty');
  });

  it('accepts a pack of plain levels', () => {
    expect(shareRefusal([makeLevel('a'), makeLevel('b')])).toBeNull();
  });

  it('refuses a pack holding a CC2 level, even among plain ones', () => {
    expect(shareRefusal([makeLevel('a'), { ...makeLevel('b'), cc2: FAKE_CC2 }])).toBe('cc2_content');
  });

  it('gives each refusal its own translation key', () => {
    expect(SHARE_REFUSAL_KEYS.empty).toBe('app.packs.share.empty.label');
    expect(SHARE_REFUSAL_KEYS.cc2_content).toBe('app.packs.share.cc2.label');
  });
});

const record = (extra: Partial<StoredHighScore> = {}): StoredHighScore =>
  ({ bestTimeRemaining: 10, minSteps: 5, bestScore: 100, ...extra }) as StoredHighScore;

const tierByTime = (rec: StoredHighScore): MedalTier | null => {
  if (rec.bestTimeRemaining >= 20) return 'gold';
  if (rec.bestTimeRemaining >= 10) return 'silver';
  if (rec.bestTimeRemaining > 0) return 'bronze';
  return null;
};

describe('packProgress', () => {
  const levels = [{ id: 'a' }, { id: 'b' }, { id: 'c' }] as CompiledLevel[];
  const recordsOf = (entries: Record<string, StoredHighScore>): Record<string, StoredHighScore> =>
    Object.assign(Object.create(null) as Record<string, StoredHighScore>, entries);

  it('is zero with no record', () => {
    expect(packProgress(levels, recordsOf({}), tierByTime)).toEqual({
      finished: 0,
      total: 3,
      medals: { gold: 0, silver: 0, bronze: 0 },
      replays: 0
    });
  });

  it('counts only the levels of the pack', () => {
    const progress = packProgress(levels, recordsOf({ a: record(), other: record() }), tierByTime);
    expect(progress.finished).toBe(1);
    expect(progress.total).toBe(3);
  });

  it('counts a medal per tier and ignores a level without medal', () => {
    const progress = packProgress(
      levels,
      recordsOf({ a: record({ bestTimeRemaining: 25 }), b: record({ bestTimeRemaining: 12 }), c: record({ bestTimeRemaining: 0 }) }),
      tierByTime
    );
    expect(progress.medals).toEqual({ gold: 1, silver: 1, bronze: 0 });
    expect(progress.finished).toBe(3);
  });

  it('does not count a replay without signature on a non-Epoxy level', () => {
    const lynxLevels = [{ id: 'a', ruleset: 'lynx' }] as CompiledLevel[];
    const timedMoves = [{ dir: 'up', at: 1 }] as unknown as StoredHighScore['replayTimedMoves'];
    const progress = packProgress(lynxLevels, recordsOf({ a: record({ replayTimedMoves: timedMoves }) }), tierByTime);
    expect(progress.replays).toBe(0);
  });

  it('counts a replay that plays on the level and not one recorded on another engine', () => {
    const timedMoves = [{ dir: 'up', at: 1 }] as unknown as StoredHighScore['replayTimedMoves'];
    const progress = packProgress(
      levels,
      recordsOf({
        a: record({ replayTimedMoves: timedMoves }),
        b: record({ replayTimedMoves: timedMoves, replaySignature: 'foreign:1' }),
        c: record({ replayTimedMoves: [] })
      }),
      tierByTime
    );
    expect(progress.replays).toBe(1);
  });
});

describe('library progress and view', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  const progress = (finished: number, total: number): PackProgress => ({
    finished,
    total,
    medals: { gold: 0, silver: 0, bronze: 0 },
    replays: 0
  });

  const row = (id: string, label: string, extra: Partial<LibraryRow> = {}): LibraryRow => ({
    id,
    label,
    levelCount: 1,
    badges: ['epoxy'],
    imported: false,
    ...extra
  });

  it('leaves progress out of the rows when no provider is given', () => {
    const rows = buildLibraryRows([makeUserPack('u1', ['l1'])], name);
    expect(rows[0].progress).toBeUndefined();
  });

  it('attaches the progress of each pack when a provider is given', () => {
    const rows = buildLibraryRows([makeUserPack('u1', ['l1'])], name, () => progress(1, 1));
    expect(rows[0].progress).toEqual(progress(1, 1));
  });

  it('keeps the input order with the default view', () => {
    const rows = [row('b', 'Beta'), row('a', 'Alpha')];
    expect(viewLibraryRows(rows, DEFAULT_LIBRARY_VIEW).map((r) => r.id)).toEqual(['b', 'a']);
  });

  it('searches the label and the author, ignoring case and accents', () => {
    const rows = [row('a', 'Crème pack'), row('b', 'Other', { author: 'Zoé' }), row('c', 'Third')];
    const ids = (query: string): string[] => viewLibraryRows(rows, { ...DEFAULT_LIBRARY_VIEW, query }).map((r) => r.id);
    expect(ids('CREME')).toEqual(['a']);
    expect(ids('zoe')).toEqual(['b']);
    expect(ids('nothing')).toEqual([]);
  });

  it('filters by engine badge', () => {
    const rows = [row('a', 'A'), row('b', 'B', { badges: ['epoxy', 'lynx'] })];
    expect(viewLibraryRows(rows, { ...DEFAULT_LIBRARY_VIEW, engine: 'lynx' }).map((r) => r.id)).toEqual(['b']);
  });

  it('sorts by name without regard to case or accents', () => {
    const rows = [row('b', 'beta'), row('a', 'Alpha'), row('e', 'Éclair')];
    expect(viewLibraryRows(rows, { ...DEFAULT_LIBRARY_VIEW, sort: 'name' }).map((r) => r.id)).toEqual(['a', 'b', 'e']);
  });

  it('sorts by progress, packs without level last and ties in library order', () => {
    const rows = [
      row('empty', 'Empty', { progress: progress(0, 0) }),
      row('half1', 'Half 1', { progress: progress(1, 2) }),
      row('full', 'Full', { progress: progress(3, 3) }),
      row('half2', 'Half 2', { progress: progress(2, 4) }),
      row('none', 'None', { progress: progress(0, 5) })
    ];
    expect(viewLibraryRows(rows, { ...DEFAULT_LIBRARY_VIEW, sort: 'progress' }).map((r) => r.id)).toEqual([
      'full',
      'half1',
      'half2',
      'none',
      'empty'
    ]);
  });
});

describe('origin of a level and of a pack', () => {
  const cc2: NonNullable<CompiledLevel['cc2']> = { v: 1, sha256: 'e'.repeat(64), file: 'a.c2m', order: 1, gridHash: 'h', coverage: { verdict: 'exact', lost: [], approx: [] } };
  const source = {} as unknown as NonNullable<CompiledLevel['cc3dSource']>;

  it('reads the origin from the source the level keeps', () => {
    expect(originOf({ ruleset: 'lynx' })).toBe('cc1');
    expect(originOf({ rulesFlavor: 'cc' })).toBe('cc1');
    expect(originOf({ cc2 })).toBe('cc2');
    expect(originOf({ cc2, rulesFlavor: 'cc' })).toBe('cc2');
    expect(originOf({ cc2: { ...cc2, sourceGame: 'cc1' } })).toBe('cc1');
    expect(originOf({ cc3dSource: source })).toBe('cc3d');
    expect(originOf({ ruleset: 'cc3d' })).toBe('cc3d');
    expect(originOf({})).toBeNull();
    expect(originOf({ ruleset: 'epoxy' })).toBeNull();
  });

  it('lists each origin once, in a fixed order, and none for a native pack', () => {
    expect(originBadgesOf([{ cc3dSource: source }, { ruleset: 'lynx' }, { cc2 }, { ruleset: 'lynx' }])).toEqual(['cc1', 'cc2', 'cc3d']);
    expect(originBadgesOf([{}, {}])).toEqual([]);
    expect(originBadgesOf([])).toEqual([]);
  });

  it('leaves the engine badges as they were', () => {
    expect(engineBadgesOf([{}, {}])).toEqual(['epoxy']);
    expect(originBadgesOf([{ cc3dSource: source }, { cc2 }])).toEqual(['cc2', 'cc3d']);
  });

  it('gives each origin a translation key', () => {
    expect(originBadgeLabelKey('cc3d')).toBe('app.packs.manager.origin.cc3d.label');
  });

  it('puts the origins on the library rows and filters by origin', () => {
    const imported = (id: string, levels: CompiledLevel[]): LevelPack => ({ id, name: id, builtIn: false, levels });
    const rows = buildLibraryRows(
      [
        imported('p1', [{ ...makeLevel('a'), ruleset: 'lynx' }]),
        imported('p2', [{ ...makeLevel('b'), cc2 }]),
        imported('p3', [{ ...makeLevel('c'), cc3dSource: source }]),
        imported('p4', [makeLevel('d')])
      ],
      name
    );
    expect(rows.map((r) => r.origins)).toEqual([['cc1'], ['cc2'], ['cc3d'], []]);
    const ids = (origin: 'all' | 'cc1' | 'cc2' | 'cc3d'): string[] =>
      viewLibraryRows(rows, { ...DEFAULT_LIBRARY_VIEW, origin }).map((r) => r.id);
    expect(ids('all')).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(ids('cc2')).toEqual(['p2']);
    expect(ids('cc3d')).toEqual(['p3']);
    expect(ids('cc1')).toEqual(['p1']);
  });
});

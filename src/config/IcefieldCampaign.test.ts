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
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { GameEngine } from '../core/GameEngine';
import { LevelValidator } from '../core/LevelValidator';
import { THIN_ICE_TILE_ID } from '../core/coreConstants';
import { CompiledLevel } from '../core/types';
import { decodeActions } from '../generator/PieceSolver';
import { storedSolutionWins, timedSolution } from '../generator/SolutionReplay';
import en from '../locales/en.json';
import fr from '../locales/fr.json';
import { createTestBundle, loadTestConfigs } from '../test/loadTestConfigs';
import { applySearchAction, searchActions, searchStateKey } from '../test/pilotSearch';
import { applyTimedMove, collectDueMoves } from '../ui/replaySchedule';
import {
  BUILTIN_PACK_IDS,
  DEFAULT_LEVEL_PASSWORD,
  ICEFIELD_LEVEL_ID_PREFIX,
  PLAYTEST_ONLY_PACK_IDS,
  TUTORIAL_LEVEL_ID_PREFIX
} from './constants';
import { ConfigRegistry } from './ConfigRegistry';

const LEVEL_COUNT = 100;
const STAGE_COUNT = 10;
const STAGE_SIZE = 10;

/** The stage built on thin ice, by stage number, and the only level of another stage that has some. */
const THIN_ICE_STAGE = 8;
const LATE_THIN_ICE_LEVEL = 99;

/** The length of every stored solution, in level order, ten per stage: a changed solution shows here. */
const SOLUTION_LENGTHS: readonly number[] = [
  6, 12, 16, 16, 22, 18, 17, 26, 29, 30,
  15, 19, 21, 25, 24, 31, 32, 30, 35, 36,
  10, 13, 14, 17, 20, 23, 25, 26, 25, 27,
  10, 14, 15, 16, 17, 19, 22, 25, 26, 27,
  12, 16, 17, 21, 23, 22, 24, 26, 23, 27,
  11, 14, 15, 17, 20, 19, 21, 22, 25, 28,
  24, 24, 23, 33, 24, 31, 30, 35, 56, 36,
  11, 15, 18, 20, 21, 20, 23, 23, 35, 49,
  12, 17, 16, 18, 20, 22, 23, 32, 27, 31,
  21, 23, 23, 25, 31, 35, 31, 45, 44, 52
];

/** Thin ice cells of each level of the thin ice stage, in level order. */
const THIN_ICE_STAGE_CELLS: readonly number[] = [1, 1, 1, 1, 1, 1, 2, 1, 1, 2];

/** Thin ice cells of the late level that has some. */
const LATE_THIN_ICE_CELLS = 1;

/** Every level with trap links, by level number. */
const TRAP_LINKS: Readonly<Record<number, CompiledLevel['trapLinks']>> = {
  29: [{ buttonX: 1, buttonY: 6, trapX: 7, trapY: 1 }],
  68: [{ buttonX: 2, buttonY: 3, trapX: 2, trapY: 1 }],
  69: [
    { buttonX: 7, buttonY: 4, trapX: 4, trapY: 2 },
    { buttonX: 5, buttonY: 5, trapX: 4, trapY: 2 }
  ]
};

/** The only level with a thin wall, and that wall. */
const THIN_WALL_LEVEL = 94;
const THIN_WALL_EDGES: CompiledLevel['cellEdges'] = [{ x: 6, y: 2, sides: ['S'] }];

/**
 * Levels the validator reports as invalid although their stored solution wins: the only way to the exit goes through
 * a slide that the validator does not follow. Each one answers exactly this issue; a new exception fails the test.
 */
const VALIDATOR_LIMIT_ISSUE = 'validator.issues.unreachable_exit.label';
const VALIDATOR_LIMIT_LEVELS: readonly number[] = [29, 49];

/**
 * Levels where a block may slide over the skates. The validator warns and keeps the level valid: a warning, not a
 * defect. Each one answers exactly this issue.
 */
const HIDDEN_BY_BLOCK_ISSUE = 'validator.issues.hidden_by_block.label';
const HIDDEN_BY_BLOCK_LEVELS: readonly number[] = [81, 83, 84, 88, 89, 90, 97];

/** Chain pushes of the stored solution, by level number; every level not listed makes none. */
const CHAIN_PUSHES: Readonly<Record<number, number>> = {
  51: 2, 52: 1, 54: 4, 55: 2, 56: 2, 57: 1, 58: 4, 59: 1, 60: 2,
  75: 1, 86: 1, 92: 2, 96: 3
};

/** Upper bound on ticks of one replay, as in the simulation golden helper. */
const MAX_REPLAY_TICKS = 200000;

/** Entities of every level, one row per stage. */
const ENTITY_COUNTS: readonly number[] = [
  0, 1, 1, 1, 1, 1, 1, 2, 3, 2,
  1, 1, 1, 2, 1, 2, 3, 2, 2, 3,
  1, 1, 1, 1, 1, 1, 1, 2, 2, 2,
  1, 1, 1, 1, 1, 1, 1, 1, 2, 2,
  1, 2, 2, 2, 1, 2, 3, 2, 3, 3,
  2, 3, 2, 2, 2, 3, 3, 3, 3, 3,
  2, 2, 3, 3, 3, 2, 3, 2, 2, 3,
  2, 2, 2, 1, 2, 2, 3, 2, 2, 3,
  1, 1, 1, 1, 1, 3, 2, 4, 3, 3,
  2, 3, 2, 2, 2, 3, 1, 3, 3, 4
];

/**
 * Level numbers cheap enough to search exhaustively in a test (under two seconds each), measured. A stored solution of
 * a level with guards can hold waits, which count in its length, so those levels are not compared; the list is a sample
 * of levels whose stored solution is a shortest win.
 */
const SEARCHED_LEVELS: readonly number[] = [1, 11, 21, 31, 41, 51, 72, 81, 82, 91];

/** Exhaustive searches take seconds, and longer when the whole suite loads the machine. */
const SOLVER_PROOF_TIMEOUT_MS = 60_000;

/** Breadth-first search for a win of at most `maxLength` actions; its length, or null when there is none that short. */
function shortestWinWithin(level: CompiledLevel, maxLength: number): number | null {
  const engine = new GameEngine();
  engine.loadLevel(level);
  const seen = new Set<string>([searchStateKey(engine)]);
  let frontier = [engine.captureState()];
  for (let length = 1; length <= maxLength && frontier.length > 0; length++) {
    const next: typeof frontier = [];
    for (const state of frontier) {
      engine.restoreState(state);
      for (const action of searchActions(engine)) {
        engine.restoreState(state);
        if (!applySearchAction(engine, action)) continue;
        if (engine.isLevelCompleted()) return length;
        const key = searchStateKey(engine);
        if (seen.has(key)) continue;
        seen.add(key);
        next.push(engine.captureState());
      }
    }
    frontier = next;
  }
  return null;
}

/** Replays the stored solution tick by tick, as the game's replay does, and counts the chain pushes it makes. */
function replayStoredSolution(level: CompiledLevel): { won: boolean; chainPushes: number } {
  const moves = timedSolution(level);
  const engine = new GameEngine();
  engine.loadLevel(level);
  let index = 0;
  for (let i = 0; moves !== null && i < MAX_REPLAY_TICKS && !engine.isLevelCompleted(); i++) {
    const { due, nextIndex } = collectDueMoves(moves, index, engine.getTick());
    for (const move of due) applyTimedMove(engine, move);
    index = nextIndex;
    engine.tick();
    if (!engine.getPlayer().alive) break;
  }
  return { won: engine.isLevelCompleted() && engine.getChipsRemaining() === 0, chainPushes: engine.getChainPushCount() };
}

function localeText(root: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((node, segment) => (node as Record<string, unknown> | undefined)?.[segment], root);
}

const LEVEL_NUMBERS = Array.from({ length: LEVEL_COUNT }, (_, index) => index + 1);

/** Serves the shipped configs from disk, so that loadAll runs as it does in the game, except the `missing` files (404). */
function stubFetch(missing: readonly string[] = []): void {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
  vi.stubGlobal('fetch', async (url: string) => {
    const file = url.split('/').pop() ?? '';
    if (missing.includes(file)) return { ok: false, status: 404, json: async () => ({}) };
    const path = resolve(__dirname, '../../public/configs', file);
    return { ok: true, status: 200, json: async () => JSON.parse(readFileSync(path, 'utf-8')) };
  });
}

describe('ice field pack (chapter 2 campaign)', () => {
  let levels: CompiledLevel[] = [];

  beforeAll(() => {
    loadTestConfigs();
    levels = ConfigRegistry.getIcefieldLevels();
  });

  afterEach(() => {
    ConfigRegistry.setPlaytestPacksVisible(false);
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.CAMPAIGN);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const levelNumber = (number: number): CompiledLevel => levels[number - 1];
  const stage = (number: number): CompiledLevel[] => levels.slice((number - 1) * STAGE_SIZE, number * STAGE_SIZE);

  it('is listed right after the dungeon pack, for every player', () => {
    for (const playtest of [false, true]) {
      ConfigRegistry.setPlaytestPacksVisible(playtest);
      const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
      expect(ids[ids.indexOf(BUILTIN_PACK_IDS.DUNGEON) + 1]).toBe(BUILTIN_PACK_IDS.ICEFIELD);
    }
    expect(PLAYTEST_ONLY_PACK_IDS).not.toContain(BUILTIN_PACK_IDS.ICEFIELD);
  });

  it('activates 100 levels across 10 stages of 10, ids and numbers in play order', () => {
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.ICEFIELD);
    const active = ConfigRegistry.getLevels();
    const ids = active.map((level) => level.id);
    expect(ids).toEqual(LEVEL_NUMBERS.map((number) => `${ICEFIELD_LEVEL_ID_PREFIX}${number}`));
    expect(active.map((level) => level.number)).toEqual(LEVEL_NUMBERS);
    expect(ConfigRegistry.getIcefieldBlueprints()).toHaveLength(LEVEL_COUNT);

    const chapters = ConfigRegistry.getActivePackChapters();
    expect(chapters.map((chapter) => chapter.levels.length)).toEqual(Array(STAGE_COUNT).fill(STAGE_SIZE));
    expect(chapters.flatMap((chapter) => chapter.levels)).toEqual(ids);
  });

  it('loads through the real load path, leaving the tutorial its own levels', async () => {
    stubFetch();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const loaded = ConfigRegistry.getIcefieldLevels();
    expect(loaded).toHaveLength(LEVEL_COUNT);
    expect(loaded[0].id).toBe(`${ICEFIELD_LEVEL_ID_PREFIX}1`);
    expect(ConfigRegistry.getIcefieldChapters()).toHaveLength(STAGE_COUNT);
    const tutorial = ConfigRegistry.getTutorialLevels();
    expect(tutorial.length).toBeGreaterThan(0);
    expect(tutorial.every((level) => level.id.startsWith(TUTORIAL_LEVEL_ID_PREFIX))).toBe(true);
  });

  it('loads the game without the ice field files, warns, and offers no ice field pack', async () => {
    stubFetch(['icefield-levels.json', 'icefield-campaign.json']);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
    expect(ids).not.toContain(BUILTIN_PACK_IDS.ICEFIELD);
    expect(ids).toContain(BUILTIN_PACK_IDS.DUNGEON);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Ice field pack unavailable'));
    loadTestConfigs();
  });

  it('has a save slot of its own', () => {
    const slot = ConfigRegistry.getSaveSlotKey(BUILTIN_PACK_IDS.ICEFIELD);
    expect(slot).toContain(BUILTIN_PACK_IDS.ICEFIELD);
    for (const other of Object.values(BUILTIN_PACK_IDS).filter((id) => id !== BUILTIN_PACK_IDS.ICEFIELD)) {
      expect(slot).not.toBe(ConfigRegistry.getSaveSlotKey(other));
    }
  });

  it('ignores a pack with a wrong level id prefix, warns, and still loads the game', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bundle = createTestBundle();
    bundle.icefieldLevels = { levels: [{ ...bundle.levels.levels[0], id: 'wrong_1' }] };
    bundle.icefieldCampaign = { chapters: [{ id: 'c', titleKey: 't', subtitleKey: 's', levels: ['wrong_1'] }] };
    ConfigRegistry.applyConfigs(bundle);
    expect(ConfigRegistry.getAllPacks().map((pack) => pack.id)).not.toContain(BUILTIN_PACK_IDS.ICEFIELD);
    expect(ConfigRegistry.getIcefieldLevels()).toEqual([]);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Ice field pack ignored'));
    loadTestConfigs();
  });

  it('has no time limit and no chips on any level', () => {
    expect(levels).toHaveLength(LEVEL_COUNT);
    for (const level of levels) {
      expect(level.timeLimitSeconds, level.id).toBe(0);
      expect(level.chipsRequired, level.id).toBe(0);
    }
  });

  it('has a level code of its own on every level', () => {
    const codes = levels.map((level) => level.password);
    for (const code of codes) {
      expect(code).toMatch(/^[A-Z0-9]{4}$/);
      expect(code).not.toBe(DEFAULT_LEVEL_PASSWORD);
    }
    expect(new Set(codes).size).toBe(LEVEL_COUNT);
    const dungeonCodes = new Set(ConfigRegistry.getDungeonLevels().map((level) => level.password));
    expect(codes.filter((code) => dungeonCodes.has(code))).toEqual([]);
  });

  it('keeps the thin ice of the thin ice stage and of the late level, and none elsewhere', () => {
    const cells = (level: CompiledLevel): number => level.terrain.flat().filter((id) => id === THIN_ICE_TILE_ID).length;
    expect(stage(THIN_ICE_STAGE).map(cells)).toEqual(THIN_ICE_STAGE_CELLS);
    expect(cells(levelNumber(LATE_THIN_ICE_LEVEL))).toBe(LATE_THIN_ICE_CELLS);
    const expected = THIN_ICE_STAGE_CELLS.reduce((sum, count) => sum + count, LATE_THIN_ICE_CELLS);
    expect(levels.reduce((sum, level) => sum + cells(level), 0)).toBe(expected);
  });

  it('keeps every trap link and the only thin wall', () => {
    const linked = Object.fromEntries(levels.filter((level) => level.trapLinks.length > 0).map((level) => [level.number, level.trapLinks]));
    expect(linked).toEqual(TRAP_LINKS);
    expect(levels.filter((level) => (level.cellEdges ?? []).length > 0).map((level) => level.number)).toEqual([THIN_WALL_LEVEL]);
    expect(levelNumber(THIN_WALL_LEVEL).cellEdges).toEqual(THIN_WALL_EDGES);
  });

  it('keeps every entity of every level', () => {
    expect(levels.map((level) => level.entities.length)).toEqual(ENTITY_COUNTS);
  });

  it.each(LEVEL_NUMBERS)('validates level %i and replays its stored solution to a win', (number) => {
    const level = levelNumber(number);
    const report = LevelValidator.validate(level);
    const limited = VALIDATOR_LIMIT_LEVELS.includes(number);
    const issues: string[] = [];
    if (limited) issues.push(VALIDATOR_LIMIT_ISSUE);
    if (HIDDEN_BY_BLOCK_LEVELS.includes(number)) issues.push(HIDDEN_BY_BLOCK_ISSUE);
    expect(report.valid, level.id).toBe(!limited);
    expect(
      report.issues.map((issue) => issue.i18nKey),
      level.id
    ).toEqual(issues);
    expect(storedSolutionWins(level), level.id).toBe(true);
  });

  it('makes exactly the expected chain pushes while winning, on every level', () => {
    const chainPushes = levels.map((level) => {
      const replay = replayStoredSolution(level);
      expect(replay.won, level.id).toBe(true);
      return replay.chainPushes;
    });
    expect(chainPushes).toEqual(LEVEL_NUMBERS.map((number) => CHAIN_PUSHES[number] ?? 0));
  });

  it('keeps the length of every stored solution', () => {
    expect(levels.map((level) => decodeActions(level.solution!).length)).toEqual(SOLUTION_LENGTHS);
  });

  it.each(SEARCHED_LEVELS)(
    'has a shortest win as long as the stored solution of level %i',
    (number) => {
      const level = levelNumber(number);
      const stored = decodeActions(level.solution!).length;
      expect(shortestWinWithin(level, stored), level.id).toBe(stored);
    },
    SOLVER_PROOF_TIMEOUT_MS
  );

  it('has every title and subtitle in both locales, with unique level titles', () => {
    const titleKeys = levels.map((level) => level.titleKey!);
    const keys = [
      'app.packs.icefield.label',
      ...ConfigRegistry.getIcefieldChapters().flatMap((chapter) => [chapter.titleKey, chapter.subtitleKey]),
      ...titleKeys
    ];
    for (const [locale, texts] of [['en', en], ['fr', fr]] as const) {
      for (const key of keys) {
        const text = localeText(texts, key);
        expect(typeof text, `${locale} ${key}`).toBe('string');
        expect((text as string).trim(), `${locale} ${key}`).not.toBe('');
      }
      const titles = titleKeys.map((key) => localeText(texts, key));
      expect(new Set(titles).size, `${locale} titles`).toBe(LEVEL_COUNT);
      const dungeonTitles = new Set(ConfigRegistry.getDungeonLevels().map((level) => localeText(texts, level.titleKey!)));
      expect(titles.filter((title) => dungeonTitles.has(title)), `${locale} titles shared with the dungeon`).toEqual([]);
    }
  });
});

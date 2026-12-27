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
import { CompiledLevel } from '../core/types';
import { decodeActions } from '../generator/PieceSolver';
import { storedSolutionWins } from '../generator/SolutionReplay';
import en from '../locales/en.json';
import fr from '../locales/fr.json';
import { createTestBundle, loadTestConfigs } from '../test/loadTestConfigs';
import { applySearchAction, searchActions, searchStateKey } from '../test/pilotSearch';
import {
  BUILTIN_PACK_IDS,
  DEFAULT_LEVEL_PASSWORD,
  DUNGEON_LEVEL_ID_PREFIX,
  PLAYTEST_ONLY_PACK_IDS,
  TUTORIAL_LEVEL_ID_PREFIX
} from './constants';
import { ConfigRegistry } from './ConfigRegistry';

const LEVEL_COUNT = 100;
const STAGE_COUNT = 10;
const STAGE_SIZE = 10;

/** The stage built on traps and the stage built on thin walls, by stage number. */
const TRAP_STAGE = 8;
const THIN_WALL_STAGE = 9;

/** The length of every stored solution, in level order, ten per stage: a changed solution shows here. */
const SOLUTION_LENGTHS: readonly number[] = [
  13, 19, 24, 31, 32, 41, 41, 52, 54, 69,
  27, 33, 33, 43, 47, 49, 50, 57, 61, 72,
  23, 37, 41, 43, 46, 46, 48, 50, 51, 92,
  27, 28, 29, 47, 45, 50, 52, 54, 55, 60,
  35, 19, 51, 33, 48, 52, 66, 67, 64, 111,
  18, 30, 29, 47, 44, 46, 49, 52, 72, 69,
  28, 32, 51, 53, 47, 53, 52, 66, 63, 96,
  18, 42, 35, 42, 41, 44, 61, 49, 70, 74,
  22, 37, 52, 50, 90, 52, 57, 61, 76, 95,
  24, 40, 41, 32, 39, 39, 53, 46, 70, 63
];

/** Thin walls (closed sides) of each level of the thin wall stage, in level order. */
const THIN_WALL_STAGE_WALLS: readonly number[] = [2, 2, 1, 2, 2, 1, 1, 2, 1, 2];

/** Trap links of each level of the trap stage, in level order. */
const TRAP_STAGE_LINKS: readonly number[] = [1, 1, 1, 1, 2, 1, 1, 1, 1, 1];

/** Entities of every level, one row per stage. */
const ENTITY_COUNTS: readonly number[] = [
  1, 1, 1, 2, 2, 2, 2, 2, 2, 3,
  1, 1, 1, 2, 2, 2, 2, 2, 2, 3,
  1, 2, 2, 1, 1, 2, 2, 2, 2, 2,
  3, 2, 2, 3, 3, 4, 3, 3, 3, 4,
  2, 3, 2, 3, 3, 3, 3, 4, 4, 4,
  2, 3, 2, 3, 3, 2, 2, 2, 3, 4,
  2, 3, 3, 2, 2, 3, 3, 3, 2, 2,
  2, 3, 2, 2, 4, 2, 3, 3, 4, 4,
  1, 2, 4, 2, 3, 2, 2, 2, 3, 3,
  2, 3, 3, 2, 2, 2, 3, 3, 3, 4
];

/**
 * Level numbers cheap enough to search exhaustively in a test (under two seconds each), measured: their stored
 * solution is a shortest win. The other levels are not searched.
 */
const SEARCHED_LEVELS: readonly number[] = [1, 4, 7, 11, 21, 42, 51, 81, 82, 91];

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

describe('dungeon pack (chapter 1 campaign)', () => {
  let levels: CompiledLevel[] = [];

  beforeAll(() => {
    loadTestConfigs();
    levels = ConfigRegistry.getDungeonLevels();
  });

  afterEach(() => {
    ConfigRegistry.setPlaytestPacksVisible(false);
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.CAMPAIGN);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const levelNumber = (number: number): CompiledLevel => levels[number - 1];
  const stage = (number: number): CompiledLevel[] => levels.slice((number - 1) * STAGE_SIZE, number * STAGE_SIZE);

  it('is listed right after the ideas pack, for every player', () => {
    for (const playtest of [false, true]) {
      ConfigRegistry.setPlaytestPacksVisible(playtest);
      const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
      expect(ids[ids.indexOf(BUILTIN_PACK_IDS.IDEAS) + 1]).toBe(BUILTIN_PACK_IDS.DUNGEON);
    }
    expect(PLAYTEST_ONLY_PACK_IDS).not.toContain(BUILTIN_PACK_IDS.DUNGEON);
  });

  it('activates 100 levels across 10 stages of 10, ids and numbers in play order', () => {
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.DUNGEON);
    const active = ConfigRegistry.getLevels();
    const ids = active.map((level) => level.id);
    expect(ids).toEqual(LEVEL_NUMBERS.map((number) => `${DUNGEON_LEVEL_ID_PREFIX}${number}`));
    expect(active.map((level) => level.number)).toEqual(LEVEL_NUMBERS);
    expect(ConfigRegistry.getDungeonBlueprints()).toHaveLength(LEVEL_COUNT);

    const chapters = ConfigRegistry.getActivePackChapters();
    expect(chapters.map((chapter) => chapter.levels.length)).toEqual(Array(STAGE_COUNT).fill(STAGE_SIZE));
    expect(chapters.flatMap((chapter) => chapter.levels)).toEqual(ids);
  });

  it('loads through the real load path, leaving the tutorial its own levels', async () => {
    stubFetch();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const loaded = ConfigRegistry.getDungeonLevels();
    expect(loaded).toHaveLength(LEVEL_COUNT);
    expect(loaded[0].id).toBe(`${DUNGEON_LEVEL_ID_PREFIX}1`);
    expect(ConfigRegistry.getDungeonChapters()).toHaveLength(STAGE_COUNT);
    const tutorial = ConfigRegistry.getTutorialLevels();
    expect(tutorial.length).toBeGreaterThan(0);
    expect(tutorial.every((level) => level.id.startsWith(TUTORIAL_LEVEL_ID_PREFIX))).toBe(true);
  });

  it('loads the game without the dungeon files, warns, and offers no dungeon pack', async () => {
    stubFetch(['dungeon-levels.json', 'dungeon-campaign.json']);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
    expect(ids).not.toContain(BUILTIN_PACK_IDS.DUNGEON);
    expect(ids).toContain(BUILTIN_PACK_IDS.IDEAS);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Dungeon pack unavailable'));
    loadTestConfigs();
  });

  it('has a save slot of its own', () => {
    const slot = ConfigRegistry.getSaveSlotKey(BUILTIN_PACK_IDS.DUNGEON);
    expect(slot).toContain(BUILTIN_PACK_IDS.DUNGEON);
    for (const other of Object.values(BUILTIN_PACK_IDS).filter((id) => id !== BUILTIN_PACK_IDS.DUNGEON)) {
      expect(slot).not.toBe(ConfigRegistry.getSaveSlotKey(other));
    }
  });

  it('ignores a pack with a wrong level id prefix, warns, and still loads the game', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bundle = createTestBundle();
    bundle.dungeonLevels = { levels: [{ ...bundle.levels.levels[0], id: 'wrong_1' }] };
    bundle.dungeonCampaign = { chapters: [{ id: 'c', titleKey: 't', subtitleKey: 's', levels: ['wrong_1'] }] };
    ConfigRegistry.applyConfigs(bundle);
    expect(ConfigRegistry.getAllPacks().map((pack) => pack.id)).not.toContain(BUILTIN_PACK_IDS.DUNGEON);
    expect(ConfigRegistry.getDungeonLevels()).toEqual([]);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Dungeon pack ignored'));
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
  });

  it('keeps every thin wall of the thin wall stage and every trap link of the trap stage', () => {
    const walls = stage(THIN_WALL_STAGE).map((level) => (level.cellEdges ?? []).reduce((sum, edge) => sum + edge.sides.length, 0));
    expect(walls).toEqual(THIN_WALL_STAGE_WALLS);
    expect(stage(TRAP_STAGE).map((level) => level.trapLinks.length)).toEqual(TRAP_STAGE_LINKS);
  });

  it('keeps every entity of every level', () => {
    expect(levels.map((level) => level.entities.length)).toEqual(ENTITY_COUNTS);
  });

  it.each(LEVEL_NUMBERS)('validates level %i with no issue and replays its stored solution to a win', (number) => {
    const level = levelNumber(number);
    const report = LevelValidator.validate(level);
    expect(report.valid, level.id).toBe(true);
    expect(report.issues, level.id).toEqual([]);
    expect(storedSolutionWins(level), level.id).toBe(true);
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
      'app.packs.dungeon.label',
      ...ConfigRegistry.getDungeonChapters().flatMap((chapter) => [chapter.titleKey, chapter.subtitleKey]),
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
    }
  });
});

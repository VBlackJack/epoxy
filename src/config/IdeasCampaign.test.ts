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
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { GameEngine } from '../core/GameEngine';
import { LevelValidator } from '../core/LevelValidator';
import { CompiledLevel } from '../core/types';
import { decodeActions } from '../generator/PieceSolver';
import { storedSolutionWins } from '../generator/SolutionReplay';
import ideasLevels from '../../public/configs/ideas-levels.json';
import en from '../locales/en.json';
import fr from '../locales/fr.json';
import { createTestBundle, loadTestConfigs } from '../test/loadTestConfigs';
import { applySearchAction, searchActions, searchStateKey } from '../test/pilotSearch';
import { BUILTIN_PACK_IDS, IDEAS_LEVEL_ID_PREFIX, PLAYTEST_ONLY_PACK_IDS, TUTORIAL_LEVEL_ID_PREFIX } from './constants';
import { ConfigRegistry } from './ConfigRegistry';

const LEVEL_COUNT = 15;
const CHAPTER_SIZE = 5;

/**
 * Levels too costly to search in a test (two pushable blocks or two tanks multiply the states), with the measured
 * length of their shortest win: only the length of the stored solution is checked on them.
 */
const TOO_COSTLY_TO_SEARCH: Readonly<Record<string, number>> = {
  epoxy_i_11: 64,
  epoxy_i_15: 92
};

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

function ideasLevel(index: number): CompiledLevel {
  loadTestConfigs();
  return ConfigRegistry.getIdeasLevels()[index];
}

const LEVEL_INDEXES = Array.from({ length: LEVEL_COUNT }, (_, index) => index);
const SEARCHED_INDEXES = LEVEL_INDEXES.filter((index) => !(`${IDEAS_LEVEL_ID_PREFIX}${index + 1}` in TOO_COSTLY_TO_SEARCH));

/** One case per level and entity, so that each does a single search. Read from the file: the list must exist at collection time. */
const ENTITY_CASES = ideasLevels.levels.flatMap((blueprint, index) =>
  blueprint.id in TOO_COSTLY_TO_SEARCH
    ? []
    : blueprint.entities.map((entity, position) => [index, position, entity.type] as const)
);
const LENGTH_ONLY_INDEXES = LEVEL_INDEXES.filter((index) => !SEARCHED_INDEXES.includes(index));

/** Serves the shipped configs from disk, so that loadAll runs as it does in the game. */
function stubFetch(): void {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
  vi.stubGlobal('fetch', async (url: string) => {
    const path = resolve(__dirname, '../../public/configs', url.split('/').pop() ?? '');
    return { ok: true, status: 200, json: async () => JSON.parse(readFileSync(path, 'utf-8')) };
  });
}

describe('ideas pack ("One Idea at a Time")', () => {
  afterEach(() => {
    ConfigRegistry.setPlaytestPacksVisible(false);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is listed right after the citadel, for every player', () => {
    loadTestConfigs();
    for (const playtest of [false, true]) {
      ConfigRegistry.setPlaytestPacksVisible(playtest);
      const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
      expect(ids[ids.indexOf(BUILTIN_PACK_IDS.CITADEL) + 1]).toBe(BUILTIN_PACK_IDS.IDEAS);
    }
    expect(PLAYTEST_ONLY_PACK_IDS).not.toContain(BUILTIN_PACK_IDS.IDEAS);
  });

  it('activates 15 levels across 3 chapters of 5, ids in play order', () => {
    loadTestConfigs();
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.IDEAS);
    const ids = ConfigRegistry.getLevels().map((level) => level.id);
    expect(ids).toEqual(LEVEL_INDEXES.map((index) => `${IDEAS_LEVEL_ID_PREFIX}${index + 1}`));
    expect(ConfigRegistry.getIdeasBlueprints()).toHaveLength(LEVEL_COUNT);

    const chapters = ConfigRegistry.getActivePackChapters();
    expect(chapters.map((chapter) => chapter.levels.length)).toEqual([CHAPTER_SIZE, CHAPTER_SIZE, CHAPTER_SIZE]);
    expect(chapters.flatMap((chapter) => chapter.levels)).toEqual(ids);
  });

  it('loads through the real load path, leaving the tutorial its own levels', async () => {
    stubFetch();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const ideas = ConfigRegistry.getIdeasLevels();
    expect(ideas).toHaveLength(LEVEL_COUNT);
    expect(ideas[0].id).toBe(`${IDEAS_LEVEL_ID_PREFIX}1`);
    expect(ConfigRegistry.getIdeasChapters()).toHaveLength(3);
    const tutorial = ConfigRegistry.getTutorialLevels();
    expect(tutorial.length).toBeGreaterThan(0);
    expect(tutorial.every((level) => level.id.startsWith(TUTORIAL_LEVEL_ID_PREFIX))).toBe(true);
  });

  it('has a save slot of its own', () => {
    loadTestConfigs();
    const slot = ConfigRegistry.getSaveSlotKey(BUILTIN_PACK_IDS.IDEAS);
    expect(slot).toContain(BUILTIN_PACK_IDS.IDEAS);
    for (const other of [BUILTIN_PACK_IDS.CAMPAIGN, BUILTIN_PACK_IDS.EXCAVATION, BUILTIN_PACK_IDS.CITADEL]) {
      expect(slot).not.toBe(ConfigRegistry.getSaveSlotKey(other));
    }
  });

  it('ignores a pack with a wrong level id prefix, warns, and still loads the game', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bundle = createTestBundle();
    bundle.ideasLevels = { levels: [{ ...bundle.levels.levels[0], id: 'wrong_1' }] };
    bundle.ideasCampaign = { chapters: [{ id: 'c', titleKey: 't', subtitleKey: 's', levels: ['wrong_1'] }] };
    ConfigRegistry.applyConfigs(bundle);
    expect(ConfigRegistry.getAllPacks().map((pack) => pack.id)).not.toContain(BUILTIN_PACK_IDS.IDEAS);
    expect(ConfigRegistry.getIdeasLevels()).toEqual([]);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Ideas pack ignored'));
  });

  it('has no time limit and no chips on any level', () => {
    loadTestConfigs();
    for (const level of ConfigRegistry.getIdeasLevels()) {
      expect(level.timeLimitSeconds, level.id).toBe(0);
      expect(level.chipsRequired, level.id).toBe(0);
    }
  });

  it.each(LEVEL_INDEXES)('validates level index %i with no issue and replays its stored solution to a win', (index) => {
    const level = ideasLevel(index);
    const report = LevelValidator.validate(level);
    expect(report.valid, level.id).toBe(true);
    expect(report.issues, level.id).toEqual([]);
    expect(storedSolutionWins(level), level.id).toBe(true);
  });

  it.each(SEARCHED_INDEXES)(
    'has a shortest win as long as the stored solution of level index %i',
    (index) => {
      const level = ideasLevel(index);
      const stored = decodeActions(level.solution!).length;
      expect(shortestWinWithin(level, stored), level.id).toBe(stored);
    },
    SOLVER_PROOF_TIMEOUT_MS
  );

  it('has at least one entity on every level, each of them listed for a case', () => {
    loadTestConfigs();
    const levels = ConfigRegistry.getIdeasLevels();
    expect(levels).toHaveLength(LEVEL_COUNT);
    levels.forEach((level, index) => {
      expect(level.entities.length, `${level.id} has entities`).toBeGreaterThan(0);
      expect(level.entities.map((entity) => entity.type), level.id).toEqual(
        ideasLevels.levels[index].entities.map((entity) => entity.type)
      );
    });
  });

  it.each(ENTITY_CASES)(
    'needs, on level index %i, entity %i (%s)',
    (index, position) => {
      const level = ideasLevel(index);
      const stored = decodeActions(level.solution!).length;
      const without = structuredClone(level);
      without.entities.splice(position, 1);
      // No win as short as the stored one, or a strictly shorter one: either way the entity changes the puzzle.
      expect(shortestWinWithin(without, stored), `${level.id} without entity ${position}`).not.toBe(stored);
    },
    SOLVER_PROOF_TIMEOUT_MS
  );

  it.each(LENGTH_ONLY_INDEXES)('checks only the stored solution length of level index %i, too costly to search', (index) => {
    const level = ideasLevel(index);
    expect(decodeActions(level.solution!).length, level.id).toBe(TOO_COSTLY_TO_SEARCH[level.id]);
  });

  it('has every title and subtitle in both locales, with unique titles', () => {
    loadTestConfigs();
    const levels = ConfigRegistry.getIdeasLevels();
    const titleKeys = levels.map((level) => level.titleKey!);
    const keys = [
      'app.packs.ideas.label',
      ...ConfigRegistry.getIdeasChapters().flatMap((chapter) => [chapter.titleKey, chapter.subtitleKey]),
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

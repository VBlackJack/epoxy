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
import { EXIT_TILE_ID, GATE_ITEM_ID, THIN_ICE_TILE_ID } from '../core/coreConstants';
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
  OBSERVATORY_LEVEL_ID_PREFIX,
  PLAYTEST_ONLY_PACK_IDS,
  TUTORIAL_LEVEL_ID_PREFIX
} from './constants';
import { ConfigRegistry } from './ConfigRegistry';

const LEVEL_COUNT = 100;
const STAGE_COUNT = 10;
const STAGE_SIZE = 10;

/** The length of every stored solution, in level order, ten per stage: a changed solution shows here. */
const SOLUTION_LENGTHS: readonly number[] = [
  8, 10, 11, 17, 25, 28, 27, 32, 29, 33,
  21, 16, 18, 19, 27, 18, 22, 29, 28, 36,
  12, 17, 24, 22, 24, 24, 29, 35, 31, 41,
  14, 15, 21, 22, 28, 21, 30, 32, 37, 48,
  21, 23, 25, 28, 28, 28, 29, 34, 38, 46,
  22, 27, 30, 28, 27, 30, 37, 39, 43, 46,
  26, 28, 26, 34, 26, 36, 39, 47, 46, 48,
  18, 26, 22, 32, 29, 39, 43, 47, 44, 49,
  15, 18, 20, 32, 29, 32, 31, 44, 36, 47,
  27, 34, 38, 39, 43, 45, 46, 45, 51, 56
];

/** Every level won by lighting the receivers, by level number: those, and only those, have no exit tile. */
const RECEIVER_LEVELS: readonly number[] = [71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 89, 93, 100];

/** Pocket gates lying in each level that has some, by level number. */
const POCKET_GATES: Readonly<Record<number, number>> = {
  81: 1, 82: 1, 83: 1, 84: 1, 85: 2, 86: 1, 87: 1, 88: 1, 89: 1, 90: 2
};

/** The only levels with thin walls, and those walls, by level number. */
const THIN_WALLS: Readonly<Record<number, CompiledLevel['cellEdges']>> = {
  94: [{ x: 6, y: 6, sides: ['W'] }],
  98: [{ x: 5, y: 6, sides: ['N'] }]
};

/**
 * Levels where the validator warns that a laser gate stands on a beam while a lit receiver drives gates. On level 35
 * the gate stands on another beam than the one that lights the receiver. On level 98 the gate is on the beam that
 * lights its own receiver, and the solution lights that receiver with a second beam before it cuts the first. The level
 * stays valid and its stored solution wins; each answers exactly this issue, and a new exception fails the test.
 */
const GATE_ON_BEAM_ISSUE = 'validator.issues.laser_gate_on_beam.label';
const GATE_ON_BEAM_LEVELS: readonly number[] = [35, 98];

/**
 * Levels where a block may cover the pocket gate. The validator warns and keeps the level valid: a warning, not a
 * defect. Each one answers exactly this issue.
 */
const HIDDEN_BY_BLOCK_ISSUE = 'validator.issues.hidden_by_block.label';
const HIDDEN_BY_BLOCK_LEVELS: readonly number[] = [83, 84, 86, 87, 88, 89, 90];

/** Chain pushes of the stored solution, by level number; every level not listed makes none, and none is listed. */
const CHAIN_PUSHES: Readonly<Record<number, number>> = {};

/** Upper bound on ticks of one replay, as in the simulation golden helper. */
const MAX_REPLAY_TICKS = 200000;

/** Entities of every level, one row per stage. */
const ENTITY_COUNTS: readonly number[] = [
  0, 0, 1, 1, 1, 1, 2, 2, 1, 2,
  1, 1, 1, 2, 2, 1, 2, 2, 2, 2,
  1, 1, 1, 2, 1, 1, 1, 1, 2, 3,
  1, 2, 2, 2, 2, 2, 1, 2, 2, 3,
  1, 2, 2, 1, 2, 3, 3, 2, 2, 5,
  1, 2, 2, 1, 2, 2, 2, 2, 2, 3,
  2, 2, 3, 2, 3, 2, 3, 2, 3, 5,
  2, 2, 2, 2, 2, 3, 2, 3, 3, 4,
  0, 1, 1, 1, 1, 1, 2, 2, 1, 2,
  2, 2, 3, 2, 2, 3, 2, 2, 2, 3
];

/**
 * Level numbers cheap enough to search exhaustively in a test (under two seconds each), measured. A stored solution of
 * a level with tanks can hold waits, which count in its length, so those levels are not compared; the list is a sample
 * of levels whose stored solution is a shortest win. The search helper lays a held pocket gate like any other held
 * item, so levels with one are included.
 */
const SEARCHED_LEVELS: readonly number[] = [1, 11, 21, 31, 41, 51, 71, 81, 82, 91];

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

describe('observatory pack (chapter 3 campaign)', () => {
  let levels: CompiledLevel[] = [];

  beforeAll(() => {
    loadTestConfigs();
    levels = ConfigRegistry.getObservatoryLevels();
  });

  afterEach(() => {
    ConfigRegistry.setPlaytestPacksVisible(false);
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.CAMPAIGN);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const levelNumber = (number: number): CompiledLevel => levels[number - 1];

  it('is listed right after the ice field pack, for every player', () => {
    for (const playtest of [false, true]) {
      ConfigRegistry.setPlaytestPacksVisible(playtest);
      const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
      expect(ids[ids.indexOf(BUILTIN_PACK_IDS.ICEFIELD) + 1]).toBe(BUILTIN_PACK_IDS.OBSERVATORY);
    }
    expect(PLAYTEST_ONLY_PACK_IDS).not.toContain(BUILTIN_PACK_IDS.OBSERVATORY);
  });

  it('activates 100 levels across 10 stages of 10, ids and numbers in play order', () => {
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.OBSERVATORY);
    const active = ConfigRegistry.getLevels();
    const ids = active.map((level) => level.id);
    expect(ids).toEqual(LEVEL_NUMBERS.map((number) => `${OBSERVATORY_LEVEL_ID_PREFIX}${number}`));
    expect(active.map((level) => level.number)).toEqual(LEVEL_NUMBERS);
    expect(ConfigRegistry.getObservatoryBlueprints()).toHaveLength(LEVEL_COUNT);

    const chapters = ConfigRegistry.getActivePackChapters();
    expect(chapters.map((chapter) => chapter.levels.length)).toEqual(Array(STAGE_COUNT).fill(STAGE_SIZE));
    expect(chapters.flatMap((chapter) => chapter.levels)).toEqual(ids);
  });

  it('loads through the real load path, leaving the tutorial its own levels', async () => {
    stubFetch();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const loaded = ConfigRegistry.getObservatoryLevels();
    expect(loaded).toHaveLength(LEVEL_COUNT);
    expect(loaded[0].id).toBe(`${OBSERVATORY_LEVEL_ID_PREFIX}1`);
    expect(ConfigRegistry.getObservatoryChapters()).toHaveLength(STAGE_COUNT);
    const tutorial = ConfigRegistry.getTutorialLevels();
    expect(tutorial.length).toBeGreaterThan(0);
    expect(tutorial.every((level) => level.id.startsWith(TUTORIAL_LEVEL_ID_PREFIX))).toBe(true);
  });

  it('loads the game without the observatory files, warns, and offers no observatory pack', async () => {
    stubFetch(['observatory-levels.json', 'observatory-campaign.json']);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
    expect(ids).not.toContain(BUILTIN_PACK_IDS.OBSERVATORY);
    expect(ids).toContain(BUILTIN_PACK_IDS.ICEFIELD);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Observatory pack unavailable'));
    loadTestConfigs();
  });

  it('has a save slot of its own', () => {
    const slot = ConfigRegistry.getSaveSlotKey(BUILTIN_PACK_IDS.OBSERVATORY);
    expect(slot).toContain(BUILTIN_PACK_IDS.OBSERVATORY);
    for (const other of Object.values(BUILTIN_PACK_IDS).filter((id) => id !== BUILTIN_PACK_IDS.OBSERVATORY)) {
      expect(slot).not.toBe(ConfigRegistry.getSaveSlotKey(other));
    }
  });

  it('ignores a pack with a wrong level id prefix, warns, and still loads the game', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bundle = createTestBundle();
    bundle.observatoryLevels = { levels: [{ ...bundle.levels.levels[0], id: 'wrong_1' }] };
    bundle.observatoryCampaign = { chapters: [{ id: 'c', titleKey: 't', subtitleKey: 's', levels: ['wrong_1'] }] };
    ConfigRegistry.applyConfigs(bundle);
    expect(ConfigRegistry.getAllPacks().map((pack) => pack.id)).not.toContain(BUILTIN_PACK_IDS.OBSERVATORY);
    expect(ConfigRegistry.getObservatoryLevels()).toEqual([]);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Observatory pack ignored'));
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
    const earlier = [...ConfigRegistry.getDungeonLevels(), ...ConfigRegistry.getIcefieldLevels()];
    const earlierCodes = new Set(earlier.map((level) => level.password));
    expect(codes.filter((code) => earlierCodes.has(code))).toEqual([]);
  });

  it('has no thin ice, so the pack stays readable without pack format 22', () => {
    const thinIce = levels.filter((level) => level.terrain.flat().includes(THIN_ICE_TILE_ID)).map((level) => level.number);
    expect(thinIce).toEqual([]);
  });

  it('is won by the receivers on the expected levels, which alone have no exit tile', () => {
    const numbers = (keep: (level: CompiledLevel) => boolean): number[] => levels.filter(keep).map((level) => level.number);
    expect(numbers((level) => level.winRule === 'receivers')).toEqual(RECEIVER_LEVELS);
    expect(numbers((level) => !level.terrain.flat().includes(EXIT_TILE_ID))).toEqual(RECEIVER_LEVELS);
  });

  it('keeps the pocket gates of every level that has some', () => {
    const gates = levels.map((level) => [level.number, level.items.flat().filter((id) => id === GATE_ITEM_ID).length]);
    expect(Object.fromEntries(gates.filter(([, count]) => count > 0))).toEqual(POCKET_GATES);
  });

  it('keeps the only thin walls, and has no trap or clone links', () => {
    const walled = levels.filter((level) => (level.cellEdges ?? []).length > 0);
    expect(Object.fromEntries(walled.map((level) => [level.number, level.cellEdges]))).toEqual(THIN_WALLS);
    for (const level of levels) {
      expect(level.trapLinks, level.id).toEqual([]);
      expect(level.cloneLinks, level.id).toEqual([]);
    }
  });

  it('keeps every entity of every level', () => {
    expect(levels.map((level) => level.entities.length)).toEqual(ENTITY_COUNTS);
  });

  it.each(LEVEL_NUMBERS)('validates level %i and replays its stored solution to a win', (number) => {
    const level = levelNumber(number);
    const report = LevelValidator.validate(level);
    const issues: string[] = [];
    if (GATE_ON_BEAM_LEVELS.includes(number)) issues.push(GATE_ON_BEAM_ISSUE);
    if (HIDDEN_BY_BLOCK_LEVELS.includes(number)) issues.push(HIDDEN_BY_BLOCK_ISSUE);
    expect(report.valid, level.id).toBe(true);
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
      'app.packs.observatory.label',
      ...ConfigRegistry.getObservatoryChapters().flatMap((chapter) => [chapter.titleKey, chapter.subtitleKey]),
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
      const earlier = [...ConfigRegistry.getDungeonLevels(), ...ConfigRegistry.getIcefieldLevels()];
      const earlierTitles = new Set(earlier.map((level) => localeText(texts, level.titleKey!)));
      expect(titles.filter((title) => earlierTitles.has(title)), `${locale} titles shared with the earlier chapters`).toEqual([]);
    }
  });
});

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
  WORKS_LEVEL_ID_PREFIX,
  PLAYTEST_ONLY_PACK_IDS,
  TUTORIAL_LEVEL_ID_PREFIX
} from './constants';
import { ConfigRegistry } from './ConfigRegistry';

const LEVEL_COUNT = 100;
const STAGE_COUNT = 10;
const STAGE_SIZE = 10;

/** The length of every stored solution, in level order, ten per stage: a changed solution shows here. */
const SOLUTION_LENGTHS: readonly number[] = [
  9, 15, 17, 21, 19, 23, 26, 26, 28, 29,
  13, 24, 20, 24, 20, 26, 30, 33, 32, 37,
  12, 16, 16, 17, 19, 18, 24, 25, 34, 104,
  14, 11, 16, 18, 20, 23, 22, 26, 28, 28,
  9, 14, 16, 20, 20, 22, 27, 30, 23, 40,
  12, 15, 17, 22, 22, 22, 25, 23, 29, 39,
  15, 14, 17, 27, 24, 24, 22, 25, 27, 40,
  51, 36, 55, 68, 59, 74, 86, 71, 85, 111,
  19, 30, 24, 32, 24, 84, 28, 40, 33, 34,
  24, 70, 25, 25, 83, 30, 32, 111, 98, 126
];

/**
 * Levels won by lighting the receivers, by level number: those, and only those, have no exit tile. Every other level
 * is won by reaching an exit.
 */
const RECEIVER_LEVELS: readonly number[] = [88];

/** Pocket gates lying in each level that has some, by level number. */
const POCKET_GATES: Readonly<Record<number, number>> = {
  94: 2
};

/** The only levels with thin walls, and those walls, by level number. */
const THIN_WALLS: Readonly<Record<number, CompiledLevel['cellEdges']>> = {
  17: [
    { x: 1, y: 2, sides: ['E'] },
    { x: 1, y: 3, sides: ['E'] }
  ],
  33: [
    { x: 5, y: 2, sides: ['N'] }
  ],
  35: [
    { x: 4, y: 2, sides: ['S'] }
  ],
  37: [
    { x: 6, y: 1, sides: ['S'] },
    { x: 5, y: 2, sides: ['N', 'S'] }
  ],
  58: [
    { x: 7, y: 3, sides: ['S'] }
  ],
  61: [
    { x: 4, y: 2, sides: ['N'] },
    { x: 6, y: 2, sides: ['N'] },
    { x: 8, y: 2, sides: ['N'] }
  ],
  86: [
    { x: 3, y: 5, sides: ['N'] },
    { x: 5, y: 5, sides: ['N'] }
  ],
  91: [
    { x: 2, y: 6, sides: ['N'] }
  ],
  97: [
    { x: 4, y: 3, sides: ['N'] }
  ],
  100: [
    { x: 3, y: 5, sides: ['N', 'E', 'W'] }
  ]
};

/** Clone machines of each level that has clone links, by level number. */
const CLONE_MACHINES: Readonly<Record<number, number>> = {
  21: 1, 22: 1, 23: 1, 24: 1, 25: 1, 26: 1, 27: 1, 28: 1, 29: 1, 30: 1,
  36: 1, 38: 1, 40: 1, 45: 1, 48: 1, 50: 1, 60: 1, 61: 1, 62: 1, 63: 1,
  64: 1, 65: 1, 66: 1, 67: 1, 68: 2, 69: 1, 70: 2, 72: 1, 73: 1, 74: 1,
  76: 1, 77: 1, 78: 1, 79: 2, 80: 1, 81: 2, 82: 2, 83: 2, 84: 2, 85: 2,
  86: 2, 87: 2, 88: 2, 89: 2, 90: 3, 91: 1, 92: 2, 93: 1, 94: 1, 95: 1,
  96: 1, 97: 1, 98: 1, 100: 2
};

/** Clone links of each of those levels: more than one button can work the same machine. */
const CLONE_LINKS: Readonly<Record<number, number>> = {
  21: 1, 22: 1, 23: 1, 24: 2, 25: 1, 26: 1, 27: 1, 28: 1, 29: 1, 30: 1,
  36: 1, 38: 2, 40: 1, 45: 1, 48: 1, 50: 1, 60: 1, 61: 3, 62: 2, 63: 1,
  64: 1, 65: 2, 66: 1, 67: 1, 68: 2, 69: 1, 70: 2, 72: 1, 73: 2, 74: 1,
  76: 1, 77: 1, 78: 2, 79: 2, 80: 1, 81: 2, 82: 2, 83: 2, 84: 2, 85: 2,
  86: 2, 87: 2, 88: 2, 89: 2, 90: 3, 91: 1, 92: 3, 93: 1, 94: 1, 95: 1,
  96: 1, 97: 1, 98: 1, 100: 2
};

/** The button action a clone link must start from: the red button. */
const RED_BUTTON_ACTION = 'trigger_cloner';

/** Chain pushes of the stored solution, by level number; every level not listed makes none. */
const CHAIN_PUSHES: Readonly<Record<number, number>> = {
  46: 6, 49: 1, 65: 1
};

/** Upper bound on ticks of one replay, as in the simulation golden helper. */
const MAX_REPLAY_TICKS = 200000;

/** Entities of every level, one row per stage. */
const ENTITY_COUNTS: readonly number[] = [
  0, 1, 1, 2, 1, 2, 2, 2, 2, 2,
  1, 1, 1, 2, 1, 1, 1, 1, 1, 2,
  0, 1, 1, 0, 1, 1, 0, 2, 2, 2,
  1, 1, 2, 2, 2, 1, 2, 0, 2, 0,
  1, 1, 2, 1, 0, 2, 2, 1, 3, 1,
  1, 2, 1, 2, 1, 2, 2, 1, 1, 1,
  0, 0, 1, 0, 1, 2, 2, 1, 2, 0,
  2, 1, 1, 1, 3, 1, 1, 1, 1, 1,
  0, 0, 1, 0, 0, 1, 1, 1, 1, 0,
  1, 2, 0, 0, 2, 1, 0, 2, 3, 3
];

/**
 * Level numbers cheap enough to search exhaustively in a test (under two seconds each), measured. A stored solution of
 * a level with tanks can hold waits, which count in its length, so those levels (30, 71 to 80, 86, 92, 95, 98, 99 and
 * 100) are not compared; the list is a sample of the other levels whose stored solution is a shortest win.
 */
const SEARCHED_LEVELS: readonly number[] = [1, 11, 21, 31, 41, 53, 65, 81, 91, 97];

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

describe('works pack (chapter 4 campaign)', () => {
  let levels: CompiledLevel[] = [];

  beforeAll(() => {
    loadTestConfigs();
    levels = ConfigRegistry.getWorksLevels();
  });

  afterEach(() => {
    ConfigRegistry.setPlaytestPacksVisible(false);
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.CAMPAIGN);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const levelNumber = (number: number): CompiledLevel => levels[number - 1];

  it('is listed right after the observatory pack, for every player', () => {
    for (const playtest of [false, true]) {
      ConfigRegistry.setPlaytestPacksVisible(playtest);
      const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
      expect(ids[ids.indexOf(BUILTIN_PACK_IDS.OBSERVATORY) + 1]).toBe(BUILTIN_PACK_IDS.WORKS);
    }
    expect(PLAYTEST_ONLY_PACK_IDS).not.toContain(BUILTIN_PACK_IDS.WORKS);
  });

  it('activates 100 levels across 10 stages of 10, ids and numbers in play order', () => {
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.WORKS);
    const active = ConfigRegistry.getLevels();
    const ids = active.map((level) => level.id);
    expect(ids).toEqual(LEVEL_NUMBERS.map((number) => `${WORKS_LEVEL_ID_PREFIX}${number}`));
    expect(active.map((level) => level.number)).toEqual(LEVEL_NUMBERS);
    expect(ConfigRegistry.getWorksBlueprints()).toHaveLength(LEVEL_COUNT);

    const chapters = ConfigRegistry.getActivePackChapters();
    expect(chapters.map((chapter) => chapter.levels.length)).toEqual(Array(STAGE_COUNT).fill(STAGE_SIZE));
    expect(chapters.flatMap((chapter) => chapter.levels)).toEqual(ids);
  });

  it('loads through the real load path, leaving the tutorial its own levels', async () => {
    stubFetch();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const loaded = ConfigRegistry.getWorksLevels();
    expect(loaded).toHaveLength(LEVEL_COUNT);
    expect(loaded[0].id).toBe(`${WORKS_LEVEL_ID_PREFIX}1`);
    expect(ConfigRegistry.getWorksChapters()).toHaveLength(STAGE_COUNT);
    const tutorial = ConfigRegistry.getTutorialLevels();
    expect(tutorial.length).toBeGreaterThan(0);
    expect(tutorial.every((level) => level.id.startsWith(TUTORIAL_LEVEL_ID_PREFIX))).toBe(true);
  });

  it('loads the game without the works files, warns, and offers no works pack', async () => {
    stubFetch(['works-levels.json', 'works-campaign.json']);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
    expect(ids).not.toContain(BUILTIN_PACK_IDS.WORKS);
    expect(ids).toContain(BUILTIN_PACK_IDS.OBSERVATORY);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Works pack unavailable'));
    loadTestConfigs();
  });

  it('has a save slot of its own', () => {
    const slot = ConfigRegistry.getSaveSlotKey(BUILTIN_PACK_IDS.WORKS);
    expect(slot).toContain(BUILTIN_PACK_IDS.WORKS);
    for (const other of Object.values(BUILTIN_PACK_IDS).filter((id) => id !== BUILTIN_PACK_IDS.WORKS)) {
      expect(slot).not.toBe(ConfigRegistry.getSaveSlotKey(other));
    }
  });

  it('ignores a pack with a wrong level id prefix, warns, and still loads the game', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bundle = createTestBundle();
    bundle.worksLevels = { levels: [{ ...bundle.levels.levels[0], id: 'wrong_1' }] };
    bundle.worksCampaign = { chapters: [{ id: 'c', titleKey: 't', subtitleKey: 's', levels: ['wrong_1'] }] };
    ConfigRegistry.applyConfigs(bundle);
    expect(ConfigRegistry.getAllPacks().map((pack) => pack.id)).not.toContain(BUILTIN_PACK_IDS.WORKS);
    expect(ConfigRegistry.getWorksLevels()).toEqual([]);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Works pack ignored'));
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
    const earlier = [
      ...ConfigRegistry.getDungeonLevels(),
      ...ConfigRegistry.getIcefieldLevels(),
      ...ConfigRegistry.getObservatoryLevels()
    ];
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

  it('keeps the only thin walls, and has no trap links', () => {
    const walled = levels.filter((level) => (level.cellEdges ?? []).length > 0);
    expect(Object.fromEntries(walled.map((level) => [level.number, level.cellEdges]))).toEqual(THIN_WALLS);
    for (const level of levels) {
      expect(level.trapLinks, level.id).toEqual([]);
    }
  });

  it('keeps the clone machines, every clone link going from a red button to a clone machine', () => {
    const linked = levels.filter((level) => level.cloneLinks.length > 0);
    const tileAt = (level: CompiledLevel, x: number, y: number) => ConfigRegistry.getTile(level.terrain[y][x]);
    const machines = linked.map((level) => [
      level.number,
      level.terrain.flat().filter((id) => ConfigRegistry.getTile(id).isCloneMachine === true).length
    ]);
    expect(Object.fromEntries(machines)).toEqual(CLONE_MACHINES);
    expect(Object.fromEntries(linked.map((level) => [level.number, level.cloneLinks.length]))).toEqual(CLONE_LINKS);
    for (const level of linked) {
      for (const link of level.cloneLinks) {
        expect(tileAt(level, link.buttonX, link.buttonY).buttonAction, level.id).toBe(RED_BUTTON_ACTION);
        expect(tileAt(level, link.clonerX, link.clonerY).isCloneMachine, level.id).toBe(true);
      }
    }
  });

  it('keeps every entity of every level', () => {
    expect(levels.map((level) => level.entities.length)).toEqual(ENTITY_COUNTS);
  });

  // The validator answers no issue at all on this pack, so any warning is a new exception and fails the test.
  it.each(LEVEL_NUMBERS)('validates level %i and replays its stored solution to a win', (number) => {
    const level = levelNumber(number);
    const report = LevelValidator.validate(level);
    expect(report.valid, level.id).toBe(true);
    expect(
      report.issues.map((issue) => issue.i18nKey),
      level.id
    ).toEqual([]);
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
      'app.packs.works.label',
      ...ConfigRegistry.getWorksChapters().flatMap((chapter) => [chapter.titleKey, chapter.subtitleKey]),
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
      const earlier = [
        ...ConfigRegistry.getDungeonLevels(),
        ...ConfigRegistry.getIcefieldLevels(),
        ...ConfigRegistry.getObservatoryLevels()
      ];
      const earlierTitles = new Set(earlier.map((level) => localeText(texts, level.titleKey!)));
      expect(titles.filter((title) => earlierTitles.has(title)), `${locale} titles shared with the earlier chapters`).toEqual([]);
    }
  });
});

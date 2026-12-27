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
  PLAYTEST_ONLY_PACK_IDS,
  TUTORIAL_LEVEL_ID_PREFIX,
  VOLCANO_LEVEL_ID_PREFIX
} from './constants';
import { ConfigRegistry } from './ConfigRegistry';

const LEVEL_COUNT = 100;
const STAGE_COUNT = 10;
const STAGE_SIZE = 10;

/** The length of every stored solution, in level order, ten per stage: a changed solution shows here. */
const SOLUTION_LENGTHS: readonly number[] = [
  13, 17, 16, 19, 65, 20, 26, 86, 28, 114,
  7, 12, 12, 14, 24, 18, 21, 78, 28, 29,
  15, 58, 19, 19, 27, 26, 87, 17, 33, 120,
  41, 43, 63, 60, 69, 83, 81, 90, 75, 90,
  14, 17, 18, 28, 24, 86, 32, 98, 36, 39,
  29, 45, 60, 47, 73, 72, 78, 83, 107, 86,
  77, 38, 51, 77, 68, 77, 87, 93, 102, 118,
  57, 65, 78, 78, 84, 87, 74, 86, 140, 146,
  50, 84, 27, 75, 103, 113, 25, 76, 101, 144,
  53, 20, 53, 21, 92, 25, 99, 28, 32, 35
];

/** Entities of every level, one row per stage. */
const ENTITY_COUNTS: readonly number[] = [
  2, 2, 2, 1, 3, 2, 3, 3, 3, 5,
  1, 1, 1, 1, 2, 2, 2, 3, 2, 3,
  1, 2, 2, 1, 1, 1, 2, 1, 2, 3,
  1, 1, 2, 2, 1, 2, 1, 2, 2, 2,
  1, 1, 1, 1, 2, 2, 1, 2, 2, 2,
  1, 1, 1, 1, 2, 2, 1, 2, 1, 4,
  2, 3, 2, 2, 3, 3, 3, 2, 3, 3,
  2, 3, 2, 2, 3, 2, 1, 3, 3, 3,
  3, 3, 1, 3, 2, 3, 2, 3, 4, 3,
  2, 2, 2, 3, 2, 2, 2, 1, 3, 3
];

/** Levels won by lighting the receivers, by level number: those, and only those, have no exit tile. */
const RECEIVER_LEVELS: readonly number[] = [];

/** The levels each kind of creature lives in, by level number. */
const CREATURE_LEVELS: Readonly<Record<string, readonly number[]>> = {
  bug: [61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 79, 82, 89, 95],
  fireball: [71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 82, 84, 86, 89, 93],
  puppet: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 26, 28, 69, 81, 83, 84, 85, 87, 88, 90, 92, 94, 96, 98, 100],
  skitter: [51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 86],
  tank: [5, 8, 10, 18, 22, 27, 30, 46, 48, 90],
  teeth: [31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 55, 58, 60, 81, 85, 88, 90, 91, 97]
};

/** The levels each item lies in, by level number (pocket gates are counted apart). */
const ITEM_LEVELS: Readonly<Record<string, readonly number[]>> = {
  bomb: [20, 33, 56, 58, 61, 67, 69, 77, 79],
  boots_fire: [41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 87, 94]
};

/** Pocket gates lying in each level that has some, by level number. */
const POCKET_GATES: Readonly<Record<number, number>> = {};

/** The levels with thin ice, by level number. */
const THIN_ICE_LEVELS: readonly number[] = [63];

/** The only levels with thin walls, and those walls, by level number. */
const THIN_WALLS: Readonly<Record<number, CompiledLevel['cellEdges']>> = {
  25: [
    { x: 3, y: 3, sides: ['S'] }
  ],
  27: [
    { x: 5, y: 4, sides: ['W'] }
  ],
  31: [
    { x: 7, y: 2, sides: ['S'] }
  ],
  32: [
    { x: 2, y: 2, sides: ['N', 'W'] },
    { x: 3, y: 2, sides: ['N'] },
    { x: 4, y: 2, sides: ['N', 'S'] },
    { x: 5, y: 2, sides: ['N', 'E'] },
    { x: 2, y: 3, sides: ['S', 'W'] },
    { x: 4, y: 3, sides: ['S'] },
    { x: 5, y: 3, sides: ['E', 'S'] }
  ],
  33: [
    { x: 6, y: 2, sides: ['N'] },
    { x: 7, y: 2, sides: ['N'] },
    { x: 8, y: 2, sides: ['N'] },
    { x: 8, y: 3, sides: ['S'] }
  ],
  34: [
    { x: 3, y: 3, sides: ['N', 'W'] },
    { x: 4, y: 3, sides: ['N'] },
    { x: 5, y: 3, sides: ['N'] },
    { x: 6, y: 3, sides: ['N'] }
  ],
  35: [
    { x: 2, y: 3, sides: ['W'] },
    { x: 3, y: 3, sides: ['E'] },
    { x: 2, y: 4, sides: ['W'] },
    { x: 3, y: 4, sides: ['E'] },
    { x: 2, y: 5, sides: ['S', 'W'] }
  ],
  36: [
    { x: 2, y: 2, sides: ['N', 'S', 'W'] },
    { x: 3, y: 2, sides: ['N'] },
    { x: 4, y: 2, sides: ['N'] },
    { x: 5, y: 2, sides: ['N', 'E'] },
    { x: 5, y: 3, sides: ['E'] },
    { x: 4, y: 4, sides: ['S'] },
    { x: 5, y: 4, sides: ['E', 'S'] }
  ],
  37: [
    { x: 3, y: 2, sides: ['N'] },
    { x: 4, y: 2, sides: ['N'] },
    { x: 5, y: 2, sides: ['N', 'E'] },
    { x: 6, y: 2, sides: ['E'] },
    { x: 6, y: 3, sides: ['E'] },
    { x: 4, y: 4, sides: ['S'] },
    { x: 5, y: 4, sides: ['S'] }
  ],
  38: [
    { x: 5, y: 4, sides: ['N'] },
    { x: 6, y: 4, sides: ['N', 'E'] },
    { x: 5, y: 5, sides: ['E', 'S'] },
    { x: 6, y: 5, sides: ['E'] },
    { x: 5, y: 6, sides: ['S'] },
    { x: 6, y: 6, sides: ['E', 'S'] }
  ],
  39: [
    { x: 2, y: 7, sides: ['S'] }
  ],
  40: [
    { x: 5, y: 1, sides: ['W'] },
    { x: 5, y: 2, sides: ['N', 'S'] },
    { x: 6, y: 2, sides: ['N', 'E'] },
    { x: 6, y: 3, sides: ['E'] },
    { x: 3, y: 4, sides: ['S'] },
    { x: 4, y: 4, sides: ['S'] },
    { x: 5, y: 4, sides: ['S'] },
    { x: 6, y: 4, sides: ['E', 'S'] }
  ],
  51: [
    { x: 2, y: 1, sides: ['S'] },
    { x: 4, y: 3, sides: ['E'] },
    { x: 4, y: 4, sides: ['E'] }
  ],
  52: [
    { x: 5, y: 1, sides: ['S'] },
    { x: 6, y: 2, sides: ['W'] },
    { x: 4, y: 3, sides: ['S'] },
    { x: 5, y: 3, sides: ['S'] },
    { x: 6, y: 3, sides: ['W'] }
  ],
  53: [
    { x: 3, y: 2, sides: ['N'] },
    { x: 4, y: 2, sides: ['N'] },
    { x: 5, y: 2, sides: ['N', 'E'] },
    { x: 5, y: 3, sides: ['E'] },
    { x: 3, y: 4, sides: ['S'] }
  ],
  54: [
    { x: 2, y: 2, sides: ['N', 'W'] },
    { x: 3, y: 2, sides: ['N'] },
    { x: 4, y: 2, sides: ['N', 'E'] },
    { x: 6, y: 2, sides: ['W'] },
    { x: 2, y: 3, sides: ['S', 'W'] },
    { x: 3, y: 3, sides: ['S'] },
    { x: 4, y: 3, sides: ['E', 'S'] },
    { x: 6, y: 3, sides: ['S', 'W'] }
  ],
  55: [
    { x: 2, y: 1, sides: ['W'] },
    { x: 4, y: 1, sides: ['E'] },
    { x: 2, y: 2, sides: ['S', 'W'] },
    { x: 4, y: 2, sides: ['E', 'S'] },
    { x: 2, y: 4, sides: ['N', 'W'] },
    { x: 3, y: 4, sides: ['N'] },
    { x: 4, y: 4, sides: ['N', 'E'] },
    { x: 2, y: 5, sides: ['S', 'W'] },
    { x: 3, y: 5, sides: ['S'] },
    { x: 4, y: 5, sides: ['E', 'S'] }
  ],
  56: [
    { x: 2, y: 3, sides: ['E', 'S'] },
    { x: 7, y: 3, sides: ['W'] }
  ],
  58: [
    { x: 2, y: 2, sides: ['N', 'W'] },
    { x: 3, y: 2, sides: ['N'] },
    { x: 5, y: 2, sides: ['N', 'S'] },
    { x: 6, y: 2, sides: ['N', 'E'] },
    { x: 2, y: 3, sides: ['S', 'W'] },
    { x: 3, y: 3, sides: ['S'] },
    { x: 4, y: 3, sides: ['S'] },
    { x: 5, y: 3, sides: ['S'] },
    { x: 6, y: 3, sides: ['E', 'S'] }
  ],
  60: [
    { x: 4, y: 1, sides: ['S'] }
  ],
  61: [
    { x: 2, y: 5, sides: ['N'] }
  ],
  63: [
    { x: 1, y: 6, sides: ['E'] }
  ],
  64: [
    { x: 5, y: 6, sides: ['S'] }
  ],
  66: [
    { x: 3, y: 7, sides: ['E'] }
  ],
  68: [
    { x: 2, y: 4, sides: ['S'] },
    { x: 4, y: 4, sides: ['N', 'E'] }
  ],
  69: [
    { x: 3, y: 6, sides: ['N'] }
  ],
  77: [
    { x: 2, y: 7, sides: ['N'] }
  ],
  78: [
    { x: 6, y: 7, sides: ['S'] }
  ],
  85: [
    { x: 2, y: 5, sides: ['N', 'W'] },
    { x: 3, y: 5, sides: ['N'] },
    { x: 4, y: 5, sides: ['N'] },
    { x: 5, y: 5, sides: ['N', 'E'] },
    { x: 2, y: 6, sides: ['W'] },
    { x: 5, y: 6, sides: ['E'] },
    { x: 2, y: 7, sides: ['S', 'W'] },
    { x: 3, y: 7, sides: ['S'] },
    { x: 4, y: 7, sides: ['S'] }
  ],
  88: [
    { x: 4, y: 3, sides: ['S'] }
  ],
  90: [
    { x: 5, y: 2, sides: ['N', 'W'] },
    { x: 6, y: 2, sides: ['N'] },
    { x: 5, y: 3, sides: ['W'] },
    { x: 5, y: 4, sides: ['W'] },
    { x: 5, y: 5, sides: ['W'] },
    { x: 4, y: 6, sides: ['N'] }
  ],
  95: [
    { x: 3, y: 2, sides: ['N'] },
    { x: 2, y: 5, sides: ['E'] },
    { x: 4, y: 5, sides: ['N'] }
  ]
};

/** Clone machines of each level that has clone links, by level number. */
const CLONE_MACHINES: Readonly<Record<number, number>> = {
  59: 1, 70: 1, 76: 1, 98: 1, 99: 1
};

/** Clone links of each of those levels. */
const CLONE_LINKS: Readonly<Record<number, number>> = {
  59: 1, 70: 1, 76: 1, 98: 1, 99: 1
};

/** Trap links of each level that has some, by level number. */
const TRAP_LINKS: Readonly<Record<number, number>> = {};

/** Levels the validator warns about with validator.issues.hidden_by_block.label. */
const HIDDEN_BY_BLOCK_LEVELS: readonly number[] = [41, 42, 43, 44, 45, 46, 49, 50];

/** Chain pushes of the stored solution, by level number; every level not listed makes none. */
const CHAIN_PUSHES: Readonly<Record<number, number>> = {
  1: 1, 7: 1, 78: 2, 99: 1
};

/**
 * A sample of levels whose stored solution is a shortest win, confirmed by a search cheap enough for a test (under two
 * seconds each), measured. The search plays moves, waits and item drops, and the waits of a stored solution count in its
 * length. Stages 4, 6, 7 and 8 have no sample: the searches tried there either found a shorter win than the stored
 * solution or ran too long, and the longest solutions were not searched.
 */
const SEARCHED_LEVELS: readonly number[] = [6, 9, 19, 20, 25, 26, 42, 47, 83, 98];

/** The button action a clone link must start from: the red button. */
const RED_BUTTON_ACTION = 'trigger_cloner';

/** The button action a trap link must start from: the brown button. */
const BROWN_BUTTON_ACTION = 'hold_trap';

/**
 * A block may be pushed over the fire boots. The validator warns and keeps the level valid: a warning, not a defect.
 * It reads fire as a cell the pusher can stand on, so it also warns where play forbids the push: on level 41 the only
 * push toward the boots starts from fire, which the player cannot stand on without the boots already picked up.
 */
const HIDDEN_BY_BLOCK_ISSUE = 'validator.issues.hidden_by_block.label';

/**
 * Levels the validator reports as invalid although their stored solution wins: its static walk cannot see what opens
 * the way. Each one answers exactly this issue; a new exception fails the test.
 * - 70: a beetle goes through a hold door the player keeps open from its plate, presses the red button that sends ice
 *   blocks onto the fire, then the green button that opens the toggle wall, both on the way to the exit. The walk never
 *   lets a creature or a block through a closed hold door.
 * - 77: a fireball let out through a hold door crosses the dirt the player has cleared and blows up the bomb in the
 *   way. The walk moves creatures once, on the board as loaded: neither the door nor the dirt is open to them.
 * - 86: a fireball let out through a hold door crosses the fire and presses the green button behind it (the same
 *   closed door stops the walk).
 * - 93: a fireball let out through a hold door takes a teleporter to reach the green button. The walk neither lets it
 *   through the door nor carries creatures through teleporters.
 * - 98: the second plate of a hold door is held by a cloned puppet. The walk counts cloned blocks as plate holders,
 *   never cloned creatures.
 * - 100: the puppet pushes an ice block into the fire, from a room the player never enters. The walk only counts the
 *   blocks the player can reach.
 */
const VALIDATOR_LIMIT_ISSUE = 'validator.issues.unreachable_exit.label';
const VALIDATOR_LIMIT_LEVELS: readonly number[] = [70, 77, 86, 93, 98, 100];

/** Upper bound on ticks of one replay, as in the simulation golden helper. */
const MAX_REPLAY_TICKS = 200000;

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

describe('volcano pack (chapter 5 campaign)', () => {
  let levels: CompiledLevel[] = [];

  beforeAll(() => {
    loadTestConfigs();
    levels = ConfigRegistry.getVolcanoLevels();
  });

  afterEach(() => {
    ConfigRegistry.setPlaytestPacksVisible(false);
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.CAMPAIGN);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const levelNumber = (number: number): CompiledLevel => levels[number - 1];

  it('is listed right after the works pack, for every player', () => {
    for (const playtest of [false, true]) {
      ConfigRegistry.setPlaytestPacksVisible(playtest);
      const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
      expect(ids[ids.indexOf(BUILTIN_PACK_IDS.WORKS) + 1]).toBe(BUILTIN_PACK_IDS.VOLCANO);
    }
    expect(PLAYTEST_ONLY_PACK_IDS).not.toContain(BUILTIN_PACK_IDS.VOLCANO);
  });

  it('activates 100 levels across 10 stages of 10, ids and numbers in play order', () => {
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.VOLCANO);
    const active = ConfigRegistry.getLevels();
    const ids = active.map((level) => level.id);
    expect(ids).toEqual(LEVEL_NUMBERS.map((number) => `${VOLCANO_LEVEL_ID_PREFIX}${number}`));
    expect(active.map((level) => level.number)).toEqual(LEVEL_NUMBERS);
    expect(ConfigRegistry.getVolcanoBlueprints()).toHaveLength(LEVEL_COUNT);

    const chapters = ConfigRegistry.getActivePackChapters();
    expect(chapters.map((chapter) => chapter.levels.length)).toEqual(Array(STAGE_COUNT).fill(STAGE_SIZE));
    expect(chapters.flatMap((chapter) => chapter.levels)).toEqual(ids);
  });

  it('loads through the real load path, leaving the tutorial its own levels', async () => {
    stubFetch();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const loaded = ConfigRegistry.getVolcanoLevels();
    expect(loaded).toHaveLength(LEVEL_COUNT);
    expect(loaded[0].id).toBe(`${VOLCANO_LEVEL_ID_PREFIX}1`);
    expect(ConfigRegistry.getVolcanoChapters()).toHaveLength(STAGE_COUNT);
    const tutorial = ConfigRegistry.getTutorialLevels();
    expect(tutorial.length).toBeGreaterThan(0);
    expect(tutorial.every((level) => level.id.startsWith(TUTORIAL_LEVEL_ID_PREFIX))).toBe(true);
  });

  it('loads the game without the volcano files, warns, and offers no volcano pack', async () => {
    stubFetch(['volcano-levels.json', 'volcano-campaign.json']);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
    expect(ids).not.toContain(BUILTIN_PACK_IDS.VOLCANO);
    expect(ids).toContain(BUILTIN_PACK_IDS.WORKS);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Volcano pack unavailable'));
    loadTestConfigs();
  });

  it('has a save slot of its own', () => {
    const slot = ConfigRegistry.getSaveSlotKey(BUILTIN_PACK_IDS.VOLCANO);
    expect(slot).toContain(BUILTIN_PACK_IDS.VOLCANO);
    for (const other of Object.values(BUILTIN_PACK_IDS).filter((id) => id !== BUILTIN_PACK_IDS.VOLCANO)) {
      expect(slot).not.toBe(ConfigRegistry.getSaveSlotKey(other));
    }
  });

  it('ignores a pack with a wrong level id prefix, warns, and still loads the game', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bundle = createTestBundle();
    bundle.volcanoLevels = { levels: [{ ...bundle.levels.levels[0], id: 'wrong_1' }] };
    bundle.volcanoCampaign = { chapters: [{ id: 'c', titleKey: 't', subtitleKey: 's', levels: ['wrong_1'] }] };
    ConfigRegistry.applyConfigs(bundle);
    expect(ConfigRegistry.getAllPacks().map((pack) => pack.id)).not.toContain(BUILTIN_PACK_IDS.VOLCANO);
    expect(ConfigRegistry.getVolcanoLevels()).toEqual([]);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Volcano pack ignored'));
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
      ...ConfigRegistry.getObservatoryLevels(),
      ...ConfigRegistry.getWorksLevels()
    ];
    const earlierCodes = new Set(earlier.map((level) => level.password));
    expect(codes.filter((code) => earlierCodes.has(code))).toEqual([]);
  });

  it('keeps thin ice on the expected levels only', () => {
    const thinIce = levels.filter((level) => level.terrain.flat().includes(THIN_ICE_TILE_ID)).map((level) => level.number);
    expect(thinIce).toEqual(THIN_ICE_LEVELS);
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

  it('keeps the only thin walls', () => {
    const walled = levels.filter((level) => (level.cellEdges ?? []).length > 0);
    expect(Object.fromEntries(walled.map((level) => [level.number, level.cellEdges]))).toEqual(THIN_WALLS);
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

  it('keeps the trap links, every one going from a brown button to a trap', () => {
    const linked = levels.filter((level) => level.trapLinks.length > 0);
    const tileAt = (level: CompiledLevel, x: number, y: number) => ConfigRegistry.getTile(level.terrain[y][x]);
    expect(Object.fromEntries(linked.map((level) => [level.number, level.trapLinks.length]))).toEqual(TRAP_LINKS);
    for (const level of linked) {
      for (const link of level.trapLinks) {
        expect(tileAt(level, link.buttonX, link.buttonY).buttonAction, level.id).toBe(BROWN_BUTTON_ACTION);
        expect(tileAt(level, link.trapX, link.trapY).isTrap, level.id).toBe(true);
      }
    }
  });

  it('keeps every entity of every level', () => {
    expect(levels.map((level) => level.entities.length)).toEqual(ENTITY_COUNTS);
  });

  it('keeps each kind of creature on its levels', () => {
    const found: Record<string, number[]> = {};
    for (const level of levels) {
      for (const { type } of level.entities) {
        if (ConfigRegistry.getEntityDef(type)?.kind !== 'monster') continue;
        const numbers = (found[type] ??= []);
        if (!numbers.includes(level.number)) numbers.push(level.number);
      }
    }
    expect(found).toEqual(CREATURE_LEVELS);
  });

  it('keeps the items on their levels', () => {
    const found: Record<string, number[]> = {};
    for (const level of levels) {
      for (const id of level.items.flat()) {
        if (id === null || id === GATE_ITEM_ID) continue;
        const numbers = (found[id] ??= []);
        if (!numbers.includes(level.number)) numbers.push(level.number);
      }
    }
    expect(found).toEqual(ITEM_LEVELS);
  });

  // Only the issues explained with their constants above are expected; any other issue is a new exception and fails.
  it.each(LEVEL_NUMBERS)('validates level %i and replays its stored solution to a win', (number) => {
    const level = levelNumber(number);
    const report = LevelValidator.validate(level);
    const limited = VALIDATOR_LIMIT_LEVELS.includes(number);
    expect(report.valid, level.id).toBe(!limited);
    const expected = [
      ...(limited ? [VALIDATOR_LIMIT_ISSUE] : []),
      ...(HIDDEN_BY_BLOCK_LEVELS.includes(number) ? [HIDDEN_BY_BLOCK_ISSUE] : [])
    ];
    expect(
      report.issues.map((issue) => issue.i18nKey).sort(),
      level.id
    ).toEqual(expected.sort());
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
      'app.packs.volcano.label',
      ...ConfigRegistry.getVolcanoChapters().flatMap((chapter) => [chapter.titleKey, chapter.subtitleKey]),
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
        ...ConfigRegistry.getObservatoryLevels(),
        ...ConfigRegistry.getWorksLevels()
      ];
      const earlierTitles = new Set(earlier.map((level) => localeText(texts, level.titleKey!)));
      expect(titles.filter((title) => earlierTitles.has(title)), `${locale} titles shared with the earlier chapters`).toEqual([]);
    }
  });
});

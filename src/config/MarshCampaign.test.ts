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
  MARSH_LEVEL_ID_PREFIX
} from './constants';
import { ConfigRegistry } from './ConfigRegistry';

const LEVEL_COUNT = 100;
const STAGE_COUNT = 10;
const STAGE_SIZE = 10;

/** The length of every stored solution, in level order, ten per stage: a changed solution shows here. */
const SOLUTION_LENGTHS: readonly number[] = [
  19, 21, 63, 27, 31, 31, 24, 99, 28, 45,
  11, 16, 15, 15, 65, 27, 29, 26, 27, 36,
  47, 60, 90, 62, 107, 62, 90, 81, 126, 132,
  47, 54, 23, 78, 99, 92, 90, 83, 87, 117,
  14, 14, 15, 19, 74, 20, 27, 19, 29, 41,
  80, 63, 71, 98, 74, 81, 81, 90, 141, 167,
  26, 61, 20, 90, 28, 21, 74, 32, 27, 114,
  56, 101, 75, 66, 84, 125, 101, 110, 104, 147,
  75, 101, 119, 69, 126, 95, 120, 105, 127, 131,
  86, 113, 93, 34, 92, 114, 90, 106, 131, 150
];

/** Entities of every level, one row per stage. */
const ENTITY_COUNTS: readonly number[] = [
  3, 1, 3, 2, 3, 2, 2, 3, 1, 3,
  1, 2, 1, 2, 2, 2, 1, 1, 2, 2,
  2, 2, 3, 3, 2, 3, 3, 4, 3, 3,
  1, 2, 1, 2, 2, 1, 3, 3, 3, 2,
  0, 1, 1, 1, 2, 2, 3, 1, 1, 2,
  2, 3, 2, 2, 2, 2, 2, 3, 3, 3,
  2, 1, 2, 2, 2, 1, 2, 2, 1, 2,
  1, 2, 2, 2, 3, 3, 2, 3, 4, 4,
  3, 2, 3, 3, 3, 3, 3, 3, 3, 4,
  2, 2, 3, 1, 2, 3, 3, 3, 4, 2
];

/** Levels won by lighting the receivers, by level number: those, and only those, have no exit tile. */
const RECEIVER_LEVELS: readonly number[] = [];

/** The levels each kind of creature lives in, by level number. */
const CREATURE_LEVELS: Readonly<Record<string, readonly number[]>> = {
  bug: [76],
  fireball: [96],
  glider: [21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 34, 36, 38, 39, 40, 45, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 64, 67, 70, 78, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 95, 96, 98, 100],
  paramecium: [71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 84, 90, 97, 99, 100],
  puppet: [4, 33, 81],
  tank: [3, 8, 15, 24, 26, 28, 35, 38, 52, 59, 62, 87, 97, 98],
  teeth: [37]
};

/** The levels each item lies in, by level number (pocket gates are counted apart). */
const ITEM_LEVELS: Readonly<Record<string, readonly number[]>> = {
  bomb: [23, 64, 76, 77, 90],
  boots_water: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 41, 42, 43, 44, 46, 47, 48, 49, 50, 63, 65, 66, 67, 68, 69, 70, 74, 82, 94]
};

/** Pocket gates lying in each level that has some, by level number. */
const POCKET_GATES: Readonly<Record<number, number>> = {
  98: 2
};

/** The levels with thin ice, by level number. */
const THIN_ICE_LEVELS: readonly number[] = [];

/** The only levels with thin walls, and those walls, by level number. */
const THIN_WALLS: Readonly<Record<number, CompiledLevel['cellEdges']>> = {
  23: [
    { x: 3, y: 3, sides: ['W'] }
  ],
  28: [
    { x: 5, y: 6, sides: ['N'] }
  ],
  29: [
    { x: 6, y: 5, sides: ['N'] },
    { x: 7, y: 5, sides: ['N'] },
    { x: 9, y: 5, sides: ['N'] },
    { x: 10, y: 5, sides: ['N'] },
    { x: 11, y: 5, sides: ['N', 'E'] },
    { x: 11, y: 6, sides: ['E'] },
    { x: 10, y: 8, sides: ['S'] },
    { x: 11, y: 9, sides: ['E'] }
  ],
  30: [
    { x: 4, y: 4, sides: ['E', 'W'] }
  ],
  31: [
    { x: 2, y: 2, sides: ['E'] }
  ],
  32: [
    { x: 4, y: 2, sides: ['N'] },
    { x: 4, y: 3, sides: ['E'] },
    { x: 6, y: 3, sides: ['S'] }
  ],
  35: [
    { x: 3, y: 3, sides: ['N'] },
    { x: 4, y: 3, sides: ['N'] }
  ],
  37: [
    { x: 6, y: 2, sides: ['E'] }
  ],
  38: [
    { x: 3, y: 3, sides: ['S'] },
    { x: 5, y: 4, sides: ['N', 'S'] }
  ],
  40: [
    { x: 3, y: 2, sides: ['E'] }
  ],
  45: [
    { x: 7, y: 3, sides: ['N'] }
  ],
  46: [
    { x: 4, y: 3, sides: ['N'] }
  ],
  50: [
    { x: 3, y: 2, sides: ['S'] }
  ],
  51: [
    { x: 3, y: 3, sides: ['N', 'E'] },
    { x: 6, y: 3, sides: ['N', 'E'] },
    { x: 3, y: 4, sides: ['E'] },
    { x: 6, y: 4, sides: ['E'] }
  ],
  53: [
    { x: 2, y: 5, sides: ['N'] },
    { x: 3, y: 5, sides: ['N'] }
  ],
  54: [
    { x: 5, y: 2, sides: ['N'] },
    { x: 5, y: 5, sides: ['E', 'S', 'W'] }
  ],
  55: [
    { x: 5, y: 4, sides: ['S'] },
    { x: 6, y: 4, sides: ['S'] },
    { x: 7, y: 4, sides: ['S'] }
  ],
  56: [
    { x: 5, y: 4, sides: ['E', 'S', 'W'] }
  ],
  57: [
    { x: 4, y: 3, sides: ['S'] },
    { x: 8, y: 3, sides: ['S'] },
    { x: 9, y: 4, sides: ['E'] }
  ],
  58: [
    { x: 7, y: 2, sides: ['S'] }
  ],
  59: [
    { x: 4, y: 1, sides: ['E'] },
    { x: 4, y: 2, sides: ['E'] }
  ],
  60: [
    { x: 6, y: 1, sides: ['E'] },
    { x: 6, y: 2, sides: ['E'] },
    { x: 3, y: 6, sides: ['E'] },
    { x: 5, y: 6, sides: ['W'] },
    { x: 2, y: 7, sides: ['N', 'W'] },
    { x: 6, y: 7, sides: ['N', 'E'] }
  ],
  61: [
    { x: 1, y: 2, sides: ['E'] },
    { x: 1, y: 3, sides: ['E'] }
  ],
  64: [
    { x: 4, y: 3, sides: ['W'] },
    { x: 4, y: 5, sides: ['W'] }
  ],
  65: [
    { x: 2, y: 4, sides: ['N'] }
  ],
  71: [
    { x: 5, y: 5, sides: ['S'] }
  ],
  72: [
    { x: 3, y: 2, sides: ['N'] },
    { x: 4, y: 2, sides: ['N'] },
    { x: 5, y: 2, sides: ['N'] }
  ],
  74: [
    { x: 6, y: 3, sides: ['E', 'S'] },
    { x: 6, y: 6, sides: ['E'] }
  ],
  75: [
    { x: 7, y: 2, sides: ['N'] },
    { x: 7, y: 4, sides: ['S'] }
  ],
  76: [
    { x: 4, y: 1, sides: ['W'] },
    { x: 3, y: 2, sides: ['W'] },
    { x: 6, y: 4, sides: ['E', 'W'] }
  ],
  77: [
    { x: 4, y: 5, sides: ['S'] }
  ],
  78: [
    { x: 6, y: 2, sides: ['N'] },
    { x: 7, y: 2, sides: ['N'] },
    { x: 9, y: 2, sides: ['N'] },
    { x: 10, y: 2, sides: ['N', 'E'] }
  ],
  79: [
    { x: 5, y: 2, sides: ['N'] },
    { x: 6, y: 2, sides: ['N'] }
  ],
  80: [
    { x: 3, y: 2, sides: ['N'] },
    { x: 4, y: 2, sides: ['N'] },
    { x: 5, y: 2, sides: ['N'] },
    { x: 7, y: 2, sides: ['N'] },
    { x: 8, y: 2, sides: ['N'] },
    { x: 9, y: 2, sides: ['N'] }
  ],
  81: [
    { x: 1, y: 2, sides: ['S'] },
    { x: 4, y: 2, sides: ['S'] },
    { x: 5, y: 2, sides: ['S'] },
    { x: 6, y: 2, sides: ['S'] },
    { x: 7, y: 2, sides: ['S'] }
  ],
  87: [
    { x: 5, y: 7, sides: ['W'] }
  ],
  88: [
    { x: 5, y: 7, sides: ['E'] }
  ],
  90: [
    { x: 7, y: 1, sides: ['S'] },
    { x: 3, y: 2, sides: ['N', 'S'] },
    { x: 5, y: 2, sides: ['N'] }
  ],
  92: [
    { x: 5, y: 2, sides: ['E'] }
  ],
  93: [
    { x: 3, y: 4, sides: ['E'] },
    { x: 7, y: 4, sides: ['N', 'E', 'W'] },
    { x: 3, y: 5, sides: ['E'] },
    { x: 7, y: 5, sides: ['E', 'W'] },
    { x: 4, y: 7, sides: ['E'] },
    { x: 4, y: 8, sides: ['E'] }
  ],
  95: [
    { x: 5, y: 4, sides: ['E'] }
  ],
  96: [
    { x: 3, y: 4, sides: ['N', 'S'] }
  ],
  97: [
    { x: 4, y: 2, sides: ['N'] },
    { x: 5, y: 2, sides: ['N'] }
  ],
  98: [
    { x: 9, y: 7, sides: ['N'] }
  ],
  99: [
    { x: 8, y: 3, sides: ['W'] },
    { x: 7, y: 4, sides: ['N'] },
    { x: 5, y: 5, sides: ['N', 'E', 'W'] }
  ],
  100: [
    { x: 2, y: 8, sides: ['W'] }
  ]
};

/** Clone machines of each level that has clone links, by level number. */
const CLONE_MACHINES: Readonly<Record<number, number>> = {
  9: 1, 25: 1, 29: 1, 34: 1, 62: 2, 89: 1, 95: 1, 100: 1
};

/** Clone links of each of those levels. */
const CLONE_LINKS: Readonly<Record<number, number>> = {
  9: 1, 25: 1, 29: 1, 34: 1, 62: 2, 89: 1, 95: 2, 100: 1
};

/** Trap links of each level that has some, by level number. */
const TRAP_LINKS: Readonly<Record<number, number>> = {
  27: 1, 53: 2, 56: 1, 93: 2
};

/** Levels the validator warns about with validator.issues.hidden_by_block.label. */
const HIDDEN_BY_BLOCK_LEVELS: readonly number[] = [13, 14, 16, 18, 19, 42, 46, 47, 63, 65, 66, 67, 69, 70, 82, 94, 98];

/** Chain pushes of the stored solution, by level number; every level not listed makes none. */
const CHAIN_PUSHES: Readonly<Record<number, number>> = {
  79: 2
};

/**
 * A sample of levels whose stored solution is a shortest win, confirmed by a search cheap enough for a test (under two
 * seconds each), measured. The search plays moves, waits and item drops, and the waits of a stored solution count in its
 * length. Stages 3, 6, 8, 9 and 10 have no sample: the searches tried there either found a shorter win than the stored
 * solution or ran too long.
 */
const SEARCHED_LEVELS: readonly number[] = [1, 4, 9, 12, 14, 33, 43, 44, 48, 61];

/** The button action a clone link must start from: the red button. */
const RED_BUTTON_ACTION = 'trigger_cloner';

/** The button action a trap link must start from: the brown button. */
const BROWN_BUTTON_ACTION = 'hold_trap';

/** A block may be pushed over the flippers. The validator warns and keeps the level valid: a warning, not a defect. */
const HIDDEN_BY_BLOCK_ISSUE = 'validator.issues.hidden_by_block.label';

/**
 * A trap with no brown button is never sprung: whatever steps in stays. The validator says so as information and keeps
 * the level valid; on these levels it is meant.
 */
const UNSPRUNG_TRAP_ISSUE = 'validator.issues.trap_no_button.label';
const UNSPRUNG_TRAP_LEVELS: readonly number[] = [55, 87, 89, 98, 100];

/**
 * A hold door placed closed while its plate is already weighed down opens as the level starts. The validator warns and
 * keeps going; level 84 is built that way, with the sleeping paramecium on the red plate.
 */
const HOLD_DOOR_START_ISSUE = 'validator.issues.hold_door_wrong_start.label';
const HOLD_DOOR_START_LEVELS: readonly number[] = [84];

/**
 * Levels the validator reports as invalid although their stored solution wins: its static walk cannot see what opens
 * the way. Each one answers this issue; a new exception fails the test.
 * - 31: the swimmer starts shut in by the turtle the player crosses, and leaves only once that turtle has sunk, on its
 *   way to the green button that opens the toggle wall. The walk moves creatures once, on the board as loaded, where
 *   the turtle still floats.
 * - 84: the paramecium leaves its plate once woken, a hold door falls and turns the swimmer toward the orange button.
 *   The walk never lets a creature through a closed hold door, nor follows a door that shuts again.
 * - 91: the swimmer goes through a hold door, held open by a block on its plate, to reach the green button. The walk
 *   never lets a creature through a closed hold door.
 * - 100: the paramecium goes through a hold door to press the green button (the same closed door stops the walk).
 */
const VALIDATOR_LIMIT_ISSUE = 'validator.issues.unreachable_exit.label';
const VALIDATOR_LIMIT_LEVELS: readonly number[] = [31, 84, 91, 100];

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

describe('marsh pack (chapter 6 campaign)', () => {
  let levels: CompiledLevel[] = [];

  beforeAll(() => {
    loadTestConfigs();
    levels = ConfigRegistry.getMarshLevels();
  });

  afterEach(() => {
    ConfigRegistry.setPlaytestPacksVisible(false);
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.CAMPAIGN);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const levelNumber = (number: number): CompiledLevel => levels[number - 1];

  it('is listed right after the volcano pack, for every player', () => {
    for (const playtest of [false, true]) {
      ConfigRegistry.setPlaytestPacksVisible(playtest);
      const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
      expect(ids[ids.indexOf(BUILTIN_PACK_IDS.VOLCANO) + 1]).toBe(BUILTIN_PACK_IDS.MARSH);
    }
    expect(PLAYTEST_ONLY_PACK_IDS).not.toContain(BUILTIN_PACK_IDS.MARSH);
  });

  it('activates 100 levels across 10 stages of 10, ids and numbers in play order', () => {
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.MARSH);
    const active = ConfigRegistry.getLevels();
    const ids = active.map((level) => level.id);
    expect(ids).toEqual(LEVEL_NUMBERS.map((number) => `${MARSH_LEVEL_ID_PREFIX}${number}`));
    expect(active.map((level) => level.number)).toEqual(LEVEL_NUMBERS);
    expect(ConfigRegistry.getMarshBlueprints()).toHaveLength(LEVEL_COUNT);

    const chapters = ConfigRegistry.getActivePackChapters();
    expect(chapters.map((chapter) => chapter.levels.length)).toEqual(Array(STAGE_COUNT).fill(STAGE_SIZE));
    expect(chapters.flatMap((chapter) => chapter.levels)).toEqual(ids);
  });

  it('loads through the real load path, leaving the tutorial its own levels', async () => {
    stubFetch();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const loaded = ConfigRegistry.getMarshLevels();
    expect(loaded).toHaveLength(LEVEL_COUNT);
    expect(loaded[0].id).toBe(`${MARSH_LEVEL_ID_PREFIX}1`);
    expect(ConfigRegistry.getMarshChapters()).toHaveLength(STAGE_COUNT);
    const tutorial = ConfigRegistry.getTutorialLevels();
    expect(tutorial.length).toBeGreaterThan(0);
    expect(tutorial.every((level) => level.id.startsWith(TUTORIAL_LEVEL_ID_PREFIX))).toBe(true);
  });

  it('loads the game without the marsh files, warns, and offers no marsh pack', async () => {
    stubFetch(['marsh-levels.json', 'marsh-campaign.json']);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
    expect(ids).not.toContain(BUILTIN_PACK_IDS.MARSH);
    expect(ids).toContain(BUILTIN_PACK_IDS.VOLCANO);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Marsh pack unavailable'));
    loadTestConfigs();
  });

  it('has a save slot of its own', () => {
    const slot = ConfigRegistry.getSaveSlotKey(BUILTIN_PACK_IDS.MARSH);
    expect(slot).toContain(BUILTIN_PACK_IDS.MARSH);
    for (const other of Object.values(BUILTIN_PACK_IDS).filter((id) => id !== BUILTIN_PACK_IDS.MARSH)) {
      expect(slot).not.toBe(ConfigRegistry.getSaveSlotKey(other));
    }
  });

  it('ignores a pack with a wrong level id prefix, warns, and still loads the game', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bundle = createTestBundle();
    bundle.marshLevels = { levels: [{ ...bundle.levels.levels[0], id: 'wrong_1' }] };
    bundle.marshCampaign = { chapters: [{ id: 'c', titleKey: 't', subtitleKey: 's', levels: ['wrong_1'] }] };
    ConfigRegistry.applyConfigs(bundle);
    expect(ConfigRegistry.getAllPacks().map((pack) => pack.id)).not.toContain(BUILTIN_PACK_IDS.MARSH);
    expect(ConfigRegistry.getMarshLevels()).toEqual([]);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Marsh pack ignored'));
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
      ...ConfigRegistry.getWorksLevels(),
      ...ConfigRegistry.getVolcanoLevels()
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
      ...(HIDDEN_BY_BLOCK_LEVELS.includes(number) ? [HIDDEN_BY_BLOCK_ISSUE] : []),
      ...(UNSPRUNG_TRAP_LEVELS.includes(number) ? [UNSPRUNG_TRAP_ISSUE] : []),
      ...(HOLD_DOOR_START_LEVELS.includes(number) ? [HOLD_DOOR_START_ISSUE] : [])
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
      'app.packs.marsh.label',
      ...ConfigRegistry.getMarshChapters().flatMap((chapter) => [chapter.titleKey, chapter.subtitleKey]),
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
        ...ConfigRegistry.getWorksLevels(),
        ...ConfigRegistry.getVolcanoLevels()
      ];
      const earlierTitles = new Set(earlier.map((level) => localeText(texts, level.titleKey!)));
      expect(titles.filter((title) => earlierTitles.has(title)), `${locale} titles shared with the earlier chapters`).toEqual([]);
    }
  });
});

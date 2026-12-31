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
import { thumbnailPaletteKey } from '../ui/levelThumbnail';
import { applyTimedMove, collectDueMoves } from '../ui/replaySchedule';
import {
  BUILTIN_PACK_IDS,
  DEFAULT_LEVEL_PASSWORD,
  PLAYTEST_ONLY_PACK_IDS,
  TUTORIAL_LEVEL_ID_PREFIX,
  LABORATORY_LEVEL_ID_PREFIX
} from './constants';
import { ConfigRegistry } from './ConfigRegistry';

const STAGE_COUNT = 10;
const STAGE_SIZE = 10;
const LEVEL_COUNT = STAGE_COUNT * STAGE_SIZE;

// Everything below is measured from the shipped levels, by level number: a changed level shows here.

const SOLUTION_LENGTHS: readonly number[] = [
  11, 23, 17, 18, 23, 35, 27, 37, 36, 48, 16, 22, 28, 23, 28, 36, 34, 37, 38, 46, 14, 26, 26, 32, 30, 32,
  86, 32, 33, 48, 14, 22, 23, 27, 77, 26, 84, 33, 37, 46, 14, 22, 22, 28, 95, 34, 105, 34, 34, 138, 28, 49,
  57, 72, 76, 88, 100, 89, 106, 131, 16, 25, 23, 26, 26, 28, 36, 31, 36, 44, 24, 30, 35, 33, 34, 32, 33, 52,
  43, 59, 16, 22, 22, 27, 24, 31, 32, 43, 39, 39, 40, 50, 146, 47, 51, 168, 57, 59, 178, 58
];

const ENTITY_COUNTS: readonly number[] = [
  1, 1, 1, 1, 2, 1, 1, 1, 2, 2, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3, 2, 2, 2, 1, 2, 2, 3, 3, 2, 2, 0, 2, 1, 0, 1,
  1, 1, 0, 2, 0, 0, 0, 0, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 2, 2, 3, 0, 0, 1, 1, 1, 0, 1, 0, 0, 1,
  2, 1, 4, 3, 3, 2, 2, 4, 2, 6, 1, 1, 2, 2, 3, 1, 1, 3, 1, 3, 2, 2, 1, 1, 0, 2, 2, 2, 2, 2
];

const CHIPS_REQUIRED: readonly number[] = [
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 4, 5, 3, 5, 3,
  5, 4, 5, 5, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 3, 0, 3, 0, 0, 0, 4, 2
];

const CHAIN_PUSHES: Readonly<Record<string, unknown>> = {};

const RECEIVER_LEVELS: readonly number[] = [];

const NO_EXIT_LEVELS: readonly number[] = [];

const THIN_ICE_LEVELS: readonly number[] = [];

const TERRAIN_LEVELS: Readonly<Record<string, unknown>> = {
  button_green: [31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 82, 86, 93, 95, 99, 100],
  dirt: [41, 42, 43, 44, 45, 46, 48, 49, 50, 93],
  exit: [
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28,
    29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54,
    55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80,
    81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100
  ],
  fire: [87],
  force_e: [36],
  gravel: [41, 42, 43, 49],
  hold_door_blue_closed: [15, 21, 23, 25, 26, 27, 28, 29, 30, 61, 62, 66, 67, 69, 70, 97, 100],
  hold_door_red_closed: [
    1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 23, 24, 25, 26, 27, 28, 29, 30,
    45, 47, 50, 53, 54, 55, 56, 58, 59, 60, 61, 62, 64, 65, 66, 67, 68, 69, 70, 72, 76, 77, 79, 80, 81, 83,
    84, 87, 89, 90, 91, 92, 94, 96, 97, 98
  ],
  hold_door_red_open: [35, 99],
  ice: [19, 41, 42, 43, 44, 46, 48, 49, 50, 55, 58, 89, 95],
  pressure_plate_blue: [15, 21, 23, 25, 26, 27, 28, 29, 30, 61, 62, 66, 67, 69, 70, 97, 100],
  pressure_plate_red: [
    1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 23, 24, 25, 26, 27, 28, 29, 30,
    35, 45, 47, 50, 53, 54, 55, 56, 58, 59, 60, 61, 62, 64, 65, 66, 67, 68, 69, 70, 76, 77, 79, 80, 81, 83,
    84, 87, 89, 90, 91, 92, 94, 96, 97, 98, 99
  ],
  recessed_wall: [
    6, 7, 8, 11, 13, 14, 15, 18, 20, 33, 34, 35, 37, 38, 39, 40, 42, 43, 44, 45, 46, 47, 48, 49, 50, 62, 63,
    64, 65, 66, 67, 68, 69, 70, 86, 93, 95, 97, 100
  ],
  signal_gate_not: [72],
  signal_plate: [72],
  socket: [24, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 68, 82, 86, 93, 95, 99, 100],
  thief: [17, 20],
  toggle_wall_closed: [38],
  toggle_wall_open: [38],
  transmogrifier: [41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 81, 89, 93, 95, 100],
  water: [
    1, 2, 3, 4, 6, 8, 10, 12, 14, 20, 22, 23, 28, 30, 44, 45, 47, 48, 50, 57, 63, 70, 73, 78, 80, 91, 92,
    97, 98, 100
  ]
};

const ITEM_LEVELS: Readonly<Record<string, unknown>> = {
  bomb: [4, 8, 65, 91],
  boots_fire: [87],
  boots_pull: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 84, 87, 88, 89, 90, 91],
  charge: [71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 88, 92],
  chip: [24, 68],
  green_bomb: [31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 82, 86, 93, 95, 99, 100],
  green_chip: [31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 82, 86, 93, 95, 99, 100]
};

const ENTITY_LEVELS: Readonly<Record<string, unknown>> = {
  color_block_blue: [21, 23, 26, 28, 30],
  color_block_red: [21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 98],
  dirt_block: [
    5, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 25, 27, 29, 32, 33, 36, 39, 44, 46, 47, 48, 49, 50,
    56, 57, 63, 64, 67, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92,
    94, 97, 98, 99, 100
  ],
  lurker_dormant: [53, 96],
  mirror_chip: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 65, 81, 82, 84, 85, 90, 91, 97, 100],
  skitter: [50],
  tank: [27, 35, 51, 52, 54, 55, 56, 57, 58, 59, 60, 99],
  teeth: [37, 45, 47, 93],
  turret_fixed: [51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 83, 85, 90, 96]
};

const POCKET_GATES: Readonly<Record<string, unknown>> = {};

const FACINGS: Readonly<Record<string, unknown>> = {
  27: ['tank@5,2:E'],
  35: ['tank@1,7:E'],
  51: ['turret_fixed@5,2:N', 'tank@1,2:W'],
  52: ['turret_fixed@5,2:E', 'tank@1,2:W'],
  53: ['turret_fixed@5,3:W', 'lurker_dormant@2,3:E'],
  54: ['turret_fixed@2,3:N', 'tank@6,4:N'],
  55: ['tank@2,1:N'],
  56: ['turret_fixed@2,4:E', 'tank@2,2:W'],
  57: ['turret_fixed@3,3:W', 'tank@2,5:W'],
  59: ['turret_fixed@5,4:N', 'tank@1,3:N'],
  60: ['tank@5,2:E'],
  90: ['turret_fixed@3,2:E'],
  99: ['tank@3,2:E']
};

const PLAYER_STARTS: readonly string[] = [
  '1,5:S:chip', '6,5:S:chip', '5,2:S:chip', '6,6:S:chip', '5,2:S:chip', '7,5:S:chip', '2,1:S:chip',
  '1,4:S:chip', '2,5:S:chip', '7,2:S:chip', '1,4:S:chip', '3,5:S:chip', '2,3:S:chip', '1,1:S:chip',
  '1,2:S:chip', '2,1:S:chip', '4,2:S:chip', '3,4:S:chip', '3,2:S:chip', '5,5:S:chip', '3,1:S:chip',
  '1,1:S:chip', '2,2:S:chip', '2,1:S:chip', '1,6:S:chip', '1,2:S:chip', '6,4:S:chip', '3,3:S:chip',
  '2,7:S:chip', '2,4:S:chip', '3,1:S:chip', '3,2:S:chip', '1,3:S:chip', '4,4:S:chip', '1,2:S:chip',
  '1,2:S:chip', '1,1:S:chip', '1,1:S:chip', '5,1:S:chip', '2,1:S:chip', '2,1:S:chip', '4,1:S:chip',
  '3,3:S:chip', '2,5:S:chip', '2,1:S:chip', '4,5:S:chip', '4,1:S:chip', '1,1:S:chip', '4,4:S:chip',
  '1,3:S:chip', '5,3:S:chip', '4,1:S:chip', '6,3:S:chip', '2,4:S:chip', '7,2:S:chip', '6,2:S:chip',
  '4,1:S:chip', '6,1:S:chip', '1,5:S:chip', '1,1:S:chip', '1,3:S:chip', '1,2:S:chip', '6,4:S:chip',
  '1,4:S:chip', '5,2:S:chip', '1,1:S:chip', '4,4:S:chip', '4,1:S:chip', '7,4:S:chip', '1,3:S:chip',
  '1,1:S:chip', '2,1:S:chip', '1,1:S:chip', '3,5:S:chip', '4,2:S:chip', '5,3:S:chip', '1,1:S:chip',
  '1,2:S:chip', '6,4:S:chip', '1,1:S:chip', '1,3:S:chip', '2,2:S:chip', '1,2:S:chip', '4,1:S:chip',
  '2,2:S:chip', '3,4:S:chip', '1,2:S:chip', '5,3:S:chip', '3,2:S:chip', '3,1:S:chip', '2,5:S:chip',
  '3,4:S:chip', '8,3:S:chip', '2,3:S:chip', '1,2:S:chip', '8,1:S:chip', '4,3:S:chip', '2,4:S:chip',
  '9,2:S:chip', '1,1:S:chip'
];

const EXTRA_PLAYERS: Readonly<Record<string, unknown>> = {
  61: ['2,2:S:chip'],
  62: ['2,4:S:chip'],
  63: ['4,2:S:chip'],
  64: ['2,3:S:chip'],
  65: ['7,3:S:chip'],
  66: ['1,3:S:chip'],
  67: ['2,4:S:chip'],
  68: ['3,1:S:chip'],
  69: ['7,3:S:chip'],
  70: ['1,4:S:chip'],
  83: ['5,3:S:chip'],
  86: ['4,1:S:chip'],
  92: ['2,1:S:chip'],
  94: ['3,1:S:chip'],
  97: ['3,4:S:chip']
};

const THIN_WALLS: Readonly<Record<string, unknown>> = { 92: ['2,1:S', '3,1:S', '4,1:S'] };

const RAIL_TRACKS: Readonly<Record<string, unknown>> = {};

const CLONE_LINKS: Readonly<Record<string, unknown>> = {};

const TRAP_LINKS: Readonly<Record<string, unknown>> = {};

const WIRES: Readonly<Record<string, unknown>> = { 72: ['3,3>7,2:', '7,2>5,1:'] };

const TWO_PLAYER_LIMITS: Readonly<Record<string, unknown>> = { unreachable_chips: [68], unreachable_exit: [61, 68, 69] };

const HIDDEN_BY_BLOCK_LEVELS: readonly number[] = [14, 24, 32, 33, 36, 39, 71, 74, 75, 77, 78, 79, 80, 88, 90, 99];

const SEARCHED_LEVELS: readonly number[] = [1, 11, 21, 31, 41, 72, 81, 95];

/** The button action a trap link must start from: the brown button. */
const BROWN_BUTTON_ACTION = 'hold_trap';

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

describe('laboratory pack (chapter 9 campaign)', () => {
  let levels: CompiledLevel[] = [];

  beforeAll(() => {
    loadTestConfigs();
    levels = ConfigRegistry.getLaboratoryLevels();
  });

  afterEach(() => {
    ConfigRegistry.setPlaytestPacksVisible(false);
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.CAMPAIGN);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const levelNumber = (number: number): CompiledLevel => levels[number - 1];

  it('is listed right after the power pack, for every player', () => {
    for (const playtest of [false, true]) {
      ConfigRegistry.setPlaytestPacksVisible(playtest);
      const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
      expect(ids[ids.indexOf(BUILTIN_PACK_IDS.POWER) + 1]).toBe(BUILTIN_PACK_IDS.LABORATORY);
    }
    expect(PLAYTEST_ONLY_PACK_IDS).not.toContain(BUILTIN_PACK_IDS.LABORATORY);
  });

  it('activates 100 levels across 10 stages of 10, ids and numbers in play order', () => {
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.LABORATORY);
    const active = ConfigRegistry.getLevels();
    const ids = active.map((level) => level.id);
    expect(ids).toEqual(LEVEL_NUMBERS.map((number) => `${LABORATORY_LEVEL_ID_PREFIX}${number}`));
    expect(active.map((level) => level.number)).toEqual(LEVEL_NUMBERS);
    expect(ConfigRegistry.getLaboratoryBlueprints()).toHaveLength(LEVEL_COUNT);

    const chapters = ConfigRegistry.getActivePackChapters();
    expect(chapters.map((chapter) => chapter.levels.length)).toEqual(Array(STAGE_COUNT).fill(STAGE_SIZE));
    expect(chapters.flatMap((chapter) => chapter.levels)).toEqual(ids);
  });

  it('loads through the real load path, leaving the tutorial its own levels', async () => {
    stubFetch();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const loaded = ConfigRegistry.getLaboratoryLevels();
    expect(loaded).toHaveLength(LEVEL_COUNT);
    expect(loaded[0].id).toBe(`${LABORATORY_LEVEL_ID_PREFIX}1`);
    expect(ConfigRegistry.getLaboratoryChapters()).toHaveLength(STAGE_COUNT);
    const tutorial = ConfigRegistry.getTutorialLevels();
    expect(tutorial.length).toBeGreaterThan(0);
    expect(tutorial.every((level) => level.id.startsWith(TUTORIAL_LEVEL_ID_PREFIX))).toBe(true);
  });

  it('loads the game without the laboratory files, warns, and offers no laboratory pack', async () => {
    stubFetch(['laboratory-levels.json', 'laboratory-campaign.json']);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
    expect(ids).not.toContain(BUILTIN_PACK_IDS.LABORATORY);
    expect(ids).toContain(BUILTIN_PACK_IDS.POWER);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Laboratory pack unavailable'));
    loadTestConfigs();
  });

  it('has a save slot of its own', () => {
    const slot = ConfigRegistry.getSaveSlotKey(BUILTIN_PACK_IDS.LABORATORY);
    expect(slot).toContain(BUILTIN_PACK_IDS.LABORATORY);
    for (const other of Object.values(BUILTIN_PACK_IDS).filter((id) => id !== BUILTIN_PACK_IDS.LABORATORY)) {
      expect(slot).not.toBe(ConfigRegistry.getSaveSlotKey(other));
    }
  });

  it('ignores a pack with a wrong level id prefix, warns, and still loads the game', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bundle = createTestBundle();
    bundle.laboratoryLevels = { levels: [{ ...bundle.levels.levels[0], id: 'wrong_1' }] };
    bundle.laboratoryCampaign = { chapters: [{ id: 'c', titleKey: 't', subtitleKey: 's', levels: ['wrong_1'] }] };
    ConfigRegistry.applyConfigs(bundle);
    expect(ConfigRegistry.getAllPacks().map((pack) => pack.id)).not.toContain(BUILTIN_PACK_IDS.LABORATORY);
    expect(ConfigRegistry.getLaboratoryLevels()).toEqual([]);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Laboratory pack ignored'));
    loadTestConfigs();
  });

  const byNumber = <T>(value: (level: CompiledLevel) => T | undefined): Record<number, T> =>
    Object.fromEntries(
      levels.map((level) => [level.number, value(level)] as const).filter((entry): entry is readonly [number, T] => entry[1] !== undefined)
    );
  const levelsBy = (keys: (level: CompiledLevel) => string[]): Record<string, number[]> => {
    const found: Record<string, number[]> = {};
    for (const level of levels) for (const key of new Set(keys(level))) (found[key] ??= []).push(level.number);
    return found;
  };
  const list = <T>(values: T[]): T[] | undefined => (values.length > 0 ? values : undefined);
  const count = (value: number): number | undefined => value || undefined;
  const numbers = (keep: (level: CompiledLevel) => boolean) => levels.filter(keep).map((level) => level.number);

  it('has no time limit on any level, and asks for the expected chips', () => {
    expect(levels).toHaveLength(LEVEL_COUNT);
    for (const level of levels) expect(level.timeLimitSeconds, level.id).toBe(0);
    expect(levels.map((level) => level.chipsRequired)).toEqual(CHIPS_REQUIRED);
  });

  it('has a level code of its own on every level', () => {
    const codes = levels.map((level) => level.password);
    for (const code of codes) {
      expect(code).toMatch(/^[A-Z0-9]{4}$/);
      expect(code).not.toBe(DEFAULT_LEVEL_PASSWORD);
    }
    expect(new Set(codes).size).toBe(LEVEL_COUNT);
    const earlierCodes = new Set([ConfigRegistry.getDungeonLevels(), ConfigRegistry.getIcefieldLevels(), ConfigRegistry.getObservatoryLevels(), ConfigRegistry.getWorksLevels(), ConfigRegistry.getVolcanoLevels(), ConfigRegistry.getMarshLevels(), ConfigRegistry.getStationLevels(), ConfigRegistry.getPowerLevels()].flat().map((level) => level.password));
    expect(codes.filter((code) => earlierCodes.has(code))).toEqual([]);
  });

  it('keeps the players: start, facing and character of each one', () => {
    const starts = levels.map(
      (level) => `${level.playerStart.x},${level.playerStart.y}:${level.playerStart.dir}:${level.character ?? 'chip'}`
    );
    expect(starts).toEqual(PLAYER_STARTS);
    const extra = byNumber((level) => list((level.extraPlayers ?? []).map((p) => `${p.x},${p.y}:${p.dir}:${p.character}`)));
    expect(extra).toEqual(EXTRA_PLAYERS);
  });

  it('keeps the special terrain, the items and the entities on their levels', () => {
    expect(levelsBy((level) => level.terrain.flat().filter((id) => id !== 'floor' && id !== 'wall'))).toEqual(TERRAIN_LEVELS);
    const items = levelsBy((level) => level.items.flat().flatMap((id) => (id === null || id === GATE_ITEM_ID ? [] : [id])));
    expect(items).toEqual(ITEM_LEVELS);
    expect(byNumber((level) => count(level.items.flat().filter((id) => id === GATE_ITEM_ID).length))).toEqual(POCKET_GATES);
    expect(levels.map((level) => level.entities.length)).toEqual(ENTITY_COUNTS);
    expect(levelsBy((level) => level.entities.map((entity) => entity.type))).toEqual(ENTITY_LEVELS);
    const facings = byNumber((level) =>
      list(level.entities.filter((e) => e.dir !== 'S').map((e) => `${e.type}@${e.x},${e.y}:${e.dir}`))
    );
    expect(facings).toEqual(FACINGS);
  });

  it('keeps the win rules, the exits and the thin ice', () => {
    expect(numbers((level) => level.winRule === 'receivers')).toEqual(RECEIVER_LEVELS);
    expect(numbers((level) => !level.terrain.flat().includes(EXIT_TILE_ID))).toEqual(NO_EXIT_LEVELS);
    expect(numbers((level) => level.terrain.flat().includes(THIN_ICE_TILE_ID))).toEqual(THIN_ICE_LEVELS);
  });

  it('keeps the thin walls, the tracks, the wires and the links', () => {
    const walls = byNumber((level) => list((level.cellEdges ?? []).map((c) => `${c.x},${c.y}:${c.sides.join('+')}`)));
    expect(walls).toEqual(THIN_WALLS);
    expect(byNumber((level) => list((level.railTracks ?? []).map((c) => `${c.x},${c.y}:${c.mask}`)))).toEqual(RAIL_TRACKS);
    const wires = byNumber((level) =>
      list((level.signalLinks ?? []).map((l) => `${l.fromX},${l.fromY}>${l.toX},${l.toY}:${l.port ?? ''}`).sort())
    );
    expect(wires).toEqual(WIRES);
    expect(byNumber((level) => count(level.cloneLinks.length))).toEqual(CLONE_LINKS);
    expect(byNumber((level) => count(level.trapLinks.length))).toEqual(TRAP_LINKS);
    for (const level of levels) {
      for (const link of level.trapLinks) {
        expect(ConfigRegistry.getTile(level.terrain[link.buttonY][link.buttonX]).buttonAction, level.id).toBe(BROWN_BUTTON_ACTION);
        expect(ConfigRegistry.getTile(level.terrain[link.trapY][link.trapX]).isTrap, level.id).toBe(true);
      }
    }
  });

  /*
   * Only the issues explained here are expected; any other issue is a new exception and fails.
   * - unreachable_chips, unreachable_exit: boards with two players. The static walk does not follow the second player;
   *   the win of the stored solution is the proof.
   * - hidden_by_block: a pushable block can be moved over an item, which it then hides; a warning, and the stored
   *   solution still wins.
   */
  it.each(LEVEL_NUMBERS)('validates level %i and replays its stored solution to a win', (number) => {
    const level = levelNumber(number);
    const report = LevelValidator.validate(level);
    const twoPlayer = TWO_PLAYER_LIMITS as Record<string, readonly number[]>;
    const expected = [
      ...Object.keys(twoPlayer).flatMap((name) => twoPlayer[name].filter((n) => n === number).map(() => name)),
      ...HIDDEN_BY_BLOCK_LEVELS.filter((n) => n === number).map(() => 'hidden_by_block')
    ];
    const found = report.issues.map((issue) => issue.i18nKey.replace('validator.issues.', '').replace('.label', ''));
    expect(found.sort(), level.id).toEqual(expected.sort());
    if (!report.valid) expect((level.extraPlayers ?? []).length > 0, level.id).toBe(true);
    expect(storedSolutionWins(level), level.id).toBe(true);
  });

  it('makes exactly the expected chain pushes while winning, on every level', () => {
    const chainPushes = levels.map((level) => {
      const replay = replayStoredSolution(level);
      expect(replay.won, level.id).toBe(true);
      return replay.chainPushes;
    });
    const expected = CHAIN_PUSHES as Record<number, number>;
    expect(chainPushes).toEqual(LEVEL_NUMBERS.map((number) => expected[number] ?? 0));
  });

  it('keeps the length of every stored solution', () => {
    expect(levels.map((level) => decodeActions(level.solution!).length)).toEqual(SOLUTION_LENGTHS);
  });

  // A sample of levels whose stored solution is a shortest win, one per stage where a search cheap enough confirms it.
  it.each(SEARCHED_LEVELS)(
    'has a shortest win as long as the stored solution of level %i',
    (number) => {
      const level = levelNumber(number);
      const stored = decodeActions(level.solution!).length;
      expect(shortestWinWithin(level, stored), level.id).toBe(stored);
    },
    SOLVER_PROOF_TIMEOUT_MS
  );

  it('draws every tile of every level in the thumbnails', () => {
    const tiles = levels.flatMap((level) => [...level.terrain.flat(), ...level.items.flat().flatMap((id) => id ?? [])]);
    expect([...new Set(tiles)].filter((id) => !thumbnailPaletteKey(id))).toEqual([]);
  });

  it('has every title and subtitle in both locales, with unique level titles', () => {
    const titleKeys = levels.map((level) => level.titleKey!);
    const keys = [
      'app.packs.laboratory.label',
      ...ConfigRegistry.getLaboratoryChapters().flatMap((chapter) => [chapter.titleKey, chapter.subtitleKey]),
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
      const earlierTitles = new Set([ConfigRegistry.getDungeonLevels(), ConfigRegistry.getIcefieldLevels(), ConfigRegistry.getObservatoryLevels(), ConfigRegistry.getWorksLevels(), ConfigRegistry.getVolcanoLevels(), ConfigRegistry.getMarshLevels(), ConfigRegistry.getStationLevels(), ConfigRegistry.getPowerLevels()].flat().map((level) => localeText(texts, level.titleKey!)));
      expect(titles.filter((title) => earlierTitles.has(title)), `${locale} titles shared with the earlier chapters`).toEqual([]);
    }
  });
});

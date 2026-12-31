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
  DIRECTION_VECTORS,
  PLAYTEST_ONLY_PACK_IDS,
  TUTORIAL_LEVEL_ID_PREFIX,
  TREASURE_LEVEL_ID_PREFIX
} from './constants';
import { ConfigRegistry } from './ConfigRegistry';

const STAGE_COUNT = 10;
const STAGE_SIZE = 10;
const LEVEL_COUNT = STAGE_COUNT * STAGE_SIZE;

// Everything below is measured from the shipped levels, by level number: a changed level shows here.

const SOLUTION_LENGTHS: readonly number[] = [
  16, 15, 18, 18, 17, 18, 20, 21, 25, 30, 17, 19, 21, 22, 24, 26, 27, 28, 28, 30, 54, 68, 57, 74, 83, 86,
  92, 95, 98, 111, 20, 22, 21, 22, 25, 71, 89, 31, 96, 38, 20, 24, 20, 28, 28, 29, 96, 36, 37, 43, 22, 21,
  26, 30, 29, 31, 36, 37, 123, 40, 18, 23, 24, 25, 25, 26, 98, 33, 37, 38, 57, 66, 60, 73, 75, 96, 98, 99,
  114, 120, 92, 33, 33, 33, 95, 35, 110, 122, 38, 140, 134, 170, 45, 55, 53, 182, 54, 177, 212, 171
];

const ENTITY_COUNTS: readonly number[] = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 1, 2, 2, 2, 3, 2, 2, 3, 1, 1, 2, 1, 2, 2, 1, 2, 2, 2, 0, 0, 0, 0, 0,
  1, 1, 0, 1, 0, 1, 2, 2, 2, 2, 2, 3, 2, 2, 3, 1, 1, 1, 2, 1, 2, 2, 1, 2, 2, 0, 0, 0, 0, 0, 2, 1, 2, 1, 0,
  1, 1, 1, 2, 2, 1, 3, 2, 2, 1, 2, 1, 0, 0, 1, 1, 1, 0, 2, 3, 4, 3, 2, 2, 2, 1, 0, 2, 1, 3
];

const CHIPS_REQUIRED: readonly number[] = [
  2, 3, 3, 3, 4, 5, 3, 4, 4, 4, 4, 4, 4, 3, 3, 4, 3, 4, 4, 6, 2, 3, 2, 3, 3, 2, 3, 2, 2, 3, 2, 2, 2, 2, 3,
  2, 3, 3, 3, 5, 2, 2, 2, 3, 3, 2, 2, 2, 3, 6, 2, 2, 2, 3, 2, 3, 3, 2, 2, 4, 3, 4, 4, 4, 4, 3, 5, 3, 2, 7,
  3, 3, 4, 2, 3, 2, 3, 3, 2, 4, 3, 3, 3, 3, 3, 4, 3, 5, 5, 4, 5, 6, 6, 6, 6, 6, 8, 7, 9, 6
];

const CHAIN_PUSHES: Readonly<Record<string, unknown>> = { 17: 2, 43: 2 };

const RECEIVER_LEVELS: readonly number[] = [];

const NO_EXIT_LEVELS: readonly number[] = [];

const THIN_ICE_LEVELS: readonly number[] = [24];

const TERRAIN_LEVELS: Readonly<Record<string, unknown>> = {
  button_blue: [21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 47, 59, 81, 87, 90, 91, 92, 96, 98, 99, 100],
  button_gray: [61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 90, 95],
  button_gray_area: [31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 97],
  button_green: [7, 87],
  button_red: [84],
  clone_machine: [34, 84, 88],
  exit: [
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28,
    29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54,
    55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80,
    81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100
  ],
  force_e: [84],
  force_n: [4],
  force_s: [4],
  force_w: [84],
  hold_door_blue_closed: [90, 91, 92, 96, 100],
  hold_door_green_open: [96],
  hold_door_red_closed: [
    18, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 47, 59, 74, 76, 80, 82, 84, 85, 87, 88, 89, 91, 92, 96, 98,
    99, 100
  ],
  hold_door_red_open: [90],
  hold_door_yellow_closed: [96],
  ice: [82],
  laser_emitter_e: [16, 51, 52, 55, 60, 94],
  laser_emitter_s: [54, 56, 57],
  laser_emitter_w: [53, 58, 59],
  laser_gate_red_closed: [56, 57, 60],
  laser_gate_red_open: [16, 51, 52, 53, 55, 58, 59, 94],
  laser_receiver_red: [16, 51, 52, 53, 55, 56, 57, 58, 59, 60, 94],
  pressure_plate_blue: [90, 91, 92, 96, 100],
  pressure_plate_green: [96],
  pressure_plate_red: [
    18, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 47, 59, 74, 76, 80, 82, 84, 85, 87, 88, 89, 90, 91, 92, 96,
    98, 99, 100
  ],
  pressure_plate_yellow: [96],
  rail_ew: [87],
  rail_ns: [87],
  rail_switch_a: [87],
  recessed_wall: [
    1, 2, 3, 4, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 30, 31,
    32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 52, 53, 54, 55, 56, 57, 58, 60, 61, 62, 63, 64, 65, 67, 69, 70,
    71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 88, 89, 91, 94, 95, 97, 98, 99
  ],
  shot_launcher_e: [37, 71, 73, 74, 75, 76, 79, 80, 99],
  shot_launcher_w: [72, 77, 78, 80, 88],
  signal_button: [88],
  signal_gate_or: [76, 80],
  signal_plate: [71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 99],
  socket: [
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28,
    29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54,
    55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80,
    81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100
  ],
  swivel_door_ne: [32],
  swivel_door_se: [38],
  swivel_door_sw: [38, 40],
  teleport_red: [83],
  thin_ice: [24],
  toggle_wall_closed: [7, 31, 33, 35, 36, 37, 38, 39, 40, 97],
  toggle_wall_open: [32, 33, 35, 36, 37, 38, 39, 40, 97],
  turtle: [5, 6, 8, 10, 44, 45, 47, 48, 49, 50, 86, 93],
  water: [
    9, 12, 19, 20, 21, 26, 29, 34, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 52, 54, 55, 56, 57, 59, 66, 68,
    69, 77, 79, 86, 87, 91, 93, 95, 100
  ]
};

const ITEM_LEVELS: Readonly<Record<string, unknown>> = {
  bomb: [61, 62, 63, 64, 65, 66, 68, 69, 70, 76, 79, 80, 88, 95],
  boots_pull: [51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 86, 94],
  chip: [
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28,
    29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54,
    55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80,
    81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100
  ]
};

const ENTITY_LEVELS: Readonly<Record<string, unknown>> = {
  arrow_block_one: [15],
  color_block_red: [90],
  dirt_block: [
    9, 11, 12, 13, 14, 15, 16, 18, 19, 20, 26, 28, 29, 30, 41, 42, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53,
    54, 55, 56, 57, 58, 59, 60, 66, 68, 69, 75, 77, 86, 89, 90, 91, 92, 93, 94, 95, 100
  ],
  ice_block: [17, 42, 43, 46, 78],
  lurker_dormant: [74, 77],
  mirror_backslash: [16, 57],
  mirror_chip: [82, 89],
  mirror_slash: [79],
  one_sided_mirror_nw: [60],
  tank: [
    21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 36, 37, 39, 47, 59, 67, 71, 72, 73, 74, 75, 76, 78, 79, 80, 81,
    87, 90, 91, 92, 96, 98, 99, 100
  ],
  teeth: [85]
};

const POCKET_GATES: Readonly<Record<string, unknown>> = {};

const FACINGS: Readonly<Record<string, unknown>> = {
  15: ['arrow_block_one@3,2:E'],
  21: ['tank@1,1:W'],
  22: ['tank@3,1:W'],
  23: ['tank@5,3:E', 'tank@5,5:E'],
  24: ['tank@7,5:E'],
  25: ['tank@1,1:W', 'tank@2,1:W'],
  26: ['tank@2,1:E'],
  27: ['tank@1,1:W'],
  28: ['tank@4,1:W'],
  29: ['tank@6,3:E'],
  30: ['tank@3,1:W'],
  36: ['tank@5,3:W'],
  37: ['tank@5,3:N'],
  39: ['tank@6,3:W'],
  47: ['tank@1,1:W'],
  59: ['tank@4,5:N'],
  67: ['tank@2,4:E'],
  71: ['tank@6,3:E'],
  72: ['tank@3,4:W'],
  73: ['tank@6,1:E'],
  74: ['tank@7,2:N', 'lurker_dormant@4,4:E'],
  75: ['tank@6,2:E'],
  76: ['tank@6,3:N'],
  77: ['lurker_dormant@3,3:W'],
  78: ['tank@3,2:W'],
  79: ['tank@6,3:N'],
  80: ['tank@6,3:N'],
  81: ['tank@3,4:W', 'tank@3,5:W'],
  90: ['tank@2,1:E'],
  91: ['tank@13,2:E', 'tank@13,6:E'],
  92: ['tank@7,1:N', 'tank@2,4:W'],
  96: ['tank@3,7:W'],
  98: ['tank@2,5:N', 'tank@2,6:E'],
  100: ['tank@6,1:N', 'tank@1,4:W']
};

const PLAYER_STARTS: readonly string[] = [
  '6,1:S:chip', '1,1:S:chip', '2,2:S:chip', '6,1:S:chip', '5,3:S:chip', '3,1:S:chip', '5,1:S:chip',
  '6,5:S:chip', '1,2:S:chip', '7,5:S:chip', '2,2:S:chip', '4,1:S:chip', '3,4:S:chip', '3,3:S:chip',
  '1,1:S:chip', '1,1:S:chip', '1,1:S:chip', '2,3:S:chip', '1,2:S:chip', '5,1:S:chip', '3,2:S:chip',
  '8,4:S:chip', '1,1:S:chip', '7,3:S:chip', '5,4:S:chip', '1,3:S:chip', '1,3:S:chip', '1,3:S:chip',
  '3,3:S:chip', '1,3:S:chip', '3,4:S:chip', '1,1:S:chip', '6,3:S:chip', '1,1:S:chip', '1,1:S:chip',
  '7,1:S:chip', '3,5:S:chip', '1,1:S:chip', '1,4:S:chip', '1,1:S:chip', '1,1:S:chip', '4,1:S:chip',
  '1,1:S:chip', '3,3:S:chip', '1,1:S:chip', '3,2:S:chip', '1,3:S:chip', '5,1:S:chip', '6,4:S:chip',
  '5,4:S:chip', '1,5:S:chip', '5,3:S:chip', '7,1:S:chip', '7,1:S:chip', '6,1:S:chip', '8,1:S:chip',
  '6,5:S:chip', '3,2:S:chip', '8,5:S:chip', '3,2:S:chip', '4,1:S:chip', '6,4:S:chip', '6,1:S:chip',
  '6,1:S:chip', '6,5:S:chip', '5,1:S:chip', '7,3:S:chip', '4,1:S:chip', '4,5:S:chip', '3,2:S:chip',
  '1,3:S:chip', '8,1:S:chip', '1,4:S:chip', '1,2:S:chip', '1,2:S:chip', '4,4:S:chip', '8,1:S:chip',
  '4,4:S:chip', '2,5:S:chip', '1,3:S:chip', '2,3:S:chip', '3,2:S:chip', '4,1:S:chip', '4,2:S:chip',
  '1,5:S:chip', '5,2:S:chip', '2,3:S:chip', '5,2:S:chip', '1,1:S:chip', '2,4:S:chip', '2,1:S:chip',
  '3,1:S:chip', '4,4:S:chip', '1,1:S:chip', '9,4:S:chip', '5,3:S:chip', '2,2:S:chip', '2,7:S:chip',
  '6,5:S:chip', '6,7:S:chip'
];

const EXTRA_PLAYERS: Readonly<Record<string, unknown>> = { 98: ['12,2:S:chip'] };

const THIN_WALLS: Readonly<Record<string, unknown>> = {};

const RAIL_TRACKS: Readonly<Record<string, unknown>> = {};

const CLONE_LINKS: Readonly<Record<string, unknown>> = { 34: 1, 84: 1, 88: 1 };

const TRAP_LINKS: Readonly<Record<string, unknown>> = {};

const WIRES: Readonly<Record<string, unknown>> = {
  71: ['1,1>0,3:'],
  72: ['3,2>9,2:', '3,2>9,4:'],
  73: ['5,3>0,1:', '5,3>0,3:'],
  74: ['6,1>0,2:', '6,1>0,4:'],
  75: ['2,1>0,2:'],
  76: ['0,0>0,3:', '0,0>0,5:', '2,7>0,0:', '5,7>0,0:'],
  77: ['6,1>9,3:'],
  78: ['6,4>9,2:'],
  79: ['1,4>1,3:'],
  80: ['0,0>0,3:', '0,0>0,5:', '0,0>9,7:', '2,7>0,0:', '6,7>0,0:'],
  88: ['2,3>1,1:', '2,3>8,2:'],
  99: ['6,2>2,2:']
};

const HIDDEN_BY_BLOCK_LEVELS: readonly number[] = [
  9, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 26, 28, 29, 30, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 52, 54,
  55, 56, 57, 59, 60, 66, 68, 69, 75, 77, 78, 79, 86, 89, 90, 91, 92, 93, 94, 95, 100
];

const CLONE_LINK_BUTTON_LEVELS: readonly number[] = [88];

const OPENING_WALL_LAUNCHER_LEVELS: readonly number[] = [37];

const STORED_WIN_LIMITS: Readonly<Record<string, unknown>> = {
  unreachable_chips: [31, 33, 34, 35, 38, 40, 95, 97],
  unreachable_exit: [31, 33, 34, 35, 38, 39, 40, 61, 65, 88, 95, 97],
  clone_link_button: [34],
  shot_launcher_unlinked: [37],
  hold_door_wrong_start: [74, 76, 80]
};

const SEARCHED_LEVELS: readonly number[] = [1, 11, 31, 48, 61, 82, 95];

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

describe('treasure pack (chapter 10 campaign)', () => {
  let levels: CompiledLevel[] = [];

  beforeAll(() => {
    loadTestConfigs();
    levels = ConfigRegistry.getTreasureLevels();
  });

  afterEach(() => {
    ConfigRegistry.setPlaytestPacksVisible(false);
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.CAMPAIGN);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const levelNumber = (number: number): CompiledLevel => levels[number - 1];

  it('is listed right after the laboratory pack, for every player', () => {
    for (const playtest of [false, true]) {
      ConfigRegistry.setPlaytestPacksVisible(playtest);
      const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
      expect(ids[ids.indexOf(BUILTIN_PACK_IDS.LABORATORY) + 1]).toBe(BUILTIN_PACK_IDS.TREASURE);
    }
    expect(PLAYTEST_ONLY_PACK_IDS).not.toContain(BUILTIN_PACK_IDS.TREASURE);
  });

  it('activates 100 levels across 10 stages of 10, ids and numbers in play order', () => {
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.TREASURE);
    const active = ConfigRegistry.getLevels();
    const ids = active.map((level) => level.id);
    expect(ids).toEqual(LEVEL_NUMBERS.map((number) => `${TREASURE_LEVEL_ID_PREFIX}${number}`));
    expect(active.map((level) => level.number)).toEqual(LEVEL_NUMBERS);
    expect(ConfigRegistry.getTreasureBlueprints()).toHaveLength(LEVEL_COUNT);

    const chapters = ConfigRegistry.getActivePackChapters();
    expect(chapters.map((chapter) => chapter.levels.length)).toEqual(Array(STAGE_COUNT).fill(STAGE_SIZE));
    expect(chapters.flatMap((chapter) => chapter.levels)).toEqual(ids);
  });

  it('loads through the real load path, leaving the tutorial its own levels', async () => {
    stubFetch();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const loaded = ConfigRegistry.getTreasureLevels();
    expect(loaded).toHaveLength(LEVEL_COUNT);
    expect(loaded[0].id).toBe(`${TREASURE_LEVEL_ID_PREFIX}1`);
    expect(ConfigRegistry.getTreasureChapters()).toHaveLength(STAGE_COUNT);
    const tutorial = ConfigRegistry.getTutorialLevels();
    expect(tutorial.length).toBeGreaterThan(0);
    expect(tutorial.every((level) => level.id.startsWith(TUTORIAL_LEVEL_ID_PREFIX))).toBe(true);
  });

  it('loads the game without the treasure files, warns, and offers no treasure pack', async () => {
    stubFetch(['treasure-levels.json', 'treasure-campaign.json']);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
    expect(ids).not.toContain(BUILTIN_PACK_IDS.TREASURE);
    expect(ids).toContain(BUILTIN_PACK_IDS.LABORATORY);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Treasure pack unavailable'));
    loadTestConfigs();
  });

  it('has a save slot of its own', () => {
    const slot = ConfigRegistry.getSaveSlotKey(BUILTIN_PACK_IDS.TREASURE);
    expect(slot).toContain(BUILTIN_PACK_IDS.TREASURE);
    for (const other of Object.values(BUILTIN_PACK_IDS).filter((id) => id !== BUILTIN_PACK_IDS.TREASURE)) {
      expect(slot).not.toBe(ConfigRegistry.getSaveSlotKey(other));
    }
  });

  it('ignores a pack with a wrong level id prefix, warns, and still loads the game', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bundle = createTestBundle();
    bundle.treasureLevels = { levels: [{ ...bundle.levels.levels[0], id: 'wrong_1' }] };
    bundle.treasureCampaign = { chapters: [{ id: 'c', titleKey: 't', subtitleKey: 's', levels: ['wrong_1'] }] };
    ConfigRegistry.applyConfigs(bundle);
    expect(ConfigRegistry.getAllPacks().map((pack) => pack.id)).not.toContain(BUILTIN_PACK_IDS.TREASURE);
    expect(ConfigRegistry.getTreasureLevels()).toEqual([]);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Treasure pack ignored'));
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
    const earlierCodes = new Set([ConfigRegistry.getDungeonLevels(), ConfigRegistry.getIcefieldLevels(), ConfigRegistry.getObservatoryLevels(), ConfigRegistry.getWorksLevels(), ConfigRegistry.getVolcanoLevels(), ConfigRegistry.getMarshLevels(), ConfigRegistry.getStationLevels(), ConfigRegistry.getPowerLevels(), ConfigRegistry.getLaboratoryLevels()].flat().map((level) => level.password));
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
   * - unreachable_chips, unreachable_exit, shot_launcher_unlinked: the static check does not follow blocks, guards and
   *   buttons; the win of the stored solution is the proof.
   * - clone_link_button on level 34: its clone machine is not wired, the area button pulses it, so the link only names
   *   the template and starts from a cell that is no button.
   * - hold_door_wrong_start: not a limit of the static check. A hold door placed closed while its plate is already
   *   weighed down opens as the level starts, and the validator is right to warn; levels 74, 76 and 80 are built that
   *   way, with a tank standing on the red plate.
   * - hidden_by_block: a pushable block can be moved over an item, which it then hides; a warning, and the stored
   *   solution still wins.
   * - clone_link_button: the clone link of a wired clone machine starts from a cell that is no button.
   * - shot_launcher_faces_wall: the launcher starts against a wall that opens during play, which is the puzzle; the
   *   validator reads the starting board only. A test below checks that the wall can open.
   */
  it.each(LEVEL_NUMBERS)('validates level %i and replays its stored solution to a win', (number) => {
    const level = levelNumber(number);
    const report = LevelValidator.validate(level);
    const storedWin = STORED_WIN_LIMITS as Record<string, readonly number[]>;
    const expected = [
      ...Object.keys(storedWin).flatMap((name) => storedWin[name].filter((n) => n === number).map(() => name)),
      ...HIDDEN_BY_BLOCK_LEVELS.filter((n) => n === number).map(() => 'hidden_by_block'),
      ...CLONE_LINK_BUTTON_LEVELS.filter((n) => n === number).map(() => 'clone_link_button'),
      ...OPENING_WALL_LAUNCHER_LEVELS.filter((n) => n === number).map(() => 'shot_launcher_faces_wall')
    ];
    const found = report.issues.map((issue) => issue.i18nKey.replace('validator.issues.', '').replace('.label', ''));
    expect(found.sort(), level.id).toEqual(expected.sort());
    if (!report.valid) expect((level.extraPlayers ?? []).length > 0 || Object.values(storedWin).some((found) => found.includes(number)), level.id).toBe(true);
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

  it('only lets a launcher start against a wall that can open, on the named levels', () => {
    const found: number[] = [];
    for (const level of levels) {
      const issues = LevelValidator.validate(level).issues.filter(
        (issue) => issue.i18nKey === 'validator.issues.shot_launcher_faces_wall.label'
      );
      for (const issue of issues) {
        found.push(level.number);
        const { x, y } = issue.params as { x: number; y: number };
        const { dir } = ConfigRegistry.getTile(level.terrain[y][x]).shotLauncher!;
        const ahead = ConfigRegistry.getTile(level.terrain[y + DIRECTION_VECTORS[dir].dy][x + DIRECTION_VECTORS[dir].dx]);
        expect(ahead.passableByPlayer, level.id).toBe(false);
        expect(ahead.togglesTo, level.id).toBeDefined();
        const opened = ConfigRegistry.getTile(ahead.togglesTo!);
        expect(opened.passableByPlayer, level.id).toBe(true);
        expect(opened.laserTransparent, level.id).toBe(true);
      }
    }
    expect(found).toEqual(OPENING_WALL_LAUNCHER_LEVELS);
  });

  it('draws every tile of every level in the thumbnails', () => {
    const tiles = levels.flatMap((level) => [...level.terrain.flat(), ...level.items.flat().flatMap((id) => id ?? [])]);
    expect([...new Set(tiles)].filter((id) => !thumbnailPaletteKey(id))).toEqual([]);
  });

  it('has every title and subtitle in both locales, with unique level titles', () => {
    const titleKeys = levels.map((level) => level.titleKey!);
    const keys = [
      'app.packs.treasure.label',
      ...ConfigRegistry.getTreasureChapters().flatMap((chapter) => [chapter.titleKey, chapter.subtitleKey]),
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
      const earlierTitles = new Set([ConfigRegistry.getDungeonLevels(), ConfigRegistry.getIcefieldLevels(), ConfigRegistry.getObservatoryLevels(), ConfigRegistry.getWorksLevels(), ConfigRegistry.getVolcanoLevels(), ConfigRegistry.getMarshLevels(), ConfigRegistry.getStationLevels(), ConfigRegistry.getPowerLevels(), ConfigRegistry.getLaboratoryLevels()].flat().map((level) => localeText(texts, level.titleKey!)));
      expect(titles.filter((title) => earlierTitles.has(title)), `${locale} titles shared with the earlier chapters`).toEqual([]);
    }
  });
});

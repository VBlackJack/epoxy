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
  POWER_LEVEL_ID_PREFIX
} from './constants';
import { ConfigRegistry } from './ConfigRegistry';

const LEVEL_COUNT = 100;
const STAGE_COUNT = 10;
const STAGE_SIZE = 10;

/** The length of every stored solution, in level order, ten per stage: a changed solution shows here. */
const SOLUTION_LENGTHS: readonly number[] = [
  15, 22, 50, 74, 20, 15, 57, 22, 59, 62,
  18, 25, 18, 24, 85, 22, 25, 71, 84, 92,
  22, 79, 74, 96, 83, 84, 26, 93, 63, 104,
  18, 24, 19, 68, 20, 24, 89, 79, 29, 90,
  22, 28, 62, 82, 20, 21, 21, 80, 101, 83,
  30, 99, 41, 110, 87, 36, 93, 125, 107, 129,
  79, 87, 104, 39, 106, 33, 89, 110, 129, 116,
  90, 91, 87, 35, 29, 26, 37, 83, 30, 98,
  35, 28, 89, 32, 96, 26, 122, 45, 115, 42,
  44, 40, 42, 122, 150, 130, 150, 41, 147, 57
];

/** Entities of every level, one row per stage. */
const ENTITY_COUNTS: readonly number[] = [
  1, 2, 2, 2, 2, 2, 1, 2, 2, 2,
  1, 1, 1, 1, 2, 2, 1, 3, 2, 4,
  1, 2, 3, 4, 3, 3, 1, 4, 2, 4,
  1, 2, 2, 2, 2, 2, 2, 4, 2, 2,
  2, 2, 2, 3, 2, 2, 2, 3, 4, 3,
  2, 1, 1, 3, 1, 1, 2, 2, 1, 2,
  2, 2, 4, 3, 2, 3, 3, 3, 3, 4,
  3, 2, 2, 2, 2, 1, 1, 3, 4, 3,
  3, 2, 3, 2, 3, 2, 3, 2, 1, 3,
  2, 2, 2, 4, 3, 3, 2, 3, 4, 3
];

/** Levels won by lighting the receivers, by level number: those, and only those, have no exit tile. */
const RECEIVER_LEVELS: readonly number[] = [];

/** The levels each kind of creature lives in, by level number. */
const CREATURE_LEVELS: Readonly<Record<string, readonly number[]>> = {
  bug: [19, 97],
  fireball: [70],
  glider: [69],
  puppet: [6, 16, 23, 24, 25, 28, 30, 36, 45, 54, 63, 91],
  skitter: [7, 62, 85],
  tank: [3, 4, 10, 18, 20, 22, 23, 24, 25, 26, 28, 30, 34, 37, 38, 40, 43, 44, 48, 49, 50, 54, 58, 60, 61, 63, 65, 67, 68, 69, 70, 71, 72, 73, 78, 80, 83, 87, 94, 95, 96, 99],
  teeth: [9, 15, 29]
};

/** The levels each item lies in, by level number (pocket gates are counted apart). */
const ITEM_LEVELS: Readonly<Record<string, readonly number[]>> = {
  bomb: [7, 16, 21, 27, 28, 30, 40, 43, 55, 56, 69, 73, 83, 97],
  boots_fire: [65],
  boots_water: [26]
};

/** Pocket gates lying in each level that has some, by level number. */
const POCKET_GATES: Readonly<Record<number, number>> = {};

/** The levels with thin ice, by level number. */
const THIN_ICE_LEVELS: readonly number[] = [37];

/** No level of this chapter has thin walls. */
const THIN_WALLS: Readonly<Record<number, CompiledLevel['cellEdges']>> = {};

/** Clone machines of each level that has clone links, by level number. */
const CLONE_MACHINES: Readonly<Record<number, number>> = {
  51: 1, 52: 2, 53: 1, 54: 1, 55: 1, 56: 1, 57: 1, 58: 1, 59: 1, 60: 1, 76: 1, 77: 1, 80: 1, 89: 1
};

/** Clone links of each of those levels. */
const CLONE_LINKS: Readonly<Record<number, number>> = {
  51: 1, 52: 2, 53: 1, 54: 1, 55: 1, 56: 1, 57: 1, 58: 1, 59: 1, 60: 1, 76: 1, 77: 1, 80: 1, 89: 1
};

/** Trap links of each level that has some, by level number. */
const TRAP_LINKS: Readonly<Record<number, number>> = {};

/** The tracks of every track junction, by level number: column, row and open tracks of each cell. */
const RAIL_TRACKS: Readonly<Record<number, readonly (readonly number[])[]>> = {
  4: [[2, 1, 18]]
};

/** The wires of every level, one row per stage. */
const WIRE_COUNTS: readonly number[] = [
  2, 4, 3, 3, 2, 3, 5, 3, 5, 5,
  2, 3, 4, 4, 2, 2, 5, 5, 4, 6,
  1, 1, 2, 5, 3, 5, 6, 2, 5, 5,
  1, 2, 2, 2, 3, 2, 5, 2, 3, 4,
  2, 2, 4, 3, 3, 4, 4, 2, 3, 5,
  3, 5, 2, 4, 5, 4, 6, 2, 8, 5,
  2, 3, 4, 2, 3, 2, 4, 5, 4, 1,
  2, 3, 2, 5, 3, 2, 3, 4, 3, 4,
  4, 4, 2, 3, 1, 2, 3, 3, 3, 5,
  1, 4, 2, 3, 4, 6, 3, 4, 2, 4
];

/** Every wire that names a port, by level number: from cell, to cell and port. */
const PORT_WIRES: Readonly<Record<number, readonly string[]>> = {
  71: ['4,3>4,0:in0'],
  72: ['2,0>6,3:out1', '2,0>2,5:out1', '4,3>2,0:in1'],
  73: ['6,1>1,0:in0'],
  74: ['5,2>5,0:in0', '5,2>3,3:in1', '3,3>1,3:out1'],
  75: ['2,5>0,9:in0'],
  76: ['3,5>1,0:in0'],
  77: ['5,1>1,0:in1', '5,4>1,0:in0'],
  78: ['2,0>4,0:out1', '3,6>2,0:in1'],
  79: ['6,2>1,0:in0'],
  80: ['2,0>4,0:out1', '3,7>2,0:in1'],
  87: ['8,1>9,0:in0', '1,7>9,0:in1']
};

/** The counters of every level that has some, by level number: cell and starting digit. */
const COUNTER_STARTS: Readonly<Record<number, readonly string[]>> = {
  71: ['4,0:8'],
  72: ['2,0:1'],
  73: ['1,0:7'],
  74: ['5,0:7', '3,3:0'],
  75: ['0,9:7'],
  76: ['1,0:7'],
  77: ['1,0:8'],
  78: ['2,0:1'],
  79: ['1,0:8'],
  80: ['2,0:1']
};

/** Chain pushes of the stored solution, by level number; every level not listed makes none. */
const CHAIN_PUSHES: Readonly<Record<number, number>> = {
  8: 2, 20: 2, 46: 2, 64: 3, 79: 2
};

/**
 * A sample of levels whose stored solution is a shortest win, confirmed by a search cheap enough for a test (under two
 * seconds each), measured. The search plays moves, waits and item drops, and the waits of a stored solution count in its
 * length. Stages 6, 7, 9 and 10 have no sample: the searches tried there either found a shorter win than the stored
 * solution or ran too long.
 */
const SEARCHED_LEVELS: readonly number[] = [1, 5, 6, 8, 11, 14, 27, 31, 41, 76];

/** The signal counter tiles, one per starting digit. */
const COUNTER_TILE_PREFIX = 'signal_counter_';

/** The button action a trap link must start from: the brown button. */
const BROWN_BUTTON_ACTION = 'hold_trap';

/**
 * The clone links of the wired clone machines start from a cell that is no button, so the validator warns once for each
 * of them and keeps the level valid: a warning, not a defect.
 */
const CLONE_LINK_BUTTON_ISSUE = 'validator.issues.clone_link_button.label';

/** A puppet with no Puppet Control only holds its place in these levels: a warning, not a defect. */
const IDLE_PUPPET_ISSUE = 'validator.issues.puppet_no_steering_pad.label';
const IDLE_PUPPET_LEVELS: readonly number[] = [23, 24, 25, 28, 30, 54, 63];

/**
 * Levels the validator reports as invalid although their stored solution wins: its static walk cannot see what opens
 * the way. Each one answers this issue; a new exception fails the test.
 * - 56 and 58: the way to the exit needs the ice blocks a wired clone machine puts out. The walk does not count
 *   the blocks such a machine puts out.
 */
const VALIDATOR_LIMIT_ISSUE = 'validator.issues.unreachable_exit.label';
const VALIDATOR_LIMIT_LEVELS: readonly number[] = [56, 58];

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

describe('power pack (chapter 8 campaign)', () => {
  let levels: CompiledLevel[] = [];

  beforeAll(() => {
    loadTestConfigs();
    levels = ConfigRegistry.getPowerLevels();
  });

  afterEach(() => {
    ConfigRegistry.setPlaytestPacksVisible(false);
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.CAMPAIGN);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const levelNumber = (number: number): CompiledLevel => levels[number - 1];

  it('is listed right after the station pack, for every player', () => {
    for (const playtest of [false, true]) {
      ConfigRegistry.setPlaytestPacksVisible(playtest);
      const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
      expect(ids[ids.indexOf(BUILTIN_PACK_IDS.STATION) + 1]).toBe(BUILTIN_PACK_IDS.POWER);
    }
    expect(PLAYTEST_ONLY_PACK_IDS).not.toContain(BUILTIN_PACK_IDS.POWER);
  });

  it('activates 100 levels across 10 stages of 10, ids and numbers in play order', () => {
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.POWER);
    const active = ConfigRegistry.getLevels();
    const ids = active.map((level) => level.id);
    expect(ids).toEqual(LEVEL_NUMBERS.map((number) => `${POWER_LEVEL_ID_PREFIX}${number}`));
    expect(active.map((level) => level.number)).toEqual(LEVEL_NUMBERS);
    expect(ConfigRegistry.getPowerBlueprints()).toHaveLength(LEVEL_COUNT);

    const chapters = ConfigRegistry.getActivePackChapters();
    expect(chapters.map((chapter) => chapter.levels.length)).toEqual(Array(STAGE_COUNT).fill(STAGE_SIZE));
    expect(chapters.flatMap((chapter) => chapter.levels)).toEqual(ids);
  });

  it('loads through the real load path, leaving the tutorial its own levels', async () => {
    stubFetch();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const loaded = ConfigRegistry.getPowerLevels();
    expect(loaded).toHaveLength(LEVEL_COUNT);
    expect(loaded[0].id).toBe(`${POWER_LEVEL_ID_PREFIX}1`);
    expect(ConfigRegistry.getPowerChapters()).toHaveLength(STAGE_COUNT);
    const tutorial = ConfigRegistry.getTutorialLevels();
    expect(tutorial.length).toBeGreaterThan(0);
    expect(tutorial.every((level) => level.id.startsWith(TUTORIAL_LEVEL_ID_PREFIX))).toBe(true);
  });

  it('loads the game without the power files, warns, and offers no power pack', async () => {
    stubFetch(['power-levels.json', 'power-campaign.json']);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    const ids = ConfigRegistry.getAllPacks().map((pack) => pack.id);
    expect(ids).not.toContain(BUILTIN_PACK_IDS.POWER);
    expect(ids).toContain(BUILTIN_PACK_IDS.STATION);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Power pack unavailable'));
    loadTestConfigs();
  });

  it('has a save slot of its own', () => {
    const slot = ConfigRegistry.getSaveSlotKey(BUILTIN_PACK_IDS.POWER);
    expect(slot).toContain(BUILTIN_PACK_IDS.POWER);
    for (const other of Object.values(BUILTIN_PACK_IDS).filter((id) => id !== BUILTIN_PACK_IDS.POWER)) {
      expect(slot).not.toBe(ConfigRegistry.getSaveSlotKey(other));
    }
  });

  it('ignores a pack with a wrong level id prefix, warns, and still loads the game', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bundle = createTestBundle();
    bundle.powerLevels = { levels: [{ ...bundle.levels.levels[0], id: 'wrong_1' }] };
    bundle.powerCampaign = { chapters: [{ id: 'c', titleKey: 't', subtitleKey: 's', levels: ['wrong_1'] }] };
    ConfigRegistry.applyConfigs(bundle);
    expect(ConfigRegistry.getAllPacks().map((pack) => pack.id)).not.toContain(BUILTIN_PACK_IDS.POWER);
    expect(ConfigRegistry.getPowerLevels()).toEqual([]);
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Power pack ignored'));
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
      ...ConfigRegistry.getVolcanoLevels(),
      ...ConfigRegistry.getMarshLevels(),
      ...ConfigRegistry.getStationLevels()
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

  it('keeps the tracks of every track junction', () => {
    const tracked = levels.filter((level) => (level.railTracks ?? []).length > 0);
    const cells = tracked.map((level) => [level.number, (level.railTracks ?? []).map((cell) => [cell.x, cell.y, cell.mask])]);
    expect(Object.fromEntries(cells)).toEqual(RAIL_TRACKS);
  });

  it('keeps every wire of every level', () => {
    expect(levels.map((level) => (level.signalLinks ?? []).length)).toEqual(WIRE_COUNTS);
  });

  it('keeps the port of every wire that names one', () => {
    const found = levels.map((level) => [
      level.number,
      (level.signalLinks ?? [])
        .filter((wire) => wire.port !== undefined)
        .map((wire) => `${wire.fromX},${wire.fromY}>${wire.toX},${wire.toY}:${wire.port}`)
    ] as const);
    expect(Object.fromEntries(found.filter(([, wires]) => wires.length > 0))).toEqual(PORT_WIRES);
  });

  it('keeps the starting digit of every counter', () => {
    const found = levels.map((level) => [
      level.number,
      level.terrain.flatMap((row, y) =>
        row.flatMap((id, x) => (id.startsWith(COUNTER_TILE_PREFIX) ? [`${x},${y}:${id.slice(COUNTER_TILE_PREFIX.length)}`] : []))
      )
    ] as const);
    expect(Object.fromEntries(found.filter(([, counters]) => counters.length > 0))).toEqual(COUNTER_STARTS);
  });

  it('has no thin walls', () => {
    const walled = levels.filter((level) => (level.cellEdges ?? []).length > 0);
    expect(Object.fromEntries(walled.map((level) => [level.number, level.cellEdges]))).toEqual(THIN_WALLS);
  });

  it('keeps the clone machines, each run by a wire and linked from a cell that is no button', () => {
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
        expect(tileAt(level, link.buttonX, link.buttonY).buttonAction, level.id).toBeUndefined();
        expect(tileAt(level, link.clonerX, link.clonerY).isCloneMachine, level.id).toBe(true);
        const wired = (level.signalLinks ?? []).some((wire) => wire.toX === link.clonerX && wire.toY === link.clonerY);
        expect(wired, level.id).toBe(true);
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
      ...level.cloneLinks.map(() => CLONE_LINK_BUTTON_ISSUE),
      ...(IDLE_PUPPET_LEVELS.includes(number) ? [IDLE_PUPPET_ISSUE] : [])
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
      'app.packs.power.label',
      ...ConfigRegistry.getPowerChapters().flatMap((chapter) => [chapter.titleKey, chapter.subtitleKey]),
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
        ...ConfigRegistry.getVolcanoLevels(),
        ...ConfigRegistry.getMarshLevels(),
        ...ConfigRegistry.getStationLevels()
      ];
      const earlierTitles = new Set(earlier.map((level) => localeText(texts, level.titleKey!)));
      expect(titles.filter((title) => earlierTitles.has(title)), `${locale} titles shared with the earlier chapters`).toEqual([]);
    }
  });
});

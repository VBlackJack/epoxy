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

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cc3dLevel, type GlyphMeaning } from '../../core/cc3d/cc3dTestMaps';
import { STEP_TICKS } from '../../core/cc3d/cc3dConstants';
import { convertCc3dLevel } from '../../core/cc3d/cc3dToEpoxy';
import { DifferentialPair } from '../../core/cc3d/cc3dToEpoxyDifferential';
import { Cc3dEngine } from '../../core/cc3d/Cc3dEngine';
import { GameEngine } from '../../core/GameEngine';
import { SeededRandom } from '../../core/Random';
import type { CompiledLevel, Direction } from '../../core/types';
import { loadTestConfigs } from '../loadTestConfigs';
import { FUZZ_FAMILIES, generateFuzzMap, fuzzMoves, type FuzzFamily } from './generator';
import { REPORT_FORMAT, blockingOf, compareReports, comparisonMarkdown, toJson, type FuzzReport } from './report';
import { END_TICK_KIND, FUZZ_MODES, earlyStartOf, fuzzSeed, lateStartOf, refusedLead, runMode, verdictOf, type MapRecord, type ModeResult } from './runner';
import { familiesBaselinePath, gateFromEnv, isMarkerOfRun, numberFromEnv, readBaseline, refuseReplayWithBaseline } from './runSettings';

const SEED = 1;
const DETERMINISM_SEEDS = [1, 2, 3];
const DETERMINISM_TIMEOUT_MS = 60_000;
const SHORT_WALK = 60;
/** The maps of the first seeds; a change of the generator changes this value, and then every stored baseline is stale. */
const PINNED_SEEDS = 20;
const PINNED_MAPS_HASH = '81c58444';
const PINNED_FAMILIES_HASH = '946bfc63';
const PINNED_FLOOR_START_HASH = 'd54ca191';
const FAMILY_SEEDS = 40;
const ROOM = ['#######', '#@...X#', '#.....#', '#######'];
const PRESSES: Direction[] = ['E', 'E', 'S', 'W', 'N'];
/** A wall where the source level has floor, one step to the player's right. */
const WRONG_WALL = { x: 2, y: 1 };
const SHOOTER_ROWS = ['#########', '#@.....X#', '#.......#', '#S.....##', '#C#######', '#########'];
const SHOOTER_GLYPHS: Record<string, GlyphMeaning> = {
  S: { mob: { kind: 'laser_shooter', dir: 'E' } },
  C: { stack: [{ kind: 'floor' }, { kind: 'laser_controller' }] }
};

function convert(source: CompiledLevel): CompiledLevel {
  return convertCc3dLevel(source).level;
}

/** Makes the Epoxy engine run two ticks for one: the same moves at another pace. */
function doubleEpoxyPace(): void {
  const tick = GameEngine.prototype.tick;
  vi.spyOn(GameEngine.prototype, 'tick').mockImplementation(function (this: GameEngine) {
    tick.call(this);
    tick.call(this);
  });
}

function report(): FuzzReport {
  const maps = [
    ...DETERMINISM_SEEDS.map((seed) => fuzzSeed(seed, FUZZ_MODES, SHORT_WALK)),
    ...FUZZ_FAMILIES.map((family) => fuzzSeed(SEED, FUZZ_MODES, SHORT_WALK, family))
  ];
  return { format: REPORT_FORMAT, seedStart: SEED, seedCount: maps.length, moves: SHORT_WALK, modes: [...FUZZ_MODES], maps };
}

/**
 * A trap held open by a block standing on its control, converted into one nothing opens: alike as loaded and on the
 * way in, different at the step out.
 */
function sealedTrap(): { source: CompiledLevel; converted: CompiledLevel } {
  const source = cc3dLevel(['#######', '#@T..X#', '#c....#', '#######'], {
    glyphs: {
      T: { stack: [{ kind: 'floor' }, { kind: 'trap' }] },
      c: { stack: [{ kind: 'floor' }, { kind: 'trap_control' }], mob: { kind: 'block_dirt', dir: 'N' } }
    }
  });
  const converted = convert(source);
  converted.terrain[1][2] = 'trap_sealed';
  return { source, converted };
}

/** A clean synthetic record; `plain` overrides its result in the plain mode. */
function record(seed: number, plain: Partial<ModeResult> = {}, map: Partial<MapRecord> = {}): MapRecord {
  return { seed, hash: `h${seed}`, verdict: 'exact', keys: [], features: [], results: { plain: { mismatch: null, presses: 1, ...plain } }, ...map };
}

function plainReport(maps: MapRecord[]): FuzzReport {
  return { format: REPORT_FORMAT, seedStart: SEED, seedCount: maps.length, moves: SHORT_WALK, modes: ['plain'], maps };
}

const PLAYER_AT_5 = { at: 5, kind: 'player', detail: '' };

describe('CC3D differential fuzz', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('builds the same map and moves from the same seed, and other ones from another seed', () => {
    const first = generateFuzzMap(SEED);
    const second = generateFuzzMap(SEED);
    expect(second.rows).toEqual(first.rows);
    expect(second.level).toEqual(first.level);
    expect(fuzzMoves(SEED, SHORT_WALK)).toEqual(fuzzMoves(SEED, SHORT_WALK));
    expect(generateFuzzMap(SEED + 1).rows).not.toEqual(first.rows);
  });

  it('keeps the maps of the first seeds as they are', () => {
    const maps = Array.from({ length: PINNED_SEEDS }, (_, i) => {
      const map = generateFuzzMap(SEED + i);
      return [map.rows, map.glyphs];
    });
    expect(SeededRandom.seedFromString(JSON.stringify(maps)).toString(16)).toBe(PINNED_MAPS_HASH);
  });

  it('keeps the maps of each family as they are', () => {
    const hashOf = (families: readonly FuzzFamily[]): string => {
      const maps = families.flatMap((family) =>
        Array.from({ length: PINNED_SEEDS }, (_, i) => {
          const map = generateFuzzMap(SEED + i, family);
          return [map.rows, map.glyphs, fuzzMoves(SEED + i, SHORT_WALK, family)];
        })
      );
      return SeededRandom.seedFromString(JSON.stringify(maps)).toString(16);
    };
    expect(hashOf(FUZZ_FAMILIES.filter((family) => family !== 'floor-start'))).toBe(PINNED_FAMILIES_HASH);
    expect(hashOf(['floor-start'])).toBe(PINNED_FLOOR_START_HASH);
  });

  it.each(FUZZ_FAMILIES)('builds valid %s maps, each with what the family is about', (family) => {
    const records = Array.from({ length: FAMILY_SEEDS }, (_, i) => fuzzSeed(SEED + i, [], 0, family));
    expect(records.filter((map) => map.verdict === 'failed')).toEqual([]);
    expect(records.every((map) => map.family === family && map.features.includes(family))).toBe(true);
  });

  it('midstep: also presses while a step is under way', () => {
    const source = cc3dLevel(ROOM);
    const converted = convert(source);
    const moves: Direction[] = ['E', 'E', 'E', 'W'];
    const pressedAt = (mode: 'lockstep' | 'midstep'): number[] => {
      const ticks: number[] = [];
      runMode(source, converted, SEED, mode, moves, { onFrame: (frame) => frame.pressed && ticks.push(frame.at) });
      return ticks;
    };
    const atRest = pressedAt('lockstep');
    const underway = pressedAt('midstep');
    expect(underway[1] - underway[0]).toBeLessThan(atRest[1] - atRest[0]);
  });

  it('midstep: gives Epoxy a press made under way when CC3D uses it, and compares what follows', () => {
    const { source, converted } = sealedTrap();
    // The second press is made while the first step is under way; it leaves the trap in CC3D only.
    const result = runMode(source, converted, SEED, 'midstep', ['E', 'E']);
    expect(result).toMatchObject({ mismatch: { kind: 'player' }, presses: 2 });
  });

  it('puts a floor-start player on ice or a force floor', () => {
    const map = generateFuzzMap(SEED, 'floor-start');
    expect(['ice', 'force', 'force_random']).toContain(map.glyphs['@']?.stack?.[0].kind);
  });

  it('takes a marker for this run only with its process id and a time after its start', () => {
    const folder = mkdtempSync(join(tmpdir(), 'cc3d-fuzz-marker-'));
    const path = join(folder, 'merged.run');
    try {
      writeFileSync(path, String(SEED), 'utf8');
      expect(isMarkerOfRun(path, SEED, 0)).toBe(true);
      expect(isMarkerOfRun(path, SEED + 1, 0)).toBe(false);
      expect(isMarkerOfRun(path, SEED, Number.MAX_SAFE_INTEGER)).toBe(false);
      expect(isMarkerOfRun(join(folder, 'none'), SEED, 0)).toBe(false);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('names a family map in a comparison, and never blocks on midstep', () => {
    const map = (midstep: Partial<ModeResult>): MapRecord =>
      record(1, {}, { family: 'stacked', results: { midstep: { mismatch: null, presses: 1, ...midstep } } });
    const before: FuzzReport = { ...plainReport([map({})]), modes: ['midstep'] };
    const comparison = compareReports(before, { ...before, maps: [map({ mismatch: PLAYER_AT_5 })] });
    expect(comparison.modes[0].newOnExact).toEqual(['stacked:1']);
    expect(blockingOf(comparison)).toEqual([]);
  });

  it(
    'writes a byte-identical report for the same range',
    () => {
      const first = report();
      expect(toJson(report())).toBe(toJson(first));
      expect(JSON.parse(toJson(first))).toEqual(JSON.parse(JSON.stringify(first)));
      expect(first.maps.every((map) => map.verdict !== 'failed')).toBe(true);
    },
    DETERMINISM_TIMEOUT_MS
  );

  it.each(FUZZ_MODES)('%s: finds no difference on a plain room and its conversion', (mode) => {
    const source = cc3dLevel(ROOM);
    const result = runMode(source, convert(source), SEED, mode, PRESSES);
    expect(result.mismatch).toBeNull();
    expect(result.presses).toBe(PRESSES.length);
  });

  it.each(FUZZ_MODES)('%s: reports a level that differs as loaded', (mode) => {
    const source = cc3dLevel(ROOM);
    const converted = convert(source);
    converted.terrain[WRONG_WALL.y][WRONG_WALL.x] = 'wall';
    const result = runMode(source, converted, SEED, mode, PRESSES);
    expect(result.mismatch).not.toBeNull();
  });

  it.each(FUZZ_MODES)('%s: reports a difference that appears after a move, the last one included', (mode) => {
    const { source, converted } = sealedTrap();
    expect(runMode(source, converted, SEED, mode, ['E']).mismatch).toBeNull();
    const mismatch = runMode(source, converted, SEED, mode, ['E', 'E']).mismatch;
    expect(mismatch?.kind).toBe('player');
    expect(mismatch?.at).toBeGreaterThan(0);
  });

  it('compares the blocks and monsters in settle and lockstep', () => {
    const source = cc3dLevel(['#######', '#@...X#', '#.....#', '###g###', '#######'], {
      glyphs: { g: { mob: { kind: 'golem_yellow', dir: 'N' } } }
    });
    const converted = convert(source);
    converted.entities = [];
    expect(runMode(source, converted, SEED, 'plain', PRESSES).mismatch).toBeNull();
    for (const mode of ['settle', 'lockstep'] as const) expect(runMode(source, converted, SEED, mode, PRESSES).mismatch?.kind).toBe('entities');
  });

  it.each(FUZZ_MODES)('%s: reads a shooter, its controller and its shots as their conversion', (mode) => {
    const source = cc3dLevel(SHOOTER_ROWS, { glyphs: SHOOTER_GLYPHS });
    const result = runMode(source, convert(source), SEED, mode, ['E', 'E', 'W', 'W']);
    expect(result.mismatch).toBeNull();
  });

  it('compares the shots in flight', () => {
    const source = cc3dLevel(['#########', '#@C....X#', '#.......#', '#S.....##', '#########'], { glyphs: SHOOTER_GLYPHS });
    const pair = new DifferentialPair(source, convert(source), SEED);
    pair.rig.press('E');
    pair.epoxy.attemptPlayerMove('E');
    for (let i = 0; i < SHORT_WALK && (pair.epoxy.getShots() ?? []).length === 0; i++) {
      pair.rig.tick(1);
      pair.epoxy.tick();
    }
    expect(pair.compare({ entities: true, lasers: true })).toBeNull();
    vi.spyOn(pair.epoxy, 'getShots').mockReturnValue([]);
    expect(pair.compare({ entities: true, lasers: true })?.detail).toContain('shots');
  });

  it('compares the keys and the tools', () => {
    const source = cc3dLevel(['######', '#@r.X#', '######']);
    const converted = convert(source);
    converted.items[1][2] = 'key_blue';
    expect(runMode(source, converted, SEED, 'plain', ['E']).mismatch?.kind).toBe('keys');
    const orbs = cc3dLevel(['######', '#@o.X#', '######'], { glyphs: { o: { item: { kind: 'orb_ice' } } } });
    const other = convert(orbs);
    other.items[1][2] = 'boots_fire';
    expect(runMode(orbs, other, SEED, 'plain', ['E']).mismatch?.kind).toBe('tools');
  });

  /**
   * An Epoxy that takes what it steps onto as the step starts, on a fish: both real engines take a fish as the step ends.
   * With `blueKey` it also gains a key nothing in the level gives.
   */
  function takeFishEarly(blueKey = false): CompiledLevel {
    const move = GameEngine.prototype.attemptPlayerMove;
    vi.spyOn(GameEngine.prototype, 'attemptPlayerMove').mockImplementation(function (this: GameEngine, dir: Direction) {
      const accepted = move.call(this, dir);
      const { x, y } = this.getPlayer();
      this.getItems()[y][x] = null;
      if (blueKey) this.getPlayer().keys.key_blue = 1;
      return accepted;
    });
    return cc3dLevel(['######', '#@i.X#', '######']);
  }

  it('lockstep: compares the end of the last step, after the last press', () => {
    // The extra key shows from the first tick, and is hidden only while an early pickup is under way: hence the fish.
    const source = takeFishEarly(true);
    expect(runMode(source, convert(source), SEED, 'lockstep', ['E']).mismatch).toMatchObject({ kind: 'keys', at: STEP_TICKS.normal });
  });

  it('lockstep: reports one engine ready before the other', () => {
    const source = cc3dLevel(ROOM);
    doubleEpoxyPace();
    expect(runMode(source, convert(source), SEED, 'lockstep', PRESSES).mismatch?.kind).toBe('ready');
  });

  it('settle: records when the engines stop running the same number of ticks', () => {
    const source = cc3dLevel(ROOM);
    expect(runMode(source, convert(source), SEED, 'settle', PRESSES).clockDrift).toBeUndefined();
    doubleEpoxyPace();
    expect(runMode(source, convert(source), SEED, 'settle', PRESSES).clockDrift).toBeDefined();
  });

  it('lockstep: keeps the earlier end of a level on water apart as end_tick', () => {
    const source = cc3dLevel(['#####', '#@WX#', '#####']);
    const result = runMode(source, convert(source), SEED, 'lockstep', ['E']);
    expect(result.mismatch?.kind).toBe(END_TICK_KIND);
  });

  it('lockstep: keeps an end the CC3D level does not reach as a death mismatch', () => {
    const source = cc3dLevel(['######', '#@.WX#', '######']);
    const converted = convert(source);
    converted.terrain[1][2] = converted.terrain[1][3];
    converted.terrain[1][3] = 'floor';
    const result = runMode(source, converted, SEED, 'lockstep', ['E']);
    expect(result.mismatch).not.toBeNull();
    expect(result.mismatch?.kind).not.toBe(END_TICK_KIND);
  });

  it.each(FUZZ_MODES)('%s: keeps an engine that throws apart as an exception', (mode) => {
    const source = cc3dLevel(ROOM);
    const converted = convert(source);
    Object.defineProperty(converted, 'terrain', {
      get() {
        throw new Error('boom');
      }
    });
    const errors: unknown[] = [];
    const result = runMode(source, converted, SEED, mode, PRESSES, { onError: (error) => errors.push(error) });
    expect(result.mismatch).toEqual({ at: 0, kind: 'exception', detail: 'boom' });
    expect(errors).toHaveLength(1);
  });

  it('lockstep: takes a key in both engines together, as the step starts', () => {
    const source = cc3dLevel(['######', '#@r.X#', '######']);
    const result = runMode(source, convert(source), SEED, 'lockstep', ['E', 'E', 'E']);
    expect(result).toEqual({ mismatch: expect.objectContaining({ kind: END_TICK_KIND }), presses: 3 });
  });

  it('lockstep: marks an item one engine takes before the other, and goes on comparing', () => {
    const source = takeFishEarly();
    const result = runMode(source, convert(source), SEED, 'lockstep', ['E', 'E', 'E']);
    expect(result).toEqual({ mismatch: expect.objectContaining({ kind: END_TICK_KIND }), presses: 3, earlyPickup: true });
  });

  it.each(FUZZ_MODES)('%s: starts play at the first accepted step', (mode) => {
    const source = cc3dLevel(ROOM);
    const moves: Direction[] = ['N', 'W', 'E', 'N'];
    expect(refusedLead(source, convert(source), SEED, moves)).toBe(2);
    expect(runMode(source, convert(source), SEED, mode, moves)).toMatchObject({ mismatch: null, presses: 2 });
  });

  it('reports what changes in the conversion before the first step', () => {
    const source = cc3dLevel(ROOM);
    expect(earlyStartOf(source, convert(source), SEED)).toBeUndefined();
    const tick = GameEngine.prototype.tick;
    vi.spyOn(GameEngine.prototype, 'tick').mockImplementation(function (this: GameEngine) {
      tick.call(this);
      this.getTerrain()[WRONG_WALL.y][WRONG_WALL.x] = 'wall';
    });
    expect(earlyStartOf(source, convert(source), SEED)).toContain(`${WRONG_WALL.x},${WRONG_WALL.y}`);
  });

  it('records a late start that moves too soon, and blocks a gate that a refused press opens', () => {
    const source = cc3dLevel(['#########', '#@.....X#', '#.......#', '#...M...#', '#.......#', '#########'], {
      glyphs: { M: { mob: { kind: 'walker', dir: 'E' } } }
    });
    const moves: Direction[] = ['N', 'W', 'N', 'W', 'E', 'E'];
    const play = (): MapRecord => {
      const lateStart = lateStartOf(source, convert(source), SEED, moves);
      return record(1, {}, lateStart ? { lateStart } : {});
    };
    const { tick, attemptPlayerMove } = GameEngine.prototype;
    // An Epoxy that does not wait for the first step.
    vi.spyOn(GameEngine.prototype, 'tick').mockImplementation(function (this: GameEngine) {
      this.beginPlayForTests();
      tick.call(this);
    });
    const ungated = play();
    vi.restoreAllMocks();
    const gated = play();
    // An Epoxy that a refused press starts too.
    vi.spyOn(GameEngine.prototype, 'attemptPlayerMove').mockImplementation(function (this: GameEngine, dir: Direction) {
      const accepted = attemptPlayerMove.call(this, dir);
      if (!accepted) this.beginPlayForTests();
      return accepted;
    });
    const wrong = play();
    expect(ungated.lateStart).toBeDefined();
    expect(gated.lateStart).toBeUndefined();
    const gains = compareReports(plainReport([ungated]), plainReport([gated]));
    expect(blockingOf(gains)).toEqual([]);
    expect(gains.goneLateStart).toEqual([1]);
    expect(wrong.lateStart).toBeDefined();
    expect(blockingOf(compareReports(plainReport([gated]), plainReport([wrong])))).toEqual(['late-start 1']);
  });

  it('starts a late start some ticks after the level is loaded', () => {
    const source = cc3dLevel(ROOM);
    const move = GameEngine.prototype.attemptPlayerMove;
    const pressedAt: number[] = [];
    vi.spyOn(GameEngine.prototype, 'attemptPlayerMove').mockImplementation(function (this: GameEngine, dir: Direction) {
      pressedAt.push(this.getTick());
      return move.call(this, dir);
    });
    expect(lateStartOf(source, convert(source), SEED, ['E', 'E'])).toBeUndefined();
    // The last press is the one of the late start; the ones before look for refused presses.
    expect(pressedAt.at(-1)).toBeGreaterThan(0);
  });

  it('blocks a late start or an early start that is new or sooner on an exact map', () => {
    const late = (at: number): Partial<MapRecord> => ({ lateStart: { at, kind: 'entities', detail: '' } });
    const before = plainReport([record(1), record(2, {}, late(5)), record(3, {}, late(5)), record(4, {}, late(5)), record(5), record(6, {}, { earlyStart: 'x' }), record(7)]);
    const after = plainReport([
      record(1, {}, late(9)),
      record(2, {}, late(4)),
      record(3, {}, late(6)),
      record(4),
      record(5, {}, { ...late(1), verdict: 'approx' }),
      record(6),
      record(7, {}, { earlyStart: 'x' })
    ]);
    const comparison = compareReports(before, after);
    expect(comparison.newLateStart).toEqual([1, 2]);
    expect(comparison.goneLateStart).toEqual([3, 4]);
    expect(comparison.goneEarlyStart).toEqual([6]);
    expect(blockingOf(comparison)).toEqual(['left-exact 5', 'early-start 7', 'late-start 1', 'late-start 2']);
  });

  it.each(FUZZ_MODES)('%s: records a bot that faces another way, without ending the run', (mode) => {
    const source = cc3dLevel(['#######', '#@...X#', '#.....#', '###b###', '#######'], {
      glyphs: { b: { mob: { kind: 'bot_static', dir: 'S' } } }
    });
    const converted = convert(source);
    expect(runMode(source, converted, SEED, mode, PRESSES).facingDrift).toBeUndefined();
    for (const bot of converted.entities) bot.dir = 'W';
    const result = runMode(source, converted, SEED, mode, PRESSES);
    expect(result.mismatch).toBeNull();
    expect(result.facingDrift).toBeDefined();
    expect(result.presses).toBe(PRESSES.length);
  });

  it('blocks a mismatch on an exact map that is new, sooner, of another kind or newly exact', () => {
    const before = plainReport([
      record(1),
      record(2, { mismatch: PLAYER_AT_5 }),
      record(3, { mismatch: PLAYER_AT_5 }),
      record(4, { mismatch: PLAYER_AT_5 }, { verdict: 'approx' }),
      record(5, { mismatch: PLAYER_AT_5 }),
      record(6, { mismatch: { at: 1, kind: END_TICK_KIND, detail: '' } })
    ]);
    const after = plainReport([
      record(1, { mismatch: PLAYER_AT_5 }),
      record(2, { mismatch: { ...PLAYER_AT_5, at: 4 } }),
      record(3, { mismatch: { ...PLAYER_AT_5, kind: 'cells' } }),
      record(4, { mismatch: PLAYER_AT_5 }),
      record(5, { mismatch: { ...PLAYER_AT_5, at: 6 } }),
      record(6, { mismatch: PLAYER_AT_5, clockDrift: 5 })
    ]);
    const comparison = compareReports(before, after);
    expect(comparison.modes[0].newOnExact).toEqual([1, 2, 3, 4, 6]);
    expect(comparison.modes[0].moved).toEqual([2, 3, 5]);
    expect(comparison.modes[0].afterDrift).toEqual([6]);
    expect(blockingOf(comparison)).toEqual(['plain 1', 'plain 2', 'plain 3', 'plain 4', 'plain 6']);
    expect(comparisonMarkdown(comparison)).toContain('1 2 3 4 6(drift)');
  });

  it('lists exceptions, failures, approximate maps, stops, fixes and facings apart', () => {
    const thrown = { at: 1, kind: 'exception', detail: '' };
    const before = plainReport([
      record(1),
      record(2),
      record(3),
      record(4, { mismatch: PLAYER_AT_5 }),
      record(5, { mismatch: PLAYER_AT_5 }),
      record(6, { mismatch: PLAYER_AT_5 }),
      record(7),
      record(8, { mismatch: { at: 1, kind: END_TICK_KIND, detail: '' } })
    ]);
    const after = plainReport([
      record(1, { mismatch: thrown }, { verdict: 'approx' }),
      record(2, {}, { verdict: 'failed', results: {} }),
      record(3, { mismatch: PLAYER_AT_5 }, { verdict: 'approx' }),
      record(4),
      record(5, { stop: 'looping' }),
      record(6, { stop: 'monster_timing' }),
      record(7, { facingDrift: 1 }, { earlyStart: 'moved' }),
      record(8)
    ]);
    const comparison = compareReports(before, after);
    const [plain] = comparison.modes;
    expect(plain.newExceptions).toEqual([1]);
    expect(comparison.newFailures).toEqual([2]);
    expect(plain.newOnApprox).toEqual([3]);
    expect(plain.fixed).toEqual([4]);
    expect(plain.stopChanged).toEqual([5, 6]);
    expect(plain.endTickChanged).toEqual([8]);
    expect(plain.newFacing).toEqual([7]);
    expect(comparison.newEarlyStart).toEqual([7]);
    expect(comparison.verdictChanged.map((change) => change.seed)).toEqual([1, 2, 3]);
    expect(comparison.leftExact).toEqual([1, 2, 3]);
    expect(blockingOf(comparison)).toEqual(['convert 2', 'left-exact 1', 'left-exact 2', 'left-exact 3', 'early-start 7', 'plain 1', 'plain 5', 'plain 6']);
  });

  it('blocks a clean run on an exact map that now stops early, and lists the runs that play fewer presses', () => {
    const whole = { presses: SHORT_WALK };
    const before = plainReport([record(1, whole), record(2, whole), record(3, whole), record(4, { ...whole, stop: 'looping' }), record(5, whole)]);
    const after = plainReport([
      record(1, { presses: 1, stop: 'monster_timing' }),
      record(2, { presses: 2, stop: 'looping' }),
      record(3, { presses: 2, stop: 'looping' }, { verdict: 'approx' }),
      record(4, { ...whole, stop: 'looping' }),
      record(5, { presses: 2, stop: 'ended' })
    ]);
    const comparison = compareReports(before, after);
    expect(comparison.modes[0].newPartialStop).toEqual([1, 2]);
    expect(comparison.modes[0].fewerPresses).toEqual([1, 2, 3, 5]);
    expect(blockingOf(comparison)).toEqual(['left-exact 3', 'plain 1', 'plain 2']);
  });

  it('blocks what left exact unless expected, a watched family and, when asked, every start difference', () => {
    const family = { family: 'stacked' as const, verdict: 'approx' as const };
    const before = plainReport([record(1), record(2, { mismatch: PLAYER_AT_5 }), record(3, {}, family), record(4, {}, { earlyStart: 'x' }), record(5, { facingDrift: 90 })]);
    const after = plainReport([
      record(1, {}, { verdict: 'approx' }),
      record(2, { mismatch: { ...PLAYER_AT_5, at: 1 } }, { verdict: 'approx' }),
      record(3, { mismatch: PLAYER_AT_5 }, family),
      record(4, {}, { earlyStart: 'x' }),
      record(5, { facingDrift: 1 })
    ]);
    const comparison = compareReports(before, after);
    expect(comparison.modes[0].newOnApprox).toEqual([2, 'stacked:3']);
    expect(comparison.modes[0].newFacing).toEqual([5]);
    expect(compareReports(after, before).modes[0].goneFacing).toEqual([5]);
    expect(blockingOf(comparison)).toEqual(['left-exact 1', 'left-exact 2']);
    vi.stubEnv('CC3D_FUZZ_EXPECTED_LEFT', '1, 2');
    vi.stubEnv('CC3D_FUZZ_WATCH', 'stacked');
    vi.stubEnv('CC3D_FUZZ_REQUIRE_START', '1');
    const gate = gateFromEnv(FUZZ_FAMILIES);
    expect(blockingOf(comparison, gate)).toEqual(['start 4', 'plain stacked:3']);
    expect(comparisonMarkdown(comparison, gate)).toContain('Blocking: 2. Maps that left exact: 2.');
  });

  it('blocks another difference at the same place, and an exception on a map that turns exact', () => {
    const boom = { at: 0, kind: 'exception', detail: 'boom' };
    const before = plainReport([record(1, { mismatch: PLAYER_AT_5 }), record(2, { mismatch: boom }, { verdict: 'approx' }), record(3, { mismatch: boom })]);
    const after = plainReport([record(1, { mismatch: { ...PLAYER_AT_5, detail: 'elsewhere' } }), record(2, { mismatch: boom }), record(3, { mismatch: boom })]);
    const [plain] = compareReports(before, after).modes;
    expect(plain.newOnExact).toEqual([1]);
    expect(plain.newExceptions).toEqual([2]);
  });

  it('refuses settings that would leave the gate open', () => {
    vi.stubEnv('CC3D_FUZZ_WATCH', 'no-such-family');
    expect(() => gateFromEnv(FUZZ_FAMILIES)).toThrow('CC3D_FUZZ_WATCH');
    vi.stubEnv('CC3D_FUZZ_WATCH', '');
    vi.stubEnv('CC3D_FUZZ_REPLAY', '42');
    expect(() => refuseReplayWithBaseline()).not.toThrow();
    vi.stubEnv('CC3D_FUZZ_BASELINE', 'somewhere');
    expect(() => refuseReplayWithBaseline()).toThrow('CC3D_FUZZ_REPLAY');
    expect(() => familiesBaselinePath(join('local', 'none', 'cc3d-fuzz.json'), 'families.json', true)).toThrow('families.json');
    expect(familiesBaselinePath(join('local', 'none', 'cc3d-fuzz.json'), 'families.json', false)).toBeNull();
  });

  /** An Epoxy that alone does something to its player on its first accepted press. */
  function onEpoxyStep(change: (player: ReturnType<GameEngine['getPlayer']>) => void): void {
    const move = GameEngine.prototype.attemptPlayerMove;
    vi.spyOn(GameEngine.prototype, 'attemptPlayerMove').mockImplementation(function (this: GameEngine, dir: Direction) {
      const accepted = move.call(this, dir);
      change(this.getPlayer());
      return accepted;
    });
  }

  const drown = (player: ReturnType<GameEngine['getPlayer']>): void => {
    player.alive = false;
    player.deathReasonKey = 'hud.messages.death_water';
  };

  it('lockstep: keeps an end that only Epoxy reaches as a death mismatch', () => {
    const source = cc3dLevel(['######', '#@..X#', '######']);
    onEpoxyStep(drown);
    expect(runMode(source, convert(source), SEED, 'lockstep', ['E']).mismatch?.kind).toBe('alive');
  });

  it('lockstep: keeps an end at another cell, and one the CC3D player reaches after his step, apart from end_tick', () => {
    const water = cc3dLevel(['#####', '#@WX#', '#####']);
    onEpoxyStep((player) => {
      drown(player);
      player.y += 1;
    });
    expect(runMode(water, convert(water), SEED, 'lockstep', ['E']).mismatch?.kind).not.toBe(END_TICK_KIND);
    vi.restoreAllMocks();
    // The force floors carry the CC3D player on to the water well after the step under way.
    const carried = cc3dLevel(['########', '#@>>>WX#', '########']);
    onEpoxyStep((player) => {
      drown(player);
      player.x = 5;
    });
    expect(runMode(carried, convert(carried), SEED, 'lockstep', ['E']).mismatch?.kind).toBe('alive');
  });

  it('lockstep: keeps a death of another cause than those of the step start apart from end_tick', () => {
    const source = cc3dLevel(['#####', '#@WX#', '#####']);
    const renamed = <T extends ReturnType<GameEngine['getPlayer']>>(player: T): T => {
      if (!player.alive) player.deathReasonKey = 'hud.messages.death_monster';
      return player;
    };
    const epoxy = GameEngine.prototype.getPlayer;
    const cc3d = Cc3dEngine.prototype.getPlayer;
    vi.spyOn(GameEngine.prototype, 'getPlayer').mockImplementation(function (this: GameEngine) {
      return renamed(epoxy.call(this));
    });
    vi.spyOn(Cc3dEngine.prototype, 'getPlayer').mockImplementation(function (this: Cc3dEngine) {
      return renamed(cc3d.call(this));
    });
    expect(runMode(source, convert(source), SEED, 'lockstep', ['E']).mismatch?.kind).toBe('alive');
  });

  it('refuses to compare runs that did not play the same maps the same way', () => {
    const report = plainReport([record(1)]);
    expect(() => compareReports({ ...report, moves: SHORT_WALK + 1 }, report)).toThrow('moves');
    expect(() => compareReports({ ...report, seedStart: SEED + 1 }, report)).toThrow('seedStart');
    expect(() => compareReports({ ...report, modes: ['settle'] }, report)).toThrow('modes');
    expect(() => compareReports(plainReport([record(1, {}, { hash: 'other' })]), report)).toThrow('other maps');
    expect(() => compareReports({ ...report, seedCount: 2 }, report)).toThrow('seedCount');
    expect(() => compareReports({ ...report, format: REPORT_FORMAT - 1 }, report)).toThrow('format');
    // Same head, but a map the baseline does not hold.
    expect(() => compareReports(report, plainReport([record(2)]))).toThrow('other maps');
  });

  it('hashes each map with its moves', () => {
    const hashOf = (seed: number, moves: number): string => fuzzSeed(seed, [], moves).hash;
    expect(hashOf(SEED, SHORT_WALK)).not.toBe(hashOf(SEED + 1, SHORT_WALK));
    expect(hashOf(SEED, SHORT_WALK)).not.toBe(hashOf(SEED, SHORT_WALK + 1));
  });

  it('calls a conversion exact only with nothing approximated and nothing lost', () => {
    const entry = { key: 'thing', count: 1, reason: 'why' };
    expect(verdictOf({ approx: [], lost: [] })).toEqual({ keys: [], verdict: 'exact' });
    expect(verdictOf({ approx: [entry], lost: [] })).toEqual({ keys: ['thing'], verdict: 'approx' });
    expect(verdictOf({ approx: [], lost: [entry] })).toEqual({ keys: ['lost:thing'], verdict: 'approx' });
  });

  it('takes a press as accepted when either engine alone takes it', () => {
    const source = cc3dLevel(ROOM);
    const converted = convert(source);
    vi.spyOn(DifferentialPair.prototype, 'compare').mockReturnValue(null);
    // Epoxy refuses everything: only the CC3D engine says that play has started.
    const epoxy = vi.spyOn(GameEngine.prototype, 'attemptPlayerMove').mockReturnValue(false);
    expect(refusedLead(source, converted, SEED, ['E', 'E'])).toBe(0);
    // CC3D refuses the wall, Epoxy alone starts a step without having moved yet.
    epoxy.mockImplementation(function (this: GameEngine) {
      this.getPlayer().moveCooldown = 1;
      return true;
    });
    expect(refusedLead(source, converted, SEED, ['N', 'N'])).toBe(0);
  });

  it('stops dropping presses when a refused one changed something', () => {
    const source = cc3dLevel(ROOM);
    const converted = convert(source);
    vi.spyOn(GameEngine.prototype, 'attemptPlayerMove').mockImplementation(function (this: GameEngine) {
      this.getTerrain()[WRONG_WALL.y][WRONG_WALL.x] = 'wall';
      return false;
    });
    expect(refusedLead(source, converted, SEED, ['N', 'N'])).toBe(0);
  });

  it('looks at the blocks and monsters before the first step', () => {
    const source = cc3dLevel(['#######', '#@...X#', '#.....#', '###b###', '#######'], { glyphs: { b: { mob: { kind: 'bot_static', dir: 'S' } } } });
    const converted = convert(source);
    expect(earlyStartOf(source, converted, SEED)).toBeUndefined();
    const entities = GameEngine.prototype.getEntities;
    vi.spyOn(GameEngine.prototype, 'getEntities').mockImplementation(function (this: GameEngine) {
      return this.getTick() > 0 ? [] : entities.call(this);
    });
    expect(earlyStartOf(source, converted, SEED)).toBeDefined();
  });

  it('reads the facing a bot shows rather than its direction', () => {
    const source = cc3dLevel(['#######', '#@...X#', '#.....#', '###b###', '#######'], { glyphs: { b: { mob: { kind: 'bot_static', dir: 'S' } } } });
    const converted = convert(source);
    const entities = GameEngine.prototype.getEntities;
    vi.spyOn(GameEngine.prototype, 'getEntities').mockImplementation(function (this: GameEngine) {
      return entities.call(this).map((entity) => ({ ...entity, facing: 'W' as const }));
    });
    expect(runMode(source, converted, SEED, 'plain', ['E']).facingDrift).toBeDefined();
  });

  it('keeps a monster death that only one engine has had', () => {
    const source = cc3dLevel(ROOM);
    vi.spyOn(DifferentialPair.prototype, 'compare').mockImplementation(function (this: DifferentialPair) {
      this.monsterTiming = true;
      return null;
    });
    // Tick by tick it is a mismatch; on settled moves it ends the run.
    expect(runMode(source, convert(source), SEED, 'lockstep', ['E']).mismatch?.kind).toBe('alive');
    expect(runMode(source, convert(source), SEED, 'settle', ['E', 'E'])).toMatchObject({ mismatch: null, presses: 1, stop: 'monster_timing' });
  });

  it('lockstep: waits for the end of a long slide before calling the run looping', () => {
    const source = cc3dLevel(['##################', '#@iiiiiiiiiiiii.X#', '##################'], {
      glyphs: { i: { stack: [{ kind: 'floor' }, { kind: 'ice' }] } }
    });
    const result = runMode(source, convert(source), SEED, 'lockstep', ['E']);
    expect(result).toEqual({ mismatch: null, presses: 1 });
  });

  it('lockstep: takes a player resting on a force floor as ready for his own move', () => {
    const source = cc3dLevel(['######', '#@f#X#', '#....#', '######'], {
      glyphs: { f: { stack: [{ kind: 'floor' }, { kind: 'force', dir: 'E' }] } }
    });
    const result = runMode(source, convert(source), SEED, 'lockstep', ['E', 'S']);
    expect(result).toEqual({ mismatch: null, presses: 2 });
  });

  it('refuses a baseline that is an output of the run, and an invalid number', () => {
    const output = join('local', 'cc3d-fuzz', 'cc3d-fuzz.json');
    expect(() => readBaseline(join('local', '.', 'cc3d-fuzz', 'cc3d-fuzz.json'), [output])).toThrow('output of this run');
    expect(readBaseline(undefined, [output])).toBeNull();
    for (const raw of ['many', '-1', '1.5']) {
      vi.stubEnv('CC3D_FUZZ_SEEDS', raw);
      expect(() => numberFromEnv('CC3D_FUZZ_SEEDS', 1)).toThrow('CC3D_FUZZ_SEEDS');
    }
    vi.stubEnv('CC3D_FUZZ_SEEDS', '');
    expect(numberFromEnv('CC3D_FUZZ_SEEDS', 7)).toBe(7);
  });
});

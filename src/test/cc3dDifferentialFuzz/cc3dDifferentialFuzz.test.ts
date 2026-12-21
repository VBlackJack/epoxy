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

import { beforeAll, describe, expect, it } from 'vitest';
import { cc3dLevel } from '../../core/cc3d/cc3dTestMaps';
import { convertCc3dLevel } from '../../core/cc3d/cc3dToEpoxy';
import type { Direction } from '../../core/types';
import { loadTestConfigs } from '../loadTestConfigs';
import { generateFuzzMap, fuzzMoves } from './generator';
import { compareReports, comparisonMarkdown, toJson, type FuzzReport } from './report';
import { END_TICK_KIND, FUZZ_MODES, fuzzSeed, runMode } from './runner';

const SEED = 1;
const DETERMINISM_SEEDS = [1, 2, 3, 4, 5, 6];
const SHORT_WALK = 60;
const ROOM = ['#######', '#@...X#', '#.....#', '#######'];
const PRESSES: Direction[] = ['E', 'E', 'S', 'W', 'N'];
/** A wall where the source level has floor, one step to the player's right. */
const WRONG_WALL = { x: 2, y: 1 };

function report(): FuzzReport {
  const maps = DETERMINISM_SEEDS.map((seed) => fuzzSeed(seed, FUZZ_MODES, SHORT_WALK));
  return { seedStart: SEED, seedCount: maps.length, moves: SHORT_WALK, modes: [...FUZZ_MODES], maps };
}

describe('CC3D differential fuzz', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('builds the same map and moves from the same seed, and other ones from another seed', () => {
    const first = generateFuzzMap(SEED);
    const second = generateFuzzMap(SEED);
    expect(second.rows).toEqual(first.rows);
    expect(second.level).toEqual(first.level);
    expect(fuzzMoves(SEED, SHORT_WALK)).toEqual(fuzzMoves(SEED, SHORT_WALK));
    expect(generateFuzzMap(SEED + 1).rows).not.toEqual(first.rows);
  });

  it('writes a byte-identical report for the same range', () => {
    const first = report();
    expect(toJson(report())).toBe(toJson(first));
    expect(JSON.parse(toJson(first))).toEqual(JSON.parse(JSON.stringify(first)));
    expect(first.maps.every((map) => map.verdict !== 'failed')).toBe(true);
  });

  it.each(FUZZ_MODES)('%s: finds no difference on a plain room and its conversion', (mode) => {
    const source = cc3dLevel(ROOM);
    const result = runMode(source, convertCc3dLevel(source).level, SEED, mode, PRESSES);
    expect(result.mismatch).toBeNull();
  });

  it.each(FUZZ_MODES)('%s: reports a level that does differ', (mode) => {
    const source = cc3dLevel(ROOM);
    const converted = convertCc3dLevel(source).level;
    converted.terrain[WRONG_WALL.y][WRONG_WALL.x] = 'wall';
    const result = runMode(source, converted, SEED, mode, PRESSES);
    expect(result.mismatch).not.toBeNull();
  });

  it('lockstep: keeps the earlier end of a level on water apart as end_tick', () => {
    const source = cc3dLevel(['#####', '#@WX#', '#####']);
    const result = runMode(source, convertCc3dLevel(source).level, SEED, 'lockstep', ['E']);
    expect(result.mismatch?.kind).toBe(END_TICK_KIND);
  });

  it.each(FUZZ_MODES)('%s: reads a shooter and its shots as the launcher and shots of the conversion', (mode) => {
    const source = cc3dLevel(['#########', '#@.....X#', '#.......#', '#S.....##', '#########'], {
      glyphs: { S: { mob: { kind: 'laser_shooter', dir: 'E' } } }
    });
    const result = runMode(source, convertCc3dLevel(source).level, SEED, mode, ['E', 'E', 'W', 'W']);
    expect(result.mismatch).toBeNull();
  });

  it('lockstep: marks a key taken at the start of the step, and goes on comparing', () => {
    const source = cc3dLevel(['######', '#@r.X#', '######']);
    const result = runMode(source, convertCc3dLevel(source).level, SEED, 'lockstep', ['E', 'E', 'E']);
    expect(result).toEqual({ mismatch: expect.objectContaining({ kind: END_TICK_KIND }), earlyPickup: true });
  });

  it('lists a mismatch the baseline did not have on an exact map as new, and a gone one as fixed', () => {
    const clean: FuzzReport = {
      seedStart: SEED,
      seedCount: 2,
      moves: SHORT_WALK,
      modes: ['plain'],
      maps: [
        { seed: 1, verdict: 'exact', keys: [], features: [], results: { plain: { mismatch: null } } },
        { seed: 2, verdict: 'exact', keys: [], features: [], results: { plain: { mismatch: { at: 1, kind: 'player', detail: '' } } } }
      ]
    };
    const other: FuzzReport = {
      ...clean,
      maps: [
        { ...clean.maps[0], results: { plain: { mismatch: { at: 2, kind: 'cells', detail: '' } } } },
        { ...clean.maps[1], verdict: 'approx', results: { plain: { mismatch: null } } }
      ]
    };
    const [plain] = compareReports(clean, other).modes;
    expect(plain.newOnExact).toEqual([1]);
    expect(plain.fixed).toEqual([2]);
    expect(compareReports(clean, other).verdictChanged).toEqual([{ seed: 2, from: 'exact', to: 'approx' }]);
    expect(comparisonMarkdown(compareReports(clean, other))).toContain('## plain');
  });
});

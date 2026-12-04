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

import { beforeEach, describe, expect, it } from 'vitest';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { createTestBundle, loadTestConfigs } from '../test/loadTestConfigs';
import { DOOR_ORDER_MAX_WALKS, doorOrderAllowance, LevelValidator, ValidateWorkMeter } from './LevelValidator';
import { CompiledLevel, EntityPlacement } from './types';

const BYPASS = 'validator.issues.socket_bypass.label';
const UNREACHABLE_CHIPS = 'validator.issues.unreachable_chips.label';
const UNREACHABLE_EXIT = 'validator.issues.unreachable_exit.label';
/**
 * Most reach walks one validation may run: the greedy walk plus the door order search cap. A guard on the walk cap:
 * it fails if the cap is raised or a new walkReach call site appears.
 */
const MAX_REACH_WALKS = 1 + DOOR_ORDER_MAX_WALKS;
/**
 * Cell work of validating the 128 by 128 comb, as the validator's meter counts it (queue steps, ranking flood steps,
 * slide paths, grid scans, per-mask visited grids and per-walk grid copies). Measured at 159,346,729 cells (2 walks,
 * 84 passes) on 2026-11-05; the bound is about 1.5 times that. It replaces a wall-clock bound, so it fails on a
 * regression in work and never on a loaded machine.
 */
const COMB_CELL_BUDGET = 239_000_000;
/**
 * Cell work of validating the pathological no-exit level, counted as for the comb. Measured at 1,457,858 cells
 * (33 walks, 264 passes) on 2026-11-05; the bound is about 1.5 times that.
 */
const PATHOLOGICAL_CELL_BUDGET = 2_190_000;
/** Side of the comb level of the timing test. */
const COMB_SIDE = 128;
/** Distance between two teeth of the comb (a wall column separates them). */
const COMB_TOOTH_STRIDE = 2;
/** Rows of a tooth that hold a door. */
const COMB_DOOR_ROWS: readonly number[] = [4, 44, 84];
/** Rows of a tooth that are ice, and the row of its water cell. */
const COMB_ICE_ROWS: readonly number[] = [10, 11, 12, 50, 51, 90, 91];
const COMB_WATER_ROW = 120;

const TERRAIN_CODES: Record<string, string> = {
  '#': 'wall',
  '.': 'floor',
  P: 'floor',
  E: 'exit',
  S: 'socket',
  W: 'water',
  F: 'fire',
  I: 'ice',
  Y: 'door_yellow',
  A: 'appearing_wall'
};
const ITEM_CODES: Record<string, { terrain: string; item: string }> = {
  c: { terrain: 'floor', item: 'chip' },
  y: { terrain: 'floor', item: 'key_yellow' },
  b: { terrain: 'floor', item: 'boots_water' },
  f: { terrain: 'floor', item: 'boots_fire' }
};

function grid(rows: string[], extra: { chipsRequired?: number; entities?: EntityPlacement[] } = {}): CompiledLevel {
  let start = { x: -1, y: -1 };
  const terrain: string[][] = [];
  const items: (string | null)[][] = [];
  rows.forEach((row, y) => {
    terrain.push([]);
    items.push([]);
    [...row].forEach((ch, x) => {
      if (ch === 'P') start = { x, y };
      const withItem = ITEM_CODES[ch];
      terrain[y].push(withItem ? withItem.terrain : TERRAIN_CODES[ch]);
      items[y].push(withItem ? withItem.item : null);
    });
  });
  return {
    id: 'door_ranking_grid',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 100,
    chipsRequired: extra.chipsRequired ?? 0,
    playerStart: { ...start, dir: 'S' },
    terrain,
    items,
    entities: extra.entities ?? [],
    trapLinks: [],
    cloneLinks: []
  };
}

const keys = (level: CompiledLevel): string[] => LevelValidator.validate(level).issues.map((i) => i.i18nKey);

describe('which scarce-key door opens first', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  it('keeps the key from a door that joins two rooms already reached', () => {
    // One yellow key, two yellow doors. The left door joins two cells the walk already reaches; the right one
    // opens the chip room. Water between the rooms must not make the left door look as rewarding.
    const level = grid(
      ['###########', '#Py.......#', '#.####Y#Y##', '#......W.c#', '########S##', '########E##', '###########'],
      { chipsRequired: 1 }
    );
    const found = keys(level);
    expect(found).not.toContain(UNREACHABLE_CHIPS);
    expect(found).not.toContain(UNREACHABLE_EXIT);
    expect(LevelValidator.validate(level).stats.reachableChips).toBe(1);
  });

  it('keeps the key from a door whose entry slides on ice into water', () => {
    // The left door shows an ice column ending in water: the slide drowns. The right door leads to the chip.
    const level = grid(
      ['###########', '#P.y.....##', '###Y###Y###', '###I###cSE#', '###I###.###', '###WWWW.###', '###########'],
      { chipsRequired: 1 }
    );
    const found = keys(level);
    expect(found).not.toContain(UNREACHABLE_CHIPS);
    expect(found).not.toContain(UNREACHABLE_EXIT);
    expect(LevelValidator.validate(level).stats.reachableExit).toBe(true);
  });

  it('survives both traps in one level, with the real door listed last', () => {
    // One key; the joining door and the drowning door are met before the door that leads to the chip.
    const level = grid(
      [
        '#############',
        '#Py.........#',
        '#.##Y#Y###Y##',
        '#....#I###.c#',
        '######I###E##',
        '######WWWW.##',
        '#############'
      ],
      { chipsRequired: 1 }
    );
    const found = keys(level);
    expect(found).not.toContain(UNREACHABLE_CHIPS);
    expect(found).not.toContain(UNREACHABLE_EXIT);
  });
});

/** Scarce doors of the pathological level, and the keys it holds. */
const PATHOLOGICAL_DOORS = 12;
const PATHOLOGICAL_KEYS = 3;

/** A spine with a few yellow keys and many yellow doors, each over a dead end; the exit is walled in for good. */
function pathologicalLevel(): CompiledLevel {
  const width = 5 + 2 * PATHOLOGICAL_DOORS + 1;
  const wall = '#'.repeat(width);
  const spine = `#P${'y'.repeat(PATHOLOGICAL_KEYS)}${'.'.repeat(2 * PATHOLOGICAL_DOORS - PATHOLOGICAL_KEYS + 2)}#`;
  const doors = `#####${'Y#'.repeat(PATHOLOGICAL_DOORS)}#`;
  const deadEnds = `#####${'c#'.repeat(PATHOLOGICAL_DOORS)}#`;
  const sealedExit = `${'#'.repeat(width - 2)}E#`;
  // The other keys exist (a door needs a key somewhere on the level) but lie behind walls.
  const sealedKeys = `${'#y'.repeat(PATHOLOGICAL_DOORS - PATHOLOGICAL_KEYS)}`.padEnd(width, '#');
  return grid([wall, spine, doors, deadEnds, sealedExit, sealedKeys, wall]);
}

describe('door order search', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  // One reachable yellow key (a second lies behind walls), two yellow doors: the left one hides a chip (it
  // ranks first), the right one the exit.
  const oneDiscrepancy = (): CompiledLevel =>
    grid(['#########', '#Py....##', '####Y#Y##', '####c#E##', '#y#######', '#########']);

  // Two reachable yellow keys (two more behind walls), four doors. Twice a decoy over a chip outranks the
  // door that matters, so the right order differs from the greedy one in two places.
  const twoDiscrepancies = (): CompiledLevel =>
    grid([
      '###########',
      '#Pyy...####',
      '####Y#Y####',
      '####c#...##',
      '######Y#Y##',
      '######c#E##',
      '#y#y#######',
      '###########'
    ]);

  // Three reachable yellow keys (three more behind walls), six doors in a chain. At each stage a decoy over a
  // chip outranks the door that matters, so the right order differs from the greedy one in three places.
  const threeDiscrepancies = (): CompiledLevel =>
    grid([
      '#############',
      '#Pyyy...#####',
      '#####Y#Y#####',
      '#####c#...###',
      '#######Y#Y###',
      '#######c#...#',
      '#########Y#Y#',
      '#########c#E#',
      '#y#y#y#######',
      '#############'
    ]);

  it('reaches the exit when the greedy order is wrong in one place', () => {
    const level = oneDiscrepancy();
    const report = LevelValidator.validate(level);
    expect(report.stats.reachableExit).toBe(true);
    expect(report.issues.map((i) => i.i18nKey)).not.toContain(UNREACHABLE_EXIT);
    expect(report.valid).toBe(true);
    // The greedy walk alone misses it.
    const greedy = LevelValidator.validate(level, undefined, { doorOrderSearch: false });
    expect(greedy.stats.reachableExit).toBe(false);
    expect(greedy.issues.map((i) => i.i18nKey)).toContain(UNREACHABLE_EXIT);
  });

  it('reaches the exit when the greedy order is wrong in two places', () => {
    const level = twoDiscrepancies();
    const report = LevelValidator.validate(level);
    expect(report.stats.reachableExit).toBe(true);
    expect(report.issues.map((i) => i.i18nKey)).not.toContain(UNREACHABLE_EXIT);
    expect(report.valid).toBe(true);
    const greedy = LevelValidator.validate(level, undefined, { doorOrderSearch: false });
    expect(greedy.stats.reachableExit).toBe(false);
  });

  it('gives the same verdict on every run', () => {
    const first = JSON.stringify(LevelValidator.validate(twoDiscrepancies()));
    expect(JSON.stringify(LevelValidator.validate(twoDiscrepancies()))).toBe(first);
  });

  it('needs the deep search when the greedy order is wrong in three places', () => {
    const level = threeDiscrepancies();
    const greedy = LevelValidator.validate(level, undefined, { doorOrderSearch: false });
    expect(greedy.stats.reachableExit).toBe(false);
    const shallow = LevelValidator.validate(level);
    expect(shallow.stats.reachableExit).toBe(false);
    expect(shallow.issues.map((i) => i.i18nKey)).toContain(UNREACHABLE_EXIT);
    const deep = LevelValidator.validate(level, undefined, { doorOrderSearch: 'deep' });
    expect(deep.stats.reachableExit).toBe(true);
    expect(deep.issues.map((i) => i.i18nKey)).not.toContain(UNREACHABLE_EXIT);
    expect(deep.valid).toBe(true);
  });

  it('gives the same deep verdict on every run', () => {
    const run = (): string => JSON.stringify(LevelValidator.validate(threeDiscrepancies(), undefined, { doorOrderSearch: 'deep' }));
    expect(run()).toBe(run());
  });

  it('sizes the retry allowance by mode and never gives the deep search less than the default', () => {
    const cases: [number, number, number][] = [
      // walk 0 steps, default allowance, deep allowance
      [0, 20_000, 200_000],
      [100_000, 26_250, 106_250],
      [180_000, 31_250, 31_250],
      [200_000, 32_500, 32_500],
      [300_000, 38_750, 38_750],
      [10_000_000, 400_000, 400_000]
    ];
    for (const [walk0, shallow, deep] of cases) {
      expect(doorOrderAllowance(walk0, true)).toBe(shallow);
      expect(doorOrderAllowance(walk0, 'deep')).toBe(deep);
      expect(doorOrderAllowance(walk0, 'deep')).toBeGreaterThanOrEqual(doorOrderAllowance(walk0, true));
    }
  });

  it('stops the deep search at 64 walks', () => {
    let walks = 0;
    const decision = { chosen: 'a', ranked: ['a', 'b', 'c'] };
    const outcome = { collectedChips: 0, reachableExit: false, decisions: Array.from({ length: 6 }, () => decision), steps: 1, aborted: false };
    const search = (LevelValidator as unknown as {
      searchDoorOrders: (w: typeof outcome, r: () => typeof outcome, m: () => number, mode: boolean | 'deep') => unknown;
    }).searchDoorOrders.bind(LevelValidator);
    search(outcome, () => (walks++, outcome), () => 1, 'deep');
    expect(walks).toBe(64);
    walks = 0;
    search(outcome, () => (walks++, outcome), () => 1, true);
    expect(walks).toBe(32);
  });

  it('gives up within its budget on a level with no way out, and still reports it unreachable', () => {
    const level = pathologicalLevel();
    const doors = level.terrain.flat().filter((id) => id === 'door_yellow').length;
    expect(doors).toBe(PATHOLOGICAL_DOORS);
    const meter: ValidateWorkMeter = { cells: 0, walks: 0, passes: 0, blockNodes: 0 };
    const report = LevelValidator.validate(level, undefined, { meter });
    expect(meter.walks).toBeLessThanOrEqual(MAX_REACH_WALKS);
    expect(meter.cells).toBeLessThanOrEqual(PATHOLOGICAL_CELL_BUDGET);
    expect(report.stats.reachableExit).toBe(false);
    expect(report.issues.map((i) => i.i18nKey)).toContain(UNREACHABLE_EXIT);
    expect(report.valid).toBe(false);
  });
});

describe('socket bypass and hazards', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  it('does not cross water without boots when the level has no block', () => {
    expect(keys(grid(['########', '#P.cWE##', '########'], { chipsRequired: 1 }))).not.toContain(BYPASS);
  });

  it('crosses water with the boots picked up on the way', () => {
    expect(keys(grid(['########', '#PbcWE##', '########'], { chipsRequired: 1 }))).toContain(BYPASS);
  });

  it('keeps water walkable when the level has a block, which can fill it', () => {
    const block: EntityPlacement = { type: 'dirt_block', x: 2, y: 2, dir: 'S' };
    const level = grid(['########', '#P.cWE##', '#..#####', '########'], { chipsRequired: 1, entities: [block] });
    expect(keys(level)).toContain(BYPASS);
  });

  it('does not cross fire with water boots', () => {
    expect(keys(grid(['########', '#PbcFE##', '########'], { chipsRequired: 1 }))).not.toContain(BYPASS);
    expect(keys(grid(['########', '#PfcFE##', '########'], { chipsRequired: 1 }))).toContain(BYPASS);
  });

  it('judges a touch-revealed cell like the main walk', () => {
    const plain = grid(['########', '#P.cAE##', '########'], { chipsRequired: 1 });
    expect(keys(plain)).not.toContain(BYPASS);
    expect(keys(plain)).toContain(UNREACHABLE_EXIT);

    // A tile that reveals ground on touch is crossed by both walks.
    const bundle = createTestBundle();
    bundle.tiles.tiles.appearing_wall = { ...bundle.tiles.tiles.appearing_wall, revealsToOnTouch: 'floor' };
    ConfigRegistry.applyConfigs(bundle);
    const found = keys(plain);
    expect(found).toContain(BYPASS);
    expect(found).not.toContain(UNREACHABLE_EXIT);
  });
});

/** A comb: a spine along the top, teeth going down with scarce-key doors, ice runs and a water cell each. */
function combLevel(): CompiledLevel {
  const terrain: string[][] = Array.from({ length: COMB_SIDE }, () => new Array<string>(COMB_SIDE).fill('wall'));
  const items: (string | null)[][] = Array.from({ length: COMB_SIDE }, () => new Array<string | null>(COMB_SIDE).fill(null));
  for (let x = 1; x < COMB_SIDE - 1; x++) terrain[1][x] = 'floor';
  let bootToggle = false;
  for (let x = 1; x < COMB_SIDE - 1; x += COMB_TOOTH_STRIDE) {
    for (let y = 2; y < COMB_SIDE - 1; y++) terrain[y][x] = 'floor';
    for (const y of COMB_DOOR_ROWS) terrain[y][x] = 'door_yellow';
    for (const y of COMB_ICE_ROWS) terrain[y][x] = 'ice';
    terrain[COMB_WATER_ROW][x] = bootToggle ? 'fire' : 'water';
    // One key per tooth on the spine and a boot of one of two kinds just below the first door.
    items[1][x] = 'key_yellow';
    items[COMB_DOOR_ROWS[0] - 1][x] = bootToggle ? 'boots_fire' : 'boots_water';
    bootToggle = !bootToggle;
  }
  terrain[COMB_SIDE - 2][COMB_SIDE - 2] = 'exit';
  return {
    id: 'comb',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { x: 1, y: 1, dir: 'S' },
    terrain,
    items,
    entities: [],
    trapLinks: [],
    cloneLinks: []
  };
}

/** Passes alone in about 4 s; only needs headroom when the whole suite runs in parallel. */
const HEAVY_TEST_TIMEOUT_MS = 30_000;

describe('door ranking cost', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  it('validates a big comb of scarce-key doors, ice and boots within a work budget', () => {
    const level = combLevel();
    const doors = level.terrain.flat().filter((id) => id === 'door_yellow').length;
    expect(doors).toBeGreaterThanOrEqual(150);
    const meter: ValidateWorkMeter = { cells: 0, walks: 0, passes: 0, blockNodes: 0 };
    const report = LevelValidator.validate(level, undefined, { meter });
    expect(meter.walks).toBeLessThanOrEqual(MAX_REACH_WALKS);
    expect(meter.cells).toBeLessThanOrEqual(COMB_CELL_BUDGET);
    expect(report.stats.exitCount).toBe(1);
  }, HEAVY_TEST_TIMEOUT_MS);

  it('reports the same with a work meter as without, the meter only observes', () => {
    const level = combLevel();
    const meter: ValidateWorkMeter = { cells: 0, walks: 0, passes: 0, blockNodes: 0 };
    const metered = LevelValidator.validate(level, undefined, { meter });
    const plain = LevelValidator.validate(level);
    expect(meter.cells).toBeGreaterThan(0);
    expect(JSON.stringify(metered)).toBe(JSON.stringify(plain));
  }, HEAVY_TEST_TIMEOUT_MS);
});

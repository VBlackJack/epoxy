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

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { classifyLevel, EPOXY_COVERAGE } from './epoxyCoverage';
import { device, playSettled, playTimeline, room, withMob } from './cc3dEvidenceRig';
import type { EvidenceTimeline, SettledRun } from './cc3dEvidenceRig';
import { cc3dModel } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';
import type { Cc3dMobKind } from './model';

/**
 * Coverage evidence for a walking monster that reveals an appearing wall (the key appearing_wall_with_monster): each
 * kind the converter plays as a walking monster comes at the wall from each of the four sides, walks on after the
 * reveal, and leaves a clone machine into the wall. Both engines are played tick by tick and compared (see
 * cc3dEvidenceRig). Every kind agrees but the yellow golem, which Epoxy steers rather than lets walk, and the walker and the omni
 * once they leave a clone machine: those are pinned as differences.
 */

beforeEach(() => {
  loadTestConfigs();
});

type Side = 'N' | 'E' | 'S' | 'W';
const SIDES: readonly Side[] = ['N', 'E', 'S', 'W'];
/** The side a quarter turn clockwise takes an approach from the east to. */
const QUARTER_TURN: Record<Side, Side> = { E: 'S', S: 'W', W: 'N', N: 'E' };
const MONSTER = 'm';
const WALL = 'wall';
const APPEARING = 'appearing_wall_any';
const TERRAIN_STATES_WITH_REVEAL = 2;
/** The monster reverses at the wall it reveals, at the far end, and at the revealed wall again: two turns after the reveal. */
const MIN_REVERSALS = 3;

/** Walking monsters that bounce between the two ends of a corridor: they turn round on each blocked step. */
const BOUNCING_KINDS: readonly Cc3dMobKind[] = [
  'bouncer', 'baby_blinky', 'baby_screamer', 'blinky', 'screamer', 'limpa', 'limpy', 'legs_green', 'legs_red'
];
/** Walkers whose way is drawn at random when blocked: they agree at the fixed seed of the rig, nothing more is claimed. */
const RANDOM_KINDS: readonly Cc3dMobKind[] = ['walker', 'omni'];
/** A blue golem goes straight on and stops at the wall; snappy and nibble keep to their own axis and wait when lined up. */
const STRAIGHT_KIND: Cc3dMobKind = 'golem_blue';
const YELLOW_KIND: Cc3dMobKind = 'golem_yellow';
const AXIS_KINDS: readonly Cc3dMobKind[] = ['snappy', 'nibble'];
/** Limpa and limpy choose a side at a junction by turning left (limpa) or right (limpy) first: after a reveal at a T-junction their walk leaves the CC3D one. */
const JUNCTION_DIFFERS_KINDS: readonly Cc3dMobKind[] = ['limpa', 'limpy'];
/** Kinds with a turn preference that choose a side at the T-junction, and agree. */
const JUNCTION_AGREEING_KINDS: readonly Cc3dMobKind[] = ['bouncer', 'baby_blinky', 'baby_screamer', 'blinky', 'screamer', 'legs_green', 'legs_red'];
const WALKING_KINDS: readonly Cc3dMobKind[] = [...BOUNCING_KINDS, ...RANDOM_KINDS, STRAIGHT_KIND, ...AXIS_KINDS];

/** Rotates a grid a quarter turn clockwise. */
function rotate(rows: readonly string[]): string[] {
  const height = rows.length;
  return Array.from({ length: rows[0].length }, (_, x) => Array.from({ length: height }, (_, y) => rows[height - 1 - y][x]).join(''));
}

/** Turns a layout drawn for an approach from the west (the monster walks east) into the one for the given side. */
function layout(east: readonly string[], side: Side): string[] {
  let rows = [...east];
  for (let at: Side = 'E'; at !== side; at = QUARTER_TURN[at]) rows = rotate(rows);
  return room(...rows);
}

/** The player sealed in a corner cell, and a corridor with the monster one cell from the wall. */
const CORRIDOR = ['@#######', '#.m.Q...'];
/** Snappy chases the player, sealed in a pocket beyond the wall and off the monster's row, so that it goes on along the other axis. */
const CHASE_ARENA = ['.......', '.m.Q.#.', '.....#@', '.....#.'];
/** A T-junction just before the wall: the cell in front of it opens to both sides, so the turn preference chooses at the reveal. */
const T_JUNCTION = ['@##.####', '#.m.Q...', '###.####'];
/** The first state at which limpa and limpy leave CC3D at the T-junction: back at the junction after the first side branch, CC3D takes the same branch again and Epoxy the other one. */
const JUNCTION_FIRST_DIFFERENT_STATE = 4;
/** A bouncer one cell from ice, a force floor east, before the wall. */
/** The force floor glyph that pushes toward the wall from each side. */
const FORCE_GLYPH: Record<Side, string> = { E: '>', S: 'v', W: '<', N: '^' };
const CARRIED = { ice: '#.m.IQ...', ice_two_cells: '#.mIIQ...', force: '#.m.>Q...', force_two_cells: '#.m>>Q...' };
/** Nibble flees the player, sealed in a pocket behind it and off its row. */
const FLEE_ARENA = ['#......', '#..m.Q.', '@#.....', '#......'];

function baseOf(kind: Cc3dMobKind): readonly string[] {
  if (kind === 'snappy') return CHASE_ARENA;
  if (kind === 'nibble') return FLEE_ARENA;
  return CORRIDOR;
}

function walking(kind: Cc3dMobKind, dir: Side): Record<string, GlyphMeaning> {
  return { [MONSTER]: withMob(device('floor'), { kind, dir }) };
}

/** How many times the first body of a timeline turns right round (a step against the one before it). */
function reversals(frames: readonly string[]): number {
  const cells = frames.map((frame) => {
    const found = /@(\d+),(\d+)/.exec(frame);
    if (!found) throw new Error(`No body in the frame "${frame}"`);
    return { x: Number(found[1]), y: Number(found[2]) };
  });
  let turns = 0;
  let last: { x: number; y: number } | null = null;
  for (let i = 1; i < cells.length; i++) {
    const step = { x: cells[i].x - cells[i - 1].x, y: cells[i].y - cells[i - 1].y };
    if (step.x === 0 && step.y === 0) continue;
    if (last && last.x * step.x + last.y * step.y < 0) turns += 1;
    last = step;
  }
  return turns;
}

/** Both engines went through the same states, revealed the wall, and the CC3D side ends with a wall where the appearing wall stood. */
function expectSameReveal(t: EvidenceTimeline, label: string): void {
  expect(t.cc3d.terrain, label).toHaveLength(TERRAIN_STATES_WITH_REVEAL);
  expect(t.epoxy.terrain, label).toEqual(t.cc3d.terrain);
  expect(t.sameSequence, label).toBe(true);
  expect(t.sameFinal, label).toBe(true);
}

describe('a walking monster that reveals an appearing wall, from each side', () => {
  for (const kind of BOUNCING_KINDS) {
    it.each(SIDES)(`${kind} reveals the wall in phase from the %s and turns round twice more with CC3D`, (side) => {
      const t = playTimeline({ rows: layout(CORRIDOR, side), moves: '', glyphs: walking(kind, side) });
      expectSameReveal(t, `${kind} ${side}`);
      expect(reversals(t.cc3d.bodies), `${kind} ${side}`).toBeGreaterThanOrEqual(MIN_REVERSALS);
    });
  }

  for (const kind of RANDOM_KINDS) {
    it.each(SIDES)(`${kind} reveals the wall in phase from the %s and walks on with CC3D (the rig draws one way)`, (side) => {
      const t = playTimeline({ rows: layout(CORRIDOR, side), moves: '', glyphs: walking(kind, side) });
      expectSameReveal(t, `${kind} ${side}`);
      expect(t.cc3d.bodies.length, `${kind} ${side}`).toBeGreaterThan(MIN_REVERSALS);
    });
  }

  it.each(SIDES)('the blue golem reveals the wall in phase from the %s and stands against it, as in CC3D', (side) => {
    const t = playTimeline({ rows: layout(CORRIDOR, side), moves: '', glyphs: walking(STRAIGHT_KIND, side) });
    expectSameReveal(t, side);
    expect(t.cc3d.bodies).toHaveLength(2);
  });

  for (const kind of AXIS_KINDS) {
    it.each(SIDES)(`${kind} reveals the wall in phase from the %s and goes on along the other axis with CC3D`, (side) => {
      const t = playTimeline({ rows: layout(baseOf(kind), side), moves: '', glyphs: walking(kind, side) });
      expectSameReveal(t, `${kind} ${side}`);
      expect(t.cc3d.bodies.length, `${kind} ${side}`).toBeGreaterThan(TERRAIN_STATES_WITH_REVEAL);
    });
  }
});

describe('a walking monster that chooses a side at a T-junction just before the wall', () => {
  for (const kind of JUNCTION_AGREEING_KINDS) {
    it.each(SIDES)(`${kind} reveals the wall in phase from the %s and takes the same sides afterwards`, (side) => {
      const t = playTimeline({ rows: layout(T_JUNCTION, side), moves: '', glyphs: walking(kind, side) });
      expectSameReveal(t, `${kind} ${side}`);
      expect(t.cc3d.bodies.length, `${kind} ${side}`).toBeGreaterThan(MIN_REVERSALS);
    });
  }

  for (const kind of JUNCTION_DIFFERS_KINDS) {
    it.each(SIDES)(`${kind} differs from the %s: both reveal the wall, then the side taken at the junction is not the same`, (side) => {
      const t = playTimeline({ rows: layout(T_JUNCTION, side), moves: '', glyphs: walking(kind, side) });
      expect(t.cc3d.terrain, `${kind} ${side}`).toHaveLength(TERRAIN_STATES_WITH_REVEAL);
      expect(t.epoxy.terrain, `${kind} ${side}`).toEqual(t.cc3d.terrain);
      expect(t.sameSequence, `${kind} ${side}`).toBe(false);
      expect(t.cc3d.bodies.findIndex((frame, i) => frame !== t.epoxy.bodies[i]), `${kind} ${side}`).toBe(JUNCTION_FIRST_DIFFERENT_STATE);
    });

    it(`${kind} agrees with CC3D at the same junction when the wall is a plain wall: the difference is the reveal`, () => {
      const rows = room(...T_JUNCTION.map((row) => row.replace('Q', '#')));
      const t = playTimeline({ rows, moves: '', glyphs: walking(kind, 'E') });
      expect(t.sameSequence).toBe(true);
    });
  }
});

describe('a bouncer carried into the appearing wall by ice or a force floor, or sent there by a teleporter', () => {
  it.each(Object.entries(CARRIED))('reveals the wall in phase when carried by %s', (_name, row) => {
    for (const side of SIDES) {
      const t = playTimeline({ rows: layout(['@#########', row.replaceAll('>', FORCE_GLYPH[side])], side), moves: '', glyphs: walking('bouncer', side) });
      expectSameReveal(t, `${row} ${side}`);
    }
  });

  it.each(['t', 'k'])('reveals the wall in phase when it leaves the teleporter %s heading for it', (teleport) => {
    const t = playTimeline({ rows: room('@########', `#.${teleport}.Q....`, `#..m.${teleport}###`), moves: '', glyphs: walking('bouncer', 'E') });
    expectSameReveal(t, teleport);
  });
});

describe('a walking monster that leaves a clone machine into an appearing wall', () => {
  const GLYPHS = (kind: Cc3dMobKind): Record<string, GlyphMeaning> => ({
    x: device('clone_switch'),
    [MONSTER]: withMob(device('clone_machine', { dir: 'E' }), { kind, dir: 'E' })
  });
  const cloneInto = (kind: Cc3dMobKind, gap: string): EvidenceTimeline =>
    playTimeline({ rows: room(`@x${MONSTER}${gap}Q.....`), moves: '', glyphs: GLYPHS(kind) }, 'E');
  /** Floor cells between the machine and the wall: none, one, three. */
  const GAPS = ['', '.', '...'];
  /** The first gap at which the random walk of the copy leaves the CC3D one: two floor cells. */
  const RANDOM_DIVERGES_GAP = '..';
  const AGREEING_KINDS = WALKING_KINDS.filter((kind) => !RANDOM_KINDS.includes(kind));

  for (const kind of AGREEING_KINDS) {
    it(`${kind} is cloned and walks into the wall as the CC3D one does, with the wall beside the machine or farther off`, () => {
      for (const gap of GAPS) {
        const t = cloneInto(kind, gap);
        expect(t.sameSequence, `${kind} gap "${gap}"`).toBe(true);
        expect(t.sameFinal, `${kind} gap "${gap}"`).toBe(true);
        expect(t.epoxy.terrain, `${kind} gap "${gap}"`).toEqual(t.cc3d.terrain);
        // The copy is made and walks into the wall only when there is a cell for it to leave into; beside the machine, neither engine makes it.
        if (gap !== '' && kind !== 'snappy') expect(t.cc3d.terrain, `${kind} gap "${gap}"`).toHaveLength(TERRAIN_STATES_WITH_REVEAL);
        if (gap === '') expect(t.cc3d.terrain, `${kind} gap "${gap}"`).toHaveLength(1);
      }
    });
  }

  for (const kind of RANDOM_KINDS) {
    it(`${kind} agrees with the next floor cell, then differs: both reveal the wall, the random walk of the copy afterwards is not the CC3D one`, () => {
      for (const gap of ['', '.']) {
        const t = cloneInto(kind, gap);
        expect(t.sameSequence, `${kind} gap "${gap}"`).toBe(true);
        expect(t.epoxy.terrain, `${kind} gap "${gap}"`).toEqual(t.cc3d.terrain);
      }
      for (const gap of [RANDOM_DIVERGES_GAP, '...']) {
        const t = cloneInto(kind, gap);
        expect(t.cc3d.terrain, `${kind} gap "${gap}"`).toHaveLength(TERRAIN_STATES_WITH_REVEAL);
        expect(t.epoxy.terrain, `${kind} gap "${gap}"`).toEqual(t.cc3d.terrain);
        expect(t.sameSequence, `${kind} gap "${gap}"`).toBe(false);
        expect(t.sameFinal, `${kind} gap "${gap}"`).toBe(false);
      }
    });
  }
});

describe('the yellow golem at an appearing wall differs: a CC3D golem makes it a wall, an Epoxy one leaves it as it is', () => {
  const GLYPHS: Record<string, GlyphMeaning> = {
    '*': device('golem_control_yellow'),
    x: device('clone_switch'),
    Y: withMob(device('floor'), { kind: YELLOW_KIND, dir: 'E' }),
    [MONSTER]: withMob(device('clone_machine', { dir: 'E' }), { kind: YELLOW_KIND, dir: 'E' })
  };
  /** The first press of the player that makes the CC3D golem step into the wall: the second, once the golem is one cell from it. */
  const FIRST_DIFFERENT_STATE = 2;
  const PRESS_COUNT = 6;
  /** Where the wall stands in the corridor drawn for the east: the monster at the third control's end, the wall two cells on. */
  const MAP_EAST = ['@****Y.Q...', '###########'];

  /** The bodies of a state, without the terrain that follows them. */
  const bodiesOf = (state: string): string => state.split(' wall,')[0];

  function press(run: SettledRun): void {
    expect(run.same).toBe(false);
    expect(run.cc3d.findIndex((state, i) => state !== run.epoxy[i])).toBe(FIRST_DIFFERENT_STATE);
    // The golem walks the same path in both engines ...
    expect(run.epoxy.map(bodiesOf)).toEqual(run.cc3d.map(bodiesOf));
    // ... and the engines end on a wall and on the appearing wall.
    expect(run.cc3d.at(-1)).toContain(`${WALL},floor`);
    expect(run.cc3d.at(-1)).not.toContain(APPEARING);
    expect(run.epoxy.at(-1)).toContain(APPEARING);
  }

  it.each(SIDES)('walks into the wall from the %s: the CC3D one makes it a wall, the Epoxy one does not', (side) => {
    let rows: string[] = MAP_EAST;
    let presses = 'E'.repeat(PRESS_COUNT);
    for (let at: Side = 'E'; at !== side; at = QUARTER_TURN[at]) {
      rows = rotate(rows);
      presses = presses.replace(/./g, (letter) => QUARTER_TURN[letter as Side]);
    }
    press(playSettled({ rows: room(...rows), moves: '', glyphs: GLYPHS }, presses));
  });

  it('is cloned into the wall: the CC3D copy makes it a wall, the Epoxy copy does not', () => {
    press(playSettled({ rows: room('@x***m.Q.....'), moves: '', glyphs: GLYPHS }, 'E'.repeat(PRESS_COUNT)));
  });

  it('is not cloned when the wall stands beside the machine, in either engine', () => {
    const run = playSettled({ rows: room('@x***mQ.....'), moves: '', glyphs: GLYPHS }, 'E'.repeat(PRESS_COUNT));
    expect(run.same).toBe(true);
    expect(run.cc3d.at(-1)).toContain(APPEARING);
  });
});

describe('the coverage key that rests on this evidence', () => {
  const WALL_ROW = '@..Q..';
  const levelWith = (kind: Cc3dMobKind) => classifyLevel(cc3dModel(room(`${WALL_ROW}${MONSTER}.`), walking(kind, 'W')));

  it.each(WALKING_KINDS.filter((kind) => !RANDOM_KINDS.includes(kind) && !JUNCTION_DIFFERS_KINDS.includes(kind)))('does not raise it for a %s, which reveals the wall as CC3D does', (kind) => {
    // The monster kind may carry keys of its own; the one for the appearing wall is not among them.
    expect(levelWith(kind).approx).not.toContain('appearing_wall_with_monster');
    expect(levelWith(kind).lost).toEqual([]);
  });

  it.each([...RANDOM_KINDS, ...JUNCTION_DIFFERS_KINDS, YELLOW_KIND])('raises it for a %s on the map', (kind) => {
    expect(levelWith(kind).approx).toContain('appearing_wall_with_monster');
  });

  it('raises it for a yellow golem held by a clone machine', () => {
    const glyphs = { x: device('clone_switch'), [MONSTER]: withMob(device('clone_machine', { dir: 'E' }), { kind: YELLOW_KIND, dir: 'E' as const }) };
    expect(classifyLevel(cc3dModel(room(`@x${MONSTER}.Q..`), glyphs)).approx).toContain('appearing_wall_with_monster');
  });

  it('does not raise it for a yellow golem on a map without an appearing wall', () => {
    expect(classifyLevel(cc3dModel(room(`@...${MONSTER}.`), walking(YELLOW_KIND, 'W'))).approx).not.toContain('appearing_wall_with_monster');
  });

  it('keeps the entry approximate, its reason citing this file', () => {
    expect(EPOXY_COVERAGE.appearing_wall_with_monster.level).toBe('approx');
    expect(EPOXY_COVERAGE.appearing_wall_with_monster.reason).toContain('cc3dEvidenceAppearingWall.test.ts');
  });
});

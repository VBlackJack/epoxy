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

import type { Direction } from '../types';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { device, playShots, room, stack, withMob } from './cc3dEvidenceRig';
import type { BotCompare, ShotFrame, ShotRun, ShotTiming } from './cc3dEvidenceRig';
import type { GlyphMeaning } from './cc3dTestMaps';
import type { Cc3dColor, Cc3dMobKind, Cc3dTerrain } from './model';

/**
 * Coverage evidence for the CC3D lasers (laser_shooter, laser_controller, reflector): the CC3D engine and the converted
 * level (the shooter played as a shot launcher, the controller as a shot trigger, the reflector as a one-sided mirror)
 * are played tick by tick and compared on the shots in flight, the blocks, monsters and bots, the terrain, the items and
 * the player. An agreement is asserted as such; a difference that is known is pinned to the first tick at which the two
 * engines show different frames and to the fields that differ, so a change on either side turns the case red.
 */

beforeEach(() => {
  loadTestConfigs();
});

/** Ticks a scenario runs for: a shot crosses the room several times. */
const RUN_TICKS = 90;
/** Ticks between two presses when the timing of a press does not matter. */
const SPACING = 16;
/** The player pushes a block: while his press is pending the block is apart as well as he. */
const PUSH_TIMING: ShotTiming = { skipPending: ['player', 'bodies'] };
/**
 * The player's step opens a door or takes an item: the player and the terrain are not compared for the one tick CC3D takes the press
 * later (it opens a door at the start of the step, openOnEntry in tryStep, not at its end), and the items are not compared for the
 * whole step, because Epoxy takes a key at another point of the step than CC3D (a known Epoxy gap, epoxyPlayer.ts, the pickup of an
 * item on arrival). The shots, which are what the case is about, are compared at every tick.
 */
const STEP_ONLY_SHOTS: ShotTiming = { skipPending: ['player', 'terrain'], skipStep: ['items'] };
/** A bot turns at the player's first step in CC3D (play begins with his press, as playBots does it), and its turn is measured in cc3dEvidenceBots.test.ts: only the shot is read here. */
const BOT_TIMING: ShotTiming = { started: false, botFacing: false };
/** Ticks a monster target is followed for: the shot reaches distance 3 after about nine. */
const MONSTER_TICKS = 16;
/** Ticks a monster that walks onto a controller is followed for: it arrives after about nine and the shot crosses the room by twenty. */
const WORKER_MONSTER_TICKS = 20;
/** A monster moves on its own, and the ones that chase meet the player: only the shots are compared. */
const MONSTER_TIMING: ShotTiming = { fields: ['shots'] };
/** Ticks a block that slides on ice is followed for: it crosses several cells of ice, one every few ticks. */
const ICE_SLIDE_TICKS = 120;
/** Ticks between two presses, and ticks a run lasts, in the obstacle cases: a press moves a cell and the player or block stops against the shooter. */
const OBSTACLE_SPACING_TICKS = 8;
const OBSTACLE_TICKS = 60;
/** Ticks the yellow golem cases run for: the golem moves when the player's step ends, after about four ticks, and again after the second step. */
const YELLOW_TICKS = 40;
const OFFSETS = [1, 2, 3, 4, 5, 6, 7, 8];
const DIRECTIONS: readonly Direction[] = ['N', 'E', 'S', 'W'];
const COLORS: readonly Cc3dColor[] = ['red', 'blue', 'yellow', 'green'];

const shooter = (dir: Direction = 'E'): GlyphMeaning => withMob({}, { kind: 'laser_shooter', dir });
const controller = (): GlyphMeaning => device('laser_controller');
const mob = (kind: Cc3dMobKind, dir: Direction = 'E', extra: { color?: Cc3dColor; mirror?: string } = {}): GlyphMeaning => withMob({}, { kind, dir, ...extra });
const layers = (...list: Cc3dTerrain[]): GlyphMeaning => stack({ kind: 'floor' }, ...list);

/** What a run showed: the agreement, or the first tick that differs and the fields that do. */
function outcomeOf(run: ShotRun): string {
  return run.mismatch ? `tick ${run.mismatch.tick}: ${run.mismatch.fields.join(',')}` : 'agree';
}

/** How many bodies a frame lists. */
const bodyCount = (bodies: string): number => (bodies === '' ? 0 : bodies.split(' ').length);

/**
 * True when the case did something that its compared fields can see. A scenario in which nothing happens proves nothing.
 * When the fields leave the bodies out (a monster that walks on its own is compared on the shots alone) a changed body is
 * no evidence, so the CC3D engine must show a shot in flight at some tick. A shot that dies in the first cell it enters
 * is never seen in flight: for a target at distance 1 (`victimGone`) the victim must be gone in both engines instead.
 * Otherwise a shot in flight, or something other than the player that changed, counts.
 */
function fired(run: ShotRun, fields: ReadonlyArray<keyof ShotFrame> | undefined, victimGone: boolean): boolean {
  const first = run.frames[0];
  if (victimGone) {
    const lost = (engine: 'cc3d' | 'epoxy'): boolean => run.frames.some((frame) => bodyCount(frame[engine].bodies) < bodyCount(first[engine].bodies));
    return lost('cc3d') && lost('epoxy');
  }
  if (fields !== undefined && !fields.includes('bodies')) return run.frames.some((frame) => frame.cc3d.shots !== '');
  return run.frames.some((frame) => frame.cc3d.shots !== '' || frame.cc3d.bodies !== first.cc3d.bodies || frame.cc3d.terrain !== first.cc3d.terrain || frame.cc3d.items !== first.cc3d.items);
}

interface Scenario {
  rows: string[];
  glyphs: Record<string, GlyphMeaning>;
}

/** Plays a case; the outcome is asserted against what the evidence pinned (see EXPECTED), and so is the firing. */
function check(name: string, scenario: Scenario, presses: string, options: { ticks?: number; mode?: BotCompare; spacing?: number; timing?: ShotTiming; victimGone?: boolean } = {}): ShotRun {
  const timing = options.timing ?? {};
  const run = playShots({ ...scenario, moves: '' }, presses, options.ticks ?? RUN_TICKS, options.mode ?? 'ticks', options.spacing ?? SPACING, timing);
  expect(outcomeOf(run), name).toBe(EXPECTED[name]?.[0]);
  expect(fired(run, timing.fields, options.victimGone ?? false), `${name} fires a shot`).toBe(EXPECTED[name]?.[1] ?? true);
  return run;
}

/**
 * The lane: the player starts at (1,1), a controller at (2,1), the shooter at (2,2) facing east, and the lane runs east
 * along row 2 from x = 3. The player steps east onto the controller at tick 0 and the shooter fires.
 */
function lane(cells: string, glyphs: Record<string, GlyphMeaning>, extraRows: string[] = ['........']): Scenario {
  return { rows: room('@c......', `.S${cells}`.padEnd(8, '.'), ...extraRows), glyphs: { S: shooter(), c: controller(), ...glyphs } };
}

/** The lane with one cell, at distance 2 from the shooter, holding the glyph; the cell at distance 1 stays floor so the shot shows first. */
const atTwo = (glyph: GlyphMeaning): Scenario => lane('.X', { X: glyph });

describe('the shooter, the controller and a shot across open floor', () => {
  it('is the same in both engines when the player works the controller', () => {
    const run = check('open lane', lane('', {}), 'E');
    expect(run.frames.some((frame) => frame.cc3d.shots.includes(',2:E'))).toBe(true);
  });

  it('is the same for every facing of the shooter', () => {
    for (const dir of DIRECTIONS) {
      const rows = room('.......', '.@c....', '...S...', '.......', '.......');
      check(`facing ${dir}`, { rows, glyphs: { S: shooter(dir), c: controller() } }, 'E');
    }
  });

  it('is the same when the player works the controller twice', () => {
    check('controller twice', lane('', {}), 'EWE');
  });
});

describe('what stops a shot (opacity), a shooter facing east with the cell two ahead under test', () => {
  const terrains: Array<[string, GlyphMeaning]> = [
    ['floor', {}],
    ['wall', layers({ kind: 'wall' })],
    ['water', { stack: [{ kind: 'water' }] }],
    ['fire', { stack: [{ kind: 'fire' }] }],
    ['ice', { stack: [{ kind: 'ice' }] }],
    ['ice corner (south and east closed)', { stack: [{ kind: 'ice_corner', corner: ['S', 'E'] }] }],
    ['ice corner (west and north closed)', { stack: [{ kind: 'ice_corner', corner: ['N', 'W'] }] }],
    ['force floor east', { stack: [{ kind: 'force', dir: 'E' }] }],
    ['random force floor', { stack: [{ kind: 'force_random' }] }],
    ['exit', { stack: [{ kind: 'exit' }] }],
    ['socket', layers({ kind: 'socket' })],
    ['red socket', layers({ kind: 'socket_red' })],
    ['slime', { stack: [{ kind: 'slime' }] }],
    ['turtle', { stack: [{ kind: 'turtle' }] }],
    ['dirt', { stack: [{ kind: 'dirt' }] }],
    ['gravel', { stack: [{ kind: 'gravel' }] }],
    ['sand', { stack: [{ kind: 'sand' }] }],
    ['blue teleport', { stack: [{ kind: 'teleport_blue' }] }],
    ['red teleport', { stack: [{ kind: 'teleport_red' }] }],
    ['push up wall', layers({ kind: 'push_up_wall' })],
    ['appearing wall', layers({ kind: 'appearing_wall' })],
    ['false wall', layers({ kind: 'false_wall' })],
    ['tools gate', layers({ kind: 'gate_tools' })],
    ['keys gate', layers({ kind: 'gate_keys' })],
    ['toggle door closed', layers({ kind: 'toggle_door', color: 'green', open: false })],
    ['toggle door open', layers({ kind: 'toggle_door', color: 'green', open: true })],
    ['hold door closed', layers({ kind: 'hold_door', color: 'green', open: false })],
    ['hold door open', layers({ kind: 'hold_door', color: 'green', open: true })],
    ['toggle control', layers({ kind: 'toggle_control', color: 'green' })],
    ['plate', layers({ kind: 'plate', color: 'green' })],
    ['trap', layers({ kind: 'trap' })],
    ['laser controller', layers({ kind: 'laser_controller' })],
    ['bomb', layers({ kind: 'bomb' })],
    ['red door', layers({ kind: 'door', color: 'red' })],
    ['blue door', layers({ kind: 'door', color: 'blue' })],
    ['yellow door', layers({ kind: 'door', color: 'yellow' })],
    ['green door', layers({ kind: 'door', color: 'green' })],
    ['fish', { item: { kind: 'fish' } }],
    ['extra fish', { item: { kind: 'fish_extra' } }],
    ['red key', { item: { kind: 'key', color: 'red' } }],
    ['ice orb', { item: { kind: 'orb_ice' } }],
    ['force orb', { item: { kind: 'orb_force' } }],
    ['fire orb', { item: { kind: 'orb_fire' } }],
    ['water orb', { item: { kind: 'orb_water' } }],
    ['speed orb', { item: { kind: 'orb_speed' } }]
  ];

  it.each(terrains)('%s', (name, glyph) => {
    check(`opacity ${name}`, atTwo(glyph), 'E');
  });

  it('a cell under a thin wall on the side the shot enters', () => {
    check('opacity panel west', atTwo({ panels: ['W'] }), 'E');
    check('opacity panel east', atTwo({ panels: ['E'] }), 'E');
    check('opacity panel north', atTwo({ panels: ['N'] }), 'E');
  });
});

describe('what a shot meets in a cell: the target, at distance 1 to 3', () => {
  const MONSTERS: readonly Cc3dMobKind[] = ['walker', 'legs_green', 'legs_red', 'blinky', 'baby_blinky', 'limpa', 'limpy', 'bouncer', 'omni', 'screamer', 'baby_screamer', 'snappy', 'nibble', 'golem_blue', 'golem_yellow'];
  const BOTS: readonly Cc3dMobKind[] = ['bot_static', 'bot_cw', 'bot_ccw', 'bot_multi'];
  const targets: Array<[string, GlyphMeaning]> = [
    ['ice block', mob('block_ice')],
    ['dirt block', mob('block_dirt')],
    ...COLORS.map((color): [string, GlyphMeaning] => [`${color} block`, mob('block_color', 'N', { color })]),
    ['shooter', shooter('N')],
    ['reflector LU (front)', mob('reflector', 'N', { mirror: 'LU' })],
    ['reflector DL (front)', mob('reflector', 'N', { mirror: 'DL' })],
    ['reflector UR (back)', mob('reflector', 'N', { mirror: 'UR' })],
    ['reflector RD (back)', mob('reflector', 'N', { mirror: 'RD' })],
    ...BOTS.map((kind): [string, GlyphMeaning] => [kind, mob(kind, 'N')]),
    ...MONSTERS.map((kind): [string, GlyphMeaning] => [kind, mob(kind, 'N')])
  ];

  describe.each([1, 2, 3])('at distance %i', (distance) => {
    it.each(targets)('%s', (name, glyph) => {
      const cells = `${'.'.repeat(distance - 1)}X`;
      const isMonster = MONSTERS.some((kind) => kind === name);
      // A monster walks away from where it stood: only the first ticks, up to the shot's arrival, are about the shot.
      check(`target ${name} d${distance}`, lane(cells, { X: glyph }), 'E', { timing: isMonster ? MONSTER_TIMING : name.startsWith('bot_') ? BOT_TIMING : undefined, ticks: isMonster ? MONSTER_TICKS : undefined, victimGone: isMonster && distance === 1 });
    });
  });

  it('a target standing on an item: the item or the occupant first', () => {
    const onItem: Array<[string, GlyphMeaning]> = [
      ['ice block on a fish', { ...mob('block_ice'), item: { kind: 'fish' } }],
      ['dirt block on a key', { ...mob('block_dirt'), item: { kind: 'key', color: 'red' } }],
      ['walker on a fish', { ...mob('walker', 'N'), item: { kind: 'fish' } }],
      ['reflector LU on an orb', { ...mob('reflector', 'N', { mirror: 'LU' }), item: { kind: 'orb_ice' } }],
      ['reflector UR on an orb', { ...mob('reflector', 'N', { mirror: 'UR' }), item: { kind: 'orb_ice' } }]
    ];
    for (const [name, glyph] of onItem) check(`item first ${name}`, atTwo(glyph), 'E', { ticks: MONSTER_TICKS, timing: name.startsWith('walker') ? MONSTER_TIMING : undefined });
  });
});

describe('who works a controller', () => {
  /** Row 1 holds the player, a block on the cell before the controller, and the controller; the shooter is under the block. */
  const pushed = (glyph: GlyphMeaning): Scenario => ({ rows: room('@Kc.....', '.S......', '........'), glyphs: { S: shooter(), c: controller(), K: glyph } });

  it('the player', () => {
    check('worker player', lane('', {}), 'E');
  });

  const BLOCK_WORKERS: Array<[string, GlyphMeaning]> = [
    ['dirt block', mob('block_dirt')],
    ['ice block', mob('block_ice')],
    ...COLORS.map((color): [string, GlyphMeaning] => [`${color} block`, mob('block_color', 'N', { color })]),
    ['reflector', mob('reflector', 'N', { mirror: 'LU' })],
    ['static bot', mob('bot_static', 'N')],
    ['clockwise bot', mob('bot_cw', 'N')],
    ['counter-clockwise bot', mob('bot_ccw', 'N')],
    ['multi bot', mob('bot_multi', 'N')]
  ];
  it.each(BLOCK_WORKERS)('a pushed %s', (name, glyph) => {
    check(`worker pushed ${name}`, pushed(glyph), 'E', { timing: name.includes('bot') ? { ...PUSH_TIMING, started: false, botFacing: false, fields: ['shots', 'bodies', 'terrain', 'items'] } : PUSH_TIMING });
  });

  const MONSTER_WORKERS: readonly Cc3dMobKind[] = ['walker', 'legs_green', 'legs_red', 'blinky', 'baby_blinky', 'limpa', 'limpy', 'bouncer', 'omni', 'screamer', 'baby_screamer', 'snappy', 'nibble', 'golem_blue', 'golem_yellow'];
  it.each(MONSTER_WORKERS)('a walking %s', (kind) => {
    const scenario: Scenario = { rows: room('.c..M...', '.S......', '@.......'), glyphs: { S: shooter(), c: controller(), M: mob(kind, 'W') } };
    // A yellow golem never walks on its own (only a yellow control moves it), so it never reaches the controller: an inert control, flagged false.
    check(kind === 'golem_yellow' ? 'inert worker monster golem_yellow' : `worker monster ${kind}`, scenario, 'S', { ticks: WORKER_MONSTER_TICKS, timing: { fields: ['shots'] } });
  });

  it('a block sliding across the controller on ice', () => {
    const scenario: Scenario = {
      rows: room('@KIICII.', '.S......', '........'),
      glyphs: { S: shooter(), C: stack({ kind: 'ice' }, { kind: 'laser_controller' }), K: mob('block_dirt'), I: { stack: [{ kind: 'ice' }] } }
    };
    check('worker sliding dirt block', scenario, 'E', { ticks: ICE_SLIDE_TICKS, timing: PUSH_TIMING });
    check('worker sliding ice block', { ...scenario, glyphs: { ...scenario.glyphs, K: mob('block_ice') } }, 'E', { ticks: ICE_SLIDE_TICKS, timing: PUSH_TIMING });
  });

  /**
   * The player pushes a row of two blocks: a row of two dirt blocks cannot be pushed in either engine, so the controllers are never worked and
   * those two cases are inert controls (flagged false); a row of two ice blocks does move and works both.
   *
   * The player pushes a row of two blocks: the first lands on a controller and the second, which stood on one, moves on to another. */
  const chain = (block: GlyphMeaning, glyphs: Record<string, GlyphMeaning>): Scenario => ({
    rows: room('@KMc....', '..ST....', '........', '........'),
    glyphs: { c: controller(), K: block, M: { ...block, stack: [{ kind: 'floor' }, { kind: 'laser_controller' }] }, ...glyphs }
  });

  it.each([
    ['dirt blocks', mob('block_dirt')],
    ['ice blocks', mob('block_ice')]
  ])('two controllers worked in the same tick by a row of %s: one shooter', (name, block) => {
    check(`${name === 'dirt blocks' ? 'inert ' : ''}two controllers one shooter ${name}`, chain(block, { S: shooter('S'), T: {} }), 'E', { timing: PUSH_TIMING });
  });

  it.each([
    ['dirt blocks', mob('block_dirt')],
    ['ice blocks', mob('block_ice')]
  ])('two controllers worked in the same tick by a row of %s: two shooters', (name, block) => {
    check(`${name === 'dirt blocks' ? 'inert ' : ''}two controllers two shooters ${name}`, chain(block, { S: shooter('S'), T: shooter('S') }), 'E', { timing: PUSH_TIMING });
  });
});

describe('the yellow golem control works when the step ends', () => {
  /** A yellow golem walks one cell east each time the player steps onto a yellow control: at the end of the step in CC3D. */
  const steered = (row: string): Scenario => ({ rows: room(row), glyphs: { '*': device('golem_control_yellow'), Y: mob('golem_yellow', 'E') } });

  it('one control', () => {
    check('yellow control one', steered('@*Y.....'), 'E', { ticks: YELLOW_TICKS, timing: { fields: ['bodies'] } });
  });

  it('two controls', () => {
    check('yellow control two', steered('@**Y....'), 'EE', { ticks: YELLOW_TICKS, timing: { fields: ['bodies'] } });
  });
});

describe('a controller under a door or a socket', () => {
  it('under a red door the player opens with a key', () => {
    const scenario: Scenario = {
      rows: room('@rD.....', '.S......', '........'),
      glyphs: { S: shooter(), D: layers({ kind: 'laser_controller' }, { kind: 'door', color: 'red' }) }
    };
    check('hidden controller under a door', scenario, 'EE', { timing: STEP_ONLY_SHOTS });
  });

  it('under a socket the player opens with a chip', () => {
    const scenario: Scenario = {
      rows: room('@iU.....', '.S......', '........'),
      glyphs: { S: shooter(), U: layers({ kind: 'laser_controller' }, { kind: 'socket' }) }
    };
    check('hidden controller under a socket', scenario, 'EE', { timing: STEP_ONLY_SHOTS });
  });
});

describe('a reflector turns a shot', () => {
  const REFLECTORS = ['LU', 'DL', 'UR', 'RD'];
  it.each(REFLECTORS)('one reflector %s two cells ahead', (mirror) => {
    const scenario = lane('.R', { R: mob('reflector', 'N', { mirror }) }, ['........', '........']);
    check(`reflector ${mirror} at 2`, scenario, 'E');
  });

  it('a reflector next to the shooter', () => {
    check('reflector LU adjacent', lane('R', { R: mob('reflector', 'N', { mirror: 'LU' }) }, ['........', '........']), 'E');
    check('reflector DL adjacent', lane('R', { R: mob('reflector', 'N', { mirror: 'DL' }) }, ['........', '........']), 'E');
  });

  it('a chain of two reflectors', () => {
    const rows = room('@c......', '.S.L....', '...R....', '........');
    check('reflector chain LU then RD', { rows, glyphs: { S: shooter(), c: controller(), L: mob('reflector', 'N', { mirror: 'LU' }), R: mob('reflector', 'N', { mirror: 'RD' }) } }, 'E');
    const rows2 = room('@c......', '.S.L....', '...R....', '........');
    check('reflector chain LU then DL', { rows: rows2, glyphs: { S: shooter(), c: controller(), L: mob('reflector', 'N', { mirror: 'LU' }), R: mob('reflector', 'N', { mirror: 'DL' }) } }, 'E');
  });
});

describe('the order of a shot and what crosses its path', () => {
  it.each(OFFSETS)('a walker crosses the lane while the controller is worked %i ticks after play starts', (offset) => {
    const scenario: Scenario = { rows: room('@c...M..', '.S......', '........'), glyphs: { S: shooter(), c: controller(), M: mob('walker', 'S') } };
    check(`order monster crossing +${offset}`, scenario, 'WE', { spacing: offset });
  });

  it.each(OFFSETS)('the player walks into the lane %i ticks after he works the controller', (offset) => {
    const scenario: Scenario = { rows: room('........', '.S....c@', '........'), glyphs: { S: shooter(), c: controller() } };
    // The first step works the controller (at its end in CC3D); the second works nothing, and is taken one tick after the press.
    check(`order player into lane +${offset}`, scenario, 'WW', { spacing: offset });
  });

  it.each(OFFSETS)('the player stands on a recessed wall in the lane %i ticks after he works the controller', (offset) => {
    // A recessed wall is walkable for the player and a shot passes it in both engines (CC3D_SHOT_PASSES_TILES): this is a case of the player
    // in the lane, not of the order of the hit and the terrain read (see the closed toggle door below).
    const scenario: Scenario = { rows: room('........', '.S...Pc@', '........'), glyphs: { S: shooter(), c: controller(), P: layers({ kind: 'push_up_wall' }) } };
    check(`order player on a recessed wall +${offset}`, scenario, 'WW', { spacing: offset });
  });

  it('the player stands on an open toggle door that a monster closes over him, then the shot comes', () => {
    // A shot meets the player before it reads the terrain in CC3D, so the closed door does not stop it (resolveShotStep): Epoxy has to do the same
    // (the player is struck before shotPassesTerrain on cc3dPace). A walker works the green toggle control in the row below at tick 8, and the
    // shot enters the door cell at tick 12.
    const scenario: Scenario = {
      rows: room('@cD....S', '.....T.M', '........'),
      glyphs: { c: controller(), D: device('toggle_door', { color: 'green', open: true }), T: device('toggle_control', { color: 'green' }), S: withMob({}, { kind: 'laser_shooter', dir: 'W' }), M: mob('walker', 'W') }
    };
    const run = check('order player on a closed toggle door', scenario, 'EE', { ticks: 40, spacing: 4 });
    expect(run.frames.at(-1)?.cc3d.player, 'the player dies in both engines').toContain('death_laser');
    expect(run.frames.at(-1)?.epoxy.player).toContain('death_laser');
  });

  it.each(OFFSETS)('a block is pushed into the lane %i ticks after the first one reaches the controller', (offset) => {
    const scenario: Scenario = { rows: room('@Kc.....', '.L......', 'S.......', '........'), glyphs: { S: shooter(), c: controller(), K: mob('block_dirt'), L: mob('block_dirt') } };
    // The first push lands the block on the controller (the same tick in both engines); the second moves a block that works nothing.
    check(`order block into lane +${offset}`, scenario, 'ES', { spacing: offset, timing: PUSH_TIMING });
  });
});

describe('a shooter that nothing works is an obstacle', () => {
  /** The shooter faces north and has no controller: it never fires, and stands in the third cell of row 2. */
  const MOVER_TICKS = 40;
  const MONSTER_KINDS: readonly Cc3dMobKind[] = ['walker', 'legs_green', 'legs_red', 'blinky', 'baby_blinky', 'limpa', 'limpy', 'bouncer', 'omni', 'screamer', 'baby_screamer', 'snappy', 'nibble', 'golem_blue', 'golem_yellow'];
  const obstacle = (row2: string, glyphs: Record<string, GlyphMeaning>): Scenario => ({ rows: room('........', row2, '........'), glyphs: { S: shooter('N'), ...glyphs } });

  it('the player walks into it', () => {
    check('obstacle player bump', obstacle('@...S...', {}), 'EEEEEE', { spacing: OBSTACLE_SPACING_TICKS, ticks: OBSTACLE_TICKS });
  });

  it('the player slides into it on ice', () => {
    // The pace of a slide is not the shooter's: the engines are compared at the end of each press window.
    check('obstacle ice slide', obstacle('@IIIS...', { I: { stack: [{ kind: 'ice' }] } }), 'E', { ticks: OBSTACLE_TICKS, mode: 'settled' });
  });

  it.each(MONSTER_KINDS)('a %s walks into it', (kind) => {
    // A corridor with the player behind the shooter: the monster can only walk into it and turn back.
    const scenario: Scenario = { rows: room('########', '...MS.@.', '########'), glyphs: { S: shooter('N'), M: mob(kind, 'E') } };
    // Only the bodies: nothing fires (no controller), the terrain and items cannot change, and the player stands behind the shooter, which the
    // monster cannot pass, so the monster's cell is the one thing the two engines can disagree on.
    check(`obstacle monster ${kind}`, scenario, 'N', { ticks: MOVER_TICKS, timing: { fields: ['bodies'] } });
  });

  it.each([
    ['dirt block', mob('block_dirt')],
    ['ice block', mob('block_ice')],
    ['blue block', mob('block_color', 'N', { color: 'blue' })],
    ['reflector', mob('reflector', 'N', { mirror: 'LU' })]
  ])('a %s is pushed into it', (name, block) => {
    check(`obstacle pushed ${name}`, obstacle('@KS.....', { K: block }), 'EE', { spacing: OBSTACLE_SPACING_TICKS, ticks: OBSTACLE_TICKS });
  });

  it.each([2, 3])('a chain of %i ice blocks is pushed into it', (count) => {
    const row = `@${'Z'.repeat(count)}S`;
    check(`obstacle ice chain ${count}`, obstacle(row, { Z: mob('block_ice') }), 'EE', { spacing: OBSTACLE_SPACING_TICKS, ticks: OBSTACLE_TICKS });
  });

  it('a block is pushed into it on ice', () => {
    check('obstacle ice slide of a block', obstacle('@KIIS...', { K: mob('block_dirt'), I: { stack: [{ kind: 'ice' }] } }), 'E', { ticks: OBSTACLE_TICKS, mode: 'settled' });
  });

  it('a force floor carries the player into it', () => {
    check('obstacle force floor player', obstacle('@>>>S...', { '>': { stack: [{ kind: 'force', dir: 'E' }] } }), 'E', { ticks: OBSTACLE_TICKS, mode: 'settled' });
  });

  it.each([
    ['dirt block', mob('block_dirt')],
    ['ice block', mob('block_ice')]
  ])('a force floor carries a %s into it', (name, block) => {
    const forced: GlyphMeaning = { ...block, stack: [{ kind: 'force', dir: 'E' }] };
    const scenario: Scenario = { rows: room('........', '.F>>S...', '@.......'), glyphs: { S: shooter('N'), F: forced, '>': { stack: [{ kind: 'force', dir: 'E' }] } } };
    check(`obstacle force floor ${name}`, scenario, 'W', { ticks: MOVER_TICKS, mode: 'settled', spacing: MOVER_TICKS / 2 });
  });
});

/**
 * What the evidence pinned, by case: the outcome (agree, or the first tick that differs and the fields that do) and false
 * for an inert case, one that proves nothing about the shot: no shot is seen in flight in the CC3D engine (the shot dies in
 * the first cell it enters, against a block that is unharmed; the controller is never worked, as when a row of two dirt blocks
 * cannot be pushed, or a monster does not walk onto it), or, for a monster target at distance 1, the monster steps out of the
 * lane before the shot arrives, so the victim is never hit. A line with a comment is a difference between the engines, with its cause.
 */
const EXPECTED: Record<string, [string, boolean?]> = {
  'open lane': ['agree'],
  'facing N': ['agree'],
  'facing E': ['agree'],
  'facing S': ['agree'],
  'facing W': ['agree'],
  'controller twice': ['agree'],
  'opacity floor': ['agree'],
  'opacity wall': ['agree'],
  'opacity water': ['agree'],
  'opacity fire': ['agree'],
  'opacity ice': ['agree'],
  'opacity ice corner (south and east closed)': ['agree'],
  'opacity ice corner (west and north closed)': ['agree'],
  'opacity force floor east': ['agree'],
  'opacity random force floor': ['agree'],
  'opacity exit': ['agree'],
  'opacity socket': ['agree'],
  'opacity red socket': ['agree'],
  'opacity slime': ['agree'],
  'opacity turtle': ['agree'],
  'opacity dirt': ['agree'],
  'opacity gravel': ['agree'],
  'opacity sand': ['agree'],
  'opacity blue teleport': ['agree'],
  'opacity red teleport': ['agree'],
  'opacity push up wall': ['agree'],
  'opacity appearing wall': ['agree'],
  'opacity false wall': ['agree'],
  'opacity tools gate': ['agree'],
  'opacity keys gate': ['agree'],
  'opacity toggle door closed': ['agree'],
  'opacity toggle door open': ['agree'],
  'opacity hold door closed': ['agree'],
  'opacity hold door open': ['agree'],
  'opacity toggle control': ['agree'],
  'opacity plate': ['agree'],
  'opacity trap': ['agree'],
  'opacity laser controller': ['agree'],
  'opacity bomb': ['agree'],
  'opacity red door': ['agree'],
  'opacity blue door': ['agree'],
  'opacity yellow door': ['agree'],
  'opacity green door': ['agree'],
  'opacity fish': ['agree'],
  'opacity extra fish': ['agree'],
  'opacity red key': ['agree'],
  'opacity ice orb': ['agree'],
  'opacity force orb': ['agree'],
  'opacity fire orb': ['agree'],
  'opacity water orb': ['agree'],
  'opacity speed orb': ['agree'],
  'opacity panel west': ['agree'],
  'opacity panel east': ['agree'],
  'opacity panel north': ['agree'],
  'target ice block d1': ['agree'],
  'target dirt block d1': ['agree', false],
  'target red block d1': ['agree', false],
  'target blue block d1': ['agree', false],
  'target yellow block d1': ['agree', false],
  'target green block d1': ['agree', false],
  'target shooter d1': ['agree', false],
  'target reflector LU (front) d1': ['agree'],
  'target reflector DL (front) d1': ['agree'],
  'target reflector UR (back) d1': ['agree'],
  'target reflector RD (back) d1': ['agree'],
  'target bot_static d1': ['agree'],
  'target bot_cw d1': ['agree'],
  'target bot_ccw d1': ['agree'],
  'target bot_multi d1': ['agree'],
  'target walker d1': ['tick 5: shots', false], // the monster re-enters the shot cell sooner in Epoxy and dies in it; CC3D crosses after the shot left
  'target legs_green d1': ['agree', false],
  'target legs_red d1': ['agree', false],
  'target blinky d1': ['agree', false],
  'target baby_blinky d1': ['agree', false],
  'target limpa d1': ['agree', false],
  'target limpy d1': ['agree', false],
  'target bouncer d1': ['tick 5: shots', false], // the monster re-enters the shot cell sooner in Epoxy and dies in it; CC3D crosses after the shot left
  'target omni d1': ['agree', false],
  'target screamer d1': ['agree', false],
  'target baby_screamer d1': ['agree', false],
  'target snappy d1': ['agree', false],
  'target nibble d1': ['agree'],
  'target golem_blue d1': ['agree', false],
  'target golem_yellow d1': ['agree'],
  'target ice block d2': ['agree'],
  'target dirt block d2': ['agree'],
  'target red block d2': ['agree'],
  'target blue block d2': ['agree'],
  'target yellow block d2': ['agree'],
  'target green block d2': ['agree'],
  'target shooter d2': ['agree'],
  'target reflector LU (front) d2': ['agree'],
  'target reflector DL (front) d2': ['agree'],
  'target reflector UR (back) d2': ['agree'],
  'target reflector RD (back) d2': ['agree'],
  'target bot_static d2': ['agree'],
  'target bot_cw d2': ['agree'],
  'target bot_ccw d2': ['agree'],
  'target bot_multi d2': ['agree'],
  'target walker d2': ['agree'],
  'target legs_green d2': ['agree'],
  'target legs_red d2': ['agree'],
  'target blinky d2': ['agree'],
  'target baby_blinky d2': ['agree'],
  'target limpa d2': ['agree', false],
  'target limpy d2': ['agree'],
  'target bouncer d2': ['agree'],
  'target omni d2': ['agree'],
  'target screamer d2': ['agree'],
  'target baby_screamer d2': ['agree'],
  'target snappy d2': ['agree', false],
  'target nibble d2': ['agree'],
  'target golem_blue d2': ['agree'],
  'target golem_yellow d2': ['agree'],
  'target ice block d3': ['agree'],
  'target dirt block d3': ['agree'],
  'target red block d3': ['agree'],
  'target blue block d3': ['agree'],
  'target yellow block d3': ['agree'],
  'target green block d3': ['agree'],
  'target shooter d3': ['agree'],
  'target reflector LU (front) d3': ['agree'],
  'target reflector DL (front) d3': ['agree'],
  'target reflector UR (back) d3': ['agree'],
  'target reflector RD (back) d3': ['agree'],
  'target bot_static d3': ['agree'],
  'target bot_cw d3': ['agree'],
  'target bot_ccw d3': ['agree'],
  'target bot_multi d3': ['agree'],
  'target walker d3': ['agree'],
  'target legs_green d3': ['agree'],
  'target legs_red d3': ['agree'],
  'target blinky d3': ['agree'],
  'target baby_blinky d3': ['agree'],
  'target limpa d3': ['agree'],
  'target limpy d3': ['agree'],
  'target bouncer d3': ['agree'],
  'target omni d3': ['tick 9: shots'], // the monster re-enters the shot cell sooner in Epoxy and dies in it; CC3D crosses after the shot left
  'target screamer d3': ['agree'],
  'target baby_screamer d3': ['agree'],
  'target snappy d3': ['agree'],
  'target nibble d3': ['agree'],
  'target golem_blue d3': ['agree'],
  'target golem_yellow d3': ['agree'],
  'item first ice block on a fish': ['agree'],
  'item first dirt block on a key': ['agree'],
  'item first walker on a fish': ['agree'],
  'item first reflector LU on an orb': ['agree'],
  'item first reflector UR on an orb': ['agree'],
  'worker player': ['agree'],
  'worker pushed dirt block': ['agree'],
  'worker pushed ice block': ['agree'],
  'worker pushed red block': ['agree'],
  'worker pushed blue block': ['agree'],
  'worker pushed yellow block': ['agree'],
  'worker pushed green block': ['agree'],
  'worker pushed reflector': ['tick 0: shots'], // a pushed mirror works the trigger at the start of the push in Epoxy (the mirror push path), at its end in CC3D
  'worker pushed static bot': ['agree'],
  'worker pushed clockwise bot': ['agree'],
  'worker pushed counter-clockwise bot': ['agree'],
  'worker pushed multi bot': ['agree'],
  'worker monster walker': ['agree'],
  'worker monster legs_green': ['agree'],
  'worker monster legs_red': ['agree'],
  'worker monster blinky': ['agree', false],
  'worker monster baby_blinky': ['agree'],
  'worker monster limpa': ['agree', false],
  'worker monster limpy': ['agree'],
  'worker monster bouncer': ['agree'],
  'worker monster omni': ['agree', false],
  'worker monster screamer': ['agree', false],
  'worker monster baby_screamer': ['agree'],
  'worker monster snappy': ['agree'],
  'worker monster nibble': ['agree', false],
  'worker monster golem_blue': ['agree'],
  'inert worker monster golem_yellow': ['agree', false],
  'worker sliding dirt block': ['tick 5: shots'], // a block sliding on ice works the controller one tick sooner in Epoxy
  'worker sliding ice block': ['tick 5: shots'], // a block sliding on ice works the controller one tick sooner in Epoxy
  'inert two controllers one shooter dirt blocks': ['agree', false],
  'two controllers one shooter ice blocks': ['agree'],
  'inert two controllers two shooters dirt blocks': ['agree', false],
  'two controllers two shooters ice blocks': ['agree'],
  'yellow control one': ['tick 0: bodies'], // the yellow control (steer_monsters) works at the start of the step in Epoxy, at its end in CC3D (triggerEntryDevice); it is not deferred in defersButton because the yellow golem tests (cc3dEvidenceYellowGolem.test.ts) pin the start timing
  'yellow control two': ['tick 0: bodies'], // the yellow control (steer_monsters) works at the start of the step in Epoxy, at its end in CC3D (triggerEntryDevice); it is not deferred in defersButton because the yellow golem tests (cc3dEvidenceYellowGolem.test.ts) pin the start timing
  'hidden controller under a door': ['agree'],
  'hidden controller under a socket': ['agree'],
  'reflector LU at 2': ['agree'],
  'reflector DL at 2': ['agree'],
  'reflector UR at 2': ['agree'],
  'reflector RD at 2': ['agree'],
  'reflector LU adjacent': ['agree'],
  'reflector DL adjacent': ['agree'],
  'reflector chain LU then RD': ['agree'],
  'reflector chain LU then DL': ['agree'],
  'order monster crossing +1': ['agree'],
  'order monster crossing +2': ['agree'],
  'order monster crossing +3': ['agree'],
  'order monster crossing +4': ['agree'],
  'order monster crossing +5': ['agree'],
  'order monster crossing +6': ['tick 18: shots,bodies'], // CC3D acts shot and monster in mob-list order, Epoxy moves every shot after the entities
  'order monster crossing +7': ['tick 18: shots,bodies'], // CC3D acts shot and monster in mob-list order, Epoxy moves every shot after the entities
  'order monster crossing +8': ['agree'],
  'order player into lane +1': ['tick 5: player'], // CC3D keeps a press made while a step is under way, Epoxy drops it (GameEngine attemptPlayerMoveBody: moveCooldown > 0)
  'order player into lane +2': ['tick 5: player'], // CC3D keeps a press made while a step is under way, Epoxy drops it (GameEngine attemptPlayerMoveBody: moveCooldown > 0)
  'order player into lane +3': ['tick 5: player'], // CC3D keeps a press made while a step is under way, Epoxy drops it (GameEngine attemptPlayerMoveBody: moveCooldown > 0)
  'order player into lane +4': ['agree'],
  'order player into lane +5': ['agree'],
  'order player into lane +6': ['agree'],
  'order player into lane +7': ['agree'],
  'order player into lane +8': ['agree'],
  'order block into lane +1': ['agree'],
  'order block into lane +2': ['agree'],
  'order block into lane +3': ['agree'],
  'order block into lane +4': ['agree'],
  'order block into lane +5': ['agree'],
  'order block into lane +6': ['agree'],
  'order block into lane +7': ['agree'],
  'order block into lane +8': ['agree'],
  'obstacle player bump': ['agree', false],
  'obstacle ice slide': ['agree', false],
  'obstacle monster walker': ['agree'],
  'obstacle monster legs_green': ['agree'],
  'obstacle monster legs_red': ['agree'],
  'obstacle monster blinky': ['agree'],
  'obstacle monster baby_blinky': ['agree'],
  'obstacle monster limpa': ['agree'],
  'obstacle monster limpy': ['agree'],
  'obstacle monster bouncer': ['agree'],
  'obstacle monster omni': ['agree'],
  'obstacle monster screamer': ['agree'],
  'obstacle monster baby_screamer': ['agree'],
  'obstacle monster snappy': ['agree', false],
  'obstacle monster nibble': ['agree'],
  'obstacle monster golem_blue': ['agree', false],
  'obstacle monster golem_yellow': ['agree', false],
  'obstacle pushed dirt block': ['agree', false],
  'obstacle pushed ice block': ['agree', false],
  'obstacle pushed blue block': ['agree', false],
  'obstacle pushed reflector': ['agree', false],
  'obstacle ice chain 2': ['agree', false],
  'obstacle ice chain 3': ['agree', false],
  'obstacle ice slide of a block': ['agree'],
  'obstacle force floor player': ['agree', false],
  'obstacle force floor dirt block': ['agree'],
  'obstacle force floor ice block': ['agree'],
  'order player on a closed toggle door': ['agree'],
  'order player on a recessed wall +1': ['tick 5: player'], // CC3D keeps a press made while a step is under way, Epoxy drops it (GameEngine attemptPlayerMoveBody: moveCooldown > 0)
  'order player on a recessed wall +2': ['tick 5: player'], // CC3D keeps a press made while a step is under way, Epoxy drops it (GameEngine attemptPlayerMoveBody: moveCooldown > 0)
  'order player on a recessed wall +3': ['tick 5: player'], // CC3D keeps a press made while a step is under way, Epoxy drops it (GameEngine attemptPlayerMoveBody: moveCooldown > 0)
  'order player on a recessed wall +4': ['agree'],
  'order player on a recessed wall +5': ['agree'],
  'order player on a recessed wall +6': ['agree'],
  'order player on a recessed wall +7': ['agree'],
  'order player on a recessed wall +8': ['agree']
};

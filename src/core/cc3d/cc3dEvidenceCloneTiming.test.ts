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
import type { Direction } from '../types';
import { GameEngine } from '../GameEngine';
import { buildTestLevel } from '../../test/buildTestLevel';
import { device, playBots, room, withMob } from './cc3dEvidenceRig';
import type { BotRun } from './cc3dEvidenceRig';
import { cc3dLevel } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';
import { convertCc3dLevel } from './cc3dToEpoxy';
import { DifferentialPair, epoxyEngineIdOf, epoxyIdOf } from './cc3dToEpoxyDifferential';

/**
 * Clone machines and the cells their copies land on, compared tick by tick in ABSOLUTE ticks: frame k of the CC3D engine against
 * frame k of the converted level. The settle-based evidence (cc3dEvidenceDevices) cannot see timing, and the lag-aligned bot rig
 * (cc3dEvidenceRig playBots, BOT_FRAME_LAG) shows every step-end event one tick apart because Epoxy moves the player's logical cell
 * at the press and CC3D at the next tick. Here the player, and the block he pushes, are left out for the tick of each press (and the
 * next one); every other body and the terrain are compared on each tick.
 */

beforeEach(() => {
  loadTestConfigs();
});

const SEED = 1;
/** Ticks a timeline runs for. */
const SHORT_RUN_TICKS = 24;
/** Ticks the frames after a press leave the player and what he pushes out: the press tick and the next one. */
const PRESS_WINDOW_TICKS = 1;
/** How many cells ahead of the player a push can move something. */
const PUSH_REACH_CELLS = 2;
const MACHINE_DIR: Direction = 'E';
const DIRECTION_STEP: Record<Direction, { dx: number; dy: number }> = { N: { dx: 0, dy: -1 }, E: { dx: 1, dy: 0 }, S: { dx: 0, dy: 1 }, W: { dx: -1, dy: 0 } };
const BOT_PREFIX = 'turret_';
const SHOOTER_DISPLAY_ID = 'cc3d_laser_shooter';
const BOMB_ID = 'bomb';
const FLOATING_PREFIX = 'floating_block_';
const BLOCK_LIKE = /block|mirror|^turret_/;

type Mob = NonNullable<GlyphMeaning['mob']>;
type Press = readonly [tick: number, dir: Direction];

/** What a scenario is: a map, the presses of the player (tick, direction) and how long it runs. */
interface Setup {
  rows: string[];
  glyphs: Record<string, GlyphMeaning>;
  presses: readonly Press[];
  ticks: number;
  /** False: play has not begun (the first press begins it). */
  started?: boolean;
}

interface Body {
  type: string;
  x: number;
  y: number;
}

/** What one engine shows at one tick. */
interface Frame {
  bodies: Body[];
  /** Every cell as its Epoxy tile id, flattened. */
  terrain: string[];
  /** The cells that hold a bomb. */
  bombs: string[];
  alive: boolean;
  /** Each bot as `type@x,y:facing`, sorted. */
  facings: string[];
}

interface FramePair {
  cc3d: Frame;
  epoxy: Frame;
  /** Cells left out of the bodies on this tick: the ones the player has just pushed into. */
  skip: ReadonlySet<string>;
}

interface TickRun {
  pair: DifferentialPair;
  frames: FramePair[];
}

interface Divergence {
  tick: number;
  field: 'bodies' | 'terrain' | 'bombs' | 'alive' | 'facings';
  cc3d: string;
  epoxy: string;
}

interface SimProbe {
  world: { mobs: Array<{ kind: string; x: number; y: number; dir: Direction; floating?: boolean; color?: string }> };
}

const simOf = (pair: DifferentialPair): SimProbe | null => (pair.rig.engine as unknown as { sim: SimProbe | null }).sim;
const cellKey = (x: number, y: number): string => `${x},${y}`;
const bodyText = (b: Body): string => `${b.type}@${b.x},${b.y}`;

function frameOf(pair: DifferentialPair): { cc3d: Frame; epoxy: Frame } {
  const sim = simOf(pair);
  const floating = new Map<string, string>();
  for (const mob of sim?.world.mobs ?? []) if (mob.floating === true && mob.color !== undefined) floating.set(cellKey(mob.x, mob.y), mob.color);
  const grid = pair.rig.engine.getTerrain();
  const terrainA: string[] = [];
  const bombsA: string[] = [];
  grid.forEach((row, y) =>
    row.forEach((id, x) => {
      const color = floating.get(cellKey(x, y));
      terrainA.push(color === undefined ? epoxyIdOf(id) : `${FLOATING_PREFIX}${color}`);
      if (id === BOMB_ID) bombsA.push(cellKey(x, y));
    })
  );
  const mobAt = new Map((sim?.world.mobs ?? []).map((m) => [cellKey(m.x, m.y), m] as const));
  const bodiesA: Body[] = pair.rig.entities
    .filter((e) => e.type !== SHOOTER_DISPLAY_ID && !floating.has(cellKey(e.x, e.y)))
    .map((e) => ({ type: pair.epoxyTypeOf(e), x: e.x, y: e.y }));
  const facingsA = bodiesA
    .filter((b) => b.type.startsWith(BOT_PREFIX))
    .map((b) => `${bodyText(b)}:${mobAt.get(cellKey(b.x, b.y))?.dir ?? '?'}`)
    .sort();
  const itemsB = pair.epoxy.getItems();
  const terrainB: string[] = [];
  const bombsB: string[] = [];
  pair.epoxy.getTerrain().forEach((row, y) =>
    row.forEach((id, x) => {
      terrainB.push(epoxyEngineIdOf(id));
      if (itemsB[y][x] === BOMB_ID) bombsB.push(cellKey(x, y));
    })
  );
  const entitiesB = pair.epoxy.getEntities();
  const bodiesB: Body[] = entitiesB.map((e) => ({ type: e.type, x: e.x, y: e.y }));
  const facingsB = entitiesB
    .filter((e) => e.type.startsWith(BOT_PREFIX))
    .map((e) => `${e.type}@${e.x},${e.y}:${e.facing ?? e.dir}`)
    .sort();
  return {
    cc3d: { bodies: bodiesA, terrain: terrainA, bombs: bombsA, alive: pair.rig.player.alive, facings: facingsA },
    epoxy: { bodies: bodiesB, terrain: terrainB, bombs: bombsB, alive: pair.epoxy.getPlayer().alive, facings: facingsB }
  };
}

/** Plays both engines together: the ticks, one frame per tick (frame 0 is the level as loaded, with the presses of tick 0 made). */
function playTicks(setup: Setup): TickRun {
  const source = cc3dLevel(setup.rows, { glyphs: setup.glyphs });
  const pair = new DifferentialPair(source, convertCc3dLevel(source).level, SEED, setup.started !== false);
  const frames: FramePair[] = [];
  const windows = new Map<number, Set<string>>();
  for (let tick = 0; tick <= setup.ticks; tick++) {
    if (tick > 0) {
      pair.rig.tick(1);
      pair.epoxy.tick();
    }
    for (const [at, dir] of setup.presses) {
      if (at !== tick) continue;
      const from = pair.rig.player;
      const step = DIRECTION_STEP[dir];
      for (let reach = 1; reach <= PUSH_REACH_CELLS; reach++) {
        for (let w = 0; w <= PRESS_WINDOW_TICKS; w++) {
          const set = windows.get(tick + w) ?? new Set<string>();
          set.add(cellKey(from.x + step.dx * reach, from.y + step.dy * reach));
          windows.set(tick + w, set);
        }
      }
      pair.rig.press(dir);
      pair.epoxy.attemptPlayerMove(dir);
    }
    frames.push({ ...frameOf(pair), skip: new Set<string>() });
  }
  return { pair, frames: frames.map((f, tick) => ({ ...f, skip: windows.get(tick) ?? f.skip })) };
}

/** The first tick, and the field, at which the two frames differ; the player is left out and so is what he pushed on that tick. */
function firstDivergence(run: TickRun, options: { facings?: boolean } = {}): Divergence | null {
  for (let tick = 0; tick < run.frames.length; tick++) {
    const { cc3d, epoxy, skip } = run.frames[tick];
    const keep = (b: Body): boolean => !(BLOCK_LIKE.test(b.type) && skip.has(cellKey(b.x, b.y)));
    const a = cc3d.bodies.filter(keep).map(bodyText).sort().join(' ');
    const b = epoxy.bodies.filter(keep).map(bodyText).sort().join(' ');
    if (a !== b) return { tick, field: 'bodies', cc3d: a, epoxy: b };
    if (cc3d.terrain.join(',') !== epoxy.terrain.join(',')) {
      const index = cc3d.terrain.findIndex((id, i) => id !== epoxy.terrain[i]);
      const width = run.pair.epoxy.getTerrain()[0].length;
      const at = `${index % width},${Math.floor(index / width)}`;
      return { tick, field: 'terrain', cc3d: `${at} ${cc3d.terrain[index]}`, epoxy: `${at} ${epoxy.terrain[index]}` };
    }
    if (cc3d.bombs.join(' ') !== epoxy.bombs.join(' ')) return { tick, field: 'bombs', cc3d: cc3d.bombs.join(' '), epoxy: epoxy.bombs.join(' ') };
    if (cc3d.alive !== epoxy.alive && skip.size === 0) return { tick, field: 'alive', cc3d: String(cc3d.alive), epoxy: String(epoxy.alive) };
    if (options.facings === true && cc3d.facings.join(' ') !== epoxy.facings.join(' ')) {
      return { tick, field: 'facings', cc3d: cc3d.facings.join(' '), epoxy: epoxy.facings.join(' ') };
    }
  }
  return null;
}

const describeDivergence = (d: Divergence | null): string => (d === null ? 'no divergence' : `tick ${d.tick} ${d.field}: cc3d [${d.cc3d}] epoxy [${d.epoxy}]`);

// ------------------------------------------------------------------ maps

const machine = (mob: Mob, dir: Direction = MACHINE_DIR): GlyphMeaning => withMob(device('clone_machine', { dir }), mob);

/**
 * The template kinds a clone machine can hold that are measured here tick by tick, but the two that draw random numbers (walker,
 * omni) and the rotating bots (bot_cw, bot_ccw). A rotating bot turns on a clock of its own, so a copy of it, and a block let out
 * of the machine beside it, are not compared tick by tick; the sweeps of its turn against the copy are in the section on the rotating
 * bot template below, and cc3dEvidenceBotClone.test.ts pins what a machine without a direction does to it.
 */
const TEMPLATES: ReadonlyArray<readonly [string, Mob]> = [
  ['block_dirt', { kind: 'block_dirt' }],
  ['block_ice', { kind: 'block_ice' }],
  ['block_color', { kind: 'block_color', color: 'blue' }],
  ['blinky', { kind: 'blinky', dir: 'N' }],
  ['baby_blinky', { kind: 'baby_blinky', dir: 'N' }],
  ['limpa', { kind: 'limpa', dir: 'N' }],
  ['limpy', { kind: 'limpy', dir: 'N' }],
  ['bouncer', { kind: 'bouncer', dir: 'N' }],
  ['golem_blue', { kind: 'golem_blue', dir: 'N' }],
  ['screamer', { kind: 'screamer', dir: 'N' }],
  ['baby_screamer', { kind: 'baby_screamer', dir: 'N' }],
  ['snappy', { kind: 'snappy', dir: 'N' }],
  ['nibble', { kind: 'nibble', dir: 'N' }],
  ['legs_green', { kind: 'legs_green', dir: 'N' }],
  ['legs_red', { kind: 'legs_red', dir: 'N' }],
  ['bot_static', { kind: 'bot_static', dir: 'N' }],
  ['bot_multi', { kind: 'bot_multi', dir: 'N' }],
  ['golem_yellow', { kind: 'golem_yellow', dir: 'N' }],
  ['reflector', { kind: 'reflector', dir: 'N', mirror: 'LU' }]
];

const ROOM_ROWS = room('@x#######', '###......', '###M.....', '###......');
const roomGlyphs = (mob: Mob): Record<string, GlyphMeaning> => ({ x: device('clone_switch'), M: machine(mob) });
const PRESS_E: readonly Press[] = [[0, 'E']];


// ---------------------------------------------------------------- helpers

const PLATE_GREEN = device('plate', { color: 'green' });
const HOLD_DOOR_GREEN = device('hold_door', { color: 'green', open: false });
const TOGGLE_DOOR_GREEN = device('toggle_door', { color: 'green', open: false });
const TOGGLE_CONTROL_GREEN = device('toggle_control', { color: 'green' });
const ICE_BLOCK: Mob = { kind: 'block_ice' };
const DIRT_BLOCK: Mob = { kind: 'block_dirt' };

const BLOCK_TEMPLATES = TEMPLATES.slice(0, 3);
/** Templates compared with facings onto ice and a force floor (the reflector has its own cases below, without facings). */
const SLIDE_EXIT_TEMPLATES = TEMPLATES.filter(([name]) => name !== 'reflector');

/** Ticks at which a copy appears: the press takes four ticks, whether play had begun or not. */
const COPY_TICK = 4;
const NOT_STARTED_PRESS_TICK = 16;
const LONG_RUN_TICKS = 40;

/** The first tick whose frame holds more bodies than the first one: the copy, as that engine shows it. */
function copyTick(run: TickRun, side: 'cc3d' | 'epoxy'): number {
  const initial = run.frames[0][side].bodies.length;
  return run.frames.findIndex((f) => f[side].bodies.length > initial);
}

const terrainOf = (run: TickRun, tick: number, side: 'cc3d' | 'epoxy'): string => run.frames[tick][side].terrain.join(',');
const lastTick = (run: TickRun): number => run.frames.length - 1;

/** Something a scenario showed in CC3D: a cell of the map or a bomb changed, or a body was added. */
function changedSomething(run: TickRun): boolean {
  const first = run.frames[0].cc3d;
  const last = run.frames[lastTick(run)].cc3d;
  return first.terrain.join(',') !== last.terrain.join(',') || first.bombs.join(' ') !== last.bombs.join(' ');
}

/** Asserts that both engines show the same thing on every tick, and returns the run for further checks. */
function expectSameEveryTick(setup: Setup, label: string, options: { facings?: boolean } = {}): TickRun {
  const run = playTicks(setup);
  expect(describeDivergence(firstDivergence(run, options)), label).toBe('no divergence');
  return run;
}

/** Asserts a known difference: the first tick and the field of the divergence. The two engines are not compared again after it. */
function expectPinned(setup: Setup, tick: number, field: Divergence['field'], label: string): TickRun {
  const run = playTicks(setup);
  const found = firstDivergence(run);
  expect(found, `${label}: the engines no longer differ here`).not.toBeNull();
  expect({ tick: found?.tick, field: found?.field }, `${label}: ${describeDivergence(found)}`).toEqual({ tick, field });
  return run;
}

/** The settled state (bodies, terrain, bombs) of the last frame is the same in both engines. */
function expectSettledEqual(run: TickRun, label: string): void {
  const { cc3d, epoxy } = run.frames[lastTick(run)];
  expect(epoxy.bodies.map(bodyText).sort(), label).toEqual(cc3d.bodies.map(bodyText).sort());
  expect(epoxy.terrain.join(','), label).toBe(cc3d.terrain.join(','));
  expect(epoxy.bombs, label).toEqual(cc3d.bombs);
}

// ------------------------------------------------- 1. copy timing (guard)

describe('the copy leaves the machine at the same absolute tick in both engines', () => {
  describe.each(TEMPLATES)('%s', (name, mob) => {
    const glyphs = roomGlyphs(mob);

    it('on a press that begins play, the copy appears at tick 4 and every body agrees on every tick', () => {
      const run = expectSameEveryTick({ rows: ROOM_ROWS, glyphs, presses: PRESS_E, ticks: SHORT_RUN_TICKS }, name, { facings: true });
      expect(copyTick(run, 'cc3d')).toBe(COPY_TICK);
      expect(copyTick(run, 'epoxy')).toBe(COPY_TICK);
    });

    it('with play not started until tick 16, the copy appears four ticks after the press', () => {
      const run = expectSameEveryTick({ rows: ROOM_ROWS, glyphs, presses: [[NOT_STARTED_PRESS_TICK, 'E']], ticks: LONG_RUN_TICKS, started: false }, name, { facings: true });
      expect(copyTick(run, 'cc3d')).toBe(NOT_STARTED_PRESS_TICK + COPY_TICK);
      expect(copyTick(run, 'epoxy')).toBe(NOT_STARTED_PRESS_TICK + COPY_TICK);
    });

    it('a pushed block on the switch releases the copy at the same tick', () => {
      const run = expectSameEveryTick({ rows: room('@Kx#####', '####M....', '####.....'), glyphs, presses: PRESS_E, ticks: LONG_RUN_TICKS }, name, { facings: true });
      expect(copyTick(run, 'cc3d')).toBeGreaterThan(0);
      expect(copyTick(run, 'epoxy')).toBe(copyTick(run, 'cc3d'));
    });

    it('two presses (on, off, on again) release the second copy at the same tick', () => {
      const run = expectSameEveryTick({ rows: ROOM_ROWS, glyphs, presses: [[0, 'E'], [16, 'W'], [32, 'E']], ticks: 56 }, name, { facings: true });
      expect(copyTick(run, 'cc3d')).toBe(COPY_TICK);
    });
  });

  it.each(SLIDE_EXIT_TEMPLATES)('%s: a copy that leaves onto ice, and onto a force floor, agrees on every tick', (name, mob) => {
    for (const floor of ['I', '>']) {
      const run = expectSameEveryTick({ rows: room('@x#######', '###......', `###M${floor}....`, '###......'), glyphs: roomGlyphs(mob), presses: PRESS_E, ticks: LONG_RUN_TICKS }, `${name} onto ${floor}`, { facings: true });
      expect(copyTick(run, 'cc3d')).toBe(COPY_TICK);
    }
  });

  // The adult blinky and the adult screamer work no switch in CC3D (worksDevices), so the walkers are the ones that do.
  describe.each(['bouncer', 'golem_blue', 'baby_blinky'] as const)('a %s that walks onto the switch', (walker) => {
    // Without a bot_multi: its beam crosses the corridor and kills the walker (measured below, with play begun by a press).
    it.each(TEMPLATES.filter(([name]) => name !== 'bot_multi'))('%s: the copy appears at the same tick, and the bodies agree', (name, mob) => {
      const rows = room('@#########', '#B.x.M...#');
      const glyphs = { x: device('clone_switch'), M: machine(mob), B: withMob(device('floor'), { kind: walker, dir: 'E' }) };
      const run = expectSameEveryTick({ rows, glyphs, presses: [], ticks: LONG_RUN_TICKS }, `${walker} ${name}`, { facings: true });
      expect(copyTick(run, 'cc3d')).toBeGreaterThan(0);
      expect(copyTick(run, 'epoxy')).toBe(copyTick(run, 'cc3d'));
    });

    // Play begins with a press that moves the player, in both engines: the Epoxy turrets arm at that first move, where the CC3D ones beam
    // from the load of a level whose play is already running. The walker steps onto the switch two cells away.
    // The baby blinky chases the player once he walks, which is the monster pace difference of its own, so it is left to the cases above.
    if (walker !== 'baby_blinky') {
      it.each(TEMPLATES)('%s, with play begun by a press: the bodies agree on every tick', (name, mob) => {
        const rows = room('@.#######', '#B.x.M...');
        const glyphs = { x: device('clone_switch'), M: machine(mob), B: withMob(device('floor'), { kind: walker, dir: 'E' }) };
        const run = expectSameEveryTick({ rows, glyphs, presses: PRESS_E, ticks: LONG_RUN_TICKS, started: false }, `${walker} ${name}`, { facings: true });
        expect(copyTick(run, 'epoxy')).toBe(copyTick(run, 'cc3d'));
      });
    }
  });
});

describe('a monster in the beam of a bot_multi template', () => {
  // A multi bot beams on all four sides. With play begun by a press that moves the player, in both engines, the walker that crosses
  // the beam dies on the same tick in both, and no copy ever leaves the machine.
  it.each(['bouncer', 'golem_blue', 'baby_blinky'] as const)('a %s that walks into the beam dies on the same tick in both engines', (walker) => {
    const glyphs = { x: device('clone_switch'), M: machine({ kind: 'bot_multi', dir: 'N' }), B: withMob(device('floor'), { kind: walker, dir: 'E' }) };
    const run = expectSameEveryTick({ rows: room('@.#######', '#B.x.M...'), glyphs, presses: PRESS_E, ticks: LONG_RUN_TICKS, started: false }, `${walker} in the beam`, { facings: true });
    const walkers = (side: 'cc3d' | 'epoxy'): number => run.frames[lastTick(run)][side].bodies.filter((b) => b.type === walker).length;
    expect(walkers('cc3d')).toBe(0);
    expect(walkers('epoxy')).toBe(0);
    expect(copyTick(run, 'cc3d')).toBe(-1);
    expect(copyTick(run, 'epoxy')).toBe(-1);
  });
});

// -------------------------------- 1b. block templates released inside the pass

describe('a block template released inside the entity pass lands its copy at the same tick', () => {
  it.each([['dirt', DIRT_BLOCK], ['ice', ICE_BLOCK]] as const)('%s: a cloned block that lands on a second switch releases the second machine at the same tick', (_name, mob) => {
    const glyphs = { x: device('clone_switch'), N: machine(mob, 'N'), w: machine(mob, 'W') };
    const run = expectSameEveryTick({ rows: room('........', '...wx...', '....Nx@.'), glyphs, presses: [[0, 'W']], ticks: LONG_RUN_TICKS }, 'chain');
    // Two copies came out: the first of the first machine, then the one the second machine released.
    expect(run.frames[lastTick(run)].cc3d.bodies.filter((b) => b.type.endsWith('block_3d'))).toHaveLength(4);
  });
});

// ------------------------------------------------- 2. cloned block arrival

describe('a cloned block takes its step: the cell it lands on acts three ticks after the copy appears', () => {
  const TERRAINS: ReadonlyArray<readonly [string, GlyphMeaning]> = [
    ['water', { stack: [{ kind: 'water' }] }],
    ['dirt', { stack: [{ kind: 'dirt' }] }],
    ['plate', PLATE_GREEN],
    ['toggle', TOGGLE_CONTROL_GREEN],
    ['bomb', { stack: [{ kind: 'floor' }, { kind: 'bomb' }] }],
    ['fire', { stack: [{ kind: 'fire' }] }]
  ];
  /** The pairs the cell refuses: a dirt or colour block does not enter fire, so no copy comes out. */
  const REFUSED = new Set(['fire block_dirt', 'fire block_color']);
  /** The pairs where the copy comes out and nothing changes: the ice block slides over dirt without clearing it. */
  const NO_EFFECT = new Set([...REFUSED, 'dirt block_ice']);

  function setupOf(mob: Mob, terrain: GlyphMeaning, door: GlyphMeaning = TOGGLE_DOOR_GREEN): Setup {
    return {
      rows: room('@x#####', '###..H.', '###MY..', '###....'),
      glyphs: { x: device('clone_switch'), M: machine(mob), Y: terrain, H: door },
      presses: PRESS_E,
      ticks: SHORT_RUN_TICKS
    };
  }
  const doorOf = (terrainName: string): GlyphMeaning => (terrainName === 'plate' ? HOLD_DOOR_GREEN : TOGGLE_DOOR_GREEN);
  /** A colour block presses the plate of its own colour only. */
  const plateFor = (mob: Mob): GlyphMeaning => (mob.kind === 'block_color' ? device('plate', { color: 'blue' }) : PLATE_GREEN);
  const doorFor = (mob: Mob, terrainName: string): GlyphMeaning => (terrainName === 'plate' && mob.kind === 'block_color' ? device('hold_door', { color: 'blue', open: false }) : doorOf(terrainName));

  describe.each(BLOCK_TEMPLATES)('%s', (name, mob) => {
    it.each(TERRAINS)('onto %s', (terrainName, glyph) => {
      const run = expectSameEveryTick(setupOf(mob, terrainName === 'plate' ? plateFor(mob) : glyph, doorFor(mob, terrainName)), `${name} onto ${terrainName}`);
      const refused = REFUSED.has(`${terrainName} ${name}`);
      expect(copyTick(run, 'cc3d') > 0, `${name} onto ${terrainName}: copy`).toBe(!refused);
      expect(copyTick(run, 'epoxy') > 0, `${name} onto ${terrainName}: copy in Epoxy`).toBe(!refused);
      // The scenario did something: the cell, the door or the bomb changed in CC3D.
      expect(changedSomething(run), `${name} onto ${terrainName}: nothing changed`).toBe(!NO_EFFECT.has(`${terrainName} ${name}`));
    });
  });

  describe('a security bot template', () => {
    it.each([['dirt', TERRAINS[1][1]], ['plate', PLATE_GREEN], ['bomb', TERRAINS[4][1]]] as const)('bot_static onto %s', (terrainName, glyph) => {
      const run = expectSameEveryTick(setupOf({ kind: 'bot_static', dir: 'N' }, glyph, doorOf(terrainName)), `bot_static onto ${terrainName}`, { facings: true });
      expect(changedSomething(run)).toBe(true);
    });
  });

  it('a reflector template onto water agrees as well: no copy comes out', () => {
    const run = expectSameEveryTick(setupOf({ kind: 'reflector', dir: 'N', mirror: 'LU' }, TERRAINS[0][1]), 'reflector onto water');
    // CC3D lets no reflector copy out onto water, and the conversion does not either.
    expect(copyTick(run, 'cc3d')).toBe(-1);
    expect(copyTick(run, 'epoxy')).toBe(-1);
  });

  describe('a copy released inside the entity pass (the switch is worked by a monster or by a pushed block) lands on its cell as late', () => {
    const WATER = TERRAINS[0][1];
    const DIRT = TERRAINS[1][1];
    it.each([['water', WATER], ['dirt', DIRT]] as const)('a bouncer walking onto the switch, copy onto %s', (terrainName, glyph) => {
      const glyphs = { x: device('clone_switch'), M: machine(DIRT_BLOCK), Y: glyph, B: withMob(device('floor'), { kind: 'bouncer', dir: 'E' }) };
      const run = expectSameEveryTick({ rows: room('@#########', '#B.x.MY...#'), glyphs, presses: [], ticks: LONG_RUN_TICKS }, `bouncer ${terrainName}`);
      expect(copyTick(run, 'cc3d')).toBeGreaterThan(0);
      expect(changedSomething(run)).toBe(true);
    });

    it.each([['water', WATER], ['dirt', DIRT]] as const)('a pushed dirt block on the switch, copy onto %s', (terrainName, glyph) => {
      const glyphs = { x: device('clone_switch'), M: machine(DIRT_BLOCK), Y: glyph };
      const run = expectSameEveryTick({ rows: room('@Kx#####', '####MY...', '####.....'), glyphs, presses: PRESS_E, ticks: LONG_RUN_TICKS }, `pushed ${terrainName}`);
      expect(copyTick(run, 'cc3d')).toBeGreaterThan(0);
      expect(changedSomething(run)).toBe(true);
    });
  });

  it('the cell acts at tick 7 (copy at 4, step of four ticks), not at tick 4', () => {
    const run = playTicks(setupOf(DIRT_BLOCK, TERRAINS[0][1]));
    const firstChange = (side: 'cc3d' | 'epoxy'): number => run.frames.findIndex((_, t) => terrainOf(run, t, side) !== terrainOf(run, 0, side));
    expect(firstChange('cc3d')).toBe(COPY_TICK + 3);
    expect(firstChange('epoxy')).toBe(COPY_TICK + 3);
  });
});

// ------------------------------------------ 3. held screamer melts ice

describe('a screamer held on a clone machine or in a closed trap melts a resting ice block next to it, from tick 1', () => {
  const SIDES: Record<string, [number, number]> = { N: [3, 2], E: [4, 3], S: [3, 4], W: [2, 3] };
  const SCREAMERS = ['screamer', 'baby_screamer'] as const;
  /** The 5x5 room with the holder in its middle (map cell 3,3), the player in a corner and the clone switch in the opposite one. */
  function arena(holder: 'M' | 'T', ice: ReadonlyArray<string>, extra: Record<string, [number, number]> = {}): string[] {
    const cells = ['@....', '.....', `..${holder}..`, '.....', '....q'].map((r) => r.split(''));
    for (const side of ice) cells[SIDES[side][1] - 1][SIDES[side][0] - 1] = 'Z';
    for (const [glyph, [x, y]] of Object.entries(extra)) cells[y - 1][x - 1] = glyph;
    return room(...cells.map((r) => r.join('')));
  }
  const glyphsOf = (kind: (typeof SCREAMERS)[number], file: Direction = 'N', dir: Direction = MACHINE_DIR): Record<string, GlyphMeaning> => ({
    x: device('clone_switch'),
    Z: { mob: ICE_BLOCK },
    M: machine({ kind, dir: file }, dir),
    T: withMob(device('trap'), { kind, dir: file }),
    q: device('trap_control')
  });
  /** The first tick at which the terrain of the CC3D frames is no longer the one of the load. */
  const firstMeltTick = (run: TickRun, side: 'cc3d' | 'epoxy'): number => run.frames.findIndex((_, t) => terrainOf(run, t, side) !== terrainOf(run, 0, side));
  const iceCount = (run: TickRun, side: 'cc3d' | 'epoxy', tick: number): number => run.frames[tick][side].bodies.filter((b) => b.type === 'ice_block_3d').length;

  describe.each(SCREAMERS)('%s', (kind) => {
    for (const holder of ['M', 'T'] as const) {
      it.each(Object.keys(SIDES))(`${holder === 'M' ? 'on a clone machine' : 'in a closed trap'}, ice block to the %s`, (side) => {
        const run = expectSameEveryTick({ rows: arena(holder, [side]), glyphs: glyphsOf(kind), presses: [], ticks: 12 }, `${kind} ${holder} ${side}`);
        expect(iceCount(run, 'cc3d', 0)).toBe(1);
        expect(iceCount(run, 'cc3d', 12)).toBe(0);
        expect(firstMeltTick(run, 'cc3d')).toBe(1);
        expect(firstMeltTick(run, 'epoxy')).toBe(1);
      });
    }

    it.each([
      ['E and S', ['E', 'S']],
      ['N and E', ['N', 'E']]
    ] as const)('two ice blocks (%s), file way N and machine way E: the first one in the turn order of the machine way goes first, the other the tick after', (_name, sides) => {
      const run = expectSameEveryTick({ rows: arena('M', sides, { x: [5, 5] }), glyphs: glyphsOf(kind), presses: [], ticks: 12 }, `${kind} ${sides.join('')}`);
      expect(iceCount(run, 'cc3d', 0)).toBe(2);
      expect(iceCount(run, 'cc3d', 1)).toBe(1);
      expect(iceCount(run, 'cc3d', 2)).toBe(0);
      expect(iceCount(run, 'epoxy', 1)).toBe(1);
    });
  });

  it('the fresh template that a copy leaves on the machine melts an ice block pushed next to it later, on the tick it arrives', () => {
    // The copy of the screamer leaves north into a closed nook; the player then pushes an ice block to the cell west of the machine.
    const glyphs = { x: device('clone_switch'), Z: { mob: ICE_BLOCK }, M: machine({ kind: 'screamer', dir: 'N' }, 'N') };
    const run = expectSameEveryTick({ rows: room('#####.#', '@xZ..M.'), glyphs, presses: [[0, 'E'], [8, 'E'], [16, 'E']], ticks: LONG_RUN_TICKS }, 'fresh template');
    expect(copyTick(run, 'cc3d')).toBeGreaterThan(0);
    expect(iceCount(run, 'cc3d', lastTick(run))).toBe(0);
  });

  it('an ice block pushed next to a screamer already in the closed trap melts on the tick it arrives, at every phase of the screamer step', () => {
    // Measured: at each of the nine phases of the third press the conversion melts the block on the tick CC3D does. A trapped screamer
    // melts at its own step turns in Epoxy (meltIceWhileHeld runs after the cooldown reset of stepMonsterCore), not on every tick it is
    // held; the nine phases show that this meets the CC3D tick wherever the block arrives in the step.
    const glyphs = { Z: { mob: ICE_BLOCK }, T: withMob(device('trap'), { kind: 'screamer', dir: 'N' }), q: device('trap_control') };
    const meltTick = (run: TickRun, side: 'cc3d' | 'epoxy'): number => run.frames.findIndex((f) => !f[side].bodies.some((b) => b.type === 'ice_block_3d'));
    const FIRST_THIRD_PRESS = 16;
    const PHASES = 9;
    for (let third = FIRST_THIRD_PRESS; third < FIRST_THIRD_PRESS + PHASES; third++) {
      const run = expectSameEveryTick({ rows: room('#######', '@.Z..T.', '#.....q'), glyphs, presses: [[0, 'E'], [8, 'E'], [third, 'E']], ticks: 60 }, `third press at ${third}`);
      expect(meltTick(run, 'cc3d'), `third press at ${third}`).toBeGreaterThan(third);
      expect(meltTick(run, 'epoxy'), `third press at ${third}`).toBe(meltTick(run, 'cc3d'));
    }
  });

  it('a screamer template next to an ice block template: CC3D melts the ice block template, and so does the conversion', () => {
    const glyphs = { x: device('clone_switch'), M: machine({ kind: 'screamer', dir: 'N' }), m: machine(ICE_BLOCK) };
    const run = expectSameEveryTick({ rows: room('@....', '.....', '..Mm.', '.....', '....x'), glyphs, presses: [], ticks: 12 }, 'screamer next to an ice template');
    expect(iceCount(run, 'cc3d', 0)).toBe(1);
    expect(iceCount(run, 'cc3d', 12)).toBe(0);
  });
});

// ---------------------------------------- 4. rotating bot template

describe('a rotating bot template goes back to the machine way after each copy', () => {
  const ROOM = room('..#M...', '..##...', '@.x....');
  const SPACING = 16;
  const SWEEP_STEP = 4;
  const ROTATION_PERIOD_TICKS = 60;
  const SWEEP_STEPS = ROTATION_PERIOD_TICKS / SWEEP_STEP + 1;
  const SWEEP_TAIL_TICKS = 150;
  const TEMPLATE_CELL = '@4,1:';
  const COPY_CELL = '@5,1:';
  const SHORT_NAME = { bot_cw: 'cw', bot_ccw: 'ccw' } as const;
  const spacings = Array.from({ length: SWEEP_STEPS }, (_, i) => SPACING + i * SWEEP_STEP);
  const facingAt = (bots: string, cell: string): string | undefined => new RegExp(`${cell}([NESW])`).exec(bots)?.[1];

  function play(kind: keyof typeof SHORT_NAME, spacing: number): BotRun {
    const glyphs = { x: device('clone_switch'), M: withMob(device('clone_machine', { dir: MACHINE_DIR }), { kind, dir: 'N' }) };
    return playBots({ rows: ROOM, glyphs, moves: '' }, 'EE', spacing + SWEEP_TAIL_TICKS, 'settled', spacing);
  }

  it.each(['bot_cw', 'bot_ccw'] as const)('%s: the same bots, cells and facings as CC3D after every press, whatever the moment of the press in one period', (kind) => {
    expect(spacings).toContain(56);
    for (const spacing of spacings) {
      const run = play(kind, spacing);
      expect(run.mismatch, `${kind} spacing ${spacing}`).toBeNull();
      expect(run.frames[run.frames.length - 1].epoxy.bots, `${kind} spacing ${spacing}`).toBe(run.frames[run.frames.length - 1].cc3d.bots);
    }
  });

  it.each(['bot_cw', 'bot_ccw'] as const)('%s: from the copy frame to the end, the template faces what CC3D shows a tick later, and the copy appears on the same tick', (kind) => {
    for (const spacing of spacings) {
      const run = play(kind, spacing);
      const frames = run.frames;
      const copyFrame = (side: 'cc3d' | 'epoxy'): number => frames.findIndex((f) => f[side].bots.includes(COPY_CELL));
      expect(copyFrame('cc3d'), `${kind} spacing ${spacing}`).toBeGreaterThan(0);
      // Same absolute tick (the copy cell, same-tick frames) ...
      expect(copyFrame('epoxy'), `${kind} spacing ${spacing}: copy tick`).toBe(copyFrame('cc3d'));
      // ... and the template, lag-aligned (BOT_FRAME_LAG: CC3D frame k + 1 against Epoxy frame k).
      const mismatches: string[] = [];
      for (let k = copyFrame('epoxy'); k + 1 < frames.length; k++) {
        const cc3d = facingAt(frames[k + 1].cc3d.bots, TEMPLATE_CELL);
        const epoxy = facingAt(frames[k].epoxy.bots, TEMPLATE_CELL);
        if (cc3d !== epoxy) mismatches.push(`${k}:${String(epoxy)}/${String(cc3d)}`);
      }
      expect(mismatches, `${kind} spacing ${spacing} (frame:epoxy/cc3d)`).toEqual([]);
      expect(frames[copyFrame('cc3d')].cc3d.bots).toContain(SHORT_NAME[kind]);
    }
  });
});

// ------------------------------------------------------- 5. gate guards

describe('a native level keeps its pace: nothing of the CC3D clone rules reaches it', () => {
  const NATIVE_TICKS = 40;
  const MACHINE = { x: 3, y: 0 };

  function nativeEngine(rows: string[], entities: Array<{ x: number; y: number; type: string; dir: Direction }>, templateType: string): GameEngine {
    const level = buildTestLevel(rows, { entities });
    const engine = new GameEngine();
    engine.loadLevel({ ...level, cloneLinks: [{ buttonX: 1, buttonY: 0, clonerX: MACHINE.x, clonerY: 0, templateType, templateDir: 'E' }] }, SEED);
    return engine;
  }

  it('a dirt_block_3d let out of a cloner onto water fills it at once, never standing on it', () => {
    const engine = nativeEngine(['@+.MW'], [{ x: MACHINE.x, y: 0, type: 'dirt_block_3d', dir: 'E' }], 'dirt_block_3d');
    expect(engine.getTerrain()[0][4]).toBe('water');
    engine.attemptPlayerMove('E');
    let sawBlockOnWater = false;
    let filledAt = -1;
    for (let tick = 0; tick < NATIVE_TICKS; tick++) {
      engine.tick();
      if (engine.getEntities().some((e) => e.x === 4 && e.y === 0)) sawBlockOnWater = true;
      if (filledAt < 0 && engine.getTerrain()[0][4] !== 'water') filledAt = tick;
    }
    expect(filledAt, 'the water was never filled').toBeGreaterThanOrEqual(0);
    expect(sawBlockOnWater).toBe(false);
  });

  it('a screamer on a cloner next to an ice_block_3d melts nothing', () => {
    const engine = nativeEngine(
      ['@+.MI'],
      [
        { x: MACHINE.x, y: 0, type: 'screamer', dir: 'E' },
        { x: 4, y: 0, type: 'ice_block_3d', dir: 'E' }
      ],
      'screamer'
    );
    const before = JSON.stringify(engine.getTerrain());
    for (let tick = 0; tick < NATIVE_TICKS; tick++) engine.tick();
    expect(engine.getEntities().filter((e) => e.type === 'ice_block_3d')).toHaveLength(1);
    expect(JSON.stringify(engine.getTerrain())).toBe(before);
  });
});

// ------------------------------------------------- 6. the slide-off of a block

describe('a block that slides off ice or a force floor onto a cell acts on it at the end of its fast step in both engines', () => {
  const CASES: ReadonlyArray<readonly [string, string]> = [
    ['a clone switch', 'x'],
    ['a plate', 'P'],
    ['a toggle control', 'Y'],
    ['water', 'W']
  ];
  for (const floor of ['II', '>>']) {
    it.each(CASES)(`${floor === 'II' ? 'ice' : 'force floor'}: onto %s`, (_name, cell) => {
      const glyphs = { x: device('clone_switch'), P: PLATE_GREEN, Y: TOGGLE_CONTROL_GREEN, h: HOLD_DOOR_GREEN, J: TOGGLE_DOOR_GREEN, M: machine(DIRT_BLOCK) };
      const run = expectSameEveryTick({ rows: room(`@K${floor}${cell}...`, '...hJ.M.'), glyphs, presses: PRESS_E, ticks: LONG_RUN_TICKS }, `${floor} ${cell}`);
      expect(changedSomething(run) || copyTick(run, 'cc3d') > 0, `${floor} ${cell}: the cell never acted`).toBe(true);
    });
  }
});

describe('a reflector let out of a machine plays as the CC3D block it is', () => {
  it('a reflector let out onto ice, or onto a force floor, slides on in both engines', () => {
    for (const floor of ['I', '>']) {
      const glyphs = roomGlyphs({ kind: 'reflector', dir: 'N', mirror: 'LU' });
      const run = expectSameEveryTick({ rows: room('@x#######', '###......', `###M${floor}....`, '###......'), glyphs, presses: PRESS_E, ticks: LONG_RUN_TICKS }, `reflector onto ${floor}`);
      expect(copyTick(run, 'cc3d')).toBe(COPY_TICK);
    }
  });

  it('a reflector template onto fire: no copy comes out in either engine', () => {
    const run = expectSameEveryTick(
      { rows: room('@x#####', '###..H.', '###MY..', '###....'), glyphs: { x: device('clone_switch'), M: machine({ kind: 'reflector', dir: 'N', mirror: 'LU' }), Y: { stack: [{ kind: 'fire' }] }, H: TOGGLE_DOOR_GREEN }, presses: PRESS_E, ticks: SHORT_RUN_TICKS },
      'reflector onto fire'
    );
    expect(copyTick(run, 'cc3d')).toBe(-1);
    expect(copyTick(run, 'epoxy')).toBe(-1);
  });
});

// ------------------------------------------------------- 7. pinned differences

describe('known differences, pinned (the engines differ here; none of them is fixed by the clone timing work)', () => {
  describe('a block onto a teleporter goes through at once in Epoxy, at the end of its step in CC3D; the settled state is the same', () => {
    it('a pushed block', () => {
      const run = expectPinned({ rows: room('@Kk.....', '.......k.'), glyphs: {}, presses: PRESS_E, ticks: 30 }, 0, 'bodies', 'pushed');
      expectSettledEqual(run, 'pushed');
    });

    it('a cloned block', () => {
      const run = expectPinned({ rows: room('@xMk....', '.......k.'), glyphs: { x: device('clone_switch'), M: machine(DIRT_BLOCK) }, presses: PRESS_E, ticks: 30 }, COPY_TICK, 'bodies', 'cloned');
      expectSettledEqual(run, 'cloned');
    });
  });

  it('a yellow golem copy that walks onto a plate: the door opens at tick 7 in CC3D, later in Epoxy', () => {
    const run = expectPinned(
      { rows: room('@x#####', '###..H.', '###MY..', '###....'), glyphs: { x: device('clone_switch'), M: machine({ kind: 'golem_yellow', dir: 'N' }), Y: PLATE_GREEN, H: HOLD_DOOR_GREEN }, presses: PRESS_E, ticks: SHORT_RUN_TICKS },
      COPY_TICK + 3,
      'terrain',
      'golem_yellow onto a plate'
    );
    expect(copyTick(run, 'epoxy')).toBe(COPY_TICK);
  });

  describe('a held screamer and a thin wall', () => {
    it('a thin wall between a template screamer and the ice: CC3D melts through it, Epoxy does not (it checks the cell edge)', () => {
      const cells = room('@....', '.....', '..MZ.', '.....', '....x');
      const glyphs = { x: device('clone_switch'), Z: { mob: ICE_BLOCK }, M: { ...machine({ kind: 'screamer', dir: 'N' }), panels: ['E' as Direction] } };
      const run = expectPinned({ rows: cells, glyphs, presses: [], ticks: 12 }, 1, 'bodies', 'thin wall');
      expect(run.frames[1].cc3d.bodies.filter((b) => b.type === 'ice_block_3d')).toHaveLength(0);
      expect(run.frames[1].epoxy.bodies.filter((b) => b.type === 'ice_block_3d')).toHaveLength(1);
    });
  });
});

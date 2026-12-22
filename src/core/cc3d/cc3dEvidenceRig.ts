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

import { ConfigRegistry } from '../../config/ConfigRegistry';
import { toolBeltOf } from '../epoxy/epoxyPlayer';
import type { Direction } from '../types';
import { STEP_TICKS } from './cc3dConstants';
import { cc3dLevel } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';
import { convertCc3dLevel } from './cc3dToEpoxy';
import { DifferentialPair, EPOXY_TOOL_IDS, ITEM_ID_MAP, displayTerrainWithoutBomb, epoxyEngineIdOf, epoxyIdOf } from './cc3dToEpoxyDifferential';
import type { DiffMismatch } from './cc3dToEpoxyDifferential';
import { normalizeCell } from './model';
import { cellAt } from './cc3dWorld';
import type { World } from './cc3dWorld';
import type { Cc3dColor, Cc3dTerrain } from './model';

/**
 * Test support for the coverage evidence tests: a scenario is a tiny CC3D map, a string of moves, and the glyphs
 * the map uses; it is played move by move on the CC3D engine and on its conversion, and the two are compared after
 * every move (player, level state, terrain, items, blocks and monsters).
 */

const SEED = 1;
const MOVE_LETTERS = 'NESW';
/** Ticks both engines run after the last move, so that slides and releases have finished. */
const FINAL_REST_TICKS = 60;

export interface EvidenceScenario {
  rows: string[];
  glyphs?: Record<string, GlyphMeaning>;
  /** One letter per move: N, E, S or W. A move into a wall just lets time pass. */
  moves: string;
  /** Also compare the blocks and monsters (the default); false when a monster kind has no distinct Epoxy twin. */
  compareEntities?: boolean;
}

export interface EvidenceOutcome {
  pair: DifferentialPair;
  /** The first disagreement, or null when the engines agreed after every move. */
  mismatch: DiffMismatch | null;
}

/** Surrounds the rows with a wall, padding short rows with wall: write only the interior of the room. */
export function room(...inner: string[]): string[] {
  const width = Math.max(...inner.map((row) => row.length));
  const wall = '#'.repeat(width + 2);
  return [wall, ...inner.map((row) => `#${row.padEnd(width, '#')}#`), wall];
}

/** A cell stack in class order (floor-like base, devices, blockers), the way a level file stores it. */
export function stack(...layers: Cc3dTerrain[]): GlyphMeaning {
  return { stack: normalizeCell(layers) };
}

/** A cell holding a device or blocker over plain floor. */
export function device(kind: Cc3dTerrain['kind'], extra: Partial<Cc3dTerrain> = {}): GlyphMeaning {
  return stack({ kind, ...extra });
}

/** A cell with a block or monster standing on a given stack. */
export function withMob(meaning: GlyphMeaning, mob: NonNullable<GlyphMeaning['mob']>): GlyphMeaning {
  return { ...meaning, mob };
}

/** A pressure plate of a colour. */
export function plate(color: Cc3dColor): GlyphMeaning {
  return device('plate', { color });
}

/** A hold door of a colour, closed. */
export function holdDoor(color: Cc3dColor): GlyphMeaning {
  return device('hold_door', { color, open: false });
}

/** Plays a scenario; stops at the first disagreement. */
export function playScenario(scenario: EvidenceScenario): EvidenceOutcome {
  const source = cc3dLevel(scenario.rows, { glyphs: scenario.glyphs });
  const converted = convertCc3dLevel(source).level;
  const pair = new DifferentialPair(source, converted, SEED);
  const compare = (): DiffMismatch | null => pair.compare({ entities: scenario.compareEntities !== false, items: true });
  const initial = compare();
  if (initial) return { pair, mismatch: initial };
  for (const letter of scenario.moves) {
    if (!MOVE_LETTERS.includes(letter)) throw new Error(`Unknown move letter "${letter}"`);
    if (pair.ended) break;
    pair.step(letter as Direction);
    const mismatch = compare();
    if (mismatch) return { pair, mismatch };
  }
  // Let a block that is still sliding, or a clone on its way, come to rest in both engines before the last look.
  if (!pair.ended) {
    for (let i = 0; i < FINAL_REST_TICKS; i++) {
      pair.rig.tick(1);
      pair.epoxy.tick();
    }
    const mismatch = compare();
    if (mismatch) return { pair, mismatch };
  }
  return { pair, mismatch: null };
}

/** Ticks a timeline runs for, long enough for a monster to cross a small room several times. */
export const TIMELINE_TICKS = 240;
/** Ticks between two presses of a timeline: enough for either engine to finish a step. */
const PRESS_SPACING_TICKS = 16;

/** One engine's run: what moved (blocks, monsters, the player) and what the terrain went through, in order. */
export interface EngineTimeline {
  /** Blocks and monsters (type and cell), the player's cell and life, collapsed to the changes. */
  bodies: string[];
  /** The terrain grid, collapsed to the changes. */
  terrain: string[];
  /** The last state of both, joined. */
  final: string;
}

/** What the two engines went through, collapsed so that pace does not count. */
export interface EvidenceTimeline {
  cc3d: EngineTimeline;
  epoxy: EngineTimeline;
  pair: DifferentialPair;
  /** Same bodies and same terrain changes, in the same order. */
  sameSequence: boolean;
  /** Same last state, whatever happened on the way. */
  sameFinal: boolean;
}

function collapse(frames: readonly string[]): string[] {
  return frames.filter((frame, index) => index === 0 || frame !== frames[index - 1]);
}

function timelineOf(bodies: readonly string[], terrain: readonly string[]): EngineTimeline {
  return {
    bodies: collapse(bodies),
    terrain: collapse(terrain),
    final: `${bodies[bodies.length - 1]} ${terrain[terrain.length - 1]}`
  };
}

/**
 * Plays both engines tick by tick and records the state each time it changes. The player presses `presses` (one
 * letter per press, every PRESS_SPACING_TICKS ticks, the first at tick 1) and otherwise stands still. Two
 * timelines that are equal went through the same states in the same order, whatever the pace of each engine.
 */
export function playTimeline(scenario: EvidenceScenario, presses = '', ticks = TIMELINE_TICKS): EvidenceTimeline {
  const source = cc3dLevel(scenario.rows, { glyphs: scenario.glyphs });
  const pair = new DifferentialPair(source, convertCc3dLevel(source).level, SEED);
  const bodiesA: string[] = [];
  const bodiesB: string[] = [];
  const terrainA: string[] = [];
  const terrainB: string[] = [];
  const flat = (grid: string[][], map: (id: string) => string): string => grid.map((row) => row.map(map).join(',')).join(';');
  for (let i = 0; i <= ticks; i++) {
    // Frame 0 is the level as loaded, before any tick.
    if (i > 0) {
      const pressIndex = Math.floor((i - 1) / PRESS_SPACING_TICKS);
      if ((i - 1) % PRESS_SPACING_TICKS === 0 && pressIndex < presses.length) {
        const dir = presses[pressIndex] as Direction;
        pair.rig.press(dir);
        pair.epoxy.attemptPlayerMove(dir);
      }
      pair.rig.tick(1);
      pair.epoxy.tick();
    }
    const a = pair.rig.player;
    const b = pair.epoxy.getPlayer();
    const linesA = pair.rig.entities.map((e) => `${pair.epoxyTypeOf(e)}@${e.x},${e.y}`).sort();
    const linesB = pair.epoxy.getEntities().map((e) => `${e.type}@${e.x},${e.y}`).sort();
    bodiesA.push(`${linesA.join(' ')} P${a.x},${a.y}${a.alive ? '' : 'x'}`);
    bodiesB.push(`${linesB.join(' ')} P${b.x},${b.y}${b.alive ? '' : 'x'}`);
    terrainA.push(flat(pair.rig.engine.getTerrain(), epoxyIdOf));
    terrainB.push(flat(pair.epoxy.getTerrain(), epoxyEngineIdOf));
  }
  const cc3d = timelineOf(bodiesA, terrainA);
  const epoxy = timelineOf(bodiesB, terrainB);
  return {
    cc3d,
    epoxy,
    pair,
    sameSequence: JSON.stringify(cc3d.bodies) === JSON.stringify(epoxy.bodies) && JSON.stringify(cc3d.terrain) === JSON.stringify(epoxy.terrain),
    sameFinal: cc3d.final === epoxy.final
  };
}

/** What both engines showed at the end of each press window, in order. */
export interface SettledRun {
  cc3d: string[];
  epoxy: string[];
  pair: DifferentialPair;
  /** The two lists are equal: the same state after every press. */
  same: boolean;
}

/**
 * Plays both engines with one press per window of `spacing` ticks and records the whole state (blocks,
 * monsters, the player, the terrain) at the end of each window, and once more before the first press. Two runs that
 * are equal went through the same states at every press, whatever the order inside a window: a CC3D player settles
 * a tick before a golem he steered starts to walk, an Epoxy one moves it in the same tick.
 */
export function playSettled(scenario: EvidenceScenario, presses: string, spacing = PRESS_SPACING_TICKS): SettledRun {
  const source = cc3dLevel(scenario.rows, { glyphs: scenario.glyphs });
  const pair = new DifferentialPair(source, convertCc3dLevel(source).level, SEED);
  const flat = (grid: string[][], map: (id: string) => string): string => grid.map((row) => row.map(map).join(',')).join(';');
  const cc3d: string[] = [];
  const epoxy: string[] = [];
  const record = (): void => {
    const a = pair.rig.player;
    const b = pair.epoxy.getPlayer();
    const linesA = pair.rig.entities.map((e) => `${pair.epoxyTypeOf(e)}@${e.x},${e.y}`).sort();
    const linesB = pair.epoxy.getEntities().map((e) => `${e.type}@${e.x},${e.y}`).sort();
    cc3d.push(`${linesA.join(' ')} P${a.x},${a.y}${a.alive ? '' : 'x'} ${flat(pair.rig.engine.getTerrain(), epoxyIdOf)}`);
    epoxy.push(`${linesB.join(' ')} P${b.x},${b.y}${b.alive ? '' : 'x'} ${flat(pair.epoxy.getTerrain(), epoxyEngineIdOf)}`);
  };
  record();
  for (const letter of presses) {
    const dir = letter as Direction;
    pair.rig.press(dir);
    pair.epoxy.attemptPlayerMove(dir);
    for (let tick = 0; tick < spacing; tick++) {
      pair.rig.tick(1);
      pair.epoxy.tick();
    }
    record();
  }
  return { cc3d, epoxy, pair, same: JSON.stringify(cc3d) === JSON.stringify(epoxy) };
}

/** How a bot run is compared: tick by tick (with the one tick lag of a press), or once per press window. */
export type BotCompare = 'ticks' | 'settled' | 'final';

/** What one engine shows of the bots and their beams at one tick. */
export interface BotFrame {
  /** Each bot as `type@x,y:facing`, sorted. */
  bots: string;
  /** Each cell a bot beam covers as `x,y:axes`, sorted. */
  beam: string;
  /** Every other block and monster as `type@x,y`, sorted. */
  others: string;
  /** The player's cell and life. */
  player: string;
}

/** The first tick at which the bots, the beams or the player differ, with what each engine showed; null when none. */
export interface BotMismatch {
  tick: number;
  cc3d: BotFrame;
  epoxy: BotFrame;
}

/** The two engines tick by tick on a map with bots. */
export interface BotRun {
  pair: DifferentialPair;
  frames: Array<{ cc3d: BotFrame; epoxy: BotFrame }>;
  mismatch: BotMismatch | null;
}

const BOT_TYPE_PREFIX = 'turret_';
/** The CC3D mob kind prefix of a bot (bot_static, bot_cw...). */
const CC3D_BOT_KIND_PREFIX = 'bot_';
const SHOOTER_DISPLAY_ID = 'cc3d_laser_shooter';
/** Ticks CC3D lags Epoxy by: a press is taken at once by Epoxy and at the next tick by CC3D. */
const BOT_FRAME_LAG = 1;
const BEAM_AXES = (cell: { horizontal: boolean; vertical: boolean }): string => `${cell.horizontal ? 'h' : ''}${cell.vertical ? 'v' : ''}`;

/**
 * Plays both engines tick by tick and compares, after every tick, the facing of every bot, the cells their beams cover
 * and the player. `presses` is one letter per press, the first at tick 0 (before any tick), then one every `spacing`
 * ticks; the first press begins play in both engines.
 */
export function playBots(scenario: EvidenceScenario, presses: string, ticks: number, mode: BotCompare = 'ticks', spacing = PRESS_SPACING_TICKS): BotRun {
  const source = cc3dLevel(scenario.rows, { glyphs: scenario.glyphs });
  // Not started: the CC3D bots turn at the player's first step, as in play, not at load.
  const pair = new DifferentialPair(source, convertCc3dLevel(source).level, SEED, false);
  const frames: BotRun['frames'] = [];
  let mismatch: BotMismatch | null = null;
  const simWorld = (): { mobs: Array<{ kind: string; x: number; y: number; dir: Direction }> } =>
    (pair.rig.engine as unknown as { sim: { world: { mobs: Array<{ kind: string; x: number; y: number; dir: Direction }> } } }).sim.world;
  const frame = (): { cc3d: BotFrame; epoxy: BotFrame } => {
    const a = pair.rig.player;
    const b = pair.epoxy.getPlayer();
    const cc3dBots = simWorld()
      .mobs.filter((mob) => mob.kind.startsWith('bot_'))
      .map((mob) => `${mob.kind}@${mob.x},${mob.y}:${mob.dir}`)
      .sort();
    const epoxyBots = pair.epoxy
      .getEntities()
      .filter((e) => e.type.startsWith(BOT_TYPE_PREFIX))
      .map((e) => `${e.type}@${e.x},${e.y}:${e.facing ?? e.dir}`)
      .sort();
    const cells = (list: ReadonlyArray<{ x: number; y: number; horizontal: boolean; vertical: boolean }>): string =>
      list.map((c) => `${c.x},${c.y}:${BEAM_AXES(c)}`).sort().join(' ');
    const cc3dOthers = pair.rig.entities
      .map((e) => ({ type: pair.epoxyTypeOf(e), x: e.x, y: e.y }))
      // Epoxy plays a shooter as a launcher tile, not as an entity.
      .filter((e) => !e.type.startsWith(BOT_TYPE_PREFIX) && e.type !== SHOOTER_DISPLAY_ID)
      .map((e) => `${e.type}@${e.x},${e.y}`)
      .sort();
    const epoxyOthers = pair.epoxy
      .getEntities()
      .filter((e) => !e.type.startsWith(BOT_TYPE_PREFIX))
      .map((e) => `${e.type}@${e.x},${e.y}`)
      .sort();
    return {
      cc3d: { bots: cc3dBots.join(' ').replace(/bot_/g, '').replace(/static/g, 'fixed'), beam: cells(pair.rig.engine.getBeamCells()), others: cc3dOthers.join(' '), player: `${a.x},${a.y}${a.alive ? '' : `x:${String(a.deathReasonKey)}`}` },
      epoxy: { bots: epoxyBots.join(' ').replace(/turret_/g, ''), beam: cells(pair.epoxy.getBeamCells()), others: epoxyOthers.join(' '), player: `${b.x},${b.y}${b.alive ? '' : `x:${String(b.deathReasonKey)}`}` }
    };
  };
  for (let tick = 0; tick <= ticks; tick++) {
    if (tick > 0) {
      pair.rig.tick(1);
      pair.epoxy.tick();
    }
    const pressIndex = tick / spacing;
    if (Number.isInteger(pressIndex) && pressIndex < presses.length) {
      const dir = presses[pressIndex] as Direction;
      pair.rig.press(dir);
      pair.epoxy.attemptPlayerMove(dir);
    }
    const f = frame();
    frames.push(f);
  }
  // 'ticks': Epoxy acts on a press at once and CC3D on the next tick, so CC3D shows at frame k + BOT_FRAME_LAG what Epoxy shows at frame k.
  // 'settled': the frames at the end of each press window, so that the pace of a slide does not count.
  const lag = mode === 'ticks' ? BOT_FRAME_LAG : 0;
  for (let tick = 0; tick + lag < frames.length; tick++) {
    if (mode === 'settled' && (tick === 0 || tick % spacing !== spacing - 1)) continue;
    if (mode === 'final' && tick + lag !== frames.length - 1) continue;
    let cc3d = frames[tick + lag].cc3d;
    let epoxy = frames[tick].epoxy;
    // The tick something dies in a beam: CC3D still shows the beam it traced before the kill, Epoxy traces it again at once. Only the drawing
    // differs, and the next tick agrees, so the beam is not compared on that tick.
    if ((frames[tick + lag].cc3d.others !== frames[tick + lag - 1].cc3d.others || frames[tick + lag].cc3d.player !== frames[tick + lag - 1].cc3d.player)) {
      cc3d = { ...cc3d, beam: '' };
      epoxy = { ...epoxy, beam: '' };
    }
    if (JSON.stringify(cc3d) !== JSON.stringify(epoxy)) {
      mismatch = { tick, cc3d, epoxy };
      break;
    }
  }
  return { pair, frames, mismatch };
}

/** What one engine shows at one tick of a shot run. */
export interface ShotFrame {
  /** The shots in flight as `x,y:dir`, sorted (a CC3D shot shows the direction a reflector gave it before it arrives). */
  shots: string;
  /** Blocks, monsters, mirrors and bots (bots with their facing) as `type@x,y`, sorted; shooters and shots left out. */
  bodies: string;
  /** Every cell that is not plain floor as `x,y:id`, a CC3D shooter cell read as the launcher the converter makes of it. */
  terrain: string;
  /** Every item as `x,y:id`, a CC3D top bomb read as the item bomb. */
  items: string;
  /** The player's cell, and his death reason once dead. */
  player: string;
}

/** The first tick at which the two engines showed different frames, with the fields that differ. */
export interface ShotMismatch {
  tick: number;
  fields: Array<keyof ShotFrame>;
  cc3d: ShotFrame;
  epoxy: ShotFrame;
}

/** How a shot run is read (see playShots). */
export interface ShotTiming {
  /** CC3D begins play at once (the default), as Epoxy does; false when play begins at the player's first step. */
  started?: boolean;
  /** A bot's facing is part of its body (the default); false when the case is about the shot, not the turn of the bot. */
  botFacing?: boolean;
  /** The fields compared; all of them by default (a monster that walks on its own is compared on the shots alone). */
  fields?: ReadonlyArray<keyof ShotFrame>;
  /** Ticks after a press during which the skipped fields are not compared; one tick by default (CC3D takes a press at the next tick). */
  pendingTicks?: number;
  /** The fields not compared while a press is pending (a block he pushes is apart for as long): the player's by default. */
  skipPending?: ReadonlyArray<keyof ShotFrame>;
  /** The fields not compared for the ticks of a normal step after each press (a step takes STEP_TICKS.normal ticks): none by default. */
  skipStep?: ReadonlyArray<keyof ShotFrame>;
}

/** The two engines tick by tick on a map with shooters. */
export interface ShotRun {
  pair: DifferentialPair;
  frames: Array<{ cc3d: ShotFrame; epoxy: ShotFrame }>;
  mismatch: ShotMismatch | null;
}

const SHOT_DISPLAY_ID = 'cc3d_shot';
const SHOOTER_KIND = 'laser_shooter';
const SHOT_KIND = 'shot';
const LAUNCHER_PREFIX = 'shot_launcher_';
const FLOOR_TERRAIN_ID = 'floor';
const BOMB_ITEM_ID = 'bomb';
const FLOATING_BLOCK_PREFIX = 'floating_block_';
/** The CC3D display id of a laser controller, and the shot trigger the converter plays it as. */
const CONTROLLER_DISPLAY_ID = 'cc3d_laser_controller';
const SHOT_TRIGGER_ID = 'shot_trigger';

interface ShotWorldMob {
  kind: string;
  x: number;
  y: number;
  dir: Direction;
  drift: Direction | null;
  floating?: boolean;
  color?: string;
}

/**
 * Plays both engines tick by tick on a level with shooters and compares, after every tick, the shots in flight (a
 * multiset: no ids), the bodies, the terrain, the items and the player. `presses` is one letter per press, the first at
 * tick 0, then one every `spacing` ticks. The modes are those of playBots: every tick, the end of each press window
 * (`settled`), or the last tick (`final`). Unlike playBots there is no lag between the frames: what the world does by
 * itself (a monster, a shot) is at the same tick in both engines, and a press is aligned instead, by `timing`.
 *
 * Both engines work a device when the player's step ends, and both press at the same tick: Epoxy takes a press at once,
 * CC3D at the next tick, so the player is not compared for that one tick (`skipPending`; a block he pushes is apart for
 * as long as the push, see PUSH_TIMING in the tests). The Epoxy press ticks must be strictly increasing, or the run throws.
 */
export function playShots(
  scenario: EvidenceScenario,
  presses: string,
  ticks: number,
  mode: BotCompare = 'ticks',
  spacing = PRESS_SPACING_TICKS,
  timing: ShotTiming = {}
): ShotRun {
  const source = cc3dLevel(scenario.rows, { glyphs: scenario.glyphs });
  const pair = new DifferentialPair(source, convertCc3dLevel(source).level, SEED, timing.started ?? true);
  const frames: ShotRun['frames'] = [];
  const skipPending = timing.skipPending ?? ['player'];
  const skipStep = timing.skipStep ?? [];
  const botFacing = timing.botFacing ?? true;
  // Epoxy presses at the tick CC3D is pressed: the press ticks are strictly increasing only when the spacing is positive.
  if (!Number.isInteger(spacing) || spacing < 1) throw new Error(`playShots: spacing must be a positive integer, got ${spacing}`);
  const epoxyPressTicks = Array.from(presses, (_, index) => index * spacing);
  if (epoxyPressTicks.some((tick, index) => (index > 0 && tick <= epoxyPressTicks[index - 1]) || tick > ticks)) throw new Error(`playShots: the Epoxy press ticks are not strictly increasing or run past the last tick (${ticks}): ${epoxyPressTicks.join(',')}`);
  const mobsOf = (): ShotWorldMob[] => (pair.rig.engine as unknown as { sim: { world: { mobs: ShotWorldMob[] } } }).sim.world.mobs;
  const frame = (): { cc3d: ShotFrame; epoxy: ShotFrame } => {
    const a = pair.rig.player;
    const b = pair.epoxy.getPlayer();
    const mobs = mobsOf();
    const world = (pair.rig.engine as unknown as { sim: { world: World } }).sim.world;
    // CC3D.
    const cc3dShots = mobs.filter((m) => m.kind === SHOT_KIND).map((m) => `${m.x},${m.y}:${m.drift ?? m.dir}`).sort();
    const cc3dBodies = pair.rig.entities
      .filter((e) => e.type !== SHOOTER_DISPLAY_ID && e.type !== SHOT_DISPLAY_ID)
      .map((e) => {
        const type = pair.epoxyTypeOf(e);
        const bot = type.startsWith(BOT_TYPE_PREFIX) ? mobs.find((m) => m.kind.startsWith(CC3D_BOT_KIND_PREFIX) && m.x === e.x && m.y === e.y) : undefined;
        return `${type}@${e.x},${e.y}${bot && botFacing ? `:${bot.dir}` : ''}`;
      })
      .sort();
    const shooters = new Map<string, Direction>(mobs.filter((m) => m.kind === SHOOTER_KIND).map((m) => [`${m.x},${m.y}`, m.dir]));
    const floating = new Map<string, string>(mobs.filter((m) => m.floating && m.color !== undefined).map((m) => [`${m.x},${m.y}`, m.color as string]));
    const terrainA = pair.rig.engine.getTerrain();
    const cc3dTerrain: string[] = [];
    for (let y = 0; y < terrainA.length; y++) {
      for (let x = 0; x < terrainA[y].length; x++) {
        const key = `${x},${y}`;
        const shooterDir = shooters.get(key);
        const cell = cellAt(world, x, y);
        // A top bomb is an item in the converted level: its ground is the cell without the bomb layer.
        const ground = terrainA[y][x] === BOMB_ITEM_ID && cell ? displayTerrainWithoutBomb(cell) : terrainA[y][x];
        const id = shooterDir !== undefined ? `${LAUNCHER_PREFIX}${shooterDir.toLowerCase()}` : floating.has(key) ? `${FLOATING_BLOCK_PREFIX}${floating.get(key)}` : ground === CONTROLLER_DISPLAY_ID ? SHOT_TRIGGER_ID : epoxyIdOf(ground);
        if (id !== FLOOR_TERRAIN_ID) addCell(cc3dTerrain, key, id);
      }
    }
    const itemsA = pair.rig.engine.getItems();
    const cc3dItems: string[] = [];
    for (let y = 0; y < itemsA.length; y++) {
      for (let x = 0; x < itemsA[y].length; x++) {
        const raw = itemsA[y][x];
        const id = raw === null ? (terrainA[y][x] === BOMB_ITEM_ID ? BOMB_ITEM_ID : null) : (ITEM_ID_MAP[raw] ?? raw);
        if (id !== null) addCell(cc3dItems, `${x},${y}`, id);
      }
    }
    // Epoxy.
    const epoxyShots = (pair.epoxy.getShots() ?? []).map((s) => `${s.x},${s.y}:${s.dir}`).sort();
    const epoxyBodies = pair.epoxy
      .getEntities()
      .map((e) => `${e.type}@${e.x},${e.y}${e.type.startsWith(BOT_TYPE_PREFIX) && botFacing ? `:${e.facing ?? e.dir}` : ''}`)
      .sort();
    const terrainB = pair.epoxy.getTerrain();
    const epoxyTerrain: string[] = [];
    for (let y = 0; y < terrainB.length; y++) {
      for (let x = 0; x < terrainB[y].length; x++) {
        const id = epoxyEngineIdOf(terrainB[y][x]);
        if (id !== FLOOR_TERRAIN_ID) addCell(epoxyTerrain, `${x},${y}`, id);
      }
    }
    const itemsB = pair.epoxy.getItems();
    const epoxyItems: string[] = [];
    for (let y = 0; y < itemsB.length; y++) {
      for (let x = 0; x < itemsB[y].length; x++) {
        const id = itemsB[y][x];
        if (id !== null) addCell(epoxyItems, `${x},${y}`, id);
      }
    }
    const playerOf = (p: { x: number; y: number; alive: boolean; deathReasonKey?: string | null }): string => `${p.x},${p.y}${p.alive ? '' : `x:${String(p.deathReasonKey)}`}`;
    return {
      cc3d: { shots: cc3dShots.join(' '), bodies: cc3dBodies.join(' '), terrain: cc3dTerrain.join(' '), items: cc3dItems.join(' '), player: playerOf(a) },
      epoxy: { shots: epoxyShots.join(' '), bodies: epoxyBodies.join(' '), terrain: epoxyTerrain.join(' '), items: epoxyItems.join(' '), player: playerOf(b) }
    };
  };
  for (let tick = 0; tick <= ticks; tick++) {
    if (tick > 0) {
      pair.rig.tick(1);
      pair.epoxy.tick();
    }
    const pressIndex = tick / spacing;
    if (Number.isInteger(pressIndex) && pressIndex < presses.length) {
      pair.rig.press(presses[pressIndex] as Direction);
    }
    // Epoxy takes the press at the tick it is made; CC3D takes it at the next one.
    const epoxyPress = epoxyPressTicks.indexOf(tick);
    if (epoxyPress >= 0) pair.epoxy.attemptPlayerMove(presses[epoxyPress] as Direction);
    frames.push(frame());
  }
  const fields: ReadonlyArray<keyof ShotFrame> = timing.fields ?? ['shots', 'bodies', 'terrain', 'items', 'player'];
  let mismatch: ShotMismatch | null = null;
  for (let tick = 0; tick < frames.length; tick++) {
    if (mode === 'settled' && (tick === 0 || tick % spacing !== spacing - 1)) continue;
    if (mode === 'final' && tick !== frames.length - 1) continue;
    const { cc3d, epoxy } = frames[tick];
    // A press is pending for one tick by default: CC3D takes it at the next tick, Epoxy at once.
    const pending = epoxyPressTicks.some((pressTick) => tick >= pressTick && tick < pressTick + (timing.pendingTicks ?? BOT_FRAME_LAG));
    const stepping = epoxyPressTicks.some((pressTick) => tick >= pressTick && tick < pressTick + STEP_TICKS.normal);
    const differing = fields.filter((field) => cc3d[field] !== epoxy[field] && !(pending && skipPending.includes(field)) && !(stepping && skipStep.includes(field)));
    if (differing.length > 0) {
      mismatch = { tick, fields: differing, cc3d, epoxy };
      break;
    }
  }
  return { pair, frames, mismatch };
}

/** Appends `key:id` to a list kept in reading order of its keys (rows then columns, as the callers walk them). */
function addCell(list: string[], key: string, id: string): void {
  list.push(`${key}:${id}`);
}

/** What one engine shows at one tick of a tick run. */
export interface TickFrame {
  /** The player's cell, `x` once dead, `W` once the level is won. */
  player: string;
  /** Blocks and monsters as `type@x,y`, bots with their facing, sorted. */
  bodies: string;
  /** Every cell that is not plain floor as `x,y:id`. */
  terrain: string;
  /** Every item as `x,y:id`. */
  items: string;
  /** Keys held and the tool belt, oldest first. */
  inventory: string;
  /** Every cell a bot beam covers as `x,y`, sorted. */
  beam: string;
}

export interface TickRun {
  pair: DifferentialPair;
  cc3d: TickFrame[];
  epoxy: TickFrame[];
}

/** A press of a tick run: the direction letter and the tick it is made before, as `E0`. */
const PRESS_PATTERN = /^([NESW])(\d+)$/;

/**
 * Plays both engines tick by tick from a level that still waits for its first step. `presses` is a list such as
 * `E0 S4`: each direction is pressed on both engines before that tick. Frame k of either engine is the state after
 * tick k, so equal lists mean the two agree at every absolute tick.
 */
export function playTicks(scenario: EvidenceScenario, presses: string, ticks: number): TickRun {
  const source = cc3dLevel(scenario.rows, { glyphs: scenario.glyphs });
  const pair = new DifferentialPair(source, convertCc3dLevel(source).level, SEED, false);
  const planned = presses.split(' ').filter(Boolean).map((token) => {
    const match = PRESS_PATTERN.exec(token);
    if (!match) throw new Error(`Unknown press "${token}"`);
    return { dir: match[1] as Direction, tick: Number(match[2]) };
  });
  const cc3d: TickFrame[] = [];
  const epoxy: TickFrame[] = [];
  const cellList = (grid: ReadonlyArray<ReadonlyArray<string | null>>, id: (value: string | null, x: number, y: number) => string | null): string =>
    grid.flatMap((row, y) => row.flatMap((value, x) => {
      const found = id(value, x, y);
      return found === null || found === FLOOR_TERRAIN_ID ? [] : [`${x},${y}:${found}`];
    })).join(' ');
  const beamOf = (cells: ReadonlyArray<{ x: number; y: number }>): string => [...new Set(cells.map((c) => `${c.x},${c.y}`))].sort().join(' ');
  const playerOf = (p: { x: number; y: number; alive: boolean }, won: boolean): string => `${p.x},${p.y}${p.alive ? '' : 'x'}${won ? 'W' : ''}`;
  for (let tick = 0; tick < ticks; tick++) {
    for (const press of planned.filter((q) => q.tick === tick)) {
      pair.rig.press(press.dir);
      pair.epoxy.attemptPlayerMove(press.dir);
    }
    pair.epoxy.holdPlayerDirection?.(null);
    pair.rig.tick(1);
    pair.epoxy.tick();
    const world = (pair.rig.engine as unknown as { sim: { world: World } }).sim.world;
    const kinds = new Map(world.mobs.map((m) => [`${m.x},${m.y}`, m.kind as string]));
    const floating = new Map(world.mobs.filter((m) => m.floating && m.color !== undefined).map((m) => [`${m.x},${m.y}`, m.color as string]));
    const a = pair.rig.player;
    const b = pair.epoxy.getPlayer();
    const terrainA = pair.rig.engine.getTerrain();
    cc3d.push({
      player: playerOf(a, pair.rig.engine.isLevelCompleted()),
      bodies: pair.rig.entities
        .filter((e) => !floating.has(`${e.x},${e.y}`))
        .map((e) => {
          const type = pair.epoxyTypeOf(e);
          const kind = kinds.get(`${e.x},${e.y}`);
          return `${type}@${e.x},${e.y}${kind?.startsWith(CC3D_BOT_KIND_PREFIX) ? `:${e.dir}` : ''}`;
        })
        .sort()
        .join(' '),
      terrain: cellList(terrainA, (value, x, y) => {
        const floatingColor = floating.get(`${x},${y}`);
        if (floatingColor !== undefined) return `${FLOATING_BLOCK_PREFIX}${floatingColor}`;
        const cell = cellAt(world, x, y);
        return epoxyIdOf(value === BOMB_ITEM_ID && cell ? displayTerrainWithoutBomb(cell) : (value as string));
      }),
      items: cellList(pair.rig.engine.getItems(), (value, x, y) => (value === null ? (terrainA[y][x] === BOMB_ITEM_ID ? BOMB_ITEM_ID : null) : (ITEM_ID_MAP[value] ?? value))),
      inventory: `${Object.entries(a.keys).filter(([, n]) => n > 0).sort().join()} ${pair.rig.engine.getToolKinds().map((kind) => EPOXY_TOOL_IDS[kind] ?? kind).join()}`,
      beam: beamOf(pair.rig.engine.getBeamCells())
    });
    epoxy.push({
      player: playerOf(b, pair.epoxy.isLevelCompleted()),
      bodies: pair.epoxy
        .getEntities()
        .map((e) => `${e.type}@${e.x},${e.y}${e.type.startsWith(BOT_TYPE_PREFIX) ? `:${e.facing ?? e.dir}` : ''}`)
        .sort()
        .join(' '),
      terrain: cellList(pair.epoxy.getTerrain(), (value) => epoxyEngineIdOf(value as string)),
      items: cellList(pair.epoxy.getItems(), (value) => value),
      inventory: `${Object.entries(b.keys).filter(([id, n]) => n > 0 && ConfigRegistry.getTile(id).collectible !== 'boot').sort().join()} ${toolBeltOf(b).join()}`,
      beam: beamOf(pair.epoxy.getBeamCells())
    });
  }
  return { pair, cc3d, epoxy };
}

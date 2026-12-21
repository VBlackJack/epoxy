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

import { DIRECTION_VECTORS, ORDERED_DIRECTIONS } from '../../config/constants';
import type { VisualEventKind } from '../PlayEngine';
import type { BeamCell, Direction } from '../types';
import { DeathCause, PLAYER_START_FACING, RANDOM_FORCE_ORDER, SLOWED_UNITS_PER_TICK, UNITS_PER_TICK } from './cc3dConstants';
import { indicesWithLayer, trapTargets } from './cc3dLinks';
import type { Cc3dCell, Cc3dColor, Cc3dItemKind, Cc3dLevel, Cc3dMobKind, Cc3dTerrain } from './model';
import { CC3D_FLOOR_LIKE_KINDS, cellIndex, topTerrain } from './model';

/**
 * The play state of one CC3D level. Plain JSON data (no Set, Map or class), so
 * an undo snapshot is one structuredClone.
 */

export interface Cell {
  x: number;
  y: number;
}

/** What every moving thing has: the player, blocks and (lot C2) monsters. */
export interface Mover {
  /** Logical cell: the destination while a step is in progress (the cell is claimed). */
  x: number;
  y: number;
  dir: Direction;
  /** Units left in the step in progress (see unitsPerTick); 0 at rest. */
  remaining: number;
  /** Length in units of the step in progress. */
  duration: number;
  /** The step in progress was forced (ice, force floor, teleport exit), not chosen. */
  carried: boolean;
  /** The step in progress was chosen by the mover itself (not forced, pushed or released from a clone machine). */
  chose: boolean;
  /** World tick at which the step in progress started (a pushed block starts in the player's turn). */
  startedTick: number;
  /** Direction the floor keeps pushing the mover in (ice slide, corner turn, random force floor). */
  drift: Direction | null;
  /** Direction a teleport sent the mover out in; consumed by its next step. */
  exitDir: Direction | null;
}

export interface MobState extends Mover {
  uid: number;
  kind: Cc3dMobKind;
  color?: Cc3dColor;
  mirror?: string;
  /** A colour block that floats on water as a bridge: it no longer moves. */
  floating: boolean;
  /**
   * Units left before the mob decides a new chosen step (Snappy, Nibble rests). It counts down on every turn of the mob,
   * also during a step of the floor.
   */
  rest: number;
  /** Omni only: it has stood on slime and now leaves slime behind. Clones do not inherit it. */
  slimed?: boolean;
}

export interface PlayerData extends Mover {
  kind: 'player';
  alive: boolean;
  deathKey: string | null;
  keys: Record<Cc3dColor, number>;
  /** Oldest first, at most MAX_TOOLS. */
  tools: Cc3dItemKind[];
  /** The step in progress took the item of its cell as it started (takeOnEntry); absent otherwise. */
  tookOnEntry?: boolean;
}

export type Actor = PlayerData | MobState;

/** Cell indices of every device, in reading order; the kinds present never change during play. */
export interface DeviceIndex {
  plates: number[];
  holdDoors: number[];
  toggleDoors: number[];
  traps: number[];
  trapControls: number[];
  /** For each trap control (same order), the cell index of the trap it works: the next trap after it in reading order, wrapping [P next, U wrap]. */
  trapTargets: number[];
  /** For each trap (same order as `traps`), whether some control works it. */
  workedTraps: boolean[];
  machines: number[];
}

export interface World {
  width: number;
  height: number;
  cells: Cc3dCell[];
  /** Fixed processing order: document order of the level. */
  mobs: MobState[];
  player: PlayerData;
  tick: number;
  steps: number;
  /** FISH still to collect; extra FISH can push it below zero, the display clamps it. */
  fishRemaining: number;
  complete: boolean;
  nextUid: number;
  /** State of the seeded generator (random force floors). */
  rngState: number;
  /** World tick of the player's first chosen step; -1 until then. Nothing else acts before it [P, 10.1 item 0]. */
  playStart: number;
  /** Entries onto random force floors so far, by any mob: the next one goes RANDOM_FORCE_ORDER[counter % 4] [S, 10 item 14]. */
  randomForceCounter: number;
  /** Cell indices whose display changed since the engine last looked; transient. */
  changed: number[];
  /** Device cells, built once. */
  devices: DeviceIndex;
  /** The mob whose logical cell is a cell index, kept in step with every move. Transient: rebuilt by reindexMobs. */
  occupancy: Map<number, MobState>;
  /** Copy-on-write journal of the cells first touched since the last undo snapshot; null when none is kept. Transient. */
  journal: Map<number, Cc3dCell> | null;
  /** Shooters that already fired in this tick: one shot per shooter per tick, which also ends relay loops. */
  firedThisTick: number[];
  /** Laser shots in flight. Transient: rebuilt by reindexMobs. Shots are not in `occupancy`. */
  shots: MobState[];
  /** Cells covered by security-bot beams this tick, for drawing. Transient. */
  beam: BeamCell[];
  /** Counts removed mobs, so a loop over the mob list can tell when one was removed. */
  removals: number;
}

/** What the rules need from the simulation. */
export interface RuleContext {
  readonly world: World;
  emitVisual(kind: VisualEventKind, x: number, y: number, colorKey?: string): void;
  playSfx(id: string): void;
  /** Starts a step of a mob out of a clone machine (normal speed). */
  releaseMob(mob: MobState, dir: Direction): void;
  /** A shot takes its next step: the entry rule of the cell in front, then the move (or it vanishes). */
  stepShot(shot: MobState): void;
  /** A mob tries one chosen step (a yellow golem moved by its control); returns whether it started. */
  stepMob(mob: MobState, dir: Direction): boolean;
  killPlayer(cause: DeathCause): void;
  randomDirection(): Direction;
}

/** Pushable things: the four blocks and the four security bots, which never move by themselves. */
export const BLOCK_KINDS: readonly Cc3dMobKind[] = [
  'block_dirt',
  'block_ice',
  'block_color',
  'reflector',
  'bot_static',
  'bot_cw',
  'bot_ccw',
  'bot_multi'
];

/** A walking thing that kills on contact: not a block, a bot, a shooter or a shot. */
export function isMonsterKind(kind: Cc3dMobKind): boolean {
  return !isBlockKind(kind) && kind !== 'laser_shooter' && kind !== 'shot';
}

/** Mobs that follow their own small rules: a shooter never moves and cannot be pushed, a shot flies. */
export function isInertMob(kind: Cc3dMobKind): boolean {
  return kind === 'laser_shooter' || kind === 'shot';
}

export function isBlockKind(kind: Cc3dMobKind): boolean {
  return BLOCK_KINDS.includes(kind);
}

/** The units of a length given in ticks at normal speed. */
export function stepUnits(ticks: number): number {
  return ticks * UNITS_PER_TICK;
}

/**
 * The units one tick takes from a countdown of the actor. While the player holds the speed orb every mob loses half as
 * much: monsters, the blocks he pushes and blocks on ice or force floors [P]; shots, mobs let out of a clone machine and
 * ice block chains by the same rule, not observed. The player keeps his pace [P]. He holds it from the start of his step
 * onto it, so running steps slow in mid-step [P]. Not observed: whether that is this tick or the next, a pickup while he
 * already walks or slides, losing the orb, the order on a tools gate, a device under the orb, a block pushed off it.
 */
export function unitsPerTick(world: World, actor: Actor): number {
  return actor.kind !== 'player' && world.player.tools.includes('orb_speed') ? SLOWED_UNITS_PER_TICK : UNITS_PER_TICK;
}

/** The ticks a countdown still takes at the speed it runs at now; what is left over takes a whole tick. */
export function ticksLeft(world: World, actor: Actor): number {
  return Math.ceil(actor.remaining / unitsPerTick(world, actor));
}

export function neighbour(cell: Cell, dir: Direction): Cell {
  const v = DIRECTION_VECTORS[dir];
  return { x: cell.x + v.dx, y: cell.y + v.dy };
}

export function turnClockwise(dir: Direction, quarterTurns = 1): Direction {
  const count = ORDERED_DIRECTIONS.length;
  const index = ORDERED_DIRECTIONS.indexOf(dir);
  return ORDERED_DIRECTIONS[(((index + quarterTurns) % count) + count) % count];
}

const HALF_TURN = 2;

export function opposite(dir: Direction): Direction {
  return turnClockwise(dir, HALF_TURN);
}

export function cellAt(world: World, x: number, y: number): Cc3dCell | undefined {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height) return undefined;
  return world.cells[cellIndex(world, x, y)];
}

/** The cell a mover stands on (always inside the grid). */
export function cellOf(world: World, at: Cell): Cc3dCell {
  const cell = cellAt(world, at.x, at.y);
  if (!cell) throw new Error(`CC3D: cell (${at.x}, ${at.y}) is outside the grid`);
  return cell;
}

/**
 * Announces that a cell is about to change: marks it for the display and keeps
 * its first state since the last undo snapshot (copy-on-write). Always call it
 * BEFORE changing the cell, its terrain layers or its item.
 */
export function touch(world: World, at: Cell): void {
  const index = cellIndex(world, at.x, at.y);
  world.changed.push(index);
  if (world.journal && !world.journal.has(index)) world.journal.set(index, structuredClone(world.cells[index]));
}

/** The terrain that acts on whoever is on the cell: the top of the stack. */
export function actingTerrain(cell: Cc3dCell): Cc3dTerrain {
  return topTerrain(cell);
}

/** Removes the top of the stack; plain floor shows when nothing else is left. */
export function removeTop(world: World, at: Cell): void {
  const cell = cellOf(world, at);
  touch(world, at);
  cell.terrain.pop();
  if (cell.terrain.length === 0) cell.terrain.push({ kind: 'floor' });
}

/** Replaces the top of the stack. */
export function replaceTop(world: World, at: Cell, terrain: Cc3dTerrain): void {
  const cell = cellOf(world, at);
  touch(world, at);
  cell.terrain[cell.terrain.length - 1] = terrain;
}

/** The mob whose logical cell is the cell, other than `except`. */
export function mobAt(world: World, at: Cell, except?: Actor): MobState | undefined {
  const found = world.occupancy.get(cellIndex(world, at.x, at.y));
  return found !== undefined && found !== except ? found : undefined;
}

/** True when a floating colour block lies on the cell (water there is a bridge). */
export function hasFloatingBlock(world: World, at: Cell): boolean {
  return world.occupancy.get(cellIndex(world, at.x, at.y))?.floating === true;
}

/** The direction of the next entry onto a random force floor; every entry by any mob counts. */
export function nextRandomForceDirection(world: World): Direction {
  const dir = RANDOM_FORCE_ORDER[world.randomForceCounter % RANDOM_FORCE_ORDER.length];
  world.randomForceCounter += 1;
  return dir;
}

/**
 * An ice block melts: it goes, and the floor under it becomes water [S, 10 item 23]. Only floor-like terrain
 * turns to water; a door or another blocker on top stays.
 */
export function meltIceBlock(world: World, block: MobState): void {
  removeMob(world, block);
  const at: Cell = { x: block.x, y: block.y };
  if (CC3D_FLOOR_LIKE_KINDS.includes(actingTerrain(cellOf(world, at)).kind)) replaceTop(world, at, { kind: 'water' });
}

/** A laser shot in the shooter's cell, facing `dir`; it is not in the occupancy index. */
export function spawnShot(world: World, shooter: Cell, dir: Direction): MobState {
  const shot: MobState = {
    ...newMover(shooter.x, shooter.y, dir),
    uid: world.nextUid++,
    kind: 'shot',
    floating: false,
    rest: 0
  };
  world.mobs.push(shot);
  world.shots.push(shot);
  return shot;
}

/** The shot whose logical cell is the cell, if any. */
export function shotAt(world: World, at: Cell): MobState | undefined {
  return world.shots.find((s) => s.x === at.x && s.y === at.y);
}

/** Adds a copy of a mob at the end of the processing order. */
export function spawnCopy(world: World, template: MobState, dir: Direction): MobState {
  const copy: MobState = {
    ...newMover(template.x, template.y, dir),
    uid: world.nextUid++,
    kind: template.kind,
    color: template.color,
    mirror: template.mirror,
    floating: false,
    rest: 0
  };
  world.mobs.push(copy);
  world.occupancy.set(cellIndex(world, copy.x, copy.y), copy);
  return copy;
}

export function removeMob(world: World, mob: MobState): void {
  const index = world.mobs.indexOf(mob);
  if (index >= 0) world.mobs.splice(index, 1);
  const key = cellIndex(world, mob.x, mob.y);
  if (world.occupancy.get(key) === mob) world.occupancy.delete(key);
  const shot = world.shots.indexOf(mob);
  if (shot >= 0) world.shots.splice(shot, 1);
  world.removals += 1;
}

/** Moves an actor to a cell; every change of a mob's logical cell goes through here. */
export function moveActor(world: World, actor: Actor, x: number, y: number): void {
  if (actor.kind !== 'player' && actor.kind !== 'shot') {
    const from = cellIndex(world, actor.x, actor.y);
    if (world.occupancy.get(from) === actor) world.occupancy.delete(from);
    world.occupancy.set(cellIndex(world, x, y), actor);
  }
  actor.x = x;
  actor.y = y;
}

/** Rebuilds the cell index of the mobs, after a restore. */
export function reindexMobs(world: World): void {
  world.occupancy = new Map();
  world.shots = world.mobs.filter((m) => m.kind === 'shot');
  for (const mob of world.mobs) {
    if (mob.kind === 'shot') continue;
    const key = cellIndex(world, mob.x, mob.y);
    if (!world.occupancy.has(key)) world.occupancy.set(key, mob);
  }
}

function buildDeviceIndex(cells: Cc3dCell[]): DeviceIndex {
  const traps = indicesWithLayer(cells, 'trap');
  const trapControls = indicesWithLayer(cells, 'trap_control');
  // A trap control works the next trap after it in reading order, wrapping from the last cell to the first.
  const targets = trapTargets(trapControls, traps);
  return {
    plates: indicesWithLayer(cells, 'plate'),
    holdDoors: indicesWithLayer(cells, 'hold_door'),
    toggleDoors: indicesWithLayer(cells, 'toggle_door'),
    traps,
    trapControls,
    trapTargets: targets,
    workedTraps: traps.map((trap) => targets.includes(trap)),
    machines: indicesWithLayer(cells, 'clone_machine')
  };
}

export function isPlayerAt(world: World, at: Cell): boolean {
  const p = world.player;
  return p.alive && !world.complete && p.x === at.x && p.y === at.y;
}

function newMover(x: number, y: number, dir: Direction): Mover {
  return { x, y, dir, remaining: 0, duration: 0, startedTick: -1, carried: false, chose: false, drift: null, exitDir: null };
}

/** Builds the starting world of a level. The level itself is never modified. */
export function buildWorld(level: Cc3dLevel, seed: number): World {
  const cells = structuredClone(level.cells);
  const fish = cells.filter((c) => c.item?.kind === 'fish').length;
  const mobs: MobState[] = level.mobs.map((m, i) => ({
    ...newMover(m.x, m.y, m.dir),
    uid: i + 1,
    kind: m.kind,
    color: m.color,
    mirror: m.mirror,
    floating: false,
    rest: 0,
    // An Omni that starts on slime has stood on it already [U, 07 section 7.9 item 3].
    ...(m.kind === 'omni' && topTerrain(level.cells[cellIndex(level, m.x, m.y)]).kind === 'slime' ? { slimed: true } : {})
  }));
  const world: World = {
    width: level.width,
    height: level.height,
    cells,
    mobs,
    player: {
      ...newMover(level.player.x, level.player.y, level.player.dir ?? PLAYER_START_FACING),
      kind: 'player',
      alive: true,
      deathKey: null,
      keys: { red: 0, green: 0, blue: 0, yellow: 0 },
      tools: []
    },
    tick: 0,
    steps: 0,
    fishRemaining: fish,
    complete: false,
    nextUid: mobs.length + 1,
    rngState: seed >>> 0,
    playStart: -1,
    randomForceCounter: 0,
    changed: [],
    devices: buildDeviceIndex(cells),
    occupancy: new Map(),
    journal: null,
    firedThisTick: [],
    shots: [],
    beam: [],
    removals: 0
  };
  // The template standing on a clone machine faces the machine's direction [S, 10 item 10].
  for (const mob of mobs) {
    const machine = cells[mob.y * level.width + mob.x].terrain.find((t) => t.kind === 'clone_machine');
    if (machine?.dir) mob.dir = machine.dir;
  }
  reindexMobs(world);
  return world;
}

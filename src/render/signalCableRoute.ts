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

/**
 * Routes the signal wires of a level as cables lying on the floor. Pure: no canvas, no randomness.
 *
 * A cable runs on a half-cell lattice: node (2x+1, 2y+1) is the centre of cell (x, y), an even coordinate lies on a cell
 * border. The routes come from the starting map only, so a cable never moves while a level is played. A net is one output
 * of one source cell; only the links of a net share a trunk.
 */

import { ConfigRegistry } from '../config/ConfigRegistry';
import { DIRECTION_VECTORS, ORDERED_DIRECTIONS } from '../config/constants';
import { FLOOR_TILE_ID, reflectOnMirror } from '../core/coreConstants';
import { parseSignalPort } from '../core/signalPorts';
import type { CompiledLevel, Direction, GridPoint, SignalLink, TileDefinition } from '../core/types';

/** A node of the half-cell lattice. */
export interface CablePoint {
  readonly x: number;
  readonly y: number;
}

export interface CableRoute {
  readonly link: SignalLink;
  /** Corners only; the first is the source centre, the last the target centre. */
  readonly points: readonly CablePoint[];
  /** Where this cable bridges the cable of an earlier link. */
  readonly hops: readonly CablePoint[];
  /** Where this cable leaves the trunk it shares with an earlier link of its net. */
  readonly branches: readonly CablePoint[];
  /** Source and target are neighbour cells. */
  readonly adjacent: boolean;
  /** The cable enters a coloured gate from above: its chevron stays off the symbol, on the cell border. */
  readonly tipOnBorder?: boolean;
  /** Cells where the cable has to run along a laser beam of the starting map, to be shown above it. */
  readonly beamed?: readonly GridPoint[];
}

export interface CableLayout {
  /** Same order as the links; an undefined entry keeps the straight arrow. */
  readonly routes: readonly (CableRoute | undefined)[];
  /** Work spent to lay the level out, counted in search states. */
  readonly expanded: number;
}

/** A level with more links keeps the straight arrows. */
export const CABLE_MAX_LINKS = 64;
/**
 * The work allowed to lay a level out, in search states. A level that cannot route every link once within it keeps the
 * straight arrows; one that only runs short while rerouting keeps the routes of the first pass.
 */
export const CABLE_MAX_EXPANDED = 75_000;
/** Nodes of laid cables read to see what is occupied, for the price of one search state. */
const OCCUPANCY_NODES_PER_STATE = 16;
/** Cells the search may leave the box of a link by. */
const SEARCH_MARGIN_CELLS = 8;
/** Times every link is routed again once all the others lie on the floor. */
const REROUTE_PASSES = 1;

/** Cost of crossing one whole cell, by what the cell starts the level with. */
const COST_FLOOR = 1;
const COST_ITEM = 2.5;
const COST_BLOCK = 3.5;
/** A block that carries a sign (a mirror, arrows): a cable over it muddles the sign. */
const COST_SIGNED_BLOCK = 9;
/** A creature hides the cable and reads as its source. */
const COST_CREATURE = 11;
/** Where a player starts: the cable is read before the first step, so it should not hide a corner there. */
const COST_START = 12;
/** The first thing a player looks for, and well above a wall so the way round is taken. */
const COST_EXIT = 40;
const COST_CONVEYOR = 6;
/** Added to a half step along the axis of a conveyor, which would cover its arrows. */
const COST_ALONG_CONVEYOR = 5;
/** Added to a half step along a laser beam, which is painted over the floor and would swallow the cable. */
const COST_ALONG_BEAM = 120;
/** Turning under a block or under the player hides the corner. */
const COST_COVERED_TURN = 16;
/** Entering a coloured gate from above brings the chevron next to its symbol. */
const COST_NORTH_ENTRY = 8;
const COST_SPECIAL = 4;
const COST_WALL = 5;
/** Added to a half step that runs along a border, so a cable prefers the middle of a floor lane. */
const COST_BORDER = 0.2;
/** Added on the outer edge of the map, where the canvas cuts a cable in half: a last resort. */
const COST_EDGE = 6;
const COST_TURN = 2.5;
/** Turning on the border of an end cell hides the corner under the stud or the chevron. */
const COST_END_TURN = 1;
/** Two corners half a cell apart read as a zigzag. */
const COST_JOG = 1.5;
/** A right angle crossing of another net. */
const COST_CROSSING = 4;
/** Meeting the own net again after leaving its trunk would look like a loop. */
const COST_REJOIN = 6;
/**
 * The near bans: a way shared by two nets (or two input ports), the centre of a device that is not an end, the node of the
 * stud or chevron of another cable, and the north border of a coloured gate, which carries its symbol.
 */
const COST_FORBIDDEN = 400;
/** A corner on the way of another net. */
const COST_FOREIGN_CORNER = 100;
/** Share of the step cost paid while still following the trunk of the own net. */
const TRUNK_FACTOR = 0.3;

/**
 * The cheapest half step of a lane, centre and border nodes in turn: with the slack it never overrates what is left.
 */
const ESTIMATE_PER_STEP = 0.55;
const ESTIMATE_SLACK = 0.05;

/** East, south, west, north; even directions are horizontal. */
const STEPS: readonly CablePoint[] = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
const DIRECTIONS = STEPS.length;
/**
 * A search state is a node, the direction it was entered by, whether that step followed a corner or the source (FRESH), and
 * whether it is still on the trunk (ON_TRUNK).
 */
const ON_TRUNK = 1;
const FRESH = 2;
const FLAG_STATES = 4;
const STATES_PER_NODE = DIRECTIONS * FLAG_STATES;
const HORIZONTAL = 1;
const VERTICAL = 2;

interface Ground {
  readonly width: number;
  readonly height: number;
  /** Lattice columns and rows. */
  readonly columns: number;
  readonly rows: number;
  /** Cost of each cell, by cell index. */
  readonly costs: readonly number[];
  /** Cells whose centre is closed: the ends of the links and every other active object. */
  readonly devices: ReadonlySet<number>;
  /** North border nodes of the coloured gates. */
  readonly stripes: ReadonlySet<number>;
  /** Extra cost of a half step, by way key: along a conveyor or along a beam. */
  readonly lanes: ReadonlyMap<number, number>;
  /** The ways a beam of the starting map runs along. */
  readonly beamWays: ReadonlySet<number>;
  /** Cells whose floor is under a block or under the player at the start. */
  readonly covered: ReadonlySet<number>;
}

/** A link with its place on the lattice. */
interface Wire {
  readonly link: SignalLink;
  readonly net: string;
  readonly inPort: number;
  readonly start: number;
  readonly goal: number;
}

/** What the other cables occupy, seen from one net. */
interface Occupancy {
  /** Undirected ways (see wayKey) used by another net. */
  readonly foreignWays: Set<number>;
  /** Axes another net runs along through a node. */
  readonly foreignAxes: Map<number, number>;
  readonly foreignCorners: Set<number>;
  /** Directed ways of the own net, as node * 4 + direction. */
  readonly trunk: Set<number>;
  readonly ownNodes: Set<number>;
  /** Nodes of the studs and chevrons of the other nets. */
  readonly foreignMarks: Set<number>;
  /** Nodes of the chevrons of the own net's links into other targets. */
  readonly siblingMarks: Set<number>;
  /** Nodes run over by the own net's links into other targets. */
  readonly passing: Set<number>;
  /** Sides of the target taken by a link into another input port, as directions of arrival. */
  readonly takenSides: Set<number>;
}

interface Budget {
  expanded: number;
  readonly limit: number;
}

const isGate = (tile: TileDefinition): boolean => tile.holdDoorOpen !== undefined || tile.laserGateOpen !== undefined;

function cellCost(level: CompiledLevel, x: number, y: number): number {
  const id = level.terrain[y][x];
  if (id !== FLOOR_TILE_ID) {
    const tile = ConfigRegistry.getTile(id);
    if (tile.isLevelExit) return COST_EXIT;
    if (tile.forceDirection !== undefined) return COST_CONVEYOR;
    const wall = tile.category === 'terrain' && !tile.passableByPlayer && !tile.passableByBlock && !tile.requiresAllChips;
    return wall ? COST_WALL : COST_SPECIAL;
  }
  return level.items[y]?.[x] ? COST_ITEM : COST_FLOOR;
}

/** The ways along the centre line of a cell, on one axis: from its border to its centre and on to the other border. */
function centreWays(columns: number, x: number, y: number, horizontal: boolean): number[] {
  const centre = (y * 2 + 1) * columns + x * 2 + 1;
  const stride = horizontal ? 1 : columns;
  return [wayKey(centre - stride, centre), wayKey(centre, centre + stride)];
}

/** The ways the beams of the starting map run along, from each emitter up to what stops its beam. */
function startingBeams(level: CompiledLevel, width: number, height: number): Set<number> {
  const columns = width * 2 + 1;
  const ways = new Set<number>();
  const blocks = new Map(
    level.entities
      .filter((entity) => ConfigRegistry.getEntityDef(entity.type)?.kind === 'block')
      .map((entity) => [entity.y * width + entity.x, ConfigRegistry.getEntityDef(entity.type)!])
  );
  const mark = (x: number, y: number, dir: Direction): void => {
    for (const way of centreWays(columns, x, y, dir === 'E' || dir === 'W')) ways.add(way);
  };
  for (let sy = 0; sy < height; sy++) {
    for (let sx = 0; sx < width; sx++) {
      let dir = ConfigRegistry.getTile(level.terrain[sy][sx]).laserEmitter;
      if (dir === undefined) continue;
      let x = sx;
      let y = sy;
      const visited = new Set<number>();
      for (;;) {
        x += DIRECTION_VECTORS[dir].dx;
        y += DIRECTION_VECTORS[dir].dy;
        if (x < 0 || y < 0 || x >= width || y >= height) break;
        const tile = ConfigRegistry.getTile(level.terrain[y][x]);
        if (tile.laserReceiverGroup !== undefined || tile.laserTransparent !== true) break;
        const block = blocks.get(y * width + x);
        const turned: Direction | null =
          block?.mirrorAxis === undefined ? null : reflectOnMirror(block.mirrorAxis, block.mirrorFrontCorner, dir);
        if (block !== undefined && turned === null) break;
        const visit = (y * width + x) * ORDERED_DIRECTIONS.length + ORDERED_DIRECTIONS.indexOf(dir);
        if (visited.has(visit)) break;
        visited.add(visit);
        mark(x, y, dir);
        if (turned !== null) {
          dir = turned;
          mark(x, y, dir);
        }
      }
    }
  }
  return ways;
}

function surveyGround(level: CompiledLevel, links: readonly SignalLink[]): Ground {
  const height = level.terrain.length;
  const width = level.terrain[0]?.length ?? 0;
  const columns = width * 2 + 1;
  const costs: number[] = [];
  const devices = new Set<number>();
  const stripes = new Set<number>();
  const lanes = new Map<number, number>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = ConfigRegistry.getTile(level.terrain[y][x]);
      costs.push(cellCost(level, x, y));
      // Rails are track on the ground, not an object to keep off.
      if (tile.category === 'mechanisms' && tile.railSides === undefined) {
        devices.add(y * width + x);
        costs[y * width + x] = COST_FLOOR;
      }
      if (isGate(tile)) stripes.add(y * 2 * columns + x * 2 + 1);
      const push = tile.forceDirection;
      if (push !== undefined) {
        // A random conveyor has no axis of its own: both are covered.
        const axes = push === 'RANDOM' ? [true, false] : [push === 'E' || push === 'W'];
        for (const way of axes.flatMap((horizontal) => centreWays(columns, x, y, horizontal))) lanes.set(way, COST_ALONG_CONVEYOR);
      }
    }
  }
  const covered = new Set<number>();
  const occupy = ({ x, y }: { x: number; y: number }, cost: number, hides: boolean): void => {
    const cell = y * width + x;
    if (x < 0 || x >= width || cell < 0 || cell >= costs.length) return;
    costs[cell] = Math.max(costs[cell], cost);
    if (hides) covered.add(cell);
  };
  for (const entity of level.entities) {
    const definition = ConfigRegistry.getEntityDef(entity.type);
    const block = definition?.kind === 'block';
    const signed = definition?.mirrorAxis !== undefined || definition?.pushArrows !== undefined;
    occupy(entity, block ? (signed ? COST_SIGNED_BLOCK : COST_BLOCK) : COST_CREATURE, block);
  }
  for (const player of [level.playerStart, ...(level.extraPlayers ?? [])]) occupy(player, COST_START, true);
  for (const link of links) {
    for (const cell of [link.fromY * width + link.fromX, link.toY * width + link.toX]) {
      devices.add(cell);
      // Running along the border of a device is free; only its centre is closed.
      costs[cell] = COST_FLOOR;
    }
  }
  const beamWays = startingBeams(level, width, height);
  for (const way of beamWays) lanes.set(way, COST_ALONG_BEAM);
  return { width, height, columns, rows: height * 2 + 1, costs, devices, stripes, lanes, beamWays, covered };
}

/** The cost of a node: a centre takes its cell, a border node the mean of the cells that meet there. */
function nodeCosts(ground: Ground): number[] {
  const result: number[] = [];
  for (let y = 0; y < ground.rows; y++) {
    for (let x = 0; x < ground.columns; x++) {
      let sum = 0;
      let count = 0;
      for (let cy = Math.floor((y - 1) / 2); cy <= Math.floor(y / 2); cy++) {
        for (let cx = Math.floor((x - 1) / 2); cx <= Math.floor(x / 2); cx++) {
          const outside = cx < 0 || cy < 0 || cx >= ground.width || cy >= ground.height;
          sum += outside ? COST_WALL : ground.costs[cy * ground.width + cx];
          count++;
        }
      }
      const centre = x % 2 === 1 && y % 2 === 1;
      const edge = x === 0 || y === 0 || x === ground.columns - 1 || y === ground.rows - 1;
      result.push(sum / count + (centre ? 0 : COST_BORDER) + (edge ? COST_EDGE : 0));
    }
  }
  return result;
}

const axisOf = (direction: number): number => (direction % 2 === 0 ? HORIZONTAL : VERTICAL);

function directionBetween(from: number, to: number): number {
  const delta = to - from;
  if (delta === 1) return 0;
  if (delta === -1) return 2;
  return delta > 0 ? 1 : 3;
}

/** The key of the way between two neighbour nodes, whatever the direction of travel. */
function wayKey(a: number, b: number): number {
  return Math.min(a, b) * 2 + (Math.abs(a - b) === 1 ? 0 : 1);
}

function occupancyFor(wires: readonly Wire[], paths: readonly (number[] | undefined)[], index: number): Occupancy {
  const occupancy: Occupancy = {
    foreignWays: new Set(),
    foreignAxes: new Map(),
    foreignCorners: new Set(),
    trunk: new Set(),
    ownNodes: new Set(),
    foreignMarks: new Set(),
    siblingMarks: new Set(),
    passing: new Set(),
    takenSides: new Set()
  };
  const wire = wires[index];
  paths.forEach((path, other) => {
    if (other === index || path === undefined) return;
    const own = wires[other].net === wire.net;
    if (!own) {
      occupancy.foreignMarks.add(path[1]);
      occupancy.foreignMarks.add(path[path.length - 2]);
    } else if (wires[other].goal !== wire.goal) {
      occupancy.siblingMarks.add(path[path.length - 2]);
      for (const node of path) occupancy.passing.add(node);
    }
    for (let i = 0; i < path.length; i++) {
      const node = path[i];
      if (own) occupancy.ownNodes.add(node);
      if (i === 0) continue;
      const previous = path[i - 1];
      const direction = directionBetween(previous, node);
      if (own) {
        occupancy.trunk.add(previous * DIRECTIONS + direction);
        continue;
      }
      occupancy.foreignWays.add(wayKey(previous, node));
      for (const end of [previous, node]) {
        occupancy.foreignAxes.set(end, (occupancy.foreignAxes.get(end) ?? 0) | axisOf(direction));
      }
      if (i + 1 < path.length && directionBetween(node, path[i + 1]) !== direction) occupancy.foreignCorners.add(node);
    }
    if (wires[other].goal === wire.goal && wires[other].inPort !== wire.inPort) {
      occupancy.takenSides.add(directionBetween(path[path.length - 2], wire.goal));
    }
  });
  return occupancy;
}

/** What reading the laid cables costs a search, in search states. */
const occupancyWork = (paths: readonly (number[] | undefined)[]): number =>
  Math.floor(paths.reduce((nodes, path) => nodes + (path?.length ?? 0), 0) / OCCUPANCY_NODES_PER_STATE);

/**
 * Lays every wire in turn, then each again with all the others on the floor. Undefined when the budget does not cover
 * the first pass; when it runs out later, the first pass stands whole.
 */
function layPaths(
  ground: Ground,
  costs: readonly number[],
  wires: readonly Wire[],
  order: readonly number[],
  budget: Budget
): (number[] | undefined)[] | undefined {
  const paths: (number[] | undefined)[] = wires.map(() => undefined);
  const scratch = new Scratch(ground.columns * ground.rows * STATES_PER_NODE);
  let first: (number[] | undefined)[] | undefined;
  for (let pass = 0; pass <= REROUTE_PASSES; pass++) {
    for (const i of order) {
      budget.expanded += occupancyWork(paths);
      if (budget.expanded > budget.limit) return first;
      paths[i] = search(ground, costs, wires[i], occupancyFor(wires, paths, i), budget, scratch);
      if (budget.expanded > budget.limit) return first;
    }
    first ??= paths.slice();
  }
  return paths;
}

/** A binary min heap of states by priority, oldest first among equals. */
class Frontier {
  private readonly entries: { priority: number; order: number; state: number; cost: number }[] = [];
  private pushed = 0;

  public push(priority: number, state: number, cost: number): void {
    const entry = { priority, order: this.pushed++, state, cost };
    let at = this.entries.length;
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (this.precedes(this.entries[parent], entry)) break;
      this.entries[at] = this.entries[parent];
      at = parent;
    }
    this.entries[at] = entry;
  }

  public pop(): { state: number; cost: number } | undefined {
    const top = this.entries[0];
    const last = this.entries.pop();
    if (top === undefined || last === undefined || this.entries.length === 0) return top;
    let at = 0;
    for (;;) {
      let child = at * 2 + 1;
      if (child >= this.entries.length) break;
      if (child + 1 < this.entries.length && this.precedes(this.entries[child + 1], this.entries[child])) child++;
      if (this.precedes(last, this.entries[child])) break;
      this.entries[at] = this.entries[child];
      at = child;
    }
    this.entries[at] = last;
    return top;
  }

  private precedes(a: { priority: number; order: number }, b: { priority: number; order: number }): boolean {
    return a.priority < b.priority || (a.priority === b.priority && a.order < b.order);
  }
}

/** The costs and predecessors of the search states, reused from one search to the next. */
class Scratch {
  private readonly best: Float64Array;
  private readonly previous: Int32Array;
  private readonly seen: Int32Array;
  private generation = 0;

  public constructor(states: number) {
    this.best = new Float64Array(states);
    this.previous = new Int32Array(states);
    this.seen = new Int32Array(states);
  }

  public reset(): void {
    this.generation++;
  }

  public costOf(state: number): number {
    return this.seen[state] === this.generation ? this.best[state] : Infinity;
  }

  /** The state before; -1 at the start of a path. */
  public before(state: number): number {
    return this.previous[state];
  }

  public set(state: number, cost: number, previous: number): void {
    this.seen[state] = this.generation;
    this.best[state] = cost;
    this.previous[state] = previous;
  }
}

/** The cheapest way of one wire as lattice nodes; undefined when there is none or the budget is spent. */
function search(
  ground: Ground,
  costs: readonly number[],
  wire: Wire,
  taken: Occupancy,
  budget: Budget,
  scratch: Scratch
): number[] | undefined {
  const { columns } = ground;
  const { start, goal, link } = wire;
  const margin = SEARCH_MARGIN_CELLS * 2;
  const minX = Math.max(0, Math.min(link.fromX, link.toX) * 2 + 1 - margin);
  const maxX = Math.min(columns - 1, Math.max(link.fromX, link.toX) * 2 + 1 + margin);
  const minY = Math.max(0, Math.min(link.fromY, link.toY) * 2 + 1 - margin);
  const maxY = Math.min(ground.rows - 1, Math.max(link.fromY, link.toY) * 2 + 1 + margin);
  // A trunk is cheaper to follow and may turn for free, so the estimate shrinks with one.
  const trunked = taken.trunk.size > 0;
  const perStep = ESTIMATE_PER_STEP * (trunked ? TRUNK_FACTOR : 1);
  const remaining = (node: number): number => {
    const dx = Math.abs((node % columns) - (goal % columns));
    const dy = Math.abs(Math.floor(node / columns) - Math.floor(goal / columns));
    const turn = !trunked && dx > 0 && dy > 0 ? COST_TURN : 0;
    return Math.max(0, (dx + dy) * perStep - ESTIMATE_SLACK) + turn;
  };
  const nextTo = (node: number, end: number): boolean =>
    Math.abs((node % columns) - (end % columns)) + Math.abs(Math.floor(node / columns) - Math.floor(end / columns)) === 1;
  const cellAt = (x: number, y: number): number => ((y - 1) / 2) * ground.width + (x - 1) / 2;

  scratch.reset();
  const frontier = new Frontier();
  for (let direction = 0; direction < DIRECTIONS; direction++) {
    const state = start * STATES_PER_NODE + direction * FLAG_STATES + ON_TRUNK;
    scratch.set(state, 0, -1);
    frontier.push(remaining(start), state, 0);
  }

  for (let entry = frontier.pop(); entry !== undefined; entry = frontier.pop()) {
    const { state, cost } = entry;
    if (cost > scratch.costOf(state)) continue;
    const node = Math.floor(state / STATES_PER_NODE);
    const heading = Math.floor((state % STATES_PER_NODE) / FLAG_STATES);
    const onTrunk = (state & ON_TRUNK) !== 0;
    const fresh = (state & FRESH) !== 0;
    if (node === goal) {
      const path: number[] = [];
      for (let at = state; at >= 0; at = scratch.before(at)) path.push(Math.floor(at / STATES_PER_NODE));
      return path.reverse();
    }
    if (++budget.expanded > budget.limit) return undefined;

    for (let direction = 0; direction < DIRECTIONS; direction++) {
      const turning = node !== start && direction !== heading;
      if (turning && direction % 2 === heading % 2) continue;
      const x = (node % columns) + STEPS[direction].x;
      const y = Math.floor(node / columns) + STEPS[direction].y;
      if (x < minX || y < minY || x > maxX || y > maxY) continue;
      const next = y * columns + x;
      // The last half cell runs straight into the target, so the chevron points at it.
      if (next === goal && turning) continue;

      const follows = onTrunk && taken.trunk.has(node * DIRECTIONS + direction);
      const way = wayKey(node, next);
      let step = costs[next] * 0.5 * (follows ? TRUNK_FACTOR : 1) + (ground.lanes.get(way) ?? 0);
      if (turning) {
        if (!(follows && taken.trunk.has((node - STEPS[heading].y * columns - STEPS[heading].x) * DIRECTIONS + heading))) {
          step += COST_TURN + (nextTo(node, start) || nextTo(node, goal) ? COST_END_TURN : 0) + (fresh ? COST_JOG : 0);
        }
        if (taken.foreignAxes.has(node)) step += COST_FOREIGN_CORNER;
        const column = node % columns;
        const row = Math.floor(node / columns);
        if (column % 2 === 1 && row % 2 === 1 && ground.covered.has(cellAt(column, row))) step += COST_COVERED_TURN;
      }
      if (taken.foreignWays.has(way)) step += COST_FORBIDDEN;
      if (next !== goal) {
        if (x % 2 === 1 && y % 2 === 1 && ground.devices.has(cellAt(x, y))) step += COST_FORBIDDEN;
        if (ground.stripes.has(next)) {
          const fromAbove = next === goal - columns && STEPS[direction].y === 1;
          // A neighbour just above has no better side: its cable stays straight.
          step += fromAbove ? (node === start ? 0 : COST_NORTH_ENTRY) : COST_FORBIDDEN;
        }
        if (taken.foreignCorners.has(next)) step += COST_FOREIGN_CORNER;
        else if (taken.foreignAxes.has(next)) step += COST_CROSSING;
        // No cable crosses a stud or a chevron, and none arrives where it would be crossed itself.
        if (taken.foreignMarks.has(next) || (taken.foreignAxes.has(next) && (nextTo(next, start) || nextTo(next, goal)))) {
          step += COST_FORBIDDEN;
        }
        // A net neither carries on under the chevron of one of its links nor puts a chevron on its own way.
        if (taken.siblingMarks.has(next) || (taken.passing.has(next) && nextTo(next, goal))) step += COST_FORBIDDEN;
        if (!follows && taken.ownNodes.has(next)) step += COST_REJOIN;
      } else if (taken.takenSides.has(direction)) {
        step += COST_FORBIDDEN;
      }

      const total = cost + step;
      const flags = (follows ? ON_TRUNK : 0) | (turning || node === start ? FRESH : 0);
      const following = next * STATES_PER_NODE + direction * FLAG_STATES + flags;
      if (total < scratch.costOf(following)) {
        scratch.set(following, total, state);
        frontier.push(total + remaining(next), following, total);
      }
    }
  }
  return undefined;
}

function toWire(ground: Ground, link: SignalLink): Wire | undefined {
  const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < ground.width && y < ground.height;
  if (!inside(link.fromX, link.fromY) || !inside(link.toX, link.toY)) return undefined;
  if (link.fromX === link.toX && link.fromY === link.toY) return undefined;
  const port = parseSignalPort(link.port);
  return {
    link,
    net: `${link.fromX},${link.fromY},${port.out ?? 0}`,
    inPort: port.in ?? 0,
    start: (link.fromY * 2 + 1) * ground.columns + link.fromX * 2 + 1,
    goal: (link.toY * 2 + 1) * ground.columns + link.toX * 2 + 1
  };
}

/** Turns the node paths into routes, in link order: a later cable bridges and branches off the earlier ones. */
function describe(ground: Ground, wires: readonly (Wire | undefined)[], paths: readonly (number[] | undefined)[]): (CableRoute | undefined)[] {
  const point = (node: number): CablePoint => ({ x: node % ground.columns, y: Math.floor(node / ground.columns) });
  const trunks = new Map<string, Set<number>>();
  /** The nets running straight through a node, by node and axis. */
  const straight = new Map<number, Set<string>>();
  return paths.map((path, index) => {
    const wire = wires[index];
    if (path === undefined || wire === undefined) return undefined;
    const headings = path.slice(1).map((node, i) => directionBetween(path[i], node));
    const points = path.filter((_, i) => i === 0 || i === path.length - 1 || headings[i - 1] !== headings[i]).map(point);

    const trunk = trunks.get(wire.net) ?? new Set<number>();
    trunks.set(wire.net, trunk);
    let shared = 0;
    while (shared < headings.length && trunk.has(path[shared] * DIRECTIONS + headings[shared])) shared++;
    const branches = shared > 0 && shared < headings.length ? [point(path[shared])] : [];
    headings.forEach((heading, i) => trunk.add(path[i] * DIRECTIONS + heading));

    const hops: CablePoint[] = [];
    for (let i = 1; i < path.length - 1; i++) {
      if (headings[i - 1] !== headings[i]) continue;
      const axis = axisOf(headings[i]);
      const under = straight.get(path[i] * 4 + (axis ^ (HORIZONTAL | VERTICAL)));
      if (under !== undefined && [...under].some((net) => net !== wire.net)) hops.push(point(path[i]));
      const key = path[i] * 4 + axis;
      straight.set(key, (straight.get(key) ?? new Set<string>()).add(wire.net));
    }

    const { link } = wire;
    // A neighbour reached the long way round is drawn like any other cable, with its stud.
    const adjacent = points.length === 2 && Math.abs(link.toX - link.fromX) + Math.abs(link.toY - link.fromY) === 1;
    const goal = path[path.length - 1];
    const tipOnBorder = ground.stripes.has(goal - ground.columns) && headings[headings.length - 1] === 1;
    const beamed = new Map<string, GridPoint>();
    for (let i = 1; i < path.length; i++) {
      if (!ground.beamWays.has(wayKey(path[i - 1], path[i]))) continue;
      const a = point(path[i - 1]);
      const b = point(path[i]);
      const cell = { x: Math.floor((a.x + b.x) / 4), y: Math.floor((a.y + b.y) / 4) };
      beamed.set(`${cell.x},${cell.y}`, cell);
    }
    return {
      link,
      points,
      hops,
      branches,
      adjacent,
      ...(tipOnBorder ? { tipOnBorder } : {}),
      ...(beamed.size > 0 ? { beamed: [...beamed.values()] } : {})
    };
  });
}

/** Lays the cables of a level out; undefined when the whole level keeps the straight arrows. */
export function layoutSignalCables(
  level: CompiledLevel,
  links: readonly SignalLink[],
  maxExpanded: number = CABLE_MAX_EXPANDED
): CableLayout | undefined {
  if (links.length > CABLE_MAX_LINKS) return undefined;
  const ground = surveyGround(level, links);
  const costs = nodeCosts(ground);
  const all = links.map((link) => toWire(ground, link));
  // Wires in line with their target first, then the short ones: they take the direct way and the others go round.
  const bent = ({ fromX, fromY, toX, toY }: SignalLink): number => Number(fromX !== toX && fromY !== toY);
  const length = ({ fromX, fromY, toX, toY }: SignalLink): number => Math.abs(toX - fromX) + Math.abs(toY - fromY);
  const wires = all.filter((wire): wire is Wire => wire !== undefined);
  const order = wires
    .map((_, i) => i)
    .sort((a, b) => bent(wires[a].link) - bent(wires[b].link) || length(wires[a].link) - length(wires[b].link) || a - b);

  const budget: Budget = { expanded: 0, limit: maxExpanded };
  const paths = layPaths(ground, costs, wires, order, budget);
  if (paths === undefined) return undefined;
  const byWire = new Map(wires.map((wire, i) => [wire, paths[i]]));
  const inLinkOrder = all.map((wire) => (wire === undefined ? undefined : byWire.get(wire)));
  return { routes: describe(ground, all, inLinkOrder), expanded: budget.expanded };
}

const cache = new WeakMap<CompiledLevel, { readonly layout: CableLayout | undefined }>();

/** The layout of a level, computed once per level object: the links of a level never change while it is played. */
export function signalCablesOf(level: CompiledLevel, links: readonly SignalLink[]): CableLayout | undefined {
  let entry = cache.get(level);
  if (entry === undefined) {
    entry = { layout: layoutSignalCables(level, links) };
    cache.set(level, entry);
  }
  return entry.layout;
}

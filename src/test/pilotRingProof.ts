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

import { GameEngine } from '../core/GameEngine';
import { Direction, RuntimeEntity, UndoSnapshot } from '../core/types';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { DIRECTION_VECTORS } from '../config/constants';
import { OPPOSITE_DIRECTION } from '../core/coreConstants';
import { cellEdgeMask, isEdgeBlockedAt } from '../core/EdgeRules';
import { FINE_WAIT_ACTION, SearchAction, searchActions, searchStateKey } from './pilotSearch';
import { WAIT_ACTION } from '../generator/PieceSolver';

/** Ticks one action may take to settle, as PieceSolver.settle. */
const MAX_SETTLE_TICKS = 400;
/** Initial capacity of the reverse-edge arrays (doubled whenever full). */
const INITIAL_EDGE_CAPACITY = 1 << 20;
/** The array grows by this factor when full. */
const EDGE_GROWTH_FACTOR = 2;

/** Whether a block could enter the next cell, with the engine's own rules (copied from pilotHazardScan, which stays untouched). */
function blockCanEnter(engine: GameEngine, block: RuntimeEntity, dir: Direction): boolean {
  const vec = DIRECTION_VECTORS[dir];
  const x = block.x + vec.dx;
  const y = block.y + vec.dy;
  const terrain = engine.getTerrain();
  if (y < 0 || y >= terrain.length || x < 0 || x >= terrain[0].length) return false;
  if (isEdgeBlockedAt(terrain, cellEdgeMask(engine.getLevel()), block.x, block.y, x, y, dir)) return false;
  const tile = ConfigRegistry.getTile(terrain[y][x]);
  if (!tile.passableByBlock) return false;
  if (tile.hazard && ConfigRegistry.getEntityDef(block.type)?.refusesHazards?.includes(tile.hazard)) return false;
  return !engine.getEntities().some((e) => e.x === x && e.y === y);
}

/** Whether a sliding block about to act this tick will reverse its slide (same rule as pilotHazardScan). */
function willBounce(engine: GameEngine, block: RuntimeEntity): boolean {
  if (block.kind !== 'block' || !block.isSliding || block.cooldownTicks > 0) return false;
  const tile = ConfigRegistry.getTile(engine.getTerrain()[block.y][block.x]);
  if (tile.slideType !== 'ice') return false;
  if (blockCanEnter(engine, block, block.dir)) return false;
  const opposite = OPPOSITE_DIRECTION[block.dir];
  return blockCanEnter(engine, block, tile.cc3dCornerBounce === true ? opposite : tile.deflectionMap?.[opposite] ?? opposite);
}

/** One engine tick that records, by cell and heading, every sliding block that bounces in it (predicted or observed). */
function tickWatchingBounces(engine: GameEngine, bounces: Set<string>): void {
  const sliding: Array<{ uid: number; x: number; y: number; dir: Direction }> = [];
  for (const e of engine.getEntities()) {
    if (e.kind !== 'block' || !e.isSliding) continue;
    sliding.push({ uid: e.uid, x: e.x, y: e.y, dir: e.dir });
    if (willBounce(engine, e)) bounces.add(`${e.x},${e.y},${e.dir}`);
  }
  engine.tick();
  for (const prev of sliding) {
    const e = engine.getEntities().find((q) => q.uid === prev.uid);
    if (!e) continue;
    const back = DIRECTION_VECTORS[OPPOSITE_DIRECTION[prev.dir]];
    if (e.x === prev.x + back.dx && e.y === prev.y + back.dy) bounces.add(`${prev.x},${prev.y},${prev.dir}`);
  }
}

/** PieceSolver.settle with the bounce watch: 'ok', 'dead' or 'unsettled'. */
function settleWatching(engine: GameEngine, bounces: Set<string>): 'ok' | 'dead' | 'unsettled' {
  for (let tick = 0; tick < MAX_SETTLE_TICKS; tick++) {
    const player = engine.getPlayer();
    if (!player.alive) return 'dead';
    if (engine.isLevelCompleted()) return 'ok';
    const moving = player.isSliding || player.moveCooldown > 0 || engine.getEntities().some((e) => e.isSliding || e.arrivalTicks !== undefined);
    if (!moving) return 'ok';
    tickWatchingBounces(engine, bounces);
  }
  return engine.getPlayer().alive ? 'unsettled' : 'dead';
}

/** Plays one search action exactly as applySearchAction (PieceSolver.play, one-tick wait) while watching every tick for bounces. */
export function playWatching(engine: GameEngine, action: SearchAction, bounces: Set<string>): 'ok' | 'dead' | 'unsettled' {
  if (action === FINE_WAIT_ACTION) {
    tickWatchingBounces(engine, bounces);
    return engine.getPlayer().alive ? 'ok' : 'dead';
  }
  if (action === WAIT_ACTION) {
    const ticks = ConfigRegistry.getGame().timing.playerMoveCooldownTicks;
    for (let i = 0; i < ticks; i++) tickWatchingBounces(engine, bounces);
    return settleWatching(engine, bounces);
  }
  engine.attemptPlayerMove(action as Direction);
  return settleWatching(engine, bounces);
}

/** FNV-1a offset basis and prime: seed and multiplier of lane a (the prime also seeds lane b). */
const HASH_A_SEED = 0x811c9dc5;
const HASH_A_PRIME = 0x01000193;
/** Seeds, multipliers and shifts of lanes b, c and d. Only lanes b and d mix the text length into their seed. */
const HASH_B_MULTIPLIER = 0x85ebca6b;
const HASH_B_SHIFT = 13;
const HASH_C_SEED = 0x9e3779b9;
const HASH_C_MULTIPLIER = 0xcc9e2d51;
const HASH_C_CHAR_OFFSET = 31;
const HASH_C_ROTATE_LEFT = 15;
const HASH_C_ROTATE_RIGHT = 17;
const HASH_D_SEED = 0x7f4a7c15;
const HASH_D_CHAR_WEIGHT = 131;
const HASH_D_MULTIPLIER = 0x1b873593;
const HASH_D_SHIFT = 11;
/** murmur3 fmix32 finaliser constants, applied to every lane so the last characters reach all 32 bits. */
const FMIX_SHIFT_A = 16;
const FMIX_MULTIPLIER_A = 0x85ebca6b;
const FMIX_SHIFT_B = 13;
const FMIX_MULTIPLIER_B = 0xc2b2ae35;
const FMIX_SHIFT_C = 16;
/**
 * Lanes a and c keep all 32 bits and lanes b and d keep their high 21 bits, so each pair packs into 53 bits
 * (32 + 21, the largest exact integer of a double).
 */
const HASH_PAIR_HIGH_SCALE = 0x200000;
const HASH_PAIR_LOW_SHIFT = 11;

/** murmur3 fmix32: avalanches a 32-bit lane so every input bit affects every output bit. */
function fmix32(value: number): number {
  let h = value >>> 0;
  h ^= h >>> FMIX_SHIFT_A;
  h = Math.imul(h, FMIX_MULTIPLIER_A);
  h ^= h >>> FMIX_SHIFT_B;
  h = Math.imul(h, FMIX_MULTIPLIER_B);
  h ^= h >>> FMIX_SHIFT_C;
  return h >>> 0;
}

/**
 * Compact visited-set key: two independent 53-bit hashes of the state key joined into one string, about 106 bits.
 * Why not the raw state key: the proof holds hundreds of thousands of states, and a whole state key is a long string
 * that would dominate memory; a short hash string keeps the set small. Why 106 bits: a collision would merge two
 * states and could hide a win or a dead end. At one million states the collision chance is about 10^-20 for an ideal
 * hash (birthday bound, n^2 / 2^107), far under any other risk of the proof, while 53 bits alone would give about
 * 10^-4, which is not negligible for a proof that claims every state.
 */
export function hashStateKey(text: string): string {
  let a = HASH_A_SEED;
  let b = HASH_A_PRIME ^ text.length;
  let c2 = HASH_C_SEED;
  let d = HASH_D_SEED ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, HASH_A_PRIME);
    b = Math.imul(b + c, HASH_B_MULTIPLIER) ^ (b >>> HASH_B_SHIFT);
    c2 = Math.imul(c2 ^ (c + HASH_C_CHAR_OFFSET), HASH_C_MULTIPLIER);
    c2 = (c2 << HASH_C_ROTATE_LEFT) | (c2 >>> HASH_C_ROTATE_RIGHT);
    d = Math.imul(d + c * HASH_D_CHAR_WEIGHT, HASH_D_MULTIPLIER) ^ (d >>> HASH_D_SHIFT);
  }
  const first = fmix32(a) * HASH_PAIR_HIGH_SCALE + (fmix32(b) >>> HASH_PAIR_LOW_SHIFT);
  const second = fmix32(c2) * HASH_PAIR_HIGH_SCALE + (fmix32(d) >>> HASH_PAIR_LOW_SHIFT);
  return `${first}.${second}`;
}

/** Reason recorded when the engine gives no death reason key. */
const UNKNOWN_DEATH_REASON = 'unknown';

const DIR: Record<string, [number, number]> = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };

/**
 * Whether a heading at a cell turns clockwise round the centre (screen axes, y down). A zero cross product (a heading
 * pointing straight at or away from the centre, such as the bug in the chip corridor on its clockwise route) counts as
 * clockwise on purpose: the corridor is entered by the clockwise walker, so the tie must not read as a counterclockwise
 * release.
 */
export function isClockwise(x: number, y: number, dir: string, cx: number, cy: number): boolean {
  const [dx, dy] = DIR[dir];
  return (x - cx) * dy - (y - cy) * dx >= 0;
}

export interface RingProofOptions {
  /** Centre of the ring, for the clockwise test. */
  centre: { x: number; y: number };
  /** The island fire the plug melts: a release is any action that turns it from fire to water. */
  island: { x: number; y: number };
  stateCap: number;
  /** Terrain changes to classify: every action turning (x,y) from one terrain into another, with whether its result can still win. */
  watch?: Array<{
    x: number;
    y: number;
    from: string;
    to: string;
    label: string;
    /** Counts the change only while another cell still holds the given terrain (checked before the action). */
    while?: { x: number; y: number; terrain: string };
  }>;
}

export interface Release {
  /** The bug heading clockwise in the state the release was played from (it is alive then). */
  clockwise: boolean;
  /** The state reached can still win. */
  winnable: boolean;
}

export interface RingProof {
  states: number;
  aliveStates: number;
  shortestWin: number | null;
  winsWithBugAlive: number;
  dead: number;
  deadWithBug: number;
  /** Dying transitions keyed by the bug's last cell and heading, with its rotation. */
  deaths: Map<string, { count: number; clockwise: boolean }>;
  releases: Release[];
  /** Player deaths keyed by reason and cell. */
  playerDeaths: Map<string, number>;
  /** Per watched change: how many actions make it and how many of their results can still win. */
  watched: Map<string, { count: number; winnable: number }>;
  /** Block bounces seen on any tick of any action, by cell and slide heading. */
  bounces: string[];
  /** Actions that never settled within the tick bound (none expected). */
  unsettled: number;
}

/**
 * One breadth-first pass over every settled state (moves, waits, one-tick waits; no drops) that records reverse
 * edges, the bug's last cell and heading on every transition that removes it, and every release of the plug into
 * the island fire; a backward pass from the winning states then marks which states can still win.
 */
export function ringProof(engine: GameEngine, options: RingProofOptions): RingProof {
  const { centre, island } = options;
  const ids = new Map<string, number>();
  let edgeFrom = new Int32Array(INITIAL_EDGE_CAPACITY);
  let edgeTo = new Int32Array(INITIAL_EDGE_CAPACITY);
  let edgeCount = 0;
  let stateCount = 0;
  const winning: boolean[] = [];
  const alive: boolean[] = [];
  const releaseEdges: Array<{ to: number; clockwise: boolean }> = [];
  const result: RingProof = {
    states: 0,
    aliveStates: 0,
    shortestWin: null,
    winsWithBugAlive: 0,
    dead: 0,
    deadWithBug: 0,
    deaths: new Map(),
    releases: [],
    playerDeaths: new Map(),
    watched: new Map(),
    bounces: [],
    unsettled: 0
  };
  const bounceSet = new Set<string>();
  const watchEdges: Array<{ to: number; label: string }> = [];
  const add = (): number => {
    const key = hashStateKey(searchStateKey(engine));
    const known = ids.get(key);
    if (known !== undefined) return known;
    if (stateCount >= options.stateCap) throw new Error(`ring proof exceeded ${options.stateCap} states`);
    ids.set(key, stateCount);
    stateCount++;
    winning.push(false);
    alive.push(engine.getEntities().some((e) => e.type === 'bug'));
    return stateCount - 1;
  };
  add();
  let layer: Array<{ s: UndoSnapshot; id: number }> = [{ s: engine.captureState(), id: 0 }];
  let depth = 0;
  while (layer.length > 0) {
    const next: typeof layer = [];
    for (const { s, id } of layer) {
      engine.restoreState(s);
      const bug = engine.getEntities().find((e) => e.type === 'bug');
      const fireBefore = engine.getTerrain()[island.y][island.x] === 'fire';
      const watchBefore = (options.watch ?? []).map(
        (w) => engine.getTerrain()[w.y][w.x] === w.from && (!w.while || engine.getTerrain()[w.while.y][w.while.x] === w.while.terrain)
      );
      for (const action of searchActions(engine, false, true)) {
        engine.restoreState(s);
        const outcome = playWatching(engine, action, bounceSet);
        if (outcome === 'unsettled') result.unsettled++;
        if (outcome !== 'ok') {
          const pl = engine.getPlayer();
          if (!pl.alive) {
            const k = `${pl.deathReasonKey ?? UNKNOWN_DEATH_REASON}@${pl.x},${pl.y}`;
            result.playerDeaths.set(k, (result.playerDeaths.get(k) ?? 0) + 1);
          }
          continue;
        }
        const bugAfter = engine.getEntities().some((e) => e.type === 'bug');
        if (bug && !bugAfter) {
          const k = `${bug.x},${bug.y},${bug.dir}`;
          const entry = result.deaths.get(k) ?? { count: 0, clockwise: isClockwise(bug.x, bug.y, bug.dir, centre.x, centre.y) };
          entry.count++;
          result.deaths.set(k, entry);
        }
        if (engine.isLevelCompleted()) {
          if (engine.getChipsRemaining() === 0) {
            winning[id] = true;
            if (result.shortestWin === null) result.shortestWin = depth + 1;
            if (bugAfter) result.winsWithBugAlive++;
          }
          continue;
        }
        const before = stateCount;
        const to = add();
        if (edgeCount === edgeFrom.length) {
          const f2 = new Int32Array(edgeFrom.length * EDGE_GROWTH_FACTOR);
          f2.set(edgeFrom);
          edgeFrom = f2;
          const t2 = new Int32Array(edgeTo.length * EDGE_GROWTH_FACTOR);
          t2.set(edgeTo);
          edgeTo = t2;
        }
        edgeFrom[edgeCount] = id;
        edgeTo[edgeCount] = to;
        edgeCount++;
        const released = fireBefore && engine.getTerrain()[island.y][island.x] === 'water';
        (options.watch ?? []).forEach((w, i) => {
          if (watchBefore[i] && engine.getTerrain()[w.y][w.x] === w.to) watchEdges.push({ to, label: w.label });
        });
        if (released && bug) releaseEdges.push({ to, clockwise: isClockwise(bug.x, bug.y, bug.dir, centre.x, centre.y) });
        if (to === before) next.push({ s: engine.captureState(), id: to });
      }
    }
    depth++;
    layer = next;
  }
  const start = new Int32Array(stateCount + 1);
  for (let e = 0; e < edgeCount; e++) start[edgeTo[e] + 1]++;
  for (let i = 0; i < stateCount; i++) start[i + 1] += start[i];
  const fill = start.slice(0, stateCount);
  const rev = new Int32Array(edgeCount);
  for (let e = 0; e < edgeCount; e++) rev[fill[edgeTo[e]]++] = edgeFrom[e];
  const can = new Array<boolean>(stateCount).fill(false);
  const queue: number[] = [];
  winning.forEach((w, i) => {
    if (w) {
      can[i] = true;
      queue.push(i);
    }
  });
  for (let h = 0; h < queue.length; h++) {
    for (let k = start[queue[h]]; k < start[queue[h] + 1]; k++) {
      const p = rev[k];
      if (!can[p]) {
        can[p] = true;
        queue.push(p);
      }
    }
  }
  result.states = stateCount;
  result.aliveStates = alive.filter(Boolean).length;
  result.dead = can.filter((c) => !c).length;
  result.deadWithBug = can.filter((c, i) => !c && alive[i]).length;
  for (const w of watchEdges) {
    const e = result.watched.get(w.label) ?? { count: 0, winnable: 0 };
    e.count++;
    if (can[w.to]) e.winnable++;
    result.watched.set(w.label, e);
  }
  result.bounces = [...bounceSet].sort();
  result.releases = releaseEdges.map((r) => ({ clockwise: r.clockwise, winnable: can[r.to] }));
  return result;
}

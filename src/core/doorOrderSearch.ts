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
 * The door order search of the reach walk: the budgets of the extra walks, the ranking of the doors that wait for a
 * scarce key, the floods that price each door, and the limited discrepancy search over the orders the doors open in.
 */

import { ConfigRegistry } from '../config/ConfigRegistry';
import { DIRECTION_VECTORS, ORDERED_DIRECTIONS } from '../config/constants';
import { CompiledLevel, Direction, GridPoint, TileDefinition } from './types';
import { isEdgeBlocked, simulateSlide, openedTerrain, protectionOf, NO_BOOTS, BootCheck } from './validatorReach';
import { ValidateWorkMeter } from './validatorTypes';

/** A key in a door's room outweighs any number of chips when choosing which door to open first. */
const DOOR_KEY_WEIGHT = 1000;

/**
 * Cell expansions the whole validation may spend ranking the doors that wait for a scarce key. Once spent, the
 * doors left are ranked by the cheap flood that ignores hazards and slides. Counted in steps, never in time, so
 * the verdict stays the same on every machine.
 */
export const RANK_STEP_BUDGET = 3_000_000;

/** Most extra reach walks the door order search may run on one level, on top of the greedy walk. */
export const DOOR_ORDER_MAX_WALKS = 32;

/**
 * Work the extra walks of the door order search may spend together on one level, in cell expansions: the walk's
 * own steps plus every cell its door ranking expands (the precise flood and the plain flood alike). Walk 0 is not
 * counted. A walk that outruns what is left is discarded, ranking included. Counted in steps, never in time, so
 * the verdict is the same on every machine. The allowance is DOOR_ORDER_STEP_FLOOR plus the greedy walk's own
 * steps divided by DOOR_ORDER_STEP_SHARE, capped at DOOR_ORDER_STEP_CAP: a retry is a fraction of the validation,
 * never a multiple of it. The 'deep' mode replaces the floor with the larger of DOOR_ORDER_STEP_FLOOR and
 * DOOR_ORDER_DEEP_TOTAL_WORK minus the walk's steps, and keeps the fraction and the cap (see the deep constants). Measured on the 128 by 128 comb of the timing test (the greedy walk costs 311k steps,
 * about 0.45 s; each extra walk replays every pass from the start and costs 182k steps, about 0.3 s): the old flat
 * 400k let two full walks run and doubled the time, this allowance (about 39k there) costs under 0.1 s. The door
 * order tests need under 1k steps in all.
 */
const DOOR_ORDER_STEP_FLOOR = 20_000;

const DOOR_ORDER_STEP_SHARE = 16;

const DOOR_ORDER_STEP_CAP = 400_000;

/** Most decisions the default search changes in one walk: the greedy order is wrong in a place or two, not more. */
const DOOR_ORDER_MAX_DISCREPANCIES = 2;

/**
 * The 'deep' search, asked for by a check that runs once (the CC3D conversion), never by the editor's per-edit
 * check: three decisions changed, 64 walks, and a small level may spend about DOOR_ORDER_DEEP_TOTAL_WORK steps on
 * the retries in all (never less than the default allowance, still capped at DOOR_ORDER_STEP_CAP). Measured on the
 * converted CC3D map 15022, whose greedy order is wrong in three places: it needs 3 discrepancies, 46 walks and
 * 161k steps (walk 0 costs 4.1k). The deep allowance equals the default one only once walk 0 reaches about 180k steps. From
 * about 103k to 180k it is above the default yet below one full retry, which replays the whole walk (example: walk 0
 * at 150k gives 59,375 against 29,375 by default). Below about 103k a full retry fits.
 */
const DOOR_ORDER_DEEP_MAX_DISCREPANCIES = 3;

const DOOR_ORDER_DEEP_MAX_WALKS = 64;

const DOOR_ORDER_DEEP_TOTAL_WORK = 200_000;

/** Which search the door order uses: false never retries, true is the editor-safe default, 'deep' is wider. */
export type DoorOrderSearchMode = boolean | 'deep';

/** Steps the retries of the door order search may spend, given the steps of the greedy walk (walk 0). */
export function doorOrderAllowance(walk0Steps: number, mode: DoorOrderSearchMode = true): number {
  const fraction = Math.floor(walk0Steps / DOOR_ORDER_STEP_SHARE);
  if (mode === 'deep') {
    return Math.min(
      DOOR_ORDER_STEP_CAP,
      Math.max(DOOR_ORDER_STEP_FLOOR, DOOR_ORDER_DEEP_TOTAL_WORK - walk0Steps) + fraction
    );
  }
  return Math.min(DOOR_ORDER_STEP_CAP, DOOR_ORDER_STEP_FLOOR + fraction);
}

/** A block use the stock must cover, as tracked by the reach walk. */
export type BlockUse = 'water' | 'fire' | 'melt' | 'other';

/** What one reach walk found: the chips it collected and whether it stood on an exit. */
export interface ReachOutcome {
  collectedChips: number;
  /** On a level with several players: every origin tag reached an exit. */
  reachableExit: boolean;
  /** The origin tags that reached an exit (0 on a level with one player). */
  exitTags?: number;
  /** The doors opened at fixpoints, in order. */
  decisions: DoorDecision[];
  /** Cells expanded by the walk, its door ranking included. */
  steps: number;
  /** The walk was cut off or its forced door was not waiting: its result means nothing. */
  aborted: boolean;
}

/** One choice of the reach walk: the door that was opened ("x,y") and every door that waited, best first. */
export interface DoorDecision {
  chosen: string;
  ranked: string[];
}

/** The grid key of a deferred door, as the reach walk files it. */
export const doorKey = (door: DeferredDoor): string => `${door.x},${door.y}`;

/** A closed scarce-key door the player has already reached, with how it was reached. */
export interface DeferredDoor {
  x: number;
  y: number;
  keyId: string;
  /** Boots held by the states that reached the door, combined (the ranking leans optimistic). */
  boots: number;
}

/** What the door ranking needs to know about the reach walk at the moment it must choose. */
interface DoorRankContext {
  level: CompiledLevel;
  terrain: string[][];
  items: (string | null)[][];
  edgeMask: Uint8Array | null;
  bootBits: Map<string, number>;
  hasBoot: BootCheck;
  ownedKeys: Readonly<Record<string, number>>;
  collectedChips: number;
  chipsRequired: number;
  meltedFires: ReadonlySet<string>;
  swimProtection: string | undefined;
  /** True when the level places a toll token, so a thief is read as taking nothing. */
  hasToken: boolean;
  /** Whether the block stock would still cover one more demand of this kind; spends nothing. */
  affords: (use: BlockUse) => boolean;
  /** Whether a block the stock holds clears this tile without being spent (the CC2 slime and its dirt and ice blocks). */
  clears: (tile: TileDefinition) => boolean;
  /** One flag per cell (y * width + x): cells some state of the walk has already reached. */
  reached: Uint8Array;
  /** Steps left to rank doors precisely, shared by every choice of one validation. */
  budget: { left: number };
  /** Work of the current walk, ranking included; a ranking stops once spent passes limit (the walk is then discarded). */
  work: { spent: number; limit: number };
  /** Observe-only work counters, see `ValidateWorkMeter`. */
  meter?: ValidateWorkMeter;
}

export interface QueuedCell extends GridPoint {
  boots: number;
  /** Side a CC2 track cell was entered by; absent elsewhere and for arrivals that carry no side (teleport, slide, pad). */
  entry?: Direction;
}

/**
 * Retries the reach walk with other orders for the scarce-key doors when the greedy walk (walk 0) missed
 * chips or the exit. Limited discrepancy search: first every walk that differs from walk 0 in one decision
 * (the last decision first, its alternatives in ranked order), then, while budget remains, every walk that
 * differs from one of those in one decision more. A choice only changes which held-key door opens at a
 * fixpoint, a legal move under the same rules, so a walk that finds more proves more. Stops at the first walk
 * that misses nothing. Reports one walk whole: fewest misses, then most chips, and walk 0 on a tie.
 * Bounded by the walk cap of the mode and the step allowance (walk steps and ranking work together); a walk cut off by the budget is discarded.
 */
export function searchDoorOrders(
  walk0: ReachOutcome,
  walkReach: (forced: readonly string[], stepLimit: number) => ReachOutcome,
  misses: (walk: ReachOutcome) => number,
  mode: DoorOrderSearchMode
): ReachOutcome {
  let best = walk0;
  const deep = mode === 'deep';
  let walksLeft = deep ? DOOR_ORDER_DEEP_MAX_WALKS : DOOR_ORDER_MAX_WALKS;
  const maxDiscrepancies = deep ? DOOR_ORDER_DEEP_MAX_DISCREPANCIES : DOOR_ORDER_MAX_DISCREPANCIES;
  let stepsLeft = doorOrderAllowance(walk0.steps, mode);
  // Walks to branch from, with how many of their decisions are already fixed (forced or branched).
  let frontier: { walk: ReachOutcome; fixed: number }[] = [{ walk: walk0, fixed: 0 }];
  for (let discrepancies = 1; discrepancies <= maxDiscrepancies; discrepancies++) {
    const next: { walk: ReachOutcome; fixed: number }[] = [];
    for (const { walk: parent, fixed } of frontier) {
      for (let at = parent.decisions.length - 1; at >= fixed; at--) {
        const prefix = parent.decisions.slice(0, at).map((d) => d.chosen);
        for (const alternative of parent.decisions[at].ranked.slice(1)) {
          if (walksLeft <= 0 || stepsLeft <= 0) return best;
          walksLeft--;
          const walk = walkReach([...prefix, alternative], stepsLeft);
          stepsLeft -= walk.steps;
          if (walk.aborted) continue;
          const walkMisses = misses(walk);
          if (walkMisses === 0) return walk;
          const bestMisses = misses(best);
          if (walkMisses < bestMisses || (walkMisses === bestMisses && walk.collectedChips > best.collectedChips)) {
            best = walk;
          }
          next.push({ walk, fixed: at + 1 });
        }
      }
    }
    frontier = next;
  }
  return best;
}

/**
 * Chooses which door a spent key opens first: the one whose room holds the
 * most keys, then chips, then the most cells not reached yet. Greedy reachability
 * cannot undo a key spent on the wrong door, so the order matters on key-order traps.
 *
 * The ranking flood starts at the door once open and counts only what lies beyond the cells the walk
 * already reached, so a door joining two known rooms gains nothing. It crosses a hazard only where the
 * boots the door was reached with protect, or where the block stock would still pay for it, and it
 * follows ice and force floors to where they really end, dropping a slide that drowns. A door that
 * reveals a deadly floor scores nothing. Ties keep the first door, in the order they were met.
 * Once the shared step budget is spent, the remaining doors are ranked by the plain flood.
 * Returns every door, best first; the search for another order tries the others after the first.
 */
export function rankDoors(doors: DeferredDoor[], ctx: DoorRankContext): DeferredDoor[] {
  const closedByKey: Record<string, number> = {};
  if (ctx.meter) ctx.meter.cells += ctx.terrain.length * (ctx.terrain[0]?.length || 0);
  for (const row of ctx.terrain) {
    for (const id of row) {
      const required = ConfigRegistry.getTile(id).requiredKey;
      if (required) closedByKey[required] = (closedByKey[required] || 0) + 1;
    }
  }
  // One scoring mode for the whole call: the budget is read once, so doors are never compared across modes.
  const precise = ctx.budget.left > 0;
  const scored = doors.map((door) => ({
    door,
    score: (precise
      ? rankDoor(door, ctx, closedByKey)
      : [plainFloodScore(door, ctx.terrain, ctx.items, ctx.edgeMask, closedByKey, ctx.work, ctx.meter), 0]) as [number, number]
  }));
  // The sort is stable: doors that tie stay in the order they were met, so the first is today's pick.
  scored.sort((a, b) => b.score[0] - a.score[0] || b.score[1] - a.score[1]);
  return scored.map((entry) => entry.door);
}

/** Scores one deferred door as [keys and chips weighed, cells not reached yet]; see rankDoors. */
function rankDoor(
  door: DeferredDoor,
  ctx: DoorRankContext,
  closedByKey: Readonly<Record<string, number>>
): [number, number] {
  const { terrain, hasBoot, bootBits } = ctx;
  const doorTile = ConfigRegistry.getTile(terrain[door.y][door.x]);
  const opened = openedTerrain(ctx.level, terrain, door.x, door.y, doorTile);
  const revealed = ConfigRegistry.getTile(opened);
  // What the door shows is entered at once: a wall shuts the way. Unprotected ice or a hazard is scored
  // pessimistically (nothing), without simulating the slide or the hazard.
  if (!revealed.passableByPlayer) return [0, 0];
  if (revealed.slideType && !hasBoot(door.boots, revealed.protectedByItem)) return [0, 0];
  if (revealed.hazard && !hasBoot(door.boots, protectionOf(revealed))) return [0, 0];

  const heldKeys: Record<string, number> = { ...ctx.ownedKeys };
  heldKeys[door.keyId] = Math.max((heldKeys[door.keyId] || 0) - 1, 0);

  const closedId = terrain[door.y][door.x];
  terrain[door.y][door.x] = opened;
  try {
    let mask = door.boots;
    let result = { keys: 0, chips: 0, fresh: 0, mask };
    // A boot found beyond the door can open more of the flood: run it again with the grown mask (bounded).
    for (let round = 0; round <= bootBits.size; round++) {
      result = floodBeyondDoor(door, mask, heldKeys, ctx, closedByKey);
      if (result.mask === mask) break;
      mask = result.mask;
    }
    return [result.keys * DOOR_KEY_WEIGHT + result.chips, result.fresh];
  } finally {
    terrain[door.y][door.x] = closedId;
  }
}

/** One ranking flood from an open door cell with a fixed boot mask; the door cell must already be open. */
function floodBeyondDoor(
  door: DeferredDoor,
  startMask: number,
  heldKeys: Readonly<Record<string, number>>,
  ctx: DoorRankContext,
  closedByKey: Readonly<Record<string, number>>
): { keys: number; chips: number; fresh: number; mask: number } {
  const { terrain, items, hasBoot, bootBits } = ctx;
  const height = terrain.length;
  const width = terrain[0]?.length || 0;
  const scored = new Uint8Array(width * height);
  const expanded = new Uint8Array(width * height);
  if (ctx.meter) ctx.meter.cells += 2 * width * height;
  let mask = startMask;
  let keys = 0;
  let chips = 0;
  let fresh = 0;
  const score = (cx: number, cy: number): void => {
    const index = cy * width + cx;
    if (scored[index] || ctx.reached[index]) return;
    scored[index] = 1;
    fresh++;
    const item = items[cy][cx];
    if (!item) return;
    const collectible = ConfigRegistry.getTile(item).collectible;
    // A key only counts while a door of its colour would still be closed once this one is open.
    if (collectible === 'key' && (closedByKey[item] || 0) - (item === door.keyId ? 1 : 0) > 0) keys++;
    else if (collectible === 'chip' && ConfigRegistry.getTile(item).countsAsChip !== false) chips++;
    else if (collectible === 'boot') mask |= bootBits.get(item) ?? NO_BOOTS;
  };
  const doorIndex = door.y * width + door.x;
  scored[doorIndex] = 1;
  expanded[doorIndex] = 1;
  const stack: GridPoint[] = [{ x: door.x, y: door.y }];
  while (stack.length > 0) {
    if (++ctx.work.spent > ctx.work.limit) break;
    if (ctx.meter) ctx.meter.cells++;
    const cell = stack.pop() as GridPoint;
    ctx.budget.left--;
    for (const dir of ORDERED_DIRECTIONS) {
      const vec = DIRECTION_VECTORS[dir];
      const nx = cell.x + vec.dx;
      const ny = cell.y + vec.dy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const index = ny * width + nx;
      if (expanded[index] || ctx.reached[index]) continue;
      if (isEdgeBlocked(terrain, ctx.edgeMask, cell.x, cell.y, nx, ny, dir)) continue;
      const tile = ConfigRegistry.getTile(terrain[ny][nx]);
      if (!tile.passableByPlayer) continue;
      if (tile.hazard) {
        const meltedHere = tile.hazard === 'fire' && ctx.meltedFires.has(`${nx},${ny}`);
        if (!hasBoot(mask, meltedHere ? ctx.swimProtection : protectionOf(tile))) {
          const swimming = hasBoot(mask, ctx.swimProtection);
          const use: BlockUse =
            tile.hazard === 'water' ? 'water' : tile.hazard === 'fire' ? (swimming ? 'melt' : 'fire') : 'other';
          if (!(tile.hazard === 'slime' && ctx.clears(tile)) && !ctx.affords(use)) continue;
        }
      }
      const item = items[ny][nx];
      if (item && ConfigRegistry.getTile(item).hazard === 'bomb' && !ctx.affords('other')) continue;

      if (tile.slideType && !hasBoot(mask, tile.protectedByItem)) {
        const slide = simulateSlide(
          terrain,
          items,
          nx,
          ny,
          dir,
          mask,
          hasBoot,
          bootBits,
          ctx.edgeMask,
          heldKeys,
          ctx.collectedChips,
          ctx.chipsRequired,
          ctx.meltedFires,
          ctx.swimProtection,
          ctx.hasToken
        );
        if (ctx.meter) ctx.meter.cells += slide.path.length;
        if (slide.fatal || slide.opened) continue;
        mask |= slide.boots;
        for (const passed of slide.path) score(passed.x, passed.y);
        const endIndex = slide.end.y * width + slide.end.x;
        if (!expanded[endIndex] && !ctx.reached[endIndex]) {
          expanded[endIndex] = 1;
          stack.push(slide.end);
        }
        continue;
      }

      expanded[index] = 1;
      score(nx, ny);
      stack.push({ x: nx, y: ny });
    }
  }
  return { keys, chips, fresh, mask };
}

/**
 * The cheap ranking of a door, used once the step budget is spent: a flood over every walkable cell,
 * hazards and slides ignored, weighing the keys and chips lying in it.
 */
function plainFloodScore(
  door: { x: number; y: number; keyId: string },
  terrain: string[][],
  items: (string | null)[][],
  edgeMask: Uint8Array | null,
  closedByKey: Readonly<Record<string, number>>,
  work: { spent: number; limit: number },
  meter?: ValidateWorkMeter
): number {
  const height = terrain.length;
  const width = terrain[0]?.length || 0;
  const seen = new Set<string>([`${door.x},${door.y}`]);
  const stack: GridPoint[] = [{ x: door.x, y: door.y }];
  let keyCount = 0;
  let chipCount = 0;
  while (stack.length > 0) {
    if (++work.spent > work.limit) break;
    if (meter) meter.cells++;
    const cell = stack.pop() as GridPoint;
    const item = items[cell.y][cell.x];
    const collectible = item ? ConfigRegistry.getTile(item).collectible : undefined;
    if (item && collectible === 'key' && (closedByKey[item] || 0) - (item === door.keyId ? 1 : 0) > 0) {
      keyCount++;
    }
    if (collectible === 'chip' && item && ConfigRegistry.getTile(item).countsAsChip !== false) chipCount++;
    for (const dir of ORDERED_DIRECTIONS) {
      const vec = DIRECTION_VECTORS[dir];
      const nx = cell.x + vec.dx;
      const ny = cell.y + vec.dy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height || seen.has(`${nx},${ny}`)) continue;
      if (isEdgeBlocked(terrain, edgeMask, cell.x, cell.y, nx, ny, dir)) continue;
      if (!ConfigRegistry.getTile(terrain[ny][nx]).passableByPlayer) continue;
      seen.add(`${nx},${ny}`);
      stack.push({ x: nx, y: ny });
    }
  }
  return keyCount * DOOR_KEY_WEIGHT + chipCount;
}

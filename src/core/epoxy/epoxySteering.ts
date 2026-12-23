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
import { DIRECTION_VECTORS } from '../../config/constants';
import { STEER_MONSTERS_ACTION } from '../coreConstants';
import { Direction, RuntimeEntity } from '../types';
import { attemptPushBlock } from './epoxyBlocks';
import { returnSpentTick, setCountdown } from './cc3dCountdown';
import { CC2_FRAMES_PER_TICK } from './epoxyForceCycle';
import { railRedirect } from './epoxyRailsCc2';
import { leaveSwivel } from './epoxySwivels';
import { usesCc2Engine } from './ccRules';
import { canMonsterEnter, cc3dReleaseStepTicks, resolveMonsterArrival } from './epoxyMonsters';
import { EpoxyContext, EpoxyWorld, getEntityAt, isCellClosedTrap, monsterLeavesCell, placeEntity, playerAtCell, slowsCountdowns } from './epoxyWorld';

/** Whether the entity is a monster that moves only when a steering pad is worked. */
function isSteered(entity: RuntimeEntity): boolean {
  return entity.kind === 'monster' && ConfigRegistry.getEntityDef(entity.type)?.steeredBy === STEER_MONSTERS_ACTION;
}

/** Whether the entity is a steered tank of a CC2-engine level, which takes a pending decision instead of stepping at once. */
export function isCc2YellowTank(w: EpoxyWorld, entity: RuntimeEntity): boolean {
  return usesCc2Engine(w.level) && ConfigRegistry.getEntityDef(entity.type)?.steeredBy === STEER_MONSTERS_ACTION;
}

/**
 * CC2 engine: an actor that arrives on a yellow button sets the pending decision of every yellow tank to its own way
 * (Lexy tiletypes.js tank_yellow). The tank takes it at its next decision. `dueClock` is the first entity pass at which
 * it may be taken (the end of the arriving actor's step); absent, the tank may take it at once.
 */
export function markYellowButtonArrival(w: EpoxyWorld, dir: Direction, dueClock?: number, early = false, press?: { frame: number; ordinal?: number }): void {
  for (const entity of w.entities) {
    if (!isCc2YellowTank(w, entity)) continue;
    // A press due at a later step end is queued: it overrides the pending steer when its step ends (Lexy button_yellow on_arrive at the
    // step end, tiletypes.js 2241-2250), so a press made in between (the player's, with no due) does not erase it.
    if (dueClock !== undefined && !w.cc3dPace && dueClock > w.ccMonsterClock) {
      const queue = entity.cc2SteerQueue ?? [];
      queue.push({ dir, due: dueClock, ...(early ? { early: true as const } : press !== undefined ? { press } : {}) });
      queue.sort((a, b) => a.due - b.due || Number(b.early === true) - Number(a.early === true));
      entity.cc2SteerQueue = queue;
      continue;
    }
    // This press lands after an early one due in the same pass: the early one is spent.
    if (dueClock === undefined && !w.cc3dPace && entity.cc2SteerQueue !== undefined) {
      const coming = w.ccMonsterClock;
      const left = entity.cc2SteerQueue.filter((p) => !(p.early === true && p.due <= coming));
      // A press whose step ended before this one (an earlier frame, or the same frame and earlier in the reverse list loop) is spent too.
      const kept = left.filter((q) => q.press === undefined || q.due > coming || !pressedBefore(q.press, press ?? { frame: DEFAULT_PRESS_FRAME, ordinal: w.player.listOrdinal }));
      if (kept.length === 0) delete entity.cc2SteerQueue;
      else entity.cc2SteerQueue = kept;
    }
    entity.pendingSteer = dir;
    if (dueClock !== undefined) entity.pendingSteerDue = dueClock;
    else delete entity.pendingSteerDue;
  }
}

/** Whether the step of yellow press `a` ended before the one of `b`: by frame (a frame-2 end belongs to the tick before), then in the reverse list loop. */
function pressedBefore(a: { frame: number; ordinal?: number }, b: { frame: number; ordinal?: number }): boolean {
  const at = (p: { frame: number }): number => (p.frame === CC2_FRAMES_PER_TICK - 1 ? -1 : p.frame);
  if (at(a) !== at(b)) return at(a) < at(b);
  return (a.ordinal ?? Infinity) > (b.ordinal ?? Infinity);
}

/** The Lexy frame a press is taken to land in when the caller gives none. */
const DEFAULT_PRESS_FRAME = 1;

/** Whether the entity is still on the grid: the step of a puppet earlier in the line may have removed it. */
function isOnGrid(w: EpoxyWorld, uid: number): boolean {
  return w.entities.some((e) => e.uid === uid);
}

/**
 * The steered monsters in the order they step: the one furthest ahead along `dir` first, so a line of
 * puppets does not block itself, and the list order between the ones level with each other.
 */
function steeringOrder(w: EpoxyWorld, dir: Direction): RuntimeEntity[] {
  const vec = DIRECTION_VECTORS[dir];
  const ahead = (e: RuntimeEntity): number => e.x * vec.dx + e.y * vec.dy;
  return w.entities.filter(isSteered).sort((a, b) => ahead(b) - ahead(a));
}

/**
 * One steered step of `entity` in `dir`, as a normal monster step with two differences: the block in the
 * way is pushed (when the definition says so, one block, never onto the live player) and the step is
 * taken at once. Returns 'killed' when the arrival killed the player, 'moved' or 'stayed' otherwise.
 *
 * On a converted CC3D level the step takes time as any monster's does: a golem still in a step, or waiting to leave a
 * teleport pad, ignores the control, and it pushes a whole line of blocks as the player does (Cc3dSimulation stepMob;
 * cc3dEvidenceGolemStep.test.ts).
 */
function stepSteered(ctx: EpoxyContext, entity: RuntimeEntity, wanted: Direction): 'moved' | 'stayed' | 'killed' {
  const w = ctx.world;
  // On a track cell the puppet is turned onto the track like any other monster.
  const dir = railRedirect(w, entity.x, entity.y, wanted, 'walker');
  if (ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]).isCloneMachine) return 'stayed';
  if (isCellClosedTrap(w, entity.x, entity.y)) return 'stayed';
  if (w.cc3dPace && (entity.cooldownTicks > 0 || entity.teleportExit !== undefined)) return 'stayed';
  if (!canMonsterEnter(w, entity, dir, true)) return 'stayed';

  const vec = DIRECTION_VECTORS[dir];
  const nx = entity.x + vec.dx;
  const ny = entity.y + vec.dy;
  const occupant = getEntityAt(w, nx, ny);
  if (occupant) {
    if (occupant.kind !== 'block' || ConfigRegistry.getEntityDef(entity.type)?.pushesBlocks !== true) return 'stayed';
    // The cell behind the block: the live player is never pushed onto.
    const behindX = nx + vec.dx;
    const behindY = ny + vec.dy;
    if (playerAtCell(w, behindX, behindY) !== undefined) return 'stayed';
    if (!attemptPushBlock(ctx, occupant, dir, w.cc3dPace, false, undefined, w.cc3dPace)) return 'stayed';
    if (!w.player.alive) return 'killed';
    // The pushed block may have sunk, burned or slid on, but it never stays in the cell.
    // The push may also have closed the cell (a toggle wall from a green button): judge it again, occupant included.
    if (!canMonsterEnter(w, entity, dir)) return 'stayed';
  }

  leaveSwivel(w, entity.x, entity.y, dir);
  // A steered monster that may enter turtles sinks the one it leaves, as a walking monster does.
  monsterLeavesCell(w, entity);
  placeEntity(w, entity, nx, ny);
  entity.dir = dir;
  if (!w.cc3dPace) return resolveMonsterArrival(ctx, entity, true) ? 'moved' : 'killed';
  // The step starts now, so what it queues is timed from now; the golem that has not had its turn yet in this pass
  // then counts that turn down, so its first tick is given back (as for a monster a clone machine lets out).
  const seen = w.entityPassSeen.has(entity.uid);
  setCountdown(slowsCountdowns(w), entity, 'cooldownTicks', cc3dReleaseStepTicks(w, entity), true);
  const queued = w.ccArrivals.length;
  const alive = resolveMonsterArrival(ctx, entity, true);
  if (alive && !seen && w.entities.includes(entity) && entity.cooldownTicks > 0) {
    returnSpentTick(slowsCountdowns(w), entity);
    // At half speed that turn only takes half a tick and moves what the arrival queued one pass on (runEntityPass),
    // so it is queued one pass sooner.
    if (slowsCountdowns(w)) {
      for (let i = queued; i < w.ccArrivals.length; i++) if (w.ccArrivals[i].uid === entity.uid) w.ccArrivals[i].due -= 1;
    }
  }
  return alive ? 'moved' : 'killed';
}

/**
 * Works a steering pad: every steered monster tries one normal step in `dir`, the way the player moved.
 * They step front first along `dir`, then in list order; one that was removed by a step earlier in the
 * line is skipped. Returns false when a step killed the player, so the caller stops processing.
 */
export function steerMonsters(ctx: EpoxyContext, dir: Direction): boolean {
  const w = ctx.world;
  // CC2 engine: the player's arrival on the pad only sets the pending decision of the tanks.
  if (usesCc2Engine(w.level)) {
    markYellowButtonArrival(w, dir);
    return true;
  }
  let alive = true;
  for (const entity of steeringOrder(w, dir)) {
    if (!isOnGrid(w, entity.uid)) continue;
    const outcome = stepSteered(ctx, entity, dir);
    // A moved puppet changes what a turret beam ends on.
    if (outcome !== 'stayed') w.beamDirty = true;
    if (outcome === 'killed') {
      alive = false;
      break;
    }
  }
  return alive;
}

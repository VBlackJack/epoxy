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
import { DIRECTION_VECTORS, ORDERED_DIRECTIONS } from '../../config/constants';
import { AudioManager } from '../../audio/AudioManager';
import { BLUE_WALL_FAKE_TILE_ID, CC3D_PUSHED_BLOCK_ENTRY_COOLDOWN_TICKS, STEER_MONSTERS_ACTION, CC_BLOCK_SLIDE_COOLDOWN_TICKS, BLUE_REVERSE_ACTION, CC2_EJECTED_BLOCK_BLUE_PRESS_PASSES, DIRT_BLOCK_ENTITY_ID, FLOOR_TILE_ID, GRAVEL_TILE_ID, OPPOSITE_DIRECTION, SUNK_BLOCK_TILE_ID, spentBombItem } from '../coreConstants';
import { turnClockwise } from '../lynx/directions';
import { Direction, EntityDefinition, RuntimeEntity, TileDefinition } from '../types';
import { isPushAllowed } from './epoxyArrowBlocks';
import { padHoldsExit, placeEntity, slowsCountdowns, slimeSplashColorKey } from './epoxyWorld';
import { clearCooldown, countDown, raiseCooldown, setCountdown } from './cc3dCountdown';
import { CC1_CHIP_ONLY_ITEMS, usesCc2Engine } from './ccRules';
import { forceCycleArrival, rffActive, rffDefer, rffStepStart } from './epoxyForceCycle';
import { markYellowButtonArrival } from './epoxySteering';
import { railRedirect } from './epoxyRailsCc2';
import { enterSwivel, leaveSwivel } from './epoxySwivels';
import { getTurretDef, faceTurretStep, turnsOnPush } from './epoxyTurrets';
import { shieldedFromContact, shieldedPlayerAt } from './epoxyWard';
import { fixedForceFloor, frameModelOn, steppingFrame, tagPushedBlock } from './epoxyFrames';
import { CC2_DEFAULT_FRAME, CC2_LATE_RELEASE_FRAME } from './epoxyDevices';
import { pressOrangeButtonAtArrival } from './epoxySignals';
import { ejectTrapsOpenedBy } from './epoxyPlayer';
import { markBombRemovalApplied } from './epoxyMonsters';
import {
  EpoxyContext,
  EpoxyWorld,
  consumeFishGate,
  getEntityAt,
  isCellClosedTrap,
  isEdgeBlocked,
  isInBounds,
  isOpenFishGate,
  leaveCell,
  notePulseArrival,
  removeEntity,
  shotAt,
  playerAtCell,
  killPlayerAt,
  mapWidth,
  UNLISTED_ACTOR_ORDINAL,
  isClassicCc1,
  takeRevealedTerrain,
  forceWayAt
} from './epoxyWorld';

/**
 * CC2 engine: entity passes a splash a block left in water bars the real player (Lexy: a 16-frame animation that a cooldown of
 * three frames a tick takes down on the fifth pass after it appeared).
 */
export const CC2_SPLASH_BLOCK_PASSES = 5;

/** Quarter turns in a full circle of directions. */
const QUARTER_TURNS_IN_CIRCLE = 4;

/** Frame 0 of the pre-pass, where a press always comes before the lead's walking arrival. */
const PRE_PASS_FRAME_ZERO = 0;
/** Frame 1 of the pre-pass, the lead's walking arrival frame, where a press comes first only when listed after the player. */
const PRE_PASS_FRAME_ONE = 1;
/** The Lexy frame 0 a lead carried onto the trap by a pre-pass frame-1 step arrives in (`cc2TrapArrivalFrame`, wave 37 PFPL). */
const LEAD_ARRIVAL_FRAME_ZERO = 0;
/** The list ordinal a player without a slot stands for, so every listed presser counts as after it. */
const NO_ORDINAL_BEFORE = -1;

/** The block type the CC2 item bar (blocksDirtBlock) applies to. */
const CC2_DIRT_BLOCK_TYPE = DIRT_BLOCK_ENTITY_ID;
/** The type prefix of the frame (arrow) blocks, whose push reaches a dirt block that is in a slide mode. */
const FRAME_BLOCK_TYPE_PREFIX = 'arrow_block';

/**
 * CC2 engine: whether a block of this definition is destroyed by fire although its definition says it is not, which is the
 * frame (arrow) block. Lexy fire.on_arrive kills every actor that is not fireproof, ghost and ice block aside
 * (tiletypes.js 954-973) and flame_jet_on.on_stand does the same (2163-2168); only the dirt block is fireproof (1359), the
 * frame block is not (1399). Off the CC2 engine the definition alone decides. The frame blocks are the six with push arrows,
 * arrow_block_none included. Known gap: a block already resting on a lit jet at level start is not killed here (Lexy kills it at
 * its first idle on_stand, game.js 1351-1356).
 */
export function cc2FrameBlockBurns(w: EpoxyWorld, def: EntityDefinition | undefined): boolean {
  return def?.pushArrows !== undefined && usesCc2Engine(w.level) && !w.cc3dPace;
}

/** Classic CC1 import: the key a block arriving on it destroys. */
const CC1_BLOCK_DESTROYED_KEY = 'key_blue';

/**
 * CC2 engine: a block that left a splash (sunk in water) or a blast (destroyed by a bomb) on its cell, which bars the real
 * player for a few entity passes. The kind only changes the picture.
 */
export function leaveBlockSplash(w: EpoxyWorld, x: number, y: number, explosion: boolean): void {
  const cell = y * mapWidth(w) + x;
  w.blockSplashes.set(cell, w.ccMonsterClock + CC2_SPLASH_BLOCK_PASSES);
  if (explosion) w.blockExplosions.add(cell);
  else w.blockExplosions.delete(cell);
}

/** CC2 engine: leaves a water splash on the cell, as a block sunk in water does; for rules outside this file (a teleporting or sunk mover). */
export function leaveSplash(w: EpoxyWorld, x: number, y: number): void {
  leaveBlockSplash(w, x, y, false);
}

/** Whether a splash a block left in water still bars the real player from this cell. */
export function splashBarsPlayer(w: EpoxyWorld, x: number, y: number): boolean {
  if (w.blockSplashes.size === 0) return false;
  const until = w.blockSplashes.get(y * mapWidth(w) + x);
  return until !== undefined && w.ccMonsterClock < until;
}

/** Drops the splashes whose life is over: they bar nobody and are not drawn. */
export function pruneSplashes(w: EpoxyWorld): void {
  if (w.blockSplashes.size === 0) return;
  for (const [cell, until] of w.blockSplashes) {
    if (w.ccMonsterClock < until) continue;
    w.blockSplashes.delete(cell);
    w.blockExplosions.delete(cell);
  }
}

/** Any mover other than the real player that tries to enter a cell erases the splash on it. */
export function eraseSplash(w: EpoxyWorld, x: number, y: number): void {
  if (w.blockSplashes.size === 0) return;
  const cell = y * mapWidth(w) + x;
  w.blockSplashes.delete(cell);
  w.blockExplosions.delete(cell);
}

/**
 * Whether a push by this block may move a neighbouring block of the given type (CC2 chain pushing). `head` is the block
 * the push started from: when it pushes a transitive chain (the CC3D ice block) its list governs every block of the
 * line, whatever the blocks behind it would push themselves; otherwise each block pushes by its own list.
 */
export function chainsInto(pusher: RuntimeEntity, neighbour: RuntimeEntity, head: RuntimeEntity = pusher): boolean {
  const headDef = ConfigRegistry.getEntityDef(head.type);
  const governing = headDef?.chainPushesTransitive === true ? headDef : ConfigRegistry.getEntityDef(pusher.type);
  return governing?.chainPushes?.includes(neighbour.type) === true;
}

/** Where a refused push or slide ran into a wall that shows itself to any mover (format 15, the appearing wall). */
interface PushRefusal {
  bump?: { x: number; y: number };
}

/** Records the appearing wall that a block bumps into at the given cell, when the cell is one and the step reaches it. */
function noteBump(
  w: EpoxyWorld,
  block: RuntimeEntity,
  destX: number,
  destY: number,
  dir: Direction,
  refusal: PushRefusal
): void {
  if (!isInBounds(w, destX, destY) || isEdgeBlocked(w, block.x, block.y, destX, destY, dir, false, 'block')) return;
  if (ConfigRegistry.getTile(w.terrain[destY][destX]).revealedByAny === true) refusal.bump = { x: destX, y: destY };
}

/** Turns the appearing wall a refused block ran into into the terrain it reveals. */
function revealBump(w: EpoxyWorld, refusal: PushRefusal): void {
  if (refusal.bump === undefined) return;
  const revealed = ConfigRegistry.getTile(w.terrain[refusal.bump.y][refusal.bump.x]).revealsToOnTouch;
  if (revealed === undefined) return;
  w.terrain[refusal.bump.y][refusal.bump.x] = revealed;
  w.gridMutatedByMove = true;
}

/** Ticks a CC3D block the player pushes takes to finish its step before its cell acts on it (Cc3d STEP_TICKS.normal). */
const CC3D_PUSH_STEP_TICKS = 4;
/** A CC3D block that leaves ice or a force floor takes a fast step before the cell it reaches acts on it (Cc3dSimulation STEP_TICKS.fast). */
const CC3D_SLIDE_OFF_STEP_TICKS = 2;
/** Ticks a pushed block of the CC2 engine takes to finish its step (the same four as the CC3D push). */
const CC2_PUSH_STEP_TICKS = 4;
/** CC2 engine: passes sooner a block arrival on the yellow button is due than the block's step end (as for a monster). */
const CC2_BLOCK_YELLOW_BUTTON_EARLY_PASSES = 1;

/** What a push of a block comes to on the CC2 engine: made now, queued for the block's own move, or refused. */
export type PushVerdict = 'push' | 'queue' | 'refuse';
export const PUSH_VERDICT_PUSH: PushVerdict = 'push';
export const PUSH_VERDICT_QUEUE: PushVerdict = 'queue';
export const PUSH_VERDICT_REFUSE: PushVerdict = 'refuse';

/**
 * CC2 engine: what a push of `block` comes to (Lexy can_push, game.js:113, and must_pending_push, game.js:1980-1996). A block that holds a
 * queued push refuses; one on a slide cell that moves (a step in progress), slides, has landed there by a move or stands on a force
 * floor takes the push as a queued one, which it turns at its own move; any other block is pushed now. Step kind and frame do not matter.
 * Other rules (classic, native, CC3D pace) push at once.
 *
 * `coolingOnIceOnly` narrows the queue to a block sliding on ice between two steps (cooldown above 0, no step in progress): the step a player
 * of a level with several players chose himself stands for Lexy's decision-time push, and only that case is queued there (a block at rest, or
 * one that Lexy moves first in the same tic, is pushed at once).
 */
export function pushVerdict(w: EpoxyWorld, block: RuntimeEntity, coolingOnIceOnly = false): PushVerdict {
  if (!usesCc2Engine(w.level) || w.cc3dPace) return PUSH_VERDICT_PUSH;
  if (block.cc2PendingPush !== undefined) return PUSH_VERDICT_REFUSE;
  const tile = ConfigRegistry.getTile(w.terrain[block.y]?.[block.x]);
  // Every pad has a slide mode in Lexy (must_pending_push, game.js:1985): a block arriving on one or held there queues the push.
  if (tile.isTeleporter === true || tile.teleportsToSelf === true) return block.arrivalTicks !== undefined || block.isSliding ? PUSH_VERDICT_QUEUE : PUSH_VERDICT_PUSH;
  if (tile.slideType === undefined) return PUSH_VERDICT_PUSH;
  if (coolingOnIceOnly) {
    return tile.slideType === 'ice' && block.isSliding && block.cooldownTicks > 0 && block.arrivalTicks === undefined ? PUSH_VERDICT_QUEUE : PUSH_VERDICT_PUSH;
  }
  const moving = block.arrivalTicks !== undefined || block.isSliding || block.cc2SlideArrived === true;
  return moving || tile.slideType === 'force' ? PUSH_VERDICT_QUEUE : PUSH_VERDICT_PUSH;
}

/**
 * Whether a sliding block counts as moving for a chain push: it refuses to be carried along. A block of a converted CC3D level that is
 * ready to start its next slide step (no cooldown left, no step to finish) is at rest for Cc3dSimulation planPush, which refuses only a
 * block whose step is still running, so an ice block pushes it along.
 */
function movesInSlide(w: EpoxyWorld, block: RuntimeEntity): boolean {
  if (!block.isSliding) return false;
  return !(w.cc3dPace && block.cooldownTicks <= 0 && block.arrivalTicks === undefined);
}

/** CC2 engine: whether the block is in a slide mode, the case a push of it is queued (pushVerdict) and a chain does not carry it. */
function inSlideMode(w: EpoxyWorld, block: RuntimeEntity): boolean {
  return pushVerdict(w, block) === PUSH_VERDICT_QUEUE;
}

/** CC2 engine: whether a pusher leaves a block in a slide mode where it stands; a frame block pushes a dirt block there all the same. */
function leavesSlideModeBlock(w: EpoxyWorld, pusher: RuntimeEntity, next: RuntimeEntity): boolean {
  return inSlideMode(w, next) && !(pusher.type.startsWith(FRAME_BLOCK_TYPE_PREFIX) && next.type === CC2_DIRT_BLOCK_TYPE);
}

/** Whether a block may take part in a push toward a direction (its own rules, not the cell ahead). */
export function canBeShoved(w: EpoxyWorld, block: RuntimeEntity, dir: Direction, arrivalEndsFirst = false): boolean {
  // A CC3D block still finishing its step is refused (Cc3dSimulation planPush: a block in motion cannot be pushed), unless its
  // arrival ends before the push is judged (`arrivalEndsFirst`, the caller's compensation: see exitHeldByPushableBlock).
  if (block.arrivalTicks !== undefined && !arrivalEndsFirst) return false;
  // A CC3D block sliding on ice or a force floor spends its cooldown inside the two-tick slide step, so it is still in
  // motion (Cc3dSimulation planPush: remaining above zero) and cannot be pushed until the cooldown has run out.
  if (w.cc3dPace && block.isSliding && block.cooldownTicks > 0) return false;
  // CC2 engine: a clone machine holds the actor on it, only its release lets it out (Lexy cloner traps; tiletypes.js:1700-1702).
  if (usesCc2Engine(w.level) && !w.cc3dPace && ConfigRegistry.getTile(w.terrain[block.y]?.[block.x]).isCloneMachine === true) return false;
  // CC2 engine: a block whose own arrival press is running cannot be pushed meanwhile (Lexy _being_pushed, game.js 2356-2358, checked at 1944).
  if (usesCc2Engine(w.level) && !w.cc3dPace && w.cc2PressingBlockUid === block.uid) return false;
  // CC2 engine: a block that already holds a queued push refuses every other push (Lexy can_push, game.js:113: only the lynx rules allow
  // repushing). A hook pull and a trap ejection are no push: their callers clear the queue first (Lexy attempt_step spends it, game.js:2159).
  if (usesCc2Engine(w.level) && !w.cc3dPace && block.cc2PendingPush !== undefined) return false;
  return !isCellClosedTrap(w, block.x, block.y) && isPushAllowed(block, dir);
}

/**
 * Plans the line of blocks a push moves, nearest first. Returns undefined when the push is refused: a member
 * that cannot yield, a sliding member, or a last block with nowhere to go. The plan only decides refusal;
 * the world is not touched.
 */
function planPushLine(
  w: EpoxyWorld,
  block: RuntimeEntity,
  dir: Direction,
  allowChain: boolean,
  guardPlayerCell = false,
  refusal?: PushRefusal,
  head: RuntimeEntity = block,
  dirsOut?: Direction[],
  crushParked = false,
  memberEndsFirst?: (member: RuntimeEntity) => boolean
): RuntimeEntity[] | undefined {
  let vec = DIRECTION_VECTORS[dir];
  const line: RuntimeEntity[] = [block];
  dirsOut?.push(dir);
  let current = block;
  // CC2 engine: each block of a chain is pushed from its own cell, so a track under it turns its own step (Lexy attempt_step
  // of the pushed block redirects by its cell, game.js:2153-2160 redirect_exit; the push recurses through can_actor_enter_cell,
  // game.js:1801-1805).
  const bends = usesCc2Engine(w.level) && !w.cc3dPace;
  for (;;) {
    const destX = current.x + vec.dx;
    const destY = current.y + vec.dy;
    const next = allowChain && isInBounds(w, destX, destY) ? getEntityAt(w, destX, destY) : undefined;
    if (next && next.kind === 'block' && chainsInto(current, next, head)) {
      // A chain the tracks bend back onto itself is refused (Lexy _being_pushed, game.js:1941-1946).
      if (bends && line.includes(next)) return undefined;
      // CC2: a block never pushes a sliding block, and a trapped or off-arrow block does not yield. Nor does a member in a slide mode
      // (moving, landed by a move, or on a force floor: the blocks pushVerdict queues): Lexy queues the push of the pusher's own
      // move, it does not carry the member (can_actor_enter_cell, game.js:1980-1996). A frame block pushes a dirt block there all the same.
      if (movesInSlide(w, next) || (bends && leavesSlideModeBlock(w, current, next)) || !canBeShoved(w, next, dir, memberEndsFirst?.(next) ?? false)) return undefined;
      // CC2: the pusher must be let into the cell's terrain before the block standing there is pushed (Lexy can_actor_enter_cell
      // checks the cell's tiles before its pushables, game.js:1813-1935). The item layer is not read: Lexy mines items (game.js:1895-1905).
      // A converted CC3D level asks the same, so a block is never pushed out of a clone machine (Cc3dSimulation planStep).
      if ((usesCc2Engine(w.level) || w.cc3dPace) && !terrainLetsBlockIn(w, current, destX, destY, dir)) return undefined;
      // A thin wall, closed swivel side or closed rail side between two blocks of the chain stops the whole push.
      if (isEdgeBlocked(w, current.x, current.y, destX, destY, dir, false, 'block')) return undefined;
      line.push(next);
      current = next;
      if (bends) {
        dir = railRedirect(w, next.x, next.y, dir, 'block');
        vec = DIRECTION_VECTORS[dir];
      }
      dirsOut?.push(dir);
      continue;
    }
    if (!isCanBlockEnter(w, current, destX, destY, dir)) {
      if (refusal) noteBump(w, current, destX, destY, dir, refusal);
      return undefined;
    }
    // A player push never reaches this (the player stands behind the line) and puppets do not chain; slide pushes do.
    // A chain never ends on the live player; a lone block keeps its single-push behaviour.
    // A push made by a sliding block guards the lone block too: nothing is pushed onto the live player.
    // A push never lands on a parked player. In a player push the controlled player stands behind the pushed line, so only
    // the parked ones can be at the destination; the guard flags below keep covering the controlled player for slides,
    // puppets and trap ejections.
    // `crushParked` (an ejection from a trap on the CC2 engine) lets the block land on a parked player, who is then squished.
    if (!crushParked && w.parked.some((p) => p.alive && p.x === destX && p.y === destY)) return undefined;
    const atDest = playerAtCell(w, destX, destY);
    if ((guardPlayerCell || line.length > 1) && atDest !== undefined && !(crushParked && atDest !== w.player)) {
      return undefined;
    }
    return line;
  }
}

/**
 * Whether a push of `block` toward `requestedDir` would be accepted now: the same judgement as attemptPushBlock, with the
 * world left untouched. A monster that pushes (the CC2 rover) asks it before it chooses a step.
 */
export function canPushBlock(
  w: EpoxyWorld,
  block: RuntimeEntity,
  requestedDir: Direction,
  allowChain = true,
  guardPlayerCell = false,
  arrivalEndsFirst?: (member: RuntimeEntity) => boolean
): boolean {
  const dir = railRedirect(w, block.x, block.y, requestedDir, 'block');
  // A predicate judges each member of the line on its own (the head included): one whose arrival ends before the push is judged is at rest.
  const memberEndsFirst = arrivalEndsFirst;
  const headEndsFirst = memberEndsFirst?.(block) ?? false;
  return (
    canBeShoved(w, block, shoveJudgedDir(w, requestedDir, dir), headEndsFirst) &&
    planPushLine(w, block, dir, allowChain, guardPlayerCell, undefined, block, undefined, false, memberEndsFirst) !== undefined
  );
}

export function attemptPushBlock(
  ctx: EpoxyContext,
  block: RuntimeEntity,
  requestedDir: Direction,
  allowChain = true,
  guardPlayerCell = false,
  slider?: RuntimeEntity,
  byPlayer = false,
  crushParked = false,
  byMonsterDecision = false,
  exitFrame?: 0 | 1 | 2
): boolean {
  const w = ctx.world;
  // A block on a Chip's Challenge 2 track cell is turned onto the track when the push is one the tracks refuse.
  const dir = railRedirect(w, block.x, block.y, requestedDir, 'block');
  if (!canBeShoved(w, block, shoveJudgedDir(w, requestedDir, dir))) {
    return false;
  }
  // CC2 engine: a frame block the track turns keeps its arrows turned with it (Lexy frame_block on_rotate).
  const turnedFacing =
    usesCc2Engine(w.level) && !w.cc3dPace && dir !== requestedDir && ConfigRegistry.getEntityDef(block.type)?.pushArrows !== undefined
      ? turnFacingWithTrack(block.facing ?? block.dir, requestedDir, dir)
      : undefined;
  const refusal: PushRefusal = {};
  const dirs: Direction[] = [];
  const line = planPushLine(w, block, dir, allowChain, guardPlayerCell, refusal, slider ?? block, dirs, crushParked);
  if (!line) {
    revealBump(w, refusal);
    return false;
  }
  const bent = usesCc2Engine(w.level) && !w.cc3dPace;
  // The blocks of a push by the player, or by a block sliding into them, take a pushed step of their own (CC3D).
  const pushedStep = byPlayer || slider !== undefined;

  // Move from the far end. Each move changes the world (leaving a cell, swivels, buttons, teleports), so every
  // block is checked again just before it moves; the first failure stops the chain. Blocks already moved stay moved.
  let movedCount = 0;
  let directMoved = false;
  for (let i = line.length - 1; i >= 0; i--) {
    const member = line[i];
    if (!w.player.alive) break;
    // Still the same block at its cell and still allowed to yield. A sliding member refuses, but the directly
    // pushed block keeps the old rule (it may be pushed while it slides).
    const memberDir = dirs[i] ?? dir;
    const vec = DIRECTION_VECTORS[memberDir];
    // The arrows of a chained member are judged by the way its pusher goes (CC2 engine), not the way its own track gives.
    const judged = i === 0 ? shoveJudgedDir(w, requestedDir, dir) : bent ? (dirs[i - 1] ?? dir) : dir;
    if (getEntityAt(w, member.x, member.y) !== member || !canBeShoved(w, member, judged)) break;
    if (i > 0 && movesInSlide(w, member)) break;
    const destX = member.x + vec.dx;
    const destY = member.y + vec.dy;
    if (!isCanBlockEnter(w, member, destX, destY, memberDir)) break;
    if (i === 0) {
      // A push by the player, or by a steered puppet, turns the turret toward the push; the turret's own slide never turns it.
      const turret = getTurretDef(member.type);
      if (turret && !w.cc3dPace && turnsOnPush(turret)) member.facing = dir;
    }
    // A frame block of the chain that its own track turns keeps its arrows turned with it (Lexy frame_block on_rotate).
    if (bent && i > 0 && memberDir !== judged && ConfigRegistry.getEntityDef(member.type)?.pushArrows !== undefined) {
      member.facing = turnFacingWithTrack(member.facing ?? member.dir, judged, memberDir);
    }
    moveBlockTo(ctx, member, destX, destY, memberDir, true, pushedStep && defersArrival(w, member, destX, destY));
    // A converted CC3D level: a block the player pushed onto ice or a force floor takes a pushed step (two ticks) before
    // its first slide step; the slide goes on at one tick per wait.
    if (w.cc3dPace && byPlayer && member.isSliding && member.arrivalTicks === undefined) {
      raiseCooldown(member, CC3D_PUSHED_BLOCK_ENTRY_COOLDOWN_TICKS);
    } else if (w.cc3dPace && slider !== undefined && member !== slider && member.isSliding && member.arrivalTicks === undefined && !w.entityPassSeen.has(member.uid)) {
      // A block a sliding block pushed onto ice or a force floor starts a slide step of its own, counted from this tick on (Cc3dSimulation
      // beginStep advances it at once). Its own turn comes later in this pass and counts the same tick down again, so it starts one tick
      // longer; a member the pass has already visited needs no help.
      raiseCooldown(member, CC3D_PUSHED_BLOCK_ENTRY_COOLDOWN_TICKS);
    }
    // The frame of a block the player or a sliding block pushed (Lexy out-of-turn step, game.js:2218-2242).
    // A push of a monster's own decision (the frame-2 decision phase of a yellow tank or a rover, Lexy game.js 1753-1767) times the block
    // as one of the player's decision pushes. Known gap: onto a plain cell (floor, button, trap, teleporter, water) the block still acts at
    // once, where Lexy holds it until the step ends (pushedStep is not widened). A mirror's push (the slider is the mirror) is timed by its
    // own step (tagPushedBlock, mirrorPush).
    if (frameModelOn(w) && (byPlayer || byMonsterDecision || (slider !== undefined && slider !== member))) {
      const later = byPlayer
        ? (member.listOrdinal ?? UNLISTED_ACTOR_ORDINAL) < (w.player.listOrdinal ?? -1)
        : !byMonsterDecision && w.entities.indexOf(member) < w.entities.indexOf(slider as RuntimeEntity);
      // A slider that is not in the entity list is the probe of a clone machine releasing its block: the pushed block takes the clone's frame.
      const cloneProbe = !byPlayer && slider !== undefined && !w.entities.includes(slider);
      const press = cloneProbe ? (w.cc2ReleaseFrame ?? (w.cc2BeforePass === true ? CC2_DEFAULT_FRAME : CC2_LATE_RELEASE_FRAME)) : undefined;
      const cloneLater = cloneProbe && press === CC2_DEFAULT_FRAME && w.cc2PressOrdinal !== undefined && member.listOrdinal !== undefined && member.listOrdinal < w.cc2PressOrdinal ? 1 : 0;
      tagPushedBlock(w, member, byPlayer || byMonsterDecision, byMonsterDecision ? false : w.player.isSliding, later, cloneProbe ? undefined : (byPlayer || byMonsterDecision ? undefined : (exitFrame ?? steppingFrame(w, slider))), cloneProbe ? { press: press as number, later: cloneLater } : undefined, exitFrame !== undefined, slider !== undefined && ConfigRegistry.getEntityDef(slider.type)?.mirrorsCharacter !== undefined);
    }
    movedCount++;
    if (i === 0) directMoved = true;
  }
  if (movedCount > 1 || (movedCount > 0 && !directMoved)) w.chainPushCount++;
  if (movedCount > 0 && !directMoved) w.rejectedPushMovedBlocks = true;
  if (directMoved && turnedFacing !== undefined) block.facing = turnedFacing;
  return directMoved;
}

/**
 * The way a block's arrows are judged for a push. CC2 engine: the way pushed, before a track turns it (Lexy judges the
 * arrows on the push, game.js redirect_exit comes after); every other level judges the redirected way.
 */
function shoveJudgedDir(w: EpoxyWorld, requested: Direction, redirected: Direction): Direction {
  return usesCc2Engine(w.level) && !w.cc3dPace ? requested : redirected;
}

/** The facing after the turn that takes the pushed way `from` to the way `to` the track gave (Lexy frame_block on_rotate). */
function turnFacingWithTrack(facing: Direction, from: Direction, to: Direction): Direction {
  for (let quarterTurns = 0; quarterTurns < QUARTER_TURNS_IN_CIRCLE; quarterTurns++) {
    if (turnClockwise(from, quarterTurns) === to) return turnClockwise(facing, quarterTurns);
  }
  return facing;
}

/**
 * Whether the step of a block the player pushes ends later than the push: a CC3D block (Cc3dSimulation.beginStep gives it
 * the player's four ticks) or a block of a CC2-engine level onto a cell that is not ice or a force floor (a teleporter
 * included: the block goes through when its step ends), which are the cells it enters at the fast pace.
 */
function defersArrival(w: EpoxyWorld, block: RuntimeEntity, destX: number, destY: number): boolean {
  if (!usesCc2Engine(w.level) && !playsAsCc3dBlock(w, block.type)) return false;
  return arrivesAtStepEnd(w, destX, destY);
}

/**
 * Whether a block that reaches this cell takes a whole step to do so: not onto ice or a force floor, which act at once. On the CC3D
 * pace a bomb lying on the cell covers that floor, so it acts when the step ends (cc3dEvidenceBombAndWall.test.ts). On the CC2
 * engine (Lexy on_arrive, game.js 2177-2194: only ice and force floors shorten a step) and on the CC3D pace
 * (cc3dEvidenceCloneTiming.test.ts) a teleporter is a step-end cell too: the block teleports when the step ends, the unpowered red
 * pad (teleportsToSelf) included. Every other engine keeps the old timing: a teleporter acts at once.
 */
export function arrivesAtStepEnd(w: EpoxyWorld, x: number, y: number): boolean {
  const item = w.items[y][x];
  if (w.cc3dPace && item !== null && ConfigRegistry.getTile(item).hazard === 'bomb') return true;
  const tile = ConfigRegistry.getTile(w.terrain[y][x]);
  if (usesCc2Engine(w.level) || w.cc3dPace) return tile.slideType === undefined;
  return tile.slideType === undefined && tile.isTeleporter !== true && tile.teleportsToSelf !== true;
}

/** Whether a push is one the player's step carries: the block's cell is his to enter when the push is made. */
export function isCc3dPush(w: EpoxyWorld, block: RuntimeEntity): boolean {
  return playsAsCc3dBlock(w, block.type);
}

/**
 * Whether an entity type moves by the CC3D block rules: a block that stops at a wall (the CC3D blocks), or a turret of a converted
 * CC3D level (a CC3D bot is a block that fires; the native turrets keep the bouncing block of the Epoxy rules).
 */
function playsAsCc3dBlock(w: EpoxyWorld, type: string): boolean {
  const def = ConfigRegistry.getEntityDef(type);
  return def?.stopsAtWall === true || (w.cc3dPace && def?.turretBeam !== undefined) || isCc3dReflector(w, type);
}

/**
 * Whether a type is a reflector of a converted CC3D level, a one-sided mirror there: CC3D plays it as a block that stops at what
 * refuses it, takes a step to arrive, refuses items, fire, dirt and gravel, and crushes a monster it slides into. The native
 * one-sided mirrors keep the Epoxy rules (cc3dEvidenceReflector.test.ts).
 */
function isCc3dReflector(w: EpoxyWorld, type: string): boolean {
  return w.cc3dPace && ConfigRegistry.getEntityDef(type)?.mirrorFrontCorner !== undefined;
}

/**
 * CC2 engine: a clone machine, the exit and a socket with no chip left bar the dirt block only among the blocks (Lexy cloner, exit and
 * socket blocks_collision hold block_cc1 and not block_cc2; tiletypes.js:1693, 3509-3521, defs.js:92-93; the socket blocks every
 * actor but a ghost while chips remain), so an ice or frame block is pushed onto them. The type check stays in code: the tile carries
 * no typed list. The thieves (boots and keys) admit them too: Lexy thief_tools and thief_keys bar only block_cc1 and monster_typical
 * (tiletypes.js:1236-1261). A block takes nothing from a thief: only the player's step runs the theft.
 */
function cc2AdmitsBlock(w: EpoxyWorld, destTile: TileDefinition, block: RuntimeEntity): boolean {
  if (!usesCc2Engine(w.level) || w.cc3dPace || block.type === CC2_DIRT_BLOCK_TYPE) return false;
  return destTile.isCloneMachine === true || destTile.isLevelExit === true || destTile.stealsBoots === true || destTile.stealsKeys === true || (destTile.requiresAllChips === true && w.chipsRemaining <= 0);
}

/** Whether a type is a turret of a converted CC3D level: a bot, which enters the cells by the rules of a CC3D block. */
function isCc3dTurret(w: EpoxyWorld, type: string): boolean {
  return w.cc3dPace && getTurretDef(type) !== undefined;
}

/**
 * Whether a tile keeps a block out although it admits blocks (the CC3D dirt and slime bar mirrors and turrets). A bot of a
 * converted CC3D level is the exception on a tile a block clears (the dirt): CC3D bars the reflector only (cc3dTerrainRules.hazardAdmits).
 */
function barsBlock(w: EpoxyWorld, destTile: TileDefinition, block: RuntimeEntity): boolean {
  // CC3D gravel refuses a reflector; the tile itself admits the native mirrors, so the rule is here and not in tiles.json.
  if (destTile.id === GRAVEL_TILE_ID && isCc3dReflector(w, block.type)) return true;
  if (destTile.barsBlocks?.includes(block.type) !== true) return false;
  return !(isCc3dTurret(w, block.type) && destTile.blockClearsTo !== undefined);
}

/** The hazard a CC3D bot or reflector refuses besides the ones its definition lists: neither enters fire (only the ice block does). */
const CC3D_UNLISTED_REFUSED_HAZARD = 'fire';

/** Whether a block refuses to enter a hazard cell. */
function refusesHazard(w: EpoxyWorld, type: string, hazard: NonNullable<TileDefinition['hazard']>): boolean {
  if (ConfigRegistry.getEntityDef(type)?.refusesHazards?.includes(hazard) === true) return true;
  return (isCc3dTurret(w, type) || isCc3dReflector(w, type)) && hazard === CC3D_UNLISTED_REFUSED_HAZARD;
}

/**
 * On a converted CC3D level a bomb on top of its cell acts for the whole cell (cc3dTerrainRules.terrainAdmits), so the floor
 * under it refuses no block and no monster: what steps in sets it off. A bomb kept under a door, a gate or a false wall does not act:
 * the cover, which is then the terrain, decides (cc3dEvidenceBombAndWall.test.ts).
 */
export function holdsCc3dBomb(w: EpoxyWorld, x: number, y: number): boolean {
  const item = w.items[y][x];
  if (!w.cc3dPace || item === null || ConfigRegistry.getTile(item).hazard !== 'bomb') return false;
  const cover = ConfigRegistry.getTile(w.terrain[y][x]);
  return cover.requiredKey === undefined && cover.requiresAllChips !== true && cover.id !== BLUE_WALL_FAKE_TILE_ID;
}

/**
 * Whether the tile of a cell keeps every block out. The bridge a colour block left does on a native level; on a converted
 * CC3D level it is plain floor, where a further block rests and is pushed on (cc3dEvidenceBridge.test.ts).
 */
function tileBarsEveryBlock(w: EpoxyWorld, tile: TileDefinition): boolean {
  return tile.blocksBlocks === true && !(w.cc3dPace && tile.floatingBlockColor !== undefined);
}

/** Whether the terrain of a cell (tile, thin walls, swivel edges) lets a block in, with its items and occupants left aside. */
function terrainLetsBlockIn(w: EpoxyWorld, block: RuntimeEntity, destX: number, destY: number, dir: Direction): boolean {
  if (!isInBounds(w, destX, destY)) return false;
  if (isEdgeBlocked(w, block.x, block.y, destX, destY, dir, false, 'block')) return false;
  const destTile = ConfigRegistry.getTile(w.terrain[destY][destX]);
  const slidesOver = ConfigRegistry.getEntityDef(block.type)?.slidesOverTiles?.includes(destTile.id) === true;
  if (!destTile.passableByBlock && !isOpenFishGate(w, destTile) && !slidesOver && !cc2AdmitsBlock(w, destTile, block)) return false;
  if (barsBlock(w, destTile, block)) return false;
  return !tileBarsEveryBlock(w, destTile);
}

export function isCanBlockEnter(
  w: EpoxyWorld,
  block: RuntimeEntity,
  destX: number,
  destY: number,
  dir: Direction,
  crushable?: RuntimeEntity,
  sidesJudged = false
): boolean {
  if (!isInBounds(w, destX, destY)) return false;
  // `sidesJudged`: the caller has checked the sides of the two cells by its own rule.
  if (!sidesJudged && isEdgeBlocked(w, block.x, block.y, destX, destY, dir, false, 'block')) return false;

  const destTile = ConfigRegistry.getTile(w.terrain[destY][destX]);
  const destItem = w.items[destY][destX];
  const onBomb = holdsCc3dBomb(w, destX, destY);
  // A block of the CC3D ice kind slides over some tiles that refuse the others (the thieves), without changing them.
  const slidesOver = ConfigRegistry.getEntityDef(block.type)?.slidesOverTiles?.includes(destTile.id) === true;
  if (!onBomb && !destTile.passableByBlock && !isOpenFishGate(w, destTile) && !slidesOver && !cc2AdmitsBlock(w, destTile, block)) return false;
  // A tile may bar some blocks although it admits the others (the CC3D dirt and slime bar mirrors and turrets).
  if (!onBomb && barsBlock(w, destTile, block)) return false;
  // CC2 engine: a hint bars the dirt block only (Lexy: hint blocks_collision holds block_cc1, which the other blocks lack).
  if (destTile.showsHint === true && block.type === CC2_DIRT_BLOCK_TYPE && usesCc2Engine(w.level)) return false;
  // Classic CC1 import (Lynx tileRules): the hint admits Chip only, so every block is barred from it.
  if (destTile.showsHint === true && isClassicCc1(w)) return false;
  // Classic CC1 import: chips, boots and the yellow and green keys admit Chip only; red and blue keys admit blocks.
  if (destItem !== null && isClassicCc1(w) && CC1_CHIP_ONLY_ITEMS.includes(destItem)) return false;
  // An item that bars blocks (the toggle clock) keeps them out of its cell.
  if (destItem !== null && ConfigRegistry.getTile(destItem).blocksBlocks === true) return false;
  // CC2 engine: lit dynamite is an actor that bars every block (Lexy dynamite_lit blocks_collision all).
  if (destItem !== null && usesCc2Engine(w.level)) {
    const itemTile = ConfigRegistry.getTile(destItem);
    if (itemTile.cc2Dynamite === true && itemTile.litCharge === true) return false;
  }
  // On a CC2-engine level the dirt block is also kept out of the cells holding chips, keys and bonus items.
  if (
    destItem !== null &&
    block.type === CC2_DIRT_BLOCK_TYPE &&
    usesCc2Engine(w.level) &&
    ConfigRegistry.getTile(destItem).blocksDirtBlock === true
  ) {
    return false;
  }
  // A block of the CC3D rules keeps out of any item except a bomb, which it sets off.
  if (
    destItem !== null &&
    (ConfigRegistry.getEntityDef(block.type)?.refusesItems === true || isCc3dTurret(w, block.type) || isCc3dReflector(w, block.type)) &&
    ConfigRegistry.getTile(destItem).hazard !== 'bomb' &&
    // A lit charge blocks nothing outside the CC2 engine and the CC3D pace.
    !(ConfigRegistry.getTile(destItem).litCharge === true && !usesCc2Engine(w.level) && !w.cc3dPace && !w.ccRules)
  ) {
    return false;
  }
  if (!onBomb && tileBarsEveryBlock(w, destTile)) return false;
  if (!onBomb && destTile.hazard && refusesHazard(w, block.type, destTile.hazard)) {
    return false;
  }

  const existingEntity = getEntityAt(w, destX, destY);
  if (existingEntity && existingEntity !== crushable) return false;
  // A block never rides into a player in a helmet: it is stopped, as it would be by a monster.
  if (shieldedPlayerAt(w, destX, destY)) return false;
  // A flying shot is no occupant, but a block never rides into it.
  if (w.shots.length > 0 && shotAt(w, destX, destY)) return false;

  return true;
}

export function moveBlockTo(
  ctx: EpoxyContext,
  block: RuntimeEntity,
  destX: number,
  destY: number,
  dir: Direction,
  allowTeleport = true,
  deferArrival = false,
  stepTicks?: number
): void {
  const w = ctx.world;
  // A clone spawns in place and leaves no cell behind.
  if (block.x !== destX || block.y !== destY) {
    leaveSwivel(w, block.x, block.y, dir);
    leaveCell(w, block.x, block.y, { leaver: block });
  }
  placeEntity(w, block, destX, destY);
  block.dir = dir;
  // A block that steps before it left its teleport pad by itself (a push) owes that exit no longer.
  // Only a converted CC3D level leaves a block resting on a pad with an exit due (see teleportEntity's landOnPad).
  if (w.cc3dPace) delete block.teleportExit;
  faceTurretStep(w, block, dir);
  // A new step forgets the frame the last one ended at (a clone path sets it again after this call).
  delete block.cc2Frame;
  // CC2 engine: a block that lands on a slide cell has a slide mode there (Lexy current_slide_mode, game.js:187); one that lands
  // elsewhere has none. The push judgement of a jammed block reads the marker, set sparsely (true or absent).
  if (usesCc2Engine(w.level) && !w.cc3dPace) {
    if (ConfigRegistry.getTile(w.terrain[destY][destX]).slideType !== undefined) block.cc2SlideArrived = true;
    else delete block.cc2SlideArrived;
    // Every step attempt spends the queued push (Lexy attempt_step clears pending_push, game.js:2159).
    delete block.cc2PendingPush;
    delete block.cc2PendingPull;
    delete block.cc2PullFirst;
  }
  eraseSplash(w, destX, destY);
  enterSwivel(w, destX, destY, dir);

  const crushed = playerAtCell(w, destX, destY);
  // A helmet shields from the block (a teleport or clone arrival can still land on the player): the player lives.
  if (crushed !== undefined && !shieldedFromContact(crushed)) {
    killPlayerAt(ctx, crushed, 'hud.messages.death_block', 'death');
    return;
  }

  // A block of the CC3D rules takes its step to finish: it holds its cell now and the cell acts on it when the step ends.
  if (deferArrival) {
    // A block the running pass has already visited has missed this tick's countdown: it counts the tick of its push now.
    const ticks = stepTicks ?? (usesCc2Engine(w.level) ? CC2_PUSH_STEP_TICKS : CC3D_PUSH_STEP_TICKS);
    const seen = w.entityPassSeen.has(block.uid);
    if (w.cc3dPace) setCountdown(slowsCountdowns(w), block, 'arrivalTicks', ticks, seen);
    else block.arrivalTicks = ticks - (seen ? 1 : 0);
    // A converted CC3D level: the blue control works as the step onto it starts (Cc3dSimulation onStartEntering).
    if (w.cc3dPace && ConfigRegistry.getTile(w.terrain[destY][destX]).buttonAction === BLUE_REVERSE_ACTION) ctx.triggerButton(destX, destY, BLUE_REVERSE_ACTION);
    return;
  }
  settleBlockArrival(ctx, block, dir, allowTeleport, false);
}

/**
 * Ticks a block waits between two cells of a slide: a block of the CC3D rules slides at the fast pace (a cell every two
 * ticks, Cc3dSimulation STEP_TICKS.fast), like one of a classic-rules level.
 *
 * Blocks ride force floors at slideCooldownTicks (no +1), so they move faster than players and mirrors. Kept on purpose:
 * changing it would move the bundled replays.
 */
function blockSlideCooldown(w: EpoxyWorld, type: string): number {
  return w.ccRules || playsAsCc3dBlock(w, type) ? CC_BLOCK_SLIDE_COOLDOWN_TICKS : ConfigRegistry.getGame().timing.slideCooldownTicks;
}

/**
 * The wait of a block that has reached a slide cell, before its next slide step. On the CC3D pace it is what is left of a
 * step one tick longer whose first tick is the one the block moved in (cc3dCountdown).
 */
function startSlideWait(w: EpoxyWorld, block: RuntimeEntity): void {
  const wait = blockSlideCooldown(w, block.type);
  if (w.cc3dPace) setCountdown(slowsCountdowns(w), block, 'cooldownTicks', wait + 1, true);
  else block.cooldownTicks = wait;
}

/**
 * The cell a block has just reached acts on it: dirt, water, slime, fire, a bomb, a button, a teleporter, ice. Runs at
 * once for most blocks and, for a CC3D block the player pushed, when its step ends (Cc3dSimulation.onArrival).
 */
export function settleBlockArrival(ctx: EpoxyContext, block: RuntimeEntity, dir: Direction, allowTeleport: boolean, stepEnded = true): void {
  const w = ctx.world;
  const destX = block.x;
  const destY = block.y;
  let blockDef = ConfigRegistry.getEntityDef(block.type);
  const tileId = w.terrain[destY][destX];
  const tile = ConfigRegistry.getTile(tileId);
  const itemId = w.items[destY][destX];

  // Classic CC1 import (Lynx tileRules keyBlue arrival): a block arriving on a blue key destroys it; a red key stays.
  if (itemId === CC1_BLOCK_DESTROYED_KEY && isClassicCc1(w)) w.items[destY][destX] = null;

  // CC2 engine: a block that enters a socket with no chip left opens it, as the player does (Lexy socket.on_arrive, tiletypes.js
  // 3514-3519). Only an ice or frame block gets in (cc2AdmitsBlock). An open fish gate is consumed below, as it was.
  if (tile.requiresAllChips === true && usesCc2Engine(w.level) && !w.cc3dPace && w.chipsRemaining <= 0 && !isOpenFishGate(w, tile)) {
    w.terrain[destY][destX] = takeRevealedTerrain(w, destX, destY) ?? (tile.transformsToOnUnlock || FLOOR_TILE_ID);
    w.gridMutatedByMove = true;
    w.beamDirty = true;
    AudioManager.playSfx('socket');
    ctx.emitVisual('unlock', destX, destY, 'yellow');
  }

  // Format 15, the CC3D dirt: a block it admits clears it and survives, unless the tile keeps it as it is for that block.
  if (tile.blockClearsTo !== undefined && tile.keptBy?.includes(block.type) !== true) {
    w.terrain[destY][destX] = tile.blockClearsTo;
  }

  if (itemId && ConfigRegistry.getTile(itemId).hazard === 'bomb' && blockDef?.destroyedByBomb) {
    // Read before the kill: the press of the destroyed block still runs, and the trap hook needs where it is listed.
    const bombedPresserOrdinal = block.listOrdinal;
    w.items[destY][destX] = spentBombItem(itemId);
    // On a CC2-engine level the blast of any block a bomb destroys bars the real player like the splash of a block in water.
    if (usesCc2Engine(w.level)) leaveBlockSplash(w, destX, destY, true);
    removeEntity(w, block.uid);
    AudioManager.playSfx('bomb');
    ctx.emitVisual('explosion', destX, destY);
    // CC2 engine, partial (buttons only; the yellow button, the light switch and pulse and the hold trap are not modelled): the arrival
    // goes on down the layers after the bomb killed the block, so the button under it is still pressed (Lexy step_on_cell walks every
    // layer, game.js:2316-2365; bomb.on_stand kills, the button's on_arrive still runs; tiletypes.js:1161-1180).
    if (usesCc2Engine(w.level) && !w.cc3dPace && tile.buttonAction && tile.buttonWorkedBy !== 'player') {
      if (w.cc2BlockEject === true && tile.buttonAction === BLUE_REVERSE_ACTION) {
        // A block a trap ejected onto a bomb on a blue button: the press is queued behind the removal, as for a block that lands on the button.
        markBombRemovalApplied(w, block.uid);
        w.ccArrivals.push({ uid: block.uid, x: destX, y: destY, action: tile.buttonAction, due: w.ccMonsterClock + CC2_EJECTED_BLOCK_BLUE_PRESS_PASSES, afterRemoval: true });
      } else {
        ctx.triggerButton(destX, destY, tile.buttonAction);
      }
    }
    // Wave 31: a brown button keeps the press of the destroyed block for good (no departure) and the traps it opens eject (Lexy
    // button_brown on_arrive still runs after the bomb killed the block).
    if (tile.buttonAction === 'hold_trap' && usesCc2Engine(w.level) && !w.cc3dPace) {
      ejectTrapsOpenedBy(ctx, destX, destY, { presser: 'block', lead: true, extraTick: blockPressExtraTick(w), presserOrdinal: bombedPresserOrdinal, latches: true });
    }
    return;
  }

  if (tile.hazard === 'water') {
    if (usesCc2Engine(w.level)) leaveBlockSplash(w, destX, destY, false);
    // CC2 engine: water that swallows a frame (arrow) block becomes floor, not dirt (Lexy water.on_arrive).
    const frameFloor = usesCc2Engine(w.level) && blockDef?.waterBecomesFloorCc2 === true;
    const filled = frameFloor ? FLOOR_TILE_ID : blockDef?.waterTransformsTo || tile.blockTransformsTo || SUNK_BLOCK_TILE_ID;
    // On a CC2-engine level the fill is the CC2 form of that tile when it has one (CC2 dirt stops only the dirt block).
    w.terrain[destY][destX] = (usesCc2Engine(w.level) ? ConfigRegistry.getTile(filled).cc2Twin : undefined) || filled;
    removeEntity(w, block.uid);
    AudioManager.playSfx('splash');
    ctx.emitVisual('splash', destX, destY);
    return;
  }

  if (tile.hazard === 'slime') {
    w.terrain[destY][destX] = tile.blockTransformsTo || FLOOR_TILE_ID;
    AudioManager.playSfx('splash');
    ctx.emitVisual('splash', destX, destY, slimeSplashColorKey(tile));
    // A block the slime lists (CC2 slime: dirt and ice blocks; CC3D slime: dirt, ice and colour blocks) clears it and survives;
    // any other block is used up.
    if (tile.clearedByBlocks?.includes(block.type) !== true) {
      removeEntity(w, block.uid);
      return;
    }
  }

  // CC2 engine: a lit flame jet burns every block that is not fireproof (Lexy flame_jet_on on_stand; the dirt block is
  // fireproof, tiletypes.js dirt_block). The ice block explodes like the others, it does not melt to water on a jet.
  if (tile.burnsOccupants === true && block.type !== CC2_DIRT_BLOCK_TYPE && usesCc2Engine(w.level) && !w.cc3dPace) {
    // The block dies as an explosion actor (Lexy kill_actor 'explosion'), which bars the real player like a bomb kill.
    leaveBlockSplash(w, destX, destY, true);
    removeEntity(w, block.uid);
    AudioManager.playSfx('burn');
    ctx.emitVisual('explosion', destX, destY);
    return;
  }

  if (tile.hazard === 'fire' && (blockDef?.destroyedByFire || cc2FrameBlockBurns(w, blockDef))) {
    const meltsTo = blockDef?.destroyedByFire ? blockDef.meltsInFireTo : undefined;
    if (meltsTo) {
      w.terrain[destY][destX] = meltsTo;
      // CC2 engine: the melt transmutes the block into a splash on the new water, which bars the real player alone.
      if (usesCc2Engine(w.level)) leaveSplash(w, destX, destY);
    }
    removeEntity(w, block.uid);
    AudioManager.playSfx('burn');
    if (!blockDef?.destroyedByFire) ctx.emitVisual('explosion', destX, destY);
    return;
  }

  // A CC2 transmogrifier changes the block that arrives on it into the one its table names; only the type changes.
  if (tile.transmogrifyTable === 'cc2' && blockDef?.transmogrifiesToCc2 !== undefined) {
    block.type = blockDef.transmogrifiesToCc2;
    blockDef = ConfigRegistry.getEntityDef(block.type);
  }

  // The first block into an open fish gate turns it into what it hid. CC3D judges the arrival on the gate and does not
  // judge it again on what shows (a block that clears a gate over water stays on the water), so neither does Epoxy.
  if (isOpenFishGate(w, tile)) consumeFishGate(ctx, destX, destY);

  // A turn plate turns the arrows of an arrow block that arrives on it; a destroyed block never gets here.
  if (tile.facingTurn !== undefined && blockDef?.pushArrows !== undefined) {
    block.facing = turnClockwise(block.facing ?? block.dir, tile.facingTurn);
  }

  notePulseArrival(w, destX, destY, block);

  // CC2 engine, frame pre-pass: a block that arrives on an orange button works its flame jet at once (see pressOrangeButtonAtArrival).
  if ((w.cc2SettleFrame !== undefined || w.cc2PrePassStepping === true) && usesCc2Engine(w.level) && !w.cc3dPace) {
    pressOrangeButtonAtArrival(ctx, destX, destY);
    if (!w.player.alive) return;
  }

  // CC2 engine: a block arriving on the yellow button sets the pending decision of the yellow tanks, at its step end.
  if (tile.buttonAction === STEER_MONSTERS_ACTION && usesCc2Engine(w.level)) {
    const passesCounted = w.ccPassOpen ? w.ccMonsterClock : w.ccMonsterClock + 1;
    // Lexy button_yellow on_arrive fires in the frame the step ends (tiletypes.js:2241-2250) and the tank decides in frame 2 of that tic: a
    // block that settles at its step end turns the tanks at once, one that settled at its push turns them when its step of four ends.
    if (w.cc3dPace) markYellowButtonArrival(w, dir, passesCounted + block.cooldownTicks + 1);
    else if (stepEnded) markYellowButtonArrival(w, dir, undefined, false, { frame: w.cc2SettleFrame ?? CC2_DEFAULT_FRAME, ordinal: block.listOrdinal });
    else markYellowButtonArrival(w, dir, passesCounted + CC2_PUSH_STEP_TICKS - CC2_BLOCK_YELLOW_BUTTON_EARLY_PASSES, true);
  }

  // A button worked by the player alone (a steering pad) does nothing when a block slides onto it.
  // A converted CC3D block whose step ends on a blue control has worked it as the step started (moveBlockTo).
  const workedAtStart = w.cc3dPace && stepEnded && tile.buttonAction === BLUE_REVERSE_ACTION;
  if (tile.buttonAction && tile.buttonWorkedBy !== 'player' && !workedAtStart) {
    // CC2 engine: the block is guarded from a push while its press runs; re-entrant, a nested arrival restores the outer uid.
    const outerPressing = w.cc2PressingBlockUid;
    if (usesCc2Engine(w.level) && !w.cc3dPace) w.cc2PressingBlockUid = block.uid;
    try {
      if (w.cc2BlockEject === true && tile.buttonAction === BLUE_REVERSE_ACTION && usesCc2Engine(w.level) && !w.cc3dPace) {
        // A block a trap ejected onto a blue button presses it a few passes later (the tanks turn at their next decision after it).
        w.ccArrivals.push({ uid: block.uid, x: destX, y: destY, action: tile.buttonAction, due: w.ccMonsterClock + CC2_EJECTED_BLOCK_BLUE_PRESS_PASSES });
      } else {
        ctx.triggerButton(destX, destY, tile.buttonAction);
      }
    } finally {
      if (outerPressing === undefined) delete w.cc2PressingBlockUid;
      else w.cc2PressingBlockUid = outerPressing;
    }
    if (!w.player.alive) return;
  }
  // Wave 31: the brown press of the arrival ejects what the traps it opens hold, out of turn (Lexy trap add_press, tiletypes.js:1764-1779).
  if (tile.buttonAction === 'hold_trap' && usesCc2Engine(w.level) && !w.cc3dPace) {
    ejectTrapsOpenedBy(ctx, destX, destY, { presser: 'block', lead: true, extraTick: blockPressExtraTick(w), presserOrdinal: block.listOrdinal });
    if (!w.player.alive) return;
  }

  // A jump resolves the arrival (and the sliding state) at the exit itself.
  if ((tile.isTeleporter || tile.teleportsToSelf) && allowTeleport) {
    // CC2 engine: a push queued during the arrival is the decision after the jump: the block jumps by its own direction and leaves the
    // destination pad by the push (Lexy pending_push, game.js:1703-1710).
    const queued = usesCc2Engine(w.level) && !w.cc3dPace ? block.cc2PendingPush : undefined;
    if (queued !== undefined) delete block.cc2PendingPush;
    // CC3D: the block lands on the destination pad and steps out on its next turn (see stepSlidingBlock).
    if (ctx.teleportEntity(block, destX, destY, dir, w.cc3dPace, queued)) return;
    if (queued === undefined && padHoldsExit(w, destX, destY) && w.entities.includes(block)) {
      holdBlockOnPad(w, block, dir);
      return;
    }
  }

  const updatedTile = ConfigRegistry.getTile(w.terrain[block.y][block.x]);
  if (updatedTile.slideType === 'ice' && blockDef?.slidesOnIce) {
    block.dir = updatedTile.deflectionMap?.[dir] || dir;
    block.isSliding = true;
    startSlideWait(w, block);
  } else if (updatedTile.slideType === 'force' && blockDef?.slidesOnForce) {
    // Wave 35 (RFB): on a one-player CC2 level a block's step onto a turning floor draws when it ends (Lexy on_stand at the arrival frame).
    const rffDeferred = updatedTile.forceCycle === true && rffActive(w);
    if (rffDeferred) rffDefer(block, rffStepStart(w, w.cc2PrePassStepping === true ? w.cc2PrePassFrame : undefined));
    block.dir =
      (rffDeferred ? null : forceCycleArrival(w, updatedTile)) ??
      (updatedTile.forceDirection === 'RANDOM' && isNativeBlockEngine(w)
        ? ORDERED_DIRECTIONS[w.rng.nextInt(0, ORDERED_DIRECTIONS.length - 1)]
        : updatedTile.forceDirection === 'RANDOM' || !updatedTile.forceDirection
          ? dir
          : updatedTile.forceDirection);
    block.isSliding = true;
    startSlideWait(w, block);
  } else {
    block.isSliding = false;
  }
}

/** True on the native engine: not classic rules, not the CC3D pace, not the CC2 engine. */
function isNativeBlockEngine(w: EpoxyWorld): boolean {
  return !w.ccRules && !w.cc3dPace && !usesCc2Engine(w.level);
}

/**
 * A sliding block that reaches a resting block it chains into pushes it along the slide. Never pushes a sliding
 * block, never ends a push on the live player. Counts as a chain push; a slide happens in the tick, not in a
 * player move, so the move-level partial-push flag is left as it was.
 */
export function slidePushesAhead(ctx: EpoxyContext, slider: RuntimeEntity, nx: number, ny: number, dir: Direction): boolean {
  const w = ctx.world;
  if (!isInBounds(w, nx, ny)) return false;
  if (isEdgeBlocked(w, slider.x, slider.y, nx, ny, dir, false, 'block')) return false;
  const ahead = getEntityAt(w, nx, ny);
  if (!ahead || ahead.kind !== 'block' || movesInSlide(w, ahead) || !chainsInto(slider, ahead)) return false;
  // CC2 engine: the slider must be let into the cell's terrain before the block standing there is pushed (a block resting on a closed
  // toggle wall stays: Lexy can_actor_enter_cell is refused by the terrain before it reaches the pushables, game.js:1813-1935).
  // A converted CC3D level asks the same of a slide.
  if ((usesCc2Engine(w.level) || w.cc3dPace) && !terrainLetsBlockIn(w, slider, nx, ny, dir)) return false;
  // CC2 engine: the slide refuses a block ahead that is in a slide mode itself (it is refused, not queued: Lexy can_actor_enter_cell).
  if (usesCc2Engine(w.level) && !w.cc3dPace && leavesSlideModeBlock(w, slider, ahead)) return false;
  const flagBefore = w.rejectedPushMovedBlocks;
  const countBefore = w.chainPushCount;
  const pushed = attemptPushBlock(ctx, ahead, dir, true, true, slider);
  w.rejectedPushMovedBlocks = flagBefore;
  if (pushed) w.chainPushCount = countBefore + 1;
  return pushed;
}

/**
 * CC2 engine: a block in the cell ahead whose step ends in this pass has ended it before the block behind moves (Lexy ends a step
 * at the start of the tic, ahead of the moves), whatever their order in the entity list: a block sunk in the water ahead has
 * filled it by then.
 */
function settleAheadEarly(ctx: EpoxyContext, x: number, y: number): void {
  const w = ctx.world;
  if (!isInBounds(w, x, y)) return;
  const ahead = getEntityAt(w, x, y);
  if (ahead === undefined || ahead.kind !== 'block' || ahead.arrivalTicks === undefined || ahead.arrivalTicks > 1) return;
  if (w.turnSpent.get(ahead.uid) === w.ccMonsterClock) return;
  // A block whose arrival the frame pre-pass holds ends it there; one the pre-pass moved has had its turn.
  if (ahead.cc2ArrivalWait !== undefined || ahead.cc2PrePassMoved === true) return;
  delete ahead.arrivalTicks;
  w.turnSpent.set(ahead.uid, w.ccMonsterClock);
  settleBlockArrival(ctx, ahead, ahead.dir, true);
}

/**
 * What one block step reports to the entity loop. `refusedOnForce` is set when the block stood on a force floor and its
 * slide was refused: on a fixed force floor under the frame model the caller tags it to retry in the next frame (frame 0 of the next tic,
 * or frame 1 after a frame-0 refusal); on a turning or random floor, or off the frame model, it collects it in a local list and tries it once
 * more after the pass. It is never stored on the world.
 */
export interface BlockStepResult {
  refusedOnForce?: true;
  /** The way the refused slide was going: set only when another actor or block refused it (never terrain), for the retry to reuse. */
  retryDir?: Direction;
}

/** The result of a block step that was not refused on a force floor. */
const BLOCK_STEP_DONE: BlockStepResult = Object.freeze({});
/** The result of a block step whose slide was refused on a force floor. */
const BLOCK_STEP_REFUSED_ON_FORCE: BlockStepResult = Object.freeze({ refusedOnForce: true as const });

/**
 * CC2 engine: a block at rest on a force floor is carried by it (the floor acts on what stands on it every tick, not only
 * on arrival). A turning force floor draws its next direction from the shared turn, as for an arrival; a random floor
 * without a turn has no direction to give.
 */
function takeForceFloorDrift(w: EpoxyWorld, entity: RuntimeEntity): void {
  const here = ConfigRegistry.getTile(w.terrain[entity.y][entity.x]);
  if (here.slideType !== 'force') return;
  const def = ConfigRegistry.getEntityDef(entity.type);
  if (def?.slidesOnForce !== true) return;
  const dir = forceCycleArrival(w, here) ?? (here.forceDirection === 'RANDOM' ? undefined : here.forceDirection);
  if (dir === undefined) return;
  entity.isSliding = true;
  entity.dir = dir;
  clearCooldown(entity);
}

/** CC2 engine: the block stays on the pad with its forced exit, tried from the frame after the refusal (frame 2 is the main pass). */
function holdBlockOnPad(w: EpoxyWorld, block: RuntimeEntity, dir: Direction): void {
  block.dir = dir;
  block.isSliding = true;
  clearCooldown(block);
  delete block.cc2SlideFrame;
  delete block.cc2SlideDue;
  if (w.cc2SettleFrame === 1) return;
  block.cc2SlideFrame = w.cc2SettleFrame === 0 ? 1 : 0;
  block.cc2SlideDue = 1;
}

/** Whether the block is held on a pad by a refused forced exit (see padHoldsExit). */
export function isBlockHeldOnPad(w: EpoxyWorld, block: RuntimeEntity): boolean {
  return block.isSliding && block.arrivalTicks === undefined && padHoldsExit(w, block.x, block.y);
}

/** Queues a push or a hook pull on a block held on a pad: it is the block's next own move. */
export function queueOnHeldBlock(block: RuntimeEntity, dir: Direction): void {
  block.cc2PendingPush = dir;
  if (block.arrivalTicks !== undefined) return;
  delete block.cc2SlideFrame;
  delete block.cc2SlideDue;
  clearCooldown(block);
}

/**
 * Whether a slide step from a cell of tile `from` is the last one of a CC3D slide: the block leaves ice or a force floor for a plain
 * cell, which acts on it only when this fast step ends. Until then it refuses a push, a chain and a melt
 * (cc3dEvidenceSlideOff.test.ts).
 */
function slidesOffCc3d(w: EpoxyWorld, block: RuntimeEntity, destX: number, destY: number, from: TileDefinition): boolean {
  return w.cc3dPace && from.slideType !== undefined && defersArrival(w, block, destX, destY);
}

/** Advances one block of the entity loop by a tick: a block moves only while it slides. */
export function stepSlidingBlock(ctx: EpoxyContext, entity: RuntimeEntity): BlockStepResult {
  const w = ctx.world;
  // A block whose step already ended this pass (see settleAheadEarly) has had its turn.
  if (usesCc2Engine(w.level) && w.turnSpent.get(entity.uid) === w.ccMonsterClock) return BLOCK_STEP_DONE;
  // A block whose plain step ends in a later pre-pass waits for it; a block tagged with a slide frame 0 or 1 moves in the pre-pass only.
  if (entity.cc2ArrivalWait !== undefined) return BLOCK_STEP_DONE;
  // A block a mirror's hook pulls first is not done for the pass by a move of the pre-pass: its pull is a move of its own (cc2PullFirst).
  const pullsFirst = entity.cc2PullFirst === true && entity.cc2PendingPull !== undefined && !entity.isSliding;
  if (entity.cc2PrePassMoved === true && w.cc2PrePassStepping !== true && !pullsFirst) return BLOCK_STEP_DONE;
  if (entity.cc2SlideFrame !== undefined && w.cc2PrePassStepping !== true && entity.arrivalTicks === undefined) {
    if (entity.isSliding) return BLOCK_STEP_DONE;
    delete entity.cc2SlideFrame;
    delete entity.cc2SlideDue;
  }
  // A pushed CC3D block finishing its step: the cell acts on it when the step ends.
  if (entity.arrivalTicks !== undefined) {
    if (w.cc3dPace) countDown(slowsCountdowns(w), entity, 'arrivalTicks');
    else entity.arrivalTicks--;
    if (usesCc2Engine(w.level)) w.turnSpent.set(entity.uid, w.ccMonsterClock);
    if (entity.arrivalTicks <= 0) {
      delete entity.arrivalTicks;
      settleBlockArrival(ctx, entity, entity.dir, true);
    }
    return BLOCK_STEP_DONE;
  }
  // CC2 engine: a hook pull of the player is the block's own move of this pass, made at its turn; refused, the block stays (Lexy
  // pull sets pending_push, game.js:2127-2146, taken at 1703-1710). The pre-pass frames are not its turn.
  const pull = entity.cc2PendingPull;
  if (pull !== undefined && !entity.isSliding && w.cc2PrePassStepping !== true) {
    delete entity.cc2PendingPull;
    delete entity.cc2PullFirst;
    delete entity.cc2PendingPush;
    attemptPushBlock(ctx, entity, pull, false);
    w.turnSpent.set(entity.uid, w.ccMonsterClock);
    return BLOCK_STEP_DONE;
  }
  // CC2 engine: a push the player's decision left on a jammed block turns the block's own move of the tick, then is spent
  // (Lexy pending_push, game.js:1703-1710).
  // A block at rest off a force floor takes it whatever cooldown it still shows (a pushed block keeps the step's cooldown at rest): nothing
  // else would ever count that cooldown down. On a force floor the drift clears it at the block's turn, as before.
  const takesQueue = entity.cooldownTicks <= 0 || (!entity.isSliding && !fixedForceFloor(w, entity));
  const pending = usesCc2Engine(w.level) && !w.cc3dPace && takesQueue ? entity.cc2PendingPush : undefined;
  const wasSliding = entity.isSliding;
  // CC3D: a block a teleporter put on its destination pad takes its exit as a forced step on its next turn; refused, it rests there.
  const padExit = entity.teleportExit;
  if (padExit !== undefined) {
    delete entity.teleportExit;
    entity.dir = padExit;
    entity.isSliding = true;
  }
  if (pending !== undefined) {
    delete entity.cc2PendingPush;
    entity.dir = pending;
    entity.isSliding = true;
    clearCooldown(entity);
  } else if (!entity.isSliding && usesCc2Engine(w.level)) takeForceFloorDrift(w, entity);
  if (!entity.isSliding) return BLOCK_STEP_DONE;
  if (entity.cooldownTicks > 0) {
    if (w.cc3dPace) countDown(slowsCountdowns(w), entity, 'cooldownTicks');
    else entity.cooldownTicks--;
    return BLOCK_STEP_DONE;
  }
  const tile = ConfigRegistry.getTile(w.terrain[entity.y][entity.x]);
  const cc2Floor = usesCc2Engine(w.level) && !w.cc3dPace && fixedForceFloor(w, entity);
  // A block on a fixed force floor decides by the way the floor has now, or the one it held for this frame; a queued push goes first.
  if (pending === undefined && cc2Floor && ConfigRegistry.getEntityDef(entity.type)?.slidesOnForce === true) entity.dir = forceWayAt(w, entity.x, entity.y) ?? entity.dir;
  const slideDir = entity.dir;
  // A converted CC3D bot faces the way it tries to slide, even when the step is refused (Cc3dSimulation.tryStep).
  faceTurretStep(w, entity, slideDir);
  const vec = DIRECTION_VECTORS[slideDir];
  const nx = entity.x + vec.dx;
  const ny = entity.y + vec.dy;

  // A sliding block of the CC3D kind is refused by the player in its way, as by any other obstacle, and stops in front of him
  // (the native blocks keep crushing him). Cc3dSimulation.forceStep: a refused slide on ice ends (no bounce); on a force floor the block keeps its drift and tries again each tick, in the direction it took on arrival (as the CC3D drift).
  if (playsAsCc3dBlock(w, entity.type) && playerAtCell(w, nx, ny) !== undefined) {
    if (tile.slideType !== 'force') entity.isSliding = false;
    return tile.slideType === 'force' ? BLOCK_STEP_REFUSED_ON_FORCE : BLOCK_STEP_DONE;
  }

  delete entity.cc2RffStuck;
  if (usesCc2Engine(w.level)) settleAheadEarly(ctx, nx, ny);
  if (!isCanBlockEnter(w, entity, nx, ny, slideDir) && slidePushesAhead(ctx, entity, nx, ny, slideDir)) {
    // The slide shoved the block ahead out of the way (CC2: a sliding block moves with the push rule).
    if (!w.player.alive) return BLOCK_STEP_DONE;
  }

  // A sliding block of the CC3D kind crushes the monster in its way and goes on into its cell, wherever it could enter
  // the cell if the monster were not there (a pushed block is refused by a monster, so this is the slide only).
  const ahead = isInBounds(w, nx, ny) ? getEntityAt(w, nx, ny) : undefined;
  if (
    ahead !== undefined &&
    ahead.kind === 'monster' &&
    (ConfigRegistry.getEntityDef(entity.type)?.crushesMonsters === true || isCc3dReflector(w, entity.type)) &&
    isCanBlockEnter(w, entity, nx, ny, slideDir, ahead)
  ) {
    removeEntity(w, ahead.uid);
    // A monster gone from a beam path changes the beams.
    w.beamDirty = true;
    AudioManager.playSfx('bomb');
    ctx.emitVisual('explosion', nx, ny);
    const lateCrush = padExit !== undefined ? defersArrival(w, entity, nx, ny) : slidesOffCc3d(w, entity, nx, ny, tile);
    moveBlockTo(ctx, entity, nx, ny, slideDir, true, lateCrush, CC3D_SLIDE_OFF_STEP_TICKS);
    return BLOCK_STEP_DONE;
  }

  if (isCanBlockEnter(w, entity, nx, ny, slideDir)) {
    // CC2 engine: a block sliding off ice or a force floor onto a plain cell takes a full step; that cell acts at its end.
    const offCc3d = padExit !== undefined ? defersArrival(w, entity, nx, ny) : slidesOffCc3d(w, entity, nx, ny, tile);
    const deferred = offCc3d || (usesCc2Engine(w.level) && arrivesAtStepEnd(w, nx, ny));
    moveBlockTo(ctx, entity, nx, ny, slideDir, true, deferred, offCc3d ? CC3D_SLIDE_OFF_STEP_TICKS : undefined);
    return BLOCK_STEP_DONE;
  }
  // A slide that runs into an appearing wall any mover reveals shows it.
  const refusal: PushRefusal = {};
  noteBump(w, entity, nx, ny, slideDir, refusal);
  revealBump(w, refusal);
  // A step refused on a fixed force floor bonks too: the block steps on the cell again, the floor turns it back to its own way,
  // and it tries that way in the same step (Lexy _possibly_bonk, game.js:1127-1160, after attempt_step refused the step).
  if (cc2Floor && tile.forceDirection !== slideDir) {
    const floorDir = tile.forceDirection as Direction;
    const fv = DIRECTION_VECTORS[floorDir];
    const fx = entity.x + fv.dx;
    const fy = entity.y + fv.dy;
    entity.dir = floorDir;
    settleAheadEarly(ctx, fx, fy);
    if (!isCanBlockEnter(w, entity, fx, fy, floorDir) && slidePushesAhead(ctx, entity, fx, fy, floorDir)) {
      if (!w.player.alive) return BLOCK_STEP_DONE;
    }
    if (isCanBlockEnter(w, entity, fx, fy, floorDir)) {
      moveBlockTo(ctx, entity, fx, fy, floorDir, true, arrivesAtStepEnd(w, fx, fy));
      return BLOCK_STEP_DONE;
    }
    // Refused that way too: it rests on the floor and the usual retry of a force floor takes over.
    entity.isSliding = false;
    const heldFloorWay = (isInBounds(w, fx, fy) && getEntityAt(w, fx, fy) !== undefined) || playerAtCell(w, fx, fy) !== undefined;
    return heldFloorWay ? { refusedOnForce: true, retryDir: floorDir } : BLOCK_STEP_REFUSED_ON_FORCE;
  }
  // Wave 35 (RFB): refused on a turning floor, the block bonks: it steps on the cell again, the floor turns it, and it tries the new way at
  // once (Lexy _possibly_bonk); still refused, it stays sliding and tries again in the next frame.
  if (rffActive(w) && tile.forceCycle === true && !playsAsCc3dBlock(w, entity.type)) {
    const redraw = forceCycleArrival(w, tile);
    entity.isSliding = true;
    entity.cc2RffStuck = true;
    if (redraw === null) return BLOCK_STEP_DONE;
    entity.dir = redraw;
    if (redraw === slideDir) return BLOCK_STEP_DONE;
    const rv = DIRECTION_VECTORS[redraw];
    const rx = entity.x + rv.dx;
    const ry = entity.y + rv.dy;
    settleAheadEarly(ctx, rx, ry);
    if (!isCanBlockEnter(w, entity, rx, ry, redraw) && slidePushesAhead(ctx, entity, rx, ry, redraw)) {
      if (!w.player.alive) return BLOCK_STEP_DONE;
    }
    if (isCanBlockEnter(w, entity, rx, ry, redraw)) {
      delete entity.cc2RffStuck;
      moveBlockTo(ctx, entity, rx, ry, redraw, true, arrivesAtStepEnd(w, rx, ry));
    }
    return BLOCK_STEP_DONE;
  }
  // A CC3D block stops at what refuses it; the others bounce back the way they came.
  if (tile.slideType === 'ice' && !playsAsCc3dBlock(w, entity.type)) {
    const bounceDir = OPPOSITE_DIRECTION[slideDir];
    const deflected = tile.cc3dCornerBounce === true ? bounceDir : tile.deflectionMap?.[bounceDir] || bounceDir;
    const bVec = DIRECTION_VECTORS[deflected];
    // The bounce shoves a resting block in its way like the forward slide does.
    const bx = entity.x + bVec.dx;
    const by = entity.y + bVec.dy;
    if (isNativeBlockEngine(w) && !isCanBlockEnter(w, entity, bx, by, deflected) && slidePushesAhead(ctx, entity, bx, by, deflected)) {
      if (!w.player.alive) return BLOCK_STEP_DONE;
    }
    if (isCanBlockEnter(w, entity, entity.x + bVec.dx, entity.y + bVec.dy, deflected)) {
      moveBlockTo(ctx, entity, entity.x + bVec.dx, entity.y + bVec.dy, deflected);
    } else if (usesCc2Engine(w.level)) {
      // CC2 engine: a slide on ice never ends. A block boxed in keeps bonking, turned round each tick (no sound: nothing
      // moved), and leaves as soon as a side opens.
      entity.dir = deflected;
    } else {
      entity.isSliding = false;
    }
  } else if (tile.slideType === 'force' && playsAsCc3dBlock(w, entity.type)) {
    // Cc3dSimulation.forceStep: a refused step on a force floor keeps the drift, so the block tries again next tick.
  } else if (wasSliding && padHoldsExit(w, entity.x, entity.y)) {
    // The pad holds the refused exit; a refused push leaves the block held the way it was pushed.
    entity.dir = slideDir;
  } else {
    entity.isSliding = false;
  }
  if (tile.slideType !== 'force') return BLOCK_STEP_DONE;
  // Only a cell held by another actor or block can free up in the next frame; a wall never does.
  const heldByActor = ahead !== undefined || playerAtCell(w, nx, ny) !== undefined;
  return heldByActor ? { refusedOnForce: true, retryDir: slideDir } : BLOCK_STEP_REFUSED_ON_FORCE;
}

/**
 * CC2 engine, wave 31: whether the extra cooldown tick of a monster ejected by a block's brown press applies inside the tick, which is
 * the case when the arrival settled in the frame pre-pass (see ejectTrapsOpenedBy in epoxyPlayer.ts, where the ejection itself is done).
 */
function blockPressExtraTick(w: EpoxyWorld): boolean {
  return w.cc2SettleFrame !== undefined || w.cc2PrePassStepping === true;
}

/**
 * CC2 engine, wave 36 (PFPB): true when a block's press in an early frame of the lead's arrival tic finds him still moving onto the
 * trap. Lexy: the press in frame 0 (or in frame 1 by an actor listed after him) comes before his walking arrival, attempt_step
 * refuses the moving player (game.js:2155), so the ejection is tried once and lost; his marks are dropped like a refused release.
 * The frame-1 branch follows Lexy's same-frame reverse order (the same predicate as epoxyTeleports.ts) and is not covered by any
 * lane: no constructed block arrival lands in frame 1 in the lead's arrival tic. A presser without an ordinal counts as listed last.
 * Wave 37 (PFPL): a lead whose step onto the trap ended in Lexy frame 0 (`cc2TrapArrivalFrame` 0: a pre-pass frame-1 step on an actor-order
 * level) is refused a frame-0 block press only when the block is listed after him (same frame: reverse list order) and never a frame-1
 * press (he is at rest by then and Lexy ejects). A walking lead (mark 1) and an unknown one (no mark) keep the wave 36 rule above, which is
 * what releaseAllowed (GameEngine.ts) does for a monster presser too: the two paths agree on every arrival frame.
 */
export function refusesPrePassEjection(w: EpoxyWorld, trapX: number, trapY: number, presserOrdinal: number | undefined): boolean {
  const p = w.player;
  if (p.x !== trapX || p.y !== trapY || p.trapShutAtTurn !== true || p.trapShutFresh !== true) return false;
  const frame = w.cc2SettleFrame ?? (w.cc2PrePassStepping === true ? w.cc2PrePassFrame : undefined);
  const listedAfter = (presserOrdinal ?? UNLISTED_ACTOR_ORDINAL) > (p.listOrdinal ?? NO_ORDINAL_BEFORE);
  if (p.cc2TrapArrivalFrame === LEAD_ARRIVAL_FRAME_ZERO) {
    if (frame !== PRE_PASS_FRAME_ZERO || !listedAfter) return false;
    delete p.trapShutAtTurn;
    delete p.trapShutFresh;
    return true;
  }
  if (frame === PRE_PASS_FRAME_ZERO || (frame === PRE_PASS_FRAME_ONE && listedAfter)) {
    delete p.trapShutAtTurn;
    delete p.trapShutFresh;
    return true;
  }
  return false;
}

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

import { isBlockHeldOnPad } from './epoxyBlocks';
import { padHoldsExit } from './epoxyWorld';
import { ConfigRegistry } from '../../config/ConfigRegistry';
import { Direction, RuntimeEntity } from '../types';
import { followsCcCadence, OPPOSITE_DIRECTION } from '../coreConstants';
import { applyGreenFrameToggles, applyStepEndTeleport, slideImmune, stepClassicMonsterOutOfTurn, tryMonsterWay } from './epoxyMonsters';
import {
  CC2_FRAMES_PER_TICK,
  drawRffEntity,
  drawRffLoadEntity,
  drawRffLoadPlayer,
  drawRffPlayer,
  forceCycleArrival,
  isRffYellowTank,
  rffActive,
  rffArrivedBefore,
  rffDueFromTag,
  rffHolds
} from './epoxyForceCycle';
import { applyCc3dStepEnd, isCarriedByForceFloor, pendingJetHazard, processPlayerSlideStep, recordCc2PlayerView, resumeForceCarry, stepStillRuns } from './epoxyPlayer';
import { usesCc2Engine } from './ccRules';
import { settleBlockArrival, stepSlidingBlock } from './epoxyBlocks';
import { CLONE_SLIDE_TICKS, PLAIN_CLONE_STEP_END_FRAMES, setHoldDoors, setPoweredCells } from './epoxyDevices';
import {
  fireSignalSinks,
  fireSinksBeforePass,
  GATE_SETTLE_PRE_PASS0,
  GATE_SETTLE_PRE_PASS1,
  GATE_SETTLE_FRAME0,
  GATE_SETTLE_FRAME1,
  sampleFrameStart,
  settleWorldSignals,
  SIGNAL_PHASE_TICK
} from './epoxySignals';
import { EpoxyContext, EpoxyWorld, forceWayAt } from './epoxyWorld';

/**
 * CC2 engine, the block half of the Lexy frame clock (steam-strict: three frames per tic; frames 0 and 1 make forced decisions
 * only, frame 2 every decision; each frame is decision, action, wire, game.js:869-888 and 1050-1063). A block whose slide steps
 * or plain arrival fall in frame 0 or 1 is moved by a pre-pass that runs once per tick before any decision; everything that
 * starts in frame 2 keeps the tick timing of the main pass.
 *
 * Where the pre-pass runs: on a level without actor order (the CC2 levels with parked players) at the end of the previous tick,
 * since Lexy runs frames 0 and 1 right after the cleanup of the tic before (game.js:872-889); on a level with actor order inside
 * the open entity pass, at its start. The second placement is a fit to the existing calibrations, not a Lexy rule: running it at
 * the end of the previous tick for those levels loses Boiler and map045.
 */

/** Frames of a step onto a cell that is not a slide (Lexy walk cooldown, game.js:2218-2242). */
export const PLAIN_STEP_FRAMES = 12;
/** Frames of a step onto ice or a force floor. */
const SLIDE_STEP_FRAMES = 6;
/** The frame of the decisions: the main pass. */
const DECISION_FRAME = 2;
/** The pre-passes before the next slide step of a slider that just stepped in the pre-pass (two tics later, same frame). */
const SLIDE_STEP_PRE_PASSES = 2;
/** The frames the pre-pass covers, in the order Lexy visits them. */
const PRE_PASS_FRAMES: readonly (0 | 1)[] = [0, 1];
/** Ticks before the first slide step of a block a standing player's decision pushed onto a slide (frame 1). */
const DECISION_PUSH_SLIDE_TICKS = 2;

/** Whether the frame model runs on this world. */
export function frameModelOn(w: EpoxyWorld): boolean {
  return usesCc2Engine(w.level) && !w.cc3dPace;
}

/** Pre-passes still to come before the coming tick's main pass: this tick's one too when it has not run yet. */
function pendingPrePass(w: EpoxyWorld): number {
  return w.cc2PrePassDone === true ? 0 : 1;
}

/** Clears the slide frame of a block. */
function clearSlideFrame(block: RuntimeEntity): void {
  delete block.cc2SlideFrame;
  delete block.cc2SlideDue;
}

/** Clears the held arrival of a block. */
function clearHeldArrival(block: RuntimeEntity): void {
  delete block.cc2ArrivalWait;
  delete block.cc2ArrivalFrame;
}

/**
 * Gives a block that has just started to slide the frame of its slide steps: `frame` (0 or 1) taken `ticks` ticks from now.
 * Frame 2 is the base timing and clears the tag.
 */
export function tagSlideFrame(w: EpoxyWorld, block: RuntimeEntity, frame: 0 | 1 | 2, ticks: number): void {
  if (!frameModelOn(w)) return;
  if (frame === DECISION_FRAME || !block.isSliding || block.arrivalTicks !== undefined || ConfigRegistry.getTile(w.terrain[block.y]?.[block.x]).slideType === undefined) {
    clearSlideFrame(block);
    return;
  }
  block.cc2SlideFrame = frame;
  block.cc2SlideDue = ticks + pendingPrePass(w);
  // A pushed block's turning-floor draw falls on the frame before its first slide step (wave 35).
  rffDueFromTag(w, block, frame, ticks);
}

/**
 * Holds the plain-step arrival of a block that ends `total` frames after frame 0 of the coming pre-pass's tick. `counted`: the
 * coming pre-pass still to run counts in the wait (false inside a pre-pass, which is that one).
 */
export function holdFrameArrival(w: EpoxyWorld, block: RuntimeEntity, total: number, counted = true): void {
  if (!frameModelOn(w) || block.arrivalTicks === undefined) return;
  // A block on a clone machine never settles: its arrival only counts down (finishClonerOccupantStep), in every frame. Holding it
  // here would settle it in frames 0 and 1 and leave it counting down in frame 2.
  if (ConfigRegistry.getTile(w.terrain[block.y]?.[block.x]).isCloneMachine === true) return;
  block.cc2ArrivalWait = Math.floor(total / CC2_FRAMES_PER_TICK) + (counted ? pendingPrePass(w) : 0);
  block.cc2ArrivalFrame = (total % CC2_FRAMES_PER_TICK) as 0 | 1 | 2;
}

/**
 * Holds the plain-step arrival of a block whose step started in the main pass (frame 2): a 12-frame step from the decision frame
 * ends 11 frames later, in frame 1 of the fourth tick after, before that tick's decisions (game.js:2218-2242, 869-888).
 */
export function holdMainPassArrival(w: EpoxyWorld, block: RuntimeEntity): void {
  holdFrameArrival(w, block, DECISION_FRAME + PLAIN_STEP_FRAMES - 1);
}

/**
 * A block the player pushed (or a slider pushed) has just moved: its frame. `byPlayer`: the player's decision (frame 2) or, when
 * he slides, his forced move of the action phase. `sliderFrame`: the frame of the sliding block that pushed it (else undefined).
 * `later`: the block comes later than its pusher in the reverse list loop (its own cooldown runs in the same frame).
 * Frame arithmetic (game.js:2218-2242): a decision push onto a plain cell ends 10 frames after frame 2 (frame 0 of t+4); onto
 * ice the first slide step is in frame 1 two ticks later; a slider of frame s pushes: s + 6 - d (ice) or s + 11 - d (plain).
 */
export function tagPushedBlock(
  w: EpoxyWorld,
  block: RuntimeEntity,
  byPlayer: boolean,
  playerSliding: boolean,
  later: boolean,
  sliderFrame: 0 | 1 | 2 | undefined,
  clone?: { press: number; later: number },
  teleportExit = false,
  mirrorPush = false
): void {
  if (!frameModelOn(w) || !w.entities.includes(block)) return;
  if (clone !== undefined) {
    // Pushed ahead by a clone machine's release: timed as the clone's own step (epoxyDevices spawnFromCloner).
    if (block.arrivalTicks !== undefined) {
      const total = clone.press + PLAIN_CLONE_STEP_END_FRAMES - clone.later;
      holdFrameArrival(w, block, total);
      const endFrame = total % CC2_FRAMES_PER_TICK;
      if (endFrame === 1) delete block.cc2Frame; else block.cc2Frame = endFrame as 0 | 2;
    } else if (block.isSliding) tagSlideFrame(w, block, (clone.press - clone.later) as 0 | 1 | 2, CLONE_SLIDE_TICKS);
    return;
  }
  const d = later ? 1 : 0;
  // A push made by the player's forced step in the pre-pass happens in that step's frame, not in frame 2.
  const inPrePass = w.cc2PrePassPlayer === true && w.cc2PrePassFrame !== undefined;
  const pushFrame = inPrePass ? (w.cc2PrePassFrame as 0 | 1) : DECISION_FRAME;
  if (byPlayer) {
    if (block.arrivalTicks !== undefined) {
      // Onto a plain cell: the 12-frame out-of-turn step of frame 2 ends 10 frames later after a decision-phase push, 11 - d
      // after a sliding player's action-phase push.
      const dd = playerSliding ? d : 1;
      holdFrameArrival(w, block, pushFrame + PLAIN_STEP_FRAMES - 1 - dd, !inPrePass);
    } else if (playerSliding) {
      const total = pushFrame + SLIDE_STEP_FRAMES - d;
      tagSlideFrame(w, block, (total % CC2_FRAMES_PER_TICK) as 0 | 1 | 2, Math.floor(total / CC2_FRAMES_PER_TICK));
    } else tagSlideFrame(w, block, 1, DECISION_PUSH_SLIDE_TICKS);
    return;
  }
  if (sliderFrame === undefined) return;
  if (block.arrivalTicks === undefined && block.isSliding) {
    const total = sliderFrame + SLIDE_STEP_FRAMES - d;
    tagSlideFrame(w, block, (total % CC2_FRAMES_PER_TICK) as 0 | 1 | 2, Math.floor(total / CC2_FRAMES_PER_TICK));
    // Known gap: a traveller that settles in frame 2 (a frame-0 slide onto a pad) is not covered. Lexy on ice, the pushed block's turn
    // already past: settles t3f2, first slide t6f0; the engine slides at t5. This was so before the teleport-exit timing.
    if (teleportExit) lateTeleportExitSlide(block);
  } else if (block.arrivalTicks !== undefined && mirrorPush && w.cc2PrePassStepping !== true && !teleportExit) {
    // A mirror's push in the main pass: its step, like the player's, is a 12-frame out-of-turn step that ends 11 - d frames after the
    // frame the mirror stepped in (the mirror is the pusher of an action-phase push, game.js:2218-2242).
    holdFrameArrival(w, block, sliderFrame + PLAIN_STEP_FRAMES - 1 - d, true);
  } else if (block.arrivalTicks !== undefined && (w.cc2PrePassStepping === true || teleportExit)) {
    holdFrameArrival(w, block, sliderFrame + PLAIN_STEP_FRAMES - 1 - d, false);
  }
}

/**
 * A block pushed by a block's exit step off a teleporter is tagged while the pre-pass that settled the traveller is still looping: the loop
 * visits the block again in the same pre-pass and takes one tick off its due (or, with no tag, the main pass counts one more tick of its
 * cooldown). The block gets that tick back, so its first slide step falls where Lexy's does (s + 6 - d after the exit step started in frame s).
 */
function lateTeleportExitSlide(block: RuntimeEntity): void {
  if (block.cc2SlideDue !== undefined) block.cc2SlideDue += 1;
  else block.cooldownTicks += 1;
}

/** Settles the held arrival of a block whose plain step ends in frame `frame` before the decisions. */
function settleFrameArrival(ctx: EpoxyContext, block: RuntimeEntity, frame: 0 | 1): void {
  const w = ctx.world;
  clearHeldArrival(block);
  delete block.arrivalTicks;
  // The press frame reaches a clone it releases; this is not a press before a pass that counts the clone down at once.
  w.cc2ReleaseFrame = frame;
  // The frame the arrival ends in, for a teleport it runs (the exit step is timed from it; never read from cc2ReleaseFrame).
  w.cc2SettleFrame = frame;
  w.cc2ReleaserOrdinal = block.listOrdinal;
  try {
    settleBlockArrival(ctx, block, block.dir, true);
  } finally {
    delete w.cc2ReleaserOrdinal;
    delete w.cc2ReleaseFrame;
    delete w.cc2SettleFrame;
  }
  // A block the pad holds has its forced exit still to try in this tick.
  if (w.entities.includes(block) && !isBlockHeldOnPad(w, block)) block.cc2PrePassMoved = true;
  w.cc2PrePassArrived = true;
}

/** Whether a held arrival's wait has run out (a wait below zero, which no path should make, still settles). */
function arrivalDue(wait: number): boolean {
  return wait <= 0;
}

/**
 * The slide steps Lexy takes in frames 0 and 1 of the tick, before the decisions of frame 2, and the arrivals of plain steps that
 * end in frame 0 or 1: frame 0 first, then frame 1; in each, the actors in reverse list order. Returns the frame of the first
 * arrival it settled (the earliest, since frame 0 runs first), undefined when none settled.
 */
function runPrePass(ctx: EpoxyContext): 0 | 1 | undefined {
  ctx.world.cc2InPrePass = true;
  try {
    return runPrePassFrames(ctx);
  } finally {
    delete ctx.world.cc2InPrePass;
  }
}

/** The body of runPrePass: frames 0 and 1, then the cleanup of the pre-pass. */
function runPrePassFrames(ctx: EpoxyContext): 0 | 1 | undefined {
  const w = ctx.world;
  let arrivalFrame: 0 | 1 | undefined;
  const pendingArrivals = w.entities.filter((e) => e.kind === 'block' && e.cc2ArrivalWait !== undefined);
  for (const block of pendingArrivals) block.cc2ArrivalWait = (block.cc2ArrivalWait ?? 0) - 1;
  // The sources before frame 0 moves anything: the frame-0 wire phase lets in what that frame changed.
  const frameStart = w.cc2WireFrameNext === 0 ? sampleFrameStart(w) : undefined;
  let afterFrame0: ReadonlyMap<number, boolean> | undefined;
  // The templates a press of the player released in this pre-pass (their release is their move of the frame).
  const firedNow = new Set<number>();
  for (const frame of PRE_PASS_FRAMES) {
    // The player is an actor of the list (Lexy reading order): in the reverse loop he moves just before the first actor listed
    // ahead of him, after the loop when none is.
    let playerStepped = false;
    const playerOrdinal = w.player.listOrdinal;
    w.cc2RffPre = frame;
    const loadDrawFrame = rffActive(w) && frame === 0 && w.ccMonsterClock === 0;
    // The levelCompleted checks of this pre-pass (item 15) stay as a safeguard. Since wave 38 the last player's win on an exit happens at
    // the start of the tick, before this pre-pass runs (Lexy wins in the action phase of the arrival tic, game.js 1040-1043, and fails
    // after a win are refused, 3009-3011), so they no longer fire for an exit win; a second winner path would need them.
    for (const block of [...w.entities].reverse()) {
      if (w.levelCompleted) return arrivalFrame;
      if (!playerStepped && playerOrdinal !== undefined && block.listOrdinal !== undefined && block.listOrdinal < playerOrdinal) {
        playerStepped = true;
        drawRffPlayer(w);
        if (!firePlayerPress(ctx, frame, firedNow)) return arrivalFrame;
        if (!playerFrameStep(ctx, frame)) return arrivalFrame;
        if (loadDrawFrame) drawRffLoadPlayer(w);
        if (w.levelCompleted) return arrivalFrame;
      }
      // Wave 35: the actor's turning-floor draw due at its slot of this frame, and the idle draw of an actor loaded on such a floor.
      drawRffEntity(w, block);
      if (loadDrawFrame) drawRffLoadEntity(w, block, rffLoadSubject(w, block));
      // A monster whose step onto a pad ends in this frame jumps at its slot (cc2JumpDue).
      if (block.kind === 'monster' && block.cc2JumpDue === frame) {
        delete block.cc2JumpDue;
        w.cc2DeferredJump = true;
        try {
          if (!applyStepEndTeleport(ctx, block)) return arrivalFrame;
        } finally {
          delete w.cc2DeferredJump;
        }
        continue;
      }
      if (firedNow.has(block.uid)) continue;
      // Tic 0, frame 0 moves no monster loaded on a fixed force floor: the floors only schedule their slides (Lexy on_stand in the idle phase).
      if (rffActive(w) && frame === 0 && w.ccMonsterClock === 0 && block.kind === 'monster' && block.cc2SlideFrame === 1) continue;
      if (block.kind === 'monster' && monsterFrameStep(w, block, frame)) {
        if (!stepMonsterInFrame(ctx, block, frame)) return arrivalFrame;
        // A slide step on ice refused in frame 0 is decided again in frame 1 (Lexy forces a decision in every frame, game.js:869-888).
        if (frame === 0 && monsterSlideHere(w, block) !== undefined && block.cc2PrePassMoved !== true && block.cc2SlideFrame === 0 && w.entities.includes(block)) block.cc2SlideFrame = 1;
        continue;
      }
      if (block.kind === 'monster' && monsterRffRetry(w, block)) {
        if (!retryRffMonster(ctx, block, frame)) return arrivalFrame;
        continue;
      }
      if (block.kind === 'monster' && monsterIceRetry(w, block)) {
        if (!stepMonsterInFrame(ctx, block, frame)) return arrivalFrame;
        continue;
      }
      if (block.kind === 'monster' && monsterForcedRetry(w, block)) {
        if (!retryForcedMonster(ctx, block, frame)) return arrivalFrame;
        continue;
      }
      if (block.kind !== 'block' || w.removedUids.has(block.uid) || !w.entities.includes(block)) continue;
      if (block.cc2ArrivalWait !== undefined && arrivalDue(block.cc2ArrivalWait) && block.cc2ArrivalFrame === frame) {
        settleFrameArrival(ctx, block, frame);
        arrivalFrame ??= frame;
        if (!w.player.alive) return arrivalFrame;
        continue;
      }
      // A block stuck on a turning floor bonks again in every frame after its arrival (wave 35).
      if (
        rffActive(w) &&
        block.cc2RffStuck === true &&
        block.isSliding &&
        block.cooldownTicks === 0 &&
        block.arrivalTicks === undefined &&
        block.cc2PrePassMoved !== true &&
        rffArrivedBefore(w, block) !== false &&
        ConfigRegistry.getTile(w.terrain[block.y]?.[block.x]).forceCycle === true
      ) {
        block.cc2SlideFrame = frame;
        delete block.cc2SlideDue;
      }
      if (block.cc2SlideFrame !== frame) continue;
      if (!block.isSliding || block.arrivalTicks !== undefined) {
        clearSlideFrame(block);
        continue;
      }
      if ((block.cc2SlideDue ?? 1) > 1) {
        block.cc2SlideDue = (block.cc2SlideDue ?? 1) - 1;
        continue;
      }
      const x = block.x;
      const y = block.y;
      block.cooldownTicks = 0;
      w.cc2PrePassStepping = true;
      w.cc2PrePassFrame = frame;
      let res: ReturnType<typeof stepSlidingBlock> | undefined;
      try {
        res = stepSlidingBlock(ctx, block);
      } finally {
        delete w.cc2PrePassStepping;
        delete w.cc2PrePassFrame;
      }
      if (!w.player.alive) return arrivalFrame;
      if (!w.entities.includes(block)) continue;
      // The main pass of this tick does not move it again.
      block.cc2PrePassMoved = true;
      if (block.arrivalTicks !== undefined) {
        // Off the slide onto a plain cell: a 12-frame step from this frame, ending 11 frames later (f + 11).
        clearSlideFrame(block);
        holdFrameArrival(w, block, frame + PLAIN_STEP_FRAMES - 1, false);
      } else if (block.isSliding && (block.x !== x || block.y !== y)) {
        block.cc2SlideFrame = frame;
        block.cc2SlideDue = SLIDE_STEP_PRE_PASSES;
      } else if (frame === 0 && frameModelOn(w) && res?.refusedOnForce === true && res.retryDir !== undefined && block.x === x && block.y === y && fixedForceFloor(w, block)) {
        // Refused on a fixed force floor in frame 0 by an actor or a block: it tries again in frame 1 (refused there, the main pass takes it).
        block.isSliding = true;
        block.dir = res.retryDir;
        block.cc2SlideFrame = 1;
        block.cc2SlideDue = 1;
        delete block.cc2PrePassMoved;
        block.cooldownTicks = 0;
      } else if (frame === 0 && block.isSliding && block.x === x && block.y === y && boxedOnIce(w, block)) {
        // Boxed in on ice in frame 0, it tries again in frame 1 of this pre-pass.
        block.cc2SlideFrame = 1;
        block.cc2SlideDue = 1;
        delete block.cc2PrePassMoved;
        block.cooldownTicks = 0;
      } else {
        // Boxed in or stopped: it tries again in the main pass, at the base timing.
        clearSlideFrame(block);
        delete block.cc2PrePassMoved;
        block.cooldownTicks = 0;
      }
    }
    // CC2 engine: the green pad teleports whose step ends in this frame come before the player's frame step (the player acts last in
    // Lexy's actor list); the green toggles of the frame come after it (Lexy do_post_actor_phase).
    // When the player already stepped, the full call below runs the jumps and then the toggles.
    if (!playerStepped) drawRffPlayer(w);
    if (!playerStepped && !applyGreenFrameToggles(ctx, frame, 'tp')) return arrivalFrame;
    if (!playerStepped && !firePlayerPress(ctx, frame, firedNow)) return arrivalFrame;
    if (!playerStepped && !playerFrameStep(ctx, frame)) return arrivalFrame;
    if (!playerStepped && loadDrawFrame) drawRffLoadPlayer(w);
    if (w.levelCompleted) return arrivalFrame;
    if (!applyGreenFrameToggles(ctx, frame)) return arrivalFrame;
    // The frame-1 phase reads the sources as frame 0 left them for the toggle switches that frame flipped.
    if (frame === 0 && w.cc2WireFrameNext === 0) afterFrame0 = sampleFrameStart(w);
    if (!runFrameWirePhase(ctx, frame, frame === 0 ? frameStart : afterFrame0)) return arrivalFrame;
    if (w.levelCompleted) return arrivalFrame;
  }
  // The retry of a refused ice slide lasts the frames of this pre-pass only: the stamp is deleted with it.
  dropIceRefusals(w);
  // The retry of a refused forced step lasts the frames of this pre-pass only.
  delete w.player.cc2FrameRetry;
  // A plain step that ends in frame 2 ends in the main pass: its turn settles it.
  for (const block of pendingArrivals) {
    if (block.cc2ArrivalWait !== undefined && arrivalDue(block.cc2ArrivalWait) && block.cc2ArrivalFrame === DECISION_FRAME && w.entities.includes(block)) {
      clearHeldArrival(block);
      block.arrivalTicks = 1;
    }
  }
  return arrivalFrame;
}

/** Multiplier that packs a row into a position key; larger than any grid width. */
const POSITION_KEY_ROW_STRIDE = 100000;

/** A scalar key of a cell position, equal for equal positions only. */
function positionKey(x: number, y: number): number {
  return x * POSITION_KEY_ROW_STRIDE + y;
}

/**
 * The controlled player's pending red-button press (a decision step that ends in frame 1) acts at his slot in frame 1, after
 * the actors listed after him have moved in that frame (Lexy step_on_cell in his own action). It keeps the release timing of the
 * tick-start press (cc2BeforePass, pass view as before: no skipped turn); what it released does not act again in this pre-pass.
 */
function firePlayerPress(ctx: EpoxyContext, frame: 0 | 1, firedNow: Set<number>): boolean {
  const w = ctx.world;
  if (frame !== 1 || !pendingPlayerPress(w)) return w.player.alive;
  const skipBefore = new Set(w.cc2SkipTurn ?? []);
  const before = new Map(w.entities.map((e) => [e.uid, positionKey(e.x, e.y)]));
  w.cc2PrePassFire = true;
  w.cc2PressOrdinal = w.player.listOrdinal;
  w.cc2BeforePass = true;
  const passOpen = w.ccPassOpen;
  w.ccPassOpen = false;
  const inTick = w.inTick;
  w.inTick = false;
  let ok = true;
  try {
    ok = applyCc3dStepEnd(ctx);
  } finally {
    delete w.cc2PrePassFire;
    delete w.cc2PressOrdinal;
    w.cc2BeforePass = undefined;
    w.ccPassOpen = passOpen;
    w.inTick = inTick;
  }
  for (const uid of w.cc2SkipTurn ?? []) if (!skipBefore.has(uid)) w.cc2SkipTurn?.delete(uid);
  for (const e of w.entities) if (before.get(e.uid) !== positionKey(e.x, e.y)) firedNow.add(e.uid);
  if (w.player.cc3dArrival === undefined) recordCc2PlayerView(w);
  return ok && w.player.alive && !w.levelCompleted;
}

/** Whether the controlled player holds a deferred red-button press. */
function pendingPlayerPress(w: EpoxyWorld): boolean {
  if (!frameModelOn(w) || w.cc2ActorOrder !== true || w.parked.length > 0) return false;
  const p = w.player;
  const press = p.cc3dArrival?.press;
  const jump = p.cc3dArrival?.teleport;
  const jumpHere = jump !== undefined && p.x === jump.x && p.y === jump.y;
  if ((press === undefined || p.x !== press.x || p.y !== press.y) && !pendingJetHazard(w) && !jumpHere) return false;
  // The level gate, a press, the player on its cell; the step must have ended (else the press is not due at all).
  return !stepStillRuns(p);
}

/** The fallback - a press still waiting when the player's main-pass turn opens acts there. False when it ended the play. */
export function fireDeferredPlayerPress(ctx: EpoxyContext): boolean {
  const w = ctx.world;
  if (!pendingPlayerPress(w)) return w.player.alive;
  return firePlayerPress(ctx, 1, new Set<number>());
}

/** Whether the world holds anything the pre-pass acts on. */
function prePassHasWork(w: EpoxyWorld): boolean {
  if (pendingPlayerPress(w)) return true;
  if (w.entities.some((e) => e.cc2JumpDue !== undefined)) return true;
  // Wave 35: a turning floor at tic 0 (the idle draw), an actor holding a pending draw or a stuck block.
  if (rffActive(w) && w.ccMonsterClock === 0 && w.hasForceCycle) return true;
  if (rffActive(w) && (rffHolds(w.player) || w.entities.some((x) => rffHolds(x) || x.cc2RffStuck === true))) return true;
  if (frameModelOn(w) && (w.player.cc2FrameRetry === true || w.player.cc2SlideFrame !== undefined)) return true;
  return w.entities.some((e) => e.cc2SlideFrame !== undefined || e.cc2ArrivalWait !== undefined || (e.kind === 'monster' && (monsterForcedRetry(w, e) || monsterRffRetry(w, e) || monsterIceRetry(w, e))));
}

/**
 * A monster at rest on ice whose slide the last main pass (frame 2) refused retries in frames 0 and 1 of the next tic: Lexy decides
 * the forced slide again in every frame (game.js:869-888) and bonks each time (1164-1210), so a ball jammed behind another leaves in
 * the frame after the one ahead of it has gone. Only a monster the pass stamped (cc2IceRefused is the pass clock of its refusal), so
 * one that has just arrived or never tried is not retried; a monster the ice does not carry (monsterSlideHere: cleats, ghosts) is
 * not either. Lane w24_ice_pair_w; the lane w24_ice_btn_retry pins the press of such a step (see resolveMonsterArrival: a frame-0
 * step ends in frame 2 of the tic before, after its decisions).
 */
function monsterIceRetry(w: EpoxyWorld, e: RuntimeEntity): boolean {
  if (e.cc2SlideFrame !== undefined) return false;
  if (!frameModelOn(w) || e.cooldownTicks !== 0 || w.removedUids.has(e.uid) || !w.entities.includes(e)) return false;
  if (e.cc2PrePassMoved === true) return false;
  if (!followsCcCadence(e.type, true) || e.atLoadCell === true || e.teleportExit !== undefined) return false;
  if (monsterSlideHere(w, e) !== 'ice') return false;
  return e.cc2IceRefused === w.ccMonsterClock;
}

/** The refusal stamps live until the pre-pass that reads them, which deletes them at its end. */
function dropIceRefusals(w: EpoxyWorld): void {
  for (const e of w.entities) delete e.cc2IceRefused;
}

/**
 * Monster half, minimal: a monster on a force floor whose forced step was refused at the decisions of the last tic retries it in
 * frames 0 and 1 (frames 0 and 1 make forced decisions, game.js:869-888 and 1702-1720; the force floor's slide, 1014-1019 and
 * 1127-1158; force_floor on_arrive, tiletypes.js:3395-3399; the combined action phase, game.js:1074-1088). Not a monster that has
 * just arrived: its first try is at frame 2 (the main pass). A step it takes there tags its slide frame (tagMonsterSlide), so its
 * later force-floor steps stay in that frame, as Lexy keeps them.
 */
export function monsterForcedRetry(w: EpoxyWorld, e: RuntimeEntity): boolean {
  if (!frameModelOn(w) || e.cooldownTicks !== 0 || w.removedUids.has(e.uid) || !w.entities.includes(e)) return false;
  if (e.cc2PrePassMoved === true) return false;
  if ((!followsCcCadence(e.type, true) && !isRffYellowTank(w, e)) || e.atLoadCell === true || e.teleportExit !== undefined) return false;
  const def = ConfigRegistry.getEntityDef(e.type);
  if (def?.ignoresFloorEffects === true || def?.ignoresSlidingFloors === true || (def?.steeredBy !== undefined && !isRffYellowTank(w, e))) return false;
  const tile = ConfigRegistry.getTile(w.terrain[e.y]?.[e.x]);
  if (tile.slideType !== 'force' || tile.forceCycle === true || tile.forceDirection === undefined || tile.forceDirection === 'RANDOM' || tile.isCloneMachine === true) return false;
  // A step that ended in the last pass: it arrived in the frames just before, so its first forced try is the main pass.
  const coming = w.ccMonsterClock + 1;
  // A step that ended in frame 2 of the last tic missed that frame's decisions: its first forced try is frame 0 (game.js:869-888).
  const endedInFrame2 = e.cc2StepEndsInFrame2 === true && e.stepEndedPass === coming - 1;
  if (e.stepEndedPass !== undefined && e.stepEndedPass >= coming - 1 && !endedInFrame2) return false;
  if ((e.heldTools ?? []).length > 0) return false;
  return true;
}

/**
 * A monster at rest on a turning force floor whose forced step was refused at the last decisions retries in frames 0 and 1, as one
 * on a fixed force floor does (monsterForcedRetry); the retry bonks, so the floor turns it and it tries the new way (Lexy
 * _possibly_bonk, game.js:1127-1162; MAP120 t424, ftrace).
 */
function monsterRffRetry(w: EpoxyWorld, e: RuntimeEntity): boolean {
  if (!frameModelOn(w) || e.cooldownTicks !== 0 || w.removedUids.has(e.uid) || !w.entities.includes(e)) return false;
  if (e.cc2PrePassMoved === true) return false;
  if ((!followsCcCadence(e.type, true) && !isRffYellowTank(w, e)) || e.atLoadCell === true || e.teleportExit !== undefined) return false;
  const def = ConfigRegistry.getEntityDef(e.type);
  if (def?.ignoresFloorEffects === true || def?.ignoresSlidingFloors === true || (def?.steeredBy !== undefined && !isRffYellowTank(w, e))) return false;
  const tile = ConfigRegistry.getTile(w.terrain[e.y]?.[e.x]);
  if (tile.forceCycle !== true || tile.isCloneMachine === true || slideImmune(w, e, tile)) return false;
  const coming = w.ccMonsterClock + 1;
  // Wave 35: a monster whose drawn arrival lies before the running frame retries (bonks) in it; else the old guard on a step that just ended.
  const arrived = rffArrivedBefore(w, e);
  if (arrived === false) return false;
  if (arrived === undefined && e.stepEndedPass !== undefined && e.stepEndedPass >= coming - 1) return false;
  if ((e.heldTools ?? []).length > 0) return false;
  return true;
}

/** One frame's try of a monster on a turning floor: its way, else the floor turns it and it tries the new way. False when the player died. */
function retryRffMonster(ctx: EpoxyContext, e: RuntimeEntity, frame: 0 | 1): boolean {
  const w = ctx.world;
  let dir = e.dir;
  const first = tryMonsterWay(ctx, e, dir);
  if (first === 'dead' || first === 'gone') return w.player.alive;
  if (first === 'refused') {
    const redraw = forceCycleArrival(w, ConfigRegistry.getTile(w.terrain[e.y]?.[e.x]));
    if (redraw === null) return w.player.alive;
    e.dir = redraw;
    dir = redraw;
    if (tryMonsterWay(ctx, e, dir) !== 'open') return w.player.alive;
  }
  return stepMonsterAlong(ctx, e, dir, frame);
}

/** The slide floor that carries a monster here (ice, or a force floor, a turning one included: it goes the way the floor gave it), else undefined. */
function monsterSlideHere(w: EpoxyWorld, e: RuntimeEntity): 'ice' | 'force' | undefined {
  const def = ConfigRegistry.getEntityDef(e.type);
  if (def?.ignoresFloorEffects === true || def?.ignoresSlidingFloors === true || (def?.steeredBy !== undefined && !isRffYellowTank(w, e))) return undefined;
  const tile = ConfigRegistry.getTile(w.terrain[e.y]?.[e.x]);
  if (tile.isCloneMachine === true || slideImmune(w, e, tile)) return undefined;
  if (tile.slideType === 'ice') return 'ice';
  if (tile.slideType !== 'force') return undefined;
  if (tile.forceCycle === true) return 'force';
  return tile.forceDirection !== undefined && tile.forceDirection !== 'RANDOM' ? 'force' : undefined;
}

/** A monster that has just slid in pre-pass frame `frame` keeps that frame for its next slide step while a slide carries it. */
function tagMonsterSlide(w: EpoxyWorld, e: RuntimeEntity, frame: 0 | 1): void {
  if (monsterSlideHere(w, e) !== undefined && e.cooldownTicks > 0) e.cc2SlideFrame = frame;
  else delete e.cc2SlideFrame;
}

/**
 * Whether a monster tagged with a slide frame steps in this frame of the pre-pass (Lexy game.js:869-888: a slide step keeps its
 * frame; MAP120 t849-t857, a paramecium forced in frame 0 keeps frame 0). The tag of a monster no slide carries any more is dropped.
 */
function monsterFrameStep(w: EpoxyWorld, e: RuntimeEntity, frame: 0 | 1): boolean {
  if (e.cc2SlideFrame === undefined) return false;
  if (!frameModelOn(w) || e.cooldownTicks !== 0 || w.removedUids.has(e.uid) || !w.entities.includes(e)) return false;
  if (e.cc2PrePassMoved === true) return false;
  if ((!followsCcCadence(e.type, true) && !isRffYellowTank(w, e)) || e.atLoadCell === true || e.teleportExit !== undefined) return false;
  if ((e.heldTools ?? []).length > 0) return false;
  if (monsterSlideHere(w, e) === undefined) {
    delete e.cc2SlideFrame;
    return false;
  }
  return e.cc2SlideFrame === frame;
}

/** The slide step of a tagged monster in a frame of the pre-pass. False when the player died. */
function stepMonsterInFrame(ctx: EpoxyContext, e: RuntimeEntity, frame: 0 | 1): boolean {
  const w = ctx.world;
  const tile = ConfigRegistry.getTile(w.terrain[e.y]?.[e.x]);
  // A turning floor: refused in its tagged frame, the monster bonks there and the floor turns it (Lexy game.js:1127-1162,
  // _possibly_bonk), as in the retry of an untagged one.
  if (tile.forceCycle === true) return retryRffMonster(ctx, e, frame);
  const plan = (tile.slideType === 'ice' ? tile.deflectionMap?.[e.dir] || e.dir : tile.forceDirection) as Direction;
  if (tile.slideType === 'ice') {
    const bounce = (tile.deflectionMap?.[OPPOSITE_DIRECTION[plan]] || OPPOSITE_DIRECTION[plan]) as Direction;
    let way = tryMonsterWay(ctx, e, plan);
    if (way === 'refused') way = tryMonsterWay(ctx, e, bounce);
    if (way === 'dead' || way === 'gone') return w.player.alive;
    if (way === 'refused') {
      // The refused retry bonks: the monster faces the bounce way (Lexy game.js:1192-1207).
      e.dir = bounce;
      return w.player.alive;
    }
  } else return stepForcedMonster(ctx, e, plan, frame);
  return stepMonsterAlong(ctx, e, plan, frame);
}

/**
 * One out-of-turn step of a monster along `dir` in pre-pass frame `frame`: the plan is set first, so the step takes the plan branch
 * (no direction is chosen, no random number is drawn). When it moved, the main pass skips the monster and its slide frame is tagged.
 * False when the player died.
 */
function stepMonsterAlong(ctx: EpoxyContext, e: RuntimeEntity, dir: Direction, frame: 0 | 1): boolean {
  const w = ctx.world;
  const x = e.x;
  const y = e.y;
  w.ccPlans.set(e.uid, dir);
  // Only the pre-pass inside an open entity pass of a tick times the press by the frame: the tick-start pre-pass of a parked level and the
  // parked end-of-tick one keep their press timing.
  if (w.ccPassOpen && w.inTick) w.cc2PrePassMonsterFrame = frame;
  // Wave 37 (PFPM): the arrival of this step reads the frame on every pre-pass, to place its brown-button press in a Lexy frame.
  w.cc2PrePassStepFrame = frame;
  try {
    if (!stepClassicMonsterOutOfTurn(ctx, e)) return false;
  } finally {
    w.ccPlans.delete(e.uid);
    delete w.cc2PrePassMonsterFrame;
    delete w.cc2PrePassStepFrame;
  }
  if (w.entities.includes(e) && (e.x !== x || e.y !== y)) {
    e.cc2PrePassMoved = true;
    tagMonsterSlide(w, e, frame);
  }
  return w.player.alive;
}

/** The stored way first, then the way of the floor now (Lexy _possibly_bonk, game.js:1127-1162). False when the player died. */
function stepForcedMonster(ctx: EpoxyContext, e: RuntimeEntity, now: Direction, frame: 0 | 1): boolean {
  const w = ctx.world;
  const held = forceWayAt(w, e.x, e.y) ?? now;
  if (held !== now) {
    const first = tryMonsterWay(ctx, e, held);
    if (first === 'open') return stepMonsterAlong(ctx, e, held, frame);
    if (first !== 'refused') return w.player.alive;
  }
  if (tryMonsterWay(ctx, e, now) !== 'open') return w.player.alive;
  return stepMonsterAlong(ctx, e, now, frame);
}

/**
 * Tries the forced step of a monster in the pre-pass; when it goes, the main pass of the tick skips it. False when the player
 * died. It sets the plan first, so the step takes the plan branch: no direction is chosen and no random number is drawn.
 */
function retryForcedMonster(ctx: EpoxyContext, e: RuntimeEntity, frame: 0 | 1): boolean {
  const w = ctx.world;
  const dir = ConfigRegistry.getTile(w.terrain[e.y]?.[e.x]).forceDirection as Direction;
  return stepForcedMonster(ctx, e, dir, frame);
}

/**
 * The player half of the pre-pass: a player whose forced step on a force floor was refused at frame 2 tries it again in frames 0
 * and 1 of the next tic (forced decisions, game.js:869-888), before his input; once a forced step goes in frame f, his next forced
 * steps on the force floor stay in frame f, before the input of their tic, which they therefore refuse (map054 t617-t632 ftrace).
 * Only the controlled player in his own slot (a parked player never takes a mark). False when he died.
 */
function playerFrameStep(ctx: EpoxyContext, frame: 0 | 1): boolean {
  const w = ctx.world;
  const p = w.player;
  if (!frameModelOn(w) || !p.alive || w.levelCompleted || w.swappedIn !== null || p.cc2PrePassMoved === true) return p.alive;
  const tile = ConfigRegistry.getTile(w.terrain[p.y]?.[p.x]);
  // A player who kept his ice slide with both ways refused (processPlayerSlideStep) retries it here too: Lexy runs a slide
  // in every frame (game.js:869-888).
  const iceRetry = tile.slideType === 'ice' && p.cc2FrameRetry === true && p.isSliding;
  if (!iceRetry && (tile.slideType !== 'force' || !isCarriedByForceFloor(w, tile))) {
    delete p.cc2SlideFrame;
    delete p.cc2FrameRetry;
    return true;
  }
  const retry = p.cc2FrameRetry === true;
  const due = retry || (p.cc2SlideFrame === frame && p.isSliding && p.slideCooldown === 0);
  if (!due || p.moveCooldown > 0) return true;
  if (!p.isSliding) {
    if (tile.forceCycle === true) {
      p.isSliding = true;
      p.slideDir = p.dir;
      p.slideCooldown = 0;
    } else resumeForceCarry(w);
  }
  if (!p.isSliding) return true;
  const x = p.x;
  const y = p.y;
  w.cc2PrePassPlayer = true;
  w.cc2PrePassFrame = frame;
  try {
    processPlayerSlideStep(ctx);
  } finally {
    delete w.cc2PrePassPlayer;
    delete w.cc2PrePassFrame;
  }
  if (!p.alive) return false;
  // A step that handed control on (an exit) leaves the marks to the swap.
  if (p !== w.player) return true;
  if (p.x !== x || p.y !== y) {
    delete p.cc2FrameRetry;
    p.cc2PrePassMoved = true;
    const here = ConfigRegistry.getTile(w.terrain[p.y]?.[p.x]);
    if (p.isSliding && here.slideType === 'force' && isCarriedByForceFloor(w, here)) p.cc2SlideFrame = frame;
    else delete p.cc2SlideFrame;
  } else if (!retry) {
    // Its frame step refused: it becomes a retry in the frames left, then the main pass.
    p.cc2FrameRetry = true;
    delete p.cc2SlideFrame;
  }
  return true;
}

/** Runs the pre-pass and, when a block arrived in it, the wire phase that arrival reaches. False when the player died. */
function runPrePassAndWires(ctx: EpoxyContext): boolean {
  const w = ctx.world;
  let arrived = false;
  let arrivalFrame: 0 | 1 | undefined;
  try {
    arrivalFrame = runPrePass(ctx);
    arrived = w.cc2PrePassArrived === true;
  } finally {
    delete w.cc2RffPre;
    delete w.cc2PrePassArrived;
  }
  if (!w.player.alive) return false;
  // An arrival no frame wire phase read (none was due: the first tick, or a network outside the frame model) reaches the wires here.
  if (arrived && w.signals !== undefined) {
    // A frame-0 arrival reaches two wire phases before the decisions (f0, f1), a frame-1 arrival one: the gates step that often.
    const edges = settleWorldSignals(w, false, SIGNAL_PHASE_TICK, arrivalFrame === 0 ? GATE_SETTLE_PRE_PASS0 : GATE_SETTLE_PRE_PASS1);
    setPoweredCells(ctx);
    setHoldDoors(ctx);
    fireSignalSinks(ctx, edges, SIGNAL_PHASE_TICK);
    // The clone machines and launchers that rose fire in that wire phase too, not at the next tick. The press is the arrival of this
    // pre-pass, in its frame: the settled block carries no frame of its own (a clone does), so the frame is given here, else a frame-0
    // arrival would release its clone as a press of frame 1 (game.js:869-888). fireSinksBeforePass sets cc2BeforePass, so the clone is
    // counted down by the pass at once: the pre-pass does set that flag, through this call.
    fireSinksBeforePass(ctx, arrivalFrame);
  }
  return w.player.alive;
}

/**
 * The frame-0 and frame-1 moves of the tick, then the wire phase they reach (an arrival of frame 0 or 1 reaches the wires in its
 * frame's wire phase, game.js:869-888), once per tick before any decision. False when the player died.
 * `betweenTicks`: called from the end of the previous tick, outside any tick; with nothing to run it keeps no state. Inside a tick
 * (tick start, pass start) the done mark is always set, so a tag the pass makes counts from the next tick.
 */
export function runFramePrePass(ctx: EpoxyContext, betweenTicks = false): boolean {
  const w = ctx.world;
  if (!frameModelOn(w) || w.cc2PrePassDone === true) return w.player.alive;
  if (betweenTicks && !prePassHasWork(w)) return w.player.alive;
  w.cc2PrePassDone = true;
  if (!betweenTicks && w.ccMonsterClock === 0) tagLoadedForceBlocks(w);
  if (!prePassHasWork(w)) return w.player.alive;
  return runPrePassAndWires(ctx);
}

/**
 * The Lexy wire phase of pre-pass frame `frame` (game.js:872-889), when it is the one due (cc2WireFrameNext): the frame-0 phase lets
 * in what that frame changed against `frameStart`, the frame-1 phase every source. What rises fires as at the tick end; on actor order
 * the directly wired clone machines and launchers fire too, before the decisions, as frame releases. An arrival of the pre-pass is
 * read here (its own settle is not needed). False when the player died.
 */
function runFrameWirePhase(ctx: EpoxyContext, frame: 0 | 1, frameStart: ReadonlyMap<number, boolean> | undefined): boolean {
  const w = ctx.world;
  if (w.signals === undefined || w.cc2WireFrameNext !== frame) return w.player.alive;
  if (frame === 0) w.cc2WireFrameNext = 1;
  else delete w.cc2WireFrameNext;
  const arrived = w.cc2PrePassArrived === true;
  delete w.cc2PrePassArrived;
  const edges = settleWorldSignals(w, false, SIGNAL_PHASE_TICK, frame === 0 ? GATE_SETTLE_FRAME0 : GATE_SETTLE_FRAME1, undefined, frameStart);
  setPoweredCells(ctx);
  setHoldDoors(ctx);
  // A frame phase comes before the frame-2 pass of its tic: what it releases reads the pass as a before-pass release does (the pass
  // view closed: the monster clock of the pass to come, no turn of this pass spent).
  const passOpen = w.ccPassOpen;
  w.ccPassOpen = false;
  w.cc2HoldScope = { frames: [frame === 0 ? 1 : 2] };
  try {
    fireSignalSinks(ctx, edges, SIGNAL_PHASE_TICK, undefined, frame);
    if (!w.player.alive || w.levelCompleted) return w.player.alive;
    if (arrived || w.cc2ActorOrder === true) fireSinksBeforePass(ctx, arrived ? frame : undefined, true);
  } finally {
    w.ccPassOpen = passOpen;
    delete w.cc2HoldScope;
  }
  return w.player.alive;
}

/**
 * The frame wire phases still due when the pre-pass did not run them (it had nothing to move, or it was cut short). Nothing moved in
 * frame 0, so the pure sample taken now is the frame-start one: the frame-0 phase lets in a frame-0 arrival and a pulse source's press
 * (the pure sample reads a pulse at its last level, so the pending press counts as a change).
 */
export function finishFrameWirePhases(ctx: EpoxyContext): void {
  const w = ctx.world;
  if (w.cc2WireFrameNext === undefined) return;
  if (!w.player.alive || w.levelCompleted || w.signals === undefined) {
    delete w.cc2WireFrameNext;
    return;
  }
  if (w.cc2WireFrameNext === 0 && !runFrameWirePhase(ctx, 0, sampleFrameStart(w))) return;
  if (w.cc2WireFrameNext === 1) runFrameWirePhase(ctx, 1, undefined);
}

/** A new level, or a restored state: no pre-pass is running or done. */
export function resetFrameWorld(w: EpoxyWorld): void {
  delete w.cc2HeldForce;
  delete w.cc2HoldScope;
  delete w.cc2KeyRefused;
  delete w.cc2WireFrameNext;
  delete w.cc2PrePassDone;
  delete w.cc2PrePassArrived;
  delete w.cc2PrePassStepping;
  delete w.cc2PrePassFrame;
  delete w.cc2PrePassMonsterFrame;
  delete w.cc2PrePassPlayer;
  delete w.cc2RffPre;
  delete w.cc2RffMain;
}

/** The end of a tick's entity pass: the next tick's pre-pass is still to come, and nothing the pre-pass moved is still marked. */
export function closeFramePass(w: EpoxyWorld): void {
  const next = w.cc2HeldForce?.[3];
  if (next !== undefined) w.cc2HeldForce = { 0: next };
  else delete w.cc2HeldForce;
  delete w.cc2PrePassDone;
  for (const e of w.entities) if (e.cc2PrePassMoved === true) delete e.cc2PrePassMoved;
  for (const pl of [w.player, ...w.parked]) delete pl.cc2PrePassMoved;
}

/** The frame of the slider stepping in the pre-pass now, else undefined (the main pass: frame 2). */
export function steppingFrame(w: EpoxyWorld, slider: RuntimeEntity | undefined): 0 | 1 | 2 | undefined {
  if (slider === undefined) return undefined;
  return w.cc2PrePassStepping === true ? w.cc2PrePassFrame : DECISION_FRAME;
}

/** Whether the block stands on ice or on a pad that holds its exit (a boxed-in slide there retries in the next frame). */
function boxedOnIce(w: EpoxyWorld, block: RuntimeEntity): boolean {
  return ConfigRegistry.getTile(w.terrain[block.y]?.[block.x]).slideType === 'ice' || padHoldsExit(w, block.x, block.y);
}

/**
 * A sliding block boxed in on ice in the main pass (frame 2) tries again in frame 0 of the next tick (Lexy retries a refused
 * forced step in every frame, game.js:869-888), then frame 1, then the main pass.
 */
export function tagBoxedMainPassSlider(w: EpoxyWorld, block: RuntimeEntity, fromX: number, fromY: number): boolean {
  if (!frameModelOn(w) || !w.entities.includes(block)) return false;
  if (block.x !== fromX || block.y !== fromY || !block.isSliding || block.arrivalTicks !== undefined || block.cooldownTicks !== 0) return false;
  if (!boxedOnIce(w, block)) return false;
  block.cc2SlideFrame = 0;
  block.cc2SlideDue = 1;
  return true;
}

/** Whether the block stands on a fixed force floor (not a turning or random one, which keep the after-pass retry). */
export function fixedForceFloor(w: EpoxyWorld, block: RuntimeEntity): boolean {
  const tile = ConfigRegistry.getTile(w.terrain[block.y]?.[block.x]);
  return tile.slideType === 'force' && tile.forceCycle !== true && tile.forceDirection !== undefined && tile.forceDirection !== 'RANDOM';
}

/** Whether a turning floor acts on this actor at all, so a monster or block loaded on one draws in the idle phase of tic 0 (wave 35, LRF). */
function rffLoadSubject(w: EpoxyWorld, e: RuntimeEntity): boolean {
  const def = ConfigRegistry.getEntityDef(e.type);
  if (e.kind === 'block') return def?.slidesOnForce === true;
  if (e.kind !== 'monster') return false;
  if (def?.ignoresFloorEffects === true || def?.ignoresSlidingFloors === true) return false;
  if (def?.steeredBy !== undefined && !isRffYellowTank(w, e)) return false;
  return !slideImmune(w, e, ConfigRegistry.getTile(w.terrain[e.y]?.[e.x]));
}

/**
 * A block loaded on a fixed force floor first slides in frame 1 of tic 0 (Lexy lanes w24_ff_pair_w, w26_ff_fireball, w26_ff_off: t0f1),
 * so the tic-0 pre-pass tags it for frame 1; it keeps that frame. Run at the pre-pass of tic 0 (clock 0, inside the tick).
 */
function tagLoadedForceBlocks(w: EpoxyWorld): void {
  if (!frameModelOn(w)) return;
  if (rffActive(w)) {
    // Wave 35 (LFF): a monster or the controlled player loaded on a fixed force floor first slides in frame 1 of tic 0, as in Lexy.
    for (const e of w.entities) {
      if (e.kind !== 'monster' || e.cc2SlideFrame !== undefined || e.cooldownTicks !== 0 || e.atLoadCell === true) continue;
      if (!fixedForceFloor(w, e) || monsterSlideHere(w, e) !== 'force') continue;
      e.dir = ConfigRegistry.getTile(w.terrain[e.y]?.[e.x]).forceDirection as Direction;
      e.cc2SlideFrame = 1;
    }
    const p = w.player;
    const pt = ConfigRegistry.getTile(w.terrain[p.y]?.[p.x]);
    if (w.swappedIn === null && p.moveCooldown === 0 && pt.slideType === 'force' && pt.forceCycle !== true && pt.forceDirection !== undefined && pt.forceDirection !== 'RANDOM' && isCarriedByForceFloor(w, pt)) {
      p.isSliding = true;
      p.slideDir = pt.forceDirection as Direction;
      p.dir = pt.forceDirection as Direction;
      p.slideCooldown = 0;
      p.cc2SlideFrame = 1;
    }
  }
  for (const e of w.entities) {
    // A block marked as landed by a move (cc2SlideArrived) is not a block at its load state.
    if (e.kind !== 'block' || e.cc2SlideArrived === true || e.arrivalTicks !== undefined || e.cc2SlideFrame !== undefined || e.cc2ArrivalWait !== undefined) continue;
    const tile = ConfigRegistry.getTile(w.terrain[e.y]?.[e.x]);
    if (!fixedForceFloor(w, e) || tile.isCloneMachine === true) continue;
    if (ConfigRegistry.getEntityDef(e.type)?.slidesOnForce !== true) continue;
    e.isSliding = true;
    e.dir = tile.forceDirection as Direction;
    e.cooldownTicks = 0;
    e.cc2SlideFrame = 1;
    e.cc2SlideDue = 1;
  }
}

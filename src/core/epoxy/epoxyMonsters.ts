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

import { padHoldsExit, placeEntity, slowsCountdowns } from './epoxyWorld';
import { clearCooldown, countDown, holdsStepThisTurn, setCountdown, setOneTurnWait, setRestAfterStep } from './cc3dCountdown';
import { entityByUid, isListed } from './epoxyEntityIndex';
import { usesCc2Engine } from './ccRules';
import { foilBumpedWall } from './epoxyCc2Items';
import { ConfigRegistry } from '../../config/ConfigRegistry';
import { DIRECTION_VECTORS, ORDERED_DIRECTIONS } from '../../config/constants';
import { AudioManager } from '../../audio/AudioManager';
import {
  CC_BLOB_BUTTON_DELAY_PASSES,
  EMULATE_CYCLE_PATTERN,
  CC_BLOB_TYPE,
  STEER_MONSTERS_ACTION,
  CC_MONSTER_BUTTON_DELAY_PASSES,
  CC_WALKER_TYPE,
  followsCcCadence,
  followsTeethPhase,
  CC2_ENTITY_TOOL_CAPACITY,
  CC2_FLOOR_STEP_DIVISOR,
  CC2_MONSTER_PASSABLE_KEYS,
  CC2_MONSTER_PICKED_KEY,
  CC3D_MONSTER_FLOOR_STEP_TICKS,
  CC3D_MONSTER_STEP_TICKS,
  CC3D_REST_PHASE_TICKS,
  CC3D_LEGS_PATTERNS,
  CC3D_RESTING_TYPES,
  ccStepTicks,
  CC_GHOST_TYPE,
  CHASE_PLAYER_PATTERN,
  DEFAULT_MONSTER_MOVE_INTERVAL_TICKS,
  FLEE_PLAYER_PATTERN,
  FLOOR_TILE_ID,
  FORWARD_ELSE_DRAW_PATTERN,
  HIKING_BOOTS_ITEM_ID,
  MONSTER_IGNORED_KEY_COLOR,
  NO_SIGN_EMPTY_ID,
  MONSTER_PICKUP_COLLECTIBLES,
  BLUE_REVERSE_ACTION,
  OPPOSITE_DIRECTION,
  PHASE_LINE_PATTERN,
  PULSE_WIRED_ACTION,
  RANDOM_DRAW_PATTERN,
  STATIONARY_PATTERN,
  STONE_DEATH_REASON_KEY,
  teethCycleOf,
  spentBombItem,
  teethMayDecide,
  TURTLE_TILE_ID
} from '../coreConstants';
import { cellHasCanopy } from '../EdgeRules';
import { bootsPullBlocks, isPhasingEntityType } from '../RulesetFeatures';
import { ButtonAction, CcArrival, Direction, EntityDefinition, PlayerState, RelativeTurn, RuntimeEntity, TileDefinition } from '../types';
import { isCc2YellowTank, markYellowButtonArrival } from './epoxySteering';
import { CC2_BLOB_BEHAVIOR_DEFAULT, CcGenerators, drawBlobDirection, drawCc2BlobDirection, drawWalkerByte, drawWalkerTurn } from './ccGenerators';
import { actorAtRest } from './epoxySignals';
import { holdsCc3dBomb, attemptPushBlock, canPushBlock, eraseSplash, leaveBlockSplash, leaveSplash, pruneSplashes, stepSlidingBlock } from './epoxyBlocks';
import { isLitChargeItem } from './epoxyCharges';
import { advanceEmulation, emulatedDef } from './epoxyEmulation';
import { CC2_FRAMES_PER_TICK, PRE_PASS_END_FRAME_SHIFT, drawRffEntity, forceCycleArrival, isRffYellowTank, rffActive, rffDefer, rffHolds, rffStepStart } from './epoxyForceCycle';
import { heldToolHaste, stepMirrorFloor } from './epoxyMirrors';
import { followRail } from './epoxyRails';
import { railRedirect } from './epoxyRailsCc2';
import { pulledIntoPlayer } from './epoxyWorld';
import { absorbMonsterContact, shieldedFromContact, shieldedPlayerAt, wardBootsHeld } from './epoxyWard';
import { bumpRollingBall, checkBallWay, droppedActorId, isRollingBallDef, launchRollingBall } from './epoxyRollingBall';
import { consumeShotAt, killMonsterByShot, meltChangesFloor } from './epoxyShots';
import { enterSwivel, leaveSwivel } from './epoxySwivels';
import {
  EpoxyContext,
  EpoxyWorld,
  applyRelativeTurn,
  consumeFishGate,
  currentEntityPass,
  getEntityAt,
  shotAt,
  isCellClosedTrap,
  isEdgeBlocked,
  isInBounds,
  isOpenFishGate,
  monsterLeavesCell,
  mapWidth,
  monsterSlowdown,
  notePulseArrival,
  playerCharacterOf,
  playersOf,
  removeEntity,
  playerAtCell,
  takeRevealedTerrain,
  withPlayer,
  killPlayerAt,
  CC2_PARK_FRAME,
  isClassicCc1,
  isCc2FloorLike,
  isDrawnForceFloor,
  fixedForceWay,
  forceWayAt
} from './epoxyWorld';
import { CC2_DEFAULT_FRAME, turnMarkedTanks } from './epoxyDevices';
import { ejectTrapsOpenedBy, stepEndFrameOf, tickParkedPlayer } from './epoxyPlayer';
import { closeFramePass, finishFrameWirePhases, fixedForceFloor, frameModelOn, holdMainPassArrival, runFramePrePass, tagBoxedMainPassSlider } from './epoxyFrames';

/**
 * CC2 engine: the monsters a brown press freed from a trap whose ejection was refused, for the rest of the pass that applied the press
 * (never serialized; emptied when the pass ends). Lexy decides such a monster in its own turn with the trap open (the presser has not
 * left yet), while the button of an arrival applied at the pass start reads released again by the time the decision pass runs. It then
 * moves only if the button is still held when its turn comes (trapHeldOpenAtItsTurn): a presser that acts first and leaves shuts the
 * trap again, and the monster stays.
 */
const freedByPress = new WeakMap<EpoxyWorld, Set<number>>();

/** Records that a press has just opened the trap this monster stands in and could not eject it: it decides and moves as if the trap were open. */
export function markFreedByPress(w: EpoxyWorld, uid: number): void {
  const set = freedByPress.get(w) ?? new Set<number>();
  set.add(uid);
  freedByPress.set(w, set);
}

/**
 * CC2 engine: the cells of the brown presses of monsters that are due by the pass about to start and not applied yet. A press applied
 * before them (the player's, at the tick start) must not count them as holding a trap: the first press of the pass is the opening one.
 */
export function dueBrownPressCells(w: EpoxyWorld): Array<{ x: number; y: number }> {
  return w.ccArrivals
    .filter((a) => a.action === 'hold_trap' && a.due <= w.ccMonsterClock && w.entities.some((e) => e.uid === a.uid && e.x === a.x && e.y === a.y))
    .map((a) => ({ x: a.x, y: a.y }));
}

/**
 * Whether a button linked to the trap at (x, y) still holds it open at this point of the move pass: a latched button, an entity resting
 * on it (a monster whose cooldown is spent has not left it; a block at rest, but not one still sliding or arriving: it presses after this
 * monster's turn), or a player whose step onto it has ended. A button a monster left earlier in the pass does not, although
 * isButtonPressed keeps reading it as pressed for the whole pass.
 */
function trapHeldOpenAtItsTurn(w: EpoxyWorld, x: number, y: number): boolean {
  const width = mapWidth(w);
  return w.trapLinks.some((l) => {
    if (l.trapX !== x || l.trapY !== y) return false;
    if ((w.cc2ToggledButtonCells ?? []).includes(l.buttonY * width + l.buttonX)) return true;
    const p = w.player;
    if (p.x === l.buttonX && p.y === l.buttonY && !(p.cc3dArrival?.brown?.x === l.buttonX && p.cc3dArrival.brown.y === l.buttonY)) return true;
    return w.entities.some((e) => e.x === l.buttonX && e.y === l.buttonY && (e.kind === 'block' ? !e.isSliding && e.arrivalTicks === undefined : e.cooldownTicks === 0));
  });
}

/** Whether a monster a press freed in this pass is held again at its turn: its trap is linked to a button that nothing holds any more. */
function refrozenAtItsTurn(w: EpoxyWorld, entity: RuntimeEntity): boolean {
  if (freedByPress.get(w)?.has(entity.uid) !== true) return false;
  if (!w.trapLinks.some((l) => l.trapX === entity.x && l.trapY === entity.y)) return false;
  return !trapHeldOpenAtItsTurn(w, entity.x, entity.y);
}

/** Whether the closed trap under this monster holds it: a monster a press freed in this pass is not held. */
function heldByTrap(w: EpoxyWorld, entity: RuntimeEntity): boolean {
  return isCellClosedTrap(w, entity.x, entity.y) && freedByPress.get(w)?.has(entity.uid) !== true;
}

/** Whether a monster that pushes blocks (the CC2 rover) pushes a chain of blocks, as the player does: on the CC2 engine, off the CC3D pace. */
function monsterChainsPush(w: EpoxyWorld): boolean {
  return usesCc2Engine(w.level) && !w.cc3dPace;
}

/**
 * CC2 engine, off the CC3D pace: a block the hook of a mirror pulled (cc2PullFirst) makes its pulled move at the start of the tick,
 * after the pre-pass, as Lexy takes the pending push in the first frame (game.js:1703-1710); the move is the block's turn of the pass.
 */
function runPullFirst(ctx: EpoxyContext): void {
  const w = ctx.world;
  if (!usesCc2Engine(w.level) || w.cc3dPace) return;
  for (let i = w.entities.length - 1; i >= 0; i--) {
    const block = w.entities[i];
    if (block === undefined || block.cc2PullFirst !== true || block.cc2PendingPull === undefined || block.isSliding) continue;
    const pull = block.cc2PendingPull;
    delete block.cc2PendingPull;
    delete block.cc2PullFirst;
    attemptPushBlock(ctx, block, pull, false);
    w.turnSpent.set(block.uid, w.ccMonsterClock);
  }
}

export function updateEntities(ctx: EpoxyContext): void {
  const w = ctx.world;
  // CC2 engine, off the CC3D pace: a marked tank turns at its own decision (planClassicDecisions), not at the pass start.
  if (w.ccRules && !(usesCc2Engine(w.level) && !w.cc3dPace)) turnMarkedTanks(w);
  try {
    // A death in the arrivals that fall due at the pass start still closes the pass (closeFramePass in the finally).
    if (w.ccRules) {
      if (!applyQueuedPassStartArrivals(ctx)) return;
    } else if (w.cc3dPace) {
      dropOrphanArrivals(w);
    }
    w.ccPassOpen = w.ccRules || w.cc3dPace;
    // CC2 engine: the moves of frames 0 and 1 come before the decisions. They run inside the open pass: a monster clone made by a block
    // that lands in frame 0 then reads the clock of this pass (map045: a fireball released t1541f0 steps at t1545; with the pass
    // closed its first wait is one pass short).
    if (w.ccRules && !runFramePrePass(ctx)) return;
    if (w.ccRules) runPullFirst(ctx);
    // CC2 engine: the green points of frames 0 and 1 the pre-pass did not reach (a teleport or a toggle whose step ended in them) come
    // before the frame wire phases it did not run.
    if (w.ccRules && w.player.alive && !applyGreenFrameToggles(ctx, 1)) return;
    // Actor order: the frame wire phases the pre-pass did not run (nothing to move) run before the decisions.
    if (w.ccRules) {
      finishFrameWirePhases(ctx);
      if (!w.player.alive || w.levelCompleted) return;
    }
    // CC2 engine, wave 31: the monsters whose bump melts ice are those of this pass's decisions and moves (a frame pre-pass melt does not
    // count); the after-pass ice retry reads the set.
    delete w.cc2IceMelters;
    if (w.ccRules && !planClassicDecisions(ctx)) return;
    const passClock = w.ccMonsterClock;
    runEntityPass(ctx);
    // CC2 engine: a green toggle a monster's step queued is applied after the entity pass (Lexy do_post_actor_phase).
    if (w.ccRules && usesCc2Engine(w.level) && w.player.alive && !applyQueuedArrivals(ctx, undefined, passClock, true)) return;
    // CC2 engine: the players a monster's probe doomed die now, the pass over.
    if (w.cc2ProbeKills !== undefined) applyProbeKills(ctx);
  } finally {
    delete w.cc2ProbeKills;
    delete w.cc2RffMain;
    w.ccPassOpen = false;
    closeFramePass(w);
    // CC2 engine, actor order: the per-pass sets live for one pass only.
    w.cc2TurnSeen = undefined;
    w.cc2SkipTurn = undefined;
    delete w.cc2IceMelters;
    w.ccPlans.clear();
    freedByPress.delete(w);
    w.entityPassSeen.clear();
    w.turnSpent.clear();
    pruneSplashes(w);
  }
}

/**
 * CC2 engine: applies the green presses and the green pad teleports whose step ended in a frame up to `frame` (Lexy's do_post_actor_phase
 * toggles after each frame's action phase; a teleport is an actor's turn of that frame). `kind` limits it to the teleports ('tp') or to
 * the toggles ('toggle'). Returns false when an arrival killed the player.
 */
export function applyGreenFrameToggles(ctx: EpoxyContext, frame: 0 | 1, kind?: 'tp' | 'toggle'): boolean {
  const w = ctx.world;
  if (!w.ccRules || !usesCc2Engine(w.level) || w.cc3dPace || !w.ccArrivals.some((a) => a.cc2EndFrame !== undefined)) return true;
  return applyQueuedArrivals(ctx, undefined, w.ccMonsterClock, true, false, { frame, kind });
}

/** The uids whose bomb removal was applied and whose queued button press (afterRemoval) has not run yet, per world (never serialized). */
const bombRemovalsApplied = new WeakMap<EpoxyWorld, Set<number>>();

/** Records that the bomb removal of a block was applied here, so the press queued behind it (afterRemoval) fires. */
export function markBombRemovalApplied(w: EpoxyWorld, uid: number): void {
  const applied = bombRemovalsApplied.get(w) ?? new Set<number>();
  applied.add(uid);
  bombRemovalsApplied.set(w, applied);
}

/** The uids whose bomb removal was applied and whose queued press has not run yet, for an undo snapshot (empty when none). */
export function snapshotBombRemovals(w: EpoxyWorld): number[] {
  return [...(bombRemovalsApplied.get(w) ?? [])];
}

/** Puts back the uids of a snapshot (or clears them with none): the set is game state, since it decides whether a queued press fires. */
export function restoreBombRemovals(w: EpoxyWorld, uids: readonly number[] | undefined): void {
  if (uids === undefined || uids.length === 0) bombRemovalsApplied.delete(w);
  else bombRemovalsApplied.set(w, new Set(uids));
}

/**
 * CC2 engine: applies the hazard removals that are due in the pass about to run (water, slime and fire killed a monster at the end of
 * its step), ahead of the wire phase and the clone release of that pass, so a dead monster no longer blocks them.
 */
export function applyDueHazardRemovals(ctx: EpoxyContext): void {
  const w = ctx.world;
  if (!w.ccRules || !usesCc2Engine(w.level) || w.cc3dPace) return;
  applyQueuedArrivals(ctx, undefined, undefined, false, true);
}

/**
 * CC2 engine: the queued presses applied at the start of an entity pass close the previous tick, so a clone machine they
 * trigger counts the clone down one tick longer (w.cc2BeforePass). Other levels apply them as before.
 */
function applyQueuedPassStartArrivals(ctx: EpoxyContext): boolean {
  const w = ctx.world;
  if (!usesCc2Engine(w.level)) return applyQueuedArrivals(ctx);
  // A teleport waits for its monster's own turn (applied there); one whose monster is gone is void.
  if (w.ccArrivals.some((a) => a.teleport === true)) {
    w.ccArrivals = w.ccArrivals.filter((a) => a.teleport !== true || w.entities.some((e) => e.uid === a.uid));
  }
  w.cc2BeforePass = true;
  try {
    return applyQueuedArrivals(ctx);
  } finally {
    w.cc2BeforePass = undefined;
  }
}

/**
 * Turns a monster on a CC2 transmogrifier: the one kind its table names, or for a blob a kind drawn by the walker byte of a CC2
 * level (the level random stream of a native one), drawn only here, so a level without this tile draws nothing more. Nothing
 * happens when the cell no longer holds a CC2 transmogrifier.
 */
function transmogrifyCc2(w: EpoxyWorld, entity: RuntimeEntity, tile: TileDefinition): void {
  if (tile.transmogrifyTable !== 'cc2') return;
  const def = ConfigRegistry.getEntityDef(entity.type);
  const pool = def?.transmogrifiesToCc2Pool;
  if (def?.transmogrifiesCc2EngineOnly === true && !(usesCc2Engine(w.level) && !w.cc3dPace)) return;
  if (def?.transmogrifiesToCc2 !== undefined) entity.type = def.transmogrifiesToCc2;
  else if (pool !== undefined && pool.length > 0 && usesCc2Engine(w.level) && w.ccGenerators !== null) entity.type = pool[drawWalkerByte(w.ccGenerators) % pool.length];
  else if (pool !== undefined && pool.length > 0) entity.type = pool[w.rng.nextInt(0, pool.length - 1)];
  else return;
  delete entity.tankTurn;
}

/**
 * Classic rules, start of an entity pass: applies the monster button presses whose time has come, in the order they
 * were queued. A press is void when its monster is gone or has left the button. Returns false when a press killed
 * the player (the pass then stops).
 */
function applyQueuedArrivals(
  ctx: EpoxyContext,
  ownerUid?: number,
  passClock?: number,
  endOfPass = false,
  onlyRemovals = false,
  greenPoint?: { frame: 0 | 1; kind?: 'tp' | 'toggle' }
): boolean {
  const w = ctx.world;
  if (w.ccArrivals.length === 0) return true;
  const pass = passClock ?? w.ccMonsterClock;
  // CC2 engine: the presses are applied at the start of the pass, the teleports in the own turn of their monster, the green
  // toggles after the pass (endOfPass).
  const cc2 = usesCc2Engine(w.level);
  // CC2 engine: water, slime and fire tiles kill a monster when its step ends (Lexy on_arrive: fire 954-972, water 980-1010,
  // slime 1123-1137), so the removal is due at the start of the pass after the one its step ended in (the pass the monster would
  // decide in), whatever the step length (a clone's out-of-turn step included). A bomb and a lit flame jet (burnsOccupants, a ghost's
  // burn) keep the due they were queued with (a bomb's own main-pass step is queued one pass later, as its plain button press: see
  // cc2MainPassStep). Undefined: this arrival is not a hazard removal of that kind.
  const hazardStepEnded = (a: CcArrival): boolean | undefined => {
    if (!cc2 || w.cc3dPace || ((a.removal === undefined || a.removal === 'bomb') && a.transmogrify !== true && a.dropBall === undefined)) return undefined;
    if (a.removal === 'burn' && ConfigRegistry.getTile(w.terrain[a.y]?.[a.x]).burnsOccupants === true) return undefined;
    const monster = entityByUid(w, a.uid);
    // A monster that is gone or has left the cell makes the arrival void: the old arithmetic drops it.
    if (monster === undefined || monster.x !== a.x || monster.y !== a.y) return undefined;
    // The fallback keeps a removal from outliving its step, whatever the cooldown does: a monster whose cooldown never counts down (a
    // steered monster at rest, a stationary one) must not stay in the water for good once the old arithmetic passed by the margin.
    if (a.due + HAZARD_REMOVAL_MARGIN_PASSES <= pass) return true;
    if (monster.cooldownTicks !== 0) return false;
    // A step end that was never recorded (an arrival at rest) is due at the old arithmetic: it cannot escape by deciding.
    if (monster.stepEndedPass === undefined) return a.due <= pass;
    return monster.stepEndedPass <= pass;
  };
  // CC2 engine: the press of a clone's out-of-turn step onto a button (stepEnd) is due at the first pass start where that step has ended
  // (cooldown 0, the same test as the hazard removals), or at the old arithmetic plus the margin when the cooldown never counts down.
  // A monster that is gone or has left the cell makes it void: it is due at once and dropped by the loop below.
  const stepEndDue = (a: CcArrival): boolean | undefined => {
    if (a.stepEnd !== true) return undefined;
    const monster = entityByUid(w, a.uid);
    if (monster === undefined || monster.x !== a.x || monster.y !== a.y) return true;
    return monster.cooldownTicks === 0 || a.due + HAZARD_REMOVAL_MARGIN_PASSES <= pass;
  };
  const isDue = (a: CcArrival): boolean =>
    a.greenPad === true
      // A green pad teleport runs at the frame point its step ended in, or after the pass when that frame is the last.
      ? !onlyRemovals && ownerUid === undefined && a.due <= pass && greenPoint?.kind !== 'toggle' && (greenPoint !== undefined ? (a.cc2EndFrame ?? 1) <= greenPoint.frame : endOfPass)
      : (!onlyRemovals || a.removal !== undefined || a.transmogrify === true || a.dropBall !== undefined) &&
        (stepEndDue(a) ?? hazardStepEnded(a) ?? a.due <= pass) &&
        (ownerUid === undefined || a.uid === ownerUid) &&
        (!cc2 || (a.teleport === true) === (ownerUid !== undefined)) &&
        (!(cc2 && ownerUid === undefined) || (a.action === 'toggle_walls' || a.afterPass === true) === endOfPass) &&
        (greenPoint === undefined || (a.cc2EndFrame !== undefined && a.cc2EndFrame <= greenPoint.frame && greenPoint.kind !== 'tp'));
  let due = w.ccArrivals.filter(isDue);
  // After the pass, the presses of the action phase (afterPass) come before the green toggle (Lexy do_post_actor_phase). Stable partition.
  if (endOfPass) due = [...due.filter((a) => a.afterPass === true), ...due.filter((a) => a.afterPass !== true)];
  // The green pad teleports of a frame come before its green toggles (an actor's turn, then do_post_actor_phase), in Lexy's actor order:
  // the reverse of the entity list.
  if (due.some((a) => a.greenPad === true)) {
    const rank = (a: CcArrival): number => w.entities.findIndex((e) => e.uid === a.uid);
    const jumps = due.filter((a) => a.greenPad === true).sort((a, b) => rank(b) - rank(a));
    due = [...jumps, ...due.filter((a) => a.greenPad !== true)];
  }
  if (due.length === 0) return true;
  w.ccArrivals = w.ccArrivals.filter((a) => !isDue(a));
  w.ccArrivalsRunning = true;
  try {
    for (const [dueIndex, arrival] of due.entries()) {
      // The press queued behind a bomb removal: its monster is gone by now, so the presence check is skipped. The button fires what it is now.
      if (arrival.afterRemoval === true) {
        // The press goes only with a bomb removal that was applied: a monster that still stands (its removal is void, or it left the
        // cell) pressed nothing here (Lexy on_stand kills first, then the button under the dead actor is stepped on).
        const applied = bombRemovalsApplied.get(w);
        if (applied?.delete(arrival.uid) !== true) continue;
        const under = ConfigRegistry.getTile(w.terrain[arrival.y]?.[arrival.x]);
        if (arrival.action !== undefined && under.buttonAction !== undefined && under.buttonWorkedBy !== 'player' && !ctx.triggerButton(arrival.x, arrival.y, under.buttonAction)) return false;
        // A brown button keeps the press of the monster the bomb killed for good (Lexy add_press without remove_press) and the traps it
        // opens eject what they hold, as for a block the bomb destroyed (Lexy lane l109_bomb).
        if (arrival.action === 'hold_trap' && under.buttonAction === 'hold_trap') {
          const waiting = due.slice(dueIndex + 1).filter((a) => a.action === 'hold_trap').map((a) => ({ x: a.x, y: a.y }));
          ejectTrapsOpenedBy(ctx, arrival.x, arrival.y, { presser: 'monster', lead: false, extraTick: !endOfPass, waiting, latches: true });
          if (!w.player.alive) return false;
        }
        continue;
      }
      const monster = entityByUid(w, arrival.uid);
      if (monster !== undefined && arrival.jetHeld === true && (monster.x !== arrival.x || monster.y !== arrival.y)) {
        // The mirror stepped off before its held burn came due: it would have burnt when its step ended, unless the jet went out since.
        burnHeldMirror(ctx, monster, arrival);
        continue;
      }
      if (monster === undefined || monster.x !== arrival.x || monster.y !== arrival.y) {
        // The tool already left the belt: a monster gone or moved before its step ended leaves the ball lying where it took the new tool.
        if (arrival.dropBall !== undefined && w.items[arrival.y][arrival.x] === null) w.items[arrival.y][arrival.x] = arrival.dropBall;
        continue;
      }
      if (arrival.removal !== undefined) {
        applyPendingRemoval(ctx, monster);
        continue;
      }
      if (arrival.pulse === true) {
        notePulseArrival(w, arrival.x, arrival.y, monster);
        continue;
      }
      if (arrival.transmogrify === true) {
        transmogrifyCc2(w, monster, ConfigRegistry.getTile(w.terrain[arrival.y]?.[arrival.x]));
        continue;
      }
      if (arrival.dropBall !== undefined) {
        // Set down where the monster stands, a ball rolls off at once. A cell that holds an item by now keeps the ball off it (Lexy
        // _place_dropped_item refuses a cell with an item): it is lost.
        if (w.items[arrival.y][arrival.x] === null) launchRollingBall(ctx, arrival.x, arrival.y, monster.dir, arrival.dropBall);
        // A ball that is blocked as it is set down kills what blocks it, the player included.
        if (!w.player.alive) return false;
        continue;
      }
      // CC2 engine, actor order: a main-pass step onto a pad ends in frame 0 or 1 of the next tic, and Lexy runs its jump there, in the
      // monster's own action of that frame (do_actor_cooldown -> step_on_cell -> do_actor_idle -> attempt_teleport, game.js:1072-1085,
      // 1346-1373, 2310-2335), after the decisions of this tic. The frame pre-pass runs it at the monster's slot (cc2JumpDue).
      if (
        arrival.teleport === true &&
        cc2 &&
        !w.cc3dPace &&
        arrival.greenPad !== true &&
        frameModelOn(w) &&
        w.cc2ActorOrder === true &&
        w.cc2InPrePass !== true &&
        monster.cc2StepEndsInFrame2 !== true &&
        // The step still runs as its turn opens, so it ends in this turn: one that ended before it (a release step) decides in this very
        // turn and jumps now, as before, so the jump is never lost.
        monster.cooldownTicks > 0
      ) {
        monster.cc2JumpDue = monster.cc2StepEndsInFrame0 === true ? 0 : 1;
        continue;
      }
      if (arrival.teleport === true) {
        if (!(cc2 ? applyStepEndTeleport(ctx, monster) : applyQueuedTeleport(ctx, monster, arrival, pass))) return false;
        continue;
      }
      // The button fires what it is now: a tile changed since the step fires its current action, or nothing.
      const tile = ConfigRegistry.getTile(w.terrain[arrival.y]?.[arrival.x]);
      if (arrival.action === undefined || tile.buttonAction === undefined || tile.buttonWorkedBy === 'player') continue;
      // The press of a clone's step end carries the frame that step ends in (its cc2Frame tag), as a direct wire press does; the release
      // frame of the surrounding press is saved and restored, never deleted: it is undefined on every path today, and is restored
      // rather than deleted so a future caller inside a release scope keeps its frame.
      const savedFrame = w.cc2ReleaseFrame;
      if (arrival.stepEnd === true) w.cc2ReleaseFrame = monster.cc2Frame ?? CC2_DEFAULT_FRAME;
      // Wave 37 (PFPMC2): the clone machine this press fires reads the releaser's list ordinal (a template listed before it acts later).
      w.cc2ReleaserOrdinal = monster.listOrdinal;
      w.cc2ReleaserFrame = monster.cc2StepEndsInFrame0 === true ? 0 : monster.cc2StepEndsInFrame2 === true ? HOOK_RELEASE_END_FRAME : MAIN_PASS_END_FRAME;
      try {
        if (!ctx.triggerButton(arrival.x, arrival.y, tile.buttonAction)) return false;
      } finally {
        delete w.cc2ReleaserOrdinal;
        delete w.cc2ReleaserFrame;
        if (arrival.stepEnd === true) {
          if (savedFrame === undefined) delete w.cc2ReleaseFrame;
          else w.cc2ReleaseFrame = savedFrame;
        }
      }
      // A brown press opens the traps linked to the button and ejects what they hold, whoever pressed (Lexy trap add_press,
      // tiletypes.js:1764-1779). Run after the finally above, so the releaser's ordinal does not leak into the presses an ejection starts.
      // The presses still due in this pass are not held yet: they must not keep a trap shut against this one.
      if (tile.buttonAction === 'hold_trap') {
        const waiting = due.slice(dueIndex + 1).filter((a) => a.action === 'hold_trap').map((a) => ({ x: a.x, y: a.y }));
        ejectTrapsOpenedBy(ctx, arrival.x, arrival.y, { presser: 'monster', lead: false, extraTick: !endOfPass, waiting, pressFrame: monster.cc2PressFrame ?? MAIN_PASS_END_FRAME, presserOrdinal: monster.listOrdinal, presserStepEnd: monster.stepEndedPass, presserEndFrame: stepEndFrameOf(monster) });
        if (!w.player.alive) return false;
      }
    }
  } finally {
    w.ccArrivalsRunning = false;
  }
  return true;
}

/**
 * CC3D: a monster whose step ended on a teleporter is moved onto the destination pad when that step ends, then makes
 * a fast exit step of its own (the speed orb factor applies to it). Returns false when the exit cell killed the player.
 * Timing. A floor step counts the pass it starts in as its first tick (stepMonster). The exit step is taken on the pass
 * after the teleport: the one-turn wait set here is taken by this very pass, and the step follows on the next one.
 */
function applyQueuedTeleport(ctx: EpoxyContext, monster: RuntimeEntity, arrival: CcArrival, pass: number): boolean {
  const w = ctx.world;
  if (!ctx.teleportEntity(monster, arrival.x, arrival.y, monster.dir, true)) return true;
  // The monster stands on the destination pad now and leaves by the forced fast step on the next tick: the cooldown
  // of 1 is spent by this very pass, so the next pass takes the step (see stepMonsterCore).
  setOneTurnWait(slowsCountdowns(w), monster);
  const queued = w.ccArrivals.length;
  if (!resolveMonsterArrival(ctx, monster, false)) return false;
  // What the pad does to the monster acts at the end of the arrival tick, with the exit step still to come.
  for (let i = queued; i < w.ccArrivals.length; i++) {
    if (w.ccArrivals[i].uid === monster.uid) w.ccArrivals[i].due = pass;
  }
  return true;
}

/**
 * CC2 engine: the bump of a jump on the cell ahead of the pad. With actor order it is made at the monster's next decision (Lexy
 * make_actor_decision), so a player who leaves the cell in between lives: the mark asks for it (see planClassicDecisions). The green pad,
 * and a level without actor order, bump at once.
 */
function bumpAhead(w: EpoxyWorld, monster: RuntimeEntity): void {
  if (w.cc2ActorOrder === true && ConfigRegistry.getTile(w.terrain[monster.y]?.[monster.x]).teleportJumpsAtStepStartCc2 !== true) monster.cc2BumpDue = true;
  else canStep(w, monster, monster.dir);
}

/**
 * CC2 engine: a monster whose step ended on a teleporter (not the green one) goes through in its own turn of that pass: it
 * stands on the destination pad, and its next decision is the forced exit (see stepMonsterCore). The countdown is left as it
 * is: it reaches 0 in this very pass. It also runs the green pad jump at the frame point its step ends in. Returns false when the arrival killed the player.
 */
export function applyStepEndTeleport(ctx: EpoxyContext, monster: RuntimeEntity): boolean {
  // The jump bumps the cell ahead of its own pad (Lexy check_movement bump, game.js:2439): a player there dies of it. A pad that sends
  // back to itself offers no other exit, so it bumps before the jump; any other pad comes last, so it bumps once the others failed.
  const bumps = usesCc2Engine(ctx.world.level) && !ctx.world.cc3dPace && ConfigRegistry.getEntityDef(monster.type)?.mirrorsCharacter === undefined;
  if (bumps && padHoldsExit(ctx.world, monster.x, monster.y)) bumpAhead(ctx.world, monster);
  if (!ctx.world.entities.includes(monster)) return ctx.world.player.alive;
  if (!ctx.teleportEntity(monster, monster.x, monster.y, monster.dir, true)) {
    // A failed jump still schedules the forced slide (Lexy attempt_teleport schedule_actor_slide, whatever the result): the next
    // decision is the step forward, which is blocked, so that decision is spent. Every teleporter and unpowered red pad, on the CC2
    // engine (the player does the same in jumpAtStepEnd, for the pads that are not soft).
    const w = ctx.world;
    const pad = ConfigRegistry.getTile(w.terrain[monster.y]?.[monster.x]);
    if (usesCc2Engine(w.level) && !w.cc3dPace && (pad.isTeleporter === true || pad.teleportsToSelf === true)) {
      if (bumps && !padHoldsExit(w, monster.x, monster.y)) bumpAhead(w, monster);
      if (w.entities.includes(monster)) monster.teleportExit = monster.dir;
    }
    return true;
  }
  return resolveMonsterArrival(ctx, monster, false);
}

/** A converted CC3D level fires a press in its monster's own turn: a press whose monster is gone is void. */
function dropOrphanArrivals(w: EpoxyWorld): void {
  if (w.ccArrivals.length === 0) return;
  w.ccArrivals = w.ccArrivals.filter((a) => w.entities.some((e) => e.uid === a.uid));
}

/**
 * Classic rules, decision pass: every classic monster that is ready decides its way now, the entities taken in reverse
 * list order; the movement pass (also in reverse order) then tries each decided step once. A monster boxed in plans the
 * way it was turned to face, and tries it when its turn to move comes. Returns false when a decision killed the player
 * (a rolling ball blowing up on him), and the pass then stops.
 */
function planClassicDecisions(ctx: EpoxyContext): boolean {
  const w = ctx.world;
  w.ccPlans.clear();
  const clock = w.ccMonsterClock;
  // CC2 engine, actor order: the bump a jump left for its monster's next decision (see bumpAhead).
  for (const marked of w.entities.slice()) {
    if (marked.cc2BumpDue !== true) continue;
    delete marked.cc2BumpDue;
    canStep(w, marked, marked.dir);
    if (!w.player.alive) return false;
  }
  // A fireball melting an ice block removes it from the list while the pass runs: the pass walks the list as it was.
  const decisionOrder = w.entities.slice();
  // Uids are never reused, so a change in the removed set tells that an actor was removed during the pass.
  const removedAtStart = w.removedUids.size;
  const removedDuringPass = (entity: RuntimeEntity): boolean => w.removedUids.size !== removedAtStart && !w.entities.includes(entity);
  // CC2 engine, actor order: the player decides at his place in the list, once per pass (his early push before anything moves).
  const playerOrdinal = w.cc2ActorOrder === true ? w.player.listOrdinal : undefined;
  let playerDecided = false;
  for (let i = decisionOrder.length - 1; i >= 0; i--) {
    const entity = decisionOrder[i];
    if (!playerDecided && playerOrdinal !== undefined && entity.listOrdinal !== undefined && entity.listOrdinal < playerOrdinal) {
      playerDecided = true;
      if (!isProbeKilled(w, w.player)) ctx.cc2PlayerDecides?.();
      if (!w.player.alive) return false;
    }
    // A rolling ball that blows up takes the actor in its way, or the one that probed it, with it: that one decides nothing.
    if (removedDuringPass(entity)) continue;
    // Wave 35: a turning-floor arrival draw still pending at a decision is drawn first (Lexy: the arrival always precedes the actor's next decision).
    if (entity.cooldownTicks === 0 && rffHolds(entity)) drawRffEntity(w, entity, true);
    if (isCc2YellowTank(w, entity)) {
      promoteSteerQueue(entity, clock);
      // CC2 engine: a yellow tank on a teleport pad leaves by the forced exit before any pending decision (Lexy make_actor_decision
      // takes schedule_actor_slide(teleporter.slide_mode) first, game.js:1713-1720); the pending steer is kept.
      if (entity.teleportExit !== undefined && !w.cc3dPace) continue;
      if (!planYellowTankCarried(w, entity)) planYellowTank(w, entity, clock);
      continue;
    }
    if (entity.kind === 'block' || !followsCcCadence(entity.type, usesCc2Engine(w.level)) || entity.cooldownTicks !== 0) continue;
    if (ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]).isCloneMachine) continue;
    // CC2 engine: a monster a teleporter put on its pad leaves by the forced exit as its next decision: no way is drawn for it.
    if (entity.teleportExit !== undefined && usesCc2Engine(w.level)) continue;
    if (followsTeethPhase(entity.type, usesCc2Engine(w.level)) && !teethMayDecide(clock, usesCc2Engine(w.level), teethCycleOf(entity.type, usesCc2Engine(w.level))) && !teethSlide(w, entity)) continue;
    const def = ConfigRegistry.getEntityDef(entity.type);
    // A phasing monster (a wisp) and a monster the floor does not affect (a ghost) are not held by a closed trap.
    const heldByFloor = def?.movementPattern !== PHASE_LINE_PATTERN && def?.ignoresFloorEffects !== true;
    if (heldByFloor && heldByTrap(w, entity)) {
      // A held monster keeps its facing and decides nothing; if the trap opens during the movement pass it is
      // released in that facing.
      w.ccPlans.set(entity.uid, entity.dir);
      continue;
    }
    // CC2 engine: a tank a blue press marked turns at this decision, unless its floor carries it (Lexy keeps pending_reverse until it decides).
    if (usesCc2Engine(w.level) && !w.cc3dPace && entity.tankTurn !== undefined && def?.reversedByButton === true) {
      const here = ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]);
      const carried = (here.slideType === 'force' || (here.slideType === 'ice' && entity.atLoadCell !== true)) && !slideImmune(w, entity, here);
      if (!carried) {
        delete entity.tankTurn;
        entity.dir = OPPOSITE_DIRECTION[entity.dir];
      }
    }
    // CC2 engine: a rover decides with the behaviour it imitates, and each decision is counted here, once; its step
    // does not count it again. A decision on a sliding floor is not one (Lexy decides nothing while an actor slides).
    const cc2 = usesCc2Engine(w.level);
    // A floor the monster is immune to does not carry it (a rover with the boots of that floor), so it decides as on plain ground.
    const slideTileHere = ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]);
    // Lexy ice has no on_ready: a monster still on its ice load cell has no pending slide and decides as on plain ground.
    const loadIce = cc2 && !w.cc3dPace && slideTileHere.slideType === 'ice' && entity.atLoadCell === true;
    const sliding = slideTileHere.slideType !== undefined && !slideImmune(w, entity, slideTileHere) && !loadIce;
    // An ice corner turns the facing of a monster at rest on it in every frame (corner on_stand in the idle phase, tiletypes.js:137-143),
    // so a monster still on its load corner decides facing the turned way (frames 0 and 1 run before the decision of frame 2).
    if (loadIce && slideTileHere.deflectionMap !== undefined && def?.ignoresFloorEffects !== true && def?.ignoresSlidingFloors !== true && !slideImmune(w, entity, slideTileHere)) {
      const turned = slideTileHere.deflectionMap[entity.dir];
      if (turned !== undefined) entity.dir = turned as Direction;
    }
    const behaviour = sliding ? emulatedDef(entity, def) : advanceEmulation(entity, def);
    // A rover imitating teeth chases only in the teeth window and decides nothing otherwise: it waits and decides again next tick.
    const behaviourType = behaviour?.id ?? entity.type;
    if (def?.emulates !== undefined && !sliding && followsTeethPhase(behaviourType, cc2) && !teethMayDecide(clock, cc2, teethCycleOf(entity.type, cc2))) {
      w.ccPlans.set(entity.uid, null);
      continue;
    }
    let plan = chooseMonsterDirection(w, entity, behaviour);
    // CC2 engine: a monster on ice plans the slide way without a collision check; a refused step bounces when it is tried.
    if (usesCc2Engine(w.level) && def?.ignoresFloorEffects !== true && def?.ignoresSlidingFloors !== true && !slideImmune(w, entity, ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]))) {
      const iceHere = ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]);
      // Lexy ice has no on_ready: a monster still on its load cell has no pending slide and decides normally.
      if (iceHere.slideType === 'ice' && entity.atLoadCell !== true) {
        plan = iceHere.deflectionMap?.[entity.dir] || entity.dir;
        // A fireball whose forced slide bumps an ice block melts it (Lexy ice_block.on_after_bumped, tiletypes.js:1386-1395); the step
        // itself stays blocked and bounces (game.js:1166-1200). Not modelled: the double bonk, where a bounce also blocked by an ice
        // block melts the second block too (game.js:1197-1200). The melt happens here, at the decision, where Lexy melts it at the move
        // (the same model as the free-decision melt of chooseMonsterDirection).
        if (def?.meltsIceOnBumpCc2 === true && !w.cc3dPace && meltIceBlockAhead(w, entity, plan, true)) {
          // The bounce is tried at once (game.js:1192-1207): when its way is open the step goes that way, else the monster only turns
          // round and takes no second bounce at the move, which would walk it into the cell just melted.
          const bounce = iceBounceDirection(w, entity, def, plan);
          if (bounce !== null && canStep(w, entity, bounce)) {
            plan = bounce;
          } else {
            if (bounce !== null) entity.dir = bounce;
            plan = null;
          }
        }
      } else if (iceHere.slideType === 'ice' && entity.atLoadCell === true && !w.cc3dPace) {
        // A monster loaded on ice decides normally (Lexy ice has no on_ready). The ice corner has already turned its facing (loadIce,
        // above); then its whole preference list is tried in order and, every way refused, the last preference is tried anyway
        // (make_actor_decision, game.js 1752-1772). A refused try bonks at the move and the monster slides from then on.
        const order = def?.turnOrder;
        if (order !== undefined && order.length > 1 && LOAD_CELL_ICE_PATTERNS.has(def?.movementPattern ?? '')) {
          let chosen: Direction | null = null;
          for (const turn of order) {
            const way = applyRelativeTurn(entity.dir, turn);
            if (canStep(w, entity, way)) {
              chosen = way;
              break;
            }
          }
          plan = chosen ?? applyRelativeTurn(entity.dir, order[order.length - 1]);
        }
      }
    }
    // A monster on its ice load cell tries its last preference too: a refused step bonks there (Lexy _possibly_bonk reads the terrain).
    if (plan === null && (ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]).slideType === undefined || loadIce) && !(followsTeethPhase(behaviourType, cc2) && entity.x === w.player.x && entity.y === w.player.y)) {
      plan = entity.dir;
    }
    // CC2 engine: every monster decides first and moves after (Lexy game.js:960-1074), so a monster on a force floor plans the
    // forced way even when the cell ahead is held by a monster that leaves it earlier in this pass; the move is tried in its turn.
    if (plan === null && usesCc2Engine(w.level)) plan = blockedForcedPlan(w, entity, def);
    // A rolling ball judges the way at its decision: what blocks it is killed or it blows up, there and then.
    if (isRollingBallDef(def) && !checkBallWay(ctx, entity, plan ?? entity.dir)) return false;
    // The entity may be gone by now (the ball blew up, or the monster probed one).
    if (removedDuringPass(entity)) continue;
    w.ccPlans.set(entity.uid, plan);
  }
  // The player listed before every actor (or an unordered list) decides after the last one.
  if (w.cc2ActorOrder === true && !playerDecided) {
    if (!isProbeKilled(w, w.player)) ctx.cc2PlayerDecides?.();
    if (!w.player.alive) return false;
  }
  return true;
}

/**
 * CC2 engine: a yellow tank that stands on ice or on a force floor is carried by it (its pending steer waits for the first
 * decision after the slide). A tank still on its load cell on ice is not: ice has no pending slide at load, so it takes its
 * pending steer there (a tank loaded on a force floor is carried on its first idle tick). Returns whether the floor planned it.
 */
function planYellowTankCarried(w: EpoxyWorld, tank: RuntimeEntity): boolean {
  if (tank.cooldownTicks !== 0 || tank.atLoadCell === true) return false;
  const def = ConfigRegistry.getEntityDef(tank.type);
  if (def?.ignoresSlidingFloors === true || def?.ignoresFloorEffects === true) return false;
  const here = ConfigRegistry.getTile(w.terrain[tank.y]?.[tank.x]);
  if (slideImmune(w, tank, here)) return false;
  if (here.slideType === 'ice') {
    w.ccPlans.set(tank.uid, here.deflectionMap?.[tank.dir] || tank.dir);
    return true;
  }
  if (here.slideType === 'force' && here.forceDirection !== undefined && here.forceDirection !== 'RANDOM' && here.forceCycle !== true) {
    w.ccPlans.set(tank.uid, forceWayAt(w, tank.x, tank.y) ?? here.forceDirection);
    return true;
  }
  // Wave 35 (RFY): a turning floor carries it the way its arrival drew (the bonk at the move turns it).
  if (here.slideType === 'force' && here.forceCycle === true && isRffYellowTank(w, tank)) {
    w.ccPlans.set(tank.uid, tank.dir);
    return true;
  }
  return false;
}

/** Passes a monster's arrival on the yellow button reaches the yellow tanks sooner than the base count (CC2 engine, game.js tiletypes.js:2241-2250). */
const YELLOW_BUTTON_EARLY_PASSES = 1;
/**
 * CC2 engine: the safety margin of a hazard removal, in passes counted from the old due arithmetic (CcArrival.due, not from the
 * step end): once `due + margin` has passed the removal is applied whatever the monster's cooldown or step end record say, so a
 * monster whose cooldown never counts down (steered, stationary) cannot stay in the water for good.
 */
const HAZARD_REMOVAL_MARGIN_PASSES = 2;

/**
 * CC2 engine: the queued yellow presses of a tank whose step has ended (due reached) become its pending steer, in step-end order. The
 * only reader of `cc2SteerQueue`: a press made in between (the player's) sets the pending steer at once and is overridden by a later
 * queued press when that one lands (Lexy button_yellow on_arrive at the step end, tiletypes.js 2241-2250).
 */
function promoteSteerQueue(tank: RuntimeEntity, clock: number): void {
  const queue = tank.cc2SteerQueue;
  if (queue === undefined) return;
  while (queue.length > 0 && queue[0].due <= clock) {
    const press = queue.shift();
    if (press === undefined) break;
    tank.pendingSteer = press.dir;
    delete tank.pendingSteerDue;
  }
  if (queue.length === 0) delete tank.cc2SteerQueue;
}

/**
 * CC2 engine, a yellow tank at its decision: it takes the pending way a button arrival set, once that arrival's step has
 * ended. The way is judged now, so a tank blocked then only turns (Lexy tank_yellow decides [way, null]).
 */
function planYellowTank(w: EpoxyWorld, tank: RuntimeEntity, clock: number): void {
  const pending = tank.pendingSteer;
  if (tank.cooldownTicks !== 0 || pending === undefined || (tank.pendingSteerDue ?? 0) > clock) return;
  // Lexy make_actor_decision decides nothing, and keeps the pending decision, while the actor stands on a clone
  // machine, sits in a closed trap or slides: the steer waits for the first decision after that.
  const def = ConfigRegistry.getEntityDef(tank.type);
  const here = ConfigRegistry.getTile(w.terrain[tank.y]?.[tank.x]);
  const floorFree = def?.ignoresSlidingFloors === true || def?.ignoresFloorEffects === true || slideImmune(w, tank, here);
  if (here.isCloneMachine) return;
  if (def?.ignoresFloorEffects !== true && isCellClosedTrap(w, tank.x, tank.y)) return;
  if (!floorFree && here.slideType !== undefined && tank.atLoadCell !== true) return;
  delete tank.pendingSteer;
  delete tank.pendingSteerDue;
  tank.dir = pending;
  w.ccPlans.set(tank.uid, canStep(w, tank, pending) ? pending : null);
}

/** The turning patterns whose decision a monster loaded on ice takes with its whole preference list (CC2 engine). */
const LOAD_CELL_ICE_PATTERNS: ReadonlySet<string> = new Set(['left_wall', 'right_wall', 'left_skew', 'right_skew', 'bounce']);

/** CC2 engine: the way a monster on ice goes when its planned step `plan` is refused (turned round, then deflected by the ice corner); null elsewhere. */
function iceBounceDirection(w: EpoxyWorld, entity: RuntimeEntity, def: EntityDefinition | undefined, plan: Direction): Direction | null {
  if (!usesCc2Engine(w.level) || def?.ignoresFloorEffects === true || def?.ignoresSlidingFloors === true) return null;
  const here = ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]);
  if (here.slideType !== 'ice' || slideImmune(w, entity, here)) return null;
  return here.deflectionMap?.[OPPOSITE_DIRECTION[plan]] || OPPOSITE_DIRECTION[plan];
}

/** The way a floor forces a monster, for the CC2 plan of a monster whose forced move is blocked right now; null when the floor does not decide for it. */
function blockedForcedPlan(w: EpoxyWorld, entity: RuntimeEntity, def: EntityDefinition | undefined): Direction | null {
  if (def === undefined || def.movementPattern === PHASE_LINE_PATTERN || def.ignoresSlidingFloors === true || def.ignoresFloorEffects === true) return null;
  const here = ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]);
  if (slideImmune(w, entity, here)) return null;
  // A turning floor plans the way it gave on arrival even when that way is held: the bonk is tried at the move (turnsBlockedOnForce).
  if (!w.cc3dPace && here.slideType === 'force' && here.forceCycle === true) return entity.dir;
  if (here.slideType !== 'force' || here.forceCycle === true || here.forceDirection === undefined || here.forceDirection === 'RANDOM') return null;
  return forceWayAt(w, entity.x, entity.y) ?? here.forceDirection;
}

/** CC2 engine: a forced step refused on a fixed force floor that points another way now tries that way at once (_possibly_bonk). */
function bonksToFloorWay(w: EpoxyWorld, entity: RuntimeEntity, def: EntityDefinition | undefined, plan: Direction): boolean {
  if (def === undefined || def.movementPattern === PHASE_LINE_PATTERN || def.ignoresSlidingFloors === true || def.ignoresFloorEffects === true) return false;
  const here = ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]);
  const now = fixedForceWay(here);
  return now !== undefined && now !== plan && !slideImmune(w, entity, here);
}

/** CC2 engine: whether a turning force floor carries this monster (the floor turns it when its forced step is refused). */
function turnsBlockedOnForce(w: EpoxyWorld, entity: RuntimeEntity, def: EntityDefinition | undefined): boolean {
  if (def === undefined || def.movementPattern === PHASE_LINE_PATTERN || def.ignoresSlidingFloors === true || def.ignoresFloorEffects === true) return false;
  const here = ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]);
  return here.slideType === 'force' && here.forceCycle === true && !slideImmune(w, entity, here);
}

/** List ordinal of a player without one: listed last, so he acts first in the reverse list walk. */
const UNLISTED_ORDINAL = Number.MAX_SAFE_INTEGER;

function runEntityPass(ctx: EpoxyContext): void {
  const w = ctx.world;
  w.removedUids.clear();
  const clock = w.ccMonsterClock;
  if (w.ccRules || w.cc3dPace) w.ccMonsterClock++;
  w.cc2RffMain = true;
  const snapshotEntities = [...w.entities];
  // The classic game moves its creatures from the end of the list to the start.
  if (w.ccRules) snapshotEntities.reverse();
  // CC2 engine: the blocks whose slide was refused on a turning or random force floor, or off the frame model, in this pass (see the retry after the loop; a fixed floor on the frame model is tagged in the block loop).
  const refusedOnForce: { block: RuntimeEntity; dir: Direction }[] = [];
  // CC2 engine: the monsters whose step was refused on ice in this pass (see the retry after the loop).
  const refusedOnIce: RuntimeEntity[] = [];
  // CC2 engine, actor order: the player acts at his place in the list, after every actor listed after him, once per pass.
  const playerOrdinal = w.cc2ActorOrder === true ? w.player.listOrdinal : undefined;
  let playerActed = false;
  if (w.cc2ActorOrder === true) w.cc2TurnSeen = new Set<number>();
  // CC2 engine, several players: the players parked in the frame-2 phase take their turn at their list slot, the one listed last first (an
  // unlisted one counts as listed last), with or without actor order (Lexy keeps every player in the actor list, game.js 531-541, and walks
  // it from its end, 977-1025); the ones left when the walk ends go after the last actor. A parked player in another phase keeps his turn
  // before the pass (tickParkedPlayers): the frame-0 and frame-1 walk of the pre-pass does not visit parked players.
  const parkedActors = w.parked
    .filter((q) => q.cc2ParkFrame === CC2_PARK_FRAME)
    .sort((a, b) => (b.listOrdinal ?? UNLISTED_ORDINAL) - (a.listOrdinal ?? UNLISTED_ORDINAL));
  // The controlled player goes before a parked player listed before him (the walk runs from the end of the list).
  const parkedComesFirst = (q: PlayerState): boolean => playerActed || playerOrdinal === undefined || (q.listOrdinal ?? UNLISTED_ORDINAL) > playerOrdinal;
  const playParkedActor = (q: PlayerState): boolean => {
    if (!w.parked.includes(q)) return true;
    // CC2 engine: a player a monster's probe has killed this pass takes no turn.
    if (isProbeKilled(w, q)) return true;
    tickParkedPlayer(ctx, q);
    return w.player.alive && !w.levelCompleted;
  };
  for (const entity of snapshotEntities) {
    while (parkedActors.length > 0 && entity.listOrdinal !== undefined && entity.listOrdinal < (parkedActors[0].listOrdinal ?? UNLISTED_ORDINAL) && parkedComesFirst(parkedActors[0])) {
      if (!playParkedActor(parkedActors.shift() as PlayerState)) return;
    }
    if (!playerActed && playerOrdinal !== undefined && entity.listOrdinal !== undefined && entity.listOrdinal < playerOrdinal) {
      playerActed = true;
      if (!isProbeKilled(w, w.player)) ctx.cc2PlayerActs?.();
      if (!w.player.alive || w.levelCompleted) return;
      while (parkedActors.length > 0 && entity.listOrdinal < (parkedActors[0].listOrdinal ?? UNLISTED_ORDINAL)) {
        if (!playParkedActor(parkedActors.shift() as PlayerState)) return;
      }
    }
    // Wave 35: the turning-floor arrival draw due at this actor's slot of the frame.
    drawRffEntity(w, entity);
    if (w.removedUids.has(entity.uid)) continue;
    // A cloner template that went out of its place skips the rest of the pass.
    if (w.cc2SkipTurn?.has(entity.uid) === true) continue;
    if (!playerActed) w.cc2TurnSeen?.add(entity.uid);
    if (w.cc3dPace) {
      w.entityPassSeen.add(entity.uid);
      // A turn that only takes half a tick off the step moves what waits for the end of that step one pass on. It is judged
      // once, before the arrivals of this turn.
      if (holdsStepThisTurn(slowsCountdowns(w), entity)) {
        for (const arrival of w.ccArrivals) if (arrival.uid === entity.uid) arrival.due += 1;
      }
      // CC3D fires a monster's button press inside that monster's own turn, so the monsters ahead of it in the list
      // acted on the old state of what the button works.
      if (!applyQueuedArrivals(ctx, entity.uid, clock)) return;
      if (w.removedUids.has(entity.uid)) continue;
    } else if (w.ccRules && w.ccArrivals.length > 0 && usesCc2Engine(w.level)) {
      // CC2 engine: the teleport that ends the step of this monster happens in its own turn.
      if (!applyQueuedArrivals(ctx, entity.uid, clock)) return;
      if (w.removedUids.has(entity.uid)) continue;
    }

    // Entities sitting directly on a clone machine act as templates and do not move on their own
    // (a wisp is never a template: it drifts over a machine like over any other tile)
    if (ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]).isCloneMachine && !isPhasingEntityType(entity.type)) {
      // CC2 engine: the step that brought the occupant in still runs out without a move (Lexy attempt_step keeps refusing while
      // movement_cooldown > 0, game.js:2153-2156), so a later release finds it at rest and the cloner can fire.
      if (usesCc2Engine(w.level) && !w.cc3dPace) finishClonerOccupantStep(entity);
      // CC3D turns every template to the direction of its machine at load, and a held screamer melts the first resting ice block in
      // its turn order on every tick it is held.
      if (w.cc3dPace) {
        const templateLink = w.cloneLinks.find((link) => link.clonerX === entity.x && link.clonerY === entity.y);
        meltIceWhileHeld(w, entity, templateLink?.templateDir ?? entity.dir);
      }
      continue;
    }

    if (entity.kind === 'block') {
      // CC2 engine: a slide step of the main pass (frame 2) off the slide onto a plain cell is a 12-frame step that ends at frame 1 of
      // the fourth tick after: its arrival waits for that pre-pass, before the decisions (Lexy game.js:2218-2242).
      const slidFrom = entity.isSliding && entity.arrivalTicks === undefined && entity.cc2ArrivalWait === undefined ? { x: entity.x, y: entity.y } : undefined;
      // A block at rest that takes a queued push steps in the same tic it decides (Lexy game.js:1992-1994, 1703-1710): its step is a main-pass step too.
      const pushedFrom =
        slidFrom === undefined &&
        frameModelOn(w) &&
        !entity.isSliding &&
        entity.cc2PendingPush !== undefined &&
        entity.cooldownTicks <= 0 &&
        entity.arrivalTicks === undefined &&
        entity.cc2ArrivalWait === undefined
          ? { x: entity.x, y: entity.y }
          : undefined;
      const wasDue = slidFrom !== undefined && entity.cooldownTicks === 0 && entity.cc2SlideFrame === undefined && entity.cc2PrePassMoved !== true;
      const refusal = stepSlidingBlock(ctx, entity);
      if (slidFrom !== undefined && w.entities.includes(entity) && entity.arrivalTicks !== undefined && (entity.x !== slidFrom.x || entity.y !== slidFrom.y)) {
        holdMainPassArrival(w, entity);
      } else if (pushedFrom !== undefined && w.entities.includes(entity) && entity.arrivalTicks !== undefined && (entity.x !== pushedFrom.x || entity.y !== pushedFrom.y)) {
        holdMainPassArrival(w, entity);
      }
      if (wasDue && slidFrom !== undefined) tagBoxedMainPassSlider(w, entity, slidFrom.x, slidFrom.y);
      if (refusal.refusedOnForce === true && refusal.retryDir !== undefined) {
        if (frameModelOn(w) && w.entities.includes(entity) && !entity.isSliding && fixedForceFloor(w, entity)) {
          // Refused on a fixed force floor in frame 2 by an actor or a block: it tries again in frame 0 of the next tic.
          entity.isSliding = true;
          entity.dir = refusal.retryDir;
          entity.cooldownTicks = 0;
          entity.cc2SlideFrame = 0;
          entity.cc2SlideDue = 1;
        } else refusedOnForce.push({ block: entity, dir: refusal.retryDir });
      }
      continue;
    }

    // CC2 engine: a monster that took its forced step in the frame pre-pass has had its turn of this pass.
    if (entity.cc2PrePassMoved === true) continue;
    const fromX = entity.x;
    const fromY = entity.y;
    const wasReady = entity.cooldownTicks === 0;
    const classic = w.ccRules && followsCcCadence(entity.type, usesCc2Engine(w.level));
    const arrivalsBeforeStep = w.ccArrivals.length;
    if (!(classic ? stepClassicMonster(ctx, entity, clock) : stepMonster(ctx, entity))) return;
    if (wasReady && classic && refusedOnIcePass(w, entity, fromX, fromY)) refusedOnIce.push(entity);
    // A yellow tank takes its step time from the destination, as every CC2 actor (Lexy attempt_step, game.js 2177-2194): onto ice or a
    // force floor it is not immune to, the step is the sliding one.
    if (
      !classic && wasReady && usesCc2Engine(w.level) && !w.cc3dPace
      && ConfigRegistry.getEntityDef(entity.type)?.steeredBy === STEER_MONSTERS_ACTION
      && (entity.x !== fromX || entity.y !== fromY) && w.entities.includes(entity) && entity.cooldownTicks > 0
      && entersSlide(w, entity, entity.x, entity.y)
    ) {
      shortenStepArrivals(w, entity, cc2EntryStepTicks(w, entity, entity.x, entity.y) - 1, arrivalsBeforeStep);
    }
    // Wave 35 (RFY), widened in rules 79: a yellow tank whose decided step is refused keeps no cooldown, on any tile: it stays ready and
    // decides again at once (as stepClassicMonster resets a classic one), so a steer pressed after the refusal is taken in the same tic.
    if (
      !classic && wasReady && entity.x === fromX && entity.y === fromY && entity.cooldownTicks > 0 && isCc2YellowTank(w, entity) && !w.cc3dPace
    ) {
      entity.cooldownTicks = 0;
    }
    // CC2 engine: a move of the main pass ends the frame a monster's slide kept in the pre-pass.
    // A mirror loaded on a force floor keeps the frame of its slide: floorCarry reads the held way of that frame.
    const keepsFrame = ConfigRegistry.getEntityDef(entity.type)?.mirrorsCharacter !== undefined && ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]).slideType !== undefined;
    if (entity.cc2SlideFrame !== undefined && !keepsFrame && (entity.x !== fromX || entity.y !== fromY)) delete entity.cc2SlideFrame;
    // The first step away from the load cell forgets it on every step path (a yellow tank steps through stepMonster).
    if (entity.atLoadCell === true && (entity.x !== fromX || entity.y !== fromY)) delete entity.atLoadCell;
  }
  while (parkedActors.length > 0 && !playerActed && w.cc2ActorOrder === true && parkedComesFirst(parkedActors[0])) {
    if (!playParkedActor(parkedActors.shift() as PlayerState)) return;
  }
  if (w.cc2ActorOrder === true && !playerActed) {
    if (!isProbeKilled(w, w.player)) ctx.cc2PlayerActs?.();
    if (!w.player.alive || w.levelCompleted) return;
  }
  for (const q of parkedActors) if (!playParkedActor(q)) return;
  // CC2 engine: the refusal is stamped with the pass clock (already incremented): the next pre-pass retries the slide in frames 0 and
  // 1 (monsterIceRetry). The refusal is a new decision, so the slide frame an earlier pre-pass step left no longer applies.
  for (const entity of refusedOnIce) {
    entity.cc2IceRefused = w.ccMonsterClock;
    delete entity.cc2SlideFrame;
  }
  // A monster whose bump melts an ice block still retries after the pass: Lexy's bonk is instant (game.js:1192-1207), so it steps
  // into the melted cell in the same frame (a melting one still refused also does). Every other monster waits for the next pre-pass.
  // Wave 31: on the CC2 pace only a monster whose bump melted an ice block in this pass retries now (a fireball refused on ice that melted
  // nothing waits for the next pre-pass, as Lexy's does).
  const melters = w.cc2IceMelters;
  delete w.cc2IceMelters;
  const meltedOnly = usesCc2Engine(w.level) && !w.cc3dPace;
  for (const entity of refusedOnIce) {
    if (ConfigRegistry.getEntityDef(entity.type)?.meltsIceOnBumpCc2 !== true) continue;
    if (meltedOnly && melters?.has(entity.uid) !== true) continue;
    if (!retryRefusedOnIce(ctx, entity, clock)) return;
  }
  // A block refused on a turning or random force floor, or on any force floor off the frame model, tries once more after the pass
  // (a fixed floor on the frame model retries in the next frame: the tag set in the block loop). The list is local to the pass; a
  // block that moved, melted or was removed is skipped.
  if (usesCc2Engine(w.level)) {
    for (const { block, dir } of refusedOnForce) {
      if (w.removedUids.has(block.uid) || !w.entities.includes(block) || block.isSliding) continue;
      // The retry keeps the way already drawn this tick: no second draw of a turning floor.
      block.isSliding = true;
      block.dir = dir;
      block.cooldownTicks = 0;
      stepSlidingBlock(ctx, block);
    }
  }
}

/** CC2 engine: counts down the arrival or the wait of an entity that sits on a clone machine, which never moves on its own. */
function finishClonerOccupantStep(entity: RuntimeEntity): void {
  if (entity.cc2ArrivalWait !== undefined) return;
  if (entity.arrivalTicks !== undefined) {
    entity.arrivalTicks--;
    if (entity.arrivalTicks <= 0) delete entity.arrivalTicks;
  } else if (entity.cooldownTicks > 0) {
    entity.cooldownTicks--;
  }
}

/** CC2 engine (never CC3D pace): whether a monster that was ready to step is still on the ice cell it stood on, its step refused. */
function refusedOnIcePass(w: EpoxyWorld, entity: RuntimeEntity, fromX: number, fromY: number): boolean {
  // A monster still on its load cell is not on ice for the pass: Lexy's ice has no on_ready.
  if (entity.atLoadCell === true) return false;
  if (!usesCc2Engine(w.level) || w.cc3dPace || entity.x !== fromX || entity.y !== fromY || entity.cooldownTicks !== 0) return false;
  if (!w.entities.includes(entity) || w.removedUids.has(entity.uid)) return false;
  return ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]).slideType === 'ice';
}

/**
 * CC2 engine: a monster whose bump melted an ice block tries once more after the pass. Lexy's bonk is instant (game.js:1192-1207,
 * bonking_isnt_instant false), so the monster steps into the melted cell in the same frame (lane w24_fire_iceblk_wall). Any other
 * refused monster retries in frames 0 and 1 of the next tic instead (monsterIceRetry). A monster the ice does not carry
 * (slideImmune, a ghost, a blinky) is skipped; a monster that moved, died or was removed in the meantime is skipped as well.
 * Returns false when the player was killed.
 */
function retryRefusedOnIce(ctx: EpoxyContext, entity: RuntimeEntity, clock: number): boolean {
  const w = ctx.world;
  if (w.removedUids.has(entity.uid) || !w.entities.includes(entity) || entity.cooldownTicks !== 0) return true;
  const def = ConfigRegistry.getEntityDef(entity.type);
  if (def?.ignoresSlidingFloors === true || def?.ignoresFloorEffects === true) return true;
  const here = ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]);
  if (here.slideType !== 'ice' || slideImmune(w, entity, here)) return true;
  // The way is the slide way already drawn: the bounce of the refused try has turned the monster round, so it keeps its facing.
  w.ccPlans.set(entity.uid, entity.dir);
  return stepClassicMonster(ctx, entity, clock);
}

/**
 * Classic Chip's Challenge cadence for one monster of a classic-rules level: a decision every few ticks (see
 * stepMonster), teeth deciding only in the first half of their cycle, and a monster that did not move retrying on
 * the next tick instead of waiting out a step. `clock` is the number of entity passes that ran before this one.
 * A transmogrifier swapping the type mid-step keeps the cooldown that is running; the new type's cadence applies to
 * the step after it.
 */
function stepClassicMonster(ctx: EpoxyContext, entity: RuntimeEntity, clock: number): boolean {
  // Wave 31: a teeth ejected from a trap by a block's press steps out whatever its phase (Lexy attempt_out_of_turn_step).
  if (ctx.world.cc2TrapEjection === undefined && entity.cooldownTicks === 0 && followsTeethPhase(entity.type, usesCc2Engine(ctx.world.level)) && !teethMayDecide(clock, usesCc2Engine(ctx.world.level), teethCycleOf(entity.type, usesCc2Engine(ctx.world.level))) && !teethSlide(ctx.world, entity) && !teethLeaveTeleporter(ctx.world, entity)) return true;
  const ready = entity.cooldownTicks === 0;
  const x = entity.x;
  const y = entity.y;
  // Wave 35: an arrival draw still pending when the monster is ready is drawn first.
  if (ready && rffHolds(entity)) drawRffEntity(ctx.world, entity, true);
  // The speed boots haste the step from the tools held when it starts: Epoxy takes an item when the step starts, the reference when it
  // ends, so the step onto the boots is a walking one.
  const haste = heldToolHaste(entity);
  const queuedBefore = ready && haste > 1 ? new Set(ctx.world.ccArrivals) : undefined;
  const arrivalsBeforeStep = ctx.world.ccArrivals.length;
  const alive = stepMonster(ctx, entity);
  // The first step away from the load cell forgets it: the ice there is an ordinary slide from now on.
  if (entity.atLoadCell === true && (entity.x !== x || entity.y !== y)) delete entity.atLoadCell;
  // CC2 engine: the frame tag a clone carries ends with its own step (Lexy takes the out-of-turn frame for the first move only,
  // game.js:2218-2242). It is dropped here so a step made in the ice retry loses it as well.
  if (entity.cc2Frame !== undefined && usesCc2Engine(ctx.world.level) && !ctx.world.cc3dPace && (entity.x !== x || entity.y !== y)) delete entity.cc2Frame;
  // Like the original, a creature that could not move (a blocked decision, a held trap, a blocked forced move on a
  // slide tile) tries again on the next tick.
  if (ready && entity.x === x && entity.y === y && entity.cooldownTicks > 0) clearCooldown(entity);
  else if (ready && alive && usesCc2Engine(ctx.world.level) && entity.cooldownTicks > 0 && !ctx.world.removedUids.has(entity.uid)) {
    // CC2 takes the step time from the destination: a step onto ice or a force floor lasts a share of the plain step.
    // Off a slide, a monster holding the speed boots steps twice as fast (Lexy attempt_step, the hasty trait, game.js:2188-2192).
    if (entersSlide(ctx.world, entity, entity.x, entity.y)) shortenStepArrivals(ctx.world, entity, cc2EntryStepTicks(ctx.world, entity, entity.x, entity.y) - 1, arrivalsBeforeStep);
    else if (!ctx.world.cc3dPace && haste > 1 && ConfigRegistry.getEntityDef(entity.type)?.mirrorsCharacter === undefined) {
      const hasted = Math.ceil(cc2EntryStepTicks(ctx.world, entity, entity.x, entity.y) / haste) - 1;
      // What this step queued for its end (a press, a teleport, a removal) comes due as much earlier as the step got shorter.
      const earlier = entity.cooldownTicks - hasted;
      for (const arrival of ctx.world.ccArrivals) {
        if (arrival.uid === entity.uid && queuedBefore?.has(arrival) !== true) arrival.due -= earlier;
      }
      entity.cooldownTicks = hasted;
    }
  }
  return alive;
}

/**
 * CC2 engine: shortens the step cooldown of `entity` to `newCooldown` and brings every arrival this step queued for its end (a bomb
 * removal, the ball drop of a pickup pushing a tool out, a press) due as much earlier. Lexy fires the step-end effects when
 * movement_cooldown reaches 0 (game.js 1262-1264, 1346-1358), and the step length comes from the destination (game.js 2177-2194), so
 * the effects follow the shortened step. `queuedCount` is the length of ccArrivals before the step.
 */
function shortenStepArrivals(w: EpoxyWorld, entity: RuntimeEntity, newCooldown: number, queuedCount: number): void {
  const earlier = entity.cooldownTicks - newCooldown;
  if (earlier !== 0 && usesCc2Engine(w.level) && !w.cc3dPace) {
    for (let i = queuedCount; i < w.ccArrivals.length; i++) {
      if (w.ccArrivals[i].uid === entity.uid) w.ccArrivals[i].due -= earlier;
    }
  }
  entity.cooldownTicks = newCooldown;
}

/**
 * CC2 engine: whether a step of `entity` onto (x, y) is a slide step: the cell is ice or a force floor and the monster is not free of
 * it. A monster holding the tool of the destination floor is immune to it and keeps the full step time (Lexy game.js:2178-2186).
 */
function entersSlide(w: EpoxyWorld, entity: RuntimeEntity, x: number, y: number): boolean {
  const def = ConfigRegistry.getEntityDef(entity.type);
  const destTile = ConfigRegistry.getTile(w.terrain[y]?.[x]);
  const floorFree = def?.ignoresSlidingFloors === true || def?.ignoresFloorEffects === true || slideImmune(w, entity, destTile);
  return !floorFree && (destTile.slideType === 'ice' || destTile.slideType === 'force');
}

/**
 * CC2 engine: the ticks of a classic step of `entity` onto (x, y): a share of the plain step (CC2_FLOOR_STEP_DIVISOR) onto ice or a
 * force floor the monster is not free of (Lexy takes the speed from the destination, game.js:2177-2194), else the plain step;
 * slow-time included. A clone machine's release uses it too, since the clone's first step is out of turn (tiletypes.js:1703-1731).
 */
export function cc2EntryStepTicks(w: EpoxyWorld, entity: RuntimeEntity, x: number, y: number): number {
  const plain = ccStepTicks(entity.type);
  return (entersSlide(w, entity, x, y) ? Math.floor(plain / CC2_FLOOR_STEP_DIVISOR) : plain) * monsterSlowdown(w);
}

/**
 * Runs a classic step of `entity` now, outside the entity pass (the first step of a rolling ball that is set down). The caller set the
 * way in `w.ccPlans`. Returns false when the player was killed.
 */
export function stepClassicMonsterOutOfTurn(ctx: EpoxyContext, entity: RuntimeEntity): boolean {
  return stepClassicMonster(ctx, entity, ctx.world.ccMonsterClock);
}

/**
 * Advances one monster of the entity loop by a tick. Returns false when the player was killed, so the loop stops.
 * On a converted CC3D level the rest after a step follows the CC3D pace: shorter when the floor carried the monster, and
 * a snappy or nibble that chose its step keeps a rest (`restTicks`) that runs beside the step and outlasts a slide.
 */
function stepMonster(ctx: EpoxyContext, entity: RuntimeEntity): boolean {
  const w = ctx.world;
  const fromLoadFloor = isOnLoadFloor(w, entity);
  if (!w.cc3dPace) return stepMonsterCore(ctx, entity);
  const def = ConfigRegistry.getEntityDef(entity.type);
  const floorFree = def?.ignoresSlidingFloors === true || def?.ignoresFloorEffects === true;
  const resting = (entity.restTicks ?? 0) > 0;
  if (resting) {
    countDown(slowsCountdowns(w), entity, 'restTicks');
    if (entity.restTicks === 0) delete entity.restTicks;
  }
  const ready = entity.cooldownTicks === 0;
  const fromX = entity.x;
  const fromY = entity.y;
  const leftSlide = !floorFree && !fromLoadFloor && ConfigRegistry.getTile(w.terrain[fromY]?.[fromX]).slideType !== undefined;
  // A resting monster decides nothing, but the floor still carries it, and it leaves a teleport pad it was sent to.
  if (ready && resting && !leftSlide && entity.teleportExit === undefined) return true;
  const queuedBefore = w.ccArrivals.length;
  const exitWanted = ready ? entity.teleportExit : undefined;
  let revealed = false;
  const alive = stepMonsterCore(ctx, entity, () => (revealed = true));
  // A forced teleport exit that was blocked rests nothing (Cc3dSimulation forceStep does not call waitAfterNoMove).
  const exitBlocked = exitWanted !== undefined && entity.x === fromX && entity.y === fromY;
  if (!ready || !alive || entity.cooldownTicks === 0 || w.removedUids.has(entity.uid)) return alive;
  const rests = CC3D_RESTING_TYPES.includes(entity.type);
  if (entity.x === fromX && entity.y === fromY) {
    // A blocked or held monster tries again at once; a snappy and a nibble rest a step's worth first.
    clearCooldown(entity);
    // A refused forced step (a teleport exit, the floor carrying it) starts no rest (cc3dEvidenceSpeedOrb.test.ts), and
    // neither does a step that revealed a wall: the way was chosen (cc3dPlayStart.test.ts).
    if (rests && !exitBlocked && !leftSlide && !revealed) setCountdown(slowsCountdowns(w), entity, 'restTicks', CC3D_REST_PHASE_TICKS, true);
    return alive;
  }
  // The forced exit step off a teleporter pad is the fast floor step.
  if (exitWanted !== undefined && entity.dir === exitWanted) {
    setCountdown(slowsCountdowns(w), entity, 'cooldownTicks', CC3D_MONSTER_FLOOR_STEP_TICKS, true);
    retimeQueuedPresses(w, entity, queuedBefore);
    return alive;
  }
  const enteredSlide = !floorFree && !holdsCc3dBomb(w, entity.x, entity.y) && ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]).slideType !== undefined;
  // A step the floor carried, or one that enters ice or a force floor, lasts the fast floor step.
  if (leftSlide || enteredSlide) setCountdown(slowsCountdowns(w), entity, 'cooldownTicks', CC3D_MONSTER_FLOOR_STEP_TICKS, true);
  else if (rests) setCountdown(slowsCountdowns(w), entity, 'cooldownTicks', CC3D_MONSTER_STEP_TICKS, true);
  // A step they chose starts the rest, counted from the end of that step; a step the floor carried does not.
  if (rests && !leftSlide) setRestAfterStep(entity, CC3D_REST_PHASE_TICKS);
  retimeQueuedPresses(w, entity, queuedBefore);
  return alive;
}

/**
 * A converted CC3D level: whether the monster still stands on the ice or the drawn force floor it was loaded on. As on the CC3D
 * engine, that floor has no hold on it: it decides and steps as on plain floor until it has left the cell (cc3dPlayStart.test.ts).
 * Never observed in the game.
 */
function isOnLoadFloor(w: EpoxyWorld, entity: RuntimeEntity): boolean {
  if (!w.cc3dPace || entity.atLoadCell !== true) return false;
  const tile = ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]);
  return tile.slideType === 'ice' || isDrawnForceFloor(tile);
}

/** The presses the monster queued in this step (from index `first` on) are applied when its step ends: the pass its cooldown runs out in. */
function retimeQueuedPresses(w: EpoxyWorld, entity: RuntimeEntity, first: number): void {
  const passesCounted = w.ccPassOpen ? w.ccMonsterClock : w.ccMonsterClock + 1;
  for (let i = first; i < w.ccArrivals.length; i++) {
    if (w.ccArrivals[i].uid === entity.uid) w.ccArrivals[i].due = passesCounted + entity.cooldownTicks - 1;
  }
}

function stepMonsterCore(ctx: EpoxyContext, entity: RuntimeEntity, onReveal?: () => void): boolean {
  const w = ctx.world;
  // The record of a step end matters for the pass it happened in and the next one only; dropping it keeps the state key small.
  if (entity.stepEndedPass !== undefined && entity.stepEndedPass < currentEntityPass(w) - 1) {
    delete entity.stepEndedPass;
    delete entity.stepEndedCell;
  }
  // A steered monster never decides a step by itself. On a CC2-engine level a yellow tank takes the decision a button
  // arrival set for it (planned in the decision pass); on any other level it moves only when a steering pad is worked.
  const yellowTank = isCc2YellowTank(w, entity);
  if (yellowTank) {
    if (entity.cooldownTicks > 0) {
      if (w.cc3dPace) countDown(slowsCountdowns(w), entity, 'cooldownTicks');
      else entity.cooldownTicks--;
      // CC2 engine: a yellow tank's step end is recorded as any monster's, so a hazard removal and a button it stepped on find it.
      if (entity.cooldownTicks === 0 && usesCc2Engine(w.level) && !w.cc3dPace) {
        entity.stepEndedPass = currentEntityPass(w);
        entity.stepEndedCell = entity.y * mapWidth(w) + entity.x;
      }
      return true;
    }
    if (!w.ccPlans.has(entity.uid) && (entity.teleportExit === undefined || w.cc3dPace)) return true;
  } else if (ConfigRegistry.getEntityDef(entity.type)?.steeredBy !== undefined && !(w.cc3dPace && (entity.cooldownTicks > 0 || entity.teleportExit !== undefined))) return true;
  // A mirror player moves with the player; on its own it is only carried by the floor (ice, a force floor).
  if (ConfigRegistry.getEntityDef(entity.type)?.mirrorsCharacter !== undefined) return stepMirrorFloor(ctx, entity);
  // A sleeping lurker never moves by itself; only the player's arrival next to it changes it.
  if (ConfigRegistry.getEntityDef(entity.type)?.movementPattern === STATIONARY_PATTERN) return true;
  if (entity.cooldownTicks > 0) {
    if (w.cc3dPace) countDown(slowsCountdowns(w), entity, 'cooldownTicks');
    else entity.cooldownTicks--;
    // CC2 engine: the pass in which the countdown ends is the pass its step ends in (see RuntimeEntity.stepEndedPass).
    if (entity.cooldownTicks === 0 && usesCc2Engine(w.level) && !w.cc3dPace) {
      entity.stepEndedPass = currentEntityPass(w);
      entity.stepEndedCell = entity.y * mapWidth(w) + entity.x;
    }
    return true;
  }

  const def = ConfigRegistry.getEntityDef(entity.type);
  // A step lasts interval + 1 ticks (the countdown, then the move); slow-time boots stretch the whole step. On the CC3D
  // pace the speed orb stretches it as it counts down instead (cc3dCountdown).
  const interval = def?.moveIntervalTicks || DEFAULT_MONSTER_MOVE_INTERVAL_TICKS;
  const stepTicks = yellowTank || (w.ccRules && followsCcCadence(entity.type, usesCc2Engine(w.level))) ? ccStepTicks(entity.type) : interval + 1;
  // A CC3D pace step starts in the monster's own turn, which is its first tick.
  if (w.cc3dPace) setCountdown(slowsCountdowns(w), entity, 'cooldownTicks', stepTicks, true);
  else entity.cooldownTicks = stepTicks * monsterSlowdown(w) - 1;

  // A phasing monster (a wisp) is not held by a closed trap and touches no tile: terrain has no effect on it.
  const phases = def?.movementPattern === PHASE_LINE_PATTERN;
  // A monster the floor does not affect (a ghost) is not held by a trap and turns no swivel door either.
  const floorFree = def?.ignoresFloorEffects === true;
  if (!phases && !floorFree && heldByTrap(w, entity)) {
    meltIceWhileHeld(w, entity, entity.dir);
    return true;
  }
  if (!phases && !floorFree && refrozenAtItsTurn(w, entity)) {
    // Lexy: the monster decided with the trap open, so it turns to the way it chose and the shut trap keeps it there.
    const chosen = w.ccPlans.get(entity.uid);
    if (chosen !== undefined && chosen !== null) entity.dir = chosen;
    return true;
  }

  // A rover decides each step with the behaviour of the monster it is imitating just now. Each decision is counted,
  // except while it slides (Lexy decides nothing then).
  const slideTileAt = ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]);
  const sliding = slideTileAt.slideType !== undefined && !slideImmune(w, entity, slideTileAt) && !isOnLoadFloor(w, entity);
  // On a CC2-engine level the decision pass has already counted a rover's decision (it holds a plan): not counted twice.
  const behaviour = sliding || w.ccPlans.has(entity.uid) ? emulatedDef(entity, def) : advanceEmulation(entity, def);
  let chosenDir: Direction | null;
  // A monster a teleporter put on its destination pad leaves by a forced step; a blocked exit lets it decide normally.
  const exitDir = entity.teleportExit;
  delete entity.teleportExit;
  // Wave 37 (PFPMT, actor order): the exit step out of a teleport pad carries the pre-pass frame of the step that put the monster there.
  delete entity.cc2ExitFrame;
  // A forced exit is no choice: on a converted CC3D level it takes a monster into a shot, and the arrival kills it.
  if (exitDir !== undefined && canStep(w, entity, exitDir, !w.cc3dPace)) {
    chosenDir = exitDir;
    if (entity.cc2PadFrame !== undefined && usesCc2Engine(w.level) && !w.cc3dPace && w.cc2ActorOrder === true) entity.cc2ExitFrame = entity.cc2PadFrame;
  } else if (exitDir !== undefined && (usesCc2Engine(w.level) || w.cc3dPace)) {
    // CC2 engine and a converted CC3D level: a blocked forced exit spends this decision (nothing is drawn); the monster decides normally
    // on the next one (Cc3dSimulation decideMob: a floor's forced step ends the turn, refused or not).
    // A CC2 pad that holds the exit forces it again.
    chosenDir = null;
    if (!w.cc3dPace && w.entities.includes(entity) && padHoldsExit(w, entity.x, entity.y)) entity.teleportExit = exitDir;
  } else if (w.ccPlans.has(entity.uid)) {
    // Decided in the decision pass: the step is tried once; a refused step only turns the monster.
    const plan = w.ccPlans.get(entity.uid) ?? null;
    w.ccPlans.delete(entity.uid);
    const bounce = plan !== null ? iceBounceDirection(w, entity, def, plan) : null;
    // CC2 engine: a fireball's forced step off a force floor into an ice block melts it on the bump and is refused there; the step is
    // tried again in the next frame (Lexy ice_block.on_after_bumped, tiletypes.js:1386-1395, from attempt_step, game.js:1100-1106).
    const meltedOnForce =
      plan !== null && usesCc2Engine(w.level) && !w.cc3dPace && def?.meltsIceOnBumpCc2 === true && slideTileAt.slideType === 'force' &&
      !slideImmune(w, entity, slideTileAt) && !canStep(w, entity, plan) && meltIceBlockAhead(w, entity, plan, true);
    if (meltedOnForce) {
      chosenDir = null;
    } else if (plan !== null && canStep(w, entity, plan)) {
      chosenDir = plan;
    } else if (bounce !== null && canStep(w, entity, bounce)) {
      // Lexy game.js:1164-1210: refused on ice, the monster turns round, the ice corner deflects it, and it tries again at once.
      chosenDir = bounce;
    } else if (plan !== null && usesCc2Engine(w.level) && !w.cc3dPace && (turnsBlockedOnForce(w, entity, def) || bonksToFloorWay(w, entity, def, plan))) {
      // Refused on a turning force floor at the move: the monster steps on the cell again, which turns the floor, and tries the new
      // way at once (Lexy _possibly_bonk in the action phase, after the earlier actors of the frame moved, game.js:1050-1063 and 1127-1162).
      // A rolling ball first runs its on_blocked, as at its decision (Lexy game.js:1789-1790, 2107-2108, before the bonk of 1103-1106).
      if (isRollingBallDef(def)) {
        if (!checkBallWay(ctx, entity, plan)) return false;
        if (!w.entities.includes(entity)) return true;
      }
      const under = ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]);
      const redraw = fixedForceWay(under) ?? forceCycleArrival(w, under);
      if (redraw !== null) entity.dir = redraw;
      chosenDir = redraw !== null && canStep(w, entity, redraw) ? redraw : null;
    } else {
      chosenDir = null;
      if (plan !== null) entity.dir = plan;
      // Refused both ways on ice: Lexy's bonk has turned the monster to the bounce way (game.js:1192-1207, _possibly_bonk).
      if (bounce !== null && usesCc2Engine(w.level) && !w.cc3dPace) {
        entity.dir = bounce;
        // The bonk ran the ice corner's on_arrive: the monster slides from now on (its load cell is an ordinary slide).
        delete entity.atLoadCell;
      }
      // A rolling ball whose step is refused when it is tried blows up as at its decision (what moved in is killed).
      if (plan !== null && isRollingBallDef(def)) {
        if (!checkBallWay(ctx, entity, plan)) return false;
        if (!w.entities.includes(entity)) return true;
      }
    }
  } else {
    chosenDir = chooseMonsterDirection(w, entity, behaviour);
  }
  // CC2 engine: a monster that probed a rolling ball was blown up with it: it takes no step.
  if (!w.entities.includes(entity)) return true;
  if (!chosenDir) {
    // Lexy re-decides every tic a blocked rover waits, so a blocked rover counts one decision per tick.
    // A monster that draws its way at random (the CC3D omni) draws again next tick when the draw is blocked.
    if (def?.emulates !== undefined || def?.movementPattern === RANDOM_DRAW_PATTERN || def?.movementPattern === FORWARD_ELSE_DRAW_PATTERN) {
      clearCooldown(entity);
    }
    return true;
  }

  // On a Chip's Challenge 2 track cell the step the monster chose is turned onto the track (the identity elsewhere).
  const moveDir = phases || floorFree ? chosenDir : railRedirect(w, entity.x, entity.y, chosenDir, 'walker');
  const vec = DIRECTION_VECTORS[moveDir];
  const nx = entity.x + vec.dx;
  const ny = entity.y + vec.dy;
  // A monster that pushes (the CC2 rover) moves the block in its way first; the cell is taken only when the block left it.
  if (def?.pushesBlocks === true) {
    const occupant = getEntityAt(w, nx, ny);
    if (occupant !== undefined && occupant.kind === 'block') {
      // CC2 engine: a push of the monster's own decision (not a forced slide, a pad exit, a trap ejection or a pre-pass step) times the
      // block as the player's decision push does (Lexy game.js 1753-1767).
      // A slide cell does not make the push forced when the floor does not carry the monster: it still stands on its ice load cell (ice has
      // no pending slide at load, see teethSlide) or holds the tool that protects against the slide (slideImmune).
      const here = ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]);
      const floorCarries = sliding && !(here.slideType === 'ice' && entity.atLoadCell === true) && !slideImmune(w, entity, here);
      const decisionPush = usesCc2Engine(w.level) && !w.cc3dPace && !floorCarries && exitDir === undefined && w.cc2TrapEject !== true && w.cc2PrePassStepFrame === undefined;
      attemptPushBlock(ctx, occupant, moveDir, monsterChainsPush(w), true, undefined, false, false, decisionPush);
      if (!w.player.alive) return false;
      if (getEntityAt(w, nx, ny) !== undefined) {
        delete entity.cc2ExitFrame;
        return true;
      }
      // The push may have pressed a button that changed the cell (a toggle wall closing): judge the cell again, without
      // pushing, and stay put when it no longer lets the rover in. The block stays where the push left it.
      if (!canMonsterEnter(w, entity, moveDir)) {
        delete entity.cc2ExitFrame;
        return true;
      }
    }
  }
  // A step into a tile that monsters reveal reveals it and is refused: the monster stays (CC3D, at the attempt only).
  if (!phases && revealOnAttempt(w, def, nx, ny)) {
    // No step: the exit frame is spent with the decision.
    delete entity.cc2ExitFrame;
    // As on the CC3D engine, which turns a monster to its way before it judges the step (cc3dPlayStart.test.ts).
    if (w.cc3dPace) entity.dir = moveDir;
    onReveal?.();
    return true;
  }
  if (!phases && !floorFree) leaveSwivel(w, entity.x, entity.y, moveDir);
  if (def?.trailTile !== undefined) leaveTrail(w, entity, def.trailTile);
  // A monster that may enter turtles sinks the one it leaves, unless it leaves turtles afloat.
  if (!phases) monsterLeavesCell(w, entity);
  const fromX = entity.x;
  const fromY = entity.y;
  placeEntity(w, entity, nx, ny);
  entity.dir = moveDir;

  if (phases) return resolvePhasedArrival(ctx, entity);
  // The hook is judged before the arrival: Epoxy takes an item when the step starts, the reference when it ends, so a hook pushed off
  // a full belt by this step's pickup still pulls, and one picked up by it does not yet (CC2LP1 140).
  const holdsHook = bootsPullBlocks(entity.heldTools ?? []);
  const alive = resolveMonsterArrival(ctx, entity, true);
  if (alive && holdsHook && w.entities.includes(entity)) pullBlockBehind(ctx, fromX, fromY, moveDir);
  return alive;
}

/**
 * CC2 engine: a monster that held the hook when it stepped (a ghost that picked it up) pulls the resting block behind the cell it
 * left, one step the way it went (Lexy check_movement, adhesive trait: the pulled block moves in the same tick).
 */
function pullBlockBehind(ctx: EpoxyContext, fromX: number, fromY: number, dir: Direction): void {
  const w = ctx.world;
  if (!usesCc2Engine(w.level) || w.cc3dPace) return;
  const vec = DIRECTION_VECTORS[dir];
  const behind = getEntityAt(w, fromX - vec.dx, fromY - vec.dy);
  if (behind === undefined || behind.kind !== 'block' || behind.isSliding) return;
  // The pull is the block's own move of this tick (Lexy gives it the holder's direction as its decision): it takes no other turn in the pass.
  // The pull overwrites a queued push of the block, as the player's hook does (Lexy check_movement, game.js:2127-2142, any adhesive actor).
  delete behind.cc2PendingPush;
  if (attemptPushBlock(ctx, behind, dir, false)) w.turnSpent.set(behind.uid, w.ccMonsterClock);
}

/**
 * A monster that tries to enter a tile every actor reveals (the CC3D appearing wall) turns it into the terrain it hides.
 * Returns true when it did, and the step is then refused. A monster that walks through solid tiles or names the tile
 * among those it passes is not stopped by it.
 */
function revealOnAttempt(w: EpoxyWorld, def: EntityDefinition | undefined, x: number, y: number): boolean {
  const tileId = w.terrain[y][x];
  const tile = ConfigRegistry.getTile(tileId);
  if (tile.revealedByAny !== true || tile.revealsToOnTouch === undefined) return false;
  const passesSolid = def?.passesSolidTiles === true && def.blockedByTiles?.includes(tileId) !== true;
  if (passesSolid || def?.passesTiles?.includes(tileId) === true) return false;
  w.terrain[y][x] = tile.revealsToOnTouch;
  w.beamDirty = true;
  return true;
}

/**
 * A monster with a trail that has stood on slime turns the plain, itemless floor cell it leaves into the trail tile (the CC3D omni leaves slime).
 * CC2 engine: a custom floor cell (one of the ghost bar) is never slimed (Lexy floor.on_approach, floor_custom_*), and the trail is the CC2 form of
 * the tile, the slime a dirt or ice block clears and survives (Lexy slime).
 */
function leaveTrail(w: EpoxyWorld, entity: RuntimeEntity, trailTile: string): void {
  if (entity.slimed !== true || w.terrain[entity.y][entity.x] !== FLOOR_TILE_ID) return;
  // An empty no-sign holds no item.
  const lying = w.items[entity.y][entity.x];
  if (lying && lying !== NO_SIGN_EMPTY_ID) return;
  if (usesCc2Engine(w.level) && !w.cc3dPace) {
    if (w.ghostBar?.has(entity.y * mapWidth(w) + entity.x) === true) return;
    w.terrain[entity.y][entity.x] = ConfigRegistry.getTile(trailTile).cc2Twin || trailTile;
    return;
  }
  w.terrain[entity.y][entity.x] = trailTile;
}

/**
 * The arrival of a phasing monster (a wisp) in its new cell. Terrain, items, buttons, teleporters and the
 * transmogrifier do nothing to it; only the player in the cell (a ward absorbs the contact, as for any monster)
 * and a flying shot count. Returns false when the player was killed, so the caller stops processing.
 */
function resolvePhasedArrival(ctx: EpoxyContext, entity: RuntimeEntity): boolean {
  const w = ctx.world;
  const touched = playerAtCell(w, entity.x, entity.y);
  if (touched !== undefined) {
    // A helmet shields from the contact: nothing happens (the monster is not removed, the player lives).
    if (shieldedFromContact(touched)) return true;
    if (withPlayer(w, touched, () => absorbMonsterContact(w, entity.uid))) return true;
    killPlayerAt(ctx, touched, 'hud.messages.death_monster', 'death');
    return false;
  }
  if (w.shots.length > 0 && consumeShotAt(w, entity.x, entity.y)) {
    killMonsterByShot(ctx, entity);
  }
  return true;
}

/**
 * Applies the effects of the cell a monster has just entered (by a step, a
 * teleport or a clone spawn): the player under it dies, a flying shot kills it, a bomb or water or
 * fire removes it (on the CC2 engine when its step ends, queued as a CcArrival removal), a button is pressed and a teleporter
 * jumps it on.
 * `cloneEndFrame` (wave 37, PFPMC): on a clone's release step, the Lexy frame that step ends in, which the press of a brown button
 * carries (see markStepEndFrames).
 * Returns false when the player was killed, so the caller stops processing.
 */
export function resolveMonsterArrival(
  ctx: EpoxyContext,
  entity: RuntimeEntity,
  allowTeleport: boolean,
  cloneRelease = false,
  cloneEndFrame?: 0 | 1 | 2,
  stepStartedAtTickEnd = false
): boolean {
  const w = ctx.world;
  delete entity.cc2Pulled;
  // CC2 engine: a monster a clone machine let out in the wire phase of a tick end (inTick already false) is still a step under way.
  const stepUnderWay = w.inTick || stepStartedAtTickEnd;
  const nx = entity.x;
  const ny = entity.y;
  const def = ConfigRegistry.getEntityDef(entity.type);
  const floorFree = def?.ignoresFloorEffects === true;
  if (!floorFree) {
    enterSwivel(w, nx, ny, entity.dir);
    // A rail turns the monster to the open side it did not come in by, so a forward move follows a bend.
    followRail(w, entity);
  }

  const touched = playerAtCell(w, nx, ny);
  if (touched !== undefined) {
    // A helmet shields from the contact. A step, a teleport exit and a clone exit all probe canMonsterEnter first
    // and refuse a helmeted player's cell, so this only backs up an arrival that skipped the probe: the player lives.
    // A rolling ball is the exception: a helmet does not protect from it.
    const killsShielded = def?.killsShieldedPlayer === true;
    if (shieldedFromContact(touched) && !killsShielded) return true;
    // A ward destroys the monster that touches the player; the player lives.
    if (withPlayer(w, touched, () => absorbMonsterContact(w, entity.uid))) return true;
    killPlayerAt(ctx, touched, killsShielded ? STONE_DEATH_REASON_KEY : 'hud.messages.death_monster', 'death');
    return false;
  }

  // Running into a flying shot (by a step, a teleport or a clone spawn) kills the monster and spends the shot.
  if (w.shots.length > 0 && consumeShotAt(w, nx, ny)) {
    killMonsterByShot(ctx, entity);
    return true;
  }

  openPassedTile(w, def, nx, ny);
  openDoorWithHeldKey(w, entity, nx, ny);
  let destTile = ConfigRegistry.getTile(w.terrain[ny][nx]);
  // A rover, and a ghost outside Epoxy rules, takes the keys and tools it walks over (the item leaves the map); a native
  // ghost leaves them in place. A bomb is judged below.
  // A rolling ball takes the score bonuses too, and so does a rover on a CC2-engine level (Lexy defs.js 118-125, normal pickup priority).
  if (def?.picksUpItems === true) {
    const lying = w.items[ny][nx];
    const takesBonuses = isRollingBallDef(def) || (usesCc2Engine(w.level) && def.movementPattern === EMULATE_CYCLE_PATTERN);
    if (lying && (takesBonuses ? rollingBallPicksUp(lying) : monsterPicksUp(lying)) && !(usesCc2Engine(w.level) && padDropBlocked(w, entity, nx, ny, lying))) {
      // Native rules: the ghost walks over items without taking them; the classic and CC2 emulations keep the pickup.
      if (!(def.id === CC_GHOST_TYPE && !w.ccRules && !w.cc3dPace && !usesCc2Engine(w.level))) w.items[ny][nx] = null;
      if (usesCc2Engine(w.level)) holdTool(w, entity, nx, ny, lying, ctx);
      // A yellow pad set down by the overflow is the terrain the monster now stands on.
      destTile = ConfigRegistry.getTile(w.terrain[ny][nx]);
    }
  }
  // CC2 engine: a ghost holding the hiking boots packs down the dirt it arrives on (Lexy dirt.on_arrive, tiletypes.js:832-840).
  if (usesCc2Engine(w.level) && !w.cc3dPace && def?.passesSolidTiles === true && destTile.clearsOnArriveCc2 === true && entity.heldTools?.includes(HIKING_BOOTS_ITEM_ID) === true) {
    w.terrain[ny][nx] = ConfigRegistry.getTile(destTile.transformsToOnStep ?? FLOOR_TILE_ID).cc2Twin || destTile.transformsToOnStep || FLOOR_TILE_ID;
    w.gridMutatedByMove = true;
    w.beamDirty = true;
    destTile = ConfigRegistry.getTile(w.terrain[ny][nx]);
  }
  // CC2: a monster walks over a blue key and takes it onto its keyring (Lexy game.js:2333-2340, 3261-3275), and walks over a red key and leaves it.
  // The keyring bars it at a blue-key no-sign; it opens no door with it (holdsKeyOf). The CC3D pace keeps no key.
  // Classic CC1 import: a monster arriving on a blue key destroys it (Lynx tileRules keyBlue arrival), a red key stays.
  if (def?.picksUpItems !== true && entity.kind === 'monster' && (usesCc2Engine(w.level) || isClassicCc1(w)) && w.items[ny][nx] === CC2_MONSTER_PICKED_KEY) {
    w.items[ny][nx] = null;
    if (usesCc2Engine(w.level) && !w.cc3dPace) (entity.heldKeys ??= []).push(CC2_MONSTER_PICKED_KEY);
  }

  // CC2: a monster that erases a hazard with the tool that protects from it (a ghost with fire boots on fire, Lexy fire.on_arrive)
  // turns the cell into plain floor.
  if (def?.erasesHazardWithToolCc2 === true && usesCc2Engine(w.level) && heldToolProtects(entity, destTile) && destTile.hazard === 'fire') {
    w.terrain[ny][nx] = ConfigRegistry.getTile(FLOOR_TILE_ID).cc2Twin || FLOOR_TILE_ID;
  }

  // CC2 engine: a lit flame jet burns a ghost when its step ends. Only the fire tile spares it (Lexy fire.on_arrive); the jet
  // kills every actor that is not fireproof (flame_jet_on on_stand), and fire boots keep the ghost alive.
  if (floorFree && usesCc2Engine(w.level) && !w.cc3dPace && stepUnderWay && entity.kind === 'monster' && destTile.burnsOccupants === true && !w.cc3dPace && !holdsProtection(w, entity)) {
    w.ccArrivals.push({ uid: entity.uid, x: nx, y: ny, removal: 'burn', due: (w.ccPassOpen ? w.ccMonsterClock : w.ccMonsterClock + 1) + entity.cooldownTicks - 1 });
  }
  // Bombs, water, fire and slime do nothing to a monster the floor does not affect: a ghost sets off no bomb.
  if (!floorFree) {
    const removal = hazardRemoval(w, entity, def);
    if (removal !== null) {
      if (w.cc3dPace || (usesCc2Engine(w.level) && (stepUnderWay || w.cc2TrapEject === true) && entity.kind === 'monster')) {
        // A monster a trap ejects out of turn (whoever opened it, the player included) is removed when its step ends too.
        // CC3D, and a bomb, water, fire or slime on a CC2-engine level (Lexy on_arrive kills when the step ends), keep the monster
        // in the cell for the whole step and remove it, and the bomb, when the step ends (see applyQueuedArrivals for the due time).
        const jetDelay = mirrorJetDelay(w, entity, def, destTile);
        // A monster's own main-pass step onto a bomb ends in frame 1 of the fourth tick after (Lexy), at the start of the pass its plain button
        // press is applied in (passesCounted + cooldown), one pass after the CC3D arithmetic (passesCounted + cooldown - 1) every other
        // bomb removal keeps.
        const mainPassBomb = removal === 'bomb' && jetDelay === 0 && cc2MainPassStep(w, entity, cloneRelease);
        const removalDue = (w.ccPassOpen ? w.ccMonsterClock : w.ccMonsterClock + 1) + entity.cooldownTicks - (mainPassBomb ? 0 : 1) + jetDelay;
        w.ccArrivals.push({ uid: entity.uid, x: nx, y: ny, removal, due: removalDue, ...(jetDelay > 0 ? { jetHeld: true as const } : {}) });
        // Lexy step_on_cell walks every layer (game.js:2316-2365): the bomb kills in on_stand and the button under it is still pressed.
        // Partial: buttons only (the yellow button, a light switch or pulse source and a hold trap are not modelled). The press is a
        // queued action arrival at the same due, flagged afterRemoval, so it takes the normal action path (pass start with
        // cc2BeforePass, the green toggle after the pass) and is never pressed inside the removal branch or at input time.
        if (removal === 'bomb' && usesCc2Engine(w.level) && !w.cc3dPace && destTile.buttonAction !== undefined && destTile.buttonWorkedBy !== 'player' && def?.pressesPlates !== false) {
          // removalDue is one pass short for a monster a trap ejects while the pass is already open (the pass counts as begun, the
          // step starts in it): the blue press, which fixes the tic the tanks turn, is moved on by that pass (lanes l107_bomb_*). Not for
          // a monster listed before the block that opens the trap in frame 0: Lexy visits it later in that frame (its actor loop runs from last to first), so it presses one frame earlier (lane l107_bomb_before).
          const openPassShortfall = w.cc2TrapEject === true && w.cc2EjectListedBeforePresser !== true && w.ccPassOpen && destTile.buttonAction === BLUE_REVERSE_ACTION ? OPEN_PASS_EJECT_BLUE_PRESS_SHIFT : 0;
          w.ccArrivals.push({ uid: entity.uid, x: nx, y: ny, action: destTile.buttonAction, due: removalDue + openPassShortfall, afterRemoval: true });
        }
      } else {
        applyPendingRemoval(ctx, entity);
      }
      return true;
    }
    if (destTile.hazard === 'slime') {
      // A monster slime does not hurt carries it from now on: it leaves the trail tile behind.
      entity.slimed = true;
    }
  }

  // A transmogrifier swaps the kind of the monster for its pair; only `type` changes (uid, position, facing,
  // cooldown and sliding state stay). It comes after every kill check on purpose: the tile is not a hazard
  // and a cell holds one terrain, so the kind that arrived is the one the water, fire, bomb and shot checks
  // above judged, and no hazard of the new kind can share the cell. From the next step on the new kind's
  // rules apply.
  if (!floorFree && destTile.transmogrifies && destTile.transmogrifyTable !== 'cc2' && def?.transmogrifiesTo !== undefined) {
    entity.type = def.transmogrifiesTo;
    delete entity.tankTurn;
  }
  // A CC2 transmogrifier changes only the monster that arrives: the one kind its table names, or for a blob a kind drawn
  // by the walker byte of a CC2 level (the level random stream of a native one), drawn only here, so a level without this tile
  // draws nothing more.
  // A mirror player is turned on the CC2 engine only (its pair is a CC2 rule; a native level keeps its mirror as it is).
  const mirrorKept = def?.mirrorsCharacter !== undefined && !(usesCc2Engine(w.level) && !w.cc3dPace);
  // CC2 engine, a monster's own step in a tick: the turn happens when the step ends (Lexy transmogrifier.on_arrive), so it is queued.
  const turnsAtStepEnd = usesCc2Engine(w.level) && !w.cc3dPace && stepUnderWay && entity.kind === 'monster';
  if (!floorFree && destTile.transmogrifyTable === 'cc2' && !mirrorKept && turnsAtStepEnd) {
    w.ccArrivals.push({ uid: entity.uid, x: nx, y: ny, transmogrify: true, due: (w.ccPassOpen ? w.ccMonsterClock : w.ccMonsterClock + 1) + entity.cooldownTicks - 1 });
  } else if (!floorFree && destTile.transmogrifyTable === 'cc2' && !mirrorKept) {
    transmogrifyCc2(w, entity, destTile);
  }

  // The first monster into an open fish gate turns it into what it hid. CC3D judges the arrival on the gate and does
  // not judge it again on what shows, so neither does Epoxy. A monster that walks through solid tiles leaves it shut.
  if (def?.passesSolidTiles !== true && isOpenFishGate(w, destTile)) consumeFishGate(ctx, nx, ny);

  // CC2 engine: a monster works a light switch or pulse source when its step onto it ends (Lexy on_arrive, any actor, flyers
  // included); the next settle reads it, so monsters deciding in the arrival pass still see the old wire state.
  const worksAtStepEnd = usesCc2Engine(w.level) && !w.cc3dPace && stepUnderWay && entity.kind === 'monster' && def?.pressesPlates !== false &&
    (ConfigRegistry.getTile(w.terrain[ny][nx]).signalSource === 'toggle' || w.signals?.pulseCells.has(ny * mapWidth(w) + nx) === true);
  if (worksAtStepEnd) w.ccArrivals.push({ uid: entity.uid, x: nx, y: ny, due: currentEntityPass(w) + entity.cooldownTicks, pulse: true });
  else notePulseArrival(w, nx, ny, entity);

  // A turning force floor turns the monster to the next direction of the shared turn.
  // Wave 35 (RFM): on a one-player CC2 level the turning floor draws when the step ends (Lexy on_stand from step_on_cell at the arrival frame).
  const rffSubject = !(floorFree || def?.ignoresSlidingFloors === true || slideImmune(w, entity, destTile) ||
    (def?.steeredBy !== undefined && !usesCc2Engine(w.level) && !w.ccRules && !w.cc3dPace)) && destTile.forceCycle === true;
  const rffDeferred = rffSubject && rffActive(w) && entity.kind === 'monster';
  if (rffDeferred) rffDefer(entity, rffStepStart(w, w.cc2PrePassMonsterFrame));
  const cycleDir = !rffSubject || rffDeferred ? undefined : forceCycleArrival(w, destTile);
  if (cycleDir) entity.dir = cycleDir;
  // A converted CC3D level: every monster that arrives takes a turn of the shared counter, one the floor does not carry too.
  if (w.cc3dPace && !rffSubject) forceCycleArrival(w, destTile);

  // CC2 engine: a monster arriving on the yellow button sets the pending decision of the yellow tanks, at its step end.
  if (destTile.buttonAction === STEER_MONSTERS_ACTION && entity.kind === 'monster' && usesCc2Engine(w.level)) {
    const passesCounted = w.ccPassOpen ? w.ccMonsterClock : w.ccMonsterClock + 1;
    // Lexy button_yellow on_arrive sets the pending decision of the tanks at once (tiletypes.js:2241-2250): they decide one pass
    // earlier than the base count, in the tick the step ends. CC3D pace keeps the base count.
    // A cloned monster's decision is one pass earlier still (its release is outside the pass).
    const early = cloneRelease && !w.cc3dPace;
    markYellowButtonArrival(w, entity.dir, passesCounted + entity.cooldownTicks + 1 - (w.cc3dPace ? 0 : YELLOW_BUTTON_EARLY_PASSES) - (early ? 1 : 0), early, { frame: cloneStepEndFrame(w), ordinal: entity.listOrdinal });
  }
  // A button worked by the player alone (a steering pad) does nothing when a monster steps on it.
  // A monster that presses nothing (the CC3D blinky and screamer) works no button either.
  // CC2 engine: a clone's out-of-turn step onto the red button presses it when that step ends (Lexy step_on_cell on_arrive, game.js:2316-2366),
  // whatever the phase that released it (a tick-end release is outside the tick): the press waits for the first pass start where its step
  // has ended. The gray area button works the same way (Lexy button_gray on_arrive from step_on_cell, tiletypes.js 2446-2451): a clone
  // released onto it pulses its area when its step ends. Other buttons keep their own timing.
  markStepEndFrames(w, entity, destTile, allowTeleport, cloneRelease, cloneEndFrame);
  const cloneStepEnd = cloneRelease && usesCc2Engine(w.level) && !w.cc3dPace && entity.kind === 'monster' && CC2_CLONE_STEP_END_ACTIONS.has(destTile.buttonAction);
  if (destTile.buttonAction && destTile.buttonWorkedBy !== 'player' && def?.pressesPlates !== false) {
    if (cloneStepEnd) {
      const passesCounted = w.ccPassOpen ? w.ccMonsterClock : w.ccMonsterClock + 1;
      w.ccArrivals.push({ uid: entity.uid, x: nx, y: ny, action: destTile.buttonAction, due: passesCounted + entity.cooldownTicks, stepEnd: true });
    } else if (queuesButtonPress(w, entity, destTile.buttonAction)) {
      // A converted CC3D level applies the press when the step ends (the wrapper of stepMonster sets the final time).
      // CC2 engine: every monster press but the green and blue buttons lands when the step ends, at the start of the pass after its
      // cooldown ran out (Lexy on_arrive). The two exceptions are Lexy's pending_green_toggle (applied after the actor pass) and
      // pending_reverse (applied at the next decision), which keep their own timing.
      const cc2StepEnd = usesCc2Engine(w.level) && destTile.buttonAction !== CC2_GREEN_TOGGLE_ACTION && destTile.buttonAction !== CC2_BLUE_REVERSE_ACTION;
      const delay = w.cc3dPace ? entity.cooldownTicks - 1 : cc2StepEnd ? entity.cooldownTicks : entity.type === CC_BLOB_TYPE ? CC_BLOB_BUTTON_DELAY_PASSES : CC_MONSTER_BUTTON_DELAY_PASSES;
      // The clock counts the pass of the current tick only once it has started (as markTanksToTurn reads it).
      const passesCounted = w.ccPassOpen ? w.ccMonsterClock : w.ccMonsterClock + 1;
      // A pre-pass monster step of frame f ends in frame (f + 2) mod 3 (Lexy). The pre-pass runs before the pass clock counts, so its
      // press is one pass early next to a main-pass step of the same tic. A frame-1 step ends where a main-pass step of the tic does
      // (due + 1). A frame-0 step ends one tic earlier, after that tic's decisions: an immediate press is applied after the entity pass
      // (afterPass, same due); the green and blue buttons (Lexy's pending flags) land on the main-pass boundary (due + 1).
      const preFrame = usesCc2Engine(w.level) && !w.cc3dPace ? w.cc2PrePassMonsterFrame : undefined;
      const afterPass = preFrame === 0 && cc2StepEnd;
      const extra = preFrame !== undefined && !afterPass ? 1 : 0;
      // CC2 engine: a monster's green press is tagged with the Lexy frame its step ends in (a main-pass step: frame 1; a pre-pass step of
      // frame f: (f + 2) mod 3; a clone's release step: its cc2Frame tag, frame 0 when a pass-start press released it) and applies at that
      // frame's point of the pass of that tic, one pass after the old after-pass due (a frame-0 pre-pass step keeps its due).
      const tagged = usesCc2Engine(w.level) && !w.cc3dPace && destTile.buttonAction === CC2_GREEN_TOGGLE_ACTION && entity.kind === 'monster';
      const endFrame = !tagged
        ? undefined
        : preFrame !== undefined
          ? (((preFrame + PRE_PASS_END_FRAME_SHIFT) % CC2_FRAMES_PER_TICK) as 0 | 1 | 2)
          : cloneRelease
            ? ((w.cc2BeforePass === true && w.cc2ReleaseFrame === undefined ? 0 : (entity.cc2Frame ?? CC2_DEFAULT_FRAME)) as 0 | 1 | 2)
            : 1;
      w.ccArrivals.push({
        uid: entity.uid,
        x: nx,
        y: ny,
        action: destTile.buttonAction,
        due: passesCounted + delay + extra + (tagged && preFrame !== 0 ? 1 : 0),
        // CC2 engine: a monster's blue press lands when its step ends (the tanks it marks turn at their next decision).
        ...(usesCc2Engine(w.level) && !w.cc3dPace && destTile.buttonAction === CC2_BLUE_REVERSE_ACTION ? { stepEnd: true as const } : {}),
        ...(afterPass ? { afterPass: true as const } : {}),
        ...(endFrame !== undefined ? { cc2EndFrame: endFrame } : {})
      });
    } else if (!ctx.triggerButton(nx, ny, destTile.buttonAction)) {
      return false;
    }
  }

  if ((destTile.isTeleporter || destTile.teleportsToSelf) && allowTeleport && usesCc2Engine(w.level) && (stepUnderWay || w.cc2BallLaunchUid === entity.uid) && entity.kind === 'monster' && (!destTile.teleportJumpsAtStepStartCc2 || !w.cc3dPace)) {
    // CC2 engine: the monster goes through in its own turn of the pass where its step ends, not when it starts. The green pad
    // (which draws its destination) goes through at the frame point its step ends in; blocks keep the jump at the start of the step.
    if (destTile.teleportJumpsAtStepStartCc2 === true) {
      const pre = w.cc2PrePassMonsterFrame;
      const endFrame = (pre !== undefined ? (pre + PRE_PASS_END_FRAME_SHIFT) % CC2_FRAMES_PER_TICK : cloneRelease ? (entity.cc2Frame ?? CC2_DEFAULT_FRAME) : 1) as 0 | 1 | 2;
      w.ccArrivals.push({ uid: entity.uid, x: nx, y: ny, teleport: true, greenPad: true, cc2EndFrame: endFrame, due: (w.ccPassOpen ? w.ccMonsterClock : w.ccMonsterClock + 1) + entity.cooldownTicks });
      return true;
    }
    // A step the frame pre-pass makes (frame 0 or 1) ends in this tic's main pass three passes on, as a main-pass step does: the clock
    // still reads the last pass there (Lexy: a step started in frame 1 ends in frame 0 four tics on, game.js:1072-1085).
    const passBase = w.ccPassOpen && w.cc2InPrePass !== true ? w.ccMonsterClock : w.ccMonsterClock + 1;
    w.ccArrivals.push({ uid: entity.uid, x: nx, y: ny, teleport: true, due: passBase + entity.cooldownTicks - 1 });
    return true;
  }
  if ((destTile.isTeleporter || destTile.teleportsToSelf) && allowTeleport && w.cc3dPace && w.inTick && entity.kind === 'monster') {
    // CC3D moves the monster when its step ends; blocks keep the immediate jump.
    w.ccArrivals.push({ uid: entity.uid, x: nx, y: ny, teleport: true, due: (w.ccPassOpen ? w.ccMonsterClock : w.ccMonsterClock + 1) + entity.cooldownTicks - 1 });
    return true;
  }
  if ((destTile.isTeleporter || destTile.teleportsToSelf) && allowTeleport) {
    return ctx.teleportEntity(entity, nx, ny, entity.dir) ? resolveMonsterArrival(ctx, entity, false) : true;
  }
  return true;
}


/** The Lexy frame a main-pass step ends in (the default press frame, never stored on `cc2PressFrame`). */
const MAIN_PASS_END_FRAME = 1;

/** The Lexy frame whose step end a hook holder no longer waits for (see `cc2StepEndsInFrame2`). */
const HOOK_RELEASE_END_FRAME = 2;

/** The Lexy frame the step of a cloned monster ends in, from the frame of the pre-pass step that released it (a frame-0 release ends in frame 2, a frame-1 one in frame 0 of the next tic). */
function cloneStepEndFrame(w: EpoxyWorld): number {
  const released = w.cc2PrePassMonsterFrame;
  if (released === undefined) return MAIN_PASS_END_FRAME;
  return released === 0 ? HOOK_RELEASE_END_FRAME : 0;
}

/**
 * CC2 engine, off the CC3D pace (wave 37: PFPM, PFPMT, PFPMC): keeps the Lexy frame the step that just ended on `destTile` presses in.
 * releaseAllowed ranks a monster's press of a brown button by it against the arrival frame of the trapped player, and the hold scope of a
 * gray press (grayHoldScope) reads it for the frames the old way of a force floor is kept (Lexy refuses the
 * ejection when the first press lands before the lead's arrival frame: tiletypes.js 1768-1779, game.js 2155).
 *
 * Frame vocabulary: "pre-pass frame f" is the Epoxy pre-pass slot (0 or 1) a step is taken in; "Lexy frame" is the frame (0, 1, 2) of
 * Lexy's tic. A step taken in pre-pass frame f ends in Lexy frame (f + 2) % 3; a main-pass step starts in Lexy frame 2 and ends in frame
 * 1 (the default, never stored). Stored here: `cc2PressFrame` is a Lexy frame, `cc2PadFrame` and `cc2ExitFrame` are pre-pass frames.
 *   - PFPM: the pre-pass frame of the step (stepMonsterAlong) gives the press frame, on every pre-pass.
 *   - PFPMT: a teleport exit step (a step out of a pad) carries the pre-pass frame of the step that put the monster on the pad
 *     (`cc2PadFrame`, written only with actor order, kept through the one arrival jump, deleted by any other destination or a second jump).
 *   - PFPMC: a clone's release step ends in the frame the clone machine computed (`cloneEndFrame`, spawnFromCloner), else in its cc2Frame tag.
 * Deleted at every step start of the monster (here: every arrival), so a stale frame never outlives its step.
 */
function markStepEndFrames(
  w: EpoxyWorld,
  entity: RuntimeEntity,
  destTile: TileDefinition,
  allowTeleport: boolean,
  cloneRelease: boolean,
  cloneEndFrame: 0 | 1 | 2 | undefined
): void {
  if (!usesCc2Engine(w.level) || w.cc3dPace || entity.kind !== 'monster') return;
  delete entity.cc2PressFrame;
  delete entity.cc2StepEndsInFrame2;
  delete entity.cc2StepEndsInFrame0;
  const exitFrame = entity.cc2ExitFrame;
  delete entity.cc2ExitFrame;
  const onPad = destTile.isTeleporter === true || destTile.teleportsToSelf === true;
  // The pad frame lives from the step onto the pad through its one arrival jump; any later jump drops it.
  if (!onPad) {
    delete entity.cc2PadJumped;
    delete entity.cc2PadFrame;
  } else if (!allowTeleport && entity.cc2PadFrame !== undefined) {
    if (entity.cc2PadJumped === true) {
      delete entity.cc2PadJumped;
      delete entity.cc2PadFrame;
    } else entity.cc2PadJumped = true;
  }
  const stepFrame = w.cc2PrePassStepFrame ?? exitFrame;
  if (onPad && allowTeleport && stepFrame !== undefined && w.cc2ActorOrder === true) {
    entity.cc2PadFrame = stepFrame;
    delete entity.cc2PadJumped;
  } else if (onPad && allowTeleport && stepFrame === undefined) {
    delete entity.cc2PadJumped;
    delete entity.cc2PadFrame;
  }
  const frame =
    stepFrame !== undefined
      ? (stepFrame + PRE_PASS_END_FRAME_SHIFT) % CC2_FRAMES_PER_TICK
      : cloneRelease
        ? (cloneEndFrame ?? entity.cc2Frame ?? CC2_DEFAULT_FRAME)
        : MAIN_PASS_END_FRAME;
  // Whatever the destination: the hook of the player reads it (playerHookHeldBack).
  if (frame === HOOK_RELEASE_END_FRAME) entity.cc2StepEndsInFrame2 = true;
  // The pull of the player's hook at his decision reads it (pullAtDecision).
  if (frame === 0) entity.cc2StepEndsInFrame0 = true;
  if (destTile.buttonAction !== 'hold_trap' && destTile.buttonAction !== PULSE_WIRED_ACTION) return;
  if (frame !== MAIN_PASS_END_FRAME) entity.cc2PressFrame = frame as 0 | 2;
}

/**
 * The ticks of the step of a monster that a clone machine lets out onto the cell it stands on now, as CC3D's pushed step
 * lasts: the fast floor step onto ice or a force floor, the step of its kind otherwise (four ticks, eight for the omni).
 */
export function cc3dReleaseStepTicks(w: EpoxyWorld, entity: RuntimeEntity): number {
  const def = ConfigRegistry.getEntityDef(entity.type);
  const floorFree = def?.ignoresSlidingFloors === true || def?.ignoresFloorEffects === true;
  if (!floorFree && !holdsCc3dBomb(w, entity.x, entity.y) && ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]).slideType !== undefined) return CC3D_MONSTER_FLOOR_STEP_TICKS;
  if (CC3D_RESTING_TYPES.includes(entity.type)) return CC3D_MONSTER_STEP_TICKS;
  return (def?.moveIntervalTicks || DEFAULT_MONSTER_MOVE_INTERVAL_TICKS) + 1;
}

/** The collectible kind that an entity takes but never holds as a tool: keys are not tools (a mirror player keeps every key it takes, its own colour too). */
const TOOL_EXCLUDED_COLLECTIBLE = 'key';

/** The green button action: a CC2 monster press of it is applied after the actor pass (Lexy pending_green_toggle). */
const CC2_GREEN_TOGGLE_ACTION: ButtonAction = 'toggle_walls';

/** The red button action: a clone released onto it presses it when its step ends (Lexy button_red on_arrive). */
const CC2_CLONER_BUTTON_ACTION: ButtonAction = 'trigger_cloner';

/** The blue button action: a CC2 monster press of it is applied at the next decision (Lexy pending_reverse). */
const CC2_BLUE_REVERSE_ACTION: ButtonAction = BLUE_REVERSE_ACTION;

/** Passes the queued blue press of a monster ejected onto a bomb moves on, when the pass is already open (see resolveMonsterArrival). */
const OPEN_PASS_EJECT_BLUE_PRESS_SHIFT = 1;

/** The buttons whose press by a clone's out-of-turn step lands when that step ends: the red button, the gray area button (PULSE_WIRED_ACTION) and the blue button. */
const CC2_CLONE_STEP_END_ACTIONS: ReadonlySet<ButtonAction | undefined> = new Set<ButtonAction>([CC2_CLONER_BUTTON_ACTION, PULSE_WIRED_ACTION, CC2_BLUE_REVERSE_ACTION]);

/** The collectible kind of a score bonus: a ball that takes one holds nothing. */
const SCORE_BONUS_COLLECTIBLE = 'bonus';

/**
 * Whether the entity holds the key a door needs (a rolling ball opens the door of a key it took). A typical monster never enters a
 * door, even with the key on its keyring (Lexy tiletypes.js:38-43, game.js:91 tests that mask before the keyring): only an entity
 * that picks items up or mirrors the player does.
 */
function holdsKeyOf(entity: RuntimeEntity, tile: TileDefinition): boolean {
  const def = ConfigRegistry.getEntityDef(entity.type);
  if (def?.picksUpItems !== true && def?.mirrorsCharacter === undefined) return false;
  return tile.requiredKey !== undefined && entity.heldKeys?.includes(tile.requiredKey) === true;
}

/** A monster that holds the key of the door it arrives on opens it: the key is used up (a green one is not) and the door becomes what it hid. */
function openDoorWithHeldKey(w: EpoxyWorld, entity: RuntimeEntity, x: number, y: number): void {
  const tile = ConfigRegistry.getTile(w.terrain[y][x]);
  if (!holdsKeyOf(entity, tile) || entity.heldKeys === undefined) return;
  if (tile.consumesKey) {
    entity.heldKeys.splice(entity.heldKeys.indexOf(tile.requiredKey as string), 1);
    if (entity.heldKeys.length === 0) delete entity.heldKeys;
  }
  w.terrain[y][x] = takeRevealedTerrain(w, x, y) ?? (tile.transformsToOnUnlock || FLOOR_TILE_ID);
  w.beamDirty = true;
  AudioManager.playSfx('door');
}

/** Whether the tools an entity holds include the one that protects against the hazard of this tile (flippers on water, fire boots on fire). */
function heldToolProtects(entity: RuntimeEntity, tile: TileDefinition): boolean {
  return tile.protectedByItem !== undefined && entity.heldTools?.includes(tile.protectedByItem) === true;
}

/**
 * CC2 engine (never CC3D pace): the tool a monster holds that protects against the slide of this tile (force boots on a force
 * floor, cleats on ice) makes it immune to that slide: the floor does not carry it and its step keeps the full time (Lexy
 * make_actor_decision never sets the pending slide for an immune actor, and attempt_step ignores the speed factor of a slide it
 * is immune to, game.js:2178-2186).
 */
export function slideImmune(w: EpoxyWorld, entity: RuntimeEntity, tile: TileDefinition): boolean {
  return usesCc2Engine(w.level) && !w.cc3dPace && tile.slideType !== undefined && heldToolProtects(entity, tile);
}

/**
 * CC2 engine (never CC3D pace): teeth that just went through a teleporter take the forced exit step whatever their window: the
 * teleport schedules a slide (Lexy schedule_actor_slide game.js:2451-2455) that make_actor_decision takes before decide_movement
 * (game.js:1713-1718), whose pursue_player holds the teeth window.
 */
function teethLeaveTeleporter(w: EpoxyWorld, entity: RuntimeEntity): boolean {
  return usesCc2Engine(w.level) && !w.cc3dPace && entity.teleportExit !== undefined;
}

/**
 * CC2 engine (never CC3D pace): teeth on ice or a force floor slide whatever their phase window: a pending slide is decided
 * before decide_movement, whose pursue_player holds the teeth window (Lexy make_actor_decision game.js:1714-1719, pursue_player
 * tiletypes.js:245-249). Excluded: teeth the floor does not carry (a held tool, slideImmune), and teeth still on their load cell
 * on ice, which have no pending slide there (Lexy ice has no on_ready).
 */
function teethSlide(w: EpoxyWorld, entity: RuntimeEntity): boolean {
  if (!usesCc2Engine(w.level) || w.cc3dPace) return false;
  const def = ConfigRegistry.getEntityDef(entity.type);
  if (def?.ignoresSlidingFloors === true || def?.ignoresFloorEffects === true) return false;
  const here = ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]);
  if (here.slideType === undefined || slideImmune(w, entity, here)) return false;
  return !(here.slideType === 'ice' && entity.atLoadCell === true);
}

/** Whether the entity holds the tool that protects against the hazard of the cell it stands in (CC2 engine only). */
function holdsProtection(w: EpoxyWorld, entity: RuntimeEntity): boolean {
  return usesCc2Engine(w.level) && heldToolProtects(entity, ConfigRegistry.getTile(w.terrain[entity.y][entity.x]));
}

/**
 * CC2: an entity that picks things up (a ghost, a rover) keeps the tools it takes, up to CC2_ENTITY_TOOL_CAPACITY; taking
 * one more drops the oldest on the cell it just emptied (Lexy game.js:3245-3256). On the CC2 engine any actor keeps the keys
 * it takes on its keyring, but only an entity that picks up items or mirrors the player opens doors with them (holdsKeyOf); elsewhere only a rolling ball keeps keys.
 */
export function holdTool(w: EpoxyWorld, entity: RuntimeEntity, x: number, y: number, itemId: string, ctx?: EpoxyContext): void {
  const collectible = ConfigRegistry.getTile(itemId).collectible;
  if (collectible === TOOL_EXCLUDED_COLLECTIBLE) {
    // A rolling ball keeps the keys it takes: they open the doors it rolls into. On the CC2 engine any actor does (Lexy attempt_take
    // game.js:3221-3275; a door is opened only by an entity that holds the key and passes holdsKeyOf, tiletypes.js:38-56); the CC3D pace keeps its own rule.
    if (isRollingBallDef(ConfigRegistry.getEntityDef(entity.type)) || (usesCc2Engine(w.level) && !w.cc3dPace)) (entity.heldKeys ??= []).push(itemId);
    return;
  }
  // A score bonus is taken and gone: it is no tool.
  if (collectible === SCORE_BONUS_COLLECTIBLE) return;
  const held = entity.heldTools ?? [];
  held.push(itemId);
  const pushedOut = held.length > CC2_ENTITY_TOOL_CAPACITY ? held.shift() : undefined;
  entity.heldTools = held;
  if (pushedOut === undefined) return;
  // CC2 engine: a bowling ball pushed off the belt is set down as a ball that rolls off the way the monster faces (Lexy attempt_take
  // places it through _place_dropped_item, game.js:3236-3280 and 2538-2580, as for the player).
  const rollsOff = ctx !== undefined && !w.cc3dPace && w.inTick && ConfigRegistry.getTile(pushedOut).collectible === 'stone' && droppedActorId(pushedOut) !== undefined;
  if (rollsOff) {
    w.ccArrivals.push({ uid: entity.uid, x, y, dropBall: pushedOut, due: (w.ccPassOpen ? w.ccMonsterClock : w.ccMonsterClock + 1) + entity.cooldownTicks - 1 });
    return;
  }
  // CC2 engine: a yellow pad pushed off the belt is set down as the terrain it was (Lexy _place_dropped_item, game.js:2539-2547).
  const pushedDef = ConfigRegistry.getTile(pushedOut);
  if (pushedDef.cc2YellowPadItem === true && pushedDef.dropsAsTerrain !== undefined) {
    w.terrain[y][x] = pushedDef.dropsAsTerrain;
    w.gridMutatedByMove = true;
    w.beamDirty = true;
    return;
  }
  w.items[y][x] = pushedOut;
}

/** Whether a picked-up item joins the tool belt: keys and score bonuses do not. */
function isBeltTool(itemId: string): boolean {
  const collectible = ConfigRegistry.getTile(itemId).collectible;
  return collectible !== TOOL_EXCLUDED_COLLECTIBLE && collectible !== SCORE_BONUS_COLLECTIBLE;
}

/**
 * CC2 engine: with a full belt whose oldest tool is a yellow pad, a pickup is refused unless the cell is plain floor, since the
 * pad could not be put down there (Lexy attempt_take, game.js:3246-3250).
 */
export function padDropBlocked(w: EpoxyWorld, entity: RuntimeEntity, x: number, y: number, itemId?: string): boolean {
  // Keys and score bonuses never reach the belt, so they skip the check (Lexy attempt_take, game.js:3221-3236).
  if (itemId !== undefined && !isBeltTool(itemId)) return false;
  const held = entity.heldTools ?? [];
  return held.length >= CC2_ENTITY_TOOL_CAPACITY && ConfigRegistry.getTile(held[0]).cc2YellowPadItem === true && !isCc2FloorLike(w, w.terrain[y][x]);
}

/** Collectible kinds a mirror player holds as tools on its belt (Lexy gives a doppelganger the same toolbelt as the player). */
const MIRROR_TOOL_COLLECTIBLES: readonly string[] = ['boot', 'charge', 'stone', 'gate'];

/** The boots the CC1 boot rules (use_cc1_boots) keep: a fixed set, no belt cap, duplicates ignored, nothing else is taken (Lexy game.js CC1_INVENTORY_ORDER). */
const CC1_BOOT_ITEM_IDS: readonly string[] = ['boots_ice', 'boots_force', 'boots_fire', 'boots_water'];

/**
 * CC2 engine: a mirror player takes the item it stands on the way Lexy's attempt_take does for any actor (game.js:3221-3275):
 * keys are kept, tools join a belt of four whose oldest is put down on the cell, and the CC1 boot rules (use_cc1_boots) keep
 * a fixed set of boots with no cap and refuse every other tool. A yellow teleporter pad cannot be put down off plain floor, so
 * a full belt whose oldest tool is a pad refuses the pickup there. Epoxy keeps no item modifier layer, so Lexy's item_mod
 * ignore has nothing to read. Returns true when the item was taken (the cell no longer holds it), false when it stays.
 */
export function mirrorTakesItem(w: EpoxyWorld, entity: RuntimeEntity, x: number, y: number, itemId: string, ctx?: EpoxyContext): boolean {
  const collectible = ConfigRegistry.getTile(itemId).collectible;
  if (collectible === undefined) return false;
  if (collectible === TOOL_EXCLUDED_COLLECTIBLE) {
    w.items[y][x] = null;
    (entity.heldKeys ??= []).push(itemId);
    return true;
  }
  if (!MIRROR_TOOL_COLLECTIBLES.includes(collectible)) {
    // A toll token and the like are taken and gone, as before.
    w.items[y][x] = null;
    return true;
  }
  const held = entity.heldTools ?? [];
  if (w.level.cc2?.useCc1Boots === true) {
    if (!CC1_BOOT_ITEM_IDS.includes(itemId)) return false;
    w.items[y][x] = null;
    if (!held.includes(itemId)) entity.heldTools = [...held, itemId];
    return true;
  }
  if (held.length >= CC2_ENTITY_TOOL_CAPACITY) {
    const oldest = ConfigRegistry.getTile(held[0]);
    if (oldest.cc2YellowPadItem === true && !isCc2FloorLike(w, w.terrain[y][x])) return false;
  }
  w.items[y][x] = null;
  holdTool(w, entity, x, y, itemId, ctx);
  return true;
}

/** The hazard of the cell a monster stands in that removes it (a bomb, water, fire, slime it is not immune to), or null. */
function hazardRemoval(w: EpoxyWorld, entity: RuntimeEntity, def: EntityDefinition | undefined): 'bomb' | 'splash' | 'burn' | null {
  const item = w.items[entity.y][entity.x];
  if (item && ConfigRegistry.getTile(item).hazard === 'bomb') return 'bomb';
  const hazard = ConfigRegistry.getTile(w.terrain[entity.y][entity.x]).hazard;
  if (hazard === 'water' && !def?.immuneToWater && !holdsProtection(w, entity)) return 'splash';
  if (hazard === 'fire' && !def?.immuneToFire && !holdsProtection(w, entity)) return 'burn';
  if (hazard === 'slime' && !def?.immuneToSlime) return 'splash';
  return null;
}

/**
 * Passes a lit flame jet waits before burning a mirror player listed before the player [approx]. The reference burns at step end
 * (flame_jet_on on_stand from step_on_cell, tiletypes.js 2163-2168, game.js 2365-2366), but walks its actors in reverse list order: a
 * player listed after the mirror ends his step of the same tick first, and the button he presses there can turn the jet off before
 * the mirror's step ends. Epoxy ends the player's step and applies his press after the mirror's removal pass, two passes later
 * (CC2LP1 140, t315). Measured, not derived: one pass is not enough there.
 */
const CC2_MIRROR_JET_DELAY_PLAYER_FIRST = 2;

/** The extra passes the burn of a mirror on a lit flame jet waits for (see CC2_MIRROR_JET_DELAY_PLAYER_FIRST); 0 for any other case. */
function mirrorJetDelay(w: EpoxyWorld, entity: RuntimeEntity, def: EntityDefinition | undefined, tile: TileDefinition): number {
  if (def?.mirrorsCharacter === undefined || tile.burnsOccupants !== true) return 0;
  const playerActsFirst = (w.player.listOrdinal ?? -1) > (entity.listOrdinal ?? -1);
  return playerActsFirst ? CC2_MIRROR_JET_DELAY_PLAYER_FIRST : 0;
}

/** Removes a mirror whose held burn came due after it left the jet, when that jet is still lit and the tools it holds do not protect from it. */
function burnHeldMirror(ctx: EpoxyContext, monster: RuntimeEntity, arrival: CcArrival): void {
  const w = ctx.world;
  const jet = ConfigRegistry.getTile(w.terrain[arrival.y]?.[arrival.x]);
  if (jet.burnsOccupants !== true || heldToolProtects(monster, jet)) return;
  removeEntity(w, monster.uid);
  w.beamDirty = true;
  AudioManager.playSfx('burn');
}

/** Removes a monster the hazard of its cell destroys, spending the bomb, with the sound of that hazard. */
function applyPendingRemoval(ctx: EpoxyContext, entity: RuntimeEntity): void {
  const w = ctx.world;
  const def = ConfigRegistry.getEntityDef(entity.type);
  let removal = hazardRemoval(w, entity, def);
  // CC2 engine: the ghost on a jet still lit when its step ends burns (queued by resolveMonsterArrival).
  if (removal === null && usesCc2Engine(w.level) && def?.ignoresFloorEffects === true && ConfigRegistry.getTile(w.terrain[entity.y][entity.x]).burnsOccupants === true && !holdsProtection(w, entity)) removal = 'burn';
  if (removal === null) return;
  if (removal === 'bomb') {
    w.items[entity.y][entity.x] = spentBombItem(w.items[entity.y][entity.x]);
    const applied = bombRemovalsApplied.get(w) ?? new Set<number>();
    applied.add(entity.uid);
    bombRemovalsApplied.set(w, applied);
    // CC2 engine: a monster killed by a bomb becomes an explosion actor that bars the real player (Lexy tiletypes.js 1161-1180, 3553-3564).
    if (usesCc2Engine(w.level) && !w.cc3dPace) leaveBlockSplash(w, entity.x, entity.y, true);
  }
  removeEntity(w, entity.uid);
  w.beamDirty = true;
  AudioManager.playSfx(removal === 'bomb' ? 'bomb' : removal);
}

/**
 * Classic rules: a classic monster's button press takes effect a few passes after the step (see
 * CC_MONSTER_BUTTON_DELAY_PASSES). On a level imported from Chip's Challenge 2 the green button (toggle walls) is queued like
 * the others: the reference toggles when the monster's step ends.
 */
function queuesButtonPress(w: EpoxyWorld, entity: RuntimeEntity, action: ButtonAction): boolean {
  // CC3D works the blue golem control (reverse_tanks) when the press step starts and a trap by occupancy, so
  // neither waits for the step to end.
  if (w.cc3dPace) return w.inTick && action !== 'hold_trap' && action !== 'reverse_tanks';
  // CC2 engine: a mirror player has its own cadence and presses when its step ends, like the monsters.
  if (usesCc2Engine(w.level) && w.inTick && ConfigRegistry.getEntityDef(entity.type)?.mirrorsCharacter !== undefined) return true;
  // CC2 engine: a monster a trap ejects out of turn presses when its step ends, whatever the phase that opened the trap (Lexy
  // attempt_out_of_turn_step then on_arrive at the step end; map070 t941 / t945).
  if (usesCc2Engine(w.level) && w.cc2TrapEject === true && followsCcCadence(entity.type, true)) return true;
  return w.ccRules && w.inTick && followsCcCadence(entity.type, usesCc2Engine(w.level));
}

/**
 * CC2 engine, off the CC3D pace: whether the step a monster just ended its arrival for is its own step of the main pass (Lexy frame 2),
 * which ends in frame 1 of the fourth tick after. Not a pre-pass step (frames 0 and 1), a clone's release step, a trap ejection, a
 * dropped ball's launch or a mirror player's step: those keep the timing they have.
 */
function cc2MainPassStep(w: EpoxyWorld, entity: RuntimeEntity, cloneRelease: boolean): boolean {
  return usesCc2Engine(w.level) && !w.cc3dPace && w.ccPassOpen && w.cc2PrePassStepFrame === undefined && !cloneRelease &&
    w.cc2TrapEject !== true && w.cc2BallLaunchUid !== entity.uid && ConfigRegistry.getEntityDef(entity.type)?.mirrorsCharacter === undefined;
}

function isPlayerOpening(w: EpoxyWorld, x: number, y: number): boolean {
  return playersOf(w).some((p) => p.cc3dArrival?.opening?.x === x && p.cc3dArrival.opening.y === y);
}

/**
 * The point teeth aim at. On a CC2-engine level, once a tick has recorded the player's view, it is his apparent position
 * (the cell he is stepping out of, plus the share of the step still to run), not his cell
 * (Lexy pursue_player, visual_position); otherwise the player's cell.
 */
function chaseTarget(w: EpoxyWorld): { x: number; y: number } {
  const view = w.cc2PlayerView;
  if (view === undefined || !usesCc2Engine(w.level)) return { x: w.player.x, y: w.player.y };
  const left = view.stepLength > 0 ? Math.min(1, Math.max(0, view.cooldown / view.stepLength)) : 0;
  const vec = DIRECTION_VECTORS[view.dir];
  return { x: view.x - vec.dx * left, y: view.y - vec.dy * left };
}

/**
 * The direction a monster steps in, or null. `def` is the definition whose behaviour decides: the monster's own,
 * or for a rover the one it is imitating just now (the monster's own definition still rules what it may enter).
 */
export function chooseMonsterDirection(w: EpoxyWorld, monster: RuntimeEntity, def: EntityDefinition | undefined): Direction | null {
  if (!def) return null;

  // A phasing monster ignores the tile it stands on: no sliding, no forcing, no turning floor.
  if (def.movementPattern === PHASE_LINE_PATTERN) return chooseWispDirection(w, monster);

  const currentTile = ConfigRegistry.getTile(w.terrain[monster.y][monster.x]);
  // A monster the floor does not carry (a ghost) is neither slid nor forced; on ice it cannot turn either, so it
  // goes straight on and, when blocked, turns round.
  const ownDef = ConfigRegistry.getEntityDef(monster.type);
  const floorFree = ownDef?.ignoresFloorEffects === true;
  // A monster that ice and force floors do not carry (a blinky, a screamer) treats them as plain floor.
  // CC2 engine: Lexy ice has no on_ready, so a monster still on its ice load cell decides as on plain ground (make_actor_decision).
  // The wall followers and the ball keep their own load-cell decision (see LOAD_CELL_ICE_PATTERNS at the decision pass).
  const cc2LoadIce = usesCc2Engine(w.level) && !w.cc3dPace && currentTile.slideType === 'ice' && monster.atLoadCell === true && !LOAD_CELL_ICE_PATTERNS.has(def.movementPattern ?? '');
  const loadIce = cc2LoadIce || isOnLoadFloor(w, monster);
  const slidesFree = ownDef?.ignoresSlidingFloors === true || slideImmune(w, monster, currentTile) || loadIce;
  // CC2 engine: an actor that slides (ice, force floor, a ghost on ice) decides its way with no collision check (Lexy game.js 1713-1722),
  // so these probes kill nobody (killCell false); the step probe of its move still does.
  if (floorFree) {
    if (currentTile.slideType === 'ice') {
      if (canStep(w, monster, monster.dir, false)) return monster.dir;
      // CC2 engine (Lexy _possibly_bonk, game.js 1164-1207): a ghost without cleats bonks, turns round and tries the new way at once;
      // with cleats it stays, facing the wall. An ice corner does not deflect it: the ghost is iceproof, so the corner's on_stand
      // leaves its direction alone (Lexy _define_ice_corner).
      if (usesCc2Engine(w.level) && !w.cc3dPace) {
        if (monster.heldTools?.includes('boots_ice') === true) return null;
        const back = OPPOSITE_DIRECTION[monster.dir];
        monster.dir = back;
        return canStep(w, monster, back, false) ? back : null;
      }
      // Blocked on ice, a ghost turns round (it moves on the next step); it cannot choose another way.
      monster.dir = OPPOSITE_DIRECTION[monster.dir];
      return null;
    }
  } else if (currentTile.slideType === 'ice' && !slidesFree) {
    const slideDir = currentTile.deflectionMap?.[monster.dir] || monster.dir;
    if (canStep(w, monster, slideDir, false)) return slideDir;
    const back = OPPOSITE_DIRECTION[slideDir];
    // Classic and CC2 emulation keep the plain reversal; the native engine applies the corner deflection on the bounce.
    const native = !w.ccRules && !w.cc3dPace && !usesCc2Engine(w.level);
    const bounce = native && currentTile.cc3dCornerBounce !== true ? ((currentTile.deflectionMap?.[back] || back) as Direction) : back;
    if (canStep(w, monster, bounce, false)) return bounce;
    // A converted CC3D level: shut in both ways, the monster stops sliding, faces the way back and from its next turn decides as
    // on plain floor until it leaves the cell (Cc3dSimulation forceStep; cc3dEvidenceIceShut.test.ts).
    if (w.cc3dPace) {
      monster.dir = bounce;
      monster.atLoadCell = true;
    }
    return null;
  }

  // A turning force floor sets the facing on arrival (see resolveMonsterArrival); the monster keeps pushing that way.
  if (!floorFree && !slidesFree && currentTile.forceCycle === true) {
    return canStep(w, monster, monster.dir, false) ? monster.dir : null;
  }

  if (!floorFree && !slidesFree && currentTile.slideType === 'force' && currentTile.forceDirection) {
    const forceDir =
      currentTile.forceDirection === 'RANDOM'
        ? ORDERED_DIRECTIONS[w.rng.nextInt(0, ORDERED_DIRECTIONS.length - 1)]
        : (forceWayAt(w, monster.x, monster.y) ?? currentTile.forceDirection);
    return canStep(w, monster, forceDir, false) ? forceDir : null;
  }

  if (def.movementPattern === CHASE_PLAYER_PATTERN || def.movementPattern === FLEE_PLAYER_PATTERN) {
    const target = chaseTarget(w);
    const dx = target.x - monster.x;
    const dy = target.y - monster.y;
    const candidates: Direction[] = [];
    // On a tie the classic rules (Lynx teeth) go vertical first; Epoxy's own rules go horizontal first.
    if (w.ccRules ? Math.abs(dx) > Math.abs(dy) : Math.abs(dx) >= Math.abs(dy)) {
      if (dx !== 0) candidates.push(dx > 0 ? 'E' : 'W');
      if (dy !== 0) candidates.push(dy > 0 ? 'S' : 'N');
    } else {
      if (dy !== 0) candidates.push(dy > 0 ? 'S' : 'N');
      if (dx !== 0) candidates.push(dx > 0 ? 'E' : 'W');
    }
    // A fleeing monster tries the same axes away from the player; a blocked axis is tried only when it is not lined up.
    // A monster that flees one character (teeth flee Melinda) does the opposite of its pattern while she is the player.
    const fleesPlayer = (def.movementPattern === FLEE_PLAYER_PATTERN) !== (def.fleesCharacters?.includes(playerCharacterOf(w)) === true);
    if (fleesPlayer) {
      for (let i = 0; i < candidates.length; i++) candidates[i] = OPPOSITE_DIRECTION[candidates[i]];
    }
    for (const c of candidates) {
      if (canStep(w, monster, c)) return c;
    }
    // Classic teeth boxed in turn to face their first choice; on a CC2-engine level they take the last choice, as every actor does
    // (Lexy game.js:1770-1774), and the move is tried in their turn through the plan (the facing).
    if (w.ccRules && candidates.length > 0 && followsCcCadence(monster.type, usesCc2Engine(w.level))) monster.dir = usesCc2Engine(w.level) ? candidates[candidates.length - 1] : candidates[0];
    return null;
  }

  // A classic walker or blob on a level made for the classic game uses that game's own generators.
  // CC2 engine: a rover imitating the walker decides as Lexy's walker does (the rover decide_movement calls the emulatee's,
  // tiletypes.js:2986-2995; the walker goes forward, else draws one quarter turn, tiletypes.js:2805-2822), so the classic
  // generator branch is keyed on the imitated definition, not on monster.type.
  const imitatesWalker = monster.type !== CC_WALKER_TYPE && def.id === CC_WALKER_TYPE && usesCc2Engine(w.level) && !w.cc3dPace;
  if (w.ccGenerators !== null && (monster.type === CC_WALKER_TYPE || monster.type === CC_BLOB_TYPE || imitatesWalker)) {
    return chooseClassicRandomDirection(w, monster, w.ccGenerators, imitatesWalker);
  }

  if (def.movementPattern === 'forward_else_random') {
    if (canStep(w, monster, monster.dir)) {
      return monster.dir;
    }
    const turns: RelativeTurn[] = ['LEFT', 'RIGHT', 'BACK'];
    w.rng.shuffle(turns);
    for (const turn of turns) {
      const d = applyRelativeTurn(monster.dir, turn);
      if (canStep(w, monster, d)) return d;
    }
    return null;
  }

  if (def.movementPattern === RANDOM_DRAW_PATTERN) {
    // One draw among the four ways: a blocked draw is a wait, not another try.
    const drawn = ORDERED_DIRECTIONS[w.rng.nextInt(0, ORDERED_DIRECTIONS.length - 1)];
    return canStep(w, monster, drawn) ? drawn : null;
  }

  if (def.movementPattern === FORWARD_ELSE_DRAW_PATTERN) {
    if (canStep(w, monster, monster.dir)) return monster.dir;
    // Blocked ahead: one draw among the four ways, and a blocked draw is a wait.
    const drawn = ORDERED_DIRECTIONS[w.rng.nextInt(0, ORDERED_DIRECTIONS.length - 1)];
    return canStep(w, monster, drawn) ? drawn : null;
  }

  if (def.movementPattern === 'pure_random') {
    const dirs: Direction[] = [...ORDERED_DIRECTIONS];
    w.rng.shuffle(dirs);
    for (const d of dirs) {
      if (canStep(w, monster, d)) return d;
    }
    return null;
  }

  if (w.cc3dPace && (monster.type === 'legs_green' || monster.type === 'legs_red')) return chooseCc3dLegsDirection(w, monster, monster.type);

  const turnOrder = def.turnOrder || ['FORWARD'];
  for (const rel of turnOrder) {
    const candidateDir = applyRelativeTurn(monster.dir, rel);
    // A monster that melts ice spends its step melting the ice block it would otherwise enter.
    if (def.meltsIceOnBumpCc2 === true && usesCc2Engine(w.level)) {
      // CC2 engine (Lexy ice_block.on_after_bumped): a fireball that bumps an ice block melts it, and tries its next way.
      if (meltIceBlockAhead(w, monster, candidateDir, true)) continue;
    } else if (def.meltsIceBlocks === true && meltIceBlockAhead(w, monster, candidateDir, false)) return null;
    if (canStep(w, monster, candidateDir)) {
      return candidateDir;
    }
  }

  // A classic monster boxed in turns to face its last candidate (every classic-rules level, CC2 imports included).
  if (w.ccRules && followsCcCadence(monster.type, usesCc2Engine(w.level)) && turnOrder.length > 0) {
    monster.dir = applyRelativeTurn(monster.dir, turnOrder[turnOrder.length - 1]);
  }
  return null;
}

/** The plate tiles of a converted CC3D level, one per colour, and the turns of CC3D_LEGS_PATTERNS. */
const CC3D_PLATE_PREFIX = 'pressure_plate_';
const CC3D_PLATE_COLORS = ['red', 'green', 'blue', 'yellow'] as const;
const CC3D_LEGS_TURNS = { F: 'FORWARD', R: 'RIGHT', L: 'LEFT', B: 'BACK' } as const;

/**
 * A converted CC3D level: the legs try the ways of the plate under them, as on the CC3D engine (CC3D_LEGS_PATTERNS,
 * cc3dPlayStart.test.ts); '?' is one draw among the four ways, and a blocked draw is a wait.
 */
function chooseCc3dLegsDirection(w: EpoxyWorld, monster: RuntimeEntity, type: 'legs_green' | 'legs_red'): Direction | null {
  const under = w.terrain[monster.y][monster.x];
  const colour = CC3D_PLATE_COLORS.find((c) => under === `${CC3D_PLATE_PREFIX}${c}`) ?? 'none';
  for (const way of CC3D_LEGS_PATTERNS[type][colour]) {
    const dir = way === '?' ? ORDERED_DIRECTIONS[w.rng.nextInt(0, ORDERED_DIRECTIONS.length - 1)] : applyRelativeTurn(monster.dir, CC3D_LEGS_TURNS[way]);
    if (canStep(w, monster, dir)) return dir;
  }
  return null;
}

/**
 * The way of a classic walker or blob. The walker goes straight on while it may and draws only when blocked, one
 * quarter-turn count from its own generator; the blob makes one draw from the main generator on every decision.
 * The monster faces the drawn way and, when that way is blocked, waits there.
 */
function chooseClassicRandomDirection(w: EpoxyWorld, monster: RuntimeEntity, generators: CcGenerators, asWalker = false): Direction | null {
  if (monster.type === CC_WALKER_TYPE || asWalker) {
    if (canStep(w, monster, monster.dir)) return monster.dir;
    monster.dir = drawWalkerTurn(generators, monster.dir);
  } else if (usesCc2Engine(w.level)) {
    monster.dir = drawCc2BlobDirection(generators, w.level.cc2?.blobBehavior ?? CC2_BLOB_BEHAVIOR_DEFAULT);
  } else {
    monster.dir = drawBlobDirection(generators);
  }
  // CC2 engine: the blob's decision makes no collision check (Lexy skip_decision_time_collision_check), so its probe here kills nobody;
  // the step probe of its move still does.
  return canStep(w, monster, monster.dir, !(monster.type === CC_BLOB_TYPE && usesCc2Engine(w.level))) ? monster.dir : null;
}

/**
 * Melts the block of ice in the cell a monster tries to enter: the block is removed and, when the cell is plain floor,
 * the floor becomes what the block melts into (water). Returns whether a block was melted. Only a block at rest melts.
 * CC2 engine: the block melts whatever its motion, only on floor (a no-sign counts as floor; any other terrain leaves the
 * block as it is), and leaves a splash that bars the player.
 */
function meltIceBlockAhead(w: EpoxyWorld, monster: RuntimeEntity, dir: Direction, cc2: boolean): boolean {
  const vec = DIRECTION_VECTORS[dir];
  const nx = monster.x + vec.dx;
  const ny = monster.y + vec.dy;
  if (!isInBounds(w, nx, ny) || isEdgeBlocked(w, monster.x, monster.y, nx, ny, dir)) return false;
  const block = getEntityAt(w, nx, ny);
  // CC3D melts a sliding block too while it rests: between two steps of its slide, or held by a force floor against a wall.
  if (block === undefined || block.kind !== 'block' || (block.isSliding && !cc2 && !(w.cc3dPace && block.cooldownTicks === 0))) return false;
  // CC3D melts a block that rests (remaining 0): one still taking its pushed step (arrivalTicks) is not melted yet.
  if (w.cc3dPace && block.arrivalTicks !== undefined) return false;
  const melted = ConfigRegistry.getEntityDef(block.type)?.meltsInFireTo;
  if (melted === undefined) return false;
  const terrainId = w.terrain[ny][nx];
  if (cc2 && !isCc2FloorLike(w, terrainId) && ConfigRegistry.getTile(terrainId).forbiddenItem === undefined) return false;
  if (cc2 || meltChangesFloor(w, nx, ny)) w.terrain[ny][nx] = melted;
  removeEntity(w, block.uid);
  if (cc2) leaveSplash(w, nx, ny);
  if (cc2 && !w.cc3dPace) (w.cc2IceMelters ??= new Set<number>()).add(monster.uid);
  AudioManager.playSfx('splash');
  return true;
}

/**
 * CC3D: a screamer (adult or baby) chooses its way before the step is refused, so one held on a clone machine or in a closed trap
 * still melts the first resting ice block next to it in its turn order, taken from `from`, and spends its turn doing so (cc3dMonsters
 * chooseMonsterDirection, meltIceAt). Nothing else is done for a held monster; any other level, and any monster that does not melt ice,
 * is left alone.
 */
function meltIceWhileHeld(w: EpoxyWorld, entity: RuntimeEntity, from: Direction): void {
  if (!w.cc3dPace || entity.kind !== 'monster') return;
  const def = ConfigRegistry.getEntityDef(entity.type);
  if (def?.meltsIceBlocks !== true) return;
  for (const rel of def.turnOrder || ['FORWARD']) {
    const dir = applyRelativeTurn(from, rel);
    if (meltIceBlockAhead(w, entity, dir, false)) return;
  }
}

/**
 * The step of a phasing monster: straight ahead, else turned round once, else none. Turning round changes the
 * facing only when the step is taken, so a monster blocked both ways stays as it is.
 */
function chooseWispDirection(w: EpoxyWorld, monster: RuntimeEntity): Direction | null {
  if (canWispEnter(w, monster, monster.dir)) return monster.dir;
  const back = OPPOSITE_DIRECTION[monster.dir];
  return canWispEnter(w, monster, back) ? back : null;
}

/**
 * Whether a phasing monster may step one cell in `dir`: inside the map, past the cell edges (a thin wall still
 * stops it) and with no entity in the cell. The tile of the cell and any item on it do not matter.
 */
export function canWispEnter(w: EpoxyWorld, monster: RuntimeEntity, dir: Direction): boolean {
  const vec = DIRECTION_VECTORS[dir];
  const nx = monster.x + vec.dx;
  const ny = monster.y + vec.dy;
  if (!isInBounds(w, nx, ny)) return false;
  if (isEdgeBlocked(w, monster.x, monster.y, nx, ny, dir)) return false;
  // A helmeted player's cell is refused to every monster arrival, a wisp's included: it turns round as at a wall.
  if (shieldedPlayerAt(w, nx, ny)) return false;
  return getEntityAt(w, nx, ny) === undefined;
}

/**
 * Whether a canopy stops a step (CC2 canopy): a bug or a rover cannot enter a cell under a canopy, and a blob does not
 * step from one canopy to another. Lexy's Labyrinth (tiletypes.js, canopy): blocks_collision bug | rover, and
 * blocks() refuses a blob that moves between two canopies.
 */
function canopyStopsStep(w: EpoxyWorld, def: EntityDefinition | undefined, fromX: number, fromY: number, toX: number, toY: number): boolean {
  if (w.edgeMask === null || def === undefined) return false;
  const width = mapWidth(w);
  const intoCanopy = cellHasCanopy(w.edgeMask, width, toX, toY);
  if (!intoCanopy) return false;
  if (def.blockedByCanopy === true) return true;
  return def.blockedBetweenCanopies === true && cellHasCanopy(w.edgeMask, width, fromX, fromY);
}

/** A step the monster takes on its own: a block in the way counts as free when the monster pushes and the push would succeed. */
function canStep(w: EpoxyWorld, monster: RuntimeEntity, wanted: Direction, killCell = true): boolean {
  // CC3D: a monster never chooses a cell that holds a shot; a forced step into one (killCell false for its probes) still kills.
  if (killCell && w.cc3dPace && w.shots.length > 0) {
    const vec = DIRECTION_VECTORS[wanted];
    if (shotAt(w, monster.x + vec.dx, monster.y + vec.dy)) return false;
  }
  // CC2 engine: a monster that considers stepping onto a block splash erases it (Lexy: any non-player actor). On CC2 pace it must be
  // able to leave its own cell first (Lexy check_movement runs can_actor_leave_cell before can_actor_enter_cell: thin walls, closed
  // traps, track redirect) and no canopy may stop the entry (the canopy layer comes before the actor layer holding the splash).
  if (usesCc2Engine(w.level) && w.blockSplashes.size > 0) {
    if (w.cc3dPace) {
      const vec = DIRECTION_VECTORS[wanted];
      eraseSplash(w, monster.x + vec.dx, monster.y + vec.dy);
    } else {
      const def = ConfigRegistry.getEntityDef(monster.type);
      const splashDir = def?.ignoresFloorEffects === true ? wanted : railRedirect(w, monster.x, monster.y, wanted, 'walker');
      const vec = DIRECTION_VECTORS[splashDir];
      const nx = monster.x + vec.dx;
      const ny = monster.y + vec.dy;
      const left = isInBounds(w, nx, ny)
        && (def?.ignoresCellEdges === true || !isEdgeBlocked(w, monster.x, monster.y, nx, ny, splashDir))
        && !(def?.ignoresFloorEffects !== true && isCellClosedTrap(w, monster.x, monster.y))
        && !canopyStopsStep(w, def, monster.x, monster.y, nx, ny);
      if (left) eraseSplash(w, nx, ny);
    }
  }
  // CC2 engine: a rolling ball bumped by the probe blows up with the actor that probed it (the entry test below does not do this).
  // Lexy tests the canopy, thin wall, item and terrain layers before the actor layer: a ball is bumped only once those admit the monster.
  if (!canMonsterEnter(w, monster, wanted, true, true, true)) return false;
  bumpRollingBall(w, monster, wanted);
  if (!isListed(w, monster)) return false;
  if (!canMonsterEnter(w, monster, wanted, false, true, true)) return false;
  if (hookHeldBack(w, monster, wanted)) return false;
  return !killCell || !cc2KillCellRefuses(w, monster, wanted);
}

/** What a try of the pre-pass came to: the way is open, it is refused, the monster is gone, or the player died. */
export type MonsterTry = 'open' | 'refused' | 'gone' | 'dead';

/**
 * One try of a monster's forced step in a frame of the pre-pass. What it runs into is bumped as in the main pass: an ice block on
 * plain floor melts ahead of a fireball (Lexy ice_block.on_after_bumped, tiletypes.js:1386-1395), a rolling ball blows up with the
 * monster (on_bumped, 3235-3239), and a rolling ball blows up with the actor in its way (on_blocked, 3240-3252).
 */
export function tryMonsterWay(ctx: EpoxyContext, monster: RuntimeEntity, dir: Direction): MonsterTry {
  const w = ctx.world;
  const def = ConfigRegistry.getEntityDef(monster.type);
  if (def?.meltsIceOnBumpCc2 === true && meltIceBlockAhead(w, monster, dir, true)) return 'refused';
  if (isRollingBallDef(def)) {
    if (!checkBallWay(ctx, monster, dir)) return 'dead';
    if (!isListed(w, monster)) return 'gone';
  }
  // A monster that pushes does not shove a block in the pre-pass: a block in the way refuses the try.
  const open = canStep(w, monster, dir, false) && canMonsterEnter(w, monster, dir);
  if (!isListed(w, monster)) return 'gone';
  return open ? 'open' : 'refused';
}

/**
 * CC2 engine: a monster holding the hook cannot step away from an actor behind it that is still in motion (Lexy check_movement,
 * legacy hooking: the hooked actor's movement cooldown refuses the step, at the decision and at the move).
 */
function hookHeldBack(w: EpoxyWorld, monster: RuntimeEntity, wanted: Direction): boolean {
  if (!usesCc2Engine(w.level) || w.cc3dPace || !bootsPullBlocks(monster.heldTools ?? [])) return false;
  const vec = DIRECTION_VECTORS[wanted];
  const bx = monster.x - vec.dx;
  const by = monster.y - vec.dy;
  // A player behind still walking his step holds it back too (Lexy get_actor finds any actor, the player included).
  const player = playerAtCell(w, bx, by);
  if (player !== undefined && player.alive && player.moveCooldown > 0) return true;
  const behind = getEntityAt(w, bx, by);
  return behind !== undefined && (behind.kind === 'block' || behind.kind === 'monster') && !actorAtRest(behind);
}

/**
 * CC2 engine: a monster that so much as considers a step into a real player's cell kills that player during its decision, and the player
 * still blocks it, so it tries its next way or stays (Lexy game.js 1840-1880, _check_for_player_death). Returns true when the step is
 * refused: a player (alive, dead or already killed this pass) stands there. The living player without a helmet or a ward is recorded in
 * `cc2ProbeKills`; the kill itself comes when the pass ends (see applyProbeKills). A ward absorbs the contact, so its player's cell stays
 * open and the arrival handles it; a rolling ball keeps the step-in kill. Only inside the entity pass, and not for the out-of-turn steps of
 * the frame pre-pass (cc2PrePassStepFrame is set there), which keep the step-in kill.
 */
function cc2KillCellRefuses(w: EpoxyWorld, monster: RuntimeEntity, wanted: Direction): boolean {
  if (!w.ccPassOpen || !usesCc2Engine(w.level) || w.cc3dPace || w.cc2PrePassStepFrame !== undefined) return false;
  const def = ConfigRegistry.getEntityDef(monster.type);
  if (def?.killsShieldedPlayer === true) return false;
  const dir = def?.ignoresFloorEffects === true ? wanted : railRedirect(w, monster.x, monster.y, wanted, 'walker');
  const vec = DIRECTION_VECTORS[dir];
  const nx = monster.x + vec.dx;
  const ny = monster.y + vec.dy;
  const standing = playersOf(w).find((p) => p.exited !== true && p.x === nx && p.y === ny);
  if (standing === undefined) return false;
  if (!standing.alive || w.cc2ProbeKills?.includes(standing) === true) return true;
  if (shieldedFromContact(standing) || wardBootsHeld(standing.boots) !== undefined) return false;
  (w.cc2ProbeKills ??= []).push(standing);
  return true;
}

/** CC2 engine: whether a monster's probe has already killed this player in the running pass (he takes no turn until the pass ends). */
function isProbeKilled(w: EpoxyWorld, p: PlayerState): boolean {
  return w.cc2ProbeKills?.includes(p) === true;
}

/**
 * CC2 engine: kills the players the monsters' probes doomed in this pass, once the whole monster pass has run so the kill does not cut it
 * short (a dead player ends the pass at once). Clears the list. Returns false when a player died.
 * Known gap: when one player is doomed and another reaches the exit later in the same pass, Epoxy honours the exit where Lexy has already failed the level.
 */
function applyProbeKills(ctx: EpoxyContext): boolean {
  const w = ctx.world;
  const doomed = w.cc2ProbeKills;
  delete w.cc2ProbeKills;
  if (doomed === undefined) return true;
  for (const p of doomed) {
    if (!p.alive || p.exited === true || w.levelCompleted) continue;
    killPlayerAt(ctx, p, 'hud.messages.death_monster', 'death');
    return false;
  }
  return true;
}

/**
 * Whether the monster may step one cell in `dir`: inside the map, past the cell edges, onto a tile it can
 * enter (or one its definition passes) with no item but a bomb and no entity. `ignoreOccupant` leaves the
 * entity check to the caller, which pushes the block in the way (a steered puppet). `mayPush` lets a monster
 * that pushes blocks (the CC2 rover) count a block it could push away as no obstacle. `choosing` is the probe a monster
 * makes when it picks its way: it takes a tile that monsters reveal (an appearing wall) for open floor, as CC3D does.
 * `pastLitDynamite` skips the lit dynamite test alone: the rolling ball judges that actor itself, after the terrain.
 */
export function canMonsterEnter(
  w: EpoxyWorld,
  monster: RuntimeEntity,
  wanted: Direction,
  ignoreOccupant = false,
  mayPush = false,
  choosing = false,
  pastLitDynamite = false
): boolean {
  // On a track cell the step is judged where it would really go: turned onto the track, as the move itself will be.
  const dir =
    ConfigRegistry.getEntityDef(monster.type)?.ignoresFloorEffects === true
      ? wanted
      : railRedirect(w, monster.x, monster.y, wanted, 'walker');
  const vec = DIRECTION_VECTORS[dir];
  const nx = monster.x + vec.dx;
  const ny = monster.y + vec.dy;
  if (!isInBounds(w, nx, ny)) return false;
  const def = ConfigRegistry.getEntityDef(monster.type);
  if (def?.ignoresCellEdges !== true && isEdgeBlocked(w, monster.x, monster.y, nx, ny, dir)) return false;
  if (canopyStopsStep(w, def, monster.x, monster.y, nx, ny)) return false;
  // CC2 engine: the cell a player is stepping into (a socket or door he opens on arrival) stays as it was for the monsters until
  // his step ends; a ghost, which passes solid tiles, is not held (Lexy tiletypes.js:43-45, 3510-3517).
  if (def?.passesSolidTiles !== true && usesCc2Engine(w.level) && isPlayerOpening(w, nx, ny)) return false;

  // CC2 engine: a monster holding the steel foil that probes a wall turns it to steel, as the player does (Lexy wall.on_bumped fires in
  // the decision, move and teleport checks, game.js:1765, 2166, 2439; tiletypes.js:393-400). The terrain is read after the bump.
  if (usesCc2Engine(w.level) && !w.cc3dPace && monster.heldTools !== undefined) foilBumpedWall(w, nx, ny, monster.heldTools);
  // A converted CC3D level: a bomb lying on top of the cell is all a monster reads there (holdsCc3dBomb).
  const destTileId = holdsCc3dBomb(w, nx, ny) ? FLOOR_TILE_ID : w.terrain[ny][nx];
  const destTile = ConfigRegistry.getTile(destTileId);
  // CC2 engine: a hint bars every monster but the ghost, the rover, the rolling ball and the mirrors (Lexy hint blocks_collision
  // holds block_cc1 and monster_typical, which those lack).
  if (destTile.showsHint === true && def?.passesCc2Hints !== true && usesCc2Engine(w.level)) return false;
  // Classic CC1 import (frozen Lynx engine, tileRules hint): the hint admits Chip only, so every monster is barred from it.
  if (destTile.showsHint === true && isClassicCc1(w)) return false;
  // CC2 engine: lit dynamite is an actor that bars every other actor, monsters included (Lexy dynamite_lit blocks_collision all).
  const destItemId = w.items[ny][nx];
  if (!pastLitDynamite && destItemId !== null && usesCc2Engine(w.level) && ConfigRegistry.getTile(destItemId).cc2Dynamite === true && isLitChargeItem(destItemId)) return false;
  // CC2 engine: a ghost is barred from the cells the import lists (custom floors and walls, Lexy blocks_collision ghost); a blast
  // that turns one to floor removes it from the set.
  if (def?.passesSolidTiles === true && usesCc2Engine(w.level) && w.ghostBar?.has(ny * mapWidth(w) + nx) === true) return false;

  // A monster that walks through solid tiles (a ghost) is stopped only by the tiles and hazards its definition names.
  const passesSolid =
    def?.passesSolidTiles === true &&
    def.blockedByTiles?.includes(destTileId) !== true &&
    (destTile.hazard === undefined ||
      def.blockedByHazards?.includes(destTile.hazard) !== true ||
      (usesCc2Engine(w.level) && heldToolProtects(monster, destTile)));
  if (def?.passesSolidTiles === true && !passesSolid) return false;

  // passesTiles lets a monster enter a tile it otherwise could not (undefined for every monster that exists today).
  // A socket is passed only once no chip is missing (it is a wall until then, for the rover as for anyone).
  const passesTile =
    (def?.passesTiles?.includes(destTileId) === true && !(def.passesTilesNotCc2?.includes(destTileId) === true && usesCc2Engine(w.level) && !w.cc3dPace)) ||
    entersBarredTile(w, def, destTileId) ||
    (def?.entersTurtles === true && destTileId === TURTLE_TILE_ID) ||
    // A door whose key the monster holds lets it in (a rolling ball that took the key).
    holdsKeyOf(monster, destTile);
  // CC2 engine: an empty clone machine bars only the real player, the dirt block and the typical monsters (Lexy cloner blocks_collision,
  // tiletypes.js:1693; monster_typical, defs.js:104-107): a rolling ball or a rover is outside that set, enters it and becomes its template.
  const clonerOpen =
    destTile.isCloneMachine === true && usesCc2Engine(w.level) && !w.cc3dPace && (isRollingBallDef(def) || def?.movementPattern === EMULATE_CYCLE_PATTERN);
  // A tile that bars some monsters (the CC2 turtle bars fireballs) refuses the ones it lists, and a ghost its own list.
  if (destTile.barsMonsters?.includes(monster.type) === true) return false;
  // A tile that admits only some monsters (the CC2 pop-up wall) refuses the others, whatever else lets them in.
  if (destTile.admitsMonsters !== undefined && !destTile.admitsMonsters.includes(monster.type)) return false;
  // An appearing wall that monsters reveal looks like floor to a monster choosing its way: the step is attempted and
  // refused there (see revealOnAttempt), so a probe made for a choice says yes where a plain probe says no.
  if (destTile.revealedByAny === true && !passesSolid && !passesTile) return choosing;
  if (
    !destTile.passableByMonster &&
    !passesTile &&
    !passesSolid &&
    !clonerOpen &&
    !(destTile.hazard === 'fire' && def?.immuneToFire) &&
    !isOpenFishGate(w, destTile)
  ) {
    return false;
  }
  // CC2 engine: only the fire tile blocks a bug (Lexy tiletypes.js 941-952); a lit flame jet has no blocks() and only kills on stand, so a bug may step
  // onto it and burns at the step end (flame_jet_on, tiletypes.js 2155-2170).
  const litCc2JetAdmits = usesCc2Engine(w.level) && !w.cc3dPace && destTile.burnsOccupants === true;
  if (destTile.hazard === 'fire' && def?.avoidsFire && !litCc2JetAdmits) return false;
  // A monster may refuse to step into a hazard it would not survive (the CC3D monsters refuse water, fire and slime).
  if (destTile.hazard !== undefined && def?.refusesHazards?.includes(destTile.hazard) === true) return false;

  const itemId = w.items[ny][nx];
  // Classic CC1 import: red and blue keys admit every monster too (Lynx tileRules.ts OPEN_KEY_IDS); the other items stay barred.
  const keyPasses = itemId !== null && CC2_MONSTER_PASSABLE_KEYS.includes(itemId) && (usesCc2Engine(w.level) || isClassicCc1(w));
  // CC2 engine: an item under an item modifier (a no-sign, forbiddenItem) does not bar collision (Lexy game.js:69-71); the no-sign bars only
  // an actor that holds the forbidden item, a key or a held tool (tiletypes.js:1283-1290; defs.js:118-125). gift_bow (item_modifier pickup) is not modelled.
  // Gap: a mirror player ignores no-signs.
  const forbidden = itemId !== null ? ConfigRegistry.getTile(itemId).forbiddenItem : undefined;
  if (forbidden !== undefined && usesCc2Engine(w.level) && !w.cc3dPace) {
    if (monster.heldKeys?.includes(forbidden) === true || monster.heldTools?.includes(forbidden) === true) return false;
  }
  // CC2 engine: a no-sign imported on the terrain layer (a forbidden item over a tool) bars a monster holding that tool as well (a ghost that took flippers).
  if (destTile.forbiddenItem !== undefined && usesCc2Engine(w.level) && !w.cc3dPace) {
    if (monster.heldKeys?.includes(destTile.forbiddenItem) === true || monster.heldTools?.includes(destTile.forbiddenItem) === true) return false;
  }
  // The empty no-sign names no item, so it bars nobody and, like the others, does not stop a monster as an ordinary item does.
  const signPasses = (forbidden !== undefined || itemId === NO_SIGN_EMPTY_ID) && usesCc2Engine(w.level) && !w.cc3dPace;
  // CC2 engine: a mirror player is a player to the items (Lexy doppelganger item_pickup_priority player), so an item never bars it,
  // on the exit of a teleporter as on its own steps (enterAhead).
  const mirrorPasses = def?.mirrorsCharacter !== undefined && usesCc2Engine(w.level) && !w.cc3dPace;
  if (!keyPasses && !signPasses && !mirrorPasses && def?.passesItems !== true && itemId && ConfigRegistry.getTile(itemId).hazard !== 'bomb' && !isLitChargeItem(itemId)) {
    return false;
  }

  // A player in a helmet is not hurt by a monster, so the monster is simply stopped at the player's cell (a rolling ball is no such monster).
  if (def?.killsShieldedPlayer !== true && shieldedPlayerAt(w, nx, ny)) return false;
  if (pulledIntoPlayer(w, monster, nx, ny)) return false;

  if (ignoreOccupant) return true;
  const occupant = getEntityAt(w, nx, ny);
  if (occupant === undefined) return true;
  // CC2 engine: a teleport exit probe (a copy of the monster on the candidate pad) does not bump into the monster itself, still on the pad
  // it entered: the exit back into that cell is open (Lexy attempt_teleport check_movement, game.js:2439).
  if (usesCc2Engine(w.level) && !w.cc3dPace && occupant.uid === monster.uid) return true;
  // A monster that pushes (the CC2 rover) enters the cell of a block it could push out of the way, never onto a live player.
  return mayPush && def?.pushesBlocks === true && occupant.kind === 'block' && canPushBlock(w, occupant, dir, monsterChainsPush(w), true);
}

/** Whether a monster that picks things up (a ghost, a rover) takes this item: the keys but the red one, and the tools. */
export function monsterPicksUp(itemId: string): boolean {
  const item = ConfigRegistry.getTile(itemId);
  return (
    item.collectible !== undefined &&
    MONSTER_PICKUP_COLLECTIBLES.includes(item.collectible) &&
    item.colorKey !== MONSTER_IGNORED_KEY_COLOR
  );
}

/** Whether a CC2 rolling ball takes this item as it rolls over it: what a picking monster takes, and the score bonuses flagged for it. */
export function rollingBallPicksUp(itemId: string): boolean {
  return monsterPicksUp(itemId) || ConfigRegistry.getTile(itemId).takenByNormalPickupCc2 === true;
}

/**
 * Whether a monster of this definition walks onto the barred tile `tileId`: the tiles its definition names, and on a level played by
 * the CC2 engine (never the CC3D pace) the CC2 list too (the rover is outside Lexy's monster_typical collision set, defs.js:104-107,
 * so CC2 dirt, the tool thief and the blue fake wall bar it only through blocks_collision: dirt tiletypes.js:822-849, thief_tools
 * 1236-1250, fake_floor 542-560 (its on_bumped reveal), the rover's own collision mask 2972-2977). A socket is passed only once no chip is missing. One helper serves the entry test and the opening of the tile.
 */
function entersBarredTile(w: EpoxyWorld, def: EntityDefinition | undefined, tileId: string): boolean {
  return listsBarredTile(w, def, tileId) && !(ConfigRegistry.getTile(tileId).requiresAllChips === true && w.chipsRemaining > 0);
}

/** Whether the definition names the barred tile for this level: entersBarredTiles, plus entersBarredTilesCc2 on the CC2 engine. */
function listsBarredTile(w: EpoxyWorld, def: EntityDefinition | undefined, tileId: string): boolean {
  return def?.entersBarredTiles?.includes(tileId) === true ||
    (def?.entersBarredTilesCc2?.includes(tileId) === true && usesCc2Engine(w.level) && !w.cc3dPace);
}

/**
 * A monster that enters a tile that bars the others (the CC2 rover on dirt or a socket) opens it as it arrives: dirt is
 * packed down, a socket opens once no chip is missing. A tile no entersBarredTiles entry names is left alone.
 */
function openPassedTile(w: EpoxyWorld, def: EntityDefinition | undefined, x: number, y: number): void {
  const tileId = w.terrain[y][x];
  if (!listsBarredTile(w, def, tileId)) return;
  const tile = ConfigRegistry.getTile(tileId);
  const opened = tile.transformsToOnStep ?? (tile.requiresAllChips === true && w.chipsRemaining <= 0 ? (tile.transformsToOnUnlock ?? FLOOR_TILE_ID) : undefined);
  if (opened === undefined) return;
  w.terrain[y][x] = takeRevealedTerrain(w, x, y) ?? opened;
  w.beamDirty = true;
  if (tile.requiresAllChips === true) AudioManager.playSfx('socket');
}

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
import { AudioManager } from '../../audio/AudioManager';
import { ROLLING_BALL_PATTERN, STONE_DEATH_REASON_KEY } from '../coreConstants';
import type { Direction, EntityDefinition, PlayerState, RuntimeEntity } from '../types';
import { usesCc2Engine } from './ccRules';
import { leaveBlockSplash } from './epoxyBlocks';
import { isLitChargeItem } from './epoxyCharges';
import { canMonsterEnter, stepClassicMonsterOutOfTurn } from './epoxyMonsters';
import { railRedirect } from './epoxyRailsCc2';
import { actorAtRest, isHeldSignalButton, toggleHeldButton } from './epoxySignals';
import { type EpoxyContext, type EpoxyWorld, getEntityAt, killPlayerAt, playerAtCell, removeEntity } from './epoxyWorld';
import { firstEntityAt } from './epoxyEntityIndex';

/** Sound of a ball blowing up, and of the actor it kills. */
const BALL_BLAST_SFX = 'bomb';

/** A lit dynamite in the way of a ball: where it lies. */
interface LitDynamiteBlocker {
  readonly x: number;
  readonly y: number;
}

/** What stops a rolling ball: an actor (a block, a monster, a player or a lit dynamite) it kills as it blows up, or the terrain. */
type BallBlocker = { entity: RuntimeEntity } | { player: PlayerState } | { dynamite: LitDynamiteBlocker } | 'terrain';

/** The id of the actor an item becomes when a player sets it down on a CC2-engine level (the dropsAsActorCc2 of its tile), or undefined for an item that stays an item. */
export function droppedActorId(itemId: string): string | undefined {
  return ConfigRegistry.getTile(itemId).dropsAsActorCc2;
}

/** True for the definition of the CC2 rolling ball. */
export function isRollingBallDef(def: EntityDefinition | undefined): boolean {
  return def?.movementPattern === ROLLING_BALL_PATTERN;
}

/** True for a rolling ball entity. */
export function isRollingBall(entity: RuntimeEntity): boolean {
  return isRollingBallDef(ConfigRegistry.getEntityDef(entity.type));
}

/** An actor removed in place from a button that an actor holds down leaves it held: no release runs (Lexy transmutes it, no on_depart). */
function keepHeldButton(w: EpoxyWorld, x: number, y: number, gone: RuntimeEntity): void {
  const tile = ConfigRegistry.getTile(w.terrain[y]?.[x]);
  // CC2 engine: an orange button reads an actor at rest only, so one removed mid-step never triggered its on_arrive (nothing to keep).
  if (usesCc2Engine(w.level) && !w.cc3dPace && tile.pressedByAnyActor === true && !actorAtRest(gone)) return;
  if (isHeldSignalButton(tile)) toggleHeldButton(w, x, y);
}

/** What the ball would run into trying to roll from its cell toward `dir`, or null when the way is free. */
function ballBlocker(w: EpoxyWorld, ball: RuntimeEntity, dir: Direction): BallBlocker | null {
  // The same probe a step makes (a track turns it, an appearing wall looks like floor); the occupants are judged here. A lit
  // dynamite bars the probe like any actor, but the ball judges it below, after the terrain: Lexy checks the walls first
  // (game.js 486), so behind a thin wall or on a closed pop-up wall only the ball blows up.
  if (!canMonsterEnter(w, ball, dir, true, false, true, litDynamiteIsJudgedHere(w))) return 'terrain';
  const vec = DIRECTION_VECTORS[railRedirect(w, ball.x, ball.y, dir, 'walker')];
  const nx = ball.x + vec.dx;
  const ny = ball.y + vec.dy;
  const player = playerAtCell(w, nx, ny);
  if (player !== undefined) return { player };
  const entity = getEntityAt(w, nx, ny);
  if (entity !== undefined) return { entity };
  return litDynamiteIsJudgedHere(w) && isLitCc2Dynamite(w.items[ny][nx]) ? { dynamite: { x: nx, y: ny } } : null;
}

/** True when a lit dynamite is an actor the ball kills: on the CC2 engine, never at the CC3D pace. */
function litDynamiteIsJudgedHere(w: EpoxyWorld): boolean {
  return usesCc2Engine(w.level) && !w.cc3dPace;
}

/** True for the item of a lit CC2 dynamite (a lit blast charge of the other engines is no actor). */
function isLitCc2Dynamite(itemId: string | null | undefined): boolean {
  return itemId !== null && itemId !== undefined && isLitChargeItem(itemId) && ConfigRegistry.getTile(itemId).cc2Dynamite === true;
}

/**
 * Kills the lit dynamite a ball ran into (Lexy rolling_ball.on_blocked, tiletypes.js 3239-3245): it is gone with its fuse and no
 * blast, and its cell holds an explosion that bars the player. The score is unchanged and no button is kept: the dynamite holds none.
 */
function killLitDynamite(ctx: EpoxyContext, spot: LitDynamiteBlocker): void {
  const w = ctx.world;
  w.items[spot.y][spot.x] = null;
  w.litCharges = w.litCharges.filter((charge) => charge.x !== spot.x || charge.y !== spot.y);
  w.beamDirty = true;
  ctx.emitVisual('explosion', spot.x, spot.y);
  leaveBlockSplash(w, spot.x, spot.y, true);
}

/**
 * Blows the ball up where it stands: it is gone, and its cell holds a blast that bars the player. A ball spent at the very
 * moment it is set down (`atLaunch`) leaves a harmless blast and no press on the button of the player's cell under it; any
 * other ball leaves a button it held down held.
 */
export function explodeRollingBall(ctx: EpoxyContext, ball: RuntimeEntity, atLaunch = false): void {
  const w = ctx.world;
  removeEntity(w, ball.uid);
  w.beamDirty = true;
  AudioManager.playSfx(BALL_BLAST_SFX);
  ctx.emitVisual('explosion', ball.x, ball.y);
  if (!atLaunch) {
    leaveBlockSplash(w, ball.x, ball.y, true);
    keepHeldButton(w, ball.x, ball.y, ball);
  }
}

/** Kills what stopped the ball (a helmet does not protect a player), then blows the ball up. Returns false when a player died. */
function settleBlocked(ctx: EpoxyContext, ball: RuntimeEntity, blocker: BallBlocker, atLaunch: boolean): boolean {
  const w = ctx.world;
  if (blocker !== 'terrain') {
    if ('player' in blocker) {
      killPlayerAt(ctx, blocker.player, STONE_DEATH_REASON_KEY, BALL_BLAST_SFX);
    } else if ('dynamite' in blocker) {
      killLitDynamite(ctx, blocker.dynamite);
    } else {
      const victim = blocker.entity;
      removeEntity(w, victim.uid);
      w.beamDirty = true;
      ctx.emitVisual('explosion', victim.x, victim.y);
      leaveBlockSplash(w, victim.x, victim.y, true);
      keepHeldButton(w, victim.x, victim.y, victim);
    }
  }
  explodeRollingBall(ctx, ball, atLaunch);
  return w.player.alive;
}

/**
 * A ball that does not blow up on terrain (Lexy rolling_ball.on_blocked): one that slides (on ice or a force floor), one a
 * teleporter sent to its pad (its forced exit step) and one being released from a clone machine. It is only stopped there.
 */
function sparedAgainstTerrain(w: EpoxyWorld, ball: RuntimeEntity): boolean {
  const here = ConfigRegistry.getTile(w.terrain[ball.y]?.[ball.x]);
  return here.slideType !== undefined || ball.teleportExit !== undefined || here.isCloneMachine === true;
}

/** True when the cell the ball stands on slides it (ice or a force floor). */
function onSlidingFloor(w: EpoxyWorld, ball: RuntimeEntity): boolean {
  return ConfigRegistry.getTile(w.terrain[ball.y]?.[ball.x]).slideType !== undefined;
}

/**
 * The rolling ball's own check of the way it is about to roll (Lexy rolling_ball.on_blocked): an actor in the way is killed and the
 * ball blows up, also while it slides; terrain in the way blows it up unless it slides (on ice or a force floor it only bounces
 * or stops). Called at its decision and again when its step is tried. Returns false when the player was killed.
 */
export function checkBallWay(ctx: EpoxyContext, ball: RuntimeEntity, dir: Direction): boolean {
  const w = ctx.world;
  const blocker = ballBlocker(w, ball, dir);
  if (blocker === null) return true;
  if (blocker === 'terrain' && sparedAgainstTerrain(w, ball)) return true;
  return settleBlocked(ctx, ball, blocker, false);
}

/**
 * The rolling ball's on_bumped (Lexy tiletypes.js rolling_ball): an actor whose decision (or step) probes the cell of a ball, in
 * whichever way it was only trying, blows up with it. Called by the probe of a monster that picks its way, not by the entry test.
 * Only the entities are touched (no visual): the probing monster is gone from the list afterwards.
 */
export function bumpRollingBall(w: EpoxyWorld, monster: RuntimeEntity, wanted: Direction): void {
  if (!usesCc2Engine(w.level)) return;
  const moved = ConfigRegistry.getEntityDef(monster.type)?.ignoresFloorEffects === true ? wanted : railRedirect(w, monster.x, monster.y, wanted, 'walker');
  const vec = DIRECTION_VECTORS[moved];
  const nx = monster.x + vec.dx;
  const ny = monster.y + vec.dy;
  const ball = firstEntityAt(w, nx, ny, (e) => e.uid !== monster.uid && isRollingBall(e));
  if (ball === undefined) return;
  removeEntity(w, monster.uid);
  removeEntity(w, ball.uid);
  w.beamDirty = true;
  AudioManager.playSfx(BALL_BLAST_SFX);
  for (const spent of [monster, ball]) {
    leaveBlockSplash(w, spent.x, spent.y, true);
    keepHeldButton(w, spent.x, spent.y, spent);
  }
}

/**
 * The CC2 bowling ball as an actor: the `rolling_ball` monster a player sets down on a CC2-engine level. It is added at the end
 * of the entity list and leaves the cell it was set down in at once, into the cell the player faces, by the step of any
 * monster (a track, ice or a force floor does not turn this first step). A ball that cannot enter that cell is spent: an actor
 * there is killed and the ball blows up. `itemId` is the item set down (the actor is the one its tile names). Returns true when
 * the ball was set down (it may be spent at once), false when this level does not play the item as an actor.
 */
export function launchRollingBall(ctx: EpoxyContext, x: number, y: number, dir: Direction, itemId: string, fromDrop = false): boolean {
  const w = ctx.world;
  const actorId = droppedActorId(itemId);
  if (!usesCc2Engine(w.level) || actorId === undefined) return false;
  // A uid removed earlier in this pass (or before an undo) must not make the new ball look removed.
  w.removedUids.clear();
  const ball: RuntimeEntity = { uid: w.nextEntityUid++, type: actorId, kind: 'monster', x, y, dir, cooldownTicks: 0, isSliding: false };
  w.entities.push(ball);
  const blocker = ballBlocker(w, ball, dir);
  if (blocker !== null) {
    if (blocker === 'terrain' && onSlidingFloor(w, ball)) {
      // Set down on a sliding floor against terrain it does not blow up on, it cannot leave: it is erased, with no sound and no blast (Lexy game.js drop_item).
      removeEntity(w, ball.uid);
      w.beamDirty = true;
      return true;
    }
    settleBlocked(ctx, ball, blocker, true);
    return true;
  }
  // The first step is taken out of turn, toward the way faced whatever the floor of the cell says.
  w.ccPlans.set(ball.uid, dir);
  // A ball set down by a drop that rolls onto a teleporter goes through when its first step ends (Lexy step_on_cell at the step end),
  // although the drop is played outside the tick flag.
  if (fromDrop) w.cc2BallLaunchUid = ball.uid;
  try {
    stepClassicMonsterOutOfTurn(ctx, ball);
  } finally {
    delete w.cc2BallLaunchUid;
  }
  w.ccPlans.delete(ball.uid);
  // A drop played before the tick on a level without actor order is counted down by that tick's pass, one count more than Lexy's
  // frame-2 drop: the ball and its queued arrivals wait one more tick.
  if (fromDrop && w.cc2ActorOrder !== true && !w.inTick && ball.cooldownTicks > 0 && w.entities.includes(ball)) {
    ball.cooldownTicks += 1;
    // A green pad teleport keeps its due: it is timed from the step end, not from the countdown.
    for (const a of w.ccArrivals) if (a.uid === ball.uid && a.greenPad !== true) a.due += 1;
  }
  // No extra cooldown tick, unlike a monster ejected from a trap (which keeps its +1): the ball is dropped inside the player's
  // frame-2 action, after the pass that counts the actors already down, so on actor order it ends its first step 4 ticks after the drop, not 5
  // (Lexy game.js:1594-1598 drop at the frame-2 decision, 2519-2580 the out-of-turn step, 2218-2242 the frame count). The oldest tool
  // pushed off a full belt by a pickup lands here too (setDownPushedOutTool): attempt_take places it in the player's own turn through the
  // same _place_dropped_item (game.js:3221-3280), so it keeps no +1 either.
  return true;
}

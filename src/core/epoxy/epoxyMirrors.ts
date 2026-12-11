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
 * The mirror players of Chip's Challenge 2 (mirror Chip and mirror Melinda).
 *
 * A mirror copies the move the player attempts, even a blocked one, but only while the player is the character it
 * mirrors (Lexy's Labyrinth: the doppelganger decides `level.player1_move` or `level.player2_move`, whichever the real
 * player left, in js/tiletypes.js `doppelganger1` and `doppelganger2`, set by `remember_player_move` in js/game.js).
 * It obeys the terrain rules of its character, not a monster's: it opens the doors of its own key colour without
 * using the key up (on the CC2 engine only with a key it picked up), is stopped by what stops that character (dirt and gravel for Melinda without boots, a sign for
 * the other character), pushes blocks, takes the items lying on its way, presses the buttons it steps on and dies in
 * water, fire and bombs. Chip's mirror slides on ice; Melinda's does not. It kills the player on contact, whoever
 * moves into the other, and its own death does not end the level.
 *
 * On a level played by the CC2 engine the mirrors are actors of their own (Lexy tiletypes.js doppelganger1 and doppelganger2):
 * they walk a step every four ticks (two onto ice or a force floor), read the move the player last decided (game.js
 * remember_player_move: a blocked try too, cleared when his step ends or when he decides nothing), press buttons when their
 * step ends and are pushed out of a trap forward when it opens (tiletypes.js trap add_press). They keep what they pick up
 * like any actor (game.js attempt_take: up to four tools, every key) and open a door only with a key they hold. Which tick's decision a mirror
 * reads follows the order the source lists the actors in (the player among them). Native Epoxy levels keep the copy of each
 * input.
 */

import { padHoldsExit, placeEntity, pulledIntoPlayer } from './epoxyWorld';
import { ConfigRegistry } from '../../config/ConfigRegistry';
import { DIRECTION_VECTORS, ORDERED_DIRECTIONS } from '../../config/constants';
import { CC2_BLOCK_WALK_STEP_PASSES, CC2_MIRROR_SLIDE_COOLDOWN_TICKS, CC2_MIRROR_WALK_COOLDOWN_TICKS, DEFAULT_PLAYER_CHARACTER, FLOOR_TILE_ID, MELINDA_CHARACTER, OPPOSITE_DIRECTION, RAILROAD_SIGN_ITEM_ID } from '../coreConstants';
import { Cc2MirrorMove, Direction, EntityDefinition, PlayerCharacter, PlayerState, RuntimeEntity, TileDefinition } from '../types';
import { attemptPushBlock, canBeShoved, isBlockHeldOnPad, pushVerdict, PUSH_VERDICT_QUEUE, PUSH_VERDICT_REFUSE, queueOnHeldBlock } from './epoxyBlocks';
import { isLitChargeItem } from './epoxyCharges';
import { forceCycleArrival } from './epoxyForceCycle';
import { railRedirect } from './epoxyRailsCc2';
import { usesCc2Engine } from './ccRules';
import { bootsPullBlocks } from '../RulesetFeatures';
import { actorAtRest } from './epoxySignals';
import { mirrorTakesItem, resolveMonsterArrival } from './epoxyMonsters';
import { shieldedPlayerAt } from './epoxyWard';
import { leaveSwivel } from './epoxySwivels';
import { currentEntityPass, EpoxyContext, EpoxyWorld, getEntityAt, isCellClosedTrap, isEdgeBlocked, isInBounds, isOpenFishGate, leaveCell, mapWidth, playerAtCell, playerCharacterOf, revealedTerrain, shotAt, takeRevealedTerrain, fixedForceWay, forceWayAt } from './epoxyWorld';

/** Extra ticks a mirror waits between two steps of a force floor, on top of the shared slide delay. */
const FORCE_SLIDE_EXTRA_COOLDOWN_TICKS = 1;

/** Item kinds a mirror takes from the floor when it steps on them (chips and bonus flags stay for the player). */
const MIRROR_TAKES_COLLECTIBLES: readonly string[] = ['key', 'charge', 'gate', 'stone', 'token', 'boot'];

/** The outcome of one step of a mirror. */
type MirrorStep = 'moved' | 'stayed' | 'killed';

/** The definition of a mirror player entity, or undefined for any other entity. */
export function mirrorDefOf(entity: RuntimeEntity): EntityDefinition | undefined {
  if (entity.kind !== 'monster') return undefined;
  const def = ConfigRegistry.getEntityDef(entity.type);
  return def?.mirrorsCharacter !== undefined ? def : undefined;
}

/** Whether the entity is a mirror player. */
export function isMirrorEntity(entity: RuntimeEntity): boolean {
  return mirrorDefOf(entity) !== undefined;
}

/**
 * CC2 engine: whether this world plays its mirror players as actors with their own cadence. Only a level with a mirror
 * (or a mirror clone template) sets the load flag, so any other CC2 level never records a decision. Every CC2-engine
 * level carries load-order ordinals, so the ordinals no longer mark a mirror level.
 */
export function hasCc2MirrorCadence(w: EpoxyWorld): boolean {
  return usesCc2Engine(w.level) && !w.cc3dPace && w.cc2MirrorCadence === true;
}

/** The decisions the mirror players copy, created on first use. */
function mirrorMoveOf(w: EpoxyWorld): Cc2MirrorMove {
  w.mirrorMove ??= { remembered: null, snapshot: null, attempted: false };
  return w.mirrorMove;
}

/**
 * CC2 engine: the controlled player decided to move `dir` (a blocked try too): the mirrors read it from now on. `character` is his
 * character when he decided, before the step a transmogrifier may have turned him on (his character now by default); null keeps
 * none, so the mirrors read the controlled player's character when they copy the move.
 */
export function rememberPlayerMove(w: EpoxyWorld, dir: Direction, character: PlayerCharacter | null = playerCharacterOf(w)): void {
  // While a leaver's exit step runs, Lexy's controlled player is still the leaver: the next player's moves are not his.
  if (w.mirrorMove?.exitStep !== undefined) return;
  const move = mirrorMoveOf(w);
  move.remembered = dir;
  if (character !== null) move.rememberedCharacter = character;
  else delete move.rememberedCharacter;
  move.attempted = true;
}

/** A copy of the mirrors' memory (its exit step and swap copied too). */
export function copyMirrorMove(move: Cc2MirrorMove): Cc2MirrorMove {
  return { ...move, ...(move.exitStep !== undefined ? { exitStep: { ...move.exitStep } } : {}), ...(move.swap !== undefined ? { swap: { ...move.swap } } : {}) };
}

/**
 * A deliberate swap (Lexy swap_players at the leaver's decision) clears both remembered moves; for the rest of the tick the
 * mirrors read the leaver's list place, the leaver's forced slide decided in that tick is remembered for the new controller, and the
 * mirrors listed after the leaver (who decide before him in Lexy's pass) read the old memory, his character included.
 */
export function noteCc2Swap(w: EpoxyWorld, leaver: PlayerState): void {
  if (!hasCc2MirrorCadence(w)) return;
  const move = mirrorMoveOf(w);
  const oldCharacter = leaver.character ?? w.level.character ?? DEFAULT_PLAYER_CHARACTER;
  const oldSnapshot = move.snapshot;
  move.remembered = null;
  move.snapshot = null;
  move.attempted = false;
  delete move.exitStep;
  move.swap = {
    ...(leaver.listOrdinal !== undefined ? { ordinal: leaver.listOrdinal } : {}),
    oldCharacter,
    oldSnapshot,
    ...(w.player.listOrdinal !== undefined ? { newOrdinal: w.player.listOrdinal } : {}),
    newFree: playerIsFreeToDecide(w)
  };
}

/** Whether the parked player stepping now is the one who swapped control away in this tick. */
export function isSwapLeaverStep(w: EpoxyWorld): boolean {
  const swap = w.mirrorMove?.swap;
  return swap !== undefined && w.swappedIn !== null && w.cc2ForcedStep !== true && w.swappedIn.listOrdinal === swap.ordinal;
}

/** Whether the controlled player is free to decide: no step under way and no slide. */
function playerIsFreeToDecide(w: EpoxyWorld): boolean {
  return w.player.moveCooldown === 0 && !w.player.isSliding;
}

/**
 * CC2 engine, start of a tick: a mirror loaded at the start is ready to decide from the first tick (Lexy starts every actor
 * with a cooldown of 0), and a player free to decide who decided nothing leaves no move to copy (remember_player_move(null)).
 */
export function beginCc2MirrorTick(w: EpoxyWorld, firstTick: boolean): void {
  if (!hasCc2MirrorCadence(w)) return;
  if (firstTick) {
    for (const e of w.entities) if (mirrorDefOf(e) !== undefined) e.cooldownTicks = 0;
  }
  const move = w.mirrorMove;
  if (move?.exitStep !== undefined) return;
  if (move !== undefined && !move.attempted && playerIsFreeToDecide(w)) move.remembered = null;
}

/** Whether the controlled player's move is a decision the mirrors copy: not a parked player's own step, not a forced out-of-turn step. */
export function copiesControllerMove(w: EpoxyWorld): boolean {
  return w.swappedIn === null && w.cc2ForcedStep !== true;
}

/**
 * The controlled player `leaver` decided a step onto an exit and left: the mirrors of his character copy it, read by his list
 * place, until the step ends `ticks` ticks later. A forced step (the release from a trap) is no decision and is not remembered.
 */
export function rememberExitStep(w: EpoxyWorld, dir: Direction, leaver: PlayerState, ticks: number): void {
  if (!hasCc2MirrorCadence(w) || !copiesControllerMove(w)) return;
  const move = mirrorMoveOf(w);
  move.remembered = dir;
  move.rememberedCharacter = leaver.character ?? w.level.character ?? DEFAULT_PLAYER_CHARACTER;
  move.attempted = true;
  move.exitStep = { character: leaver.character ?? w.level.character ?? DEFAULT_PLAYER_CHARACTER, ...(leaver.listOrdinal !== undefined ? { ordinal: leaver.listOrdinal } : {}), ticks };
}

/** A swap whose new controller is free to decide and is listed before the leaver, so he decides after the leaver in Lexy's reverse pass. */
function newControllerDecidesAfterLeaver(swap: NonNullable<EpoxyWorld['mirrorMove']>['swap'] | undefined): boolean {
  return swap?.newFree === true && swap.newOrdinal !== undefined && swap.ordinal !== undefined && swap.newOrdinal < swap.ordinal;
}

/**
 * CC2 engine, end of a tick: a player at rest who decided nothing, or whose step just ended, leaves no move to copy; what is
 * left is what a mirror reads in the next tick.
 */
export function endCc2MirrorTick(w: EpoxyWorld): void {
  if (!hasCc2MirrorCadence(w)) return;
  const move = w.mirrorMove;
  if (move === undefined) return;
  if (!move.attempted && playerIsFreeToDecide(w) && move.exitStep === undefined) move.remembered = null;
  // A new controller listed before the leaver decides after him in Lexy's pass: his null decision wipes the leaver's slide.
  const swap = move.swap;
  if (newControllerDecidesAfterLeaver(swap)) move.remembered = null;
  move.snapshot = move.remembered;
  if (move.rememberedCharacter !== undefined) move.snapshotCharacter = move.rememberedCharacter;
  else delete move.snapshotCharacter;
  move.attempted = false;
  delete move.swap;
  // The leaver's step onto the exit ends before the next tick's moves (its arrival comes before that tick's decisions):
  // remember_player_move(null) at the arrival, then swap_players clears both slots.
  if (move.exitStep !== undefined && --move.exitStep.ticks <= 0) {
    move.remembered = null;
    move.snapshot = null;
    delete move.exitStep;
  }
}

/** Whether the entity is still on the grid: a step of a mirror earlier in the line may have removed it. */
function isOnGrid(w: EpoxyWorld, uid: number): boolean {
  return w.entities.some((e) => e.uid === uid);
}

/**
 * The mirrors that follow the player now, in the order they step: the one furthest ahead along `dir` first, so a line
 * of mirrors does not block itself, and the list order between the ones level with each other.
 */
function activeMirrors(w: EpoxyWorld, dir: Direction): RuntimeEntity[] {
  const character = playerCharacterOf(w);
  const vec = DIRECTION_VECTORS[dir];
  const ahead = (e: RuntimeEntity): number => e.x * vec.dx + e.y * vec.dy;
  return w.entities.filter((e) => mirrorDefOf(e)?.mirrorsCharacter === character).sort((a, b) => ahead(b) - ahead(a));
}

/** CC2 engine: whether the mirror holds the boots that protect from this tile (cleats and suction boots on a floor, flippers on water, fire boots on fire). */
function holdsProtectionFor(entity: RuntimeEntity, tile: TileDefinition): boolean {
  return tile.protectedByItem !== undefined && entity.heldTools?.includes(tile.protectedByItem) === true;
}

/** The direction a mirror slides in on the tile it stands on, or null when the floor does not carry it. */
function floorCarry(entity: RuntimeEntity, def: EntityDefinition, tile: TileDefinition, w: EpoxyWorld): Direction | null {
  // CC2 engine: a mirror holding the boots against the floor (cleats, suction boots) is not carried by it.
  if (hasCc2MirrorCadence(w) && holdsProtectionFor(entity, tile)) return null;
  if (tile.slideType === 'ice') {
    // Melinda does not slide on ice, and neither does her mirror; Chip's mirror owns no skates.
    if (def.mirrorsCharacter === MELINDA_CHARACTER) return null;
    return tile.deflectionMap?.[entity.dir] ?? entity.dir;
  }
  // A turning force floor has no fixed direction: the arrival already advanced the shared turn and set entity.dir. On the CC2 engine
  // the floor carries the mirror too (Lexy force floor random, tiletypes.js).
  if (tile.slideType === 'force' && tile.forceCycle === true) return entity.dir;
  if (tile.slideType === 'force' && tile.forceDirection !== undefined) {
    if (tile.forceDirection !== 'RANDOM') return (hasCc2MirrorCadence(w) ? forceWayAt(w, entity.x, entity.y, entity.cc2SlideFrame ?? 2) : undefined) ?? tile.forceDirection;
    return ORDERED_DIRECTIONS[w.rng.nextInt(0, ORDERED_DIRECTIONS.length - 1)];
  }
  return null;
}

/**
 * Whether the mirror may enter the cell ahead and, when it may, opens a door of its key colour in passing. The
 * checks follow the player's own entry rules with the mirror's inventory: only its infinite key, no boots, no chips.
 */
function enterAhead(ctx: EpoxyContext, entity: RuntimeEntity, def: EntityDefinition, dir: Direction): boolean {
  const w = ctx.world;
  const cc2 = hasCc2MirrorCadence(w);
  const vec = DIRECTION_VECTORS[dir];
  const nx = entity.x + vec.dx;
  const ny = entity.y + vec.dy;
  if (!isInBounds(w, nx, ny)) return false;
  // CC2 engine: a mirror holding the railroad sign leaves a track any way (Lexy railproof trait).
  const rail = cc2 && entity.heldTools?.includes(RAILROAD_SIGN_ITEM_ID) === true ? 'railproof' : undefined;
  if (isEdgeBlocked(w, entity.x, entity.y, nx, ny, dir, false, rail)) return false;
  if (w.shots.length > 0 && shotAt(w, nx, ny)?.payload !== undefined) return false;
  // CC2 engine: lit dynamite is an actor that bars every other actor, the mirrors included (Lexy dynamite_lit blocks_collision all).
  if (cc2 && isLitChargeItem(w.items[ny][nx])) return false;
  // A player in a helmet is not hurt by contact, so the mirror stops at the player's cell as any monster does.
  if (shieldedPlayerAt(w, nx, ny)) return false;
  if (pulledIntoPlayer(w, entity, nx, ny)) return false;

  let tile = ConfigRegistry.getTile(w.terrain[ny][nx]);
  // A top that goes away under the step (a blue fake wall, dirt) shows what it hides before the step is judged.
  if (tile.transformsToOnStep) {
    const hidden = takeRevealedTerrain(w, nx, ny);
    if (hidden !== null) {
      w.terrain[ny][nx] = hidden;
      w.gridMutatedByMove = true;
      tile = ConfigRegistry.getTile(hidden);
    }
  }
  // A wall that shows itself to the touch of the player is only a wall to a mirror. One every actor reveals (the
  // CC3D appearing wall) shows what it hides to the bump, and the step is still refused.
  if (tile.revealsToOnTouch) {
    if (tile.revealedByAny === true) {
      w.terrain[ny][nx] = tile.revealsToOnTouch;
      w.beamDirty = true;
      w.gridMutatedByMove = true;
    }
    return false;
  }
  // A socket bars a mirror while a chip is missing (a mirror picks up no chip). A fish gate that is already open admits it, as any mover.
  // CC2 engine: once no chip is missing the socket bars no one and opens for any actor that enters it, a mirror too (Lexy socket blocks
  // and on_arrive, tiletypes.js:3507-3519).
  if (tile.requiresAllChips && !isOpenFishGate(w, tile)) {
    if (!cc2 || w.chipsRemaining > 0) return false;
    w.terrain[ny][nx] = takeRevealedTerrain(w, nx, ny) ?? (tile.transformsToOnUnlock ?? FLOOR_TILE_ID);
    w.beamDirty = true;
    w.gridMutatedByMove = true;
    tile = ConfigRegistry.getTile(w.terrain[ny][nx]);
  }
  if (tile.requiredKey && cc2) {
    // CC2 engine: a mirror opens a door only with a key it holds (Lexy door blocks an actor without the key); it never spends
    // the key of its own colour (infinite_items) and spends any other.
    const held = entity.heldKeys ?? [];
    const at = held.indexOf(tile.requiredKey);
    if (at < 0) return false;
    // What the door reveals is judged before the key is spent: a mirror never opens a door onto a floor its character cannot enter.
    const beyond = ConfigRegistry.getTile(revealedTerrain(w, nx, ny) ?? (tile.transformsToOnUnlock || FLOOR_TILE_ID));
    const mirrored = def.mirrorsCharacter;
    if (mirrored === undefined) return false;
    if (beyond.characterOnly !== undefined && beyond.characterOnly !== mirrored) return false;
    const bootsBeyond = beyond.bootsForCharacter?.[mirrored];
    if (bootsBeyond !== undefined && entity.heldTools?.includes(bootsBeyond) !== true) return false;
    if (def.mirrorKey !== tile.requiredKey) {
      held.splice(at, 1);
      if (held.length === 0) delete entity.heldKeys;
    }
    const revealed = takeRevealedTerrain(w, nx, ny);
    w.terrain[ny][nx] = revealed ?? (tile.transformsToOnUnlock || FLOOR_TILE_ID);
    w.gridMutatedByMove = true;
    ctx.emitVisual('unlock', nx, ny, tile.colorKey || 'yellow');
    tile = ConfigRegistry.getTile(w.terrain[ny][nx]);
  } else if (tile.requiredKey) {
    if (def.mirrorKey !== tile.requiredKey) return false;
    const revealed = takeRevealedTerrain(w, nx, ny);
    w.terrain[ny][nx] = revealed ?? (tile.transformsToOnUnlock || FLOOR_TILE_ID);
    w.gridMutatedByMove = true;
    ctx.emitVisual('unlock', nx, ny, tile.colorKey || 'yellow');
    tile = ConfigRegistry.getTile(w.terrain[ny][nx]);
  }
  if (!tile.passableByPlayer && !isOpenFishGate(w, tile)) return false;
  const character = def.mirrorsCharacter;
  if (character === undefined) return false;
  if (tile.characterOnly !== undefined && tile.characterOnly !== character) return false;
  // The boots a character needs on dirt and gravel: a mirror holds none, except on the CC2 engine where it keeps the ones it took.
  const neededBoots = tile.bootsForCharacter?.[character];
  if (neededBoots !== undefined && !(cc2 && entity.heldTools?.includes(neededBoots) === true)) return false;
  return true;
}

/**
 * One step of a mirror in `dir`, as the character it mirrors would take it. Returns 'killed' when the step ended on
 * the live player, 'moved' or 'stayed' otherwise. A mirror that dies on the way (water, fire, a bomb) is removed and
 * counts as having moved.
 */
function stepMirror(ctx: EpoxyContext, entity: RuntimeEntity, def: EntityDefinition, dir: Direction): MirrorStep {
  const w = ctx.world;
  const here = ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]);
  // A mirror on a clone machine is a template, and a trap holds it.
  if (here.isCloneMachine) return 'stayed';
  if (isCellClosedTrap(w, entity.x, entity.y)) return 'stayed';
  // CC2 engine: a mirror on a track cell leaves it as any walker does, or any way with the railroad sign (Lexy railroad redirect_exit).
  if (hasCc2MirrorCadence(w)) dir = railRedirect(w, entity.x, entity.y, dir, entity.heldTools?.includes(RAILROAD_SIGN_ITEM_ID) === true ? 'railproof' : 'walker');
  entity.dir = dir;
  if (!enterAhead(ctx, entity, def, dir)) return 'stayed';

  const vec = DIRECTION_VECTORS[dir];
  const nx = entity.x + vec.dx;
  const ny = entity.y + vec.dy;
  const occupant = getEntityAt(w, nx, ny);
  if (occupant) {
    if (occupant.kind !== 'block' || def.pushesBlocks !== true) return 'stayed';
    // The cell behind the block: the live player is never pushed onto.
    if (playerAtCell(w, nx + vec.dx, ny + vec.dy) !== undefined) return 'stayed';
    // CC2 engine: a mirror pushes as the player does, a line of blocks included, and the push of a block in a slide mode is queued for
    // the block's own move, not made (Lexy can_push, game.js:113, then must_pending_push, game.js:1980-1996). A block the push may not
    // move at all (arrows, a closed trap) never takes a queue.
    const cc2Push = hasCc2MirrorCadence(w);
    if (cc2Push) {
      const verdict = pushVerdict(w, occupant);
      if (verdict === PUSH_VERDICT_REFUSE || !canBeShoved(w, occupant, dir, true)) return 'stayed';
      if (verdict === PUSH_VERDICT_QUEUE) {
        occupant.cc2PendingPush = dir;
        return 'stayed';
      }
    }
    // CC2 engine: a block still walking onto a plain floor from an earlier mirror push is a wall (a mirror with the speed boots).
    if (cc2BlockInMotion(w, occupant)) return 'stayed';
    if (!(cc2Push ? attemptPushBlock(ctx, occupant, dir, true, false, entity) : attemptPushBlock(ctx, occupant, dir, false))) return 'stayed';
    if (!w.player.alive) return 'killed';
    markCc2PushedStep(w, occupant);
    // The pushed block may have sunk, burned or slid on, but it never stays in the cell.
    if (getEntityAt(w, nx, ny)) return 'stayed';
  }

  // CC2 engine: holding the hook, a mirror cannot step away from an actor behind it that is still in motion (Lexy legacy hooking,
  // game.js:2122-2146), as the player cannot (playerHookHeldBack); a live player ahead lets it go.
  const holdsHook = hasCc2MirrorCadence(w) && bootsPullBlocks(entity.heldTools ?? []);
  const behindX = entity.x - vec.dx;
  const behindY = entity.y - vec.dy;
  if (holdsHook && hookHoldsMirror(w, behindX, behindY) && playerAtCell(w, nx, ny) === undefined) return 'stayed';
  leaveSwivel(w, entity.x, entity.y, dir);
  leaveCell(w, entity.x, entity.y, { leaver: entity });
  placeEntity(w, entity, nx, ny);
  // A top that goes away under the step (dirt, a blue fake wall) is gone once the mirror has stepped on it.
  const arrivedOn = ConfigRegistry.getTile(w.terrain[ny][nx]);
  if (arrivedOn.transformsToOnStep) {
    w.terrain[ny][nx] = arrivedOn.transformsToOnStep;
    w.gridMutatedByMove = true;
  }
  takeItemUnder(w, entity, ctx);
  const alive = resolveMonsterArrival(ctx, entity, true);
  // CC2 engine: the hook pulls the block behind it one cell after the step, a pull that overwrites a queued push and is made first at
  // the start of the next tick (cc2PullFirst). A block that moves or is mid step is left (Lexy can_pull).
  if (alive && holdsHook) {
    const behind = getEntityAt(w, behindX, behindY);
    // A block held on a pad takes the pull as its queued push (see queueOnHeldBlock).
    if (behind?.kind === 'block' && isBlockHeldOnPad(w, behind)) queueOnHeldBlock(behind, dir);
    if (behind !== undefined && behind.kind === 'block' && !behind.isSliding && behind.arrivalTicks === undefined && behind.cc2PendingPull === undefined) {
      delete behind.cc2PendingPush;
      behind.cc2PendingPull = dir;
      behind.cc2PullFirst = true;
    }
  }
  return alive ? 'moved' : 'killed';
}

/**
 * CC2 engine: whether the actor in the cell behind a mirror that holds the hook is still in motion, which holds the mirror back: a
 * live player who has not finished his step, a monster whose step ends in this pass (not one that ends in Lexy frame 2, see
 * cc2StepEndsInFrame2), or a block or monster that is not at rest. A block that slides with its cooldown spent and no arrival under way
 * is not (the same case playerHookHeldBack leaves).
 */
function hookHoldsMirror(w: EpoxyWorld, behindX: number, behindY: number): boolean {
  const player = playerAtCell(w, behindX, behindY);
  if (player !== undefined && player.moveCooldown > 0) return true;
  const behind = getEntityAt(w, behindX, behindY);
  if (behind === undefined || (behind.kind !== 'block' && behind.kind !== 'monster')) return false;
  if (behind.kind === 'monster' && behind.stepEndedPass === currentEntityPass(w) && behind.cc2StepEndsInFrame2 !== true) return true;
  if (behind.kind === 'block' && behind.isSliding && behind.cooldownTicks === 0 && behind.arrivalTicks === undefined) return false;
  return !actorAtRest(behind);
}

/**
 * A mirror picks up what it steps on, except the chips and the bonus flags the player collects. The context lets a full belt roll the
 * bowling ball it pushes out (Lexy tiletypes.js:3218, game.js:3236-3280).
 */
export function takeItemUnder(w: EpoxyWorld, entity: RuntimeEntity, ctx: EpoxyContext): void {
  const itemId = w.items[entity.y][entity.x];
  if (!itemId) return;
  const kind = ConfigRegistry.getTile(itemId).collectible;
  if (kind === undefined || !MIRROR_TAKES_COLLECTIBLES.includes(kind)) return;
  // CC2 engine: it keeps what it takes (keys, boots, dynamite, stones), up to four tools; a refused pickup stays on the floor.
  if (hasCc2MirrorCadence(w)) mirrorTakesItem(w, entity, entity.x, entity.y, itemId, ctx);
  else w.items[entity.y][entity.x] = null;
}

/** CC2 engine: whether the block walks a step a mirror pushed it on, onto a floor that does not slide (see cc2PushedStepEndPass). */
function cc2BlockInMotion(w: EpoxyWorld, block: RuntimeEntity): boolean {
  if (!hasCc2MirrorCadence(w) || block.cc2PushedStepEndPass === undefined) return false;
  if (ConfigRegistry.getTile(w.terrain[block.y]?.[block.x]).slideType !== undefined) return false;
  return currentEntityPass(w) < block.cc2PushedStepEndPass;
}

/** CC2 engine: a mirror pushed the block one cell on: its walking step ends CC2_BLOCK_WALK_STEP_PASSES passes later. */
function markCc2PushedStep(w: EpoxyWorld, block: RuntimeEntity): void {
  if (!hasCc2MirrorCadence(w)) return;
  block.cc2PushedStepEndPass = currentEntityPass(w) + CC2_BLOCK_WALK_STEP_PASSES;
}

/** The direction opposite the push of a force floor under the mirror, or undefined when the floor has no fixed push. */
function pushedAgainst(entity: RuntimeEntity, tile: TileDefinition): Direction | undefined {
  const pushDir = tile.forceCycle === true ? entity.dir : tile.forceDirection !== undefined && tile.forceDirection !== 'RANDOM' ? tile.forceDirection : undefined;
  return pushDir === undefined ? undefined : OPPOSITE_DIRECTION[pushDir];
}

/**
 * Every mirror of the player's character steps once in `dir`, the way the player just attempted to move (a blocked
 * attempt counts). A mirror that a floor carries (Chip's mirror on ice) goes on with the floor instead. Returns false
 * when a step killed the player, so the caller stops processing.
 */
export function steerMirrors(ctx: EpoxyContext, dir: Direction): boolean {
  const w = ctx.world;
  for (const entity of activeMirrors(w, dir)) {
    if (!isOnGrid(w, entity.uid)) continue;
    const def = mirrorDefOf(entity);
    if (def === undefined) continue;
    // Ice holds the mirror to its slide; a force floor can be walked off against its push.
    const tile = ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]);
    if (tile.slideType === 'ice' && floorCarry(entity, def, tile, w) !== null) continue;
    // Epoxy rules: a force floor refuses a step against its push, for a mirror as for the player (a random floor never
    // refuses a mirror, which draws a new direction on every carried step).
    if (tile.slideType === 'force' && !usesCc2Engine(w.level) && !w.ccRules && !w.cc3dPace && dir === pushedAgainst(entity, tile)) continue;
    const facingBefore = entity.dir;
    const outcome = stepMirror(ctx, entity, def, dir);
    if (outcome !== 'stayed') w.beamDirty = true;
    // A blocked mirror still turns, and its facing steers it on a turning floor: the move must be recorded too.
    if (outcome !== 'stayed' || entity.dir !== facingBefore) w.mirrorsMovedByMove = true;
    if (outcome === 'killed') return false;
  }
  return true;
}

/**
 * The tick of a mirror on its own: the floor it stands on carries it (Chip's mirror on ice, either on a force
 * floor), at the pace of a sliding player. Returns false when the step killed the player.
 */
export function stepMirrorFloor(ctx: EpoxyContext, entity: RuntimeEntity): boolean {
  const w = ctx.world;
  const cc2 = hasCc2MirrorCadence(w);
  if (entity.cooldownTicks > 0) {
    entity.cooldownTicks--;
    // CC2 engine: the pass in which the countdown ends is the pass its step ends in (see RuntimeEntity.stepEndedPass).
    if (cc2 && entity.cooldownTicks === 0) {
      entity.stepEndedPass = currentEntityPass(w);
      entity.stepEndedCell = entity.y * mapWidth(w) + entity.x;
    }
    return true;
  }
  const def = mirrorDefOf(entity);
  if (def === undefined) return true;
  const tile = ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]);
  const carried = floorCarry(entity, def, tile, w);
  if (cc2 && carried === null) return decideMirrorStep(ctx, entity, def);
  if (carried === null) return true;
  const slideCooldown = ConfigRegistry.getGame().timing.slideCooldownTicks;
  const hasteBefore = heldToolHaste(entity);
  // CC2 engine: the step's own cooldown is set before the arrival, so a pulse arrival it queues gets the right due.
  entity.cooldownTicks = cc2 ? mirrorWalkCooldown(hasteBefore) : tile.slideType === 'force' ? slideCooldown + FORCE_SLIDE_EXTRA_COOLDOWN_TICKS : slideCooldown;
  let outcome = stepMirror(ctx, entity, def, carried);
  // CC2 engine: the step time comes from the cell entered (half a walking step onto ice or a force floor), as any actor's.
  if (cc2) entity.cooldownTicks = mirrorStepCooldown(w, entity, hasteBefore);
  // CC2 engine: refused on a turning floor, the mirror bonks: the floor turns it and it tries the new way at once (Lexy _possibly_bonk,
  // game.js:1127-1162). A mirror that stays still sets no cooldown, as Lexy sets one on a successful step only.
  const floorWay = fixedForceWay(tile);
  if (cc2 && outcome === 'stayed' && (tile.forceCycle === true || (floorWay !== undefined && floorWay !== carried))) {
    // Lexy's bonk re-runs the whole step_on_cell (item bestowal, on_arrive); Epoxy only redraws the floor.
    const redraw = floorWay ?? forceCycleArrival(w, tile);
    if (redraw !== null) {
      entity.dir = redraw;
      if (redraw !== carried) {
        entity.cooldownTicks = mirrorWalkCooldown(hasteBefore);
        outcome = stepMirror(ctx, entity, def, redraw);
        entity.cooldownTicks = mirrorStepCooldown(w, entity, hasteBefore);
      }
    }
    if (outcome === 'stayed') entity.cooldownTicks = 0;
  }
  if (outcome === 'stayed' && tile.slideType === 'ice') {
    // Blocked on ice, the mirror bounces back the way it came.
    const bounce = OPPOSITE_DIRECTION[carried];
    // CC2 engine: the bounce is a step of its own, a walking one.
    if (cc2) entity.cooldownTicks = mirrorWalkCooldown(hasteBefore);
    outcome = stepMirror(ctx, entity, def, tile.cc3dCornerBounce === true ? bounce : tile.deflectionMap?.[bounce] ?? bounce);
    // A refused bounce on a CC3D corner leaves the mirror facing the exit again, so the corner does not turn it back out.
    if (outcome === 'stayed' && tile.cc3dCornerBounce === true) entity.dir = carried;
    if (cc2 && outcome !== 'stayed') entity.cooldownTicks = mirrorStepCooldown(w, entity, hasteBefore);
  }
  // CC2 engine: a mirror whose slide is blocked, the bounce included, keeps no cooldown: Lexy sets one on a successful step only.
  if (cc2 && outcome === 'stayed') entity.cooldownTicks = 0;
  if (outcome !== 'stayed') w.beamDirty = true;
  return outcome !== 'killed';
}

/**
 * CC2 engine: the cooldown a mirror's step ends with, read from the cell it entered: half a walking step onto ice or a force
 * floor. Otherwise a mirror holding speed boots walks faster, as any hasty actor does in the Lexy reference (game.js
 * attempt_out_of_turn_step: the speed is halved unless the step speeds up through a slide). The haste is the one held when
 * the step started: boots taken on the cell entered speed the next step only, since Lexy takes an item when the step ends.
 */
function mirrorStepCooldown(w: EpoxyWorld, entity: RuntimeEntity, haste: number): number {
  const tile = ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]);
  // CC2 engine: a mirror of Melinda keeps its walking cooldown on ice (Lexy: a step onto ice does not shorten hers); a force floor does.
  const walksOnIce = tile.slideType === 'ice' && mirrorDefOf(entity)?.mirrorsCharacter === MELINDA_CHARACTER;
  if (tile.slideType !== undefined && !holdsProtectionFor(entity, tile) && !walksOnIce) return CC2_MIRROR_SLIDE_COOLDOWN_TICKS;
  return mirrorWalkCooldown(haste);
}

/** CC2 engine: the cooldown of a mirror's walking step for a haste factor (four ticks in all, two with the speed boots). */
function mirrorWalkCooldown(haste: number): number {
  return Math.max(0, Math.ceil((CC2_MIRROR_WALK_COOLDOWN_TICKS + 1) / haste) - 1);
}

/** Step factor of an actor holding no hasting tool. */
const NORMAL_ACTOR_HASTE = 1;

/** CC2 engine: how many times faster an actor (a mirror, a monster) steps, from the tools it holds (the speed boots), 1 when none hastes it. */
export function heldToolHaste(entity: RuntimeEntity): number {
  let factor = NORMAL_ACTOR_HASTE;
  for (const toolId of entity.heldTools ?? []) {
    factor = Math.max(factor, ConfigRegistry.getTile(toolId).hastesPlayer ?? NORMAL_ACTOR_HASTE);
  }
  return factor;
}

/**
 * CC2 engine: the move a mirror reads this pass, or null when there is none. Lexy runs the actors in reverse list order and
 * the player is one of them (game.js:531-541, swap_players game.js:1408): a mirror listed before the player runs after him
 * and reads the decision of this tick, one listed after him (a clone spawned later counts as after) reads the previous
 * tick's.
 */
function decidedMoveFor(w: EpoxyWorld, entity: RuntimeEntity): MirrorRead | null {
  const move = w.mirrorMove;
  if (move === undefined) return null;
  const playerOrdinal = move.exitStep !== undefined ? move.exitStep.ordinal : move.swap !== undefined ? move.swap.ordinal : w.player.listOrdinal;
  const listedBeforePlayer = entity.listOrdinal !== undefined && playerOrdinal !== undefined && entity.listOrdinal < playerOrdinal;
  // Listed before a new controller who is himself listed before the leaver: read after his (null) decision.
  const swap = move.swap;
  if (newControllerDecidesAfterLeaver(swap) && entity.listOrdinal !== undefined && entity.listOrdinal < swap!.newOrdinal!) return null;
  const dir = listedBeforePlayer ? move.remembered : move.snapshot;
  if (dir === null) return null;
  const character = listedBeforePlayer ? move.rememberedCharacter : move.snapshotCharacter;
  return { dir, ...(character !== undefined ? { character } : {}) };
}

/** A move a mirror reads, with the character of the player who decided it when known. */
interface MirrorRead {
  dir: Direction;
  character?: PlayerCharacter;
}

/**
 * CC2 engine: the decision of a mirror that no floor carries. It steps the way the player decided while he is the character
 * it mirrors, then waits a walking step. A mirror a shut trap held is pushed out forward the pass the trap opens, whatever
 * the player decided and whoever he is (Lexy attempt_out_of_turn_step, tiletypes.js:1768-1777).
 */
function decideMirrorStep(ctx: EpoxyContext, entity: RuntimeEntity, def: EntityDefinition): boolean {
  const w = ctx.world;
  let ejected = false;
  if (ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]).isTrap === true) {
    if (isCellClosedTrap(w, entity.x, entity.y)) entity.trapHeld = true;
    else if (entity.trapHeld === true) {
      delete entity.trapHeld;
      ejected = true;
    }
  }
  // A teleporter that put the mirror on its destination pad sends it out by the forced exit, whatever the player decided (Lexy
  // teleport-hard slide: the actor leaves the pad the way it faces). A blocked exit spends the decision: the mirror copies
  // nothing in that pass (Lexy make_actor_decision takes the pending slide's direction and returns, game.js:1715-1719).
  const forcedExit = entity.teleportExit;
  delete entity.teleportExit;
  if (forcedExit !== undefined && !ejected) {
    const hasteBefore = heldToolHaste(entity);
    entity.cooldownTicks = mirrorWalkCooldown(hasteBefore);
    const exitOutcome = stepMirror(ctx, entity, def, forcedExit);
    entity.cooldownTicks = exitOutcome === 'moved' ? mirrorStepCooldown(w, entity, hasteBefore) : 0;
    // A pad that holds the exit forces it again.
    if (exitOutcome === 'stayed' && padHoldsExit(w, entity.x, entity.y)) entity.teleportExit = forcedExit;
    if (exitOutcome === 'moved' && isCellClosedTrap(w, entity.x, entity.y)) entity.trapHeld = true;
    if (exitOutcome !== 'stayed') w.beamDirty = true;
    return exitOutcome !== 'killed';
  }
  let want: Direction | null;
  if (ejected) want = entity.dir;
  else {
    // Listed after a leaver who just swapped, a mirror decides before him in Lexy's pass: it reads the old memory, his character.
    const swap = w.mirrorMove?.swap;
    const readsOld = swap?.oldCharacter !== undefined && swap.ordinal !== undefined && entity.listOrdinal !== undefined && entity.listOrdinal > swap.ordinal;
    const read = readsOld ? null : decidedMoveFor(w, entity);
    // The character that decided the move read, not the player's character now: a transmogrifier that turns the player during his
    // step (Epoxy at its start, Lexy at its end) leaves the decided move to the mirrors of his old character.
    const copied = readsOld ? swap.oldCharacter : (w.mirrorMove?.exitStep?.character ?? read?.character ?? playerCharacterOf(w));
    if (def.mirrorsCharacter !== copied || !w.player.alive || w.levelCompleted) return true;
    want = readsOld ? (swap.oldSnapshot ?? null) : (read?.dir ?? null);
  }
  if (want === null) return true;
  // The step's own cooldown is set before the arrival, so a button press it queues lands when the step ends.
  const hasteBefore = heldToolHaste(entity);
  entity.cooldownTicks = mirrorWalkCooldown(hasteBefore);
  const outcome = stepMirror(ctx, entity, def, want);
  entity.cooldownTicks = outcome === 'moved' ? mirrorStepCooldown(w, entity, hasteBefore) : 0;
  if (outcome === 'moved' && isCellClosedTrap(w, entity.x, entity.y)) entity.trapHeld = true;
  if (outcome !== 'stayed') w.beamDirty = true;
  return outcome !== 'killed';
}

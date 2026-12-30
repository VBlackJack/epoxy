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

import { arrivesAtStepEnd } from './epoxyBlocks';
import { padBefore } from './padOrder';
import { clearCooldown } from './cc3dCountdown';
import { holdFrameArrival, PLAIN_STEP_FRAMES } from './epoxyFrames';
import { playerRailActor } from './epoxyRailsCc2';
import { ConfigRegistry } from '../../config/ConfigRegistry';
import { DIRECTION_VECTORS, ORDERED_DIRECTIONS } from '../../config/constants';
import { AudioManager } from '../../audio/AudioManager';
import { turnClockwise } from '../lynx/directions';
import { FLOOR_TILE_ID, isNoSignItemId } from '../coreConstants';
import { Cc2PadJump, Direction, GridPoint, PlayerState, RuntimeEntity, TeleportExitOrder, TileDefinition } from '../types';
import { attemptPushBlock, canPushBlock, chainsInto, isCanBlockEnter, moveBlockTo, splashBarsPlayer } from './epoxyBlocks';
import { usesCc2Engine } from './ccRules';
import { drawWalkerByte } from './ccGenerators';
import { canMonsterEnter, holdTool, padDropBlocked } from './epoxyMonsters';
import { foilBumpedWall } from './epoxyCc2Items';
import { shieldedFromContact } from './epoxyWard';
import {
  DEFAULT_TELEPORT_GROUP,
  EpoxyContext,
  EpoxyWorld,
  canPlayerEnter,
  getEntityAt,
  isEdgeBlocked,
  isInBounds,
  playerAtCell,
  playersOf,
  placeEntity,
  CC2_WIRED_PAD_ID,
  UNLISTED_ACTOR_ORDINAL,
  isClassicCc1,
  cc2PadClock
} from './epoxyWorld';

/**
 * The pads of a group that the terrain holds now and that are live teleporters, in reading order (row by row, left to
 * right): the portable pads a player set down, or the lit relay pads. A pad can be set down, lit or darkened at any
 * time, so the list is read live instead of from the lookups built at load. A dark relay pad is plain floor and never
 * listed.
 */
function livePadsOf(w: EpoxyWorld, group: string, isPad: (tile: TileDefinition) => boolean): GridPoint[] {
  const pads: GridPoint[] = [];
  for (let y = 0; y < w.terrain.length; y++) {
    for (let x = 0; x < w.terrain[y].length; x++) {
      const tile = ConfigRegistry.getTile(w.terrain[y][x]);
      if (tile.isTeleporter === true && isPad(tile) && (tile.teleportGroup ?? DEFAULT_TELEPORT_GROUP) === group) pads.push({ x, y });
    }
  }
  return pads;
}

/**
 * The item a yellow pad becomes when a player finds no free pad to jump to, or undefined when the pad stays a pad: only on a
 * level played by the CC2 engine that had more than one yellow pad at load (the world latch), and only for a pad that a
 * cc2YellowPadItem tile drops as. Lexy's Labyrinth: tiletypes.js teleport_yellow, game.js allow_taking_yellow_teleporters.
 * Only the player takes the pad this wave; a monster that finds no free pad leaves forward as before.
 */
function yellowPadItemOf(w: EpoxyWorld, origin: TileDefinition): TileDefinition | undefined {
  if (!w.cc2YellowPadsAreItems || !usesCc2Engine(w.level)) return undefined;
  return Object.values(ConfigRegistry.getTiles().tiles).find((tile) => tile.cc2YellowPadItem === true && tile.dropsAsTerrain === origin.id);
}

/** The player picks the yellow pad at (x, y) up: the cell turns to plain floor and the pad joins the counted items he holds. */
function takeYellowPad(w: EpoxyWorld, x: number, y: number, item: TileDefinition, takeOntoBelt?: (x: number, y: number, item: TileDefinition) => boolean): void {
  // A level with a tool belt takes the pad onto it (the cap of four, the oldest put down); it may refuse, and the pad stays.
  if (takeOntoBelt?.(x, y, item) === true) return;
  w.terrain[y][x] = FLOOR_TILE_ID;
  w.gridMutatedByMove = true;
  w.player.keys[item.id] = (w.player.keys[item.id] || 0) + 1;
  AudioManager.playSfx('item');
}

/**
 * CC2 engine, a teleported player: the door the exit cell holds, as the tile he finds once it opens, when he holds its key
 * (Lexy tiletypes.js _define_door: blocks unless the actor has the key, on_arrive takes it and opens the door). The exit step
 * that follows the landing is a regular move, which spends the key and opens the door. Undefined for any other cell.
 */
function doorOpenedByHeldKey(w: EpoxyWorld, exitTile: TileDefinition): TileDefinition | undefined {
  if (!(usesCc2Engine(w.level) || w.cc3dPace) || exitTile.requiredKey === undefined) return undefined;
  if ((w.player.keys[exitTile.requiredKey] || 0) <= 0) return undefined;
  return ConfigRegistry.getTile(exitTile.transformsToOnUnlock || FLOOR_TILE_ID);
}

/**
 * CC2 engine, a teleported player: the chip socket the exit cell holds, as the tile he finds once no chip is missing (Lexy
 * game.js:2403-2434 tests the exit cell as the actor would enter it; tiletypes.js:3507-3513 socket.blocks is false at zero chips).
 * Undefined for any other cell, and while a chip is missing. Mirrors doorOpenedByHeldKey.
 */
function socketOpenedByChips(w: EpoxyWorld, exitTile: TileDefinition): TileDefinition | undefined {
  if (!(usesCc2Engine(w.level) || w.cc3dPace) || exitTile.requiresAllChips !== true || w.chipsRemaining > 0) return undefined;
  return ConfigRegistry.getTile(exitTile.transformsToOnUnlock ?? FLOOR_TILE_ID);
}

/** Quarter turns clockwise from the way a mover was facing, in the order each named exit order tries them. */
const EXIT_TURNS: Readonly<Record<TeleportExitOrder, readonly number[]>> = {
  forward_only: [0],
  forward_right_left_back: [0, 1, 3, 2],
  // Chip's Challenge 2 orders: forward, right, back, left (the green pad turns from the drawn side, the red pad from the
  // facing of the mover).
  random: [0, 1, 2, 3],
  cc2_red: [0, 1, 2, 3]
};

/** A pad a jump may land on, with the sides tried there in order. */
interface PadAttempt {
  pad: GridPoint;
  dirs: Direction[];
}

/** Whether a pad names one of the Chip's Challenge 2 orders, which choose their own pad (see `cc2PadPlan`). */
function isCc2Order(origin: TileDefinition): boolean {
  return origin.teleportExitOrder === 'random' || origin.teleportExitOrder === 'cc2_red';
}

/**
 * The pads a green teleporter of the Chip's Challenge 2 engine tries, as Lexy's Labyrinth plays it with the Steam
 * compatibility ("green_teleports_can_fail"): the pad is drawn among the others, then the side (two draws of the walker
 * generator), but only the pads that hold no actor are searched, the entered pad included and last. The search runs from
 * the drawn index to the end of that list and never wraps, so a drawn pad past a clogged one can leave nothing to try
 * (the mover then leaves its own pad forward).
 */
function cc2GreenPlan(w: EpoxyWorld, origin: TileDefinition, others: readonly GridPoint[], self: GridPoint): PadAttempt[] {
  const generators = w.ccGenerators;
  if (generators === null) return [];
  const drawnIndex = drawWalkerByte(generators) % others.length;
  const drawn = ORDERED_DIRECTIONS[drawWalkerByte(generators) % ORDERED_DIRECTIONS.length];
  const dirs = namedExitDirections(origin, drawn) ?? [drawn];
  const unclogged = [...others, self].filter(
    (pad) => pad === self || (getEntityAt(w, pad.x, pad.y) === undefined && playerAtCell(w, pad.x, pad.y) === undefined)
  );
  const start = drawnIndex % unclogged.length;
  const lastIndex = unclogged.length - 1;
  const plan: PadAttempt[] = [];
  // The last entry is the entered pad: it is only ever left forward, by the caller.
  for (let index = start; index < lastIndex; index++) plan.push({ pad: unclogged[index], dirs });
  return plan;
}

/**
 * The pads a Chip's Challenge 2 teleporter tries, in order, as Lexy's Labyrinth searches them: the ring of its group read
 * forward from the pad after the one entered, the entered pad last (it is only left forward). A lone pad leaves forward
 * and draws nothing. The green ('random') pad draws one pad among the others and then one side (both from the walker
 * generator of a CC2 level, the level generator of a native one, and only now that the pad is used), and tries that side,
 * then right, back and left; the red pad tries every pad forward, right, back, left of the facing of the mover.
 */
function cc2PadPlan(w: EpoxyWorld, origin: TileDefinition, teleporters: readonly GridPoint[], startIdx: number, facing: Direction): PadAttempt[] {
  const self = teleporters[startIdx];
  const others = teleporters.map((_, i) => teleporters[(startIdx + 1 + i) % teleporters.length]).slice(0, -1);
  const plan: PadAttempt[] = [];
  if (origin.teleportExitOrder === 'random' && others.length > 0 && usesCc2Engine(w.level) && w.ccGenerators !== null) {
    plan.push(...cc2GreenPlan(w, origin, others, self));
  } else if (origin.teleportExitOrder === 'random' && others.length > 0) {
    const first = w.rng.nextInt(0, others.length - 1);
    const drawn = ORDERED_DIRECTIONS[w.rng.nextInt(0, ORDERED_DIRECTIONS.length - 1)];
    const dirs = namedExitDirections(origin, drawn) ?? [drawn];
    for (let i = 0; i < others.length; i++) plan.push({ pad: others[(first + i) % others.length], dirs });
  } else if (origin.teleportExitOrder === 'cc2_red') {
    const dirs = namedExitDirections(origin, facing) ?? [facing];
    for (const pad of others) plan.push({ pad, dirs });
  }
  plan.push({ pad: self, dirs: [facing] });
  return plan;
}

/**
 * The plan of a pad that teleports its mover to itself (an unpowered Chip's Challenge 2 red pad): the mover leaves the pad
 * forward, like a teleport exit, and stays on the pad when the cell ahead is blocked.
 */
function selfPadPlan(pad: GridPoint, facing: Direction): PadAttempt[] {
  return [{ pad, dirs: [facing] }];
}

/**
 * The sides a mover may leave by, in order, when the teleporter it entered names an exit order, or null for a native
 * teleporter (which keeps the order of the caller).
 */
function namedExitDirections(origin: TileDefinition, facing: Direction): Direction[] | null {
  if (origin.teleportExitOrder === undefined) return null;
  return EXIT_TURNS[origin.teleportExitOrder].map((turns) => turnClockwise(facing, turns));
}

/**
 * How many teleporters a jump from a pad tries, the previous one in reading order first. A native pad ends its round on
 * itself (a lone way out through its own exits); a pad that names an exit order never lands on the pad it entered.
 */
function candidateCountOf(origin: TileDefinition, linked: number): number {
  return origin.teleportExitOrder === undefined ? linked : linked - 1;
}

/**
 * Whether a pad refuses the jump: a mover never lands on a pad another block or monster stands on, nor (for a block or
 * monster) on the pad the player stands on. A pad that names an exit order always does, and so does a native pad on the CC2
 * engine (Lexy attempt_teleport skips a destination that already holds an actor, game.js 2403-2417). On a classic or CC3D-paced
 * level a native pad leaves this to its exit cell.
 *
 * CC2 engine, a block that settles in a pre-pass frame (`w.cc2SettleFrame`) and a native pad: a player or monster that jumped in the
 * tick before has not landed yet in Lexy (Epoxy puts it on the destination pad when its step ends, up to a tic early, see Cc2PadJump).
 * It does not hold the destination pad then, and it still holds the pad it entered, until its landing frame: before it, or in the same
 * frame when the mover is listed after it (the actors of a frame act in reverse list order).
 * The marks are read on the clock of cc2PadClock and written on the tick counter, in the main pass.
 * Known gap: two blocks that jump in the same tic are not timed against each other (a few rooms in thousands).
 * Known gap, slides (measured before rules 96, on levels with a parked player, which then had no actor order): a glider that jumps leaves the entered pad and stands on its exit cell at
 * once, where Lexy keeps it on the entered pad until its next decision (about four tics), so a block that jumps in between sees the exit
 * cell taken and takes another pad (no mark is written for that jump, and writing one made it worse: 419 to 481 wrong of 1,500); a player
 * that slides onto the pad jumps in the main pass of the tick after the block settled in the pre-pass, while Lexy jumps in the same tic, so
 * the block still sees the player on the pad. Both come from the early jump of the monster and the late jump of the player, not from the
 * clock; no rule of Lexy fixed them without a new wrong room.
 * Known cause, not fixed here: the jump of a monster that slides onto a pad computes its `due` in the pre-pass (resolveMonsterArrival in epoxyMonsters.ts, the teleport arrival it queues)
 * before `ccMonsterClock` is counted for the pass, so that jump runs a tic early; adding one tic there moved some gliders wrongly.
 */
function padRefusesLanding(w: EpoxyWorld, origin: TileDefinition, pad: GridPoint, moverIsPlayer: boolean, mover: RuntimeEntity | PlayerState): boolean {
  if (origin.teleportExitOrder === undefined && (!usesCc2Engine(w.level) || w.cc3dPace)) return false;
  const timed = origin.teleportExitOrder === undefined && w.cc2SettleFrame !== undefined;
  if (timed) {
    if (jumpersNotLanded(w, mover).some((jumper) => jumper.cc2PadJump?.x === pad.x && jumper.cc2PadJump.y === pad.y)) return true;
  }
  const held = getEntityAt(w, pad.x, pad.y);
  if (held !== undefined && !(timed && isNotLanded(w, held, mover))) return true;
  if (moverIsPlayer) return false;
  const player = playerAtCell(w, pad.x, pad.y);
  return player !== undefined && !(timed && isNotLanded(w, player, mover));
}

/** Whether a player or monster that jumped before has not landed on its destination pad yet, for a block that settles now. */
function isNotLanded(w: EpoxyWorld, actor: RuntimeEntity | PlayerState, mover: RuntimeEntity | PlayerState): boolean {
  const jump: Cc2PadJump | undefined = actor.cc2PadJump;
  const settle = w.cc2SettleFrame;
  if (jump === undefined || settle === undefined || actor === mover) return false;
  const now = cc2PadClock(w);
  if (now !== jump.landTick) return now < jump.landTick;
  if (settle !== jump.frame) return settle < jump.frame;
  return mover.listOrdinal !== undefined && actor.listOrdinal !== undefined && mover.listOrdinal > actor.listOrdinal;
}

/** The players and monsters that jumped before and have not landed yet for the block that settles now. */
function jumpersNotLanded(w: EpoxyWorld, mover: RuntimeEntity | PlayerState): Array<RuntimeEntity | PlayerState> {
  const actors: Array<RuntimeEntity | PlayerState> = [...w.entities.filter((e) => e.kind === 'monster'), ...playersOf(w)];
  return actors.filter((actor) => isNotLanded(w, actor, mover));
}

/** The Lexy frame a monster's step onto the pad it just jumped from ended in: the pre-pass frame of the step plus two, 1 by default. */
function monsterLandingFrame(monster: RuntimeEntity): 0 | 1 | 2 {
  return monster.cc2PadFrame === undefined ? 1 : (((monster.cc2PadFrame + 2) % 3) as 0 | 2);
}

/** Marks a successful jump of a player or monster onto the destination pad (CC2 engine, off the CC3D pace, outside the pre-pass loop). */
export function markPadJump(w: EpoxyWorld, actor: RuntimeEntity | PlayerState, from: GridPoint, frame: 0 | 1 | 2): void {
  delete actor.cc2PadJump;
  if (!usesCc2Engine(w.level) || w.cc3dPace || w.cc2PrePassStepping === true) return;
  // Every jumper lands one tic after a jump at the step end. A jump deferred to the pre-pass of the next tic (cc2JumpDue, the player's
  // frame-1 slot) runs in its Lexy frame of the landing tic itself. A monster that lands in frame 0 took its step in pre-pass frame 1,
  // whose arrival is due in the right pass (resolveMonsterArrival), so it needs no extra tic.
  // Known gaps (measured against Lexy, not fixed): a block pulled onto a pad keeps its own arrival ticks, a hazard reached by a pre-pass
  // step is judged one tic late, and two players are not modelled.
  const deferred = w.cc2DeferredJump === true || (w.cc2PrePassFire === true && !('kind' in actor));
  const tics = 1 - (deferred ? 1 : 0);
  actor.cc2PadJump = { x: from.x, y: from.y, frame, landTick: (w.cc2TickSerial ?? 0) + tics };
}

/** The pads of a native or CC3D teleporter, the previous one in reading order first, each with the same sides. */
function nativePadPlan(
  teleporters: readonly GridPoint[],
  startIdx: number,
  origin: TileDefinition,
  dirs: Direction[]
): PadAttempt[] {
  const plan: PadAttempt[] = [];
  const candidateCount = candidateCountOf(origin, teleporters.length);
  for (let i = 1; i <= candidateCount; i++) {
    plan.push({ pad: padBefore(teleporters, startIdx, i), dirs });
  }
  return plan;
}

/**
 * CC2 engine, blue pads: a wired pad jumps only within its wire network and an unwired pad only to unwired pads
 * [Lexy's Labyrinth tiletypes.js teleport_blue teleport_dest_order]. Every other level and pad keeps the level-wide group.
 */
function cc2PadNetwork(w: EpoxyWorld, origin: TileDefinition, x: number, y: number, linked: GridPoint[]): GridPoint[] {
  const nets = w.cc2PadNets;
  if (nets === undefined || origin.id !== CC2_WIRED_PAD_ID || !usesCc2Engine(w.level)) return linked;
  const width = w.terrain[0].length;
  const own = nets.get(y * width + x);
  if (own !== undefined) return linked.filter((cell) => nets.get(cell.y * width + cell.x) === own);
  return linked.filter((cell) => !nets.has(cell.y * width + cell.x));
}

/** Teleporters that a jump from the teleporter at (x, y) may land on, itself included. */
function teleportersLinkedTo(w: EpoxyWorld, x: number, y: number): GridPoint[] {
  const origin = ConfigRegistry.getTile(w.terrain[y][x]);
  const group = origin.teleportGroup ?? DEFAULT_TELEPORT_GROUP;
  if (origin.portableTeleporter === true) return livePadsOf(w, group, (tile) => tile.portableTeleporter === true);
  // A yellow pad that can be picked up: the pads are read live (a pad set down counts, a pad taken does not).
  if (yellowPadItemOf(w, origin) !== undefined) return livePadsOf(w, group, (tile) => tile.id === origin.id);
  if (origin.relayPad !== undefined) return livePadsOf(w, group, (tile) => tile.relayPad !== undefined);
  // A powered pad may come alive after the load (its input rises), so the live pads are read from the terrain.
  if (origin.poweredTwin !== undefined) return livePadsOf(w, group, () => true);
  const linked = cc2PadNetwork(w, origin, x, y, w.teleportersByGroup.get(group) ?? []);
  // A teleporter hidden under a removable top is listed too; it takes part once the top is gone.
  return w.underlays === null
    ? linked
    : linked.filter((cell) => {
        const tile = ConfigRegistry.getTile(w.terrain[cell.y][cell.x]);
        return tile.isTeleporter === true && (tile.teleportGroup ?? DEFAULT_TELEPORT_GROUP) === group;
      });
}

/**
 * CC2 engine, landing on the pad: an exit cell held by a block the forced exit step can push counts as open (Lexy's bump
 * check); the step that leaves the pad pushes the block.
 */
function exitHeldByPushableBlock(w: EpoxyWorld, exitX: number, exitY: number, dir: Direction, landOnPad: boolean): boolean {
  if (!landOnPad) return false;
  const held = getEntityAt(w, exitX, exitY);
  // Classic CC1 imports: Lynx's findLanding only asks canStep of the pad (teleports.ts:34-46) and Chip's entry check looks at
  // remains and blocks only (Simulation.ts:621-626). A monster in the exit cell is accepted (the forced step kills Chip), and so
  // is a block he can push.
  if (isClassicCc1(w)) {
    return held?.kind === 'monster' || (held?.kind === 'block' && canPushBlock(w, held, dir));
  }
  if (!usesCc2Engine(w.level)) return false;
  // A compensation for Epoxy's early frame-1 landing: Epoxy plays the player's frame-1 step end at the end of the previous tick, before
  // the coming pre-pass, while Lexy plays it after the frame-0 arrivals (and, in frame 1, after the blocks listed after the player). A
  // block whose held arrival ends in frame 0 of that pre-pass, or in frame 1 listed after the player, has therefore ended its step in
  // Lexy before the landing (map095: the block arrives at t132f0, the player lands at t132f1 and pushes it), so it is judged as at rest.
  const endsBeforeLanding = (frame: 0 | 1 | 2 | undefined, ordinal: number | undefined): boolean =>
    frame === 0 || (frame === 1 && (w.player.listOrdinal === undefined || (ordinal ?? UNLISTED_ACTOR_ORDINAL) > w.player.listOrdinal));
  // Every member of the pushed line is judged on its own (Lexy refuses a member only while its movement_cooldown is above zero, game.js
  // 1959-1964 and 2439): the head and the blocks behind it count as at rest when their step ended before the landing.
  const endsFirst = (block: RuntimeEntity): boolean =>
    block.kind === 'block' && block.cc2ArrivalWait === 1 && endsBeforeLanding(block.cc2ArrivalFrame, block.listOrdinal) && !w.cc3dPace;
  return held?.kind === 'block' && canPushBlock(w, held, dir, true, false, endsFirst);
}

/**
 * Moves the player out of the next free teleporter of the same group.
 * With `landOnPad` (classic rules) the player lands ON the destination pad instead and carries the exit direction as a
 * forced step for later (`teleportExit`); a pad is then chosen by the same exit test, but a plain pad tries only the
 * direction the player entered in.
 * Returns false when no exit exists.
 */
export function teleportPlayer(
  w: EpoxyWorld,
  fromX: number,
  fromY: number,
  dir: Direction,
  landOnPad = false,
  takeOntoBelt?: (x: number, y: number, item: TileDefinition) => boolean
): boolean {
  const origin = ConfigRegistry.getTile(w.terrain[fromY][fromX]);
  const selfPad = origin.teleportsToSelf === true;
  const teleporters = selfPad ? [] : teleportersLinkedTo(w, fromX, fromY);
  const startIdx = teleporters.findIndex((t) => t.x === fromX && t.y === fromY);
  if (!selfPad && startIdx < 0) return false;

  // A pad under a no-sign, empty or not, is never taken: the sign forbids the pickup (Lexy attempt_take, item_modifier ignore).
  const yellowItem = selfPad || isNoSignItemId(w.items[fromY][fromX]) ? undefined : yellowPadItemOf(w, origin);
  if (!selfPad && teleporters.length <= 1 && !isCc2Order(origin) && yellowItem === undefined) return false;
  const candidateDirs: Direction[] =
    namedExitDirections(origin, dir) ?? (landOnPad ? [dir] : [dir, ...ORDERED_DIRECTIONS.filter((d) => d !== dir)]);

  const playerPlan = selfPad
    ? selfPadPlan({ x: fromX, y: fromY }, dir)
    : isCc2Order(origin)
      ? cc2PadPlan(w, origin, teleporters, startIdx, dir)
      : nativePadPlan(teleporters, startIdx, origin, candidateDirs);
  for (const { pad: candidate, dirs: tryDirs } of playerPlan) {
    const isSource = candidate.x === fromX && candidate.y === fromY;
    if (!isSource && padRefusesLanding(w, origin, candidate, true, w.player)) continue;
    // Landing on a pad (classic rules): a pad that a block, a monster or another player stands on is skipped, as Lynx does.
    if (landOnPad && !isSource) {
      const other = playerAtCell(w, candidate.x, candidate.y);
      if (getEntityAt(w, candidate.x, candidate.y) || (other !== undefined && other !== w.player)) continue;
    }
    for (const tryDir of tryDirs) {
      const vec = DIRECTION_VECTORS[tryDir];
      const exitX = candidate.x + vec.dx;
      const exitY = candidate.y + vec.dy;
      if (isInBounds(w, exitX, exitY)) {
        // CC2 engine: the foil he holds bumps the wall of every exit the search checks, even when the jump then fails
        // (Lexy attempt_teleport -> check_movement 'bump' -> wall.on_bumped, game.js:2405-2418, tiletypes.js:393-400).
        if (usesCc2Engine(w.level) && !w.cc3dPace && !isEdgeBlocked(w, candidate.x, candidate.y, exitX, exitY, tryDir, false, playerRailActor(w))) {
          foilBumpedWall(w, exitX, exitY, w.player.boots);
        }
        const exitTile = ConfigRegistry.getTile(w.terrain[exitY][exitX]);
        // CC2 engine: the probe of an exit is a bump (check_movement 'bump'), and a player who thinks about moving into a monster dies
        // there (Lexy can_actor_enter_cell, _check_for_player_death, game.js:1847-1874). A tile that bars him is checked first and saves
        // him (a door he holds the key of, a socket his chips open, do not bar him); a helmet saves him too, and the monster then only
        // blocks the exit (player_protected_by_items). The caller kills him (cc2TeleportBumpKill).
        const ahead = usesCc2Engine(w.level) && !w.cc3dPace && w.ccRules ? getEntityAt(w, exitX, exitY) : undefined;
        const barring = doorOpenedByHeldKey(w, exitTile) ?? socketOpenedByChips(w, exitTile) ?? exitTile;
        if (ahead?.kind === 'monster' && !shieldedFromContact(w.player) && canPlayerEnter(w, barring, w.items[exitY][exitX]) && !isEdgeBlocked(w, candidate.x, candidate.y, exitX, exitY, tryDir, false, playerRailActor(w))) {
          w.cc2TeleportBumpKill = true;
          return false;
        }
        // A door he holds the key of is open to him: the exit step after the landing spends the key.
        const openedDoor = landOnPad ? doorOpenedByHeldKey(w, exitTile) : undefined;
        if (
          canPlayerEnter(w, openedDoor ?? socketOpenedByChips(w, exitTile) ?? exitTile, w.items[exitY][exitX]) &&
          (!getEntityAt(w, exitX, exitY) || exitHeldByPushableBlock(w, exitX, exitY, tryDir, landOnPad)) &&
          // CC2 engine: a splash on the exit cell bars the real player (Lexy splash blocks_collision, tiletypes.js:3543).
          !(usesCc2Engine(w.level) && splashBarsPlayer(w, exitX, exitY)) &&
          // Only another player bars the exit: the teleporting one stands on the source cell, which may be an exit cell too.
          [undefined, w.player].includes(playerAtCell(w, exitX, exitY)) &&
          !isEdgeBlocked(w, candidate.x, candidate.y, exitX, exitY, tryDir, false, playerRailActor(w))
        ) {
          AudioManager.playSfx('teleport');
          if (landOnPad) {
            w.player.x = candidate.x;
            w.player.y = candidate.y;
            w.player.dir = tryDir;
            w.player.teleportExit = tryDir;
            return true;
          }
          w.player.x = exitX;
          w.player.y = exitY;
          w.player.dir = tryDir;
          return true;
        }
      }
    }
  }
  // Every other pad failed (the search reaches the entered pad last, which a yellow pad that can be picked up takes before
  // trying its own exit): the pad is taken and the player stays where he is, with no jump and no exit step.
  if (yellowItem !== undefined) takeYellowPad(w, fromX, fromY, yellowItem, takeOntoBelt);
  return false;
}

/**
 * CC2 engine: the step of a block out of the pad it stands on, by the push queued during its arrival. Refused, the block rests on the
 * pad facing the push (the slide of the jump is spent, Lexy game.js:1211).
 */
function stepOutPushed(ctx: EpoxyContext, block: RuntimeEntity, dir: Direction): void {
  const w = ctx.world;
  const vec = DIRECTION_VECTORS[dir];
  const x = block.x + vec.dx;
  const y = block.y + vec.dy;
  block.dir = dir;
  block.isSliding = false;
  block.cooldownTicks = 0;
  const held = isInBounds(w, x, y) ? getEntityAt(w, x, y) : undefined;
  const pushed = held !== undefined && held !== block && held.kind === 'block' && !held.isSliding && chainsInto(block, held) ? held : undefined;
  if (!isCanBlockEnter(w, block, x, y, dir, pushed)) return;
  const settled = w.cc2SettleFrame;
  const stepFrame = settled !== undefined ? ((settled + 1) as 1 | 2) : undefined;
  if (pushed !== undefined && !attemptPushBlock(ctx, pushed, dir, true, true, block, false, false, false, stepFrame)) return;
  placeEntity(w, block, x, y);
  moveBlockTo(ctx, block, x, y, dir, false, arrivesAtStepEnd(w, x, y));
  if (block.arrivalTicks !== undefined) holdFrameArrival(w, block, (settled ?? 2) + PLAIN_STEP_FRAMES, settled === undefined);
}

/**
 * Moves a block or monster out of the next teleporter of the same group
 * whose exit it could step onto from there, then resolves the arrival on
 * the exit cell. Returns false when no exit exists and the entity stays.
 */
export function teleportEntity(
  ctx: EpoxyContext,
  entity: RuntimeEntity,
  fromX: number,
  fromY: number,
  dir: Direction,
  landOnPad = false,
  pushedOut?: Direction
): boolean {
  const w = ctx.world;
  const origin = ConfigRegistry.getTile(w.terrain[fromY][fromX]);
  const selfPad = origin.teleportsToSelf === true;
  const teleporters = selfPad ? [] : teleportersLinkedTo(w, fromX, fromY);
  const startIdx = teleporters.findIndex((t) => t.x === fromX && t.y === fromY);
  if (!selfPad && startIdx < 0) return false;

  // CC2 engine: the only pad of its group, the search reaches the entered pad at once (Lexy find_terrain_linear yields it last, game.js:2441).
  if (!selfPad && teleporters.length <= 1 && takesYellowPad(ctx, entity, origin, fromX, fromY)) return false;
  if (!selfPad && teleporters.length <= 1 && !isCc2Order(origin) && pushedOut === undefined) return false;
  const exitDirs = namedExitDirections(origin, dir) ?? [dir];
  const entityPlan = selfPad
    ? selfPadPlan({ x: fromX, y: fromY }, dir)
    : isCc2Order(origin)
      ? cc2PadPlan(w, origin, teleporters, startIdx, dir)
      : nativePadPlan(teleporters, startIdx, origin, exitDirs);
  for (const { pad: candidate, dirs: tryDirs } of entityPlan) {
    if (!(candidate.x === fromX && candidate.y === fromY) && padRefusesLanding(w, origin, candidate, false, entity)) continue;
    // Landing on the pad (a monster of a converted CC3D level): a pad another entity or a player stands on is skipped.
    if (landOnPad && !(candidate.x === fromX && candidate.y === fromY)) {
      if (getEntityAt(w, candidate.x, candidate.y) || playerAtCell(w, candidate.x, candidate.y) !== undefined) continue;
    }
    for (const exitDir of tryDirs) {
      const vec = DIRECTION_VECTORS[exitDir];
      const exitX = candidate.x + vec.dx;
      const exitY = candidate.y + vec.dy;
      // An exit named by an order is skipped when the live player stands there (CC3D: the step would hit him).
      if (origin.teleportExitOrder !== undefined && playerAtCell(w, exitX, exitY) !== undefined) continue;
      // Same entry rules as a regular step, evaluated as if the entity stood on the candidate pad.
      const probe: RuntimeEntity = { ...entity, x: candidate.x, y: candidate.y, dir: exitDir };
      // CC2 engine: a block leaving the pad pushes the block held on its exit cell, by its own pushes table and only a block at rest
      // (Lexy attempt_teleport only checks with check_movement(..., 'bump') that the occupant could be pushed, game.js:2370-2470;
      // the real push happens on the block's step out of the pad. Epoxy folds that exit step into the teleport, so the push
      // happens at teleport time). A dirt block pushes nothing.
      const held = entity.kind === 'block' && !landOnPad && usesCc2Engine(w.level) && !w.cc3dPace ? getEntityAt(w, exitX, exitY) : undefined;
      const pushHeld =
        held !== undefined && held !== entity && held.kind === 'block' && !held.isSliding && chainsInto(entity, held) ? held : undefined;
      const canExit =
        entity.kind === 'block'
          ? isCanBlockEnter(w, probe, exitX, exitY, exitDir, pushHeld)
          : // CC2 engine: a monster landing on a pad may be sent to one whose exit holds a pushable block; it pushes it on its exit step
            // (Lexy attempt_teleport check_movement(..., 'bump'), game.js:2439).
            canMonsterEnter(w, probe, exitDir, false, landOnPad && usesCc2Engine(w.level) && !w.cc3dPace);
      if (!canExit) continue;
      if (pushedOut !== undefined) {
        placeEntity(w, entity, candidate.x, candidate.y);
        stepOutPushed(ctx, entity, pushedOut);
        return true;
      }
      // The exit step of a traveller that settled in pre-pass frame f starts in frame f + 1: the block it pushes is timed from there.
      const exitStepFrame = w.cc2SettleFrame !== undefined && w.cc2PrePassStepping !== true ? ((w.cc2SettleFrame + 1) as 0 | 1 | 2) : undefined;
      if (pushHeld !== undefined && !attemptPushBlock(ctx, pushHeld, exitDir, true, true, entity, false, false, false, exitStepFrame)) continue;

      if (landOnPad) {
        // The entity stands on the pad; the exit is a forced step it takes on the next tick (entity.teleportExit).
        placeEntity(w, entity, candidate.x, candidate.y);
        entity.dir = exitDir;
        entity.teleportExit = exitDir;
        // A block rests on the pad until that step: the slide or push that brought it is over.
        if (entity.kind === 'block') {
          entity.isSliding = false;
          clearCooldown(entity);
        }
        if (entity.kind === 'monster') markPadJump(w, entity, { x: fromX, y: fromY }, monsterLandingFrame(entity));
        return true;
      }
      placeEntity(w, entity, exitX, exitY);
      entity.dir = exitDir;
      if (entity.kind === 'block') {
        // Already standing on the exit cell: resolves the arrival without another jump. On the CC2 engine the exit is a step of its
        // own out of the pad: the exit cell acts on the block when that step ends.
        const exitStep = usesCc2Engine(w.level) && !w.cc3dPace;
        moveBlockTo(ctx, entity, exitX, exitY, exitDir, false, exitStep && arrivesAtStepEnd(w, exitX, exitY));
        // The exit step starts in the frame after the teleport and lasts 12 frames (Lexy: teleport t128f0, arrival t132f0). The frame
        // comes from the pre-pass state: the frame a held arrival settled in, the frame of a pre-pass slide step, else the main pass
        // (frame 2). Inside the pre-pass the wait is not counted again.
        if (exitStep && entity.arrivalTicks !== undefined) {
          const frame = w.cc2SettleFrame ?? (w.cc2PrePassStepping === true ? w.cc2PrePassFrame : undefined);
          holdFrameArrival(w, entity, (frame ?? 2) + PLAIN_STEP_FRAMES, frame === undefined);
        }
      }
      return true;
    }
  }
  if (pushedOut !== undefined) {
    stepOutPushed(ctx, entity, pushedOut);
    return true;
  }
  // CC2 engine: every other exit failed, so a monster takes the yellow pad it stands on before giving up (Lexy attempt_teleport,
  // game.js:2420-2431); the lone-pad case was taken above.
  if (!selfPad && teleporters.length > 1 && takesYellowPad(ctx, entity, origin, fromX, fromY)) return false;
  return false;
}

/** CC2 engine: a monster takes the yellow pad it stands on onto its belt (Lexy attempt_take, game.js:3219-3280); false when the pad stays. */
function takesYellowPad(ctx: EpoxyContext, entity: RuntimeEntity, origin: TileDefinition, x: number, y: number): boolean {
  const w = ctx.world;
  if (entity.kind !== 'monster' || !usesCc2Engine(w.level) || w.cc3dPace || isNoSignItemId(w.items[y][x])) return false;
  const padItem = yellowPadItemOf(w, origin);
  if (padItem === undefined || padDropBlocked(w, entity, x, y, padItem.id)) return false;
  w.terrain[y][x] = FLOOR_TILE_ID;
  w.gridMutatedByMove = true;
  w.beamDirty = true;
  holdTool(w, entity, x, y, padItem.id, ctx);
  return true;
}

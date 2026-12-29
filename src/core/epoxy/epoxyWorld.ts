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
import { DIRECTION_VECTORS, ORDERED_DIRECTIONS, NATIVE_SLIME_TILE_ID, SPLASH_ACID_COLOR_KEY } from '../../config/constants';
import { AudioManager } from '../../audio/AudioManager';
import { BLOCK_TARGET_TILE_ID, BLUE_REVERSE_ACTION, DEFAULT_PLAYER_CHARACTER, FLOOR_TILE_ID, MELINDA_CHARACTER, toggleParityBitOf, toggleWallOtherForm, RECESSED_WALL_TILE_ID } from '../coreConstants';
import { cellEdgeMask, isEdgeBlockedAt } from '../EdgeRules';
import { SeededRandom } from '../Random';
import { underlayAt, underlayMap } from '../Underlays';
import { isConvertedCc3dLevel } from '../cc3d/cc3dConstants';
import { firstValidLinksOf, usesCc2Engine, usesCcRules } from './ccRules';
import { leaveSplash } from './epoxyBlocks';
import { stepStillRuns } from './epoxyPlayer';
import { CC2_FRAMES_PER_TICK } from './epoxyForceCycle';
import type { CcGenerators } from './ccGenerators';
import { DELAYED_GATE_KINDS, DELAYED_MEMORY_KINDS, type SignalEdge, type SignalNetwork } from './signalNetwork';
import type { CcArrival, Cc2MirrorMove, Cc2PendingDecision, Cc2PlayerView, Cc3dPlayerArrival, SignalNodeKind } from '../types';
import { railEdgeBlocked } from './epoxyRailsCc2';
import { firstEntityAt, type EntityCellIndex } from './epoxyEntityIndex';
export { placeEntity } from './epoxyEntityIndex';
import type { RailActor, RailCellState } from './epoxyRailsCc2';
import type { SignalRuntime } from './epoxySignals';
import {
  BeamCell,
  ButtonAction,
  ChannelColor,
  CloneLink,
  CompiledLevel,
  Direction,
  GridPoint,
  LauncherLink,
  PlayerState,
  RelativeTurn,
  LitCharge,
  PlayerCharacter,
  RuntimeEntity,
  Shot,
  TileDefinition,
  TrapLink
} from '../types';

/** Group of the teleporters that declare none: they all chain together. */
export const DEFAULT_TELEPORT_GROUP = '';
/** The world's play start tick while the player has not taken a first step. */
export const NO_PLAY_START_TICK = -1;

/**
 * Whether a converted CC3D level still waits for play to start. Until then no monster, block or shot takes a turn
 * (cc3dPlayStart.test.ts). Always false on every other level.
 */
export function awaitsCc3dPlayStart(w: EpoxyWorld): boolean {
  return w.cc3dPace && w.playStartTick === NO_PLAY_START_TICK;
}
/** Level score factor before any multiplier item is picked up. */
export const BASE_LEVEL_SCORE_MULTIPLIER = 1;

/** A cell of a colour channel: a pressure plate or a hold door, with the colour it belongs to. */
export interface ChannelCell extends GridPoint {
  color: ChannelColor;
}

/** Colour key of the splash of a slime: the native one takes the violet of its acid, the others stay green. */
export function slimeSplashColorKey(tile: TileDefinition): string {
  return tile.id === NATIVE_SLIME_TILE_ID ? SPLASH_ACID_COLOR_KEY : 'green';
}

/** Kinds of visual event the engine reports to its renderer. */
export type EpoxyVisualKind = 'chip' | 'item' | 'unlock' | 'splash' | 'explosion' | 'teleport' | 'win';

/**
 * The play state of one Epoxy level, shared by every engine module. Made once
 * by the engine and never replaced: modules read and reassign its fields (for
 * instance `entities`, which removing an entity replaces), so a field must be
 * read at the time it is used and never kept across a call that may change it.
 */
export interface EpoxyWorld {
  level: CompiledLevel;
  terrain: string[][];
  items: (string | null)[][];
  entities: RuntimeEntity[];
  /**
   * The entities by cell, built on demand once the list is long enough (see epoxyEntityIndex); tied to the array in `entities`, so a new
   * array makes it stale. Transient: derived from the list, never saved, and dropped at the start of every tick.
   */
  cellIndex?: EntityCellIndex;
  trapLinks: TrapLink[];
  cloneLinks: CloneLink[];
  /** The controlled player (the only one on a native level). */
  player: PlayerState;
  /**
   * The players on the map that are not controlled now, in swap order (Lexy's Labyrinth `remaining_players` minus the
   * controlled one); empty on a level with one player.
   */
  parked: PlayerState[];
  /** Players that already left through an exit; 0 on a level with one player. */
  exitedPlayers: number;
  /** The parked player now standing in the controlled slot for a step of its own (see withPlayer); null otherwise. Transient. */
  swappedIn: PlayerState | null;
  /**
   * The shots in flight, in the order they were fired. Empty on a level without launchers. A shot is not
   * an entity: it is no occupant of a cell for the hold doors, the traps or the targets.
   */
  shots: Shot[];
  /** Thin walls of the level's cell edges, one bit per side (see cellEdgeMask), null when none; the level's memoized mask until a CC2 blast replaces it with a world-owned copy (blastedEdgeMask). */
  edgeMask: Uint8Array | null;
  /**
   * CC2 engine: the thin walls after dynamite blasts removed some sides, an array owned by the world (never the level's
   * memoized mask, which must not be mutated); while set, `edgeMask` is this very array. Every blast builds a fresh array.
   * Absent until a blast changed the walls; reset when a level loads, saved with the undo snapshot, part of the search key and of the simulation hash while set.
   */
  blastedEdgeMask?: Uint8Array;
  /**
   * CC2 engine: the cells (y * width + x) that bar ghosts, the custom floors and custom walls of the source (see
   * Cc2LevelData.ghostBarCells), bounds-checked at load. A blast that turns such a cell to floor removes it. Absent on every other level.
   */
  ghostBar?: Set<number>;
  /** CC2 engine: cell index -> wired blue teleport network, built at load from Cc2LevelData.teleportNets; absent unless the record is valid for this grid. */
  cc2PadNets?: Map<number, number>;
  /** CC2 engine: the size of `ghostBar` as built at load (the listed cells that lie inside the map); the bar counts as edited once it differs. */
  ghostBarLoadSize?: number;
  /**
   * CC2 engine: what the mirror players copy of the controlled player's decisions. Absent until a decision was made;
   * reset when a level loads, saved with the undo snapshot, part of the search key and of the simulation hash while set.
   */
  mirrorMove?: Cc2MirrorMove;
  /** Terrain hidden under removable tops by cell index (see underlayMap); static, null when none. */
  underlays: ReadonlyMap<number, string> | null;

  /**
   * Parity bits of the toggle families (green, colour channels, flame jets) that have a tile hidden under a
   * removable top (see toggleParityBitOf); static, 0 when none is hidden. A bit is flipped by each press of
   * its family's button so a tile revealed later shows the form the presses left it in.
   */
  coveredToggleBits: number;
  /**
   * Cells (by index y * width + x) whose hidden terrain was already revealed. A cell reveals at most once:
   * when its top comes back (a block sunk in the revealed water makes dirt again) it hides nothing.
   * Empty at load.
   */
  revealedCells: Set<number>;
  /**
   * CC2 engine: the splashes a block sunk in water left, by cell (index y * width + x), each with the entity pass (counted by
   * ccMonsterClock) it lasts until; the real player cannot enter such a cell before then. Empty at load, saved with the undo snapshot.
   */
  blockSplashes: Map<number, number>;
  /**
   * CC2 engine: the cells of `blockSplashes` whose entry is the blast of a block a bomb destroyed, not the splash of a block
   * sunk in water (the two bar the player alike; only the picture differs). Always a subset of the splash cells; empty at load, saved with the undo snapshot.
   */
  blockExplosions: Set<number>;
  /**
   * CC2 engine: blocks finishing a step whose turn in the running entity pass is spent (by the countdown, or by a block behind
   * them that slid into their cell), by uid, with the pass. Transient, never saved.
   */
  turnSpent: Map<number, number>;
  /**
   * The side an actor came into a swivel door by, per cell (index y * width + x). The door turns when the
   * actor leaves. Empty at load.
   */
  swivelEntry: Map<number, Direction>;
  /**
   * The Chip's Challenge 2 track cells by cell index (y * width + x): their segments, the active one of a switch and the
   * side the last actor came in by (see epoxyRailsCc2). Empty on a level without track cells.
   */
  railCells: Map<number, RailCellState>;
  /** One bit per covered toggle family, set while an odd number of presses happened; 0 at load. */
  toggleParity: number;
  /** Arrivals counted so far on turning force floors, by any actor; picks the next direction of the shared turn. 0 at load. */
  forceCycleTurn: number;
  /** The blast charges dropped and not yet blasted, in the order they were lit; empty on a level without charges. */
  litCharges: LitCharge[];
  /** True when the level places dynamite, which can turn terrain into floor; fixed for the level. */
  hasDynamite: boolean;
  /** True when the level has a turning force floor, even one hidden under a removable top; fixed for the level. */
  hasForceCycle: boolean;
  /** True when the level places a toggle clock; fixed for the level. Only such a level counts paused ticks. */
  hasToggleClock: boolean;
  /** True while a toggle clock holds the level timer; false at load. */
  timerPaused: boolean;
  /** Ticks the level timer stood paused so far; they do not count toward the time spent. 0 at load. */
  pausedTicks: number;
  /**
   * Ticks the level timer has run so far: ticks elapsed minus the paused ones. 0 at load. Kept apart from the engine's
   * tick count because a stored input replays with that count set to the tick it was recorded at.
   */
  timerTicksRun: number;
  chipsRemaining: number;
  /** Seconds gained from stopwatch items in this level, net of penalties. */
  extraTimeSeconds: number;
  /**
   * CC2 engine: ticks added on top of extraTimeSeconds when a stopwatch clamps the timer (Lexy `adjust_timer` never
   * leaves less than one tick, game.js 2919-2926). 0 at load and on any other level.
   */
  extraTimeTicks: number;
  /** Points from bonus flags, paid with the level score at the exit. */
  levelBonusPoints: number;
  /** Factor applied to the level score at the exit, raised by multiplier items. */
  levelScoreMultiplier: number;
  levelCompleted: boolean;
  /** True when the level has a turret, or a clone machine that may spawn one; fixed for the level. */
  hasTurrets: boolean;
  /** True when the level has a shot launcher, even one hidden under a removable top; fixed for the level. */
  hasLaunchers: boolean;
  /** True when shots can exist on this level: it has a shot launcher or places a hurl stone; fixed for the level. */
  hasShots: boolean;
  /** True when the level plays with the classic Chip's Challenge rules (see usesCcRules); fixed for the level, read by later batches. */
  ccRules: boolean;
  /**
   * True when the level is a CC3D level converted to Epoxy that plays on the Epoxy engine (never one with the classic
   * rules): the player and the blocks it pushes keep the CC3D pace on ice and force floors; fixed for the level.
   */
  cc3dPace: boolean;
  /**
   * A converted CC3D level recomputes its traps once, at the end of each tick: the closed state each trap cell (by cell
   * index) held then, which every reader keeps until the next tick ends. Null off those levels and before the first
   * computation; derived from the world, so never saved.
   */
  trapLatch: Map<number, boolean> | null;
  /** The cells that held a trap tile when the level started (read to fill the latch of a converted CC3D level). */
  trapCells: number[];
  /** Uids of the entities the running entity pass has already visited (empty outside a pass); read to count a deferred arrival down in the tick of its push. */
  entityPassSeen: Set<number>;
  /** Entity-update passes run since the level started (the teeth cycle of a classic-rules level and the press queue of a converted CC3D level read it); counts only while ccRules or cc3dPace. */
  ccMonsterClock: number;
  /** CC2 engine: the apparent player position at the start of the tick, read by the teeth; undefined before the first tick and off CC2 levels. Saved with the undo snapshot. */
  cc2PlayerView: Cc2PlayerView | undefined;
  /** The walker and blob generators of a classic-rules level (a .DAT or a CC2 import); null on every native level. */
  ccGenerators: CcGenerators | null;
  /**
   * CC2 engine: cloner and launcher edges fired by a wire that act one tick later, oldest first (the wire phase runs after
   * the action phase). Empty on every other level; reset when a level loads, saved with the undo snapshot, dropped when the level completes.
   */
  cc2DeferredSinkEdges: SignalEdge[];
  /** Creature slots of a classic-rules level: the uid held by each slot, null for a freed one; the entity list follows this order. Saved with the undo snapshot. */
  ccSlots: (number | null)[];
  /** The directions the classic monsters decided on in the decision pass of the current entity pass; transient, never saved. */
  ccPlans: Map<number, Direction | null>;
  /** Monster button presses waiting to take effect on a classic-rules level, oldest first; saved with the undo snapshot. */
  ccArrivals: CcArrival[];
  /** True while the queued arrivals of a classic-rules level are applied (the press then counts from the current pass); transient. */
  ccArrivalsRunning: boolean;
  /** True while an entity pass of a classic-rules level runs (the clock already counts it); transient, never saved. */
  ccPassOpen: boolean;
  /**
   * CC2 engine: true while the player's step of the current tick has not run yet, so the entity pass that is running is the
   * one that closes the previous tick. Transient: set only inside a try/finally like ccPassOpen, never saved in a snapshot.
   */
  cc2BeforePass?: boolean;
  /**
   * CC2 engine, wave 11: the press frame (0, 1 or 2) of the wire edge being fired before the pass. Transient: set and deleted
   * inside one call by the signal code (like cc2BeforePass), consumed on read by spawnFromCloner; never saved in a snapshot.
   */
  cc2ReleaseFrame?: 0 | 1 | 2;
  /**
   * CC2 engine, wave 30: the Lexy frame (0 or 1) a held block arrival is settled in, read by the teleport that arrival runs to time the
   * exit step. Transient: set and deleted inside one call (settleFrameArrival), never saved in a snapshot nor read by the hidden key.
   */
  cc2SettleFrame?: 0 | 1;
  /** The tick counter, kept by GameEngine (set at every tick and restored by undo); read by the CC2 pad jump marks (Cc2PadJump) and by the push of a converted CC3D bot. */
  cc2TickSerial?: number;
  /**
   * CC2 engine, wave 30: true while a monster is ejected out of turn from a trap, so its button press is queued to its step end like a
   * press inside the entity pass. Transient: set and deleted inside one call (ejectFromTrap), never saved in a snapshot nor read by
   * the hidden key.
   */
  cc2TrapEject?: true;
  /**
   * CC2 engine: true while a trap ejects a block, so a blue button it lands on is pressed a few passes later instead of at once.
   * Transient: set and deleted inside one call (ejectFromTrap), never saved in a snapshot nor read by the hidden key.
   */
  cc2BlockEject?: true;
  /**
   * CC2 engine: true while a trap ejects a monster that is listed before the block that opened it, the block pressing in frame 0 of the
   * settle: the blue press the ejected monster queues on a bomb is not moved on a pass (see resolveMonsterArrival). Transient: set and
   * deleted inside one call (ejectFromTrap), never saved in a snapshot nor read by the hidden key.
   */
  cc2EjectListedBeforePresser?: true;
  /**
   * CC2 engine: true while the wire phase of a tick end fires its clone machines and launchers (after the pass, with inTick already
   * false), so a monster a clone machine lets out then is resolved as a step under way: its arrival effects wait for the step end
   * (Lexy game.js:2218-2242). Transient: set and deleted inside one call (GameEngine tick end), never saved in a snapshot.
   */
  cc2TickEndSinkFire?: true;
  /**
   * CC2 engine, frame pre-pass: true once the frames 0 and 1 of the coming tick have run (Lexy runs them right after the cleanup
   * of the tic before, game.js:872-889), deleted at the end of the tick's entity pass. Saved in an undo snapshot while set.
   */
  cc2PrePassDone?: true;
  /**
   * CC2 engine, frame model: true while the frame pre-pass fires the controlled player's deferred red-button press (wave 27), so the
   * press is not deferred again. Transient: set and deleted inside one call (firePlayerPress), never saved in a snapshot nor read by
   * the hidden key.
   */
  cc2PrePassFire?: boolean;
  /** CC2 engine, frame model: true while the frame pre-pass runs (runPrePass). Transient, never saved in a snapshot nor read by the hidden key. */
  cc2InPrePass?: boolean;
  /** CC2 engine: true while a step-end jump deferred to the pre-pass runs (cc2JumpDue, or the player's at his frame-1 slot), so the pad
   * it leaves is timed from the tic the jump belongs to. Transient, as cc2PrePassFire. */
  cc2DeferredJump?: boolean;
  /** CC2 engine: set by teleportPlayer when an exit probe bumps a monster, read and deleted by its caller at once. Transient. */
  cc2TeleportBumpKill?: boolean;
  /**
   * CC2 engine: the uid of the block whose arrival press is running (Lexy _being_pushed, game.js 2356-2358): a push cannot move it
   * meanwhile. Transient: set and restored inside one call (settleBlockArrival), never saved in a snapshot nor read by the hidden key.
   */
  cc2PressingBlockUid?: number;
  /**
   * CC2 engine, frame model: the list ordinal of the player whose deferred press is being fired, read by the clone machine to tell a
   * template listed before him (wave 27). Transient: set and deleted inside one call (firePlayerPress), never saved in a snapshot nor
   * read by the hidden key.
   */
  cc2PressOrdinal?: number;
  /**
   * CC2 engine, frame model, gate-delay network: the Lexy frame wire phase (0 or 1) still to run after the frame-2 one of the tick end;
   * absent once the frame-1 phase ran. Saved in an undo snapshot while set (actor order: it crosses the tick boundary).
   */
  cc2WireFrameNext?: 0 | 1;
  /**
   * CC2 engine: the ways of the fixed force floors flipped by a wire or a gray button, still held for the decision frames that come: a
   * floor keeps its old way for one decision frame (Lexy on_stand stores it in every idle). Keyed by frame, then by cell. Saved in an undo
   * snapshot, and read by the hidden key. Absent when nothing is held.
   */
  cc2HeldForce?: HeldForceWays;
  /** CC2 engine: the frames a flip made now is held for (see holdForceWay). Transient, set around a wire phase or a gray press. */
  cc2HoldScope?: HoldScope;
  /** CC2 engine: the player's key was refused this tick, so the floor under him is read as it is now, not as stored. Cleared at the tick end; saved in an undo snapshot and read by the hidden key. */
  cc2KeyRefused?: true;
  /** CC2 engine, frame pre-pass: an arrival of frame 0 or 1 happened, so the wires settle before the decisions. Transient, deleted in a finally. */
  cc2PrePassArrived?: true;
  /** CC2 engine, frame pre-pass: true while a block takes its slide step inside the pre-pass. Transient. */
  cc2PrePassStepping?: true;
  /** CC2 engine, frame pre-pass: the frame (0 or 1) of the slide step taken now. Transient, set with `cc2PrePassStepping`. */
  cc2PrePassFrame?: 0 | 1;
  /**
   * CC2 engine, wave 25: the frame (0 or 1) of the out-of-turn monster step taken now in the pre-pass inside an open entity pass of a
   * tick. Read by the press of that step to time it as CC2 does. Transient, deleted in a finally.
   */
  cc2PrePassMonsterFrame?: 0 | 1;
  /**
   * CC2 engine, wave 37 (PFPM): the pre-pass frame (0 or 1) of the out-of-turn monster step taken now, on every frame pre-pass (also the
   * tick-start and between-tick ones of a level without actor order, where `cc2PrePassMonsterFrame` is not set and keeps its own press
   * timing). Read by the arrival of that step to derive the Lexy frame its press lands in: (frame + 2) % 3. Transient, set and deleted
   * in one call (stepMonsterAlong), never saved in a snapshot nor read by the hidden key.
   */
  cc2PrePassStepFrame?: 0 | 1;
  /**
   * CC2 engine, wave 37 (PFPMC2): the list ordinal of the monster or of the block whose press is firing the cloner now (a monster's
   * step end, or a block's arrival settled in a frame), read by the clone machine to tell a template listed before the releaser when no
   * player press is running (`cc2PressOrdinal`). Transient, set and deleted in one call (applyQueuedArrivals, settleFrameArrival), never saved in a snapshot nor read by the hidden key.
   */
  cc2ReleaserOrdinal?: number;
  /** CC2 engine: the Lexy frame the press of that releaser lands in (its step's end). Set and deleted with cc2ReleaserOrdinal, never saved nor read by the hidden key. */
  cc2ReleaserFrame?: 0 | 1 | 2;
  /**
   * CC2 engine, wave 9: true when the player takes his turn at his place in the actor list (CC2 engine, not cc3dPace, classic
   * rules, no parked player; mirror levels included). Decided once at load, never changed; absent otherwise.
   */
  cc2ActorOrder?: true;
  /** CC2 engine: the pre-pass is stepping the player (set around his step, never saved). Absent otherwise. */
  cc2PrePassPlayer?: true;
  /**
   * CC2 engine, actor order (wave 35): the frame (0 or 1) of the actor slot the frame pre-pass is running now, read by the deferred
   * turning-floor draw to know the absolute frame. Transient, set around the pre-pass actor loop and deleted in a finally; never saved.
   */
  cc2RffPre?: 0 | 1;
  /**
   * CC2 engine, actor order (wave 35): true while the main entity pass runs its actor slots (frame 2). Transient, deleted in a finally;
   * never saved.
   */
  cc2RffMain?: true;
  /** CC2 engine: true when the level has a mirror player (or a mirror clone template), so the mirrors copy the player's decisions. Decided once at load; absent otherwise. */
  cc2MirrorCadence?: true;
  /**
   * CC2 engine, actor order: the input given before the tick, kept until the player's turn in the entity pass. Written to
   * snapshots, restored and hashed while set; cleared when a level loads and at the end of the tick.
   */
  cc2PendingDecision?: Cc2PendingDecision;
  /** CC2 engine, actor order: the uids of the entities that already had their turn in the running pass. Transient, never saved. */
  cc2TurnSeen?: Set<number>;
  /** CC2 engine, actor order: the uids of the blocks in motion when the player decided. Transient, never saved. */
  cc2MovingAtDecision?: Set<number>;
  /** CC2 engine, actor order: the uids of the blocks the player's turn pushed after their own turn in the pass. Transient, never saved. */
  cc2PushedLate?: number[];
  /**
   * CC2 engine, actor order: the controlled player's turn of the running tick is still ahead. Set when the actor tick opens, deleted when
   * his turn is played and when the tick is cleared. Transient: it lives inside one tick, never in a snapshot or the hidden key.
   */
  cc2TurnAhead?: true;
  /**
   * CC2 engine, actor order: the cell of a jet lit under the still controlled player before his turn, judged at the end of that turn (he
   * may start a step off it first). Deleted when his turn is played and when the tick is opened or cleared. Transient, never saved.
   */
  cc2JetAtTurn?: { x: number; y: number };
  /** CC2 engine, actor order: the uids of the entities that skip the rest of the running pass (a cloner template that went out). Transient, never saved. */
  cc2SkipTurn?: Set<number>;
  /**
   * CC2 engine, wave 31: true while the engine plays a forced out-of-turn step of the player (the release from a trap). That step is no
   * decision, so a mirror does not copy it. Set around the step and deleted in a finally. Transient, never saved or hashed.
   */
  cc2ForcedStep?: true;
  /**
   * CC2 engine, wave 31: set while a brown button's press, a block settling onto the button, ejects what its traps hold. It only marks the
   * ejection: a teeth so ejected steps out whatever its phase. (The extra cooldown tick of a frame pre-pass arrival is the `extraTick`
   * field of the ejectFromTrap parameter, not this field.) Deleted in a finally. Transient, never saved.
   */
  cc2TrapEjection?: true;
  /**
   * CC2 engine, wave 31: the uids of the monsters whose bump melted an ice block in the running pass (its decisions and moves), cleared
   * before the decisions of each pass and read by the after-pass ice retry. Transient, never saved or hashed.
   */
  cc2IceMelters?: Set<number>;
  /**
   * CC2 engine: the players a monster's step probe has killed in the running pass (Lexy _check_for_player_death during the decision). They
   * stay on the map, block every monster and take no turn until the pass ends, where they are killed. Recorded only inside the entity pass
   * and cleared in the finally of updateEntities, so it is always empty between ticks: never saved in a snapshot nor read by the hidden key.
   */
  cc2ProbeKills?: PlayerState[];
  /**
   * CC2 engine: the cell indices (ascending) of the brown buttons the players' steps ended on, held for the rest of the
   * tick even if they leave at once. Absent while none is held; saved with the undo snapshot and part of the search key.
   */
  cc2BrownHeld?: number[];
  /**
   * CC2 engine: the cell indices (ascending) of the buttons that count as held although no actor stands on them, because a
   * rolling ball blew up on one (an orange button toggles, an exclusive or: a second ball on the cell releases it; a brown button counts presses, so it stays held). Empty on every other
   * level; reset when a level loads, saved with the undo snapshot, part of the search key and of the simulation hash while non-empty.
   */
  cc2ToggledButtonCells: number[];
  /**
   * CC2 engine: true when the level had more than one yellow teleporter at load, so a yellow pad is an item a player picks up
   * and sets down again (the pad list is then read live). Decided once by startLevelWorld and constant for the load; false
   * on every other level.
   */
  cc2YellowPadsAreItems: boolean;
  /** Ticks a shot takes per cell on this level (every launcher tile declares the same count); 0 without launchers. */
  shotStepTicks: number;
  /** The triggers wired to launchers, as the level declares them; static, empty when none. */
  launcherLinks: LauncherLink[];
  /** True while GameEngine.tick() runs: a shot fired then is still to be advanced by the same tick. */
  inTick: boolean;
  /**
   * CC2 engine: the uid of the bowling ball whose launch step (set down by a drop) is being played; lets its teleporter jump wait for
   * the step end although the drop is played outside the tick. Set and cleared inside launchRollingBall; transient, not snapshotted,
   * not in the hidden key.
   */
  cc2BallLaunchUid?: number;
  /** The launchers (by cell key) that already fired in this tick; a launcher fires at most once per tick. Transient. */
  firedLaunchers: Set<string>;
  /** Tick play started at (NO_PLAY_START_TICK until then); only turret levels and converted CC3D levels read it. */
  playStartTick: number;
  /** The level's signal network; undefined on a level without one, which every signal step then skips. */
  signals: SignalRuntime | undefined;
  statusBannerKey: string | null;
  nextEntityUid: number;
  rng: SeededRandom;

  // Lookups built once per level: these cells never change tile type during play.
  trapLinksByTrap: Map<string, TrapLink[]>;
  holdTrapButtons: GridPoint[];
  /** Block target cells of a level won by covering them; empty for any other level. */
  targetCells: GridPoint[];
  /** Teleporter cells by group: a jump lands on a teleporter of the same group only. */
  teleportersByGroup: Map<string, GridPoint[]>;
  /** Laser emitters of the level in reading order, with the direction each one fires in. */
  laserEmitters: Array<GridPoint & { dir: Direction }>;
  /** Laser receiver cells in reading order. */
  laserReceivers: GridPoint[];
  /** Laser gate cells in reading order; a gate cell stays a gate, only its open or closed form changes. */
  laserGates: GridPoint[];
  /** Pressure plate cells in reading order; empty on a level without plates. */
  plates: ChannelCell[];
  /** Hold door cells in reading order; a door cell stays a door, only its open or closed form changes. */
  holdDoors: ChannelCell[];
  // Derived from the grid and the entities, never snapshotted: rebuilt after load, restore and any change.
  /** Cells the laser emitters' beams cross (turret beams are kept apart in turretBeamCells). */
  beamCells: BeamCell[];
  /** Cells the turret beams cross; empty on a level without turrets. */
  turretBeamCells: BeamCell[];
  litReceiverCells: GridPoint[];
  /** True while a mirror on a beam path is sliding. */
  beamHasSlidingMirror: boolean;
  beamDirty: boolean;
  removedUids: Set<number>;
  /** Set when a rejected player move still altered the grid (revealed wall, opened door). */
  gridMutatedByMove: boolean;
  /** Set when a push that was refused still moved blocks (a chain that stopped partway): the move keeps its undo snapshot. */
  rejectedPushMovedBlocks: boolean;
  /** Set when a mirror player stepped during the move: a refused move that only moved mirrors still keeps its undo snapshot. */
  mirrorsMovedByMove: boolean;
  /** True while a two-key move makes its attempts: the mirror players are steered once with the decision, not per attempt. */
  mirrorsHeldBack: boolean;
  /** Pushes that moved a block other than the one pushed directly (a chain, partial ones included); a debug counter. */
  chainPushCount: number;
}

/**
 * What the engine modules call on each other and on the engine. The hooks
 * upward (`triggerButton`, `teleportEntity`) keep the module imports acyclic.
 */
export interface EpoxyContext {
  readonly world: EpoxyWorld;
  emitVisual(kind: EpoxyVisualKind, x: number, y: number, colorKey?: string): void;
  completeLevel(): void;
  checkTargetsWin(): void;
  /** Returns false when a clone spawned by the button killed the player. */
  triggerButton(x: number, y: number, action: ButtonAction): boolean;
  teleportEntity(entity: RuntimeEntity, fromX: number, fromY: number, dir: Direction, landOnPad?: boolean, pushedOut?: Direction): boolean;
  /**
   * CC2 engine, actor order: the player's decision at his place among the decisions of the pass (his early push). The engine
   * sets a no-op; a context built by hand may leave it out.
   */
  cc2PlayerDecides?(): void;
  /** CC2 engine, actor order: the player's turn at his place among the actions of the pass. The engine sets a no-op; a context built by hand may leave it out. */
  cc2PlayerActs?(): void;
  /**
   * CC2 engine, wave 31: the trap's ejection of the controlled player standing in it: the engine plays his forced out-of-turn step in his
   * facing. The engine sets it; a context built by hand may leave it out (the player then stays, as before).
   */
  cc2ReleaseTrappedPlayer?(): void;
}

/** The state of an engine before any level is loaded. */
export function createEpoxyWorld(): EpoxyWorld {
  return {
    level: undefined as unknown as CompiledLevel,
    terrain: [],
    items: [],
    entities: [],
    trapLinks: [],
    cloneLinks: [],
    player: undefined as unknown as PlayerState,
    parked: [],
    exitedPlayers: 0,
    swappedIn: null,
    shots: [],
    edgeMask: null,
    underlays: null,
    coveredToggleBits: 0,
    revealedCells: new Set<number>(),
    blockSplashes: new Map<number, number>(),
    blockExplosions: new Set<number>(),
    turnSpent: new Map<number, number>(),
    swivelEntry: new Map<number, Direction>(),
    railCells: new Map<number, RailCellState>(),
    toggleParity: 0,
    forceCycleTurn: 0,
    litCharges: [],
    hasDynamite: false,
    hasForceCycle: false,
    hasToggleClock: false,
    timerPaused: false,
    pausedTicks: 0,
    timerTicksRun: 0,
    chipsRemaining: 0,
    extraTimeSeconds: 0,
    extraTimeTicks: 0,
    levelBonusPoints: 0,
    levelScoreMultiplier: BASE_LEVEL_SCORE_MULTIPLIER,
    levelCompleted: false,
    hasTurrets: false,
    hasLaunchers: false,
    hasShots: false,
    ccRules: false,
    cc3dPace: false,
    entityPassSeen: new Set(),
    trapLatch: null,
    trapCells: [],
    ccMonsterClock: 0,
    cc2PlayerView: undefined,
    ccGenerators: null,
    cc2DeferredSinkEdges: [],
    cc2ToggledButtonCells: [],
    cc2YellowPadsAreItems: false,
    ccSlots: [],
    ccPlans: new Map<number, Direction | null>(),
    ccArrivals: [],
    ccArrivalsRunning: false,
    ccPassOpen: false,
    shotStepTicks: 0,
    launcherLinks: [],
    inTick: false,
    firedLaunchers: new Set<string>(),
    playStartTick: NO_PLAY_START_TICK,
    signals: undefined,
    statusBannerKey: null,
    nextEntityUid: 1,
    rng: new SeededRandom(0),
    trapLinksByTrap: new Map<string, TrapLink[]>(),
    holdTrapButtons: [],
    targetCells: [],
    teleportersByGroup: new Map<string, GridPoint[]>(),
    laserEmitters: [],
    laserReceivers: [],
    laserGates: [],
    plates: [],
    holdDoors: [],
    beamCells: [],
    turretBeamCells: [],
    litReceiverCells: [],
    beamHasSlidingMirror: false,
    beamDirty: true,
    removedUids: new Set<number>(),
    gridMutatedByMove: false,
    rejectedPushMovedBlocks: false,
    mirrorsMovedByMove: false,
    mirrorsHeldBack: false,
    chainPushCount: 0
  };
}

/** True when the level has a turret now, or a clone machine that may spawn one. */
export function levelHasTurrets(w: EpoxyWorld): boolean {
  if (w.entities.some((e) => ConfigRegistry.getEntityDef(e.type)?.turretBeam !== undefined)) return true;
  return w.cloneLinks.some((link) => ConfigRegistry.getEntityDef(link.templateType)?.turretBeam !== undefined);
}

/**
 * The cells that bar ghosts on a CC2-engine level: the custom floors and custom walls the import listed, bounds-checked
 * against the grid. Undefined on every other level, and when the level lists none.
 */
export function buildGhostBar(level: CompiledLevel, width: number, height: number): Set<number> | undefined {
  const listed = level.cc2?.ghostBarCells;
  if (listed === undefined || listed.length === 0) return undefined;
  const cells = new Set<number>();
  for (const cell of listed) {
    if (Number.isInteger(cell) && cell >= 0 && cell < width * height) cells.add(cell);
  }
  return cells.size > 0 ? cells : undefined;
}

/** The id of the CC2 blue pad, the only pad that follows wire networks. */
export const CC2_WIRED_PAD_ID = 'teleport_blue';

/**
 * CC2 engine: the wired blue pad networks of the import, as cell -> network index. Undefined (the whole list ignored) when the list is
 * malformed, or when a listed cell is out of the grid, listed twice or no longer holds a blue pad (an edited or resized level): a
 * stale list must not split the pads.
 */
export function buildCc2PadNets(level: CompiledLevel, terrain: string[][]): Map<number, number> | undefined {
  const nets: unknown = level.cc2?.teleportNets;
  if (!Array.isArray(nets)) return undefined;
  const width = terrain[0]?.length ?? 0;
  const map = new Map<number, number>();
  for (let n = 0; n < nets.length; n++) {
    const net: unknown = nets[n];
    if (!Array.isArray(net) || net.length === 0) return undefined;
    for (const cell of net) {
      if (!Number.isInteger(cell) || cell < 0 || cell >= width * terrain.length || map.has(cell)) return undefined;
      if (terrain[Math.floor(cell / width)][cell % width] !== CC2_WIRED_PAD_ID) return undefined;
      map.set(cell, n);
    }
  }
  return map.size > 0 ? map : undefined;
}

/** CC2 engine: the list ordinal an actor without one stands for (add_actor appends it, so it counts as listed last). */
export const UNLISTED_ACTOR_ORDINAL = Number.MAX_SAFE_INTEGER;

/**
 * CC2 engine: numbers every actor (entities and players) in the reading order of the load grid, which is the order the
 * source lists them in. Entities spawned later keep no ordinal and count as after every other. Any other level is left
 * without ordinals, so nothing about it reaches its snapshots or hash.
 */
export function assignListOrdinals(w: EpoxyWorld): void {
  for (const e of w.entities) delete e.listOrdinal;
  for (const p of playersOf(w)) delete p.listOrdinal;
  if (!usesCc2Engine(w.level)) return;
  const width = mapWidth(w);
  const actors: { cell: number; assign: (ordinal: number) => void }[] = [];
  for (const e of w.entities) actors.push({ cell: e.y * width + e.x, assign: (ordinal) => { e.listOrdinal = ordinal; } });
  for (const p of playersOf(w)) actors.push({ cell: p.y * width + p.x, assign: (ordinal) => { p.listOrdinal = ordinal; } });
  actors.sort((a, b) => a.cell - b.cell);
  actors.forEach((actor, ordinal) => actor.assign(ordinal));
}

/** True once a blast removed a cell from the ghost bar (the set holds fewer cells than it held at load). */
export function ghostBarEdited(w: EpoxyWorld): boolean {
  return w.ghostBar !== undefined && w.ghostBar.size !== (w.ghostBarLoadSize ?? w.level.cc2?.ghostBarCells?.length ?? 0);
}

/** Classic CC1 import on the frozen Lynx engine: not the CC2 engine, not a converted CC3D level at its own pace. */
export function isClassicCc1(w: EpoxyWorld): boolean {
  return w.ccRules && !usesCc2Engine(w.level) && !w.cc3dPace;
}

export function buildLevelLookups(w: EpoxyWorld): void {
  w.edgeMask = cellEdgeMask(w.level);
  // Blasted walls, the mirror players' memory and the ghost bar of the last level must not leak into this one.
  w.blastedEdgeMask = undefined;
  w.mirrorMove = undefined;
  w.ghostBar = buildGhostBar(w.level, w.terrain[0]?.length ?? 0, w.terrain.length);
  w.cc2PadNets = buildCc2PadNets(w.level, w.terrain);
  w.ghostBarLoadSize = w.ghostBar?.size;
  assignListOrdinals(w);
  w.hasTurrets = levelHasTurrets(w);
  w.launcherLinks = (w.level.launcherLinks ?? []).map((l) => ({ ...l }));
  w.hasLaunchers = false;
  w.hasShots = false;
  w.ccRules = usesCcRules(w.level);
  w.cc3dPace = !w.ccRules && isConvertedCc3dLevel(w.level);
  if (isClassicCc1(w)) {
    // Frozen Lynx engine (buttons.ts): a button works only its first link whose target has the right tile at load.
    const topTile = (x: number, y: number): TileDefinition => ConfigRegistry.getTile(w.terrain[y]?.[x]);
    w.trapLinks = firstValidLinksOf(w.trapLinks, (l) => ({ x: l.trapX, y: l.trapY }), topTile, (tile) => tile.isTrap === true);
    w.cloneLinks = firstValidLinksOf(w.cloneLinks, (l) => ({ x: l.clonerX, y: l.clonerY }), topTile, (tile) => tile.isCloneMachine === true);
  }
  // The actor order and the mirror cadence are decided here, once per level; the per-pass sets and the stored input start empty.
  const hasMirror = (type: string): boolean => ConfigRegistry.getEntityDef(type)?.mirrorsCharacter !== undefined;
  const cc2Level = usesCc2Engine(w.level) && !w.cc3dPace;
  // Lexy keeps every player in the actor list (game.js 531-541): several players keep the actor order too.
  w.cc2ActorOrder = cc2Level && w.ccRules ? true : undefined;
  w.cc2MirrorCadence = cc2Level && (w.entities.some((e) => hasMirror(e.type)) || w.cloneLinks.some((link) => hasMirror(link.templateType))) ? true : undefined;
  w.cc2PendingDecision = undefined;
  w.cc2TurnSeen = undefined;
  w.cc2MovingAtDecision = undefined;
  w.cc2PushedLate = undefined;
  w.cc2SkipTurn = undefined;
  delete w.cc2IceMelters;
  delete w.cc2ProbeKills;
  delete w.cc2TurnAhead;
  delete w.cc2JetAtTurn;
  w.trapLatch = null;
  w.shotStepTicks = 0;
  w.shots = [];
  w.firedLaunchers.clear();
  w.inTick = false;
  w.turretBeamCells = [];
  w.underlays = underlayMap(w.level);
  // The cells that hold a trap, or hide one under a removable top that may be gone later (read to fill the latch).
  w.trapCells = [];
  if (w.cc3dPace || usesCc2Engine(w.level)) {
    w.level.terrain.forEach((row, y) =>
      row.forEach((id, x) => {
        const hidden = underlayAt(w.underlays, row.length, x, y);
        if (ConfigRegistry.getTile(id).isTrap || (hidden !== undefined && ConfigRegistry.getTile(hidden).isTrap)) w.trapCells.push(y * row.length + x);
      })
    );
  }
  w.coveredToggleBits = 0;
  w.revealedCells = new Set<number>();
  w.blockSplashes = new Map<number, number>();
  w.blockExplosions = new Set<number>();
  w.turnSpent = new Map<number, number>();
  w.toggleParity = 0;
  w.forceCycleTurn = 0;
  w.litCharges = [];
  w.hasDynamite = w.items.some((row) => row.some((id) => id !== null && ConfigRegistry.getTile(id).cc2Dynamite === true));
  w.hasForceCycle = false;
  w.hasToggleClock = false;
  w.timerPaused = false;
  w.pausedTicks = 0;
  w.timerTicksRun = 0;
  w.trapLinksByTrap.clear();
  for (const link of w.trapLinks) {
    const key = cellKey(link.trapX, link.trapY);
    const list = w.trapLinksByTrap.get(key);
    if (list) {
      list.push(link);
    } else {
      w.trapLinksByTrap.set(key, [link]);
    }
  }

  w.holdTrapButtons = [];
  w.targetCells = [];
  w.laserEmitters = [];
  w.laserReceivers = [];
  w.laserGates = [];
  w.plates = [];
  w.holdDoors = [];
  const coversTargets = w.level.winRule === 'targets';
  w.teleportersByGroup.clear();
  const width = mapWidth(w);
  for (let y = 0; y < w.terrain.length; y++) {
    for (let x = 0; x < w.terrain[y].length; x++) {
      registerDevices(w, x, y, w.terrain[y][x], coversTargets);
      if (ConfigRegistry.getTile(w.terrain[y][x]).forceCycle === true) w.hasForceCycle = true;
      // A device hidden under a removable top is listed too; every use checks that the top is that device now.
      const hidden = underlayAt(w.underlays, width, x, y);
      if (hidden !== undefined) {
        registerDevices(w, x, y, hidden, coversTargets);
        w.coveredToggleBits |= toggleParityBitOf(ConfigRegistry.getTile(hidden));
        if (ConfigRegistry.getTile(hidden).forceCycle === true) w.hasForceCycle = true;
      }
    }
  }
  w.hasToggleClock = w.items.some((row) => row.some((id) => id !== null && ConfigRegistry.getTile(id).togglesTimer === true));
  // A level that places a hurl stone has shots too, though it may have no launcher.
  w.hasShots = w.hasLaunchers || w.items.some((row) => row.some((id) => id !== null && ConfigRegistry.getTile(id).collectible === 'stone'));
}

/** Sound played when an actor arrives on a toggle switch. */
const TOGGLE_SWITCH_SFX = 'button';

/** Monster step factor when no held boots slow the monsters. */
const NORMAL_MONSTER_SLOWDOWN = 1;

/**
 * How many times longer every monster takes per step: the largest slowsMonsters among the boots the player
 * holds, 1 when none slows them. Only the boots of the controlled player count, as for haste: a mirror or parked
 * player holding the charm does not slow anything. Sliding blocks, the player and the timer never read it.
 */
export function monsterSlowdown(w: EpoxyWorld): number {
  let factor = NORMAL_MONSTER_SLOWDOWN;
  for (const bootId of w.player.boots) {
    factor = Math.max(factor, ConfigRegistry.getTile(bootId).slowsMonsters ?? NORMAL_MONSTER_SLOWDOWN);
  }
  return factor;
}

/** Whether the countdowns of a converted CC3D level (cc3dCountdown) run at half speed now. */
export function slowsCountdowns(w: EpoxyWorld): boolean {
  return w.cc3dPace && monsterSlowdown(w) > NORMAL_MONSTER_SLOWDOWN;
}

/** Player step factor when no held boots haste the player. */
const NORMAL_PLAYER_HASTE = 1;

/**
 * How many times faster the player walks: the largest hastesPlayer among the boots held, exactly 1 when none
 * hastes the player. Ice and force floor timings never read it.
 */
export function playerHaste(w: EpoxyWorld): number {
  let factor = NORMAL_PLAYER_HASTE;
  for (const bootId of w.player.boots) {
    factor = Math.max(factor, ConfigRegistry.getTile(bootId).hastesPlayer ?? NORMAL_PLAYER_HASTE);
  }
  return factor;
}

/**
 * Lists the devices of the grid again, from the terrain as it is now. Dynamite turns terrain into floor, so a device it
 * destroyed must leave the lists the laser, hold door, plate and teleporter passes walk. A device hidden under a removable
 * top stays listed, as at load.
 */
export function rebuildDeviceLookups(w: EpoxyWorld): void {
  w.holdTrapButtons = [];
  w.targetCells = [];
  w.laserEmitters = [];
  w.laserReceivers = [];
  w.laserGates = [];
  w.plates = [];
  w.holdDoors = [];
  w.teleportersByGroup.clear();
  const coversTargets = w.level.winRule === 'targets';
  const width = mapWidth(w);
  for (let y = 0; y < w.terrain.length; y++) {
    for (let x = 0; x < w.terrain[y].length; x++) {
      registerDevices(w, x, y, w.terrain[y][x], coversTargets);
      const hidden = underlayAt(w.underlays, width, x, y);
      if (hidden !== undefined) registerDevices(w, x, y, hidden, coversTargets);
    }
  }
}

/** Lists the cell in the device lookups its terrain belongs to. */
function registerDevices(w: EpoxyWorld, x: number, y: number, terrainId: string, coversTargets: boolean): void {
  const tile = ConfigRegistry.getTile(terrainId);
  if (tile.buttonAction === 'hold_trap') w.holdTrapButtons.push({ x, y });
  if (tile.laserEmitter) w.laserEmitters.push({ x, y, dir: tile.laserEmitter });
  if (tile.shotLauncher) {
    w.hasLaunchers = true;
    w.shotStepTicks = tile.shotLauncher.stepTicks;
  }
  if (tile.laserReceiverGroup !== undefined) w.laserReceivers.push({ x, y });
  if (tile.laserGateGroup !== undefined) w.laserGates.push({ x, y });
  if (tile.plateColor !== undefined) w.plates.push({ x, y, color: tile.plateColor });
  if (tile.holdDoorColor !== undefined) w.holdDoors.push({ x, y, color: tile.holdDoorColor });
  if (coversTargets && terrainId === BLOCK_TARGET_TILE_ID) w.targetCells.push({ x, y });
  if (tile.isTeleporter) {
    const group = tile.teleportGroup ?? DEFAULT_TELEPORT_GROUP;
    const list = w.teleportersByGroup.get(group);
    if (list) {
      list.push({ x, y });
    } else {
      w.teleportersByGroup.set(group, [{ x, y }]);
    }
  }
}

/**
 * Whether the cell still hides its underlay: it has one, still holds the top the level started with and has
 * not revealed it yet.
 */
export function isCovered(w: EpoxyWorld, x: number, y: number): boolean {
  const width = mapWidth(w);
  return (
    underlayAt(w.underlays, width, x, y) !== undefined &&
    w.terrain[y][x] === w.level.terrain[y][x] &&
    !w.revealedCells.has(y * width + x)
  );
}

/**
 * The groups of the laser receivers that are lit now. A receiver hidden under a removable top is no
 * receiver until revealed: only the terrain at a lit cell counts.
 */
export function litLaserGroups(w: EpoxyWorld): Set<string> {
  const litGroups = new Set<string>();
  for (const { x, y } of w.litReceiverCells) {
    const group = ConfigRegistry.getTile(w.terrain[y][x]).laserReceiverGroup;
    if (group !== undefined) litGroups.add(group);
  }
  return litGroups;
}

/**
 * The terrain a removable top reveals at the cell when the player removes it, or null when the cell
 * hides none, no longer holds the top the level started with, or has already revealed it. Pure: it
 * records nothing (see takeRevealedTerrain).
 */
export function revealedTerrain(w: EpoxyWorld, x: number, y: number): string | null {
  if (!isCovered(w, x, y)) return null;
  const hidden = underlayAt(w.underlays, mapWidth(w), x, y) as string;
  const tile = ConfigRegistry.getTile(hidden);
  // A toggle wall or flame jet shows the form the presses of its family have left it in.
  const parityBit = toggleParityBitOf(tile);
  if (parityBit !== 0 && (w.toggleParity & parityBit) !== 0) return toggleWallOtherForm(tile) ?? hidden;
  // A hold door shows the form its colour's plates call for now.
  if (tile.holdDoorColor !== undefined && tile.holdDoorTogglesTo !== undefined) {
    const wantsOpen = visibleHoldDoorForm(w, tile.holdDoorColor) ?? holdColorsOpen(w).get(tile.holdDoorColor) === true;
    return tile.holdDoorOpen === wantsOpen ? hidden : tile.holdDoorTogglesTo;
  }
  // A laser gate shows the form its receivers call for now: open while its group is lit.
  if (tile.laserGateGroup !== undefined && tile.laserGateTogglesTo !== undefined) {
    const wantsOpen = litLaserGroups(w).has(tile.laserGateGroup);
    return tile.laserGateOpen === wantsOpen ? hidden : tile.laserGateTogglesTo;
  }
  return hidden;
}

/** Like revealedTerrain, and marks the cell as revealed when it hides something. Called where the reveal happens. */
export function takeRevealedTerrain(w: EpoxyWorld, x: number, y: number): string | null {
  const revealed = revealedTerrain(w, x, y);
  if (revealed !== null) w.revealedCells.add(y * mapWidth(w) + x);
  return revealed;
}

/** Whether a tile is a fish gate that lets every mover in now: no chip is left to collect. */
export function isOpenFishGate(w: EpoxyWorld, tile: TileDefinition): boolean {
  return tile.fishGate === true && w.chipsRemaining <= 0;
}

/**
 * A block or monster has entered an open fish gate: the gate turns into what it hid, or into its unlock terrain, the
 * way it does under the player (same sound and visual). The caller judges the arrival on what shows afterwards.
 * Does nothing on any other cell.
 */
export function consumeFishGate(ctx: EpoxyContext, x: number, y: number): void {
  const w = ctx.world;
  const tile = ConfigRegistry.getTile(w.terrain[y][x]);
  if (!isOpenFishGate(w, tile)) return;
  w.terrain[y][x] = takeRevealedTerrain(w, x, y) ?? (tile.transformsToOnUnlock || FLOOR_TILE_ID);
  AudioManager.playSfx('socket');
  ctx.emitVisual('unlock', x, y, 'yellow');
}

/** The open (true) or closed (false) form of a hold door of the colour in plain sight, undefined when none is. */
function visibleHoldDoorForm(w: EpoxyWorld, color: ChannelColor): boolean | undefined {
  for (const door of w.holdDoors) {
    const tile = ConfigRegistry.getTile(w.terrain[door.y][door.x]);
    if (tile.holdDoorColor === color && tile.holdDoorOpen !== undefined) return tile.holdDoorOpen;
  }
  return undefined;
}

/**
 * Whether each colour's hold doors are called open by its plates: open while the colour has at least one
 * plate and every one is pressed. A plate hidden under a cell that still holds its original top counts in
 * the total and is never pressed. A colour with no plate is absent from the map (its doors stay shut).
 */
export function holdColorsOpen(w: EpoxyWorld): Map<ChannelColor, boolean> {
  const open = new Map<ChannelColor, boolean>();
  const width = mapWidth(w);
  for (const plate of w.plates) {
    let pressed: boolean;
    if (ConfigRegistry.getTile(w.terrain[plate.y][plate.x]).plateColor === plate.color) {
      pressed = pressesPlate(w, plate.x, plate.y, plate.color);
    } else if (
      isCovered(w, plate.x, plate.y) &&
      ConfigRegistry.getTile(underlayAt(w.underlays, width, plate.x, plate.y) as string).plateColor === plate.color
    ) {
      pressed = false;
    } else {
      continue;
    }
    open.set(plate.color, (open.get(plate.color) ?? true) && pressed);
  }
  // A sink of the signal network counts as a pressed plate of its colour when on and an unpressed one when off.
  if (w.signals !== undefined) {
    for (const index of w.signals.network.sinkIndexes) {
      const color = w.signals.defs.get(index)?.color;
      if (color === undefined) continue;
      // A sink whose door was destroyed (no hold door of its colour left in its cell, visible or covered) counts for nothing.
      const cell = w.signals.network.nodes[index].cell;
      const cx = cell % width;
      const cy = Math.floor(cell / width);
      const hasDoor =
        ConfigRegistry.getTile(w.terrain[cy]?.[cx]).holdDoorColor === color ||
        (isCovered(w, cx, cy) && ConfigRegistry.getTile(underlayAt(w.underlays, width, cx, cy) as string).holdDoorColor === color);
      if (!hasDoor) continue;
      open.set(color, (open.get(color) ?? true) && signalSinkOn(w, index));
    }
  }
  return open;
}

/** True when the player holds the item: a key of that colour, or those boots. */
export function holdsItem(w: EpoxyWorld, itemId: string): boolean {
  return (w.player.keys[itemId] || 0) > 0 || w.player.boots.has(itemId);
}

export function isEdgeBlocked(
  w: EpoxyWorld,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  dir: Direction,
  beam = false,
  rail: RailActor = 'walker'
): boolean {
  if (isEdgeBlockedAt(w.terrain, w.edgeMask, fromX, fromY, toX, toY, dir, beam)) return true;
  // The tracks of a Chip's Challenge 2 track cell stop walkers, slides and blocks, never a beam or a shot.
  return !beam && w.railCells.size > 0 && railEdgeBlocked(w, fromX, fromY, toX, toY, dir, rail);
}

/**
 * Whether the player may stand on a tile: it must be passable and must not
 * bar an item they carry, on the terrain or through a no-sign on the item layer
 * (itemId, the item of the same cell). Walking and teleporting share this rule.
 */
export function canPlayerEnter(w: EpoxyWorld, tile: TileDefinition, itemId?: string | null): boolean {
  if (!tile.passableByPlayer) return false;
  const character = playerCharacterOf(w);
  // A gender sign is a wall for the other character; the boots a character needs on dirt and gravel are checked here too.
  if (tile.characterOnly !== undefined && tile.characterOnly !== character) return false;
  const neededBoots = tile.bootsForCharacter?.[character];
  if (neededBoots !== undefined && !w.player.boots.has(neededBoots)) return false;
  if (tile.forbiddenItem && holdsItem(w, tile.forbiddenItem)) return false;
  // A no-sign lying on the item layer bars the same way, and the terrain under it keeps working.
  return !barsCarriedItem(w, itemId);
}

/**
 * CC2 engine: whether the hook of a player pulled this monster or mirror since its last step (Lexy is_pulled) and the cell holds a live
 * player. It is blocked there and does not kill him (Lexy _check_for_player_death, game.js:2042-2068; CC2LP1 110).
 */
export function pulledIntoPlayer(w: EpoxyWorld, actor: RuntimeEntity, x: number, y: number): boolean {
  return actor.cc2Pulled === true && playerAtCell(w, x, y)?.alive === true;
}

/**
 * CC2 engine, actor order: the player holding the hook, at (x, y) and free to step `dir`, pulls the monster or mirror at rest behind him
 * (Lexy check_movement, game.js:2127-2146). A block takes cc2PendingPull instead. `clearedAtOnce` names the one whose own decision, still to
 * come in this phase, would clear the flag again (Lexy game.js:993-998).
 */
export function markPulled(w: EpoxyWorld, x: number, y: number, dir: Direction, clearedAtOnce?: (e: RuntimeEntity) => boolean): void {
  if (!usesCc2Engine(w.level) || w.cc3dPace || w.cc2ActorOrder !== true) return;
  const vec = DIRECTION_VECTORS[dir];
  const behind = getEntityAt(w, x - vec.dx, y - vec.dy);
  if (behind === undefined || behind.kind !== 'monster' || behind.cooldownTicks > 0 || clearedAtOnce?.(behind) === true) return;
  behind.cc2Pulled = true;
}

/** Whether the item layer holds a no-sign for an item the player carries. */
function barsCarriedItem(w: EpoxyWorld, itemId: string | null | undefined): boolean {
  if (!itemId) return false;
  const barred = ConfigRegistry.getTile(itemId).forbiddenItem;
  return barred !== undefined && holdsItem(w, barred);
}

/**
 * The character the controlled player is now: its own character, which is the level's (Chip unless the level names
 * another) until a transmogrifier switches it. Each player of a level with several has its own.
 */
export function playerCharacterOf(w: EpoxyWorld): PlayerCharacter {
  return w.player.character ?? w.level.character ?? DEFAULT_PLAYER_CHARACTER;
}

/** A copy of the step-end effects waiting on a player of a converted CC3D level. */
export function copyCc3dArrival(a: Cc3dPlayerArrival): Cc3dPlayerArrival {
  return {
    ...(a.press !== undefined ? { press: { ...a.press } } : {}),
    ...(a.chip !== undefined ? { chip: { ...a.chip } } : {}),
    ...(a.teleport !== undefined ? { teleport: { ...a.teleport } } : {}),
    ...(a.opening !== undefined ? { opening: { ...a.opening } } : {}),
    ...(a.pulse !== undefined ? { pulse: { ...a.pulse } } : {}),
    ...(a.brown !== undefined ? { brown: { ...a.brown } } : {}),
    ...(a.transmogrify !== undefined ? { transmogrify: { ...a.transmogrify } } : {}),
    ...(a.bomb !== undefined ? { bomb: { ...a.bomb } } : {}),
    ...(a.hazard !== undefined ? { hazard: { ...a.hazard } } : {}),
    ...(a.exit !== undefined ? { exit: { ...a.exit } } : {})
  };
}

/** A copy of the apparent player position of a CC2-engine level. */
export function copyCc2PlayerView(v: Cc2PlayerView): Cc2PlayerView {
  return { ...v };
}

/** A copy of the input stored for the player's turn on a CC2-engine level. */
export function copyPendingDecision(d: Cc2PendingDecision): Cc2PendingDecision {
  return {
    ...d,
    dirs: [...d.dirs],
    ...(d.actions !== undefined ? { actions: d.actions.map((a) => ({ ...a })) } : {}),
    ...(d.blockedAtDecision !== undefined ? { blockedAtDecision: [...d.blockedAtDecision] } : {})
  };
}

/** The search key of the apparent player position: empty when there is none. */
export function cc2PlayerViewKey(w: EpoxyWorld): string {
  const v = w.cc2PlayerView;
  if (v === undefined) return '';
  return `${v.x}.${v.y}${v.dir}${v.cooldown}/${v.cooldown === 0 ? 1 : v.stepLength}`;
}

/**
 * CC2 engine: whether the cell is a pad that sends back to itself (an unpowered red pad). A forced exit refused there is tried again
 * until a way opens or the pad gets its power (Lexy teleport-forever, game.js:1211).
 */
export function padHoldsExit(w: EpoxyWorld, x: number, y: number): boolean {
  return usesCc2Engine(w.level) && !w.cc3dPace && ConfigRegistry.getTile(w.terrain[y]?.[x]).teleportsToSelf === true;
}

/**
 * The prefix that opens each part of the hidden state key, one per part. Two parts that share a prefix read as one, so two worlds that
 * differ in one of them can give the same key: every value is unique (cc2HiddenStatePrefixes.test.ts keeps it so).
 */
export const HIDDEN_KEY_PREFIX = {
  modifier: 'm',
  gates: 'g',
  counters: 'c',
  blackButtons: 'K',
  delayedFeed: 'H',
  deferredEdges: 'd',
  steers: 's',
  queuedPresses: 'y',
  brownHeld: 'b',
  toggledButtons: 'x',
  teleportJumps: 'j',
  pendingPresses: 'p',
  tankMarks: 'w',
  blockBluePresses: 'r',
  tools: 't',
  heldKeys: 'k',
  atLoad: 'l',
  slideArrived: 'a',
  pendingPushes: 'q',
  pendingPulls: 'u',
  cloneFrames: 'F',
  deferredForceDraw: 'D',
  slideFrames: 'R',
  iceRefused: 'I',
  playerMarks: 'P',
  prePassDone: 'Q',
  keyRefused: 'U',
  wireFrameNext: 'W',
  heldForceWays: 'V',
  preMoved: 'O',
  belts: 'B',
  softPads: 'f',
  exits: 'X',
  padHeld: 'h',
  entityExits: 'n',
  bumpsDue: 'bump',
  pendingDecision: 'S',
  trapShut: 'T',
  mirrorMove: 'M',
  pushedSteps: 'i',
  trapHeld: 'o',
  stepEnded: 'e',
  pressMarks: 'Z',
  pulled: 'A',
  trapArrival: 'L',
  padJump: 'N',
  pulses: 'z',
  dropBall: 'v',
  heldBurns: 'J',
  blastedEdges: 'E',
  ghostBar: 'G',
  stepEndFrame2: 'Y',
  stepEndFrame0: 'C',
  jumpDue: 'jd'
} as const;

/** The step-end frame marks of a monster the hook of the player reads, with the state key part each one writes. */
const STEP_FRAME_MARK_PARTS: ReadonlyArray<readonly [string, 'cc2StepEndsInFrame2' | 'cc2StepEndsInFrame0']> = [
  [HIDDEN_KEY_PREFIX.stepEndFrame2, 'cc2StepEndsInFrame2'],
  [HIDDEN_KEY_PREFIX.stepEndFrame0, 'cc2StepEndsInFrame0']
];

/** Per network: the nodes with a wire into a delayed gate or memory node. A network never changes once built, so it is read once. */
const delayedFeedCache = new WeakMap<SignalNetwork, ReadonlySet<number>>();

/** The indexes of the nodes a wire of a delayed gate or memory node leaves (cached per network, see delayedFeedCache). */
export function sourcesFeedingDelayedSinks(network: SignalNetwork): ReadonlySet<number> {
  let feeding = delayedFeedCache.get(network);
  if (feeding === undefined) {
    const found = new Set<number>();
    for (const node of network.nodes) {
      if (!DELAYED_GATE_KINDS.has(node.kind) && !DELAYED_MEMORY_KINDS.has(node.kind)) continue;
      for (const wire of node.wires) found.add(wire.from);
    }
    feeding = found;
    delayedFeedCache.set(network, feeding);
  }
  return feeding;
}

/**
 * The search key of the rule state a CC2-engine level keeps beyond the grid and that changes what happens next: the blob
 * modifier, the sink edges deferred to the next tick, the pending steer of each yellow tank, the buttons a rolling ball
 * toggled, the teleports waiting for the turn of their monster, and the tools and keys held by the actors. Empty when none is set.
 */
export function cc2HiddenStateKey(w: EpoxyWorld): string {
  const parts: string[] = [];
  // Passes are stored relative to the running one: the same position reached at another time must give the same key.
  const pass = currentEntityPass(w);
  const modifier = w.ccGenerators?.blobModifier;
  if (modifier !== undefined) parts.push(`${HIDDEN_KEY_PREFIX.modifier}${modifier}`);
  // A gate-delay network reads its gates' outputs of the last settle, so those outputs (and the latch bits) are state. A network with
  // no delayed gate and no latch has none: its key stays as it was before the gate delay.
  const network = w.signals?.network;
  // A counter keeps state too (its value, its underflow output and the inputs it last read), and on a gate-delay network the outputs of
  // data latches and counters are delayed like those of the gates.
  const keepsGateState = network?.nodes.some((node) => DELAYED_GATE_KINDS.has(node.kind) || node.kind === 'latch' || node.kind === 'dlatch' || node.kind === 'counter') === true;
  if (network?.gateDelay === true && keepsGateState && w.signals !== undefined) {
    const { lastOutputs, latchBits, counterValues, counterUnderflow, counterSeen } = w.signals.state;
    const isDelayed = (kind: SignalNodeKind): boolean => DELAYED_GATE_KINDS.has(kind) || kind === 'dlatch' || kind === 'counter';
    const delayed = network.nodes.map((node, i) => (isDelayed(node.kind) && lastOutputs[i] === true ? '1' : '0')).join('');
    parts.push(`${HIDDEN_KEY_PREFIX.gates}${delayed}/${latchBits.map((bit) => (bit ? '1' : '0')).join('')}`);
    if (counterValues !== undefined) {
      const counters = network.nodes.flatMap((node, i) => (node.kind === 'counter' ? [`${counterValues[i]}${counterUnderflow?.[i] === true ? 'u' : ''}${counterSeen?.[i] ?? 0}`] : []));
      parts.push(`${HIDDEN_KEY_PREFIX.counters}${counters.join(',')}`);
    }
  }
  // A black button of a gate-delay network is a two-bit register (the level it emits and the level it read, see blackNext): both bits are
  // state. Omitted while every bit is on, so a level without a black button, or one at rest, keeps the key it had.
  if (network?.gateDelay === true && !w.cc3dPace && w.signals !== undefined) {
    const { lastOutputs, blackNext } = w.signals.state;
    const blackBits = network.sourceIndexes
      .filter((i) => w.signals?.defs.get(i)?.sample === 'inverted')
      .map((i) => `${lastOutputs[i] === true ? '1' : '0'}${blackNext?.[i] !== false ? '1' : '0'}`);
    if (blackBits.some((bits) => bits !== '11')) parts.push(`${HIDDEN_KEY_PREFIX.blackButtons}${blackBits.join(',')}`);
  }
  // A source keeps the level it emitted at the last wire phase: between two ticks (see keepEmittedLevels), and with one player too, since an
  // arrival at rest emits only at the next frame-1 phase, so the level and the position differ at a tick end. A source a delayed gate reads
  // is therefore state once it is on: the gate reads that level at its next step. Black buttons have their own part (K above). Omitted
  // while every such source is off, and off the CC3D pace.
  if (network?.gateDelay === true && !w.cc3dPace && w.signals !== undefined) {
    const { lastOutputs } = w.signals.state;
    const feeding = sourcesFeedingDelayedSinks(network);
    const sourceBits = network.sourceIndexes
      .filter((i) => feeding.has(i) && w.signals?.defs.get(i)?.sample !== 'inverted')
      .map((i) => (lastOutputs[i] === true ? '1' : '0'));
    if (sourceBits.includes('1')) parts.push(`${HIDDEN_KEY_PREFIX.delayedFeed}${sourceBits.join('')}`);
  }
  // A deferred edge keeps the choice made when it was raised: a straight one fires with the direct sinks, the others with the gates.
  if (w.cc2DeferredSinkEdges.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.deferredEdges}${w.cc2DeferredSinkEdges.map((e) => `${e.cell}${e.rising ? '+' : '-'}${e.straight === true ? 's' : ''}`).join(',')}`);
  const steers = w.entities.filter((e) => e.pendingSteer !== undefined).map((e) => `${e.uid}${e.pendingSteer}${e.pendingSteerDue !== undefined ? e.pendingSteerDue - pass : ''}`);
  if (steers.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.steers}${steers.join(',')}`);
  // The tanks with a queued press: each press as its direction and its pass-relative due.
  const queued = w.entities
    .filter((e) => (e.cc2SteerQueue?.length ?? 0) > 0)
    .map((e) => `${e.uid}:${(e.cc2SteerQueue ?? []).map((press) => `${press.dir}${press.due - pass}${press.early === true ? 'e' : ''}${press.press !== undefined ? `f${press.press.frame}o${press.press.ordinal ?? ''}` : ''}`).join('/')}`);
  if (queued.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.queuedPresses}${queued.join(',')}`);
  if (w.cc2BrownHeld !== undefined) parts.push(`${HIDDEN_KEY_PREFIX.brownHeld}${w.cc2BrownHeld.join(',')}`);
  if (w.cc2ToggledButtonCells.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.toggledButtons}${w.cc2ToggledButtonCells.join(',')}`);
  // A teleport waiting for the turn of its monster decides where that monster stands next: part of the state.
  // A green pad jump applies at the frame point its step ends in, not in its monster's turn: told apart with that frame.
  const jumps = w.ccArrivals.filter((a) => a.teleport === true).map((a) => `${a.uid}@${a.due - pass}${a.greenPad === true ? `g${a.cc2EndFrame ?? 1}` : ''}`);
  if (jumps.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.teleportJumps}${jumps.join(',')}`);
  // A clone's press waiting for its step end decides what fires next. Ordinary queued monster presses stay out of the key.
  // An afterPass press (the press of a frame-0 pre-pass monster step) applies at another moment than a plain one, so it is told apart.
  // A green press tagged with its end frame applies at that frame's point: it is told apart with the frame.
  const presses = w.ccArrivals
    .filter((a) => a.stepEnd === true || a.afterPass === true || (a.cc2EndFrame !== undefined && a.greenPad !== true))
    .map((a) => `${a.uid}@${a.due - pass}${a.stepEnd === true ? 's' : a.afterPass === true ? 'a' : `t${a.cc2EndFrame}`}`);
  if (presses.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.pendingPresses}${presses.join(',')}`);
  // A blue-button mark waits for the decision of its tank (CC2 engine, off the CC3D pace): two worlds that differ only by it act differently.
  const marked = w.entities.filter((e) => e.tankTurn !== undefined).map((e) => e.uid);
  if (marked.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.tankMarks}${marked.join(',')}`);
  // The blue press of a block a trap ejected waits for its due: told apart with it.
  const blockBlue = w.ccArrivals.filter((a) => a.action === BLUE_REVERSE_ACTION && a.stepEnd !== true).map((a) => `${a.uid}@${a.due - pass}`);
  if (blockBlue.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.blockBluePresses}${blockBlue.join(',')}`);
  const tools = w.entities.filter((e) => e.heldTools !== undefined && e.heldTools.length > 0).map((e) => `${e.uid}:${(e.heldTools as string[]).join('+')}`);
  if (tools.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.tools}${tools.join(',')}`);
  const keys = w.entities.filter((e) => e.heldKeys !== undefined && e.heldKeys.length > 0).map((e) => `${e.uid}:${(e.heldKeys as string[]).join('+')}`);
  if (keys.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.heldKeys}${keys.join(',')}`);
  // An entity that has not left its load cell decides differently from one that has.
  const atLoad = w.entities.filter((e) => e.atLoadCell === true).map((e) => e.uid);
  if (atLoad.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.atLoad}${atLoad.join(',')}`);
  // A block that landed on a slide cell by its last move, and the push a jammed block waits to take at its own move.
  const slid = w.entities.filter((e) => e.cc2SlideArrived === true).map((e) => e.uid);
  if (slid.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.slideArrived}${slid.join(',')}`);
  const pushes = w.entities.filter((e) => e.cc2PendingPush !== undefined).map((e) => `${e.uid}${e.cc2PendingPush}`);
  if (pushes.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.pendingPushes}${pushes.join(',')}`);
  const pulls = w.entities.filter((e) => e.cc2PendingPull !== undefined).map((e) => `${e.uid}${e.cc2PendingPull}${e.cc2PullFirst === true ? 'f' : ''}`);
  if (pulls.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.pendingPulls}${pulls.join(',')}`);
  // The Lexy frame at which a clone released by a wire ends its move (0 and 2 only; frame 1 is the absent default).
  const frames = w.entities.filter((e) => e.cc2Frame !== undefined).map((e) => `${e.uid}${e.cc2Frame}`);
  if (frames.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.cloneFrames}${frames.join(',')}`);
  // The deferred turning-floor draw (wave 35), frames relative to the running pass: the same position reached at another time gives
  // the same key.
  const rffBase = pass * CC2_FRAMES_PER_TICK;
  const rffOf = (x: { cc2RffStart?: number; cc2RffDue?: number; cc2RffArrived?: number; cc2RffStuck?: true }): string =>
    `${x.cc2RffStart !== undefined ? `s${x.cc2RffStart - rffBase}` : ''}${x.cc2RffDue !== undefined ? `d${x.cc2RffDue - rffBase}` : ''}${x.cc2RffArrived !== undefined ? `a${x.cc2RffArrived - rffBase}` : ''}${x.cc2RffStuck === true ? 'k' : ''}`;
  const rffMarks = [
    ...w.entities.map((e): [string, string] => [String(e.uid), rffOf(e)]),
    ...[w.player, ...w.parked].map((p, i): [string, string] => [`P${i}`, rffOf(p)])
  ]
    .filter(([, mark]) => mark !== '')
    .map(([id, mark]) => `${id}${mark}`);
  if (rffMarks.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.deferredForceDraw}${rffMarks.join(',')}`);
  // The frame of a block's slide steps and the frame its held plain step ends in (frame pre-pass).
  const slideFrames = w.entities
    .filter((e) => e.cc2SlideFrame !== undefined || e.cc2ArrivalWait !== undefined)
    .map((e) => `${e.uid}:${e.cc2SlideFrame ?? ''}/${e.cc2SlideDue ?? ''}/${e.cc2ArrivalWait ?? ''}.${e.cc2ArrivalFrame ?? ''}`);
  if (slideFrames.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.slideFrames}${slideFrames.join(',')}`);
  // A monster whose ice slide the last pass refused retries in the next pre-pass (cc2IceRefused, stamped with the pass clock).
  const iceRefused = w.entities.filter((e) => e.cc2IceRefused === w.ccMonsterClock).map((e) => e.uid);
  if (iceRefused.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.iceRefused}${iceRefused.join(',')}`);
  // A monster whose step onto a pad ended in the last pass jumps in the next pre-pass (cc2JumpDue).
  const jumpsDue = w.entities.filter((e) => e.cc2JumpDue !== undefined).map((e) => `${e.uid}:${e.cc2JumpDue}`);
  if (jumpsDue.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.jumpDue}${jumpsDue.join(',')}`);
  const playerMark = (pl: PlayerState): string =>
    pl.cc2SlideFrame !== undefined || pl.cc2FrameRetry === true || pl.cc2PrePassMoved === true || pl.cc2ParkFrame !== undefined
      ? `${pl.cc2SlideFrame ?? ''}${pl.cc2FrameRetry === true ? 'r' : ''}${pl.cc2PrePassMoved === true ? 'm' : ''}${pl.cc2ParkFrame !== undefined ? 'k' : ''}`
      : '';
  const playerMarks = [w.player, ...w.parked].map(playerMark);
  if (playerMarks.some((m) => m !== '')) parts.push(`${HIDDEN_KEY_PREFIX.playerMarks}${playerMarks.join(',')}`);
  if (w.cc2PrePassDone === true) parts.push(HIDDEN_KEY_PREFIX.prePassDone);
  // A refused key makes the floor under the player read as it is now until the tick end: a state restored between the key and the tick needs it.
  if (w.cc2KeyRefused === true) parts.push(HIDDEN_KEY_PREFIX.keyRefused);
  if (w.cc2WireFrameNext !== undefined) parts.push(`${HIDDEN_KEY_PREFIX.wireFrameNext}${w.cc2WireFrameNext}`);
  const heldWays = HELD_FRAMES.flatMap((f) => [...(w.cc2HeldForce?.[f] ?? [])].sort((a, b) => a[0] - b[0]).map(([cell, way]) => `${f}:${cell}${way}`));
  if (heldWays.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.heldForceWays}${heldWays.join(',')}`);
  const preMoved = w.entities.filter((e) => e.cc2PrePassMoved === true).map((e) => e.uid);
  if (preMoved.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.preMoved}${preMoved.join(',')}`);
  // The tool belt (order matters) and the soft pad decision of each player.
  const belts = playersOf(w).map((p, index) => (p.belt !== undefined && p.belt.length > 0 ? `${index}:${p.belt.join('+')}` : '')).filter((part) => part !== '');
  if (belts.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.belts}${belts.join(',')}`);
  const soft = playersOf(w).flatMap((p, index) => (p.softPadDue === true ? [index] : []));
  if (soft.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.softPads}${soft.join(',')}`);
  // A forced exit step still pending on a pad (a failed jump leaves one) decides what the next turn does, unlike a free rest on it.
  const exits = playersOf(w).flatMap((p, index) => (p.teleportExit !== undefined ? [`${index}${p.teleportExit}`] : []));
  if (exits.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.exits}${exits.join(',')}`);
  const padHeld = playersOf(w).flatMap((p, index) => (p.padHeld === true ? [index] : []));
  if (padHeld.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.padHeld}${padHeld.join(',')}`);
  const entityExits = w.entities.flatMap((e) => (e.teleportExit !== undefined ? [`${e.uid}${e.teleportExit}`] : []));
  if (entityExits.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.entityExits}${entityExits.join(',')}`);
  const bumpsDue = w.entities.filter((e) => e.cc2BumpDue === true).map((e) => e.uid);
  if (bumpsDue.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.bumpsDue}${bumpsDue.join(',')}`);
  // The input stored for the player's turn (its tick is always the running one, so it stays out of the key) and the trap that was shut at his last turn decide what the next tick does.
  const pending = w.cc2PendingDecision;
  if (pending !== undefined) {
    const actions = (pending.actions ?? []).map((a) => (a.kind === 'drop' ? `d${a.itemId ?? ''}` : 'c')).join('+');
    parts.push(`${HIDDEN_KEY_PREFIX.pendingDecision}${pending.dirs.join('')}${pending.held ? 'h' : ''}${actions !== '' ? `:${actions}` : ''}`);
  }
  const trapShut = playersOf(w).flatMap((p, index) => (p.trapShutAtTurn === true ? [p.trapShutFresh === true ? `${index}f` : index] : []));
  if (trapShut.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.trapShut}${trapShut.join(',')}`);
  // The decisions the mirror players copy, the mirrors held by a shut trap and the steps that ended in the running pass.
  const mirror = w.mirrorMove;
  if (mirror !== undefined) {
    const exit = mirror.exitStep !== undefined ? `x${mirror.exitStep.character}.${mirror.exitStep.ordinal ?? '-'}.${mirror.exitStep.ticks}` : '';
    const swap = mirror.swap !== undefined ? `s${mirror.swap.ordinal ?? '-'}.${mirror.swap.newOrdinal ?? '-'}.${mirror.swap.oldCharacter ?? '-'}.${mirror.swap.oldSnapshot ?? '-'}.${mirror.swap.newFree === true ? 1 : 0}` : '';
    // The character that decided a move matters only while that move is there to copy.
    const deciders = `${mirror.remembered !== null ? (mirror.rememberedCharacter ?? '-') : ''}.${mirror.snapshot !== null ? (mirror.snapshotCharacter ?? '-') : ''}`;
    parts.push(`${HIDDEN_KEY_PREFIX.mirrorMove}${mirror.remembered ?? '-'}${mirror.snapshot ?? '-'}${mirror.attempted ? 1 : 0}${exit}${swap}${deciders !== '.' ? `c${deciders}` : ''}`);
  }
  // A block still walking a step a mirror pushed it on (only while ahead of the clock).
  const pushedSteps = w.entities.flatMap((e) => (e.cc2PushedStepEndPass !== undefined && e.cc2PushedStepEndPass > pass ? [`${e.uid}.${e.cc2PushedStepEndPass - pass}`] : []));
  if (pushedSteps.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.pushedSteps}${pushedSteps.join(',')}`);
  const held = w.entities.filter((e) => e.trapHeld === true).map((e) => e.uid);
  if (held.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.trapHeld}${held.join(',')}`);
  // A record older than the running pass and the one before it no longer matters (the monster step drops it), so it is left out.
  const ended = w.entities.flatMap((e) => {
    if (e.stepEndedPass === undefined) return [];
    const age = pass - e.stepEndedPass;
    return age === 0 || age === 1 ? [`${e.uid}@${age}.${e.stepEndedCell ?? ''}`] : [];
  });
  if (ended.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.stepEnded}${ended.join(',')}`);
  // Wave 37 marks, only while they can still be read (a stale one stays on its object but is left out, so the same position reached
  // later gives the same key): a press frame from its step start onto the button until one pass after the step ended, a pad frame while
  // set (with its jumped flag), a trap arrival frame while the player steps onto the trap or is marked shut on it.
  const pressMarks = w.entities.flatMap((e) => {
    const readable = e.cc2PressFrame !== undefined && (e.cooldownTicks > 0 || (e.stepEndedPass !== undefined && pass - e.stepEndedPass <= 1));
    if (!readable && e.cc2PadFrame === undefined) return [];
    return [`${e.uid}:${readable ? e.cc2PressFrame : '-'}${e.cc2PadFrame !== undefined ? `p${e.cc2PadFrame}${e.cc2PadJumped === true ? 'j' : ''}` : ''}`];
  });
  if (pressMarks.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.pressMarks}${pressMarks.join(',')}`);
  // The step-end frame of a monster the hook of the player reads (playerHookHeldBack): readable as long as the press frame is.
  for (const [prefix, flag] of STEP_FRAME_MARK_PARTS) {
    const marks = w.entities.filter((e) => e[flag] === true && (e.cooldownTicks > 0 || (e.stepEndedPass !== undefined && pass - e.stepEndedPass <= 1))).map((e) => e.uid);
    if (marks.length > 0) parts.push(`${prefix}${marks.join(',')}`);
  }
  const pulledMarks = w.entities.filter((e) => e.cc2Pulled === true).map((e) => e.uid);
  if (pulledMarks.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.pulled}${pulledMarks.join(',')}`);
  const arrivalMarks = playersOf(w).flatMap((p, index) =>
    p.cc2TrapArrivalFrame !== undefined && (p.moveCooldown > 0 || p.isSliding || p.trapShutAtTurn === true) ? [`${index}:${p.cc2TrapArrivalFrame}`] : []
  );
  if (arrivalMarks.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.trapArrival}${arrivalMarks.join(',')}`);
  // The pad a player or monster jumped from, read by a block that settles in the tick after the jump (Cc2PadJump); a stale mark is left out.
  const jumpMarks = [...w.entities.map((e) => ({ id: `m${e.uid}`, jump: e.cc2PadJump })), ...playersOf(w).map((p, index) => ({ id: `p${index}`, jump: p.cc2PadJump }))].flatMap(({ id, jump }) =>
    jump !== undefined && jump.landTick >= cc2PadClock(w) ? [`${id}:${jump.x}.${jump.y}f${jump.frame}t${jump.landTick - cc2PadClock(w)}`] : []
  );
  if (jumpMarks.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.padJump}${jumpMarks.join(',')}`);
  // A light switch or pulse source worked by a monster waits for the next settle.
  const pulses = w.ccArrivals.filter((a) => a.pulse === true).map((a) => `${a.uid}@${a.due - pass}`);
  if (pulses.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.pulses}${pulses.join(',')}`);
  // A bowling ball a monster's pickup pushed off its belt waits for that step's end to roll off.
  const drops = w.ccArrivals.filter((a) => a.dropBall !== undefined).map((a) => `${a.uid}@${a.due - pass}${a.dropBall}`);
  if (drops.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.dropBall}${drops.join(',')}`);
  // A mirror's burn on a lit jet held for the player's press decides whether that mirror lives.
  const heldBurns = w.ccArrivals.filter((a) => a.jetHeld === true).map((a) => `${a.uid}@${a.due - pass}`);
  if (heldBurns.length > 0) parts.push(`${HIDDEN_KEY_PREFIX.heldBurns}${heldBurns.join(',')}`);
  // Thin walls removed by a blast, and the custom cells a blast turned to floor.
  if (w.blastedEdgeMask !== undefined) parts.push(`${HIDDEN_KEY_PREFIX.blastedEdges}${blastedEdgeDiff(w).join(',')}`);
  if (ghostBarEdited(w)) parts.push(`${HIDDEN_KEY_PREFIX.ghostBar}${[...(w.ghostBar as Set<number>)].sort((a, b) => a - b).join(',')}`);
  return parts.join(';');
}

/** The cells whose walls a blast changed, as `cell:mask`, ascending; empty while none was. */
export function blastedEdgeDiff(w: EpoxyWorld): string[] {
  const blasted = w.blastedEdgeMask;
  if (blasted === undefined) return [];
  const original = cellEdgeMask(w.level);
  const changed: string[] = [];
  for (let cell = 0; cell < blasted.length; cell++) {
    if (blasted[cell] !== (original?.[cell] ?? 0)) changed.push(`${cell}:${blasted[cell]}`);
  }
  return changed;
}

/** The tick counter of the tick being played in Lexy, which the pad jump marks (Cc2PadJump) read: the stored one, every CC2-engine level having the actor order. */
export function cc2PadClock(w: EpoxyWorld): number {
  return w.cc2TickSerial ?? 0;
}

/** The search key of what waits on the players of a converted CC3D level: empty when nothing does. */
export function cc3dArrivalKey(w: EpoxyWorld): string {
  const parts: string[] = [];
  playersOf(w).forEach((p, index) => {
    const a = p.cc3dArrival;
    if (a === undefined) return;
    const cell = (c: GridPoint | undefined): string => (c === undefined ? '-' : `${c.x}.${c.y}`);
    parts.push(`${index}:${cell(a.press)}:${cell(a.chip)}:${cell(a.teleport)}${a.teleport?.dir ?? ''}${a.teleport?.landFrame ?? ''}${a.opening === undefined ? '' : `:o${cell(a.opening)}`}${a.pulse === undefined ? '' : `:u${cell(a.pulse)}`}${a.brown === undefined ? '' : `:b${cell(a.brown)}`}${a.transmogrify === undefined ? '' : `:m${cell(a.transmogrify)}`}${a.bomb === undefined ? '' : `:x${cell(a.bomb)}`}${a.hazard === undefined ? '' : `:h${cell(a.hazard)}`}${a.exit === undefined ? '' : `:e${cell(a.exit)}${a.exit.reached === true ? 'r' : ''}`}`);
  });
  return parts.join(';');
}

/** Every player still on the map: the controlled one first, then the parked ones in swap order. */
export function playersOf(w: EpoxyWorld): readonly PlayerState[] {
  return w.parked.length === 0 ? [w.player] : [w.player, ...w.parked];
}

/** The living player standing on the cell, controlled or parked; undefined when none. */
export function playerAtCell(w: EpoxyWorld, x: number, y: number): PlayerState | undefined {
  if (w.player.alive && w.player.x === x && w.player.y === y) return w.player;
  for (const p of w.parked) {
    if (p.alive && p.x === x && p.y === y) return p;
  }
  return undefined;
}

/**
 * Runs `fn` with the parked player `p` as the controlled one, so the single-player code (slides, force floors, hazards,
 * pick-ups) serves it unchanged. The controlled player is back afterwards, except when `p` died: a dead player stays
 * in the controlled slot (the level is lost, and the death is read from there). A player that left through an exit
 * is dropped.
 */
export function withPlayer<T>(w: EpoxyWorld, p: PlayerState, fn: () => T): T {
  const index = w.parked.indexOf(p);
  if (index < 0) return fn();
  const active = w.player;
  const outerSwap = w.swappedIn;
  w.player = p;
  w.parked[index] = active;
  w.swappedIn = p;
  try {
    return fn();
  } finally {
    w.swappedIn = outerSwap;
    if (w.player !== p) {
      // A death during the callback already promoted the dead player to the controlled slot, and every other player is
      // in the queue exactly once: restoring by slot would duplicate `p` and lose the dead one. Only drop `p` if it left.
      if (p.exited === true) w.parked.splice(w.parked.indexOf(p), 1);
    } else if (p.exited === true) {
      // The slot holds the controlled player again; the exited one is gone.
      w.player = active;
      w.parked.splice(index, 1);
    } else if (p.alive) {
      w.player = active;
      w.parked[index] = p;
    }
  }
}

/**
 * Lets the controlled player leave through an exit (or completes the level when it is the last one). A player that
 * leaves while others remain is flagged `exited`; it is dropped by `withPlayer` when it was a parked player taking its
 * own step, and by `dropExitedController` when it was the controlled one (the next player then takes control).
 * Returns true when the level is complete.
 */
export function leaveThroughExit(w: EpoxyWorld): boolean {
  if (w.parked.length === 0) return true;
  w.player.exited = true;
  w.exitedPlayers++;
  return false;
}

/**
 * CC2 engine: the next player to control is the one before the current one in the actor list, wrapping to the last (Lexy
 * swap_players walks the list backwards, game.js:1377-1415). Moves it to the head of the parked queue. This applies on levels
 * without the actor order too; it is a no-op without list ordinals (no CC2 engine), under the CC3D pace, or with a single player parked.
 */
function pickPreviousPlayer(w: EpoxyWorld): void {
  const own = w.player.listOrdinal;
  if (!usesCc2Engine(w.level) || w.cc3dPace || own === undefined || w.parked.length < 2 || w.parked.some((p) => p.listOrdinal === undefined)) return;
  const before = w.parked.filter((p) => (p.listOrdinal as number) < own);
  const pool = before.length > 0 ? before : w.parked;
  const pick = pool.reduce((a, b) => ((b.listOrdinal as number) > (a.listOrdinal as number) ? b : a));
  w.parked.splice(w.parked.indexOf(pick), 1);
  w.parked.unshift(pick);
}

/** The frame phase (cc2ParkFrame) a parked player takes his turn in at his list slot among the monsters. */
export const CC2_PARK_FRAME = 2;

/** Drops the controlled player once it has left through an exit and hands control to the next one; true when it did. */
export function dropExitedController(w: EpoxyWorld): boolean {
  if (w.player.exited !== true || w.swappedIn !== null) return false;
  pickPreviousPlayer(w);
  const next = w.parked.shift();
  if (next !== undefined) {
    w.player = next;
    delete w.player.cc2ParkFrame;
  }
  return true;
}

/**
 * Hands control to the next parked player; the controlled one goes to the back of the queue. False when nobody is parked.
 * Cooldowns are left as they are, as Lexy's Labyrinth `swap_players` only clears the remembered moves: a player that
 * receives control mid-slide keeps sliding and its move cooldown has kept running down while it was parked.
 */
export function rotatePlayers(w: EpoxyWorld): boolean {
  pickPreviousPlayer(w);
  const next = w.parked.shift();
  if (next === undefined) return false;
  // CC2 engine, several players: a player leaving control while sliding in the frame-2 phase keeps taking his turn at his list slot among
  // the monsters (wave 39/40), with or without actor order. Read before the loop below deletes his frame marks. Not when the leaver
  // carries a frame retry or a pre-pass move: his phase is unknown there and he keeps today's early timing.
  if (
    usesCc2Engine(w.level) && !w.cc3dPace && w.player.isSliding && w.player.cc2SlideFrame === undefined &&
    w.player.cc2FrameRetry !== true && w.player.cc2PrePassMoved !== true
  ) w.player.cc2ParkFrame = CC2_PARK_FRAME;
  else delete w.player.cc2ParkFrame;
  w.parked.push(w.player);
  w.player = next;
  delete w.player.cc2ParkFrame;
  // A swap ends the frame marks of every player (the marks belong to the controlled player in his own slot).
  for (const pl of [w.player, ...w.parked]) {
    delete pl.cc2SlideFrame;
    delete pl.cc2FrameRetry;
    delete pl.cc2PrePassMoved;
  }
  return true;
}

/** Kills `p`, controlled or parked: a parked player that dies takes the controlled slot, as the level is lost. */
export function killPlayerAt(ctx: EpoxyContext, p: PlayerState, reasonKey: string, sfxId: string): void {
  const w = ctx.world;
  if (p !== w.player) {
    const index = w.parked.indexOf(p);
    if (index >= 0) {
      w.parked[index] = w.player;
      w.player = p;
      delete p.cc2ParkFrame;
    }
  }
  killPlayer(ctx, reasonKey, sfxId);
}

/**
 * Whether the player cannot slide on a tile: the boots the tile names protect them, or they are a character who
 * never slides on ice (Melinda treats ice, corners included, as the player with ice skates does).
 */
export function playerGripsTile(w: EpoxyWorld, tile: TileDefinition): boolean {
  if (tile.protectedByItem !== undefined && w.player.boots.has(tile.protectedByItem)) return true;
  return tile.slideType === 'ice' && playerCharacterOf(w) === MELINDA_CHARACTER;
}

/** Who leaves a cell, for the tiles that judge the leaver (the CC2 turtle and pop-up wall, the open trap's button). */
export interface LeaveOptions {
  /** The monster or block that leaves; absent for the player. */
  leaver?: RuntimeEntity;
  /** The player that leaves; absent for a monster or a block. Its own cell must not hold the cell up. */
  leavingPlayer?: PlayerState;
  /** The leaver sinks nothing (a glider leaves a CC2 turtle afloat). */
  afloat?: boolean;
}

/**
 * Applies the terrain change, if any, of a cell the player, a monster or a block has just left. A CC2 turtle (a tile
 * that bars some monsters and sinks on leave) keeps afloat while another actor still stands on the cell, and behind a
 * leaver that leaves turtles afloat (Lexy's Labyrinth tiletypes.js, turtle.on_depart). A CC2 pop-up wall (a tile that
 * is held while occupied) waits while any other actor, a block, a monster or a player, still stands on the cell,
 * whoever leaves it. A brown button that nobody presses any more closes the open traps linked to it.
 */
export function leaveCell(w: EpoxyWorld, x: number, y: number, options?: LeaveOptions): void {
  const tile = ConfigRegistry.getTile(w.terrain[y][x]);
  if (tile.buttonAction === 'hold_trap') closeOpenTrapsOfButton(w, x, y, options);
  if (!tile.transformsToOnLeave) return;
  if (tile.heldWhileOccupied === true) {
    // Lexy's Labyrinth: a ghost, which the floor does not touch, never pops the wall it leaves.
    if (options?.leaver !== undefined && ConfigRegistry.getEntityDef(options.leaver.type)?.ignoresFloorEffects === true) return;
    if (otherActorStands(w, x, y, options)) return;
  } else if (tile.barsMonsters !== undefined) {
    if (options?.afloat === true) return;
    if (w.entities.some((e) => e !== options?.leaver && e.x === x && e.y === y)) return;
    // A player who stays on the cell holds it up too (when a monster or a block is the one that leaves).
    if (options?.leaver !== undefined && playerAtCell(w, x, y) !== undefined) return;
    // CC2 engine: the turtle that sinks leaves a splash on the water, which bars the player as a sunk block's does (Lexy turtle.on_depart).
    if (usesCc2Engine(w.level)) leaveSplash(w, x, y);
  }
  w.terrain[y][x] = tile.transformsToOnLeave;
}

/** Whether an actor other than the leaver stands on the cell: an entity, or a player that is not the one leaving. */
function otherActorStands(w: EpoxyWorld, x: number, y: number, options?: LeaveOptions): boolean {
  if (w.entities.some((e) => e !== options?.leaver && e.x === x && e.y === y)) return true;
  return playersOf(w).some((p) => p.alive && p !== options?.leavingPlayer && p.x === x && p.y === y);
}

/**
 * A brown button has just lost the leaver: when nothing else presses it, every open trap linked to it closes into the
 * trap it names (the wired trap when a wire ends on it). The swap is terrain only, so an undo puts the open trap back.
 */
function closeOpenTrapsOfButton(w: EpoxyWorld, x: number, y: number, options?: LeaveOptions): void {
  if (!w.trapLinks.some((l) => l.buttonX === x && l.buttonY === y)) return;
  // A phasing monster (pressesPlates false in its definition) never worked the button, so its leaving frees nothing.
  const pressesButton = (e: RuntimeEntity): boolean =>
    !(e.kind === 'monster' && ConfigRegistry.getEntityDef(e.type)?.pressesPlates === false);
  if (options?.leaver !== undefined && !pressesButton(options.leaver)) return;
  if (w.entities.some((e) => e !== options?.leaver && e.x === x && e.y === y && pressesButton(e))) return;
  if (playersOf(w).some((p) => p.alive && p !== options?.leavingPlayer && p.x === x && p.y === y)) return;
  for (const link of w.trapLinks) {
    if (link.buttonX === x && link.buttonY === y) closeOpenTrapAt(w, link.trapX, link.trapY);
  }
}

/**
 * An actor was destroyed in place on a cell: on native rules a hold_trap button under it is released, closing the open
 * traps linked to it once nothing else presses it. Does nothing on the CC2 engine, which keeps its own press bookkeeping.
 */
export function releaseButtonUnder(w: EpoxyWorld, entity: RuntimeEntity): void {
  if (usesCc2Engine(w.level)) return;
  if (ConfigRegistry.getTile(w.terrain[entity.y]?.[entity.x]).buttonAction !== 'hold_trap') return;
  closeOpenTrapsOfButton(w, entity.x, entity.y, { leaver: entity });
}

/**
 * Closes the open trap in a cell: it becomes the trap it closes to, or the wired trap when a wire ends on the cell. Does
 * nothing on any other terrain. An actor that stands on the cell is held from now on, as in any closed trap.
 */
export function closeOpenTrapAt(w: EpoxyWorld, x: number, y: number): void {
  const tile = ConfigRegistry.getTile(w.terrain[y]?.[x]);
  if (tile.closesTo === undefined) return;
  const wired = tile.closesToWired !== undefined && w.signals?.network.indexOfCell.has(y * mapWidth(w) + x) === true;
  w.terrain[y][x] = wired ? (tile.closesToWired as string) : tile.closesTo;
}

/**
 * A monster leaves its cell. A monster that may enter turtles sinks the classic turtle it leaves unless it leaves them
 * afloat; on a CC2 turtle every monster takes part, and the turtle judges who leaves it. A pop-up wall, and the brown
 * button an open trap hangs on, are judged for every monster too.
 */
export function monsterLeavesCell(w: EpoxyWorld, entity: RuntimeEntity): void {
  const def = ConfigRegistry.getEntityDef(entity.type);
  const afloat = def?.leavesTurtlesAfloat === true;
  const tile = ConfigRegistry.getTile(w.terrain[entity.y][entity.x]);
  // CC3D raises a push-up wall behind any monster that leaves it, not only one that walks turtles (cc3dEvidenceBombAndWall.test.ts).
  const raisesWall = w.cc3dPace && w.terrain[entity.y][entity.x] === RECESSED_WALL_TILE_ID;
  if (tile.barsMonsters !== undefined || tile.heldWhileOccupied === true || tile.buttonAction === 'hold_trap') {
    leaveCell(w, entity.x, entity.y, { leaver: entity, afloat });
  } else if (raisesWall || (def?.entersTurtles === true && !afloat)) {
    leaveCell(w, entity.x, entity.y);
  }
}

/**
 * Whether a level sink of the signal network is on now: its input is on, or a gray area button holds it on for this
 * settle. `index` is the node index (the order of the state arrays); a flip or firing sink never asks.
 */
export function signalSinkOn(w: EpoxyWorld, index: number): boolean {
  const runtime = w.signals;
  if (runtime === undefined) return false;
  return runtime.state.lastOutputs[index] || runtime.lit.has(runtime.network.nodes[index].cell);
}

/** Whether the cell holds a wired trap whose signal is on now (see signalSinkOn). */
export function isWiredTrapPowered(w: EpoxyWorld, tx: number, ty: number): boolean {
  const runtime = w.signals;
  if (runtime === undefined) return false;
  const cell = ty * mapWidth(w) + tx;
  // A gray area button holds a trap on whether or not a wire ends on it.
  if (runtime.lit.has(cell)) return true;
  const index = runtime.network.indexOfCell.get(cell);
  return index !== undefined && runtime.defs.get(index)?.powers === true && signalSinkOn(w, index);
}

/** Computes the latch of a converted CC3D level from the world as it stands (at level start, at the end of each tick, after an undo). */
export function refreshTrapLatch(w: EpoxyWorld): void {
  if (w.trapCells.length === 0) {
    w.trapLatch = null;
    return;
  }
  if (!w.cc3dPace) {
    w.trapLatch = usesCc2Engine(w.level) ? latchPoweredWiredTraps(w) : null;
    return;
  }
  w.trapLatch = null;
  const latch = new Map<number, boolean>();
  const width = mapWidth(w);
  for (const index of w.trapCells) latch.set(index, isCellClosedTrap(w, index % width, Math.floor(index / width)));
  w.trapLatch = latch;
}

/**
 * CC2 engine: the latch of the wired traps whose signal is on at the tick-phase settle, each latched open. Lexy runs its wire
 * phase after the decisions, so a trap that rose stays open for the next decisions; the settle that follows the player's move
 * must not close it again before the trapped monster decides. Any other trap, and a wired trap that is off here, keeps its live
 * state; null when no wired trap is powered.
 */
function latchPoweredWiredTraps(w: EpoxyWorld): Map<number, boolean> | null {
  w.trapLatch = null;
  let latch: Map<number, boolean> | null = null;
  const width = mapWidth(w);
  for (const index of w.trapCells) {
    const tx = index % width;
    const ty = Math.floor(index / width);
    if (ConfigRegistry.getTile(w.terrain[ty]?.[tx]).wiredTrap !== true || !isWiredTrapPowered(w, tx, ty)) continue;
    latch ??= new Map<number, boolean>();
    latch.set(index, false);
  }
  return latch;
}

/** CC2 engine: whether the wired trap here is open by its signal alone, none of the buttons linked to it being pressed. */
export function isTrapOpenedByWireOnly(w: EpoxyWorld, tx: number, ty: number): boolean {
  if (ConfigRegistry.getTile(w.terrain[ty]?.[tx]).wiredTrap !== true || !isWiredTrapPowered(w, tx, ty)) return false;
  const links = w.trapLinksByTrap.get(cellKey(tx, ty));
  return !(links !== undefined && links.some((link) => isButtonPressed(w, link.buttonX, link.buttonY)));
}

/** A force floor whose way is drawn: random or turning. On a converted CC3D level it has none before something enters it. */
export function isDrawnForceFloor(tile: TileDefinition): boolean {
  return tile.slideType === 'force' && (tile.forceDirection === 'RANDOM' || tile.forceCycle === true);
}

export function isCellClosedTrap(w: EpoxyWorld, tx: number, ty: number): boolean {
  if (w.trapLatch !== null) {
    const latched = w.trapLatch.get(ty * mapWidth(w) + tx);
    if (latched !== undefined) return latched;
  }
  const tile = ConfigRegistry.getTile(w.terrain[ty]?.[tx]);
  if (!tile.isTrap) return false;
  // A sealed trap holds for good: no button, wire or link works it.
  if (tile.sealedTrap === true) return true;
  // An open trap holds nothing until it closes into a trap.
  if (tile.closesTo !== undefined) return false;
  // A wired trap is also open while its signal is on, besides while a brown button is held.
  if (tile.wiredTrap === true && isWiredTrapPowered(w, tx, ty)) return false;

  const specificLinks = w.trapLinksByTrap.get(cellKey(tx, ty));
  if (specificLinks && specificLinks.length > 0) {
    // On native rules a destroyed button works nothing; CC2 keeps its press (Lexy).
    return !specificLinks.some(
      (l) =>
        (usesCc2Engine(w.level) || ConfigRegistry.getTile(w.terrain[l.buttonY]?.[l.buttonX]).buttonAction === 'hold_trap') &&
        isButtonPressed(w, l.buttonX, l.buttonY)
    );
  }

  // CC2 engine: a brown button works only the trap it is connected to (Lexy button_brown.connection): an unlinked trap stays shut.
  // Classic CC1 imports too (frozen Lynx engine, buttons.ts: only a linked button works a trap).
  if (usesCc2Engine(w.level) || isClassicCc1(w)) return true;
  // Unlinked trap: any held trap button releases it
  // A button hidden under a removable top is listed too, and presses nothing until the top is gone.
  return !w.holdTrapButtons.some(
    (b) => ConfigRegistry.getTile(w.terrain[b.y][b.x]).buttonAction === 'hold_trap' && isButtonPressed(w, b.x, b.y)
  );
}

/** The entity pass the world is in, or about to start: the clock counts a pass only once it has started. */
export function currentEntityPass(w: EpoxyWorld): number {
  return w.ccPassOpen ? w.ccMonsterClock : w.ccMonsterClock + 1;
}

/** CC2 engine: whether a monster's step onto a cell ended in the given pass (see RuntimeEntity.stepEndedPass). */
function monsterStepEndedAt(e: RuntimeEntity, pass: number, cell: number): boolean {
  return e.kind === 'monster' && e.stepEndedPass === pass && e.stepEndedCell === cell;
}

export function isButtonPressed(w: EpoxyWorld, bx: number, by: number): boolean {
  // CC2 engine: a monster whose step ended on the button in the previous pass holds it for this whole pass, even if it leaves in
  // its own turn. Approximation of Lexy's out-of-turn release: its add_press on arrival frees a trapped actor before the presser
  // decides and leaves, and remove_press closes the trap again only when the presser has left (tiletypes.js:1764-1779).
  if (!w.cc3dPace && w.entities.some((e) => e.stepEndedPass !== undefined) && usesCc2Engine(w.level)) {
    const pass = currentEntityPass(w) - 1;
    const cell = by * mapWidth(w) + bx;
    if (w.entities.some((e) => monsterStepEndedAt(e, pass, cell))) return true;
  }
  // CC2 engine: a brown button a player's step ended on is held for the rest of the tick, even if he leaves at once.
  if (w.cc2BrownHeld?.includes(by * mapWidth(w) + bx)) return true;
  // CC2 engine: a brown button an actor was removed from in place with no departure stays pressed for good (Lexy add_press without remove_press).
  // The set stays empty off the CC2 engine (see toggleHeldButton).
  if (w.cc2ToggledButtonCells?.includes(by * mapWidth(w) + bx)) return true;
  // On a converted CC3D level the player works a brown button only at rest, like everything else.
  // On the CC2 engine he works it when his step onto it ends (see applyCc3dStepEnd), not while that step is under way.
  const stepOntoPending = w.player.cc3dArrival?.brown?.x === bx && w.player.cc3dArrival.brown.y === by;
  if (w.player.x === bx && w.player.y === by && !stepOntoPending && !(w.cc3dPace && (w.player.moveCooldown > 0 || w.player.isSliding))) return true;
  // CC2 engine: a parked player works it when his step onto it ends too, as the controlled one does (stepOntoPending).
  const parkedWorks = (p: PlayerState): boolean => !(usesCc2Engine(w.level) && !w.cc3dPace && p.cc3dArrival?.brown?.x === bx && p.cc3dArrival.brown.y === by);
  if (w.parked.some((p) => p.x === bx && p.y === by && parkedWorks(p))) return true;
  // A phasing monster (pressesPlates false in its definition) passes over a held button without working it.
  // On a converted CC3D level a monster works a brown button only at rest (its step ended), as it does a plate.
  return w.entities.some((e) => e.x === bx && e.y === by && restsOnButton(w, e) && !(e.kind === 'monster' && ConfigRegistry.getEntityDef(e.type)?.pressesPlates === false));
}

/** On a converted CC3D level a monster presses a plate only once it rests (its step has ended). */
function isAtRest(w: EpoxyWorld, e: RuntimeEntity): boolean {
  return !(w.cc3dPace && e.kind === 'monster' && e.cooldownTicks > 0);
}

/** A converted CC3D level counts a brown button's occupant only at rest: a monster after its step, a block neither sliding nor arriving. */
function restsOnButton(w: EpoxyWorld, e: RuntimeEntity): boolean {
  // CC2 engine: a monster works a brown button when its step onto it ends (Lexy on_arrive), not while that step runs, and the pass
  // in which it ends still counts as under way: the press holds from the next pass (see isButtonPressed).
  if (e.kind === 'monster' && !w.cc3dPace && (e.cooldownTicks > 0 || e.stepEndedPass === currentEntityPass(w)) && usesCc2Engine(w.level)) return false;
  // CC2 engine, wave 31: a block works a brown button when its step onto it ends (Lexy button_brown on_arrive), not while the step runs.
  if (e.kind === 'block' && !w.cc3dPace && e.arrivalTicks !== undefined && usesCc2Engine(w.level)) return false;
  return isAtRest(w, e) && !(w.cc3dPace && e.kind === 'block' && (e.isSliding || e.arrivalTicks !== undefined));
}

/**
 * Whether something presses the plate at a cell: the live player, a block at rest, its step ended (a colour block only
 * on a plate of its own colour) or a monster that presses plates. A sliding entity is passing, not
 * pressing. Brown buttons keep their own rule (`isButtonPressed`), which the player and a block satisfy while moving too.
 */
export function pressesPlate(w: EpoxyWorld, x: number, y: number, color: ChannelColor): boolean {
  const standing = playerAtCell(w, x, y);
  // A converted CC3D level presses only for a player whose step has ended (Cc3dSimulation isPressed reads remaining === 0): it holds
  // the cell from the start of its step but works nothing until it is over.
  if (standing !== undefined && !(w.cc3dPace && stepStillRuns(standing))) return true;
  return w.entities.some((e) => e.x === x && e.y === y && !e.isSliding && e.arrivalTicks === undefined && isAtRest(w, e) && entityPressesPlate(e.type, e.kind, color));
}

/**
 * Whether an entity of this type, standing still on a plate of this colour, presses it: a block does
 * (a colour block only on a plate of its own colour) unless its definition says otherwise, a monster
 * unless it flies; an explicit `pressesPlates` in the definition wins in both cases.
 */
export function entityPressesPlate(type: string, kind: 'block' | 'monster', color: ChannelColor): boolean {
  const def = ConfigRegistry.getEntityDef(type);
  if (kind === 'block') {
    return def?.pressesPlates !== false && (def?.plateColor === undefined || def.plateColor === color);
  }
  return def?.pressesPlates ?? def?.flying !== true;
}

/**
 * Records an arrival on a cell for the pulse buttons of the signal network: the player, or a monster or block
 * that presses plates (the entity argument; null for the player). The next settle reads it and clears it. Does
 * nothing on a level without pulse buttons or toggle switches, or on a cell that is neither. A toggle switch flips
 * to its other form on every such arrival, at once.
 */
export function notePulseArrival(w: EpoxyWorld, x: number, y: number, entity: RuntimeEntity | null): void {
  const runtime = w.signals;
  const cell = y * mapWidth(w) + x;
  const isPulse = runtime?.pulseCells.has(cell) === true;
  // An unwired toggle switch still changes form (only the level reading needs the network), so the tile decides.
  const isToggle = ConfigRegistry.getTile(w.terrain[y][x]).signalSource === 'toggle';
  if (!isPulse && !isToggle) return;
  // CC2 engine: every actor works a light switch or a pulse source, a fireball or a glider included (Lexy on_arrive, any actor);
  // only a monster that presses nothing (the wisp) does not.
  const worksAny = entity !== null && entity.kind === 'monster' && usesCc2Engine(w.level) && !w.cc3dPace && ConfigRegistry.getEntityDef(entity.type)?.pressesPlates !== false;
  if (entity !== null && !worksAny) {
    const ownColor: ChannelColor = ConfigRegistry.getEntityDef(entity.type)?.plateColor ?? 'red';
    if (!entityPressesPlate(entity.type, entity.kind, ownColor)) return;
  }
  if (isPulse) runtime?.pending.add(cell);
  // A toggle switch becomes its other form at every arrival; the next settle reads the new level as a change.
  if (isToggle) {
    const twin = ConfigRegistry.getTile(w.terrain[y][x]).signalToggleTwin;
    if (twin !== undefined) {
      w.terrain[y][x] = twin;
      AudioManager.playSfx(TOGGLE_SWITCH_SFX);
    }
  }
}

export function killPlayer(ctx: EpoxyContext, reasonKey: string, sfxId: string): void {
  const w = ctx.world;
  w.player.alive = false;
  w.player.isSliding = false;
  w.player.deathReasonKey = reasonKey;
  ctx.emitVisual('explosion', w.player.x, w.player.y, 'red');
  AudioManager.playSfx(sfxId);
}

export function getEntityAt(w: EpoxyWorld, x: number, y: number): RuntimeEntity | undefined {
  return firstEntityAt(w, x, y);
}

/** The shot in the cell, if any. Two shots may share a cell: the first fired is returned. */
export function shotAt(w: EpoxyWorld, x: number, y: number): Shot | undefined {
  return w.shots.find((s) => s.x === x && s.y === y);
}

/**
 * Adds a cloned entity. On a classic-rules level the creature takes the first free slot of the list, as the classic
 * game does (a freed slot is reused, so the entity pass, which runs from the end of the list, reaches it in that
 * position); elsewhere it goes to the end.
 */
export function addClonedEntity(w: EpoxyWorld, entity: RuntimeEntity): void {
  // CC2 engine: the actor list only appends (Lexy add_actor, no slot reuse on this engine; reuse_actor_slots is Lynx only),
  // and the classic slots are never rebuilt, which would drop the entities that are not in them.
  if (!w.ccRules || (usesCc2Engine(w.level) && !w.cc3dPace)) {
    w.entities.push(entity);
    return;
  }
  const live = new Set(w.entities.map((e) => e.uid));
  const slots = w.ccSlots;
  for (let i = 0; i < slots.length; i++) {
    const held = slots[i];
    if (held !== null && !live.has(held)) slots[i] = null;
  }
  const free = slots.indexOf(null);
  if (free >= 0) slots[free] = entity.uid;
  else slots.push(entity.uid);
  const byUid = new Map<number, RuntimeEntity>(w.entities.map((e) => [e.uid, e]));
  byUid.set(entity.uid, entity);
  w.entities = slots.filter((u): u is number => u !== null && byUid.has(u)).map((u) => byUid.get(u) as RuntimeEntity);
}

export function removeEntity(w: EpoxyWorld, uid: number): void {
  w.entities = w.entities.filter((e) => e.uid !== uid);
  w.removedUids.add(uid);
}

export function cellKey(x: number, y: number): string {
  return `${x},${y}`;
}

/** Frame 3 is frame 0 of the next tic. */
export type HeldFrame = 0 | 1 | 2 | 3;
/** The held ways: the frame, then the cell index (y * width + x). */
export type HeldForceWays = Partial<Record<HeldFrame, Map<number, Direction>>>;
/** The frames a flip holds the old way for; `after` is added for an occupant listed after `ordinal` (it has idled already). */
export interface HoldScope {
  frames: readonly HeldFrame[];
  after?: HeldFrame;
  ordinal?: number;
}
const HELD_FRAMES: readonly HeldFrame[] = [0, 1, 2, 3];
/** The decision frame of the main pass; the frame pre-pass decides in frames 0 and 1 (`cc2RffPre`). */
const MAIN_PASS_HELD_FRAME = 2;

/** The way of a fixed force floor, undefined on any other tile (random and turning floors included). */
export function fixedForceWay(tile: TileDefinition): Direction | undefined {
  return tile.slideType === 'force' && tile.forceCycle !== true && tile.forceDirection !== 'RANDOM' ? tile.forceDirection : undefined;
}

/** Called before a fixed force floor flips: its occupant still decides the frames of the running scope by the way it stored. */
export function holdForceWay(w: EpoxyWorld, x: number, y: number): void {
  const scope = w.cc2HoldScope;
  const way = fixedForceWay(ConfigRegistry.getTile(w.terrain[y][x]));
  const actor = getEntityAt(w, x, y) ?? playerAtCell(w, x, y);
  if (scope === undefined || way === undefined || actor === undefined) return;
  const late = scope.after !== undefined && (actor.listOrdinal ?? Infinity) > (scope.ordinal ?? Infinity);
  const cell = y * mapWidth(w) + x;
  for (const frame of late ? [...scope.frames, scope.after as HeldFrame] : scope.frames) {
    const ways = ((w.cc2HeldForce ??= {})[frame] ??= new Map<number, Direction>());
    // The first flip wins: a flip back in the same frame changes nothing stored.
    if (!ways.has(cell)) ways.set(cell, way);
  }
}

/** The way the occupant of a fixed force floor decides by in `frame` (default: the running one), undefined on any other tile. */
export function forceWayAt(w: EpoxyWorld, x: number, y: number, frame: number = w.cc2RffPre ?? MAIN_PASS_HELD_FRAME): Direction | undefined {
  const now = fixedForceWay(ConfigRegistry.getTile(w.terrain[y]?.[x]));
  if (now === undefined || w.cc2HeldForce === undefined) return now;
  const cell = y * mapWidth(w) + x;
  for (const f of HELD_FRAMES) {
    const way = f >= frame && f <= MAIN_PASS_HELD_FRAME ? w.cc2HeldForce[f]?.get(cell) : undefined;
    if (way !== undefined) return way;
  }
  return now;
}

/** A deep copy of the held ways, for an undo snapshot. */
export function copyHeldForce(held: HeldForceWays): HeldForceWays {
  const copy: HeldForceWays = {};
  for (const f of HELD_FRAMES) if (held[f] !== undefined) copy[f] = new Map(held[f]);
  return copy;
}

/** Width of the loaded level, in cells; levels set their own size. */
export function mapWidth(w: EpoxyWorld): number {
  return w.terrain[0]?.length ?? 0;
}

/** Height of the loaded level, in cells. */
export function mapHeight(w: EpoxyWorld): number {
  return w.terrain.length;
}

/**
 * True when the terrain acts as plain floor: the floor tile, or on a level of the CC2 engine a terrain flagged `cc2FloorLike`
 * (the wire floor, which Lexy keeps as a floor tile carrying wires).
 */
export function isCc2FloorLike(w: { level: Pick<CompiledLevel, 'cc2'> }, terrainId: string): boolean {
  return terrainId === FLOOR_TILE_ID || (usesCc2Engine(w.level) && ConfigRegistry.getTile(terrainId).cc2FloorLike === true);
}

export function isInBounds(w: EpoxyWorld, x: number, y: number): boolean {
  return x >= 0 && x < mapWidth(w) && y >= 0 && y < mapHeight(w);
}

export function applyRelativeTurn(dir: Direction, turn: RelativeTurn): Direction {
  const idx = ORDERED_DIRECTIONS.indexOf(dir);
  const count = ORDERED_DIRECTIONS.length;
  switch (turn) {
    case 'FORWARD':
      return dir;
    case 'RIGHT':
      return ORDERED_DIRECTIONS[(idx + 1) % count];
    case 'BACK':
      return ORDERED_DIRECTIONS[(idx + 2) % count];
    case 'LEFT':
      return ORDERED_DIRECTIONS[(idx + 3) % count];
  }
}

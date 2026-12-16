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

import { ConfigRegistry } from '../config/ConfigRegistry';
import { cellEdgeMask } from './EdgeRules';
import { AudioManager } from '../audio/AudioManager';
import { DIRECTION_VECTORS, FORCE_CYCLE_ORDER } from '../config/constants';
import {
  BLOCK_TARGET_TILE_ID,
  BRIBE_ITEM_ID,
  CELL_EDGE_BITS,
  CELL_EDGE_CANOPY_BIT,
  CELL_EDGE_SIDE_ORDER,
  OPPOSITE_DIRECTION,
  SPENT_REVEAL_KEY_PREFIX,
  PLAYER_CHARACTER_KEY_PREFIX,
  CC3D_ARRIVAL_KEY_PREFIX,
  CC_ICE_SLIDE_COOLDOWN_TICKS,
  CC2_PLAYER_VIEW_KEY_PREFIX,
  CC2_HIDDEN_STATE_KEY_PREFIX,
  PLAYERS_KEY_PREFIX,
  DEFAULT_PLAYER_CHARACTER,
  RAIL_STATE_KEY_PREFIX,
  SWIVEL_ENTRY_KEY_PREFIX,
  TIMER_PAUSE_KEY_PREFIX,
  TOGGLE_PARITY_KEY_PREFIX,
  FORCE_CYCLE_KEY_PREFIX,
  LIT_CHARGE_KEY_PREFIX,
  NO_SIGN_EMPTY_ID,
  noSignVariantOf
} from './coreConstants';
import { countPausedTick } from './epoxy/epoxyCc2Items';
import { railStateKey, railStateOf, restoreRailState } from './epoxy/epoxyRailsCc2';
import { CC2_SPLASH_BLOCK_PASSES, stepSlidingBlock } from './epoxy/epoxyBlocks';
import { copyLitCharges, detonateCharges, lightCharge, litChargesStateKey } from './epoxy/epoxyCharges';
import { shieldedFromContact } from './epoxy/epoxyWard';
import { lightDepartedDynamite, setDownDynamite } from './epoxy/epoxyDynamite';
import { CC2_DEFAULT_FRAME, setHoldDoors, setPoweredCells, triggerButton } from './epoxy/epoxyDevices';
import {
  copySignalPulses,
  copySignalState,
  fireSignalSinks,
  fireSinksBeforePass,
  GATE_SETTLE_TIC0,
  GATE_SETTLE_TICK_END,
  GATE_SETTLE_FRAME2,
  counterValuesOf,
  poweredSignalCellsOf,
  restoreSignalPulses,
  settleWorldSignals,
  SIGNAL_PHASE_MOVE,
  SIGNAL_PHASE_TICK,
  signalLinksOf
} from './epoxy/epoxySignals';
import { cloneSignalState, createSignalState, type SignalEdge } from './epoxy/signalNetwork';
import { applyDueHazardRemovals, applyGreenFrameToggles, restoreBombRemovals, snapshotBombRemovals, updateEntities } from './epoxy/epoxyMonsters';
import { finishFrameWirePhases, fireDeferredPlayerPress, frameModelOn, resetFrameWorld, runFramePrePass } from './epoxy/epoxyFrames';
import { usesCc2Engine } from './epoxy/ccRules';
import { blowUpLoadBombs } from './epoxy/epoxyLoadBombs';
import { CC2_HORIZONTAL_DIRECTIONS, CC2_MAX_HELD_KEYS, hasOpposingPair, resolveCc2HeldOrder } from './epoxy/cc2HeldInput';
import {
  CC2_FORCE_ENTRY_MOVE_COOLDOWN_TICKS,
  CC2_SLIDE_ENTRY_EXTRA_TICKS,
  cc2GoalSlideAtStart,
  FORCE_FLOOR_MOVE_COOLDOWN_TICKS,
  executePlayerMove,
  decisionPush,
  playerHookHeldBack,
  slapBlockAhead,
  steerMirrorsOnce,
  isCarriedByForceFloor,
  cc2OverrideWaits,
  playerWalkCooldown,
  processPlayerSlideStep,
  applyCc3dStepEnd,
  cc2PlayerViewOf,
  recordCc2PlayerView,
  resetCc2PlayerView,
  processTeleportExit,
  softPadOverrideDue,
  takeSoftPadOverride,
  syncToolBelt,
  takeExtraBootCopy,
  dropWouldUnguardPendingHazard,
  stepStillRuns,
  cc2DecisionOpen,
  flushParkedStepEnds,
  toolBeltOf,
  usesToolBelt,
  resumeForceCarry,
  tickParkedPlayers
} from './epoxy/epoxyPlayer';
import { CC2_FRAMES_PER_TICK, drawRffPlayer } from './epoxy/epoxyForceCycle';
import { beginCc2MirrorTick, copiesControllerMove, copyMirrorMove, endCc2MirrorTick, hasCc2MirrorCadence, noteCc2Swap, rememberPlayerMove } from './epoxy/epoxyMirrors';
import { startLevelWorld } from './epoxy/epoxyLevelStart';
import { teleportEntity } from './epoxy/epoxyTeleports';
import { holdPlayerOnPad } from './epoxy/epoxyPlayer';
import { refreshBeams, resolveLasers } from './epoxy/epoxyLasers';
import { droppedActorId, launchRollingBall } from './epoxy/epoxyRollingBall';
import { advanceShots, canThrowStone, shotsStateKey, throwStone } from './epoxy/epoxyShots';
import { mergeBeamCells, turnTurrets, turretPhaseKey } from './epoxy/epoxyTurrets';
import {
  EpoxyContext,
  EpoxyVisualKind,
  EpoxyWorld,
  NO_PLAY_START_TICK,
  playerCharacterOf,
  rotatePlayers,
  revealedTerrain,
  canPlayerEnter,
  cc3dArrivalKey,
  cc2PlayerViewKey,
  cc2HiddenStateKey,
  copyCc2PlayerView,
  copyPendingDecision,
  copyCc3dArrival,
  buildGhostBar,
  blastedEdgeDiff,
  createEpoxyWorld,
  ghostBarEdited,
  getEntityAt,
  holdsItem,
  isButtonPressed,
  isCellClosedTrap,
  isTrapOpenedByWireOnly,
  isCovered,
  killPlayer,
  mapHeight,
  mapWidth,
  playersOf,
  rebuildDeviceLookups,
  refreshTrapLatch,
  UNLISTED_ACTOR_ORDINAL,
  withPlayer,
  isCc2FloorLike,
  copyHeldForce
} from './epoxy/epoxyWorld';
import {
  BeamCell,
  Cc2MirrorMove,
  Cc2PendingAction,
  Cc2PendingDecision,
  CloneLink,
  CompiledLevel,
  Direction,
  GridPoint,
  BlockSplash,
  LitCharge,
  PlayerCharacter,
  PlayerState,
  RuntimeEntity,
  Shot,
  SignalLink,
  SignalPulseState,
  SignalState,
  TileDefinition,
  TimedMove,
  TrapLink,
  PlayerSnapshot,
  UndoSnapshot
} from './types';

/** Collectibles held as a count beside the keys: a key colour, a blast charge, a pocket gate and a hurl stone. */
const COUNTED_COLLECTIBLES: ReadonlySet<string> = new Set(['key', 'charge', 'gate', 'stone', 'token']);

/** Pairs of boots needed for the cycle key to change anything. */
const MIN_BOOTS_TO_CYCLE = 2;
/** Ticks a player left sliding by a refused ice bonk waits before his forced slide step (Lexy make_player_decision, game.js:1612-1620). */
const ICE_BONK_SLIDE_COOLDOWN = 1;

/** CC2 engine: the frame of the wire phase of tic 0 (Lexy game.js:872-876): a clone let out then carries frame 0. */
const CC2_LOAD_PRESS_FRAME = 0;
/**
 * CC2 engine, wave 37: the order inside one Epoxy pass window of the Lexy frames, which run 2 (of the tic before), 0, 1: rank(f) = (f + 1) % 3
 * gives 2 -> 0, 0 -> 1, 1 -> 2 (see releaseAllowed).
 */
const WINDOW_RANK_SHIFT = 1;
function windowRank(lexyFrame: number): number {
  return (lexyFrame + WINDOW_RANK_SHIFT) % CC2_FRAMES_PER_TICK;
}
/** The order in which CC2 slaps the blocks next to the player when two direction keys are held (Lexy: north, south, west, east). */
const CC2_SLAP_ORDER: readonly Direction[] = ['N', 'S', 'W', 'E'];

/** The lit receivers a snapshot carries: a restore puts them back, so reveals before the next trace read the same beams as uninterrupted play (a laser gate under a top reads them). */
interface BeamSnapshotFields {
  litReceiverCells?: GridPoint[];
}

/**
 * CC2 engine, actor order: what the running tick tracks while the player takes his place in the actor list. Exists from the
 * start of the tick to its end and only on a level that plays in that order.
 */
interface ActorTick {
  /** The monster clock as the tick started: the player's turn reads it as the input did before the pass (see playActorTurn). */
  clockAtStart: number;
  /** Whether the player's decision (his early push) was played in this tick. */
  decided: boolean;
  /** Whether the player's turn was played in this tick. */
  turned: boolean;
  /** Whether the decision moved a block, which keeps the undo step of an input the turn then refused. */
  decisionMovedBlock: boolean;
}

/** The panels of a level without cell edges. */
const NO_PANELS: ReadonlyMap<number, readonly Direction[]> = new Map();
/** The canopy cells of a level without a canopy. */
const NO_CANOPIES: ReadonlySet<number> = new Set();

/** Multiplier of the hash that tells whether the blocks moved (any odd constant mixes the uid and the cell). */
const BLOCK_LAYOUT_HASH_MULTIPLIER = 31;

/** Copies an entity for a snapshot: the array fields are copied too, so the live entity and the snapshot never share one. */
export function copyEntity(e: RuntimeEntity): RuntimeEntity {
  const copy = { ...e };
  if (e.heldTools !== undefined) copy.heldTools = [...e.heldTools];
  if (e.heldKeys !== undefined) copy.heldKeys = [...e.heldKeys];
  if (e.cc2SteerQueue !== undefined) copy.cc2SteerQueue = e.cc2SteerQueue.map((press) => ({ ...press }));
  return copy;
}

export class GameEngine {
  /** The play state of the loaded level, shared with the engine modules. */
  private readonly w: EpoxyWorld = createEpoxyWorld();
  private readonly ctx: EpoxyContext;

  /** The panels built from this mask; rebuilt when a level with other cell edges loads. */
  private panelsMask: Uint8Array | null = null;
  private panelsView: ReadonlyMap<number, readonly Direction[]> = NO_PANELS;
  private canopyView: ReadonlySet<number> = NO_CANOPIES;

  private ticksElapsed: number = 0;
  private stepsCount: number = 0;
  private totalScore: number = 0;
  private scoreAtLevelStart: number = 0;
  private lastLevelScore: number = 0;
  private lastTimeBonus: number = 0;
  private paused: boolean = false;
  private undoStack: UndoSnapshot[] = [];
  private moveHistory: Direction[] = [];
  /** How many player moves are running (a held move runs single ones inside it); the win is told when the outermost one ends. */
  private moveDepth = 0;
  /** The win of a move in progress, waiting until that move has its step count and its history entry. */
  private winToTell: (() => void) | undefined;
  private timedMoveHistory: TimedMove[] = [];
  /** CC2 engine, actor order: the running tick's own state; undefined between ticks and on any other level. */
  private actorTick: ActorTick | undefined;
  /** CC2 engine, actor order: true while the stored input is played (at the player's turn or the forced step), so the entry points act at once. */
  private playingStored = false;
  /** CC2 engine, actor order: the undo snapshot taken when the first input of the tick was stored; the turn keeps it in place of its own. */
  private deferredUndo: UndoSnapshot | undefined;
  /** CC2 engine, actor order: while the stored input is played, how many undo snapshots its steps asked for (and not gave back); undefined outside the turn. */
  private turnUndoRequests: number | undefined;
  /** CC2 engine, actor order: what the player's turn of the last tick did (see getLastPlayerTurn). */
  private lastPlayerTurn: { dir: Direction; moved: boolean } | undefined;

  private onWinCallback:
    | ((levelId: string, timeRemaining: number, steps: number, score: number, moves: Direction[]) => void)
    | null = null;
  private onVisualEventCallback:
    | ((kind: 'chip' | 'item' | 'unlock' | 'splash' | 'explosion' | 'teleport' | 'win', x: number, y: number, colorKey?: string) => void)
    | null = null;

  constructor() {
    this.ctx = {
      world: this.w,
      emitVisual: (kind, x, y, colorKey) => this.emitVisual(kind, x, y, colorKey),
      completeLevel: () => this.completeLevel(),
      checkTargetsWin: () => this.checkTargetsWin(),
      triggerButton: (x, y, action) => triggerButton(this.ctx, x, y, action),
      teleportEntity: (entity, fromX, fromY, dir, landOnPad, pushedOut) => teleportEntity(this.ctx, entity, fromX, fromY, dir, landOnPad, pushedOut),
      // Wave 9 hooks of the actor order: the entity pass calls them at the player's place in the actor list.
      cc2PlayerDecides: () => this.playActorDecision(),
      cc2PlayerActs: () => this.playActorTurn(),
      // Wave 31: a trap that opens under the controlled player ejects him through his forced out-of-turn step, facing as he does.
      cc2ReleaseTrappedPlayer: () => {
        delete this.w.player.trapShutAtTurn;
        delete this.w.player.trapShutFresh;
        this.playForcedStep(this.w.player.dir);
      }
    };
  }

  public setOnWinCallback(
    cb: (levelId: string, timeRemaining: number, steps: number, score: number, moves: Direction[]) => void
  ): void {
    this.onWinCallback = cb;
  }

  public setOnVisualEventCallback(
    cb: (
      kind: 'chip' | 'item' | 'unlock' | 'splash' | 'explosion' | 'teleport' | 'win',
      x: number,
      y: number,
      colorKey?: string
    ) => void
  ): void {
    this.onVisualEventCallback = cb;
  }

  private emitVisual(
    kind: EpoxyVisualKind,
    x: number,
    y: number,
    colorKey?: string
  ): void {
    if (this.onVisualEventCallback) {
      this.onVisualEventCallback(kind, x, y, colorKey);
    }
  }

  /**
   * Starts (or restarts) a level. The random generator is seeded from the
   * level id unless a seed is given, so a level always plays out the same way
   * for the same inputs. Reloading the level that is already loaded is a
   * restart: the total score goes back to its value when the level started.
   */
  public loadLevel(level: CompiledLevel, seed?: number): void {
    const isRestart = this.w.level !== undefined && this.w.level.id === level.id;
    // The score is committed once the world has started: a level that fails to start leaves the score where it was.
    startLevelWorld(this.ctx, level, seed);
    if (isRestart) {
      this.totalScore = this.scoreAtLevelStart;
    } else {
      this.scoreAtLevelStart = this.totalScore;
    }
    // Uids restart at 1 with the level: a bomb removal of the previous one must not fire a press here.
    restoreBombRemovals(this.w, undefined);
    blowUpLoadBombs(this.ctx);
    this.ticksElapsed = 0;
    this.w.cc2TickSerial = 0;
    this.stepsCount = 0;
    this.lastLevelScore = 0;
    this.lastTimeBonus = 0;
    this.paused = false;
    this.undoStack = [];
    this.moveHistory = [];
    this.winToTell = undefined;
    this.timedMoveHistory = [];
    this.actorTick = undefined;
    this.playingStored = false;
    this.deferredUndo = undefined;
    this.lastPlayerTurn = undefined;
  }

  /**
   * Replay option of the CC2 replay check: the random force floors start their shared turn at `dir` (the replay header's force
   * floor start, Lexy game.js:3061-3069). Only a CC2-engine level honours it, and only a call made right after loadLevel; live
   * play keeps the default start.
   */
  public setReplayForceStart(dir: Direction): void {
    if (!usesCc2Engine(this.w.level)) return;
    this.w.forceCycleTurn = FORCE_CYCLE_ORDER.indexOf(dir as (typeof FORCE_CYCLE_ORDER)[number]);
  }

  /** Successful player moves, in order. */
  public getMoveHistory(): Direction[] {
    return [...this.moveHistory];
  }

  /**
   * Where the turrets' clock stands, for searches that tell game states apart: empty on a level
   * without turrets (every other key stays as it was).
   */
  public getTurretPhaseKey(): string {
    return turretPhaseKey(this.w, this.ticksElapsed);
  }

  /** Ticks elapsed since loadLevel (rolled back by undo). */
  public getTick(): number {
    return this.ticksElapsed;
  }

  /**
   * Player moves stamped with the tick at which they were applied, meant for
   * replays: load the level, then before each tick() apply every move whose
   * tick equals getTick(), in order. The history holds every successful move
   * plus every rejected attempt that still changed the simulation (turned the
   * player, revealed a wall, opened a door). Attempts rejected without any
   * effect (cooldown, ice lock, pushing against a force floor) are left out.
   */
  /** Debug: pushes since the level loaded that moved a block other than the one pushed directly (chains, partial ones included). */
  public getChainPushCount(): number {
    return this.w.chainPushCount;
  }

  public getTimedMoveHistory(): TimedMove[] {
    return this.timedMoveHistory.map((m) => ({ ...m }));
  }

  /** Width of the loaded level, in cells; levels set their own size. */
  public getMapWidth(): number {
    return mapWidth(this.w);
  }

  /** Height of the loaded level, in cells. */
  public getMapHeight(): number {
    return mapHeight(this.w);
  }

  public getLevel(): CompiledLevel {
    return this.w.level;
  }

  public getTerrain(): string[][] {
    return this.w.terrain;
  }

  public getItems(): (string | null)[][] {
    return this.w.items;
  }

  public getEntities(): RuntimeEntity[] {
    return this.w.entities;
  }

  public getTrapLinks(): TrapLink[] {
    return this.w.trapLinks;
  }

  public getCloneLinks(): CloneLink[] {
    return this.w.cloneLinks;
  }

  public getPlayer(): PlayerState {
    return this.w.player;
  }

  /**
   * The shots in flight, in the order they were fired; undefined on a level without shot launchers or hurl stones,
   * so nothing about shots reaches a level that has none. The list is shared: do not mutate it.
   */
  public getShots(): readonly Shot[] | undefined {
    return this.w.hasShots ? this.w.shots : undefined;
  }

  /** The state of the signal network; undefined on a level without one, so nothing about it reaches such a level or its hash. */
  public getSignalState(): SignalState | undefined {
    return copySignalState(this.w);
  }

  /** The pulse memory of the signal network (arrivals not yet read, presses carried); undefined when empty, so nothing about it reaches a level without pulses or its hash. */
  public getSignalPulses(): SignalPulseState | undefined {
    return copySignalPulses(this.w);
  }

  /** The compiled signal links by cell coordinates; undefined on a level without signals. Read only, for drawing. */
  public getSignalLinks(): readonly SignalLink[] | undefined {
    return signalLinksOf(this.w);
  }

  /** The cells (y * width + x) whose signal node is on at the last settle; undefined without signals. Read only, for drawing. */
  public getPoweredSignalCells(): ReadonlySet<number> | undefined {
    return poweredSignalCellsOf(this.w);
  }

  /** The count of each counter gate by cell (y * width + x); undefined without a counter. Read only, for drawing. */
  public getCounterValues(): ReadonlyMap<number, number> | undefined {
    return counterValuesOf(this.w);
  }

  /** Sink edges the signal network has reported since the level loaded; a diagnostic, undefined without signals. */
  public getSignalEdgeCounts(): { rising: number; falling: number } | undefined {
    return this.w.signals === undefined ? undefined : { ...this.w.signals.edgeCounts };
  }

  /**
   * The parity of the toggle presses, one bit per toggle family that hides a toggle wall or flame jet under a removable top;
   * undefined on a level that hides none, so nothing about it reaches a level without one.
   */
  public getToggleParity(): number | undefined {
    return this.w.coveredToggleBits !== 0 ? this.w.toggleParity : undefined;
  }

  /** The character the player is now (the level's character until a transmogrifier switches it). */
  public getPlayerCharacter(): PlayerCharacter {
    return playerCharacterOf(this.w);
  }

  /** True when the level has several players, so that the state of the others is part of snapshots, hashes and search keys. */
  private hasSeveralPlayers(): boolean {
    return (this.w.level.extraPlayers?.length ?? 0) > 0;
  }

  /**
   * The players not controlled now, in swap order; undefined on a level with one player, so nothing about them reaches
   * a native level, its hash or its search keys. The list is shared: do not mutate it.
   */
  public getParkedPlayers(): readonly PlayerState[] | undefined {
    return this.hasSeveralPlayers() ? this.w.parked : undefined;
  }

  /** How many players already left through an exit; undefined on a level with one player. */
  public getExitedPlayers(): number | undefined {
    return this.hasSeveralPlayers() ? this.w.exitedPlayers : undefined;
  }

  /**
   * The player's character while a transmogrifier made it differ from the level's; undefined otherwise, so nothing about it
   * reaches a level whose player never crossed one, its hash or its search keys.
   */
  public getPlayerCharacterSwitch(): PlayerCharacter | undefined {
    if (this.hasSeveralPlayers()) return undefined;
    const character = playerCharacterOf(this.w);
    return character !== (this.w.level.character ?? DEFAULT_PLAYER_CHARACTER) ? character : undefined;
  }

  /** Arrivals counted on turning force floors; undefined on a level without one, so nothing about it reaches a level without one. */
  public getForceCycleTurn(): number | undefined {
    return this.w.hasForceCycle ? this.w.forceCycleTurn : undefined;
  }

  /**
   * Whether a toggle clock holds the level timer; undefined on a level without a toggle clock, so nothing about it reaches
   * a level without one or its hash.
   */
  public getPausedTicks(): number {
    return this.w.pausedTicks;
  }

  public isTimerPaused(): boolean | undefined {
    return this.w.hasToggleClock ? this.w.timerPaused : undefined;
  }

  /**
   * The track cells of the level as [cell index, active segment or -1 without a switch, side the last actor came in by], by
   * cell; undefined on a level without track cells, so nothing about them reaches a level without one or its hash.
   * The segments each cell holds are static and live in the level's `railTracks`.
   */
  public getRailState(): readonly (readonly [number, number, Direction])[] | undefined {
    return this.w.railCells.size > 0 ? railStateOf(this.w) : undefined;
  }

  /**
   * The blast charges lit and not yet blasted, with the absolute tick each blasts at; undefined when none is lit,
   * so nothing about charges reaches a level without one or its hash.
   */
  public getBlockSplashes(): readonly BlockSplash[] | undefined {
    if (this.w.blockSplashes.size === 0) return undefined;
    const width = this.getMapWidth();
    const out: BlockSplash[] = [];
    for (const [cell, until] of this.w.blockSplashes) {
      const passes = until - this.w.ccMonsterClock;
      if (passes > 0) {
        out.push({
          x: cell % width,
          y: Math.floor(cell / width),
          left: Math.min(1, passes / CC2_SPLASH_BLOCK_PASSES),
          kind: this.w.blockExplosions.has(cell) ? 'explosion' : 'splash'
        });
      }
    }
    return out.length > 0 ? out : undefined;
  }

  public getLitCharges(): readonly LitCharge[] | undefined {
    return this.w.litCharges.length > 0 ? copyLitCharges(this.w) : undefined;
  }

  /**
   * The runtime state beyond the grid that tells search states apart: the shots in flight, the toggle
   * parity, the spent reveal cells and the entry side recorded on swivel doors. An empty string on a level with none of them, so the keys of other levels stay as they were.
   */
  public getRuntimeKeyExtra(): string {
    const parity = this.getToggleParity();
    const spent = this.getSpentRevealCells();
    const parts = [shotsStateKey(this.getShots())].filter((part) => part !== '');
    if (parity !== undefined) parts.push(`${TOGGLE_PARITY_KEY_PREFIX}${parity}`);
    const forceCycleTurn = this.getForceCycleTurn();
    if (forceCycleTurn !== undefined) parts.push(`${FORCE_CYCLE_KEY_PREFIX}${forceCycleTurn % FORCE_CYCLE_ORDER.length}`);
    const switched = this.getPlayerCharacterSwitch();
    if (switched !== undefined) parts.push(`${PLAYER_CHARACTER_KEY_PREFIX}${switched}`);
    if (this.hasSeveralPlayers()) parts.push(`${PLAYERS_KEY_PREFIX}${this.playersStateKey()}`);
    if (this.w.hasToggleClock) parts.push(`${TIMER_PAUSE_KEY_PREFIX}${this.w.timerPaused ? 1 : 0}`);
    if (this.w.litCharges.length > 0) parts.push(`${LIT_CHARGE_KEY_PREFIX}${litChargesStateKey(this.w, this.ticksElapsed)}`);
    if (spent !== undefined) parts.push(`${SPENT_REVEAL_KEY_PREFIX}${spent.join(',')}`);
    if (this.w.swivelEntry.size > 0) {
      const entries = [...this.w.swivelEntry].sort((a, b) => a[0] - b[0]).map(([cell, side]) => `${cell}${side}`);
      parts.push(`${SWIVEL_ENTRY_KEY_PREFIX}${entries.join(',')}`);
    }
    if (this.w.railCells.size > 0) parts.push(`${RAIL_STATE_KEY_PREFIX}${railStateKey(this.w)}`);
    const arrivals = cc3dArrivalKey(this.w);
    if (arrivals !== '') parts.push(`${CC3D_ARRIVAL_KEY_PREFIX}${arrivals}`);
    // The teeth of a CC2-engine level aim at the apparent player position, so it tells search states apart.
    if (usesCc2Engine(this.w.level)) {
      const view = cc2PlayerViewKey(this.w);
      if (view !== '') parts.push(`${CC2_PLAYER_VIEW_KEY_PREFIX}${view}`);
      const hidden = cc2HiddenStateKey(this.w);
      if (hidden !== '') parts.push(`${CC2_HIDDEN_STATE_KEY_PREFIX}${hidden}`);
    }
    return parts.join('|');
  }

  /** Search state of the other players: the exit count, then each parked player's cell, facing, motion, inventory and character. */
  private playersStateKey(): string {
    const one = (p: PlayerState): string => {
      const marks = `${p.cc2SlideFrame ?? ''}${p.cc2FrameRetry === true ? 'r' : ''}${p.cc2PrePassMoved === true ? 'm' : ''}${p.cc2ParkFrame !== undefined ? 'k' : ''}`;
      return [
        p.x,
        p.y,
        p.dir,
        p.isSliding ? p.slideDir : '-',
        p.moveCooldown,
        p.slideCooldown,
        p.character ?? DEFAULT_PLAYER_CHARACTER,
        Object.entries(p.keys)
          .filter(([, count]) => count > 0)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([id, count]) => `${id}x${count}`)
          .join('+'),
        [...p.boots].sort().join('+'),
        p.belt !== undefined && p.belt.length > 0 ? p.belt.join('+') : '',
        `${p.softPadDue === true ? 'f' : ''}${p.padHeld === true ? 'h' : ''}`,
        ...(p.teleportExit !== undefined ? [`e${p.teleportExit}`] : []),
        // CC2 engine: the frame marks of a parked player (cc2SlideFrame, cc2FrameRetry, cc2PrePassMoved, cc2ParkFrame); absent elsewhere.
        ...(marks === '' ? [] : [marks])
      ].join(',');
    };
    return `${this.w.exitedPlayers}:${this.w.parked.map(one).join(';')}`;
  }

  /**
   * The cells that revealed their hidden terrain and hold their original top again (a block sunk in the
   * revealed water makes dirt again), by sorted cell index; undefined when there is none. Such a cell looks
   * as it did before the reveal but no longer hides anything, so it tells search states apart.
   */
  public getSpentRevealCells(): number[] | undefined {
    if (this.w.revealedCells.size === 0) return undefined;
    const width = this.w.terrain[0]?.length ?? 0;
    const spent = [...this.w.revealedCells]
      .filter((index) => {
        const row = Math.floor(index / width);
        const original = this.w.level.terrain[row];
        return this.w.terrain[row][index % width] === original[index % width];
      })
      .sort((a, b) => a - b);
    return spent.length > 0 ? spent : undefined;
  }

  /**
   * The terrain a removable top at the cell would show once opened now, or undefined when it hides none
   * or the cell has already revealed it.
   */
  public getRevealedTerrain(x: number, y: number): string | undefined {
    return revealedTerrain(this.w, x, y) ?? undefined;
  }

  /** The live thin-wall mask of the level: a CC2 blast replaces the memoized one. */
  public getEdgeMask(): Uint8Array | null {
    return this.w.edgeMask;
  }

  public getChipsRemaining(): number {
    return Math.max(0, this.w.chipsRemaining);
  }

  public getTimeRemainingSeconds(): number {
    const { ticksPerSecond } = ConfigRegistry.getGame().timing;
    // The ticks a toggle clock held the timer do not count (always 0 on a level without one); a started second counts whole.
    // Equal to the former whole-second formula while extraTimeTicks is 0, as long as ticksPerSecond and the stopwatch seconds are integers.
    const left = (this.w.level.timeLimitSeconds + this.w.extraTimeSeconds) * ticksPerSecond + this.w.extraTimeTicks - (this.ticksElapsed - this.w.pausedTicks);
    return Math.max(0, Math.ceil(left / ticksPerSecond));
  }

  /** Seconds gained from stopwatch items in this level, net of penalties. */
  public getExtraTimeSeconds(): number {
    return this.w.extraTimeSeconds;
  }

  /** CC2 engine: ticks a stopwatch clamp added on top of getExtraTimeSeconds; 0 on any other level. */
  public getExtraTimeTicks(): number {
    return this.w.extraTimeTicks;
  }

  /** Factor the level score is multiplied by at the exit. */
  public getLevelScoreMultiplier(): number {
    return this.w.levelScoreMultiplier;
  }

  /** Points from bonus flags picked up in this level, paid with the level score at the exit. */
  public getLevelBonusPoints(): number {
    return this.w.levelBonusPoints;
  }

  /** Keys, blast charges, pocket gates, hurl stones and boots the player holds, in the order of tiles.json. */
  public getHeldItems(): string[] {
    const held: string[] = [];
    for (const id of Object.keys(ConfigRegistry.getTiles().tiles)) {
      const def = ConfigRegistry.getTile(id);
      if (COUNTED_COLLECTIBLES.has(def.collectible ?? '') && (this.w.player.keys[id] || 0) > 0) held.push(id);
      else if (def.collectible === 'boot' && this.w.player.boots.has(id)) held.push(id);
    }
    return held;
  }

  /** True when the player holds the item: a key of that colour, or those boots. */
  public holdsItem(itemId: string): boolean {
    return holdsItem(this.w, itemId);
  }

  /** Whether the player, with what they carry now, may step on the tile (the rule of a step, for the path tools). */
  public canPlayerStepOn(tile: TileDefinition, itemId?: string | null): boolean {
    return canPlayerEnter(this.w, tile, itemId);
  }

  /**
   * Puts a held key or pair of boots down on the player's cell. The cell must
   * hold no item; the drop does not pick the item up again, since pickups only
   * happen on entering a cell. A held blast charge goes down lit instead, and
   * blasts when its fuse has run out; a held pocket gate becomes a teleporter
   * pad on a plain floor cell. Returns false when nothing was dropped.
   *
   * CC2 engine, actor order: the drop is stored for the player's turn and played there, before his move, and true means stored.
   * `null` there puts down the tool held longest, chosen at the turn (after any cycle given in the same tick), not at the input.
   */
  public dropItem(itemId: string | null): boolean {
    if (this.defersInput()) return this.deferAction({ kind: 'drop', itemId });
    const dropped = this.dropItemNow(itemId);
    // CC2 engine: what was put down leaves the belt, the oldest tool of its kind first.
    if (dropped && usesToolBelt(this.w) && itemId !== null) {
      const player = this.w.player;
      const at = player.belt?.indexOf(itemId) ?? -1;
      if (player.belt !== undefined && at >= 0) player.belt.splice(at, 1);
      syncToolBelt(player);
    }
    return dropped;
  }

  private dropItemNow(itemId: string | null): boolean {
    if (!this.beginInput()) return false;
    if (!itemId || !this.holdsItem(itemId)) {
      this.w.statusBannerKey = 'hud.messages.drop_nothing';
      return false;
    }
    // A toll token is never set down: it is spent at a thief or kept.
    // On a belt level the bribe is a tool like the others (Lexy tiletypes.js bribe) and is set down; the toll token never is.
    if (ConfigRegistry.getTile(itemId).collectible === 'token' && !(itemId === BRIBE_ITEM_ID && usesToolBelt(this.w))) {
      this.w.statusBannerKey = itemId === BRIBE_ITEM_ID ? 'hud.messages.drop_bribe' : 'hud.messages.drop_token';
      AudioManager.playSfx('blocked');
      return false;
    }
    // A hurl stone is thrown ahead, not set down: the cell under the player does not matter. On a CC2-engine level the bowling
    // ball is set down like any item and rolls off as an actor.
    if (ConfigRegistry.getTile(itemId).collectible === 'stone') return usesCc2Engine(this.w.level) && droppedActorId(itemId) !== undefined ? this.setDownRollingBall(itemId) : this.throwHeldStone(itemId);
    const x = this.w.player.x;
    const y = this.w.player.y;
    // An empty no-sign takes the item dropped on it (Lexy no_sign.blocks reads the item of the cell): the cell counts as free. A pad becomes
    // terrain and leaves the sign empty; an item with no sign of its own cannot be put there.
    const onEmptySign = this.w.items[y][x] === NO_SIGN_EMPTY_ID;
    const dropsAsPad = ConfigRegistry.getTile(itemId).collectible === 'gate';
    const signVariant = onEmptySign && !dropsAsPad ? noSignVariantOf(itemId) : undefined;
    if (this.w.items[y][x] !== null && !(onEmptySign && (dropsAsPad || signVariant !== undefined))) {
      this.w.statusBannerKey = 'hud.messages.drop_cell_occupied';
      AudioManager.playSfx('blocked');
      return false;
    }
    // The boots that keep the player safe on this very cell stay on their feet. A level imported from CC2 plays
    // by the CC2 rule, which allows the drop: the hazard only acts on arrival, so the player stays alive. The one exception is a drop
    // while his step onto the cell still runs: the hazard is judged when the step ends, so the drop is refused until then.
    if (this.w.level.cc2 === undefined && ConfigRegistry.getTile(this.w.terrain[y][x]).protectedByItem === itemId) {
      this.w.statusBannerKey = 'hud.messages.drop_protected';
      AudioManager.playSfx('blocked');
      return false;
    }

    if (dropWouldUnguardPendingHazard(this.w, itemId)) {
      this.w.statusBannerKey = 'hud.messages.drop_mid_step';
      AudioManager.playSfx('blocked');
      return false;
    }

    const def = ConfigRegistry.getTile(itemId);
    // A pocket gate is set down as a pad on floor only (on the CC2 engine, a floor carrying wires too): no other terrain, and nothing hidden under the floor.
    if (def.collectible === 'gate' && (!isCc2FloorLike(this.w, this.w.terrain[y][x]) || isCovered(this.w, x, y))) {
      this.w.statusBannerKey = 'hud.messages.drop_not_floor';
      AudioManager.playSfx('blocked');
      return false;
    }

    this.saveUndoSnapshot();
    if (COUNTED_COLLECTIBLES.has(def.collectible ?? '')) {
      this.spendHeldItem(itemId);
    } else if (!(usesToolBelt(this.w) && takeExtraBootCopy(this.w.player, itemId))) {
      // On a belt level an extra pair of the boots goes down first, the worn pair stays.
      this.w.player.boots.delete(itemId);
    }
    if (signVariant !== undefined) {
      // The sign now names the item. A charge or dynamite set down on it stays unlit: no fuse runs there (Lexy dynamite.on_depart, item mod).
      this.w.items[y][x] = signVariant;
    } else if (def.collectible === 'charge' && def.cc2Dynamite === true) {
      // Dynamite lights once the player has left the cell, not when it is set down.
      setDownDynamite(this.w, x, y, itemId, shieldedFromContact(this.w.player));
    } else if (def.collectible === 'charge') {
      lightCharge(this.w, x, y, def.dropsAs as string, this.ticksElapsed, ConfigRegistry.getGame().timing.chargeFuseTicks);
    } else if (def.collectible === 'gate') {
      // The pad stays for good; the player stands on it and does not jump, since a jump happens on arrival only.
      this.w.terrain[y][x] = def.dropsAsTerrain as string;
    } else {
      this.w.items[y][x] = itemId;
    }
    // An item on the cell may stop a turret beam that opacity 'block' reads.
    this.w.beamDirty = true;
    this.w.statusBannerKey = null;
    this.timedMoveHistory.push({ tick: this.ticksElapsed, dir: this.w.player.dir, drop: itemId });
    AudioManager.playSfx('item');
    this.emitVisual('item', x, y, def.colorKey || 'blue');
    return true;
  }

  /** Takes one of a counted held item out of the pocket, removing the entry when the last one goes. */
  private spendHeldItem(itemId: string): void {
    const left = (this.w.player.keys[itemId] || 0) - 1;
    if (left > 0) {
      this.w.player.keys[itemId] = left;
    } else {
      delete this.w.player.keys[itemId];
    }
  }

  /**
   * CC2 engine: sets the bowling ball down on the player's cell, where it becomes a rolling ball that leaves at once toward the
   * way faced. Refused, with no tick and the ball kept, while the player is in the cooldown of a step and when the cell holds an
   * item; never refused by what is ahead (a ball that cannot roll is spent). Returns false when nothing was set down.
   */
  private setDownRollingBall(itemId: string): boolean {
    const { x, y, dir } = this.w.player;
    if (this.w.player.moveCooldown > 0) {
      this.w.statusBannerKey = 'hud.messages.throw_busy';
      AudioManager.playSfx('blocked');
      return false;
    }
    // An empty no-sign takes no item from a ball: it rolls off and the sign stays.
    if (this.w.items[y][x] !== null && this.w.items[y][x] !== NO_SIGN_EMPTY_ID) {
      this.w.statusBannerKey = 'hud.messages.drop_cell_occupied';
      AudioManager.playSfx('blocked');
      return false;
    }
    this.saveUndoSnapshot();
    this.spendHeldItem(itemId);
    launchRollingBall(this.ctx, x, y, dir, itemId, true);
    this.w.beamDirty = true;
    this.w.statusBannerKey = null;
    this.timedMoveHistory.push({ tick: this.ticksElapsed, dir, drop: itemId });
    AudioManager.playSfx('item');
    return true;
  }

  /**
   * Throws the held hurl stone one cell ahead in the direction faced. Refused, with no tick and the stone kept, while
   * the player is sliding or still in the cooldown of a step, and when the cell ahead would stop the stone at once.
   * The stone is single-use: it is gone once it ends. Returns false when nothing was thrown.
   */
  private throwHeldStone(itemId: string): boolean {
    const { x, y, dir } = this.w.player;
    if (this.w.player.isSliding || this.w.player.moveCooldown > 0) {
      this.w.statusBannerKey = 'hud.messages.throw_busy';
      AudioManager.playSfx('blocked');
      return false;
    }
    if (!canThrowStone(this.w, x, y, dir)) {
      this.w.statusBannerKey = 'hud.messages.throw_blocked';
      AudioManager.playSfx('blocked');
      return false;
    }
    this.saveUndoSnapshot();
    this.spendHeldItem(itemId);
    throwStone(this.ctx);
    // A bomb or a block gone from a beam path changes the beams.
    this.w.beamDirty = true;
    this.w.statusBannerKey = null;
    this.timedMoveHistory.push({ tick: this.ticksElapsed, dir, drop: itemId });
    AudioManager.playSfx('item');
    return true;
  }

  public getStepsCount(): number {
    return this.stepsCount;
  }

  /**
   * Starts this engine from a score earned elsewhere: the page plays levels of
   * different rulesets with different engines, and the total score runs on.
   */
  public carryTotalScore(total: number): void {
    this.totalScore = total;
    this.scoreAtLevelStart = total;
  }

  public getTotalScore(): number {
    return this.totalScore;
  }

  public getLastLevelScore(): number {
    return this.lastLevelScore;
  }

  public getLastTimeBonus(): number {
    return this.lastTimeBonus;
  }

  public isLevelCompleted(): boolean {
    return this.w.levelCompleted;
  }

  public isPaused(): boolean {
    return this.paused;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
  }

  public togglePause(): boolean {
    this.paused = !this.paused;
    return this.paused;
  }

  public getStatusBannerKey(): string | null {
    return this.w.statusBannerKey;
  }

  public isPlayerOnHint(): boolean {
    const tileId = this.w.terrain[this.w.player.y]?.[this.w.player.x];
    return ConfigRegistry.getTile(tileId).showsHint === true;
  }

  /** Undo is refused once the level is won: the score is already awarded. */
  public canUndo(): boolean {
    return !this.w.levelCompleted && (this.undoStack.length > 0 || this.deferredUndo !== undefined);
  }

  /**
   * Takes an undo step. Returns the oldest step the cap pushed out to make room, so that a step that is then refused can put it back
   * (see dropLastUndoSnapshot); undefined when nothing was pushed out, or when the turn of a stored input only counts the request.
   */
  public saveUndoSnapshot(): UndoSnapshot | undefined {
    // The turn of a stored input keeps the snapshot taken when the input was stored, pushed once at its end (see playStoredInput).
    if (this.turnUndoRequests !== undefined) {
      this.turnUndoRequests++;
      return undefined;
    }
    return this.pushUndoSnapshot(this.captureState());
  }

  /** Ends the collection of the undo requests of the turn; whether a step of it still asks for a snapshot. */
  private endTurnUndoRequest(): boolean {
    const requested = (this.turnUndoRequests ?? 0) > 0;
    this.turnUndoRequests = undefined;
    return requested;
  }

  /**
   * Gives back the snapshot the last step asked for (a refused step): the one it pushed, or the request the turn counts.
   * `evicted` is the oldest step that push made room by removing: it goes back to the bottom, so a refused step costs no history.
   */
  private dropLastUndoSnapshot(evicted?: UndoSnapshot): void {
    if (this.turnUndoRequests !== undefined) {
      this.turnUndoRequests = Math.max(0, this.turnUndoRequests - 1);
      return;
    }
    this.undoStack.pop();
    if (evicted !== undefined) this.undoStack.unshift(evicted);
  }

  /** The undo steps as they stand, with the requests of a turn in progress, to put back after a try that may not be kept. */
  private undoState(): { stack: UndoSnapshot[]; requests: number | undefined } {
    return { stack: [...this.undoStack], requests: this.turnUndoRequests };
  }

  private restoreUndoState(state: { stack: UndoSnapshot[]; requests: number | undefined }): void {
    this.undoStack = [...state.stack];
    this.turnUndoRequests = state.requests;
  }
  /** Pushes a step, removing the oldest one when the stack is at the cap; returns the one removed, if any. */
  private pushUndoSnapshot(snap: UndoSnapshot): UndoSnapshot | undefined {
    const maxSnapshots = ConfigRegistry.getGame().timing.maxUndoSnapshots;
    const evicted = this.undoStack.length >= maxSnapshots ? this.undoStack.shift() : undefined;
    this.undoStack.push(snap);
    return evicted;
  }

  /**
   * Copies the whole mutable game state. Undo uses it, and so does the piece
   * solver, which explores moves by restoring states instead of replaying.
   */
  public captureState(): UndoSnapshot & BeamSnapshotFields {
    const bombRemovals = snapshotBombRemovals(this.w);
    return {
      terrain: this.w.terrain.map((r) => [...r]),
      items: this.w.items.map((r) => [...r]),
      entities: this.w.entities.map(copyEntity),
      player: this.snapshotPlayer(this.w.player),
      // Only a level with several players saves the others and the count of those who left.
      ...(this.hasSeveralPlayers()
        ? { parked: this.w.parked.map((p) => this.snapshotPlayer(p)), exitedPlayers: this.w.exitedPlayers }
        : {}),
      chipsRemaining: this.w.chipsRemaining,
      ticksElapsed: this.ticksElapsed,
      stepsCount: this.stepsCount,
      totalScore: this.totalScore,
      extraTimeSeconds: this.w.extraTimeSeconds,
      ...(this.w.extraTimeTicks !== 0 ? { extraTimeTicks: this.w.extraTimeTicks } : {}),
      levelBonusPoints: this.w.levelBonusPoints,
      levelScoreMultiplier: this.w.levelScoreMultiplier,
      rngState: this.w.rng.getState(),
      nextEntityUid: this.w.nextEntityUid,
      moveHistoryLength: this.moveHistory.length,
      timedMoveHistoryLength: this.timedMoveHistory.length,
      // Only a level with turrets reads the play start; the other snapshots stay as they were.
      ...(this.w.hasTurrets ? { playStartTick: this.w.playStartTick } : {}),
      // Only a moment inside a tick that already fired a launcher has fired launchers to put back.
      ...(this.w.firedLaunchers.size > 0 ? { firedLaunchers: [...this.w.firedLaunchers] } : {}),
      // Only a level with shot launchers or hurl stones has shots to put back.
      ...(this.w.hasShots ? { shots: this.w.shots.map((shot) => ({ ...shot })) } : {}),
      // Only a level with a toggle wall or flame jet under a removable top reads the parity of the presses.
      ...(this.w.coveredToggleBits !== 0 ? { toggleParity: this.w.toggleParity } : {}),
      // Only a level with a turning force floor counts arrivals on it.
      ...(this.w.hasForceCycle ? { forceCycleTurn: this.w.forceCycleTurn } : {}),
      // Only a player a transmogrifier switched has a character to put back.
      ...(this.getPlayerCharacterSwitch() !== undefined ? { playerCharacter: playerCharacterOf(this.w) } : {}),
      // Only a level with a toggle clock can hold its timer.
      ...(this.w.hasToggleClock ? { timerPaused: this.w.timerPaused, pausedTicks: this.w.pausedTicks } : {}),
      // Only a classic-rules level reads the entity-pass clock (the teeth cycle).
      ...(this.w.ccRules || this.w.cc3dPace ? { ccMonsterClock: this.w.ccMonsterClock } : {}),
      // Only a CC2-engine level that has run a tick has an apparent player position.
      ...(this.w.cc2PlayerView !== undefined && usesCc2Engine(this.w.level) ? { cc2PlayerView: copyCc2PlayerView(this.w.cc2PlayerView) } : {}),
      // Only a CC2-engine level with a splash still lasting has one to put back.
      ...(this.w.blockSplashes.size > 0 ? { blockSplashes: [...this.w.blockSplashes] } : {}),
      ...(this.w.blockExplosions.size > 0 ? { blockExplosions: [...this.w.blockExplosions] } : {}),
      ...(this.w.ccGenerators !== null ? { ccGenerators: [this.w.ccGenerators.walkerHigh, this.w.ccGenerators.walkerLow, this.w.ccGenerators.main] as [number, number, number] } : {}),
      // Only a CC2 level that set a blob modifier has one to put back.
      ...(this.w.ccGenerators?.blobModifier !== undefined ? { ccBlobModifier: this.w.ccGenerators.blobModifier } : {}),
      // Only a CC2-engine level with a wire-fired cloner or launcher waiting for the next tick has edges to put back.
      ...(this.w.cc2DeferredSinkEdges.length > 0 ? { cc2DeferredSinkEdges: this.w.cc2DeferredSinkEdges.map((edge) => ({ ...edge })) } : {}),
      ...(this.w.cc2BrownHeld !== undefined ? { cc2BrownHeld: [...this.w.cc2BrownHeld] } : {}),
      // Only a CC2-engine level with a decision for the mirror players to copy, a blasted wall or a blasted ghost bar cell has them to put back.
      ...(this.w.mirrorMove !== undefined ? { mirrorMove: copyMirrorMove(this.w.mirrorMove) } : {}),
      // Only a CC2-engine level with an input stored for the player's turn has one to put back.
      ...(this.w.cc2PendingDecision !== undefined ? { cc2PendingDecision: copyPendingDecision(this.w.cc2PendingDecision) } : {}),
      ...(this.w.blastedEdgeMask !== undefined ? { blastedEdgeMask: Array.from(this.w.blastedEdgeMask) } : {}),
      ...(ghostBarEdited(this.w) ? { ghostBar: [...(this.w.ghostBar as Set<number>)] } : {}),
      // Only a CC2-engine level with a button toggled by a rolling ball has cells to put back.
      ...(this.w.cc2ToggledButtonCells.length > 0 ? { cc2ToggledButtonCells: [...this.w.cc2ToggledButtonCells] } : {}),
      // Only a CC2-engine level whose coming tick's frame pre-pass already ran has it to put back.
      ...(this.w.cc2PrePassDone === true ? { cc2PrePassDone: true as const } : {}),
      ...(this.w.cc2HeldForce !== undefined ? { cc2HeldForce: copyHeldForce(this.w.cc2HeldForce) } : {}),
      ...(this.w.cc2WireFrameNext !== undefined ? { cc2WireFrameNext: this.w.cc2WireFrameNext } : {}),
      // A refused key stays until the tick end: a step taken between the key and the tick (a cycle key) may be undone or restored in between.
      ...(this.w.cc2KeyRefused === true ? { cc2KeyRefused: true as const } : {}),
      // The CC2 engine keeps its creatures in the list itself (a clone takes the template's place), so it has no slots to put back.
      ...(this.w.ccRules && !usesCc2Engine(this.w.level) ? { ccSlots: [...this.w.ccSlots] } : {}),
      ...(this.w.ccArrivals.length > 0 ? { ccArrivals: this.w.ccArrivals.map((a) => ({ ...a })) } : {}),
      // Only a CC2-engine level with a bomb removal whose queued button press has not run yet has uids to put back.
      ...(bombRemovals.length > 0 ? { bombRemovalsApplied: bombRemovals } : {}),
      // Only a level with a lit blast charge has a fuse to put back.
      ...(this.w.litCharges.length > 0 ? { litCharges: copyLitCharges(this.w) } : {}),
      // The lit receivers feed what a laser gate under a removable top shows; they are put back with the grid, so reveals before the next trace read the same beams.
      litReceiverCells: this.w.litReceiverCells.map((cell) => ({ ...cell })),
      // Only a level that revealed something has revealed cells to put back.
      ...(this.w.revealedCells.size > 0 ? { revealedCells: [...this.w.revealedCells] } : {}),
      // Only a level with an actor inside a swivel door has an entry side to put back.
      ...(this.w.swivelEntry.size > 0 ? { swivelEntry: [...this.w.swivelEntry] } : {}),
      // Only a level with track cells has switches and entry sides to put back.
      ...(this.w.railCells.size > 0 ? { railState: railStateOf(this.w) } : {}),
      // Only a level with a signal network has network state to put back.
      ...(this.w.signals !== undefined ? { signals: cloneSignalState(this.w.signals.state) } : {}),
      // Only a pulse button with an arrival not yet read, or a press carried, has memory to put back.
      ...(copySignalPulses(this.w) !== undefined ? { signalPulses: copySignalPulses(this.w) } : {})
    };
  }

  /** Copies one player for a snapshot; a level with several players keeps each player's own character. */
  private snapshotPlayer(p: PlayerState): PlayerSnapshot {
    return {
      x: p.x,
      y: p.y,
      dir: p.dir,
      isSliding: p.isSliding,
      slideDir: p.slideDir,
      moveCooldown: p.moveCooldown,
      slideCooldown: p.slideCooldown,
      inWater: p.inWater,
      keys: { ...p.keys },
      boots: Array.from(p.boots),
      ...(p.forcePermission !== undefined ? { forcePermission: p.forcePermission } : {}),
      ...(p.teleportExit !== undefined ? { teleportExit: p.teleportExit } : {}),
      ...(p.cc3dArrival !== undefined ? { cc3dArrival: copyCc3dArrival(p.cc3dArrival) } : {}),
      ...(p.belt !== undefined && p.belt.length > 0 ? { belt: [...p.belt] } : {}),
      ...(p.softPadDue === true ? { softPadDue: true as const } : {}),
      ...(p.padHeld === true ? { padHeld: true as const } : {}),
      ...(p.listOrdinal !== undefined ? { listOrdinal: p.listOrdinal } : {}),
      ...(p.trapShutAtTurn === true ? { trapShutAtTurn: true as const } : {}),
      ...(p.trapShutFresh === true ? { trapShutFresh: true as const } : {}),
      ...(p.cc2SlideFrame !== undefined ? { cc2SlideFrame: p.cc2SlideFrame } : {}),
      ...(p.cc2FrameRetry === true ? { cc2FrameRetry: true as const } : {}),
      ...(p.cc2PrePassMoved === true ? { cc2PrePassMoved: true as const } : {}),
      ...(p.cc2ParkFrame !== undefined ? { cc2ParkFrame: p.cc2ParkFrame } : {}),
      ...(p.cc2RffStart !== undefined ? { cc2RffStart: p.cc2RffStart } : {}),
      ...(p.cc2RffDue !== undefined ? { cc2RffDue: p.cc2RffDue } : {}),
      ...(p.cc2TrapArrivalFrame !== undefined ? { cc2TrapArrivalFrame: p.cc2TrapArrivalFrame } : {}),
      ...(p.cc2PadJump !== undefined ? { cc2PadJump: { ...p.cc2PadJump } } : {}),
      ...(this.hasSeveralPlayers() ? { character: p.character ?? this.w.level.character ?? DEFAULT_PLAYER_CHARACTER } : {})
    };
  }

  /** Builds a live player from a snapshot of one; `character` is the one the snapshot kept, if any. */
  private restorePlayer(snap: PlayerSnapshot, character: PlayerCharacter | undefined): PlayerState {
    return {
      x: snap.x,
      y: snap.y,
      dir: snap.dir,
      alive: true,
      deathReasonKey: null,
      isSliding: snap.isSliding,
      slideDir: snap.slideDir,
      moveCooldown: snap.moveCooldown,
      slideCooldown: snap.slideCooldown,
      inWater: snap.inWater,
      keys: { ...snap.keys },
      boots: new Set(snap.boots),
      ...(snap.forcePermission !== undefined ? { forcePermission: snap.forcePermission } : {}),
      ...(snap.teleportExit !== undefined ? { teleportExit: snap.teleportExit } : {}),
      ...(snap.cc3dArrival !== undefined ? { cc3dArrival: copyCc3dArrival(snap.cc3dArrival) } : {}),
      ...(snap.belt !== undefined ? { belt: [...snap.belt] } : {}),
      ...(snap.softPadDue === true ? { softPadDue: true as const } : {}),
      ...(snap.padHeld === true ? { padHeld: true as const } : {}),
      ...(snap.listOrdinal !== undefined ? { listOrdinal: snap.listOrdinal } : {}),
      ...(snap.trapShutAtTurn === true ? { trapShutAtTurn: true as const } : {}),
      ...(snap.trapShutFresh === true ? { trapShutFresh: true as const } : {}),
      ...(snap.cc2SlideFrame !== undefined ? { cc2SlideFrame: snap.cc2SlideFrame } : {}),
      ...(snap.cc2FrameRetry === true ? { cc2FrameRetry: true as const } : {}),
      ...(snap.cc2PrePassMoved === true ? { cc2PrePassMoved: true as const } : {}),
      ...(snap.cc2ParkFrame !== undefined ? { cc2ParkFrame: snap.cc2ParkFrame } : {}),
      ...(snap.cc2RffStart !== undefined ? { cc2RffStart: snap.cc2RffStart } : {}),
      ...(snap.cc2RffDue !== undefined ? { cc2RffDue: snap.cc2RffDue } : {}),
      ...(snap.cc2TrapArrivalFrame !== undefined ? { cc2TrapArrivalFrame: snap.cc2TrapArrivalFrame } : {}),
      ...(snap.cc2PadJump !== undefined ? { cc2PadJump: { ...snap.cc2PadJump } } : {}),
      ...(character !== undefined ? { character } : {})
    };
  }

  public undo(): boolean {
    if (this.w.levelCompleted) return false;
    // An input stored for the next tick is what the undo takes back first: nothing of it is on the stack yet.
    if (this.w.cc2PendingDecision !== undefined) {
      const stored = this.deferredUndo;
      this.w.cc2PendingDecision = undefined;
      this.deferredUndo = undefined;
      if (stored !== undefined) this.restoreState(stored);
      AudioManager.playStep(null);
      return true;
    }
    const snap = this.undoStack.pop();
    if (!snap) return false;
    this.restoreState(snap);
    AudioManager.playStep(null);
    return true;
  }

  /** Puts back a state from captureState; the player is alive and the level not won. */
  public restoreState(snap: UndoSnapshot & BeamSnapshotFields): void {
    this.w.terrain = snap.terrain.map((r) => [...r]);
    this.w.items = snap.items.map((r) => [...r]);
    this.w.entities = snap.entities.map(copyEntity);
    this.w.player = this.restorePlayer(snap.player, snap.player.character ?? snap.playerCharacter);
    this.w.parked = (snap.parked ?? []).map((p) => this.restorePlayer(p, p.character));
    this.w.exitedPlayers = snap.exitedPlayers ?? 0;
    this.w.swappedIn = null;
    this.w.chipsRemaining = snap.chipsRemaining;
    this.ticksElapsed = snap.ticksElapsed;
    this.w.cc2TickSerial = snap.ticksElapsed;
    this.stepsCount = snap.stepsCount;
    this.totalScore = snap.totalScore;
    this.w.extraTimeSeconds = snap.extraTimeSeconds;
    this.w.extraTimeTicks = snap.extraTimeTicks ?? 0;
    this.w.levelBonusPoints = snap.levelBonusPoints;
    this.w.levelScoreMultiplier = snap.levelScoreMultiplier;
    this.w.rng.setState(snap.rngState);
    this.w.nextEntityUid = snap.nextEntityUid;
    this.moveHistory.length = snap.moveHistoryLength;
    this.winToTell = undefined;
    this.timedMoveHistory.length = snap.timedMoveHistoryLength;
    this.w.playStartTick = snap.playStartTick ?? NO_PLAY_START_TICK;
    this.w.shots = (snap.shots ?? []).map((shot) => ({ ...shot }));
    this.w.toggleParity = snap.toggleParity ?? 0;
    this.w.forceCycleTurn = snap.forceCycleTurn ?? 0;
    this.w.timerPaused = snap.timerPaused ?? false;
    this.w.pausedTicks = snap.pausedTicks ?? 0;
    this.w.timerTicksRun = snap.ticksElapsed - this.w.pausedTicks;
    this.w.ccMonsterClock = snap.ccMonsterClock ?? 0;
    // The pre-pass transients never cross a snapshot; only the done mark does.
    resetFrameWorld(this.w);
    if (snap.cc2PrePassDone === true) this.w.cc2PrePassDone = true;
    if (snap.cc2HeldForce !== undefined) this.w.cc2HeldForce = copyHeldForce(snap.cc2HeldForce);
    if (snap.cc2WireFrameNext !== undefined) this.w.cc2WireFrameNext = snap.cc2WireFrameNext;
    if (snap.cc2KeyRefused === true) this.w.cc2KeyRefused = true;
    this.w.blockSplashes = new Map(snap.blockSplashes ?? []);
    this.w.blockExplosions = new Set(snap.blockExplosions ?? []);
    this.w.cc2PlayerView = snap.cc2PlayerView !== undefined ? copyCc2PlayerView(snap.cc2PlayerView) : undefined;
    if (this.w.ccGenerators !== null && snap.ccGenerators !== undefined) {
      [this.w.ccGenerators.walkerHigh, this.w.ccGenerators.walkerLow, this.w.ccGenerators.main] = snap.ccGenerators;
      if (snap.ccBlobModifier !== undefined) this.w.ccGenerators.blobModifier = snap.ccBlobModifier;
      else delete this.w.ccGenerators.blobModifier;
    }
    this.w.cc2DeferredSinkEdges = (snap.cc2DeferredSinkEdges ?? []).map((edge) => ({ ...edge }));
    this.w.cc2BrownHeld = snap.cc2BrownHeld !== undefined ? [...snap.cc2BrownHeld] : undefined;
    this.w.cc2ToggledButtonCells = snap.cc2ToggledButtonCells !== undefined ? [...snap.cc2ToggledButtonCells] : [];
    this.w.mirrorMove = snap.mirrorMove !== undefined ? copyMirrorMove(snap.mirrorMove) : undefined;
    this.w.cc2PendingDecision = snap.cc2PendingDecision !== undefined ? copyPendingDecision(snap.cc2PendingDecision) : undefined;
    // The walls a blast removed come back as an array of their own; with none removed the level's memoized mask is the live one again.
    if (snap.blastedEdgeMask !== undefined) {
      this.w.blastedEdgeMask = Uint8Array.from(snap.blastedEdgeMask);
      this.w.edgeMask = this.w.blastedEdgeMask;
    } else if (this.w.blastedEdgeMask !== undefined) {
      this.w.blastedEdgeMask = undefined;
      this.w.edgeMask = cellEdgeMask(this.w.level);
    }
    this.w.ghostBar = snap.ghostBar !== undefined ? new Set(snap.ghostBar) : buildGhostBar(this.w.level, mapWidth(this.w), mapHeight(this.w));
    this.w.ccSlots = snap.ccSlots !== undefined ? [...snap.ccSlots] : [];
    this.w.ccArrivals = (snap.ccArrivals ?? []).map((a) => ({ ...a }));
    this.w.ccArrivalsRunning = false;
    restoreBombRemovals(this.w, snap.bombRemovalsApplied);
    // The uids of what was removed since the snapshot are not those of the world put back (a uid is reused after an undo).
    this.w.removedUids.clear();
    this.w.litCharges = (snap.litCharges ?? []).map((charge) => ({ ...charge }));
    // A blast may have turned a device into floor: the devices are listed from the terrain put back.
    if (this.w.hasDynamite) rebuildDeviceLookups(this.w);
    this.w.revealedCells = new Set(snap.revealedCells ?? []);
    this.w.swivelEntry = new Map(snap.swivelEntry ?? []);
    restoreRailState(this.w, snap.railState);
    if (this.w.signals !== undefined) {
      this.w.signals.state = snap.signals ? cloneSignalState(snap.signals) : createSignalState(this.w.signals.network);
      restoreSignalPulses(this.w, snap.signalPulses);
    }
    // The launchers fired earlier in the same tick as the restored state stay fired.
    this.w.firedLaunchers = new Set(snap.firedLaunchers ?? []);
    this.w.inTick = false;
    // The traps are read from the world as put back, signals included.
    refreshTrapLatch(this.w);
    this.w.levelCompleted = false;
    this.w.statusBannerKey = null;
    if (snap.litReceiverCells !== undefined) {
      this.w.litReceiverCells = snap.litReceiverCells.map((cell) => ({ ...cell }));
    } else {
      // A snapshot without them (an older one): trace the beams of the grid just put back, so the lit receivers match it.
      this.w.beamDirty = true;
      refreshBeams(this.w);
    }
    this.w.beamDirty = true;
    // The state put back is one between ticks: no turn was played in it, and the snapshot kept for the stored input is gone with it.
    this.deferredUndo = undefined;
    this.lastPlayerTurn = undefined;
  }

  /**
   * CC2 engine: acts on what the player's step left pending once it has ended (see applyCc3dStepEnd). Called at the start of
   * every entry point that consumes input, so the effects of a step act when the next tick or input begins (the original
   * runs them in the first frame of the tick after the wait ran out). Idempotent: nothing is pending the second time. The
   * entity pass that follows is the one that closes the previous tick, which w.cc2BeforePass tells a clone machine.
   * Returns false when the effects ended the level or killed the player.
   */
  private flushCc2StepEnd(): boolean {
    const w = this.w;
    if (!usesCc2Engine(w.level) || w.cc3dPace || w.player.cc3dArrival === undefined) return w.player.alive && !w.levelCompleted;
    w.cc2BeforePass = true;
    try {
      applyCc3dStepEnd(this.ctx);
    } finally {
      w.cc2BeforePass = undefined;
    }
    // The pending effects may have moved him (a teleporter jump): where he appears to be as the next tick starts changes with it.
    // Skipped while a deferred red-button press waits (cc3dArrival still set): the press acts later, in the pre-pass.
    if (w.player.cc3dArrival === undefined) recordCc2PlayerView(w);
    return w.player.alive && !w.levelCompleted;
  }

  /**
   * CC2 engine: lets the step-end effects the player's finished step left pending act now instead of at the start of the
   * next tick or input, so that what is drawn and read between ticks (HUD, renderer, click-to-move safety) is the state
   * after them. Idempotent and equivalent to the flush the next entry point does anyway, so a replay is unchanged. A red-button
   * press that ends a decision step is the exception: it stays pending for the player's slot in frame 1 of the pre-pass (wave 27), so
   * the clone it releases is not visible between ticks.
   * A no-op on any other level, while paused, dead or once the level ended.
   */
  public flushPendingStepEnd(): void {
    if (this.paused || !this.w.player.alive || this.w.levelCompleted) return;
    if (!this.flushCc2StepEnd()) return;
    flushParkedStepEnds(this.ctx);
  }

  /** Start of an input-consuming entry point: false while paused, dead or once the level ended; otherwise the pending step-end effects act first. */
  private beginInput(): boolean {
    if (this.paused || !this.w.player.alive || this.w.levelCompleted) return false;
    if (!this.flushCc2StepEnd()) return false;
    // CC2 engine: the last player has reached the exit and is out of play until the winning tick (Lexy remaining_players is 0 and win()
    // follows in that tic's action phase, game.js 1040-1043). Every input entry point calls beginInput, so one line refuses a move, a
    // held key, a drop, a swap and a turn alike; without it he could step off the exit into a monster the original never lets him meet.
    if (this.w.player.cc3dArrival?.exit?.reached === true) return false;
    // CC2 engine: the parked players' step ends of the previous tick act before this decision, as Lexy runs every step end of a tic
    // before the decisions of the next (idempotent: an applied effect is gone).
    if (!flushParkedStepEnds(this.ctx)) return false;
    // CC2 engine, no actor order: the player steps at the input, so a monster that water, slime or fire kills in the pass about to run
    // is gone for him as it is for the pass (a level with actor order plays his turn inside the pass, after the removals).
    if (this.w.cc2ActorOrder !== true) applyDueHazardRemovals(this.ctx);
    // CC2 engine, no actor order: a trap a press opened ejects the player before this input, as Lexy's press precedes the decision of its tic.
    this.releaseTrappedNoOrder();
    return this.w.player.alive && !this.w.levelCompleted;
  }

  public tick(): void {
    if (this.paused || !this.w.player.alive || this.w.levelCompleted) {
      return;
    }
    // The cell index of the entities is derived: a tick starts from a fresh one (see epoxyEntityIndex).
    this.w.cellIndex = undefined;
    if (!this.flushCc2StepEnd()) return;
    // CC2 engine: the parked players' step ends act right after his, before the time-out check (Lexy runs every player's step end alike).
    if (!flushParkedStepEnds(this.ctx)) return;
    this.releaseTrappedNoOrder();

    // Entities and terrain may change during the tick, so the cached beams cannot be trusted past it.
    this.w.beamDirty = true;
    this.ticksElapsed++;
    this.w.cc2TickSerial = this.ticksElapsed;
    countPausedTick(this.w);
    // CC2 engine: the last player's step onto the exit has ended (applyCc3dStepEnd). Lexy wins in the action phase of that tic and its
    // cleanup still counts the tic (game.js 1040-1043, 1503-1514), while its time-out comes after (1508-1511): the win goes before the
    // time-out check, and a failure after a win is refused (3009-3011). Hence the level is won here, right after the clock advance.
    const reachedExit = this.w.player.cc3dArrival?.exit;
    if (reachedExit?.reached === true) {
      delete this.w.player.cc3dArrival?.exit;
      if (this.w.player.cc3dArrival !== undefined && Object.keys(this.w.player.cc3dArrival).length === 0) delete this.w.player.cc3dArrival;
      this.completeLevel();
      return;
    }
    if (this.getTimeRemainingSeconds() <= 0 && this.w.level.timeLimitSeconds > 0) {
      killPlayer(this.ctx, 'hud.messages.death_time', 'death');
      this.clearActorTick();
      return;
    }

    // A shot fired from here to the end of the pass is advanced by this very tick.
    this.w.inTick = true;
    this.beginMirrorTick();
    // CC2 engine, actor order: the player's turn (his stored input, then the start-of-tick block below) is played by the entity pass at his place in the list.
    const actorOrder = this.w.cc2ActorOrder === true;
    // Native rules: the players parked as the tick starts, so one that takes control when the leader slides out still acts in this tick.
    const parkedAtStart: PlayerState[] | undefined = !this.w.ccRules && !this.w.cc3dPace && !usesCc2Engine(this.w.level) ? [...this.w.parked] : undefined;
    // No actor order: the frame-0 and frame-1 block moves of the tick come before the player's own moves (a no-op when the end of the
    // previous tick already ran them; actor-order levels run them at the start of the entity pass).
    if (!actorOrder && this.w.ccRules && !runFramePrePass(this.ctx)) {
      this.w.inTick = false;
      return;
    }
    if (actorOrder) {
      this.openActorTick();
    } else {
      // CC2 engine: a forced step the pre-pass already made in this tick is the step of the tick (frames 0 and 1 come before the input):
      // the wait and the slide do not run again, or the input of the next tick would be let through.
      const prePassMoved = this.w.player.cc2PrePassMoved === true;
      if (this.w.player.moveCooldown > 0 && !prePassMoved) {
        this.w.player.moveCooldown--;
      }
      // A converted CC3D level: what the player's step onto a cell does acts when that step ends.
      if (this.w.cc3dPace && !applyCc3dStepEnd(this.ctx)) {
        this.w.inTick = false;
        return;
      }

      // Classic rules: a floor keeps trying to carry the player, so a blocked or never started push still grants the choice.
      // A converted CC3D level retries the carry every tick too (a refused push is tried again, a start on a force floor is carried).
      if ((this.w.ccRules || this.w.cc3dPace) && !prePassMoved) resumeForceCarry(this.w);
      if (this.w.player.isSliding && !prePassMoved) {
        if (this.w.player.slideCooldown > 0) {
          this.w.player.slideCooldown--;
          if (this.w.cc3dPace && this.w.player.slideCooldown === 0 && !applyCc3dStepEnd(this.ctx)) {
            this.w.inTick = false;
            return;
          }
        } else {
          processPlayerSlideStep(this.ctx);
        }
      }
      // Classic rules and converted CC3D levels: a player on a teleporter pad leaves it by his forced exit step.
      if (this.w.ccRules || this.w.cc3dPace) processTeleportExit(this.ctx);
      // Native rules: a level won by the slide or the teleport exit ends the tick here, so a creature of the pass cannot kill the
      // player who already left through the exit.
      if (this.w.levelCompleted && !this.w.ccRules && !this.w.cc3dPace && !usesCc2Engine(this.w.level)) {
        this.w.firedLaunchers.clear();
        this.w.inTick = false;
        return;
      }
    }
    // The players not controlled finish their forced moves (slides, force floors); they take no voluntary move.
    // CC2 engine: a player parked in the frame-2 phase takes his turn at his list slot of the pass instead (runEntityPass).
    if (this.w.parked.length > 0 || (parkedAtStart?.length ?? 0) > 0) {
      tickParkedPlayers(this.ctx, parkedAtStart?.filter((p) => p === this.w.player || this.w.parked.includes(p)));
    }

    // A charge whose fuse ran out blasts first, before any creature or block moves.
    // Not once the level is won: a player who reached the exit this tick is out of the blast.
    const aliveBeforeBlasts = this.w.player.alive;
    if (!this.w.levelCompleted) detonateCharges(this.ctx, this.ticksElapsed);
    if (aliveBeforeBlasts && !this.w.player.alive) {
      this.clearActorTick();
      this.w.inTick = false;
      return;
    }
    // CC2 engine, with or without actor order (a level with parked players has none): the wire phase before the decisions.
    // Tic 0 has its own (Lexy _advance_tic_lynx60, game.js:871-888, steam-strict emulate_60fps, which has no tic-0 double wire phase: the
    // first wire phase of tic 0 is the frame-0 one): the wires settle once as at a tick end and what rose is released as a frame-0 wire
    // phase, then the press frame is forced to 0. Later ticks fire the press made at a step end.
    // Without actor order the tic-0 phase runs here, after the player's cooldown, slide, teleport exit and the parked players, where Lexy
    // runs it before every actor of the tic: an approximation of game.js:872-876 (measured neutral on the 190 levels won).
    if (usesCc2Engine(this.w.level)) {
      // The removals due in this pass come first (Lexy kills at the step end: water 980-1010, slime 1123-1137, fire 954-972), so the dead
      // monster no longer blocks the clone a wire releases before the decisions.
      applyDueHazardRemovals(this.ctx);
      this.runBeforePassWirePhase();
    }
    if (actorOrder) {
      this.settleBeforeActorPass();
      if (usesCc2Engine(this.w.level) && !this.w.cc3dPace && !this.releaseAllowed(this.w.player)) this.dropOpenTrapMark(this.w.player);
      else this.releaseTrappedPlayer();
      // Several players: a parked player whose trap a press opened steps out at the pass start, as without actor order (Lexy trap
      // add_press ejects any actor, tiletypes.js 1768-1779); the parked players at rest on a closed trap are marked for the next one.
      if (usesCc2Engine(this.w.level) && !this.w.cc3dPace && this.w.parked.length > 0) {
        this.releaseTrappedParked();
        this.markTrappedPlayers(this.w.parked);
      }
    } else if (usesCc2Engine(this.w.level) && !this.w.cc3dPace) {
      // No actor order (several players): the players at rest on a closed trap are marked, the release of the next input or tick start
      // ejects the ones whose trap a press opened. A trap shut for the first time at this pass start (his step onto it ended in this
      // tick) is marked fresh.
      this.markTrappedPlayers(playersOf(this.w));
    }
    updateEntities(this.ctx);
    // A pass that never reached the player's place (nothing listed after him, or no pass at all) plays his turn now.
    if (actorOrder) this.closeActorTick();
    advanceShots(this.ctx);
    this.w.inTick = false;
    // Before the laser pass, which may return early; doors settle at the end of each pass.
    // The signals settle before the doors they drive; a no-op without signals.
    // The sub-settle each edge came from stamps a tick-end gate release (see fireSignalSinks).
    // Frame model, gate-delay network: the tick end is the frame-2 wire phase only; the frame-0 and frame-1 ones run with the pre-pass
    // frames of the next tic (runFrameWirePhase).
    const framePhases = this.w.signals?.network.gateDelay === true && frameModelOn(this.w);
    const subOf = new Map<SignalEdge, number>();
    const edges = this.w.signals !== undefined ? settleWorldSignals(this.w, false, SIGNAL_PHASE_TICK, framePhases ? GATE_SETTLE_FRAME2 : GATE_SETTLE_TICK_END, subOf) : [];
    setPoweredCells(this.ctx);
    setHoldDoors(this.ctx);
    // The launchers and clone machines wired to a signal fire after the doors, sharing the per-tick launcher cap with the buttons.
    // A monster a clone machine lets out in this wire phase is a step under way (see EpoxyWorld.cc2TickEndSinkFire).
    this.w.cc2TickEndSinkFire = true;
    // The frame-2 wire phase: the decisions of frame 0 of the next tic were stored before it.
    if (framePhases) this.w.cc2HoldScope = { frames: [0] };
    try {
      fireSignalSinks(this.ctx, edges, SIGNAL_PHASE_TICK, subOf);
    } finally {
      delete this.w.cc2TickEndSinkFire;
      delete this.w.cc2HoldScope;
      delete this.w.cc2KeyRefused;
    }
    if (framePhases) this.w.cc2WireFrameNext = 0;
    // A new tick lets every launcher fire again; a move made before it counts with it. Cleared only now, so a launcher
    // fired by a signal in this pass counts with the buttons of the pass.
    this.w.firedLaunchers.clear();
    turnTurrets(this.w, this.ticksElapsed);
    resolveLasers(this.ctx);
    // A converted CC3D level recomputes its traps once, at the end of the tick (after the signals and lasers settled).
    refreshTrapLatch(this.w);
    this.checkTargetsWin();
    // CC2 engine: what the step onto a cell does acts when that step ends, at the start of the next tick or input
    // (flushCc2StepEnd); a brown button it held was held for this tick only.
    // Cleared at the tick end, so a held button is only ever visible between an input (or flush) and the tick.
    this.w.cc2BrownHeld = undefined;
    // CC2 engine: the belt follows what the tick took from the player (a thief, a spent bribe); getToolBelt is a pure read.
    if (usesToolBelt(this.w)) syncToolBelt(this.w.player);
    // CC2 engine, no actor order: the next tick's frames 0 and 1 run first, so the view and the mirror tick end
    // below see what they moved.
    this.runEndOfTickPrePass();
    // No actor order: the frame wire phases belong to this tick end (the pre-pass ran them, or it had nothing to move), unless the
    // coming tick times out before any frame (game.js:1507-1510).
    if (this.w.cc2ActorOrder !== true && this.w.cc2WireFrameNext !== undefined && !this.comingTickTimesOut()) finishFrameWirePhases(this.ctx);
    // CC2 engine: where the player appears to be as the next tick starts, before the input of that tick moves him.
    recordCc2PlayerView(this.w);
    this.endMirrorTick();
  }

  /**
   * CC2 engine, levels without actor order (parked players): the coming tick's frame-0 and frame-1 moves run now, before the next
   * input (Lexy runs them right after the cleanup of tic t-1, game.js:872-889). A death in them is counted in the coming tick
   * (game.js:1507). Not when that tick times out: it ends before any frame (game.js:1507-1510).
   */
  private runEndOfTickPrePass(): void {
    const w = this.w;
    if (w.cc2ActorOrder === true || !w.ccRules || !w.player.alive || w.levelCompleted) return;
    if (this.comingTickTimesOut()) return;
    // What the pre-pass moves changes the beams drawn between ticks.
    w.beamDirty = true;
    // The pre-pass reads the clock of the pass it belongs to, like the one at a pass start (open pass view): a clone it makes counts
    // its wait from that pass and its template is kept out of that pass's turn (cc2SkipTurn).
    const passOpen = w.ccPassOpen;
    w.ccPassOpen = true;
    let alive: boolean;
    try {
      alive = runFramePrePass(this.ctx, true) && (this.arrivalDueBeforeGreenToggle() || applyGreenFrameToggles(this.ctx, 1, 'toggle'));
    } finally {
      w.ccPassOpen = passOpen;
    }
    if (alive || w.player.alive) return;
    this.ticksElapsed++;
    countPausedTick(w);
  }

  /**
   * Whether something arrives in the frame the green toggles of the pre-pass belong to, and so is judged before them: Lexy runs the
   * actors' turns of a frame, arrivals included, and toggles after them (do_post_actor_phase). A monster's green-pad jump that falls due
   * would otherwise leave the pad another way, a player who arrives on a green chip or a green bomb would find it already turned into the
   * other, and a monster or block whose step ends on a bomb would find a chip. The toggles are left to the frame's own pass.
   */
  private arrivalDueBeforeGreenToggle(): boolean {
    const w = this.w;
    if (
      [w.player, ...w.parked].some(
        (p) => (p.cc3dArrival?.teleport ?? p.cc3dArrival?.bomb ?? p.cc3dArrival?.chip) !== undefined && (p.isSliding ? p.slideCooldown : p.moveCooldown) <= 0
      )
    ) {
      return true;
    }
    // A forced step of a player that falls due is taken before the toggle can close the cell it enters. This is right for a player loaded
    // on a force floor (Lexy steps him in frame 1, before the toggle), but not for one who walked onto a force floor or ice (he steps in
    // frame 2, after it): there Epoxy is still wrong as before. Telling the two apart is left open.
    if ([w.player, ...w.parked].some((p) => p.alive && p.isSliding && p.slideCooldown <= 0)) return true;
    if (w.ccArrivals.some((a) => a.removal === 'bomb' && a.due <= w.ccMonsterClock)) return true;
    return w.ccArrivals.some((a) => a.greenPad === true && a.due <= w.ccMonsterClock && (a.cc2EndFrame ?? 1) <= 1);
  }

  /**
   * Whether the next tick ends the level on time before anything moves (see tick).
   * Known limitation: it runs before the next tick's step-end flush, so a time item or a toggle clock taken at a step end that the
   * flush would still apply is not counted here; the verdict can differ from the tick's own when such a pickup lands exactly on the
   * last second.
   */
  private comingTickTimesOut(): boolean {
    if (this.w.level.timeLimitSeconds <= 0) return false;
    const ticks = this.ticksElapsed;
    const paused = this.w.pausedTicks;
    const run = this.w.timerTicksRun;
    this.ticksElapsed++;
    countPausedTick(this.w);
    const out = this.getTimeRemainingSeconds() <= 0;
    this.ticksElapsed = ticks;
    this.w.pausedTicks = paused;
    this.w.timerTicksRun = run;
    return out;
  }

  /**
   * CC2 engine, start of a tick (before the player's cooldown runs): a player free to decide who decided nothing leaves no
   * move for the mirror players to copy, and the mirrors loaded at the start are ready to decide in the first tick.
   */
  private beginMirrorTick(): void {
    const move = this.w.mirrorMove;
    const stored = this.w.cc2PendingDecision;
    // CC2 engine, actor order: an input stored for the player's turn is his decision of this tick, though he has not played it yet.
    if (stored !== undefined && stored.dirs.length > 0 && move !== undefined && !move.attempted) {
      move.attempted = true;
      beginCc2MirrorTick(this.w, this.ticksElapsed === 1);
      move.attempted = false;
      return;
    }
    beginCc2MirrorTick(this.w, this.ticksElapsed === 1);
  }

  /**
   * CC2 engine: the wire phase that precedes the decisions of a pass (game.js:869-888). At tic 0 the wires settle once as at a tick
   * end and what rose is released as a frame-0 wire phase, the press frame forced to 0 (game.js:871-888); at any later tic a press made at a step end
   * fires its directly wired clone machines and launchers first.
   */
  private runBeforePassWirePhase(): void {
    if (this.ticksElapsed === 1 && this.w.signals !== undefined) {
      const loadSub = new Map<SignalEdge, number>();
      const loadEdges = settleWorldSignals(this.w, false, SIGNAL_PHASE_TICK, GATE_SETTLE_TIC0, loadSub);
      setPoweredCells(this.ctx);
      setHoldDoors(this.ctx);
      // Gate-fed edges already queued in cc2DeferredSinkEdges before tic 0 stay queued until the end of tick 1.
      // The load edges are a frame-0 wire phase: a gate-timed clone machine is released at frame 0 (Lexy game.js:871-888).
      // Nothing slides before t0f1: what the t0f0 phase flips (sub-settle 1) is read from t0f2 on, what the later ones flip from t1f0 on.
      const early = loadEdges.filter((e) => loadSub.get(e) === 1);
      const later = loadEdges.filter((e) => loadSub.get(e) !== 1);
      const hold = frameModelOn(this.w);
      try {
        if (hold) this.w.cc2HoldScope = { frames: [1] };
        fireSignalSinks(this.ctx, early, SIGNAL_PHASE_TICK, undefined, 0);
        if (hold) this.w.cc2HoldScope = { frames: [1, 2] };
        fireSignalSinks(this.ctx, later, SIGNAL_PHASE_TICK, undefined, 0);
      } finally {
        delete this.w.cc2HoldScope;
      }
      fireSinksBeforePass(this.ctx, CC2_LOAD_PRESS_FRAME);
    } else {
      fireSinksBeforePass(this.ctx);
    }
  }

  /** CC2 engine: whether the player takes his turn at his place in the actor list on this level (see EpoxyWorld.cc2ActorOrder). */
  public playsInActorOrder(): boolean {
    return this.w.cc2ActorOrder === true;
  }

  /** Whether an input given now is stored for the player's turn: actor order, between ticks, and not the turn playing it. */
  private defersInput(): boolean {
    return this.w.cc2ActorOrder === true && !this.w.inTick && !this.playingStored;
  }

  /**
   * Stores a move for the player's turn. False for what the input alone decides, as the move did before it was stored: paused,
   * dead or done, a step still being waited out, locked on ice, leaving a teleporter, an opposing pair or more than two keys.
   * True when it is stored: the turn may still refuse it. A second input before the tick replaces the move (the last wins).
   */
  private deferMove(dirs: readonly Direction[], held: boolean): boolean {
    if (!this.beginInput()) return false;
    const keys = dirs.filter((d, i) => dirs.indexOf(d) === i);
    if (keys.length > CC2_MAX_HELD_KEYS || hasOpposingPair(keys)) return false;
    const player = this.w.player;
    const lockedByIce = player.isSliding && ConfigRegistry.getTile(this.w.terrain[player.y][player.x]).slideType === 'ice';
    if (lockedByIce || player.moveCooldown > 0 || (player.teleportExit !== undefined && !softPadOverrideDue(this.w))) return false;
    this.storeInput((stored) => {
      stored.dirs = [...dirs];
      stored.held = held;
    });
    return true;
  }

  /** Stores a drop or an inventory cycle for the player's turn, where it is played before his move. */
  private deferAction(action: Cc2PendingAction): boolean {
    if (!this.beginInput()) return false;
    // A jump still pending at his slot may pick a yellow pad up before his turn (Lexy cycle_inventory reads the belt at the decision,
    // game.js:1588-1592): the turn counts the tools then.
    if (action.kind === 'cycle' && this.w.player.cc3dArrival?.teleport === undefined) {
      const tools = usesToolBelt(this.w) ? syncToolBelt(this.w.player) : [...this.w.player.boots];
      if (tools.length < MIN_BOOTS_TO_CYCLE) return false;
    }
    this.storeInput((stored) => {
      (stored.actions ??= []).push(action);
    });
    return true;
  }

  /**
   * Writes into the input stored for this tick, creating it first. The undo snapshot of the whole tick's input is taken here, once,
   * before anything is stored (so its copy holds no stored input), and kept off the stack: the turn pushes it once if it did anything.
   */
  private storeInput(write: (stored: Cc2PendingDecision) => void): void {
    let stored = this.w.cc2PendingDecision;
    if (stored === undefined) {
      this.deferredUndo = this.captureState();
      stored = { dirs: [], held: false, tick: this.ticksElapsed };
      this.w.cc2PendingDecision = stored;
    }
    write(stored);
  }

  /** Start of a tick on a level that plays in actor order: the tick's own state, and the sets the entity pass fills. */
  private openActorTick(): void {
    this.actorTick = { clockAtStart: this.w.ccMonsterClock, decided: false, turned: false, decisionMovedBlock: false };
    // His turn of this tick is still ahead; a jet marker a tick that stopped before his turn left never reaches this one.
    this.w.cc2TurnAhead = true;
    delete this.w.cc2JetAtTurn;
    this.lastPlayerTurn = undefined;
    this.w.cc2MovingAtDecision = undefined;
    this.w.cc2PushedLate = undefined;
    this.w.cc2SkipTurn = undefined;
  }

  /**
   * CC2 engine: marks the players at rest on a closed trap at this pass start (trapShutAtTurn); a trap shut for the first time here (his
   * step onto it ended in this tick) is marked fresh. A release (releaseTrappedParked, releaseTrappedNoOrder) ejects the marked players
   * whose trap a press opened, as Lexy's press ejects any actor in the trap (tiletypes.js 1768-1779).
   */
  private markTrappedPlayers(players: readonly PlayerState[]): void {
    for (const p of players) {
      const wasShut = p.trapShutAtTurn === true;
      if (p.alive && !this.w.levelCompleted && p.moveCooldown === 0 && !p.isSliding && isCellClosedTrap(this.w, p.x, p.y)) {
        p.trapShutAtTurn = true;
        if (!wasShut) p.trapShutFresh = true;
        else {
          delete p.trapShutFresh;
          // A player at rest has no fresh arrival: Lexy ejects him.
          delete p.cc2TrapArrivalFrame;
        }
      } else {
        delete p.trapShutAtTurn;
        delete p.trapShutFresh;
      }
    }
  }

  /** End of the tick: the player's turn is played when the pass never reached it, and nothing of the tick's order state is kept. */
  private closeActorTick(): void {
    const tick = this.actorTick;
    if (tick !== undefined && !tick.turned && this.w.player.alive && !this.w.levelCompleted) this.playActorTurn();
    this.clearActorTick();
  }

  private clearActorTick(): void {
    this.actorTick = undefined;
    delete this.w.cc2TurnAhead;
    delete this.w.cc2JetAtTurn;
    this.w.cc2TurnSeen = undefined;
    this.w.cc2MovingAtDecision = undefined;
    this.w.cc2PushedLate = undefined;
    this.w.cc2SkipTurn = undefined;
    this.w.cc2PendingDecision = undefined;
    this.deferredUndo = undefined;
  }

  /** A hash of the blocks of the world and where they stand, to tell whether something moved them without building a string. */
  private blockLayout(): number {
    let hash = 0;
    for (const e of this.w.entities) {
      if (e.kind !== 'block') continue;
      hash = (Math.imul(hash, BLOCK_LAYOUT_HASH_MULTIPLIER) + e.uid) | 0;
      hash = (Math.imul(hash, BLOCK_LAYOUT_HASH_MULTIPLIER) + e.x) | 0;
      hash = (Math.imul(hash, BLOCK_LAYOUT_HASH_MULTIPLIER) + e.y) | 0;
    }
    return hash;
  }

  /**
   * CC2 engine, actor order: the player's decision at his place among the decisions of the pass (Lexy make_player_decision): his
   * early push of the block ahead for each key he reads. Played once per tick, and only for a stored move.
   */
  private playActorDecision(): void {
    const tick = this.actorTick;
    if (tick === undefined || tick.decided) return;
    tick.decided = true;
    const stored = this.w.cc2PendingDecision;
    if (stored === undefined || stored.dirs.length === 0 || !this.w.player.alive) return;
    const keys = stored.dirs.filter((d, i) => stored.dirs.indexOf(d) === i);
    const moving = new Set<number>();
    this.w.cc2MovingAtDecision = moving;
    const before = this.blockLayout();
    decisionPush(this.ctx, keys.length === 1 ? keys : resolveCc2HeldOrder(keys, this.w.player.dir), moving);
    if (this.blockLayout() !== before) tick.decisionMovedBlock = true;
    this.recordKeysBlockedAtDecision(stored, keys);
  }

  /**
   * CC2 engine, actor order, wave 31: a held pair whose key cell an actor holds at the player's decision (after his early push) has that
   * key blocked for the decision. Lexy decides every actor before any moves (game.js:960-1030, make_player_decision:1630-1660), so a
   * monster, a block or a parked player in the cell blocks the key even if it has left by the time the player's turn comes. The blocked
   * keys ride on the stored decision for the turn of this tick; a player who cannot decide (waiting out a step, sliding, leaving a
   * teleporter, in a closed trap) records none.
   */
  private recordKeysBlockedAtDecision(stored: Cc2PendingDecision, keys: readonly Direction[]): void {
    const w = this.w;
    if (keys.length !== 2 || !usesCc2Engine(w.level) || w.cc3dPace) return;
    const p = w.player;
    const free = p.alive && p.moveCooldown === 0 && !p.isSliding && p.teleportExit === undefined && !isCellClosedTrap(w, p.x, p.y);
    if (!free) return;
    const blocked = keys.filter((d) => {
      const v = DIRECTION_VECTORS[d];
      const x = p.x + v.dx;
      const y = p.y + v.dy;
      return playerHookHeldBack(w, d, true) || w.entities.some((e) => e.x === x && e.y === y) || w.parked.some((o) => o.x === x && o.y === y);
    });
    stored.blockedAtDecision = blocked;
  }

  /**
   * CC2 engine, wave 31: the order a held pair is tried in once an actor blocked a key at the decision. One key blocked: the free key,
   * then the horizontal key when the blocked one is it. A both-blocked pair keeps the order: no lane tells Lexy's
   * horizontal-only choice apart from it.
   */
  private orderWithBlockedKeys(order: Direction[], keys: readonly Direction[], blocked: readonly Direction[] | undefined): Direction[] {
    if (blocked === undefined || blocked.length === 0 || this.bothKeysBlocked(keys, blocked)) return order;
    const horizontal = keys.find((d) => CC2_HORIZONTAL_DIRECTIONS.includes(d)) ?? order[0];
    const free = keys.filter((d) => !blocked.includes(d));
    return free[0] === horizontal ? [free[0]] : [free[0], horizontal];
  }

  /** Whether every key of the held pair was blocked by an actor at the decision. */
  private bothKeysBlocked(keys: readonly Direction[], blocked: readonly Direction[]): boolean {
    return keys.every((d) => blocked.includes(d));
  }

  /**
   * CC2 engine, actor order: the player's turn at his place among the actions of the pass (Lexy: the player is an actor of the list).
   * The stored input is played first, then what the start of a tick did for him before the order existed: the end of his step wait,
   * the force floor carry, the slide step and the exit from a teleporter. Played once per tick.
   *
   * Epoxy clock adapter, not a CC2 rule: the turn reads the monster clock and the pass as the input did before the tick (the clock as
   * the tick started, the pass not open), so the splashes, press delays and arrivals he causes are timed as they were when he moved first.
   * The blocks his turn moved after their own turn in the pass take that turn at once (Lexy do_extra_cooldown, game.js:2229-2242).
   */
  private playActorTurn(): void {
    const tick = this.actorTick;
    if (tick === undefined || tick.turned) return;
    tick.turned = true;
    const w = this.w;
    delete w.cc2TurnAhead;
    if (!w.player.alive || w.levelCompleted) return;
    // Wave 35: the turning-floor arrival draw due at the player's slot of this frame.
    drawRffPlayer(w);
    // A red-button press the frame pre-pass did not fire acts as his turn opens.
    if (!fireDeferredPlayerPress(this.ctx) || !w.player.alive || w.levelCompleted) return;
    const clock = w.ccMonsterClock;
    const passOpen = w.ccPassOpen;
    w.ccMonsterClock = tick.clockAtStart;
    w.ccPassOpen = false;
    let late: number[] = [];
    try {
      late = this.runPlayerTurn(tick);
    } finally {
      w.ccMonsterClock = clock;
      w.ccPassOpen = passOpen;
    }
    // A jet lit under him before his turn burns him now if he did not start a step off it.
    if (this.judgeJetLitBeforeTurn()) return;
    w.cc2PushedLate = late;
    for (const uid of late) {
      if (!w.player.alive || w.levelCompleted) break;
      const block = w.entities.find((e) => e.uid === uid);
      if (block !== undefined) stepSlidingBlock(this.ctx, block);
    }
    w.cc2PushedLate = undefined;
  }

  /**
   * CC2 engine, actor order: judges the jet that lit under the still player before his turn (w.cc2JetAtTurn), now that his turn is played:
   * he burns when he stands on it still, with no step started and no boots against it. Returns true when he burned.
   */
  private judgeJetLitBeforeTurn(): boolean {
    const w = this.w;
    const jet = w.cc2JetAtTurn;
    delete w.cc2JetAtTurn;
    if (jet === undefined || !w.player.alive || stepStillRuns(w.player) || w.player.x !== jet.x || w.player.y !== jet.y) return false;
    const tile = ConfigRegistry.getTile(w.terrain[jet.y][jet.x]);
    if (tile.burnsOccupants !== true || (tile.protectedByItem !== undefined && w.player.boots.has(tile.protectedByItem))) return false;
    this.ctx.emitVisual('explosion', jet.x, jet.y);
    killPlayer(this.ctx, 'hud.messages.death_fire', 'burn');
    return true;
  }

  /** What the state of a block says about its turn in the pass: where it is, whether it arrives, its cooldown, whether it slides. */
  private blockTurnState(block: RuntimeEntity): string {
    return `${block.x},${block.y},${block.arrivalTicks},${block.cooldownTicks},${block.isSliding}`;
  }

  /** The turn itself, with the clock view set (see playActorTurn). Returns the uids of the blocks it moved after their own turn. */
  private runPlayerTurn(tick: ActorTick): number[] {
    const w = this.w;
    if (isCellClosedTrap(w, w.player.x, w.player.y)) w.player.trapShutAtTurn = true;
    else delete w.player.trapShutAtTurn;
    const restAtStart = w.player.moveCooldown === 0 && !w.player.isSliding;
    const seen = w.cc2TurnSeen ?? new Set<number>();
    const before = new Map<number, string>();
    for (const e of w.entities) if (e.kind === 'block' && seen.has(e.uid)) before.set(e.uid, this.blockTurnState(e));
    const stored = w.cc2PendingDecision;
    w.cc2PendingDecision = undefined;
    if (stored !== undefined) this.playStoredInput(stored, tick);
    if (!w.player.alive || w.levelCompleted) return [];
    // A forced step the pre-pass already made in this tick (frame 0 or 1, before the input) is the step of the turn.
    const prePassMoved = w.player.cc2PrePassMoved === true;
    if (w.player.moveCooldown > 0 && !prePassMoved) w.player.moveCooldown--;
    if (!prePassMoved) resumeForceCarry(w);
    if (w.player.isSliding && !prePassMoved) {
      if (w.player.slideCooldown > 0) w.player.slideCooldown--;
      else processPlayerSlideStep(this.ctx);
    }
    processTeleportExit(this.ctx);
    // Lexy: a trap's press ejects through attempt_out_of_turn_step, which attempt_step refuses for a moving actor (game.js:2155; trap
    // add_press, tiletypes.js:1768-1779). His step onto the trap ended in this turn, so a press by an actor listed after him finds him moving.
    if (usesCc2Engine(w.level) && !w.cc3dPace) {
      const arrivedNow = !restAtStart && w.player.moveCooldown === 0 && !w.player.isSliding;
      if (w.player.trapShutAtTurn === true && arrivedNow && isCellClosedTrap(w, w.player.x, w.player.y)) w.player.trapShutFresh = true;
      else delete w.player.trapShutFresh;
    }
    // His step onto a pad ended in this turn: its whole step end runs here, at his place in the order, the jump included (Lexy
    // step_on_cell, game.js:2310-2335: the items before the terrain). Whatever else is pending waits for the next flush as before.
    if (w.player.cc3dArrival?.teleport !== undefined && (w.player.isSliding ? w.player.slideCooldown : w.player.moveCooldown) <= 0) {
      applyCc3dStepEnd(this.ctx);
      if (w.player.cc3dArrival !== undefined && Object.keys(w.player.cc3dArrival).length === 0) delete w.player.cc3dArrival;
    }
    const late: number[] = [];
    for (const e of w.entities) {
      const was = before.get(e.uid);
      if (was !== undefined && was !== this.blockTurnState(e)) late.push(e.uid);
    }
    return late;
  }

  /**
   * Plays what was stored: the drops and cycles in the order they were given, then the move. The move's history and its dynamite are
   * stamped with the tick the input was given in (not the one the pass runs in), so a stored solution replays unchanged. The undo
   * step is the snapshot taken when the input was stored; it is dropped when the turn changed nothing, as a refused move was.
   */
  private playStoredInput(stored: Cc2PendingDecision, tick: ActorTick): void {
    const w = this.w;
    const ticksNow = this.ticksElapsed;
    const inTick = w.inTick;
    const undoMark = this.deferredUndo;
    this.deferredUndo = undefined;
    let acted = false;
    let moved = false;
    this.turnUndoRequests = undoMark === undefined ? undefined : 0;
    this.playingStored = true;
    w.inTick = false;
    this.ticksElapsed = stored.tick;
    try {
      for (const action of stored.actions ?? []) {
        if (action.kind === 'drop') acted = this.dropItem(action.itemId ?? this.oldestTool()) || acted;
        else acted = this.cycleInventory() || acted;
      }
      if (stored.dirs.length > 0) {
        moved = stored.held ? this.attemptPlayerMoveHeld(stored.dirs, stored.blockedAtDecision) : this.attemptPlayerMove(stored.dirs[0]);
        this.lastPlayerTurn = { dir: w.player.dir, moved };
      }
    } finally {
      this.ticksElapsed = ticksNow;
      this.playingStored = false;
      w.inTick = inTick;
    }
    const requested = this.endTurnUndoRequest();
    // The capped push drops the oldest step only when the input did something, as a refused move never did.
    if (undoMark !== undefined && (acted || moved || tick.decisionMovedBlock || requested)) this.pushUndoSnapshot(undoMark);
  }

  /** The tool a drop without a named item puts down: the one held longest (the head of the belt, or the oldest boots), or null with none. */
  private oldestTool(): string | null {
    if (usesToolBelt(this.w)) return syncToolBelt(this.w.player)[0] ?? null;
    return this.w.player.boots.values().next().value ?? null;
  }

  /**
   * CC2 engine, actor order: a player whose trap was shut at his last turn and is open at the start of a pass steps out the way he
   * faces, before the pass, input or not (Lexy trap add_press, attempt_out_of_turn_step, tiletypes.js:1764-1779). Not when the trap
   * is open only by its wire: Lexy's add_press does nothing for a wire. One-player levels too: tick() calls dropOpenTrapMark instead when
   * releaseAllowed is false (the fresh mark is set in runPlayerTurn).
   */
  private releaseTrappedPlayer(): void {
    const w = this.w;
    const player = w.player;
    if (player.trapShutAtTurn !== true || !player.alive || w.levelCompleted || isCellClosedTrap(w, player.x, player.y)) return;
    delete player.trapShutAtTurn;
    delete player.trapShutFresh;
    if (isTrapOpenedByWireOnly(w, player.x, player.y)) return;
    this.playForcedStep(player.dir);
  }

  /** Guards releaseTrappedNoOrder against re-entry (the forced step it plays runs the engine's own move path). */
  private releasingNoOrder = false;

  /**
   * CC2 engine, no actor order (several players), off the CC3D pace: the controlled player and the parked ones whose trap was shut at
   * the last pass start and is open now step out the way they face, out of turn, before the tick's input and at the tick start (Lexy
   * trap add_press, attempt_out_of_turn_step, tiletypes.js:1764-1779). A player whose step onto the trap ended in the same tick as the
   * opening press is still moving for Lexy when a presser listed after him arrives: no ejection then (releaseAllowed).
   */
  private releaseTrappedNoOrder(): void {
    const w = this.w;
    if (this.releasingNoOrder || !usesCc2Engine(w.level) || w.cc3dPace || w.cc2ActorOrder === true) return;
    this.releasingNoOrder = true;
    try {
      if (this.releaseAllowed(w.player)) this.releaseTrappedPlayer();
      else this.dropOpenTrapMark(w.player);
      this.releaseTrappedParked();
    } finally {
      this.releasingNoOrder = false;
    }
  }

  /**
   * False when the player's trap opened in the tick his step onto it ended and the presser listed last on a linked pressed button is
   * listed after him. Lexy ejects only on the first 0 -> 1 press of a trap (tiletypes.js:1768-1779), and within one frame the actor
   * listed last acts first in the reverse loop (game.js _do_combined_action_phase), so the release is allowed only when every
   * presser is listed before him (an earlier press finds him moving and the ejection is tried once and lost). This supersedes the
   * wave 34 wording "by presses of actors listed after him only".
   * Frame window (wave 36, superseded for monster pressers by wave 37 below): the presses of frames 0 and 1 of his arrival tic are
   * visible at this check (his walking arrival is in frame 1, so a same-frame press is decided by list order here, while a frame-0
   * block press is refused earlier by the block hook); a press in frame 2 lands after his arrival, finds him at rest and ejects in Lexy too.
   * Wave 37 (PFPM, PFPL): one Epoxy pass holds the Lexy frames 2 (of the tic before), 0 and 1 of his arrival tic, ranked 0, 1, 2 (rank(f) =
   * (f + 1) % 3), so a press of Lexy frame 2 or 0 in his arrival pass precedes a walking (frame 1) arrival. add_press ejects only on the
   * first 0 -> 1 press (tiletypes.js 1768-1779) through attempt_out_of_turn_step, which attempt_step refuses for a moving actor (game.js
   * 2155), and the lead moves until his arrival frame (a step started in frame s lasting D frames ends in s + D - 1, one frame sooner for
   * an out-of-turn step given to an actor whose slot of that frame is still to come: game.js 2218-2242). So a monster presser whose step
   * ended in the pass before this one (`stepEndedPass`) is ranked by its press frame (`cc2PressFrame`, default 1) against his arrival frame
   * (`cc2TrapArrivalFrame`): earlier, the ejection is refused (return false); later, he is at rest for it and it adds no ordinal; the
   * same frame goes by list order. An unknown arrival (no mark: a frame-2 arrival, a forced step, a teleport exit, a main-pass slide, any
   * carried step on a level without actor order) keeps list order for every presser: no lane gives one, and a level without actor order
   * has no player frame model. Blocks and players keep their ordinals (the block hook, refusesPrePassEjection, ranks block presses).
   * A presser with no listOrdinal (a fresh cloner template or a dropped rolling ball: add_actor appends to the list, game.js:3100-3123)
   * counts as listed last.
   * Several players: the fresh mark is set at the pass start; one player (actor order): at the end of his turn in runPlayerTurn.
   */
  private releaseAllowed(p: PlayerState): boolean {
    const w = this.w;
    if (p.trapShutFresh !== true || p.trapShutAtTurn !== true || isCellClosedTrap(w, p.x, p.y)) return true;
    const own = p.listOrdinal;
    if (own === undefined) return true;
    const ordinals: number[] = [];
    const arrival = p.cc2TrapArrivalFrame;
    const thisPass = w.ccPassOpen ? w.ccMonsterClock : w.ccMonsterClock + 1;
    let refused = false;
    for (const l of w.trapLinks) {
      if (l.trapX !== p.x || l.trapY !== p.y || !isButtonPressed(w, l.buttonX, l.buttonY)) continue;
      for (const e of w.entities) {
        if (e.x !== l.buttonX || e.y !== l.buttonY) continue;
        // Guard only: the arrival frame is set on the CC2 engine, off CC3D pace.
        if (arrival !== undefined && usesCc2Engine(w.level) && !w.cc3dPace && e.kind === 'monster' && e.stepEndedPass === thisPass - 1) {
          const pressRank = windowRank(e.cc2PressFrame ?? CC2_DEFAULT_FRAME);
          const arrivalRank = windowRank(arrival);
          if (pressRank < arrivalRank) {
            refused = true;
            continue;
          }
          if (pressRank > arrivalRank) continue;
        }
        ordinals.push(e.listOrdinal ?? UNLISTED_ACTOR_ORDINAL);
      }
      for (const q of playersOf(w)) if (q !== p && q.x === l.buttonX && q.y === l.buttonY && q.listOrdinal !== undefined) ordinals.push(q.listOrdinal);
    }
    if (refused) return false;
    return ordinals.length === 0 || ordinals.every((o) => o < own);
  }

  /** A refused release drops the marks once the trap reads open (Lexy tries the ejection once, at the press); one-player levels too. */
  private dropOpenTrapMark(p: PlayerState): void {
    if (p.trapShutAtTurn === true && !isCellClosedTrap(this.w, p.x, p.y)) {
      delete p.trapShutAtTurn;
      delete p.trapShutFresh;
    }
  }

  /** A parked player whose trap was shut at the last pass start and is open now steps out the way he faces (not by a wire alone). */
  private releaseTrappedParked(): void {
    const w = this.w;
    for (const p of [...w.parked]) {
      if (!w.player.alive || w.levelCompleted) return;
      if (p.trapShutAtTurn !== true || !p.alive || !w.parked.includes(p) || isCellClosedTrap(w, p.x, p.y)) continue;
      if (!this.releaseAllowed(p)) {
        this.dropOpenTrapMark(p);
        continue;
      }
      delete p.trapShutAtTurn;
      delete p.trapShutFresh;
      if (isTrapOpenedByWireOnly(w, p.x, p.y)) continue;
      withPlayer(w, p, () => this.playForcedStep(p.dir));
    }
  }

  /**
   * A step the world forces on the player out of turn: the move as an input makes it, but it leaves no move history, no undo step
   * and no step count (it is not something the player did, so a stored solution does not hold it).
   */
  private playForcedStep(dir: Direction): void {
    this.tellWinAfter(() => this.playForcedStepBody(dir));
  }

  private playForcedStepBody(dir: Direction): void {
    const w = this.w;
    const steps = this.stepsCount;
    const moves = this.moveHistory.length;
    const timed = this.timedMoveHistory.length;
    const undo = this.undoState();
    const playStart = w.playStartTick;
    const inTick = w.inTick;
    this.playingStored = true;
    w.inTick = false;
    // CC2 engine, wave 31: the forced step is no decision, so a mirror does not copy it (read by steerMirrorsOnce).
    w.cc2ForcedStep = true;
    try {
      this.attemptPlayerMove(dir);
    } finally {
      delete w.cc2ForcedStep;
      this.playingStored = false;
      w.inTick = inTick;
      this.stepsCount = steps;
      this.moveHistory.length = moves;
      this.timedMoveHistory.length = timed;
      this.restoreUndoState(undo);
      w.playStartTick = playStart;
    }
  }

  /**
   * CC2 engine, actor order: before the pass of a tick with a stored move, the wires settle once, sampled as at rest, with the sinks
   * they fire waiting as those of a move settle do (Lexy runs the wire phases of its first frames before the decisions; AOL of the
   * wave 9 plan). No light switch is hidden from this settle: while the frame wire phase is due (every tick after the first) the settle
   * holds every source (see settleWorldSignals), so a light switch the player's step end flipped since the last tick is not read here.
   * Lexy's switch emits from the next wire phase, after the monsters decided.
   */
  private settleBeforeActorPass(): void {
    const w = this.w;
    const stored = w.cc2PendingDecision;
    if (stored === undefined || stored.dirs.length === 0 || !w.player.alive) return;
    const edges = w.signals !== undefined ? settleWorldSignals(w, false, SIGNAL_PHASE_TICK) : [];
    setPoweredCells(this.ctx);
    setHoldDoors(this.ctx);
    // Sampled as a tick settle (the player has not moved), fired as a move settle (the sinks wait for the wire phase of the tick).
    fireSignalSinks(this.ctx, edges, SIGNAL_PHASE_MOVE);
  }

  /**
   * CC2 engine, actor order: what the player's turn of the last tick did: the way he faced when it ended his move, and whether he
   * stepped. Undefined when the level does not play in actor order, when he stored no move, or before the first tick.
   */
  public getLastPlayerTurn(): { dir: Direction; moved: boolean } | undefined {
    return this.lastPlayerTurn === undefined ? undefined : { ...this.lastPlayerTurn };
  }

  /**
   * CC2 engine, end of a tick: the mirror players' remembered decision is carried to the next tick.
   */
  private endMirrorTick(): void {
    endCc2MirrorTick(this.w);
  }

  /** True on a CC2-engine level, where attemptPlayerMoveHeld applies the CC2 two-key rules (the same test it makes). */
  public readsHeldKeyPairs(): boolean {
    // No level loaded yet: the world holds a placeholder.
    return (this.w.level as CompiledLevel | undefined) !== undefined && usesCc2Engine(this.w.level) && !this.w.cc3dPace;
  }

  /**
   * The direction keys held now, most recent first. Without the two-key rules of the CC2 engine (any other level, or
   * one key) this is attemptPlayerMove(dirs[0]). On a CC2-engine level, an opposing pair or more than two keys are
   * ignored; with two orthogonal keys the player first slaps (pushes) the blocks beside him toward both, then steps
   * toward the key matching his facing (else the horizontal one) and falls back to the other when that is blocked. The
   * mirror players follow the decision once. The two keys are one undo step and one recorded move ({dir, alt}). `blockedAtDecision`
   * (CC2 engine, actor order: the keys an actor held when the player decided, from his stored decision) changes the order of the pair.
   */
  public attemptPlayerMoveHeld(dirs: readonly Direction[], blockedAtDecision?: readonly Direction[]): boolean {
    return this.tellWinAfter(() => this.attemptPlayerMoveHeldBody(dirs, blockedAtDecision));
  }

  private attemptPlayerMoveHeldBody(dirs: readonly Direction[], blockedAtDecision?: readonly Direction[]): boolean {
    if (dirs.length === 0) return false;
    if (this.defersInput()) return this.deferMove(dirs, true);
    if (!this.beginInput()) return false;
    const keys = dirs.filter((d, i) => dirs.indexOf(d) === i);
    if (!usesCc2Engine(this.w.level) || this.w.cc3dPace || keys.length === 1) return this.attemptPlayerMove(dirs[0]);
    if (keys.length > CC2_MAX_HELD_KEYS || hasOpposingPair(keys)) return false;
    const player = this.w.player;
    // A soft pad (red, yellow) leaves the exit to the player's own decision: a held pair is a move from the pad.
    const softOverride = softPadOverrideDue(this.w);
    // A player who cannot decide this tick (waiting out a step, locked on ice, leaving a teleporter) does nothing at all.
    if (player.moveCooldown > 0 || (player.teleportExit !== undefined && !softOverride) || (player.isSliding && ConfigRegistry.getTile(this.w.terrain[player.y][player.x]).slideType === 'ice')) {
      return false;
    }
    // The force-floor refusal of attemptPlayerMove: a player still being carried has no choice yet, so nothing turns.
    if (this.w.ccRules && (player.forcePermission !== true || cc2OverrideWaits(this.w, player)) && isCarriedByForceFloor(this.w, ConfigRegistry.getTile(this.w.terrain[player.y][player.x]))) {
      return false;
    }
    const order = this.orderWithBlockedKeys(resolveCc2HeldOrder(keys, player.dir), keys, blockedAtDecision);
    // A player in a closed trap only turns: the first key of the order decides, as one key would.
    // Both keys are blocked by the trap, so Lexy takes the horizontal one (make_player_decision), whatever he faces.
    if (isCellClosedTrap(this.w, player.x, player.y)) return this.attemptPlayerMove(keys.find((d) => CC2_HORIZONTAL_DIRECTIONS.includes(d)) ?? order[0]);

    const undoBefore = this.undoState();
    const tickAtMove = this.ticksElapsed;
    const historyBefore = this.timedMoveHistory.length;
    const dirBefore = player.dir;
    const permissionBefore = player.forcePermission;
    let mutated = false;
    this.saveUndoSnapshot();
    const wasPadHeld = softOverride && player.padHeld === true;
    let heldAgain = false;
    if (softOverride) takeSoftPadOverride(this.w);
    const undoWithSlap = this.undoState();
    let slapped = false;
    for (const slapDir of CC2_SLAP_ORDER) {
      if (keys.includes(slapDir) && slapBlockAhead(this.ctx, slapDir)) slapped = true;
    }
    let moved = false;
    let decision = order[0];
    if (this.w.player.alive && !this.w.levelCompleted) {
      // His character when he decides, before a transmogrifier on the cell entered turns him (read by the mirrors).
      const decidingCharacter = playerCharacterOf(this.w);
      this.w.mirrorsHeldBack = true;
      try {
        for (const dir of order) {
          decision = dir;
          moved = this.tellWinAfter(() => this.attemptPlayerMoveBody(dir, dir === order[order.length - 1]));
          // A refused step that still altered the world (a revealed wall, pushed blocks) is a move of its own.
          if (this.w.gridMutatedByMove || this.w.rejectedPushMovedBlocks) mutated = true;
          if (moved) break;
        }
        if (!moved) {
          // Both ways refused: he faces the horizontal key, as the original does.
          decision = order.find((d) => CC2_HORIZONTAL_DIRECTIONS.includes(d)) ?? order[0];
          player.dir = decision;
          heldAgain = wasPadHeld && this.w.player === player && holdPlayerOnPad(this.w, decision);
        }
      } finally {
        this.w.mirrorsHeldBack = false;
      }
      // The controlled player stays in place unless he left through an exit, which hands control on without a copy.
      if (this.w.player === player && player.exited !== true) steerMirrorsOnce(this.ctx, decision, decidingCharacter);
    }
    const changed = slapped || moved || mutated || (softOverride && !heldAgain) || player.dir !== dirBefore || (!heldAgain && player.forcePermission !== permissionBefore);
    // The attempts recorded and pushed snapshots of their own; the hold keeps one of each, or none.
    this.timedMoveHistory.length = historyBefore;
    if (!changed) {
      this.restoreUndoState(undoBefore);
      return false;
    }
    this.restoreUndoState(undoWithSlap);
    this.timedMoveHistory.push({ tick: tickAtMove, dir: keys[0], alt: keys[1] });
    return moved;
  }

  /**
   * One step of the player. CC2 engine, actor order (cc2ActorOrder): the input is stored and played by the player's turn in the
   * entity pass, so the return is not the step's outcome: false for what the input alone decides (paused, dead or done, a step
   * still being waited out, locked on ice, leaving a teleporter), true when stored; getLastPlayerTurn tells what the turn did after
   * the tick. A second input before the tick replaces the first (the last wins). Any other level steps at once and returns the outcome.
   */
  public attemptPlayerMove(dir: Direction): boolean {
    return this.tellWinAfter(() => this.attemptPlayerMoveBody(dir));
  }

  /** `bonkOnIce` false: a refusal on load-cell ice does not bonk yet (a held pair bonks only once its last key is refused). */
  private attemptPlayerMoveBody(dir: Direction, bonkOnIce = true): boolean {
    if (this.defersInput()) return this.deferMove([dir], false);
    if (!this.beginInput()) return false;
    const currentTile = ConfigRegistry.getTile(this.w.terrain[this.w.player.y][this.w.player.x]);
    const isLockedByIce = this.w.player.isSliding && currentTile.slideType === 'ice';
    // A soft pad (red, yellow) leaves the exit to the player's own decision: a direction is a normal move from the pad.
    const softOverride = softPadOverrideDue(this.w);
    // A converted CC3D level: the player decides only once his step is over, so one still waiting to act (a chip, a clone
    // switch, a jump) bars the input. It always acts at the true end of the step (see applyCc3dStepEnd), so this never sticks.
    if (isLockedByIce || this.w.player.moveCooldown > 0 || (this.w.player.teleportExit !== undefined && !softOverride) || (this.w.cc3dPace && this.w.player.cc3dArrival !== undefined)) {
      return false;
    }

    if (isCarriedByForceFloor(this.w, currentTile)) {
      // Classic rules: the floor carries the player until it has carried him once; only then may he choose a direction.
      if (this.w.ccRules && this.w.player.forcePermission !== true) return false;
      if (cc2OverrideWaits(this.w, this.w.player)) return false;
      const activeForceDir: Direction | null =
        currentTile.forceDirection && currentTile.forceDirection !== 'RANDOM'
          ? currentTile.forceDirection
          : this.w.player.slideDir;
      // A converted CC3D level: the player resting on a force floor whose forced step was refused keeps its drift, and his
      // input along that axis is refused both ways (Cc3dSimulation.inputAllowed).
      const keptDrift = this.w.cc3dPace && !this.w.player.isSliding;
      // CC2 engine: a player with the choice may walk against the floor (Lexy: any direction overrides a force floor).
      const refusesOpposite = !usesCc2Engine(this.w.level);
      if (activeForceDir && ((refusesOpposite && dir === OPPOSITE_DIRECTION[activeForceDir]) || (keptDrift && dir === activeForceDir))) {
        AudioManager.playSfx('blocked');
        return false;
      }
    }

    const tickAtMove = this.ticksElapsed;
    const dirBefore = this.w.player.dir;

    if (isCellClosedTrap(this.w, this.w.player.x, this.w.player.y)) {
      this.w.player.dir = dir;
      // A trapped player still decides (Lexy make_player_decision): the mirrors copy his refused move.
      if (hasCc2MirrorCadence(this.w) && copiesControllerMove(this.w)) rememberPlayerMove(this.w, dir);
      AudioManager.playSfx('blocked');
      if (dir !== dirBefore) {
        this.timedMoveHistory.push({ tick: tickAtMove, dir });
      }
      return false;
    }

    const evictedSnapshot = this.saveUndoSnapshot();
    const wasPadHeld = softOverride && this.w.player.padHeld === true;
    if (softOverride) takeSoftPadOverride(this.w);
    // CC2 engine: the teeth of the coming tick aim at where he stands now, not at the cell this move takes him to.
    if (usesCc2Engine(this.w.level) && this.w.cc2PlayerView === undefined) this.w.cc2PlayerView = cc2PlayerViewOf(this.w);
    this.w.gridMutatedByMove = false;
    this.w.rejectedPushMovedBlocks = false;
    this.w.mirrorsMovedByMove = false;
    // The mover may leave through an exit during the move, which hands control to the next player.
    const mover = this.w.player;
    const permissionBefore = mover.forcePermission;
    const fromX = mover.x;
    const fromY = mover.y;
    // CC2 engine: the speed boots a step takes act from the next step (Lexy game.js:2170-2195), so the walk is timed before it.
    const walkWaitAtStart = playerWalkCooldown(this.w);
    const bootsAtStart = new Set(this.w.player.boots);
    let moved = executePlayerMove(this.ctx, dir, false);
    // CC2 engine: a step refused on ice he stands at rest on (his load cell) bonks: he turns round, the corner turns him, and he tries
    // that way at once (Lexy _possibly_bonk reads the terrain, not the slide, game.js:1164-1207).
    if (!moved && bonkOnIce && usesCc2Engine(this.w.level) && !this.w.cc3dPace && this.w.swappedIn === null && mover === this.w.player && mover.alive && !mover.isSliding) {
      const here = ConfigRegistry.getTile(this.w.terrain[mover.y][mover.x]);
      if (mover.x === fromX && mover.y === fromY && cc2GoalSlideAtStart(this.w, here, mover.boots) === 'ice') {
        const back = OPPOSITE_DIRECTION[dir];
        const bounce = (here.deflectionMap?.[back] as Direction | undefined) ?? back;
        mover.dir = bounce;
        moved = executePlayerMove(this.ctx, bounce, false);
        // Refused both ways: the bonk ran the ice's on_arrive, so an ice slide is pending and his next decisions are forced (Lexy
        // make_player_decision, game.js:1612-1620): he slides the bounce way, keys ignored, as a monster leaves its load cell behind.
        if (!moved && mover === this.w.player && mover.alive) {
          mover.isSliding = true;
          mover.slideDir = bounce;
          mover.dir = bounce;
          mover.slideCooldown = ICE_BONK_SLIDE_COOLDOWN;
        }
      }
    }
    if (!moved && usesCc2Engine(this.w.level) && !this.w.cc3dPace && this.w.swappedIn === null) this.w.cc2KeyRefused = true;
    this.w.beamDirty = true;
    // A converted CC3D level: a step into a monster kills the player where he stands; it counts as a step (Cc3dSimulation.decidePlayer) but leaves nothing behind.
    const diedInPlace = moved && this.w.cc3dPace && !mover.alive && mover.x === fromX && mover.y === fromY;
    if (moved) {
      if (!diedInPlace) lightDepartedDynamite(this.w, this.ticksElapsed);
      // CC2 engine, actor order: a move played at the player's place in the pass (his stored input or a forced step) settles no
      // wire: Lexy runs no wire phase between the actions, so what he pressed reaches the wires at the settle of the tick, and the
      // wires of his tick settled once before the pass (see settleBeforeActorPass).
      if (!(this.playingStored && this.w.cc2ActorOrder === true)) {
        const edges = this.w.signals !== undefined ? settleWorldSignals(this.w, false, SIGNAL_PHASE_MOVE, undefined, undefined, undefined, mover) : [];
        // The relay pads follow the signals after the move: a jump made during the move read each pad as it stood before it.
        setPoweredCells(this.ctx);
        setHoldDoors(this.ctx);
        // The move never clears firedLaunchers: a launcher fired here by a signal blocks the fire buttons of the
        // following tick, as one fired by a button does (see the clear in tick()).
        fireSignalSinks(this.ctx, edges, SIGNAL_PHASE_MOVE);
      }
      this.stepsCount++;
      // The turrets' clock starts with the first step.
      if (this.w.hasTurrets && this.w.playStartTick === NO_PLAY_START_TICK) this.w.playStartTick = tickAtMove;
      this.moveHistory.push(dir);
      this.timedMoveHistory.push({ tick: tickAtMove, dir });
      if (mover.exited !== true) {
        const destTile = ConfigRegistry.getTile(this.w.terrain[this.w.player.y][this.w.player.x]);
        // Boots cancel the push, so a booted player keeps the walking cadence.
        this.w.player.moveCooldown = isCarriedByForceFloor(this.w, destTile)
          ? FORCE_FLOOR_MOVE_COOLDOWN_TICKS
          : usesCc2Engine(this.w.level) && !this.w.cc3dPace
            ? walkWaitAtStart
            : playerWalkCooldown(this.w);
        // CC2 engine: a voluntary step onto ice or a force floor lasts the time of the tile it enters; boots do not shorten it.
        if (usesCc2Engine(this.w.level) && this.w.ccRules && this.w.player.alive) {
          if (this.w.cc3dPace) {
            if (this.w.player.isSliding) {
              this.w.player.slideCooldown += CC2_SLIDE_ENTRY_EXTRA_TICKS;
              if (isCarriedByForceFloor(this.w, destTile)) this.w.player.moveCooldown = CC2_FORCE_ENTRY_MOVE_COOLDOWN_TICKS;
              else if (destTile.slideType === 'ice') this.w.player.moveCooldown = this.w.player.slideCooldown;
            }
          } else {
            // The speed of the step is decided from the goal cell and the boots held when it started (Lexy game.js:2177-2194): boots picked up
            // on the cell act from the next step, so a step onto a force floor or ice that grants its own boots still takes the entry wait.
            const goalSlide = cc2GoalSlideAtStart(this.w, destTile, bootsAtStart);
            if (this.w.player.isSliding) this.w.player.slideCooldown += CC2_SLIDE_ENTRY_EXTRA_TICKS;
            if (goalSlide === 'force') this.w.player.moveCooldown = CC2_FORCE_ENTRY_MOVE_COOLDOWN_TICKS;
            // The same for ice: the step lasts the time of the ice, so the walk wait ends with the slide wait and the teeth of the tick he
            // arrives read his cell. Cleats picked up on arrival leave no slide: the wait is the entry value of a slide.
            else if (goalSlide === 'ice') this.w.player.moveCooldown = this.w.player.isSliding ? this.w.player.slideCooldown : CC_ICE_SLIDE_COOLDOWN_TICKS + CC2_SLIDE_ENTRY_EXTRA_TICKS;
          }
        }
      }
      resolveLasers(this.ctx);
      this.checkTargetsWin();
    } else {
      // A move that revealed an underlay and was then rejected still spends the key and drops its undo
      // snapshot; the bump is not in moveHistory, only the timed history records it (below).
      // A chain push that stopped partway moved blocks: its snapshot stays so that undo puts them back.
      // A refused move on a soft pad still ended the forced exit: it keeps its undo step. Not where the pad holds him: he is forced
      // again, so the key changed nothing but his facing and a held key must not fill the undo stack.
      const heldAgain = wasPadHeld && mover === this.w.player && holdPlayerOnPad(this.w, dir);
      const endedExit = softOverride && !heldAgain;
      if (!this.w.rejectedPushMovedBlocks && !this.w.mirrorsMovedByMove && !endedExit) this.dropLastUndoSnapshot(evictedSnapshot);
      // A partial chain push that moved blocks settles like an accepted move: a block on a plate or in a beam acts now, not a tick later.
      if ((this.w.rejectedPushMovedBlocks || (this.w.mirrorsMovedByMove && !this.w.ccRules && !this.w.cc3dPace)) && !usesCc2Engine(this.w.level)) {
        const edges = this.w.signals !== undefined ? settleWorldSignals(this.w, false, SIGNAL_PHASE_MOVE) : [];
        setPoweredCells(this.ctx);
        setHoldDoors(this.ctx);
        fireSignalSinks(this.ctx, edges, SIGNAL_PHASE_MOVE);
        resolveLasers(this.ctx);
        this.checkTargetsWin();
      }
      if (this.w.gridMutatedByMove || this.w.rejectedPushMovedBlocks || this.w.mirrorsMovedByMove || endedExit || this.w.player.dir !== dirBefore || (!heldAgain && mover.forcePermission !== permissionBefore)) {
        this.timedMoveHistory.push({ tick: tickAtMove, dir });
      }
    }
    return moved;
  }

  /**
   * The swap key (Lexy's Labyrinth `swap_players`): control passes to the next player of the level. Refused when nobody
   * else is on the map, while paused or once the level ended. The swap is one undo step and is recorded so that a
   * recorded solution replays it. On a CC2-engine level (CC3D pace excluded) it acts only at a decision of the controlled player,
   * as Lexy runs swap_players from make_player_decision (game.js 1600-1608): while his step runs it is refused, nothing is recorded,
   * and swapWaitsForDecision tells the caller the refusal is a wait.
   */
  public swapPlayer(): boolean {
    // Checked before beginInput first, so a refusal that needs no release flushes no step end and the engine state stays what a replay of its history yields.
    if (this.swapWaitsForDecision()) return false;
    if (!this.beginInput() || this.w.parked.length === 0) return false;
    // An ejection played by beginInput started his step: no decision now, the swap waits. This refusal comes after a release
    // (flush and ejection) that the tick start would play anyway.
    if (this.swapWaitsForDecision()) return false;
    this.saveUndoSnapshot();
    const swapLeaver = this.w.player;
    rotatePlayers(this.w);
    noteCc2Swap(this.w, swapLeaver);
    resetCc2PlayerView(this.w);
    this.w.beamDirty = true;
    this.timedMoveHistory.push({ tick: this.ticksElapsed, dir: this.w.player.dir, swap: true });
    return true;
  }

  /**
   * Whether the controlled player is at a decision now: no wait is left on his step (cc2DecisionOpen). The replay harness reads it for
   * every action key of a CC2-engine level; the swap key acts only then.
   */
  public isDecisionOpen(): boolean {
    return cc2DecisionOpen(this.w.player);
  }

  /**
   * Whether a swap pressed now is refused only because the step of the controlled player still runs: a CC2-engine level (CC3D pace
   * excluded), several players, alive, playing, no decision open. The caller may keep the swap for the next decision.
   */
  public swapWaitsForDecision(): boolean {
    if (!usesCc2Engine(this.w.level) || this.w.cc3dPace) return false;
    if (this.paused || !this.w.player.alive || this.w.levelCompleted || this.w.parked.length === 0) return false;
    return !this.isDecisionOpen();
  }

  /**
   * The cycle key (Lexy's Labyrinth cycle_inventory): the pair of boots held longest goes to the end of the list, so the
   * next pair is the one the drop key puts down. Only on a CC2-engine level, and only with two pairs or more; false (nothing
   * recorded, no undo step) otherwise, while paused, dead or once the level ended. One undo step, recorded so that a recorded
   * solution replays it.
   */
  public cycleInventory(): boolean {
    if (this.defersInput()) return this.deferAction({ kind: 'cycle' });
    if (!usesCc2Engine(this.w.level) || !this.beginInput()) return false;
    if (usesToolBelt(this.w)) return this.cycleToolBelt();
    const boots = this.w.player.boots;
    if (boots.size < MIN_BOOTS_TO_CYCLE) return false;
    this.saveUndoSnapshot();
    const oldest = boots.values().next().value as string;
    boots.delete(oldest);
    boots.add(oldest);
    this.timedMoveHistory.push({ tick: this.ticksElapsed, dir: this.w.player.dir, cycle: true });
    return true;
  }

  /**
   * CC2 engine, four-tool belt: the tool held longest goes to the end of the belt, so the next tool is the one the drop key
   * puts down (a boot keeps its place in the boots too). Needs two tools or more; one undo step, recorded like the boots cycle.
   */
  private cycleToolBelt(): boolean {
    const belt = syncToolBelt(this.w.player);
    if (belt.length < MIN_BOOTS_TO_CYCLE) return false;
    this.saveUndoSnapshot();
    const oldest = belt.shift() as string;
    belt.push(oldest);
    this.w.player.belt = belt;
    const boots = this.w.player.boots;
    if (boots.has(oldest)) {
      boots.delete(oldest);
      boots.add(oldest);
    }
    this.timedMoveHistory.push({ tick: this.ticksElapsed, dir: this.w.player.dir, cycle: true });
    return true;
  }

  /** CC2 engine: the tools of the controlled player in belt order, oldest first; undefined when the level keeps no belt. */
  public getToolBelt(): readonly string[] | undefined {
    return usesToolBelt(this.w) ? toolBeltOf(this.w.player) : undefined;
  }

  /**
   * The CC2 wave 3 state that has no other getter, for the simulation hash: the blob modifier, the deferred wire-fired
   * sink edges, the mirror players' remembered decision, the blasted walls and the edited ghost bar. Undefined while none is set, so a level that uses none hashes as before.
   */
  public getCc2WaveState(): { blobModifier?: number; deferredSinkEdges?: { cell: number; rising: boolean; straight?: true }[]; brownHeld?: number[]; toggledButtons?: number[]; mirrorMove?: Cc2MirrorMove; blastedEdges?: string[]; ghostBar?: number[] } | undefined {
    const blobModifier = this.w.ccGenerators?.blobModifier;
    const edges = this.w.cc2DeferredSinkEdges;
    const brownHeld = this.w.cc2BrownHeld;
    const toggled = this.w.cc2ToggledButtonCells;
    const mirrorMove = this.w.mirrorMove;
    const blasted = blastedEdgeDiff(this.w);
    const barEdited = ghostBarEdited(this.w);
    if (blobModifier === undefined && edges.length === 0 && brownHeld === undefined && toggled.length === 0 && mirrorMove === undefined && blasted.length === 0 && !barEdited) return undefined;
    return {
      ...(blobModifier !== undefined ? { blobModifier } : {}),
      ...(brownHeld !== undefined ? { brownHeld: [...brownHeld] } : {}),
      ...(toggled.length > 0 ? { toggledButtons: [...toggled] } : {}),
      ...(edges.length > 0 ? { deferredSinkEdges: edges.map((edge) => ({ ...edge })) } : {}),
      ...(mirrorMove !== undefined ? { mirrorMove: copyMirrorMove(mirrorMove) } : {}),
      ...(blasted.length > 0 ? { blastedEdges: blasted } : {}),
      ...(barEdited ? { ghostBar: [...(this.w.ghostBar as Set<number>)].sort((a, b) => a - b) } : {})
    };
  }

  /**
   * Turn in place: the player faces `dir` without stepping, so that a thrown stone can be aimed. Costs nothing: no tick,
   * no move cooldown, no step, no undo snapshot, no sound, no mirror, laser or signal effect. Allowed during the cooldown
   * of a step and inside a closed trap. Refused (false, nothing recorded) while paused, dead or once the level ended, on
   * the classic and converted CC3D rules, while sliding, carried by a force floor, waiting to leave a teleporter or to
   * land from a CC3D arrival, and when already facing `dir`. The turn is recorded in the timed history so that a
   * recorded solution replays it; undo restores the facing through the previous snapshot and truncates the entry.
   */
  public turnPlayer(dir: Direction): boolean {
    if (!this.beginInput()) return false;
    if (this.w.ccRules || this.w.cc3dPace) return false;
    const player = this.w.player;
    if (player.isSliding || player.teleportExit !== undefined || player.cc3dArrival !== undefined) return false;
    if (dir === player.dir) return false;
    const currentTile = ConfigRegistry.getTile(this.w.terrain[player.y][player.x]);
    if (isCarriedByForceFloor(this.w, currentTile)) return false;
    player.dir = dir;
    this.timedMoveHistory.push({ tick: this.ticksElapsed, dir, turn: true });
    return true;
  }

  public isCellClosedTrap(tx: number, ty: number): boolean {
    return isCellClosedTrap(this.w, tx, ty);
  }

  /**
   * The thin wall sides of the cells that carry cell edges, by cell index (y * width + x). Rebuilt when the
   * wall mask changes (a blast leaves a fresh copy); empty when it has none. The map is shared: do not mutate it.
   */
  public getPanels(): ReadonlyMap<number, readonly Direction[]> {
    const mask = this.w.edgeMask;
    if (mask === null) {
      this.canopyView = NO_CANOPIES;
      return NO_PANELS;
    }
    if (this.panelsMask !== mask) {
      const panels = new Map<number, readonly Direction[]>();
      const canopies = new Set<number>();
      mask.forEach((bits, index) => {
        const sides = CELL_EDGE_SIDE_ORDER.filter((side) => (bits & CELL_EDGE_BITS[side]) !== 0);
        if (sides.length > 0) panels.set(index, sides);
        if ((bits & CELL_EDGE_CANOPY_BIT) !== 0) canopies.add(index);
      });
      this.panelsMask = mask;
      this.panelsView = panels;
      this.canopyView = canopies;
    }
    return this.panelsView;
  }

  /**
   * The cells a canopy covers, by cell index (y * width + x). Rebuilt when the wall mask changes (a blast removes a
   * canopy); empty when it has none. The set is shared: do not mutate it.
   */
  public getCanopyCells(): ReadonlySet<number> {
    this.getPanels();
    return this.canopyView;
  }

  /**
   * The terrain hidden under the removable tops of the level, by cell index (y * width + x); undefined
   * when the level has none. Static: it is the level's own data, never part of a snapshot.
   */
  public getUnderlays(): ReadonlyMap<number, string> | undefined {
    return this.w.underlays ?? undefined;
  }

  /**
   * The cells a laser beam crosses right now, each with the axes the beam
   * follows in it. Empty on a level without emitters. The list is derived from
   * the grid and the entities (never snapshotted) and is shared: do not mutate it.
   */
  public getBeamCells(): readonly BeamCell[] {
    refreshBeams(this.w);
    return mergeBeamCells(this.w.beamCells, this.w.turretBeamCells);
  }

  /** The cells the laser emitters' beams cross, turret beams left out; shared: do not mutate it. */
  public getEmitterBeamCells(): readonly BeamCell[] {
    refreshBeams(this.w);
    return this.w.beamCells;
  }

  /** The laser receivers a beam reaches right now. */
  public getLitReceivers(): readonly GridPoint[] {
    refreshBeams(this.w);
    return this.w.litReceiverCells;
  }

  /** The target cells that are a target now: one hidden under a removable top is not, until the top is gone. */
  private liveTargetCells(): GridPoint[] {
    return this.w.underlays === null
      ? this.w.targetCells
      : this.w.targetCells.filter(({ x, y }) => this.w.terrain[y][x] === BLOCK_TARGET_TILE_ID);
  }

  /** True when a block at rest holds the target cell. */
  private isTargetCovered({ x, y }: GridPoint): boolean {
    const occupant = getEntityAt(this.w, x, y);
    return occupant !== undefined && occupant.kind === 'block' && !occupant.isSliding && occupant.arrivalTicks === undefined;
  }

  /** How many targets of a 'targets' level hold a block at rest, out of how many there are. */
  getTargetsProgress(): { covered: number; total: number } {
    const targets = this.liveTargetCells();
    return {
      covered: targets.filter((cell) => this.isTargetCovered(cell)).length,
      total: targets.length
    };
  }

  /**
   * Ends a 'targets' level once every target holds a block that has come to
   * rest. A level without targets never ends this way, and a dead player
   * never wins. Called wherever a block may have settled.
   */
  private checkTargetsWin(): void {
    if (this.w.levelCompleted || !this.w.player.alive) return;
    const targets = this.liveTargetCells();
    if (targets.length === 0 || !targets.every((cell) => this.isTargetCovered(cell))) return;
    this.emitVisual('win', this.w.player.x, this.w.player.y);
    this.completeLevel();
  }

  private completeLevel(): void {
    this.w.levelCompleted = true;
    // Nothing fires after the win: the wire-fired edges still waiting are dropped.
    this.w.cc2DeferredSinkEdges = [];
    this.w.cc2BrownHeld = undefined;
    this.w.cc2PendingDecision = undefined;
    this.w.player.isSliding = false;
    const timing = ConfigRegistry.getGame().timing;
    const timeRemaining = this.getTimeRemainingSeconds();
    this.lastTimeBonus = timeRemaining * timing.timeBonusMultiplier;
    this.lastLevelScore =
      (timing.levelBasePoints * this.w.level.number + this.lastTimeBonus + this.w.levelBonusPoints) *
      this.w.levelScoreMultiplier;
    this.totalScore += this.lastLevelScore;
    AudioManager.playSfx('win');
    const levelId = this.w.level.id;
    const levelScore = this.lastLevelScore;
    // The step count and the history are read when the callback runs: a win inside a move comes before that move is counted.
    const tell = (): void => {
      this.onWinCallback?.(levelId, timeRemaining, this.stepsCount, levelScore, [...this.moveHistory]);
    };
    if (this.moveDepth > 0) this.winToTell = tell;
    else tell();
  }

  /** A win inside a move is told once the outermost move has its step and its history entry. */
  private tellWinAfter<T>(move: () => T): T {
    this.moveDepth++;
    let result: T;
    try {
      result = move();
    } finally {
      this.moveDepth--;
    }
    if (this.moveDepth === 0 && this.winToTell !== undefined) {
      const tell = this.winToTell;
      this.winToTell = undefined;
      tell();
    }
    return result;
  }

}

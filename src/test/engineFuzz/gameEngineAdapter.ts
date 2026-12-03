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

import { createHash } from 'node:crypto';
import { ConfigRegistry } from '../../config/ConfigRegistry';
import { ORDERED_DIRECTIONS } from '../../config/constants';
import { GameEngine } from '../../core/GameEngine';
import type { CompiledLevel, Direction, PlayerState, UndoSnapshot } from '../../core/types';
import { canonicalStringify } from './canonicalStringify';
import type { FuzzCapabilities, FuzzEngineAdapter, FuzzOp, OpSnapshot, UndoOracle, UndoVerdict } from './fuzzAdapter';

/** Ticks the restore probe runs on its scratch engine between two restores of one snapshot, so a snapshot aliased by the world shows. */
const PROBE_TICKS = 6;
/** Moves the restore probe plays on its scratch engine between the two restores. */
const PROBE_MOVES = 2;
/** Length of the hash text kept in a message. */
const SHORT_HASH_LENGTH = 12;

/** The engine's own undo bookkeeping, read in place: the oracle must see which snapshot objects the stack holds. */
interface EngineUndoInternals {
  undoStack: unknown[];
  deferredUndo: unknown;
  w: { cc2PendingDecision?: unknown };
}

function internalsOf(engine: GameEngine): EngineUndoInternals {
  return engine as unknown as EngineUndoInternals;
}

/** What the digest of a state covers: the whole captured state, the life of the player, the win, and the search keys beyond the grid. */
function digestOf(state: UndoSnapshot, alive: boolean, deathReasonKey: string | null, levelCompleted: boolean, extra: string, turretPhase: string): string {
  return createHash('sha1').update(canonicalStringify({ state, alive, deathReasonKey, levelCompleted, extra, turretPhase })).digest('hex');
}

export function digestOfEngine(engine: GameEngine): string {
  const player = engine.getPlayer();
  return digestOf(engine.captureState(), player.alive, player.deathReasonKey, engine.isLevelCompleted(), engine.getRuntimeKeyExtra(), engine.getTurretPhaseKey());
}

/** The start of a hash, for a message. */
function short(hash: string): string {
  return hash.slice(0, SHORT_HASH_LENGTH);
}

interface ShadowEntry {
  /** Hash of the state just before the input that made the snapshot. */
  preHash: string;
  /** Serial of that input. */
  serial: number;
}

interface OpenWindow extends ShadowEntry {
  snap: unknown;
}

/**
 * The undo model of GameEngine, checked against the engine's own stack.
 *
 * Plain levels: every accepted input pushes one snapshot taken just before it, so undo must give back the state hash that stood before that
 * input. Levels that play in actor order (the CC2 engine) defer the input: the first input stored for a tick takes one snapshot
 * (`deferredUndo`) and keeps it off the stack; the tick pushes it once if the turn did anything. While an input is stored, one undo takes
 * back every input stored in that tick (restores the deferred snapshot, leaves the stack alone). The oracle keeps, per snapshot object the
 * stack holds, the hash that stood before the input that made it, so a stack that evicts its oldest at the cap is followed exactly.
 */
export class GameEngineUndoOracle implements UndoOracle {
  private readonly entries = new Map<unknown, ShadowEntry>();
  private window: OpenWindow | undefined;
  private stackBefore: unknown[] = [];
  private pre: ShadowEntry = { preHash: '', serial: 0 };
  private pendingBeforeUndo = false;
  private windowBeforeUndo: OpenWindow | undefined;
  private canUndoBefore = false;

  constructor(private readonly engine: GameEngine) {}

  public reset(): void {
    this.entries.clear();
    this.window = undefined;
    this.stackBefore = [];
  }

  public beforeOp(_op: FuzzOp, serial: number, hashBefore: string): void {
    this.stackBefore = [...internalsOf(this.engine).undoStack];
    this.pre = { preHash: hashBefore, serial };
  }

  public afterOp(_op: FuzzOp, _serial: number): string[] {
    const violations: string[] = [];
    const cap = ConfigRegistry.getGame().timing.maxUndoSnapshots;
    const internals = internalsOf(this.engine);
    const before = this.stackBefore;
    const now = internals.undoStack;
    // The new stack is the old one minus a prefix (the oldest, evicted at the cap) plus what was pushed.
    let evicted = before.length;
    for (let k = 0; k <= before.length; k++) {
      let same = true;
      for (let i = 0; i < before.length - k; i++) {
        if (now[i] !== before[k + i]) {
          same = false;
          break;
        }
      }
      if (same) {
        evicted = k;
        break;
      }
    }
    const added = now.slice(before.length - evicted);
    if (added.length > 1) violations.push(`one input pushed ${added.length} undo snapshots`);
    if (evicted > 0 && before.length < cap) violations.push(`the undo stack lost ${evicted} snapshot(s) below the cap (${before.length} of ${cap})`);
    if (evicted > added.length) violations.push(`the undo stack shrank by ${evicted - added.length} outside an undo`);
    if (now.length > cap) violations.push(`the undo stack holds ${now.length} snapshots, above the cap ${cap}`);
    const previousWindow = this.window;
    this.refreshWindow();
    for (const snap of added) {
      // A snapshot the stack took from the stored input of the tick is owned by the first input of that tick; any other one by this op.
      const owner = [previousWindow, this.window].find((candidate) => candidate !== undefined && candidate.snap === snap);
      this.entries.set(snap, owner !== undefined ? { preHash: owner.preHash, serial: owner.serial } : { ...this.pre });
    }
    return violations;
  }

  /** The stored input of the tick, if any: the first op that stored one owns the deferred snapshot. */
  private refreshWindow(): void {
    const deferred = internalsOf(this.engine).deferredUndo;
    if (deferred === undefined) {
      this.window = undefined;
    } else if (this.window === undefined || this.window.snap !== deferred) {
      this.window = { snap: deferred, preHash: this.pre.preHash, serial: this.pre.serial };
    }
  }

  public beforeUndo(): void {
    const internals = internalsOf(this.engine);
    this.stackBefore = [...internals.undoStack];
    this.pendingBeforeUndo = internals.w.cc2PendingDecision !== undefined;
    this.windowBeforeUndo = this.window;
    this.canUndoBefore = this.engine.canUndo();
  }

  public afterUndo(ok: boolean, hashNow: string): UndoVerdict {
    const violations: string[] = [];
    const internals = internalsOf(this.engine);
    const before = this.stackBefore;
    const now = internals.undoStack;
    let expected: ShadowEntry | undefined;
    let source = 'the undo stack';
    let snap: unknown;
    if (this.pendingBeforeUndo && !this.engine.isLevelCompleted()) {
      // An input is stored for the next tick: undo takes back all of them, from the deferred snapshot; the stack is not touched.
      source = 'the inputs stored for the tick';
      expected = this.windowBeforeUndo;
      snap = this.windowBeforeUndo?.snap;
      if (!ok) violations.push('undo refused while an input was stored for the tick');
      if (now.length !== before.length || now.some((entry, i) => entry !== before[i])) violations.push('undo of a stored input changed the undo stack');
      if (expected === undefined) violations.push('an input is stored for the tick but no deferred snapshot was taken');
    } else if (before.length === 0 || this.engine.isLevelCompleted()) {
      if (ok) violations.push('undo took something back from an empty stack');
    } else {
      snap = before[before.length - 1];
      expected = this.entries.get(snap);
      if (!ok) violations.push(`undo refused with ${before.length} snapshot(s) on the stack`);
      if (now.length !== before.length - 1 || now.some((entry, i) => entry !== before[i])) violations.push('undo did not pop exactly the top snapshot');
      if (expected === undefined) violations.push('the undo stack holds a snapshot the oracle never saw pushed');
    }
    if (!ok && this.canUndoBefore && !this.engine.isLevelCompleted()) violations.push('canUndo() was true but undo() took nothing back');
    if (ok && !this.canUndoBefore) violations.push('canUndo() was false but undo() took something back');
    if (ok && expected !== undefined && hashNow !== expected.preHash) {
      const state = snap as UndoSnapshot;
      const snapHash = digestOf(state, true, null, false, '', '');
      violations.push(
        `undo gave a state (${short(hashNow)}) other than the one before op ${expected.serial} (${short(expected.preHash)}) from ${source}; ` +
          `snapshot content hash without search keys ${short(snapHash)}`
      );
    }
    this.refreshWindowAfterUndo();
    return { violations, restoredSerial: ok ? expected?.serial : undefined };
  }

  private refreshWindowAfterUndo(): void {
    if (internalsOf(this.engine).deferredUndo === undefined) this.window = undefined;
  }
}

export interface GameEngineAdapterOptions {
  /** Lowers the undo cap (ConfigRegistry timing.maxUndoSnapshots) for the run, to exercise eviction; put back by dispose. */
  undoCap?: number;
}

/** The fuzz adapter of GameEngine: the epoxy, cc and CC2 rules, and the converted CC3D levels it plays. */
export class GameEngineFuzzAdapter implements FuzzEngineAdapter {
  public readonly engineName = 'GameEngine';
  public readonly capabilities: FuzzCapabilities = { directions: ORDERED_DIRECTIONS, hold: true, drop: true, swap: true, cycle: true, undo: true };
  public readonly undoOracle: GameEngineUndoOracle;
  private readonly engine = new GameEngine();
  private savedCap: number | undefined;
  private liveBeforeOp = true;
  private seed = 0;

  constructor(
    private readonly level: CompiledLevel,
    private readonly options: GameEngineAdapterOptions = {}
  ) {
    this.undoOracle = new GameEngineUndoOracle(this.engine);
  }

  public load(seed: number): void {
    this.seed = seed;
    if (this.options.undoCap !== undefined) {
      const timing = ConfigRegistry.getGame().timing;
      this.savedCap ??= timing.maxUndoSnapshots;
      timing.maxUndoSnapshots = this.options.undoCap;
    }
    this.engine.loadLevel(this.level, seed);
    this.undoOracle.reset();
    this.liveBeforeOp = true;
  }

  public dispose(): void {
    if (this.savedCap !== undefined) ConfigRegistry.getGame().timing.maxUndoSnapshots = this.savedCap;
    this.savedCap = undefined;
  }

  public tick(): void {
    this.engine.tick();
    // The game lets the step-end effects of a tick act at once (main.ts calls flushPendingStepEnd after every tick); inputs are not flushed.
    this.engine.flushPendingStepEnd();
  }

  public move(dir: string): boolean {
    return this.engine.attemptPlayerMove(dir as Direction);
  }

  public hold(dirs: readonly string[]): boolean {
    return this.engine.attemptPlayerMoveHeld(dirs as readonly Direction[]);
  }

  public drop(): boolean {
    const held = this.engine.getHeldItems();
    return held.length > 0 ? this.engine.dropItem(held[0]) : false;
  }

  public swap(): boolean {
    return this.engine.swapPlayer();
  }

  public cycle(): boolean {
    return this.engine.cycleInventory();
  }

  public undo(): boolean {
    return this.engine.undo();
  }

  public capture(): unknown {
    return this.engine.captureState();
  }

  public restore(snapshot: unknown): void {
    this.engine.restoreState(snapshot as UndoSnapshot);
  }

  public hash(): string {
    return digestOfEngine(this.engine);
  }

  public isWon(): boolean {
    return this.engine.isLevelCompleted();
  }

  public tickCount(): number {
    return this.engine.getTick();
  }

  public invariants(): string[] {
    const engine = this.engine;
    const violations: string[] = [];
    const width = engine.getMapWidth();
    const height = engine.getMapHeight();
    const terrain = engine.getTerrain();
    if (terrain.length !== height || terrain.some((row) => row.length !== width)) violations.push(`terrain is not ${width}x${height}`);
    const seen = new Set<number>();
    for (const entity of engine.getEntities()) {
      if (seen.has(entity.uid)) violations.push(`two live entities share id ${entity.uid} (${entity.type})`);
      seen.add(entity.uid);
      if (!this.onBoard(entity.x, entity.y, width, height)) violations.push(`entity ${entity.uid} ${entity.type} is off the board at ${entity.x},${entity.y}`);
    }
    const players: PlayerState[] = [engine.getPlayer(), ...(engine.getParkedPlayers() ?? [])];
    players.forEach((player, index) => {
      if (!this.onBoard(player.x, player.y, width, height)) violations.push(`player ${index} is off the board at ${player.x},${player.y}`);
      for (const [id, count] of Object.entries(player.keys)) {
        if (!Number.isInteger(count) || count < 0) violations.push(`player ${index} holds ${count} of ${id}`);
      }
    });
    const chips = engine.getChipsRemaining();
    if (!Number.isInteger(chips) || chips < 0) violations.push(`chips remaining is ${chips}`);
    if (!Number.isInteger(engine.getTick()) || engine.getTick() < 0) violations.push(`tick counter is ${engine.getTick()}`);
    if (engine.getStepsCount() < 0 || !Number.isFinite(engine.getStepsCount())) violations.push(`step count is ${engine.getStepsCount()}`);
    if (!Number.isFinite(engine.getTotalScore())) violations.push(`total score is ${engine.getTotalScore()}`);
    return violations;
  }

  private onBoard(x: number, y: number, width: number, height: number): boolean {
    return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < width && y < height;
  }

  public checkOp(op: FuzzOp, before: OpSnapshot, after: OpSnapshot): string[] {
    const violations: string[] = [];
    const live = this.engine.getPlayer().alive && !after.won;
    const wasLive = this.liveBeforeOp && !before.won;
    const delta = after.ticks - before.ticks;
    if (op.kind === 'tick') {
      if (!wasLive) {
        if (delta !== 0 || after.hash !== before.hash) violations.push('a tick changed the state of a dead or won player');
      } else if (live && delta !== 1) {
        violations.push(`an effective tick moved the tick counter by ${delta}`);
      } else if (!live && delta !== 0 && delta !== 1) {
        violations.push(`the tick that ended the play moved the tick counter by ${delta}`);
      }
    } else if (op.kind === 'undo') {
      if (delta > 0) violations.push(`undo raised the tick counter by ${delta}`);
    } else if (delta !== 0) {
      violations.push(`an input (${op.kind}) moved the tick counter by ${delta}`);
    }
    this.liveBeforeOp = this.engine.getPlayer().alive;
    return violations;
  }

  /**
   * Restores one snapshot twice on a scratch engine with play in between: both restores must give one hash, the snapshot must come out
   * unchanged, and a state between ticks must survive capture and restore as it stood.
   */
  public probe(): string[] {
    const violations: string[] = [];
    const snap = this.engine.captureState();
    const snapText = canonicalStringify(snap);
    const player = this.engine.getPlayer();
    const roundTripExpected = player.alive && !this.engine.isLevelCompleted() && internalsOf(this.engine).w.cc2PendingDecision === undefined;
    const mainHash = this.hash();
    const scratch = new GameEngine();
    scratch.loadLevel(this.level, this.seed);
    scratch.restoreState(snap);
    const first = digestOfEngine(scratch);
    for (let i = 0; i < PROBE_MOVES; i++) {
      scratch.attemptPlayerMove(ORDERED_DIRECTIONS[i % ORDERED_DIRECTIONS.length]);
      for (let t = 0; t < PROBE_TICKS; t++) scratch.tick();
    }
    scratch.restoreState(snap);
    const second = digestOfEngine(scratch);
    if (first !== second) violations.push(`restoring one snapshot twice gave two states (${short(first)} then ${short(second)})`);
    if (canonicalStringify(snap) !== snapText) violations.push('using a snapshot changed it');
    if (roundTripExpected && first !== mainHash) violations.push(`capture then restore changed the state (${short(mainHash)} became ${short(first)})`);
    return violations;
  }
}

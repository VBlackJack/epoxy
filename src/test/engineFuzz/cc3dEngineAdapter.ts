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
import { Cc3dEngine } from '../../core/cc3d/Cc3dEngine';
import type { Cc3dSimulation, Cc3dSnapshot } from '../../core/cc3d/Cc3dSimulation';
import { MAX_TOOLS } from '../../core/cc3d/cc3dConstants';
import { displayItemId, displayShowsPanels, displayTerrainId } from '../../core/cc3d/display';
import type { CompiledLevel, Direction } from '../../core/types';
import { canonicalStringify } from './canonicalStringify';
import type { FuzzCapabilities, FuzzEngineAdapter, FuzzOp, OpSnapshot, UndoOracle, UndoVerdict } from './fuzzAdapter';

/** Length of the hash text kept in a message. */
const SHORT_HASH_LENGTH = 12;
/** The colours a key can have, as the player's key table names them. */
const KEY_COLORS = ['red', 'green', 'blue', 'yellow'] as const;

/** One undo stack entry of Cc3dEngine, read in place. */
interface EngineUndoEntry {
  state: Cc3dSnapshot;
  moveCount: number;
  timedMoveCount: number;
}

/** The engine's own bookkeeping, read in place: the oracle must see which snapshot objects the stack holds. */
interface Cc3dEngineInternals {
  sim: Cc3dSimulation | null;
  undoStack: EngineUndoEntry[];
  paused: boolean;
  terrainView: string[][];
  itemView: (string | null)[][];
  panelView: Map<number, readonly Direction[]>;
  hiddenLayerView: Set<number>;
}

function internalsOf(engine: Cc3dEngine): Cc3dEngineInternals {
  return engine as unknown as Cc3dEngineInternals;
}

function simOf(engine: Cc3dEngine): Cc3dSimulation {
  const sim = internalsOf(engine).sim;
  if (sim === null) throw new Error('no CC3D level is loaded');
  return sim;
}

/**
 * What the digest of a state covers: everything Cc3dSimulation.beginSnapshot stores (the scalars, the player, the mobs), the cells the
 * snapshot journals, and the two move histories the engine truncates on undo. It leaves out, each checked against the code:
 * - journal: the copy-on-write bookkeeping of the undo mechanism; null or a Map by construction, its cells are copies of `cells`.
 * - changed: the display dirty list; the engine empties it after every tick and every undo, and restoreSnapshot only appends to it.
 * - report: the TickReport, reassigned at the start of every tickOnce and read only by Cc3dEngine.tick in the same call.
 * - firedThisTick: reassigned at the start of every tickOnce, before any read (cc3dLasers.ts reads it only inside a tick).
 * - removals: only compared inside one tickOnce (removalsAtStart), never across ticks.
 * - occupancy, shots, beam: derived from mobs and cells (reindexMobs, updateBeams); restoreSnapshot rebuilds all three.
 * - devices: the index of device cells, built once by buildWorld and never written again.
 * - pending, held: the input, not the state; restoreSnapshot drops `pending` on purpose, `held` lives with the keyboard. The adapter
 *   sets them itself and puts them back around an undo (see undo()).
 * - blockedLatch, attempted: blockedLatch is snapshotted and restored, attempted is reset by an undo; they only decide whether the "blocked" sound plays (Cc3dSimulation.refuse), no rule
 *   reads them. The sound they gate is compared by the sound differential of checkOp instead of being hashed.
 */
function digestOfEngine(engine: Cc3dEngine): string {
  const sim = simOf(engine);
  const w = sim.world;
  const state = {
    tick: w.tick,
    steps: w.steps,
    fishRemaining: w.fishRemaining,
    complete: w.complete,
    nextUid: w.nextUid,
    rngState: w.rngState,
    playStart: w.playStart,
    randomForceCounter: w.randomForceCounter,
    player: w.player,
    mobs: w.mobs,
    cells: w.cells,
    moves: sim.moves,
    timedMoves: sim.timedMoves
  };
  return createHash('sha1').update(canonicalStringify(state)).digest('hex');
}

/** The start of a hash, for a message. */
function short(hash: string): string {
  return hash.slice(0, SHORT_HASH_LENGTH);
}

interface ShadowEntry {
  /** Hash of the state just before the tick that made the snapshot. */
  preHash: string;
  /** Serial of that tick. */
  serial: number;
}

/**
 * The undo model of Cc3dEngine, checked against the engine's own stack. Only a tick can push: when the player is at rest with an input
 * (pending or held), the tick takes a snapshot first and keeps it on the stack if the input started a step (report.tookInput and
 * report.startedStep), else discards it. The stack is capped at timing.maxUndoSnapshots (the oldest is shifted out). Undo pops the top
 * snapshot, restores it, and the world's journal becomes the journal of the new top (null when the stack is empty). Nothing is
 * undoable once the level is complete. The oracle keeps, per snapshot object, the hash that stood before the tick that made it.
 */
export class Cc3dUndoOracle implements UndoOracle {
  private readonly entries = new Map<unknown, ShadowEntry>();
  private stackBefore: unknown[] = [];
  private pre: ShadowEntry = { preHash: '', serial: 0 };
  private wantedStep = false;
  private canUndoBefore = false;
  private completeBefore = false;

  constructor(private readonly engine: Cc3dEngine) {}

  public reset(): void {
    this.entries.clear();
    this.stackBefore = [];
  }

  /** The condition under which Cc3dEngine.tick takes a snapshot: it is a copy of the guard in that method. */
  private wantsSnapshot(): boolean {
    const internals = internalsOf(this.engine);
    const sim = internals.sim;
    if (sim === null || internals.paused || !sim.world.player.alive || sim.world.complete) return false;
    return sim.world.player.remaining === 0 && (sim.pending !== null || sim.held !== null);
  }

  public beforeOp(op: FuzzOp, serial: number, hashBefore: string): void {
    this.stackBefore = [...internalsOf(this.engine).undoStack];
    this.pre = { preHash: hashBefore, serial };
    this.wantedStep = op.kind === 'tick' && this.wantsSnapshot();
  }

  public afterOp(op: FuzzOp, _serial: number): string[] {
    const violations: string[] = [];
    const internals = internalsOf(this.engine);
    const sim = simOf(this.engine);
    const cap = ConfigRegistry.getGame().timing.maxUndoSnapshots;
    const before = this.stackBefore;
    const now = internals.undoStack;
    // The new stack is the old one minus a prefix (the oldest, shifted out at the cap) plus what was pushed.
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
    const expectedPush = op.kind === 'tick' && this.wantedStep && sim.report.tookInput && sim.report.startedStep ? 1 : 0;
    if (added.length !== expectedPush) {
      violations.push(`the op pushed ${added.length} undo snapshot(s), the engine's own rule says ${expectedPush} (wanted a step ${this.wantedStep}, took input ${sim.report.tookInput}, started step ${sim.report.startedStep})`);
    }
    if (evicted > 0 && before.length < cap) violations.push(`the undo stack lost ${evicted} snapshot(s) below the cap (${before.length} of ${cap})`);
    if (evicted > added.length) violations.push(`the undo stack shrank by ${evicted - added.length} outside an undo`);
    if (now.length > cap) violations.push(`the undo stack holds ${now.length} snapshots, above the cap ${cap}`);
    for (const snap of added) this.entries.set(snap, { ...this.pre });
    violations.push(...this.checkJournalChain());
    return violations;
  }

  /** The world journals into the newest snapshot (null with an empty stack) and no kept snapshot still points at an older journal. */
  private checkJournalChain(): string[] {
    const violations: string[] = [];
    const internals = internalsOf(this.engine);
    const sim = simOf(this.engine);
    const stack = internals.undoStack;
    const top = stack[stack.length - 1];
    const expectedJournal = top === undefined ? null : top.state.journal;
    if (sim.world.journal !== expectedJournal) violations.push(`the world journals into ${sim.world.journal === null ? 'nothing' : 'another journal'}, not into the newest of the ${stack.length} kept snapshot(s)`);
    if (stack.some((entry) => entry.state.previous !== null)) violations.push('a kept snapshot still points at the journal before it');
    return violations;
  }

  public beforeUndo(): void {
    const internals = internalsOf(this.engine);
    this.stackBefore = [...internals.undoStack];
    this.canUndoBefore = this.engine.canUndo();
    this.completeBefore = this.engine.isLevelCompleted();
  }

  public afterUndo(ok: boolean, hashNow: string): UndoVerdict {
    const violations: string[] = [];
    const internals = internalsOf(this.engine);
    const before = this.stackBefore;
    const now = internals.undoStack;
    let expected: ShadowEntry | undefined;
    if (before.length === 0 || this.completeBefore) {
      if (ok) violations.push(this.completeBefore ? 'undo took something back after the level was won' : 'undo took something back from an empty stack');
    } else {
      expected = this.entries.get(before[before.length - 1]);
      if (!ok) violations.push(`undo refused with ${before.length} snapshot(s) on the stack`);
      if (now.length !== before.length - 1 || now.some((entry, i) => entry !== before[i])) violations.push('undo did not pop exactly the top snapshot');
      if (expected === undefined) violations.push('the undo stack holds a snapshot the oracle never saw pushed');
    }
    if (ok !== this.canUndoBefore) violations.push(`canUndo() was ${this.canUndoBefore} but undo() answered ${ok}`);
    if (ok && expected !== undefined && hashNow !== expected.preHash) {
      violations.push(`undo gave a state (${short(hashNow)}) other than the one before tick op ${expected.serial} (${short(expected.preHash)})`);
    }
    if (ok) violations.push(...this.checkJournalChain());
    return { violations, restoredSerial: ok ? expected?.serial : undefined };
  }
}

export interface Cc3dAdapterOptions {
  /** Lowers the undo cap (ConfigRegistry timing.maxUndoSnapshots) for the run, to exercise eviction; put back by dispose. */
  undoCap?: number;
}

/** The input state of the tick that took a snapshot, so an undo can put the keyboard back as it was for the replay. */
interface TickInput {
  held: Direction | null;
  pending: Direction | null;
}

/** The fuzz adapter of Cc3dEngine over one synthetic map. */
export class Cc3dFuzzAdapter implements FuzzEngineAdapter {
  public readonly engineName = 'Cc3dEngine';
  public readonly capabilities: FuzzCapabilities = { directions: ORDERED_DIRECTIONS, hold: true, drop: false, swap: false, cycle: false, undo: true };
  public readonly undoOracle: Cc3dUndoOracle;
  private readonly engine: Cc3dEngine;
  private readonly sounds: string[] = [];
  private readonly inputOfSnapshot = new WeakMap<object, TickInput>();
  /** What a tick sounded for a given state and input, to compare the next time the same state meets the same input. */
  private readonly soundOfTick = new Map<string, string>();
  private tickInput = '';
  private savedCap: number | undefined;
  private liveBeforeOp = true;
  private undoViolations: string[] = [];

  constructor(
    private readonly level: CompiledLevel,
    private readonly options: Cc3dAdapterOptions = {}
  ) {
    this.engine = new Cc3dEngine({ effect: (id) => this.sounds.push(id), step: () => undefined });
    this.undoOracle = new Cc3dUndoOracle(this.engine);
  }

  public load(seed: number): void {
    if (this.options.undoCap !== undefined) {
      const timing = ConfigRegistry.getGame().timing;
      this.savedCap ??= timing.maxUndoSnapshots;
      timing.maxUndoSnapshots = this.options.undoCap;
    }
    this.engine.loadLevel(this.level, seed);
    this.undoOracle.reset();
    this.sounds.length = 0;
    this.soundOfTick.clear();
    this.liveBeforeOp = true;
    this.undoViolations = [];
  }

  public dispose(): void {
    if (this.savedCap !== undefined) ConfigRegistry.getGame().timing.maxUndoSnapshots = this.savedCap;
    this.savedCap = undefined;
  }

  public tick(): void {
    const sim = simOf(this.engine);
    this.sounds.length = 0;
    const input: TickInput = { held: sim.held, pending: sim.pending };
    this.tickInput = `held=${input.held}|pending=${input.pending}`;
    this.engine.tick();
    const stack = internalsOf(this.engine).undoStack;
    const top = stack[stack.length - 1];
    if (top !== undefined && !this.inputOfSnapshot.has(top)) this.inputOfSnapshot.set(top, input);
  }

  /** A tap: the key goes down and up, so nothing stays held. */
  public move(dir: string): boolean {
    this.engine.holdPlayerDirection(null);
    return this.engine.attemptPlayerMove(dir as Direction);
  }

  /** A key pressed and kept down: the press, then the direction held for every tick that follows (the page does the same). */
  public hold(dirs: readonly string[]): boolean {
    const dir = dirs[0] as Direction;
    this.engine.holdPlayerDirection(dir);
    return this.engine.attemptPlayerMove(dir);
  }

  /**
   * The page lets go of the held direction before it undoes (main.ts), and the engine drops the pending press itself (restoreSnapshot).
   * To replay the undone inputs, the adapter then puts back the keyboard as it stood for the tick that took the snapshot: the engine's
   * own rule, that the press is gone, is checked on the way and reported by checkOp.
   */
  public undo(): boolean {
    const internals = internalsOf(this.engine);
    const top = internals.undoStack[internals.undoStack.length - 1];
    const input = top === undefined ? undefined : this.inputOfSnapshot.get(top);
    this.engine.holdPlayerDirection(null);
    const ok = this.engine.undo();
    this.undoViolations = [];
    if (ok) {
      const sim = simOf(this.engine);
      if (sim.pending !== null) this.undoViolations.push(`undo left the pending press ${sim.pending} in place`);
      if (input !== undefined) {
        this.engine.holdPlayerDirection(input.held);
        sim.pending = input.pending;
      }
    }
    return ok;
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
    const internals = internalsOf(engine);
    const sim = simOf(engine);
    const w = sim.world;
    const violations: string[] = [];
    const onBoard = (x: number, y: number): boolean => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < w.width && y < w.height;
    if (w.cells.length !== w.width * w.height) violations.push(`the grid holds ${w.cells.length} cells, not ${w.width}x${w.height}`);
    const seen = new Set<number>();
    for (const mob of w.mobs) {
      if (seen.has(mob.uid)) violations.push(`two live mobs share id ${mob.uid} (${mob.kind})`);
      seen.add(mob.uid);
      if (mob.uid >= w.nextUid) violations.push(`mob ${mob.uid} ${mob.kind} is not below the next id ${w.nextUid}`);
      if (!onBoard(mob.x, mob.y)) violations.push(`mob ${mob.uid} ${mob.kind} is off the board at ${mob.x},${mob.y}`);
      if (!Number.isInteger(mob.remaining) || mob.remaining < 0) violations.push(`mob ${mob.uid} ${mob.kind} has ${mob.remaining} half ticks left in its step`);
    }
    const player = w.player;
    if (!onBoard(player.x, player.y)) violations.push(`the player is off the board at ${player.x},${player.y}`);
    if (!Number.isInteger(player.remaining) || player.remaining < 0 || player.remaining > player.duration) violations.push(`the player has ${player.remaining} of ${player.duration} half ticks left in its step`);
    for (const color of KEY_COLORS) {
      const count = player.keys[color];
      if (!Number.isInteger(count) || count < 0) violations.push(`the player holds ${count} ${color} key(s)`);
    }
    if (player.tools.length > MAX_TOOLS) violations.push(`the player holds ${player.tools.length} tools, above ${MAX_TOOLS}`);
    if (player.alive !== (player.deathKey === null)) violations.push(`the player is ${player.alive ? 'alive' : 'dead'} with death key ${player.deathKey}`);
    if (!Number.isInteger(w.tick) || w.tick < 0) violations.push(`tick counter is ${w.tick}`);
    if (w.playStart < -1 || w.playStart > w.tick) violations.push(`play started at ${w.playStart}, tick is ${w.tick}`);
    if (!Number.isInteger(w.steps) || w.steps < 0) violations.push(`step count is ${w.steps}`);
    if (w.steps !== sim.moves.length || w.steps !== sim.timedMoves.length) violations.push(`${w.steps} steps but ${sim.moves.length} moves and ${sim.timedMoves.length} timed moves recorded`);
    if (!Number.isInteger(w.fishRemaining)) violations.push(`fish remaining is ${w.fishRemaining}`);
    if (engine.getChipsRemaining() < 0) violations.push(`chips remaining is ${engine.getChipsRemaining()}`);
    if (!Number.isFinite(engine.getTotalScore())) violations.push(`total score is ${engine.getTotalScore()}`);
    for (const [key, mob] of w.occupancy) {
      if (!w.mobs.includes(mob)) violations.push(`the occupancy map holds mob ${mob.uid} that is not in the world`);
      else if (key !== mob.y * w.width + mob.x) violations.push(`the occupancy map holds mob ${mob.uid} at ${key}, it stands at ${mob.x},${mob.y}`);
    }
    if (w.shots.length !== w.mobs.filter((mob) => mob.kind === 'shot').length || w.shots.some((shot) => !w.mobs.includes(shot))) violations.push('the list of shots in flight is not the shots of the mob list');
    violations.push(...this.viewViolations(internals, w.width, w.height));
    return violations;
  }

  /** The views the page draws from must show the cells as they are, after a tick and after an undo. */
  private viewViolations(internals: Cc3dEngineInternals, width: number, height: number): string[] {
    const violations: string[] = [];
    const w = simOf(this.engine).world;
    for (let index = 0; index < w.cells.length; index++) {
      const x = index % width;
      const y = Math.floor(index / width);
      const cell = w.cells[index];
      if (internals.terrainView[y]?.[x] !== displayTerrainId(cell)) violations.push(`the terrain view of ${x},${y} shows ${internals.terrainView[y]?.[x]}, the cell is ${displayTerrainId(cell)}`);
      if (internals.itemView[y]?.[x] !== displayItemId(cell.item)) violations.push(`the item view of ${x},${y} shows ${internals.itemView[y]?.[x]}, the cell holds ${displayItemId(cell.item)}`);
      const showsPanels = cell.panels.length > 0 && !displayShowsPanels(cell);
      if (internals.panelView.has(index) !== showsPanels) violations.push(`the panel view of ${x},${y} disagrees with the cell`);
      if (internals.hiddenLayerView.has(index) !== cell.terrain.length > 1) violations.push(`the hidden layer view of ${x},${y} disagrees with the cell`);
      if (violations.length > 0) break;
    }
    if (internals.terrainView.length !== height) violations.push(`the terrain view has ${internals.terrainView.length} rows, not ${height}`);
    return violations;
  }

  public checkOp(op: FuzzOp, before: OpSnapshot, after: OpSnapshot): string[] {
    const violations: string[] = [];
    const alive = simOf(this.engine).world.player.alive;
    const wasLive = this.liveBeforeOp && !before.won;
    const delta = after.ticks - before.ticks;
    if (op.kind === 'tick') {
      if (!wasLive) {
        if (delta !== 0 || after.hash !== before.hash) violations.push('a tick changed the state of a dead or won player');
      } else if (delta !== 1) {
        violations.push(`an effective tick moved the tick counter by ${delta}`);
      }
      violations.push(...this.soundDifferential(`${before.hash}|${this.tickInput}`));
    } else if (op.kind === 'undo') {
      if (delta > 0) violations.push(`undo raised the tick counter by ${delta}`);
      violations.push(...this.undoViolations);
    } else if (delta !== 0) {
      violations.push(`an input (${op.kind}) moved the tick counter by ${delta}`);
    }
    this.liveBeforeOp = alive;
    return violations;
  }

  /**
   * The same state met with the same input must sound the same. The hash leaves out blockedLatch and attempted, which only gate
   * the "blocked" sound, so this is where a latch that an undo leaves stale would show: the replay of a tick sounds
   * another bump than the first time.
   */
  private soundDifferential(key: string): string[] {
    const heard = this.sounds.join(',');
    const known = this.soundOfTick.get(key);
    if (known === undefined) {
      this.soundOfTick.set(key, heard);
      return [];
    }
    if (known === heard) return [];
    return [`the same state and the same input sounded [${known}] the first time and [${heard}] now (a bump latch the undo did not restore)`];
  }
}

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

/** One input of a fuzz walk. Waits are a run of single ticks, so a shrunk input can keep exactly the ticks that matter. */
export type FuzzOp =
  | { kind: 'move'; dir: string }
  | { kind: 'hold'; dirs: readonly string[] }
  | { kind: 'tick' }
  | { kind: 'drop' }
  | { kind: 'swap' }
  | { kind: 'cycle' }
  | { kind: 'undo' };

/** What an engine adapter can do, so the input generator offers only inputs the engine has. */
export interface FuzzCapabilities {
  /** The direction names a move may take. */
  directions: readonly string[];
  /** Two direction keys held at once. */
  hold: boolean;
  /** Putting down a held item. */
  drop: boolean;
  /** Passing control to the next player. */
  swap: boolean;
  /** Cycling the held tools. */
  cycle: boolean;
  /** Undo of the last input. */
  undo: boolean;
}

/** What the undo oracle learned from one undo. */
export interface UndoVerdict {
  /** Mismatches between the state undo restored and the state the oracle expected. */
  violations: string[];
  /** Serial of the op whose input the undo took back first (every op from it on is undone); absent when nothing was undone. */
  restoredSerial?: number;
}

/**
 * The engine's undo model, kept next to the engine because how undo works (a stack of snapshots, a deferred snapshot per tick, a
 * cap) is engine specific. The runner calls it around every op; the hash it is handed is the engine's state hash at that moment.
 */
export interface UndoOracle {
  /** Before an input or tick op; `hashBefore` is the state hash just before it. */
  beforeOp(op: FuzzOp, serial: number, hashBefore: string): void;
  /** After an input or tick op; returns violations of the undo bookkeeping (a push count out of range, a stack that shrank). */
  afterOp(op: FuzzOp, serial: number): string[];
  /** Before an undo op. */
  beforeUndo(): void;
  /** After an undo op, with the state hash now and whether the engine said it undid something. */
  afterUndo(ok: boolean, hashNow: string): UndoVerdict;
}

/** What checkOp sees of the engine before and after an op. */
export interface OpSnapshot {
  hash: string;
  ticks: number;
  won: boolean;
}

/** The state of one engine on one level, as the shared fuzz runner drives it. Every method calls the engine directly. */
export interface FuzzEngineAdapter {
  /** Name shown in a failure message. */
  readonly engineName: string;
  readonly capabilities: FuzzCapabilities;
  /** Loads the level and seeds the engine; a second call restarts. */
  load(seed: number): void;
  /** Runs one tick. */
  tick(): void;
  /** One move; whether it was accepted. */
  move(dir: string): boolean;
  /** Two keys held at once; whether the move was accepted. */
  hold?(dirs: readonly string[]): boolean;
  /** Puts down a held item; false when nothing was put down. */
  drop?(): boolean;
  /** Passes control to the next player; false when refused. */
  swap?(): boolean;
  /** Cycles the held tools; false when refused. */
  cycle?(): boolean;
  /** One undo; whether something was undone. */
  undo?(): boolean;
  /** Copies the whole state, for the capture/restore probe. */
  capture?(): unknown;
  /** Puts back a copy made by capture. */
  restore?(snapshot: unknown): void;
  /** A digest of the whole state, equal for equal states whatever the insertion order of its parts. */
  hash(): string;
  /** Violations of the state rules (duplicate ids, positions off the board, negative counts). Empty when the state is sound. */
  invariants(): string[];
  /** True once the level is won: the one terminal state. */
  isWon(): boolean;
  /** Ticks the engine counts as elapsed. */
  tickCount(): number;
  /** Undo bookkeeping oracle; absent on an engine without undo. */
  readonly undoOracle?: UndoOracle;
  /** Rules of one op that only the engine knows (the tick counter, a dead player's tick); returns violations. */
  checkOp?(op: FuzzOp, before: OpSnapshot, after: OpSnapshot): string[];
  /** A state probe run on the side now and then (restoring one snapshot twice); returns violations. */
  probe?(): string[];
  /** Puts back whatever the adapter changed outside the engine (a lowered undo cap). */
  dispose?(): void;
}

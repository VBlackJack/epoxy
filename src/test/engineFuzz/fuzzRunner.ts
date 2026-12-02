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

import type { FuzzEngineAdapter, FuzzOp, OpSnapshot } from './fuzzAdapter';
import { describeOps, generateOps, levelSeed } from './fuzzInputs';

/** What went wrong: an engine throw, a broken state rule, an undo that did not restore, a won level that is not final, a replay that differs, two runs that differ. */
export type FuzzFailureKind = 'throw' | 'invariant' | 'op-rule' | 'undo' | 'terminal' | 'redo' | 'determinism' | 'probe';

export interface FuzzFailure {
  kind: FuzzFailureKind;
  /** Index, in the walk, of the input that was running. */
  step: number;
  detail: string;
}

export interface FuzzStats {
  /** Inputs played, replays included. */
  ops: number;
  /** Undos that took something back. */
  undos: number;
  /** Replays of undone inputs compared with the original run. */
  replays: number;
  /** Side probes run. */
  probes: number;
  /** Inputs the walk did not reach because the level was won. */
  stoppedByWin: boolean;
}

export interface ExecuteResult {
  failure?: FuzzFailure;
  /** The state hash after load, then after every input played, replays included. */
  hashes: string[];
  /** For each hash, the walk step it was taken at. */
  hashSteps: number[];
  stats: FuzzStats;
}

export interface FuzzRunOptions {
  /** Longest tail of undone inputs the redo differential replays. */
  redoMaxOps: number;
  /** A side probe runs after every this many inputs. */
  probeEvery: number;
}

export const DEFAULT_RUN_OPTIONS: FuzzRunOptions = { redoMaxOps: 48, probeEvery: 40 };
/** Runs of the failing walk one shrink may spend. */
export const DEFAULT_MAX_SHRINK_RUNS = 400;
/** Lines of an engine stack kept in a failure detail. */
const STACK_LINES_KEPT = 4;
/** Violations of one input listed in a detail. */
const VIOLATIONS_SHOWN = 4;

interface EffectiveOp {
  serial: number;
  op: FuzzOp;
  hashAfter: string;
}

function describeThrown(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const stack = (error.stack ?? '').split('\n').slice(1, 1 + STACK_LINES_KEPT).map((line) => line.trim());
  return `${error.name}: ${error.message} at ${stack.join(' <- ')}`;
}

function listViolations(violations: readonly string[]): string {
  const shown = violations.slice(0, VIOLATIONS_SHOWN).join('; ');
  return violations.length > VIOLATIONS_SHOWN ? `${shown}; (+${violations.length - VIOLATIONS_SHOWN} more)` : shown;
}

/**
 * Plays one walk on a fresh adapter and checks, at every input: nothing throws, the state rules hold, the engine's own rules for the
 * input hold, the undo took back exactly what the oracle expects, and the inputs an undo took back replay to the same hashes. A won
 * level must be final. Returns at the first failure.
 */
export function executeOps(adapter: FuzzEngineAdapter, ops: readonly FuzzOp[], engineSeed: number, options: FuzzRunOptions = DEFAULT_RUN_OPTIONS): ExecuteResult {
  const hashes: string[] = [];
  const hashSteps: number[] = [];
  const stats: FuzzStats = { ops: 0, undos: 0, replays: 0, probes: 0, stoppedByWin: false };
  let failure: FuzzFailure | undefined;
  let step = 0;
  let current = '';
  let serial = 0;
  const effective: EffectiveOp[] = [];
  const oracle = adapter.undoOracle;

  const fail = (kind: FuzzFailureKind, detail: string): void => {
    failure ??= { kind, step, detail };
  };
  const record = (): void => {
    hashes.push(current);
    hashSteps.push(step);
  };
  const snapshotOf = (): OpSnapshot => ({ hash: current, ticks: adapter.tickCount(), won: adapter.isWon() });

  /** Plays one op and checks it; false once a failure was recorded. */
  const play = (op: FuzzOp): boolean => {
    const before = snapshotOf();
    const opSerial = ++serial;
    stats.ops++;
    let restoredSerial: number | undefined;
    try {
      if (op.kind === 'undo') {
        oracle?.beforeUndo();
        const ok = adapter.undo?.() ?? false;
        current = adapter.hash();
        const verdict = oracle?.afterUndo(ok, current);
        if (verdict !== undefined && verdict.violations.length > 0) {
          fail('undo', listViolations(verdict.violations));
          return false;
        }
        if (ok) {
          stats.undos++;
          restoredSerial = verdict?.restoredSerial;
        }
      } else {
        oracle?.beforeOp(op, opSerial, current);
        if (op.kind === 'tick') adapter.tick();
        else if (op.kind === 'move') adapter.move(op.dir);
        else if (op.kind === 'hold') adapter.hold?.(op.dirs);
        else if (op.kind === 'drop') adapter.drop?.();
        else if (op.kind === 'swap') adapter.swap?.();
        else adapter.cycle?.();
        current = adapter.hash();
        const bookkeeping = oracle?.afterOp(op, opSerial) ?? [];
        if (bookkeeping.length > 0) {
          fail('undo', listViolations(bookkeeping));
          return false;
        }
      }
      const broken = adapter.invariants();
      if (broken.length > 0) {
        fail('invariant', listViolations(broken));
        return false;
      }
      const ruleViolations = adapter.checkOp?.(op, before, snapshotOf()) ?? [];
      if (ruleViolations.length > 0) {
        fail('op-rule', listViolations(ruleViolations));
        return false;
      }
    } catch (error) {
      fail('throw', `${describeOps([op])}: ${describeThrown(error)}`);
      return false;
    }
    record();
    if (op.kind !== 'undo') {
      effective.push({ serial: opSerial, op, hashAfter: current });
      return true;
    }
    if (restoredSerial === undefined) return true;
    return redoDifferential(restoredSerial);
  };

  /** After an undo that took back every input from `restoredSerial` on: playing those inputs again must give the hashes they gave the first time. */
  const redoDifferential = (restoredSerial: number): boolean => {
    const at = effective.findIndex((entry) => entry.serial === restoredSerial);
    if (at < 0) {
      fail('undo', `undo restored the state before op ${restoredSerial}, which is not an op still in force`);
      return false;
    }
    const undone = effective.splice(at);
    if (undone.length > options.redoMaxOps) return true;
    for (const entry of undone) {
      if (!play(entry.op)) return false;
      if (current !== entry.hashAfter) {
        fail('redo', `replaying ${describeOps(undone.map((e) => e.op))} after an undo gave another state at ${describeOps([entry.op])} (hash ${current.slice(0, 12)}, first time ${entry.hashAfter.slice(0, 12)})`);
        return false;
      }
    }
    stats.replays++;
    return true;
  };

  /** A won level is final: undo, a tick and a move leave the state as it was. */
  const checkTerminal = (): boolean => {
    const hash = current;
    try {
      if (adapter.undo !== undefined && adapter.undo()) {
        fail('terminal', 'undo took something back after the level was won');
        return false;
      }
      adapter.tick();
      const dir = adapter.capabilities.directions[0];
      adapter.move(dir);
      adapter.hold?.([dir]);
      adapter.drop?.();
      adapter.swap?.();
      adapter.cycle?.();
      if (adapter.hash() !== hash) {
        fail('terminal', 'a tick, an input or an undo changed the state after the level was won');
        return false;
      }
    } catch (error) {
      fail('throw', `after the win: ${describeThrown(error)}`);
      return false;
    }
    return true;
  };

  try {
    adapter.load(engineSeed);
    current = adapter.hash();
    record();
    const broken = adapter.invariants();
    if (broken.length > 0) fail('invariant', `after load: ${listViolations(broken)}`);
  } catch (error) {
    fail('throw', `load: ${describeThrown(error)}`);
  }

  for (step = 0; step < ops.length && failure === undefined; step++) {
    if (!play(ops[step])) break;
    if (adapter.isWon()) {
      stats.stoppedByWin = true;
      checkTerminal();
      break;
    }
    if (adapter.probe !== undefined && (step + 1) % options.probeEvery === 0) {
      stats.probes++;
      try {
        const violations = adapter.probe();
        if (violations.length > 0) fail('probe', listViolations(violations));
      } catch (error) {
        fail('throw', `probe: ${describeThrown(error)}`);
      }
    }
  }
  return { failure, hashes, hashSteps, stats };
}

/** The ddmin of Zeller and Hildebrandt over a list of inputs: the smallest sublist found (by removing chunks) for which `fails` still holds. */
export function shrinkOps<T>(ops: readonly T[], fails: (candidate: readonly T[]) => boolean, maxRuns: number): T[] {
  let current = [...ops];
  let granularity = 2;
  let runs = 0;
  while (current.length >= 2 && runs < maxRuns) {
    const chunk = Math.ceil(current.length / granularity);
    let reduced = false;
    for (let start = 0; start < current.length && runs < maxRuns; start += chunk) {
      const complement = [...current.slice(0, start), ...current.slice(start + chunk)];
      if (complement.length === 0) continue;
      runs++;
      if (fails(complement)) {
        current = complement;
        granularity = Math.max(granularity - 1, 2);
        reduced = true;
        break;
      }
    }
    if (!reduced) {
      if (granularity >= current.length) break;
      granularity = Math.min(granularity * 2, current.length);
    }
  }
  return current;
}

export interface FuzzConfig {
  /** The fuzz seed; the walk of a level is drawn from this seed and the level id together. */
  seed: number | string;
  /** Inputs of the walk. */
  steps: number;
  run?: FuzzRunOptions;
  maxShrinkRuns?: number;
}

export interface FuzzOutcome {
  /** Set when the walk failed; the message names the engine, level, seed, step and the shrunk inputs. */
  message?: string;
  failure?: FuzzFailure;
  /** The shrunk failing inputs. */
  minimalOps?: FuzzOp[];
  stats: FuzzStats;
}

export type AdapterFactory = () => FuzzEngineAdapter;

function playFresh(create: AdapterFactory, ops: readonly FuzzOp[], engineSeed: number, options: FuzzRunOptions): ExecuteResult {
  const adapter = create();
  try {
    return executeOps(adapter, ops, engineSeed, options);
  } finally {
    adapter.dispose?.();
  }
}

/** A violation text with the hashes and op serials cut out, so a shrunk run that breaks the same rule reads the same. */
export function violationShape(detail: string): string {
  const first = detail.split('; ')[0];
  return first.replace(/\b[0-9a-f]{12}\b/g, '#').replace(/\bop \d+/g, 'op N').replace(/\d+/g, 'N');
}

/** Whether a failure is the one being shrunk: the same kind, and the same first violation once hashes and counts are cut out. */
function sameFailure(candidate: FuzzFailure | undefined, original: FuzzFailure): boolean {
  return candidate !== undefined && candidate.kind === original.kind && violationShape(candidate.detail) === violationShape(original.detail);
}

/** The first position where two runs of the same inputs differ, or -1. */
function firstDivergence(a: ExecuteResult, b: ExecuteResult): number {
  const length = Math.max(a.hashes.length, b.hashes.length);
  for (let i = 0; i < length; i++) if (a.hashes[i] !== b.hashes[i]) return i;
  return -1;
}

/** Fails when two runs of the same inputs on fresh engines give different hash sequences (or one of them fails). */
function determinismFailure(create: AdapterFactory, ops: readonly FuzzOp[], engineSeed: number, options: FuzzRunOptions): FuzzFailure | undefined {
  const first = playFresh(create, ops, engineSeed, options);
  if (first.failure !== undefined) return undefined;
  const second = playFresh(create, ops, engineSeed, options);
  const at = firstDivergence(first, second);
  if (at < 0) return undefined;
  const step = first.hashSteps[at] ?? second.hashSteps[at] ?? 0;
  return { kind: 'determinism', step, detail: `two runs of the same inputs diverge at hash #${at} (${first.hashes[at]?.slice(0, 12)} vs ${second.hashes[at]?.slice(0, 12)})` };
}

/**
 * Fuzzes one level: plays the walk, and when it fails (or two runs of it differ) shrinks the inputs and reports the engine, level, seed,
 * step and the smallest failing list found.
 */
export function fuzzLevel(create: AdapterFactory, levelId: string, config: FuzzConfig): FuzzOutcome {
  const options = config.run ?? DEFAULT_RUN_OPTIONS;
  const maxShrinkRuns = config.maxShrinkRuns ?? DEFAULT_MAX_SHRINK_RUNS;
  const probe = create();
  const engineName = probe.engineName;
  const capabilities = probe.capabilities;
  probe.dispose?.();
  const ops = generateOps(config.seed, levelId, capabilities, config.steps);
  const engineSeed = levelSeed(config.seed, levelId);

  const first = playFresh(create, ops, engineSeed, options);
  let failure = first.failure ?? determinismFailure(create, ops, engineSeed, options);
  if (failure === undefined) return { stats: first.stats };

  const kind = failure.kind;
  const original = failure;
  const failsWith = (candidate: readonly FuzzOp[]): boolean =>
    kind === 'determinism'
      ? determinismFailure(create, candidate, engineSeed, options) !== undefined
      : sameFailure(playFresh(create, candidate, engineSeed, options).failure, original);
  const prefix = ops.slice(0, failure.step + 1);
  const minimalOps = shrinkOps(prefix, failsWith, maxShrinkRuns);
  const rerun = kind === 'determinism' ? determinismFailure(create, minimalOps, engineSeed, options) : playFresh(create, minimalOps, engineSeed, options).failure;
  failure = rerun ?? failure;
  const message =
    `engineFuzz failure: engine=${engineName} level=${levelId} seed=${config.seed} step=${failure.step} (of ${ops.length}) kind=${failure.kind}\n` +
    `${failure.detail}\n` +
    `minimal inputs (${minimalOps.length}, from a prefix of ${prefix.length}): ${describeOps(minimalOps)}`;
  return { message, failure, minimalOps, stats: first.stats };
}

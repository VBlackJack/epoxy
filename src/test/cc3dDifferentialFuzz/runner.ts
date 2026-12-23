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

import { MAX_SETTLE_TICKS, DifferentialPair, type CompareOptions } from '../../core/cc3d/cc3dToEpoxyDifferential';
import { convertCc3dLevel, type ConversionReport } from '../../core/cc3d/cc3dToEpoxy';
import { STEP_TICKS } from '../../core/cc3d/cc3dConstants';
import { forcedMoveOf } from '../../core/cc3d/cc3dTerrainRules';
import { validateCc3dLevel } from '../../core/cc3d/cc3dValidator';
import type { World } from '../../core/cc3d/cc3dWorld';
import { ConfigRegistry } from '../../config/ConfigRegistry';
import { SeededRandom } from '../../core/Random';
import type { CompiledLevel, Direction } from '../../core/types';
import { fuzzMoves, generateFuzzMap, type FuzzFamily } from './generator';

/**
 * Plays one CC3D level and its conversion with the same presses. Play starts as in the game, at the player's first
 * accepted step: the leading presses that both engines refuse, with the same result, are dropped. What moves before that
 * step is looked for apart, over a few idle ticks (`earlyStart`). The facing of the bots is compared apart
 * too (`facingDrift`): it is recorded and the run goes on. The three ways:
 *
 * - `plain`: each engine settles on its own after a press, then the player, the level state, the inventory and the terrain
 *   are compared (no entities, no item grid besides the bombs);
 * - `settle`: the same, with the blocks, monsters, shots and items;
 *   In both, an engine that takes more ticks than the other to settle shifts its monsters and bots against the presses:
 *   the first such move is recorded as `clockDrift`, and a mismatch after it may only follow from it.
 * - `lockstep`: both engines tick together and everything is compared after every tick. A press goes to both engines
 *   before the same tick. An engine is ready when the player lives, the level runs, his step is over and no forced step
 *   that overrides input (ice, pad exit; a force floor allows a side step) is pending. A move is pressed as soon as both
 *   are ready; one ready without the other is itself a mismatch, so waiting never hides a difference of pace. Nothing is
 *   compared between a press and the tick, where Epoxy has already moved the logical cell and CC3D has not.
 *   Epoxy ends a level when the player's last step starts (exit, water, fire, slime, bomb), CC3D when it ends. When the
 *   other engine reaches the same end within a step, that known difference is reported as its own kind, `end_tick`; any
 *   other early death stays an `alive` mismatch.
 *   Both engines take keys and tools as the step onto them starts. A pickup that one engine has and the other not yet is
 *   still left out, with the keys and the tools, until the player rests, and the run is marked `earlyPickup`: the
 *   expected count of such runs is 0.
 * - `midstep`: as `lockstep`, but the next move is also pressed one to three ticks after the last press while a step is
 *   still under way. The CC3D engine keeps that press until the step ends; Epoxy is handed it at the tick where CC3D uses
 *   it, so its own keeping of a press is not exercised here (cc3dEvidenceKeptPress.test.ts does). Not in the blocking
 *   list of a comparison.
 */

export type FuzzMode = 'plain' | 'settle' | 'lockstep' | 'midstep';
export const FUZZ_MODES: readonly FuzzMode[] = ['plain', 'settle', 'lockstep', 'midstep'];
/** The modes of the base set; its stored baselines hold these. The families are also played in `midstep`. */
export const BASE_MODES: readonly FuzzMode[] = ['plain', 'settle', 'lockstep'];
/** A press under way comes this many ticks after the last one at most. */
const MIDSTEP_SPREAD_TICKS = 3;
export const DEFAULT_FUZZ_MOVES = 300;

const DETAIL_LIMIT = 300;
/** Ticks without input played to see whether something acts before the player's first step: four normal steps. */
const IDLE_TICKS = 4 * STEP_TICKS.normal;
/** `lateStartOf`: the longest wait before the first press, and the ticks played from the first accepted one. */
const LATE_START_WAIT_TICKS = 3 * STEP_TICKS.normal;
const LATE_START_PLAY_TICKS = 4 * STEP_TICKS.normal;
const LATE_START_SALT = 'cc3d-fuzz-wait';
const EPOXY_SEPARATOR = ' epoxy ';
export const END_TICK_KIND = 'end_tick';
/** The ends Epoxy settles at the start of the last step: reaching the exit, and the deaths of the cell entered. */
const STEP_START_ENDS: ReadonlySet<string> = new Set([
  'exit',
  'hud.messages.death_water',
  'hud.messages.death_fire',
  'hud.messages.death_slime',
  'hud.messages.death_bomb'
]);

export interface FuzzMismatch {
  /** The tick (lockstep) or the number of the move (plain and settle); 0 is the level as loaded. */
  at: number;
  kind: string;
  detail: string;
}

export interface ModeResult {
  mismatch: FuzzMismatch | null;
  /** Presses played, the dropped leading ones not counted. */
  presses: number;
  /** The first tick (lockstep) or move at which a bot faced another way in the two engines. */
  facingDrift?: number;
  /** Why the run stopped before its last move with no mismatch. */
  stop?: 'ended' | 'looping' | 'monster_timing';
  /** Lockstep: Epoxy took a key or a tool before the step onto it had ended (see the modes above). */
  earlyPickup?: true;
  /** Plain and settle: the first move after which the two engines had not run the same number of ticks. */
  clockDrift?: number;
}

/** What a replay is told after each frame: a tick (lockstep) or a settled move. */
export interface FuzzFrame {
  at: number;
  pair: DifferentialPair;
  /** The direction pressed just before this frame was reached. */
  pressed: Direction | null;
}

export interface RunOptions {
  onFrame?: (frame: FuzzFrame) => void;
  /** Frames played on after the first mismatch, for a replay. */
  framesAfterMismatch?: number;
  /** Told what an engine threw. */
  onError?: (error: unknown) => void;
}

/** Shortens an `cc3d A B C epoxy D E F` entity list to what only one side holds. */
function onlyDifferences(detail: string): string {
  const cut = detail.indexOf(EPOXY_SEPARATOR);
  if (cut < 0) return detail;
  const left = detail.slice(0, cut).split(' ');
  const prefix = left.shift() === 'shots' ? `shots ${left.shift() ?? ''}` : 'cc3d';
  const right = detail.slice(cut + EPOXY_SEPARATOR.length).split(' ');
  const without = (from: string[], taken: string[]): string[] => {
    const rest = [...taken];
    return from.filter((item) => {
      const found = rest.indexOf(item);
      if (found >= 0) rest.splice(found, 1);
      return found < 0;
    });
  };
  return `${prefix.trim()} only: ${without(left, right).join(' ')} | epoxy only: ${without(right, left).join(' ')}`;
}

function mismatchAt(at: number, kind: string, detail: string): FuzzMismatch {
  const short = kind === 'entities' ? onlyDifferences(detail) : detail;
  return { at, kind, detail: short.slice(0, DETAIL_LIMIT) };
}

/** True when the CC3D player can make a move of his own at the next tick. */
export function cc3dReady(pair: DifferentialPair): boolean {
  const player = pair.rig.player;
  if (!player.alive || pair.rig.engine.isLevelCompleted() || player.moveCooldown !== 0) return false;
  const sim = (pair.rig.engine as unknown as { sim: { world: World } }).sim;
  const forced = forcedMoveOf(sim.world, sim.world.player);
  return forced === null || forced.source === 'force';
}

/** True when the Epoxy player can make a move of his own now. */
export function epoxyReady(pair: DifferentialPair): boolean {
  const player = pair.epoxy.getPlayer();
  const sliding = player.isSliding && (player.slideCooldown > 0 || ConfigRegistry.getTile(pair.epoxy.getTerrain()[player.y][player.x]).slideType === 'ice');
  return (
    player.alive &&
    !pair.epoxy.isLevelCompleted() &&
    player.moveCooldown === 0 &&
    !sliding &&
    player.teleportExit === undefined &&
    player.cc3dArrival === undefined
  );
}

function readinessDetail(pair: DifferentialPair): string {
  const a = pair.rig.player;
  const b = pair.epoxy.getPlayer();
  return (
    `cc3d ready ${cc3dReady(pair)} (cooldown ${a.moveCooldown}) epoxy ready ${epoxyReady(pair)} ` +
    `(cooldown ${b.moveCooldown} slide ${b.isSliding}/${b.slideCooldown} arrival ${b.cc3dArrival !== undefined} pad ${b.teleportExit ?? '-'})`
  );
}

function runSettled(pair: DifferentialPair, moves: readonly Direction[], options: CompareOptions, run: RunOptions): ModeResult {
  run.onFrame?.({ at: 0, pair, pressed: null });
  let first: FuzzMismatch | null = null;
  const initial = pair.compare(options);
  if (initial) first = mismatchAt(0, initial.field, initial.detail);
  let after = run.framesAfterMismatch ?? 0;
  let clockDrift: number | undefined;
  let facingDrift: number | undefined;
  let presses = 0;
  const result = (mismatch: FuzzMismatch | null, stop?: ModeResult['stop']): ModeResult => ({
    mismatch,
    presses,
    ...(stop ? { stop } : {}),
    ...(clockDrift === undefined ? {} : { clockDrift }),
    ...(facingDrift === undefined ? {} : { facingDrift })
  });
  for (const dir of moves) {
    if (first && after-- <= 0) break;
    if (pair.ended) return first ? result(first) : result(null, 'ended');
    pair.step(dir);
    presses += 1;
    if (!first && facingDrift === undefined && !pair.ended && pair.facingDifference() !== null) facingDrift = pair.moves;
    // A level that has ended stops its own clock at the engine's own moment (see `end_tick`), so that is not a drift.
    if (!first && clockDrift === undefined && !pair.ended && pair.rig.engine.getTick() !== pair.epoxy.getTick()) clockDrift = pair.moves;
    run.onFrame?.({ at: pair.moves, pair, pressed: dir });
    const found = pair.compare(options);
    if (first) continue;
    if (found) first = mismatchAt(pair.moves, found.field, found.detail);
    else if (pair.looping) return result(null, 'looping');
    else if (pair.monsterTiming) return result(null, 'monster_timing');
  }
  return result(first);
}

function runLockstep(pair: DifferentialPair, moves: readonly Direction[], options: CompareOptions, run: RunOptions, midstep: boolean): ModeResult {
  let tick = 0;
  let pressed = 0;
  let waited = 0;
  let first: FuzzMismatch | null = null;
  let after = run.framesAfterMismatch ?? 0;
  const ends = (): { cc3d: boolean; epoxy: boolean } => ({
    cc3d: !pair.rig.player.alive || pair.rig.engine.isLevelCompleted(),
    epoxy: !pair.epoxy.getPlayer().alive || pair.epoxy.isLevelCompleted()
  });
  let earlyPickup = false;
  let facingDrift: number | undefined;
  /** The press made under way that CC3D keeps and Epoxy has not been given yet. */
  let held: Direction | null = null;
  /** The cell of a step under way onto an item Epoxy has taken and CC3D has not, or undefined. */
  const pickupUnderway = (): { x: number; y: number } | undefined => {
    const player = pair.rig.player;
    if (!player.alive || player.moveCooldown === 0) return undefined;
    const { x, y } = player;
    return pair.rig.engine.getItems()[y][x] !== null && pair.epoxy.getItems()[y][x] === null ? { x, y } : undefined;
  };
  const difference = (): FuzzMismatch | null => {
    let found = pair.compare(options);
    const pickup = found && ['keys', 'tools', 'items'].includes(found.field) ? pickupUnderway() : undefined;
    if (pickup) {
      found = pair.compare({ ...options, pickupUnderway: pickup });
      earlyPickup = true;
    }
    if (found) return mismatchAt(tick, found.field, found.detail);
    if (!pair.monsterTiming) return null;
    // Tick by tick, a death that one engine has and the other has not yet is a difference.
    pair.monsterTiming = false;
    return mismatchAt(tick, 'alive', `cc3d ${pair.rig.player.alive} epoxy ${pair.epoxy.getPlayer().alive} (monster)`);
  };
  /**
   * A first difference where one engine alone has ended the level: the other is given what was left of the CC3D
   * player's step to reach the same end.
   */
  let early: { found: FuzzMismatch; epoxyFirst: boolean; allowed: number } | null = null;
  const check = (): void => {
    if (first) return;
    if (facingDrift === undefined && !pair.ended && pair.facingDifference() !== null) facingDrift = tick;
    if (!early) {
      const found = difference();
      if (!found) return;
      const ended = ends();
      if (ended.cc3d !== ended.epoxy) early = { found, epoxyFirst: ended.epoxy, allowed: pair.rig.player.moveCooldown };
      else first = found;
      return;
    }
    const ended = ends();
    const late = tick - early.found.at;
    if (ended.cc3d && ended.epoxy) {
      const end = pair.epoxy.isLevelCompleted() ? 'exit' : String(pair.epoxy.getPlayer().deathReasonKey);
      const known = early.epoxyFirst && STEP_START_ENDS.has(end) && !difference();
      first = known ? mismatchAt(early.found.at, END_TICK_KIND, `epoxy ends earlier by ${late} tick(s): ${end}`) : early.found;
    } else if (late >= early.allowed) first = early.found;
  };
  const play = (): Pick<ModeResult, 'mismatch' | 'stop'> => {
    run.onFrame?.({ at: 0, pair, pressed: null });
    check();
    for (;;) {
      if (first && after-- <= 0) break;
      if (early && !first) {
        pair.rig.tick(1);
        pair.epoxy.tick();
        tick += 1;
        run.onFrame?.({ at: tick, pair, pressed: null });
        check();
        continue;
      }
      if (pair.ended) return first ? { mismatch: first } : { mismatch: null, stop: 'ended' };
      const ready = cc3dReady(pair);
      if (ready !== epoxyReady(pair) && !first) {
        first = mismatchAt(tick, 'ready', readinessDetail(pair));
        continue;
      }
      // After the last press the run goes on until the player rests again and CC3D holds no press.
      if (ready && held === null && pressed >= moves.length) break;
      let dir: Direction | null = null;
      if (held !== null && pair.rig.player.moveCooldown === 0) {
        // The CC3D player uses the held press at the next tick.
        pair.epoxy.attemptPlayerMove(held);
        held = null;
        waited = 0;
      } else if (held === null && ready) {
        dir = moves[pressed++];
        pair.rig.press(dir);
        pair.epoxy.attemptPlayerMove(dir);
        waited = 0;
      } else if (++waited > MAX_SETTLE_TICKS) {
        return first ? { mismatch: first } : { mismatch: null, stop: 'looping' };
      } else if (
        midstep &&
        held === null &&
        pressed < moves.length &&
        pair.rig.player.moveCooldown > 0 &&
        // Drawn from the number of the press, so two runs press at the same ticks.
        waited === 1 + (pressed % MIDSTEP_SPREAD_TICKS)
      ) {
        held = moves[pressed++];
        dir = held;
        pair.rig.press(held);
      }
      pair.rig.tick(1);
      pair.epoxy.tick();
      tick += 1;
      run.onFrame?.({ at: tick, pair, pressed: dir });
      check();
    }
    return { mismatch: first };
  };
  const result: ModeResult = { ...play(), presses: pressed };
  if (facingDrift !== undefined) result.facingDrift = facingDrift;
  if (earlyPickup) result.earlyPickup = true;
  return result;
}

/**
 * How many of the first moves neither engine accepts, leaving the two in the same state: in the game nothing happens
 * before the first accepted step, so those presses would only let the Epoxy clock run ahead.
 */
export function refusedLead(source: CompiledLevel, converted: CompiledLevel, seed: number, moves: readonly Direction[]): number {
  const pair = new DifferentialPair(source, converted, seed, false);
  const sim = (pair.rig.engine as unknown as { sim: { world: World } }).sim;
  let count = 0;
  for (const dir of moves) {
    const { x, y } = pair.epoxy.getPlayer();
    pair.rig.press(dir);
    pair.rig.tick(1);
    pair.epoxy.attemptPlayerMove(dir);
    const player = pair.epoxy.getPlayer();
    const accepted = sim.world.playStart >= 0 || player.x !== x || player.y !== y || player.moveCooldown > 0;
    if (accepted || pair.compare({ items: true, lasers: true }) !== null) break;
    count += 1;
  }
  return count;
}

/**
 * What the conversion does before the player's first step and the CC3D level does not: both are ticked without input.
 * Undefined when they stay alike. A level that already differs as loaded is left to the modes.
 */
export function earlyStartOf(source: CompiledLevel, converted: CompiledLevel, seed: number): string | undefined {
  try {
    const pair = new DifferentialPair(source, converted, seed, false);
    const options: CompareOptions = { entities: true, lasers: true };
    if (pair.compare(options) !== null || pair.facingDifference() !== null) return undefined;
    for (let i = 0; i < IDLE_TICKS; i++) {
      pair.rig.tick(1);
      pair.epoxy.tick();
      const found = pair.compare(options);
      if (found) return mismatchAt(i + 1, found.field, found.detail).detail;
      const facing = pair.facingDifference();
      if (facing !== null) return facing;
    }
    return undefined;
  } catch (error) {
    return `exception: ${error instanceof Error ? error.message : String(error)}`.slice(0, DETAIL_LIMIT);
  }
}

/** How the players have ended the level: the same way, still playing, not yet the same, or differently. */
function startEnd(pair: DifferentialPair): 'playing' | 'ended' | 'pending' | 'differ' {
  const a = pair.rig.player;
  const b = pair.epoxy.getPlayer();
  const cc3d = { done: pair.rig.engine.isLevelCompleted(), dead: !a.alive };
  const epoxy = { done: pair.epoxy.isLevelCompleted(), dead: !b.alive };
  const [endedA, endedB] = [cc3d.done || cc3d.dead, epoxy.done || epoxy.dead];
  if (!endedA && !endedB) return 'playing';
  if (endedA && endedB) {
    const same = a.x === b.x && a.y === b.y && cc3d.done === epoxy.done && (!cc3d.dead || a.deathReasonKey === b.deathReasonKey);
    return same ? 'ended' : 'differ';
  }
  // Epoxy ends a level when the last step starts, CC3D when it ends (see `end_tick`).
  const early = endedB && STEP_START_ENDS.has(epoxy.done ? 'exit' : String(b.deathReasonKey)) && a.moveCooldown > 0;
  return early ? 'pending' : 'differ';
}

/**
 * Play started later than at load, as in the game: a wait chosen by the seed, the leading presses both engines refuse,
 * one a tick, then the first accepted press and the ticks after it. Both engines are ticked together and the players,
 * the blocks, the monsters, the shots and the facings are compared after every tick. The first difference, or undefined.
 */
export function lateStartOf(source: CompiledLevel, converted: CompiledLevel, seed: number, moves: readonly Direction[]): FuzzMismatch | undefined {
  let tick = 0;
  try {
    const lead = refusedLead(source, converted, seed, moves);
    const pair = new DifferentialPair(source, converted, seed, false);
    const wait = new SeededRandom(SeededRandom.seedFromString(`${LATE_START_SALT}:${seed}`)).nextInt(1, LATE_START_WAIT_TICKS);
    const total = wait + lead + LATE_START_PLAY_TICKS;
    for (; tick <= total; tick++) {
      const end = startEnd(pair);
      if (end === 'ended') return undefined;
      if (end === 'differ') return mismatchAt(tick, 'alive', `cc3d ${pair.rig.player.alive} epoxy ${pair.epoxy.getPlayer().alive}`);
      if (end === 'playing') {
        const found = pair.actorDifference();
        if (found) return mismatchAt(tick, found.field, found.detail);
        const facing = pair.facingDifference();
        if (facing !== null) return mismatchAt(tick, 'facing', facing);
      }
      const move = tick >= wait && tick <= wait + lead ? moves[tick - wait] : undefined;
      if (move !== undefined) {
        pair.rig.press(move);
        pair.epoxy.attemptPlayerMove(move);
      }
      pair.rig.tick(1);
      pair.epoxy.tick();
    }
    return undefined;
  } catch (error) {
    return mismatchAt(tick, 'exception', error instanceof Error ? error.message : String(error));
  }
}

/** Plays a level and a conversion of it (not necessarily its own: a test may hand in a different one) in one mode. */
export function runMode(source: CompiledLevel, converted: CompiledLevel, seed: number, mode: FuzzMode, moves: readonly Direction[], run: RunOptions = {}): ModeResult {
  let reached = 0;
  const watched: RunOptions = {
    ...run,
    onFrame: (frame) => {
      reached = frame.at;
      run.onFrame?.(frame);
    }
  };
  try {
    const played = moves.slice(refusedLead(source, converted, seed, moves));
    const pair = new DifferentialPair(source, converted, seed, false);
    if (mode === 'lockstep' || mode === 'midstep') return runLockstep(pair, played, { entities: true, items: true, lasers: true }, watched, mode === 'midstep');
    const full = mode === 'settle';
    return runSettled(pair, played, { entities: full, items: full, lasers: true }, watched);
  } catch (error) {
    // An engine that throws is a finding of its own, kept apart from a disagreement.
    run.onError?.(error);
    return { mismatch: mismatchAt(reached, 'exception', error instanceof Error ? error.message : String(error)), presses: 0 };
  }
}

export interface MapRecord {
  seed: number;
  /** The family of a map that is not of the base set. */
  family?: FuzzFamily;
  /** Hash of the rows, the legend and the moves of the map: two reports are compared only for the same ones. */
  hash: string;
  /** `failed`: the map is not a valid CC3D level or does not convert (see `failure`). */
  verdict: 'exact' | 'approx' | 'failed';
  /** The approximate coverage keys, and the lost ones with a `lost:` prefix. */
  keys: string[];
  features: string[];
  failure?: string;
  /** What differs before the player's first step (see `earlyStartOf`). */
  earlyStart?: string;
  /** What differs when play starts later than at load (see `lateStartOf`). */
  lateStart?: FuzzMismatch;
  results: Partial<Record<FuzzMode, ModeResult>>;
}

/** A conversion is exact only when it reports nothing approximated and nothing lost. */
export function verdictOf(report: Pick<ConversionReport, 'approx' | 'lost'>): { keys: string[]; verdict: 'exact' | 'approx' } {
  const keys = [...report.approx.map((entry) => entry.key), ...report.lost.map((entry) => `lost:${entry.key}`)];
  return { keys, verdict: keys.length === 0 ? 'exact' : 'approx' };
}

/** Generates the map of a seed, converts it and plays it in every asked mode. */
export function fuzzSeed(seed: number, modes: readonly FuzzMode[], moveCount: number, family?: FuzzFamily): MapRecord {
  const map = generateFuzzMap(seed, family);
  const model = map.level.cc3d;
  const errors = model ? validateCc3dLevel(model).filter((issue) => issue.severity === 'error') : [];
  const record: MapRecord = { seed, ...(family === undefined ? {} : { family }), hash: '', verdict: 'failed', keys: [], features: map.features, results: {} };
  if (!model || errors.length > 0) {
    record.failure = `invalid: ${errors.map((issue) => issue.i18nKey).join(' ')}`;
    return record;
  }
  let converted: CompiledLevel;
  try {
    const result = convertCc3dLevel(map.level);
    converted = result.level;
    Object.assign(record, verdictOf(result.report));
  } catch (error) {
    record.failure = `conversion: ${error instanceof Error ? error.message : String(error)}`;
    return record;
  }
  const early = earlyStartOf(map.level, converted, seed);
  if (early !== undefined) record.earlyStart = early;
  const moves = fuzzMoves(seed, moveCount, family);
  record.hash = SeededRandom.seedFromString(JSON.stringify([map.rows, map.glyphs, moves])).toString(16);
  const late = lateStartOf(map.level, converted, seed, moves);
  if (late !== undefined) record.lateStart = late;
  for (const mode of modes) record.results[mode] = runMode(map.level, converted, seed, mode, moves);
  return record;
}

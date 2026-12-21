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
import type { CompiledLevel, Direction } from '../../core/types';
import { fuzzMoves, generateFuzzMap } from './generator';

/**
 * Plays one CC3D level and its conversion with the same presses, in one of three ways:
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
 *   Epoxy takes a key or a tool when the step onto it starts, CC3D when it ends: while such a step is under way the keys,
 *   the tools and that item are left out, the run is marked `earlyPickup`, and everything is compared again at rest.
 */

export type FuzzMode = 'plain' | 'settle' | 'lockstep';
export const FUZZ_MODES: readonly FuzzMode[] = ['plain', 'settle', 'lockstep'];
export const DEFAULT_FUZZ_MOVES = 300;

const DETAIL_LIMIT = 300;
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
  const result = (mismatch: FuzzMismatch | null, stop?: ModeResult['stop']): ModeResult => ({
    mismatch,
    ...(stop ? { stop } : {}),
    ...(clockDrift === undefined ? {} : { clockDrift })
  });
  for (const dir of moves) {
    if (first && after-- <= 0) break;
    if (pair.ended) return first ? result(first) : result(null, 'ended');
    pair.step(dir);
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

function runLockstep(pair: DifferentialPair, moves: readonly Direction[], options: CompareOptions, run: RunOptions): ModeResult {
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
  /** A first difference where one engine alone has ended the level: the other is given a step to reach the same end. */
  let early: { found: FuzzMismatch; epoxyFirst: boolean } | null = null;
  const check = (): void => {
    if (first) return;
    if (!early) {
      const found = difference();
      if (!found) return;
      const ended = ends();
      if (ended.cc3d !== ended.epoxy) early = { found, epoxyFirst: ended.epoxy };
      else first = found;
      return;
    }
    const ended = ends();
    const late = tick - early.found.at;
    if (ended.cc3d && ended.epoxy) {
      const end = pair.epoxy.isLevelCompleted() ? 'exit' : String(pair.epoxy.getPlayer().deathReasonKey);
      const known = early.epoxyFirst && STEP_START_ENDS.has(end) && !difference();
      first = known ? mismatchAt(early.found.at, END_TICK_KIND, `epoxy ends earlier by ${late} tick(s): ${end}`) : early.found;
    } else if (late >= STEP_TICKS.normal) first = early.found;
  };
  const play = (): ModeResult => {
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
      // After the last press the run goes on until the player rests again.
      if (ready && pressed >= moves.length) break;
      let dir: Direction | null = null;
      if (ready) {
        dir = moves[pressed++];
        pair.rig.press(dir);
        pair.epoxy.attemptPlayerMove(dir);
        waited = 0;
      } else if (++waited > MAX_SETTLE_TICKS) {
        return first ? { mismatch: first } : { mismatch: null, stop: 'looping' };
      }
      pair.rig.tick(1);
      pair.epoxy.tick();
      tick += 1;
      run.onFrame?.({ at: tick, pair, pressed: dir });
      check();
    }
    return { mismatch: first };
  };
  const result = play();
  return earlyPickup ? { ...result, earlyPickup: true } : result;
}

/** Plays a level and a conversion of it (not necessarily its own: a test may hand in a different one) in one mode. */
export function runMode(source: CompiledLevel, converted: CompiledLevel, seed: number, mode: FuzzMode, moves: readonly Direction[], run: RunOptions = {}): ModeResult {
  try {
    const pair = new DifferentialPair(source, converted, seed);
    if (mode === 'lockstep') return runLockstep(pair, moves, { entities: true, items: true, lasers: true }, run);
    const full = mode === 'settle';
    return runSettled(pair, moves, { entities: full, items: full, lasers: true }, run);
  } catch (error) {
    // An engine that throws is a finding of its own, kept apart from a disagreement.
    return { mismatch: mismatchAt(0, 'exception', error instanceof Error ? error.message : String(error)) };
  }
}

export interface MapRecord {
  seed: number;
  /** `failed`: the map is not a valid CC3D level or does not convert (see `failure`). */
  verdict: 'exact' | 'approx' | 'failed';
  /** The approximate coverage keys, and the lost ones with a `lost:` prefix. */
  keys: string[];
  features: string[];
  failure?: string;
  results: Partial<Record<FuzzMode, ModeResult>>;
}

function verdictKeys(report: ConversionReport): string[] {
  return [...report.approx.map((entry) => entry.key), ...report.lost.map((entry) => `lost:${entry.key}`)];
}

/** Generates the map of a seed, converts it and plays it in every asked mode. */
export function fuzzSeed(seed: number, modes: readonly FuzzMode[], moveCount: number): MapRecord {
  const map = generateFuzzMap(seed);
  const model = map.level.cc3d;
  const errors = model ? validateCc3dLevel(model).filter((issue) => issue.severity === 'error') : [];
  const record: MapRecord = { seed, verdict: 'failed', keys: [], features: map.features, results: {} };
  if (!model || errors.length > 0) {
    record.failure = `invalid: ${errors.map((issue) => issue.i18nKey).join(' ')}`;
    return record;
  }
  let converted: CompiledLevel;
  try {
    const result = convertCc3dLevel(map.level);
    converted = result.level;
    record.keys = verdictKeys(result.report);
  } catch (error) {
    record.failure = `conversion: ${error instanceof Error ? error.message : String(error)}`;
    return record;
  }
  record.verdict = record.keys.length === 0 ? 'exact' : 'approx';
  const moves = fuzzMoves(seed, moveCount);
  for (const mode of modes) record.results[mode] = runMode(map.level, converted, seed, mode, moves);
  return record;
}

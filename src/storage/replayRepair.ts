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

import { usesCc2Engine } from '../core/epoxy/ccRules';
import { GameEngine } from '../core/GameEngine';
import type { CompiledLevel, Direction, TimedMove } from '../core/types';
import { applyTimedMove, collectDueMoves } from '../ui/replaySchedule';

/** Ticks a stored replay may run on after its last move and still count as a win (a slide ends by itself). */
export const REPAIR_IDLE_TICKS = 200;

/** Ticks searched after the last stored move for the move that was told before it was counted. */
export const REPAIR_SEARCH_TICKS = 60;

/** Most ticks a stored replay may run in a check (about half an hour of play); a record beyond it is left as it is. */
export const REPAIR_MAX_TICKS = 40000;

/** Ticks played between two looks at the clock, while a check has a time budget. */
const REPAIR_CLOCK_TICKS = 32;

/** The directions tried for the missing move. */
const REPAIR_DIRECTIONS: readonly Direction[] = ['N', 'E', 'S', 'W'];

/** A replay with its last move, and the step count of the run it makes. */
export interface RepairedReplay {
  moves: TimedMove[];
  steps: number;
  /** The step count of the stored moves before the missing one: the figure a record can be tied to. */
  stepsBefore: number;
}

/** What a check of a stored replay found. */
export type RepairOutcome =
  | { kind: 'repaired'; replay: RepairedReplay }
  /** The replay wins, or wins by itself soon after its last move. */
  | { kind: 'sound' }
  /** Nothing can be said: the replay does not play, no single move completes it, or it is beyond the tick cap. */
  | { kind: 'unprovable' }
  /** The time budget ran out first: nothing is known, and the check is worth making again. */
  | { kind: 'aborted' };

/** True when the level is played by the engine the win told before its last move was counted (the CC2 engine never was). */
export function isRepairableLevel(level: Pick<CompiledLevel, 'ruleset' | 'rulesProfile' | 'cc2'>): boolean {
  return (level.ruleset === undefined || level.ruleset === 'epoxy') && !usesCc2Engine(level);
}

/** The engine of a check ran past its time budget. */
class BudgetExceeded extends Error {}

/** A clock for a check: throws once `budgetMs` milliseconds have gone, looked at every few ticks. */
function budgetCheck(budgetMs: number | undefined): (tick: number) => void {
  if (budgetMs === undefined) return () => undefined;
  const deadline = performance.now() + budgetMs;
  return (tick) => {
    if (tick % REPAIR_CLOCK_TICKS === 0 && performance.now() > deadline) throw new BudgetExceeded();
  };
}

/** A fresh engine on the level that has played every stored move, then run on `idleTicks` more ticks (less if it ends sooner). */
function playStored(level: CompiledLevel, stored: readonly TimedMove[], idleTicks: number, watch: (tick: number) => void): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  let index = 0;
  let idle = 0;
  while (!engine.isLevelCompleted() && engine.getPlayer().alive) {
    const { due, nextIndex } = collectDueMoves(stored, index, engine.getTick());
    for (const move of due) applyTimedMove(engine, move);
    index = nextIndex;
    if (engine.isLevelCompleted() || !engine.getPlayer().alive) break;
    if (index >= stored.length) {
      if (idle >= idleTicks) break;
      idle++;
    }
    watch(engine.getTick());
    engine.tick();
  }
  return engine;
}

/**
 * Plays a stored replay silently. A replay that wins, or wins within REPAIR_IDLE_TICKS of its last move, is sound.
 * One that stops a move short of the exit (it was stored before the win counted its last move) gets that move back; one that
 * does not play, that no single move completes, or that is longer than REPAIR_MAX_TICKS, is unprovable. `budgetMs` bounds the time
 * of the check (aborted when it runs out). The stored record is never changed here.
 */
export function checkReplay(level: CompiledLevel, stored: readonly TimedMove[], budgetMs?: number): RepairOutcome {
  if (stored.length === 0) return { kind: 'unprovable' };
  if (stored[stored.length - 1].tick > REPAIR_MAX_TICKS) return { kind: 'unprovable' };
  const watch = budgetCheck(budgetMs);
  try {
    const sound = playStored(level, stored, REPAIR_IDLE_TICKS, watch);
    if (sound.isLevelCompleted() || !sound.getPlayer().alive) return { kind: 'sound' };
    const engine = playStored(level, stored, 0, watch);
    if (engine.isLevelCompleted() || !engine.getPlayer().alive) return { kind: 'sound' };
    const stepsBefore = engine.getStepsCount();
    for (let k = 0; k < REPAIR_SEARCH_TICKS; k++) {
      const snapshot = engine.captureState();
      for (const dir of REPAIR_DIRECTIONS) {
        if (engine.attemptPlayerMove(dir) && engine.isLevelCompleted()) {
          return { kind: 'repaired', replay: { moves: engine.getTimedMoveHistory(), steps: engine.getStepsCount(), stepsBefore } };
        }
        engine.restoreState(snapshot);
      }
      watch(engine.getTick());
      engine.tick();
      if (!engine.getPlayer().alive) return { kind: 'unprovable' };
    }
    return { kind: 'unprovable' };
  } catch (error) {
    if (error instanceof BudgetExceeded) return { kind: 'aborted' };
    // A replay that cannot be played at all is left as it is.
    return { kind: 'unprovable' };
  }
}

/** The repaired replay of a stored one, or null when it is sound, unprovable or the budget ran out. */
export function repairReplay(level: CompiledLevel, stored: readonly TimedMove[], budgetMs?: number): RepairedReplay | null {
  const outcome = checkReplay(level, stored, budgetMs);
  return outcome.kind === 'repaired' ? outcome.replay : null;
}

/** A short fingerprint of a replay and of what the record says it counts: it changes when either is rewritten. */
export function replayFingerprint(signature: string | undefined, minSteps: number, moves: readonly TimedMove[]): string {
  let hash = 2166136261;
  const mix = (n: number): void => {
    hash = Math.imul(hash ^ (n & 0xffffffff), 16777619) >>> 0;
  };
  for (const move of moves) {
    mix(move.tick);
    for (const ch of move.dir + (move.alt ?? '') + (move.drop ?? '') + (move.swap ? 's' : '') + (move.cycle ? 'c' : '') + (move.turn ? 't' : '')) mix(ch.charCodeAt(0));
  }
  return `${signature ?? ''}|${minSteps}|${moves.length}|${hash.toString(16)}`;
}

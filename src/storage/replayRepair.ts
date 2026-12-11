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

/** The directions tried for the missing move. */
const REPAIR_DIRECTIONS: readonly Direction[] = ['N', 'E', 'S', 'W'];

/** A replay with its last move, and the step count of the run it makes. */
export interface RepairedReplay {
  moves: TimedMove[];
  steps: number;
  /** The step count of the stored moves before the missing one: the figure a record can be tied to. */
  stepsBefore: number;
}

/** True when the level is played by the engine the win told before its last move was counted (the CC2 engine never was). */
export function isRepairableLevel(level: Pick<CompiledLevel, 'ruleset' | 'rulesProfile' | 'cc2'>): boolean {
  return (level.ruleset === undefined || level.ruleset === 'epoxy') && !usesCc2Engine(level);
}

/** A fresh engine on the level that has played every stored move, then run on `idleTicks` more ticks (less if it ends sooner). */
function playStored(level: CompiledLevel, stored: readonly TimedMove[], idleTicks: number): GameEngine {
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
    engine.tick();
  }
  return engine;
}

/**
 * Plays a stored replay silently. A replay that wins, or wins within REPAIR_IDLE_TICKS of its last move, is sound and gives null.
 * One that stops a move short of the exit (it was stored before the win counted its last move) gets that move back; one that
 * does not play, or that no single move completes, gives null as well. The stored record is never changed here.
 */
export function repairReplay(level: CompiledLevel, stored: readonly TimedMove[]): RepairedReplay | null {
  if (stored.length === 0) return null;
  try {
    const sound = playStored(level, stored, REPAIR_IDLE_TICKS);
    if (sound.isLevelCompleted() || !sound.getPlayer().alive) return null;
    const engine = playStored(level, stored, 0);
    if (engine.isLevelCompleted() || !engine.getPlayer().alive) return null;
    const stepsBefore = engine.getStepsCount();
    for (let k = 0; k < REPAIR_SEARCH_TICKS; k++) {
      const snapshot = engine.captureState();
      for (const dir of REPAIR_DIRECTIONS) {
        if (engine.attemptPlayerMove(dir) && engine.isLevelCompleted()) {
          return { moves: engine.getTimedMoveHistory(), steps: engine.getStepsCount(), stepsBefore };
        }
        engine.restoreState(snapshot);
      }
      engine.tick();
      if (!engine.getPlayer().alive) return null;
    }
    return null;
  } catch {
    // A replay that cannot be played at all is left as it is.
    return null;
  }
}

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

import type { PlayEngine } from '../core/PlayEngine';
import type { TimedMove } from '../core/types';
import { applyTimedMove, collectDueMoves } from './replaySchedule';

/**
 * A recorded game played back by the shell (the stored replay of a level, or the game's own solution): the moves, how far they
 * went, and whether the run on screen is still the replay's. The run stays the replay's after its last move, until a stop (the
 * player takes over, a reload, an undo): a win that comes in a later tick (a slide, the CC2 engine, Lynx, CC3D) is the replay's.
 */
export class ReplayRun {
  private moves: TimedMove[] = [];
  private index = 0;
  private running = false;

  /** True while recorded moves are still being played. */
  public get isRunning(): boolean {
    return this.running;
  }

  /** How many recorded moves have been played. */
  public get step(): number {
    return this.index;
  }

  /** How many moves the replay holds. */
  public get total(): number {
    return this.moves.length;
  }

  public start(moves: readonly TimedMove[]): void {
    this.moves = [...moves];
    this.index = 0;
    this.running = true;
  }

  /** The player takes over, or the level loads again: nothing of the replay is left. */
  public stop(): void {
    this.moves = [];
    this.index = 0;
    this.running = false;
  }

  /**
   * True when the game on screen is still the replay's: it is playing, or it ran out of moves and nothing was played since. A move
   * of the player's own (the history holds more than the replay's moves) or a stop makes the run his.
   */
  public ownsRun(engine: Pick<PlayEngine, 'getTimedMoveHistory'>): boolean {
    return this.moves.length > 0 && engine.getTimedMoveHistory().length <= this.moves.length;
  }

  /** Applies every recorded move due at the current engine tick; failed moves are skipped. */
  public advance(engine: PlayEngine): void {
    // A paused engine refuses moves: leave them due so the replay resumes in step with the engine.
    if (engine.isPaused()) return;
    const { due, nextIndex } = collectDueMoves(this.moves, this.index, engine.getTick());
    for (const move of due) applyTimedMove(engine, move);
    this.index = nextIndex;
    if (this.index >= this.moves.length) this.running = false;
  }
}

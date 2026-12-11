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

import { AudioManager } from '../audio/AudioManager';
import type { PlayEngine } from '../core/PlayEngine';
import type { TimedMove } from '../core/types';
import { applyTimedMove, collectDueMoves } from './replaySchedule';

/** Ticks of the wait before the first recorded move that one frame runs at once (the engine sees each of them). */
export const REPLAY_LEAD_IN_TICKS_PER_FRAME = 120;

/**
 * A recorded game played back by the shell (the stored replay of a level, or the game's own solution): the moves, how far they
 * went, and whether the run on screen is still the replay's. The run stays the replay's after its last move, until a stop (the
 * player takes over, a reload, an undo): a win that comes in a later tick (a slide, the CC2 engine, Lynx, CC3D) is the replay's.
 */
export class ReplayRun {
  private moves: TimedMove[] = [];
  private index = 0;
  private running = false;
  /** The replay played its last move (it was not stopped): the run is still its own until the player moves. */
  private finished = false;
  /** The length of the move history one tick after the last replay move; null until that tick has been played. */
  private historyAtEnd: number | null = null;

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
    this.finished = false;
    this.historyAtEnd = null;
  }

  /** The player takes over, or the level loads again: nothing of the replay is left. */
  public stop(): void {
    this.moves = [];
    this.index = 0;
    this.running = false;
    this.finished = false;
    this.historyAtEnd = null;
  }

  /**
   * True when the game on screen is still the replay's: it is playing, or it played its last move and the player has made none
   * since (the history is no longer than it was one tick after that move: a win that comes in a later tick, as a slide or the CC2
   * engine, still belongs to the replay). A stop, which every press of the player's makes, ends it. The replay's own length plays
   * no part: a stale replay whose moves were refused is shorter in the history than in the file.
   */
  public ownsRun(engine: Pick<PlayEngine, 'getTimedMoveHistory'>): boolean {
    if (this.running) return true;
    if (!this.finished) return false;
    return this.historyAtEnd === null || engine.getTimedMoveHistory().length <= this.historyAtEnd;
  }

  /** Called after each engine tick: remembers how long the history was one tick after the replay's last move. */
  public noteTick(engine: Pick<PlayEngine, 'getTimedMoveHistory'>): void {
    if (this.finished && this.historyAtEnd === null) this.historyAtEnd = engine.getTimedMoveHistory().length;
  }

  /** Applies every recorded move due at the current engine tick; failed moves are skipped. */
  public advance(engine: PlayEngine): void {
    // A paused engine refuses moves: leave them due so the replay resumes in step with the engine.
    if (engine.isPaused()) return;
    const { due, nextIndex } = collectDueMoves(this.moves, this.index, engine.getTick());
    for (const move of due) applyTimedMove(engine, move);
    this.index = nextIndex;
    if (this.index >= this.moves.length && this.running) {
      this.running = false;
      this.finished = true;
    }
  }

  /**
   * Runs the wait before the first move quickly instead of showing it: the engine ticks as it would have, silently and a batch
   * of ticks per frame, until the tick of that move. Does nothing once the first move has been played.
   */
  public skipLeadIn(engine: PlayEngine): void {
    if (!this.running || this.index > 0 || this.moves.length === 0 || engine.isPaused()) return;
    const firstTick = this.moves[0].tick;
    AudioManager.runSilently(() => {
      for (let ran = 0; ran < REPLAY_LEAD_IN_TICKS_PER_FRAME && engine.getTick() < firstTick; ran++) {
        if (!engine.getPlayer().alive || engine.isLevelCompleted()) return;
        engine.tick();
      }
    });
  }
}

/**
 * The front of every press that starts a move, from any input (keys, d-pad, joystick, swipe): a replay of any kind that is
 * playing is stopped, and the press itself does nothing (it takes the game back). True when the press goes on.
 */
export function admitPressOrStopReplay(replayActive: () => boolean, stopReplay: () => void): boolean {
  if (!replayActive()) return true;
  stopReplay();
  return false;
}

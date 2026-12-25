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

type ScoreKeeper = Pick<PlayEngine, 'getTotalScore' | 'carryTotalScore'>;

/**
 * Keeps a replay out of the total score. The engine takes a total carried to it as the one its level started from, so both the
 * total on screen after a replayed win and the one a restart goes back to have to be given back. The total shown before a
 * replay is owed until the player wins on their own or the same level is loaded again as an ordinary run.
 */
export class ReplayScore {
  private shown = 0;
  private pending = false;
  private start: { levelId: string; total: number } | null = null;

  /** Loads the level of a replay through `load`, which must reload the level already in the engine. */
  public begin(engine: ScoreKeeper, levelId: string, load: () => void): void {
    // A replay after a replay keeps the total shown before the first one.
    if (!this.pending) this.shown = engine.getTotalScore();
    load();
    this.start = { levelId, total: engine.getTotalScore() };
    this.pending = true;
  }

  /** The total shown before the replay. */
  public shownTotal(): number {
    return this.shown;
  }

  /** The replay won: the total on screen goes back to what it was before. */
  public won(engine: ScoreKeeper): void {
    engine.carryTotalScore(this.shown);
  }

  /**
   * To call before every load: the level of the replay, loaded again, starts from the total it really started from; another
   * level gets the total still owed.
   */
  public beforeLoad(engine: ScoreKeeper, levelId: string): void {
    if (this.start?.levelId === levelId) {
      engine.carryTotalScore(this.start.total);
      this.pending = false;
    } else if (this.pending) {
      engine.carryTotalScore(this.shown);
    }
  }

  /**
   * To call after a load that succeeded: another level ends what was kept of the replay. Not done before the load, which can
   * fail and fall back to the level of the replay.
   */
  public loaded(levelId: string): void {
    if (this.start !== null && this.start.levelId !== levelId) this.forget();
  }

  /** The player won on their own: nothing is owed any more. */
  public settle(): void {
    this.pending = false;
  }

  /** The total was set from outside (a resumed run): no later load may change it. */
  public forget(): void {
    this.pending = false;
    this.start = null;
  }
}

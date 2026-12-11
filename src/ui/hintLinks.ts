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

/** Milliseconds in one second, for the configured fade time. */
const MS_PER_SECOND = 1000;

/** What the hint shows and hides: the mechanism links and the objective ring, and the buttons that mark them. */
export interface HintView {
  show(): void;
  hide(): void;
}

/**
 * The hint of a level: every press shows the mechanism links and the next goal (a press never hides them), and they fade by
 * themselves after a fixed time so that they do not cover the board until the level ends. Another press shows them again.
 */
export class HintLinks {
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly view: HintView,
    /** Seconds the hint stays, read at each press so that the configuration is the one in force. */
    private readonly seconds: () => number
  ) {}

  /** The hint control was used. */
  public press(): void {
    this.view.show();
    this.cancel();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.view.hide();
    }, this.seconds() * MS_PER_SECOND);
  }

  /** The level changes (or the game is left): the hint goes at once. */
  public clear(): void {
    this.cancel();
    this.view.hide();
  }

  private cancel(): void {
    if (this.timer === null) return;
    clearTimeout(this.timer);
    this.timer = null;
  }
}

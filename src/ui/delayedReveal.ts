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

import { keyInterruptsReplay } from './inputGuards';

/**
 * Holds a card back for a moment so the board stays in view. A key or a press shows it at once, and that
 * input does nothing else: it must not reach the game nor a button of the card that just appeared.
 */
export class DelayedReveal {
  private timer: number | null = null;
  /** The key that ended the wait, until it is released: its repeats must not press the focused button. */
  private wakeKey: string | null = null;
  private swallowClick = false;

  constructor(
    private readonly win: Window,
    private readonly onReveal: () => void
  ) {
    win.addEventListener('keydown', (e) => this.handleKeyDown(e), true);
    win.addEventListener('keyup', (e) => this.handleKeyUp(e), true);
    win.addEventListener('pointerdown', (e) => this.handlePointerDown(e), true);
    win.addEventListener('click', (e) => this.handleClick(e), true);
  }

  get pending(): boolean {
    return this.timer !== null;
  }

  /** A delay of zero or less shows the card with the next redraw. */
  start(delayMs: number): void {
    this.cancel();
    if (delayMs <= 0) return;
    this.timer = this.win.setTimeout(() => this.revealNow(), delayMs);
  }

  cancel(): void {
    if (this.timer !== null) this.win.clearTimeout(this.timer);
    this.timer = null;
  }

  revealNow(): void {
    if (!this.pending) return;
    this.cancel();
    this.onReveal();
  }

  private handleKeyDown(e: KeyboardEvent): void {
    this.swallowClick = false;
    const repeatOfWake = e.repeat && e.code === this.wakeKey;
    if (!repeatOfWake && (!this.pending || !keyInterruptsReplay(e))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    // A movement key still held from the last step repeats: it does not count as asking for the card.
    if (e.repeat) return;
    this.wakeKey = e.code;
    this.revealNow();
  }

  private handleKeyUp(e: KeyboardEvent): void {
    if (e.code !== this.wakeKey) return;
    this.wakeKey = null;
    e.preventDefault();
  }

  private handlePointerDown(e: Event): void {
    this.swallowClick = false;
    if (!this.pending) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.swallowClick = true;
    this.revealNow();
  }

  private handleClick(e: Event): void {
    if (!this.swallowClick) return;
    this.swallowClick = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
}

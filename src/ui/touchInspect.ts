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

/**
 * The inspection a tap starts (link lines of the cell and the pill). A mouse clears its own by leaving
 * the board; a finger cannot, so a tap's inspection ends by itself.
 */

export class TouchInspect<P> {
  private timer: ReturnType<typeof setTimeout> | null = null;

  public constructor(
    private readonly show: (point: P) => void,
    private readonly clear: () => void,
    private readonly delayMs: number
  ) {}

  /** A tap inspects a cell; the delay starts over. */
  public inspect(point: P): void {
    this.cancel();
    this.show(point);
    this.timer = setTimeout(() => this.flush(), this.delayMs);
  }

  /** Something else owns the inspection now (a mouse): leave it as it is. */
  public cancel(): void {
    if (this.timer === null) return;
    clearTimeout(this.timer);
    this.timer = null;
  }

  /** Ends a tap's inspection at once; does nothing when none is running. */
  public flush(): void {
    if (this.timer === null) return;
    this.cancel();
    this.clear();
  }
}

export interface BoardInspectHost<P> {
  /** False while the board is not on screen for play. */
  isActive: () => boolean;
  cellAt: (clientX: number, clientY: number) => P | null;
  /** Shows the inspection of a cell with no time limit; null takes it away. */
  hover: (point: P | null) => void;
}

/**
 * Inspection by the mouse events of the board. The browser also sends them after a still touch too slow
 * to count as a tap, so the last pointer tells whether the inspection must end by itself.
 */
export function bindBoardInspect<P>(canvas: HTMLElement, touch: TouchInspect<P>, host: BoardInspectHost<P>): void {
  let pointerType = '';
  canvas.addEventListener('pointerdown', (e) => {
    pointerType = e.pointerType;
  });
  // A mouse takes the pill over from a tap. Not on mousemove: a hovering pen sends it right after its own tap.
  canvas.addEventListener('pointermove', (e) => {
    pointerType = e.pointerType;
    if (pointerType === 'mouse') touch.cancel();
  });
  canvas.addEventListener('mousemove', (e) => {
    if (!host.isActive()) return;
    const point = host.cellAt(e.clientX, e.clientY);
    if (pointerType === 'touch' && point !== null) touch.inspect(point);
    else host.hover(point);
  });
  canvas.addEventListener('mouseleave', () => {
    touch.cancel();
    host.hover(null);
  });
}

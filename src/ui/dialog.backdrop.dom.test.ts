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

// @vitest-environment happy-dom
// DOM tests opt in with the line above; the default environment stays node (see vitest.config.ts).

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bindBackdropDismiss } from './dialog';

let modal: HTMLElement;
let card: HTMLElement;
let close: ReturnType<typeof vi.fn<() => void>>;

function fire(target: Element, type: string): void {
  target.dispatchEvent(new Event(type, { bubbles: true }));
}

beforeEach(() => {
  document.body.innerHTML = '<div id="m"><div id="card"><button id="inner"></button></div></div>';
  modal = document.getElementById('m') as HTMLElement;
  card = document.getElementById('inner') as HTMLElement;
  close = vi.fn<() => void>();
  bindBackdropDismiss(modal, close);
});

describe('bindBackdropDismiss', () => {
  it('stays open when the press started inside the card and was released on the backdrop', () => {
    fire(card, 'pointerdown');
    fire(modal, 'click');
    expect(close).not.toHaveBeenCalled();
  });

  it('closes when the press and the click are both on the backdrop', () => {
    fire(modal, 'pointerdown');
    fire(modal, 'click');
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('closes on a bare click on the backdrop', () => {
    fire(modal, 'click');
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('forgets a cancelled press', () => {
    fire(card, 'pointerdown');
    fire(modal, 'pointercancel');
    fire(modal, 'click');
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('forgets the press after a click, so the next bare click closes', () => {
    fire(card, 'pointerdown');
    fire(modal, 'click');
    fire(modal, 'click');
    expect(close).toHaveBeenCalledTimes(1);
  });
});

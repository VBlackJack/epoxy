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

import { beforeEach, describe, expect, it } from 'vitest';
import shellSource from '../main.ts?raw';
import { stubLayout } from '../test/domFixture';
import { closeDialog, openDialog } from './dialog';
import { bindButtonPointerBlur, dialogOpener, pauseCardOpener } from './focusHandoff';

describe('focus after a dialog opened from a header button', () => {
  let button: HTMLButtonElement;
  let dialog: HTMLElement;

  beforeEach(() => {
    document.body.innerHTML = '<nav><button type="button">open</button></nav><div class="hidden"><button type="button">x</button></div>';
    stubLayout();
    const header = document.querySelector('nav') as HTMLElement;
    button = header.querySelector('button') as HTMLButtonElement;
    dialog = document.querySelector('div') as HTMLElement;
    bindButtonPointerBlur(header, true);
    button.addEventListener('click', (e) => openDialog(dialog, dialogOpener(button, e.detail)));
  });

  const activate = (detail: number): void => {
    button.focus();
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
    closeDialog(dialog);
  };

  it('does not return to the button after a pointer click', () => {
    activate(1);
    expect(document.activeElement).not.toBe(button);
  });

  it('returns to the button for a keyboard user', () => {
    activate(0);
    expect(document.activeElement).toBe(button);
  });
});

describe('main.ts menu button of a narrow window', () => {
  it('lets go of a pointer click and gives the drawer no place to return to', () => {
    const start = shellSource.indexOf("mobileMenuBtn?.addEventListener('click'");
    const handler = shellSource.slice(start, shellSource.indexOf("byId('mobile-btn-undo')", start));
    expect(start).toBeGreaterThan(-1);
    expect(handler).toContain('if (isPointerActivation(e.detail)) mobileMenuBtn.blur();');
    expect(handler).toContain('this.setDrawerOpen(true, dialogOpener(mobileMenuBtn, e.detail));');
  });
});

describe('focus after a window opened from the pause card', () => {
  let resume: HTMLButtonElement;
  let button: HTMLButtonElement;
  let dialog: HTMLElement;

  beforeEach(() => {
    document.body.innerHTML = '<nav><button type="button">resume</button><button type="button">open</button></nav><div class="hidden"><button type="button">x</button></div>';
    stubLayout();
    const card = document.querySelector('nav') as HTMLElement;
    [resume, button] = Array.from(card.querySelectorAll('button'));
    dialog = document.querySelector('div') as HTMLElement;
    bindButtonPointerBlur(card);
    button.addEventListener('click', (e) => openDialog(dialog, pauseCardOpener(button, resume, e.detail)));
  });

  const activate = (detail: number): void => {
    button.focus();
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
    closeDialog(dialog);
  };

  it('goes to Resume after a pointer click', () => {
    activate(1);
    expect(document.activeElement).toBe(resume);
  });

  it('goes back to the button used for a keyboard user', () => {
    activate(0);
    expect(document.activeElement).toBe(button);
  });

  it('is what the three window buttons of the card use', () => {
    for (const name of ['cardButton', 'levelsBtn', 'cardOptionsBtn']) {
      expect(shellSource).toContain(`pauseCardOpener(${name}, byId('overlay-btn-resume'), e.detail)`);
    }
  });
});

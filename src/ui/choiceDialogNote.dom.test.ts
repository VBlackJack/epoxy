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

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { choiceDialog, choiceDialogSerial, noteInOpenChoice } from './choiceDialog';

const NOTE_ID = 'choice-modal-note';
const REFUSAL = 'An import is already in progress.';

function mountPage(): void {
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? '';
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/gi, '');
}

const nextFrame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => done()));
const note = (): string => document.getElementById(NOTE_ID)?.textContent ?? '';
const request = { title: 'Title', message: 'Message', cancelLabel: 'Close', options: [] };

describe('noteInOpenChoice', () => {
  beforeEach(mountPage);

  it('answers false when no question is open', () => {
    expect(noteInOpenChoice(REFUSAL)).toBe(false);
  });

  it('writes the line on the next frame, clearing it first so a repeat is announced again', async () => {
    void choiceDialog(request);
    expect(noteInOpenChoice(REFUSAL)).toBe(true);
    expect(note()).toBe('');
    await nextFrame();
    expect(note()).toBe(REFUSAL);
    expect(noteInOpenChoice(REFUSAL)).toBe(true);
    expect(note()).toBe('');
    await nextFrame();
    expect(note()).toBe(REFUSAL);
  });

  it('leaves a question that opened before the import alone', () => {
    void choiceDialog(request);
    expect(noteInOpenChoice(REFUSAL, choiceDialogSerial())).toBe(false);
    expect(note()).toBe('');
  });
});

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

const FOLDER_BUTTON_ID = 'btn-import-folder';
const FOLDER_INPUT_ID = 'pack-folder-input';
const HEADER_CONTROLS_SELECTOR = '.top-bar';
const LIBRARY_ACTIONS_SELECTOR = '.packs-library-actions';
const LIBRARY_BUTTON_CLASS = 'hud-btn';

function mountPage(): void {
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? '';
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/gi, '');
}

describe('CC2 folder import placement', () => {
  beforeEach(mountPage);

  it('is no longer in the header', () => {
    const header = document.querySelector(HEADER_CONTROLS_SELECTOR);
    expect(header).not.toBeNull();
    expect(header?.querySelector(`#${FOLDER_BUTTON_ID}`)).toBeNull();
  });

  it('lives with the My packs library actions, styled like them', () => {
    const button = document.querySelector(`${LIBRARY_ACTIONS_SELECTOR} #${FOLDER_BUTTON_ID}`);
    expect(button).not.toBeNull();
    expect(button?.classList.contains(LIBRARY_BUTTON_CLASS)).toBe(true);
    expect(button?.getAttribute('data-i18n-title')).toBe('cc2.import.folder.hint.label');
  });

  it('keeps one folder input and one button, so the wiring still finds them', () => {
    expect(document.querySelectorAll(`#${FOLDER_BUTTON_ID}`)).toHaveLength(1);
    expect(document.querySelectorAll(`#${FOLDER_INPUT_ID}`)).toHaveLength(1);
  });

  it('is still hidden by main.ts when the browser cannot pick a folder', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/main.ts'), 'utf8');
    expect(source).toMatch(
      /byId\('btn-import-folder'\)\?\.classList\.toggle\('hidden', !packFolderInput \|\| !\('webkitdirectory' in packFolderInput\)\)/
    );
    expect(source).toContain("byId('btn-import-folder')?.addEventListener('click'");
  });
});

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
 * Deleting the imported packs is offered by "My packs" alone, and its outcome is told in that window. The shell cannot
 * be built in a test, so it is read from its source.
 */

import { describe, expect, it } from 'vitest';
import pageSource from '../../index.html?raw';
import shellSource from '../main.ts?raw';

describe('deleting the imported packs', () => {
  it('has one button, in "My packs", and none in the page header', () => {
    expect(pageSource).toContain('id="packs-delete-imported-btn"');
    expect(pageSource).not.toContain('btn-delete-imported-packs');
    expect(shellSource).not.toContain('btn-delete-imported-packs');
  });

  it('tells its outcome through the channel of "My packs"', () => {
    expect(shellSource).toContain('this.notifyFromPackManager(t(toastKey, { count: ids.length }))');
  });
});

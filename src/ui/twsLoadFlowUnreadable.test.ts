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

import { describe, expect, it, vi } from 'vitest';

const { adopt } = vi.hoisted(() => ({ adopt: vi.fn() }));
vi.mock('../storage/TwsFiles', () => ({ TwsFiles: { adopt } }));

import { loadTwsFileForPack, twsLoadMessage } from './twsLoadFlow';
import { i18n } from '../i18n/I18nManager';
import { loadTestConfigs } from '../test/loadTestConfigs';

describe('loadTwsFileForPack with an unreadable file', () => {
  it('refuses with a message and stores nothing', async () => {
    loadTestConfigs();
    i18n.setLocale('en');
    const file = { name: 'gone.tws', size: 10, arrayBuffer: () => Promise.reject(new Error('NotReadableError')) } as unknown as File;
    const result = await loadTwsFileForPack('pack', [], file);
    expect(result).toMatchObject({ ok: false, errorKey: 'app.errors.tws.unreadable.label' });
    expect(adopt).not.toHaveBeenCalled();
    expect(twsLoadMessage(result)).toBe('This file could not be read. Check that it still exists and try again.');
  });
});

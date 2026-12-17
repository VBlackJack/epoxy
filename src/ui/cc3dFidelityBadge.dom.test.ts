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
import { rememberCc3dFidelity } from '../packs/cc3dMigration';

vi.mock('../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn(), playStep: vi.fn() }
}));

import type { CompiledLevel } from '../core/types';
import { decodeCc3dFiles } from '../formats/Cc3dXmlCodec';
import { i18n } from '../i18n/I18nManager';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { appendFidelityBadgeLater, cc3dFidelityBadge } from './cc3dFidelityBadge';
import { convertImportedLevels } from './cc3dImport';
import { levelTitleCell } from './scoresModal';

const CELL = 64;
const XML = `<?xml version="1.0" encoding="utf-8"?><map name="Valid" author="A" width="5" height="5" background="0"><tiles>${[
  { type: 22, x: 0, y: 0 },
  { type: 42, x: 2, y: 2 }
]
  .map(
    (t) =>
      `<tile image_index="${t.type}" x="${t.x * CELL}" y="${t.y * CELL}" direction="0" type="${t.type}"><attributes flags="0" editor_category="0" name="Stored" /></tile>`
  )
  .join('')}</tiles></map>`;

function converted(): CompiledLevel {
  const bytes = new TextEncoder().encode(XML).buffer as ArrayBuffer;
  return convertImportedLevels(decodeCc3dFiles([{ name: '1.xml', bytes }], 'Pack').levels).levels[0];
}

beforeEach(() => {
  loadTestConfigs();
  i18n.setLocale('en');
});

describe('CC3D fidelity badge', () => {
  it('makes a badge for a converted CC3D level and none for another level', () => {
    const badge = cc3dFidelityBadge(converted());
    expect(badge?.textContent).toBe('CC3D exact');
    expect(badge?.classList.contains('packs-badge-cc3d-exact')).toBe(true);
    expect(cc3dFidelityBadge({ id: 'x', timeLimitSeconds: 1 })).toBeNull();
  });

  it('adds the badge to the title cell of the score table after the row is built, not during it', async () => {
    const cell = levelTitleCell('Level', converted());
    expect(cell.textContent).toBe('Level');
    await vi.waitFor(() => expect(cell.textContent).toBe('Level CC3D exact'));
    expect(levelTitleCell('Level', { id: 'x' } as CompiledLevel).textContent).toBe('Level');
  });

  it('builds the badges of many levels in several slices', async () => {
    const level = converted();
    const hosts = Array.from({ length: 10 }, () => document.createElement('span'));
    for (const host of hosts) appendFidelityBadgeLater(host, level);
    expect(hosts.filter((h) => h.textContent !== '')).toHaveLength(0);
    await vi.waitFor(() => expect(hosts.every((h) => h.textContent === ' CC3D exact')).toBe(true));
  });

  it('shows a badge for a payload that no longer converts cleanly', () => {
    const level = converted();
    const source = { ...level.cc3dSource } as NonNullable<CompiledLevel['cc3dSource']>;
    rememberCc3dFidelity(source, 'lost');
    const badge = cc3dFidelityBadge({ ...level, cc3dSource: source });
    expect(badge?.textContent).toBe('CC3D partial');
    expect(badge?.classList.contains('packs-badge-cc3d-lost')).toBe(true);
  });
});

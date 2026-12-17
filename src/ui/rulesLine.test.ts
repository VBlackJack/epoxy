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


import { beforeEach, describe, expect, it } from 'vitest';
import type { CompiledLevel } from '../core/types';
import { i18n } from '../i18n/I18nManager';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { rememberCc3dFidelity } from '../packs/cc3dMigration';
import { rulesLineKey, rulesLineText } from './rulesLine';

type Probe = Parameters<typeof rulesLineKey>[0];

const BASE = { id: 'l', timeLimitSeconds: 100 };
const cc2 = (verdict: 'exact' | 'approx' | 'lost'): CompiledLevel['cc2'] =>
  ({ v: 1, sha256: 'e'.repeat(64), file: 'a.c2m', order: 1, gridHash: 'h', coverage: { verdict, lost: [], approx: [] } }) as CompiledLevel['cc2'];

beforeEach(() => {
  loadTestConfigs();
  i18n.setLocale('en');
});

describe('the HUD rules line', () => {
  it('names the rules of each kind of level', () => {
    const cases: Array<[Probe, string]> = [
      [{ ...BASE, ruleset: 'lynx' }, 'hud.rules.lynx.label'],
      [{ ...BASE, rulesFlavor: 'cc' }, 'hud.rules.classic.label'],
      [{ ...BASE, cc2: cc2('exact'), rulesFlavor: 'cc' }, 'hud.rules.cc2_exact.label'],
      [{ ...BASE, cc2: cc2('approx') }, 'hud.rules.cc2_approx.label'],
      [{ ...BASE, cc2: cc2('lost') }, 'hud.rules.cc2_lost.label'],
      [{ ...BASE, ruleset: 'cc3d' }, 'hud.rules.cc3d_engine.label'],
      [{ ...BASE }, 'hud.rules.epoxy.label']
    ];
    for (const [level, key] of cases) expect(rulesLineKey(level)).toBe(key);
  });

  it('names the fidelity of a level converted from CC3D, a lost one included', () => {
    const source = (verdict: 'exact' | 'approx' | 'lost'): NonNullable<CompiledLevel['cc3dSource']> => {
      const payload = {} as NonNullable<CompiledLevel['cc3dSource']>;
      rememberCc3dFidelity(payload, verdict);
      return payload;
    };
    for (const verdict of ['exact', 'approx', 'lost'] as const) {
      expect(rulesLineKey({ ...BASE, cc3dSource: source(verdict) })).toBe(`hud.rules.cc3d_${verdict}.label`);
    }
  });

  it('has an English and a French sentence for every key', () => {
    for (const locale of ['en', 'fr'] as const) {
      i18n.setLocale(locale);
      for (const kind of ['lynx', 'classic', 'cc2_exact', 'cc2_approx', 'cc2_lost', 'cc3d_exact', 'cc3d_approx', 'cc3d_lost', 'cc3d_engine', 'epoxy']) {
        const text = i18n.t(`hud.rules.${kind}.label`);
        expect(text).not.toBe(`hud.rules.${kind}.label`);
        expect(text.length).toBeGreaterThan(0);
      }
    }
  });

  it('reads the translated text', () => {
    expect(rulesLineText({ ...BASE, ruleset: 'lynx' })).toBe('Rules: Lynx (Tile World)');
  });
});

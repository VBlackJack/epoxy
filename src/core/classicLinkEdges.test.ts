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
import { ConfigRegistry } from '../config/ConfigRegistry';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { deviceRelations } from './DeviceRelations';
import { firstValidLinksOf } from './epoxy/ccRules';
import { checkButtonsWithoutEffect } from './mechanismChecks';
import type { CompiledLevel, ValidationIssue } from './types';

const WIDTH = 8;
const HEIGHT = 5;
const CLONE_NOTHING_KEY = 'validator.issues.clone_button_nothing.label';

/** A floor level: brown button (1,1), trap (5,1), red button (1,3), clone machine (5,3) holding a tank. */
function makeLevel(extra: Partial<CompiledLevel> = {}): CompiledLevel {
  const terrain = Array.from({ length: HEIGHT }, () => Array<string>(WIDTH).fill('floor'));
  terrain[1][1] = 'button_brown';
  terrain[1][5] = 'trap';
  terrain[3][1] = 'button_red';
  terrain[3][5] = 'clone_machine';
  return {
    id: 'classic_link_edges',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { x: 0, y: 0, dir: 'S' },
    terrain,
    items: terrain.map((row) => row.map(() => null)),
    entities: [{ x: 5, y: 3, type: 'tank', dir: 'S' }],
    trapLinks: [],
    cloneLinks: [],
    ...extra
  };
}

const hasFallback = (level: CompiledLevel, x: number, y: number, system: string): boolean =>
  deviceRelations(level, x, y).controls.some((r) => r.system === system && r.fallback === true);

beforeEach(() => {
  loadTestConfigs();
});

describe('device relations on classic levels', () => {
  it('keeps both fallback edges on a native level', () => {
    const level = makeLevel();
    expect(hasFallback(level, 1, 1, 'trap')).toBe(true);
    expect(hasFallback(level, 1, 3, 'clone')).toBe(true);
  });

  it('drops both fallback edges on a classic CC1 level', () => {
    const level = makeLevel({ rulesFlavor: 'cc' });
    expect(hasFallback(level, 1, 1, 'trap')).toBe(false);
    expect(hasFallback(level, 1, 3, 'clone')).toBe(false);
    expect(deviceRelations(level, 5, 1).controlledBy).toEqual([]);
  });

  it('drops only the trap fallback on a CC2-engine level', () => {
    const level = makeLevel({ rulesFlavor: 'cc', cc2: {} as CompiledLevel['cc2'] });
    expect(hasFallback(level, 1, 1, 'trap')).toBe(false);
    expect(hasFallback(level, 1, 3, 'clone')).toBe(true);
  });

  it('keeps the explicit link edges on a classic level', () => {
    const level = makeLevel({
      rulesFlavor: 'cc',
      trapLinks: [{ buttonX: 1, buttonY: 1, trapX: 5, trapY: 1 }],
      cloneLinks: [{ buttonX: 1, buttonY: 3, clonerX: 5, clonerY: 3, templateType: 'tank', templateDir: 'E' }]
    });
    expect(deviceRelations(level, 1, 1).controls.some((r) => r.system === 'trap' && r.kind === 'link')).toBe(true);
    expect(deviceRelations(level, 1, 3).controls.some((r) => r.system === 'clone' && r.kind === 'link')).toBe(true);
  });
});

describe('clone_button_nothing on classic levels', () => {
  const issuesOf = (level: CompiledLevel): ValidationIssue[] => {
    const issues: ValidationIssue[] = [];
    checkButtonsWithoutEffect(level, issues);
    return issues;
  };

  it('is silent on a native level when a machine holds a template', () => {
    expect(issuesOf(makeLevel()).some((i) => i.i18nKey === CLONE_NOTHING_KEY)).toBe(false);
  });

  it('flags an unlinked red button on a classic CC1 level even with a template', () => {
    expect(issuesOf(makeLevel({ rulesFlavor: 'cc' })).some((i) => i.i18nKey === CLONE_NOTHING_KEY)).toBe(true);
  });

  it('stays silent on a CC2-engine level with a template', () => {
    expect(issuesOf(makeLevel({ rulesFlavor: 'cc', cc2: {} as CompiledLevel['cc2'] })).some((i) => i.i18nKey === CLONE_NOTHING_KEY)).toBe(false);
  });

  it('does not flag a linked red button on a classic level', () => {
    const level = makeLevel({
      rulesFlavor: 'cc',
      cloneLinks: [{ buttonX: 1, buttonY: 3, clonerX: 5, clonerY: 3, templateType: 'tank', templateDir: 'E' }]
    });
    expect(issuesOf(level).some((i) => i.i18nKey === CLONE_NOTHING_KEY)).toBe(false);
  });
});

describe('firstValidLinksOf', () => {
  it('keeps the first link per button whose top tile is a trap and drops the rest', () => {
    const level = makeLevel();
    const tileAt = (x: number, y: number) => ConfigRegistry.getTile(level.terrain[y]?.[x]);
    const links = [
      { buttonX: 1, buttonY: 1, trapX: 2, trapY: 2 },
      { buttonX: 1, buttonY: 1, trapX: 5, trapY: 1 },
      { buttonX: 1, buttonY: 1, trapX: 5, trapY: 1 },
      { buttonX: 0, buttonY: 1, trapX: 99, trapY: 1 },
      { buttonX: 0, buttonY: 1, trapX: 5, trapY: 1 }
    ];
    const kept = firstValidLinksOf(links, (l) => ({ x: l.trapX, y: l.trapY }), tileAt, (tile) => tile.isTrap === true);
    expect(kept).toEqual([links[1], links[4]]);
  });
});

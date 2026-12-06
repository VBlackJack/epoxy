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
import { classicIgnoredLinks, classicTakeover, deviceRelations } from './DeviceRelations';
import { firstValidLinksOf } from './epoxy/ccRules';
import { checkButtonsWithoutEffect, checkMechanisms } from './mechanismChecks';
import { checkLinkEndpoints } from './structureChecks';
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

describe('trap_never_opens on classic levels', () => {
  const NEVER_OPENS_KEY = 'validator.issues.trap_never_opens.label';
  const NO_BUTTON_KEY = 'validator.issues.trap_no_button.label';
  const LINKED_TRAP = { x: 5, y: 1 };
  const UNLINKED_TRAP = { x: 6, y: 2 };
  const linkToFirstTrap = [{ buttonX: 1, buttonY: 1, trapX: LINKED_TRAP.x, trapY: LINKED_TRAP.y }];

  /** The makeLevel layout with one more trap tile (the given id) at the unlinked cell. */
  const withSecondTrap = (extra: Partial<CompiledLevel> = {}, trapId = 'trap'): CompiledLevel => {
    const level = makeLevel(extra);
    level.terrain[UNLINKED_TRAP.y][UNLINKED_TRAP.x] = trapId;
    return level;
  };
  const issuesOf = (level: CompiledLevel): ValidationIssue[] => {
    const issues: ValidationIssue[] = [];
    checkMechanisms(level, issues);
    return issues;
  };
  const keysOf = (level: CompiledLevel): string[] => issuesOf(level).map((i) => i.i18nKey);

  it('flags the unlinked trap on a CC1-flavour level whose brown button is linked to another trap', () => {
    const issues = issuesOf(withSecondTrap({ rulesFlavor: 'cc', trapLinks: linkToFirstTrap }));
    const issue = issues.find((i) => i.i18nKey === NEVER_OPENS_KEY);
    expect(issue?.params).toEqual({ x: UNLINKED_TRAP.x, y: UNLINKED_TRAP.y, count: 1 });
  });

  it('flags the unlinked trap on a level with a cc2 record', () => {
    expect(keysOf(withSecondTrap({ cc2: {} as CompiledLevel['cc2'], trapLinks: linkToFirstTrap }))).toContain(NEVER_OPENS_KEY);
  });

  it('is silent on a native Epoxy level', () => {
    expect(keysOf(withSecondTrap({ trapLinks: linkToFirstTrap }))).not.toContain(NEVER_OPENS_KEY);
  });

  it('is silent when every trap is linked', () => {
    expect(keysOf(makeLevel({ rulesFlavor: 'cc', trapLinks: linkToFirstTrap }))).not.toContain(NEVER_OPENS_KEY);
  });

  it('does not double trap_no_button when the level has no brown button', () => {
    const level = makeLevel({ rulesFlavor: 'cc' });
    level.terrain[1][1] = 'floor';
    const keys = keysOf(level);
    expect(keys).toContain(NO_BUTTON_KEY);
    expect(keys).not.toContain(NEVER_OPENS_KEY);
  });

  it('is silent for a sealed trap', () => {
    expect(keysOf(withSecondTrap({ rulesFlavor: 'cc', trapLinks: linkToFirstTrap }, 'trap_sealed'))).not.toContain(NEVER_OPENS_KEY);
  });

  it('is silent for a wired trap that a signal link ends on', () => {
    const level = withSecondTrap(
      { rulesFlavor: 'cc', trapLinks: linkToFirstTrap, signalLinks: [{ fromX: 2, fromY: 2, toX: UNLINKED_TRAP.x, toY: UNLINKED_TRAP.y }] },
      'trap_wired'
    );
    expect(keysOf(level)).not.toContain(NEVER_OPENS_KEY);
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

describe('links the game ignores on a classic CC1 level', () => {
  const IGNORED_KEY = 'validator.issues.link_ignored_classic.label';
  const SECOND_TRAP = { x: 6, y: 2 };
  const SECOND_MACHINE = { x: 6, y: 4 };
  const trapLink = (trapX: number, trapY: number) => ({ buttonX: 1, buttonY: 1, trapX, trapY });
  const cloneLink = (clonerX: number, clonerY: number) => ({ buttonX: 1, buttonY: 3, clonerX, clonerY, templateType: 'tank', templateDir: 'E' as const });

  /** The makeLevel layout with a second trap and a second clone machine, both buttons linked to both. */
  const doubleLinked = (extra: Partial<CompiledLevel> = {}): CompiledLevel => {
    const level = makeLevel({
      trapLinks: [trapLink(5, 1), trapLink(SECOND_TRAP.x, SECOND_TRAP.y)],
      cloneLinks: [cloneLink(5, 3), cloneLink(SECOND_MACHINE.x, SECOND_MACHINE.y)],
      ...extra
    });
    level.terrain[SECOND_TRAP.y][SECOND_TRAP.x] = 'trap';
    level.terrain[SECOND_MACHINE.y][SECOND_MACHINE.x] = 'clone_machine';
    return level;
  };
  const ignoredFlags = (level: CompiledLevel, x: number, y: number, system: string): Array<boolean> =>
    deviceRelations(level, x, y).controls.filter((r) => r.system === system && r.kind === 'link').map((r) => r.ignored === true);
  const infoOf = (level: CompiledLevel): ValidationIssue[] => {
    const issues: ValidationIssue[] = [];
    checkLinkEndpoints(level, issues);
    return issues.filter((i) => i.i18nKey === IGNORED_KEY);
  };

  it('ignores the second trap link and the second clone link of a button on CC1', () => {
    const level = doubleLinked({ rulesFlavor: 'cc' });
    const ignored = classicIgnoredLinks(level);
    expect([...ignored.trap]).toEqual([level.trapLinks[1]]);
    expect([...ignored.clone]).toEqual([level.cloneLinks[1]]);
    // Here the order comes from the coordinates (the trap cells differ); the flag only breaks ties between equal cells.
    expect(ignoredFlags(level, 1, 1, 'trap')).toEqual([false, true]);
    expect(ignoredFlags(level, 1, 3, 'clone')).toEqual([false, true]);
    expect(deviceRelations(level, SECOND_TRAP.x, SECOND_TRAP.y).controlledBy.every((r) => r.ignored === true)).toBe(true);
  });

  it('collapses a duplicate link to the same target onto the kept, non-ignored relation', () => {
    const level = makeLevel({ rulesFlavor: 'cc', trapLinks: [trapLink(5, 1), trapLink(5, 1)] });
    expect(classicIgnoredLinks(level).trap.size).toBe(1);
    expect(ignoredFlags(level, 1, 1, 'trap')).toEqual([false]);
    expect(deviceRelations(level, 5, 1).controlledBy.map((r) => r.ignored === true)).toEqual([false]);
  });

  it('ignores nothing on a native level or on a CC2 level', () => {
    for (const level of [doubleLinked(), doubleLinked({ rulesFlavor: 'cc', cc2: {} as CompiledLevel['cc2'] })]) {
      expect(classicIgnoredLinks(level).trap.size).toBe(0);
      expect(classicIgnoredLinks(level).clone.size).toBe(0);
      expect(ignoredFlags(level, 1, 1, 'trap')).toEqual([false, false]);
      expect(ignoredFlags(level, 1, 3, 'clone')).toEqual([false, false]);
    }
  });

  it('skips an invalid first link, so the next valid one is the one the game works', () => {
    const level = makeLevel({ rulesFlavor: 'cc', trapLinks: [trapLink(2, 2), trapLink(5, 1)] });
    expect([...classicIgnoredLinks(level).trap]).toEqual([level.trapLinks[0]]);
    const flagOf = (x: number, y: number): boolean | undefined =>
      deviceRelations(level, 1, 1).controls.find((r) => r.x === x && r.y === y)?.ignored === true;
    expect(flagOf(2, 2)).toBe(true);
    expect(flagOf(5, 1)).toBe(false);
  });

  it('lets a link to a sealed trap use the button slot', () => {
    const level = doubleLinked({ rulesFlavor: 'cc', cloneLinks: [] });
    level.terrain[1][5] = 'trap_sealed';
    expect([...classicIgnoredLinks(level).trap]).toEqual([level.trapLinks[1]]);
  });

  it('gives the validator an info for each ignored link to a valid target', () => {
    const level = doubleLinked({ rulesFlavor: 'cc' });
    const found = infoOf(level);
    expect(found.map((i) => i.severity)).toEqual(['info', 'info']);
    expect(found.map((i) => i.params)).toEqual([
      { x: 1, y: 1, targetX: SECOND_TRAP.x, targetY: SECOND_TRAP.y },
      { x: 1, y: 3, targetX: SECOND_MACHINE.x, targetY: SECOND_MACHINE.y }
    ]);
    expect(infoOf(doubleLinked())).toEqual([]);
  });

  it('gives no info when the ignored link targets an invalid cell or a sealed trap', () => {
    const invalid = makeLevel({ rulesFlavor: 'cc', trapLinks: [trapLink(5, 1), trapLink(2, 2)], cloneLinks: [cloneLink(5, 3), cloneLink(3, 3)] });
    expect(infoOf(invalid)).toEqual([]);
    const sealed = makeLevel({ rulesFlavor: 'cc', trapLinks: [trapLink(5, 1), trapLink(SECOND_TRAP.x, SECOND_TRAP.y)] });
    sealed.terrain[SECOND_TRAP.y][SECOND_TRAP.x] = 'trap_sealed';
    expect(infoOf(sealed)).toEqual([]);
  });

  describe('classicTakeover', () => {
    const without = (level: CompiledLevel, system: 'trap' | 'clone', index: number): CompiledLevel =>
      system === 'trap'
        ? { ...level, trapLinks: level.trapLinks.filter((_, i) => i !== index) }
        : { ...level, cloneLinks: level.cloneLinks.filter((_, i) => i !== index) };

    it('names the second trap once the working link is removed', () => {
      const before = doubleLinked({ rulesFlavor: 'cc' });
      expect(classicTakeover(before, without(before, 'trap', 0), 'trap', { x: 1, y: 1 })).toEqual(SECOND_TRAP);
    });

    it('names the second clone machine once the working link is removed', () => {
      const before = doubleLinked({ rulesFlavor: 'cc' });
      expect(classicTakeover(before, without(before, 'clone', 0), 'clone', { x: 1, y: 3 })).toEqual(SECOND_MACHINE);
    });

    it('is null when the removed link was an ignored one', () => {
      const before = doubleLinked({ rulesFlavor: 'cc' });
      expect(classicTakeover(before, without(before, 'trap', 1), 'trap', { x: 1, y: 1 })).toBeNull();
      expect(classicTakeover(before, without(before, 'clone', 1), 'clone', { x: 1, y: 3 })).toBeNull();
    });

    it('is null on a native level and on a level with a CC2 record', () => {
      for (const before of [doubleLinked(), doubleLinked({ rulesFlavor: 'cc', cc2: {} as CompiledLevel['cc2'] })]) {
        expect(classicTakeover(before, without(before, 'trap', 0), 'trap', { x: 1, y: 1 })).toBeNull();
        expect(classicTakeover(before, without(before, 'clone', 0), 'clone', { x: 1, y: 3 })).toBeNull();
      }
    });

    it('skips an invalid next target and names the first valid one', () => {
      const before = makeLevel({ rulesFlavor: 'cc', trapLinks: [trapLink(5, 1), trapLink(2, 2), trapLink(SECOND_TRAP.x, SECOND_TRAP.y)] });
      before.terrain[SECOND_TRAP.y][SECOND_TRAP.x] = 'trap';
      expect(classicTakeover(before, without(before, 'trap', 0), 'trap', { x: 1, y: 1 })).toEqual(SECOND_TRAP);
    });
  });
});

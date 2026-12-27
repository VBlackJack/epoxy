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
import en from '../locales/en.json';
import { BUILTIN_PACK_IDS, CAMPAIGN_CHAPTER_PACK_IDS } from '../config/constants';
import { ConfigRegistry } from '../config/ConfigRegistry';
import type { LevelPack } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { fillPackSelect, groupPacks, type PackGroup } from './packPicker';

const CHAPTERS = 'app.packs.group.chapters.label';
const EPOXY = 'app.packs.group.epoxy.label';
const COMMUNITY = 'app.packs.group.community.label';
const YOURS = 'app.packs.group.yours.label';
/** The number in the English name of a chapter pack. */
const CHAPTER_NAME = /^Campaign Chapter (\d+)/;

const pack = (id: string, builtIn: boolean): LevelPack => ({ id, name: id, builtIn, levels: [] });
const idsOf = (groups: PackGroup[], key: string): string[] =>
  groups.find((group) => group.i18nKey === key)?.packs.map((p) => p.id) ?? [];
const englishName = (i18nKey: string): string =>
  String(i18nKey.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], en));

beforeEach(() => {
  loadTestConfigs();
  ConfigRegistry.setPlaytestPacksVisible(false);
});

describe('groupPacks', () => {
  it('puts the campaign chapters first, in play order, whatever the order given', () => {
    const groups = groupPacks([...ConfigRegistry.getAllPacks()].reverse(), new Set());
    expect(groups[0].i18nKey).toBe(CHAPTERS);
    expect(groups[0].packs.map((p) => p.id)).toEqual(CAMPAIGN_CHAPTER_PACK_IDS);
  });

  it.each([false, true])('lists every pack exactly once (Playtest mode %s)', (playtest) => {
    ConfigRegistry.setPlaytestPacksVisible(playtest);
    const packs = ConfigRegistry.getAllPacks();
    const listed = groupPacks(packs, new Set()).flatMap((group) => group.packs.map((p) => p.id));
    expect([...listed].sort()).toEqual(packs.map((p) => p.id).sort());
  });

  it('keeps the tutorial with the other Epoxy packs, in registry order', () => {
    ConfigRegistry.setPlaytestPacksVisible(true);
    const groups = groupPacks(ConfigRegistry.getAllPacks(), new Set());
    expect(idsOf(groups, EPOXY).slice(0, 3)).toEqual([
      BUILTIN_PACK_IDS.CAMPAIGN,
      BUILTIN_PACK_IDS.TUTORIAL,
      BUILTIN_PACK_IDS.EXCAVATION
    ]);
  });

  it('separates the community packs from the player packs', () => {
    const packs = [pack('bundled_dat', true), pack('imported', false), pack(BUILTIN_PACK_IDS.PROCEDURAL, true)];
    const groups = groupPacks(packs, new Set(['bundled_dat']));
    expect(groups.map((group) => group.i18nKey)).toEqual([EPOXY, COMMUNITY, YOURS]);
    expect(idsOf(groups, COMMUNITY)).toEqual(['bundled_dat']);
    expect(idsOf(groups, YOURS)).toEqual(['imported']);
  });

  it('keeps the other chapters in order when one is missing, and draws no empty group', () => {
    const packs = [pack(BUILTIN_PACK_IDS.OBSERVATORY, true), pack(BUILTIN_PACK_IDS.DUNGEON, true)];
    const groups = groupPacks(packs, new Set());
    expect(groups.map((group) => group.i18nKey)).toEqual([CHAPTERS]);
    expect(idsOf(groups, CHAPTERS)).toEqual([BUILTIN_PACK_IDS.DUNGEON, BUILTIN_PACK_IDS.OBSERVATORY]);
  });

  it('has every built-in chapter pack at its number in the chapter list', () => {
    const chapters = ConfigRegistry.getAllPacks()
      .map((p) => ({ id: p.id, match: p.i18nKey ? englishName(p.i18nKey).match(CHAPTER_NAME) : null }))
      .filter((p) => p.match);
    expect(chapters).toHaveLength(CAMPAIGN_CHAPTER_PACK_IDS.length);
    for (const { id, match } of chapters) expect(CAMPAIGN_CHAPTER_PACK_IDS[Number(match?.[1]) - 1]).toBe(id);
  });

  it('leaves the pack of a new player on the Epoxy campaign', () => {
    expect(ConfigRegistry.getActivePackId()).toBe(BUILTIN_PACK_IDS.CAMPAIGN);
  });
});

describe('fillPackSelect', () => {
  it('draws a heading per group, selects the active pack and lets it be changed', () => {
    const select = document.createElement('select');
    const groups = groupPacks([pack('mine', false), pack(BUILTIN_PACK_IDS.DUNGEON, true)], new Set());
    fillPackSelect(select, groups, 'mine', (p) => p.name, (key) => key);
    fillPackSelect(select, groups, 'mine', (p) => p.name, (key) => key);
    expect(Array.from(select.querySelectorAll('optgroup'), (g) => g.label)).toEqual([CHAPTERS, YOURS]);
    expect(Array.from(select.options, (o) => o.value)).toEqual([BUILTIN_PACK_IDS.DUNGEON, 'mine']);
    expect(select.value).toBe('mine');
    select.value = BUILTIN_PACK_IDS.DUNGEON;
    expect(select.value).toBe(BUILTIN_PACK_IDS.DUNGEON);
  });
});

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

import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { FLAG_ON } from '../playtest/PlaytestStore';
import { resolveSavedLevel } from '../storage/persistedState';
import { createTestBundle, loadTestConfigs } from '../test/loadTestConfigs';
import { getPilotLevels, PILOT_LEVEL_ID_PREFIX, RETIRED_PILOT_PACK_ID } from '../test/pilotCorpus';
import { resolveMessage, TranslationNode } from '../i18n/messageFormat';
import enLocale from '../locales/en.json';
import frLocale from '../locales/fr.json';
import * as constants from './constants';
import { BUILTIN_PACK_IDS, PLAYTEST_ONLY_PACK_IDS, RETIRED_PACK_IDS, TUTORIAL_LEVEL_ID_PREFIX } from './constants';
import { ConfigRegistry } from './ConfigRegistry';
import { findPilotConfigErrors } from './ConfigValidation';

const PILOT_CHAPTER = { id: 'p', titleKey: 't', subtitleKey: 's' };

describe('playtest-only pack config', () => {
  afterEach(() => {
    ConfigRegistry.setPlaytestPacksVisible(false);
    vi.restoreAllMocks();
  });

  it('is hidden until it is made visible, and then sits right after the campaign', () => {
    loadTestConfigs();
    expect(ConfigRegistry.getAllPacks().map((p) => p.id)).not.toContain(BUILTIN_PACK_IDS.TUTORIAL);
    expect(ConfigRegistry.setPlaytestPacksVisible(true)).toBe(true);
    const ids = ConfigRegistry.getAllPacks().map((p) => p.id);
    expect(ids.slice(0, 3)).toEqual([BUILTIN_PACK_IDS.CAMPAIGN, BUILTIN_PACK_IDS.TUTORIAL, BUILTIN_PACK_IDS.EXCAVATION]);
    expect(ids).not.toContain(RETIRED_PILOT_PACK_ID);
    expect(ConfigRegistry.setPlaytestPacksVisible(true)).toBe(false);
  });

  it('plays the tutorial levels and chapters once the pack is active', () => {
    loadTestConfigs();
    ConfigRegistry.setPlaytestPacksVisible(true);
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.TUTORIAL);
    expect(ConfigRegistry.getActivePackId()).toBe(BUILTIN_PACK_IDS.TUTORIAL);
    const levels = ConfigRegistry.getLevels();
    expect(levels.length).toBeGreaterThan(0);
    expect(levels.every((level) => level.id.startsWith(TUTORIAL_LEVEL_ID_PREFIX))).toBe(true);
    expect(ConfigRegistry.getActivePackChapters().flatMap((c) => c.levels)).toEqual(levels.map((l) => l.id));
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.CAMPAIGN);
    expect(ConfigRegistry.getActivePackChapters()).toBe(ConfigRegistry.getCampaignChapters());
  });

  it('falls back to the campaign when hidden while active', () => {
    loadTestConfigs();
    ConfigRegistry.setPlaytestPacksVisible(true);
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.TUTORIAL);
    ConfigRegistry.setPlaytestPacksVisible(false);
    expect(ConfigRegistry.getActivePackId()).toBe(BUILTIN_PACK_IDS.CAMPAIGN);
    expect(ConfigRegistry.getLevels()).toEqual(ConfigRegistry.getAllPacks()[0].levels);
  });

  it('ignores a tutorial with a wrongly prefixed level, and warns', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bundle = createTestBundle();
    bundle.tutorialLevels = { levels: [{ ...bundle.levels.levels[0] }] };
    bundle.tutorialCampaign = { chapters: [{ ...PILOT_CHAPTER, levels: [bundle.levels.levels[0].id] }] };
    ConfigRegistry.applyConfigs(bundle);
    ConfigRegistry.setPlaytestPacksVisible(true);
    expect(ConfigRegistry.getAllPacks().map((p) => p.id)).not.toContain(BUILTIN_PACK_IDS.TUTORIAL);
    expect(ConfigRegistry.getTutorialLevels()).toEqual([]);
    expect(warn).toHaveBeenCalled();
  });

  it('has no tutorial pack when the bundle carries none', () => {
    const bundle = createTestBundle();
    delete bundle.tutorialLevels;
    delete bundle.tutorialCampaign;
    ConfigRegistry.applyConfigs(bundle);
    ConfigRegistry.setPlaytestPacksVisible(true);
    expect(ConfigRegistry.getAllPacks().map((p) => p.id)).not.toContain(BUILTIN_PACK_IDS.TUTORIAL);
    expect(ConfigRegistry.getTutorialChapters()).toEqual([]);
  });
});

describe('save slot per pack', () => {
  afterEach(() => {
    ConfigRegistry.setPlaytestPacksVisible(false);
  });

  it('keeps the historical slot for the campaign and gives the pilot its own', () => {
    loadTestConfigs();
    const base = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.saveSlotKey);
    expect(ConfigRegistry.getSaveSlotKey(BUILTIN_PACK_IDS.CAMPAIGN)).toBe(base);
    expect(ConfigRegistry.getSaveSlotKey(RETIRED_PILOT_PACK_ID)).not.toBe(base);
    expect(ConfigRegistry.getSaveSlotKey(RETIRED_PILOT_PACK_ID)).toContain(RETIRED_PILOT_PACK_ID);
  });
});

describe('resume points of the campaign and the pilot', () => {
  it('resumes each pack only from a record written for it', () => {
    const campaignLevels = [{ id: 'epoxy_c_1' }, { id: 'epoxy_c_2' }, { id: 'epoxy_c_3' }];
    const pilotLevels = [{ id: 'epoxy_p_1' }, { id: 'epoxy_p_2' }];
    const campaignSave = { packId: BUILTIN_PACK_IDS.CAMPAIGN, levelIndex: 2, levelId: 'epoxy_c_3' };
    const pilotSave = { packId: RETIRED_PILOT_PACK_ID, levelIndex: 1, levelId: 'epoxy_p_2' };
    expect(resolveSavedLevel(campaignSave, BUILTIN_PACK_IDS.CAMPAIGN, campaignLevels)).toBe(2);
    expect(resolveSavedLevel(pilotSave, RETIRED_PILOT_PACK_ID, pilotLevels)).toBe(1);
    // Leaving the pilot must not resume the campaign from a pilot record, nor the reverse.
    expect(resolveSavedLevel(pilotSave, BUILTIN_PACK_IDS.CAMPAIGN, campaignLevels)).toBeNull();
    expect(resolveSavedLevel(campaignSave, RETIRED_PILOT_PACK_ID, pilotLevels)).toBeNull();
  });
});

describe('pilot config validation', () => {
  const ok = { chapters: [{ ...PILOT_CHAPTER, levels: ['epoxy_p_1'] }] };

  it('accepts a prefixed pilot', () => {
    expect(findPilotConfigErrors([{ id: 'epoxy_p_1' }], ok, ['epoxy_c_1'], PILOT_LEVEL_ID_PREFIX)).toEqual([]);
  });

  it('accepts an empty pilot', () => {
    expect(findPilotConfigErrors([], { chapters: [] }, ['epoxy_c_1'], PILOT_LEVEL_ID_PREFIX)).toEqual([]);
  });

  it('refuses a missing prefix, a campaign id, a duplicate and an unknown chapter level', () => {
    const errors = findPilotConfigErrors(
      [{ id: 'epoxy_p_1' }, { id: 'epoxy_p_1' }, { id: 'other' }, { id: 'epoxy_p_2' }],
      { chapters: [{ ...PILOT_CHAPTER, levels: ['epoxy_p_1', 'ghost'] }] },
      ['epoxy_p_2'],
      PILOT_LEVEL_ID_PREFIX
    );
    expect(errors).toEqual([
      'levels[1]: duplicate id epoxy_p_1',
      'levels[2]: id must start with epoxy_p_',
      'levels[3]: id epoxy_p_2 is a campaign level',
      'chapters[0]: unknown level ghost'
    ]);
  });
});

describe('playtest-only and retired packs at load time', () => {
  afterEach(() => {
    ConfigRegistry.setPlaytestPacksVisible(false);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Serves the shipped configs from disk, except the files named in `missing`, which answer 404; `stored` seeds localStorage. */
  function stubFetch(missing: string[], stored: Record<string, string> = {}, requested: string[] = []): void {
    const store = new Map(Object.entries(stored));
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key)
    });
    vi.stubGlobal('fetch', async (url: string) => {
      requested.push(url);
      const file = url.split('/').pop() ?? '';
      if (missing.includes(file)) return { ok: false, status: 404, json: async () => ({}) };
      const path = resolve(__dirname, '../../public/configs', file);
      return { ok: true, status: 200, json: async () => JSON.parse(readFileSync(path, 'utf-8')) };
    });
  }

  function playtestKey(): string {
    loadTestConfigs();
    return ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.playtestEnabledKey);
  }

  it('loads the game without the tutorial files and offers no tutorial pack', async () => {
    const requested: string[] = [];
    stubFetch(['tutorial-levels.json', 'tutorial-campaign.json'], { [playtestKey()]: FLAG_ON }, requested);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await ConfigRegistry.loadAll();
    expect(ConfigRegistry.getLevels().length).toBeGreaterThan(0);
    expect(ConfigRegistry.getAllPacks().map((p) => p.id)).not.toContain(BUILTIN_PACK_IDS.TUTORIAL);
    expect(requested.length).toBeGreaterThan(0);
    expect(requested.filter((url) => url.includes('pilot-'))).toEqual([]);
  });

  it('keeps the tutorial hidden while Playtest mode is off', async () => {
    stubFetch([]);
    await ConfigRegistry.loadAll();
    expect(ConfigRegistry.getTutorialLevels().length).toBeGreaterThan(0);
    expect(ConfigRegistry.getAllPacks().map((p) => p.id)).not.toContain(BUILTIN_PACK_IDS.TUTORIAL);
  });

  it('forgets a saved pilot pack when Playtest mode is off', async () => {
    loadTestConfigs();
    const activeKey = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.activePackKey);
    stubFetch([], { [activeKey]: RETIRED_PILOT_PACK_ID });
    await ConfigRegistry.loadAll();
    expect(ConfigRegistry.getActivePackId()).toBe(BUILTIN_PACK_IDS.CAMPAIGN);
    expect(localStorage.getItem(activeKey)).toBe(BUILTIN_PACK_IDS.CAMPAIGN);
  });

  it('lists the tutorial and no retired pack when Playtest mode was left on', async () => {
    stubFetch([], { [playtestKey()]: FLAG_ON });
    await ConfigRegistry.loadAll();
    const ids = ConfigRegistry.getAllPacks().map((p) => p.id);
    expect(ids).toContain(BUILTIN_PACK_IDS.TUTORIAL);
    expect(ids).not.toContain(RETIRED_PILOT_PACK_ID);
  });

  it('sends a saved retired pack to the campaign with Playtest mode on, and leaves its records untouched', async () => {
    loadTestConfigs();
    const { storage } = ConfigRegistry.getGame();
    const activeKey = ConfigRegistry.getStorageKey(storage.activePackKey);
    const records = {
      [ConfigRegistry.getStorageKey(storage.highScoresKey)]: '{"epoxy_p_1":{ "score": 1200 }}',
      [ConfigRegistry.getSaveSlotKey(RETIRED_PILOT_PACK_ID)]: '{ "packId": "epoxy_pilot", "levelIndex": 4, "levelId": "epoxy_p_5" }'
    };
    stubFetch([], { ...records, [activeKey]: RETIRED_PILOT_PACK_ID, [playtestKey()]: FLAG_ON });
    await ConfigRegistry.loadAll();
    expect(ConfigRegistry.getActivePackId()).toBe(BUILTIN_PACK_IDS.CAMPAIGN);
    expect(localStorage.getItem(activeKey)).toBe(BUILTIN_PACK_IDS.CAMPAIGN);
    for (const [key, value] of Object.entries(records)) expect(localStorage.getItem(key)).toBe(value);
  });

  it('keeps the stored value of an unknown pack that is not retired', async () => {
    loadTestConfigs();
    const activeKey = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.activePackKey);
    stubFetch([], { [activeKey]: 'user_pack_1' });
    await ConfigRegistry.loadAll();
    expect(ConfigRegistry.getActivePackId()).toBe(BUILTIN_PACK_IDS.CAMPAIGN);
    expect(localStorage.getItem(activeKey)).toBe('user_pack_1');
  });

  it('never lists a retired pack, with Playtest mode on or off', () => {
    expect(RETIRED_PACK_IDS).toContain('epoxy_pilot');
    loadTestConfigs();
    for (const visible of [false, true]) {
      ConfigRegistry.setPlaytestPacksVisible(visible);
      const ids = ConfigRegistry.getAllPacks().map((p) => p.id);
      expect(ids.filter((id) => RETIRED_PACK_IDS.includes(id))).toEqual([]);
    }
  });

  it('lets no built-in pack and no shipped level reuse a retired id or the pilot level prefix', async () => {
    stubFetch([], { [playtestKey()]: FLAG_ON });
    await ConfigRegistry.loadAll();
    const packIds: string[] = [...Object.values(BUILTIN_PACK_IDS), ...ConfigRegistry.getAllPacks().map((p) => p.id)];
    expect(packIds.filter((id) => RETIRED_PACK_IDS.includes(id))).toEqual([]);
    expect(PLAYTEST_ONLY_PACK_IDS.filter((id) => RETIRED_PACK_IDS.includes(id))).toEqual([]);

    const prefixes = Object.entries(constants).filter(([name]) => name.endsWith('_LEVEL_ID_PREFIX'));
    expect(prefixes.length).toBeGreaterThan(0);
    expect(prefixes.map(([, prefix]) => prefix)).not.toContain(PILOT_LEVEL_ID_PREFIX);

    const configs = resolve(__dirname, '../../public/configs');
    const fileIds = readdirSync(configs)
      .filter((file) => file.endsWith('.json'))
      .flatMap((file) => {
        const { levels } = JSON.parse(readFileSync(resolve(configs, file), 'utf-8')) as { levels?: unknown };
        return Array.isArray(levels) ? (levels as { id: string }[]).map((level) => level.id) : [];
      });
    const packLevelIds = ConfigRegistry.getAllPacks().flatMap((p) => p.levels.map((level) => level.id));
    expect(fileIds.length).toBeGreaterThan(0);
    expect([...fileIds, ...packLevelIds].filter((id) => id.startsWith(PILOT_LEVEL_ID_PREFIX))).toEqual([]);
  });
});

describe('texts of the retired pilot levels', () => {
  it('still resolves every title and hint in both languages, for the copies players keep in their own packs', () => {
    loadTestConfigs();
    const levels = getPilotLevels();
    expect(levels).toHaveLength(60);
    const keys = levels.flatMap((level) => [level.titleKey, level.hintKey]);
    for (const locale of [enLocale, frLocale] as TranslationNode[]) {
      expect(keys.filter((key) => !key || resolveMessage(locale, key) === undefined)).toEqual([]);
    }
  });
});

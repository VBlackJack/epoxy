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

import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ConfigRegistry } from '../../config/ConfigRegistry';
import { getPilotLevels } from '../pilotCorpus';
import type { CompiledLevel, LevelBlueprint } from '../../core/types';
import { loadCc2Lane } from '../cc2LaneFixture';
import flipShowcase from '../fixtures/flipShowcase.json';
import laserShowcase from '../fixtures/laserShowcase.json';
import mechanicsShowcase from '../fixtures/mechanicsShowcase.json';
import railShowcase from '../fixtures/railShowcase.json';
import relayShowcase from '../fixtures/relayShowcase.json';
import signalShowcase from '../fixtures/signalShowcase.json';
import stoneShowcase from '../fixtures/stoneShowcase.json';
import tokenShowcase from '../fixtures/tokenShowcase.json';
import wispShowcase from '../fixtures/wispShowcase.json';

/** The families of levels the GameEngine fuzz walks. */
export type CorpusGroup = 'campaign' | 'pilot' | 'citadel' | 'excavation' | 'tutorial' | 'showcase' | 'cc2-lane' | 'ideas' | 'dungeon' | 'icefield' | 'observatory' | 'works' | 'volcano' | 'marsh' | 'station' | 'power' | 'laboratory' | 'treasure';

/** One level of a corpus, loaded on demand (a lane is imported through the real CC2 importer, which is asynchronous). `L` is the engine's level type. */
export interface CorpusEntry<L = CompiledLevel> {
  group: CorpusGroup;
  id: string;
  load: () => Promise<L>;
}

/** Rulesets GameEngine does not play: the engine selector hands them to the Lynx and CC3D engines. */
const OTHER_ENGINE_RULESETS: readonly string[] = ['lynx', 'cc3d'];

const LANE_DIR = new URL('../../core/epoxy/__fixtures__/cc2-lanes/', import.meta.url);
const LANE_EXTENSION = '.c2m';

/**
 * The fixed CI sample: written out, never drawn by date, commit or random, so a failure names the same level on every run. It is spread
 * over the whole of each family (early, middle and late levels) rather than taken from the front.
 */
export const CI_SAMPLE: Readonly<Record<Exclude<CorpusGroup, 'showcase' | 'cc2-lane'>, readonly string[]>> = {
  campaign: ['epoxy_c_1', 'epoxy_c_4', 'epoxy_c_8', 'epoxy_c_12', 'epoxy_c_16', 'epoxy_c_20', 'epoxy_c_24', 'epoxy_c_30'],
  pilot: ['epoxy_p_1', 'epoxy_p_6', 'epoxy_p_12', 'epoxy_p_18', 'epoxy_p_24', 'epoxy_p_30', 'epoxy_p_36', 'epoxy_p_43'],
  citadel: ['epoxy_k_1', 'epoxy_k_8', 'epoxy_k_16', 'epoxy_k_24', 'epoxy_k_32', 'epoxy_k_40', 'epoxy_k_50'],
  excavation: ['epoxy_x_1', 'epoxy_x_5', 'epoxy_x_10', 'epoxy_x_15', 'epoxy_x_20'],
  tutorial: ['epoxy_t_move', 'epoxy_t_r_keys', 'epoxy_t_r_ice', 'epoxy_t_r_force', 'epoxy_t_r_teleport', 'epoxy_t_r_tank', 'epoxy_t_r_trap', 'epoxy_t_r_clone'],
  ideas: ['epoxy_i_1', 'epoxy_i_5', 'epoxy_i_10', 'epoxy_i_15'],
  dungeon: ['epoxy_d_1', 'epoxy_d_35', 'epoxy_d_45', 'epoxy_d_55', 'epoxy_d_65', 'epoxy_d_75', 'epoxy_d_85', 'epoxy_d_95'],
  icefield: ['epoxy_f_1', 'epoxy_f_29', 'epoxy_f_45', 'epoxy_f_55', 'epoxy_f_68', 'epoxy_f_75', 'epoxy_f_85', 'epoxy_f_94'],
  observatory: ['epoxy_o_1', 'epoxy_o_28', 'epoxy_o_45', 'epoxy_o_55', 'epoxy_o_66', 'epoxy_o_75', 'epoxy_o_84', 'epoxy_o_94'],
  works: ['epoxy_w_3', 'epoxy_w_14', 'epoxy_w_25', 'epoxy_w_53', 'epoxy_w_63', 'epoxy_w_73', 'epoxy_w_88', 'epoxy_w_100'],
  volcano: ['epoxy_v_6', 'epoxy_v_14', 'epoxy_v_23', 'epoxy_v_35', 'epoxy_v_44', 'epoxy_v_55', 'epoxy_v_89', 'epoxy_v_98'],
  marsh: ['epoxy_m_1', 'epoxy_m_14', 'epoxy_m_25', 'epoxy_m_36', 'epoxy_m_47', 'epoxy_m_63', 'epoxy_m_78', 'epoxy_m_98'],
  station: ['epoxy_g_2', 'epoxy_g_14', 'epoxy_g_25', 'epoxy_g_36', 'epoxy_g_47', 'epoxy_g_63', 'epoxy_g_71', 'epoxy_g_84', 'epoxy_g_100'],
  power: ['epoxy_h_2', 'epoxy_h_14', 'epoxy_h_25', 'epoxy_h_36', 'epoxy_h_47', 'epoxy_h_63', 'epoxy_h_71', 'epoxy_h_84', 'epoxy_h_100'],
  laboratory: ['epoxy_e_2', 'epoxy_e_14', 'epoxy_e_25', 'epoxy_e_36', 'epoxy_e_47', 'epoxy_e_63', 'epoxy_e_71', 'epoxy_e_84', 'epoxy_e_100'],
  treasure: ['epoxy_z_2', 'epoxy_z_14', 'epoxy_z_25', 'epoxy_z_36', 'epoxy_z_47', 'epoxy_z_63', 'epoxy_z_71', 'epoxy_z_84', 'epoxy_z_100']
};

/** Showcase levels of the CI sample: one per mechanic family. */
export const CI_SHOWCASE_IDS: readonly string[] = [
  'mechanics_showcase_1',
  'laser_showcase_1',
  'flip_showcase_1',
  'rail_loop_showcase_1',
  'rail_switch_showcase_1',
  'signals_showcase_1',
  'gates_showcase_1',
  'relay_showcase_1',
  'hurl_stone_showcase_1',
  'toll_token_showcase_1',
  'wisp_showcase_1',
  'turret_showcase_1',
  'puppet_showcase_1',
  'shots_showcase_1',
  'underlays_showcase_1'
];

/** CC2 lanes of the CI sample, by file name without extension: ice, water, teleport, clone, tanks, wires, blobs, held keys. */
export const CI_LANE_NAMES: readonly string[] = [
  'w20_beh_jet_k4',
  'w21_ff_water',
  'w21_ice_water',
  'w22_ctl_slide_water',
  'w22_park_tele',
  'w23_sw_rest_hold2_3',
  'w23_tp_ice_tap4',
  'w25_f0_red',
  'w27_clone_room_block',
  'w28_lbo_green_bomb_glider',
  'w30_btp_chainw_red_fire',
  'w31_bba_ctl_bug',
  'w31r2_pdh_tank_s_h0_t12',
  'w33r2_end_c_tank_b_k16',
  'w35_start_player_walker_a_n',
  'w35y_alone_n',
  'w36r2_bowl_c_d4_o19',
  'w37lfb_k2_ff2_sp_a',
  'w38r2_held2_m_o0'
];

const SHOWCASE_PACKS: readonly { levels: LevelBlueprint[] }[] = [
  mechanicsShowcase,
  laserShowcase,
  flipShowcase,
  railShowcase,
  relayShowcase,
  signalShowcase,
  stoneShowcase,
  tokenShowcase,
  wispShowcase
] as unknown as { levels: LevelBlueprint[] }[];

function playedByGameEngine(level: CompiledLevel): boolean {
  return !OTHER_ENGINE_RULESETS.includes(level.ruleset ?? 'epoxy');
}

function configLevels(group: Exclude<CorpusGroup, 'showcase' | 'cc2-lane'>): CompiledLevel[] {
  switch (group) {
    case 'campaign':
      return ConfigRegistry.getLevels();
    case 'pilot':
      return getPilotLevels();
    case 'citadel':
      return ConfigRegistry.getCitadelLevels();
    case 'excavation':
      return ConfigRegistry.getExcavationLevels();
    case 'tutorial':
      return ConfigRegistry.getTutorialLevels();
    case 'ideas':
      return ConfigRegistry.getIdeasLevels();
    case 'dungeon':
      return ConfigRegistry.getDungeonLevels();
    case 'icefield':
      return ConfigRegistry.getIcefieldLevels();
    case 'observatory':
      return ConfigRegistry.getObservatoryLevels();
    case 'works':
      return ConfigRegistry.getWorksLevels();
    case 'volcano':
      return ConfigRegistry.getVolcanoLevels();
    case 'marsh':
      return ConfigRegistry.getMarshLevels();
    case 'station':
      return ConfigRegistry.getStationLevels();
    case 'power':
      return ConfigRegistry.getPowerLevels();
    case 'laboratory':
      return ConfigRegistry.getLaboratoryLevels();
    case 'treasure':
      return ConfigRegistry.getTreasureLevels();
  }
}

function showcaseEntries(ids: readonly string[] | undefined): CorpusEntry[] {
  const entries: CorpusEntry[] = [];
  for (const pack of SHOWCASE_PACKS) {
    for (const blueprint of pack.levels) {
      if (ids !== undefined && !ids.includes(blueprint.id)) continue;
      entries.push({ group: 'showcase', id: blueprint.id, load: async () => ConfigRegistry.compileBlueprint(blueprint) });
    }
  }
  return entries;
}

function laneEntry(name: string): CorpusEntry {
  return { group: 'cc2-lane', id: name, load: () => loadCc2Lane(name, '') };
}

/** Every tracked CC2 lane file, by name without extension, sorted. */
export function allLaneNames(): string[] {
  return readdirSync(fileURLToPath(LANE_DIR))
    .filter((file) => file.endsWith(LANE_EXTENSION))
    .map((file) => file.slice(0, -LANE_EXTENSION.length))
    .sort();
}

function pick(group: Exclude<CorpusGroup, 'showcase' | 'cc2-lane'>, ids: readonly string[] | undefined): CorpusEntry[] {
  const levels = configLevels(group).filter(playedByGameEngine);
  const chosen = ids === undefined ? levels : ids.map((id) => levels.find((level) => level.id === id) ?? missing(group, id));
  return chosen.map((level) => ({ group, id: level.id, load: async () => level }));
}

function missing(group: string, id: string): never {
  throw new Error(`engineFuzz sample names ${id} but ${group} has no such level: the fixed list needs updating`);
}

/** The fixed CI sample. Call loadTestConfigs() first. A name in the fixed lists that no longer exists throws. */
export function ciCorpus(): CorpusEntry[] {
  const entries: CorpusEntry[] = [];
  for (const group of Object.keys(CI_SAMPLE) as Array<keyof typeof CI_SAMPLE>) entries.push(...pick(group, CI_SAMPLE[group]));
  const showcases = showcaseEntries(CI_SHOWCASE_IDS);
  for (const id of CI_SHOWCASE_IDS) if (!showcases.some((entry) => entry.id === id)) missing('showcase', id);
  entries.push(...showcases);
  const lanes = allLaneNames();
  for (const name of CI_LANE_NAMES) if (!lanes.includes(name)) missing('cc2-lane', name);
  entries.push(...CI_LANE_NAMES.map(laneEntry));
  return entries;
}

/** Every level of every family, for the deep tier. Call loadTestConfigs() first. */
export function fullCorpus(): CorpusEntry[] {
  const entries: CorpusEntry[] = [];
  for (const group of Object.keys(CI_SAMPLE) as Array<keyof typeof CI_SAMPLE>) entries.push(...pick(group, undefined));
  entries.push(...showcaseEntries(undefined));
  entries.push(...allLaneNames().map(laneEntry));
  return entries;
}

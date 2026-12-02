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

import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigRegistry } from '../../config/ConfigRegistry';
import { DatCodec } from '../../formats/DatCodec';
import { applyRulesProfile } from '../../packs/rulesProfile';
import type { CompiledLevel } from '../../core/types';
import { allLaneNames } from './corpora';
import { loadCc2Lane } from '../cc2LaneFixture';

/** The families of levels the Lynx family fuzz walks. */
export type LynxCorpusGroup = 'lynx-dat' | 'lynx-cc2-lane';

/** One level of a Lynx corpus, loaded on demand. */
export interface LynxCorpusEntry {
  group: LynxCorpusGroup;
  id: string;
  load: () => Promise<CompiledLevel>;
}

const PACKS_DIR = resolve(fileURLToPath(new URL('../../../public/packs/', import.meta.url)));

/**
 * The fixed CI sample of the bundled .DAT packs, by level id (every id is `<pack prefix>_level_<n>`). Chosen by counting, in all 754
 * levels, what the rules around the undo and the random generators act on, and covering each pack with its levels richest in them:
 * - tw_intro_level_8: tanks, a clone machine and traps; tw_intro_level_2: ice and force floors with water and fire (the plain intro levels).
 * - cclp1_level_53: ice (about 100 cells), a random force floor, a blob, a walker, a teleport pair, a clone machine, a trap.
 * - cclp1_level_102: 29 blobs, 26 random force floors, 85 traps, 9 clone machines (the heaviest random monster and clone level).
 * - cclp2_level_74: 32 tanks, 25 teeth, 9 blobs, ice, teleports and clone machines.
 * - cclp2_level_79: 7 teleports, 16 walkers, 11 traps.
 * - cclp3_level_146: 10 teleports, 8 clone machines, 67 traps, 30 tanks.
 * - cclp3_level_144: 79 ice cells, 6 teleports, 8 clone machines.
 * - cclp4_level_123: 15 clone machines, 14 tanks, ice and a teleport pair.
 * - cclp4_level_58: 19 random force floors, ice, a blob and walkers.
 * - cclp5_level_77: 7 clone machines, 6 blobs, 39 ice cells, 4 teleports, random force floors.
 */
export const DAT_CI_LEVEL_IDS: readonly string[] = [
  'tw_intro_level_8',
  'tw_intro_level_2',
  'cclp1_level_53',
  'cclp1_level_102',
  'cclp2_level_74',
  'cclp2_level_79',
  'cclp3_level_146',
  'cclp3_level_144',
  'cclp4_level_123',
  'cclp4_level_58',
  'cclp5_level_77'
];

/** The DAT levels the plain LynxEngine plays too (an imported pack without the CCLP profile plays on it): clones, teleports, random monsters, ice. */
export const PLAIN_LYNX_LEVEL_IDS: readonly string[] = ['cclp1_level_53', 'cclp4_level_123'];

/**
 * The fixed CI sample of the tracked CC2 lanes played by Cc2Engine, by file name without extension: water with a teleport, an ice block next
 * to fire, a clone room, a tank on a button, a walker, boots, a parked player with a teleport, a swivel, a held pair, a glider and a
 * green-button bomb. The CC2 modules (ice blocks, swivels, items, key thief) all have a lane here.
 */
export const CC2_LANE_CI_NAMES: readonly string[] = [
  'w21_tele_water',
  'w24_fire_iceblk_wall',
  'w27_clone_room_block',
  'w31r2_pdh_tank_s_h0_t12',
  'w32_rfd_walker_a_m0p0_ne',
  'w35_boots_a_o4',
  'w22_park_tele',
  'w23_sw_rest_hold2_3',
  'w38r2_held2_m_o0',
  'w28_lbo_green_bomb_glider'
];

let decodedPacks: Map<string, CompiledLevel[]> | undefined;

/** Every level of the bundled .DAT packs, read the way the app reads them: DatCodec with the pack's ruleset, then its rules profile. Call loadTestConfigs() first. */
function decodedLevels(): Map<string, CompiledLevel[]> {
  if (decodedPacks !== undefined) return decodedPacks;
  const byPack = new Map<string, CompiledLevel[]>();
  for (const pack of ConfigRegistry.getGame().ultimatePacks ?? []) {
    const file = readFileSync(resolve(PACKS_DIR, basename(pack.url)));
    const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    const levels = DatCodec.decodeBuffer(bytes, pack.prefix, pack.ruleset ?? 'lynx');
    applyRulesProfile(levels, pack.rulesProfile);
    byPack.set(pack.id, levels);
  }
  decodedPacks = byPack;
  return byPack;
}

function datEntry(level: CompiledLevel): LynxCorpusEntry {
  return { group: 'lynx-dat', id: level.id, load: async () => level };
}

/** The fixed CI sample of DAT levels. A name that no longer exists throws. */
export function datCiCorpus(ids: readonly string[] = DAT_CI_LEVEL_IDS): LynxCorpusEntry[] {
  const all = [...decodedLevels().values()].flat();
  return ids.map((id) => {
    const level = all.find((candidate) => candidate.id === id);
    if (level === undefined) throw new Error(`lynx fuzz sample names ${id} but no bundled pack has it: the fixed list needs updating`);
    return datEntry(level);
  });
}

/** Every level of every bundled .DAT pack. */
export function datFullCorpus(): LynxCorpusEntry[] {
  return [...decodedLevels().values()].flat().map(datEntry);
}

function laneEntry(name: string): LynxCorpusEntry {
  return { group: 'lynx-cc2-lane', id: name, load: () => loadCc2Lane(name, '') };
}

/** The fixed CI sample of CC2 lanes. A name that no longer exists throws. */
export function laneCiCorpus(): LynxCorpusEntry[] {
  const lanes = allLaneNames();
  for (const name of CC2_LANE_CI_NAMES) {
    if (!lanes.includes(name)) throw new Error(`lynx fuzz sample names the lane ${name} but no such file is tracked: the fixed list needs updating`);
  }
  return CC2_LANE_CI_NAMES.map(laneEntry);
}

/** Every tracked CC2 lane. */
export function laneFullCorpus(): LynxCorpusEntry[] {
  return allLaneNames().map(laneEntry);
}

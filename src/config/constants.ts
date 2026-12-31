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

import { CC2_GATE_BASE_IDS, DEFAULT_RULESET, NO_SIGN_BOMB_ID, NO_SIGN_EMPTY_ID, NO_SIGN_ITEM_PREFIX, NO_SIGN_LEGACY_ITEM_IDS, HELMET_ITEM_ID, SIGNAL_GATE_CC2_ID_SUFFIX, THIN_ICE_TILE_ID } from '../core/coreConstants';
import type { Ruleset, RulesProfile } from '../core/types';

export const ENV_CONFIG = {
  CONFIG_BASE_URL: import.meta.env.VITE_APP_CONFIG_BASE_URL || './configs',
  DEFAULT_LOCALE: import.meta.env.VITE_APP_DEFAULT_LOCALE || 'fr',
  STORAGE_PREFIX: import.meta.env.VITE_APP_STORAGE_PREFIX || 'epoxy_v1_'
} as const;

/**
 * Fallbacks for the optional game.json "gamepad" section: the stick throw (fraction of the full throw, per axis) that presses
 * a direction, and the lower throw under which a pressed direction lets go (the gap keeps a stick near the edge from flickering).
 */
export const GAMEPAD_DEFAULTS = {
  stickPressThreshold: 0.5,
  stickReleaseThreshold: 0.35
} as const;

/** Fallback for the optional game.json "timing.hintLinksSeconds": how long a hint's links stay on the board. */
export const HINT_LINKS_DEFAULT_SECONDS = 8;

/** Fallbacks for the optional game.json "touch" section. */
export const TOUCH_DEFAULTS = {
  swipeDeadzonePx: 20,
  tapMaxDistancePx: 14,
  tapMaxDurationMs: 280,
  hapticPulseMs: 10,
  joystickDeadZonePx: 14,
  joystickReleaseRadiusPx: 10,
  joystickAxisSwitchRatio: 1.25,
  joystickBaseFollowRadiusPx: 24,
  joystickKnobRadiusPx: 48,
  joystickDiagonals: true,
  joystickDiagonalPressRatio: 0.5,
  joystickDiagonalReleaseRatio: 0.35
} as const;

export const CONFIG_ENDPOINTS = {
  GAME: `${ENV_CONFIG.CONFIG_BASE_URL}/game.json`,
  TILES: `${ENV_CONFIG.CONFIG_BASE_URL}/tiles.json`,
  CC3D_TILES: `${ENV_CONFIG.CONFIG_BASE_URL}/cc3d-tiles.json`,
  CC2_TILES: `${ENV_CONFIG.CONFIG_BASE_URL}/cc2-tiles.json`,
  MONSTERS: `${ENV_CONFIG.CONFIG_BASE_URL}/monsters.json`,
  AUDIO: `${ENV_CONFIG.CONFIG_BASE_URL}/audio.json`,
  LEVELS: `${ENV_CONFIG.CONFIG_BASE_URL}/levels.json`,
  DAT_FORMAT: `${ENV_CONFIG.CONFIG_BASE_URL}/dat_format.json`,
  MOTIFS: `${ENV_CONFIG.CONFIG_BASE_URL}/motifs.json`,
  MOTIF_ANNOTATIONS: `${ENV_CONFIG.CONFIG_BASE_URL}/motif-annotations.json`,
  CAMPAIGN: `${ENV_CONFIG.CONFIG_BASE_URL}/campaign.json`,
  EXCAVATION_LEVELS: `${ENV_CONFIG.CONFIG_BASE_URL}/excavation-levels.json`,
  EXCAVATION_CAMPAIGN: `${ENV_CONFIG.CONFIG_BASE_URL}/excavation-campaign.json`,
  CITADEL_LEVELS: `${ENV_CONFIG.CONFIG_BASE_URL}/citadel-levels.json`,
  CITADEL_CAMPAIGN: `${ENV_CONFIG.CONFIG_BASE_URL}/citadel-campaign.json`,
  IDEAS_LEVELS: `${ENV_CONFIG.CONFIG_BASE_URL}/ideas-levels.json`,
  IDEAS_CAMPAIGN: `${ENV_CONFIG.CONFIG_BASE_URL}/ideas-campaign.json`,
  DUNGEON_LEVELS: `${ENV_CONFIG.CONFIG_BASE_URL}/dungeon-levels.json`,
  DUNGEON_CAMPAIGN: `${ENV_CONFIG.CONFIG_BASE_URL}/dungeon-campaign.json`,
  ICEFIELD_LEVELS: `${ENV_CONFIG.CONFIG_BASE_URL}/icefield-levels.json`,
  ICEFIELD_CAMPAIGN: `${ENV_CONFIG.CONFIG_BASE_URL}/icefield-campaign.json`,
  OBSERVATORY_LEVELS: `${ENV_CONFIG.CONFIG_BASE_URL}/observatory-levels.json`,
  OBSERVATORY_CAMPAIGN: `${ENV_CONFIG.CONFIG_BASE_URL}/observatory-campaign.json`,
  WORKS_LEVELS: `${ENV_CONFIG.CONFIG_BASE_URL}/works-levels.json`,
  WORKS_CAMPAIGN: `${ENV_CONFIG.CONFIG_BASE_URL}/works-campaign.json`,
  VOLCANO_LEVELS: `${ENV_CONFIG.CONFIG_BASE_URL}/volcano-levels.json`,
  VOLCANO_CAMPAIGN: `${ENV_CONFIG.CONFIG_BASE_URL}/volcano-campaign.json`,
  MARSH_LEVELS: `${ENV_CONFIG.CONFIG_BASE_URL}/marsh-levels.json`,
  MARSH_CAMPAIGN: `${ENV_CONFIG.CONFIG_BASE_URL}/marsh-campaign.json`,
  STATION_LEVELS: `${ENV_CONFIG.CONFIG_BASE_URL}/station-levels.json`,
  STATION_CAMPAIGN: `${ENV_CONFIG.CONFIG_BASE_URL}/station-campaign.json`,
  POWER_LEVELS: `${ENV_CONFIG.CONFIG_BASE_URL}/power-levels.json`,
  POWER_CAMPAIGN: `${ENV_CONFIG.CONFIG_BASE_URL}/power-campaign.json`,
  LABORATORY_LEVELS: `${ENV_CONFIG.CONFIG_BASE_URL}/laboratory-levels.json`,
  LABORATORY_CAMPAIGN: `${ENV_CONFIG.CONFIG_BASE_URL}/laboratory-campaign.json`,
  TREASURE_LEVELS: `${ENV_CONFIG.CONFIG_BASE_URL}/treasure-levels.json`,
  TREASURE_CAMPAIGN: `${ENV_CONFIG.CONFIG_BASE_URL}/treasure-campaign.json`,
  TUTORIAL_LEVELS: `${ENV_CONFIG.CONFIG_BASE_URL}/tutorial-levels.json`,
  TUTORIAL_CAMPAIGN: `${ENV_CONFIG.CONFIG_BASE_URL}/tutorial-campaign.json`,
  TEMPLATES: `${ENV_CONFIG.CONFIG_BASE_URL}/templates.json`
} as const;

/**
 * Service worker settings. The message must equal the one src/pwa/swRoutes.ts
 * gives the worker, which cannot import this file (a test keeps them equal).
 */
export const PWA_CONFIG = {
  SW_URL: './sw.js',
  SW_SCOPE: './',
  SKIP_WAITING_MESSAGE: 'epoxy-skip-waiting'
} as const;

export const DIRECTION_VECTORS = {
  N: { dx: 0, dy: -1 },
  E: { dx: 1, dy: 0 },
  S: { dx: 0, dy: 1 },
  W: { dx: -1, dy: 0 }
} as const;

export const ORDERED_DIRECTIONS = ['N', 'E', 'S', 'W'] as const;

/** Default facing direction for player starts and template entities when omitted. */
export const DEFAULT_FACING = 'S' as const;

/** The directions a turning force floor pushes in, one per arrival of any actor, in turn. */
export const FORCE_CYCLE_ORDER = ['E', 'S', 'W', 'N'] as const;

/**
 * Ruleset given to the levels of an official Chip's Challenge 1 .DAT the player imports (recognised by its password signature):
 * they play on the Epoxy engine with the classic rules flavor, as the CC1 Steam levels do.
 */
export const IMPORTED_PACK_RULESET: Ruleset = DEFAULT_RULESET;

/** Ruleset and rule profile of every other .DAT / .CCL level set: the Lynx rules of the CCLP engine. */
export const CC1_DAT_RULESET: Ruleset = 'lynx';
export const CC1_DAT_RULES_PROFILE: RulesProfile = 'cclp';

/** Password assigned to a level that does not define one. */
export const DEFAULT_LEVEL_PASSWORD = 'EPOX';

/** Sort rank for a pack missing from the configured order. */
export const UNORDERED_PACK_RANK = Number.MAX_SAFE_INTEGER;

/** Neighbour count from which a walkable cell is a junction (a place with a choice). */
export const JUNCTION_MIN_NEIGHBOURS = 3;

/** Maximum entries kept in solver memoisation caches across levels. */
export const MAX_SOLVER_CACHE_ENTRIES = 4096;

export const BUILTIN_PACK_IDS = {
  CAMPAIGN: 'epoxy_campaign',
  /** Subterranean excavation campaign built around boulder trenches, hold plates, and prism optics. */
  EXCAVATION: 'epoxy_excavation',
  /** Multi-chamber clockwork citadel campaign synthesizing CC1, CC2, and CC3D puzzle archetypes. */
  CITADEL: 'epoxy_citadel',
  /** Fifteen small levels, one idea each, in rooms that grow along the way. */
  IDEAS: 'epoxy_ideas',
  /** First campaign chapter, set in a dungeon: ten stages of ten levels. */
  DUNGEON: 'epoxy_dungeon',
  /** Second campaign chapter, set on an ice field: ten stages of ten levels. */
  ICEFIELD: 'epoxy_icefield',
  /** Third campaign chapter, set in an observatory: teleporters, laser beams and mirrors. */
  OBSERVATORY: 'epoxy_observatory',
  /** Fourth campaign chapter, set in a factory: conveyor belts, green buttons, clone machines and swivel doors. */
  WORKS: 'epoxy_works',
  /** Fifth campaign chapter, set in a volcano: fire, flame jets and creatures. */
  VOLCANO: 'epoxy_volcano',
  /** Sixth campaign chapter, set in a marsh: slime, flippers, swimmers, turtles, dams of earth and a wall follower. */
  MARSH: 'epoxy_marsh',
  /** Seventh campaign chapter, set in a station: wagons, turntables, couplings, rails, points, suction boots and track junctions. */
  STATION: 'epoxy_station',
  /** Eighth campaign chapter, set in a power station: signal wires, logic gates, latches, launchers, relay pads, light eyes and counters. */
  POWER: 'epoxy_power',
  /** Ninth campaign chapter, set in a laboratory: a double that copies your steps, the Grappling Gloves, colour blocks, green chips and bombs, the transmogrifier, the turret, two players and the charge. */
  LABORATORY: 'epoxy_laboratory',
  /** Tenth campaign chapter, set in a treasure house: chips to count, bury, drown and leave where they stop a guard or a shot. */
  TREASURE: 'epoxy_treasure',
  /** The tutorial, a room per mechanic: listed only while Playtest mode is on, until it is shown to everyone. */
  TUTORIAL: 'epoxy_tutorial',
  CUSTOM: 'epoxy_custom',
  PROCEDURAL: 'epoxy_procedural'
} as const;

/** Joins the save slot key and a pack id, for the packs that keep a resume point of their own. */
export const SAVE_SLOT_PACK_SEPARATOR = '_';

/** Prefix every excavation campaign level id carries, so its records never collide with other packs. */
export const EXCAVATION_LEVEL_ID_PREFIX = 'epoxy_x_';

/** Prefix every citadel campaign level id carries, so its records never collide with other packs. */
export const CITADEL_LEVEL_ID_PREFIX = 'epoxy_k_';

/** Prefix every level id of the ideas pack carries, so its records never collide with other packs. */
export const IDEAS_LEVEL_ID_PREFIX = 'epoxy_i_';

/** Prefix every level id of the dungeon pack carries, so its records never collide with other packs. */
export const DUNGEON_LEVEL_ID_PREFIX = 'epoxy_d_';

/** Prefix every level id of the ice field pack carries, so its records never collide with other packs. */
export const ICEFIELD_LEVEL_ID_PREFIX = 'epoxy_f_';

/** Prefix every level id of the observatory pack carries, so its records never collide with other packs. */
export const OBSERVATORY_LEVEL_ID_PREFIX = 'epoxy_o_';

/** Prefix every level id of the works pack carries, so its records never collide with other packs. */
export const WORKS_LEVEL_ID_PREFIX = 'epoxy_w_';

/** Prefix every level id of the volcano pack carries, so its records never collide with other packs. */
export const VOLCANO_LEVEL_ID_PREFIX = 'epoxy_v_';

/** Prefix every level id of the marsh pack carries, so its records never collide with other packs. */
export const MARSH_LEVEL_ID_PREFIX = 'epoxy_m_';

/** Prefix every level id of the station pack carries, so its records never collide with other packs. */
export const STATION_LEVEL_ID_PREFIX = 'epoxy_g_';

/** Prefix every level id of the power pack carries, so its records never collide with other packs. */
export const POWER_LEVEL_ID_PREFIX = 'epoxy_h_';

/** Prefix every level id of the laboratory pack carries, so its records never collide with other packs. */
export const LABORATORY_LEVEL_ID_PREFIX = 'epoxy_e_';

/** Prefix every level id of the treasure pack carries, so its records never collide with other packs. */
export const TREASURE_LEVEL_ID_PREFIX = 'epoxy_z_';

/** Prefix every tutorial level id carries, so its records never collide with other packs. */
export const TUTORIAL_LEVEL_ID_PREFIX = 'epoxy_t_';

/** The campaign chapters in play order: the pack list groups them first, and the end of one leads to the next. */
export const CAMPAIGN_CHAPTER_PACK_IDS: readonly string[] = [
  BUILTIN_PACK_IDS.DUNGEON,
  BUILTIN_PACK_IDS.ICEFIELD,
  BUILTIN_PACK_IDS.OBSERVATORY,
  BUILTIN_PACK_IDS.WORKS,
  BUILTIN_PACK_IDS.VOLCANO,
  BUILTIN_PACK_IDS.MARSH,
  BUILTIN_PACK_IDS.STATION,
  BUILTIN_PACK_IDS.POWER,
  BUILTIN_PACK_IDS.LABORATORY,
  BUILTIN_PACK_IDS.TREASURE
];

/** Packs listed and playable only while Playtest mode is on. */
export const PLAYTEST_ONLY_PACK_IDS: readonly string[] = [BUILTIN_PACK_IDS.TUTORIAL];

/**
 * Ids of built-in packs that no longer ship. Never reuse 'epoxy_pilot', nor its level prefix 'epoxy_p_': players'
 * storage still holds records under them. The 'pilot' block of the locales stays too, because a level copied from
 * that pack into a player's own one stores the title and hint keys, not the texts.
 */
export const RETIRED_PACK_IDS: readonly string[] = ['epoxy_pilot'];

/** Prefix of the id of a pack the player creates, followed by a timestamp. */
export const USER_PACK_ID_PREFIX = 'user_pack_';

/** Joins the id of a pack and the original id of one of its levels, so level ids stay unique across packs. */
export const LEVEL_ID_SEPARATOR = '__';

/** Name of the pack that holds the levels saved by the editor, until the player renames it. */
export const CUSTOM_PACK_FALLBACK_NAME = 'Custom';

/** i18n key of the label shown for the custom pack until it is renamed. */
export const CUSTOM_PACK_I18N_KEY = 'app.packs.custom.label';

/** Longest pack name kept, in characters. */
export const PACK_NAME_MAX_LENGTH = 60;

/** Value of the `format` field of an exported pack file. */
export const PACK_JSON_FORMAT = 'epoxy-pack';

/**
 * Version of the exported pack file format that a pack without cell edges is written in.
 *
 * Rule: the version goes up when a level field changes how a level plays and an older build
 * would play the file wrongly instead of refusing it. A file is written in the lowest version
 * that carries what it holds, so a pack that does not need the new field stays readable by older
 * builds. Levels kept in the browser carry no version: a build older than the field drops it on
 * load, which loses the walls and nothing else (declared, not guarded).
 */
export const PACK_JSON_VERSION = 1;

/** Version of a pack file that holds at least one level with cell edges (thin walls on any terrain). */
export const PACK_JSON_VERSION_CELL_EDGES = 2;

/** Version of a pack file that holds at least one level with underlays (terrain hidden under a removable top). */
export const PACK_JSON_VERSION_UNDERLAYS = 3;

/** Version of a pack file that holds at least one level with launcher links (triggers wired to shot launchers). */
export const PACK_JSON_VERSION_LAUNCHERS = 4;

/** Version of a pack file that holds at least one level with signal links (wires between logic devices). */
export const PACK_JSON_VERSION_SIGNALS = 5;

/**
 * Version of a pack file that holds at least one level with a pulse button, or a signal link that ends on a shot
 * launcher or a clone machine. An older build would read the pulse tile as floor and drop the links to launchers
 * and cloners, so the file would play wrongly instead of being refused.
 */
export const PACK_JSON_VERSION_PULSE_SINKS = 6;

/**
 * Version of a pack file that holds at least one level using a tile, item or entity id introduced with format 7
 * (see PACK_JSON_VERSION_V7_IDS). An older build would not know the ids, so it must refuse the file.
 */
export const PACK_JSON_VERSION_V7 = 7;

/** Ids that only exist from pack format 7; matched by name in terrain, underlays, items, entities and clone templates. */
export const PACK_JSON_VERSION_V7_IDS: ReadonlySet<string> = new Set([
  'force_cycle',
  'charge',
  'charge_lit',
  'ward',
  'lurker_dormant',
  'lurker'
]);

/**
 * Version of a pack file that holds at least one level using an id introduced with format 8 (see
 * PACK_JSON_VERSION_V8_IDS): the pocket gate and its pad. An older build would read the pad as floor and the gate as
 * nothing, so it must refuse the file.
 */
export const PACK_JSON_VERSION_V8 = 8;

/** Ids that only exist from pack format 8; matched by name like the format 7 ids. */
export const PACK_JSON_VERSION_V8_IDS: ReadonlySet<string> = new Set(['pocket_gate', 'pocket_gate_pad']);

/**
 * Version of a pack file that holds at least one level using an id introduced with format 9 (see
 * PACK_JSON_VERSION_V9_IDS): the rail pieces. An older build would read them as plain floor, so it must refuse the
 * file.
 */
export const PACK_JSON_VERSION_V9 = 9;

/** Ids that only exist from pack format 9; matched by name like the format 7 ids. */
export const PACK_JSON_VERSION_V9_IDS: ReadonlySet<string> = new Set([
  'rail_ns',
  'rail_ew',
  'rail_ne',
  'rail_se',
  'rail_sw',
  'rail_nw',
  'rail_switch_a',
  'rail_switch_b'
]);

/**
 * Version of a pack file that holds at least one level using an id introduced with format 10 (see
 * PACK_JSON_VERSION_V10_IDS): the hurl stone and the wisp. An older build would not know the item or the monster, so it
 * must refuse the file.
 */
export const PACK_JSON_VERSION_V10 = 10;

/** Ids that only exist from pack format 10; matched by name like the format 7 ids. */
export const PACK_JSON_VERSION_V10_IDS: ReadonlySet<string> = new Set(['hurl_stone', 'wisp']);

/**
 * Version of a pack file that holds at least one level using an id introduced with format 11 (see
 * PACK_JSON_VERSION_V11_IDS): the relay pads and the toll token, or a level whose signal links fire a flip tile (see
 * usesFlipSinkFormat). An older build would read the dark pad as floor and the lit pad as a plain teleporter, would not
 * know the token, and would drop the signal links that power them or that flip a tile, so it must refuse the file.
 */
export const PACK_JSON_VERSION_V11 = 11;

/** Ids that only exist from pack format 11; matched by name like the format 7 ids. */
export const PACK_JSON_VERSION_V11_IDS: ReadonlySet<string> = new Set(['relay_pad_dark', 'relay_pad_lit', 'toll_token']);

/**
 * Version of a pack file that holds at least one level using an id reserved for a Chip's Challenge 2 mechanic (see
 * PACK_JSON_VERSION_V12_IDS). The optional cc2 source record of a level never raises the version by itself: an older
 * build ignores it. An older build would not know the ids and would read
 * the tiles as floor, so it must refuse the file.
 */
export const PACK_JSON_VERSION_V12 = 12;

/** Ids that only exist from pack format 12: every reserved cc2_* id, whether or not the engine plays it yet. */
export const PACK_JSON_VERSION_V12_IDS: ReadonlySet<string> = new Set([
  'cc2_purple_wall', 'cc2_purple_floor', 'cc2_toggle_switch', 'cc2_black_button', 'cc2_counter_gate', 'cc2_nand_gate', 'cc2_button_gray',
  'cc2_track_junction', 'cc2_button_orange_local', 'cc2_steel_wall', 'cc2_unknown',
  'cc2_lightning_bolt', 'cc2_green_chip', 'cc2_green_bomb', 'cc2_time_bomb', 'cc2_railroad_sign', 'cc2_helmet',
  'cc2_steel_foil', 'cc2_toggle_clock', 'cc2_extra_chip', 'cc2_hiking_boots', 'cc2_gender_sign_male',
  'cc2_gender_sign_female', 'cc2_melinda', 'cc2_mirror_chip', 'cc2_mirror_melinda', 'cc2_ghost', 'cc2_rover',
  'cc2_floor_mimic', 'cc2_timid_teeth'
]);

/**
 * Version of a pack file that holds at least one level using an id introduced with format 13 (see
 * PACK_JSON_VERSION_V13_IDS): the wired devices of the Chip's Challenge 2 family (purple wall and floor, toggle switch,
 * black button, gray area button, wired trap, wired flame jet, Chip's Challenge 2 swivel doors, green chip and bomb, steel wall, hiking boots, gender signs, the track junction and the railroad sign, the no-signs over every carried item, the NAND gate, the data latch, the counter gates, the wire floor, the lightning bolt, steel foil, toggle clock, bribe, dynamite, the floor mimic, timid teeth, ghost, rover, mirror Chip and mirror Melinda monsters, the CC3D walker, bouncer, snappy, nibble, blinky, baby blinky, limpy, limpa, omni, green and red legs, screamer, baby screamer, blue golem and yellow golem monsters, the sand floor), or a level
 * played by Melinda (its `character` field), a level with a canopy (the `canopy` flag of a cell edge), the locked arrow block (a block no push moves), or a level where one push can move a line of blocks (a block listing `chainPushes`,
 * such as an ice or arrow block, together with another block or a block cloner). An older build would read the tiles as floor,
 * play Melinda as Chip and refuse the chain push, so it must refuse the file.
 */
export const PACK_JSON_VERSION_V13 = 13;

/** Ids that only exist from pack format 13; matched by name like the format 7 ids. */
export const PACK_JSON_VERSION_V13_IDS: ReadonlySet<string> = new Set([
  'purple_wall',
  'purple_floor',
  'toggle_switch_off',
  'toggle_switch_on',
  'black_button',
  'button_gray_area',
  'trap_wired',
  'flame_jet_wired_off',
  'flame_jet_wired_on',
  'swivel_door_cc2_ne',
  'swivel_door_cc2_se',
  'swivel_door_cc2_sw',
  'swivel_door_cc2_nw',
  'green_chip',
  'green_bomb',
  'steel_wall',
  'hiking_boots',
  'sign_chip_only',
  'sign_melinda_only',
  'signal_gate_nand',
  'signal_gate_dlatch',
  'signal_counter_0',
  'signal_counter_1',
  'signal_counter_2',
  'signal_counter_3',
  'signal_counter_4',
  'signal_counter_5',
  'signal_counter_6',
  'signal_counter_7',
  'signal_counter_8',
  'signal_counter_9',
  'signal_wire_floor',
  'lightning_bolt',
  'floor_mimic',
  'timid_teeth',
  'ghost',
  'rover',
  'mirror_chip',
  'mirror_melinda',
  // The CC3D monsters, each with its own pattern, speed and immunities.
  'bouncer',
  'snappy',
  'nibble',
  'blinky',
  'baby_blinky',
  'limpy',
  'limpa',
  'omni',
  'legs_green',
  'legs_red',
  'screamer',
  'baby_screamer',
  'walker_3d',
  'golem_blue',
  'golem_yellow',
  'sand',
  'steel_foil',
  'toggle_clock',
  'bribe',
  'rail_junction',
  'railroad_sign',
  'arrow_block_none',
  'dynamite',
  'dynamite_lit',
  // The fish gate and the teleporters of the CC3D exit orders.
  'fish_gate',
  'teleport_forward',
  'teleport_turning',
  // The item-layer no-signs: one per item a player could carry before format 20 (the helmet's sign is a format 20 id).
  ...NO_SIGN_LEGACY_ITEM_IDS.map((id) => `${NO_SIGN_ITEM_PREFIX}${id}`)
]);

/**
 * Version of a pack file that holds at least one level using an id introduced with format 14 (see
 * PACK_JSON_VERSION_V14_IDS): the Chip's Challenge 2 mechanisms that differ from their Epoxy look-alikes (the slime that
 * dirt and ice blocks clear, the turtle monsters may cross, the wired flame jets, the block barrier floor, the frame
 * block with four arrows, the Chip's Challenge 2 transmogrifier, the random and Chip's Challenge 2 red teleporters, and
 * the helmet). An older build would read the tiles as floor or play them with the rules of their look-alikes, so it must
 * refuse the file.
 */
export const PACK_JSON_VERSION_V14 = 14;

/** Ids that only exist from pack format 14; matched by name like the format 7 ids. */
export const PACK_JSON_VERSION_V14_IDS: ReadonlySet<string> = new Set([
  'slime_cc2',
  'turtle_cc2',
  'flame_jet_cc2_off',
  'flame_jet_cc2_on',
  'block_barrier_floor',
  'arrow_block_cross',
  'transmogrifier_cc2',
  'teleport_random',
  'teleport_red_cc2',
  'helmet'
]);

/**
 * Version of a pack file that holds at least one level using an id introduced with format 15 (see
 * PACK_JSON_VERSION_V15_IDS): the Chip's Challenge 2 and Chip's Challenge 3D mechanisms that differ from their Epoxy
 * look-alikes (the CC3D dirt, the CC2 pop-up wall, the open trap, the appearing wall that anything reveals, the CC3D
 * slime, the powered-off teleporter and transmogrifier of CC2, and the CC3D ice block). An older build would read the
 * tiles as floor or play them with the rules of their look-alikes, so it must refuse the file.
 */
export const PACK_JSON_VERSION_V15 = 15;

/** Ids that only exist from pack format 15; matched by name like the format 7 ids. */
export const PACK_JSON_VERSION_V15_IDS: ReadonlySet<string> = new Set([
  'dirt_3d',
  'popup_wall_cc2',
  'trap_open',
  'appearing_wall_any',
  'slime_3d',
  'teleport_red_cc2_off',
  'transmogrifier_cc2_off',
  'ice_block_3d'
]);

/**
 * Version of a pack file that holds at least one level using an id introduced with format 16 (see
 * PACK_JSON_VERSION_V16_IDS): the CC2 orange button that any actor holds down, and the CC3D dirt block. An older build
 * would play them as the signal plate and the plain dirt block, so it must refuse the file.
 */
export const PACK_JSON_VERSION_V16 = 16;

/** Ids that only exist from pack format 16; matched by name like the format 7 ids. */
export const PACK_JSON_VERSION_V16_IDS: ReadonlySet<string> = new Set(['button_orange_cc2', 'dirt_block_3d']);

/**
 * Version of a pack file that holds at least one level using an id introduced with format 17 (see
 * PACK_JSON_VERSION_V17_IDS): the sealed trap, which no button ever opens, the four CC3D colour blocks, which stop against a wall
 * on ice, and the four CC3D ice corners, which do not turn a bounce. An older build would play them as an ordinary trap that
 * a brown button releases, as the native colour blocks that bounce back and as native corners that turn the bounce, so it must refuse the file.
 */
export const PACK_JSON_VERSION_V17 = 17;

/** Ids that only exist from pack format 17; matched by name like the format 7 ids. */
export const PACK_JSON_VERSION_V17_IDS: ReadonlySet<string> = new Set([
  'trap_sealed',
  'color_block_3d_red',
  'color_block_3d_green',
  'color_block_3d_blue',
  'color_block_3d_yellow',
  'ice_corner_3d_nw',
  'ice_corner_3d_ne',
  'ice_corner_3d_sw',
  'ice_corner_3d_se'
]);

/**
 * Version of a pack file that holds at least one level using an id introduced with format 18 (see
 * PACK_JSON_VERSION_V18_IDS): the CC2 dirt, which every block but the dirt block packs, and the passable CC2 forms of the
 * logic gates and counters, which every actor walks through. An older build would play the CC2 dirt as plain dirt that blocks
 * every block and the gates as impassable, so it must refuse the file.
 */
export const PACK_JSON_VERSION_V18 = 18;

/** Ids that only exist from pack format 18: the CC2 dirt and the passable form of each logic gate and counter; matched by name like the format 7 ids. */
export const PACK_JSON_VERSION_V18_IDS: ReadonlySet<string> = new Set([
  'dirt_cc2',
  ...CC2_GATE_BASE_IDS.map((id) => `${id}${SIGNAL_GATE_CC2_ID_SUFFIX}`)
]);

/**
 * Version of a pack file whose levels link a wire or a button to a tile that flips on power (a force floor, a green toggle or a
 * swivel door of a CC2-engine level; see TileDefinition.flipsOnPower). An older build would drop those links, so it must refuse the
 * file. The writer uses it only for such a level (see usesPowerFlipSinkFormat).
 */
export const PACK_JSON_VERSION_V19 = 19;

/**
 * Version of a pack file that holds at least one level using an id introduced with format 20 (see
 * PACK_JSON_VERSION_V20_IDS): the empty no-sign, which takes the item dropped on it, and the no-sign of the helmet. An older
 * build would read the empty sign as an ordinary tile that bars monsters and the helmet's sign as floor, so it must refuse the file.
 */
export const PACK_JSON_VERSION_V20 = 20;

/** Ids that only exist from pack format 20; matched by name like the format 7 ids. */
export const PACK_JSON_VERSION_V20_IDS: ReadonlySet<string> = new Set([NO_SIGN_EMPTY_ID, `${NO_SIGN_ITEM_PREFIX}${HELMET_ITEM_ID}`]);

/**
 * Version of a pack file that holds at least one level using an id introduced with format 21 (see PACK_JSON_VERSION_V21_IDS): the
 * no-sign over a bomb. A build that reads format 20 would take an unknown tile for a version 20 file it accepts, so it must refuse it.
 */
export const PACK_JSON_VERSION_V21 = 21;

/** Ids that only exist from pack format 21; matched by name like the format 7 ids. */
export const PACK_JSON_VERSION_V21_IDS: ReadonlySet<string> = new Set([NO_SIGN_BOMB_ID]);

/**
 * Version of a pack file that holds at least one level using an id introduced with format 22 (see PACK_JSON_VERSION_V22_IDS):
 * the thin ice tile. An older build does not know the tile, so it must refuse the file.
 */
export const PACK_JSON_VERSION_V22 = 22;

/** Ids that only exist from pack format 22; matched by name like the format 7 ids. */
export const PACK_JSON_VERSION_V22_IDS: ReadonlySet<string> = new Set([THIN_ICE_TILE_ID]);

/**
 * The pack format that introduced each set of ids, lowest first. A file is written in the highest version whose ids
 * one of its levels uses, so a later format only has to add a row here.
 */
export const PACK_JSON_ID_SET_VERSIONS: ReadonlyArray<{ version: number; ids: ReadonlySet<string> }> = [
  { version: PACK_JSON_VERSION_V7, ids: PACK_JSON_VERSION_V7_IDS },
  { version: PACK_JSON_VERSION_V8, ids: PACK_JSON_VERSION_V8_IDS },
  { version: PACK_JSON_VERSION_V9, ids: PACK_JSON_VERSION_V9_IDS },
  { version: PACK_JSON_VERSION_V10, ids: PACK_JSON_VERSION_V10_IDS },
  { version: PACK_JSON_VERSION_V11, ids: PACK_JSON_VERSION_V11_IDS },
  { version: PACK_JSON_VERSION_V12, ids: PACK_JSON_VERSION_V12_IDS },
  { version: PACK_JSON_VERSION_V13, ids: PACK_JSON_VERSION_V13_IDS },
  { version: PACK_JSON_VERSION_V14, ids: PACK_JSON_VERSION_V14_IDS },
  { version: PACK_JSON_VERSION_V15, ids: PACK_JSON_VERSION_V15_IDS },
  { version: PACK_JSON_VERSION_V16, ids: PACK_JSON_VERSION_V16_IDS },
  { version: PACK_JSON_VERSION_V17, ids: PACK_JSON_VERSION_V17_IDS },
  { version: PACK_JSON_VERSION_V18, ids: PACK_JSON_VERSION_V18_IDS },
  { version: PACK_JSON_VERSION_V20, ids: PACK_JSON_VERSION_V20_IDS },
  { version: PACK_JSON_VERSION_V21, ids: PACK_JSON_VERSION_V21_IDS },
  { version: PACK_JSON_VERSION_V22, ids: PACK_JSON_VERSION_V22_IDS }
];

/**
 * Highest pack file version this build reads; a file with a higher version is refused. Every id of
 * PACK_JSON_ID_SET_VERSIONS exists in the configs, so this build reads version 22.
 */
export const PACK_JSON_MAX_VERSION = PACK_JSON_VERSION_V22;

/** Fragment parameter of a pack share link: `#pack=<version>.<payload>`. */
export const SHARE_LINK_PARAM = 'pack';

/** Version of the share link transport (deflate-raw, then base64url); read before anything is decoded. */
export const SHARE_LINK_TRANSPORT_VERSION = 1;

/** Separates the transport version from the payload in a share link. */
export const SHARE_LINK_VERSION_SEPARATOR = '.';

/** Compression format of the share link payload. */
export const SHARE_LINK_COMPRESSION_FORMAT = 'deflate-raw';

/** Format id of the playtest export file. */
export const PLAYTEST_FORMAT_ID = 'epoxy-playtest';
/** Version of the playtest export file layout; bumped when a field changes meaning. */
export const PLAYTEST_FORMAT_VERSION = 1;
/** Start of the playtest export file name; the export date follows. */
export const PLAYTEST_FILE_BASE = 'epoxy-playtest';

/** File extensions of a Chip's Challenge 2 level and of its game script. */
export const CC2_LEVEL_EXTENSION = '.c2m';
export const CC2_SCRIPT_EXTENSION = '.c2g';

/** IndexedDB database and store holding the raw bytes of the CC2 files an imported pack was made from, keyed by SHA-256. */
export const CC2_SOURCE_DB_NAME = 'epoxy_cc2_sources_db';
export const CC2_SOURCE_STORE_NAME = 'cc2_sources';
export const CC2_SOURCE_DB_VERSION = 1;

/** IndexedDB database and store holding the Tile World solution file (.tws) a player loaded for a pack, keyed by pack id. */
export const TWS_DB_NAME = 'epoxy_tws_db';
export const TWS_STORE_NAME = 'solutions';
export const TWS_DB_VERSION = 1;
/** Types a file picker may offer for a Tile World solution file (the extension, and the generic type some systems report). */
export const TWS_FILE_ACCEPT = '.tws,application/octet-stream';

/** Name of the optional pack file field that carries the raw CC2 sources, base64 by SHA-256. */
export const CC2_SOURCES_FIELD = 'cc2Sources';

/** Length of a lower case hex SHA-256 digest. */
export const SHA256_HEX_LENGTH = 64;

/** Rules version of native Epoxy levels; bump it when a change alters how recorded moves play out. */
export const NATIVE_RULES_VERSION = 1;

/**
 * Rules version of .DAT and native classic Epoxy levels played with the classic Chip's Challenge timing; bumping it drops
 * their stored replays. CC2 imports are versioned by CC2_RULES_VERSION.
 */
export const CC_RULES_VERSION = 9;

/**
 * Rules version of Epoxy levels imported from a CC2-engine source (.c2m), which carry rules of their own; bumping it
 * drops only their stored replays, never those of .DAT or native classic levels (CC_RULES_VERSION).
 */
export const CC2_RULES_VERSION = 96;
// Version 3: the wave 4 rules (brown button held by a step, step-end pulse sources) change what a recorded replay plays to.
// Version 3 also covers the wave 5 rules (green teleporter and transmogrifier draws, tools held by ghosts and rovers, the
// rolling ball), unreleased together with wave 4; bump again if a release ships between two rule changes.
// It also covers the wave 6 rules (the rolling ball as an actor, held buttons, wired traps, the yellow teleporter as an item,
// monster teleports at step end, the rover cadence): v2.33.0 signed .c2m replays with CC_RULES_VERSION, so 3 is still unreleased.
// Version 4: the wave 7 rules (wired force floors and swivels, blocks carried by force floors, the four-tool belt, Melinda's
// kept key, the yellow and red pad decisions, bombs and green buttons at step end, monsters on their load cell): v2.34.0 shipped
// wave 6 with 3.
// Version 5: the wave 8 rules (custom floors and walls bar ghosts, dirt packed at step end, CC2 hints, lit dynamite as a barrier,
// the dynamite fuse offset and thin wall blasts, monster brown buttons at step end, light switches worked by monsters, mirror
// players as actors). Policy: a merge to main is a release, because Pages deploys main; a change that alters what a recorded
// replay plays to bumps this number in the same merge, never later.
// Version 6: the wave 9 rules (the player acts at his place in the actor list, his decision pushes the block ahead, the forced
// step off a released trap, the wire settle before the pass, fireproof dirt blocks on a lit jet, cloned creatures take the
// template's place in the list). Every CC2-engine level also carries list ordinals from this version. Wave 8 is live as 5.
// Version 7: the wave 10 rules (the push judgement of the player's decision, teleports at step end, trap ejection, the pending
// push of a block jammed on a force floor). Wave 9 is live as 6.
// Version 8: the wave 11 rules (the press frame tag of a clone a wire released, wire edges firing before the pass, orange
// buttons at rest, a flame jet kills blocks, the held-tool slide immunity, teeth sliding out of phase). Wave 10 is live as 7.
// Version 9: the wave 12 rules (the rover tiles of the CC2 import and the rover walker emulation, a chain push per block over
// tracks, before-pass firing and the tic-0 wire phase on multi-player levels, water, slime and fire kills at the step end, the
// floor mimic CC2 cadence, bolt carriers powering wires, a teleport onto an open socket, a thrown bowling ball without the
// extra launch tick, the rolling ball and the blue fake wall or CC2 pop-up wall). Wave 11 is live as 8.
// Version 10: the wave 13 rules (monsters enter no-sign cells unless carrying the item, fireball melts an ice block on a forced
// slide, bombs still press the button under the actor they kill, rolling balls, rovers and non-dirt blocks enter an empty cloner
// which holds its template, a linked cloner fires its actual occupant, a wired cloner tries the other ways clockwise, the tool
// thief takes belt tools). Wave 12 is live as 9.
// Version 11: the wave 14 rules (blocks slide and land in their own frame within the tick, held arrivals, the pre-pass of frames
// 0 and 1 before the decisions, a monster refused on a force floor retries in frames 0 and 1). Wave 13 is live as 10.
// Version 12: the wave 15 rules (wired blue teleport networks, a player refused on a random force floor turns it and retries in the
// same attempt, a refused forced step retries in frames 0 and 1 of the next tick, a walk onto ice lasts the ice time). Wave 14 is
// live as 11.
// Version 13: the wave 16 rules (a yellow pad pushed off the belt teleports the player, duplicate boots on the belt, a block slide step of
// the main pass holds its arrival frame, a monster refused on a random force floor bonks and keeps its slide frame on turning floors, a
// clone leaving a machine onto a slide takes the slide step). Wave 15 is live as 12.
// Version 14: the wave 17 rules (a logic gate adds one wire phase, OR and NOT gates wired to their own input, the tick-end settle
// of three wire phases, gate-fed clone machines and launchers firing in the settle, gates stepping in the tic-0 and pre-pass settles,
// a vacated source reaching the wires first). Wave 16 is live as 13.
// Version 15: the wave 18 rules (a clone machine fed through delayed gates releases its clone in the frame of its wire phase, the tic-0
// frame-0 phase starts from all-off wires). Wave 17 is live as 14.
// Version 16: the wave 19 rules (one wire phase per Lexy frame: the tick end is the frame-2 phase and the frame-0 and frame-1 phases run
// with the pre-pass frames of the next tic, a gate release of a frame phase stamped with that frame, a clone released there counted
// before the decisions, a toggle switch entering at its own frame, an orange departure at frame 2). Wave 18 is live as 15.
// Version 17: the wave 20 rules (a sink with a straight-wired source keeps that choice on its deferred edge, a red button pressed by a
// clone at its step end, a lit jet judged when the step into it ends, data latches and counters timed by the gate delay). Wave 19 is live as 16.
// Version 18: the wave 21 rules (a step onto fire, water or slime is judged when the step ends, a flame jet lit while the step runs burns
// at the step end, a drop of the boots that guard the cell of a running step refused). Wave 20 is live as 17.
// Version 19: the wave 22 rules (a parked player's step end acts right after the controlled player's, a parked player's step onto a brown
// button works it when the step ends, a bomb goes off before the water or fire under it, real fire spares a lighting, a jet lit under
// a still player before his turn is judged at his turn). Wave 21 is live as 18.
// Version 20: the wave 23 rules (the swap key acts only at a decision of the controlled player: a swap pressed during his step is refused
// and the replay harness reads the action keys (switch, drop, cycle) only at a decision, the slide wait included). A stored solution with a mid-step swap is refused at that tick.
// Wave 22 is live as 19.
// Version 21: the wave 24 rules (a monster whose ice slide a frame-2 decision refused retries it in frames 0 and 1 of the next tic instead of once after the pass; a melting bump keeps the same-tick retry). A stored solution whose ice jam timing changed replays differently.
// Version 22: the wave 25 rules (the press of an out-of-turn monster step taken in frame 0 or 1 inside the entity pass lands at the frame CC2 ends
// that step in; a slide step on ice refused in frame 0 retries in frame 1; a monster refused both ways on ice in its own turn faces the
// bounce way (the pre-pass retry keeps its facing)). A stored solution whose press or ice jam timing changed replays differently.
// Version 23: the wave 26 rules (a block refused on a fixed force floor by another actor or block retries in the next frame (frame 0
// of the next tic after a main-pass refusal, frame 1 after a frame-0 one) and keeps that frame; turning and random force floors keep
// the after-pass retry; a block loaded on a fixed force floor first slides in frame 1 of tic 0; a monster refused both ways on ice in a
// pre-pass frame faces the bounce way, which replaces the version 22 note "the pre-pass retry keeps its facing"). A stored solution
// whose force-floor block timing changed replays differently.
// Version 24: the wave 27 rules (a block boxed in on ice tries again in the next frame - frame 1 after frame 0, frame 0 of the next tic
// after the main pass; the controlled player's red-button press at the end of a decision step acts at his place in frame 1 of the
// pre-pass, after the actors listed after him; a block that press releases from a template listed before him slides, or ends its plain-cell step (p + 10), one frame sooner; a press the pre-pass missed acts as his main-pass turn opens;
// his push of a block sliding on ice that moves in the main pass is a pending push, only for a block listed after him). A stored
// solution whose ice-block or clone-button timing changed replays differently.
// Version 25: the wave 28 rules (a bowling ball set down that rolls onto a teleporter goes through when its first step ends; on a level
// without actor order the ball is counted down from the frame-2 decision it was set down in; teeth leave a teleporter pad at once
// whatever their window; a block or a monster other than a ghost standing on a plain bomb when the level starts is blown up before the
// first tick). A stored solution that has teeth on a teleporter, sets a bowling ball down onto a teleporter or starts with an actor on a
// bomb replays differently.
// Version 26: the wave 29 rules (green buttons: a monster's press toggles after the frame its step ends in, not in the entity pass;
// green teleporters: a monster or a bowling ball entering one goes through when its step ends, at that frame, in the reverse actor
// order and before the player's frame step, and a failed jump spends the next decision; a ghost is barred by a no-sign over a tool it
// holds and bonks round at once on ice unless it holds cleats; a clone released by a pass-start press ends its step in frame 0). A
// stored solution with monsters on green buttons or green teleporters, or ghosts on ice, replays differently.
// Version 27: the wave 30 rules (a flame jet that lights spares what stands on real fire; a block entering a teleporter goes through
// when its step ends and takes its exit step; a yellow tank steps onto ice or a force floor at the sliding pace; a monster loaded on
// ice decides with its whole preference list and, boxed in, bonks and slides; a yellow press made by a monster or a block lands when
// its step ends, after a press made in between; a monster released from a trap presses when its step ends). A stored solution that
// pushes a block onto a teleporter, lights a flame jet beside real fire, steers a yellow tank onto ice or starts with a monster on
// ice replays differently.
// Version 28: the wave 31 rules (a player holding two keys does not take a way an actor held when he decided; a mirror does not copy
// the release of the player from a trap; a block presses a brown button when its step ends and the trap ejects what it holds at once,
// the player and a teeth out of their phase included; a bomb under a brown button keeps the press; a fireball retries after the pass
// only when its bump melted ice). A stored solution that holds two keys beside a monster, has a mirror beside a trap or pushes a block
// onto a brown button replays differently.
// Version 29: the wave 33 rules (a mirror copies the exit step of the player who left until it ends, MXC; on a level with several
// players a controlled or parked player at rest in a trap that a press opened steps out the way he faces, TEP / TEPK, but not when
// the press comes in the tick his step onto the trap ended from an actor listed after him, TEPF, and the release runs before the
// tick's input, TEPI; a trapped player's refused move is copied by the mirrors, and the horizontal key of two held decides, TDM /
// TDM2; a swap clears the mirrors' memory, remembers the leaver's same-tick slide for the new controller and lets the mirrors listed
// after him read the old memory, SWP / SWP2). A stored solution with mirrors beside a trap, an exit or a swap replays differently.
// Version 30: the wave 34 rule (B1SP: on a one-player level a trap does not eject the player when his step onto the trap ended in the turn of the tic of the
// opening press and every presser is listed after him). A stored solution with a presser listed after the player replays differently.
// Version 31: the wave 35 rules (S5: on a one-player level a turning force floor draws when the step of a monster, a block or the
// player ends, at the actor slot of the arrival frame, and a refused one bonks and draws again in every frame; an actor loaded on
// a fixed force floor first slides in frame 1 and one loaded on a turning floor draws in the first tic; a player whose suction
// boots cancel the floor draws nothing; a yellow tank is carried by a turning floor as any monster). A stored solution that rides
// a turning force floor on a one-player level replays differently.
// Version 32: the wave 36 rules (CLN: a presser with no list slot, a cloner template or a dropped rolling ball, counts as listed last;
// TPX: a trap opened in the tic of the lead's arrival lets him out only when every presser is listed before him; PFPB: a block press
// in frame 0 of that tic, or in frame 1 by a block listed after him, finds him still moving and the ejection is lost). A stored
// solution with a trap button pressed by a clone, by two actors or by a block on force floors in the tic of the arrival replays differently.
// Version 33: the wave 37 rules (PFPM: a trap press by a monster in an early frame of the lead's arrival pass, before his arrival frame, finds
// him still moving and the ejection is lost, whatever forces the monster off the walking cycle; PFPMT: a teleport exit step carries the
// pre-pass frame of the step onto the pad; PFPMC: a monster clone's release step ends in frame (press frame + 11 - later) % 3; PFPL: a lead
// carried onto the trap arrives in frame 0, a frame-1 press then finds him at rest and a frame-0 press goes by list order). A stored
// solution with a trap button pressed by a monster driven by force floors, a teleport, a clone machine or ice replays differently.
// Version 34: the wave 38 rules (WEX: the last player's step onto the exit wins when that step ends, in the tick that follows, after its
// clock advance and before the time-out check; the exit step ends any slide, so the last step off ice or a force floor runs at walking
// speed; every input is refused once the exit is reached). A stored solution replays to a win 4 ticks later, and a run still stepping
// onto the exit when the time limit is reached now loses (it used to win).
// Version 35: wave 39 PFF, a parked player on a fixed force floor is carried on again every tick (his refused slide is retried).
// Version 36: wave 39/40 ORDER, a parked player sliding in the frame-2 phase acts at its list slot among the monsters; a CC2 player stepping into a monster dies where he stands.
// Version 37: wave 41 KILL, a CC2 monster that considers stepping into a real player's cell kills him during its decision or step probe and is stopped there (it tries its next way or stays); the tic goes on.
// Version 38: CC2LP1 mirrors, a mirror player walks twice as fast with the speed boots, is not barred by items, leaves a teleporter by its
// forced exit, copies a move only of the character that decided it, enters an open socket, is turned by a transmogrifier, and finds a block
// still walking a step it pushed a wall; a sliding block no longer pushes a block out of a cell whose terrain bars it.
// Version 39: a CC2 transmogrifier turns a monster and the player when the step onto it ends, not when it starts, and turns the blue tank and
// the yellow tank into each other.
// Version 40: a CC2 stopwatch never leaves less than one tick on the timer (Lexy adjust_timer), so a penalty taken while a toggle clock
// holds the timer no longer ends the level, and a later bonus counts from that one tick.
// Version 41: on a CC2 level with several players, a step the player chose himself is judged again after the block it pushed has
// left, so a pop-up wall that block left bars him; a slide step and a trap ejection still walk in.
// Version 42: a CC2 two-input logic gate (and, or, xor, nand) reads one input per side, the net of its wires, so several wires on
// one side count as one input and a side no wire reaches is off; a loop of CC2 logic gates is played, each gate stepping from the
// last wire phase, where it used to output off; a no-sign on a plain wall bars a ghost that carries its item.
// Version 43: a CC2 monster holding the hook pulls the block behind it and is held back while what is behind it still moves; a ghost
// bonking on an ice corner turns straight back; a bowling ball pushed off a monster's full belt rolls off when its step ends.
// Version 44: a CC2 monster holding the speed boots steps twice as fast off a slide; the hook a monster held when its step started
// decides its pull; the burn of a mirror player listed before the player on a lit flame jet waits for the player's press.
// Version 45: a CC2 ice or frame block enters the exit and a socket with no chip left, which it opens; a step the player chose is
// refused by a swivel door wall the push turned into his way; a player holding the hook cannot step away from an actor still moving
// behind him.
// Version 46: a CC2 frame block (any arrow block, the arrowless one included) burns on fire and on a lit flame jet; the dirt
// block stays fireproof.
// Version 47: on a CC2 gate-delay network a NOT or NAND gate with no wire into it outputs on, as in the original game.
// Version 48: a CC2 clone machine fired by a gate at the first tick releases its monster at frame 0; a monster a clone machine lets out at
// the end of a tick stays on a bomb, water, fire or slime until its step ends; a monster's own main-pass step onto a bomb ends one pass later.
// Version 49: a CC2 mirror player standing on a random force floor follows the floor and tries again when blocked; a mirror on a track
// cell leaves it as any walker does (any way with the railroad sign).
// Version 50: a CC2 monster that pushes blocks, the rover, pushes a chain of blocks as the player does.
// Version 51: the thieves admit the ice and frame blocks, a block leaving a teleport pushes the block held on its exit, and a splash bars the player's teleport exit.
// Version 52: a CC2 yellow tank standing on a teleport pad leaves it by the forced exit before any pending decision, and a monster landing on a pad may be sent to one whose exit holds a pushable block.
// Version 53: in the settle right after the player's move, only the mover is read as stepping onto a pink or orange button; a parked player resting on one keeps pressing it.
// Version 54: on the CC2 engine the wire floor acts as floor: a fireball melts an ice block on it, a pad is set down on it, a blast under an actor sets it afire while an empty one survives, and a bolt holder powers it only while it is floor or wire floor.
// Version 55: on the CC2 engine a monster stepping onto ice or a force floor ends its step-end effects, such as a bomb under it, when its shortened step ends, not when the plain step would have.
// Version 56: on the CC2 engine a blob's slime trail is never written on a custom floor cell, and it is the CC2 slime (slime_cc2) that a dirt or ice block clears and survives, not the slime that destroys the block.
// Version 57: on the CC2 engine a force floor flipped under the player redirects him (the floor re-reads its direction each tic), and a monster erases a block splash only when it can actually leave its cell (thin wall, closed trap, track redirect, canopy).
// Version 58: on the CC2 engine a forced exit from a soft pad sets the force floor override permission, there is no force floor override while the step still runs (slideCooldown > 0), the step onto ice or a force floor is timed by the goal cell and the boots held before the pickup, and a block pushed ahead by a clone machine's release takes the clone's frame timing.
// Version 59: on the CC2 engine a monster holding the steel foil turns a wall to steel when it probes it, as the player does (Lexy wall.on_bumped in the decision, move and teleport checks).
// Version 60: on the CC2 engine a mirror pushing a bowling ball off its full belt rolls it, a mirror released from a cloner takes the item it comes out on, and the voluntary step onto a force floor or ice is timed by the goal cell and the boots held at step start, also when the boots are picked up there.
// Version 61: on the CC2 engine the hook pulls a block off a brown button, a player holding the foil bumps the walls of the teleport exits the search checks, a monster takes a lone yellow teleporter (a full belt whose oldest tool is a pad refuses a pickup off floor, an overflowing pad is set down as terrain), and a ghost holding the hiking boots packs down the dirt it arrives on.
// Version 62: on the CC2 engine a block that arrives on an orange button in a frame of the pre-pass works its flame jet at once, so a block arriving on that jet later in the frame finds it dark, and the player's step end on a lit flame jet is judged at his own slot in frame 1, after the arrivals of frame 0.
// Version 63: on the CC2 engine a hook pull of the player does not move the block at once: the block takes the pull as its own move at its own turn of the pass (the same pass when the block is listed before the player, the next one when it is listed after him: its slot in the reverse-order pass has already gone by), so a monster that decides in that tic still finds the block on its old cell; a refused pull leaves the block where it was.
// Version 64: on the CC2 engine a bug whose turn order chooses a lit flame jet may step onto it (only the fire tile blocks a bug there; the lit jet has no blocks() and only kills on stand) and burns at the step end; Epoxy rules and the CC3D pace keep the refusal.
// Version 65: on the CC2 engine a monster killed by a bomb (on arrival or at level load) leaves an explosion that bars the real player for CC2_SPLASH_BLOCK_PASSES passes and that a monster entering erases; Epoxy rules and the CC3D pace leave none.
// Version 66: on the CC2 engine a block (ice or frame, not the fireproof dirt block) burned on arrival at a lit flame jet leaves an explosion that bars the real player for CC2_SPLASH_BLOCK_PASSES passes; Epoxy rules and the CC3D pace leave none.
// Version 67: on the CC2 engine the player's gray button press waits for his slot in frame 1 as the red one does, a block cannot be pushed while its own arrival press runs, and the player's push of a block sliding on ice between two steps is queued as a pending push; Epoxy rules and the CC3D pace keep the old behaviour.
// Version 68: a directional block on a clone machine keeps its own direction for the clone it releases; its arrows stay the sides it can be pushed from.
// Version 69: on the CC2 engine a clone machine is bounded by the grid size (one actor per cell), not by the fixed 512 entity cap, so a level that starts with more than 512 actors still clones.
// Version 70: a black button conducts a wire straight through (north with south, east with west; an L shape does not), and a block at rest that takes a queued push holds its arrival like a main-pass step.
// Version 71: a no-sign over no item (the empty no-sign) takes the item dropped on it and names it from then on, bars nobody until then, and a yellow pad under any no-sign is never taken.
// Version 72: a typical monster that takes a blue key keeps it on its keyring, so a blue-key no-sign bars it from then on; it still opens no door with it.
// Version 73: on the CC2 engine a player whose jump on a blue pad finds no exit walks off the pad in the entry direction all the same (one attempt if blocked), and the hook pulls a block when he steps onto a teleporter.
// Version 74: on the CC2 engine the hook also pulls a block on a step forced by ice, a force floor or a pad exit, and a block that slides with its cooldown spent and no arrival under way no longer holds the hooked player back.
// Version 75: on the CC2 engine the outputs of one wire phase fire from the last cell to the first (Lexy sorts the wired outputs by descending x + y * width), the phase order kept.
// Version 76: on the CC2 engine a black button is pressed by an actor at rest only and is a two-bit register: it emits one wire phase after it reads (Lexy emitting = next, next = not pressed), so the press of a step played in tick T is read at T+4 frame 1 and reaches the circuit at frame 2.
// Version 77: on the CC2 engine a settle between two ticks (the move settle of a level with several players, the settle of tick 1) matches no Lexy wire phase, so it keeps what every source emitted at the last wire phase, whatever its readers (an orange button and a pulse source apart): a door wired to a button follows the wire phase, not the move. The import keeps a counter output wired to its own input (cc2.selfWires), played on the CC2 engine only.
// Version 78: on the CC2 engine a jet that lights spares a block still in mid-step and judges it when it arrives; a block pushed by the decision of a yellow tank or a rover onto a sliding floor slides on the same frame as one the player pushed; a block pushed by an exit from a teleporter is held for its step; a teleporter exit held by a line of blocks looks at the step of each block of the line, not only the first.
// Version 79: on the CC2 engine a yellow tank let out of a cloner takes a normal step out of it (not a cooldown of 8), and a yellow tank whose decided step is refused keeps no cooldown, on any tile.
// Version 80: on the CC2 engine a block that enters a blue teleporter skips a destination pad that already holds an actor, the player included, as the original game does; a player or a monster that jumped in the tic before a block settles holds its destination pad only once it has landed there, and still holds the pad it entered until then.
// Version 81: on the CC2 engine a monster that presses a brown button ejects at once the actor held in the linked trap, as a press by a block or the player does, and a press whose presser a bomb kills on the button stays held for good; a monster freed this way is held again at its turn, facing the way it chose, when nothing holds the button any more.
// Version 82: on the CC2 engine a blue button marks every blue tank, those held in cloners included, and each tank turns when it next decides, two presses cancelling each other; the press of a block or a monster that a trap ejects onto a blue button, a bomb lying on it included, lands in the original game's tic.
// Version 83: on the CC2 engine a push on a block that slides or rides a force floor waits for that block's own turn, also when the player is carried, comes out of a teleporter or is one of several, and a block that already holds a waiting push cannot be pushed again; a waiting push refused on a force floor falls back to the floor's direction.
// Version 84: on the CC2 engine a rolling ball that runs into lit dynamite destroys it without a blast, leaving an explosion that bars the player, unless a wall stops the ball first; a no-sign over a bomb, kept by a new import, stays when the bomb is spent and goes with it in a dynamite blast.
// Version 85: on the CC2 engine a mirror pushes a line of blocks, waits for a sliding block's own turn and pulls with the hook as the player does, a blocked slide no longer delays it, a block on a force floor is not pushed along in a line, a sliding block does not push a block that slides itself, and the hook lets go of an actor whose step ends in the same tic.
// Version 86: on the CC2 engine a block, a creature, a mirror or the player on an unpowered red teleporter keeps trying to leave it until a way opens or the power returns, a push on a block that reaches a teleporter sends it out of the destination that way, and a creature whose jump finds no exit loses its next move.
// Version 87: on the CC2 engine a monster or a mirror that the player's hook is pulling cannot step onto a player to kill: it is blocked instead, until its next step ends; and a clone machine listed before the block that presses its button releases one frame earlier.
// Version 88: on the CC2 engine a force floor flipped by a wire or a gray button carries what stands on it the old way for one more decision, and a step refused that way tries the new way at once.
// Version 89: on the CC2 engine with several players a green button pressed early in a tic toggles its walls before the next move the player is holding is judged.
// Version 90: on the CC2 engine a block, or a clone, that lands on a yellow button turns the yellow tanks in the tic it lands, not some tics later.
// Version 91: on the CC2 engine a monster refused on a force floor tries again in the next frame and a refused player takes the item under him; a clone released onto a slide before the pass leaves in the frame Lexy does; a pusher does not shove a block in the pre-pass; a yellow press drops the queued ones whose step ended before it.
// Version 92: on the CC2 engine the self wire of an AND, XOR, NAND or latch gate (its output wired to one of its own inputs) is kept by the import with its port, as the counter's already was, so the gate feeds itself one wire phase later as in Lexy.
// Version 93: on the CC2 engine a player without a helmet who walks into a lit dynamite dies where he stands, and a dynamite lit by a player in a helmet keeps the helmet and only bars him; a step that pushes a block also pulls with the hook, and the hook holds him back on a forced step too.
// Version 94: on the CC2 engine a monster pressing a brown button frees the trapped one only when that one has finished its step, a player refused both ways on ice keeps sliding and a forced step does not push a block still in motion, a monster stepping onto a teleporter jumps at its slot in the next tic, a hard-pad exit reads no key, an exit back into the traveller's own cell is open, and a player probing an exit onto a monster dies unless a helmet shields him.
// Version 95: on the CC2 engine a player stepping onto a red or yellow pad jumps at his own decision like a blue one, and the inventory cycle pressed then counts the tools after the pickup; a monster standing on its ice load cell decides as on plain ground, a corner turning its facing first and a refused last preference bonking; a player refused on the ice he stands on bonks and tries the other way at once, and refused both ways he slides on with his keys ignored; a fireball forced off a force floor melts an ice block ahead and tries again next frame; a step made in the pre-pass ends in its own pass and a monster landing from a pad in frame 0 no longer takes an extra tic.
// Version 96: on the CC2 engine a level with several players runs in actor order like one with a single player, every player taking his place in the list (a parked player in the frame-2 phase takes his slot in the pass), and a parked player on a trap a press opened is ejected, one on a trap opened by a wire only stays.
// CC2_RULES_VERSION is the replay signature, not a runtime switch: the rules above run for every CC2-engine level off the CC3D pace.
// Note: a later change to the two-key rules of the CC2 engine (the slap, the choice between two held keys) changes what a
// recorded {dir, alt} move replays to, so it needs a bump of CC2_RULES_VERSION.

/** The fake walls a block slap of the CC2 engine shows for what they are, as a bump does: a blue fake wall turns to floor. */
export const CC2_SLAP_REVEALED_TILE_IDS: readonly string[] = ['blue_wall_fake'];

/** Rules version of the Lynx engine, for replays recorded on Lynx levels. */
export const LYNX_RULES_VERSION = 1;

/**
 * Rules version of the CCLP profile (the Lynx engine plus the CCLP modules: two held keys, the block slap). A replay of a
 * CCLP level is signed with both versions, so a change to either drops it.
 */
export const CCLP_RULES_VERSION = 1;

/** Version of the load-time move of stored .DAT packs to the CCLP engine; a stored record at this version skips it. */
export const CCLP_STORED_MOVE_VERSION = 1;

/**
 * Release time (ms) of v2.44.0, the first build whose .DAT imports play the CCLP engine. A pack imported at or after it is
 * not an old import, so the record-only checks of the stored pack move never vouch for it.
 */
export const CCLP_IMPORT_RELEASE_MS = 1795733334000;

/**
 * Rules version of the CC3D engine, for replays recorded on CC3D levels.
 * Version 6: a dirt, ice or colour block that cleans slime stays on the cleaned floor.
 */
export const CC3D_RULES_VERSION = 6;

/**
 * Pace version of a CC3D level converted to Epoxy, for replays recorded on those levels (they sign as
 * "epoxy-3d:<version>"); bump it when a change alters how recorded moves play out on them.
 * Version 15: a dirt, ice or colour block that cleans slime stays on the cleaned floor.
 */
export const CC3D_PACE_VERSION = 15;

/** The native slime tile, whose entering block cleans the cell and disappears. */
export const NATIVE_SLIME_TILE_ID = 'slime';
/**
 * Art of the native slime, told apart from the slime that keeps the block: painter, sprite and painted
 * cell are named by it, while the `slime` art stays the model of the imported slimes.
 */
export const NATIVE_SLIME_ART_ID = 'slime_native';
/** Palette key of the splash of the native slime, also the colour key of its visual event. */
export const SPLASH_ACID_COLOR_KEY = 'fxSplashAcid';

/** The CC3D slime tile, which native and classic-rules Epoxy levels may hold too. */
export const SLIME_3D_TILE_ID = 'slime_3d';

/**
 * Rules version of the CC3D slime on native and classic-rules levels: a level that holds it, or a monster that trails it,
 * signs its replays with this version after its engine's one, so a change to the slime leaves every other replay alone.
 * Version 2: a dirt, ice or colour block that cleans slime stays on the cleaned floor.
 */
export const SLIME_3D_RULES_VERSION = 2;

/**
 * Feature switches. `foreignAuthoring` brings back the editing and export
 * paths for other games' formats: the Lynx and CC3D rule sets for new levels,
 * the CC3D room template, and the .DAT and CC3D XML exports. Off by default:
 * Epoxy levels are authored for Epoxy. The code and its tests stay in place.
 */
export const FEATURE_FLAGS = {
  foreignAuthoring: false,
  /**
   * Moves the packs imported from a .DAT file before community sets played the CCLP engine to that engine on load
   * (see packs/cclpMigration). On: the rewrite of stored player data was accepted; remove the flag one release later.
   */
  cclpStoredPackMove: true
} as const;

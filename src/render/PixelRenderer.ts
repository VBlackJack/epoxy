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

import { ConfigRegistry } from '../config/ConfigRegistry';
import { usesCc2Engine } from '../core/epoxy/ccRules';
import { BLOCK_TARGET_TILE_ID, DEFAULT_PLAYER_CHARACTER, FLOOR_TILE_ID, effectiveDynamiteFuseTicks, MELINDA_CHARACTER, PHASE_LINE_PATTERN, STONE_ITEM_ID, TOGGLE_CHANNEL_COLORS, channelOfButtonAction } from '../core/coreConstants';
import { PlayEngine } from '../core/PlayEngine';
import { bootsRevealHiddenWalls, featuresFor } from '../core/RulesetFeatures';
import { JUNCTION_NO_SWITCH, JUNCTION_SAMPLE_MASK, paintRailJunction, paintRailPiece } from './railArt';
import { paintRelayPad, paintWiredMark } from './relayArt';
import {
  WIRED_BASE_TILE,
  WIRED_LIT_JET_TILE,
  WIRED_SHAPE_OF_TILE,
  WIRED_TRAP_TILE,
  paintWiredDevice,
  type WiredColours
} from './wiredArt';
import { BlockSplash, Direction, GraphicsStyle, GridPoint, LitCharge, PlayerCharacter, RunewardArtConfig, ThemePalette, TileDefinition } from '../core/types';
import {
  BLOCK_ON_TARGET_COLOR_KEY,
  BLOCK_TARGET_COLOR_KEY,
  DEFAULT_COLOR_KEY,
  FX_COLOR_KEYS,
  teleporterGlyphKey
} from './paletteKeys';
import { blockCellsKey, collectBlockCells } from './blockCover';
import {
  CC3D_MOB_BASES,
  EPOXY_MOB_BASES,
  EPOXY_SHOT_PAINTERS,
  SHOT_PAINTER_ID,
  GOLEM_CONTROL_PAINTER_ID,
  GOLEM_YELLOW_PAINTER_ID,
  SAND_PAINTER_ID,
  Cc3dMobBase,
  Cc3dPaintTools,
  isCc3dId,
  paintCc3dBadge,
  paintCc3dFloatingBlock,
  paintCc3dItem,
  paintCc3dMob,
  paintCc3dTerrain
} from './cc3dPainters';
import { MIRROR_MARK_COLOURS, MIRROR_PLAYER_ALPHA, paintMelindaBow, paintMonsterDot } from './cc2Marks';
import {
  CC2_ENTITY_ITEM_ART,
  CC2_ITEM_VARIANTS,
  CC2_TERRAIN_VARIANTS,
  cc2VariantOf,
  drawsMark,
  SEALED_TRAP_TILE,
  isImportedLevel,
  paintCc2Mark,
  paletteMarkColours,
  type MarkPalette
} from './cc2Variants';
import { CC2_PLACEHOLDER_INSET_RATIO, isCc2Id, paintCc2Placeholder } from './cc2Placeholder';
import { FrameBudgetGuard } from './frameBudget';
import {
  AUTO_QUALITY_ID,
  GraphicsQuality,
  DEFAULT_RENDER_SETTINGS,
  QUALITY_LEVELS,
  RenderSettings,
  resolveFrameBudget,
  resolveQualitySettings,
  resolveTheme
} from './renderSettings';
import type { SokobanSkinLoader } from './sokobanSkin';
import {
  DEFAULT_PLAYER_SKIN,
  PLAYER_SKIN_RUNEWARD_CHARACTER,
  effectivePlayerSkin,
  type PlayerSkinId
} from './playerSkin';
import { completePose, poseExtrasOf, type PlayerPoseExtras } from './styles/runeward/runewardCharacter';
import { frameScaleFromDelta, scaleDecay, scaleLerpFactor } from './renderTiming';
import {
  collectTerrainFeatures,
  EMPTY_TERRAIN_FEATURES,
  TerrainFeatures,
  TerrainSnapshot,
  teleportGroupKey
} from './terrainState';
import {
  averageHexColours,
  BACKDROP_BLACK_MIX,
  BACKDROP_FALLBACK_COLOUR,
  BACKDROP_SPRITE_FALLBACK,
  darkenHexColour
} from './backdropColour';
import {
  cameraPositionWithInsets,
  FitReserve,
  FrameGeometry,
  LEVEL_FIT_MAX_ZOOM,
  LEVEL_FIT_MIN_TILES_SHORT_SIDE,
  levelTilePixelSize,
  pointToGrid
} from './viewMapping';
import { Light, LightingLayer } from './LightingLayer';
import {
  EDITOR_HIDDEN_STATE_BADGE_EDGE,
  EDITOR_HIDDEN_STATE_BADGE_FILL,
  EDITOR_HIDDEN_STATE_BADGE_INSET_TILE,
  EDITOR_HIDDEN_STATE_BADGE_LINE_TILE,
  EDITOR_HIDDEN_STATE_BADGE_MIN_LINE_PX,
  EDITOR_HIDDEN_STATE_BADGE_SIZE_TILE
} from '../ui/uiConstants';
import { paintColorGlyph } from './colorGlyph';
import { paintSignalTile, SIGNAL_TILE_KINDS } from './signalTilePainter';
import { ICE_BEND_BAND_WIDTH_TILE, ICE_BEND_RADIUS_TILE, iceBendGeometry, IceBendGeometry, paintIceBend, QUARTER_TURN } from './iceBend';
import {
  cellHash,
  hasAll,
  ISOLATED_TILE,
  NEIGHBOUR,
  neighbourMask,
  TileNeighbours,
  tileNeighbours
} from './tileNeighbours';
import {
  applyRetroShadow,
  composeRetroLayers,
  retroItemLayers,
  retroArrowBlockLayers,
  retroLayersKey,
  RetroLayer,
  retroMonsterSprite,
  retroPlayerSprite,
  retroShadowExtent,
  retroShadowSignature,
  retroThinLayers,
  retroTileLayers,
  RETRO_SPRITE_ANIMATED_TILES
} from './retroCompose';
import {
  createRetro16SpriteSource,
  findRetro32PaletteErrors,
  findRetroSheetErrors,
  hasRetroSprite,
  resolveRetroRamps,
  RetroRamps,
  RETRO_SHEET,
  RETRO_SPRITE_SIZE,
  SpriteSource,
  SpriteStyleSpec
} from './retroSprites';
import { RETRO_SPRITE } from './retroSpriteNames';
import { getRenderStyle, nextRenderStyle, RenderStyleDescriptor } from './styles/renderStyles';
import {
  findRunewardPainter,
  RUNEWARD_PAINTERS,
  type RunewardPaintEnv,
  type RunewardPainters
} from './styles/runeward/runewardTiles';
import { validRunewardArt } from './styles/runeward/runewardArtGuard';
import { createRetro32SpriteCache, createRetro32ThemeSprites, Retro32SpriteCache } from './retro32';
import { bandStops, GradientStop } from './styles/gradientBands';
import {
  createRetroHdRecolour,
  findStyleFamilyErrors,
  findStylePaletteErrors
} from './styles/retroHdPalette';
import { type PixelArtEnv, FULL_TURN, roundRectPath, CHANNEL_PAINTER_COLORS, CC3D_COLOR_BLOCK_BASES, BLOCK_TYPES, BLOCK_RADIUS_TILE } from './pixelArtEnv';
import { paintPocketPad, buttonColor, teleportRingColor, drawKeyGlyph, drawForbiddenItem, drawFlameJetNozzle, drawTurtle, drawButtonGlyph, drawHintGlyph, paintItem } from './pixelItemArt';
import { paintEntity } from './pixelEntityArt';
import { paintPlayer, drawControlledRing, drawAimChevron } from './pixelPlayerArt';
import { paintLaserTile, drawBeamCells, type BeamCellsDraw } from './pixelLaserArt';
import { StyleOverlayLayer } from './styleOverlayLayer';

export type { BeamCellsDraw } from './pixelLaserArt';
export { LCD_GAP_RATIO } from './styleOverlayLayer';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Radius as a fraction of a tile. */
  radius: number;
  color: string;
  alpha: number;
  decay: number;
}

interface ShockwaveRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  alpha: number;
}

/**
 * Which part of a tile to draw: the static part goes into the terrain cache, the
 * animated part is drawn over it every frame, 'all' draws both (editor, icons).
 */
type TilePass = 'all' | 'static' | 'animated';

/** Sprites, ramps and parameters the retro sprite path draws with right now. */
interface ActiveSpriteStyle {
  readonly spec: SpriteStyleSpec;
  readonly ramps: RetroRamps;
  readonly source: SpriteSource;
}

type RetroPaletteTable = Record<string, Record<string, string[]>> | undefined;

/** Palette and theme a style draws with: the config's own, or recoloured for a Retro HD style. */
interface StyleColours {
  readonly palette: Record<string, string>;
  readonly theme: ThemePalette | undefined;
}

/** Prefix of the console report when the colours of a Retro HD style fail validation. */
/** Facing of the creatures and the player in palette icons. */
const ICON_FACING: Direction = 'S';

const STYLE_PALETTE_INVALID_REPORT = 'Render style palette rejected, drawing with the HD Neon colours:';
/** Quality level at which overlays are not drawn. */
const LOWEST_QUALITY: GraphicsQuality = QUALITY_LEVELS[QUALITY_LEVELS.length - 1];
/** A gradient needs at least this many bands to be cut; offset of the stop that closes a gradient. */
const MIN_GRADIENT_BANDS = 2;
const GRADIENT_END_OFFSET = 1;

/** Parts of the shadow a floor cell receives from casters north, west or only north-west of it. */
type ShadowPart = 'north' | 'west' | 'corner';

const MODERN_ANIMATED_TILES: ReadonlySet<string> = new Set([
  'water',
  'fire',
  'force_n',
  'force_e',
  'force_s',
  'force_w',
  'force_random',
  'force_cycle',
  'flame_jet_on',
  'flame_jet_wired_on',
  'exit',
  'teleport',
  'teleport_red',
  'teleport_blue',
  'teleport_yellow',
  'teleport_green',
  'ice',
  'ice_nw',
  'ice_ne',
  'ice_sw',
  'ice_se'
]);
/** Tiles the legacy flat retro drawer animates (HD Neon editor, icons and no-theme fallback). */
const RETRO_ANIMATED_TILES: ReadonlySet<string> = new Set([
  'water',
  'fire',
  'flame_jet_on',
  'flame_jet_wired_on',
  'exit',
  'teleport',
  'teleport_red',
  'teleport_blue',
  'teleport_yellow',
  'teleport_green'
]);
const ANY_ANIMATED_TILES: ReadonlySet<string> = new Set([
  ...MODERN_ANIMATED_TILES,
  ...RETRO_ANIMATED_TILES,
  ...RETRO_SPRITE_ANIMATED_TILES,
  ...RUNEWARD_PAINTERS.animatedTiles
]);

/** Player skin the Runeward style leaves to the shared drawing. */
const RUNEWARD_DEFERRED_PLAYER_SKIN: PlayerSkinId = 'julien';
/** Tiles that look like floor until the player holds boots that reveal them. */
export const HIDDEN_WALL_TILES: ReadonlySet<string> = new Set(['invisible_wall', 'appearing_wall']);
const APPEARING_WALL_TILE = 'appearing_wall';
/** The fake blue wall, which the editor marks with a small square. */
const FAKE_BLUE_WALL_TILE = 'blue_wall_fake';
/** Square marking a fake blue wall in the editor: offset and side, as fractions of the tile. */
const FAKE_WALL_MARK_OFFSET_TILE = 0.4;
const FAKE_WALL_MARK_SIZE_TILE = 0.2;
/** Dashed outline of a hidden wall marker: dash and gap length, and inset from the cell edge, in pixels. */
const HIDDEN_WALL_DASH_PX = 3;
const HIDDEN_WALL_INSET_PX = 3;
/** Line width of the marker in the themed (modern) drawing, which glows and needs a heavier line. */
const HIDDEN_WALL_LINE_PX_MODERN = 1.5;
/** Terrain cache key part while the player holds boots that reveal hidden walls. */
const REVEAL_KEY = 'eye';
/** Fuse ring of a lit charge: radius and width as tile fractions; the ring empties as the fuse burns, and the cell blinks near the end. */
const CHARGE_FUSE_RING = { radius: 0.46, widthTile: 0.07, warnFraction: 0.34, blinkTicks: 4, flashAlpha: 0.32 } as const;
/** Ripple a block leaves where it sank in water: ring radius and width as tile fractions, the peak opacity; the ring widens and fades over the splash life. */
const BLOCK_SPLASH_RING = { startRadius: 0.2, growRadius: 0.28, widthTile: 0.06, alpha: 0.85 } as const;
/** Angle the fuse ring starts from (twelve o'clock). */
const CHARGE_FUSE_RING_START = -Math.PI / 2;
/** Opacity of the awake lurker drawn over the seam of a sleeping one in the editor, so it can be found and told apart. */
const LURKER_EDITOR_MARKER_ALPHA = 0.55;
/**
 * Opacity of the monsters drawn see-through in every style that has no art of its own for them, by entity type: the
 * wisp and the ghost pass through walls (seen through, the ghost fainter), and the floor mimic is all but invisible
 * on the floor, keeping a faint mark so it can still be found in the editor.
 */
const MONSTER_DRAW_ALPHA: Readonly<Record<string, number>> = { wisp: 0.7, ghost: 0.55, floor_mimic: 0.2 };
/** Thin wall bar: thickness as a share of the tile, with a floor in pixels per drawing style. */
const THIN_BAR_TILE = 0.14;
const THIN_BAR_MIN_PX_NEON = 5;
const THIN_BAR_MIN_PX_FLAT = 4;
/** Transmogrifier pad inset from the cell edge, as a fraction of the cell. */
const TRANSMOGRIFIER_PAD_INSET = 0.12;
/** Transmogrifier pad corner radius in the rounded styles, as a fraction of the cell. */
const TRANSMOGRIFIER_PAD_RADIUS = 0.18;
/** Distance from the cell centre to the base of each transmogrifier arrow, as a fraction of the cell. */
const TRANSMOGRIFIER_ARROW_REACH = 0.3;
/** Half the base height of each transmogrifier arrow, as a fraction of the cell. */
const TRANSMOGRIFIER_ARROW_HALF_HEIGHT = 0.18;
/** Distance from the cell centre to the tip of each transmogrifier arrow, as a fraction of the cell. */
const TRANSMOGRIFIER_ARROW_TIP_GAP = 0.06;
/** Turn plate arc radius, as a fraction of the cell. */
const TURN_PLATE_ARC_RADIUS = 0.27;
/** Turn plate arc stroke width, as a fraction of the cell. */
const TURN_PLATE_ARC_WIDTH = 0.1;
/** Turn plate arrowhead length along the arc tangent, as a fraction of the cell. */
const TURN_PLATE_HEAD_LENGTH = 0.22;
/** Turn plate arrowhead half base width, as a fraction of the cell. */
const TURN_PLATE_HEAD_HALF_WIDTH = 0.17;
/** Turn plate arc sweep: three quarters of a turn, starting at the top of the pad. */
const TURN_PLATE_ARC_SWEEP = QUARTER_TURN * 3;
/** Swivel door pivot dot radius, as a multiple of the bar thickness. */
const SWIVEL_PIVOT_RADIUS_BARS = 1.1;
/** Swivel door pivot dot centre, as a multiple of the bar thickness from the closed corner. */
const SWIVEL_PIVOT_OFFSET_BARS = 0.5;
/**
 * Whether cells with stacked layers under the shown one get a corner marker. Off in play; meant for
 * the CC3D editor, which turns it on for its own canvas.
 */
const HIDDEN_LAYER_MARKER_DEFAULT = false;
const HIDDEN_LAYER_MARKER_TILE = 0.22;
/** A CC2 canopy: a semi-opaque roof over the cell, with diagonal rafters, in every style. */
const CANOPY_ALPHA = 0.8;
const CANOPY_RAFTER_ALPHA = 0.45;
const CANOPY_RAFTER_SPACING_TILE = 0.25;
const CANOPY_RAFTER_LINE_TILE = 0.04;
const CANOPY_RAFTER_MIN_LINE_PX = 1;

/** Sprite padding around a glowing shape, as a multiple of the strongest blur radius. */
const GLOW_PAD_FACTOR = 2;

/** Retro tiles flip animation phase every N engine ticks, over a cycle of N phases. */
const RETRO_PHASE_TICKS = 8;
const RETRO_PHASE_COUNT = 4;
/** The retro sprite style is usable once this sprite and this palette ramp exist. */
const RETRO_READY_SPRITE = RETRO_SPRITE.floor;
const RETRO_READY_RAMP = 'floor';
/** Prefix of the console report when the retro palettes or sprites fail validation. */
const RETRO_INVALID_REPORT = 'Retro sprites rejected, using the flat retro drawer:';
/** Prefix of the console report when the 32-Bit ramps cannot be derived and 16-Bit sprites are used. */
const RETRO32_INVALID_REPORT = '32-Bit Retro ramps unavailable, using the 16-Bit sprites:';
/** Smallest sprite cache the 32-Bit style may be given. */
const RETRO32_MIN_CACHE_ENTRIES = 1;
/** Separator of the parts of a retro canvas key; never part of a layer name. */
const RETRO_KEY_SEPARATOR = '|';
/** The 32-Bit shine sweeps across a sprite during this many animation frames of the 60 frame cycle. */
const SHINE_SWEEP_FRAMES = 24;
/** Distinct positions of the shine band over one sweep (one cached overlay each). */
const SHINE_STEPS = 12;
/** Half width of the fully lit shine band, as a fraction of the sprite size. */
const SHINE_CORE_HALF_WIDTH_RATIO = 0.09;
/** The soft edge of the band is this many times wider than its core. */
const SHINE_EDGE_FACTOR = 2;
/** Overlay alpha (0..255) of the band core and of its soft edge. */
const SHINE_CORE_ALPHA = 255;
const SHINE_EDGE_ALPHA = 110;
/** Bytes per RGBA pixel and offsets used when painting the shine overlay. */
const RGBA_BYTES = 4;
const RGBA_ALPHA_OFFSET = 3;
const OVERLAY_WHITE = 255;
/** Modern tile animation speed, in radians per reference frame. */
const MODERN_ANIM_SPEED = 0.08;
const ITEM_BOB_SPEED = 0.1;
const ITEM_BOB_AMPLITUDE_TILE = 0.04;
const FLOOR_RIVET_SIZE_TILE = 0.04;
const FLOOR_RIVET_INSET_TILE = 0.06;
/** Floor details picked by cell hash: a panel seam, a vent grille or a scuff. */
const FLOOR_DETAIL_KINDS = 3;
/** Bits of the cell hash skipped before picking the detail kind, so it does not follow the density test. */
const FLOOR_DETAIL_KIND_SHIFT = 8;
const FLOOR_VENT_SLATS = 3;
const FLOOR_VENT_WIDTH_TILE = 0.36;
const FLOOR_VENT_PITCH_TILE = 0.1;
const FLOOR_DETAIL_LINE_TILE = 0.025;
/** The shadow thrown sideways by a west caster is shallower than the one thrown by a north caster. */
const SIDE_SHADOW_RATIO = 0.6;
/** Retro shadows are dithered with square dots of one sixteenth of a tile. */
const RETRO_DITHER_DIVISOR = 16;
const WALL_RIM_ALPHA = 0.55;
/** Wall cells whose hash is a multiple of this show an engraved panel in their interior. */
const WALL_PANEL_EVERY = 3;
/** Retro wall front faces show a mortar joint every this fraction of a tile. */
const RETRO_BRICK_SPAN_TILE = 0.5;

/** Monsters alternate between two walk frames every this many reference frames. */
const MONSTER_FRAME_TICKS = 10;
const WALK_FRAMES = 2;
/** Below this distance (in tiles) from its cell, a sprite counts as standing still. */
const MOVING_EPSILON_TILES = 0.02;

/** Lights are gathered from terrain this many tiles beyond the view, so their glow can reach in. */
const LIGHT_MARGIN_TILES = 2;
const FLICKERING_LIGHTS: ReadonlySet<string> = new Set(['fire', 'flame_jet_on', 'fireball']);
/** Light id of the player, whose light an ink-on-paper Runeward variant replaces with a flickering torch. */
const PLAYER_LIGHT_ID = 'player';
const LIGHT_FLICKER_SPEED = 0.35;
const LIGHT_PHASE_X = 1.7;
const LIGHT_PHASE_Y = 2.3;
/** The iris starts as a small window on the player, this many tiles wide. */
const IRIS_MIN_RADIUS_TILE = 0.6;

/** Colours that have a colour toggle wall and button (green is the plain toggle wall). */
const TOGGLE_PAINTER_COLORS = TOGGLE_CHANNEL_COLORS;

/**
 * Epoxy colour channel ids drawn by the cc3d painter of the same mechanic: the cc3d display id to paint.
 * Looked up before `isCc3dId`, which only knows the ids of the cc3d ruleset.
 */
const EPOXY_TO_CC3D_PAINTER: Readonly<Record<string, string>> = Object.fromEntries([
  ...CHANNEL_PAINTER_COLORS.map((c) => [`pressure_plate_${c}`, `cc3d_plate_${c}`]),
  ...CHANNEL_PAINTER_COLORS.flatMap((c) => [
    [`hold_door_${c}_closed`, `cc3d_hold_door_${c}_closed`],
    [`hold_door_${c}_open`, `cc3d_hold_door_${c}_open`]
  ]),
  ...TOGGLE_PAINTER_COLORS.flatMap((c) => [
    [`toggle_wall_${c}_closed`, `cc3d_toggle_door_${c}_closed`],
    [`toggle_wall_${c}_open`, `cc3d_toggle_door_${c}_open`],
    [`toggle_button_${c}`, `cc3d_toggle_control_${c}`]
  ]),
  ...CHANNEL_PAINTER_COLORS.map((c) => [`color_block_${c}`, `cc3d_block_${c}`]),
  // Turrets are drawn as the cc3d bots they play.
  ['turret_fixed', 'cc3d_bot_static'],
  ['turret_cw', 'cc3d_bot_cw'],
  ['turret_ccw', 'cc3d_bot_ccw'],
  ['turret_multi', 'cc3d_bot_multi'],
  // The puppet is the yellow golem and its control the golem control; the skitter is in EPOXY_MOB_BASES.
  ['puppet', GOLEM_YELLOW_PAINTER_ID],
  ['puppet_control', GOLEM_CONTROL_PAINTER_ID],
  // CC3D sand is drawn by its own painter in every style but Runeward, which paints it itself.
  ['sand', SAND_PAINTER_ID],
  ...Object.entries(EPOXY_SHOT_PAINTERS)
]);

/** Colour of each floating block tile: water with the block faint under the surface. */
const FLOATING_BLOCK_COLORS: Readonly<Record<string, string>> = Object.fromEntries(
  CHANNEL_PAINTER_COLORS.map((c) => [`floating_block_${c}`, c])
);


/** Block target mark, in tile units: ring inset from the cell edge, ring width, centre dot radius. */
const BLOCK_TARGET_MARK = { ringInset: 0.26, ringWidth: 0.08, dotRadius: 0.1 };
/** Outline of a block standing on a target, in tile units: inset from the block edge and width. */
const BLOCK_ON_TARGET_OUTLINE = { inset: 0.14, width: 0.07 };
/** The player's shadow shrinks by this much per tile of hop height. */
const PLAYER_SHADOW_SHRINK = 2.5;
/** Ground shadow under floating items, as fractions of a tile; it shrinks as the item bobs up. */
const ITEM_SHADOW = { y: 0.86, rx: 0.22, ry: 0.06, shrinkPerTile: 4 } as const;
/** Force floor arrows scroll over this span (tile fraction) at this speed (tile fraction per frame). */
const FORCE_SCROLL_SPAN_TILE = 0.15;
const FORCE_SCROLL_SPEED_TILE = 0.015;
/** Turning force floor: radians the pinwheel of arrows turns per render tick. */
const FORCE_CYCLE_SPIN_PER_TICK = 0.03;
/** Turning force floor: ring radius and arrow reach of the pinwheel, as fractions of the tile size. */
const FORCE_CYCLE_RING_RATIO = 0.2;
const FORCE_CYCLE_ARM_RATIO = 0.17;
/** Turning force floor: how far the arrow base sits behind the tip along the ring, and how wide it spreads, in arm lengths. */
const FORCE_CYCLE_BASE_BACK = 0.6;
const FORCE_CYCLE_BASE_SPREAD = 0.9;
/** Turning force floor: number of arrows on the ring, one per direction of the cycle. */
const FORCE_CYCLE_ARROWS = 4;
const EXIT_PULSE_BASE = 0.34;
const EXIT_PULSE_AMPLITUDE = 0.05;
const TELEPORT_CORE_BASE = 0.14;
const TELEPORT_CORE_AMPLITUDE = 0.03;
/** Radius of the colour-blind glyph at the centre of a colour teleporter, in tiles. */
export const TELEPORT_GLYPH_RADIUS_TILE = 0.11;
/** Low bits of the cell hash turned into an animation phase. */
const PHASE_MASK = 0xff;
const WATER_SPARKLE_SPEED = 0.6;
const WATER_SPARKLE_RADIUS_TILE = 0.035;
const FIRE_EMBERS = 3;
const FIRE_EMBER_SPEED = 0.9;
const FIRE_EMBER_SIZE_TILE = 0.04;
/** Ice glints sweep during the first part of a slow cycle, then the ice rests. */
const ICE_GLINT_SPEED = 0.18;
const ICE_GLINT_WINDOW = 0.18;
const ICE_GLINT_WIDTH_TILE = 0.06;
/** Angular length (radians) of the glint that runs along a bend; it changes direction every cycle. */
const ICE_BEND_GLINT_SPAN = 0.5;
/** Retro ice keeps a one-dot floor gutter around the cell; bends keep the same so the seam is even. */
const RETRO_ICE_INSET_PX = 1;

/** Mechanism wires and objective beacon styling. */
const LINK_DASH_PATTERN: number[] = [6, 4];
const NO_DASH: number[] = [];
const LINK_STYLE = {
  dashSpeed: 0.6,
  widthTile: 0.07,
  minWidthPx: 2,
  hoverAlpha: 0.95,
  trapAlpha: 0.72,
  clonerAlpha: 0.75,
  toggleAlpha: 0.65,
  teleportAlpha: 0.72,
  signalAlpha: 0.72,
  objectiveAlpha: 0.92,
  objectivePulseBase: 0.36,
  objectivePulseAmplitude: 0.12,
  objectivePulseSpeed: 0.16,
  objectiveHaloOffset: 0.14,
  objectiveRingWidthTile: 0.058,
  objectiveHaloWidthTile: 0.029
} as const;

/** Fractions of the canvas covered by overlays, per side. */
export interface CameraInsets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const NO_CAMERA_INSETS: CameraInsets = { left: 0, right: 0, top: 0, bottom: 0 };

/** How the tile size is chosen: 'fov' is the short side over the wanted rows, 'level' also fits the map to the canvas. */
export type FitMode = 'fov' | 'level';

/** Largest share of the canvas one side may be covered by. */
const MAX_CAMERA_INSET = 0.5;

function clampCameraInset(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_CAMERA_INSET, Math.max(0, value));
}

export class PixelRenderer {
  private animFrame: number = 0;
  /** Animation clock in reference frames (fractional), advanced from real elapsed time. */
  private timeTick: number = 0;
  /** True while a phased monster is drawn through the see-through pass, so the pass is not entered twice. */
  private drawingPhased = false;
  private lastFrameTimeMs: number | null = null;
  private currentViewportTiles: number = 13;
  private visualViewportTiles: number = 13;
  /** Camera, tile size and canvas size of the last drawn frame, for mapping clicks to cells. */
  private lastFrame: FrameGeometry | null = null;
  /** Fractions of the canvas covered by overlays (such as a floating d-pad) the camera keeps the player clear of. */
  private cameraInsets: CameraInsets = { ...NO_CAMERA_INSETS };
  private fitMode: FitMode = 'fov';
  /** Fractions of the canvas covered by the phone pad, for the level fit. */
  private fitReserve: FitReserve = { ...NO_CAMERA_INSETS };
  /** What the level fit last sized for; a change snaps the zoom and the camera instead of easing. */
  private levelFitKey = '';
  private lastMapWidth = 0;
  private lastMapHeight = 0;
  private style: GraphicsStyle = 'modern';
  private themeId: string = 'cyber_neon';
  private shakeIntensity: number = 0;
  private plannedPath: GridPoint[] = [];
  private showMechanismLinks: boolean = false;
  private hoveredGridPoint: GridPoint | null = null;
  private objectivePoint: GridPoint | null = null;

  private visualPlayerPos: { x: number; y: number } | null = null;
  private visualCameraPos: { x: number; y: number } | null = null;
  private visualEntityPos: Map<number, { x: number; y: number }> = new Map();
  private readonly activeEntityUids: Set<number> = new Set();
  // Cells covered by pushable blocks this frame (key y * width + x); a block hides what is under it.
  private readonly blockCells: Set<number> = new Set();
  private blockCellsWidth: number = 0;
  private hiddenLayerMarkers: boolean = HIDDEN_LAYER_MARKER_DEFAULT;
  private readonly panelLayerCache = new Map<string, readonly RetroLayer[]>();
  private lastLevelId: string = '';

  private particles: Particle[] = [];
  private shockwaves: ShockwaveRing[] = [];

  // Terrain cache: static tiles of the visible area plus a margin, redrawn only when
  // the terrain, trap states, style, theme or tile size change, or the camera leaves it.
  private readonly terrainSnapshot = new TerrainSnapshot();
  private terrainFeatures: TerrainFeatures = EMPTY_TERRAIN_FEATURES;
  private terrainCache: HTMLCanvasElement | null = null;
  private terrainCacheCtx: CanvasRenderingContext2D | null = null;
  private terrainCacheKey: string = '';
  private trapStateKey: string = '';
  private blockCellsStateKey: string = '';
  private signalStateKey: string = '';
  /** The cells whose signal node is on, read from the engine each frame; undefined without signals. */
  private poweredSignalCells: ReadonlySet<number> | undefined;
  /** The Chip's Challenge 2 track cells of the running level by cell index (segments and active segment); undefined without any. */
  private railDrawCells: ReadonlyMap<number, { mask: number; active: number }> | undefined;
  /** Text key of the state behind `railDrawCells`, so the map is rebuilt, and the terrain cache redrawn, only when a switch moved. */
  private railDrawKey: string = '';
  private railStateKey: string = '';
  private counterValues: ReadonlyMap<number, number> | undefined;
  private readonly cacheRegion = { x0: 0, y0: 0, x1: -1, y1: -1 };

  /** Pre-rendered glowing shapes, keyed by kind, style and size. */
  private readonly sprites: Map<string, HTMLCanvasElement> = new Map();
  /** Cache shared by the Runeward painters, created the first time one of them draws. */
  private runewardCache: Map<string, unknown> | null = null;

  /** Wall-joining and shadow-casting tile sets, rebuilt when the settings object changes. */
  private tileSetsSource: RenderSettings | null = null;
  private wallJoinTiles: ReadonlySet<string> = new Set();
  private shadowCasterTiles: ReadonlySet<string> = new Set();
  private litTiles: ReadonlySet<string> = new Set();
  /** Retro shadow dithering, one pattern per dot size and colour. */
  private readonly ditherPatterns: Map<string, CanvasPattern> = new Map();
  /** Composed 16x16 retro sprites (tiles, items, monsters, player), keyed by theme and layer stack. */
  private readonly resolveTile = (id: string): TileDefinition => ConfigRegistry.getTile(id);
  /** What the extracted painters read from this renderer; every member stays lazy. */
  private readonly art: PixelArtEnv = {
    pal: () => this.pal(),
    settings: () => this.getSettings(),
    isHdVector: () => this.isHdVector(),
    glow: () => this.descriptor().glow
  };
  /** The LCD grid and style textures, with their canvases. */
  private readonly overlay = new StyleOverlayLayer(this.art);
  private readonly retroCanvases: Map<string, HTMLCanvasElement> = new Map();
  private retroRampsSource: Record<string, Record<string, string[]>> | undefined;
  /** False until the palettes object has been validated once; a new object is validated again. */
  private retroPalettesSeen = false;
  private retroPalettesValid = false;
  /** Floor shadow extent in sprite pixels, recomputed only when the configured depth changes. */
  private retroExtentTile = Number.NaN;
  private retroExtent = { depth: 0, side: 0 };
  private retroRampsTheme: string = '';
  private retroRampsCache: RetroRamps = {};
  /** Sprite style in use, rebuilt when the style, the 16-Bit ramps or the 32-Bit palettes change. */
  private spriteStyleMemo: {
    styleId: GraphicsStyle;
    ramps16: RetroRamps;
    palettes32: RetroPaletteTable;
    cacheEntries: number;
    value: ActiveSpriteStyle | null;
    /** The 16-Bit sprites a 32-Bit style degrades to when tiles are drawn smaller than its sprites. */
    small: ActiveSpriteStyle | null;
  } | null = null;
  /** Tile size in pixels of the frame being drawn; infinite outside a frame (icons, editor). */
  private frameTilePx = Number.POSITIVE_INFINITY;
  /** Sprite style resolved once for the frame being drawn; undefined until first asked in a frame. */
  private frameSprite: ActiveSpriteStyle | null | undefined;
  /** True while a frame is drawn, so the per-frame sprite style may be kept. */
  private inFrame = false;
  /** The next frame is not timed: it rebuilds caches after a style or theme change. */
  private skipBudgetFrame = false;
  /** Rasterized 32-Bit sprites, one instance for every theme (the keys carry the theme). */
  private retro32Cache: Retro32SpriteCache | null = null;
  private retro32CacheSize = 0;
  /** Problems found in the 32-Bit palette overrides, checked once per palettes object. */
  private retro32PaletteErrors: string[] = [];
  /** Palettes the 32-Bit cache was filled from; a new object empties it. */
  private retro32CachePalettes: { p16: RetroPaletteTable; p32: RetroPaletteTable } | null = null;
  /** Colours of the active Retro HD style, rebuilt when the style, the theme or one of the config tables changes. */
  private styleColoursMemo: {
    styleId: string;
    themeId: string;
    palette: unknown;
    themes: unknown;
    table: unknown;
    families: unknown;
    value: StyleColours;
  } | null = null;
  /** Config objects whose invalid Retro HD palettes were already reported. */
  private readonly reportedStyleConfigs: WeakSet<object> = new WeakSet();
  /** Shine overlays of 32-Bit items and blocks, keyed like retroCanvases plus the sweep step. */
  private readonly retroShineCanvases: Map<string, HTMLCanvasElement> = new Map();
  /** Style id the cached shadow extent was computed for. */
  private retroExtentStyle = '';
  /** Low resolution canvas the retro scene is drawn on, one pixel per sprite pixel. */
  private retroScene: HTMLCanvasElement | null = null;
  private retroSceneCtx: CanvasRenderingContext2D | null = null;
  /** Bend geometry per corner ice tile id, null for ice that slides straight. */
  private readonly iceBends: Map<string, IceBendGeometry | null> = new Map();

  /** Sokoban skin images, once the app has installed them; null in tests that do not. */
  private skinLoader: SokobanSkinLoader | null = null;
  /** The player's choice; the skin also needs a Sokoban level and loaded images. */
  private skinEnabled = true;
  /** Skin in use for the scene being drawn; read only by the scene path, never by public draw calls. */
  private skinActive = false;
  /** Hidden walls are marked in the scene being drawn (the player holds boots that reveal them); false outside renderViewport. */
  private frameRevealsHiddenWalls = false;
  /** The scene being drawn is a level imported from Chip's Challenge 2 or 3D; false outside renderViewport. */
  private frameImportedLevel = false;
  /** Look of the player character; the default is the stock player. */
  private playerSkin: PlayerSkinId = DEFAULT_PLAYER_SKIN;
  /** The character of the level being drawn; the icon and the editor draw Chip. */
  private playerCharacter: PlayerCharacter = DEFAULT_PLAYER_CHARACTER;

  private readonly lighting = new LightingLayer();
  /** Lights gathered while drawing a frame, reused across frames. */
  private readonly lights: Light[] = [];
  /** Scratch neighbourhood for animated tiles, which only need the cell hash. */
  private readonly animNeighbours: TileNeighbours = { ...ISOLATED_TILE };
  private lcdEnabled: boolean = false;
  private reducedMotion: boolean = false;
  /** Opening iris: 0 when a level starts, 1 once fully open. */
  private irisProgress: number = 1;
  private irisLevelId: string = '';
  private irisLastSteps: number = 0;
  private quality: GraphicsQuality | typeof AUTO_QUALITY_ID = AUTO_QUALITY_ID;
  private effectiveQuality: GraphicsQuality = QUALITY_LEVELS[0];
  private readonly frameGuard = new FrameBudgetGuard();
  private onQualityLowered: ((quality: GraphicsQuality) => void) | null = null;

  public incrementFrame(): void {
    this.animFrame = (this.animFrame + 1) % 60;
  }

  public getStyle(): GraphicsStyle {
    return this.style;
  }

  public setStyle(style: GraphicsStyle): void {
    if (style !== this.style) {
      this.restartFrameBudget();
      // The Runeward cache holds drawings made with the art of the previous style.
      this.runewardCache?.clear();
    }
    this.style = style;
  }

  public toggleStyle(): GraphicsStyle {
    this.setStyle(nextRenderStyle(this.style).id);
    return this.style;
  }

  /** Installs the loader of the Sokoban skin images. */
  public setSkinLoader(loader: SokobanSkinLoader | null): void {
    this.skinLoader = loader;
  }

  /**
   * One string that changes whenever how the same cells look changes (style, theme, player skin, quality):
   * a caller that keeps a picture of the map compares it to know the picture is stale.
   */
  public getAppearanceKey(): string {
    return [this.getStyle(), this.getThemeId(), effectivePlayerSkin(this.playerSkin, this.usesRunewardCharacters()), this.getQuality()].join('|');
  }

  public getPlayerSkin(): PlayerSkinId {
    return this.playerSkin;
  }

  public setPlayerSkin(skin: PlayerSkinId): void {
    this.playerSkin = skin;
  }

  public isSokobanSkinEnabled(): boolean {
    return this.skinEnabled;
  }

  public setSokobanSkinEnabled(enabled: boolean): void {
    this.skinEnabled = enabled;
    // Runs at startup and from a click handler only, never per frame: a toggle retries a failed load.
    if (enabled && this.skinLoader && !this.skinLoader.ready) void this.skinLoader.load();
  }

  public getThemeId(): string {
    return this.themeId;
  }

  public setThemeId(id: string): void {
    if (id !== this.themeId) {
      this.restartFrameBudget();
      this.runewardCache?.clear();
    }
    this.themeId = id;
  }

  /** Accent colour of the active theme, for the HUD to follow the biome. */
  public getThemeAccent(): string | undefined {
    return this.getRawTheme()?.accentGlow;
  }

  /** True when the LCD grid is shown: it was asked for and the active style allows it. */
  public isLcdEnabled(): boolean {
    return this.lcdEnabled && this.descriptor().lcdAllowed;
  }

  /** The LCD choice the player made, kept whatever the active style does with it. */
  public getLcdPreference(): boolean {
    return this.lcdEnabled;
  }

  private descriptor(): RenderStyleDescriptor {
    return getRenderStyle(this.style);
  }

  /** The Runeward painters when the active style draws with them and the config has its colours, else null. */
  private runewardPainters(): RunewardPainters | null {
    if (this.descriptor().painterSet !== 'runeward') return null;
    return this.runewardArt() ? RUNEWARD_PAINTERS : null;
  }

  /** What a Runeward painter may use besides its arguments; the cache is created on first use. */
  private runewardEnv(art: RunewardArtConfig, signalPowered: boolean = false, signalCount?: number): RunewardPaintEnv {
    this.runewardCache ??= new Map<string, unknown>();
    return { timeTick: this.timeTick, signalPowered, ...(signalCount === undefined ? {} : { signalCount }), ...(this.inFrame && this.frameImportedLevel ? { hideLookAlikeMarks: true } : {}), reducedMotion: this.reducedMotion, cache: this.runewardCache, art };
  }

  /** Colours of the Runeward painters, or null when the config lacks them or holds an unusable one. */
  private runewardArt(): RunewardArtConfig | null {
    const game = ConfigRegistry.getGame();
    const variant = this.descriptor().artVariant;
    return validRunewardArt(variant === null ? game.runewardArt : game.runewardArtVariants?.[variant]);
  }

  /** True for the vector HD Neon drawing, false for the sprite styles and the flat retro fallback look. */
  private isHdVector(): boolean {
    return this.descriptor().sprite === null;
  }

  public setLcdEnabled(enabled: boolean): void {
    this.lcdEnabled = enabled;
  }

  /**
   * With reduced motion, the opening iris, the hops, the bobbing, the screen shake and the ice
   * glints are skipped.
   */
  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  /** The quality chosen by the player; 'auto' starts high and steps down when frames run slow. */
  public getQuality(): GraphicsQuality | typeof AUTO_QUALITY_ID {
    return this.quality;
  }

  public setQuality(quality: GraphicsQuality | typeof AUTO_QUALITY_ID): void {
    this.quality = quality;
    this.effectiveQuality = quality === AUTO_QUALITY_ID ? QUALITY_LEVELS[0] : quality;
    this.frameGuard.reset();
  }

  /** Quality in use right now, which differs from the chosen one only in automatic mode. */
  public getEffectiveQuality(): GraphicsQuality {
    return this.effectiveQuality;
  }

  /** Called when automatic quality steps down, with the new level. */
  public setOnQualityLowered(callback: ((quality: GraphicsQuality) => void) | null): void {
    this.onQualityLowered = callback;
  }

  /** Drops the timings gathered so far and ignores the next frame, which rebuilds caches. */
  private restartFrameBudget(): void {
    this.frameGuard.reset();
    this.skipBudgetFrame = true;
  }

  /** In automatic mode, steps quality down one level when frames keep exceeding the budget. */
  private watchFrameBudget(frameMs: number): void {
    if (this.skipBudgetFrame) {
      // A frame that rebuilt caches is a one-off cost, not a sign the device is slow.
      this.skipBudgetFrame = false;
      this.frameGuard.reset();
      return;
    }
    if (this.quality !== AUTO_QUALITY_ID) return;
    if (!this.frameGuard.record(frameMs, resolveFrameBudget(ConfigRegistry.getGame().graphics))) return;
    const index = QUALITY_LEVELS.indexOf(this.effectiveQuality);
    if (index >= QUALITY_LEVELS.length - 1) return;
    this.effectiveQuality = QUALITY_LEVELS[index + 1];
    this.onQualityLowered?.(this.effectiveQuality);
  }

  public cycleTheme(): string {
    const themes = ConfigRegistry.getGame().themes;
    if (!themes) return this.themeId;
    const keys = Object.keys(themes);
    if (keys.length === 0) return this.themeId;
    const idx = keys.indexOf(this.themeId);
    this.restartFrameBudget();
    this.themeId = keys[(idx + 1) % keys.length];
    return this.themeId;
  }

  public setPlannedPath(points: GridPoint[]): void {
    this.plannedPath = points;
  }

  public setHoveredGridPoint(pt: GridPoint | null): void {
    this.hoveredGridPoint = pt;
  }

  public setObjectivePoint(pt: GridPoint | null): void {
    this.objectivePoint = pt;
  }

  public toggleMechanismLinks(): boolean {
    this.showMechanismLinks = !this.showMechanismLinks;
    return this.showMechanismLinks;
  }

  public setShowMechanismLinks(show: boolean): void {
    this.showMechanismLinks = show;
  }

  public isShowingMechanismLinks(): boolean {
    return this.showMechanismLinks;
  }

  /** Fractions of the canvas (0..0.5 each) hidden under overlays; the camera keeps the player in the free area. */
  public setCameraInsets(insets: CameraInsets): void {
    const next: CameraInsets = {
      left: clampCameraInset(insets.left),
      right: clampCameraInset(insets.right),
      top: clampCameraInset(insets.top),
      bottom: clampCameraInset(insets.bottom)
    };
    const prev = this.cameraInsets;
    if (next.left === prev.left && next.right === prev.right && next.top === prev.top && next.bottom === prev.bottom) {
      return;
    }
    this.cameraInsets = next;
  }

  /** Tile size rule: 'fov' (default) or 'level', which fits the map to the canvas within a bounded zoom. */
  public setFitMode(mode: FitMode): void {
    this.fitMode = mode;
  }

  /** Fractions of the canvas (0..0.5 each) the phone pad covers, used by the level fit only. */
  public setFitReserve(reserve: FitReserve): void {
    this.fitReserve = {
      left: clampCameraInset(reserve.left),
      right: clampCameraInset(reserve.right),
      top: clampCameraInset(reserve.top),
      bottom: clampCameraInset(reserve.bottom)
    };
  }

  /** Tile width of the last drawn frame as a fraction of the canvas width (0 before the first one). */
  public getFrameTileFraction(): number {
    const frame = this.lastFrame;
    return frame && frame.canvasWidth > 0 ? frame.tilePixelSize / frame.canvasWidth : 0;
  }

  /** CSS colour for the space around the level: the wall colour of the style and theme, darkened. Never throws. */
  public getBackdropColour(): string {
    try {
      const wall = this.resolveBackdropWallColour();
      return (wall && darkenHexColour(wall, BACKDROP_BLACK_MIX)) || BACKDROP_FALLBACK_COLOUR;
    } catch {
      return BACKDROP_FALLBACK_COLOUR;
    }
  }

  private resolveBackdropWallColour(): string | null {
    const desc = this.descriptor();
    if (desc.painterSet === 'runeward') return this.runewardArt()?.wall.front ?? BACKDROP_SPRITE_FALLBACK;
    if (desc.sprite) {
      const ramp = this.getRetroRamps().wall;
      return (ramp && averageHexColours(ramp)) || BACKDROP_SPRITE_FALLBACK;
    }
    return this.getActiveTheme()?.wallBottom ?? null;
  }

  public screenToGrid(canvas: HTMLCanvasElement, clientX: number, clientY: number): GridPoint | null {
    // Map the click with the geometry of the last drawn frame, not the canvas size now.
    if (!this.lastFrame) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const gridCfg = ConfigRegistry.getGame().grid;
    return pointToGrid(
      (clientX - rect.left) / rect.width,
      (clientY - rect.top) / rect.height,
      this.lastFrame,
      this.lastMapWidth || gridCfg.mapWidth,
      this.lastMapHeight || gridCfg.mapHeight
    );
  }

  public getViewportTiles(): number {
    return this.currentViewportTiles;
  }

  public setViewportTiles(tiles: number): void {
    this.currentViewportTiles = tiles;
  }

  public triggerVisualEvent(
    kind: 'chip' | 'item' | 'unlock' | 'splash' | 'explosion' | 'teleport' | 'win',
    gridX: number,
    gridY: number,
    colorKey?: string
  ): void {
    const pal = this.pal();
    const settings = this.getSettings();

    const fxKey = FX_COLOR_KEYS[kind];
    const primaryColor = fxKey ? pal[fxKey] : (colorKey && pal[colorKey]) || pal.yellow;

    if (kind === 'explosion') {
      this.shakeIntensity = this.reducedMotion ? 0 : settings.screenShakeExplosion;
    }

    // Shockwaves and particle bursts are pure motion: skipped under reduced motion and in styles without effects.
    if (this.reducedMotion || !this.effectsActive()) return;

    if (kind === 'teleport' || kind === 'unlock' || kind === 'win' || kind === 'explosion') {
      this.shockwaves.push({
        x: gridX + 0.5,
        y: gridY + 0.5,
        radius: settings.shockwaveStartRadius,
        maxRadius: kind === 'win' ? settings.shockwaveWinMaxRadius : settings.shockwaveMaxRadius,
        color: primaryColor,
        alpha: 1
      });
    }

    const burstCount = settings.particleBurstCount;
    for (let i = 0; i < burstCount; i++) {
      if (this.particles.length >= settings.maxParticles) {
        this.particles.shift();
      }
      const angle = (FULL_TURN * i) / burstCount + (Math.random() - 0.5) * settings.particleAngleJitter;
      const speed = settings.particleSpeedMin + Math.random() * settings.particleSpeedRange;
      this.particles.push({
        x: gridX + 0.5,
        y: gridY + 0.5,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: settings.particleRadiusMinTile + Math.random() * settings.particleRadiusRangeTile,
        color: i % settings.particleSparkleEvery === 0 ? pal.fxSparkle : primaryColor,
        alpha: 1,
        decay: settings.particleDecayMin + Math.random() * settings.particleDecayRange
      });
    }
  }

  /** Advances the animation clock from the real frame time; returns the frame scale. */
  private advanceClock(settings: RenderSettings): number {
    const now = performance.now();
    const frameScale =
      this.lastFrameTimeMs === null ? 1 : frameScaleFromDelta(now - this.lastFrameTimeMs, settings.maxFrameDeltaMs);
    this.lastFrameTimeMs = now;
    this.timeTick += frameScale;
    return frameScale;
  }

  /** The theme in use, in the colours of the active style. */
  private getActiveTheme(): ThemePalette | undefined {
    if (!this.descriptor().transformKey) return this.getRawTheme();
    return this.getStyleColours().theme;
  }

  /** The theme in use as game.json declares it (the HUD follows these colours in every style). */
  private getRawTheme(): ThemePalette | undefined {
    const gameCfg = ConfigRegistry.getGame();
    return resolveTheme(gameCfg.themes, this.themeId, gameCfg.graphics?.defaultTheme);
  }

  /** The palette in use: game.json's own, or recoloured for a Retro HD style. */
  private pal(): Record<string, string> {
    if (!this.descriptor().transformKey) return ConfigRegistry.getGame().palette;
    return this.getStyleColours().palette;
  }

  /**
   * Palette and theme of the active Retro HD style, rebuilt only when the style, the theme or one of
   * the config objects it comes from changes. An unusable config is reported once and the style draws
   * with the HD Neon colours.
   */
  private getStyleColours(): StyleColours {
    const reported = this.reportedStyleConfigs;
    const desc = this.descriptor();
    const game = ConfigRegistry.getGame();
    const memo = this.styleColoursMemo;
    if (
      memo &&
      memo.styleId === desc.id &&
      memo.themeId === this.themeId &&
      memo.palette === game.palette &&
      memo.themes === game.themes &&
      memo.table === game.renderStylePalettes &&
      memo.families === game.renderStyleFamilies
    ) {
      return memo.value;
    }
    const theme = this.getRawTheme();
    let value: StyleColours = { palette: game.palette, theme };
    const key = desc.transformKey;
    if (key) {
      const errors = [
        ...findStylePaletteErrors(game.renderStylePalettes, [key]),
        ...findStyleFamilyErrors(game.renderStyleFamilies, Object.keys(game.palette))
      ];
      if (errors.length > 0) {
        // Once per config object, however often the theme or style changes.
        if (!reported.has(game)) {
          reported.add(game);
          console.error(STYLE_PALETTE_INVALID_REPORT, errors.join('; '));
        }
      } else {
        const recolour = createRetroHdRecolour(
          (game.renderStylePalettes ?? {})[key],
          game.renderStyleFamilies ?? { palette: {}, theme: {} }
        );
        value = { palette: recolour.palette(game.palette), theme: theme ? recolour.theme(theme) : undefined };
      }
    }
    if (memo && (memo.palette !== game.palette || memo.table !== game.renderStylePalettes || memo.families !== game.renderStyleFamilies)) {
      // The config was replaced: sprites and the terrain cache hold colours of the old tables.
      this.sprites.clear();
      this.runewardCache?.clear();
      this.terrainCacheKey = '';
    }
    this.styleColoursMemo = {
      styleId: desc.id,
      themeId: this.themeId,
      palette: game.palette,
      themes: game.themes,
      table: game.renderStylePalettes,
      families: game.renderStyleFamilies,
      value
    };
    return value;
  }

  public renderViewport(ctx: CanvasRenderingContext2D, engine: PlayEngine): void {
    const startMs = performance.now();
    this.inFrame = true;
    this.frameSprite = undefined;
    this.skinActive =
      this.skinEnabled && engine.getLevel().winRule === 'targets' && (this.skinLoader?.ready ?? false);
    this.frameRevealsHiddenWalls = bootsRevealHiddenWalls(engine.getPlayer().boots);
    this.frameImportedLevel = isImportedLevel(engine.getLevel());
    try {
      this.renderScene(ctx, engine);
    } finally {
      this.skinActive = false;
      this.frameRevealsHiddenWalls = false;
      this.frameImportedLevel = false;
      this.inFrame = false;
      this.frameSprite = undefined;
      this.frameTilePx = Number.POSITIVE_INFINITY;
    }
    this.watchFrameBudget(performance.now() - startMs);
  }

  private renderScene(ctx: CanvasRenderingContext2D, engine: PlayEngine): void {
    const gameCfg = ConfigRegistry.getGame();
    const settings = this.getSettings();
    const frameScale = this.advanceClock(settings);
    const gridCfg = gameCfg.grid;
    // The level sets its own size; the grid config only gives the default.
    const mapWidth = engine.getMapWidth() || gridCfg.mapWidth;
    const mapHeight = engine.getMapHeight() || gridCfg.mapHeight;
    this.lastMapWidth = mapWidth;
    this.lastMapHeight = mapHeight;
    const wantedRows = this.currentViewportTiles || gridCfg.viewportWidth;
    let targetTiles = wantedRows;
    // Level fit: the tile size comes from the map and the canvas, so the zoom is expressed as rows.
    let levelSnap = false;
    if (this.fitMode === 'level') {
      const fitW = ctx.canvas.width;
      const fitH = ctx.canvas.height;
      const fitSide = Math.max(1, Math.min(fitW, fitH));
      const fitTile = levelTilePixelSize(
        fitW,
        fitH,
        mapWidth,
        mapHeight,
        wantedRows,
        this.fitReserve,
        LEVEL_FIT_MAX_ZOOM,
        LEVEL_FIT_MIN_TILES_SHORT_SIDE
      );
      targetTiles = fitSide / fitTile;
      const mapFits = mapWidth * fitTile <= fitW && mapHeight * fitTile <= fitH;
      const r = this.fitReserve;
      const key = [
        engine.getLevel().id, mapWidth, mapHeight, fitW, fitH, mapFits,
        r.left, r.right, r.top, r.bottom
      ].join('|');
      levelSnap = key !== this.levelFitKey;
      this.levelFitKey = key;
      // A new map must not glide from the old one's coordinates: restart the camera too.
      if (levelSnap) this.visualCameraPos = null;
    }
    const desc = this.descriptor();
    const smooth = desc.smoothMotion;
    const camLerp = smooth ? scaleLerpFactor(settings.cameraLerpFactor, frameScale) : 1;

    if (
      levelSnap ||
      !this.visualViewportTiles ||
      !smooth ||
      Math.abs(targetTiles - this.visualViewportTiles) < settings.zoomSnapEpsilonTiles
    ) {
      this.visualViewportTiles = targetTiles;
    } else {
      this.visualViewportTiles += (targetTiles - this.visualViewportTiles) * camLerp;
    }

    const canvasWidth = ctx.canvas.width;
    const canvasHeight = ctx.canvas.height;
    const baseTiles = this.visualViewportTiles;
    const minSide = Math.max(1, Math.min(canvasWidth, canvasHeight));
    const tilePixelSize = minSide / baseTiles;
    this.frameTilePx = tilePixelSize;
    // Tiles across the canvas; a map smaller than this is centred by the camera.
    const viewportWidth = canvasWidth / tilePixelSize;
    const viewportHeight = canvasHeight / tilePixelSize;
    const player = engine.getPlayer();

    // Reset interpolation caches on level change or undo/restart
    if (this.lastLevelId !== engine.getLevel().id || engine.getStepsCount() === 0) {
      this.lastLevelId = engine.getLevel().id;
      this.visualPlayerPos = { x: player.x, y: player.y };
    }

    const entityLerp = smooth ? scaleLerpFactor(settings.entityLerpFactor, frameScale) : 1;
    const snapDist = settings.teleportSnapDistance;

    if (!this.visualPlayerPos) {
      this.visualPlayerPos = { x: player.x, y: player.y };
    } else {
      const dist = Math.hypot(player.x - this.visualPlayerPos.x, player.y - this.visualPlayerPos.y);
      if (dist > snapDist) {
        this.visualPlayerPos.x = player.x;
        this.visualPlayerPos.y = player.y;
      } else {
        this.visualPlayerPos.x += (player.x - this.visualPlayerPos.x) * entityLerp;
        this.visualPlayerPos.y += (player.y - this.visualPlayerPos.y) * entityLerp;
      }
    }

    const halfW = viewportWidth / 2 - 0.5;
    const halfH = viewportHeight / 2 - 0.5;
    const insets = this.cameraInsets;
    const insetLeft = insets.left * viewportWidth;
    const insetRight = insets.right * viewportWidth;
    const insetTop = insets.top * viewportHeight;
    const insetBottom = insets.bottom * viewportHeight;
    const targetCamX = cameraPositionWithInsets(this.visualPlayerPos.x - halfW, mapWidth, viewportWidth, insetLeft, insetRight);
    const targetCamY = cameraPositionWithInsets(this.visualPlayerPos.y - halfH, mapHeight, viewportHeight, insetTop, insetBottom);

    if (!this.visualCameraPos || !smooth) {
      this.visualCameraPos = {
        x: cameraPositionWithInsets(player.x - Math.floor(viewportWidth / 2), mapWidth, viewportWidth, insetLeft, insetRight),
        y: cameraPositionWithInsets(player.y - Math.floor(viewportHeight / 2), mapHeight, viewportHeight, insetTop, insetBottom)
      };
    } else {
      this.visualCameraPos.x += (targetCamX - this.visualCameraPos.x) * camLerp;
      this.visualCameraPos.y += (targetCamY - this.visualCameraPos.y) * camLerp;
    }

    // Sprite styles snap the camera to a sprite pixel, so overlays and clicks line up with the low-res scene.
    const sprite = this.getSpriteStyle();
    const spriteSize = sprite?.spec.tileSize ?? RETRO_SPRITE_SIZE;
    const snapCamera = (v: number): number => (desc.pixelSnap ? Math.round(v * spriteSize) / spriteSize : v);
    const camX = snapCamera(this.visualCameraPos.x);
    const camY = snapCamera(this.visualCameraPos.y);
    this.lastFrame = { camX, camY, tilePixelSize, canvasWidth, canvasHeight };

    const terrain = engine.getTerrain();
    const items = engine.getItems();
    const entities = engine.getEntities();
    this.blockCellsWidth = mapWidth;
    collectBlockCells(entities, mapWidth, this.blockCells);
    this.poweredSignalCells = engine.getPoweredSignalCells?.();
    this.updateRailDrawCells(engine, mapWidth);
    this.counterValues = engine.getCounterValues?.();

    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

    // The sprite styles draw the scene on a canvas with one pixel per sprite pixel, then scale it up
    // once, so every sprite pixel stays a square block whatever the zoom.
    const spriteScale = tilePixelSize / spriteSize;
    const lowCtx =
      desc.lowResScene && sprite && !this.skinActive
        ? this.prepareRetroScene(Math.ceil(canvasWidth / spriteScale), Math.ceil(canvasHeight / spriteScale))
        : null;
    const lowRes = lowCtx !== null;
    const sceneCtx = lowCtx ?? ctx;
    // Tile size in the space the scene is drawn in.
    const unit = lowRes ? spriteSize : tilePixelSize;

    ctx.save();
    if (this.shakeIntensity > settings.screenShakeMinIntensity) {
      const sx = (Math.random() - 0.5) * 2 * this.shakeIntensity;
      const sy = (Math.random() - 0.5) * 2 * this.shakeIntensity;
      ctx.translate(sx, sy);
      this.shakeIntensity *= scaleDecay(settings.screenShakeDecay, frameScale);
    } else {
      this.shakeIntensity = 0;
    }

    const startTileX = Math.max(0, Math.floor(camX));
    const endTileX = Math.min(mapWidth - 1, Math.ceil(camX + viewportWidth));
    const startTileY = Math.max(0, Math.floor(camY));
    const endTileY = Math.min(mapHeight - 1, Math.ceil(camY + viewportHeight));

    this.syncTerrainCache(engine, terrain, unit, startTileX, endTileX, startTileY, endTileY, settings);

    // Every tile is placed relative to the cache origin so overlays line up with it.
    const region = this.cacheRegion;
    const originX = Math.round((region.x0 - camX) * unit);
    const originY = Math.round((region.y0 - camY) * unit);
    const drawSize = Math.ceil(unit);
    if (this.terrainCache) {
      sceneCtx.drawImage(this.terrainCache, originX, originY);
    }

    const animatedTiles = desc.sprite === null
      ? MODERN_ANIMATED_TILES
      : lowRes
        ? RETRO_SPRITE_ANIMATED_TILES
        : RETRO_ANIMATED_TILES;
    const runewardAnimated = this.runewardPainters()?.animatedTiles;
    const animNeighbours = this.animNeighbours;
    for (const cell of this.terrainFeatures.animatedCells) {
      if (cell.x < startTileX || cell.x > endTileX || cell.y < startTileY || cell.y > endTileY) continue;
      if (!animatedTiles.has(cell.tileId) && !runewardAnimated?.has(cell.tileId)) continue;
      if (this.isBlockCovered(cell.x, cell.y)) continue;
      if (this.skinActive && this.skinLoader?.getTerrain(cell.tileId)) continue;
      const px = originX + Math.floor((cell.x - region.x0) * unit);
      const py = originY + Math.floor((cell.y - region.y0) * unit);
      animNeighbours.hash = cellHash(cell.x, cell.y);
      animNeighbours.cx = cell.x;
      animNeighbours.cy = cell.y;
      // A retro or Runeward animated tile redraws its floor shadow, which the frame would otherwise cover.
      animNeighbours.shadowMask = lowRes || runewardAnimated !== undefined ? neighbourMask(terrain, cell.x, cell.y, this.shadowCasterTiles, false) : 0;
      this.drawTile(sceneCtx, cell.tileId, px, py, drawSize, false, false, 'animated', animNeighbours);
    }

    this.drawCellOverlays(sceneCtx, engine, mapWidth, startTileX, endTileX, startTileY, endTileY, originX, originY, region, unit, drawSize);

    this.drawLaserBeams(sceneCtx, engine, entities, terrain, originX, originY, region, unit, !lowRes);

    // Lights are gathered while the scene is drawn and applied once it is complete.
    const lit = this.lightingActive() && settings.lightingEnabled;
    this.lights.length = 0;
    if (lit) {
      for (const cell of this.terrainFeatures.litCells) {
        if (
          cell.x < startTileX - LIGHT_MARGIN_TILES ||
          cell.x > endTileX + LIGHT_MARGIN_TILES ||
          cell.y < startTileY - LIGHT_MARGIN_TILES ||
          cell.y > endTileY + LIGHT_MARGIN_TILES
        ) {
          continue;
        }
        if (this.isBlockCovered(cell.x, cell.y)) continue;
        this.addLight(cell.tileId, cell.x - camX, cell.y - camY, tilePixelSize, settings);
      }
    }

    for (let my = startTileY; my <= endTileY; my++) {
      const itemRow = items[my];
      if (!itemRow) continue;
      for (let mx = startTileX; mx <= endTileX; mx++) {
        const itemId = itemRow[mx];
        if (itemId && !this.isBlockCovered(mx, my)) {
          const px = originX + Math.floor((mx - region.x0) * unit);
          const py = originY + Math.floor((my - region.y0) * unit);
          this.drawItem(sceneCtx, itemId, px, py, drawSize);
          if (lit) this.addLight(itemId, mx - camX, my - camY, tilePixelSize, settings);
        }
      }
    }

    const litCharges = engine.getLitCharges?.();
    if (litCharges !== undefined) {
      this.paintChargeFuses(
        sceneCtx,
        litCharges,
        engine.getTick(),
        (cx, cy) =>
          cx < startTileX || cx > endTileX || cy < startTileY || cy > endTileY
            ? null
            : { px: originX + Math.floor((cx - region.x0) * unit), py: originY + Math.floor((cy - region.y0) * unit) },
        unit,
        drawSize,
        usesCc2Engine(engine.getLevel())
      );
    }

    const blockSplashes = engine.getBlockSplashes?.();
    if (blockSplashes !== undefined) {
      this.paintBlockSplashes(sceneCtx, blockSplashes, (cx, cy) =>
        cx < startTileX || cx > endTileX || cy < startTileY || cy > endTileY
          ? null
          : { px: originX + Math.floor((cx - region.x0) * unit), py: originY + Math.floor((cy - region.y0) * unit) },
        unit
      );
    }

    // Update & render entities with smooth interpolation
    const activeUids = this.activeEntityUids;
    activeUids.clear();
    for (const ent of entities) {
      activeUids.add(ent.uid);
      let vPos = this.visualEntityPos.get(ent.uid);
      if (!vPos) {
        vPos = { x: ent.x, y: ent.y };
        this.visualEntityPos.set(ent.uid, vPos);
      } else {
        const dist = Math.hypot(ent.x - vPos.x, ent.y - vPos.y);
        if (dist > snapDist) {
          vPos.x = ent.x;
          vPos.y = ent.y;
        } else {
          vPos.x += (ent.x - vPos.x) * entityLerp;
          vPos.y += (ent.y - vPos.y) * entityLerp;
        }
      }

      if (
        vPos.x >= camX - 1 &&
        vPos.x <= camX + viewportWidth + 1 &&
        vPos.y >= camY - 1 &&
        vPos.y <= camY + viewportHeight + 1
      ) {
        // Retro sprites sit on whole sprite pixels, like the terrain they stand on.
        const px = lowRes ? originX + Math.round((vPos.x - region.x0) * unit) : (vPos.x - camX) * tilePixelSize;
        const py = lowRes ? originY + Math.round((vPos.y - region.y0) * unit) : (vPos.y - camY) * tilePixelSize;
        const onTarget = ent.kind === 'block' && terrain[ent.y]?.[ent.x] === BLOCK_TARGET_TILE_ID;
        const skinned = this.skinActive
          ? ((onTarget ? this.skinLoader?.getBlockOnTarget() : null) ?? this.skinLoader?.getEntity(ent.type) ?? null)
          : null;
        if (skinned) {
          this.drawSkinLayers(sceneCtx, skinned, px, py, unit);
        } else {
          // A turret is drawn facing the way it fires, which is not the way it was pushed.
          this.drawEntity(sceneCtx, ent.type, ent.facing ?? ent.dir, px, py, unit);
          if (onTarget) this.drawBlockOnTargetOutline(sceneCtx, px, py, unit);
        }
        if (lit) this.addLight(ent.type, vPos.x - camX, vPos.y - camY, tilePixelSize, settings);
      }
    }

    for (const uid of this.visualEntityPos.keys()) {
      if (!activeUids.has(uid)) {
        this.visualEntityPos.delete(uid);
      }
    }

    // Shots in flight sit in their cell, over the entities and under the player.
    for (const shot of engine.getShots?.() ?? []) {
      if (shot.x < camX - 1 || shot.x > camX + viewportWidth + 1 || shot.y < camY - 1 || shot.y > camY + viewportHeight + 1) continue;
      const px = lowRes ? originX + Math.round((shot.x - region.x0) * unit) : (shot.x - camX) * tilePixelSize;
      const py = lowRes ? originY + Math.round((shot.y - region.y0) * unit) : (shot.y - camY) * tilePixelSize;
      const runewardShot = this.runewardPainters()?.shot;
      if (runewardShot) {
        runewardShot(sceneCtx, shot.dir, px, py, unit, this.runewardEnv(this.runewardArt() as RunewardArtConfig));
      } else {
        this.drawCc3dEntity(sceneCtx, SHOT_PAINTER_ID, shot.dir, px, py, unit);
      }
    }

    // Render A* Click-to-Move planned path waypoints (retro draws it after the scene is scaled up)
    if (!lowRes) this.drawPlannedPath(ctx, camX, camY, tilePixelSize, settings);

    const playerPx = (this.visualPlayerPos.x - camX) * tilePixelSize;
    const playerPy = (this.visualPlayerPos.y - camY) * tilePixelSize;
    // Smooth styles: stride and hop while gliding between cells. The others snap to cells, so the
    // stride alternates with each step taken instead.
    const steps = engine.getStepsCount();
    const remaining = Math.hypot(player.x - this.visualPlayerPos.x, player.y - this.visualPlayerPos.y);
    let walkFrame = 0;
    let hop = 0;
    if (smooth) {
      if (remaining > MOVING_EPSILON_TILES) {
        walkFrame = 1 + (steps % WALK_FRAMES);
        if (!this.reducedMotion) hop = Math.sin(Math.min(1, remaining) * Math.PI) * settings.playerHopTile;
      }
    } else if (steps > 0) {
      walkFrame = 1 + (steps % WALK_FRAMES);
    }
    const spritePx = lowRes ? originX + Math.round((this.visualPlayerPos.x - region.x0) * unit) : playerPx;
    const spritePy = lowRes ? originY + Math.round((this.visualPlayerPos.y - region.y0) * unit) : playerPy;
    this.playerCharacter = engine.getPlayerCharacter?.() ?? engine.getLevel().character ?? DEFAULT_PLAYER_CHARACTER;
    // With other players on the map, a ring under the controlled one tells which one the keys move.
    if ((engine.getParkedPlayers?.()?.length ?? 0) > 0) drawControlledRing(this.art, sceneCtx, spritePx, spritePy, unit);
    this.drawPlayer(
      sceneCtx,
      spritePx,
      spritePy,
      unit,
      player.dir,
      player.inWater,
      player.alive,
      walkFrame,
      hop,
      this.usesRunewardCharacters() ? this.playerPoseExtras(engine) : undefined
    );
    // A held hurl stone is thrown the way the player faces: a chevron on that edge of his cell shows it (turn in place).
    if (player.alive && featuresFor(engine.getLevel()).turnInPlace && engine.holdsItem(STONE_ITEM_ID)) {
      this.drawAimChevron(sceneCtx, spritePx, spritePy - hop * unit, unit, player.dir, lowRes);
    }
    // The players not controlled stand where they are, each with its own character.
    const parked = engine.getParkedPlayers?.();
    if (parked !== undefined) {
      for (const other of parked) {
        const parkedPx = lowRes ? originX + Math.round((other.x - region.x0) * unit) : (other.x - camX) * tilePixelSize;
        const parkedPy = lowRes ? originY + Math.round((other.y - region.y0) * unit) : (other.y - camY) * tilePixelSize;
        this.playerCharacter = other.character ?? engine.getLevel().character ?? DEFAULT_PLAYER_CHARACTER;
        this.drawPlayer(
          sceneCtx,
          parkedPx,
          parkedPy,
          unit,
          other.dir,
          other.inWater,
          other.alive,
          0,
          0,
          this.usesRunewardCharacters() ? poseExtrasOf(other, null) : undefined
        );
      }
    }

    this.drawCanopies(sceneCtx, engine, mapWidth, startTileX, endTileX, startTileY, endTileY, originX, originY, region, unit, drawSize);

    if (lowCtx) {
      this.presentRetroScene(ctx, lowCtx.canvas, spriteScale);
      this.drawPlannedPath(ctx, camX, camY, tilePixelSize, settings);
    }

    if (lit) {
      this.addLight('player', this.visualPlayerPos.x - camX, this.visualPlayerPos.y - camY - hop, tilePixelSize, settings);
      const pal = this.pal();
      this.lighting.render(
        ctx,
        this.lights,
        { ambient: pal.lightAmbient, mask: pal.lightMask, vignette: pal.vignetteShade },
        {
          ambientAlpha: settings.lightingAmbientAlpha,
          tintAlpha: settings.lightingTintAlpha,
          resolutionDivisor: settings.lightingResolutionDivisor,
          vignetteAlpha: settings.vignetteAlpha,
          vignetteInnerRatio: settings.vignetteInnerRatio
        }
      );
    } else if (this.isLcdEnabled()) {
      this.drawLcdGrid(ctx, spriteScale, settings);
    }
    this.drawStyleOverlay(ctx, tilePixelSize, settings);

    this.drawMechanismLinksAndObjective(ctx, engine, camX, camY, tilePixelSize);

    if (this.effectsActive()) {
      this.updateAndDrawEffects(ctx, camX, camY, tilePixelSize, frameScale, settings);
    }

    ctx.restore();

    const half = tilePixelSize / 2;
    this.drawIris(ctx, engine, playerPx + half, playerPy + half, tilePixelSize, frameScale, settings);
  }

  /**
   * Adds the light of `id` (a tile, item, monster or 'player') centred on the cell whose
   * top-left corner is (gx, gy) in tiles from the camera, when that id gives off light.
   */
  private addLight(id: string, gx: number, gy: number, tilePixelSize: number, settings: RenderSettings): void {
    const source = settings.lightSources[id];
    if (!source) return;
    // An ink-on-paper Runeward variant gives the player a torch of its own.
    const torch = id === PLAYER_LIGHT_ID && this.runewardPainters() ? this.runewardArt()?.ink?.torch : undefined;
    const color = torch ? torch.color : this.pal()[source.colorKey];
    if (!color) return;
    let radius = (torch ? torch.radiusTile : source.radiusTile) * tilePixelSize;
    if ((FLICKERING_LIGHTS.has(id) || torch) && !this.reducedMotion) {
      // Each light flickers on its own phase, taken from where it is.
      const phase = this.timeTick * LIGHT_FLICKER_SPEED + gx * LIGHT_PHASE_X + gy * LIGHT_PHASE_Y;
      radius *= 1 + Math.sin(phase) * settings.lightingFlicker;
    }
    this.lights.push({ x: (gx + 0.5) * tilePixelSize, y: (gy + 0.5) * tilePixelSize, radius, color });
  }

  /** Draws the A* click-to-move path: a line through the waypoints and a ring on the destination. */
  private drawPlannedPath(
    ctx: CanvasRenderingContext2D,
    camX: number,
    camY: number,
    tilePixelSize: number,
    settings: RenderSettings
  ): void {
    if (this.plannedPath.length === 0) return;
    ctx.save();
    const theme = this.getActiveTheme();
    const pathColor = theme ? theme.accentGlow : this.pal().pathLine;
    ctx.strokeStyle = pathColor;
    ctx.fillStyle = pathColor;
    ctx.lineWidth = tilePixelSize * settings.pathLineWidthTile;
    ctx.globalAlpha = settings.pathAlpha;
    ctx.beginPath();
    for (let i = 0; i < this.plannedPath.length; i++) {
      const pt = this.plannedPath[i];
      const cx = (pt.x + 0.5 - camX) * tilePixelSize;
      const cy = (pt.y + 0.5 - camY) * tilePixelSize;
      if (i === 0) {
        ctx.moveTo(cx, cy);
      } else {
        ctx.lineTo(cx, cy);
      }
    }
    ctx.stroke();

    const lastPt = this.plannedPath[this.plannedPath.length - 1];
    const tx = (lastPt.x + 0.5 - camX) * tilePixelSize;
    const ty = (lastPt.y + 0.5 - camY) * tilePixelSize;
    ctx.beginPath();
    ctx.arc(tx, ty, tilePixelSize * 0.22, 0, FULL_TURN);
    ctx.stroke();
    ctx.restore();
  }

  /** The cached Retro HD style texture (read by tests through a cast). */
  protected get overlayCanvas(): HTMLCanvasElement | null {
    return this.overlay.styleTexture;
  }

  /**
   * Retro LCD look: dark gaps between screen pixels, one screen pixel being one sprite pixel of
   * the scaled-up scene, so the grid lines follow the pixels of the sprites.
   */
  private drawLcdGrid(ctx: CanvasRenderingContext2D, spriteScale: number, settings: RenderSettings): void {
    this.overlay.drawLcdGrid(ctx, spriteScale, settings);
  }

  /**
   * Lays the texture of a Retro HD style over the board. It is painted once per size, zoom and
   * colour on an offscreen canvas and blitted every frame; without a DOM it is painted directly.
   * The lowest quality level skips it.
   */
  private drawStyleOverlay(ctx: CanvasRenderingContext2D, tilePixelSize: number, settings: RenderSettings): void {
    const kind = this.descriptor().finish?.overlay;
    if (!kind || this.effectiveQuality === LOWEST_QUALITY) return;
    this.overlay.drawStyleOverlay(ctx, kind, this.style, tilePixelSize, settings);
  }

  /** The retro scene canvas at the given size in sprite pixels, cleared; null without a DOM. */
  private prepareRetroScene(width: number, height: number): CanvasRenderingContext2D | null {
    if (typeof document === 'undefined') return null;
    if (!this.retroScene) {
      this.retroScene = document.createElement('canvas');
      this.retroSceneCtx = this.retroScene.getContext('2d');
    }
    const sceneCtx = this.retroSceneCtx;
    if (!sceneCtx) return null;
    if (this.retroScene.width !== width || this.retroScene.height !== height) {
      this.retroScene.width = width;
      this.retroScene.height = height;
    } else {
      sceneCtx.clearRect(0, 0, width, height);
    }
    // A canvas resize resets the context, so smoothing is switched off again every frame.
    sceneCtx.imageSmoothingEnabled = false;
    return sceneCtx;
  }

  /** Scales the retro scene onto the canvas in one blit, smoothing off so sprite pixels stay sharp. */
  private presentRetroScene(ctx: CanvasRenderingContext2D, scene: HTMLCanvasElement, spriteScale: number): void {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(scene, 0, 0, scene.width * spriteScale, scene.height * spriteScale);
    ctx.restore();
  }

  /**
   * Iris opening on the player when a level starts or restarts. Drawn outside the
   * screen shake, skipped with reduced motion.
   */
  private drawIris(
    ctx: CanvasRenderingContext2D,
    engine: PlayEngine,
    cx: number,
    cy: number,
    tilePixelSize: number,
    frameScale: number,
    settings: RenderSettings
  ): void {
    const levelId = engine.getLevel().id;
    const steps = engine.getStepsCount();
    const restarted = steps === 0 && this.irisLastSteps > 0;
    if (levelId !== this.irisLevelId || restarted) {
      this.irisProgress = this.reducedMotion || settings.irisOpenFrames <= 0 ? 1 : 0;
    }
    this.irisLevelId = levelId;
    this.irisLastSteps = steps;
    if (this.irisProgress >= 1) return;

    this.irisProgress = Math.min(1, this.irisProgress + frameScale / settings.irisOpenFrames);
    const width = ctx.canvas.width;
    const height = ctx.canvas.height;
    // Far enough to uncover the corner furthest from the player.
    const maxRadius = Math.hypot(Math.max(cx, width - cx), Math.max(cy, height - cy));
    const eased = this.irisProgress * this.irisProgress;
    const radius = Math.max(tilePixelSize * IRIS_MIN_RADIUS_TILE, maxRadius * eased);
    ctx.save();
    ctx.fillStyle = this.pal().irisShade;
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.arc(cx, cy, radius, 0, FULL_TURN, true);
    ctx.fill('evenodd');
    ctx.restore();
  }

  /**
   * Keeps the terrain features and the static terrain cache in step with the engine.
   * The terrain grid is compared against a private copy, so no engine change
   * notification is needed.
   */
  private syncTerrainCache(
    engine: PlayEngine,
    terrain: string[][],
    tilePixelSize: number,
    startTileX: number,
    endTileX: number,
    startTileY: number,
    endTileY: number,
    settings: RenderSettings
  ): void {
    this.syncTileSets(settings);
    const terrainChanged = this.terrainSnapshot.update(terrain);
    if (terrainChanged) {
      this.terrainFeatures = collectTerrainFeatures(
        terrain,
        ANY_ANIMATED_TILES,
        this.litTiles,
        ConfigRegistry.getTiles().tiles
      );
    }

    let trapKey = '';
    for (const trap of this.terrainFeatures.traps) {
      trapKey += engine.isCellClosedTrap(trap.x, trap.y) ? '1' : '0';
    }

    const blockKey = blockCellsKey(this.blockCells);
    const counterKey = this.counterValues === undefined ? '' : [...this.counterValues].map(([cell, count]) => `${cell}=${count}`).join(',');
    const signalKey =
      (this.poweredSignalCells === undefined ? '' : [...this.poweredSignalCells].sort((a, b) => a - b).join(',')) + (counterKey === '' ? '' : `|${counterKey}`);
    const skinKey = this.skinActive ? `skin${this.skinLoader?.version ?? 0}` : '';
    const revealKey = (this.frameRevealsHiddenWalls ? REVEAL_KEY : '') + (this.frameImportedLevel ? 'imp' : '');
    const cacheKey = `${this.style}|${this.getSpriteStyle()?.spec.id ?? ''}|${this.themeId}|${tilePixelSize}|${skinKey}|${revealKey}`;
    const region = this.cacheRegion;
    const covered =
      this.terrainCache !== null &&
      startTileX >= region.x0 &&
      endTileX <= region.x1 &&
      startTileY >= region.y0 &&
      endTileY <= region.y1;
    if (
      !terrainChanged &&
      covered &&
      trapKey === this.trapStateKey &&
      blockKey === this.blockCellsStateKey &&
      signalKey === this.signalStateKey &&
      this.railDrawKey === this.railStateKey &&
      cacheKey === this.terrainCacheKey
    ) {
      return;
    }
    this.trapStateKey = trapKey;
    this.blockCellsStateKey = blockKey;
    this.signalStateKey = signalKey;
    this.railStateKey = this.railDrawKey;
    if (cacheKey !== this.terrainCacheKey) this.restartFrameBudget();
    this.terrainCacheKey = cacheKey;

    // Cache the visible area plus a margin, so small camera moves reuse it, within a pixel budget.
    const maxTiles = Math.max(1, Math.floor(settings.terrainCacheMaxPx / tilePixelSize));
    const marginX = Math.max(0, Math.min(settings.terrainCacheMarginTiles, Math.floor((maxTiles - (endTileX - startTileX + 1)) / 2)));
    const marginY = Math.max(0, Math.min(settings.terrainCacheMarginTiles, Math.floor((maxTiles - (endTileY - startTileY + 1)) / 2)));
    const mapHeight = terrain.length;
    const mapWidth = mapHeight > 0 ? terrain[0].length : 0;
    region.x0 = Math.max(0, startTileX - marginX);
    region.y0 = Math.max(0, startTileY - marginY);
    region.x1 = Math.min(mapWidth - 1, endTileX + marginX);
    region.y1 = Math.min(mapHeight - 1, endTileY + marginY);

    if (!this.terrainCache) {
      this.terrainCache = document.createElement('canvas');
      this.terrainCacheCtx = this.terrainCache.getContext('2d');
    }
    const cache = this.terrainCache;
    const cacheCtx = this.terrainCacheCtx;
    if (!cacheCtx) return;
    const widthPx = Math.ceil((region.x1 - region.x0 + 1) * tilePixelSize) + 1;
    const heightPx = Math.ceil((region.y1 - region.y0 + 1) * tilePixelSize) + 1;
    if (cache.width !== widthPx || cache.height !== heightPx) {
      cache.width = widthPx;
      cache.height = heightPx;
    } else {
      cacheCtx.clearRect(0, 0, widthPx, heightPx);
    }

    const drawSize = Math.ceil(tilePixelSize);
    for (let my = region.y0; my <= region.y1; my++) {
      for (let mx = region.x0; mx <= region.x1; mx++) {
        const px = Math.floor((mx - region.x0) * tilePixelSize);
        const py = Math.floor((my - region.y0) * tilePixelSize);
        // A block hides the terrain under it; neighbours still read the real terrain for shadows.
        const tileId = this.isBlockCovered(mx, my) ? 'floor' : terrain[my]?.[mx] || 'floor';
        if (this.skinActive) {
          const skinLayers = this.skinLoader?.getTerrain(tileId);
          if (skinLayers) {
            this.drawSkinLayers(cacheCtx, skinLayers, px, py, drawSize);
            if (this.frameRevealsHiddenWalls && HIDDEN_WALL_TILES.has(tileId)) {
              this.paintHiddenWallMarker(cacheCtx, tileId === APPEARING_WALL_TILE ? this.pal().yellow : this.pal().wallBase, px, py, drawSize);
            }
            continue;
          }
        }
        const isClosedTrap = tileId === 'trap' || tileId === WIRED_TRAP_TILE || tileId === SEALED_TRAP_TILE ? engine.isCellClosedTrap(mx, my) : false;
        const neighbours = tileNeighbours(terrain, mx, my, this.wallJoinTiles, this.shadowCasterTiles);
        this.drawTile(cacheCtx, tileId, px, py, drawSize, false, isClosedTrap, 'static', neighbours);
      }
    }
  }

  /** Draws skin images scaled to the cell, smoothed so they shrink cleanly at any zoom. */
  private drawSkinLayers(
    ctx: CanvasRenderingContext2D,
    layers: readonly CanvasImageSource[],
    x: number,
    y: number,
    size: number
  ): void {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    for (const layer of layers) ctx.drawImage(layer, x, y, size, size);
    ctx.restore();
  }

  private syncTileSets(settings: RenderSettings): void {
    if (this.tileSetsSource === settings) return;
    this.tileSetsSource = settings;
    this.wallJoinTiles = new Set(settings.wallJoinTiles);
    this.shadowCasterTiles = new Set(settings.shadowCasterTiles);
    this.litTiles = new Set(Object.keys(settings.lightSources));
  }

  /** True when a pushable block currently sits on the cell. */
  private isBlockCovered(x: number, y: number): boolean {
    return this.blockCells.has(y * this.blockCellsWidth + x);
  }

  /** Strokes a straight wire between the centres of two grid cells. */
  private strokeGridLink(
    ctx: CanvasRenderingContext2D,
    ax: number,
    ay: number,
    bx: number,
    by: number,
    camX: number,
    camY: number,
    tilePixelSize: number
  ): void {
    if (this.isBlockCovered(ax, ay) || this.isBlockCovered(bx, by)) return;
    ctx.beginPath();
    ctx.moveTo((ax + 0.5 - camX) * tilePixelSize, (ay + 0.5 - camY) * tilePixelSize);
    ctx.lineTo((bx + 0.5 - camX) * tilePixelSize, (by + 0.5 - camY) * tilePixelSize);
    ctx.stroke();
  }

  /** Strokes a wire from every button to every target with the current stroke style. */
  private strokeButtonLinks(
    ctx: CanvasRenderingContext2D,
    buttons: readonly GridPoint[],
    targets: readonly GridPoint[],
    camX: number,
    camY: number,
    tilePixelSize: number
  ): void {
    for (const button of buttons) {
      for (const target of targets) {
        this.strokeGridLink(ctx, button.x, button.y, target.x, target.y, camX, camY, tilePixelSize);
      }
    }
  }

  /** Strokes the signal links that are shown: those at the hovered cell, or all of them with showAll. */
  private strokeSignalLinks(
    ctx: CanvasRenderingContext2D,
    engine: PlayEngine,
    hov: GridPoint | null,
    showAll: boolean,
    camX: number,
    camY: number,
    tilePixelSize: number
  ): void {
    const links = engine.getSignalLinks?.();
    if (links === undefined || links.length === 0) return;
    const powered = this.poweredSignalCells;
    const width = this.blockCellsWidth;
    ctx.strokeStyle = this.pal().linkSignal;
    for (const link of links) {
      const isHovered =
        hov !== null &&
        ((hov.x === link.fromX && hov.y === link.fromY) || (hov.x === link.toX && hov.y === link.toY));
      if (!showAll && !isHovered) continue;
      const flowing = powered?.has(link.fromY * width + link.fromX) === true;
      ctx.setLineDash(flowing ? NO_DASH : LINK_DASH_PATTERN);
      ctx.globalAlpha = isHovered ? LINK_STYLE.hoverAlpha : LINK_STYLE.signalAlpha;
      this.strokeGridLink(ctx, link.fromX, link.fromY, link.toX, link.toY, camX, camY, tilePixelSize);
    }
    ctx.setLineDash(LINK_DASH_PATTERN);
  }

  /** A plug on every flip tile (a green toggle wall, a rail switch or a purple wall) and every wired trap a signal link ends on, shown whether or not the wires are. */
  private drawWiredFlipMarks(
    ctx: CanvasRenderingContext2D,
    engine: PlayEngine,
    terrain: readonly (readonly string[])[],
    camX: number,
    camY: number,
    tilePixelSize: number
  ): void {
    const links = engine.getSignalLinks?.();
    if (links === undefined || links.length === 0) return;
    ctx.setLineDash(NO_DASH);
    ctx.globalAlpha = 1;
    const seen = new Set<number>();
    for (const link of links) {
      const cell = link.toY * this.blockCellsWidth + link.toX;
      if (seen.has(cell) || this.isBlockCovered(link.toX, link.toY)) continue;
      const tileId = terrain[link.toY]?.[link.toX];
      if (tileId === undefined) continue;
      const target = ConfigRegistry.getTile(tileId);
      if (target.togglesTo === undefined && target.wireTogglesTo === undefined && target.wiredTrap !== true) continue;
      seen.add(cell);
      this.drawWiredMark(ctx, (link.toX - camX) * tilePixelSize, (link.toY - camY) * tilePixelSize, tilePixelSize);
    }
  }

  private drawMechanismLinksAndObjective(
    ctx: CanvasRenderingContext2D,
    engine: PlayEngine,
    camX: number,
    camY: number,
    tilePixelSize: number
  ): void {
    const pal = this.pal();
    const terrain = engine.getTerrain();
    // A cell under a block reveals nothing on hover.
    const hovered = this.hoveredGridPoint;
    const hov = hovered && !this.isBlockCovered(hovered.x, hovered.y) ? hovered : null;
    const hovTile = hov ? terrain[hov.y]?.[hov.x] : null;
    const showAll = this.showMechanismLinks;

    ctx.save();
    ctx.setLineDash(LINK_DASH_PATTERN);
    ctx.lineDashOffset = -(this.timeTick * LINK_STYLE.dashSpeed);
    ctx.lineWidth = Math.max(LINK_STYLE.minWidthPx, tilePixelSize * LINK_STYLE.widthTile);

    // 1. Brown Button <-> Bear Trap wires
    ctx.strokeStyle = pal.linkTrap;
    for (const link of engine.getTrapLinks()) {
      const isHovered =
        hov &&
        ((hov.x === link.buttonX && hov.y === link.buttonY) ||
          (hov.x === link.trapX && hov.y === link.trapY));
      if (!showAll && !isHovered) continue;
      ctx.globalAlpha = isHovered ? LINK_STYLE.hoverAlpha : LINK_STYLE.trapAlpha;
      this.strokeGridLink(ctx, link.buttonX, link.buttonY, link.trapX, link.trapY, camX, camY, tilePixelSize);
    }

    // 2. Red Button <-> Clone Machine wires
    ctx.strokeStyle = pal.linkCloner;
    for (const link of engine.getCloneLinks()) {
      const isHovered =
        hov &&
        ((hov.x === link.buttonX && hov.y === link.buttonY) ||
          (hov.x === link.clonerX && hov.y === link.clonerY));
      if (!showAll && !isHovered) continue;
      ctx.globalAlpha = isHovered ? LINK_STYLE.hoverAlpha : LINK_STYLE.clonerAlpha;
      this.strokeGridLink(ctx, link.buttonX, link.buttonY, link.clonerX, link.clonerY, camX, camY, tilePixelSize);
    }

    // 3. Buttons <-> the tiles they toggle, and teleporter networks (lists cached on terrain change)
    const { toggleButtons, toggleWalls, channelButtons, channelWalls, flameButtons, flameTargets, teleporterGroups } =
      this.terrainFeatures;
    const hovDef = hovTile ? ConfigRegistry.getTile(hovTile) : undefined;
    const toggleVisible = showAll || hovDef?.buttonAction === 'toggle_walls';
    const flameVisible = showAll || hovDef?.buttonAction === 'toggle_flames';
    ctx.strokeStyle = pal.linkToggle;
    ctx.globalAlpha = LINK_STYLE.toggleAlpha;
    if (toggleVisible) {
      this.strokeButtonLinks(ctx, toggleButtons, toggleWalls, camX, camY, tilePixelSize);
    }
    // A colour toggle button links to the walls of its own channel only.
    const hoveredChannel = channelOfButtonAction(hovDef?.buttonAction);
    for (const [channel, buttons] of channelButtons) {
      if (!showAll && channel !== hoveredChannel) continue;
      this.strokeButtonLinks(ctx, buttons, channelWalls.get(channel) ?? [], camX, camY, tilePixelSize);
    }
    if (flameVisible) {
      this.strokeButtonLinks(ctx, flameButtons, flameTargets, camX, camY, tilePixelSize);
    }

    ctx.strokeStyle = pal.linkTeleport;
    ctx.globalAlpha = LINK_STYLE.teleportAlpha;
    const hovGroupKey = hovDef?.isTeleporter ? teleportGroupKey(hovDef) : null;
    for (const [groupKey, cells] of teleporterGroups) {
      if (cells.length < 2 || !(showAll || groupKey === hovGroupKey)) continue;
      for (let i = 0; i < cells.length; i++) {
        const a = cells[i];
        const b = cells[(i + 1) % cells.length];
        this.strokeGridLink(ctx, a.x, a.y, b.x, b.y, camX, camY, tilePixelSize);
      }
    }

    // 3b. Signal links: solid while the signal flows, dashed while it does not
    this.strokeSignalLinks(ctx, engine, hov, showAll, camX, camY, tilePixelSize);
    this.drawWiredFlipMarks(ctx, engine, terrain, camX, camY, tilePixelSize);

    // 4. Objective Beacon Reticle
    if (this.objectivePoint) {
      ctx.setLineDash(NO_DASH);
      const pulse =
        LINK_STYLE.objectivePulseBase +
        LINK_STYLE.objectivePulseAmplitude * Math.sin(this.timeTick * LINK_STYLE.objectivePulseSpeed);
      const ox = (this.objectivePoint.x + 0.5 - camX) * tilePixelSize;
      const oy = (this.objectivePoint.y + 0.5 - camY) * tilePixelSize;

      ctx.strokeStyle = pal.objectiveRing;
      ctx.lineWidth = Math.max(1, tilePixelSize * LINK_STYLE.objectiveRingWidthTile);
      ctx.globalAlpha = LINK_STYLE.objectiveAlpha;
      ctx.beginPath();
      ctx.arc(ox, oy, tilePixelSize * pulse, 0, FULL_TURN);
      ctx.stroke();

      ctx.strokeStyle = pal.objectiveHalo;
      ctx.lineWidth = Math.max(1, tilePixelSize * LINK_STYLE.objectiveHaloWidthTile);
      ctx.beginPath();
      ctx.arc(ox, oy, tilePixelSize * (pulse + LINK_STYLE.objectiveHaloOffset), 0, FULL_TURN);
      ctx.stroke();
    }

    ctx.restore();
  }

  private updateAndDrawEffects(
    ctx: CanvasRenderingContext2D,
    camX: number,
    camY: number,
    tilePixelSize: number,
    frameScale: number,
    settings: RenderSettings
  ): void {
    ctx.save();
    ctx.lineWidth = Math.max(1, tilePixelSize * settings.shockwaveLineWidthTile);
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.radius += settings.shockwaveGrowthPerFrame * frameScale;
      sw.alpha -= settings.shockwaveFadePerFrame * frameScale;
      if (sw.alpha <= 0 || sw.radius >= sw.maxRadius) {
        this.shockwaves.splice(i, 1);
        continue;
      }
      const sx = (sw.x - camX) * tilePixelSize;
      const sy = (sw.y - camY) * tilePixelSize;
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = Math.max(0, sw.alpha);
      ctx.beginPath();
      ctx.arc(sx, sy, sw.radius * tilePixelSize, 0, FULL_TURN);
      ctx.stroke();
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * frameScale;
      p.y += p.vy * frameScale;
      p.alpha -= p.decay * frameScale;
      if (p.alpha <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      const px = (p.x - camX) * tilePixelSize;
      const py = (p.y - camY) * tilePixelSize;
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.beginPath();
      ctx.arc(px, py, p.radius * tilePixelSize, 0, FULL_TURN);
      ctx.fill();
    }
    ctx.restore();
  }

  public drawTile(
    ctx: CanvasRenderingContext2D,
    tileId: string,
    x: number,
    y: number,
    size: number,
    isEditor: boolean = false,
    isClosedTrap: boolean = true,
    pass: TilePass = 'all',
    neighbours: Readonly<TileNeighbours> = ISOLATED_TILE
  ): void {
    // A reserved Chip's Challenge 2 terrain looks the same in every style.
    if (isCc2Id(tileId)) {
      if (pass !== 'animated') paintCc2Placeholder(ctx, tileId, x, y, size);
      return;
    }
    // A Chip's Challenge 2 track cell is the floor of the style with its tracks drawn over it, in every style.
    if (ConfigRegistry.getTile(tileId).railJunction === true) {
      this.drawTile(ctx, FLOOR_TILE_ID, x, y, size, isEditor, isClosedTrap, pass, neighbours);
      if (pass !== 'animated') this.paintJunctionTrack(ctx, x, y, size, neighbours);
      return;
    }
    const runewardTile = this.runewardPainters();
    const runewardPaint = runewardTile ? findRunewardPainter(runewardTile.tiles, tileId) : undefined;
    if (runewardPaint) {
      const env = this.runewardEnv(this.runewardArt() as RunewardArtConfig, this.isSignalPowered(neighbours), this.counterCountAt(neighbours));
      runewardPaint(ctx, x, y, size, pass, neighbours, env, isEditor, isClosedTrap);
      if (isEditor && tileId === FAKE_BLUE_WALL_TILE) {
        ctx.fillStyle = this.pal().yellow;
        ctx.fillRect(
          x + size * FAKE_WALL_MARK_OFFSET_TILE,
          y + size * FAKE_WALL_MARK_OFFSET_TILE,
          size * FAKE_WALL_MARK_SIZE_TILE,
          size * FAKE_WALL_MARK_SIZE_TILE
        );
      }
      // Hidden walls are drawn as floor; the marker shows them to a player who can see them.
      if (pass !== 'animated' && HIDDEN_WALL_TILES.has(tileId) && (isEditor || this.frameRevealsHiddenWalls)) {
        const pal = this.pal();
        ctx.save();
        ctx.lineWidth = HIDDEN_WALL_LINE_PX_MODERN;
        this.paintHiddenWallMarker(ctx, tileId === APPEARING_WALL_TILE ? pal.yellow : pal.wallBase, x, y, size);
        ctx.restore();
      }
      return;
    }
    const railSides = ConfigRegistry.getTile(tileId).railSides;
    if (railSides !== undefined) {
      // Outside Runeward, a rail piece is the floor of the style with a track drawn over it.
      this.drawTile(ctx, FLOOR_TILE_ID, x, y, size, isEditor, isClosedTrap, pass, neighbours);
      if (pass !== 'animated') this.paintRailTrack(ctx, tileId, railSides, x, y, size);
      return;
    }
    // A wired trap or flame jet is the plain device with the plug of a wired cell on it, in every style but Runeward.
    const wiredBase = WIRED_BASE_TILE[tileId];
    if (wiredBase !== undefined) {
      this.drawTile(ctx, wiredBase, x, y, size, isEditor, isClosedTrap, pass, neighbours);
      // A static pass of a lit jet holds the floor only: the plug goes on with the animated overlay.
      if (pass === 'all' || pass === 'animated' || tileId !== WIRED_LIT_JET_TILE) this.drawWiredMark(ctx, x, y, size);
      return;
    }
    // A steel wall and a gender sign are the wall or the floor of the style with a mark over it.
    const terrainVariant = cc2VariantOf(CC2_TERRAIN_VARIANTS, tileId);
    if (terrainVariant) {
      this.drawTile(ctx, terrainVariant.base, x, y, size, isEditor, isClosedTrap, pass, neighbours);
      if (pass !== 'animated' && drawsMark(terrainVariant.mark, { isEditor: isEditor || !this.inFrame, importedLevel: this.frameImportedLevel })) {
        paintCc2Mark(ctx, terrainVariant.mark, x, y, size, paletteMarkColours(this.pal() as unknown as MarkPalette, terrainVariant.mark));
      }
      return;
    }
    const painterId = EPOXY_TO_CC3D_PAINTER[tileId];
    if (painterId) {
      this.drawCc3dTile(ctx, painterId, x, y, size, isEditor, isClosedTrap, pass, neighbours);
      return;
    }
    const floatingColor = FLOATING_BLOCK_COLORS[tileId];
    if (floatingColor) {
      this.drawTile(ctx, 'water', x, y, size, isEditor, isClosedTrap, pass, neighbours);
      if (pass !== 'animated') paintCc3dFloatingBlock(ctx, floatingColor, x, y, size, this.cc3dTools(ctx));
      return;
    }
    if (isCc3dId(tileId)) {
      this.drawCc3dTile(ctx, tileId, x, y, size, isEditor, isClosedTrap, pass, neighbours);
      return;
    }
    if (this.isHdVector()) {
      const theme = this.getActiveTheme();
      // Modern tiles are themed; the editor, the icons and a game without any theme use the flat legacy look.
      if (!isEditor && theme) {
        this.drawModernTile(ctx, tileId, x, y, size, isClosedTrap, theme, pass, neighbours);
        return;
      }
      this.drawLegacyTile(ctx, tileId, x, y, size, isEditor, isClosedTrap, pass, neighbours);
      return;
    }

    if (this.retroSpritesReady()) {
      this.drawRetroSpriteTile(ctx, tileId, x, y, size, isEditor, isClosedTrap, pass, neighbours);
    } else {
      this.drawLegacyTile(ctx, tileId, x, y, size, isEditor, isClosedTrap, pass, neighbours);
    }
  }

  /**
   * Reads the track cells of the running level from the engine: the segments each holds (static, from the level) and the
   * active segment of its switch (live). The map is rebuilt only when a switch moved.
   */
  private updateRailDrawCells(engine: PlayEngine, mapWidth: number): void {
    const state = engine.getRailState?.();
    if (state === undefined) {
      this.railDrawCells = undefined;
      this.railDrawKey = '';
      return;
    }
    const key = state.map(([cell, active]) => `${cell}:${active}`).join(',');
    if (key === this.railDrawKey && this.railDrawCells !== undefined) return;
    const masks = new Map<number, number>();
    for (const cell of engine.getLevel().railTracks ?? []) masks.set(cell.y * mapWidth + cell.x, cell.mask);
    this.railDrawCells = new Map(state.map(([cell, active]) => [cell, { mask: masks.get(cell) ?? 0, active }]));
    this.railDrawKey = key;
  }

  /**
   * The tracks of a Chip's Challenge 2 track cell: every segment it holds, the active one of a switch in full and the others
   * faded. A cell with no running level behind it (the editor, an icon) shows a sample junction.
   */
  private paintJunctionTrack(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    neighbours: Readonly<TileNeighbours>
  ): void {
    const known =
      neighbours.cx === undefined || neighbours.cy === undefined
        ? undefined
        : this.railDrawCells?.get(neighbours.cy * this.blockCellsWidth + neighbours.cx);
    this.paintJunctionSegments(ctx, x, y, size, known?.mask ?? JUNCTION_SAMPLE_MASK, known?.active ?? JUNCTION_NO_SWITCH);
  }

  /** A track cell of a level being edited: the floor of the style with the real segments of the cell over it (the editor has no engine to ask). */
  public drawTrackCell(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, mask: number, active: number): void {
    this.drawTile(ctx, FLOOR_TILE_ID, x, y, size, true, true);
    this.paintJunctionSegments(ctx, x, y, size, mask, active);
  }

  private paintJunctionSegments(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, mask: number, active: number): void {
    const art = this.runewardPainters() ? this.runewardArt() : null;
    const pal = this.pal();
    const neon = this.isHdVector();
    const colours = art
      ? {
          outline: art.ink ? art.ink.line : art.device.swivel.edge,
          sleeper: art.device.swivel.base,
          rail: art.gate.barLight,
          buffer: art.device.swivel.light
        }
      : { outline: pal.wallShadow, sleeper: pal.wallBase, rail: pal.wallTop, buffer: pal.wallTop };
    paintRailJunction(ctx, x, y, size, mask, active, colours, {
      crisp: art ? false : !neon,
      glow: !art && neon && this.getActiveTheme() ? pal.wallTop : undefined
    });
  }

  /**
   * The track of a rail piece: two rails over sleepers along the open sides, a buffer on each closed side. A rail
   * switch also shows its other form faded under the current one, so the player sees where it will turn.
   */
  private paintRailTrack(
    ctx: CanvasRenderingContext2D,
    tileId: string,
    sides: readonly Direction[],
    x: number,
    y: number,
    size: number
  ): void {
    const pal = this.pal();
    const otherSides = ConfigRegistry.getTile(ConfigRegistry.getTile(tileId).togglesTo ?? tileId).railSides;
    const neon = this.isHdVector();
    paintRailPiece(
      ctx,
      x,
      y,
      size,
      sides,
      otherSides,
      { outline: pal.wallShadow, sleeper: pal.wallBase, rail: pal.wallTop, buffer: pal.wallTop },
      { crisp: !neon, glow: neon && this.getActiveTheme() ? pal.wallTop : undefined }
    );
  }

  /** The live count of the counter gate being drawn; undefined in the editor and for any other cell. */
  private counterCountAt(neighbours: Readonly<TileNeighbours>): number | undefined {
    if (neighbours.cx === undefined || neighbours.cy === undefined) return undefined;
    return this.counterValues?.get(neighbours.cy * this.blockCellsWidth + neighbours.cx);
  }

  /** Whether the signal node of the cell being drawn is on; false in the editor, which has no running level. */
  private isSignalPowered(neighbours: Readonly<TileNeighbours>): boolean {
    if (neighbours.cx === undefined || neighbours.cy === undefined) return false;
    return this.poweredSignalCells?.has(neighbours.cy * this.blockCellsWidth + neighbours.cx) === true;
  }

  /**
   * A signal plate or gate in the flat (square) or neon (rounded, glowing) style. A tile id that is not a signal
   * tile draws nothing. The colours come from the palette: the dark box, the idle rim and symbol, the lit yellow.
   */
  private paintSignalDevice(
    ctx: CanvasRenderingContext2D,
    tileId: string,
    x: number,
    y: number,
    size: number,
    neighbours: Readonly<TileNeighbours>,
    rounded: boolean
  ): void {
    const kind = SIGNAL_TILE_KINDS[tileId];
    if (kind === undefined) return;
    const pal = this.pal();
    paintSignalTile(
      ctx,
      x,
      y,
      size,
      kind,
      this.isSignalPowered(neighbours),
      { box: rounded ? pal.modernButtonBase : pal.chipBody, idle: pal.gravelBase, lit: pal.yellow },
      { rounded, glowBlurPx: rounded ? this.getSettings().glowBlurPx.soft : 0 },
      this.counterCountAt(neighbours)
    );
  }

  /** One neon bar per blocked edge (modern style), drawn over whatever is under the cell. */
  private paintNeonPanelBars(
    ctx: CanvasRenderingContext2D,
    edges: readonly Direction[],
    x: number,
    y: number,
    size: number
  ): void {
    if (edges.length === 0) return;
    const pal = this.pal();
    const bar = Math.max(THIN_BAR_MIN_PX_NEON, Math.floor(size * THIN_BAR_TILE));
    ctx.save();
    ctx.fillStyle = pal.modernThinWall;
    ctx.shadowColor = pal.modernThinWall;
    ctx.shadowBlur = this.getSettings().glowBlurPx.soft;
    if (edges.includes('N')) ctx.fillRect(x, y, size, bar);
    if (edges.includes('S')) ctx.fillRect(x, y + size - bar, size, bar);
    if (edges.includes('W')) ctx.fillRect(x, y, bar, size);
    if (edges.includes('E')) ctx.fillRect(x + size - bar, y, bar, size);
    ctx.restore();
  }

  /**
   * A transmogrifier: a ring with two opposed triangles pointing at each other, the two kinds that swap.
   * The flat style draws a square pad, the neon style rounds only the pad corners; the triangles are the same in both. Both use the plain teleporter ring colour
   * of their palette for the pad and the yellow of the palette for the triangles.
   */
  private paintTransmogrifier(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, rounded: boolean): void {
    const pal = this.pal();
    const inset = size * TRANSMOGRIFIER_PAD_INSET;
    ctx.fillStyle = rounded ? pal.modernTeleportRing : pal.teleportRing;
    if (rounded) {
      this.roundRect(ctx, x + inset, y + inset, size - inset * 2, size - inset * 2, size * TRANSMOGRIFIER_PAD_RADIUS);
      ctx.fill();
    } else {
      ctx.fillRect(x + inset, y + inset, size - inset * 2, size - inset * 2);
    }
    const mid = size / 2;
    const reach = size * TRANSMOGRIFIER_ARROW_REACH;
    const half = size * TRANSMOGRIFIER_ARROW_HALF_HEIGHT;
    const tip = size * TRANSMOGRIFIER_ARROW_TIP_GAP;
    ctx.fillStyle = pal.yellow;
    ctx.beginPath();
    ctx.moveTo(x + mid - reach, y + mid - half);
    ctx.lineTo(x + mid - tip, y + mid);
    ctx.lineTo(x + mid - reach, y + mid + half);
    ctx.closePath();
    ctx.moveTo(x + mid + reach, y + mid - half);
    ctx.lineTo(x + mid + tip, y + mid);
    ctx.lineTo(x + mid + reach, y + mid + half);
    ctx.closePath();
    ctx.fill();
  }

  /**
   * A turn plate: the transmogrifier pad with a three-quarter arc and an arrowhead. The arc starts at the top and
   * runs the way the plate turns, so the clockwise plate ends with its arrowhead on the left pointing up and the
   * counter-clockwise plate is its mirror image, with the arrowhead on the right.
   */
  private paintTurnPlate(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, rounded: boolean, clockwise: boolean): void {
    const pal = this.pal();
    const inset = size * TRANSMOGRIFIER_PAD_INSET;
    ctx.fillStyle = rounded ? pal.modernTeleportRing : pal.teleportRing;
    if (rounded) {
      this.roundRect(ctx, x + inset, y + inset, size - inset * 2, size - inset * 2, size * TRANSMOGRIFIER_PAD_RADIUS);
      ctx.fill();
    } else {
      ctx.fillRect(x + inset, y + inset, size - inset * 2, size - inset * 2);
    }
    const cx = x + size / 2;
    const cy = y + size / 2;
    const radius = size * TURN_PLATE_ARC_RADIUS;
    const direction = clockwise ? 1 : -1;
    const startAngle = -QUARTER_TURN;
    const endAngle = startAngle + direction * TURN_PLATE_ARC_SWEEP;
    ctx.save();
    ctx.strokeStyle = pal.yellow;
    ctx.lineWidth = size * TURN_PLATE_ARC_WIDTH;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, endAngle, !clockwise);
    ctx.stroke();
    // Arrowhead at the arc end, pointing along the direction of travel.
    const ex = cx + Math.cos(endAngle) * radius;
    const ey = cy + Math.sin(endAngle) * radius;
    const tx = -Math.sin(endAngle) * direction;
    const ty = Math.cos(endAngle) * direction;
    const length = size * TURN_PLATE_HEAD_LENGTH;
    const half = size * TURN_PLATE_HEAD_HALF_WIDTH;
    ctx.fillStyle = pal.yellow;
    ctx.beginPath();
    ctx.moveTo(ex + tx * length, ey + ty * length);
    ctx.lineTo(ex - ty * half, ey + tx * half);
    ctx.lineTo(ex + ty * half, ey - tx * half);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /**
   * Pivot dot of a swivel door, at the corner where its two closed sides meet. Retro sprite styles keep
   * the plain thin-wall bars (no dedicated sprite), so only the flat and neon looks call this.
   */
  private paintSwivelPivot(
    ctx: CanvasRenderingContext2D,
    edges: readonly Direction[],
    x: number,
    y: number,
    size: number,
    minBarPx: number,
    fill: string
  ): void {
    const vertical = edges.includes('N') ? 'N' : edges.includes('S') ? 'S' : null;
    const horizontal = edges.includes('W') ? 'W' : edges.includes('E') ? 'E' : null;
    if (!vertical || !horizontal) return;
    const bar = Math.max(minBarPx, Math.floor(size * THIN_BAR_TILE));
    const offset = bar * SWIVEL_PIVOT_OFFSET_BARS;
    const cx = horizontal === 'W' ? x + offset : x + size - offset;
    const cy = vertical === 'N' ? y + offset : y + size - offset;
    ctx.save();
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(cx, cy, bar * SWIVEL_PIVOT_RADIUS_BARS, 0, FULL_TURN);
    ctx.fill();
    ctx.restore();
  }

  /** One flat bar per blocked edge (vector retro look), drawn over whatever is under the cell. */
  private paintFlatPanelBars(
    ctx: CanvasRenderingContext2D,
    edges: readonly Direction[],
    x: number,
    y: number,
    size: number
  ): void {
    if (edges.length === 0) return;
    const pal = this.pal();
    const bar = Math.max(THIN_BAR_MIN_PX_FLAT, Math.floor(size * THIN_BAR_TILE));
    ctx.fillStyle = pal.wallShadow;
    if (edges.includes('N')) ctx.fillRect(x, y, size, bar);
    if (edges.includes('S')) ctx.fillRect(x, y + size - bar, size, bar);
    if (edges.includes('W')) ctx.fillRect(x, y, bar, size);
    if (edges.includes('E')) ctx.fillRect(x + size - bar, y, bar, size);

    ctx.fillStyle = pal.wallTop;
    if (edges.includes('N')) ctx.fillRect(x + 1, y + 1, size - 2, bar - 2);
    if (edges.includes('S')) ctx.fillRect(x + 1, y + size - bar + 1, size - 2, bar - 2);
    if (edges.includes('W')) ctx.fillRect(x + 1, y + 1, bar - 2, size - 2);
    if (edges.includes('E')) ctx.fillRect(x + size - bar + 1, y + 1, bar - 2, size - 2);
  }

  /**
   * Panel bars over a cell that shows other terrain (water, ice, gravel...), in the bar look of the
   * current style: the same drawing a plain floor cell uses for its thin wall, without the floor.
   */
  public drawPanelBars(
    ctx: CanvasRenderingContext2D,
    edges: readonly Direction[],
    x: number,
    y: number,
    size: number
  ): void {
    if (this.isHdVector()) {
      if (!this.getActiveTheme()) this.paintFlatPanelBars(ctx, edges, x, y, size);
      else this.paintNeonPanelBars(ctx, edges, x, y, size);
      return;
    }
    if (this.retroSpritesReady()) {
      // The first layer of a thin wall is its floor: only the panels go over the terrain.
      this.drawRetroLayers(ctx, this.panelLayers(edges), x, y, size);
      return;
    }
    this.paintFlatPanelBars(ctx, edges, x, y, size);
  }

  /** Sprite layers of the panels alone (no floor) for an edge set, built once per set. */
  private panelLayers(edges: readonly Direction[]): readonly RetroLayer[] {
    const key = edges.join('');
    let layers = this.panelLayerCache.get(key);
    if (!layers) {
      layers = retroThinLayers(edges).slice(1);
      this.panelLayerCache.set(key, layers);
    }
    return layers;
  }

  /** A small corner triangle on a cell whose stack holds layers under the shown one. */
  private drawHiddenLayerMarker(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
    const reach = size * HIDDEN_LAYER_MARKER_TILE;
    ctx.save();
    ctx.fillStyle = this.pal().yellow;
    ctx.beginPath();
    ctx.moveTo(x + size - reach, y);
    ctx.lineTo(x + size, y);
    ctx.lineTo(x + size, y + reach);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /** A small square in the opposite corner: filled when the hidden terrain is stored closed, outlined when open. */
  private drawHiddenStateBadge(ctx: CanvasRenderingContext2D, closed: boolean, x: number, y: number, size: number): void {
    const side = size * EDITOR_HIDDEN_STATE_BADGE_SIZE_TILE;
    const inset = size * EDITOR_HIDDEN_STATE_BADGE_INSET_TILE;
    const line = Math.max(EDITOR_HIDDEN_STATE_BADGE_MIN_LINE_PX, size * EDITOR_HIDDEN_STATE_BADGE_LINE_TILE);
    const left = x + inset;
    const top = y + size - inset - side;
    ctx.save();
    ctx.fillStyle = EDITOR_HIDDEN_STATE_BADGE_EDGE;
    ctx.fillRect(left - line, top - line, side + 2 * line, side + 2 * line);
    if (closed) {
      ctx.fillStyle = EDITOR_HIDDEN_STATE_BADGE_FILL;
      ctx.fillRect(left, top, side, side);
    } else {
      ctx.strokeStyle = EDITOR_HIDDEN_STATE_BADGE_FILL;
      ctx.lineWidth = line;
      ctx.strokeRect(left + line / 2, top + line / 2, side - line, side - line);
    }
    ctx.restore();
  }

  /** Turns the stacked-layer corner marker on or off (the level editor shows it, play does not). */
  public setHiddenLayerMarkers(visible: boolean): void {
    this.hiddenLayerMarkers = visible;
  }

  /** Panels and layer markers of the visible cells, over the terrain and under items and mobs. */
  private drawCellOverlays(
    ctx: CanvasRenderingContext2D,
    engine: PlayEngine,
    mapWidth: number,
    startTileX: number,
    endTileX: number,
    startTileY: number,
    endTileY: number,
    originX: number,
    originY: number,
    region: { x0: number; y0: number },
    unit: number,
    drawSize: number
  ): void {
    const panels = engine.getPanels?.();
    const hidden = this.hiddenLayerMarkers ? engine.getHiddenLayerCells?.() : undefined;
    if (!panels?.size && !hidden?.size) return;
    for (let my = startTileY; my <= endTileY; my++) {
      for (let mx = startTileX; mx <= endTileX; mx++) {
        if (this.isBlockCovered(mx, my)) continue;
        const index = my * mapWidth + mx;
        const edges = panels?.get(index);
        const marked = hidden?.has(index) ?? false;
        if (!edges && !marked) continue;
        const px = originX + Math.floor((mx - region.x0) * unit);
        const py = originY + Math.floor((my - region.y0) * unit);
        this.drawCellOverlay(ctx, edges, marked, px, py, drawSize);
      }
    }
  }

  /** The canopies of the visible cells, over the terrain, the items, the mobs and the player they hide. */
  private drawCanopies(
    ctx: CanvasRenderingContext2D,
    engine: PlayEngine,
    mapWidth: number,
    startTileX: number,
    endTileX: number,
    startTileY: number,
    endTileY: number,
    originX: number,
    originY: number,
    region: { x0: number; y0: number },
    unit: number,
    drawSize: number
  ): void {
    const canopies = engine.getCanopyCells?.();
    if (!canopies || canopies.size === 0) return;
    for (let my = startTileY; my <= endTileY; my++) {
      for (let mx = startTileX; mx <= endTileX; mx++) {
        if (!canopies.has(my * mapWidth + mx)) continue;
        const px = originX + Math.floor((mx - region.x0) * unit);
        const py = originY + Math.floor((my - region.y0) * unit);
        this.drawCanopy(ctx, px, py, drawSize);
      }
    }
  }

  /**
   * A CC2 canopy over one cell: a semi-opaque roof of the style's wall colour with diagonal rafters. It hides
   * what lies under it, and the level editor draws it too.
   */
  public drawCanopy(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
    const pal = this.pal();
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, size, size);
    ctx.clip();
    ctx.globalAlpha = CANOPY_ALPHA;
    ctx.fillStyle = pal.wallTop;
    ctx.fillRect(x, y, size, size);
    ctx.globalAlpha = CANOPY_RAFTER_ALPHA;
    ctx.strokeStyle = pal.wallShadow;
    ctx.lineWidth = Math.max(CANOPY_RAFTER_MIN_LINE_PX, size * CANOPY_RAFTER_LINE_TILE);
    const spacing = Math.max(CANOPY_RAFTER_MIN_LINE_PX * 2, size * CANOPY_RAFTER_SPACING_TILE);
    ctx.beginPath();
    for (let offset = -size; offset < size; offset += spacing) {
      ctx.moveTo(x + offset, y + size);
      ctx.lineTo(x + offset + size, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  /**
   * The panel bars and the stacked-layer marker of one cell, for a caller that draws its cells itself
   * (the level editor). The marker only shows while setHiddenLayerMarkers(true) is on. `hiddenClosed` adds the
   * stored-state badge of a hidden toggle wall or hold door (true closed, false open); play never passes it.
   */
  public drawCellOverlay(
    ctx: CanvasRenderingContext2D,
    edges: readonly Direction[] | undefined,
    marked: boolean,
    x: number,
    y: number,
    size: number,
    hiddenClosed?: boolean
  ): void {
    if (edges && edges.length > 0) this.drawPanelBars(ctx, edges, x, y, size);
    if (marked && this.hiddenLayerMarkers) {
      this.drawHiddenLayerMarker(ctx, x, y, size);
      if (hiddenClosed !== undefined) this.drawHiddenStateBadge(ctx, hiddenClosed, x, y, size);
    }
  }

  /** Palette and colour-blind glyphs the cc3d painters draw with. */
  private cc3dTools(ctx: CanvasRenderingContext2D): Cc3dPaintTools {
    return {
      pal: this.pal(),
      glyph: (colorKey, cx, cy, radius, fill) => this.drawColorGlyph(ctx, colorKey, cx, cy, radius, fill)
    };
  }

  /**
   * A tile of the cc3d ruleset: the style's own floor, then the glyph in palette colours. Every style
   * draws these the same way; only the floor under them changes with the style.
   */
  private drawCc3dTile(
    ctx: CanvasRenderingContext2D,
    tileId: string,
    x: number,
    y: number,
    size: number,
    isEditor: boolean,
    isClosedTrap: boolean,
    pass: TilePass,
    neighbours: Readonly<TileNeighbours>
  ): void {
    if (pass === 'animated') return;
    this.drawTile(ctx, 'floor', x, y, size, isEditor, isClosedTrap, pass, neighbours);
    paintCc3dTerrain(ctx, tileId, x, y, size, this.cc3dTools(ctx));
  }

  /**
   * A mob of the cc3d ruleset. Variants of an existing monster (walkers, small gliders and fireballs,
   * the yellow tank) are that monster, scaled and marked with a colour dot, in the active style's own
   * sprite; the others are palette shapes.
   */
  private drawCc3dEntity(
    ctx: CanvasRenderingContext2D,
    type: string,
    dir: Direction,
    x: number,
    y: number,
    size: number
  ): void {
    const variant = CC3D_MOB_BASES[type];
    if (!variant) {
      paintCc3dMob(ctx, type, dir, x, y, size, this.cc3dTools(ctx));
      return;
    }
    this.drawMobVariant(ctx, variant, dir, x, y, size);
  }

  /** A monster of the active style, scaled and marked with a colour dot, as a variant of it. */
  private drawMobVariant(
    ctx: CanvasRenderingContext2D,
    variant: Cc3dMobBase,
    dir: Direction,
    x: number,
    y: number,
    size: number
  ): void {
    const tools = this.cc3dTools(ctx);
    const scaled = size * variant.scale;
    const offset = (size - scaled) / 2;
    this.drawEntity(ctx, variant.base, dir, x + offset, y + offset, scaled);
    if (variant.badge) paintCc3dBadge(ctx, variant.badge, x, y, size, tools, variant.badgeShape);
  }

  /**
   * The flat vector tiles the 16-Bit Retro style used before it moved to sprites. HD Neon still
   * draws them for the editor grid, the HUD and palette icons and a game without a theme, and
   * 16-Bit Retro falls back to them when the config carries no retro palettes.
   */
  private drawLegacyTile(
    ctx: CanvasRenderingContext2D,
    tileId: string,
    x: number,
    y: number,
    size: number,
    isEditor: boolean,
    isClosedTrap: boolean,
    pass: TilePass,
    neighbours: Readonly<TileNeighbours>
  ): void {
    if (pass === 'animated') {
      if (RETRO_ANIMATED_TILES.has(tileId)) this.drawRetroAnimatedOverlay(ctx, tileId, x, y, size);
      return;
    }

    const pal = this.pal();

    ctx.fillStyle = pal.floorBase;
    ctx.fillRect(x, y, size, size);
    ctx.strokeStyle = pal.floorBorder;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);

    ctx.fillStyle = pal.floorHighlight;
    ctx.fillRect(x + 1, y + 1, size - 2, 2);
    ctx.fillRect(x + 1, y + 1, 2, size - 2);

    switch (tileId) {
      case 'floor':
        this.drawRetroFloorDetail(ctx, x, y, size, neighbours.hash);
        break;

      case 'invisible_wall':
      case 'appearing_wall':
        // Same details as plain floor, so a hidden wall gives nothing away.
        this.drawRetroFloorDetail(ctx, x, y, size, neighbours.hash);
        if (isEditor || this.frameRevealsHiddenWalls) {
          this.paintHiddenWallMarker(ctx, tileId === APPEARING_WALL_TILE ? pal.yellow : pal.wallBase, x, y, size);
        }
        break;

      default: {
        // Any thin panel combination: one bar per blocked edge, read from tiles.json.
        const tile = ConfigRegistry.getTile(tileId);
        this.paintFlatPanelBars(ctx, tile.blockedEdges || [], x, y, size);
        if (tile.swivelTurns) {
          this.paintSwivelPivot(ctx, tile.blockedEdges || [], x, y, size, THIN_BAR_MIN_PX_FLAT, this.pal().yellow);
        }
        break;
      }

      case 'wall':
        this.drawRetroWall(ctx, x, y, size, neighbours.wallMask);
        break;

      case 'recessed_wall': {
        ctx.fillStyle = pal.recessedWall;
        ctx.fillRect(x + 4, y + 4, size - 8, size - 8);
        ctx.strokeStyle = pal.wallShadow;
        ctx.strokeRect(x + 4, y + 4, size - 8, size - 8);
        break;
      }

      case 'blue_wall_real':
      case 'blue_wall_fake': {
        ctx.fillStyle = pal.blueWallBorder;
        ctx.fillRect(x, y, size, size);
        ctx.fillStyle = pal.blueWall;
        ctx.fillRect(x + 2, y + 2, size - 4, size - 4);
        ctx.fillStyle = pal.blueWallBorder;
        ctx.fillRect(x + 2, y + Math.floor(size / 2), size - 4, 2);
        ctx.fillRect(x + Math.floor(size / 2), y + 2, 2, Math.floor(size / 2));
        if (isEditor && tileId === 'blue_wall_fake') {
          ctx.fillStyle = pal.yellow;
          ctx.fillRect(x + size * 0.4, y + size * 0.4, size * 0.2, size * 0.2);
        }
        break;
      }

      case 'dirt': {
        ctx.fillStyle = pal.dirtBase;
        ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
        ctx.fillStyle = pal.dirtSpeck;
        const step = Math.max(3, Math.floor(size / 6));
        for (let dy = 3; dy < size - 3; dy += step) {
          for (let dx = 3; dx < size - 3; dx += step) {
            if ((dx + dy) % 2 === 0) {
              ctx.fillRect(x + dx, y + dy, 2, 2);
            }
          }
        }
        break;
      }

      case 'gravel': {
        ctx.fillStyle = pal.gravelBase;
        ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
        ctx.fillStyle = pal.gravelSpeck;
        const step = Math.max(4, Math.floor(size / 5));
        for (let dy = 3; dy < size - 4; dy += step) {
          for (let dx = 3; dx < size - 4; dx += step) {
            ctx.fillRect(x + dx, y + dy, 3, 2);
          }
        }
        break;
      }

      case 'water': {
        ctx.fillStyle = pal.waterDeep;
        ctx.fillRect(x, y, size, size);
        break;
      }

      case 'fire':
      case 'flame_jet_on': {
        ctx.fillStyle = pal.fireBase;
        ctx.fillRect(x, y, size, size);
        if (tileId === 'flame_jet_on') drawFlameJetNozzle(this.art, ctx, x, y, size, false);
        break;
      }

      case 'slime': {
        ctx.fillStyle = pal.slimeBase;
        ctx.fillRect(x, y, size, size);
        ctx.fillStyle = pal.slimeBlob;
        ctx.beginPath();
        ctx.arc(x + size * 0.35, y + size * 0.38, size * 0.14, 0, FULL_TURN);
        ctx.arc(x + size * 0.68, y + size * 0.62, size * 0.12, 0, FULL_TURN);
        ctx.fill();
        break;
      }

      case 'flame_jet_off': {
        this.drawRetroFloorDetail(ctx, x, y, size, neighbours.hash);
        drawFlameJetNozzle(this.art, ctx, x, y, size, false);
        break;
      }

      case 'turtle': {
        ctx.fillStyle = pal.waterDeep;
        ctx.fillRect(x, y, size, size);
        drawTurtle(this.art, ctx, x, y, size, false);
        break;
      }

      case 'ice':
      case 'ice_nw':
      case 'ice_ne':
      case 'ice_sw':
      case 'ice_se': {
        const bend = this.iceBend(tileId);
        if (bend) {
          this.drawIceBend(ctx, bend, x, y, size, RETRO_ICE_INSET_PX, {
            wall: pal.iceCornerWall,
            fill: pal.iceBase,
            band: pal.iceBendBand,
            streak: pal.iceShine
          });
          break;
        }
        ctx.fillStyle = pal.iceBase;
        ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
        ctx.strokeStyle = pal.iceShine;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + size * 0.2, y + size * 0.8);
        ctx.lineTo(x + size * 0.8, y + size * 0.2);
        ctx.stroke();
        break;
      }

      case 'force_n':
      case 'force_e':
      case 'force_s':
      case 'force_w':
      case 'force_random':
      case 'force_cycle': {
        ctx.fillStyle = pal.forceBase;
        ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
        ctx.fillStyle = pal.forceArrow;
        const cx = x + size / 2;
        const cy = y + size / 2;
        const r = size * 0.28;
        if (tileId === 'force_cycle') {
          ctx.beginPath();
          this.traceForceCyclePinwheel(ctx, cx, cy, size, 0, true);
          ctx.fill();
        } else if (tileId === 'force_random') {
          ctx.beginPath();
          ctx.arc(cx, cy, r * 0.8, 0, FULL_TURN);
          ctx.fill();
        } else {
          ctx.beginPath();
          if (tileId === 'force_n') {
            ctx.moveTo(cx, cy - r);
            ctx.lineTo(cx + r, cy + r * 0.7);
            ctx.lineTo(cx - r, cy + r * 0.7);
          } else if (tileId === 'force_s') {
            ctx.moveTo(cx, cy + r);
            ctx.lineTo(cx + r, cy - r * 0.7);
            ctx.lineTo(cx - r, cy - r * 0.7);
          } else if (tileId === 'force_e') {
            ctx.moveTo(cx + r, cy);
            ctx.lineTo(cx - r * 0.7, cy - r);
            ctx.lineTo(cx - r * 0.7, cy + r);
          } else if (tileId === 'force_w') {
            ctx.moveTo(cx - r, cy);
            ctx.lineTo(cx + r * 0.7, cy - r);
            ctx.lineTo(cx + r * 0.7, cy + r);
          }
          ctx.closePath();
          ctx.fill();
        }
        break;
      }

      case 'socket': {
        ctx.fillStyle = pal.socketOuter;
        ctx.fillRect(x + 2, y + 2, size - 4, size - 4);
        ctx.fillStyle = pal.socketInner;
        ctx.fillRect(x + size * 0.25, y + size * 0.25, size * 0.5, size * 0.5);
        ctx.fillStyle = pal.socketOuter;
        ctx.fillRect(x + size * 0.35, y + size * 0.35, size * 0.3, size * 0.3);
        break;
      }

      case 'exit':
        // Fully animated, drawn by drawRetroAnimatedOverlay.
        break;

      case 'hint': {
        ctx.fillStyle = pal.hintSign;
        ctx.fillRect(x + size * 0.2, y + size * 0.15, size * 0.6, size * 0.7);
        drawHintGlyph(ctx, x, y, size, 0.55, this.getSettings().hintFontRetro, pal.hintGlyph);
        break;
      }

      case 'thief': {
        ctx.fillStyle = pal.thiefCloak;
        ctx.fillRect(x + size * 0.2, y + size * 0.18, size * 0.6, size * 0.68);
        ctx.fillStyle = pal.thiefMask;
        ctx.fillRect(x + size * 0.28, y + size * 0.32, size * 0.44, size * 0.14);
        break;
      }

      case 'thief_keys': {
        ctx.fillStyle = pal.thiefKeysCloak;
        ctx.fillRect(x + size * 0.2, y + size * 0.18, size * 0.6, size * 0.68);
        ctx.fillStyle = pal.thiefMask;
        ctx.fillRect(x + size * 0.28, y + size * 0.32, size * 0.44, size * 0.14);
        drawKeyGlyph(ctx, x, y, size, pal.yellow);
        break;
      }

      case 'forbid_key_red':
      case 'forbid_key_blue':
      case 'forbid_key_yellow':
      case 'forbid_key_green':
      case 'forbid_boots_ice':
      case 'forbid_boots_water':
      case 'forbid_boots_fire':
      case 'forbid_boots_force': {
        drawForbiddenItem(this.art, ctx, tileId, x, y, size, false);
        break;
      }

      case 'door_red':
      case 'door_blue':
      case 'door_yellow':
      case 'door_green': {
        const def = ConfigRegistry.getTile(tileId);
        const cKey = def.colorKey || DEFAULT_COLOR_KEY;
        const color = pal[cKey] || pal[DEFAULT_COLOR_KEY];
        ctx.fillStyle = pal.wallShadow;
        ctx.fillRect(x, y, size, size);
        ctx.fillStyle = color;
        ctx.fillRect(x + 3, y + 3, size - 6, size - 6);
        this.drawColorGlyph(ctx, cKey, x + size / 2, y + size * 0.44, size * 0.16, pal.wallShadow);
        ctx.fillStyle = pal.wallShadow;
        ctx.fillRect(x + size * 0.45, y + size * 0.56, size * 0.1, size * 0.18);
        break;
      }

      case 'button_green':
      case 'button_blue':
      case 'button_brown':
      case 'button_red':
      case 'button_gray':
      case 'button_orange': {
        ctx.fillStyle = pal.wallShadow;
        ctx.beginPath();
        ctx.arc(x + size / 2, y + size / 2, size * 0.3, 0, FULL_TURN);
        ctx.fill();
        ctx.fillStyle = buttonColor(this.art, tileId);
        ctx.beginPath();
        ctx.arc(x + size / 2, y + size / 2, size * 0.22, 0, FULL_TURN);
        ctx.fill();
        drawButtonGlyph(this.art, ctx, tileId, x, y, size);
        break;
      }

      case 'block_target': {
        const ink = pal[BLOCK_TARGET_COLOR_KEY];
        const ring = size * BLOCK_TARGET_MARK.ringInset;
        ctx.strokeStyle = ink;
        ctx.lineWidth = Math.max(1, size * BLOCK_TARGET_MARK.ringWidth);
        ctx.strokeRect(x + ring, y + ring, size - ring * 2, size - ring * 2);
        ctx.fillStyle = ink;
        ctx.fillRect(
          x + size / 2 - size * BLOCK_TARGET_MARK.dotRadius,
          y + size / 2 - size * BLOCK_TARGET_MARK.dotRadius,
          size * BLOCK_TARGET_MARK.dotRadius * 2,
          size * BLOCK_TARGET_MARK.dotRadius * 2
        );
        break;
      }

      case 'toggle_wall_closed': {
        ctx.fillStyle = pal.wallShadow;
        ctx.fillRect(x + 2, y + 2, size - 4, size - 4);
        ctx.strokeStyle = pal.green;
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 4, y + 4, size - 8, size - 8);
        break;
      }

      case 'toggle_wall_open': {
        ctx.strokeStyle = pal.green;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(x + 4, y + 4, size - 8, size - 8);
        ctx.setLineDash([]);
        break;
      }

      case 'teleport':
      case 'teleport_red':
      case 'teleport_blue':
      case 'teleport_yellow':
      case 'teleport_green': {
        ctx.strokeStyle = teleportRingColor(this.art, tileId, pal.teleportRing);
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(x + size / 2, y + size / 2, size * 0.34, 0, FULL_TURN);
        ctx.stroke();
        const glyphKey = teleporterGlyphKey(ConfigRegistry.getTile(tileId));
        if (glyphKey) {
          this.drawColorGlyph(
            ctx,
            glyphKey,
            x + size / 2,
            y + size / 2,
            size * TELEPORT_GLYPH_RADIUS_TILE,
            teleportRingColor(this.art, tileId, pal.teleportRing)
          );
        }
        break;
      }

      case 'pocket_gate_pad':
        paintPocketPad(ctx, x, y, size, pal.teleportRing, pal.teleportCore, 0);
        break;

      case 'relay_pad_lit':
      case 'relay_pad_dark':
        this.paintRelayTile(ctx, tileId === 'relay_pad_lit', x, y, size, false);
        break;

      case 'trap': {
        ctx.fillStyle = pal.trapBorder;
        ctx.fillRect(x + 4, y + 4, size - 8, size - 8);
        ctx.fillStyle = isClosedTrap ? pal.trapInner : pal.floorBase;
        ctx.fillRect(x + 8, y + 8, size - 16, size - 16);
        if (isClosedTrap) {
          ctx.fillStyle = pal.trapTeeth;
          for (let i = 0; i < 3; i++) {
            const tx = x + 9 + i * Math.floor((size - 18) / 3);
            ctx.fillRect(tx, y + size * 0.45, 3, 5);
          }
        }
        break;
      }

      case 'laser_emitter_n':
      case 'laser_emitter_e':
      case 'laser_emitter_s':
      case 'laser_emitter_w':
      case 'laser_receiver_red':
      case 'laser_receiver_blue':
      case 'laser_gate_red_closed':
      case 'laser_gate_red_open':
      case 'laser_gate_blue_closed':
      case 'laser_gate_blue_open':
        paintLaserTile(this.art, ctx, tileId, x, y, size, false);
        break;

      case 'signal_plate':
      case 'signal_button':
      case 'signal_gate_and':
      case 'signal_gate_or':
      case 'signal_gate_not':
      case 'signal_gate_xor':
      case 'signal_latch_off':
      case 'signal_latch_on':
      case 'signal_gate_nand':
      case 'signal_gate_dlatch':
      case 'signal_wire_floor':
      case 'signal_counter_0':
      case 'signal_counter_1':
      case 'signal_counter_2':
      case 'signal_counter_3':
      case 'signal_counter_4':
      case 'signal_counter_5':
      case 'signal_counter_6':
      case 'signal_counter_7':
      case 'signal_counter_8':
      case 'signal_counter_9':
        this.paintSignalDevice(ctx, tileId, x, y, size, neighbours, false);
        break;

      case 'purple_wall':
      case 'purple_floor':
      case 'toggle_switch_off':
      case 'toggle_switch_on':
      case 'black_button':
      case 'button_gray_area':
        this.paintWiredTile(ctx, tileId, x, y, size, false);
        break;

      case 'transmogrifier':
        this.paintTransmogrifier(ctx, x, y, size, false);
        break;

      case 'turn_plate_cw':
        this.paintTurnPlate(ctx, x, y, size, false, true);
        break;

      case 'turn_plate_ccw':
        this.paintTurnPlate(ctx, x, y, size, false, false);
        break;

      case 'clone_machine': {
        ctx.fillStyle = pal.clonerBorder;
        ctx.fillRect(x + 2, y + 2, size - 4, size - 4);
        ctx.fillStyle = pal.clonerInner;
        ctx.fillRect(x + 6, y + 6, size - 12, size - 12);
        ctx.fillStyle = pal.yellow;
        ctx.fillRect(x + size * 0.4, y + size * 0.4, size * 0.2, size * 0.2);
        break;
      }
    }

    if (!this.shadowCasterTiles.has(tileId)) {
      this.drawRetroFloorShadow(ctx, x, y, size, neighbours.shadowMask);
    }

    if (pass === 'all' && RETRO_ANIMATED_TILES.has(tileId)) {
      this.drawRetroAnimatedOverlay(ctx, tileId, x, y, size);
    }
  }

  // ---------------------------------------------------------------------------
  // Retro sprites (16-Bit and 32-Bit)
  // ---------------------------------------------------------------------------

  /** Ramps of the active theme, resolved once per theme; empty when game.json has no retro palettes. */
  private getRetroRamps(): RetroRamps {
    const palettes = ConfigRegistry.getGame().retroPalettes;
    let stale = this.themeId !== this.retroRampsTheme;
    if (!this.retroPalettesSeen || palettes !== this.retroRampsSource) {
      this.retroPalettesSeen = true;
      this.retroRampsSource = palettes;
      this.retroPalettesValid = this.validateRetroPalettes(palettes);
      // Everything composed or cached from the previous palettes is out of date.
      this.retroCanvases.clear();
      this.retroShineCanvases.clear();
      this.terrainCacheKey = '';
      stale = true;
    }
    if (stale) {
      this.retroRampsTheme = this.themeId;
      this.retroRampsCache = this.retroPalettesValid ? resolveRetroRamps(palettes, this.themeId) : {};
    }
    return this.retroRampsCache;
  }

  /**
   * Checks the palettes against the sprite sheet once per palettes object. Problems are reported on
   * the console and the style falls back to the flat drawer; missing palettes fall back silently.
   */
  private validateRetroPalettes(palettes: Record<string, Record<string, string[]>> | undefined): boolean {
    if (!palettes) return false;
    const errors = findRetroSheetErrors(RETRO_SHEET, palettes);
    if (errors.length > 0) console.error(RETRO_INVALID_REPORT, errors.join('; '));
    return errors.length === 0;
  }

  /** Shadow depth and side width in pixels of the sprite style for the configured depth. */
  private getRetroExtent(spec: SpriteStyleSpec): { depth: number; side: number } {
    const depthTile = this.getSettings().floorShadowDepthTile;
    if (depthTile !== this.retroExtentTile || spec.id !== this.retroExtentStyle) {
      this.retroExtentTile = depthTile;
      this.retroExtentStyle = spec.id;
      this.retroExtent = retroShadowExtent(depthTile, spec);
    }
    return this.retroExtent;
  }

  /**
   * The sprites the active style draws with, or null when it has none (HD Neon) or cannot get any
   * (no valid retro palettes). 32-Bit Retro that cannot derive its ramps draws the 16-Bit sprites.
   */
  private getSpriteStyle(): ActiveSpriteStyle | null {
    if (this.inFrame && this.frameSprite !== undefined) return this.frameSprite;
    const value = this.resolveSpriteStyle();
    if (this.inFrame) this.frameSprite = value;
    return value;
  }

  private resolveSpriteStyle(): ActiveSpriteStyle | null {
    const desc = this.descriptor();
    if (!desc.sprite) return null;
    const ramps16 = this.getRetroRamps();
    if (!hasRetroSprite(RETRO_READY_SPRITE) || !(RETRO_READY_RAMP in ramps16)) return null;
    const palettes32 = desc.palettesKey === 'retro32Palettes' ? ConfigRegistry.getGame().retro32Palettes : undefined;
    const cacheEntries = desc.palettesKey === 'retro32Palettes' ? this.getRetro32CacheSize() : 0;
    let memo = this.spriteStyleMemo;
    if (
      !memo ||
      memo.styleId !== desc.id ||
      memo.ramps16 !== ramps16 ||
      memo.palettes32 !== palettes32 ||
      memo.cacheEntries !== cacheEntries
    ) {
      const value =
        desc.base === 'retro32'
          ? this.buildRetro32Style(desc, ramps16, palettes32, cacheEntries)
          : this.buildRetro16Style(desc.sprite, ramps16);
      memo = { styleId: desc.id, ramps16, palettes32, cacheEntries, value, small: null };
      this.spriteStyleMemo = memo;
    }
    // Tiles drawn smaller than the sprites would shrink them with nearest neighbour: use the 16-px sprites.
    if (memo.value && memo.value.spec.tileSize > this.frameTilePx) {
      memo.small ??= this.buildRetro16Style(desc.smallSprite ?? desc.sprite, ramps16);
      return memo.small;
    }
    return memo.value;
  }

  /** Configured size of the 32-Bit sprite cache, floored and bounded below. */
  private getRetro32CacheSize(): number {
    const configured = this.getSettings().retro32SpriteCacheMaxEntries;
    return Number.isFinite(configured)
      ? Math.max(RETRO32_MIN_CACHE_ENTRIES, Math.floor(configured))
      : DEFAULT_RENDER_SETTINGS.retro32SpriteCacheMaxEntries;
  }

  /** True when the style draws without sprites (HD Neon) or has the sprites it needs. */
  private styleHasSprites(): boolean {
    return this.descriptor().sprite === null || this.getSpriteStyle() !== null;
  }

  /** Lights and vignette apply only to a style that can draw its scene, not to the flat fallback. */
  private lightingActive(): boolean {
    return this.descriptor().lighting && this.styleHasSprites();
  }

  /** Particles and shine apply only to a style that can draw its scene, not to the flat fallback. */
  private effectsActive(): boolean {
    return this.descriptor().effects && this.styleHasSprites();
  }

  private buildRetro16Style(spec: SpriteStyleSpec, ramps16: RetroRamps): ActiveSpriteStyle {
    return { spec, ramps: ramps16, source: createRetro16SpriteSource(ramps16) };
  }

  private buildRetro32Style(
    desc: RenderStyleDescriptor,
    ramps16: RetroRamps,
    palettes32: RetroPaletteTable,
    size: number
  ): ActiveSpriteStyle {
    const spec = desc.sprite as SpriteStyleSpec;
    const fallback = (): ActiveSpriteStyle => this.buildRetro16Style(desc.smallSprite ?? spec, ramps16);
    const palettes16 = this.retroRampsSource;
    const seen = this.retro32CachePalettes;
    if (!seen || seen.p16 !== palettes16 || seen.p32 !== palettes32) {
      if (seen) {
        // Palettes were replaced: nothing rasterized or composed from the old ones is valid.
        this.retro32Cache?.clear();
        this.retroCanvases.clear();
        this.retroShineCanvases.clear();
        this.terrainCacheKey = '';
      }
      this.retro32PaletteErrors = findRetro32PaletteErrors(palettes32, Object.keys(palettes16 ?? {}));
      if (this.retro32PaletteErrors.length > 0) {
        console.error(RETRO32_INVALID_REPORT, this.retro32PaletteErrors.join('; '));
      }
    }
    this.retro32CachePalettes = { p16: palettes16, p32: palettes32 };
    if (this.retro32PaletteErrors.length > 0) return fallback();
    if (!this.retro32Cache || this.retro32CacheSize !== size) {
      this.retro32Cache = createRetro32SpriteCache(size);
      this.retro32CacheSize = size;
    }
    try {
      const sprites = createRetro32ThemeSprites(
        this.themeId,
        ramps16,
        palettes32,
        this.retro32Cache,
        RETRO_SHEET
      );
      if (!(RETRO_READY_RAMP in sprites.ramps32)) throw new Error(`missing ramp ${RETRO_READY_RAMP}`);
      return { spec, ramps: sprites.ramps32, source: sprites.source };
    } catch (error) {
      console.error(RETRO32_INVALID_REPORT, error instanceof Error ? error.message : String(error));
      return fallback();
    }
  }

  /** True when the active style can draw from sprites: the sheet and the palettes are both present. */
  private retroSpritesReady(): boolean {
    return this.getSpriteStyle() !== null;
  }

  /** Animation phase shared by every animated retro tile. */
  private retroPhase(): number {
    return Math.floor(this.animFrame / RETRO_PHASE_TICKS) % RETRO_PHASE_COUNT;
  }

  /** Marks `map` entry `key` as the most recently used and drops the oldest entries over `maxEntries`. */
  private touchLru(map: Map<string, HTMLCanvasElement>, key: string, canvas: HTMLCanvasElement): void {
    map.delete(key);
    map.set(key, canvas);
    if (map.size > this.getSettings().retroSpriteCacheMaxEntries) {
      const oldest = map.keys().next();
      if (!oldest.done) map.delete(oldest.value);
    }
  }

  /**
   * The canvas of a layer stack with the floor shadow of `shadowSignature` dithered on it, at the
   * tile size of the active sprite style, composed on first use. Null without a DOM.
   */
  private getRetroCanvas(layers: readonly RetroLayer[], shadowSignature: number): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const sprite = this.getSpriteStyle();
    if (!sprite) return null;
    const { spec } = sprite;
    const extent = this.getRetroExtent(spec);
    const key = [spec.id, this.themeId, retroLayersKey(layers), shadowSignature, extent.depth].join(RETRO_KEY_SEPARATOR);
    const cached = this.retroCanvases.get(key);
    if (cached) {
      // Move to the end of the map: the first key is always the least recently used.
      this.retroCanvases.delete(key);
      this.retroCanvases.set(key, cached);
      return cached;
    }
    const pixels = composeRetroLayers(layers, sprite.ramps, spec, sprite.source);
    applyRetroShadow(pixels, spec.tileSize, shadowSignature, sprite.ramps, extent.depth, extent.side, spec);
    const canvas = this.canvasFromPixels(pixels, spec.tileSize);
    if (!canvas) return null;
    this.touchLru(this.retroCanvases, key, canvas);
    return canvas;
  }

  /** A square canvas holding the RGBA pixels; null when the canvas has no 2D context. */
  private canvasFromPixels(pixels: Uint8ClampedArray, size: number): HTMLCanvasElement | null {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const cctx = canvas.getContext('2d');
    if (!cctx) return null;
    const image = cctx.createImageData(size, size);
    image.data.set(pixels);
    cctx.putImageData(image, 0, 0);
    return canvas;
  }

  /**
   * Step of the shine sweep for the current animation frame, or -1 when no shine is drawn: the
   * style has no effects, the shine is off (quality, setting), motion is reduced, or the sweep rests.
   */
  private shineStep(): number {
    if (!this.effectsActive() || this.reducedMotion || this.getSettings().retro32ShineAlpha <= 0) return -1;
    if (this.animFrame >= SHINE_SWEEP_FRAMES) return -1;
    return Math.floor((this.animFrame * SHINE_STEPS) / SHINE_SWEEP_FRAMES);
  }

  /**
   * Overlay of one shine step over a layer stack: white where the diagonal band crosses an opaque
   * pixel, so the shine never leaves the sprite's outline. Composed on first use, then cached.
   */
  private getShineCanvas(layers: readonly RetroLayer[], step: number): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const sprite = this.getSpriteStyle();
    if (!sprite) return null;
    const { spec } = sprite;
    const key = [spec.id, this.themeId, retroLayersKey(layers), 'shine', step].join(RETRO_KEY_SEPARATOR);
    const cached = this.retroShineCanvases.get(key);
    if (cached) {
      this.touchLru(this.retroShineCanvases, key, cached);
      return cached;
    }
    const size = spec.tileSize;
    const base = composeRetroLayers(layers, sprite.ramps, spec, sprite.source);
    const core = Math.max(1, Math.round(size * SHINE_CORE_HALF_WIDTH_RATIO));
    const edge = core * SHINE_EDGE_FACTOR;
    // The band centre runs along the diagonal x + y from before the first to past the last pixel.
    const travel = 2 * size + 2 * edge;
    const centre = -edge + (travel * step) / SHINE_STEPS;
    const overlay = new Uint8ClampedArray(base.length);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const o = (y * size + x) * RGBA_BYTES;
        if (base[o + RGBA_ALPHA_OFFSET] === 0) continue;
        const distance = Math.abs(x + y - centre);
        const alpha = distance <= core ? SHINE_CORE_ALPHA : distance <= edge ? SHINE_EDGE_ALPHA : 0;
        if (alpha === 0) continue;
        overlay[o] = OVERLAY_WHITE;
        overlay[o + 1] = OVERLAY_WHITE;
        overlay[o + 2] = OVERLAY_WHITE;
        overlay[o + RGBA_ALPHA_OFFSET] = alpha;
      }
    }
    const canvas = this.canvasFromPixels(overlay, size);
    if (!canvas) return null;
    this.touchLru(this.retroShineCanvases, key, canvas);
    return canvas;
  }

  /** Adds the shine sweep over a sprite already drawn on the retro scene (never on icons or the editor). */
  private drawRetroShine(
    ctx: CanvasRenderingContext2D,
    layers: readonly RetroLayer[],
    x: number,
    y: number,
    size: number
  ): void {
    if (ctx !== this.retroSceneCtx) return;
    const step = this.shineStep();
    if (step < 0) return;
    const overlay = this.getShineCanvas(layers, step);
    if (!overlay) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = this.getSettings().retro32ShineAlpha;
    ctx.drawImage(overlay, x, y, size, size);
    ctx.restore();
  }

  /**
   * Draws a composed sprite on a tile rect with smoothing off, so its pixels stay square. The retro
   * scene context has smoothing off for good; any other context gets it for this blit only.
   */
  private blitRetro(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, x: number, y: number, size: number): void {
    if (ctx === this.retroSceneCtx) {
      ctx.drawImage(canvas, x, y, size, size);
      return;
    }
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(canvas, x, y, size, size);
    ctx.restore();
  }

  private drawRetroLayers(
    ctx: CanvasRenderingContext2D,
    layers: readonly RetroLayer[],
    x: number,
    y: number,
    size: number,
    shadowSignature: number = 0,
    shine: boolean = false
  ): void {
    if (layers.length === 0) return;
    const canvas = this.getRetroCanvas(layers, shadowSignature);
    if (!canvas) return;
    this.blitRetro(ctx, canvas, x, y, size);
    if (shine) this.drawRetroShine(ctx, layers, x, y, size);
  }

  /** A relay pad, lit or dark, in the palette of the flat or the neon style. */
  private paintRelayTile(ctx: CanvasRenderingContext2D, lit: boolean, x: number, y: number, size: number, neon: boolean): void {
    const pal = this.pal();
    const ring = neon ? pal.modernTeleportRing : pal.teleportRing;
    const colours = lit
      ? { housing: ring, ring, mark: pal.teleportCore, fill: ring }
      : { housing: pal.wallTop, ring: pal.wallBase, mark: pal.wallTop, fill: pal.wallBase };
    paintRelayPad(ctx, x, y, size, lit, colours, { crisp: !neon, glow: neon ? ring : undefined });
  }

  /** A wired device (purple wall or floor, toggle switch, black button, gray pulse button) in the palette of the flat or the neon style. */
  private paintWiredTile(ctx: CanvasRenderingContext2D, tileId: string, x: number, y: number, size: number, neon: boolean): void {
    const shape = WIRED_SHAPE_OF_TILE[tileId];
    if (shape === undefined) return;
    const pal = this.pal();
    const purple = neon ? pal.modernTeleportRing : pal.teleportRing;
    const colours: WiredColours =
      shape === 'purple_wall' || shape === 'purple_floor'
        ? { fill: purple, edge: pal.wallShadow, light: pal.teleportCore, accent: shape === 'purple_wall' ? pal.teleportCore : purple, lit: pal.yellow }
        : shape === 'gray_button'
          ? { fill: pal.gray, edge: pal.wallShadow, light: pal.floorHighlight, accent: pal.orange, lit: pal.yellow }
          : { fill: pal.modernButtonBase, edge: pal.wallBase, light: pal.gravelBase, accent: pal.gravelBase, lit: pal.yellow };
    paintWiredDevice(ctx, shape, x, y, size, colours, { crisp: !neon, glow: neon ? pal.yellow : undefined });
  }

  /** The wired mark of a cell a signal link ends on, in the palette of the active style. */
  public drawWiredMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
    const pal = this.pal();
    paintWiredMark(ctx, x, y, size, { body: pal.linkSignal, edge: pal.wallShadow });
  }

  /**
   * The fuse of every lit charge in view: a ring that empties as the fuse burns, and a blink of the whole cell once
   * the fuse is short. Driven by the engine tick, so a paused or undone game shows the same fuse.
   */
  private paintChargeFuses(
    ctx: CanvasRenderingContext2D,
    charges: readonly LitCharge[],
    tick: number,
    cell: (x: number, y: number) => { px: number; py: number } | null,
    unit: number,
    drawSize: number,
    cc2Engine: boolean
  ): void {
    const timing = ConfigRegistry.getGame().timing;
    const spark = this.pal().bombSpark;
    for (const charge of charges) {
      const at = cell(charge.x, charge.y);
      if (at === null) continue;
      const fuseTicks = Math.max(1, charge.dynamite === true ? effectiveDynamiteFuseTicks(timing.dynamiteFuseTicks, cc2Engine) : timing.chargeFuseTicks);
      // A dynamite whose player has not left yet has not started to burn: its ring stays full and quiet.
      const left = charge.awaitingDeparture === true ? fuseTicks : Math.max(0, charge.detonateTick - tick);
      const fraction = Math.min(1, left / fuseTicks);
      ctx.save();
      if (charge.awaitingDeparture !== true && fraction <= CHARGE_FUSE_RING.warnFraction && Math.floor(left / CHARGE_FUSE_RING.blinkTicks) % 2 === 0) {
        ctx.globalAlpha = CHARGE_FUSE_RING.flashAlpha;
        ctx.fillStyle = spark;
        ctx.fillRect(at.px, at.py, drawSize, drawSize);
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = spark;
      ctx.lineWidth = Math.max(1, unit * CHARGE_FUSE_RING.widthTile);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(at.px + unit / 2, at.py + unit / 2, unit * CHARGE_FUSE_RING.radius, CHARGE_FUSE_RING_START, CHARGE_FUSE_RING_START + FULL_TURN * fraction);
      ctx.stroke();
      ctx.restore();
    }
  }

  /** The ripple a block leaves where it sank in water, or the blast ring where a bomb destroyed it (CC2 engine): a ring that widens and fades while it bars the player. */
  private paintBlockSplashes(
    ctx: CanvasRenderingContext2D,
    splashes: readonly BlockSplash[],
    cell: (x: number, y: number) => { px: number; py: number } | null,
    unit: number
  ): void {
    const pal = this.pal();
    for (const splash of splashes) {
      // A bomb's blast rings in the explosion colour of the style, the water's splash in the splash colour.
      const colour = splash.kind === 'explosion' ? pal.fxExplosion : pal.fxSplash;
      const at = cell(splash.x, splash.y);
      if (at === null) continue;
      const age = 1 - splash.left;
      ctx.save();
      ctx.globalAlpha = BLOCK_SPLASH_RING.alpha * splash.left;
      ctx.strokeStyle = colour;
      ctx.lineWidth = Math.max(1, unit * BLOCK_SPLASH_RING.widthTile);
      ctx.beginPath();
      ctx.arc(at.px + unit / 2, at.py + unit / 2, unit * (BLOCK_SPLASH_RING.startRadius + BLOCK_SPLASH_RING.growRadius * age), 0, FULL_TURN);
      ctx.stroke();
      ctx.restore();
    }
  }

  /** Dashed outline that marks a hidden wall to a player who can see it: in the editor, or holding the eye boots. */
  private paintHiddenWallMarker(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, size: number): void {
    ctx.strokeStyle = color;
    ctx.setLineDash([HIDDEN_WALL_DASH_PX, HIDDEN_WALL_DASH_PX]);
    ctx.strokeRect(x + HIDDEN_WALL_INSET_PX, y + HIDDEN_WALL_INSET_PX, size - 2 * HIDDEN_WALL_INSET_PX, size - 2 * HIDDEN_WALL_INSET_PX);
    ctx.setLineDash([]);
  }

  /** A tile from sprites: floor, wall, door... stacked from layers, with its floor shadow dithered on. */
  private drawRetroSpriteTile(
    ctx: CanvasRenderingContext2D,
    tileId: string,
    x: number,
    y: number,
    size: number,
    isEditor: boolean,
    isClosedTrap: boolean,
    pass: TilePass,
    neighbours: Readonly<TileNeighbours>
  ): void {
    const layers = retroTileLayers({
      tileId,
      def: ConfigRegistry.getTile(tileId),
      resolve: this.resolveTile,
      pass,
      hash: neighbours.hash,
      wallMask: neighbours.wallMask,
      floorDetailEvery: this.getSettings().floorDetailEvery,
      isEditor,
      revealHiddenWalls: this.frameRevealsHiddenWalls,
      isClosedTrap,
      powered: this.isSignalPowered(neighbours),
      counterCount: this.counterCountAt(neighbours),
      phase: this.retroPhase(),
      reducedMotion: this.reducedMotion
    });
    const shadow =
      !this.descriptor().floorShadows || this.shadowCasterTiles.has(tileId) ? 0 : retroShadowSignature(neighbours.shadowMask);
    this.drawRetroLayers(ctx, layers, x, y, size, shadow);
  }

  /**
   * Corner radii of a wall cell, in canvas order (top-left, top-right, bottom-right,
   * bottom-left): only corners where both sides face open floor are rounded.
   */
  private wallCornerRadii(wallMask: number, radius: number): [number, number, number, number] {
    const openN = !(wallMask & NEIGHBOUR.N);
    const openE = !(wallMask & NEIGHBOUR.E);
    const openS = !(wallMask & NEIGHBOUR.S);
    const openW = !(wallMask & NEIGHBOUR.W);
    return [
      openN && openW ? radius : 0,
      openN && openE ? radius : 0,
      openS && openE ? radius : 0,
      openS && openW ? radius : 0
    ];
  }

  /**
   * Draws one cell of a wall mass seen from above and slightly south: a lit band runs
   * along every edge that faces open floor, the interior of the mass stays darker, and
   * a front face shows under the cells that have open floor south of them.
   */
  private drawModernWall(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    neighbours: Readonly<TileNeighbours>,
    theme: ThemePalette
  ): void {
    const pal = this.pal();
    const settings = this.getSettings();
    const mask = neighbours.wallMask;
    const openS = !(mask & NEIGHBOUR.S);
    const front = openS ? Math.round(size * settings.wallFrontDepthTile) : 0;
    const topHeight = size - front;
    const band = Math.max(1, Math.round(size * settings.wallPanelInsetTile));
    const rim = Math.max(1, Math.round(size * settings.wallRimWidthTile));
    const radii = this.wallCornerRadii(mask, size * settings.wallCornerRadiusTile);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, radii);
    ctx.clip();

    // Front face, then the lit top band over the whole top face.
    if (front > 0) {
      ctx.fillStyle = theme.wallBottom;
      ctx.fillRect(x, y + topHeight, size, front);
      ctx.fillStyle = pal.modernWallFrontShade;
      ctx.fillRect(x, y + topHeight + rim, size, front - rim);
    }
    ctx.fillStyle = theme.wallTop;
    ctx.fillRect(x, y, size, topHeight);

    // Dark interior: inset from open edges only, so it flows into joined neighbours.
    const inN = mask & NEIGHBOUR.N ? 0 : band;
    const inE = mask & NEIGHBOUR.E ? 0 : band;
    const inS = openS ? band : 0;
    const inW = mask & NEIGHBOUR.W ? 0 : band;
    ctx.fillStyle = theme.wallBottom;
    ctx.fillRect(x + inW, y + inN, size - inW - inE, topHeight - inN - inS);

    // Concave corners: both sides joined but the diagonal open, the lit band turns the corner.
    ctx.fillStyle = theme.wallTop;
    if (hasAll(mask, NEIGHBOUR.N | NEIGHBOUR.W) && !(mask & NEIGHBOUR.NW)) ctx.fillRect(x, y, band, band);
    if (hasAll(mask, NEIGHBOUR.N | NEIGHBOUR.E) && !(mask & NEIGHBOUR.NE)) ctx.fillRect(x + size - band, y, band, band);
    if (!openS) {
      if (hasAll(mask, NEIGHBOUR.W) && !(mask & NEIGHBOUR.SW)) ctx.fillRect(x, y + size - band, band, band);
      if (hasAll(mask, NEIGHBOUR.E) && !(mask & NEIGHBOUR.SE)) ctx.fillRect(x + size - band, y + size - band, band, band);
    }

    // Sheen on the lit band, and an engraved panel on some interior cells.
    if (inN > 0) {
      ctx.fillStyle = pal.modernWallTopShine;
      ctx.fillRect(x, y, size, Math.min(topHeight, band));
    }
    if (mask === 0xff && neighbours.hash % WALL_PANEL_EVERY === 0) {
      ctx.strokeStyle = pal.modernFloorDetailDark;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + band + 0.5, y + band + 0.5, size - band * 2 - 1, size - band * 2 - 1);
      ctx.strokeStyle = pal.modernFloorDetail;
      ctx.strokeRect(x + band + 1.5, y + band + 1.5, size - band * 2 - 1, size - band * 2 - 1);
    }

    // Lit rim along the open edges of the top face.
    ctx.fillStyle = theme.wallBevel;
    ctx.globalAlpha = WALL_RIM_ALPHA;
    if (!(mask & NEIGHBOUR.N)) ctx.fillRect(x, y, size, rim);
    if (!(mask & NEIGHBOUR.W)) ctx.fillRect(x, y, rim, topHeight);
    if (!(mask & NEIGHBOUR.E)) ctx.fillRect(x + size - rim, y, rim, topHeight);
    if (openS) ctx.fillRect(x, y + topHeight - rim, size, rim);
    ctx.restore();
  }

  /** Retro counterpart of drawModernWall, with flat colours and a brick front face. */
  private drawRetroWall(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, mask: number): void {
    const pal = this.pal();
    const settings = this.getSettings();
    const openS = !(mask & NEIGHBOUR.S);
    const front = openS ? Math.round(size * settings.wallFrontDepthTile) : 0;
    const topHeight = size - front;
    const band = Math.max(1, Math.round(size * settings.wallRimWidthTile));
    const dot = this.retroDot(size);

    ctx.fillStyle = pal.wallTop;
    ctx.fillRect(x, y, size, topHeight);
    const inN = mask & NEIGHBOUR.N ? 0 : band;
    const inE = mask & NEIGHBOUR.E ? 0 : band;
    const inW = mask & NEIGHBOUR.W ? 0 : band;
    ctx.fillStyle = pal.wallBase;
    ctx.fillRect(x + inW, y + inN, size - inW - inE, topHeight - inN);

    // Two brick courses per cell, joints offset by half a brick, so the bond runs across cells.
    const course = Math.max(dot, Math.round(size * RETRO_BRICK_SPAN_TILE));
    const half = Math.floor(course / 2);
    ctx.fillStyle = pal.wallShadow;
    for (let row = 0; row * course < topHeight; row++) {
      const top = row * course;
      if (top > 0) ctx.fillRect(x + inW, y + top, size - inW - inE, dot);
      const joint = row % 2 === 0 ? half : 0;
      const bottom = Math.min(topHeight, top + course);
      for (let jx = joint; jx < size; jx += course) {
        if (jx >= inW && jx < size - inE) ctx.fillRect(x + jx, y + Math.max(top, inN), dot, bottom - Math.max(top, inN));
      }
    }

    if (front > 0) {
      ctx.fillStyle = pal.wallShadow;
      ctx.fillRect(x, y + topHeight, size, front);
      ctx.fillStyle = pal.wallBase;
      const joint = Math.max(1, Math.round(size * RETRO_BRICK_SPAN_TILE));
      for (let bx = Math.floor(joint / 2); bx < size; bx += joint) {
        ctx.fillRect(x + bx, y + topHeight + dot, dot, front - dot * 2);
      }
    }

    ctx.fillStyle = pal.floorHighlight;
    if (!(mask & NEIGHBOUR.N)) ctx.fillRect(x, y, size, dot);
    if (!(mask & NEIGHBOUR.W)) ctx.fillRect(x, y, dot, topHeight);
  }

  /** Size of one retro "pixel" at this tile size. */
  private retroDot(size: number): number {
    return Math.max(1, Math.round(size / RETRO_DITHER_DIVISOR));
  }

  /** Dithered shadow thrown by casters north and west of a cell. */
  private drawRetroFloorShadow(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, mask: number): void {
    if (!(mask & (NEIGHBOUR.N | NEIGHBOUR.W | NEIGHBOUR.NW))) return;
    const pal = this.pal();
    const dot = this.retroDot(size);
    const depth = Math.round(size * this.getSettings().floorShadowDepthTile);
    const side = Math.round(depth * SIDE_SHADOW_RATIO);
    const pattern = this.getDitherPattern(ctx, dot, pal.floorBorder);
    if (!pattern) return;
    ctx.fillStyle = pattern;
    const northRows = mask & NEIGHBOUR.N ? depth : 0;
    if (northRows > 0) ctx.fillRect(x, y, size, northRows);
    if (mask & NEIGHBOUR.W) {
      ctx.fillRect(x, y + northRows, side, size - northRows);
    } else if (mask & NEIGHBOUR.NW && northRows === 0) {
      ctx.fillRect(x, y, side, depth);
    }
  }

  /** Checkerboard of `dot`-sized squares, anchored on the canvas origin, cached per size and colour. */
  private getDitherPattern(ctx: CanvasRenderingContext2D, dot: number, color: string): CanvasPattern | null {
    const key = `${dot}|${color}`;
    const cached = this.ditherPatterns.get(key);
    if (cached) return cached;
    if (typeof document === 'undefined') return null;
    const tile = document.createElement('canvas');
    tile.width = dot * 2;
    tile.height = dot * 2;
    const tctx = tile.getContext('2d');
    if (!tctx) return null;
    tctx.fillStyle = color;
    tctx.fillRect(0, 0, dot, dot);
    tctx.fillRect(dot, dot, dot, dot);
    const pattern = ctx.createPattern(tile, 'repeat');
    if (pattern) this.ditherPatterns.set(key, pattern);
    return pattern;
  }

  /** Sparse dark specks on some retro floor cells. */
  private drawRetroFloorDetail(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, hash: number): void {
    if (hash % this.getSettings().floorDetailEvery !== 0) return;
    const pal = this.pal();
    const dot = this.retroDot(size);
    ctx.fillStyle = pal.floorBorder;
    const kind = (hash >>> FLOOR_DETAIL_KIND_SHIFT) % FLOOR_DETAIL_KINDS;
    const cx = x + Math.floor(size / 2);
    const cy = y + Math.floor(size / 2);
    if (kind === 0) {
      ctx.fillRect(x + dot * 2, cy, size - dot * 4, dot);
    } else if (kind === 1) {
      for (let i = 0; i < FLOOR_VENT_SLATS; i++) {
        ctx.fillRect(cx - dot * 3, cy - dot * 3 + i * dot * 2, dot * 6, dot);
      }
    } else {
      ctx.fillRect(cx - dot * 2, cy + dot, dot, dot);
      ctx.fillRect(cx + dot, cy - dot, dot, dot);
      ctx.fillRect(cx + dot * 3, cy + dot * 2, dot, dot);
    }
  }

  /** Retro parts that change with the engine tick phase. */
  private drawRetroAnimatedOverlay(
    ctx: CanvasRenderingContext2D,
    tileId: string,
    x: number,
    y: number,
    size: number
  ): void {
    const pal = this.pal();
    const phase = Math.floor(this.animFrame / RETRO_PHASE_TICKS) % RETRO_PHASE_COUNT;

    switch (tileId) {
      case 'water': {
        ctx.fillStyle = pal.waterWave;
        const waveOffset = (phase * 3) % 8;
        for (let row = 0; row < 3; row++) {
          const wy = y + Math.floor(size * (0.22 + row * 0.28));
          ctx.fillRect(x + 4 + waveOffset, wy, Math.floor(size * 0.35), 2);
          ctx.fillRect(x + Math.floor(size * 0.55) - waveOffset, wy + 2, Math.floor(size * 0.3), 2);
        }
        break;
      }

      case 'fire':
      case 'flame_jet_on': {
        ctx.fillStyle = pal.fireMid;
        const flicker = (phase % 2) * 2;
        ctx.beginPath();
        ctx.moveTo(x + size * 0.15, y + size * 0.88);
        ctx.lineTo(x + size * 0.32, y + size * 0.25 + flicker);
        ctx.lineTo(x + size * 0.5, y + size * 0.65);
        ctx.lineTo(x + size * 0.68, y + size * 0.18 - flicker);
        ctx.lineTo(x + size * 0.85, y + size * 0.88);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = pal.fireTip;
        ctx.fillRect(x + size * 0.3, y + size * 0.45 + flicker, size * 0.14, size * 0.3);
        ctx.fillRect(x + size * 0.58, y + size * 0.38 - flicker, size * 0.14, size * 0.35);
        break;
      }

      case 'exit': {
        const pulse = phase % 2 === 0 ? pal.exitBase : pal.exitPulse;
        ctx.fillStyle = pulse;
        ctx.fillRect(x + 2, y + 2, size - 4, size - 4);
        ctx.fillStyle = pal.exitCore;
        ctx.fillRect(x + size * 0.22, y + size * 0.22, size * 0.56, size * 0.56);
        ctx.fillStyle = pulse;
        ctx.fillRect(x + size * 0.36, y + size * 0.36, size * 0.28, size * 0.28);
        break;
      }

      case 'teleport':
      case 'teleport_red':
      case 'teleport_blue':
      case 'teleport_yellow':
      case 'teleport_green': {
        ctx.fillStyle = pal.teleportCore;
        ctx.beginPath();
        ctx.arc(x + size / 2, y + size / 2, size * (0.14 + (phase % 2) * 0.04), 0, FULL_TURN);
        ctx.fill();
        break;
      }
    }
  }

  private drawModernTile(
    ctx: CanvasRenderingContext2D,
    tileId: string,
    x: number,
    y: number,
    size: number,
    isClosedTrap: boolean,
    theme: ThemePalette,
    pass: TilePass,
    neighbours: Readonly<TileNeighbours>
  ): void {
    if (pass === 'animated') {
      if (MODERN_ANIMATED_TILES.has(tileId)) this.drawModernAnimatedOverlay(ctx, tileId, x, y, size, neighbours.hash);
      return;
    }

    const pal = this.pal();
    const glow = this.getSettings().glowBlurPx;

    // Modern sleek biome-themed floor with subtle gradient
    const floorGrad = this.gradient(ctx.createLinearGradient(x, y, x + size, y + size));
    floorGrad.addColorStop(0, theme.floorTop);
    floorGrad.addColorStop(1, theme.floorBottom);
    ctx.fillStyle = floorGrad;
    ctx.fillRect(x, y, size, size);

    ctx.strokeStyle = theme.floorGrid;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);

    // Subtle corner tech rivets on floor
    const rivet = Math.max(1, size * FLOOR_RIVET_SIZE_TILE);
    const inset = size * FLOOR_RIVET_INSET_TILE;
    ctx.fillStyle = pal.modernFloorRivet;
    ctx.fillRect(x + inset, y + inset, rivet, rivet);
    ctx.fillRect(x + size - inset - rivet, y + size - inset - rivet, rivet, rivet);

    switch (tileId) {
      case 'floor':
      case 'invisible_wall':
      case 'appearing_wall':
        // Hidden walls get the same details as plain floor, so they give nothing away.
        this.drawModernFloorDetail(ctx, x, y, size, neighbours.hash);
        if (this.frameRevealsHiddenWalls && HIDDEN_WALL_TILES.has(tileId)) {
          ctx.save();
          ctx.lineWidth = HIDDEN_WALL_LINE_PX_MODERN;
          this.paintHiddenWallMarker(ctx, tileId === APPEARING_WALL_TILE ? pal.yellow : theme.accentGlow, x, y, size);
          ctx.restore();
        }
        break;

      case 'wall':
        this.drawModernWall(ctx, x, y, size, neighbours, theme);
        break;

      case 'recessed_wall': {
        ctx.fillStyle = pal.modernRecessedFill;
        this.roundRect(ctx, x + 5, y + 5, size - 10, size - 10, 4);
        ctx.fill();
        ctx.strokeStyle = pal.modernWallAccent;
        ctx.lineWidth = 1.2;
        ctx.stroke();
        break;
      }

      case 'blue_wall_real':
      case 'blue_wall_fake': {
        const bGrad = this.gradient(ctx.createLinearGradient(x, y, x + size, y + size));
        bGrad.addColorStop(0, pal.modernBlueWallTop);
        bGrad.addColorStop(1, pal.modernBlueWallBottom);
        ctx.fillStyle = bGrad;
        this.roundRect(ctx, x + 2, y + 2, size - 4, size - 4, 5);
        ctx.fill();
        ctx.strokeStyle = pal.modernBlueWallEdge;
        ctx.lineWidth = 1.5;
        this.roundRect(ctx, x + 5, y + 5, size - 10, size - 10, 3);
        ctx.stroke();
        break;
      }

      default: {
        // Any thin panel combination: one neon bar per blocked edge, read from tiles.json.
        const tile = ConfigRegistry.getTile(tileId);
        this.paintNeonPanelBars(ctx, tile.blockedEdges || [], x, y, size);
        if (tile.swivelTurns) {
          this.paintSwivelPivot(ctx, tile.blockedEdges || [], x, y, size, THIN_BAR_MIN_PX_NEON, this.pal().yellow);
        }
        break;
      }

      case 'dirt': {
        const dGrad = this.gradient(ctx.createRadialGradient(
          x + size / 2,
          y + size / 2,
          size * 0.1,
          x + size / 2,
          y + size / 2,
          size * 0.7
        ));
        dGrad.addColorStop(0, pal.modernDirtCenter);
        dGrad.addColorStop(1, pal.modernDirtEdge);
        ctx.fillStyle = dGrad;
        this.roundRect(ctx, x + 2, y + 2, size - 4, size - 4, 4);
        ctx.fill();
        break;
      }

      case 'gravel': {
        ctx.fillStyle = pal.modernGravelBase;
        this.roundRect(ctx, x + 2, y + 2, size - 4, size - 4, 4);
        ctx.fill();
        ctx.fillStyle = pal.modernGravelStone;
        for (let i = 0; i < 5; i++) {
          const gx = x + ((i * 17 + 7) % (size - 12)) + 5;
          const gy = y + ((i * 23 + 9) % (size - 12)) + 5;
          ctx.beginPath();
          ctx.arc(gx, gy, 2.5, 0, FULL_TURN);
          ctx.fill();
        }
        break;
      }

      case 'water': {
        const wGrad = this.gradient(ctx.createLinearGradient(x, y, x + size, y + size));
        wGrad.addColorStop(0, pal.modernWaterTop);
        wGrad.addColorStop(1, pal.modernWaterBottom);
        ctx.fillStyle = wGrad;
        ctx.fillRect(x, y, size, size);
        break;
      }

      case 'fire':
      case 'flame_jet_on': {
        const fGrad = this.gradient(ctx.createRadialGradient(
          x + size / 2,
          y + size * 0.65,
          2,
          x + size / 2,
          y + size / 2,
          size * 0.65
        ));
        fGrad.addColorStop(0, pal.modernFireCore);
        fGrad.addColorStop(0.55, pal.modernFireMid);
        fGrad.addColorStop(1, pal.modernFireEdge);
        ctx.fillStyle = fGrad;
        ctx.fillRect(x, y, size, size);
        if (tileId === 'flame_jet_on') drawFlameJetNozzle(this.art, ctx, x, y, size, true);
        break;
      }

      case 'slime': {
        const sGrad = ctx.createLinearGradient(x, y, x + size, y + size);
        sGrad.addColorStop(0, pal.modernSlimeTop);
        sGrad.addColorStop(1, pal.modernSlimeBottom);
        ctx.fillStyle = sGrad;
        ctx.fillRect(x, y, size, size);
        ctx.fillStyle = pal.modernSlimeGlow;
        ctx.beginPath();
        ctx.arc(x + size * 0.36, y + size * 0.38, size * 0.15, 0, FULL_TURN);
        ctx.arc(x + size * 0.66, y + size * 0.64, size * 0.12, 0, FULL_TURN);
        ctx.fill();
        break;
      }

      case 'flame_jet_off': {
        this.drawModernFloorDetail(ctx, x, y, size, neighbours.hash);
        drawFlameJetNozzle(this.art, ctx, x, y, size, true);
        break;
      }

      case 'turtle': {
        const tGrad = this.gradient(ctx.createLinearGradient(x, y, x + size, y + size));
        tGrad.addColorStop(0, pal.modernWaterTop);
        tGrad.addColorStop(1, pal.modernWaterBottom);
        ctx.fillStyle = tGrad;
        ctx.fillRect(x, y, size, size);
        drawTurtle(this.art, ctx, x, y, size, true);
        break;
      }

      case 'ice':
      case 'ice_nw':
      case 'ice_ne':
      case 'ice_sw':
      case 'ice_se': {
        const iGrad = this.gradient(ctx.createLinearGradient(x, y, x + size, y + size));
        iGrad.addColorStop(0, pal.modernIceTop);
        iGrad.addColorStop(0.5, pal.modernIceMid);
        iGrad.addColorStop(1, pal.modernIceBottom);
        const bend = this.iceBend(tileId);
        if (bend) {
          this.drawIceBend(ctx, bend, x, y, size, 0, {
            wall: pal.modernIceCornerWall,
            fill: iGrad,
            band: pal.modernIceBendBand,
            streak: pal.modernIceStreak,
            rim: pal.modernIceBendRim || pal.modernIceStreak
          });
          break;
        }
        ctx.fillStyle = iGrad;
        ctx.fillRect(x, y, size, size);

        // Glossy diagonal specular streak
        ctx.strokeStyle = pal.modernIceStreak;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x + size * 0.18, y + size * 0.78);
        ctx.lineTo(x + size * 0.78, y + size * 0.18);
        ctx.stroke();
        break;
      }

      case 'force_n':
      case 'force_e':
      case 'force_s':
      case 'force_w':
      case 'force_random':
      case 'force_cycle': {
        ctx.fillStyle = pal.modernForceBg;
        ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
        break;
      }

      case 'socket': {
        ctx.fillStyle = pal.modernSocketBase;
        this.roundRect(ctx, x + 3, y + 3, size - 6, size - 6, 6);
        ctx.fill();
        ctx.save();
        ctx.strokeStyle = pal.modernSocketRing;
        ctx.shadowColor = pal.modernSocketRing;
        ctx.shadowBlur = glow.medium;
        ctx.lineWidth = 2.5;
        this.roundRect(ctx, x + size * 0.24, y + size * 0.24, size * 0.52, size * 0.52, 4);
        ctx.stroke();
        ctx.restore();
        break;
      }

      case 'exit':
      case 'teleport':
      case 'teleport_red':
      case 'teleport_blue':
      case 'teleport_yellow':
      case 'teleport_green':
        // Fully animated, drawn by drawModernAnimatedOverlay.
        break;

      case 'pocket_gate_pad':
        paintPocketPad(ctx, x, y, size, pal.modernTeleportRing, pal.teleportCore, glow.medium);
        break;

      case 'relay_pad_lit':
      case 'relay_pad_dark':
        this.paintRelayTile(ctx, tileId === 'relay_pad_lit', x, y, size, true);
        break;

      case 'hint': {
        ctx.save();
        ctx.fillStyle = pal.modernHintFill;
        this.roundRect(ctx, x + 5, y + 5, size - 10, size - 10, 6);
        ctx.fill();
        ctx.strokeStyle = pal.modernHintRing;
        ctx.shadowColor = pal.modernHintRing;
        ctx.shadowBlur = glow.medium;
        ctx.lineWidth = 2;
        ctx.stroke();
        drawHintGlyph(ctx, x, y, size, 0.52, this.getSettings().hintFontModern, pal.hintGlyph);
        ctx.restore();
        break;
      }

      case 'thief': {
        ctx.fillStyle = pal.thiefCloak;
        this.roundRect(ctx, x + size * 0.18, y + size * 0.16, size * 0.64, size * 0.68, 8);
        ctx.fill();
        ctx.fillStyle = pal.thiefMask;
        ctx.fillRect(x + size * 0.26, y + size * 0.34, size * 0.48, size * 0.14);
        break;
      }

      case 'thief_keys': {
        ctx.fillStyle = pal.thiefKeysCloak;
        this.roundRect(ctx, x + size * 0.18, y + size * 0.16, size * 0.64, size * 0.68, 8);
        ctx.fill();
        ctx.fillStyle = pal.thiefMask;
        ctx.fillRect(x + size * 0.26, y + size * 0.34, size * 0.48, size * 0.14);
        ctx.save();
        ctx.shadowColor = pal.yellow;
        ctx.shadowBlur = glow.soft;
        drawKeyGlyph(ctx, x, y, size, pal.yellow);
        ctx.restore();
        break;
      }

      case 'forbid_key_red':
      case 'forbid_key_blue':
      case 'forbid_key_yellow':
      case 'forbid_key_green':
      case 'forbid_boots_ice':
      case 'forbid_boots_water':
      case 'forbid_boots_fire':
      case 'forbid_boots_force': {
        this.drawModernFloorDetail(ctx, x, y, size, neighbours.hash);
        drawForbiddenItem(this.art, ctx, tileId, x, y, size, true);
        break;
      }

      case 'door_red':
      case 'door_blue':
      case 'door_yellow':
      case 'door_green': {
        const def = ConfigRegistry.getTile(tileId);
        const cKey = def.colorKey || DEFAULT_COLOR_KEY;
        const color = pal[cKey] || pal[DEFAULT_COLOR_KEY];
        ctx.fillStyle = pal.modernDoorFrame;
        this.roundRect(ctx, x + 2, y + 2, size - 4, size - 4, 6);
        ctx.fill();

        ctx.save();
        ctx.fillStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = glow.medium;
        this.roundRect(ctx, x + 5, y + 5, size - 10, size - 10, 4);
        ctx.fill();
        ctx.restore();

        this.drawColorGlyph(ctx, cKey, x + size / 2, y + size * 0.44, size * 0.15, pal.modernDoorFrame);
        ctx.fillStyle = pal.modernDoorFrame;
        ctx.fillRect(x + size * 0.46, y + size * 0.56, size * 0.08, size * 0.16);
        break;
      }

      case 'button_green':
      case 'button_blue':
      case 'button_brown':
      case 'button_red':
      case 'button_gray':
      case 'button_orange': {
        const c = buttonColor(this.art, tileId);
        ctx.fillStyle = pal.modernButtonBase;
        ctx.beginPath();
        ctx.arc(x + size / 2, y + size / 2, size * 0.3, 0, FULL_TURN);
        ctx.fill();

        ctx.save();
        ctx.fillStyle = c;
        ctx.shadowColor = c;
        ctx.shadowBlur = glow.medium;
        ctx.beginPath();
        ctx.arc(x + size / 2, y + size / 2, size * 0.21, 0, FULL_TURN);
        ctx.fill();
        ctx.restore();
        drawButtonGlyph(this.art, ctx, tileId, x, y, size);
        break;
      }

      case 'block_target': {
        const ink = pal[BLOCK_TARGET_COLOR_KEY];
        const ring = size * BLOCK_TARGET_MARK.ringInset;
        ctx.save();
        ctx.strokeStyle = ink;
        ctx.fillStyle = ink;
        ctx.shadowColor = ink;
        ctx.shadowBlur = glow.soft;
        ctx.lineWidth = Math.max(1, size * BLOCK_TARGET_MARK.ringWidth);
        this.roundRect(ctx, x + ring, y + ring, size - ring * 2, size - ring * 2, size * BLOCK_RADIUS_TILE);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x + size / 2, y + size / 2, size * BLOCK_TARGET_MARK.dotRadius, 0, FULL_TURN);
        ctx.fill();
        ctx.restore();
        break;
      }

      case 'toggle_wall_closed': {
        ctx.fillStyle = pal.modernToggleBase;
        this.roundRect(ctx, x + 3, y + 3, size - 6, size - 6, 5);
        ctx.fill();
        ctx.save();
        ctx.strokeStyle = pal.modernToggleRing;
        ctx.shadowColor = pal.modernToggleRing;
        ctx.shadowBlur = glow.soft;
        ctx.lineWidth = 2.5;
        this.roundRect(ctx, x + 5, y + 5, size - 10, size - 10, 4);
        ctx.stroke();
        ctx.restore();
        break;
      }

      case 'toggle_wall_open': {
        ctx.strokeStyle = pal.modernToggleOpen;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        this.roundRect(ctx, x + 5, y + 5, size - 10, size - 10, 4);
        ctx.stroke();
        ctx.setLineDash([]);
        break;
      }

      case 'trap': {
        ctx.strokeStyle = pal.modernTrapRing;
        ctx.lineWidth = 2;
        this.roundRect(ctx, x + 5, y + 5, size - 10, size - 10, 4);
        ctx.stroke();
        if (isClosedTrap) {
          ctx.fillStyle = pal.modernTrapClosed;
          this.roundRect(ctx, x + 7, y + 7, size - 14, size - 14, 3);
          ctx.fill();
        }
        break;
      }

      case 'laser_emitter_n':
      case 'laser_emitter_e':
      case 'laser_emitter_s':
      case 'laser_emitter_w':
      case 'laser_receiver_red':
      case 'laser_receiver_blue':
      case 'laser_gate_red_closed':
      case 'laser_gate_red_open':
      case 'laser_gate_blue_closed':
      case 'laser_gate_blue_open':
        paintLaserTile(this.art, ctx, tileId, x, y, size, true);
        break;

      case 'signal_plate':
      case 'signal_button':
      case 'signal_gate_and':
      case 'signal_gate_or':
      case 'signal_gate_not':
      case 'signal_gate_xor':
      case 'signal_latch_off':
      case 'signal_latch_on':
      case 'signal_gate_nand':
      case 'signal_gate_dlatch':
      case 'signal_wire_floor':
      case 'signal_counter_0':
      case 'signal_counter_1':
      case 'signal_counter_2':
      case 'signal_counter_3':
      case 'signal_counter_4':
      case 'signal_counter_5':
      case 'signal_counter_6':
      case 'signal_counter_7':
      case 'signal_counter_8':
      case 'signal_counter_9':
        this.paintSignalDevice(ctx, tileId, x, y, size, neighbours, true);
        break;

      case 'purple_wall':
      case 'purple_floor':
      case 'toggle_switch_off':
      case 'toggle_switch_on':
      case 'black_button':
      case 'button_gray_area':
        this.paintWiredTile(ctx, tileId, x, y, size, true);
        break;

      case 'transmogrifier':
        this.paintTransmogrifier(ctx, x, y, size, true);
        break;

      case 'turn_plate_cw':
        this.paintTurnPlate(ctx, x, y, size, true, true);
        break;

      case 'turn_plate_ccw':
        this.paintTurnPlate(ctx, x, y, size, true, false);
        break;

      case 'clone_machine': {
        ctx.fillStyle = pal.modernClonerBase;
        this.roundRect(ctx, x + 3, y + 3, size - 6, size - 6, 5);
        ctx.fill();
        ctx.strokeStyle = pal.modernClonerRing;
        ctx.lineWidth = 2;
        this.roundRect(ctx, x + 5, y + 5, size - 10, size - 10, 4);
        ctx.stroke();
        break;
      }
    }

    if (!this.shadowCasterTiles.has(tileId)) {
      this.drawModernFloorShadow(ctx, x, y, size, neighbours.shadowMask);
    }

    if (pass === 'all' && MODERN_ANIMATED_TILES.has(tileId)) {
      this.drawModernAnimatedOverlay(ctx, tileId, x, y, size, neighbours.hash);
    }
  }

  /**
   * Wraps a gradient so a Retro HD style cuts it into flat colour bands: the colour stops are held
   * back until the closing one (offset 1) arrives, then replaced by the hard-edged bands. Any other
   * style gets the gradient as it is.
   */
  private gradient(grad: CanvasGradient): CanvasGradient {
    const bands = this.descriptor().finish?.gradientBands ?? 0;
    if (bands < MIN_GRADIENT_BANDS) return grad;
    const held: GradientStop[] = [];
    const addStop = grad.addColorStop;
    grad.addColorStop = (offset: number, colour: string): void => {
      held.push({ offset, colour });
      if (offset < GRADIENT_END_OFFSET) return;
      for (const stop of bandStops(held, bands)) addStop.call(grad, stop.offset, stop.colour);
      held.length = 0;
    };
    return grad;
  }

  /** Soft shadow thrown by casters north and west of a cell, fading away from them. */
  private drawModernFloorShadow(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, mask: number): void {
    if (!this.descriptor().floorShadows) return;
    if (!(mask & (NEIGHBOUR.N | NEIGHBOUR.W | NEIGHBOUR.NW))) return;
    const parts: ShadowPart[] = [];
    if (mask & NEIGHBOUR.N) parts.push('north');
    if (mask & NEIGHBOUR.W) parts.push('west');
    else if (mask & NEIGHBOUR.NW && !(mask & NEIGHBOUR.N)) parts.push('corner');
    for (const part of parts) {
      const sprite = this.getSprite(`shadow|${this.style}|${part}|${size}`, size, size, 0, (sctx) =>
        this.paintFloorShadow(sctx, part, size)
      );
      if (sprite) ctx.drawImage(sprite, x, y);
      else this.paintFloorShadow(ctx, part, size, x, y);
    }
  }

  /** One part of a floor shadow, as a gradient fading away from the caster. */
  private paintFloorShadow(ctx: CanvasRenderingContext2D, part: ShadowPart, size: number, x = 0, y = 0): void {
    const pal = this.pal();
    const depth = size * this.getSettings().floorShadowDepthTile;
    const side = depth * SIDE_SHADOW_RATIO;
    let grad: CanvasGradient;
    if (part === 'north') {
      grad = this.gradient(ctx.createLinearGradient(0, y, 0, y + depth));
    } else if (part === 'west') {
      grad = this.gradient(ctx.createLinearGradient(x, 0, x + side, 0));
    } else {
      grad = this.gradient(ctx.createRadialGradient(x, y, 0, x, y, depth));
    }
    grad.addColorStop(0, pal.modernFloorShadow);
    grad.addColorStop(1, pal.modernShadowClear);
    ctx.fillStyle = grad;
    if (part === 'north') ctx.fillRect(x, y, size, depth);
    else if (part === 'west') ctx.fillRect(x, y, side, size);
    else ctx.fillRect(x, y, depth, depth);
  }

  /** Seams, vents and scuffs on some floor cells, so open areas are not a flat grid. */
  private drawModernFloorDetail(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, hash: number): void {
    if (hash % this.getSettings().floorDetailEvery !== 0) return;
    const pal = this.pal();
    const kind = (hash >>> FLOOR_DETAIL_KIND_SHIFT) % FLOOR_DETAIL_KINDS;
    const cx = x + size / 2;
    const cy = y + size / 2;
    ctx.save();
    ctx.lineWidth = Math.max(1, size * FLOOR_DETAIL_LINE_TILE);
    if (kind === 0) {
      // Panel seam across the cell, a dark groove with a lit lip.
      ctx.fillStyle = pal.modernFloorDetailDark;
      ctx.fillRect(x, cy, size, ctx.lineWidth);
      ctx.fillStyle = pal.modernFloorDetail;
      ctx.fillRect(x, cy + ctx.lineWidth, size, ctx.lineWidth);
    } else if (kind === 1) {
      // Vent grille.
      const slatW = size * FLOOR_VENT_WIDTH_TILE;
      const pitch = size * FLOOR_VENT_PITCH_TILE;
      ctx.fillStyle = pal.modernFloorDetailDark;
      for (let i = 0; i < FLOOR_VENT_SLATS; i++) {
        this.roundRect(ctx, cx - slatW / 2, cy + (i - 1) * pitch - ctx.lineWidth, slatW, ctx.lineWidth * 2, ctx.lineWidth);
        ctx.fill();
      }
    } else {
      // Scuff marks.
      ctx.strokeStyle = pal.modernFloorDetail;
      ctx.beginPath();
      ctx.moveTo(cx - size * 0.2, cy + size * 0.12);
      ctx.lineTo(cx + size * 0.05, cy - size * 0.06);
      ctx.moveTo(cx - size * 0.08, cy + size * 0.2);
      ctx.lineTo(cx + size * 0.18, cy + size * 0.02);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Modern per-frame overlays. Glowing parts are pre-rendered sprites that are only
   * moved, rotated or scaled here, so no shadow blur or gradient is built per frame.
   */
  private drawModernAnimatedOverlay(
    ctx: CanvasRenderingContext2D,
    tileId: string,
    x: number,
    y: number,
    size: number,
    hash: number = 0
  ): void {
    const pal = this.pal();
    const t = this.timeTick * MODERN_ANIM_SPEED;
    const cx = x + size / 2;
    const cy = y + size / 2;
    // Per-cell phase, so neighbouring cells of the same tile do not move in lockstep.
    const phase = ((hash & PHASE_MASK) / PHASE_MASK) * FULL_TURN;

    switch (tileId) {
      case 'water': {
        // Animated glowing caustic waves
        ctx.strokeStyle = pal.modernWaterGlow;
        ctx.lineWidth = 2;
        for (let r = 0; r < 2; r++) {
          const wy = y + size * (0.32 + r * 0.36);
          const shift = Math.sin(t + r * 2) * (size * 0.12);
          ctx.beginPath();
          ctx.moveTo(x + size * 0.18 + shift, wy);
          ctx.quadraticCurveTo(x + size * 0.5, wy - 4, x + size * 0.82 + shift, wy);
          ctx.stroke();
        }
        // A sparkle that drifts across the cell and fades in and out.
        const drift = (t * WATER_SPARKLE_SPEED + phase) % FULL_TURN;
        const glint = Math.sin(drift);
        if (glint > 0) {
          ctx.save();
          ctx.globalAlpha = glint;
          ctx.fillStyle = pal.waterSparkle;
          const sx = x + size * (0.2 + (0.6 * drift) / FULL_TURN);
          const sy = y + size * (0.5 + Math.sin(phase) * 0.12);
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(1, size * WATER_SPARKLE_RADIUS_TILE), 0, FULL_TURN);
          ctx.fill();
          ctx.restore();
        }
        break;
      }

      case 'fire':
      case 'flame_jet_on': {
        // Two flame tongues swaying out of step, and embers rising from the cell.
        ctx.fillStyle = pal.modernFireTongue;
        for (let i = 0; i < 2; i++) {
          const sway = Math.sin(t * 2.2 + phase + i * Math.PI) * (size * 0.08);
          const left = x + size * (0.14 + i * 0.32);
          const width = size * 0.42;
          const height = size * (0.62 + 0.1 * Math.sin(t * 3 + phase + i));
          ctx.beginPath();
          ctx.moveTo(left, y + size * 0.86);
          ctx.quadraticCurveTo(left + width * 0.3 + sway, y + size * 0.86 - height, left + width / 2 + sway, y + size * 0.86 - height);
          ctx.quadraticCurveTo(left + width * 0.7 + sway, y + size * 0.86 - height * 0.6, left + width, y + size * 0.86);
          ctx.closePath();
          ctx.fill();
        }
        ctx.save();
        ctx.fillStyle = pal.fireEmber;
        for (let i = 0; i < FIRE_EMBERS; i++) {
          const rise = (t * FIRE_EMBER_SPEED + phase + (i * FULL_TURN) / FIRE_EMBERS) % FULL_TURN;
          const progress = rise / FULL_TURN;
          ctx.globalAlpha = 1 - progress;
          const ex = x + size * (0.3 + 0.4 * ((i + 0.5) / FIRE_EMBERS)) + Math.sin(rise * 2) * size * 0.05;
          const ey = y + size * (0.8 - 0.75 * progress);
          const ember = Math.max(1, size * FIRE_EMBER_SIZE_TILE);
          ctx.fillRect(ex, ey, ember, ember);
        }
        ctx.restore();
        break;
      }

      case 'ice':
      case 'ice_nw':
      case 'ice_ne':
      case 'ice_sw':
      case 'ice_se': {
        // Now and then, a glint sweeps diagonally across the ice; with reduced motion the ice rests.
        if (this.reducedMotion) break;
        const turns = (t * ICE_GLINT_SPEED + phase) / FULL_TURN;
        const cycle = turns % 1;
        if (cycle > ICE_GLINT_WINDOW) break;
        const sweep = cycle / ICE_GLINT_WINDOW;
        const bend = this.iceBend(tileId);
        if (bend) {
          // On a bend the glint runs along the curve, one way then the other on alternating
          // cycles, so both travel directions through the corner get shown.
          const forward = Math.floor(turns) % 2 === 0;
          const progress = forward ? sweep : 1 - sweep;
          this.drawIceBendGlint(ctx, bend, x, y, size, progress, Math.sin(sweep * Math.PI), pal.iceGlint);
          break;
        }
        const offset = size * (sweep * 2 - 0.5);
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, size, size);
        ctx.clip();
        ctx.strokeStyle = pal.iceGlint;
        ctx.globalAlpha = Math.sin(sweep * Math.PI);
        ctx.lineWidth = Math.max(1, size * ICE_GLINT_WIDTH_TILE);
        ctx.beginPath();
        ctx.moveTo(x + offset - size * 0.5, y + size);
        ctx.lineTo(x + offset, y);
        ctx.stroke();
        ctx.restore();
        break;
      }

      case 'force_n':
      case 'force_e':
      case 'force_s':
      case 'force_w':
      case 'force_random':
      case 'force_cycle': {
        const pad = this.glowPad();
        const sprite = this.getSprite(`force|${this.style}|${tileId}|${size}`, size, size, pad, (sctx, o) =>
          this.paintForceArrow(sctx, tileId, o, o, size)
        );
        if (!sprite) break;
        if (tileId === 'force_cycle') {
          // The pinwheel of arrows turns clockwise around the tile centre.
          ctx.save();
          ctx.translate(x + size / 2, y + size / 2);
          ctx.rotate(this.timeTick * FORCE_CYCLE_SPIN_PER_TICK);
          ctx.drawImage(sprite, -size / 2 - pad, -size / 2 - pad);
          ctx.restore();
          break;
        }
        const span = size * FORCE_SCROLL_SPAN_TILE;
        const shift = ((this.timeTick * size * FORCE_SCROLL_SPEED_TILE) % span) - span / 2;
        let dx = 0;
        let dy = 0;
        if (tileId === 'force_n') dy = -shift;
        else if (tileId === 'force_s') dy = shift;
        else if (tileId === 'force_e') dx = shift;
        else if (tileId === 'force_w') dx = -shift;
        ctx.drawImage(sprite, x - pad + dx, y - pad + dy);
        break;
      }

      case 'exit': {
        // Pulsing radial disc: one pre-rendered gradient, scaled to the pulse radius.
        const maxR = size * (EXIT_PULSE_BASE + EXIT_PULSE_AMPLITUDE);
        const disc = this.getSprite(`exitDisc|${this.style}|${size}`, maxR * 2, maxR * 2, 0, (sctx) => {
          const grad = this.gradient(sctx.createRadialGradient(maxR, maxR, 2, maxR, maxR, maxR));
          grad.addColorStop(0, pal.modernExitCore);
          grad.addColorStop(0.45, pal.modernExitMid);
          grad.addColorStop(1, pal.modernExitEdge);
          sctx.fillStyle = grad;
          sctx.beginPath();
          sctx.arc(maxR, maxR, maxR, 0, FULL_TURN);
          sctx.fill();
        });
        const pulseR = size * (EXIT_PULSE_BASE + Math.sin(t * 2) * EXIT_PULSE_AMPLITUDE);
        if (disc) {
          ctx.drawImage(disc, cx - pulseR, cy - pulseR, pulseR * 2, pulseR * 2);
        }

        ctx.strokeStyle = pal.modernExitRing;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(cx, cy, size * 0.3, t, t + Math.PI * 1.4);
        ctx.stroke();
        break;
      }

      case 'teleport':
      case 'teleport_red':
      case 'teleport_blue':
      case 'teleport_yellow':
      case 'teleport_green': {
        const glow = this.getSettings().glowBlurPx;
        const pad = this.glowPad();
        const ringColor = teleportRingColor(this.art, tileId, pal.modernTeleportRing);
        const ring = this.getSprite(`teleRing|${this.style}|${tileId}|${size}`, size, size, pad, (sctx, o) => {
          sctx.strokeStyle = ringColor;
          sctx.shadowColor = ringColor;
          sctx.shadowBlur = glow.strong;
          sctx.lineWidth = 2.5;
          sctx.beginPath();
          sctx.arc(o + size / 2, o + size / 2, size * 0.34, 0, Math.PI * 1.5);
          sctx.stroke();
        });
        if (ring) {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(t);
          ctx.drawImage(ring, -(size / 2 + pad), -(size / 2 + pad));
          ctx.restore();
        }

        const maxCore = size * (TELEPORT_CORE_BASE + TELEPORT_CORE_AMPLITUDE);
        const core = this.getSprite(`teleCore|${this.style}|${tileId}|${size}`, maxCore * 2, maxCore * 2, pad, (sctx, o) => {
          sctx.fillStyle = pal.teleportCore;
          sctx.shadowColor = ringColor;
          sctx.shadowBlur = glow.strong;
          sctx.beginPath();
          sctx.arc(o + maxCore, o + maxCore, maxCore, 0, FULL_TURN);
          sctx.fill();
        });
        if (core) {
          const coreR = size * (TELEPORT_CORE_BASE + Math.sin(t * 3) * TELEPORT_CORE_AMPLITUDE);
          const scale = coreR / maxCore;
          const extent = core.width * scale;
          ctx.drawImage(core, cx - extent / 2, cy - extent / 2, extent, extent);
        }
        const glyphKey = teleporterGlyphKey(ConfigRegistry.getTile(tileId));
        if (glyphKey) {
          this.drawColorGlyph(ctx, glyphKey, cx, cy, size * TELEPORT_GLYPH_RADIUS_TILE, pal.glyphInk);
        }
        break;
      }
    }
  }

  /** Neon force floor arrow (with its glow), centred in a tile at (x, y). */
  private paintForceArrow(ctx: CanvasRenderingContext2D, tileId: string, x: number, y: number, size: number): void {
    const pal = this.pal();
    ctx.save();
    ctx.strokeStyle = pal.modernForceNeon;
    ctx.fillStyle = pal.modernForceNeon;
    ctx.shadowColor = pal.modernForceNeon;
    ctx.shadowBlur = this.getSettings().glowBlurPx.soft;
    ctx.lineWidth = 2.5;

    const cx = x + size / 2;
    const cy = y + size / 2;
    const r = size * 0.24;
    ctx.beginPath();
    if (tileId === 'force_cycle') {
      this.traceForceCyclePinwheel(ctx, cx, cy, size, 0, false);
    } else if (tileId === 'force_random') {
      ctx.arc(cx, cy, r, 0, FULL_TURN);
    } else if (tileId === 'force_n') {
      ctx.moveTo(cx - r, cy + r * 0.5);
      ctx.lineTo(cx, cy - r * 0.6);
      ctx.lineTo(cx + r, cy + r * 0.5);
    } else if (tileId === 'force_s') {
      ctx.moveTo(cx - r, cy - r * 0.5);
      ctx.lineTo(cx, cy + r * 0.6);
      ctx.lineTo(cx + r, cy - r * 0.5);
    } else if (tileId === 'force_e') {
      ctx.moveTo(cx - r * 0.5, cy - r);
      ctx.lineTo(cx + r * 0.6, cy);
      ctx.lineTo(cx - r * 0.5, cy + r);
    } else if (tileId === 'force_w') {
      ctx.moveTo(cx + r * 0.5, cy - r);
      ctx.lineTo(cx - r * 0.6, cy);
      ctx.lineTo(cx + r * 0.5, cy + r);
    }
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Adds to the current path the pinwheel of the turning force floor: one arrow per direction of the cycle on a
   * ring around (cx, cy), each pointing along the ring clockwise, the whole turned by `spin` radians. Closed arrows
   * are triangles to fill; open ones are chevrons to stroke.
   */
  private traceForceCyclePinwheel(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    size: number,
    spin: number,
    closed: boolean
  ): void {
    const ring = size * FORCE_CYCLE_RING_RATIO;
    const arm = size * FORCE_CYCLE_ARM_RATIO;
    for (let k = 0; k < FORCE_CYCLE_ARROWS; k++) {
      const angle = spin + (k * FULL_TURN) / FORCE_CYCLE_ARROWS;
      const radialX = Math.cos(angle);
      const radialY = Math.sin(angle);
      // Clockwise on screen (y grows downward) is the direction of increasing angle.
      const tangentX = -radialY;
      const tangentY = radialX;
      const px = cx + radialX * ring;
      const py = cy + radialY * ring;
      const backX = px + tangentX * arm * -FORCE_CYCLE_BASE_BACK;
      const backY = py + tangentY * arm * -FORCE_CYCLE_BASE_BACK;
      ctx.moveTo(backX + radialX * arm * FORCE_CYCLE_BASE_SPREAD, backY + radialY * arm * FORCE_CYCLE_BASE_SPREAD);
      ctx.lineTo(px + tangentX * arm, py + tangentY * arm);
      ctx.lineTo(backX - radialX * arm * FORCE_CYCLE_BASE_SPREAD, backY - radialY * arm * FORCE_CYCLE_BASE_SPREAD);
      if (closed) ctx.closePath();
    }
  }

  /** Bend geometry of a corner ice tile, read once per tile id from its definition; null for plain ice. */
  private iceBend(tileId: string): IceBendGeometry | null {
    const cached = this.iceBends.get(tileId);
    if (cached !== undefined) return cached;
    const bend = iceBendGeometry(ConfigRegistry.getTile(tileId));
    this.iceBends.set(tileId, bend);
    return bend;
  }

  /**
   * A corner ice tile drawn as a rounded bend: the walled corner of the cell stays solid, the open
   * quadrant is a quarter disc of ice reaching both open edges, and a band along the slide path
   * carries a specular streak. The optional rim lights the curved edge. `insetPx` shrinks the
   * whole bend by that many pixels on each side, matching a renderer that leaves a gutter around
   * its ice cells.
   */
  private drawIceBend(
    ctx: CanvasRenderingContext2D,
    bend: IceBendGeometry,
    cellX: number,
    cellY: number,
    cellSize: number,
    insetPx: number,
    paint: { wall: string; fill: string | CanvasGradient; band: string; streak: string; rim?: string }
  ): void {
    paintIceBend(ctx, bend, cellX, cellY, cellSize, insetPx, paint);
  }

  /**
   * A glint travelling along the band of an ice bend. `progress` 0 puts it at the start of the
   * arc and 1 at its end; the glint is clipped to the open quadrant as it enters and leaves.
   */
  private drawIceBendGlint(
    ctx: CanvasRenderingContext2D,
    bend: IceBendGeometry,
    x: number,
    y: number,
    size: number,
    progress: number,
    alpha: number,
    color: string
  ): void {
    const cx = x + bend.cx * size;
    const cy = y + bend.cy * size;
    const endAngle = bend.startAngle + QUARTER_TURN;
    const from = bend.startAngle - ICE_BEND_GLINT_SPAN + progress * (QUARTER_TURN + ICE_BEND_GLINT_SPAN);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, size, bend.startAngle, endAngle);
    ctx.closePath();
    ctx.clip();
    ctx.lineCap = 'butt';
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = size * ICE_BEND_BAND_WIDTH_TILE;
    ctx.beginPath();
    ctx.arc(cx, cy, size * ICE_BEND_RADIUS_TILE, from, from + ICE_BEND_GLINT_SPAN);
    ctx.stroke();
    ctx.restore();
  }

  public drawItem(
    ctx: CanvasRenderingContext2D,
    itemId: string,
    x: number,
    y: number,
    size: number
  ): void {
    if (isCc2Id(itemId)) {
      paintCc2Placeholder(ctx, itemId, x, y, size, CC2_PLACEHOLDER_INSET_RATIO);
      return;
    }
    const runewardItems = this.runewardPainters();
    const runewardPaint = runewardItems ? findRunewardPainter(runewardItems.items, itemId) : undefined;
    if (runewardPaint) {
      runewardPaint(ctx, x, y, size, this.runewardEnv(this.runewardArt() as RunewardArtConfig));
      return;
    }
    // A green chip or bomb and the hiking boots are the item they resemble with a mark over it, in every style.
    const itemVariant = cc2VariantOf(CC2_ITEM_VARIANTS, itemId);
    if (itemVariant) {
      this.drawItem(ctx, itemVariant.base, x, y, size);
      if (drawsMark(itemVariant.mark, { isEditor: !this.inFrame, importedLevel: this.frameImportedLevel })) {
        paintCc2Mark(ctx, itemVariant.mark, x, y, size, paletteMarkColours(this.pal() as unknown as MarkPalette, itemVariant.mark));
      }
      return;
    }
    if (isCc3dId(itemId)) {
      paintCc3dItem(ctx, itemId, x, y, size, this.cc3dTools(ctx));
      return;
    }
    if (!this.isHdVector() && this.retroSpritesReady()) {
      // Sprite items: no shadow, and a bob only in styles that ask for one (none do today).
      this.drawRetroLayers(ctx, retroItemLayers(itemId, ConfigRegistry.getTile(itemId)), x, y, size, 0, true);
      return;
    }
    const isModern = this.isHdVector();
    const bob = isModern && this.descriptor().itemBob && !this.reducedMotion ? Math.sin(this.timeTick * ITEM_BOB_SPEED) * ITEM_BOB_AMPLITUDE_TILE : 0;
    const bobOffset = bob * size;
    if (isModern) {
      // Bobbing up (negative offset) lifts the item off its shadow, which shrinks.
      const spread = 1 + bob * ITEM_SHADOW.shrinkPerTile;
      ctx.fillStyle = this.pal().modernItemShadow;
      ctx.beginPath();
      ctx.ellipse(x + size / 2, y + size * ITEM_SHADOW.y, size * ITEM_SHADOW.rx * spread, size * ITEM_SHADOW.ry * spread, 0, 0, FULL_TURN);
      ctx.fill();
    }
    const pad = this.glowPad();
    const sprite = this.getSprite(`item|${this.style}|${itemId}|${size}`, size, size, pad, (sctx, o) =>
      paintItem(this.art, sctx, itemId, o, o, size, isModern)
    );
    if (sprite) {
      ctx.drawImage(sprite, x - pad, y + bobOffset - pad);
    } else {
      paintItem(this.art, ctx, itemId, x, y + bobOffset, size, isModern);
    }
  }

  public drawEntity(
    ctx: CanvasRenderingContext2D,
    type: string,
    dir: Direction,
    x: number,
    y: number,
    size: number,
    isEditor = false
  ): void {
    if (isCc2Id(type)) {
      paintCc2Placeholder(ctx, type, x, y, size, CC2_PLACEHOLDER_INSET_RATIO);
      return;
    }
    if (isEditor && ConfigRegistry.getEntityDef(type)?.wakesTo !== undefined) {
      // A sleeping monster looks like floor in play; the editor also shows the awake one, faint, so it can be found.
      const awake = ConfigRegistry.getEntityDef(type)?.wakesTo as string;
      ctx.save();
      ctx.globalAlpha = LURKER_EDITOR_MARKER_ALPHA;
      this.drawEntity(ctx, awake, dir, x, y, size);
      ctx.restore();
    }
    // A CC3D colour block (format 17) is the colour block of its colour with the 3d badge, in every style.
    const colourBase = CC3D_COLOR_BLOCK_BASES[type];
    if (colourBase !== undefined && !this.runewardPainters()) {
      this.drawEntity(ctx, colourBase, dir, x, y, size, isEditor);
      if (drawsMark('3d', { isEditor: isEditor || !this.inFrame, importedLevel: this.frameImportedLevel })) {
        paintCc2Mark(ctx, '3d', x, y, size, paletteMarkColours(this.pal() as unknown as MarkPalette, '3d'));
      }
      return;
    }
    const runewardEntities = this.runewardPainters();
    const runewardPaint = runewardEntities ? findRunewardPainter(runewardEntities.entities, type) : undefined;
    if (runewardPaint) {
      runewardPaint(ctx, dir, x, y, size, this.runewardEnv(this.runewardArt() as RunewardArtConfig));
      return;
    }
    // The rolling ball is the bowling ball item rolling: Runeward draws it by its entity painter (the item painter on the cell), every other style with the art of that item.
    const itemArt = CC2_ENTITY_ITEM_ART[type];
    if (itemArt !== undefined) {
      this.drawItem(ctx, itemArt, x, y, size);
      return;
    }
    // A mirror player is the player seen through glass: the player skin, Melinda's bow for her mirror, a pale dot.
    const mirrorOf = ConfigRegistry.getEntityDef(type)?.mirrorsCharacter;
    if (mirrorOf !== undefined) {
      this.drawMirrorPlayer(ctx, mirrorOf === MELINDA_CHARACTER, dir, x, y, size);
      return;
    }
    // A custom monster that phases through tiles is seen through like the wisp.
    const drawAlpha = MONSTER_DRAW_ALPHA[type] ?? (ConfigRegistry.getEntityDef(type)?.movementPattern === PHASE_LINE_PATTERN ? MONSTER_DRAW_ALPHA.wisp : undefined);
    if (!this.drawingPhased && drawAlpha !== undefined) {
      // A wisp, a ghost or a floor mimic is the same drawing as any other style gives it, seen through.
      ctx.save();
      ctx.globalAlpha = (typeof ctx.globalAlpha === 'number' ? ctx.globalAlpha : 1) * drawAlpha;
      this.drawingPhased = true;
      try {
        this.drawEntity(ctx, type, dir, x, y, size, isEditor);
      } finally {
        this.drawingPhased = false;
        ctx.restore();
      }
      return;
    }
    const painterId = EPOXY_TO_CC3D_PAINTER[type];
    if (painterId) {
      this.drawCc3dEntity(ctx, painterId, dir, x, y, size);
      return;
    }
    const epoxyVariant = EPOXY_MOB_BASES[type];
    if (epoxyVariant) {
      this.drawMobVariant(ctx, epoxyVariant, dir, x, y, size);
      return;
    }
    if (isCc3dId(type)) {
      this.drawCc3dEntity(ctx, type, dir, x, y, size);
      return;
    }
    const entityDef = ConfigRegistry.getEntityDef(type);
    const pushArrows = entityDef?.pushArrows;
    const isBlock = BLOCK_TYPES.has(type) || entityDef?.mirrorAxis !== undefined || pushArrows !== undefined;
    const frame = isBlock ? 0 : Math.floor(this.timeTick / MONSTER_FRAME_TICKS) % WALK_FRAMES;
    if (!this.isHdVector() && this.retroSpritesReady()) {
      const layers = pushArrows
        ? retroArrowBlockLayers(pushArrows, dir)
        : [{ name: isBlock ? type : retroMonsterSprite(type, dir, frame) }];
      this.drawRetroLayers(ctx, layers, x, y, size, 0, isBlock);
      return;
    }
    const pad = this.glowPad();
    const sprite = this.getSprite(`entity|${this.style}|${type}|${dir}|${frame}|${size}`, size, size, pad, (sctx, o) =>
      paintEntity(this.art, sctx, type, dir, o, o, size, frame)
    );
    if (sprite) {
      ctx.drawImage(sprite, x - pad, y - pad);
    } else {
      paintEntity(this.art, ctx, type, dir, x, y, size, frame);
    }
  }

  /** A mirror Chip or mirror Melinda: the player drawn in the chosen skin, seen through glass, with a pale dot. */
  private drawMirrorPlayer(ctx: CanvasRenderingContext2D, withBow: boolean, dir: Direction, x: number, y: number, size: number): void {
    ctx.save();
    ctx.globalAlpha = (typeof ctx.globalAlpha === 'number' ? ctx.globalAlpha : 1) * MIRROR_PLAYER_ALPHA;
    this.drawPlayerBody(ctx, x, y, size, dir, false, true, 0, 0, {});
    ctx.restore();
    if (withBow) paintMelindaBow(ctx, x, y, size, dir);
    paintMonsterDot(ctx, x, y, size, MIRROR_MARK_COLOURS);
  }

  /** Outline drawn over a block that stands on a block target, so the covered target stays readable. */
  private drawBlockOnTargetOutline(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
    if (!this.isHdVector() && this.retroSpritesReady()) {
      this.drawRetroLayers(ctx, [{ name: RETRO_SPRITE.blockOnTarget }], x, y, size);
      return;
    }
    const inset = size * BLOCK_ON_TARGET_OUTLINE.inset;
    ctx.save();
    ctx.strokeStyle = this.pal()[BLOCK_ON_TARGET_COLOR_KEY];
    ctx.lineWidth = Math.max(1, size * BLOCK_ON_TARGET_OUTLINE.width);
    this.roundRect(
      ctx,
      x + inset,
      y + inset,
      size - inset * 2,
      size - inset * 2,
      this.isHdVector() ? size * BLOCK_RADIUS_TILE : 0
    );
    ctx.stroke();
    ctx.restore();
  }

  /** The beams and lit receivers of the engine, painted as the game shows them. */
  private drawLaserBeams(
    ctx: CanvasRenderingContext2D,
    engine: PlayEngine,
    entities: readonly { type: string; kind: string; x: number; y: number }[],
    terrain: readonly (readonly string[])[],
    originX: number,
    originY: number,
    region: { x0: number; y0: number },
    unit: number,
    round: boolean
  ): void {
    const laser = engine as PlayEngine & { getLitReceivers?(): readonly GridPoint[] };
    const cells = laser.getBeamCells?.() ?? [];
    const litReceivers = laser.getLitReceivers?.() ?? [];
    this.drawBeamCells(ctx, {
      cells,
      emitterCells: laser.getEmitterBeamCells?.() ?? cells,
      litReceivers,
      entities,
      terrain,
      originX,
      originY,
      region,
      unit,
      round
    });
  }

  /**
   * Beam cells and the glow of the receivers they reach, over the terrain and under the entities. A
   * beam is drawn as rectangles (a halo and a bright core) so that in the pixel styles it stays on whole
   * sprite pixels; `round` marks the styles that draw a receiver glow as a disc. The game and the level
   * editor both draw through here. `emitterCells` are the cells emitter beams cross: the corners of a
   * mirror follow them only, a turret beam being drawn as plain lines.
   */
  public drawBeamCells(ctx: CanvasRenderingContext2D, draw: BeamCellsDraw): void {
    drawBeamCells(this.art, ctx, draw);
  }

  /** True when the active style draws the player with the Runeward characters. */
  public usesRunewardCharacters(): boolean {
    return this.descriptor().painterSet === 'runeward';
  }

  /**
   * What the Runeward characters show beyond the walking pose, read from the state of the engine:
   * gliding, the boots held, a ward, and how the player died. Nothing here changes the engine.
   */
  private playerPoseExtras(engine: PlayEngine): PlayerPoseExtras {
    const player = engine.getPlayer();
    let hazardUnder: string | null = null;
    if (!player.alive && !player.deathReasonKey) {
      const id = engine.getTerrain()[Math.round(player.y)]?.[Math.round(player.x)];
      hazardUnder = id === undefined ? null : (ConfigRegistry.getTile(id).hazard ?? null);
    }
    return poseExtrasOf(player, hazardUnder);
  }

  /**
   * Draws the player. `frame` is 0 standing, 1 or 2 for the two strides; `hop` lifts
   * the sprite (in tiles) while its shadow stays on the ground. `extras` carries what only the
   * Runeward characters show (gliding, boots, ward, cause of death); the other styles ignore it.
   */
  public drawPlayer(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    dir: Direction,
    inWater: boolean,
    alive: boolean,
    frame: number = 0,
    hop: number = 0,
    extras: PlayerPoseExtras = {}
  ): void {
    this.drawPlayerBody(ctx, x, y, size, dir, inWater, alive, frame, hop, extras);
    // Melinda is the character of the style with a bow, so she reads as someone else in every style and every pose.
    if (this.playerCharacter === MELINDA_CHARACTER && alive) paintMelindaBow(ctx, x, y - hop * size, size, dir);
  }

  /**
   * Draws a standing player of a given character, whatever the level plays with: the editor shows each start of a level
   * with several players as the character it will be. The character the renderer holds is put back afterwards.
   */
  public drawPlayerOfCharacter(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, dir: Direction, character: PlayerCharacter): void {
    const previous = this.playerCharacter;
    this.playerCharacter = character;
    try {
      this.drawPlayer(ctx, x, y, size, dir, false, true);
    } finally {
      this.playerCharacter = previous;
    }
  }

  /** The player of the level's character in the chosen skin, without the mark that tells Melinda from Chip. */
  private drawPlayerBody(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    dir: Direction,
    inWater: boolean,
    alive: boolean,
    frame: number,
    hop: number,
    extras: PlayerPoseExtras
  ): void {
    const runewardPlayer = this.runewardPainters()?.player;
    // The Julien skin keeps its own drawing in every style.
    if (runewardPlayer && this.playerSkin !== RUNEWARD_DEFERRED_PLAYER_SKIN) {
      const pose = completePose(
        { dir, inWater, alive, frame, hop },
        { ...extras, character: PLAYER_SKIN_RUNEWARD_CHARACTER[this.playerSkin] }
      );
      runewardPlayer(ctx, x, y, size, pose, this.runewardEnv(this.runewardArt() as RunewardArtConfig));
      return;
    }
    // Everywhere else a Runeward-only skin looks like the default one.
    const skin = effectivePlayerSkin(this.playerSkin, false);
    if (!this.isHdVector() && this.retroSpritesReady()) {
      this.drawRetroLayers(ctx, [{ name: retroPlayerSprite(dir, inWater, alive, frame, skin) }], x, y, size);
      return;
    }
    const pal = this.pal();
    if (this.isHdVector() && alive && !inWater) {
      const spread = 1 - hop * PLAYER_SHADOW_SHRINK;
      ctx.fillStyle = pal.modernPlayerShadow;
      ctx.beginPath();
      ctx.ellipse(x + size / 2, y + size * 0.9, size * 0.26 * spread, size * 0.08 * spread, 0, 0, FULL_TURN);
      ctx.fill();
    }
    const lift = hop * size;
    const pad = this.glowPad();
    const sprite = this.getSprite(
      `player|${this.style}|${skin}|${dir}|${inWater}|${alive}|${frame}|${size}`,
      size,
      size,
      pad,
      (sctx, o) => paintPlayer(this.art, sctx, o, o, size, dir, inWater, alive, this.playerSkin, frame)
    );
    if (sprite) {
      ctx.drawImage(sprite, x - pad, y - lift - pad);
    } else {
      paintPlayer(this.art, ctx, x, y - lift, size, dir, inWater, alive, this.playerSkin, frame);
    }
  }

  private getSettings(): RenderSettings {
    return resolveQualitySettings(ConfigRegistry.getGame().graphics, this.effectiveQuality, this.descriptor().glow);
  }

  /** Transparent margin kept around sprites so baked glows are not clipped. */
  private glowPad(): number {
    return Math.ceil(this.getSettings().glowBlurPx.strong * GLOW_PAD_FACTOR);
  }

  /**
   * Returns the sprite cached under `key`, painting it on first use. `paint` receives
   * the sprite context and the padding offset at which the shape's origin sits.
   * Returns null when no canvas can be created (non-DOM environment).
   */
  private getSprite(
    key: string,
    width: number,
    height: number,
    pad: number,
    paint: (sctx: CanvasRenderingContext2D, origin: number) => void
  ): HTMLCanvasElement | null {
    const cached = this.sprites.get(key);
    if (cached) return cached;
    if (typeof document === 'undefined') return null;
    if (this.sprites.size >= this.getSettings().spriteCacheMaxEntries) {
      // Sizes change continuously while zooming; start over rather than grow without bound.
      this.sprites.clear();
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width) + pad * 2;
    canvas.height = Math.ceil(height) + pad * 2;
    const sctx = canvas.getContext('2d');
    if (!sctx) return null;
    paint(sctx, pad);
    this.sprites.set(key, canvas);
    return canvas;
  }

  private drawColorGlyph(
    ctx: CanvasRenderingContext2D,
    colorKey: string,
    cx: number,
    cy: number,
    r: number,
    fillColor: string
  ): void {
    paintColorGlyph(ctx, colorKey, cx, cy, r, fillColor);
  }

  private drawAimChevron(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, dir: Direction, snap: boolean): void {
    drawAimChevron(this.art, ctx, x, y, size, dir, snap);
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    roundRectPath(ctx, x, y, w, h, r);
  }

  /** The picture of a player of `character` for the HUD; the renderer's own character is left as it was. */
  public renderPlayerPortrait(character: PlayerCharacter): string {
    const previous = this.playerCharacter;
    this.playerCharacter = character;
    try {
      return this.renderIconToDataUrl('player', '');
    } finally {
      this.playerCharacter = previous;
    }
  }

  /** The picture of a palette entry; the 'canopy' kind is a floor cell under the roof the editor draws (its id is unused). */
  public renderIconToDataUrl(kind: 'tile' | 'item' | 'entity' | 'player' | 'canopy', id: string, dir: Direction = ICON_FACING): string {
    const iconSize = this.getSettings().iconPixelSize;
    const canvas = document.createElement('canvas');
    canvas.width = iconSize;
    canvas.height = iconSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    if (kind === 'tile') {
      this.drawTile(ctx, id, 0, 0, iconSize, true, true);
    } else if (kind === 'item') {
      this.drawTile(ctx, FLOOR_TILE_ID, 0, 0, iconSize, true, true);
      this.drawItem(ctx, id, 0, 0, iconSize);
    } else if (kind === 'entity') {
      this.drawTile(ctx, FLOOR_TILE_ID, 0, 0, iconSize, true, true);
      this.drawEntity(ctx, id, dir, 0, 0, iconSize, true);
    } else if (kind === 'player') {
      this.drawTile(ctx, FLOOR_TILE_ID, 0, 0, iconSize, true, true);
      this.drawPlayer(ctx, 0, 0, iconSize, dir, false, true);
    } else if (kind === 'canopy') {
      this.drawTile(ctx, FLOOR_TILE_ID, 0, 0, iconSize, true, true);
      this.drawCanopy(ctx, 0, 0, iconSize);
    }
    return canvas.toDataURL();
  }
}

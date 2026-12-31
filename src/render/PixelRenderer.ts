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
import { FORCE_FLOOR_SIGN_BACKDROP_COLOR, forceFloorSignBox, isForceFloorTile } from './forceFloorSign';
import { BLOCK_TARGET_TILE_ID, DEFAULT_PLAYER_CHARACTER, FLOOR_TILE_ID, MELINDA_CHARACTER, PHASE_LINE_PATTERN, isNoSignItemId, STONE_ITEM_ID, TOGGLE_CHANNEL_COLORS } from '../core/coreConstants';
import { PlayEngine } from '../core/PlayEngine';
import { bootsRevealHiddenWalls, featuresFor, isPhasingEntityType } from '../core/RulesetFeatures';
import { paintWiredMark } from './relayArt';
import { WIRED_BASE_TILE, WIRED_LIT_JET_TILE, WIRED_TRAP_TILE } from './wiredArt';
import { Direction, GraphicsStyle, GridPoint, PlayerCharacter, RunewardArtConfig, RuntimeEntity, ThemePalette, TileDefinition } from '../core/types';
import { BLOCK_ON_TARGET_COLOR_KEY, FX_COLOR_KEYS } from './paletteKeys';
import { blockCellsKey, collectBlockCells } from './blockCover';
import { MACHINE_PIECE_SCALE, cloneProduct, paintCloneMachineMarks, showsCloneMachine } from './cloneMachineArt';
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
  FLOATING_BLOCK_ALPHA,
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
  resolveTheme,
  resolveDungeonBiome
} from './renderSettings';
import type { SokobanSkinLoader } from './sokobanSkin';
import type { PaintedAtlas, RasterCells } from './styles/painted/atlasTypes';
import { PAINTED_KITS } from './styles/painted/kits';
import type { LinkCasing, PaintedKit } from './styles/painted/kitTypes';
import { composePaintedPainters, paintIronBars } from './styles/painted/painters';
import { heroFigure, heroStandingCell, paintPlayerRing } from './styles/painted/heroFigure';
import { withPaintedSurface } from './styles/painted/surface';
import {
  DEFAULT_PLAYER_SKIN,
  PLAYER_SKIN_RUNEWARD_CHARACTER,
  effectivePlayerSkin,
  heroAtlasOf,
  heroSkinOf,
  PAINTED_ATLAS_HEROES,
  type CharacterFamily,
  type HeroSkinId,
  type PlayerSkinId
} from './playerSkin';
import { completePose, poseExtrasOf, type PlayerPoseExtras } from './styles/runeward/runewardCharacter';
import { frameScaleFromDelta, scaleDecay, scaleLerpFactor } from './renderTiming';
import {
  collectTerrainFeatures,
  EMPTY_TERRAIN_FEATURES,
  TerrainFeatures,
  TerrainSnapshot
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
  floatingFitTilePixelSize,
  FLOATING_FIT_MIN_TILE_CSS_PX,
  pointToGrid
} from './viewMapping';
import { Light, LightingLayer } from './LightingLayer';
import { paintColorGlyph } from './colorGlyph';
import { iceBendGeometry, IceBendGeometry } from './iceBend';
import {
  cellHash,
  ISOLATED_TILE,
  neighbourMask,
  type BlueWallJoin,
  TileNeighbours,
  tileNeighbours
} from './tileNeighbours';
import {
  retroItemLayers,
  retroArrowBlockLayers,
  RetroLayer,
  retroMonsterSprite,
  retroPlayerSprite,
  retroShadowExtent,
  retroShadowSignature,
  retroTileLayers,
  RETRO_SPRITE_ANIMATED_TILES
} from './retroCompose';
import { FLOATING_BLOCK_COLORS, withLookAlikes } from './lookAlikeAnimation';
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
import { getRenderStyle, nextRenderStyle, type RasterAtlasId, RenderStyleDescriptor } from './styles/renderStyles';
import {
  findRunewardPainter,
  RUNEWARD_PAINTERS,
  type RunewardPaintEnv,
  type RunewardPainters
} from './styles/runeward/runewardTiles';
import { validRunewardArt } from './styles/runeward/runewardArtGuard';
import { createRetro32SpriteCache, createRetro32ThemeSprites, Retro32SpriteCache } from './retro32';
import {
  createRetroHdRecolour,
  findStyleFamilyErrors,
  findStylePaletteErrors,
  type StyleLighting,
  type StylePaletteData
} from './styles/retroHdPalette';
import { type PixelArtEnv, type TerrainArtEnv, type TilePass, FULL_TURN, roundRectPath, CHANNEL_PAINTER_COLORS, CC3D_COLOR_BLOCK_BASES, BLOCK_TYPES, BLOCK_RADIUS_TILE } from './pixelArtEnv';
import { paintItem } from './pixelItemArt';
import { paintHiddenWallMarker } from './pixelDeviceArt';
import { paintEntity } from './pixelEntityArt';
import { paintPlayer, drawControlledRing, drawAimChevron } from './pixelPlayerArt';
import { drawBeamCells, type BeamCellsDraw } from './pixelLaserArt';
import { paintTurretLanes } from './turretLaneArt';
import { APPEARING_WALL_TILE, HIDDEN_WALL_LINE_PX_MODERN, HIDDEN_WALL_TILES, MODERN_ANIMATED_TILES, drawModernTile } from './pixelModernTerrainArt';
import { RETRO_ANIMATED_TILES, drawLegacyTile } from './pixelRetroTerrainArt';
import {
  drawRetroLayers as drawRetroLayersWith,
  getRetroCanvas as composeRetroCanvas,
  retroPhase,
  type RetroBlitEnv
} from './pixelRetroBlit';
import {
  drawCanopies,
  drawCanopy as drawCanopyOf,
  drawCellOverlay as drawCellOverlayOf,
  drawCellOverlays,
  drawHiddenLayerMarker as drawHiddenLayerMarkerOf,
  drawHiddenStateBadge as drawHiddenStateBadgeOf,
  drawPanelBars as drawPanelBarsOf,
  paintJunctionSegments,
  paintJunctionTrack,
  paintRailTrack,
  type CellOverlayEnv
} from './pixelCellOverlayArt';
import {
  addLight as addLightTo,
  paintBlockSplashes,
  paintChargeFuses,
  spawnBurst,
  updateAndDrawEffects,
  type FxEnv,
  type Particle,
  type ShockwaveRing
} from './pixelFxArt';
import { drawMechanismLinksAndObjective, drawPlannedPath, type LinkOverlayEnv, paintFloorCables, usesNativeRules } from './pixelLinkOverlays';
import { StyleOverlayLayer } from './styleOverlayLayer';
import { NATIVE_SLIME_ART_ID, NATIVE_SLIME_TILE_ID, SPLASH_ACID_COLOR_KEY } from '../config/constants';

export type { BeamCellsDraw } from './pixelLaserArt';
export { LCD_GAP_RATIO } from './styleOverlayLayer';
export { TELEPORT_GLYPH_RADIUS_TILE } from './pixelModernTerrainArt';
export { HIDDEN_WALL_TILES } from './pixelModernTerrainArt';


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


/** The animated sets of the shared drawing, each with the look-alikes of its members. */
const MODERN_MOVING_TILES = withLookAlikes(MODERN_ANIMATED_TILES);
const RETRO_MOVING_TILES = withLookAlikes(RETRO_ANIMATED_TILES);
const RETRO_SPRITE_MOVING_TILES = withLookAlikes(RETRO_SPRITE_ANIMATED_TILES);

const ANY_ANIMATED_TILES: ReadonlySet<string> = new Set([
  ...MODERN_MOVING_TILES,
  ...RETRO_MOVING_TILES,
  ...RETRO_SPRITE_MOVING_TILES,
  ...RUNEWARD_PAINTERS.animatedTiles
]);

/** Player skin the Runeward style leaves to the shared drawing. */
const RUNEWARD_DEFERRED_PLAYER_SKIN: PlayerSkinId = 'julien';
/** The vector style that offers the painted heroes too. */
const HERO_VECTOR_STYLE_ID: GraphicsStyle = 'modern';
/** The fake blue wall, which the editor marks with a small square. */
const FAKE_BLUE_WALL_TILE = 'blue_wall_fake';
/** Square marking a fake blue wall in the editor: offset and side, as fractions of the tile. */
const FAKE_WALL_MARK_OFFSET_TILE = 0.4;
const FAKE_WALL_MARK_SIZE_TILE = 0.2;
/** Terrain cache key part while the player holds boots that reveal hidden walls. */
const REVEAL_KEY = 'eye';
/** Opacity of the awake lurker drawn over the seam of a sleeping one in the editor, so it can be found and told apart. */
const LURKER_EDITOR_MARKER_ALPHA = 0.55;
/**
 * Opacity of the monsters drawn see-through in every style that has no art of its own for them, by entity type: the
 * wisp and the ghost pass through walls (seen through, the ghost fainter), and the floor mimic is all but invisible
 * on the floor, keeping a faint mark so it can still be found in the editor.
 */
const MONSTER_DRAW_ALPHA: Readonly<Record<string, number>> = { wisp: 0.7, ghost: 0.55, floor_mimic: 0.2 };
/**
 * Whether cells with stacked layers under the shown one get a corner marker. Off in play; meant for
 * the CC3D editor, which turns it on for its own canvas.
 */
const HIDDEN_LAYER_MARKER_DEFAULT = false;

/** Sprite padding around a glowing shape, as a multiple of the strongest blur radius. */
const GLOW_PAD_FACTOR = 2;

/** The retro sprite style is usable once this sprite and this palette ramp exist. */
const RETRO_READY_SPRITE = RETRO_SPRITE.floor;
const RETRO_READY_RAMP = 'floor';
/** Prefix of the console report when the retro palettes or sprites fail validation. */
const RETRO_INVALID_REPORT = 'Retro sprites rejected, using the flat retro drawer:';
/** Prefix of the console report when the 32-Bit ramps cannot be derived and 16-Bit sprites are used. */
const RETRO32_INVALID_REPORT = '32-Bit Retro ramps unavailable, using the 16-Bit sprites:';
/** Smallest sprite cache the 32-Bit style may be given. */
const RETRO32_MIN_CACHE_ENTRIES = 1;
const ITEM_BOB_SPEED = 0.1;
const ITEM_BOB_AMPLITUDE_TILE = 0.04;

/** Monsters alternate between two walk frames every this many reference frames. */
const MONSTER_FRAME_TICKS = 10;
const WALK_FRAMES = 2;
/** Below this distance (in tiles) from its cell, a sprite counts as standing still. */
const MOVING_EPSILON_TILES = 0.02;

/** Lights are gathered from terrain this many tiles beyond the view, so their glow can reach in. */
const LIGHT_MARGIN_TILES = 2;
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


/** Outline of a block standing on a target, in tile units: inset from the block edge and width. */
const BLOCK_ON_TARGET_OUTLINE = { inset: 0.14, width: 0.07 };
/** The player's shadow shrinks by this much per tile of hop height. */
const PLAYER_SHADOW_SHRINK = 2.5;
/** Ground shadow under floating items, as fractions of a tile; it shrinks as the item bobs up. */
const ITEM_SHADOW = { y: 0.86, rx: 0.22, ry: 0.06, shrinkPerTile: 4 } as const;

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

/** True when a canopy covers one of the cells a player at (x, y), maybe between two cells, is over. */
function isUnderCanopy(canopies: ReadonlySet<number> | undefined, at: Readonly<GridPoint>, mapWidth: number): boolean {
  if (!canopies || canopies.size === 0) return false;
  // A settled position stays a rounding error away from its cell, which must not count as the next one.
  const cells = (value: number): number[] => [Math.floor(value + MOVING_EPSILON_TILES), Math.ceil(value - MOVING_EPSILON_TILES)];
  return cells(at.y).some((y) => cells(at.x).some((x) => canopies.has(y * mapWidth + x)));
}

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
  // The piece standing on each shown clone machine this frame, by cell key; it is drawn with its machine.
  private readonly machineOccupants: Map<number, RuntimeEntity> = new Map();
  private hiddenLayerMarkers: boolean = HIDDEN_LAYER_MARKER_DEFAULT;
  private readonly panelLayerCache = new Map<string, readonly RetroLayer[]>();
  private lastLevelId: string = '';

  private readonly particles: Particle[] = [];
  private readonly shockwaves: ShockwaveRing[] = [];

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
  private blueWallJoinTiles: ReadonlySet<string> = new Set();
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
  /** What the extracted terrain painters read from this renderer; every member is evaluated when the painter asks. */
  private readonly terrainEnv: TerrainArtEnv = {
    pal: () => this.pal(),
    settings: () => this.getSettings(),
    isHdVector: () => this.isHdVector(),
    glow: () => this.descriptor().glow,
    timeTick: () => this.timeTick,
    animFrame: () => this.animFrame,
    styleId: () => this.style,
    reducedMotion: () => this.reducedMotion,
    revealsHiddenWalls: () => this.frameRevealsHiddenWalls,
    shadowCasters: () => this.shadowCasterTiles,
    floorShadows: () => this.descriptor().floorShadows,
    gradientBands: () => this.descriptor().finish?.gradientBands ?? 0,
    signalPowered: (neighbours) => this.isSignalPowered(neighbours),
    counterAt: (neighbours) => this.counterCountAt(neighbours),
    iceBend: (tileId) => this.iceBend(tileId),
    sprite: (key, width, height, pad, paint) => this.getSprite(key, width, height, pad, paint),
    glowPad: () => this.glowPad(),
    ditherPatterns: this.ditherPatterns
  };
  /** What the extracted cell overlay painters read from this renderer; the delegated methods are routed back here. */
  private readonly cellOverlayEnv: CellOverlayEnv = {
    pal: () => this.pal(),
    settings: () => this.getSettings(),
    isHdVector: () => this.isHdVector(),
    closedTrackAlpha: () => this.descriptor().closedTrackAlpha,
    glow: () => this.descriptor().glow,
    railDrawCells: () => this.railDrawCells,
    blockCellsWidth: () => this.blockCellsWidth,
    hiddenLayerMarkers: () => this.hiddenLayerMarkers,
    isBlockCovered: (x, y) => this.isBlockCovered(x, y),
    activeTheme: () => this.getActiveTheme(),
    runewardPainters: () => this.runewardPainters(),
    runewardArt: () => this.runewardArt(),
    retroSpritesReady: () => this.retroSpritesReady(),
    panelLayerCache: this.panelLayerCache,
    drawRetroLayers: (ctx, layers, x, y, size) => this.drawRetroLayers(ctx, layers, x, y, size),
    drawPanelBars: (ctx, edges, x, y, size) => this.drawPanelBars(ctx, edges, x, y, size),
    drawHiddenLayerMarker: (ctx, x, y, size) => this.drawHiddenLayerMarker(ctx, x, y, size),
    drawHiddenStateBadge: (ctx, closed, x, y, size) => this.drawHiddenStateBadge(ctx, closed, x, y, size),
    drawCanopy: (ctx, x, y, size) => this.drawCanopy(ctx, x, y, size),
    drawCellOverlay: (ctx, edges, marked, x, y, size, hiddenClosed) =>
      this.drawCellOverlay(ctx, edges, marked, x, y, size, hiddenClosed)
  };
  /** What the extracted link and path overlays read from this renderer; every member is evaluated when asked. */
  private readonly linkEnv: LinkOverlayEnv = {
    pal: () => this.pal(),
    settings: () => this.getSettings(),
    isHdVector: () => this.isHdVector(),
    glow: () => this.descriptor().glow,
    plannedPath: () => this.plannedPath,
    linkCasing: () => this.linkCasing(),
    hoveredGridPoint: () => this.hoveredGridPoint,
    showMechanismLinks: () => this.showMechanismLinks,
    objectivePoint: () => this.objectivePoint,
    terrainFeatures: () => this.terrainFeatures,
    poweredSignalCells: () => this.poweredSignalCells,
    blockCellsWidth: () => this.blockCellsWidth,
    pixelCables: () => this.descriptor().lowResScene,
    timeTick: () => this.timeTick,
    isBlockCovered: (x, y) => this.isBlockCovered(x, y),
    // A board with cased lines ignores the theme, and so does its path: theme accents are not made for the casing.
    activeTheme: () => (this.linkCasing() ? undefined : this.getActiveTheme()),
    drawWiredMark: (ctx, x, y, size) => this.drawWiredMark(ctx, x, y, size)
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
  /** What the extracted retro blit helpers read from this renderer; the canvas maps are shared by reference. */
  private readonly retroBlitEnv: RetroBlitEnv = {
    settings: () => this.getSettings(),
    animFrame: () => this.animFrame,
    themeId: () => this.themeId,
    reducedMotion: () => this.reducedMotion,
    effectsActive: () => this.effectsActive(),
    spriteStyle: () => this.getSpriteStyle(),
    retroExtent: (spec) => this.getRetroExtent(spec),
    retroSceneCtx: () => this.retroSceneCtx,
    getRetroCanvas: (layers, shadowSignature) => this.getRetroCanvas(layers, shadowSignature),
    retroCanvases: this.retroCanvases,
    retroShineCanvases: this.retroShineCanvases
  };
  /** Style id the cached shadow extent was computed for. */
  private retroExtentStyle = '';
  /** Low resolution canvas the retro scene is drawn on, one pixel per sprite pixel. */
  private retroScene: HTMLCanvasElement | null = null;
  private retroSceneCtx: CanvasRenderingContext2D | null = null;
  /** Bend geometry per corner ice tile id, null for ice that slides straight. */
  private readonly iceBends: Map<string, IceBendGeometry | null> = new Map();

  /** Sokoban skin images, once the app has installed them; null in tests that do not. */
  private skinLoader: SokobanSkinLoader | null = null;
  /** The painted sheets by id; each is loaded only once its style or its hero is on screen. */
  private paintedAtlases: Partial<Record<RasterAtlasId, PaintedAtlas>> = {};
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
  /** What the extracted effect painters read from this renderer; the arrays are shared by reference. */
  private readonly fxEnv: FxEnv = {
    pal: () => this.pal(),
    settings: () => this.getSettings(),
    isHdVector: () => this.isHdVector(),
    glow: () => this.descriptor().glow,
    particles: this.particles,
    shockwaves: this.shockwaves,
    lights: this.lights,
    timeTick: () => this.timeTick,
    reducedMotion: () => this.reducedMotion,
    runewardPainters: () => this.runewardPainters(),
    runewardArt: () => this.runewardArt()
  };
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
    const left = this.descriptor().rasterAtlas;
    this.style = style;
    if (left !== null && left !== this.descriptor().rasterAtlas) {
      const hero = this.shownHero();
      if (hero === null || heroAtlasOf(hero) !== left) this.paintedAtlases[left]?.releaseCells();
    }
    void this.ensureHeroArt();
  }

  public toggleStyle(): GraphicsStyle {
    this.setStyle(nextRenderStyle(this.style).id);
    return this.style;
  }

  /** Installs the loader of the Sokoban skin images. */
  public setSkinLoader(loader: SokobanSkinLoader | null): void {
    this.skinLoader = loader;
  }

  /** Installs the painted art the painted styles and heroes draw with once it has loaded. */
  public setPaintedAtlases(atlases: Partial<Record<RasterAtlasId, PaintedAtlas>>): void {
    this.paintedAtlases = atlases;
    void this.ensureHeroArt();
  }

  /** Which skins of its own the active style offers. */
  public characterFamily(): CharacterFamily {
    const { id, rasterAtlas, painterSet } = this.descriptor();
    if (rasterAtlas !== null) return 'heroes';
    if (painterSet === 'runeward') return 'runeward';
    return id === HERO_VECTOR_STYLE_ID ? 'heroes' : 'none';
  }

  /** The hero the default skin draws in the active style, or null where it draws the stock player. */
  public stockHero(): HeroSkinId | null {
    const atlas = this.descriptor().rasterAtlas;
    return atlas === null ? null : PAINTED_ATLAS_HEROES[atlas].stockHero;
  }

  private shownPlayerSkin(): PlayerSkinId {
    return effectivePlayerSkin(this.playerSkin, this.characterFamily(), this.stockHero());
  }

  /** The painted hero the active style draws for the chosen skin, whether or not its sheet has arrived. */
  private shownHero(): HeroSkinId | null {
    if (this.characterFamily() !== 'heroes') return null;
    const skin = this.shownPlayerSkin();
    return skin === DEFAULT_PLAYER_SKIN ? this.stockHero() : heroSkinOf(skin);
  }

  /**
   * Asks for the hero sheet once a hero can be on screen; a failed load is tried again by the next call. Resolves
   * false only when the hero on screen is left without its sheet.
   */
  public ensureHeroArt(): Promise<boolean> {
    const hero = this.shownHero();
    const needed = hero !== null;
    const id = hero === null ? this.descriptor().rasterAtlas : heroAtlasOf(hero);
    const atlas = id === null ? undefined : this.paintedAtlases[id];
    if (!atlas) return Promise.resolve(true);
    return atlas.loadHeroes().then((loaded) => loaded || !needed);
  }

  /** The hero to paint now: the one shown, once its sheet is usable and there are colours for the states. */
  private usableHero(): { readonly hero: HeroSkinId; readonly art: RunewardArtConfig; readonly cells: RasterCells } | null {
    const hero = this.shownHero();
    if (hero === null) return null;
    const cells = this.paintedAtlases[heroAtlasOf(hero)]?.cells;
    if (!cells?.has(heroStandingCell(hero))) return null;
    const art = this.runewardArt();
    return art ? { hero, art, cells } : null;
  }

  /** Forgets every picture made without the art that has just arrived. */
  public onRasterArtChanged(): void {
    this.runewardCache?.clear();
    this.terrainCacheKey = '';
    this.restartFrameBudget();
  }

  /** True while the active style draws with painted art. */
  public isRasterArtActive(): boolean {
    return this.rasterAtlas() !== null;
  }

  /** The painted art of the active style once it is usable, else null. */
  private rasterAtlas(): { readonly cells: RasterCells; readonly kit: PaintedKit } | null {
    const id = this.descriptor().rasterAtlas;
    if (id === null) return null;
    const atlas = this.paintedAtlases[id];
    return atlas?.ready ? { cells: atlas.cells, kit: PAINTED_KITS[id] } : null;
  }

  /** The dark line the active style strokes under links and the path, on the board and in the editor. */
  public linkCasing(): LinkCasing | undefined {
    return this.rasterAtlas()?.kit.marks.linkCasing;
  }

  /** Part of the cache keys that changes when painted art arrives; empty without it. */
  private rasterArtKey(): string {
    const atlas = this.rasterAtlas();
    return atlas ? `art${atlas.cells.version}` : '';
  }

  /**
   * The surroundings of a cell for a caller outside a frame (the level editor), when the style needs them to draw
   * continuous textures and walls; undefined for every other style, which keeps the free-standing tile.
   */
  public editorNeighbours(terrain: readonly (readonly string[])[], x: number, y: number): TileNeighbours | undefined {
    if (this.descriptor().rasterAtlas === null) return undefined;
    this.syncTileSets(this.getSettings());
    return tileNeighbours(terrain, x, y, this.wallJoinTiles, this.shadowCasterTiles, { tileIds: this.blueWallJoinTiles });
  }

  /**
   * One string that changes whenever how the same cells look changes (style, theme, player skin, quality):
   * a caller that keeps a picture of the map compares it to know the picture is stale.
   */
  public getAppearanceKey(): string {
    const painted = this.usableHero();
    const heroArt = painted ? `hero${painted.cells.version}` : '';
    return [this.getStyle(), this.getThemeId(), this.shownPlayerSkin(), this.getQuality(), this.rasterArtKey(), heroArt].join('|');
  }

  public getPlayerSkin(): PlayerSkinId {
    return this.playerSkin;
  }

  public setPlayerSkin(skin: PlayerSkinId): void {
    this.playerSkin = skin;
    void this.ensureHeroArt();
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
    if (!this.runewardArt()) return null;
    const atlas = this.rasterAtlas();
    return atlas ? composePaintedPainters(atlas.cells, atlas.kit) : RUNEWARD_PAINTERS;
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
    const art = validRunewardArt(variant === null ? game.runewardArt : game.runewardArtVariants?.[variant]);
    const atlas = art && this.rasterAtlas();
    return atlas ? withPaintedSurface(art, atlas.cells, atlas.kit, resolveDungeonBiome(game.graphics, this.themeId)) : art;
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

    const fxKey = colorKey === SPLASH_ACID_COLOR_KEY ? SPLASH_ACID_COLOR_KEY : FX_COLOR_KEYS[kind];
    const primaryColor = fxKey ? pal[fxKey] : (colorKey && pal[colorKey]) || pal.yellow;

    if (kind === 'explosion') {
      this.shakeIntensity = this.reducedMotion ? 0 : settings.screenShakeExplosion;
    }

    // Shockwaves and particle bursts are pure motion: skipped under reduced motion and in styles without effects.
    if (this.reducedMotion || !this.effectsActive()) return;

    spawnBurst(this.fxEnv, kind, gridX, gridY, primaryColor, pal, settings);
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
    // A style with painted art of its own keeps its own crates: the image skin stays off there.
    this.skinActive =
      this.skinEnabled && engine.getLevel().winRule === 'targets' && (this.skinLoader?.ready ?? false) && !this.isRasterArtActive();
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
    // Set when the whole level is shown in the area the phone overlay leaves free.
    let wholeLevel = false;
    if (this.fitMode === 'level') {
      const fitW = ctx.canvas.width;
      const fitH = ctx.canvas.height;
      const fitSide = Math.max(1, Math.min(fitW, fitH));
      const r = this.fitReserve;
      // Only the floating joystick layout measures a strip on top. A closer row count than the
      // default is the player's choice of large tiles and keeps them.
      const floating = r.top > 0 && wantedRows >= gridCfg.viewportWidth;
      // The canvas buffer is in device pixels; the smallest readable tile is stated in CSS pixels.
      const cssWidth = ctx.canvas.clientWidth;
      const pixelRatio = cssWidth > 0 ? fitW / cssWidth : 1;
      const fitTile = floating
        ? floatingFitTilePixelSize(
            fitW,
            fitH,
            mapWidth,
            mapHeight,
            wantedRows,
            r,
            FLOATING_FIT_MIN_TILE_CSS_PX * pixelRatio,
            LEVEL_FIT_MAX_ZOOM,
            LEVEL_FIT_MIN_TILES_SHORT_SIDE
          )
        : levelTilePixelSize(
            fitW,
            fitH,
            mapWidth,
            mapHeight,
            wantedRows,
            r,
            LEVEL_FIT_MAX_ZOOM,
            LEVEL_FIT_MIN_TILES_SHORT_SIDE
          );
      // Half a pixel of tolerance: the contain size times the map is the free span up to rounding.
      wholeLevel =
        floating &&
        mapWidth * fitTile <= fitW * (1 - r.left - r.right) + 0.5 &&
        mapHeight * fitTile <= fitH * (1 - r.top - r.bottom) + 0.5;
      targetTiles = fitSide / fitTile;
      const mapFits = mapWidth * fitTile <= fitW && mapHeight * fitTile <= fitH;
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
    // A whole level is centred in the free area itself: the half tile of air of the camera insets
    // would push an edge of a map that exactly fills it off the canvas.
    const insets = wholeLevel ? this.fitReserve : this.cameraInsets;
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
    this.collectMachineOccupants(engine, terrain, entities, mapWidth);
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

    const animatedTiles = this.activeAnimatedTiles();
    const runewardStyle = this.runewardPainters() !== null;
    const hiddenCells = this.hiddenWallCells();
    const animNeighbours = this.animNeighbours;
    for (const cell of this.terrainFeatures.animatedCells) {
      if (cell.x < startTileX || cell.x > endTileX || cell.y < startTileY || cell.y > endTileY) continue;
      if (!animatedTiles.has(cell.tileId)) continue;
      if (this.isBlockCovered(cell.x, cell.y)) continue;
      if (this.skinActive && this.skinLoader?.getTerrain(cell.tileId)) continue;
      const px = originX + Math.floor((cell.x - region.x0) * unit);
      const py = originY + Math.floor((cell.y - region.y0) * unit);
      animNeighbours.hash = cellHash(cell.x, cell.y);
      animNeighbours.cx = cell.x;
      animNeighbours.cy = cell.y;
      // A retro or Runeward animated tile redraws its floor shadow, which the frame would otherwise cover.
      animNeighbours.shadowMask = lowRes || runewardStyle ? neighbourMask(terrain, cell.x, cell.y, this.shadowCasterTiles, false, hiddenCells) : 0;
      this.drawTile(sceneCtx, cell.tileId, px, py, drawSize, false, false, 'animated', animNeighbours);
    }

    drawCellOverlays(this.cellOverlayEnv, sceneCtx, engine, mapWidth, startTileX, endTileX, startTileY, endTileY, originX, originY, region, unit, drawSize);

    // A native level shows where its turrets fire at all times, under the beams and everything that stands on the floor.
    const level = engine.getLevel?.();
    const showLanes = level !== undefined && usesNativeRules(level);
    if (showLanes) {
      paintFloorCables(this.linkEnv, sceneCtx, engine, originX - region.x0 * unit, originY - region.y0 * unit, unit);
      const lanes = engine.getTurretLanes?.();
      if (lanes !== undefined && lanes.length > 0) paintTurretLanes(this.art, sceneCtx, lanes, originX, originY, region, unit, this.linkCasing());
    }
    this.drawLaserBeams(sceneCtx, engine, entities, terrain, originX, originY, region, unit, !lowRes, showLanes);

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
          this.drawItem(sceneCtx, itemId, px, py, drawSize, terrain[my]?.[mx]);
          if (lit) this.addLight(itemId, mx - camX, my - camY, tilePixelSize, settings);
        }
      }
    }

    const litCharges = engine.getLitCharges?.();
    if (litCharges !== undefined) {
      paintChargeFuses(
        this.fxEnv,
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
      paintBlockSplashes(this.fxEnv, sceneCtx, blockSplashes, (cx, cy) =>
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
        if (this.machineOccupants.get(ent.y * mapWidth + ent.x) === ent) {
          // Drawn smaller, with its machine, once every entity has moved.
        } else if (skinned) {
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

    this.drawCloneMachines(sceneCtx, engine, mapWidth, startTileX, endTileX, startTileY, endTileY, originX, originY, region, unit, lowRes);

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
    if (!lowRes) drawPlannedPath(this.linkEnv, ctx, camX, camY, tilePixelSize, settings);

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
    // The light around a painted hero lights the floor, not the figure: it is drawn once the light is down, unless a
    // canopy, which is drawn before the light, has to stay over it.
    const figureAboveLight =
      lit &&
      !lowRes &&
      this.usableHero() !== null &&
      !isUnderCanopy(engine.getCanopyCells?.(), this.visualPlayerPos, mapWidth);
    const controlledCharacter = this.playerCharacter;
    const drawControlledPlayer = (): void => {
      this.playerCharacter = controlledCharacter;
      // With other players on the map, a ring under the controlled one tells which one the keys move.
      if ((engine.getParkedPlayers?.()?.length ?? 0) > 0) drawControlledRing(this.art, sceneCtx, spritePx, spritePy, unit);
      if (this.descriptor().rasterAtlas !== null && player.alive) paintPlayerRing(sceneCtx, spritePx, spritePy, unit);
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
        this.usesPosedPlayer() ? this.playerPoseExtras(engine) : undefined
      );
      // A held hurl stone is thrown the way the player faces: a chevron on that edge of his cell shows it (turn in place).
      if (player.alive && featuresFor(engine.getLevel()).turnInPlace && engine.holdsItem(STONE_ITEM_ID)) {
        this.drawAimChevron(sceneCtx, spritePx, spritePy - hop * unit, unit, player.dir, lowRes);
      }
    };
    if (!figureAboveLight) drawControlledPlayer();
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
          this.usesPosedPlayer() ? poseExtrasOf(other, null) : undefined
        );
      }
    }

    drawCanopies(this.cellOverlayEnv, sceneCtx, engine, mapWidth, startTileX, endTileX, startTileY, endTileY, originX, originY, region, unit, drawSize);

    if (lowCtx) {
      this.presentRetroScene(ctx, lowCtx.canvas, spriteScale);
      drawPlannedPath(this.linkEnv, ctx, camX, camY, tilePixelSize, settings);
    }

    if (lit) {
      this.addLight('player', this.visualPlayerPos.x - camX, this.visualPlayerPos.y - camY - hop, tilePixelSize, settings);
      const pal = this.pal();
      const own = this.styleLighting();
      this.lighting.render(
        ctx,
        this.lights,
        { ambient: own?.ambient ?? pal.lightAmbient, mask: pal.lightMask, vignette: pal.vignetteShade },
        {
          ambientAlpha: own?.ambientAlpha ?? settings.lightingAmbientAlpha,
          tintAlpha: settings.lightingTintAlpha,
          resolutionDivisor: settings.lightingResolutionDivisor,
          vignetteAlpha: settings.vignetteAlpha,
          vignetteInnerRatio: settings.vignetteInnerRatio
        }
      );
    } else if (this.isLcdEnabled()) {
      this.drawLcdGrid(ctx, spriteScale, settings);
    }
    if (figureAboveLight) drawControlledPlayer();
    this.drawStyleOverlay(ctx, tilePixelSize, settings);

    drawMechanismLinksAndObjective(this.linkEnv, ctx, engine, camX, camY, tilePixelSize);

    if (this.effectsActive()) {
      updateAndDrawEffects(this.fxEnv, ctx, camX, camY, tilePixelSize, frameScale, settings);
    }

    ctx.restore();

    const half = tilePixelSize / 2;
    this.drawIris(ctx, engine, playerPx + half, playerPy + half, tilePixelSize, frameScale, settings);
  }

  /**
   * A clone machine is not covered by the piece standing on it: keeps that piece aside, to draw it on the machine,
   * and takes the cell out of the covered ones so the machine, its hover and its link line show.
   */
  private collectMachineOccupants(engine: PlayEngine, terrain: string[][], entities: RuntimeEntity[], mapWidth: number): void {
    this.machineOccupants.clear();
    const level = engine.getLevel();
    for (const ent of entities) {
      if (!showsCloneMachine(level, terrain[ent.y]?.[ent.x]) || isPhasingEntityType(ent.type)) continue;
      const cell = ent.y * mapWidth + ent.x;
      // The engine takes the first one too.
      if (!this.machineOccupants.has(cell)) this.machineOccupants.set(cell, ent);
    }
    for (const cell of this.machineOccupants.keys()) this.blockCells.delete(cell);
  }

  /** The piece each clone machine in view makes, at a reduced size on it, then the clamps and exit arrows. */
  private drawCloneMachines(
    ctx: CanvasRenderingContext2D,
    engine: PlayEngine,
    mapWidth: number,
    startTileX: number,
    endTileX: number,
    startTileY: number,
    endTileY: number,
    originX: number,
    originY: number,
    region: { readonly x0: number; readonly y0: number },
    unit: number,
    lowRes: boolean
  ): void {
    for (const { x, y } of this.terrainFeatures.cloneMachines) {
      if (x < startTileX || x > endTileX || y < startTileY || y > endTileY) continue;
      const occupant = this.machineOccupants.get(y * mapWidth + x);
      const product = cloneProduct(engine, x, y, occupant);
      if (product === null) continue;
      const px = originX + Math.floor((x - region.x0) * unit);
      const py = originY + Math.floor((y - region.y0) * unit);
      if (product.type !== null) {
        const size = Math.round(unit * MACHINE_PIECE_SCALE);
        // A piece on its way into the machine still glides, from where the entity loop has it.
        const at = (occupant && this.visualEntityPos.get(occupant.uid)) ?? { x, y };
        let left = px + (at.x - x) * unit + (unit - size) / 2;
        let top = py + (at.y - y) * unit + (unit - size) / 2;
        if (lowRes) {
          left = Math.round(left);
          top = Math.round(top);
        }
        const facing =
          occupant?.facing ?? (product.dirs.length === 1 ? product.dirs[0] : (occupant?.dir ?? product.dirs[0]));
        const skinned = this.skinActive ? (this.skinLoader?.getEntity(product.type) ?? null) : null;
        if (skinned) this.drawSkinLayers(ctx, skinned, left, top, size);
        else this.drawEntity(ctx, product.type, facing, left, top, size);
      }
      paintCloneMachineMarks(ctx, this.pal(), px, py, unit, product.dirs, lowRes);
    }
  }

  /** The lighting the current style sets for itself, if it sets any. */
  private styleLighting(): StyleLighting | undefined {
    const key = this.descriptor().transformKey;
    if (!key) return undefined;
    return (ConfigRegistry.getGame().renderStylePalettes?.[key] as StylePaletteData | undefined)?.lighting;
  }

  /**
   * Adds the light of `id` (a tile, item, monster or 'player') centred on the cell whose
   * top-left corner is (gx, gy) in tiles from the camera, when that id gives off light.
   */
  private addLight(id: string, gx: number, gy: number, tilePixelSize: number, settings: RenderSettings): void {
    addLightTo(this.fxEnv, id, gx, gy, tilePixelSize, settings);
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
    const cacheKey = `${this.style}|${this.getSpriteStyle()?.spec.id ?? ''}|${this.themeId}|${tilePixelSize}|${skinKey}|${revealKey}|${this.rasterArtKey()}`;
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
    const blueJoin: BlueWallJoin = { tileIds: this.blueWallJoinTiles, isCovered: (x, y) => this.isBlockCovered(x, y) };
    const hiddenCells = this.hiddenWallCells();
    for (let my = region.y0; my <= region.y1; my++) {
      for (let mx = region.x0; mx <= region.x1; mx++) {
        const px = Math.floor((mx - region.x0) * tilePixelSize);
        const py = Math.floor((my - region.y0) * tilePixelSize);
        // A block hides the terrain under it. Neighbours still read the real terrain for shadows, except in a style
        // whose kit sets hidesCoveredWalls: there a covered wall is left out of their wall and shadow masks.
        const tileId = this.isBlockCovered(mx, my) ? 'floor' : terrain[my]?.[mx] || 'floor';
        if (this.skinActive) {
          const skinLayers = this.skinLoader?.getTerrain(tileId);
          if (skinLayers) {
            this.drawSkinLayers(cacheCtx, skinLayers, px, py, drawSize);
            if (this.frameRevealsHiddenWalls && HIDDEN_WALL_TILES.has(tileId)) {
              paintHiddenWallMarker(cacheCtx, tileId === APPEARING_WALL_TILE ? this.pal().yellow : this.pal().wallBase, px, py, drawSize);
            }
            continue;
          }
        }
        const isClosedTrap = tileId === 'trap' || tileId === WIRED_TRAP_TILE || tileId === SEALED_TRAP_TILE ? engine.isCellClosedTrap(mx, my) : false;
        const neighbours = tileNeighbours(terrain, mx, my, this.wallJoinTiles, this.shadowCasterTiles, blueJoin, hiddenCells);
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
    this.blueWallJoinTiles = new Set(settings.blueWallJoinTiles);
    this.shadowCasterTiles = new Set(settings.shadowCasterTiles);
    this.litTiles = new Set(Object.keys(settings.lightSources));
  }

  /** The cells no neighbourhood may see, in a style that hides the walls under blocks; undefined in every other. */
  private hiddenWallCells(): ((x: number, y: number) => boolean) | undefined {
    // Read from the style rather than the loaded art: the drawn stand-in has walls with a front and shadows too.
    const id = this.descriptor().rasterAtlas;
    return id !== null && PAINTED_KITS[id].hidesCoveredWalls ? (x, y) => this.isBlockCovered(x, y) : undefined;
  }

  /** True when a pushable block currently sits on the cell. */
  private isBlockCovered(x: number, y: number): boolean {
    return this.blockCells.has(y * this.blockCellsWidth + x);
  }

  /** The tiles that move in the active style: the set of its Runeward painters, else that of the shared drawing. */
  private activeAnimatedTiles(): ReadonlySet<string> {
    const runeward = this.runewardPainters();
    if (runeward) return runeward.animatedTiles;
    if (this.descriptor().sprite === null) return MODERN_MOVING_TILES;
    if (this.retroSpritesReady() && !this.skinActive) return RETRO_SPRITE_MOVING_TILES;
    return RETRO_MOVING_TILES;
  }

  /** Whether `pass` is the one that paints the cell of `tileId` last, where the mark of a look-alike goes. */
  private paintsLast(tileId: string, pass: TilePass): boolean {
    return pass === 'all' || (pass === 'animated') === this.activeAnimatedTiles().has(tileId);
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
    const artId = tileId === NATIVE_SLIME_TILE_ID ? NATIVE_SLIME_ART_ID : tileId;
    this.drawTileArt(ctx, artId, x, y, size, isEditor, isClosedTrap, pass, neighbours);
  }

  /** Draws the art of an id as it is: a look-alike asks for the art of its model, never for the look of the native tile. */
  private drawTileArt(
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
    // A reserved Chip's Challenge 2 terrain looks the same in every style.
    if (isCc2Id(tileId)) {
      if (pass !== 'animated') paintCc2Placeholder(ctx, tileId, x, y, size);
      return;
    }
    // A Chip's Challenge 2 track cell is the floor of the style with its tracks drawn over it, in every style.
    if (ConfigRegistry.getTile(tileId).railJunction === true) {
      this.drawTile(ctx, FLOOR_TILE_ID, x, y, size, isEditor, isClosedTrap, pass, neighbours);
      if (pass !== 'animated') paintJunctionTrack(this.cellOverlayEnv, ctx, x, y, size, neighbours);
      return;
    }
    const runewardTile = this.runewardPainters();
    const runewardPaint = runewardTile ? findRunewardPainter(runewardTile.tiles, tileId) : undefined;
    if (runewardPaint) {
      const env = this.runewardEnv(this.runewardArt() as RunewardArtConfig, this.isSignalPowered(neighbours), this.counterCountAt(neighbours));
      runewardPaint(ctx, x, y, size, pass, neighbours, env, isEditor, isClosedTrap);
      if (isEditor && tileId === FAKE_BLUE_WALL_TILE) {
        ctx.fillStyle = this.rasterAtlas()?.kit.marks.fakeWall ?? this.pal().yellow;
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
        paintHiddenWallMarker(ctx, tileId === APPEARING_WALL_TILE ? pal.yellow : pal.wallBase, x, y, size);
        ctx.restore();
      }
      return;
    }
    const railSides = ConfigRegistry.getTile(tileId).railSides;
    if (railSides !== undefined) {
      // Outside Runeward, a rail piece is the floor of the style with a track drawn over it.
      this.drawTile(ctx, FLOOR_TILE_ID, x, y, size, isEditor, isClosedTrap, pass, neighbours);
      if (pass !== 'animated') paintRailTrack(this.cellOverlayEnv, ctx, tileId, railSides, x, y, size);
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
      this.drawTileArt(ctx, terrainVariant.base, x, y, size, isEditor, isClosedTrap, pass, neighbours);
      if (this.paintsLast(tileId, pass) && drawsMark(terrainVariant.mark, { isEditor: isEditor || !this.inFrame, importedLevel: this.frameImportedLevel })) {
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
      const alpha = this.descriptor().sprite === null ? FLOATING_BLOCK_ALPHA.vector : FLOATING_BLOCK_ALPHA.sprite;
      if (this.paintsLast(tileId, pass)) paintCc3dFloatingBlock(ctx, floatingColor, x, y, size, this.cc3dTools(ctx), alpha);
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
        drawModernTile(this.terrainEnv, ctx, tileId, x, y, size, isClosedTrap, theme, pass, neighbours);
        return;
      }
      drawLegacyTile(this.terrainEnv, ctx, tileId, x, y, size, isEditor, isClosedTrap, pass, neighbours);
      return;
    }

    if (this.retroSpritesReady()) {
      this.drawRetroSpriteTile(ctx, tileId, x, y, size, isEditor, isClosedTrap, pass, neighbours);
    } else {
      drawLegacyTile(this.terrainEnv, ctx, tileId, x, y, size, isEditor, isClosedTrap, pass, neighbours);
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

  /** A track cell of a level being edited: the floor of the style with the real segments of the cell over it (the editor has no engine to ask). */
  public drawTrackCell(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, mask: number, active: number, neighbours?: Readonly<TileNeighbours>): void {
    this.drawTile(ctx, FLOOR_TILE_ID, x, y, size, true, true, 'all', neighbours);
    paintJunctionSegments(this.cellOverlayEnv, ctx, x, y, size, mask, active);
  }

  /** The live count of the counter gate being drawn; undefined in the editor and for any other cell. */
  private counterCountAt(neighbours: Readonly<TileNeighbours>): number | undefined {
    // The editor gives cell positions too, so only a frame of a running level may read the counts.
    if (!this.inFrame || neighbours.cx === undefined || neighbours.cy === undefined) return undefined;
    return this.counterValues?.get(neighbours.cy * this.blockCellsWidth + neighbours.cx);
  }

  /** Whether the signal node of the cell being drawn is on; false in the editor, which has no running level. */
  private isSignalPowered(neighbours: Readonly<TileNeighbours>): boolean {
    if (!this.inFrame || neighbours.cx === undefined || neighbours.cy === undefined) return false;
    return this.poweredSignalCells?.has(neighbours.cy * this.blockCellsWidth + neighbours.cx) === true;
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
    const painted = this.rasterAtlas();
    const art = painted && this.runewardArt();
    if (!painted || !art) {
      drawPanelBarsOf(this.cellOverlayEnv, ctx, edges, x, y, size);
      return;
    }
    ctx.save();
    ctx.translate(x, y);
    paintIronBars(ctx, size, art, edges, painted.kit.marks.ironBar);
    ctx.restore();
  }

  /** A small corner triangle on a cell whose stack holds layers under the shown one. */
  private drawHiddenLayerMarker(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
    drawHiddenLayerMarkerOf(this.cellOverlayEnv, ctx, x, y, size);
  }

  /** A small square in the opposite corner: filled when the hidden terrain is stored closed, outlined when open. */
  private drawHiddenStateBadge(ctx: CanvasRenderingContext2D, closed: boolean, x: number, y: number, size: number): void {
    drawHiddenStateBadgeOf(ctx, closed, x, y, size);
  }

  /** Turns the stacked-layer corner marker on or off (the level editor shows it, play does not). */
  public setHiddenLayerMarkers(visible: boolean): void {
    this.hiddenLayerMarkers = visible;
  }

  /**
   * A CC2 canopy over one cell: a semi-opaque roof of the style's wall colour with diagonal rafters. It hides
   * what lies under it, and the level editor draws it too.
   */
  public drawCanopy(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
    drawCanopyOf(this.cellOverlayEnv, ctx, x, y, size);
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
    drawCellOverlayOf(this.cellOverlayEnv, ctx, edges, marked, x, y, size, hiddenClosed);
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

  /** The canvas of a layer stack with its floor shadow, composed on first use; null without a DOM. */
  private getRetroCanvas(layers: readonly RetroLayer[], shadowSignature: number): HTMLCanvasElement | null {
    return composeRetroCanvas(this.retroBlitEnv, layers, shadowSignature);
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
    drawRetroLayersWith(this.retroBlitEnv, ctx, layers, x, y, size, shadowSignature, shine);
  }


  /** The wired mark of a cell a signal link ends on, in the palette of the active style. */
  public drawWiredMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
    const pal = this.pal();
    paintWiredMark(ctx, x, y, size, { body: pal.linkSignal, edge: pal.wallShadow });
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
      def: ConfigRegistry.getTile(tileId === NATIVE_SLIME_ART_ID ? NATIVE_SLIME_TILE_ID : tileId),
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
      phase: retroPhase(this.animFrame),
      reducedMotion: this.reducedMotion
    });
    const shadow =
      !this.descriptor().floorShadows || this.shadowCasterTiles.has(tileId) ? 0 : retroShadowSignature(neighbours.shadowMask);
    this.drawRetroLayers(ctx, layers, x, y, size, shadow);
  }

  /** Bend geometry of a corner ice tile, read once per tile id from its definition; null for plain ice. */
  private iceBend(tileId: string): IceBendGeometry | null {
    const cached = this.iceBends.get(tileId);
    if (cached !== undefined) return cached;
    const bend = iceBendGeometry(ConfigRegistry.getTile(tileId));
    this.iceBends.set(tileId, bend);
    return bend;
  }

  public drawItem(
    ctx: CanvasRenderingContext2D,
    itemId: string,
    x: number,
    y: number,
    size: number,
    forceFloorId: string | null = null
  ): void {
    // A no-sign on a force floor shrinks into a corner, so the chevron under it stays readable (every style).
    if (isForceFloorTile(forceFloorId) && isNoSignItemId(itemId)) {
      const box = forceFloorSignBox(x, y, size, forceFloorId);
      ctx.save();
      ctx.fillStyle = FORCE_FLOOR_SIGN_BACKDROP_COLOR;
      ctx.beginPath();
      ctx.arc(box.x + box.size / 2, box.y + box.size / 2, box.size / 2, 0, FULL_TURN);
      ctx.fill();
      ctx.restore();
      this.drawItem(ctx, itemId, box.x, box.y, box.size);
      return;
    }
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
      if (itemVariant.base !== null) this.drawItem(ctx, itemVariant.base, x, y, size);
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
    round: boolean,
    lanesShown: boolean
  ): void {
    const laser = engine as PlayEngine & { getLitReceivers?(): readonly GridPoint[] };
    // Where the lanes are shown, a turret beam is that lane and is not painted a second time as a light beam.
    const cells = (lanesShown ? laser.getEmitterBeamCells?.() : undefined) ?? laser.getBeamCells?.() ?? [];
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

  /** True when the player is drawn by the character painter, which shows more than the walking pose. */
  private usesPosedPlayer(): boolean {
    return this.usesRunewardCharacters() || this.usableHero() !== null;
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
    const painted = this.usableHero();
    const runewardPlayer = this.runewardPainters()?.player ?? (painted ? RUNEWARD_PAINTERS.player : null);
    // The Julien skin keeps its own drawing in every style.
    if (runewardPlayer && this.playerSkin !== RUNEWARD_DEFERRED_PLAYER_SKIN) {
      const pose = completePose(
        { dir, inWater, alive, frame, hop },
        {
          ...extras,
          character: PLAYER_SKIN_RUNEWARD_CHARACTER[this.shownPlayerSkin()],
          ...(painted ? { raster: heroFigure(painted.cells, painted.hero, size) } : {})
        }
      );
      runewardPlayer(ctx, x, y, size, pose, this.runewardEnv(painted?.art ?? (this.runewardArt() as RunewardArtConfig)));
      return;
    }
    // Everywhere else a skin of another family looks like the default one.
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
    const maxEntries = this.getSettings().spriteCacheMaxEntries;
    while (this.sprites.size >= maxEntries && this.sprites.size > 0) {
      // Sizes change continuously while zooming. Evict the oldest inserted entry (FIFO):
      // memory stays bounded without the repaint burst of a full wipe, and a cache hit
      // stays free because it does not reorder the Map.
      const oldest = this.sprites.keys().next().value;
      if (oldest === undefined) break;
      this.sprites.delete(oldest);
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

  /**
   * The picture of a palette entry; the 'canopy' kind is a floor cell under the roof the editor draws (its id is unused).
   * With `plate` false an item is drawn on a transparent ground, for a panel that has its own background.
   */
  public renderIconToDataUrl(
    kind: 'tile' | 'item' | 'entity' | 'player' | 'canopy',
    id: string,
    dir: Direction = ICON_FACING,
    plate = true
  ): string {
    const iconSize = this.getSettings().iconPixelSize;
    const canvas = document.createElement('canvas');
    canvas.width = iconSize;
    canvas.height = iconSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    if (kind === 'tile') {
      this.drawTile(ctx, id, 0, 0, iconSize, true, true);
    } else if (kind === 'item') {
      if (plate) this.drawTile(ctx, FLOOR_TILE_ID, 0, 0, iconSize, true, true);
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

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

/**
 * UI tuning values that have no key in game.json. Optional game.json values
 * keep their fallback here so every default has a name.
 */

/** Difficulty range offered by the editor's level generator. */
export const EDITOR_GENERATOR_MIN_LEVEL = 1;
export const EDITOR_GENERATOR_MAX_LEVEL = 50;

/** How long the inspect pill and the link lines stay after a tap: a finger has no hover to leave. */
export const TOUCH_INSPECT_MS = 2500;

/** How long a transient status toast stays visible. */
export const TOAST_DURATION_MS = 4500;

/** Storage key suffix (under the game prefix) remembering whether the drawer's Advanced section is open. */
export const DRAWER_ADVANCED_STORAGE_SUFFIX = 'drawer_advanced_open';
/** Values stored under that key. */
export const DRAWER_ADVANCED_OPEN_VALUE = '1';
export const DRAWER_ADVANCED_CLOSED_VALUE = '0';

/**
 * Storage key suffix (under the game prefix) shared by every editor draft; each page appends its own tab id, so
 * a page only ever writes its own key. The colon keeps keys of earlier, unreleased schemes out of the listing.
 */
export const EDITOR_DRAFT_STORAGE_PREFIX = 'editor_draft:';
/** Quiet time after the last edit before the draft is written. */
export const EDITOR_DRAFT_WRITE_DELAY_MS = 1500;
/** Longest draft stored, in characters: measured 225k for a 128x128 Epoxy map and 536k for the largest corpus CC3D map (100x100), so about twice the largest. */
export const EDITOR_DRAFT_MAX_CHARS = 1_000_000;

/** Delay before an object URL handed to a download link is revoked. */
export const OBJECT_URL_REVOKE_DELAY_MS = 1000;

/** Fallbacks for the optional game.json "touch" section live with the other config defaults (src/config/constants.ts). */
export { TOUCH_DEFAULTS } from '../config/constants';

/**
 * Fraction of the swipe dead zone the anchor trails behind the finger, so a
 * 90 or 180 degree turn mid-drag registers immediately.
 */
export const SWIPE_ANCHOR_FOLLOW_RATIO = 0.55;

/** Fallbacks for optional game.json "timing" values. */
export const TIMING_DEFAULTS = {
  goldTimeRatio: 0.5,
  silverTimeRatio: 0.25,
  lowTimeWarningSeconds: 10,
  maxUndoSnapshots: 100,
  walkWaitSeconds: 5,
  walkLookaheadSteps: 2,
  walkForecastBudgetMs: 15,
  walkCatchUpTicks: 40,
  walkObjectiveExpansionBudget: 1200,
  walkStepAsideLimit: 2
} as const;

/** Fallback for the optional game.json "graphics" theme value. */
export const DEFAULT_THEME_ID = 'cyber_neon';
/** Theme setting meaning: each level shows its own theme. */
export const AUTO_THEME_ID = 'auto';

/** Gamepad handling (standard mapping). */
export const GAMEPAD_INDEX = 0;
export const GAMEPAD_AXIS_X = 0;
export const GAMEPAD_AXIS_Y = 1;
export const GAMEPAD_BUTTONS = {
  B: 1,
  START: 9,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15
} as const;

/** Canvas sizing. */
export const MIN_VIEWPORT_SYNC_PX = 64;
export const MAX_DEVICE_PIXEL_RATIO = 2;
export const CANVAS_RESIZE_TOLERANCE_PX = 2;

/** Number of digits shown on the LED counters of the HUD. */
export const HUD_COUNTER_DIGITS = 3;

/** CSS variable holding the accent colour of the biome on screen. */
export const BIOME_ACCENT_CSS_VAR = '--biome-accent';

/** Class that replays a short pop animation on a HUD element; removed when it ends. */
export const HUD_BUMP_CLASS = 'hud-bump';

/** Key items whose count is unlimited once collected. */
export const INFINITE_KEY_IDS: ReadonlySet<string> = new Set(['key_green']);

/** Editor defaults for a blank map. */
export const CUSTOM_LEVEL_ID_PREFIX = 'custom_';
export const EDITOR_DEFAULT_PASSWORD = 'EDIT';
export const EDITOR_PASSWORD_LENGTH = 4;
export const EDITOR_DEFAULT_TIME_LIMIT_SECONDS = 180;
export const EDITOR_DEFAULT_CHIPS_REQUIRED = 0;
export const EDITOR_DEFAULT_CLONE_TEMPLATE = 'dirt_block';
export const EDITOR_LINK_LINE_WIDTH = 2;
export const EDITOR_TRAP_LINK_COLOR = '#ffb300';
export const EDITOR_CLONE_LINK_COLOR = '#ff1744';
/** The line from a shot trigger to a shot launcher it fires (magenta), apart from the trap, clone and CC3D teleport link colours and the cursor outline. */
export const EDITOR_LAUNCHER_LINK_COLOR = '#e040fb';
/** Level editor: colour of the signal wires and of the devices a signal session can link. */
export const EDITOR_SIGNAL_LINK_COLOR = '#40c4ff';
/** Offset that puts a link line end at the center of its tile. */
export const EDITOR_TILE_CENTER_OFFSET = 0.5;
/** Terrain a wire tool places at each end of a link. */
export const EDITOR_TRAP_BUTTON_TILE = 'button_brown';
export const EDITOR_TRAP_TILE = 'trap';
export const EDITOR_CLONE_BUTTON_TILE = 'button_red';
export const EDITOR_CLONER_TILE = 'clone_machine';
export const EDITOR_SHOT_TRIGGER_TILE = 'shot_trigger';
/** The shot launcher tile the launcher wire tool places for each facing. */
export const EDITOR_SHOT_LAUNCHER_TILES: Readonly<Record<'N' | 'E' | 'S' | 'W', string>> = {
  N: 'shot_launcher_n',
  E: 'shot_launcher_e',
  S: 'shot_launcher_s',
  W: 'shot_launcher_w'
};
/** Largest tile the editor canvas shows, in CSS pixels; the smallest is the configured editor tile size. */
export const EDITOR_MAX_TILE_SIZE = 64;
/** CSS pixels one zoom step adds to or removes from the tile, and how many steps each way from the fit. */
export const EDITOR_ZOOM_TILE_STEP = 8;
export const EDITOR_ZOOM_STEPS_EACH_WAY = 6;
/** Mouse button number of a pen eraser. */
export const POINTER_ERASER_BUTTON = 5;
/** Pointer type reported for a finger; mouse and pen events keep the single-pointer path. */
export const POINTER_TYPE_TOUCH = 'touch';
/** A touch stroke younger than this is taken back when a second finger lands (a pan or pinch, not a paint); older ones are kept. */
export const EDITOR_TOUCH_STROKE_GRACE_MS = 250;
/** Change of the distance between two fingers, in CSS pixels, before the gesture counts as a pinch and not only a pan. */
export const EDITOR_TOUCH_PINCH_START_PX = 24;
/** Ratio of the finger distance to its reference that makes one zoom step (or its inverse for a step out). */
export const EDITOR_TOUCH_PINCH_STEP_RATIO = 1.25;
/** Largest finger travel, in CSS pixels, for a touch in a link session to still be a tap. */
export const EDITOR_TOUCH_TAP_SLOP_PX = 10;
/** A finger held this long on a paint stroke, without travelling past the tap slop, takes the stroke back and picks the cell (eyedropper). Longer than the stroke grace. */
export const EDITOR_TOUCH_LONG_PRESS_MS = 500;
/** Editor layout: the view width, in CSS pixels, under which it drops to two columns, then to one. */
export const EDITOR_TWO_COLUMN_BELOW_WIDTH = 1100;
export const EDITOR_ONE_COLUMN_BELOW_WIDTH = 680;
/** Editor layout: a view between the two widths, at least this many times taller than wide (a portrait tablet), shows one column. */
export const EDITOR_PORTRAIT_MIN_ASPECT = 1.15;
/** Delay after the last edit before the Check badge is recomputed. */
export const EDITOR_CHECK_DEBOUNCE_MS = 400;
/** Quiet time after the last keyboard cursor move before a screen reader is told what the cell holds. */
export const EDITOR_CELL_ANNOUNCE_DELAY_MS = 300;
/** Wheel travel, in CSS pixels, that makes one editor zoom step (trackpad deltas add up to it; a line or page wheel is one step per event). */
export const EDITOR_WHEEL_ZOOM_STEP_PX = 100;
/** Quiet time after the last palette search keystroke before a screen reader is told how many entries match. */
export const EDITOR_PALETTE_SEARCH_COUNT_DELAY_MS = 400;
/** How long the automatic check and the Check button may run before they are reported as skipped. */
export const EDITOR_AUTO_CHECK_TIMEOUT_MS = 15000;
/** How long the check before Test may run before the level is tested without it. */
export const EDITOR_TEST_CHECK_TIMEOUT_MS = 5000;
/** How long the block check may search before it is reported as not checked. */
export const EDITOR_BLOCK_CHECK_TIMEOUT_MS = 30000;
/** Colours of the canvas overlays: hover outline, keyboard cursor, pending wire source. */
export const EDITOR_HOVER_OUTLINE_COLOR = '#ffffff';
export const EDITOR_CURSOR_OUTLINE_COLOR = '#00e5ff';
export const EDITOR_WIRE_SOURCE_COLOR = '#ffd600';
/** Stored-state badge of a hidden toggle wall or hold door (editor only): a square in the bottom-left corner, filled when closed, outlined when open. */
export const EDITOR_HIDDEN_STATE_BADGE_SIZE_TILE = 0.2;
export const EDITOR_HIDDEN_STATE_BADGE_INSET_TILE = 0.06;
export const EDITOR_HIDDEN_STATE_BADGE_LINE_TILE = 0.05;
export const EDITOR_HIDDEN_STATE_BADGE_MIN_LINE_PX = 1;
export const EDITOR_HIDDEN_STATE_BADGE_FILL = '#ffffff';
export const EDITOR_HIDDEN_STATE_BADGE_EDGE = '#000000';
export const EDITOR_OVERLAY_LINE_WIDTH = 2;
/** Selection overlay: outline colour, dash pattern (on, off in pixels), and the dim laid over cells outside it. */
export const EDITOR_SELECTION_OUTLINE_COLOR = '#ff4081';
export const EDITOR_SELECTION_DASH: readonly number[] = [6, 4];
export const EDITOR_SELECTION_DIM_COLOR = 'rgba(0, 0, 0, 0.35)';
/** Opacity of the floating paste preview and of the outline of a selection being dragged. */
export const EDITOR_PASTE_PREVIEW_ALPHA = 0.65;
/** CC3D editing: colours of the link overlay arrows, by kind of link. */
export const EDITOR_CC3D_LINK_COLORS = {
  trap: '#ffb300',
  teleport: '#00e5ff',
  clone: '#ff1744',
  template: '#ff80ab',
  laser: '#76ff03',
  group: '#ffffff'
} as const;
/** CC3D link overlay: arrow head length and half-width as a share of the tile, and the badge radius. */
export const EDITOR_CC3D_ARROW_HEAD_TILE = 0.3;
export const EDITOR_CC3D_ARROW_HEAD_SPREAD = 0.5;
export const EDITOR_CC3D_BADGE_RADIUS_TILE = 0.18;
/** Epoxy clone machines: side of the template badge as a share of the tile, and the backing colour behind it. */
export const EDITOR_CLONER_BADGE_TILE = 0.45;
export const EDITOR_CLONER_BADGE_BACKING = 'rgba(0, 0, 0, 0.55)';
/** Beam preview: opacity of the beams of a turning turret at its later facings, and of a preview that lags an edit. */
export const EDITOR_BEAM_DIM_ALPHA = 0.35;
export const EDITOR_BEAM_STALE_ALPHA = 0.5;
/** Beam preview: colour and inset (share of the tile) of the marker on a gate the beams are about to open. */
export const EDITOR_BEAM_GATE_COLOR = '#76ff03';
export const EDITOR_BEAM_GATE_INSET_TILE = 0.12;
/** Issue markers: size as a share of the tile with its floor in pixels, the inset from the cell corner, and the smaller share of an info circle. */
export const EDITOR_ISSUE_MARKER_TILE = 0.3;
export const EDITOR_ISSUE_MARKER_MIN_PX = 8;
export const EDITOR_ISSUE_MARKER_INSET_PX = 2;
export const EDITOR_ISSUE_MARKER_INFO_SCALE = 0.7;
/** Issue markers: below this tile size a cell border replaces the marker; from this one the count of a busy cell is written. */
export const EDITOR_ISSUE_MARKER_ZOOM_THRESHOLD_PX = 12;
export const EDITOR_ISSUE_MARKER_COUNT_MIN_TILE_PX = 32;
/** Issue markers: opacity of a marker whose report lags the last edit, and the line widths of the dark outline, the shapes and the cell border. */
export const EDITOR_ISSUE_MARKER_STALE_ALPHA = 0.35;
export const EDITOR_ISSUE_MARKER_OUTLINE_WIDTH = 1;
export const EDITOR_ISSUE_MARKER_STROKE_WIDTH = 2;
export const EDITOR_ISSUE_MARKER_BORDER_WIDTH = 2;
/** Issue markers: share of the marker taken by the glyph strokes, the font size of "!" and of the count. */
export const EDITOR_ISSUE_MARKER_GLYPH_INSET = 0.25;
export const EDITOR_ISSUE_MARKER_GLYPH_FONT = 0.8;
export const EDITOR_ISSUE_MARKER_FONT_FAMILY = 'sans-serif';
/** Issue markers: where the "!" of a warning sits, as a share of the marker height from its top. */
export const EDITOR_ISSUE_MARKER_BANG_Y = 0.72;
/** Issue markers: colours of the dark outline and of the glyphs, and the colours used when a theme token cannot be read. */
export const EDITOR_ISSUE_MARKER_OUTLINE_COLOR = '#0e1015';
export const EDITOR_ISSUE_MARKER_GLYPH_COLOR = '#ffffff';
export const EDITOR_ISSUE_MARKER_FALLBACK_ERROR = '#ff1744';
export const EDITOR_ISSUE_MARKER_FALLBACK_WARNING = '#ffab00';
export const EDITOR_ISSUE_MARKER_FALLBACK_INFO = '#00e5ff';
/** Issue markers: the CSS custom properties the severity colours come from (info follows the biome accent, BIOME_ACCENT_CSS_VAR). */
export const EDITOR_ISSUE_MARKER_ERROR_CSS_VAR = '--danger';
export const EDITOR_ISSUE_MARKER_WARNING_CSS_VAR = '--led-amber';
/** CC3D link overlay: opacity of the arrows and of the highlighted group cells. */
export const EDITOR_CC3D_OVERLAY_ALPHA = 0.9;
/** Dash pattern (on, off in pixels) and opacity of the arrow of a link the game ignores on a classic CC1 level. */
export const EDITOR_IGNORED_LINK_DASH: readonly number[] = [4, 4];
export const EDITOR_IGNORED_LINK_ALPHA = 0.45;
/** Epoxy connections: most colour and level-wide rows listed per mechanism and side, and most such arrows drawn (the rest become outlines). */
export const EDITOR_CONNECTIONS_MAX_ROWS = 8;
export const EDITOR_RELATION_MAX_ARROWS = 12;
/** Gate port tags on the overlay: font size as a fraction of a tile, how far along the wire from its end the tag sits (in tiles), and the stroke behind the glyphs. */
export const EDITOR_PORT_TAG_FONT_TILE = 0.3;
export const EDITOR_PORT_TAG_ALONG_TILE = 0.55;
export const EDITOR_PORT_TAG_STROKE_WIDTH = 3;
/** Distance in tiles between the lanes of the tags of wires that join the same two cells. */
export const EDITOR_PORT_TAG_LANE_TILE = 0.28;
export const EDITOR_PORT_TAG_MIN_TILE_PX = 14;
export const EDITOR_PORT_TAG_FONT_FAMILY = 'sans-serif';
export const EDITOR_PORT_TAG_FILL_COLOR = '#ffffff';
export const EDITOR_PORT_TAG_OUTLINE_COLOR = 'rgba(0, 0, 0, 0.85)';
/** Epoxy connections: how long the pointer rests on a cell of the map before the Connections section follows it. */
export const EDITOR_CONNECTIONS_HOVER_DWELL_MS = 300;
/** Epoxy connections overlay: colour of the arrows and outlines by mechanism (trap, clone, shot and the CC3D teleport and laser colours are reused; the others are white). */
export const EDITOR_RELATION_COLORS = {
  trap: EDITOR_TRAP_LINK_COLOR,
  clone: EDITOR_CLONE_LINK_COLOR,
  shot: EDITOR_LAUNCHER_LINK_COLOR,
  signal: EDITOR_SIGNAL_LINK_COLOR,
  teleport: EDITOR_CC3D_LINK_COLORS.teleport,
  laser: EDITOR_CC3D_LINK_COLORS.laser,
  plate: EDITOR_CC3D_LINK_COLORS.group,
  toggle: EDITOR_CC3D_LINK_COLORS.group,
  tank: EDITOR_CC3D_LINK_COLORS.group,
  flame: EDITOR_CC3D_LINK_COLORS.group,
  swap: EDITOR_CC3D_LINK_COLORS.group,
  puppet: EDITOR_CC3D_LINK_COLORS.group
} as const;
/** Line width of the outline of the cell whose connections row is hovered or focused. */
export const EDITOR_CONNECTIONS_ROW_OUTLINE_WIDTH = 4;
/** CC3D editing: swatch colours of the colour chooser. */
export const EDITOR_CC3D_SWATCH_COLORS = {
  red: '#e53935',
  green: '#43a047',
  blue: '#1e88e5',
  yellow: '#fdd835'
} as const;
/** CC3D thin wall mode: line width of the bar that shows the side a click toggles. */
export const EDITOR_CC3D_SIDE_HINT_LINE_WIDTH = 4;
/** Largest off-screen chunk, in pixels, of the CC3D map layer: a bigger map is split into several chunks (kept low for iOS canvas memory). */
export const EDITOR_STATIC_LAYER_MAX_PIXELS = 4_000_000;
/** Share of a CC3D map's cells that may have changed for the off-screen layer to be patched cell by cell rather than redrawn whole. */
export const EDITOR_STATIC_LAYER_REDRAW_SHARE = 0.25;
/** Most link changes the status line spells out after one edit; the rest are counted. */
export const EDITOR_CC3D_MAX_LINK_MESSAGES = 3;
/** Size of the "Empty CC3D room" the New dialog offers, in cells. */
export const EDITOR_CC3D_ROOM_WIDTH = 16;
export const EDITOR_CC3D_ROOM_HEIGHT = 12;
/** Zoom shown as a percentage of the base tile size. */
export const EDITOR_PERCENT_BASE = 100;
/** Pack-manager level row: the buttons whose focus is restored after the list is redrawn. */
export const PACK_MANAGER_FOCUS_ATTRIBUTE = 'data-focus-key';
/** Arrows of the compact move buttons of a pack level row. */
export const PACK_MOVE_UP_GLYPH = '↑';
export const PACK_MOVE_DOWN_GLYPH = '↓';
/** Pack-manager thumbnails: bytes per RGBA pixel and the alpha of a painted one. */
export const THUMBNAIL_BYTES_PER_PIXEL = 4;
export const THUMBNAIL_OPAQUE_ALPHA = 255;
/** Colours of the single pixels that mark entities and the player start, and of a tile the table does not know. */
export const THUMBNAIL_ENTITY_COLOR = '#ff2bd6';
export const THUMBNAIL_PLAYER_COLOR = '#00e5ff';
export const THUMBNAIL_FALLBACK_COLOR = '#808080';
/** Side, in cells, and palette keys of the chequerboard shown for a level whose map is not read (cc3d). */
export const THUMBNAIL_PLACEHOLDER_CELLS = 8;
export const THUMBNAIL_PLACEHOLDER_PALETTE_KEYS = ['floorBorder', 'wallBase'] as const;
/** Box, in CSS pixels, a level thumbnail and a library row thumbnail are fitted in. */
export const THUMBNAIL_LEVEL_BOX = 64;
export const THUMBNAIL_LIBRARY_BOX = 32;
/** Levels of a shared pack drawn as thumbnails in its preview. */
export const SHARE_PREVIEW_THUMBNAIL_COUNT = 6;
/** Longest wait for the clipboard before the link is shown for a copy by hand, in ms. */
export const SHARE_COPY_TIMEOUT_MS = 2000;
/** Glyph of the drag handle of a pack level row. */
export const PACK_DRAG_HANDLE_GLYPH = '\u2807';
/** Pack-manager drag: how close to the edge of the scrolling list, in CSS pixels, the pointer starts scrolling it, and by how much per move. */
export const PACK_DRAG_SCROLL_EDGE_PX = 32;
export const PACK_DRAG_SCROLL_STEP_PX = 10;
/** Pixels the pointer must travel before a press on a handle counts as a drag. */
export const PACK_DRAG_START_DISTANCE_PX = 4;

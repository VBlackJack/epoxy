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

import type { Cc3dLevel } from './cc3d/model';

export type Direction = 'N' | 'E' | 'S' | 'W';

export type RelativeTurn = 'FORWARD' | 'LEFT' | 'RIGHT' | 'BACK';

export interface GridConfig {
  /** Default level width, used by the procedural generator and the .DAT codec. */
  mapWidth: number;
  /** Default level height, used by the procedural generator and the .DAT codec. */
  mapHeight: number;
  /** Smallest width or height accepted for a .json level or a custom pack. */
  minLevelSize: number;
  /** Largest width or height accepted for a .json level or a custom pack. */
  maxLevelSize: number;
  viewportWidth: number;
  viewportHeight: number;
  viewportPresets?: number[];
  viewportCanvasSize?: number;
  tilePixelSize: number;
  editorTilePixelSize: number;
  pixelArtGridSize: number;
}

export interface TimingConfig {
  tickIntervalMs: number;
  ticksPerSecond: number;
  playerMoveCooldownTicks: number;
  slideCooldownTicks: number;
  animationFrameTicks: number;
  maxUndoSnapshots: number;
  /** Ticks from the moment a blast charge is dropped to its blast. */
  chargeFuseTicks: number;
  /** Ticks from the moment the player leaves the dynamite they set down to its blast. */
  dynamiteFuseTicks: number;
  /** Ticks a thrown hurl stone takes to cross one cell (a whole number of at least 1). */
  hurlStepTicks: number;
  timeBonusMultiplier: number;
  levelBasePoints: number;
  goldTimeRatio?: number;
  silverTimeRatio?: number;
  lowTimeWarningSeconds?: number;
  /** Seconds a tapped walk stands waiting for a monster to pass before it gives up. */
  walkWaitSeconds?: number;
  /** Steps past the next one that the monster watch of a tapped walk looks ahead. */
  walkLookaheadSteps?: number;
  /** Milliseconds one monster watch decision may take before the walk goes on without it. */
  walkForecastBudgetMs?: number;
  /** Ticks the monster watch copy of a CCLP game plays per call while it catches up after an undo or a restart. */
  walkCatchUpTicks?: number;
  /** Path search steps one objective marker search may spend in all, over its tries; past it the marker shows the first goal unmarked. */
  walkObjectiveExpansionBudget?: number;
  /** Steps aside one tapped walk may take when both its next step and standing still are deadly; 0 turns the step aside off. */
  walkStepAsideLimit?: number;
  /** Seconds the mechanism links and the objective ring of a hint stay on the board before they fade. */
  hintLinksSeconds?: number;
}

export interface UserSettings {
  locale?: string;
  fov?: number;
  themeId?: string;
  graphicsStyle?: GraphicsStyle;
  /** LCD pixel grid over the 16-Bit Retro view. */
  lcdEnabled?: boolean;
  /** Kenney skin on Sokoban levels; on unless explicitly false. */
  sokobanSkinEnabled?: boolean;
  /** Look of the player character: 'default' or 'julien'; read back through parsePlayerSkin. */
  playerSkin?: string;
  /** 'auto', or a fixed quality level: 'high', 'medium' or 'low'. */
  graphicsQuality?: string;
  sfxEnabled?: boolean;
  musicEnabled?: boolean;
  /** 'default', 'random' or 'custom'; read back through sanitizeMusicSettings. */
  musicMode?: string;
  /** Ids of the tracks ticked for the 'custom' music mode. */
  musicCustomTracks?: string[];
  /** Sound effects volume, 0 to 100 in steps of 5; read back through sanitizeVolumePercent. */
  sfxVolumePercent?: number;
  /** Music volume, 0 to 100 in steps of 5; read back through sanitizeVolumePercent. */
  musicVolumePercent?: number;
  /** Side of the screen the touch directional pad floats on in the phone full screen layout; read back through parseDpadSide. */
  dpadSide?: 'left' | 'right';
  /** Phone touch control: a joystick that appears under the thumb, or the fixed directional pad; read back through parseTouchControl. */
  touchControl?: 'floating' | 'fixed';
  /** Vibration pulse when the joystick engages a direction; on unless explicitly false. */
  hapticsEnabled?: boolean;
  /** Time limit of the levels; on unless explicitly false. The endless mode and test play keep it. */
  timeLimitEnabled?: boolean;
}

export interface StorageConfig {
  saveSlotKey: string;
  customLevelsKey: string;
  /** Where the raw legacy custom levels are kept when part of them could not be migrated. */
  customLevelsBackupKey: string;
  settingsKey: string;
  highScoresKey: string;
  activePackKey: string;
  lastProceduralSeedKey: string;
  lastEndlessKey: string;
  /** Flag set once the first-launch "How to play" dialog was shown. */
  onboardingSeenKey: string;
  /** Flag set once the one-time "New: Tutorial" notice was shown. */
  tutorialNoticeSeenKey: string;
  /** Record of the load-time move of stored .DAT packs to the CCLP engine: its version and the packs it kept. */
  cclpStoredMoveKey?: string;
  /** The kept .DAT packs the player was told about, so each is told once. */
  cclpKeptNoticeSeenKey?: string;
  /** Pack the editor last saved a level into, preselected in its "Save into" dialog. */
  lastSaveDestinationKey: string;
  /** Which inspector sections of the editor are open. */
  editorSectionsKey: string;
  /** Whether Playtest mode is on. */
  playtestEnabledKey: string;
  /** The recorded playtest sessions. */
  playtestSessionsKey: string;
  levelPacksDbName: string;
  levelPacksStoreName: string;
}

/** Limits applied to files the player imports. */
export interface ImportConfig {
  /** Largest file read for import, in bytes. */
  maxFileBytes: number;
  /** Most levels a JSON level list may hold before it is compiled. */
  maxLevels: number;
  /** Most packs the choice dialog lists when a selection or archive holds several .dat files. */
  datSetChoiceMax: number;
  /** Most lines a .dac description file may hold. */
  dacMaxLines: number;
  /** Longest line, in characters, a .dac description file may hold. */
  dacMaxLineChars: number;
  /** Limits of a zip archive read for import. */
  zip: ImportZipConfig;
}

/** Limits that keep a zip archive from exhausting memory: each one is checked before or while the data is read. */
export interface ImportZipConfig {
  /** Largest archive file read, in bytes. */
  maxArchiveBytes: number;
  /** Most entries (files and folders) the central directory may list. */
  maxEntries: number;
  /** Most bytes all the entries of one archive may inflate to together. */
  maxTotalUncompressedBytes: number;
  /** Largest ratio of inflated to compressed bytes accepted for one entry. */
  maxCompressionRatio: number;
}

/** Longest optional author and description kept on a pack, in characters. */
export interface PackMetadataConfig {
  authorMaxLength: number;
  descriptionMaxLength: number;
}

/**
 * Longest text fields a level keeps, in characters. A stored, imported or shared level is cut to
 * these; `solutionMaxLength` is the exception: a cut solution is wrong, so a longer one is dropped.
 */
export interface LevelTextConfig {
  /** customTitle. */
  titleMaxLength: number;
  /** customHint. */
  hintMaxLength: number;
  /** Level author. */
  authorMaxLength: number;
  passwordMaxLength: number;
  /** Longest proven solution kept. */
  solutionMaxLength: number;
  themeMaxLength: number;
  /** Translation keys: titleKey and hintKey. */
  keyMaxLength: number;
  /** Tile, item and entity type ids. */
  idMaxLength: number;
}

/** Bounds of the Playtest recorder and of its rating form. */
export interface PlaytestConfig {
  /** Sessions kept; the oldest are dropped first. */
  maxSessions: number;
  /** Longest move trace kept per attempt, in characters. */
  maxTraceLength: number;
  /** Deaths listed per session; further ones are only counted. */
  maxDeathsPerSession: number;
  /** Most bytes the stored sessions may take, so they never crowd out the scores. */
  maxStoredBytes: number;
  /** Longest tester note, in characters. */
  noteMaxLength: number;
  /** Lowest and highest rating on the difficulty and fun scales. */
  ratingMin: number;
  ratingMax: number;
}

/** Limits of the pack share links. */
export interface ShareConfig {
  /** Longest link offered, in characters. */
  maxLinkChars: number;
  /** Most bytes a link may inflate to; reading stops as soon as it is passed. */
  maxDecodedBytes: number;
}

/** Render styles: 'retro' is the 16-Bit Retro id (kept so saved settings stay valid). */
export type GraphicsStyle =
  | 'modern'
  | 'retro'
  | 'retro32'
  | 'pocket'
  | 'pastel'
  | 'blueprint'
  | 'sepia'
  | 'classic90'
  | 'runeward'
  | 'runeward_parchment'
  | 'runeward_dungeon'
  | 'circuit'
  | 'toy'
  | 'saga';

/** Colour families of the Retro HD recolour: every palette and theme colour belongs to exactly one. */
export type ColourFamily =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'cyan'
  | 'blue'
  | 'purple'
  | 'skin'
  | 'neutral';

/**
 * Colours of one Retro HD render style (game.json renderStylePalettes, by style id): one ramp per
 * colour family, dark to light, as #rrggbb. A colour keeps its lightness inside the ramp of its
 * family, so fire stays fire-coloured and water water-coloured whatever the style. `quantize`
 * snaps to the nearest stop instead of interpolating between two.
 */
export interface RenderStylePaletteConfig {
  families: Record<ColourFamily, string[]>;
  quantize?: boolean;
}

/**
 * Family of a palette or theme colour fixed by hand: the family alone keeps the lightness of the
 * colour, `tone` (0 dark to 1 light) pins its position in the family ramp.
 */
export type FamilyAssignment = ColourFamily | { family: ColourFamily; tone: number };

/**
 * Colours whose family is not left to their hue (game.json renderStyleFamilies), shared by every
 * Retro HD style: palette keys and theme keys are separate tables because both have a `wallTop`.
 */
export interface RenderStyleFamilies {
  palette: Record<string, FamilyAssignment>;
  theme: Record<string, FamilyAssignment>;
}

/** Colours of a moving liquid in the Runeward style: base, surface and the drifting crest lines. */
export interface RunewardLiquidColours {
  deep: string;
  light: string;
  crest: string;
}

/** Colour channels the Runeward mechanism painters draw: the four colour keys of the game. */
export type RunewardKeyColour = 'red' | 'blue' | 'yellow' | 'green';

/** Colours of one colour channel: its key, door, plate and glyph. */
export interface RunewardKeyColours {
  main: string;
  light: string;
  /** Colour-blind glyph drawn on `main`; must stay readable on it. */
  glyph: string;
}

/**
 * Ink-on-paper additions of an art variant (game.json runewardArtVariants): the ink and paper
 * colours the variant's drawing uses, and the torch light that follows the player. A config without
 * this section keeps the default Runeward drawing.
 */
export interface RunewardInkConfig {
  /** Outline ink. */
  line: string;
  /** Hatching and shading strokes. */
  hatch: string;
  /** Specks scattered over the paper. */
  paperFleck: string;
  /** Faded stains on the paper. */
  paperStain: string;
  /** Gold leaf accents. */
  gold: string;
  /** Wood tone of the mage's staff. */
  wood: string;
  /** Warm light carried by the player instead of the shared player light. */
  torch: {
    color: string;
    /** Reach of the torch light, in tiles; must be above zero. */
    radiusTile: number;
  };
}

/** Four tones of a solid object: the body, a lit face, a shaded face and the outline. */
export interface RunewardSolidColours {
  base: string;
  light: string;
  dark: string;
  edge: string;
}

/** A body with a glow and a bright core (machines, gems, flames). */
export interface RunewardGlowColours {
  base: string;
  glow: string;
  core: string;
}

/** A creature: its body, a lit tone, a shaded tone and the eyes. */
export interface RunewardCreatureColours {
  body: string;
  light: string;
  dark: string;
  eye: string;
}

/** A main colour and its lit tone. */
export interface RunewardChannelColours {
  main: string;
  light: string;
}

/** Monster types (monsters.json) and the shot, each with its own colours. */
export type RunewardMonsterType =
  | 'bug' | 'paramecium' | 'pink_ball' | 'walker' | 'teeth' | 'glider' | 'fireball' | 'tank'
  | 'blob' | 'puppet' | 'skitter' | 'lurker' | 'wisp' | 'shot';

/** The two laser colours. */
export type RunewardLaserChannel = 'red' | 'blue';

/** Boots kinds. */
export type RunewardBootsKind = 'water' | 'fire' | 'ice' | 'force' | 'speed' | 'eye' | 'pull' | 'ward';

/** Button colours that are not a key channel. */
export type RunewardButtonColour = 'orange' | 'gray';

/** A light of an art variant: its reach in tiles and its colour. */
export interface RunewardLightConfig {
  radiusTile: number;
  color: string;
}

/**
 * Colours and timings the Runeward painters draw with (game.json runewardArt). The proportions of the
 * drawings live in the painters; everything a theme could change lives here.
 */
export interface RunewardArtConfig {
  /**
   * Lights the variant gives in its own colours instead of the shared light table, by light id; null turns
   * the light of that id off. An id the shared table does not light stays unlit.
   */
  lights?: Record<string, RunewardLightConfig | null>;
  /** Transparent end of the fades, in the colour notation the gradients use. */
  clear: string;
  floor: {
    base: string;
    light: string;
    dark: string;
    grout: string;
    /** Faint highlight along the top of the slabs. */
    sheen: string;
    /** Number of slab shade arrangements the cell hash picks from. */
    variants: number;
  };
  wall: {
    top: string;
    topLight: string;
    topDark: string;
    front: string;
    frontDark: string;
    edge: string;
  };
  /** Blue walls: the wall drawing under a blue tint, with a line in the blue family. */
  blueWall: {
    tint: string;
    line: string;
  };
  shadow: {
    color: string;
    /** Reach of the shadow below a wall, in tiles. */
    depth: number;
    /** Reach of the shadow east of a wall, in tiles; absent: a wall casts none that way. */
    side?: number;
  };
  /** The socket seal: a dark stone with a glowing hexagon, a smaller hexagon inside it and a dot at the centre. */
  seal: {
    base: string;
    /** Lines of both hexagons and the dot. */
    glyph: string;
    /** The glyph colour fully transparent. */
    glow: string;
  };
  exit: {
    base: string;
    ring: string;
    core: string;
    /** The ring colour fully transparent. */
    glow: string;
  };
  water: RunewardLiquidColours;
  lava: RunewardLiquidColours;
  mage: {
    robe: string;
    robeLight: string;
    hat: string;
    hatLight: string;
    band: string;
    skin: string;
    eyes: string;
    staff: string;
    orb: string;
    /** Centre of the staff orb. */
    orbCore: string;
    /** Ground shadow under the character. */
    shadow: string;
  };
  /** Colours the three playable characters share beyond the mage block: outline, cloth, leather and effects. */
  character: {
    /** Outline of the figure when the style draws no ink line. */
    outline: string;
    hair: string;
    /** Skin in shade: the mouth and the nose crease. */
    skinShade: string;
    leather: string;
    leatherDark: string;
    /** Scroll paper and the lines written on it. */
    scroll: string;
    scrollInk: string;
    satchel: string;
    satchelLight: string;
    strap: string;
    feather: string;
    /** Shadow inside a hood. */
    hoodInner: string;
    trouser: string;
    /** The scribe's cloak; the edge is the dark rim that keeps its hood readable on a pale floor. */
    cloak: { main: string; light: string; dark: string; edge: string };
    lantern: { glassTop: string; glassBottom: string; rib: string };
    /** The ward ring and its rune diamonds. */
    halo: { ring: string; inner: string; rune: string };
  };
  /** Keys, doors, plates, buttons and toggle slabs, by colour channel. */
  keys: Record<RunewardKeyColour, RunewardKeyColours>;
  /** Locked doors: the frame and the keyhole. */
  door: {
    frame: string;
    keyhole: string;
  };
  /** Hold doors (portcullis): the bars and the frame. */
  gate: {
    bar: string;
    barLight: string;
    frame: string;
  };
  /** Pressure plates and buttons. */
  plate: {
    rim: string;
    face: string;
    pressed: string;
    /** Light line along the top of a plate that is not pressed. */
    highlight: string;
  };
  /** The chip: a runed hexagonal gem. */
  rune: {
    stone: string;
    glow: string;
    core: string;
    /** Centre of the halo behind the gem. */
    halo: string;
    /** The halo colour fully transparent. */
    haloClear: string;
  };
  /** Traps: the dark recess and the iron jaws that close over it. */
  trap: {
    pit: string;
    jaw: string;
    /** Light outline of the jaws. */
    jawLight: string;
  };
  /** Teleports: the stone disc, the ring (replaced by the colour of a coloured teleport) and the vortex. */
  portal: {
    base: string;
    ring: string;
    core: string;
    /** The ring colour fully transparent. */
    glow: string;
  };
  /** Ice and its corners. */
  ice: {
    base: string;
    light: string;
    /** Cracks, and the band along the slide path of a corner. */
    line: string;
    /** Outline of the sheet. */
    edge: string;
  };
  /** Force floors: the underlay and the chevrons. */
  force: {
    base: string;
    arrow: string;
    /** Thin light core of the chevrons. */
    arrowLight: string;
  };
  /** Pushable blocks: dirt, ice, arrow and colour blocks. */
  block: {
    dirt: RunewardSolidColours;
    ice: RunewardSolidColours;
    arrow: RunewardSolidColours & {
      /** Arrow drawn on the block. */
      glyph: string;
    };
    colour: Record<RunewardKeyColour, RunewardSolidColours>;
  };
  /** Mirrors, plain and one-sided: the frame and the reflecting glass. */
  mirror: {
    frame: RunewardSolidColours;
    glass: string;
    /** Highlight line on the glass. */
    glassLight: string;
  };
  /** Monsters and the shot, by monster type. */
  monster: Record<RunewardMonsterType, RunewardCreatureColours>;
  /** Wall pieces, rotating doors, plates, machines, lasers, launchers and turrets. */
  device: {
    thinWall: RunewardSolidColours;
    swivel: RunewardSolidColours;
    turnPlate: RunewardGlowColours;
    transmogrifier: RunewardGlowColours;
    cloneMachine: RunewardGlowColours;
    /** Base is the cold jet, glow and core the lit one. */
    flameJet: RunewardGlowColours;
    laser: RunewardGlowColours;
    /** Receivers and gates of the two laser colours. */
    laserChannel: Record<RunewardLaserChannel, RunewardChannelColours>;
    shotLauncher: RunewardSolidColours;
    puppetControl: RunewardGlowColours;
    turret: RunewardSolidColours;
  };
  /** Boots, bomb, score tokens, stopwatches, forbidden markers and the slow-time item. */
  item: {
    boots: Record<RunewardBootsKind, RunewardChannelColours>;
    bomb: RunewardGlowColours;
    score: RunewardSolidColours;
    stopwatch: {
      face: string;
      rim: string;
      bonus: string;
      penalty: string;
    };
    forbid: {
      ring: string;
      slash: string;
      /** Disc under the sign, for the art whose floors are too pale to carry it; none when absent. */
      backing?: string;
    };
    slowTime: RunewardGlowColours;
  };
  /** Signal plates, gates and latches. */
  signal: {
    box: string;
    /** Rim and symbol while unpowered. */
    idle: string;
    /** Rim and symbol while powered. */
    lit: string;
    glyph: string;
  };
  /** Small floor marks and creatures: gravel, dirt, hint, targets, slime, turtle, thief, buttons. */
  mark: {
    gravel: RunewardSolidColours;
    dirt: RunewardSolidColours;
    hint: RunewardGlowColours;
    recessedWall: RunewardSolidColours;
    blockTarget: RunewardGlowColours;
    slime: RunewardGlowColours;
    /** The native slime, a boiling acid: body, lit and shaded crater rim, and hollow. */
    acid: { base: string; rim: string; shade: string; hollow: string };
    turtle: RunewardSolidColours;
    thief: RunewardSolidColours;
    button: Record<RunewardButtonColour, RunewardChannelColours>;
  };
  animation: {
    bobAmplitude: number;
    bobPeriodMs: number;
    flowPeriodMs: number;
    portalPeriodMs: number;
    /** Period of the chip pulse. */
    pulsePeriodMs: number;
    /** Time a force floor chevron takes to move one step along the push. */
    forceScrollPeriodMs: number;
    /** Time a monster takes for one step of its two-frame walk cycle. */
    monsterStepMs: number;
  };
  /** Present on ink-on-paper variants only; the default Runeward art has none. */
  ink?: RunewardInkConfig;
}

/**
 * Images that replace the drawn tiles and blocks on Sokoban levels. Files are relative to
 * `baseUrl`; a terrain role lists layers drawn bottom to top.
 */
export interface SokobanSkinConfig {
  baseUrl: string;
  /** Tile id to the image layers that draw it. */
  terrain: Record<string, string[]>;
  /** Entity type to the image that draws it. */
  entities: Record<string, string>;
  /** Image for a pushable block standing on a block target. */
  blockOnTarget: string;
}

export interface GraphicsConfig {
  defaultStyle: GraphicsStyle;
  sokobanSkin?: SokobanSkinConfig;
  defaultTheme?: string;
  /** Biome of the painted dungeon art shown for each theme, by theme id; a theme with none shows the crypt. */
  dungeonBiomes?: Record<string, string>;
  entityLerpFactor: number;
  cameraLerpFactor: number;
  teleportSnapDistance: number;
  maxParticles: number;
  particleBurstCount: number;
  screenShakeExplosion?: number;
  screenShakeDecay?: number;
}

export interface ThemePalette {
  id: string;
  i18nKey: string;
  floorTop: string;
  floorBottom: string;
  floorGrid: string;
  wallTop: string;
  wallBottom: string;
  wallBevel: string;
  accentGlow: string;
  /** Music track played with this biome in the 'default' music mode; see audio.json tracks. */
  musicTrackId?: string;
}

/** A lock on a hub wing and the item that opens it. */
export interface HubGateConfig {
  terrain: string;
  item: string;
  /** Turn the terrain to push back toward the hub (a force floor). */
  orientTowardHub?: boolean;
}

/** A scarce colour for `fromPieces` puzzles, one more every `piecesPerGate`, up to `max`. */
export interface HubScarceConfig {
  fromPieces: number;
  piecesPerGate: number;
  max: number;
}

/** Monsters left to wander the hub region of a loop level, by difficulty. */
export interface HubOpenMonstersConfig {
  /** Planned puzzles from which the hub region holds a monster; below it, none. */
  fromPieces: number;
  /** One more monster for each this many puzzles past `fromPieces`. */
  piecesPerMonster: number;
  /** Most monsters in the hub region. */
  max: number;
  /** Deterministic movers allowed in the open: monster ids from monsters.json. */
  types: string[];
  /** Fewest cells, in steps on the grid, between a monster's start and the player's start. */
  minStartDistance: number;
  /** Fewest cells a monster's path must cover for the lane to count. */
  minLaneCells: number;
  /** Most cells a monster's path may cover; longer ones make the timed search costly. */
  maxLaneCells: number;
  /** Starts tried for each monster; the best lane is kept. */
  startSamples: number;
  /** Ticks simulated to trace a monster's path before it is taken for a cycle. */
  laneTraceSteps: number;
}

/** Chips scattered over the hub region of a loop level, by difficulty. */
export interface HubOpenChipsConfig {
  min: number;
  max: number;
  /** One more chip for each this many planned puzzles. */
  piecesPerExtra: number;
  /** At least one chip for each this many cells of the hub region, so the content grows with the floor. */
  regionCellsPerChip: number;
  /** Share of the chips that lie within `nearLaneDistance` of a monster's lane. */
  nearLaneShare: number;
  nearLaneDistance: number;
  /** Candidate cells ranked per chip before the connectivity check settles one. */
  placementSamples: number;
}

/** Fire and water patches in the hub region: obstacles that shape movement, never on a lane. */
export interface HubOpenHazardsConfig {
  /** Patches placed; fewer when the region has no room. */
  patches: number;
  /** Cells of each patch, grown from a seed cell. */
  patchCells: number;
  /** Hazard tile ids drawn from, one per patch. */
  terrains: string[];
  /** Cells kept between a patch and any monster lane, so no monster can step into it. */
  laneClearance: number;
  /** Cells kept between a patch and the player's start. */
  startClearance: number;
}

/** Wall bars set into the open parts of the hub region: they cut it into lanes. */
export interface HubOpenDividersConfig {
  max: number;
  minLength: number;
  maxLength: number;
  /** Open cells kept all around a bar, so it never closes a lane against a wall. */
  clearance: number;
  /** Fewest cells, in either direction, from a bar to the next one: the lane between is this wide less one. */
  separation: number;
  /** Bars tried before the search for room gives up. */
  attempts: number;
}

/**
 * How far the drawn hub outline of a loop level grows to cover the area its
 * puzzles leave free: the map interior less the puzzle boxes and a corridor
 * allowance per puzzle. The outline gains whole rows and columns of floor on
 * its sides until it covers the given share of that free area.
 */
export interface HubOutlineGrowthConfig {
  /** Cells of gate, corridors and return strip counted out of the free area per planned puzzle. */
  cellsPerPiece: number;
  /** Share of the free area the grown outline aims to cover; 0 keeps the drawn outlines. */
  freeAreaShare: number;
  /** Most floor cells the growth may add to a drawn outline. */
  maxCells: number;
  /**
   * Attempts of each tier (the first ones, which are the strict ones) that ask for the grown
   * outline; the rest use the drawn outline, so a plan that finds no room round the larger hub
   * gets its chances with the plain one before a puzzle is dropped.
   */
  growAttemptsPerTier: number;
}

/** How many pairs of puzzles hand something over (a block, a key) in a loop level, by planned puzzles. */
export interface HubDependencyConfig {
  fromPieces: number;
  piecesPerPair: number;
  max: number;
}

/** A hub outline: '.' is floor, anything else stays wall (pillars, cut corners). */
export interface HubShapeConfig {
  id: string;
  rows: string[];
}

/** Hub layout: an open room the player starts in, with locked wings around it. */
export interface HubConfig {
  /** First level built as a hub; earlier levels stay a simple chain. */
  fromLevel: number;
  /** One outline is drawn per attempt, so hubs differ from level to level. */
  shapes: HubShapeConfig[];
  /** Largest offset of the hub from the map centre, drawn per attempt. */
  maxShift: number;
  /** Growth of the drawn outline in a loop level, by the area the planned puzzles leave free. */
  outlineGrowth: HubOutlineGrowthConfig;
  /** Wings open from the start, so the player chooses where to begin. */
  openWings: number;
  maxConnectorLength: number;
  /** Reward room sizes, one drawn per room. */
  rewardRoomWidths: number[];
  rewardRoomDepths: number[];
  /** Rooms at least this wide and deep get a pillar in the middle. */
  rewardRoomPillarMinSize: number;
  rewardChips: number;
  /** Chips lying in a dead-end level's hub; a loop level has `openChips` instead. */
  hubChips: number;
  /** Depth of a hazard lock, in cells. */
  hazardDepth: number;
  /** Placements that fit tried per wing; the cheapest in density is kept. */
  wingPlacementSamples: number;
  /** Layouts built per attempt for the same wings; the one filling its bounding box best is kept. */
  layoutSamples: number;
  /** Floor cells the hub may gain in the gaps around it, within the level's bounds. */
  bayCells: number;
  /** Cells a loop level's hub region may gain at its edge, a layer at a time, once its bays are grown. */
  loopFringeCells: number;
  /** Layouts of a loop level tried for one plan before it is given up. */
  loopLayoutSamples: number;
  /** Layouts of a loop level compared before the most compact is kept; trying stops at this many that fit. */
  loopLayoutKeep: number;
  /** Floor cells a loop level may gain in the gaps around its hub, corridors and rooms. */
  loopBayCells: number;
  /** Fill the level aims for: a wing's bounding box growth is weighed at this rate against the cells it adds. */
  fillTarget: number;
  /** Failed attempts after which a level drops one puzzle to fit around the hub. */
  attemptsPerDroppedPiece: number;
  /**
   * Generation modes whose hubs use loop wings: a chain of puzzles that leaves the hub
   * through its gate and comes back through a one-way strip, instead of a dead end.
   */
  loopModes: string[];
  /** Most puzzles chained in one loop wing. */
  maxPiecesPerWing: number;
  /** The one-way strip a loop wing returns through; its item must never be in a loop level. */
  returnGate: HubGateConfig;
  /** Depth of the return strip, in cells. */
  returnDepth: number;
  /** Longest corridor, in cells, searched between the last puzzle of a loop wing and its return strip. */
  maxReturnLength: number;
  /** Longest corridor, in cells, between two puzzles of a loop wing. */
  maxLinkLength: number;
  /** How many door colours are scarce in a loop level, by the number of planned puzzles. */
  scarceGates: HubScarceConfig;
  /**
   * Whether a scarce level can always be finished: a spare key lies behind the later door,
   * so the wrong order only costs a detour. Off, the wrong order strands the player and
   * the level is restarted, as in the original game.
   */
  scarceRecovery: boolean;
  /**
   * Pairs of puzzles in a loop level where one exports a block or a key that the
   * other needs: none under `fromPieces` planned puzzles, one more per `piecesPerPair`, up to `max`.
   */
  dependencies: HubDependencyConfig;
  /** Most box area, in cells, the puzzles of a loop level may add up to; larger ones are swapped for smaller siblings. */
  puzzleAreaBudget: number;
  /** Placements of a wing tried one after the other when the wings after it find no room. */
  wingAlternatives: number;
  /** Wing placement searches spent on one layout before it is given up. */
  backtrackBudget: number;
  /** Way-back searches a loop wing may spend on one gate before it gives up on it. */
  returnAttempts: number;
  /** Weight, against a cell of bounding box growth, of each cell a puzzle leans against what is already there. */
  contactWeight: number;
  /** Weight of the distance, in cells, between the last puzzle of a loop wing and the hub's wall ring. */
  returnDistanceWeight: number;
  /** Placements tried for each further puzzle of a loop wing; the one growing the level least is kept. */
  chainPlacementSamples: number;
  /** Tile that closes the hub region at every gate and strip end: the player crosses it, monsters do not. */
  apronTerrain: string;
  /** Monsters wandering the hub region of a loop level. */
  openMonsters: HubOpenMonstersConfig;
  /** Chips in the hub region of a loop level; they replace `hubChips` there. */
  openChips: HubOpenChipsConfig;
  openHazards: HubOpenHazardsConfig;
  openDividers: HubOpenDividersConfig;
  doorGates: HubGateConfig[];
  hazardGates: HubGateConfig[];
}

/** Weights and targets of the best-of-N level selection (see LevelScorer). */
export interface ProceduralScoringConfig {
  /** Candidates built per level; the best scoring one is kept. */
  candidates: number;
  /**
   * Extra candidates tried one by one, after the first `candidates`, when none of those
   * could be built; the first that builds is kept. 0 turns the fallback off.
   */
  fallbackCandidates: number;
  targetMovesBase: number;
  targetMovesPerLevel: number;
  /** Ceiling of the target run length, so the target stops growing with the level number. */
  targetMovesMax: number;
  /** Relative distance to the target length at which lengthFit reaches 0. */
  lengthTolerance: number;
  /** Corridor share at which the corridor term reaches 0. */
  corridorShareCeiling: number;
  revisitLow: number;
  revisitHigh: number;
  weightLength: number;
  weightJunction: number;
  weightCorridor: number;
  weightRevisit: number;
  weightVariety: number;
  /** Dead-end share of the playfield at which the dead-end term reaches 0. */
  deadShareCeiling: number;
  /** Band of moves walked between pieces per move spent inside them that scores full marks. */
  walkPerDecisionLow: number;
  walkPerDecisionHigh: number;
  weightDeadEnd: number;
  weightWalk: number;
}

/** Difficulty curve of endless mode: full difficulty from level 1, then a capped growth. */
export interface EndlessConfig {
  /**
   * Failed attempts after which an endless level drops one puzzle, in place of
   * `hub.attemptsPerDroppedPiece`: a hub grown into the free area needs a few more
   * tries before a puzzle gives way.
   */
  attemptsPerDroppedPiece: number;
  /**
   * First attempts of each tier that keep clear of the pieces neighbouring levels use
   * (the piece cooldown). Later attempts draw from the whole pool, so a cooldown that
   * leaves only pieces hard to lay out never costs a whole tier.
   */
  cooldownAttemptsPerTier: number;
  pieceCountStart: number;
  pieceCountMax: number;
  levelsPerExtraPiece: number;
  motifCountStart: number;
  motifCountMax: number;
  levelsPerExtraMotif: number;
  maxTierStart: number;
  maxTierMax: number;
  levelsPerExtraTier: number;
  targetMovesStart: number;
  targetMovesPerLevel: number;
  targetMovesMax: number;
  /**
   * Share of levels that must carry a motif, by motif id: the motif is added to
   * the level's focus with this probability, drawn from the level's stream.
   */
  motifShares: Record<string, number>;
}

/** Page side tunables of the endless mode (generation tunables live in ProceduralConfig). */
export interface EndlessUiConfig {
  /** Pause before a main thread generation, so the page can paint the progress message first. */
  fallbackYieldMs: number;
  /**
   * Highest level the dialog accepts as a start level. Reaching a level costs a
   * replay of every earlier lead motif draw, so the field is bounded.
   */
  maxStartLevel: number;
  /**
   * Music tracks of an endless run, by track id. In the Default music mode each new level plays
   * one of them, never the same as the level before; Random and Custom ignore the list. Without
   * it (or when empty) the biome track plays. Kept here, not in `procedural.endless`: every key
   * under `procedural` is part of the level content version, so adding one there would change
   * the levels of existing seeds.
   */
  musicTrackIds?: string[];
}

export interface ProceduralConfig {
  defaultLevelCount: number;
  maxGenerationAttempts: number;
  /** Pieces in level 1; one more every levelsPerExtraPiece levels, up to maxPieceCount. */
  basePieceCount: number;
  levelsPerExtraPiece: number;
  maxPieceCount: number;
  /** Distinct motifs per level, indexed by level number - 1; the last value repeats. */
  motifCountByLevel: number[];
  /** Highest piece tier allowed, indexed like motifCountByLevel. */
  maxTierByLevel: number[];
  /** Side of the square area the level is built in, growing with the level number. */
  baseRegionSize: number;
  regionGrowthPerLevel: number;
  /** Extra side length given to each new attempt after a layout failure. */
  regionGrowthPerRetry: number;
  placementSamplesPerPiece: number;
  /** Layouts built per attempt for the same chain; the one filling its bounding box best is kept. */
  layoutSamples: number;
  /**
   * Weight of the bounding-box growth in the score of a chain placement, in
   * units of corridor length per piece footprint of growth: higher packs
   * the level tighter, lower keeps corridors near their target length.
   */
  placementCompactness: number;
  minCorridorLength: number;
  maxCorridorLength: number;
  /** A rest room follows every this many puzzle pieces; 0 disables them. */
  restRoomEvery: number;
  /** From this level on, puzzles are drawn from the hardest tier allowed. */
  hardPiecesFromLevel: number;
  /** First level allowed to use pieces marked oneShot in motifs.json. */
  oneShotFromLevel: number;
  /** A piece must give each of its monsters at least this many box cells (bounding rectangle, walls included). */
  minBoxCellsPerMonster: number;
  /** Monsters all the pieces of one level may hold together. */
  maxMonstersPerLevel: number;
  /** Pieces with more dead ends than this are drawn only when the motif has nothing tidier. */
  maxPieceDeadEnds: number;
  /** Motifs whose puzzles can be failed for good; they come first in a level. */
  irreversibleMotifs: string[];
  /** Consecutive levels of a pack that must differ in lead motif and in hub shape. */
  noRepeatWindow: number;
  /**
   * Motifs never used as the puzzle of level 1 of a generated pack: timing
   * or hidden-rule puzzles make a poor first contact with the game.
   */
  firstLevelExcludedMotifs: string[];
  /** Levels up to this number have no time limit. */
  untimedUpToLevel: number;
  /** Thinking time granted per puzzle piece, on top of the stretched run time. */
  thinkSecondsPerPiece: number;
  /** Time limit over the proven solution time. */
  timeSlackFactor: number;
  timeRoundingSeconds: number;
  minTimeLimitSeconds: number;
  scoring: ProceduralScoringConfig;
  endless: EndlessConfig;
  hub: HubConfig;
  /** Visual theme given to a level, after its main motif. */
  motifThemes: Record<string, string>;
}

export interface KeybindingsConfig {
  moveUp: string[];
  moveDown: string[];
  moveLeft: string[];
  moveRight: string[];
  undo: string[];
  restart: string[];
  pause: string[];
  nextLevel: string[];
  prevLevel: string[];
  toggleMute: string[];
  toggleGraphics?: string[];
  cycleTheme?: string[];
  generateProcedural?: string[];
  showObjective?: string[];
  showSolution?: string[];
  toggleFullscreen?: string[];
  toggleHelp?: string[];
  /** Drops the selected inventory item on the player's cell. */
  dropItem?: string[];
  /** Selects the next held item for dropItem. */
  cycleItem?: string[];
  /** Hands control to the next player of a level with several. */
  swapPlayer?: string[];
}

export interface UltimatePackDescriptor {
  id: string;
  name: string;
  i18nKey: string;
  url: string;
  prefix: string;
  /** Ruleset of the pack's levels; absent means 'epoxy'. */
  ruleset?: Ruleset;
  /** Rule profile of the pack's levels (only with ruleset 'lynx'); absent means none. */
  rulesProfile?: RulesProfile;
}

export interface TouchConfig {
  swipeDeadzonePx: number;
  tapMaxDistancePx: number;
  tapMaxDurationMs: number;
  hapticPulseMs: number;
  /** Distance from the touch point before the floating joystick engages a direction, in CSS pixels. */
  joystickDeadZonePx?: number;
  /** Distance under which an engaged joystick lets go (smaller than the dead zone: hysteresis). */
  joystickReleaseRadiusPx?: number;
  /** The off-axis component must exceed the current axis component by this ratio to switch axis. */
  joystickAxisSwitchRatio?: number;
  /** Distance past which the joystick base follows the finger, in CSS pixels. */
  joystickBaseFollowRadiusPx?: number;
  /** Radius the knob is drawn within, in CSS pixels (visual only). */
  joystickKnobRadiusPx?: number;
  /** Off switch for joystick diagonals on the engines that read two held keys (default true); false keeps one key everywhere. */
  joystickDiagonals?: boolean;
  /**
   * Engines that read two held keys only: the share of joystickBaseFollowRadiusPx the finger's off-axis distance must pass for the
   * joystick to also hold the perpendicular key (a diagonal). The base trails the finger at that radius, so it is the longest
   * reach; the knob is only drawn out to joystickKnobRadiusPx and plays no part in the angle.
   */
  joystickDiagonalPressRatio?: number;
  /** Share under which a held perpendicular key lets go (above 0 and under joystickDiagonalPressRatio: hysteresis). */
  joystickDiagonalReleaseRatio?: number;
}

/**
 * The optional game.json "gamepad" section: the analog stick as two virtual keys (one per axis). Values are fractions of the
 * full stick throw, strictly between 0 and 1.
 */
export interface GamepadConfig {
  /** Throw of an axis from the centre that presses its key. */
  stickPressThreshold: number;
  /** Throw under which a pressed key lets go; under stickPressThreshold (hysteresis). */
  stickReleaseThreshold: number;
}

/** Layout counts the block puzzle solver may visit before giving up without a verdict. */
export interface BlockPuzzleConfig {
  /** Budget of the dead-end watch that runs by itself after every block move. */
  watchSearchBudget: number;
  /** Larger budget of a hint or a dead-end check the player asks for. */
  hintSearchBudget: number;
  /** Level area (cells) above which the automatic dead-end watch is skipped. */
  watchMaxCells: number;
}

/** Limits of the replay of a Tile World solution file (.tws) the player loads for a CCLP engine pack. */
export interface TwsReplayConfig {
  /** Largest .tws file the player may load, in bytes. */
  maxFileBytes: number;
  /** Largest tick a recorded solution may reach. */
  maxSolutionTicks: number;
  /** Ticks the replay keeps running, keys released, after the last recorded move. */
  graceTicks: number;
  /** Most characters kept of the level set name a file carries. */
  maxSetNameChars: number;
}

/** Thresholds of the guard that keeps campaign maps unlike the bundled community packs. */
export interface CampaignGuardConfig {
  /** Side of the square windows whose canonical shapes make up a level fingerprint. */
  windowSize: number;
  /** Fingerprint Jaccard similarity at or above which a campaign level is flagged. */
  maxJaccard: number;
  /** Side of the larger windows; sharing any one of them flags the pair. */
  largeWindowSize: number;
  /** Cells other than wall and floor a large window needs before it counts. */
  largeWindowMinContent: number;
  /** Largest share of a large window one cell class may cover before the window is ignored. */
  largeWindowMaxShare: number;
  /** Room similarity (open cells, blocks, targets; any rotation, reflection, translation) at or above which two campaign levels are too alike. */
  maxRoomSimilarity: number;
  /** Room similarity at or above which a campaign room with targets is too close to a reference Sokoban puzzle. */
  maxSokobanSimilarity: number;
}

/** Per-character rules of the CC2 engine. */
export interface Cc2CharactersConfig {
  /** The key item each character never spends on a door of its colour (Chip: green, Melinda: yellow). */
  keptKeyByCharacter: Partial<Record<PlayerCharacter, string>>;
}

export interface GameConfig {
  grid: GridConfig;
  graphics?: GraphicsConfig;
  themes?: Record<string, ThemePalette>;
  procedural?: ProceduralConfig;
  endlessUi: EndlessUiConfig;
  touch?: TouchConfig;
  gamepad?: Partial<GamepadConfig>;
  blockPuzzle: BlockPuzzleConfig;
  twsReplay: TwsReplayConfig;
  campaignGuard: CampaignGuardConfig;
  ultimatePacks?: UltimatePackDescriptor[];
  /**
   * Password signatures of the official Chip's Challenge 1 level sets (SHA-256, lowercase hex, of the level passwords in file
   * order joined by a line feed): an imported .DAT whose signature is listed keeps the classic Epoxy rules; any other .DAT
   * plays the CCLP engine. See packs/datProfiles.ts.
   */
  officialCc1Signatures?: string[];
  timing: TimingConfig;
  storage: StorageConfig;
  import: ImportConfig;
  packMetadata: PackMetadataConfig;
  levelText: LevelTextConfig;
  share: ShareConfig;
  playtest: PlaytestConfig;
  /** Rules that differ per character on a CC2-engine level. */
  cc2Characters?: Cc2CharactersConfig;
  locales: {
    supported: string[];
    default: string;
  };
  keybindings: KeybindingsConfig;
  palette: Record<string, string>;
  /** Colour ramps of the 16-Bit Retro style: theme id (or "default") to ramp name to hex tones, light to dark. */
  retroPalettes?: Record<string, Record<string, string[]>>;
  /** Optional colour ramps of the 32-Bit Retro style (15-bit, up to 8 tones): replace the ramps derived from retroPalettes. */
  retro32Palettes?: Record<string, Record<string, string[]>>;
  /** Family ramps of the Retro HD render styles (Pocket, Pastel, Blueprint, Sepia, Classic 90s), by style id. */
  renderStylePalettes?: Record<string, RenderStylePaletteConfig>;
  /** Colours of the palette and of the themes whose Retro HD family is fixed by hand. */
  renderStyleFamilies?: RenderStyleFamilies;
  /** Colours and timings of the Runeward render style painters. */
  runewardArt?: RunewardArtConfig;
  /** Alternative Runeward art blocks, by the variant name a render style asks for (artVariant). */
  runewardArtVariants?: Record<string, RunewardArtConfig>;
}

export interface TileDefinition {
  id: string;
  category: string;
  layer: 'terrain' | 'item';
  i18nKey: string;
  /** Key of a longer description, shown where the name alone is not enough (the reserved CC2 ids carry one). */
  descriptionKey?: string;
  /**
   * A reserved id of a source format whose mechanic Epoxy does not play. The definition only keeps the id alive: the
   * terrain acts as a wall, the item does nothing, and the validator reports the level as unsupported.
   */
  unimplemented?: UnimplementedSource;
  passableByPlayer?: boolean;
  passableByMonster?: boolean;
  passableByBlock?: boolean;
  transformsToOnStep?: string;
  revealsToOnTouch?: string;
  requiresAllChips?: boolean;
  /**
   * A fish gate (also needs requiresAllChips): once no chip is left, every mover may enter it, the player, monsters and
   * blocks alike, and the first one to do so turns it into what it hid, or into its unlock terrain. Without the flag a
   * chip socket admits the player only.
   */
  fishGate?: boolean;
  transformsToOnUnlock?: string;
  isLevelExit?: boolean;
  showsHint?: boolean;
  hazard?: 'water' | 'fire' | 'bomb' | 'slime';
  protectedByItem?: string;
  blockTransformsTo?: string;
  /** The tile that stands in for this one where a block or a monster trail leaves it behind on a level of the CC2 engine (sunk dirt becomes dirt_cc2, a blob's slime trail becomes slime_cc2). */
  cc2Twin?: string;
  /**
   * True for a terrain that is plain floor with wires on a level of the CC2 engine (the wire floor): the floor rules (melting an ice block,
   * setting a pad down, a blast catching fire under an actor, a bolt holder powering it) apply to it as to the floor tile itself.
   */
  cc2FloorLike?: boolean;
  /**
   * Block ids that survive entering this tile and clear it (format 14: the CC2 slime lists the dirt and ice blocks,
   * the CC3D slime the dirt, ice and colour blocks). The tile
   * turns into its `blockTransformsTo` terrain as the block arrives; any other block is destroyed as usual.
   */
  clearedByBlocks?: string[];
  /**
   * Monster ids that cannot enter this tile although it is passable by monsters (format 14, the CC2 turtle bars the
   * fireball). Absent: every monster the passability flags admit may enter.
   */
  barsMonsters?: string[];
  /**
   * Format 14, the lit CC2 flame jet: an actor standing in the tile is burnt unless it is fireproof (a player with
   * fire boots, a monster immune to fire), although monsters may walk in. Needs `hazard` "fire".
   */
  burnsOccupants?: boolean;
  /**
   * Format 15, the CC3D dirt: the terrain a block that enters this tile turns it into, for every block the tile admits
   * (`passableByBlock`) except those listed in `keptBy`, which pass over it and leave it as it is. The block itself
   * survives. Needs `keptBy` to be a list of block ids, possibly empty.
   */
  blockClearsTo?: string;
  /** Format 15, with `blockClearsTo`: the block ids that pass over the tile without clearing it (the ice blocks). */
  keptBy?: string[];
  /**
   * Format 15, the CC2 pop-up wall: block ids that cannot enter this tile although it is passable by blocks (the dirt
   * block). Absent: every block the passability flags admit may enter.
   */
  barsBlocks?: string[];
  /**
   * Format 15, the CC2 pop-up wall: the only monster ids that may enter this tile (the rover and the ghost); every other
   * monster is refused although the tile is passable by monsters. Absent: every monster the passability flags admit
   * may enter. Independent of `barsMonsters`.
   */
  admitsMonsters?: string[];
  /**
   * Format 15, the CC2 open trap: it closes on the first release of a linked brown button or the first fall of its wire
   * input, and becomes this trap id when only a brown button links it. Needs `isTrap`. Until then the tile is an open trap
   * that holds nothing; an actor standing on it when it closes is held, as in a trap.
   */
  closesTo?: string;
  /**
   * Format 15, with `closesTo`: the trap id the open trap becomes when a wire ends on it (needs `wiredTrap`), so the closed
   * trap keeps answering the wire.
   */
  closesToWired?: string;
  /**
   * Format 15, the CC2 pop-up wall: `transformsToOnLeave` waits while another actor still stands on the cell. Needs
   * `transformsToOnLeave`.
   */
  heldWhileOccupied?: boolean;
  /**
   * Format 15, the CC3D appearing wall: besides the player touching it, a block pushed or sliding into it and a monster
   * whose step into it is refused also turn it into its `revealsToOnTouch` terrain (and the push, slide or step is
   * refused). A monster that walks through solid tiles or names the tile in `passesTiles` is not stopped by it and does
   * not reveal it, and a mere probe (asking whether a monster could enter) reveals nothing. Needs `revealsToOnTouch`.
   */
  revealedByAny?: boolean;
  /**
   * Format 15, the CC3D slime: boot ids that together spare the player. A player holding ALL the listed boots survives
   * the tile and the cell turns into its `blockTransformsTo` terrain; any other actor is hurt as the hazard says. Needs
   * `hazard` "slime" and `blockTransformsTo`.
   */
  sparedByBoots?: string[];
  /**
   * Format 15, the CC2 powered devices: the id of the other form of this device, the powered ("on") form and the unpowered
   * ("off") form naming each other. The unpowered teleporter is not a teleporter (so never a destination) and the unpowered
   * transmogrifier does not transmogrify. Generic on purpose: wires switch a device by swapping it for its twin.
   * Load rule: a twin that a signal link ends on takes, at load, the form matching its input after the load-time settle,
   * whatever form was placed; an unwired twin keeps the form it was placed in (an unwired off form never activates).
   * A level with a link ending on either form is written as pack format 15.
   */
  poweredTwin?: string;
  /**
   * Format 16, the unpowered CC2 red pad: stepping on the tile sends the mover straight back out of it in the direction it
   * was facing, as the exit of a teleport onto itself. Not a teleporter (no destination, no group), so it never breaks the
   * live/off pairing of `poweredTwin`. Needs `poweredTwin` and no `isTeleporter`.
   */
  teleportsToSelf?: boolean;
  slideType?: 'ice' | 'force';
  blockedEntryDirections?: Direction[];
  blockedEdges?: Direction[];
  /**
   * A rail piece: the two sides it is open on. Every other side of the cell is closed to walkers, sliders, pushed
   * blocks and teleport exits (never to beams or shots), and the piece is entered and left only through these sides.
   */
  railSides?: Direction[];
  /** A swivel door: the tile the cell turns into after a quarter turn clockwise and counter-clockwise. */
  swivelTurns?: { cw: string; ccw: string };
  /**
   * 'cc2' on a swivel door that follows the Chip's Challenge 2 rule: its closed sides stop entering only, and leaving
   * through a closed side pushes the door round (clockwise when the side clockwise of the exit is closed too, else
   * counter-clockwise); leaving through an open side does not turn it. Absent: the Epoxy rule (closed sides stop both,
   * the door turns behind the actor to close the side it came in by).
   */
  swivelRule?: 'cc2';
  /**
   * A Chip's Challenge 2 track cell (terrain): up to six track segments, held per cell in the level's `railTracks`.
   * Whoever enters must come in through a side an active track opens; it leaves only along a track that joins the side
   * it came in by (see epoxyRailsCc2). The tile itself closes no side, so beams, shots and the checkers see it as open floor.
   */
  railJunction?: boolean;
  deflectionMap?: Partial<Record<Direction, Direction>>;
  /**
   * Format 17, the CC3D ice corner: whoever slides over the corner and finds its exit blocked is sent straight back the
   * way opposite to that exit, without the corner deflecting the bounce. That step crosses a closed side of the corner,
   * so the slider stops on the corner; a native corner turns the bounce and sends the slider back the way it came. Needs
   * `slideType` 'ice' and a `deflectionMap`.
   */
  cc3dCornerBounce?: boolean;
  forceDirection?: Direction | 'RANDOM';
  /** A turning force floor: no fixed direction; each arrival of any actor on any such cell takes the next direction of the level's shared turn. */
  forceCycle?: boolean;
  /** Boots that destroy the first monster the player touches, from either side, and are used up by it. */
  absorbsMonsterContact?: boolean;
  stealsBoots?: boolean;
  /** Entering the cell empties the player's keys, as stealsBoots empties the boots. */
  stealsKeys?: boolean;
  /** Terrain the cell turns into once the player or a block has left it. */
  transformsToOnLeave?: string;
  /** Item (a key or boots id) whose holder may not enter the cell; dropped elsewhere, the cell is floor. */
  forbiddenItem?: string;
  requiredKey?: string;
  consumesKey?: boolean;
  colorKey?: string;
  collectible?: 'key' | 'chip' | 'boot' | 'bonus' | 'charge' | 'gate' | 'stone' | 'token';
  /** A blast charge: the lit item it turns into when the player drops it. */
  dropsAs?: string;
  /** A pocket gate: the terrain tile it turns the player's floor cell into when dropped. */
  dropsAsTerrain?: string;
  /**
   * CC2 only: the item a yellow teleporter becomes when the level had more than one at load (a pad that can be picked up and
   * set down again). A gate item that drops as `teleport_forward`; the pad it drops as need not be flagged portableTeleporter.
   */
  cc2YellowPadItem?: boolean;
  /** CC2 only: the id of the actor (an entity of kind monster) this stone item becomes when a player sets it down on a CC2-engine level, in place of being thrown. */
  dropsAsActorCc2?: string;
  /** A tile only the engine creates (a pad picked up in a CC2 level): never offered by the editor palette, and refused in a level file. */
  runtimeOnly?: boolean;
  /** A lit blast charge: set on the item a dropped charge becomes, which blocks nothing and cannot be picked up. */
  litCharge?: boolean;
  /** Points added to the score when the item is picked up. */
  scoreBonus?: number;
  /**
 * CC2 only: a score bonus (collectible "bonus") that an actor with the normal pickup priority takes as it passes. The rolling
 * ball (rollingBallPicksUp) and, on a CC2-engine level, the rover read it.
 */
  takenByNormalPickupCc2?: boolean;
  /** Factor applied to the level score at the exit when the item is picked up. */
  scoreMultiplier?: number;
  /** Seconds added to (or, negative, taken from) the time left when the item is picked up. */
  timeBonusSeconds?: number;
  /** Boots only: while held, every monster takes this many times as long per step (an integer, 2 to 4). */
  slowsMonsters?: number;
  /** Boots only: while held, the player takes this many times less time per walking step (exactly 2 for now). */
  hastesPlayer?: number;
  /** Boots only: while held, the renderer marks invisible walls and appearing walls (purely visual). */
  revealsHiddenWalls?: boolean;
  pullsBlocks?: boolean;
  /**
   * Boots only (format 14, the CC2 helmet): while held, the player is not hurt by contact with a monster or a block
   * (the player may still not walk into a block that cannot be pushed). Absent: contact is fatal as usual.
   */
  shieldsFromContact?: boolean;
  /** A monster that arrives on the tile swaps its kind for its `transmogrifiesTo` pair; anything else passes unchanged. */
  transmogrifies?: boolean;
  /**
   * A transmogrifier that swaps by the CC2 table instead of the classic pairs: `cc2` reads the `transmogrifiesToCc2`
   * field of the actor (monster or block) that arrives, and leaves an actor without that field unchanged. Needs
   * `transmogrifies`. Absent: the classic pairs (`transmogrifiesTo`).
   */
  transmogrifyTable?: 'cc2';
  /**
   * A turn plate: quarter turns clockwise applied to the facing of an arrow block that arrives on the tile
   * (1 clockwise, -1 counter-clockwise). Anything else passes unchanged.
   */
  facingTurn?: 1 | -1;
  buttonAction?: ButtonAction;
  /** When 'player', only the player's step works the button: monsters and blocks that enter the cell press nothing. */
  buttonWorkedBy?: ButtonWorker;
  togglesTo?: string;
  /**
   * An item that swaps to another item at every press of the green button, wherever it lies (the Chip's Challenge 2
   * green chip and green bomb). The target names this item back.
   */
  itemTogglesTo?: string;
  /**
   * On a chip item: false when picking it up does not count toward the chips the level requires. Absent or true: it counts,
   * as the plain chip does.
   */
  countsAsChip?: boolean;
  /**
   * A wall that no blast destroys (the steel wall). The blast charge never removes terrain; dynamite does, and spares a
   * tile flagged blastProof or survivesDynamite.
   */
  blastProof?: boolean;
  /** Terrain that dynamite leaves as it is although it is no blast-proof wall (the socket and the logic gates). */
  survivesDynamite?: boolean;
  /**
   * Chip's Challenge 2 dynamite, set on the item the player carries and on the lit form it turns into: a blast that
   * clears items and terrain in a diamond-shaped region (see epoxyDynamite.ts), not the square of the blast charge.
   */
  cc2Dynamite?: boolean;
  /** CC2 engine, on a tile with `transformsToOnStep`: the player's step clears it only when that step ends, so monsters find the cell shut until then (the dirt). */
  clearsOnArriveCc2?: boolean;
  /**
   * Boots only (the steel foil): while held, a player who bumps a wall whose id is a key here turns it into the tile named by
   * the value, and does not move. Every target must be an impassable terrain, so the foil never opens a way. The boots stay held.
   */
  turnsWallsTo?: Record<string, string>;
  /** An item the player works by stepping on it (the toggle clock): the level timer pauses and resumes, and the item stays. */
  togglesTimer?: boolean;
  /**
   * An item that a block cannot be pushed onto, as monsters cannot enter a cell holding an item (the toggle clock); or
   * a floating colour block tile, which no second block is pushed onto on a native level (a converted CC3D level admits it).
   */
  blocksBlocks?: boolean;
  /** An item a dirt block cannot be pushed onto on a CC2-engine level (the chips, the yellow and green keys, the score bonuses and the stopwatches); other blocks still enter. */
  blocksDirtBlock?: boolean;
  /** A tile only this character may step on as the player; for the other character it is a wall. Monsters and blocks follow their own flags. */
  characterOnly?: PlayerCharacter;
  /** Per character, the boots the player must hold to step on this tile. A character not listed needs none. */
  bootsForCharacter?: Partial<Record<PlayerCharacter, string>>;
  /** Terrain the cell swaps to when a toggle_flames button is pressed. */
  flameTogglesTo?: string;
  /** Terrain this one flips to under a CC2 gray area button (a force floor turns round); absent: the button leaves it alone. */
  grayFlipsTo?: string;
  /**
   * CC2 engine only: a wire end touching this tile powers it, and on the rising edge it flips (a force floor reverses
   * through grayFlipsTo, a swivel door turns clockwise through swivelTurns). Has no effect on other levels.
   */
  flipsOnPower?: boolean;
  isTeleporter?: boolean;
  /**
   * CC2 only: the green pad: a monster or bowling ball on it goes through at the Lexy frame its step ends in (CcArrival.greenPad), and a failed
   * jump spends its next decision. Blocks go through every pad when their step ends; the flag is read for monsters and by the CC3D pace.
   */
  teleportJumpsAtStepStartCc2?: boolean;
  /** CC2 engine only: a teleporter whose exit the player may decide himself at his next decision (the red and yellow pads); the plain pads force the exit. */
  teleportSoftCc2?: boolean;
  /** Teleporters chain only within their group; ungrouped teleporters form one network. */
  teleportGroup?: string;
  /**
   * The sides a mover may leave this teleporter by, in order, counted from the way it was facing when it entered: only
   * ahead, or ahead, right, left, back. Absent on a native teleporter, which keeps the player's own order (ahead, then
   * north, east, south, west) and sends blocks and monsters ahead only. Format 14 adds `random` (the exit is drawn
   * among the other pads of the group, from the deterministic random source of the level) and `cc2_red` (the CC2 red
   * teleporter order). Deferred for teleport_red_cc2: the CC2 red wiring and the player-chosen exit
   * (teleport_allow_override) are not modelled and have no field.
   */
  teleportExitOrder?: TeleportExitOrder;
  /** A teleporter the player set down: it links with the other such pads found on the terrain at the moment of the jump. */
  portableTeleporter?: boolean;
  /**
   * A relay pad: `dark` is plain floor, `lit` is a teleporter of the group "relay". A pad that a signal link ends on
   * follows its input (lit while on, dark while off); an unlinked pad keeps the form it was placed in.
   */
  relayPad?: 'dark' | 'lit';
  /** A relay pad: the id of its other form, which the pad swaps to when its input changes. */
  relayTwin?: string;
  isTrap?: boolean;
  /**
   * Format 17, the sealed trap: a trap that no button ever opens. Whatever enters it stays held for good, whether or not a
   * brown button is pressed or a wire is powered, and a trap link or a signal link ending on it changes nothing. Needs
   * `isTrap` and neither `closesTo` nor `wiredTrap`.
   */
  sealedTrap?: boolean;
  isCloneMachine?: boolean;
  /** Whether a laser beam passes through the cell; every tile declares it. */
  laserTransparent?: boolean;
  /** Direction a laser emitter fires in. */
  laserEmitter?: Direction;
  /** Present on a shot launcher: the terrain that fires a flying shot the way it faces when a linked trigger is worked. */
  shotLauncher?: ShotLauncherDefinition;
  /** Group a laser receiver belongs to: it drives the laser gates of that group while a beam reaches it. */
  laserReceiverGroup?: string;
  /** Group of a laser gate: it is open while any receiver of the group is lit. */
  laserGateGroup?: string;
  /** Whether a laser gate is the open (true) or the closed (false) form of its pair. */
  laserGateOpen?: boolean;
  /** The other form of a laser gate (closed to open and back), swapped by the receivers of its group only. */
  laserGateTogglesTo?: string;
  /** Colour of a pressure plate: a hold door of the same colour opens while every plate of it is pressed. */
  plateColor?: ChannelColor;
  /** Colour of a hold door; it is open while every plate of that colour is pressed. */
  holdDoorColor?: ChannelColor;
  /** Whether a hold door is the open (true) or the closed (false) form of its pair. */
  holdDoorOpen?: boolean;
  /** The other form of a hold door (closed to open and back), swapped by the plates of its colour only. */
  holdDoorTogglesTo?: string;
  /**
   * When a hold door closes on a cell that is occupied: true (the default) closes it at once, the occupant
   * may leave and nothing may enter; false keeps it open until the cell is free, as a laser gate does.
   */
  holdDoorClosesOnOccupant?: boolean;
  /**
   * A signal source: 'held' is on while its cell is occupied, 'pulse' is on for one settle after something
   * arrives on its cell. A laser receiver is a source through laserReceiverGroup.
   */
  signalSource?: 'held' | 'pulse' | 'inverted' | 'toggle' | 'charged';
  /**
   * Format 16, the CC2 orange button: a held source that every actor on its cell presses (sliding or flying ones, a block
   * and a monster alike), whatever `pressesPlates` says about the actor. Needs `signalSource` "held".
   */
  pressedByAnyActor?: boolean;
  /**
   * A toggle switch (signalSource 'toggle'): whether this form is the powered one. The state of the switch is its terrain
   * form, so it lives in the terrain (snapshots and hashes already cover it).
   */
  signalToggleOn?: boolean;
  /** A toggle switch: the id of its other form, which the switch becomes each time an actor arrives on it. */
  signalToggleTwin?: string;
  /**
   * The other form of a purple wall or a wired flame jet, which the cell becomes on every change of the signal wired
   * into it (a rising and a falling edge alike). It is not togglesTo: the green button swaps every togglesTo tile and
   * never touches this one.
   */
  wireTogglesTo?: string;
  /** A trap that a signal link may end on: it is open while that signal is on, besides while a brown button is held. */
  wiredTrap?: true;
  /** A signal gate: the logic it applies to the signals linked into it. */
  signalGate?: 'and' | 'or' | 'not' | 'xor' | 'latch' | 'nand' | 'dlatch' | 'counter';
  /** A latch tile that starts with its bit on; the bit itself lives in the signal state. */
  signalLatchStartsOn?: true;
  /** A counter gate tile: the digit (0 to 9) it starts with; the count itself lives in the signal state. */
  signalCounterStart?: number;
  /** Channel of a colour toggle wall; a toggle wall that declares none belongs to the green channel. */
  toggleChannel?: ChannelColor;
  /** The other form of a colour toggle wall, swapped by the toggle button of its channel only. */
  channelTogglesTo?: string;
  /** Colour of the colour block that made this walkable cell by sinking into water. */
  floatingBlockColor?: ChannelColor;
}

/** Colours of the plate, hold door and toggle channels. Green is the existing toggle wall channel. */
export type ChannelColor = 'red' | 'green' | 'blue' | 'yellow';

export type ButtonAction =
  | 'toggle_walls'
  | 'reverse_tanks'
  | 'hold_trap'
  | 'trigger_cloner'
  | 'toggle_flames'
  | 'swap_chips_bombs'
  | 'toggle_walls_red'
  | 'toggle_walls_blue'
  | 'toggle_walls_yellow'
  | 'steer_monsters'
  | 'fire_launchers'
  | 'pulse_wired_area';

/** How a shot launcher fires. */
export interface ShotLauncherDefinition {
  /** The way the launcher faces, and the way its shots first fly. */
  dir: Direction;
  /** Ticks a shot takes to cross one cell (a whole number of at least 1). */
  stepTicks: number;
}

/** Who works a button: only the player when it says 'player', anything that steps on it otherwise. */
export type ButtonWorker = 'player';

/** The formats that reserve ids for mechanics Epoxy does not implement. */
export type UnimplementedSource = 'cc2';

export interface TilesConfig {
  categories: Array<{ id: string; i18nKey: string }>;
  tiles: Record<string, TileDefinition>;
}

/** The reserved Chip's Challenge 2 definitions (public/configs/cc2-tiles.json): tiles and items, blocks and monsters. */
export interface Cc2ReservedConfig {
  tiles: Record<string, TileDefinition>;
  entities: Record<string, EntityDefinition>;
}

export interface EntityDefinition {
  id: string;
  category: string;
  kind: 'block' | 'monster';
  i18nKey: string;
  /** Key of a longer description (the reserved CC2 ids carry one). */
  descriptionKey?: string;
  /** A reserved id of a source format whose entity Epoxy does not play: it stays where it was placed and does nothing. */
  unimplemented?: UnimplementedSource;
  pushable?: boolean;
  slidesOnIce?: boolean;
  slidesOnForce?: boolean;
  waterTransformsTo?: string;
  meltsInFireTo?: string;
  destroyedByFire?: boolean;
  /** Whether a bomb on the cell the block enters destroys both. */
  destroyedByBomb?: boolean;
  moveIntervalTicks?: number;
  movementPattern?: string;
  /** A monster that sleeps in the floor: the entity type it becomes when the player ends an arrival next to it. */
  wakesTo?: string;
  /** The Epoxy engine alone plays this entity: Lynx and CC3D rulesets and the .DAT format refuse it. */
  epoxyOnly?: boolean;
  /** An entity only the engine creates (the rolling ball): never offered by the editor palette, never placed by a level. */
  runtimeOnly?: boolean;
  /** The classic cadence (see coreConstants): this monster follows it on every level that plays the classic rules. */
  ccCadence?: boolean;
  /** The classic cadence on a level played by the CC2 engine only (CC2 gives these monsters the classic step). */
  cc2Cadence?: boolean;
  /**
   * Ticks of the decision cycle of this monster on a level played by the CC2 engine (Lexy movement_parity * 4): it decides only
   * in the first CC_TEETH_ACTIVE_TICKS ticks of each cycle, shifted by CC2_TEETH_PHASE_OFFSET. Needs `cc2Cadence`.
   */
  cc2DecisionCycleTicks?: number;
  /** Ticks of one classic-cadence step of this monster; absent means the standard classic step. */
  ccStepTicks?: number;
  /** A monster whose contact kills a player although a helmet shield (shieldsFromContact) would protect from other monsters. */
  killsShieldedPlayer?: boolean;
  turnOrder?: RelativeTurn[];
  immuneToWater?: boolean;
  immuneToFire?: boolean;
  avoidsFire?: boolean;
  /** Turned around when a reverse_tanks button is pressed. */
  reversedByButton?: boolean;
  /** Orientation of a laser mirror: 'slash' (/) or 'backslash' (\). A mirror is a block. */
  mirrorAxis?: MirrorAxis;
  /**
   * Makes a mirror one-sided: the corner of the cell its reflecting face looks toward. The mirror runs
   * along the diagonal that cuts that corner off, so 'NE' and 'SW' need the 'backslash' axis and 'NW' and
   * 'SE' the 'slash' axis. A shot (or a laser beam) that enters the cell through one of the two sides
   * that meet at the corner is turned out of the other one; one that enters through the two other sides
   * hits the back: a shot destroys the mirror and is spent, a beam stops without covering the cell.
   */
  mirrorFrontCorner?: MirrorCorner;
  /** What a flying shot does to the entity it runs into; see ShotEffect for the defaults. */
  shotEffect?: ShotEffect;
  /** Terrain hazards a block refuses to enter, by push, slide, teleport or clone. */
  refusesHazards?: Array<NonNullable<TileDefinition['hazard']>>;
  /** A block that refuses to enter a cell holding an item other than a bomb (a colour block of the CC3D rules). */
  refusesItems?: boolean;
  /** Colour of a colour block: it presses the plates of this colour only (a plain entity presses every plate). */
  plateColor?: ChannelColor;
  /**
   * Whether the entity presses pressure plates. Blocks do by default; a monster does by default unless it
   * flies (see `flying`). An explicit value always wins.
   */
  pressesPlates?: boolean;
  /** A flying monster passes over a colour plate without pressing it, unless `pressesPlates` says otherwise. */
  flying?: boolean;
  /** Present on a turret: a block that fires a short beam from the cell it faces. */
  turretBeam?: TurretBeamDefinition;
  /**
   * Present on an arrow block: the sides, read relative to its facing, that show an arrow. A push moves
   * the block only toward one of these sides; slides, teleports and clone machines ignore them.
   */
  pushArrows?: RelativeTurn[];
  /**
   * Present on a block: the block ids this block may push along in a line when the player pushes it (CC2 chain
   * pushing). A wall, the map edge, a sliding block or a block that cannot yield refuses the whole push (the plan is checked before anything moves); a line that a move then breaks up may stop partway. Absent: the
   * block pushes no other block. Not `pushesBlocks`, which lets a monster push blocks (the rover chains them on the CC2 engine off the CC3D pace; mirror players and other engines push one).
   */
  chainPushes?: string[];
  /**
   * A monster that never decides a step of its own: it moves only when a button of this action is worked
   * (see ButtonAction 'steer_monsters'), one step in the direction the player moved.
   */
  steeredBy?: ButtonAction;
  /** Whether a monster pushes a block it walks into. The rover chains blocks on the CC2 engine off the CC3D pace; mirror players (mirror_chip, mirror_melinda) and other engines push one block only. */
  pushesBlocks?: boolean;
  /** A monster kind that swaps for this one on a transmogrifier tile (the pairing is symmetric). */
  transmogrifiesTo?: string;
  /**
   * The actor (monster or block, of the same kind) this one becomes on a transmogrifier whose `transmogrifyTable` is
   * `cc2`. Unlike `transmogrifiesTo` the table need not be symmetric (bug, glider, paramecium and fireball form a cycle).
   */
  transmogrifiesToCc2?: string;
  /**
   * `transmogrifiesToCc2` applies on the CC2 engine only (off the CC3D pace): a native or CC3D level keeps this actor as it is on a CC2
   * transmogrifier (the blue and yellow tank pair, which native levels play as a roaming tank and a steered puppet). Set only when true.
   */
  transmogrifiesCc2EngineOnly?: true;
  /**
   * Instead of `transmogrifiesToCc2`: the monsters this one may become on a CC2 transmogrifier, one drawn from the level
   * random source (the CC2 blob). Exclusive with `transmogrifiesToCc2`.
   */
  transmogrifiesToCc2Pool?: string[];
  /** Tile ids a monster may enter although the tile is not passable by monsters (hazards still apply on arrival). */
  passesTiles?: string[];
  /**
   * Tile ids of `passesTiles` that bar this monster on a level played by the CC2 engine off the CC3D pace (the yellow tank is in
   * Lexy's monster_typical set, which gravel bars: tiletypes.js:842-844, defs.js:103-107).
   */
  passesTilesNotCc2?: string[];
  /**
   * Format 15, the CC3D ice block: tile ids this block may enter, pushed or sliding, where blocks are otherwise refused
   * (the security gates), without changing them. A block only.
   */
  slidesOverTiles?: string[];
  /**
   * A block that, sliding on ice, stops where it is when the next cell refuses it (a wall, an appearing wall that its bump
   * has just shown, a block it cannot push), as the CC3D blocks do; without it the block bounces back the way it came, as
   * the CC2 blocks do. A force floor never bounces a block either way. Needs `slidesOnIce`.
   */
  stopsAtWall?: boolean;
  /**
   * A block that, sliding on ice or a force floor, crushes a monster standing in the next cell and goes on into its cell,
   * as the CC3D dirt and colour blocks do (a pushed block is still refused by the monster). Needs `slidesOnIce` or
   * `slidesOnForce`.
   */
  crushesMonsters?: boolean;
  /**
   * Format 15, the CC3D ice block: the `chainPushes` list of the head block (the one the player pushes) governs the whole
   * line, whatever the blocks behind it would push themselves. Needs `chainPushes`.
   */
  chainPushesTransitive?: boolean;
  /**
   * Tile ids that bar the ordinary monsters but that this one walks onto (the CC2 rover: exit, socket, dirt, gravel...).
   * Dirt is packed down as it arrives and a socket opens once no chip is missing; a socket stays a wall until then.
   */
  entersBarredTiles?: string[];
  /**
   * Tile ids this monster walks onto on a level played by the CC2 engine only, in addition to `entersBarredTiles` (the CC2
   * rover, which Lexy keeps outside monster_typical: defs.js:104-107). Read on the CC2 engine alone.
   */
  entersBarredTilesCc2?: string[];
  /**
   * Characters whose player this monster runs from: a chasing monster flees them and a fleeing one chases them
   * (the CC2 teeth flee Melinda, the CC2 timid teeth flee Chip). Absent: the pattern applies to every character.
   */
  fleesCharacters?: PlayerCharacter[];
  /** A monster that walks into any tile, doors and walls included (a ghost); see `blockedByTiles` and `blockedByHazards` for what still stops it. */
  passesSolidTiles?: boolean;
  /** Tile ids a monster that passes solid tiles still cannot enter. */
  blockedByTiles?: string[];
  /** Hazards of the destination tile that stop a monster that passes solid tiles. */
  blockedByHazards?: Array<NonNullable<TileDefinition['hazard']>>;
  /** A monster that crosses thin walls and other cell edges as if they were not there. */
  ignoresCellEdges?: boolean;
  /** A monster that cannot enter a cell under a canopy (the CC2 bug and rover). */
  blockedByCanopy?: boolean;
  /** A monster that cannot step from a cell under a canopy into another one (the CC2 blob). */
  blockedBetweenCanopies?: boolean;
  /**
   * A monster that the floor does not move or hurt: ice and force floors do not carry it, a rail or a swivel door
   * does not turn it, a trap does not hold it, and a bomb, fire, slime or a transmogrifier does nothing to it.
   * Buttons and teleporters still work on it.
   */
  ignoresFloorEffects?: boolean;
  /** A monster that walks over items without being stopped by them (it picks them up only with `picksUpItems`). */
  passesItems?: boolean;
  /**
   * A monster that picks up the keys (the red one excepted) and the tools it walks over, as the CC2 ghost and rover do:
   * the item leaves the map and is lost. Chips, bonuses, the red key and bombs stay where they are.
   */
  picksUpItems?: boolean;
  /**
   * A monster that ice and force floors (plain, random or turning) neither carry nor turn: on them it keeps to its own
   * movement pattern, as on plain floor (the CC3D blinky and screamer).
   */
  ignoresSlidingFloors?: boolean;
  /**
   * A monster that melts the ice block it tries to enter: the block is removed, the floor under it becomes what the
   * block melts into, and the monster does not move that step (the CC3D screamers).
   */
  meltsIceBlocks?: boolean;
  /** CC2 engine: a monster that melts an ice block it bumps and then tries its next way (the fireball, Lexy ice_block.on_after_bumped). */
  meltsIceOnBumpCc2?: boolean;
  /** CC2 engine: a monster that, holding the tool that protects from a fire it arrives on, turns the fire into floor (the ghost with fire boots, Lexy fire.on_arrive). */
  erasesHazardWithToolCc2?: boolean;
  /** CC2 engine: a monster a CC2 hint does not bar (the ghost, the rover, the rolling ball and the mirror players). */
  passesCc2Hints?: boolean;
  /** CC2 engine, on a block: water that swallows it becomes plain floor, not dirt (the frame blocks, Lexy water.on_arrive). */
  waterBecomesFloorCc2?: boolean;
  /** A monster that slime does not kill (the CC3D omni); without it a monster that enters slime dies. */
  immuneToSlime?: boolean;
  /** A monster that steps onto turtles, which sink into water behind it when it leaves them (the CC3D monsters). */
  entersTurtles?: boolean;
  /** A monster that leaves any turtle it stands on afloat instead of sinking it, turtle_cc2 included (the CC3D blinkies; the glider has it without `entersTurtles`). */
  leavesTurtlesAfloat?: boolean;
  /** Tile the monster leaves on the plain, itemless floor cell it steps out of (the CC3D omni leaves slime). */
  trailTile?: string;
  /** A monster that follows the behaviour of these monsters in turn (movement pattern `emulate_cycle`), in this order. */
  emulates?: string[];
  /** Step decisions a monster that `emulates` others takes before it moves on to the next behaviour. */
  emulationSwitchAttempts?: number;
  /**
   * A mirror player: it copies each move the player attempts while the player is this character, with that
   * character's own rules (a mirror Chip slides on ice, a mirror Melinda does not and is stopped by dirt and gravel).
   */
  mirrorsCharacter?: PlayerCharacter;
  /** The key item a mirror player never uses up (its own colour of key, as in CC2). Native levels: it opens those doors without holding the key. CC2 engine: it must hold one it picked up, and it spends every other colour. */
  mirrorKey?: string;
}

/** How a turret fires and turns. Only `length`, `turn` and `turnPeriodTicks` are required in the config. */
export interface TurretBeamDefinition {
  /** Cells the beam reaches from the turret, 1 to 8. */
  length: number;
  /** Quarter turns per period: 0 fixed, 1 clockwise, -1 counter-clockwise. */
  turn: TurretTurn;
  /** Fires in the four directions at once instead of the one it faces. */
  allSides?: boolean;
  /** Ticks between two quarter turns of a turning turret. */
  turnPeriodTicks: number;
  /** A player push turns the turret toward the push (true by default); slides keep its facing. */
  faceOnPush?: boolean;
  /** 'block' (default) stops where a block could not enter, items included; 'laser' follows the laser opacity of tiles. */
  opacity?: TurretOpacity;
  /** The turret stays silent and still until the player's first step (true by default). */
  firesAfterFirstStep?: boolean;
}

/** Quarter turns a turret makes each period. */
export type TurretTurn = -1 | 0 | 1;

/** How far a turret beam sees through terrain and items. */
export type TurretOpacity = 'block' | 'laser';

/** Orientation of a laser mirror. */
export type MirrorAxis = 'slash' | 'backslash';

/** A corner of a cell, named by the two sides that meet there. */
export type MirrorCorner = 'NE' | 'NW' | 'SE' | 'SW';

/**
 * What a flying shot does to the entity in the cell it enters, the shot ending in every case but
 * 'reflect': 'stop' leaves the entity unharmed, 'destroy' removes it, 'melt' removes it and leaves
 * its meltsInFireTo terrain, 'reflect' turns the shot as the mirror does. When an entity declares
 * none, a monster is destroyed, a mirror reflects and any other block stops the shot.
 */
export type ShotEffect = 'stop' | 'destroy' | 'reflect' | 'melt';

export interface MonstersConfig {
  entities: Record<string, EntityDefinition>;
}

export interface AudioNote {
  freq: number;
  durationMs: number;
  gain: number;
  /** Frequency the note glides to by its end, in Hz; the pitch stays constant when omitted. */
  slideToFreq?: number;
  /** Linear rise from silence to the note gain, in milliseconds; the note starts at full gain when omitted. */
  attackMs?: number;
}

export interface AudioEffectConfig {
  waveform: OscillatorType;
  notes: AudioNote[];
  /**
   * Sampled variants played round-robin instead of the notes, relative to `sfxBaseUrl`.
   * The notes stay as the fallback while a file is not decoded or cannot be loaded.
   */
  files?: string[];
  /** Hard cap on a sampled effect, in milliseconds; the source stops there. */
  maxDurationMs?: number;
  /** Linear fade to silence ending at `maxDurationMs`; needs `maxDurationMs`. */
  fadeOutMs?: number;
  /** Sampled effect loudness relative to the master and effects volumes (1 when omitted). */
  gain?: number;
  /** Minimum time between two starts of this effect, in milliseconds; calls inside it are skipped (no limit when omitted). */
  minIntervalMs?: number;
}

/** A track streamed from audio files; the first file the browser can decode is played. */
export interface FileTrackConfig {
  id: string;
  i18nKey: string;
  source: 'file';
  /** File names relative to `musicBaseUrl`; the extension selects the MIME type in `fileMimeTypes`. */
  files: string[];
  /** Track loudness relative to the music volume (1 when omitted). */
  gain?: number;
}

export type MusicTrackConfig = FileTrackConfig;

/** Mixing parameters read from the optional `musicMix` block of audio.json. */
export interface MusicMixConfig {
  /** Gain an envelope ramps down to (exponential ramps cannot reach zero). */
  releaseFloorGain: number;
  /** Fade-in of a file track, so it does not start with a click. */
  fileFadeInMs: number;
}

export interface AudioConfig {
  masterVolume: number;
  sfxVolume: number;
  musicVolume: number;
  effects: Record<string, AudioEffectConfig>;
  /** Effect id played for a step onto a terrain, keyed by tile `slideType` or `hazard`. */
  terrainStepEffects?: Record<string, string>;
  tracks?: MusicTrackConfig[];
  musicMix?: Partial<MusicMixConfig>;
  /** Folder the file tracks are loaded from. */
  musicBaseUrl?: string;
  /** Folder the sampled effect files are loaded from. */
  sfxBaseUrl?: string;
  /** MIME type by file extension, used to ask the browser whether it can play a file. */
  fileMimeTypes?: Record<string, string>;
  /** Music mode used until the player picks one: 'default', 'random' or 'custom'. */
  defaultMusicMode?: string;
}

export interface DatElementMapping {
  kind: 'terrain' | 'item' | 'entity' | 'player';
  id: string;
  dir?: Direction;
  isClonerTemplate?: boolean;
  /** Read by the decoder only: the encoder never picks this code, another code is the standard one. */
  decodeOnly?: boolean;
}

/** A run of byte codes, both ends included, that share one meaning. */
export interface DatByteRange {
  first: number;
  last: number;
  element: DatElementMapping;
}

/** How a .DAT file is read under the Lynx ruleset: what differs from byteToElement. */
export interface DatLynxConfig {
  /** Meaning of a code that neither byteToElement nor the overrides know. */
  fallbackElement: DatElementMapping;
  /** Codes whose Lynx meaning differs from byteToElement. */
  byteOverrides: Record<string, DatElementMapping>;
  /** Code ranges whose Lynx meaning differs from byteToElement; single overrides win. */
  byteRangeOverrides: DatByteRange[];
}

export interface DatFormatConfig {
  magicHeaders: number[];
  defaultMagicHeader: number;
  rleMarkerByte: number;
  passwordXorKey: number;
  layerByteLength: number;
  /** Cells per row of a layer. Falls back to the game grid width when unset. */
  layerWidth?: number;
  /** Rows of a layer. Falls back to the game grid height when unset. */
  layerHeight?: number;
  /** Upper bound on the level count read from a pack header. */
  maxLevelCount?: number;
  fieldCodes: {
    timeLimit: number;
    chipsRequired: number;
    title: number;
    trapLinks: number;
    cloneLinks: number;
    encryptedPassword: number;
    hint: number;
    plainPassword: number;
    author?: number;
    monsterList: number;
  };
  byteToElement: Record<string, DatElementMapping>;
  /** Lynx reading of the codes; when unset, Lynx reads the same table as the Epoxy ruleset. */
  lynx?: DatLynxConfig;
}

export interface TrapLink {
  buttonX: number;
  buttonY: number;
  trapX: number;
  trapY: number;
}

/**
 * A trigger (a tile with the fire_launchers action) wired to a shot launcher: working the trigger
 * fires that launcher. A trigger may have several links; a trigger with none fires nothing.
 */
export interface LauncherLink {
  buttonX: number;
  buttonY: number;
  launcherX: number;
  launcherY: number;
}

/**
 * A signal wire from one device to another (Epoxy ruleset only): the output of the `from` cell feeds the `to` cell.
 * What each end is (a source, a gate or a sink) comes from the tile on the cell, never from the link.
 */
export interface SignalLink {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  /** The ports a wire of a gate with ordered ports joins, 1 to 16 characters (see signalPorts.ts). */
  port?: string;
}

/** A shot in flight. It sits in a cell, never in the launcher's, and flies until it hits something. */
export interface Shot {
  x: number;
  y: number;
  dir: Direction;
  /** Ticks left to wait before the shot crosses its next cell. */
  cooldown: number;
  /** Converted CC3D level, speed orb held: half a tick is already taken from the wait (cc3dCountdown). */
  cc3dHalfStep?: boolean;
  /** What the shot is when it is not a launcher's: a stone the player threw. Absent on a launcher shot. */
  payload?: 'hurl_stone';
}

export interface CloneLink {
  buttonX: number;
  buttonY: number;
  clonerX: number;
  clonerY: number;
  templateType: string;
  templateDir: Direction;
}

export interface EntityPlacement {
  x: number;
  y: number;
  type: string;
  dir: Direction;
  /**
   * The own movement direction of a directional block imported on a clone machine; the clone it releases leaves this way, while `dir`
   * stays its arrows. Absent when it equals `dir`, and on every other entity; a level imported before this field existed gets it only
   * after a re-import. Ignored by a build that predates it (it starts the block along its arrows), so the pack format version stays.
   */
  heading?: Direction;
}

/**
 * How a level is won: reach the exit, cover every block target with a block,
 * or light every laser receiver.
 */
export type WinRule = 'exit' | 'targets' | 'receivers';

/** The exit orders a teleporter tile may name (see TileDefinition.teleportExitOrder). */
export type TeleportExitOrder = 'forward_only' | 'forward_right_left_back' | 'random' | 'cc2_red';

/** The character a level is played with (Epoxy ruleset only); absent on a level means Chip. */
export type PlayerCharacter = 'chip' | 'melinda';

/** The cells one beam of a turret covers, from its muzzle outwards. */
export interface TurretLane {
  /** The turret's cell. */
  readonly x: number;
  readonly y: number;
  /** Direction the beam leaves the turret in. */
  readonly dir: Direction;
  /** The cells covered, nearest first; never empty. */
  readonly cells: readonly GridPoint[];
}

/**
 * One cell crossed by a laser beam. `horizontal` and `vertical` tell which
 * axes the beam travels along in the cell: both are set where a mirror turns it.
 */
export interface BeamCell {
  x: number;
  y: number;
  horizontal: boolean;
  vertical: boolean;
}

/**
 * Rules a level is played under. 'epoxy' is Epoxy's own rules and the default;
 * 'lynx' is the Tile World Lynx rules, used by community packs;
 * 'cc3d' is the compatibility engine for user-imported community levels, which
 * carry their data in CompiledLevel.cc3d.
 */
export type Ruleset = 'epoxy' | 'lynx' | 'cc3d';

/**
 * Pilot design note of a block puzzle: how many blocks the level needs and
 * for what. With no spare, the level holds `waters + targets` blocks.
 */
export interface BlockBudget {
  /** Water cells the stored solution fills with a block. */
  waters: number;
  /** Block targets covered when the level is won. */
  targets: number;
}

/** The rules flavor of an Epoxy level: 'cc' plays with the classic Chip's Challenge timing rules. */
export type RulesFlavor = 'cc';
/** A rule profile of the Lynx ruleset: 'cclp' plays the Lynx rules every non-official CC1 .DAT (bundled or imported) is played under. */
export type RulesProfile = 'cclp';

export interface LevelBlueprint {
  id: string;
  /** Pilot levels only: the campaign level this one deliberately reworks, exempt from the originality comparison with it. */
  reworkOf?: string;
  /** Pilot levels only: the blocks the level needs, checked against its block count by the pilot design tests. */
  blockBudget?: BlockBudget;
  theme?: string;
  solution?: string;
  /** Win rule of the level; absent means 'exit'. */
  winRule?: WinRule;
  /** Character the level is played with; absent means Chip (Epoxy ruleset only). */
  character?: PlayerCharacter;
  /** Ruleset the level was made for; absent means 'epoxy'. */
  ruleset?: Ruleset;
  /** The CC3D level data; the engine of the 'cc3d' ruleset reads only this. */
  cc3d?: Cc3dLevel;
  /** Source record of a level imported from a CC2 file; absent on every other level, and ignorable by any reader. */
  cc2?: Cc2LevelData;
  /**
   * The Epoxy engine plays this level with the classic Chip's Challenge timing rules (monster cadence, slides, force
   * floors), introduced batch by batch. Absent means the Epoxy rules; a build that does not know the value ignores it.
   * A level that carries `cc2` plays with these rules too (see usesCcRules).
   */
  rulesFlavor?: RulesFlavor;
  /** With ruleset 'lynx': the rule profile of every non-official CC1 .DAT (see CompiledLevel.rulesProfile). */
  rulesProfile?: RulesProfile;
  number: number;
  titleKey?: string;
  customTitle?: string;
  hintKey?: string;
  customHint?: string;
  /** Level author, from DAT field 9. */
  author?: string;
  password: string;
  timeLimitSeconds: number;
  chipsRequired: number;
  playerStart: { x: number; y: number; dir: Direction };
  /**
   * The other players of a level with several (CC2 levels with Chip and Melinda on the map), in swap order after the one
   * at playerStart; absent on a level with one player. Each one has its own character.
   */
  extraPlayers?: ExtraPlayerStart[];
  rows?: string[];
  terrain?: string[][];
  /** Thin walls on cells of any terrain (Epoxy ruleset only); see CompiledLevel.cellEdges. */
  cellEdges?: CellEdge[];
  /** Texts of single hint tiles; see CompiledLevel.cellHints. */
  cellHints?: CellHint[];
  /** Track segments of the Chip's Challenge 2 track cells (Epoxy ruleset only); see CompiledLevel.railTracks. */
  railTracks?: RailTrackCell[];
  /** Terrain hidden under a removable top (Epoxy ruleset only); see CompiledLevel.underlays. */
  underlays?: CellUnderlay[];
  terrainOverrides?: Array<{ x: number; y: number; id: string }>;
  /** Item placements, or a full item grid as the editor exports it. */
  items?: Array<{ x: number; y: number; id: string }> | (string | null)[][];
  itemGrid?: (string | null)[][];
  entities: EntityPlacement[];
  trapLinks: TrapLink[];
  cloneLinks: CloneLink[];
  /** Triggers wired to shot launchers (Epoxy ruleset only); absent when the level has none. */
  launcherLinks?: LauncherLink[];
  /** Signal wires between devices (Epoxy ruleset only); absent when the level has none. */
  signalLinks?: SignalLink[];
}

/** One chapter of the Epoxy campaign: a titled run of levels, listed by id. */
export interface CampaignChapter {
  id: string;
  titleKey: string;
  subtitleKey: string;
  levels: string[];
}

/** The level file of an optional built-in pack, and of the pilot test levels (all share the legend of levels.json). */
export type PilotLevelsConfig = Pick<LevelsConfig, 'levels'>;

/** public/configs/campaign.json: how the Epoxy campaign levels are grouped into chapters. */
export interface CampaignConfig {
  chapters: CampaignChapter[];
}

export interface LevelsConfig {
  legend: Record<string, { terrain: string; item?: string }>;
  levels: LevelBlueprint[];
}

/** Thin walls on the sides of one cell, whatever its terrain (Epoxy ruleset only). */
export interface CellEdge {
  x: number;
  y: number;
  /** The blocked sides of the cell; a step across a blocked side is stopped from either cell. May be empty when `canopy` is set. */
  sides: Direction[];
  /**
   * A CC2 canopy covers the cell: what lies under it is hidden, and bugs and rovers cannot enter it. Written only
   * when true; a canopy on a cell with no thin wall is an entry with no side.
   */
  canopy?: true;
}

/**
 * The text a hint tile shows when the player stands on it, in place of the level hint. One entry per cell at most.
 * An entry on a cell that is not a hint tile is never shown.
 */
export interface CellHint {
  x: number;
  y: number;
  text: string;
}

/**
 * The track segments of one Chip's Challenge 2 track cell (terrain `rail_junction`, Epoxy ruleset only). `mask` holds one
 * bit per segment in the order of the Lexy's Labyrinth railroad: bit 0 north-east, 1 south-east, 2 south-west, 3 north-west,
 * 4 east-west, 5 north-south. A cell with a switch has an `active` segment (0 to 5, the bit number): only that segment
 * is open until the switch advances. `entry` is the side an actor standing on the cell at the start came in by;
 * absent means the south side (the track modifier's default of an actor that came in moving north).
 */
export interface RailTrackCell {
  x: number;
  y: number;
  mask: number;
  active?: number;
  entry?: Direction;
}

/**
 * The terrain hidden under a removable top (a door, a socket, a blue fake wall, dirt) of one cell, Epoxy ruleset
 * only. The cell plays as its top until the top is removed by the player, and then as this terrain.
 */
export interface CellUnderlay {
  x: number;
  y: number;
  terrain: string;
}

export type SignalNodeKind = 'source' | 'and' | 'or' | 'not' | 'xor' | 'latch' | 'nand' | 'dlatch' | 'counter' | 'sink';

export interface SignalNodeSpec {
  /** Index of the node's cell (y * width + x); unique in a network. */
  cell: number;
  kind: SignalNodeKind;
  /** Latch nodes only: the bit the latch starts with at load; off when absent. */
  startBit?: boolean;
  /** Counter nodes only: the digit (0 to 9) the counter starts with at load; 0 when absent. */
  startValue?: number;
}

export interface SignalLinkSpec {
  /** Cell index of the node the signal leaves. */
  from: number;
  /** Cell index of the node the signal enters. */
  to: number;
  /**
   * The ports the wire joins, for a gate with ordered ports (see signalPorts.ts): `in0` or `in1` names the input of the
   * gate the link enters, `out0` or `out1` the output of the counter it leaves, `out1>in0` both. Absent: the first input,
   * the first output.
   */
  port?: string;
}

/**
 * What a signal network remembers between settles; every array is indexed by node in evaluation order
 * (so a change to the ordering rules changes the hash of signal levels).
 */
export interface SignalState {
  /** The bit of each latch (false for other nodes). */
  latchBits: boolean[];
  /** The output of every node at the last settle; a source's output is the level last sampled for it. */
  lastOutputs: boolean[];
  /** The count of each counter gate (0 to 9; 0 for other nodes). Present only in a network that has a counter. */
  counterValues?: number[];
  /** The underflow output of each counter gate, held until its next count (false for other nodes). Present with counterValues. */
  counterUnderflow?: boolean[];
  /** The inputs each counter of a gate-delay network read at its last settle (bit 0 the increment wire, bit 1 the decrement wire). Written by the gate-delay counter only. */
  counterSeen?: number[];
  /**
   * CC2 engine, off the CC3D pace: the second bit of the register of each black button (Lexy emitting / next, tiletypes.js 2415-2441): the
   * level the button read at its last wire phase, which it emits at the next one. Absent means every bit is on (the load state).
   * Written by a gate-stepping settle only, and only in a network that has a black button.
   */
  blackNext?: boolean[];
}

/**
 * How a signal source reads the world: a held source is on while its cell is occupied, an inverted one while it is not,
 * a receiver source while a laser lights it, a toggle source while its terrain is the powered form of a toggle switch.
 */
export type SignalSampler = 'held' | 'pulse' | 'receiver' | 'inverted' | 'toggle' | 'charged';

/**
 * What a signal sink fires on a rising edge of its input: a shot launcher, a clone machine, or a flip tile (a green
 * toggle wall or a rail switch: the one cell swaps to its other form). A `flip_edges` sink (a purple wall or a wired
 * flame jet) flips on every change of its input instead, rising and falling alike.
 */
export type SignalSinkFires = 'launcher' | 'cloner' | 'flip' | 'flip_edges';

/** A node of a signal network with what the engine needs to read or drive it. */
export interface SignalNodeDef extends SignalNodeSpec {
  /** Source nodes only: what the engine samples. */
  sample?: SignalSampler;
  /** Sink nodes only: the colour of the hold doors the node drives, as a pressed plate of that colour would. */
  color?: ChannelColor;
  /** Sink nodes only: the device the node fires once on each rising edge of its input. A sink has exactly one kind: a colour, `fires` or `powers`. */
  fires?: SignalSinkFires;
  /** Sink nodes only: the node powers a relay pad or a wired trap, which follows the level of its input (lit or open while on). */
  powers?: boolean;
}

/** The signal network of a level (Epoxy ruleset only), compiled from its signal links at load; never stored. */
export interface SignalSpec {
  nodes: SignalNodeDef[];
  links: SignalLinkSpec[];
}

/** The pulse memory of a signal network: arrivals since the last settle, and the one-bit carry of each pulse button. Cell indexes, ascending. */
export interface SignalPulseState {
  pending: number[];
  carry: number[];
  /** Level sinks a gray area button pulsed since the last settle (cell indexes, ascending); left out when none. */
  area?: number[];
  /** Level sinks held on by a gray area button for the current settle only (cell indexes, ascending); left out when none. */
  lit?: number[];
}

/** How well Epoxy plays an element of a CC2 level, or a whole level (the worst of its elements). */
export type Cc2CoverageVerdict = 'exact' | 'approx' | 'lost';

/** Coverage of one CC2 level, computed at import: the verdict and the keys that decide it (see cc2Coverage.ts). */
export interface Cc2Coverage {
  verdict: Cc2CoverageVerdict;
  /** Keys of the elements Epoxy cannot play, sorted. */
  lost: string[];
  /** Keys of the elements Epoxy plays approximately, sorted. */
  approx: string[];
}

/**
 * What a level converted from a CC2 file remembers about its source. The file bytes themselves live in a local
 * sidecar keyed by `sha256`; a share link never carries them.
 */
export interface Cc2LevelData {
  /** Version of this record. */
  v: 1;
  /** SHA-256 (hex) of the source file bytes. */
  sha256: string;
  /** File name of the source level, as read from the folder or the game script. */
  file: string;
  /** Position of the level in the game script, 1-based. */
  order: number;
  /** Music track named by the game script, when it names one. */
  music?: string;
  /** Hash of the grid at import time: the source bytes are re-exported as they were only while it still matches. */
  gridHash: string;
  coverage: Cc2Coverage;
  /** The option byte that steers the blobs (0 to 255); absent means 1, the default of Lexy's Labyrinth. */
  blobBehavior?: number;
  /**
   * Set to 'cc1' when the game script of the import names the CC1 Steam game, so the level shows the CC1 origin badge;
   * absent otherwise. A level imported before this field existed keeps no value until it is re-imported, and an Epoxy
   * JSON export keeps only what was stored.
   */
  sourceGame?: 'cc1';
  /** OPTN byte 23 (use_cc1_boots): the level plays with the CC1 tool belt rules, so the four-tool belt is off. Absent means unset (P parses it). */
  useCc1Boots?: boolean;
  /**
   * Cell indices (y * width + x) of the custom floors and custom walls of the source, which bar ghosts while the tiles
   * themselves stay plain floor and wall. Ascending integers; absent when there are none. A level imported before this
   * field existed gets it only after a re-import.
   */
  ghostBarCells?: number[];
  /**
   * Wired blue teleport networks of the source: each list holds the cell indices (y * width + x, ascending) of the blue pads that
   * jump to one another, the pads whose wire meets the same net. Absent without wired blue pads; a level imported before this
   * field existed gets it only after a re-import. Ignored at load unless every cell is in the grid, listed once and holds a blue
   * teleporter (see buildCc2PadNets).
   */
  teleportNets?: number[][];
  /**
   * Cell indices (y * width + x, ascending) of the OR and NOT gates wired to their own input. They are not in signalLinks (the
   * grid hash and an older Epoxy never see them); compileSignalSpec adds each as a link from the gate to itself on the CC2 engine
   * only. Absent when there is none; a level imported before this field existed gets it only after a re-import. Ignored at load
   * unless the cell is in the grid, listed once and holds an OR or a NOT gate of the network.
   */
  selfLinks?: number[];
  /**
   * The outputs of a counter, latch, AND, XOR or NAND gate wired to an input of the same gate (Lexy powers the circuit from the output,
   * so the input reads it one wire phase later): the cell index (y * width + x) of the counter and the full port text of the wire, an output and an input
   * (`out1>in0`). Sorted by cell, then by port text, no pair twice. The diode (imported as OR) keeps its self wire dropped. Never in signalLinks (the grid hash, the editor and an older build
   * never see them), and not in selfLinks (an older build would drop that whole list, the OR and NOT gates with it). Absent when there is
   * none; a level imported before this field existed gets it only after a re-import. Ignored at load unless the cell is in the grid
   * and holds one of those gates on the network.
   */
  selfWires?: Cc2SelfWire[];
}

/** One gate output wired to an input of the same gate (see Cc2LevelData.selfWires). */
export interface Cc2SelfWire {
  cell: number;
  port: string;
}

/**
 * CC2 engine: what the mirror players copy of the controlled player's decisions. `remembered` is the direction he last
 * decided (a blocked try too), `snapshot` the value a mirror loaded after him reads (the previous tick's), `attempted`
 * whether he decided this tick. Absent in the world until a decision was made.
 */
export interface Cc2MirrorMove {
  remembered: Direction | null;
  snapshot: Direction | null;
  attempted: boolean;
  /**
   * The character of the controlled player when he decided the remembered move (and the one of the snapshot): a mirror copies a
   * move of its own character only, even when the player changes character during the step (Lexy remember_player_move fills the
   * slot of the deciding player's type, and a transmogrifier turns him at the step end). Unset before the first decision.
   */
  rememberedCharacter?: PlayerCharacter;
  snapshotCharacter?: PlayerCharacter;
  /**
   * The remembered move is the decided step of a controlled player onto an exit: his character, his list ordinal and the ticks left
   * until that step ends (the memory is cleared then). Written only while such a step runs.
   */
  exitStep?: Cc2MirrorExitStep;
  /**
   * Set from a deliberate swap to the end of that tick, written only then: the leaver's list ordinal, the new controller's list
   * ordinal and whether he is free to decide, and the memory the swap cleared (the old snapshot and the leaver's character), which
   * the mirrors listed after the leaver still read in that tick.
   */
  swap?: { ordinal?: number; newOrdinal?: number; oldCharacter?: PlayerCharacter; oldSnapshot?: Direction | null; newFree?: boolean };
}

/** The exit step the mirrors copy (see Cc2MirrorMove.exitStep). */
export interface Cc2MirrorExitStep {
  character: PlayerCharacter;
  ordinal?: number;
  ticks: number;
}

/** CC2 engine, actor order: a drop or an inventory cycle given before the tick, played at the player's turn before his move. */
export type Cc2PendingAction = { kind: 'drop'; itemId: string | null } | { kind: 'cycle' };

/**
 * CC2 engine, actor order: the input given before the tick, stored until the player's turn in the entity pass.
 * `dirs` holds the keys in the order the decision reads them (one key, or the two of a held pair), `held` whether the
 * input was a held one, `tick` the tick the input was given in (the move history is written with it), `actions` the
 * drops and cycles queued with it, in the order they were given.
 */
export interface Cc2PendingDecision {
  dirs: Direction[];
  held: boolean;
  tick: number;
  actions?: Cc2PendingAction[];
  /**
   * CC2 engine, wave 31: the keys of a held pair whose cell an actor held when the player decided (after his early push), set at the
   * player's decision and read once by his turn of the same tick. Not expected to reach a snapshot (cleared at the player's turn);
   * copied defensively.
   */
  blockedAtDecision?: Direction[];
}

/** A monster's button press waiting to take effect on a classic-rules level (see ccArrivals in the world). */
export interface CcArrival {
  /** The monster that stepped on the button; the press is void when it is gone or has left the cell. */
  uid: number;
  x: number;
  y: number;
  /** The button the monster stepped on; absent for a pending removal. */
  action?: ButtonAction;
  /**
   * A converted CC3D level or a level played by the CC2 engine keeps a monster in its cell for the whole step that took it
   * onto a bomb, water, fire or slime and removes it when the step ends: the hazard that will remove it then.
   */
  removal?: 'bomb' | 'splash' | 'burn';
  /** CC2 engine: the press of the button under a monster a bomb removes at the same due; its monster is gone, so the presence check is skipped. Set only when true. */
  afterRemoval?: true;
  /** A converted CC3D level: the monster's step ended on a teleporter; when the step ends it lands on the destination pad and leaves by a forced fast step one tick later. */
  teleport?: boolean;
  /** The entity pass (counted by ccMonsterClock) at the start of which the press is applied; with cc2EndFrame, the pass of the tic whose frame point applies it. */
  due: number;
  /** CC2 engine: the entity worked a light switch or pulse source when its step ended; the next settle reads it. Absent otherwise. */
  pulse?: true;
  /** CC2 engine: a clone's press of a button (a red button), due at the first pass start where its step has ended. Absent otherwise. */
  stepEnd?: true;
  /**
   * CC2 engine: the press of a frame-0 pre-pass monster step, which ends in frame 2 of the tic before, after its decisions: applied after
   * the entity pass, before the green toggles. Absent otherwise.
   */
  afterPass?: true;
  /**
   * CC2 engine: the Lexy frame (0, 1 or 2) a green button press or a green pad teleport of a monster ends its step in; the arrival is
   * applied at that frame's point of the pass of its due tic, not in the entity pass. Absent for any other arrival.
   */
  cc2EndFrame?: 0 | 1 | 2;
  /** CC2 engine: a teleport onto the green pad, applied at the frame point of cc2EndFrame instead of in the monster's own turn. Set only when true. */
  greenPad?: true;
  /**
   * CC2 engine: the monster's step ended on a CC2 transmogrifier; it is turned when that step ends (Lexy transmogrifier.on_arrive),
   * before it decides again, not when the step starts. Set only when true.
   */
  transmogrify?: true;
  /**
   * CC2 engine: the bowling ball a monster's pickup pushed off its full belt (the item id); it is set down when the monster's step
   * ends and rolls off the way the monster faces (Lexy attempt_take at on_arrive). Absent otherwise.
   */
  dropBall?: string;
  /**
   * CC2 engine: the burn of a mirror player on a lit flame jet, held past its step end for the press of a player who acts first
   * (see mirrorJetDelay). It still burns the mirror if it stepped off meanwhile and the jet is still lit. Set only when true.
   */
  jetHeld?: true;
}

/** The start of a player beyond the first on a level with several. */
export interface ExtraPlayerStart {
  x: number;
  y: number;
  dir: Direction;
  character: PlayerCharacter;
}

export interface CompiledLevel {
  id: string;
  /**
   * Seed of the engine random generators, set at import from a hash of the level content so the same file plays the same on
   * every import and device (the id is scoped per import). Absent means the seed is a hash of the id. An unsigned 32-bit integer.
   */
  seed?: number;
  /** Pilot design note: the blocks the level needs; see BlockBudget. */
  blockBudget?: BlockBudget;
  /** Theme shown when the player lets the level choose; see game.json themes. */
  theme?: string;
  /** A proven winning action list (N, E, S, W, '.' to wait, X to drop a blast charge, G to set down a pocket gate, T to throw a hurl stone, B to put suction boots down), for the solution replay. */
  solution?: string;
  /** Win rule of the level; absent means 'exit'. */
  winRule?: WinRule;
  /** Character the level is played with; absent means Chip (Epoxy ruleset only). */
  character?: PlayerCharacter;
  /** Ruleset the level was made for; absent means 'epoxy'. */
  ruleset?: Ruleset;
  /** The CC3D level data; the engine of the 'cc3d' ruleset reads only this. */
  cc3d?: Cc3dLevel;
  /** Source record of a level imported from a CC2 file; absent on every other level, and ignorable by any reader. */
  cc2?: Cc2LevelData;
  /**
   * The Epoxy engine plays this level with the classic Chip's Challenge timing rules (monster cadence, slides, force
   * floors), introduced batch by batch. Absent means the Epoxy rules; a build that does not know the value ignores it.
   * A level that carries `cc2` plays with these rules too (see usesCcRules).
   */
  rulesFlavor?: RulesFlavor;
  /** With ruleset 'lynx': the rule profile of every non-official CC1 .DAT, played by the CCLP engine (see EngineSelector). Absent elsewhere. */
  rulesProfile?: RulesProfile;
  /**
   * The CC3D level an Epoxy level was converted from at import, kept so it can be converted again when the converter improves.
   * Absent on every other level, and ignorable by any reader: no engine reads it (only the 'cc3d' ruleset reads `cc3d`, and a
   * level that carries `cc3d` is a CC3D room for the editor, the validator and the .DAT export).
   * Local only: pack files and share links leave it out. Editing the level drops it (an edited level is the user's own).
   */
  cc3dSource?: Cc3dLevel;
  number: number;
  titleKey?: string;
  customTitle?: string;
  hintKey?: string;
  customHint?: string;
  /** Level author, from DAT field 9. */
  author?: string;
  password: string;
  timeLimitSeconds: number;
  chipsRequired: number;
  playerStart: { x: number; y: number; dir: Direction };
  /**
   * The other players of a level with several (CC2 levels with Chip and Melinda on the map), in swap order after the one
   * at playerStart; absent on a level with one player. Each one has its own character.
   */
  extraPlayers?: ExtraPlayerStart[];
  /** True when an import found no player start: playerStart is then an inert placeholder and the validator reports an error. */
  missingStart?: boolean;
  terrain: string[][];
  items: (string | null)[][];
  /** Thin walls on cells of any terrain; one entry per cell, absent when the level has none. */
  cellEdges?: CellEdge[];
  /**
   * Texts of single hint tiles, one entry per cell at most; a hint tile without an entry shows the level hint. Absent
   * when the level has none. A build that does not know the field ignores it and shows the level hint everywhere.
   */
  cellHints?: CellHint[];
  /**
   * The track segments of the Chip's Challenge 2 track cells, one entry per cell whose terrain is `rail_junction`
   * (Epoxy ruleset only); absent when the level has none.
   */
  railTracks?: RailTrackCell[];
  /** Terrain hidden under a removable top, one entry per cell (Epoxy ruleset only); absent when the level has none. */
  underlays?: CellUnderlay[];
  entities: EntityPlacement[];
  trapLinks: TrapLink[];
  cloneLinks: CloneLink[];
  /** Triggers wired to shot launchers (Epoxy ruleset only); absent when the level has none. */
  launcherLinks?: LauncherLink[];
  /** Signal wires between devices (Epoxy ruleset only); absent when the level has none. */
  signalLinks?: SignalLink[];
}

export interface LevelPack {
  id: string;
  name: string;
  i18nKey?: string;
  builtIn?: boolean;
  /** True for a pack the player created; an empty one is kept. Absent on imported packs. */
  userCreated?: boolean;
  /** Optional credit line of a user or imported pack. */
  author?: string;
  /** Optional free text describing a user or imported pack; may span several lines. */
  description?: string;
  /** SHA-256 (hex) of the shared pack text this pack was imported from; stored only, never exported. */
  sourceHash?: string;
  levels: CompiledLevel[];
}

/**
 * CC2 engine, off the CC3D pace: the pad a player or monster entered and jumped from, and the Lexy frame it lands on the destination pad in.
 * Epoxy puts the jumper on the destination pad when its step ends, which can be a tic before Lexy does; a block that settles in the
 * meantime reads this to tell a jumper that has not landed yet (see padRefusesLanding). `landTick` is the tick counter of the tick the jumper
 * lands in on Lexy: the tick after the jump, or two ticks after it for a monster that lands in frame 0 (measured: a frame-0 landing comes
 * two tics after Epoxy's jump). The mark is read until that tick. Written on a successful jump only.
 */
export interface Cc2PadJump {
  x: number;
  y: number;
  frame: 0 | 1 | 2;
  landTick: number;
}

export interface RuntimeEntity {
  uid: number;
  type: string;
  kind: 'block' | 'monster';
  readonly x: number;
  readonly y: number;
  dir: Direction;
  cooldownTicks: number;
  isSliding: boolean;
  /** CC2 only: the tool item ids this entity picked up, oldest first, at most CC2_ENTITY_TOOL_CAPACITY (keys sit in heldKeys). Set only when non-empty; snapshots copy the array. */
  heldTools?: string[];
  /** CC2 only: the key item ids this entity (a rolling ball, a ghost, a rover or a mirror, and a typical monster that took a blue key) picked up, oldest first. Set only when non-empty; snapshots copy the array. */
  heldKeys?: string[];
  /** A CC3D block the player pushed, still finishing its step: the ticks left before its cell acts on it. */
  arrivalTicks?: number;
  /** Snappy and nibble of a converted CC3D level: the ticks left of the rest after a step they chose (or a blocked try), in which they decide nothing; runs beside the step and outlasts a slide. */
  restTicks?: number;
  /** Converted CC3D level, speed orb held: half a tick is already taken from the step or arrival countdown (cc3dCountdown). */
  cc3dHalfStep?: boolean;
  /** The same for the rest countdown. */
  cc3dHalfRest?: boolean;
  /** Turrets only: the way the turret fires; `dir` stays the way it was pushed or slides. */
  facing?: Direction;
  /** Rovers only: index, in the `emulates` list of the definition, of the monster whose behaviour it follows now. */
  emulatee?: number;
  /** Rovers only: step decisions taken since the rover last changed behaviour. */
  emulationMoves?: number;
  /** Monsters with a trail only: the monster has stood on slime, so it leaves the trail tile on the floor it steps out of. */
  slimed?: boolean;
  /**
   * Tanks of a classic-rules level only: the entity pass at which a blue button press turns this tank around; absent
   * when the tank is not marked. A second press before that pass takes the mark off.
   */
  tankTurn?: number;
  /** A monster of a converted CC3D level standing on the pad a teleporter sent it to: the way its forced fast exit step takes it next tick. */
  teleportExit?: Direction;
  /** A steered tank of a CC2-engine level: the way a button press set it to take at its next decision; absent when none waits. */
  pendingSteer?: Direction;
  /** A steered tank of a CC2-engine level: the first entity pass at which `pendingSteer` may be taken; absent with no pending steer or when it may be taken at once. */
  pendingSteerDue?: number;
  /**
   * A steered tank of a CC2-engine level: the yellow-button presses made by a monster or a block whose step ends at a later entity
   * pass, in due order (`due` is the entity pass the press lands at). A press whose due is reached becomes `pendingSteer`; a press with
   * no due (the player's) sets `pendingSteer` at once and drops the early presses due by then (`early`: a block that settled at its push, a
   * cloned monster) and those whose step ended before its own (`press`: the Lexy frame that step ends in and the presser's list ordinal).
   * Absent when none waits.
   */
  cc2SteerQueue?: { dir: Direction; due: number; early?: true; press?: { frame: number; ordinal?: number } }[];
  /** CC2-engine level only: the entity still stands on the cell it was loaded on and has made no decision elsewhere; set at load, cleared on its first decision away from that cell. Absent otherwise. */
  atLoadCell?: true;
  /**
   * CC2 engine, on a block: its last move landed it on a slide cell (Lexy current_slide_mode, game.js:187 and the slide
   * branches at 1130-1164). Set only under the CC2 engine and deleted rather than set false; the push judgement reads it.
   */
  cc2SlideArrived?: true;
  /**
   * CC2 engine, on a block jammed on a force floor: the direction the player's decision pushed it, which the block takes at
   * its own move of the tick (Lexy pending_push, game.js:1703-1710 and must_pending_push at 1980-1996). Deleted once used.
   */
  cc2PendingPush?: Direction;
  /**
   * CC2 engine, on a block the player's hook pulled: the direction of the pull, which the block takes at its own turn (Lexy
   * pull sets pending_push and the decision, game.js:2127-2146; the move is the block's own step). A block whose turn in the
   * pass already went takes it in the next pass. Deleted once used.
   */
  cc2PendingPull?: Direction;
  /**
   * CC2 engine, on a block with a cc2PendingPull set by the hook of a mirror: the pull is the block's move at the start of the next
   * tick, before the frame pre-pass moves (Lexy takes pending_push in the first frame of the tic, game.js:1703-1710, before the
   * decisions), where a player's pull waits for the block's turn of the pass. Deleted with the pull. Set only while true.
   */
  cc2PullFirst?: true;
  /**
   * CC2 engine, on a clone a wire released: the Lexy frame (within the 3-frame tic) at which this actor's current move ends
   * when it is not 1 (game.js:2218-2242 and 872-888). Set only under the CC2 engine, never on cc3dPace, and deleted rather
   * than set to 1; absent means frame 1. 0 is falsy: read it with `!== undefined`.
   */
  cc2Frame?: 0 | 2;
  /**
   * CC2 engine (wave 37, PFPM): the Lexy frame (0 or 2) the step this monster is taking onto a brown (trap-holding) button ends in,
   * when it is not 1. Lexy frames, not pre-pass frames: a step taken in pre-pass frame f ends in Lexy frame (f + 2) % 3; a main-pass step
   * starts in Lexy frame 2 and ends in frame 1 (the default, never stored). releaseAllowed ranks the press by it against the trapped
   * player's arrival frame (tiletypes.js 1768-1779, game.js 2155, 2218-2242). Deleted at every step start of the monster. Set only under
   * the CC2 engine, never on cc3dPace. 0 is falsy: read it with `!== undefined`.
   */
  cc2PressFrame?: 0 | 2;
  /**
   * CC2 engine, off the CC3D pace: the step this monster just took ends in Lexy frame 2 (a pre-pass step taken in pre-pass frame 0, or
   * a clone machine's release whose own frame is 2), whatever its destination. Lexy's hook reads the movement cooldown of the actor
   * behind a holder at the decision and again at the step: a step that ends in frame 2 reads 1 at the decision and 0 at the action
   * when that actor acts first, so the holder goes (game.js 2122-2146). Deleted at every arrival of the monster. Set only while true.
   */
  cc2StepEndsInFrame2?: true;
  /** CC2 engine: the player's hook pulled this monster or mirror since its last step (Lexy is_pulled): it cannot kill a player. */
  cc2Pulled?: true;
  /** CC2 engine: as cc2StepEndsInFrame2, for a step that ends in Lexy frame 0 (taken in pre-pass frame 1). */
  cc2StepEndsInFrame0?: true;
  /** CC2 engine, actor order: the jump of this monster owes the bump on the cell ahead of its pad, made at its next decision. Set only while true. */
  cc2BumpDue?: true;
  /**
   * CC2 engine, actor order only (wave 37, PFPMT): the PRE-PASS frame (0 or 1, not a Lexy frame) of the step that put this monster onto
   * the teleport pad it stands on. Its forced exit step carries it, so a press at the end of that exit step lands in Lexy frame
   * (pad frame + 2) % 3. Lives through the one arrival jump only (a second jump, or any other destination, deletes it). 0 is falsy.
   */
  cc2PadFrame?: 0 | 1;
  /** CC2 engine: the pad this monster jumped from and the Lexy frame it lands in (see Cc2PadJump). Written on a successful jump only. */
  cc2PadJump?: Cc2PadJump;
  /** CC2 engine, actor order (wave 37, PFPMT): the monster already took the arrival jump of the pad frame it carries; a second jump deletes both. Set only while true. */
  cc2PadJumped?: true;
  /**
   * CC2 engine, actor order (wave 37, PFPMT): the pad frame (a PRE-PASS frame, see `cc2PadFrame`) the forced exit step of this monster
   * carries, set at the exit decision and consumed by the arrival of that step. Transient: deleted at every decision (also when the step does not move)
   * and at the next arrival.
   */
  cc2ExitFrame?: 0 | 1;
  /**
   * CC2 engine, on a sliding block or a monster whose slide steps fall in Lexy frame 0 or 1 of the tic (game.js:869-888): that frame. The
   * frame pre-pass moves it; the main pass skips it. Set only under the CC2 engine, never on cc3dPace; deleted with
   * `cc2SlideDue` once the slide ends or its frame is 2. 0 is falsy: read it with `!== undefined`. A monster has no `cc2SlideDue`: its
   * tag ends on a main-pass move or when no slide carries it any more.
   */
  cc2SlideFrame?: 0 | 1;
  /** CC2 engine: the frame pre-passes still to run before the next slide step of a block carrying `cc2SlideFrame` (1 = the next one). */
  cc2SlideDue?: number;
  /**
   * CC2 engine, on a block in a plain step (arrivalTicks set) that ends in a Lexy frame the main pass does not reach as a whole
   * tick (game.js:2218-2242, a 12-frame out-of-turn step): the frame pre-passes still to run (0 = the next one). While set, the
   * main pass does not count arrivalTicks down; the pre-pass settles the arrival. A scalar on purpose, so an entity copy never
   * shares it. Set only under the CC2 engine, never on cc3dPace.
   */
  cc2ArrivalWait?: number;
  /** CC2 engine: the frame (0, 1 or 2) the held plain step of `cc2ArrivalWait` ends in (game.js:869-888). Set and deleted with it. */
  cc2ArrivalFrame?: 0 | 1 | 2;
  /** CC2 engine: the frame pre-pass moved (or settled) this actor for the coming tick, so that tick's main pass skips its turn. Deleted at the end of that pass. */
  cc2PrePassMoved?: true;
  /**
   * CC2 engine, actor order (wave 35): the absolute frame (tick * 3 + frame) a step of this actor onto a turning force floor started in,
   * until the step's wait is known. The floor draws when the step ends (Lexy on_stand from step_on_cell), so the draw waits for the
   * arrival frame (`cc2RffDue`). Written only while a draw is pending; deleted once finalized.
   */
  cc2RffStart?: number;
  /** CC2 engine, actor order (wave 35): the absolute frame (tick * 3 + frame) the turning floor draws for this actor at its arrival. Deleted once drawn. */
  cc2RffDue?: number;
  /** CC2 engine, actor order (wave 35): the absolute frame the last turning-floor draw of this actor was made in; it gates the bonk retries of the frames right after it. Pruned once older than 3 frames. */
  cc2RffArrived?: number;
  /** CC2 engine, actor order (wave 35): a block refused on a turning floor stays sliding and bonks again in every frame. Set only while true. */
  cc2RffStuck?: true;
  /** CC2 engine: the entity pass (counted by ccMonsterClock) in which this entity's last step ended; read with `stepEndedCell`. Set while it matters (the running pass and the one after it) and dropped by the next monster step once older; the search key holds its age, not the pass number. */
  stepEndedPass?: number;
  /** CC2 engine: the cell index (y * width + x) the step recorded in `stepEndedPass` ended on. Set and cleared together with it. */
  stepEndedCell?: number;
  /**
   * CC2 engine: the entity pass (ccMonsterClock) in which the walking step of a block a mirror pushed onto a floor that does not slide
   * ends. Until then the block is in motion and no mirror pushes it again (Lexy attempt_out_of_turn_step refuses an actor whose
   * movement cooldown runs, game.js:2155; a block moving onto a plain floor is a wall, game.js:1980-1984), which a mirror with the speed
   * boots meets. Left on the block once past: a stale pass is never ahead of the clock.
   */
  cc2PushedStepEndPass?: number;
  /** CC2 engine: the pass clock (ccMonsterClock) of the frame-2 decision that refused this monster's ice slide; the next frame pre-pass
   * retries the slide in frames 0 and 1 and deletes the stamp at its end. Set on every monster refused on ice by a frame-2 decision;
   * only one the ice carries is retried. Never on cc3dPace. */
  cc2IceRefused?: number;
  /** CC2 engine, actor order: the pre-pass frame (0 or 1) of the next tic in which this monster's step onto a teleporter ends and its jump
   * runs, at its slot in the reverse actor loop (Lexy do_actor_cooldown -> step_on_cell -> do_actor_idle -> attempt_teleport, game.js:
   * 1072-1085, 1346-1373). Set by the arrival of a main-pass step, deleted when the jump runs. Never on cc3dPace. */
  cc2JumpDue?: 0 | 1;
  /** CC2 engine, a mirror: held by a shut trap, to be ejected forward when it opens. Absent otherwise. */
  trapHeld?: true;
  /**
   * CC2 engine: the position of this actor in the order the source lists its actors
   * (reading order of the load grid). An entity without one was spawned after load and counts as after every other.
   * Wave 36: the trap release reads it that way too (a cloner template or a dropped rolling ball counts as listed last).
   * Present on every CC2-engine level.
   */
  listOrdinal?: number;
}

/** What a step of the player onto a cell does when it ends, on a converted CC3D level or a CC2-engine level (see PlayerState.cc3dArrival). */
export interface Cc3dPlayerArrival {
  /** The clone switch stepped onto: it is pressed when the step ends if the player is still on it. */
  press?: GridPoint;
  /** The chip under the step: taken when the step ends. */
  chip?: GridPoint;
  /** The teleporter the step ended on: the player jumps when the step ends; `dir` is the direction he entered it by. */
  teleport?: GridPoint & { dir: Direction; landFrame?: 0 | 1 };
  /** CC2 engine: the cell the player is stepping into, which stays solid for monsters until the step ends (a socket or door he opens on arrival). */
  opening?: GridPoint;
  /** CC2 engine: the toggle or pulse source stepped onto: it acts when the step ends if the player is still on it. */
  pulse?: GridPoint;
  /** CC2 engine: the brown button stepped onto: it is held for the tick when the step ends, even if the player leaves at once. */
  brown?: GridPoint;
  /** CC2 engine: the bomb stepped onto: it goes off when the step ends. */
  bomb?: GridPoint;
  /** CC2 engine: the transmogrifier stepped onto: it turns him into the other character when the step ends (Lexy transmogrifier.on_arrive). */
  transmogrify?: GridPoint;
  /** CC2 engine: the cell of a hazard stepped onto (fire, water, slime or a lit jet), or of a jet lit under a step that runs: it is judged when the step ends. */
  hazard?: GridPoint;
  /**
   * CC2 engine, last player only: the exit his step has run onto (Lexy exit.on_arrive fires when the step ends, game.js 2176-2195,
   * and the level is won in that tic's action phase, game.js 1040-1043). `reached` is set once the step has ended: the level is then
   * won in the tick that follows, after its clock advance and before the time-out check, and every input is refused until then.
   */
  exit?: GridPoint & { reached?: true };
}

/**
 * CC2 engine: where the player appears to be at the start of a tick, before this tick's input moves him. The teeth
 * aim at this apparent position, not at his cell (a step is not over until its cooldown has run out, and a
 * teleport happens when the step onto the pad ends).
 */
export interface Cc2PlayerView {
  /** The apparent cell. */
  x: number;
  y: number;
  /** The way the step under way goes. */
  dir: Direction;
  /** Ticks left on the step cooldown. */
  cooldown: number;
  /** Length of the step in ticks (how far along it the player is: 1 - cooldown / length). */
  stepLength: number;
}

export interface PlayerState {
  x: number;
  y: number;
  dir: Direction;
  alive: boolean;
  deathReasonKey: string | null;
  isSliding: boolean;
  slideDir: Direction | null;
  moveCooldown: number;
  slideCooldown: number;
  inWater: boolean;
  /** Held keys by colour; on a CC2 belt level also the extra copies of boots already worn, by boot id (deleted at 0). */
  keys: Record<string, number>;
  boots: Set<string>;
  /**
   * Set only on a level with the classic rules: whether the player may choose his direction on a force floor. He may
   * once the floor has carried him (a carried attempt from a force floor), and loses it with his own next attempt.
   * Absent until the first attempt, when he may not.
   */
  forcePermission?: boolean;
  /**
   * Set only on a level with the classic rules: the player landed on a teleporter pad and leaves it by a forced step in
   * this direction once his wait is over; he takes no move of his own until then.
   */
  teleportExit?: Direction;
  /**
   * Converted CC3D level or CC2-engine level only: what the player's step onto a cell does when that step ends (CC3D
   * acts on arrival, the walk is a four-tick step). Each field is set while a step is under way and cleared when it ends; absent otherwise.
   */
  cc3dArrival?: Cc3dPlayerArrival;
  /**
   * The character this player is; absent until set, when it is the level's character. Each player of a level with
   * several has its own, and a transmogrifier switches only the player that arrives on it.
   */
  character?: PlayerCharacter;
  /**
   * CC2-engine level only: the tool belt, tool item ids in pick-up order (oldest first), duplicates allowed. It is the
   * source of truth for the belt order and holds at most CC2_TOOL_BELT_CAPACITY tools. Absent on every other level and
   * while empty; snapshots deep copy it.
   */
  belt?: string[];
  /** CC2-engine level only: the player stands on a soft pad (red or yellow teleporter) and decides his exit at his next decision. Set only while due. */
  softPadDue?: true;
  /** CC2-engine level only: a forced exit of this player was already refused on a pad that holds it (padHoldsExit): a refused key then keeps him held. */
  padHeld?: true;
  /** CC2-engine level: the position of this player in the actor order of the source (see RuntimeEntity.listOrdinal). Absent on every other level. */
  listOrdinal?: number;
  /** CC2-engine level: the player's trap was shut at his last turn (actor order) or pass start (several players, parked players too); when it is open he steps out of it. Set only while true. */
  trapShutAtTurn?: true;
  /** CC2 engine: his step onto the trap ended in the last turn (without actor order: trapShutAtTurn first set at the last pass start; one-player levels: set in runPlayerTurn when his step onto the trap ended in that turn). Set only while true. */
  trapShutFresh?: true;
  /** CC2 engine: the frame (0 or 1) a forced step of the controlled player is due in, after a slide step of the last tick (Lexy game.js:869-888). Scalar, deleted when unused. */
  cc2SlideFrame?: 0 | 1;
  /**
   * CC2 engine, several players without actor order (wave 39/40): a parked player that was sliding in the frame-2 phase when he lost control.
   * He takes his turn at his list slot among the monsters (reverse list walk) instead of before them. Not set under actor order, nor when the leaver
   * carried a frame retry or a pre-pass move (phase unknown: he keeps the early timing). Deleted when he is at rest or leaves a
   * teleporter, when he gets control back (swap, exit, death) and at a swap that finds him in another phase. Set only while 2.
   */
  cc2ParkFrame?: 2;
  /** CC2 engine: a forced step on a force floor stayed refused, so it retries in frames 0 and 1 of the next tick (Lexy game.js:1127-1162). Set only while true. */
  cc2FrameRetry?: true;
  /** CC2 engine: the pre-pass of this tick already moved the player, so the main turn skips his slide step and cooldown decrement (Lexy game.js:872-889). Set only while true. */
  cc2PrePassMoved?: true;
  /** CC2 engine, actor order (wave 35): the absolute frame the step of the player onto a turning force floor started in, until its wait is known (see RuntimeEntity.cc2RffStart). */
  cc2RffStart?: number;
  /** CC2 engine, actor order (wave 35): the absolute frame the turning floor draws for the player at his arrival (see RuntimeEntity.cc2RffDue). */
  cc2RffDue?: number;
  /**
   * CC2 engine (wave 37, PFPL): the Lexy frame (0 or 1, not a pre-pass frame) his step onto a trap ends in, when known: 1 for a
   * voluntary walk (decision in Lexy frame 2), 0 for a pre-pass step of pre-pass frame 1 on an actor-order level (a step taken in
   * pre-pass frame f ends in Lexy frame (f + 2) % 3). No mark means unknown (a pre-pass frame-0 step, a forced step out of a trap, a
   * teleport exit, a main-pass slide, any carried step on a level without actor order): releaseAllowed and the block hook then keep
   * list order, as before wave 37. Set only under the CC2 engine, never on cc3dPace, only on a trap arrival; deleted by any other
   * step of his. 0 is falsy: read it with `!== undefined`.
   */
  cc2TrapArrivalFrame?: 0 | 1;
  /** CC2 engine: the pad this player jumped from and the Lexy frame he lands in (see Cc2PadJump). Written on a successful jump only. */
  cc2PadJump?: Cc2PadJump;
  /** Set for the moment a player that reached an exit is being removed from the map (see withPlayer). */
  exited?: true;
}

/**
 * A player action stamped with the engine tick at which it was applied: a move
 * in `dir`, or, when `drop` names an item, that item dropped on the player's cell.
 */
export interface TimedMove {
  tick: number;
  dir: Direction;
  drop?: string;
  /** True when the action is the swap key: control passes to the next player of a level with several. */
  swap?: true;
  /** True when the action is a turn in place: the player faces `dir` without stepping. */
  turn?: true;
  /** True when the action is the cycle key: the oldest pair of boots held goes to the end of the list. */
  cycle?: true;
  /**
   * The second key of a two-key hold (CC2 engine): `dir` is the most recent key and `alt` the older one, an orthogonal
   * direction. A replay offers both to the engine, which resolves them as the live game did.
   */
  alt?: Direction;
}

/** What a block left on its cell that bars the real player for a few entity passes (CC2 engine): the splash of water or the blast of a bomb. */
export type BlockSplashKind = 'splash' | 'explosion';

/** A block splash as the renderer sees it: its cell, the fraction of its life left (1 fresh, toward 0 gone) and its kind. */
export interface BlockSplash extends GridPoint {
  left: number;
  kind: BlockSplashKind;
}

/** A blast charge that was dropped and has not blasted yet: its cell and the absolute tick it blasts at. */
export interface LitCharge extends GridPoint {
  detonateTick: number;
  /** Dynamite: the blast follows the Chip's Challenge 2 rules and the fuse is the dynamite fuse. Absent on a blast charge. */
  dynamite?: true;
  /** Dynamite set down but not lit yet: the fuse starts once the player leaves the cell. Absent otherwise. */
  awaitingDeparture?: true;
  /** Dynamite lit by a player in a helmet: it keeps the helmet and only bars a player who walks into it (CC2 engine). Absent otherwise, and in old saves. */
  shielded?: true;
}

/** The saved state of one player. */
export interface PlayerSnapshot {
  x: number;
  y: number;
  dir: Direction;
  isSliding: boolean;
  slideDir: Direction | null;
  moveCooldown: number;
  slideCooldown: number;
  inWater: boolean;
  keys: Record<string, number>;
  boots: string[];
  /** The player's forcePermission; written only when the player has one. */
  forcePermission?: boolean;
  /** The player's teleportExit; written only when the player waits on a pad. */
  teleportExit?: Direction;
  /** The player's cc3dArrival; written only while a step of a converted CC3D or CC2-engine level is under way with something pending. */
  cc3dArrival?: Cc3dPlayerArrival;
  /** The player's character; written only on a level with several players, where each has its own. */
  character?: PlayerCharacter;
  /** The player's belt; written only when it holds a tool. */
  belt?: string[];
  /** The player's softPadDue; written only while due. */
  softPadDue?: true;
  /** The player's padHeld; written only while set. */
  padHeld?: true;
  /** The player's listOrdinal; written only when set. */
  listOrdinal?: number;
  /** The player's trapShutAtTurn; written only while true. */
  trapShutAtTurn?: true;
  /** The player's trapShutFresh (several players and one-player actor-order levels); written only while true. */
  trapShutFresh?: true;
  /** The player's cc2SlideFrame; written only when set. */
  cc2SlideFrame?: 0 | 1;
  /** The player's cc2FrameRetry; written only while true. */
  cc2FrameRetry?: true;
  /** The player's cc2PrePassMoved; written only while true. */
  cc2PrePassMoved?: true;
  /** The player's cc2ParkFrame; written only while set. */
  cc2ParkFrame?: 2;
  /** The player's cc2RffStart; written only when set. */
  cc2RffStart?: number;
  /** The player's cc2RffDue; written only when set. */
  cc2RffDue?: number;
  /** The player's cc2TrapArrivalFrame; written only when set. */
  cc2TrapArrivalFrame?: 0 | 1;
  /** The player's cc2PadJump; written only when set. */
  cc2PadJump?: Cc2PadJump;
}

export interface UndoSnapshot {
  /** The launchers already fired in the current tick (keys of EpoxyWorld.firedLaunchers); written only when there are some. */
  firedLaunchers?: string[];
  /** CC2 engine: the coming tick's frame pre-pass already ran (game.js:872-889). Absent otherwise. */
  cc2PrePassDone?: true;
  /** CC2 engine: the frame wire phase still to run (see EpoxyWorld.cc2WireFrameNext). Absent otherwise. */
  cc2WireFrameNext?: 0 | 1;
  /** CC2 engine: the force floor ways still held for a coming frame (see EpoxyWorld.cc2HeldForce). Absent otherwise. */
  cc2HeldForce?: Partial<Record<0 | 1 | 2 | 3, Map<number, Direction>>>;
  /** CC2 engine: the player's key was refused since the last tick end (see EpoxyWorld.cc2KeyRefused). Absent otherwise. */
  cc2KeyRefused?: true;
  terrain: string[][];
  items: (string | null)[][];
  entities: RuntimeEntity[];
  player: PlayerSnapshot;
  /** The players not controlled now, in swap order; written only on a level with several players. */
  parked?: PlayerSnapshot[];
  /** Players that already left through an exit; written only on a level with several players. */
  exitedPlayers?: number;
  chipsRemaining: number;
  ticksElapsed: number;
  stepsCount: number;
  totalScore: number;
  /** Seconds gained from stopwatch items, net of penalties. */
  extraTimeSeconds: number;
  /** CC2 engine: ticks a stopwatch clamp added to the timer; written only when not 0, absent otherwise. */
  extraTimeTicks?: number;
  /** Points from bonus flags, paid with the level score at the exit. */
  levelBonusPoints: number;
  /** Factor applied to the level score at the exit. */
  levelScoreMultiplier: number;
  rngState: number;
  nextEntityUid: number;
  moveHistoryLength: number;
  timedMoveHistoryLength: number;
  /** Tick play started at; written only on a level with turrets and on a converted CC3D level, absent otherwise. */
  playStartTick?: number;
  /** The shots in flight; written only on a level with shot launchers, absent otherwise. */
  shots?: Shot[];
  /** The parity of the toggle presses; written only on a level with a toggle wall or flame jet under a removable top. */
  toggleParity?: number;
  /** Arrivals counted on turning force floors; written only on a level that has one, absent otherwise. */
  forceCycleTurn?: number;
  /** The lit blast charges and when each blasts; written only while one is lit, absent otherwise. */
  litCharges?: LitCharge[];
  /** Cells that revealed their hidden terrain, by index; written only once one did, absent otherwise. */
  revealedCells?: number[];
  /** Swivel doors an actor is standing in: [cell index, side it came in by]; absent when none. */
  swivelEntry?: [number, Direction][];
  /** The state of the track cells: [cell index, active segment or -1 without a switch, side the last actor came in by]; written only on a level that has track cells. */
  railState?: [number, number, Direction][];
  /** The player's character after a transmogrifier switched it; written only while it differs from the level's, absent otherwise (a level with several players writes each player's own). */
  playerCharacter?: PlayerCharacter;
  /** True while the level timer is paused by a toggle clock; written only on a level that has one, absent otherwise. */
  timerPaused?: boolean;
  /** Ticks the timer stood paused so far; written only on a level that has a toggle clock, absent otherwise. */
  pausedTicks?: number;
  /** Entity passes run since the level started; written only on a classic-rules level (the teeth cycle reads it), absent otherwise. */
  ccMonsterClock?: number;
  /** The apparent player position the CC2 teeth aim at; written only on a CC2-engine level once a tick has run, absent otherwise. */
  cc2PlayerView?: Cc2PlayerView;
  /** Splashes a block left in water: [cell index, entity pass it lasts until]; written only while one lasts on a CC2-engine level, absent otherwise. */
  blockSplashes?: [number, number][];
  /** The cells of `blockSplashes` that are the blast of a block a bomb destroyed (the rest are water splashes); written only while one lasts, absent otherwise. */
  blockExplosions?: number[];
  /** The classic walker and blob generators [walker high, walker low, main]; written only on a level made for the classic game, absent otherwise. */
  ccGenerators?: [number, number, number];
  /** The blob modifier of the CC2 generators; written only once a CC2 level set one, absent otherwise. */
  ccBlobModifier?: number;
  /** Wire-fired cloner and launcher edges waiting for the next tick on a CC2-engine level; written only while one waits, absent otherwise. */
  cc2DeferredSinkEdges?: { cell: number; rising: boolean; straight?: true }[];
  /** The ascending cell indices of the brown buttons held by CC2-engine players' steps; written only while one is held, absent otherwise. */
  cc2BrownHeld?: number[];
  /** The ascending cell indices of the buttons a rolling ball toggled (a button held by an actor that was removed); written only while one is toggled, absent otherwise. */
  cc2ToggledButtonCells?: number[];
  /** The decisions the mirror players copy (CC2 engine): written only once one was recorded, absent otherwise. */
  mirrorMove?: Cc2MirrorMove;
  /** The input stored for the player's turn (CC2 actor order): written only while one is stored, absent otherwise. */
  cc2PendingDecision?: Cc2PendingDecision;
  /** The uids whose bomb removal was applied and whose queued button press has not run yet (CC2 engine): written only while one waits, absent otherwise. */
  bombRemovalsApplied?: number[];
  /** The thin wall edge mask after dynamite blasts removed some of its sides (CC2 engine); written only after a blast changed it, absent otherwise. */
  blastedEdgeMask?: number[];
  /** The cells that still bar ghosts (CC2 engine custom floors and walls); written only once a blast removed one, absent otherwise. */
  ghostBar?: number[];
  /** Monster button presses queued on a classic-rules level; written only while one waits, absent otherwise. */
  ccArrivals?: CcArrival[];
  /** Creature slots of a classic-rules level (the uid in each, null for a freed one); written only on a classic-rules level, absent otherwise. */
  ccSlots?: (number | null)[];
  /** The state of the signal network; written only on a level that has one, absent otherwise. */
  signals?: SignalState;
  /** Pulse buttons with an unconsumed arrival (pending) or a press kept for the next settle (carry); written only when one is non-empty. */
  signalPulses?: SignalPulseState;
}

export interface LevelHighScore {
  bestTimeRemaining: number;
  minSteps: number;
  bestScore: number;
  replayMoves?: Direction[];
}

export interface GridPoint {
  x: number;
  y: number;
}

export interface ValidationIssue {
  /** An 'info' issue is a hint: like a warning it never makes the level invalid. */
  severity: 'error' | 'warning' | 'info';
  i18nKey: string;
  params?: Record<string, string | number>;
}

export interface LevelValidationReport {
  valid: boolean;
  issues: ValidationIssue[];
  stats: {
    chipsPlaced: number;
    chipsRequired: number;
    exitCount: number;
    reachableChips: number;
    reachableExit: boolean;
    /** Block target cells on the map. */
    targetCount: number;
  };
}

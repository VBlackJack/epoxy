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

import { ConfigBundle, ConfigRegistry, type PackOperationResult } from './config/ConfigRegistry';
import { isRemovablePack, removablePackIds } from './ui/importedPacks';
import { deletionToastKey } from './ui/packManagerModel';
import { BUILTIN_PACK_IDS, CAMPAIGN_CHAPTER_PACK_IDS, DIRECTION_VECTORS, HINT_LINKS_DEFAULT_SECONDS, PLAYTEST_ONLY_PACK_IDS } from './config/constants';
import { parseNoticedPackIds } from './packs/cclpMigration';
import { storedPackNotice } from './packs/storedPackNotices';
import { isCellGrid } from './config/ConfigValidation';
import { i18n, t } from './i18n/I18nManager';
import { browserLanguages, pickInitialLocale } from './i18n/initialLocale';
import { GameEngine } from './core/GameEngine';
import { CclpEngine } from './core/cclp/CclpEngine';
import { padCancelsWalk, padKeysCancelWalk, pathEngineOf } from './ui/cclpAutoWalk';
import { TappedWalk, WalkChange, WalkTurn } from './ui/tappedWalk';
import { bindBoardInspect, TouchInspect } from './ui/touchInspect';
import { MarkedObjective, ObjectiveMarker } from './ui/objectiveMarker';
import { objectiveCellName } from './ui/objectiveName';
import { WalkForecaster } from './ui/walkForecast';
import { EngineSelector } from './core/EngineSelector';
import { PlayEngine } from './core/PlayEngine';
import { bootsRevealHiddenWalls, featuresFor } from './core/RulesetFeatures';
import { PixelRenderer } from './render/PixelRenderer';
import { showsCloneMachine } from './render/cloneMachineArt';
import { parseQuality } from './render/renderSettings';
import { LevelEditor, SavedLevelInfo } from './editor/LevelEditor';
import { isEditableRuleset } from './editor/metadataFields';
import { getEditorKeyAction, getSelectionKeyAction, isPaletteSearchKey } from './editor/editorKeyboard';
import { isSaveChord } from './editor/saveTarget';
import { AudioManager } from './audio/AudioManager';
import { customIdsForStorage } from './audio/musicSelection';
import { DatCodec } from './formats/DatCodec';
import { isCc3dId } from './render/cc3dPainters';
import { BlockPuzzleSolver, requestedSearchBudget } from './core/BlockPuzzleSolver';
import { timedSolution } from './generator/SolutionReplay';
import {
  chapterBannerText,
  chapterToAnnounce,
  ChapterArrival
} from './ui/campaignChapters';
import { PathEngine, Pathfinder } from './core/Pathfinder';
import {
  CompiledLevel,
  Direction,
  GraphicsStyle,
  GridPoint,
  KeybindingsConfig,
  LevelPack,
  TimedMove,
  UserSettings,
  WinRule
} from './core/types';
import { inspectDisplayTileId } from './ui/inspectMask';
import { confirmDialog } from './ui/confirmDialog';
import { applyBoardBackdrop } from './ui/boardBackdrop';
import { bindBackdropDismiss, closeDialog, isDialogOpen, openDialog } from './ui/dialog';
import { downloadBytes, downloadJson } from './ui/download';
import { appVersion } from './playtest/appVersion';
import { PlaytestController, PlaytestTickState } from './playtest/PlaytestController';
import { PlaytestStore } from './playtest/PlaytestStore';
import { askPlaytestRating } from './ui/playtestRatingDialog';
import { bindPlaytestOptions, refreshPlaytestOptions } from './ui/playtestOptions';
import { PackFlows } from './ui/packFlows';
import { PackManager } from './ui/packManager';
import { hintBannerVisible, hintTextAt } from './core/cellHints';
import { applyLevelTextInputLimits } from './ui/levelTextInputs';
import { ShareLinkFlow } from './ui/shareLinkFlow';
import { showFatalErrorScreen } from './ui/fatalErrorScreen';
import { PendingSwap, SWAP_DONE_KEY, SWAP_REFUSED_KEY, type SwapOutcome } from './ui/playerSwap';
import { getMedalTier, medalLabelKey, MedalTier } from './ui/medals';
import { progressLine, winActions, winFacts, winLines, type CardLine, type WinFacts, type WinSource } from './ui/endCard';
import { campaignEnd, campaignOrderOf, endOrderFor, type CampaignEnd } from './ui/campaignOrder';
import { fillPackSelect, groupPacks } from './ui/packPicker';
import { DelayedReveal } from './ui/delayedReveal';
import { cellBox, cellStillAt, placeCard, type Box } from './ui/cardPlacement';
import { ReplayScore } from './ui/replayScore';
import { prefersReducedMotion, replayAnimation, watchReducedMotion } from './ui/motion';
import { getEditorChordAction, hasCommandModifier, isUndoChord, keyInterruptsReplay } from './ui/inputGuards';
import { isEditorHelpKey, revealEditorHelp } from './ui/editorHelp';
import {
  canTogglePause,
  firstVisibleOverlayAction,
  levelNavigationBlocked,
  focusAfterRating,
  nextLevelGoesToEditor,
  nextPlayableLevelIndex,
  overlayButtons,
  shouldAutoPauseOnHide,
  testRunKeyReturns,
  testRunStatus
} from './ui/testRun';
import type { OverlayState } from './ui/testRun';
import { bindButtonPointerBlur, bindSelectPointerBlur, dialogOpener, isPointerActivation, pauseCardOpener } from './ui/focusHandoff';
import { setToggleState } from './ui/toggleState';
import { AimMode, turnDirectionForChord } from './ui/aimInput';
import { HeldKeys, supportsHeldMove } from './ui/heldKeys';
import { gamepadConfigFrom, heldSetForTick, PadKeyOrder, padKeys, padSteer, singlePadDirection } from './ui/padDirections';
import { TouchKeySteer, type TouchAction, type TouchGate } from './ui/touchDirections';
import { SokobanSkinLoader } from './render/sokobanSkin';
import type { PaintedAtlas } from './render/styles/painted/atlasTypes';
import { createDungeonAtlas } from './render/styles/dungeon/dungeonArt';
import { createCircuitAtlas } from './render/styles/circuit/circuitArt';
import { createToyAtlas } from './render/styles/toy/toyArt';
import { createSagaAtlas } from './render/styles/saga/sagaArt';
import {
  buildGraphicsStyleOptions,
  interfaceSkinFor,
  canvasClassesToRemove,
  isLcdAvailable,
  resolveInitialGraphicsStyle
} from './ui/graphicsStyleControl';
import { getRenderStyle, parseRenderStyleId, type RasterAtlasId } from './render/styles/renderStyles';
import { resolveSokobanSkin } from './render/renderSettings';
import {
  DEFAULT_PLAYER_SKIN,
  effectivePlayerSkin,
  heroAtlasOf,
  heroSkinOf,
  parsePlayerSkin
} from './render/playerSkin';
import { watchTopBarHeight } from './ui/boardFit';
import { watchDevicePixelRatio } from './ui/displayWatchers';
import {
  COARSE_POINTER_QUERY,
  DEFAULT_DPAD_SIDE,
  TOUCH_BOTTOM_CLUSTER_SELECTOR,
  DRAWER_TOP_SELECTORS,
  MOUSE_QUERY,
  HELD_STRIP_ID,
  isTouchInput,
  pauseCardLeadsToMenus,
  syncMenuExitFullscreen,
  syncInputClass,
  getOverlayStripSelectors,
  resolveTouchLayoutModes,
  DPAD_PRESSED_CLASS,
  DpadSide,
  DEFAULT_TOUCH_CONTROL,
  TouchControl,
  OVERLAY_HUD_SELECTOR,
  STANDALONE_QUERIES,
  observeOverlayStrip,
  applyTouchOverlayClasses,
  bindDpadSideSelect,
  computeCameraInsets,
  parseDpadSide,
  parseHapticsEnabled,
  parseTouchControl,
  readTouchOverlayInput,
  resolveTouchOverlay,
  syncHudGroup,
  syncInventoryInert,
  syncOverlayInert,
  touchStripCountLabel,
  touchStripTimeLabel,
  type TouchStripCount
} from './ui/touchOverlay';
import { FloatingJoystick, joystickOptionsFromTouchConfig, watchSecondFinger } from './ui/joystick';
import { setupTouchDrawers } from './ui/touchDrawers';
import type { TouchDrawers } from './ui/touchDrawers';
import { HintLinks } from './ui/hintLinks';
import { presentStatus } from './ui/statusAnnounce';
import { nextButtonKeys } from './ui/nextButtonLabel';
import { AppearancePanel } from './ui/appearancePanel';
import { admitPressOrStopReplay, ReplayRun } from './ui/replayRun';
import type { PackMetadata } from './packs/packMetadata';
import { cc2PlayBannerText } from './ui/cc2Display';
import { rulesLineText } from './ui/rulesLine';
import { timedSourceOf, untimedCopyOf } from './core/timeLimitOption';
import { parseTimeLimitEnabled, TimeLimitControl } from './ui/timeLimitControl';
import { TwsFiles } from './storage/TwsFiles';
import { createStorageFailureNotice } from './storage/storageNotice';
import { isTwsLevel, isTwsLoadTarget, matchTwsRecord, TwsReplayPlayer, twsVerdict } from './core/cclp/twsReplay';
import { solutionControlState, SolutionControl } from './ui/twsSolution';
import { TwsRun } from './ui/twsRun';
import {
  parseGraphicsStyle,
  pickSavedRaw,
  resumeLevelIndex,
  resumeTotalScore,
  isActivePackLevel,
  levelIndexAfterWin,
  type LevelOnScreen,
  totalScoreAtStart,
  StoredHighScore
} from './storage/persistedState';
import { lossyExportNotice } from './ui/exportNotice';
import { packDatLinkCapNotice } from './editor/datLinkCap';
import {
  hasStoredSolution,
  isSokobanSkinApplicable,
  isTimedLevel,
  combineStatusMessages,
  objectiveMessageKey,
  receiversProgress,
  shouldAnnounceObjective,
  showsReceiversCounter,
  showsTargetsCounter,
  stuckMessageKey
} from './ui/levelFeedback';
import { shouldShowOnboarding } from './ui/onboarding';
import {
  applyOnboardingTutorialMode,
  firstUnsolvedIndex,
  isTutorialVisible,
  readSeenFlag,
  shouldOfferPlayEpoxy,
  shouldShowTutorialNotice,
  syncTutorialEntries,
  writeSeenFlag
} from './ui/tutorialEntry';
import { packUsesPasswords } from './ui/packPasswords';
import { getViewportPresets } from './ui/viewportZoom';
import {
  CANVAS_RESIZE_TOLERANCE_PX,
  AUTO_THEME_ID,
  DRAWER_ADVANCED_CLOSED_VALUE,
  DRAWER_ADVANCED_OPEN_VALUE,
  DRAWER_ADVANCED_STORAGE_SUFFIX,
  DEFAULT_THEME_ID,
  GAMEPAD_BUTTONS,
  GAMEPAD_INDEX,
  HUD_BUMP_CLASS,
  HUD_COUNTER_DIGITS,
  MAX_DEVICE_PIXEL_RATIO,
  MIN_VIEWPORT_SYNC_PX,
  SWIPE_ANCHOR_FOLLOW_RATIO,
  TIMING_DEFAULTS,
  TOAST_DURATION_MS,
  TOUCH_DEFAULTS,
  TOUCH_INSPECT_MS
} from './ui/uiConstants';
import { choiceDialog, choiceDialogSerial, noteInOpenChoice } from './ui/choiceDialog';
import { createImportGuard } from './ui/importGuard';
import { createErrorReporter, createFrameLoop, createTickGuard, importStartOutcome } from './ui/runtimeGuard';
import { collectDroppedFiles, DroppedFolderTooLargeError } from './ui/importSelection';
import type { ImportFileLike } from './ui/cc3dImport';
import { importFailureRequest, importFeedbackChannel } from './ui/importFeedback';
import { handleImportedFiles as runPackImport, importErrorMessage as packImportErrorMessage, noRecognizedFilesMessage } from './ui/packImport';
import { HighScoreStore } from './storage/highScoreStore';
import { ScoresModal } from './ui/scoresModal';
import { TwsSolutionFlow } from './ui/twsSolutionFlow';
import { EndlessRunFlow, SEED_COPY_BUTTON_ID } from './ui/endlessRunFlow';
import { AudioControls } from './ui/audioControls';
import { DisplaySelectors } from './ui/displaySelectors';
import { DROP_BUTTONS, InventoryHud } from './ui/inventoryHud';
import { captureConfigBundle as captureConfigBundleFromRegistry } from './config/configBundle';
import { byId } from './ui/domLookup';
import { registerServiceWorker, type WorkerContainer } from './pwa/registerServiceWorker';
import { requestPersistentStorage } from './pwa/persistStorage';

/** Separates the notices of one .CCL pack export. */
const EXPORT_NOTICE_SEPARATOR = ' ';


/** Displacement that marks a two-finger gesture so it never ends as a tap. */
const MULTI_TOUCH_SUPPRESSES_TAP = Number.POSITIVE_INFINITY;
const NO_WARNED_SECOND = -1;
/** How long the board stays in view after the winning step before the card covers it. */
const WIN_CARD_DELAY_MS = 600;
/** Space kept between the death card, the fatal cell and the edges of the board. */
const DEATH_CARD_GAP_PX = 6;
const DEATH_CARD_SIDES = ['top', 'bottom', 'left', 'right'] as const;
const KEY_CODE_PREFIX = 'Key';
/** Walk direction of the previous-level button, so levels without a start are skipped backwards. */
const PREVIOUS_LEVEL_DIRECTION = -1;
/** Where the seen flag lives, most durable first. */
const ONBOARDING_STORES: ReadonlyArray<() => Storage> = [() => localStorage, () => sessionStorage];
/** The Play and Editor mode buttons: the header ones and their drawer copies. */
const PLAY_MODE_BUTTON_IDS = ['btn-mode-play', 'btn-drawer-mode-play'] as const;
const EDITOR_MODE_BUTTON_IDS = ['btn-mode-editor', 'btn-drawer-mode-editor'] as const;
/** Body class that makes the editor fill the viewport while it is on screen. */
const EDITOR_BODY_CLASS = 'editor-mode';
/** Controls that only make sense in a pack with real level codes. */
const PASSWORD_CONTROL_IDS = ['hud-password-badge'] as const;

const MODAL_IDS = {
  SCORES: 'scores-modal',
  HELP: 'help-modal',
  PASSWORD: 'password-modal',
  PROCEDURAL: 'procedural-modal',
  ONBOARDING: 'onboarding-modal',
  TUTORIAL_NOTICE: 'tutorial-notice-modal'
} as const;

/** Writes text only when it changed: avoids DOM churn and repeated live region announcements. */
function setText(el: HTMLElement | null, text: string): void {
  if (el && el.textContent !== text) {
    el.textContent = text;
  }
}

class EpoxyApplication {
  /** Holds the engine of each ruleset; a level is played by the one its ruleset asks for. */
  private readonly engineSelector = new EngineSelector();
  private renderer: PixelRenderer = new PixelRenderer();
  /** Built on first need (see ensureEditor): most players never open the editor. */
  private editorInstance: LevelEditor | null = null;
  /** Painted sheets of each painted style, and those whose failure to load was already told. */
  private paintedAtlases: Partial<Record<RasterAtlasId, PaintedAtlas>> = {};
  private readonly paintedArtFailureTold = new Set<RasterAtlasId>();
  /** Canvas of the editor view, kept until the editor is built. */
  private editorCanvas: HTMLCanvasElement | null = null;
  private packManager!: PackManager;
  /** Fragment of the address bar (or a later one) kept until the configs are loaded. */
  private parkedShareHash = '';
  private shareFlow: ShareLinkFlow | null = null;
  private packFlows!: PackFlows;
  private playtest!: PlaytestController;
  /** Level of an editor test play still on screen; null otherwise. */
  private testPlayLevel: CompiledLevel | null = null;
  /** Pack the level on screen was started from. */
  private playedPackId: string = BUILTIN_PACK_IDS.CAMPAIGN;
  private readonly twsSolutionFlow = new TwsSolutionFlow({
    engine: () => this.engine,
    twsPackId: () => this.twsPackId(),
    solutionControl: () => this.solutionControl(),
    showStatus: (message) => this.showTransientStatus(message),
    updateHUD: () => this.updateHUD(),
    startTwsReplay: (player) => this.startTwsReplay(player),
    startReplay: (moves) => this.startReplay(moves, 'solution'),
    playableSolution: () => this.playableSolution(),
    playtestSolutionViewed: () => this.playtest.solutionViewed()
  });

  private readonly audioControls = new AudioControls({
    saveUserSettings: () => this.saveUserSettings(),
    showStatus: (message) => this.showTransientStatus(message),
    currentThemeTrackId: () => this.displaySelectors.currentThemeTrackId()
  });

  private readonly endlessFlow = new EndlessRunFlow({
    currentLevelIndex: () => this.currentLevelIndex,
    showStatus: (message) => this.showTransientStatus(message),
    noteStorageFailure: () => this.noteStorageFailure(),
    openModal: (initialFocus) => this.openModal(MODAL_IDS.PROCEDURAL, initialFocus),
    closeModal: () => this.closeModal(MODAL_IDS.PROCEDURAL),
    bindBackdropClose: () => this.bindBackdropClose(MODAL_IDS.PROCEDURAL),
    refreshPackSelector: () => this.refreshPackSelector(),
    refreshEditorContext: () => this.editorInstance?.refreshContext(),
    switchMode: (mode) => this.switchMode(mode),
    startLevelByIndex: (index) => this.startLevelByIndex(index),
    captureConfigBundle: () => this.captureConfigBundle(),
    isPlayMode: () => this.activeMode === 'play',
    isOnHold: () => this.engine.isPaused() || document.hidden,
    pause: () => {
      this.engine.setPaused(true);
      this.updateHUD();
    },
    totalScore: () => this.engine.getTotalScore(),
    restoreTotalScore: (total) => {
      this.replayScore.forget();
      this.engine.carryTotalScore(total);
    }
  });

  private readonly inventoryHud = new InventoryHud({
    engine: () => this.engine,
    renderer: () => this.renderer,
    isPlayMode: () => this.activeMode === 'play',
    replayActive: () => this.replayActive(),
    stopAutoMoveAndReplay: () => this.stopAutoMoveAndReplay(),
    clearAutoMove: () => this.clearAutoMove(),
    updateHUD: () => this.updateHUD(),
    turnsInPlace: () => this.turnsInPlace(),
    syncAim: (visible, holdsStone) => this.aimMode.sync(visible, holdsStone)
  });

  private readonly displaySelectors = new DisplaySelectors({
    renderer: () => this.renderer,
    levelOnScreen: () => this.engine.getLevel(),
    updateHUD: () => this.updateHUD(),
    saveUserSettings: () => this.saveUserSettings(),
    syncBoardBackdrop: () => this.syncBoardBackdrop(),
    syncCameraInsets: () => this.syncCameraInsets(),
    rebuildHudIcons: () => this.rebuildHudIcons(),
    ensurePaintedArt: () => this.ensurePaintedArt(),
    isEditorMode: () => this.activeMode === 'editor',
    editor: () => this.editorInstance
  });

  /** The engine of the level on screen. */
  private get engine(): PlayEngine {
    return this.engineSelector.current;
  }

  private gameCanvas!: HTMLCanvasElement;
  private gameCtx!: CanvasRenderingContext2D;
  private currentLevelIndex: number = 0;
  private activeMode: 'play' | 'editor' = 'play';
  private heldDirection: Direction | null = null;
  /** Direction keys currently down; owns the keyboard move, ahead of touch and gamepad. */
  private readonly heldKeys = new HeldKeys();
  /** The joystick's keys on an engine that reads two held keys (a diagonal is two); the page only executes its actions. */
  private readonly touchKeySteer = new TouchKeySteer();
  /** Phone aim toggle: while on, direction inputs turn the player instead of moving it. */
  private readonly aimMode = new AimMode(document.getElementById('touch-btn-aim') as HTMLButtonElement | null);
  /** Side of the screen the touch pad floats on in the phone full screen layout. */
  private dpadSide: DpadSide = DEFAULT_DPAD_SIDE;
  private touchControl: TouchControl = DEFAULT_TOUCH_CONTROL;
  private hapticsEnabled = true;
  private readonly timeLimit = new TimeLimitControl(() => this.saveUserSettings());
  /** Floating joystick controller; created once, active only while the floating layout is on. */
  private joystick: FloatingJoystick | null = null;
  /** The two phone drawers while the drawer layout is on, null otherwise. */
  private touchDrawers: TouchDrawers | null = null;
  private floatingActive = false;
  private drawersActive = false;
  /** Whether a dialog was open at the last tick: a change makes the joystick wait for a fresh touch. */
  private dialogWasOpen = false;
  /** Last state given to the joystick, so the per-tick sync touches nothing when it did not change. */
  private joystickEnabledState: boolean | null = null;
  /** Last values written into the status strip. */
  private touchStripKey = '';
  /** True while the phone full screen overlay layout is on. */
  private touchOverlayActive = false;
  private stopStripObserver: (() => void) | null = null;
  /** True once the first level is loaded and frames may be drawn. */
  private renderLoopStarted = false;
  /** Logs an unexpected error and tells the player once, in a toast that blocks nothing. */
  private readonly reportUnexpectedError = createErrorReporter({
    log: (source, error) => console.error(`[epoxy] unexpected error (${source})`, error),
    logOverflow: () => console.error('[epoxy] further unexpected errors are not logged'),
    notify: () => this.showTransientStatus(t('app.runtime.unexpected_error.label'))
  });
  /** True after a tick failed: the engine state may be half updated, so the run is never recorded as a win. */
  private runTainted = false;
  /** One game tick whose failure is caught: it pauses the game and says so once per level. */
  private readonly guardedGameTick = createTickGuard({
    tick: () => this.runGameTick(),
    currentKey: () => this.engine.getLevel(),
    pause: () => this.pauseAfterError(),
    onFirstFailure: (error) => {
      this.reportUnexpectedError('tick', error);
      this.showTransientStatus(t('app.runtime.tick_failed.label'));
    }
  });
  private readonly highScoreStore = new HighScoreStore();
  /** True while the status toast shows a replay step counter, which is not announced at every step. */
  private toastShowsStepCounter = false;
  private prevGamepadButtons: boolean[] = [];
  /** The direction the gamepad holds now; a change to a new direction is a press. */
  private gamepadDirection: Direction | null = null;
  /** Every key the gamepad holds now, most recent first (two for a diagonal on an engine that reads key pairs). */
  private gamepadKeys: Direction[] = [];
  /** The stick's keys at the last poll (the release threshold reads them). */
  private stickKeys: Direction[] = [];
  private readonly padKeyOrder = new PadKeyOrder();
  private customStatusMessage: string | null = null;
  private customStatusTimeout: number | null = null;
  /** Tells the player once that progress or settings cannot be stored. */
  private readonly storageNotice = createStorageFailureNotice();
  /** A swap pressed during a step of the controlled player, kept for his next decision (CC2 levels). */
  private readonly pendingSwap = new PendingSwap();
  /** The monster watch of the tapped walk. */
  private readonly walkForecast = new WalkForecaster();
  /** The tapped walk: its plan, its wait for a monster to pass and its steps aside (all the rules live in TappedWalk). */
  private readonly walk = new TappedWalk(this.walkForecast);
  private readonly objectiveMarker = new ObjectiveMarker();
  private readonly touchInspect = new TouchInspect<GridPoint>(
    (pt) => this.showInspect(pt),
    () => {
      this.showInspect(null);
      this.redrawNow();
    },
    TOUCH_INSPECT_MS
  );
  /** The hint on the board: the mechanism links and the objective ring, shown by each press and faded after a while. */
  private readonly hintLinks = new HintLinks(
    {
      show: () => {
        this.renderer.setShowMechanismLinks(true);
        byId('hud-btn-objective')?.classList.add('active');
        byId('mobile-btn-objective')?.classList.add('active');
      },
      hide: () => {
        this.renderer.setShowMechanismLinks(false);
        this.renderer.setObjectivePoint(null);
        byId('hud-btn-objective')?.classList.remove('active');
        byId('mobile-btn-objective')?.classList.remove('active');
      }
    },
    () => ConfigRegistry.getGame().timing.hintLinksSeconds ?? HINT_LINKS_DEFAULT_SECONDS
  );
  /** The recorded game being played back: the stored replay of a level or the game's own solution. */
  private readonly replayRun = new ReplayRun();
  /** A run that started from a Tile World solution: its replay while it plays, and the mark that keeps the run off the records. */
  private readonly twsRun = new TwsRun();
  private lastWarnedSecond: number = NO_WARNED_SECOND;
  /** Chip counter last shown, to pop the HUD counter when a chip is picked up. */
  private hudChipsLeft: number = 0;
  private hudChipsLevelId: string = '';
  /** The "How to play" dialog was shown this session (storage can be unavailable). */
  private onboardingShownThisSession = false;
  private tutorialNoticeShownThisSession = false;
  private readonly scoresModal = new ScoresModal({
    records: () => this.highScores,
    currentLevelIndex: () => this.currentLevelIndex,
    resolveLevelTitle: (level) => this.resolveLevelTitle(level),
    isRemovablePackId: (packId) => this.isRemovablePackId(packId),
    updateManagerButton: () => this.updateManagerButton(),
    openModal: () => this.openScoresModal(),
    closeModal: () => this.closeModal(MODAL_IDS.SCORES),
    bindBackdropClose: () => this.bindBackdropClose(MODAL_IDS.SCORES),
    switchMode: (mode) => this.switchMode(mode),
    startLevelByIndex: (index, announce) => this.startLevelByIndex(index, announce),
    startReplay: (moves, untimed) => this.startReplay(moves, 'record', untimed),
    storedReplayFor: (level) => this.storedReplayFor(level),
    repairedReplayFor: (level) => this.highScoreStore.repairedReplayFor(level),
    getMedalTierFor: (timeRemaining, timeLimit) => this.getMedalTierFor(timeRemaining, timeLimit)
  });
  private readonly appearancePanel = new AppearancePanel({
    style: () => this.renderer.getStyle(),
    playerSkin: () => this.renderer.getPlayerSkin(),
    applyStyle: (style) => this.applyGraphicsStyle(style),
    applySkin: (skin) => this.displaySelectors.applyPlayerSkin(skin),
    applyTheme: (themeId) => this.displaySelectors.applyTheme(themeId),
    board: () => (this.activeMode === 'play' ? this.gameCanvas : byId('editor-canvas')),
    layoutChanged: () => {
      this.syncCameraInsets();
      this.redrawNow();
      // The notice waits while a dialog is open: closing this one releases it, as the drawer does
      this.flushStorageNotice();
    }
  });
  private overlayState: OverlayState = 'none';
  private readonly winReveal = new DelayedReveal(window, () => this.updateOverlay());
  /** What the last win was, for its card. */
  private lastWin: WinFacts | null = null;
  /** The replay on screen: the game's solution or the player's record. */
  private replaySource: Exclude<WinSource, 'player'> = 'record';
  private readonly replayScore = new ReplayScore();
  /** What the death card was placed for and where the fatal cell then showed; null while no death card is placed. */
  private deathCardPlace: { signature: string; cell: Box | null } | null = null;
  /** Engine level the editor content was last synced with. */
  private editorSourceLevel: CompiledLevel | null = null;
  /** Block positions last checked for a dead end. */
  private lastBlockLayout = '';


  // ---------------------------------------------------------------------------
  // Start-up
  // ---------------------------------------------------------------------------

  public async init(): Promise<void> {
    // A pack share link waits in the address bar until the configs are loaded.
    this.parkedShareHash = window.location.hash;
    window.addEventListener('hashchange', () => {
      if (this.shareFlow) void this.shareFlow.handle(window.location.hash);
      else this.parkedShareHash = window.location.hash;
    });
    await ConfigRegistry.loadAll();

    const gameCfg = ConfigRegistry.getGame();
    const savedSettings = this.loadUserSettings();
    const initialLocale = pickInitialLocale(
      savedSettings.locale,
      gameCfg.locales.supported,
      gameCfg.locales.default,
      browserLanguages()
    );
    this.displaySelectors.setupLocaleSelector(gameCfg.locales.supported, initialLocale);

    applyLevelTextInputLimits(ConfigRegistry.getLevelTextLimits());
    this.editorCanvas = this.setupGameCanvas();
    this.applyDisplaySettings(savedSettings);
    this.audioControls.applyAudioSettings(savedSettings);
    this.audioControls.setupMusicControls();
    this.displaySelectors.setupThemeSelector();
    this.displaySelectors.setupQualitySelector();
    this.displaySelectors.setupPlayerSkinSelector();
    this.setupGraphicsStyleSelector();
    this.bindViewportResizeObserver();
    // A solution file read, loaded or forgotten changes what the Solution button does: draw the HUD again.
    TwsFiles.subscribe(() => {
      if (this.activeMode === 'play') this.updateHUD();
    });

    this.rebuildHudIcons();
    this.buildInventorySlots();

    this.loadHighScores();
    this.playtest = this.createPlaytest();
    this.bindEngineCallbacks();
    this.packFlows = this.createPackFlows();
    this.packManager = this.createPackManager();
    this.bindUnsavedWorkGuard();

    this.refreshPackSelector();
    // Read before the first level starts: starting a level writes the save slot.
    const hadSavedProgress = this.hasSavedProgress();
    this.restoreSavedProgress();
    // Read before that first level too: starting it forgets the endless run.
    const savedRun = this.endlessFlow.loadSavedRun();
    // Carried before that first level too: starting it writes the total back to the save slot.
    this.engine.carryTotalScore(totalScoreAtStart(savedRun?.totalScore ?? null, this.savedTotalScore()));
    this.startLevelByIndex(this.currentLevelIndex, true, hadSavedProgress ? 'other' : 'first-run');

    this.bindUIEvents();
    this.bindTouchGestures();
    this.bindDragAndDrop();
    this.bindKeyboardEvents();
    this.bindFocusHandoff();
    this.bindPlaytest();
    this.bindAppearance();
    i18n.translateDOM();
    this.setupTouchOverlay(savedSettings);
    refreshPlaytestOptions(this.playtest);

    i18n.onChange(() => {
      this.refreshPackSelector();
      this.displaySelectors.setupThemeSelector();
      this.displaySelectors.setupQualitySelector();
      this.displaySelectors.setupPlayerSkinSelector();
      this.setupGraphicsStyleSelector();
      this.appearancePanel.refresh();
      this.audioControls.setupMusicControls();
      this.audioControls.syncSoundControls();
      this.syncHapticsControl();
      this.timeLimit.sync();
      this.updateHUD();
      this.syncTouchOverlay();
      refreshPlaytestOptions(this.playtest);
      this.editorInstance?.refreshTranslations();
      // translateDOM resets the seed placeholder to its generic text.
      this.endlessFlow.refreshSeedPlaceholder();
    });

    this.bindGlobalErrorGuards();
    this.startGameLoop();
    this.startRenderLoop();
    this.maybeShowOnboarding(hadSavedProgress);
    this.announceStoredPackChanges();
    // A parked share link opens its own dialog: the notice would sit on top of it.
    if (!this.parkedShareHash && !savedRun) this.maybeShowTutorialNotice();
    this.bindShareLinks();
    if (savedRun) void this.endlessFlow.resumeSavedRun(savedRun);
  }

  /** Playtest mode: recorder, storage and the rating form, all kept inside this browser. */
  private createPlaytest(): PlaytestController {
    const config = ConfigRegistry.getPlaytestConfig();
    const storage = ConfigRegistry.getGame().storage;
    return new PlaytestController({
      engine: () => this.engine,
      store: new PlaytestStore(
        localStorage,
        {
          enabledKey: ConfigRegistry.getStorageKey(storage.playtestEnabledKey),
          sessionsKey: ConfigRegistry.getStorageKey(storage.playtestSessionsKey)
        },
        config
      ),
      config,
      appVersion: appVersion(),
      now: () => Date.now(),
      isPageVisible: () => document.visibilityState !== 'hidden',
      askRating: ({ levelNumber, won }) =>
        askPlaytestRating({
          limits: config,
          levelText: won
            ? t('app.playtest.rating.level_won.label', { number: levelNumber })
            : t('app.playtest.rating.level_left.label', { number: levelNumber })
        }),
      onChange: () => {
        refreshPlaytestOptions(this.playtest);
        this.syncPlaytestPackVisibility();
      },
      onStorageFull: () => this.showTransientStatus(t('app.playtest.storage_full.label'))
    });
  }

  /** The playtest-only packs exist only while Playtest mode is on; turning it off while playing one returns to the campaign. */
  private syncPlaytestPackVisibility(): void {
    const wasPlaytestPackActive = PLAYTEST_ONLY_PACK_IDS.includes(ConfigRegistry.getActivePackId());
    if (!ConfigRegistry.setPlaytestPacksVisible(this.playtest.isEnabled())) return;
    this.refreshPackSelector();
    if (!wasPlaytestPackActive || PLAYTEST_ONLY_PACK_IDS.includes(ConfigRegistry.getActivePackId())) return;
    this.editorInstance?.refreshContext();
    // Back on the campaign: resume where the player left it, not at the first level.
    this.startLevelByIndex(this.savedLevelIndex() ?? 0);
    this.populateScoresTable();
  }

  /** What the playtest recorder needs to know about this moment. */
  private playtestTickState(): PlaytestTickState {
    return {
      playing: !isDialogOpen() && this.activeMode === 'play',
      replaying: this.replayActive(),
      packId: this.isTestPlaying() ? null : this.playedPackId
    };
  }

  /** Options controls of Playtest mode, and the page events that end a series. */
  private bindPlaytest(): void {
    bindPlaytestOptions(this.playtest, {
      save: downloadJson,
      notify: (message) => this.showTransientStatus(message),
      now: () => Date.now(),
      onToggled: (enabled) => {
        // The level on screen starts its series now rather than at the next level.
        if (enabled && this.activeMode === 'play' && !this.isTestPlaying()) this.playtest.levelStarted(this.playedPackId);
      }
    });
    window.addEventListener('pagehide', () => this.playtest.pageHiding());
    document.addEventListener('visibilitychange', () => this.playtest.visibilityChanged());
    // A page restored from the back/forward cache ended its series on pagehide: begin a new one.
    window.addEventListener('pageshow', (e) => {
      if (e.persisted && this.activeMode === 'play') this.playtest.resume(this.playtestTickState());
    });
  }

  /** Opens the pack share link of the address bar, now and each time its fragment changes. */
  private bindShareLinks(): void {
    this.shareFlow = new ShareLinkFlow({
      showStatus: (message) => this.showTransientStatus(message),
      announceImported: (pack, persisted, play) =>
        play ? this.announceImportedPack(pack, persisted, 0, 'app.packs.imported_toast.label') : this.announceStoredPack(pack, persisted),
      playPack: (packId) => this.playPackFromManager(packId, 0)
    });
    void this.shareFlow.handle(this.parkedShareHash);
  }

  /** Tells that a pack joined the library, without leaving the level being played. */
  private announceStoredPack(pack: LevelPack, persisted: boolean): void {
    this.refreshPackSelector();
    this.editorInstance?.refreshContext();
    this.showTransientStatus(
      persisted
        ? t('app.packs.imported_toast.label', { name: pack.name, count: pack.levels.length })
        : t('app.packs.imported_session_only_toast.label', { name: pack.name })
    );
    this.packManager.refresh(pack.id);
  }

  /** Sizes the play canvas and grabs its contexts; returns the editor canvas. */
  private setupGameCanvas(): HTMLCanvasElement {
    const gameCfg = ConfigRegistry.getGame();
    const canvas = byId<HTMLCanvasElement>('game-canvas');
    const editorCanvas = byId<HTMLCanvasElement>('editor-canvas');
    if (!canvas || !editorCanvas) {
      throw new Error('Required canvas elements missing');
    }

    this.gameCanvas = canvas;
    const canvasSize =
      gameCfg.grid.viewportCanvasSize || gameCfg.grid.viewportWidth * gameCfg.grid.tilePixelSize;
    this.gameCanvas.width = canvasSize;
    this.gameCanvas.height = canvasSize;

    const ctx = this.gameCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D context unavailable');
    }
    this.gameCtx = ctx;
    return editorCanvas;
  }

  private applyDisplaySettings(savedSettings: UserSettings): void {
    const gameCfg = ConfigRegistry.getGame();
    // Read here, before the first level starts: it decides how that level is loaded.
    this.timeLimit.load(savedSettings.timeLimitEnabled);
    this.timeLimit.bind();
    const presets = getViewportPresets(gameCfg);
    const initialFov =
      savedSettings.fov && presets.includes(savedSettings.fov)
        ? savedSettings.fov
        : gameCfg.grid.viewportWidth;
    this.renderer.setViewportTiles(initialFov);
    this.renderer.setFitMode('level');

    const defaultStyle = resolveInitialGraphicsStyle(savedSettings.graphicsStyle, gameCfg.graphics?.defaultStyle);
    this.renderer.setStyle(defaultStyle);

    // Each level shows its own theme unless the player picked one.
    this.displaySelectors.autoTheme = !savedSettings.themeId || savedSettings.themeId === AUTO_THEME_ID;
    const initialTheme =
      !this.displaySelectors.autoTheme && savedSettings.themeId && gameCfg.themes?.[savedSettings.themeId]
        ? savedSettings.themeId
        : gameCfg.graphics?.defaultTheme || DEFAULT_THEME_ID;
    this.renderer.setThemeId(initialTheme);
    this.renderer.setLcdEnabled(Boolean(savedSettings.lcdEnabled));
    this.renderer.setSokobanSkinEnabled(savedSettings.sokobanSkinEnabled !== false);
    this.renderer.setPlayerSkin(parsePlayerSkin(savedSettings.playerSkin));
    // No level is loaded yet: the toggle stays hidden until the first level starts.
    this.syncSokobanSkinControl(undefined);
    const skinLoader = new SokobanSkinLoader(resolveSokobanSkin(gameCfg.graphics));
    this.renderer.setSkinLoader(skinLoader);
    void skinLoader.load();
    this.paintedAtlases = { dungeon: createDungeonAtlas(), circuit: createCircuitAtlas(), toy: createToyAtlas(), saga: createSagaAtlas() };
    for (const atlas of Object.values(this.paintedAtlases)) atlas.setOnArrival(() => this.onPaintedArtArrived());
    this.renderer.setPaintedAtlases(this.paintedAtlases);
    this.syncGraphicsControls(defaultStyle);
    this.renderer.setReducedMotion(prefersReducedMotion());
    // The preference can change while the page is open.
    watchReducedMotion((reduced) => this.renderer.setReducedMotion(reduced));
    this.renderer.setQuality(parseQuality(savedSettings.graphicsQuality));
    this.renderer.setOnQualityLowered((quality) => {
      this.showTransientStatus(
        t('hud.messages.quality_lowered.label', { quality: t(`app.graphics_quality.${quality}.label`) })
      );
    });
    this.displaySelectors.syncThemeAccent();
    this.syncBoardBackdrop();

    this.displaySelectors.setupFovSelector(presets, initialFov);
  }

  private bindEngineCallbacks(): void {
    this.engineSelector.setOnWinCallback((levelId, timeRemaining, steps, score) => {
      // A run that started from a Tile World solution never raises the total: it is put back to what it was at the start.
      const carriedTotal = this.twsRun.totalScoreToCarry();
      if (carriedTotal !== null) this.engine.carryTotalScore(carriedTotal);
      const tookOver = this.twsRun.seeded() && this.twsRun.player() === null && !this.replayRun.isRunning;
      let source: WinSource = 'player';
      if (this.twsRun.player() !== null) source = 'solution';
      else if (this.replayRun.ownsRun(this.engine)) {
        source = this.replaySource;
        this.replayScore.won(this.engine);
      } else if (!this.twsRun.seeded()) {
        this.replayScore.settle();
      }
      const level = this.engine.getLevel();
      const previous = this.highScores[levelId];
      const moves = this.engine.getTimedMoveHistory();
      let recorded = false;
      if (source === 'player' && !this.isTestPlaying()) this.endlessFlow.noteEndlessLevelWon(level);
      // Only a save attempted for this win may raise the unsaved note.
      this.highScoreStore.resetUnsaved();
      // A test play of an editor draft is not a record for the stored level that shares its id, and a run that started
      // from a Tile World solution is not one either.
      // A replay stays the run's owner after its last move: a win that comes in a later tick is the replay's, not the player's.
      if (!this.runTainted && this.twsRun.mayRecordWin(this.replayRun.ownsRun(this.engine), this.isTestPlaying())) {
        this.recordHighScore(
          levelId,
          timeRemaining,
          steps,
          score,
          moves,
          level
        );
        recorded = !this.highScoreStore.isUnsaved;
        this.playtest.won();
      } else if (tookOver) {
        this.showTransientStatus(t('hud.messages.tws_run_unscored.label'));
      }
      if (source === 'player' && !this.isTestPlaying() && !this.isEndlessActive()) this.saveWonProgress(level);
      this.lastWin = winFacts({
        source,
        steps,
        timed: isTimedLevel(level.timeLimitSeconds),
        timeRemaining,
        recorded,
        previous: this.isTestPlaying() ? undefined : previous,
        stored: this.highScores[levelId],
        moves
      });
      this.winReveal.start(prefersReducedMotion() ? 0 : WIN_CARD_DELAY_MS);
      this.stopAutoMoveAndReplay();
    });
    this.engineSelector.setOnVisualEventCallback((kind, x, y, colorKey) => {
      this.renderer.triggerVisualEvent(kind, x, y, colorKey);
    });
  }

  /** Returns the editor, building it on first call. Every path that shows or drives the editor goes through here. */
  private ensureEditor(): LevelEditor {
    if (this.editorInstance) return this.editorInstance;
    const editorCanvas = this.editorCanvas;
    if (!editorCanvas) throw new Error('Editor canvas requested before the game canvas was set up');
    const instance = new LevelEditor(editorCanvas, this.renderer, {
      onTestPlay: (testLevel: CompiledLevel) => {
        this.cancelEndlessPrefetch();
        this.switchMode('play');
        this.stopAutoMoveAndReplay();
        this.hintLinks.clear();
        this.lastWarnedSecond = NO_WARNED_SECOND;
        try {
          this.loadPlayLevel(testLevel);
        } catch (error) {
          console.error(`Level ${testLevel.id} could not be loaded`, error);
          this.switchMode('editor');
          this.showTransientStatus(t('hud.messages.level_load_failed.label'));
          return;
        }
        AudioManager.onLevelLoaded(testLevel.id);
        this.displaySelectors.showLevelTheme(testLevel);
        // The editor already holds its own level (the played copy may start elsewhere, as for Test from here):
        // this object only marks the editor as synced, so returning never reloads it from the copy.
        this.editorSourceLevel = testLevel;
        this.testPlayLevel = testLevel;
        this.updateHUD();
      },
      onLevelSaved: (info: SavedLevelInfo) => this.handleEditorSave(info),
      onNotify: (message: string) => {
        this.showTransientStatus(message);
      },
      openManager: (packId: string | null) => {
        this.packManager.open(packId !== null && ConfigRegistry.isEditablePack(packId) ? packId : this.managerStartPackId());
      },
      importAsPack: (name: string, levels: CompiledLevel[], skipped: number) =>
        this.packFlows.importLevelsAsPack(name, levels, skipped),
      getConfigBundle: () => this.captureConfigBundle()
    });
    this.editorInstance = instance;
    instance.buildUI();
    return instance;
  }

  /**
   * Saving only stores the level: it never changes the active pack, restarts
   * the play engine or touches the save slot. A level whose map changed loses
   * the best record and replay that belonged to the old map.
   */
  private handleEditorSave(info: SavedLevelInfo): void {
    if (info.recordsInvalidated) this.clearHighScore(info.levelId);
    this.refreshPackSelector();
    this.populateScoresTable();
    this.packManager.refresh();
  }

  /** Warns before the page is left with unsaved editor work. */
  private bindUnsavedWorkGuard(): void {
    window.addEventListener('beforeunload', (e) => {
      if (!this.editorInstance?.hasUnsavedChanges()) return;
      e.preventDefault();
      // Some browsers only show their prompt when a return value is set.
      e.returnValue = '';
    });
  }

  /** Puts the game on hold after an error and marks the run as not recordable (the failed tick may have left it half updated). */
  private pauseAfterError(): void {
    this.runTainted = true;
    try {
      this.engine.setPaused(true);
    } finally {
      try {
        this.updateHUD();
      } catch {
        // The HUD may be what failed.
      }
    }
  }

  private startGameLoop(): void {
    window.setInterval(this.guardedGameTick, ConfigRegistry.getGame().timing.tickIntervalMs);
  }

  private runGameTick(): void {
    this.playtest.tick(this.playtestTickState());
    const dialogOpen = isDialogOpen();
    if (dialogOpen !== this.dialogWasOpen) {
      this.dialogWasOpen = dialogOpen;
      this.clearHeldKeys();
      // A thumb still on the glass when a dialog opens or closes must not steer: the next move needs a new touch.
      this.joystick?.requireFreshPointerDown();
    }
    // A modal or the drawer owns the keyboard: skip the tick, the game is not paused.
    if (dialogOpen) {
      this.refreshGamepadSnapshot();
      return;
    }
    if (this.activeMode !== 'play') return;
    this.pollGamepad();
    // A Tile World solution holds its own keys every tick; the keyboard and the pad hold nothing meanwhile.
    const twsPlayer = this.twsRun.player();
    // An engine that tells presses from holds hears the held direction (or its release) once per tick.
    if (twsPlayer === null) this.holdDirectionsForTick();
    // The walk of a tapped path: the step is sent before the tick and followed after it, by the one TappedWalk of the page.
    let walkTurn: WalkTurn | null = null;
    if (twsPlayer !== null) {
      twsPlayer.beforeTick(this.engine);
    } else if (this.replayRun.isRunning) {
      this.replayRun.skipLeadIn(this.engine);
      this.replayRun.advance(this.engine);
    } else if (this.heldDirection) {
      this.clearAutoMove();
      // An engine without holds is told again every tick, as it always was.
      if (!this.engine.holdPlayerDirection) this.sendHeldMove(this.heldDirection, true);
    } else if (this.walk.active) {
      walkTurn = this.walk.beforeTick(this.engine);
      this.applyWalkChange(walkTurn);
    }
    this.engine.tick();
    this.replayRun.noteTick(this.engine);
    this.checkTwsReplay();
    // The CCLP copy of the monster watch plays the tick that was just played, so a forecast never replays the history.
    if (this.cclpEngine() && featuresFor(this.engine.getLevel()).tapToPath && this.twsRun.walkAidsAllowed()) this.walkForecast.follow(this.engine);
    if (walkTurn !== null) this.applyWalkChange(this.walk.afterTick(this.engine, walkTurn));
    // CC2: the effects of a step that ended this tick act now, so the HUD and the next render show them.
    this.epoxyEngine()?.flushPendingStepEnd();
    // A swap kept at the press acts at the controlled player's decision, which this tick may have opened.
    const keptSwap = this.pendingSwap.retry(this.engine);
    if (keptSwap !== null) {
      this.clearAutoMove();
      this.reportSwap(keptSwap);
    }
    this.renderer.incrementFrame();
    this.updateHUD();
    this.watchBlockPuzzles();
  }

  /** What the walk changed this tick: dropped, the drawn path, and what the player is told. */
  private applyWalkChange(change: WalkChange): void {
    if (change.cleared) this.clearAutoMove();
    else if (change.changed) this.renderer.setPlannedPath(this.walk.points);
    if (change.notice === 'wait') this.showTransientStatus(t('hud.messages.walk_monster_wait.label'));
    else if (change.notice === 'stop') this.showTransientStatus(t('hud.messages.walk_monster_stop.label'));
    else if (change.notice === 'aside') this.showTransientStatus(t('hud.messages.walk_monster_aside.label'));
  }

  /**
   * After blocks move, checks off the main loop whether the block puzzles
   * have become a dead end, and says so once per layout. The check only
   * speaks when the dead end is proven.
   */
  private watchBlockPuzzles(): void {
    if (this.replayActive()) return;
    const engine = this.epoxyEngine();
    if (!engine || !featuresFor(engine.getLevel()).deadEndWatch) return;
    // The exact search runs on the main thread: a large level is left to the hint button.
    const terrain = engine.getTerrain();
    const cells = terrain.length * (terrain[0]?.length ?? 0);
    if (cells > ConfigRegistry.getGame().blockPuzzle.watchMaxCells) return;
    // Only blocks matter; monsters move every few ticks.
    const layout = engine
      .getEntities()
      .filter((e) => e.kind === 'block')
      .map((e) => `${e.x},${e.y}`)
      .join(';');
    if (layout === this.lastBlockLayout) return;
    this.lastBlockLayout = layout;
    window.setTimeout(() => {
      if (layout !== this.lastBlockLayout || !engine.getPlayer().alive) return;
      if (BlockPuzzleSolver.isStuck(engine)) {
        this.playtest.deadEndShown();
        this.showTransientStatus(t(stuckMessageKey(engine.getLevel().winRule)));
      }
    }, 0);
  }

  /**
   * Draws one frame now. Resizing a canvas clears it, and the next animation frame can be late
   * (a page in the background, a layout change such as entering full screen): redraw at once.
   */
  private redrawNow(): void {
    if (!this.renderLoopStarted || this.activeMode !== 'play') return;
    this.renderer.renderViewport(this.gameCtx, this.engine);
  }

  private startRenderLoop(): void {
    this.renderLoopStarted = true;
    createFrameLoop({
      renderFrame: () => {
        if (this.activeMode === 'play') this.renderer.renderViewport(this.gameCtx, this.engine);
      },
      schedule: (frame) => requestAnimationFrame(frame),
      scheduleLater: (frame, delayMs) => window.setTimeout(() => requestAnimationFrame(frame), delayMs),
      onError: (error) => this.reportUnexpectedError('render', error),
      onFirstFailure: () => this.pauseAfterError()
    })();
  }

  /** Errors nobody caught are logged and told once; the page keeps running. */
  private bindGlobalErrorGuards(): void {
    window.addEventListener('error', (event) => {
      // A cross-origin script error carries no error object: it is logged, and the player is not alarmed for nothing.
      if (event.error == null) console.error('[epoxy] unexpected error (window)', event.message);
      else this.reportUnexpectedError('window', event.error);
    });
    window.addEventListener('unhandledrejection', (event) => this.reportUnexpectedError('promise', event.reason));
  }

  private bindViewportResizeObserver(): void {
    const topBar = document.querySelector<HTMLElement>('.top-bar');
    if (topBar) watchTopBarHeight(topBar, document.documentElement);
    const wrapper = this.gameCanvas.parentElement;
    if (!wrapper) return;

    const syncCanvasSize = (): void => {
      const rect = wrapper.getBoundingClientRect();
      if (rect.width < MIN_VIEWPORT_SYNC_PX || rect.height < MIN_VIEWPORT_SYNC_PX) return;
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DEVICE_PIXEL_RATIO);
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (
        Math.abs(this.gameCanvas.width - targetW) > CANVAS_RESIZE_TOLERANCE_PX ||
        Math.abs(this.gameCanvas.height - targetH) > CANVAS_RESIZE_TOLERANCE_PX
      ) {
        this.gameCanvas.width = targetW;
        this.gameCanvas.height = targetH;
        this.redrawNow();
      }
    };

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => {
        syncCanvasSize();
      });
      ro.observe(wrapper);
    } else {
      window.addEventListener('resize', syncCanvasSize);
    }
    requestAnimationFrame(syncCanvasSize);
    // Browser zoom or another screen changes the pixel ratio without resizing the box.
    watchDevicePixelRatio(syncCanvasSize);
  }

  // ---------------------------------------------------------------------------
  // Packs, import and export
  // ---------------------------------------------------------------------------

  private createPackManager(): PackManager {
    return new PackManager({
      playPack: (packId, levelIndex) => this.playPackFromManager(packId, levelIndex),
      editLevel: (packId, levelId) => this.packFlows.openInEditor(() => this.ensureEditor().openLevel(packId, levelId)),
      newLevelInPack: (packId) => this.packFlows.openInEditor(() => this.ensureEditor().newLevelInPack(packId)),
      importFile: () => this.openPackFilePicker(),
      deleteImportedPacks: () => this.deleteAllImportedPacks(),
      exportCcl: (pack) => this.exportPackAsCcl(pack.levels, pack.id),
      notify: (message) => this.notifyFromPackManager(message),
      libraryChanged: (change) => this.packFlows.handleLibraryChange(change.deletedPackIds),
      packDisplayName: (pack) => this.getPackDisplayName(pack),
      levelTitle: (level) => this.resolveLevelTitle(level),
      records: () => this.highScores,
      medalTier: (timeRemaining, timeLimit) => this.getMedalTierFor(timeRemaining, timeLimit)
    });
  }

  /** Pack the manager opens on: the active pack when the player can edit it, else the first one it lists. */
  private managerStartPackId(): string | null {
    const activeId = ConfigRegistry.getActivePackId();
    return ConfigRegistry.isEditablePack(activeId) ? activeId : null;
  }

  /** Wires the flows that tie the library, the editor and the play side together. */
  private createPackFlows(): PackFlows {
    return new PackFlows({
      editor: () => this.editorInstance,
      // The library and the editor work on the stored level, never on a copy played without its time limit.
      engineLevel: () => timedSourceOf(this.engine.getLevel()),
      playedPackId: () => this.playedPackId,
      markEditorSynced: (level) => {
        this.editorSourceLevel = level;
      },
      switchMode: (mode) => this.switchMode(mode),
      refreshLibraryViews: () => {
        this.refreshPackSelector();
        this.populateScoresTable();
      },
      restartFromFirstLevel: () => this.startLevelByIndex(this.savedLevelIndex() ?? 0, false),
      setCurrentLevelIndex: (index) => {
        this.currentLevelIndex = index;
      },
      announceImportedPack: (...args) => this.announceImportedPack(...args),
      showStatus: (message) => this.showImportFailure(message),
      importErrorMessage: () => this.importErrorMessage()
    });
  }

  /**
   * Opens the manager. Its opener is the control that stays visible when the Levels
   * dialog or the drawer closes, so focus returns somewhere the player can see.
   */
  private openPackManager(fromPointer: boolean): void {
    const active = document.activeElement as HTMLElement | null;
    const closing = active?.closest('#scores-modal, #options-drawer') ?? null;
    const visible = (el: HTMLElement | null): HTMLElement | null =>
      el && el.getClientRects().length > 0 ? el : null;
    const reachable = closing
      ? (visible(byId('btn-levels-modal')) ?? visible(byId('btn-mobile-levels')) ?? visible(byId('btn-options-menu')) ?? visible(byId('btn-mobile-menu')))
      : active;
    // After a pointer click no header button takes focus back: Space stays with the game
    const opener = fromPointer ? null : reachable;
    this.setDrawerOpen(false);
    this.closeModal(MODAL_IDS.SCORES);
    this.packManager.open(this.managerStartPackId(), opener);
  }

  private playPackFromManager(packId: string, levelIndex: number): void {
    ConfigRegistry.setActivePackId(packId);
    this.refreshPackSelector();
    this.switchMode('play');
    this.startLevelByIndex(levelIndex);
  }

  private getPackDisplayName(pack: LevelPack): string {
    return pack.i18nKey ? t(pack.i18nKey) : pack.name;
  }

  /** Display name of the pack being played. */
  private activePackName(): string {
    const activeId = ConfigRegistry.getActivePackId();
    const pack = ConfigRegistry.getAllPacks().find((p) => p.id === activeId);
    return pack ? this.getPackDisplayName(pack) : activeId;
  }

  /** Every pack select (header and drawer) carries data-pack-select and is filled here. */
  private packSelects(): HTMLSelectElement[] {
    return Array.from(document.querySelectorAll<HTMLSelectElement>('select[data-pack-select]'));
  }

  private refreshPackSelector(): void {
    const activeId = ConfigRegistry.getActivePackId();
    // A pack with no level cannot be played, so it is never offered here.
    const groups = groupPacks(
      ConfigRegistry.getAllPacks().filter((p) => p.levels.length > 0),
      new Set((ConfigRegistry.getGame().ultimatePacks ?? []).map((descriptor) => descriptor.id))
    );
    const optionText = (pack: LevelPack): string =>
      t('app.packs.selector_option.label', { name: this.getPackDisplayName(pack), count: pack.levels.length });
    for (const select of this.packSelects()) {
      fillPackSelect(select, groups, activeId, optionText, t);
    }
    this.updateProceduralSeedBox();
    this.updateManagerButton();
    syncTutorialEntries(document, this.isTutorialOffered());
  }

  /** True while the tutorial pack is listed (it follows Playtest mode until it goes public). */
  private isTutorialOffered(): boolean {
    return isTutorialVisible(ConfigRegistry.getAllPacks().filter((p) => p.levels.length > 0));
  }

  /** Switches to the tutorial and starts its first unsolved room (room 1 when all are solved). */
  private startTutorial(): void {
    if (!this.isTutorialOffered()) return;
    this.closeModal(MODAL_IDS.HELP);
    this.closeModal(MODAL_IDS.ONBOARDING);
    this.closeModal(MODAL_IDS.TUTORIAL_NOTICE);
    this.setDrawerOpen(false);
    this.switchMode('play');
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.TUTORIAL);
    this.refreshPackSelector();
    this.editorInstance?.refreshContext();
    this.startLevelByIndex(firstUnsolvedIndex(ConfigRegistry.getLevels(), this.highScores));
  }

  /** Leaves the finished tutorial for the Epoxy campaign. */
  private playEpoxyFromTutorial(): void {
    this.switchMode('play');
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.CAMPAIGN);
    this.refreshPackSelector();
    this.editorInstance?.refreshContext();
    this.startLevelByIndex(this.savedLevelIndex() ?? 0);
  }

  /** The Levels dialog button reads "Manage this pack" while the pack being played is one the player can edit. */
  private updateManagerButton(): void {
    const labelKey = ConfigRegistry.isEditablePack(ConfigRegistry.getActivePackId())
      ? 'app.packs.manager.open_current_btn.action'
      : 'app.packs.manager.open_btn.action';
    setText(byId('btn-open-pack-manager'), t(labelKey));
  }

  /** Switches to a pack from any pack select, keeps the others in step and closes the drawer. */
  private choosePack(packId: string): void {
    ConfigRegistry.setActivePackId(packId);
    for (const select of this.packSelects()) {
      select.value = packId;
    }
    this.updateProceduralSeedBox();
    this.updateManagerButton();
    this.editorInstance?.refreshContext();
    // Resume where the player left this pack; a pack never played starts at level 1.
    this.startLevelByIndex(this.savedLevelIndex() ?? 0);
    this.setDrawerOpen(false);
  }

  /** Ids of the buttons that start an import; they are marked disabled while one runs. */
  private static readonly IMPORT_BUTTON_IDS = ['btn-drawer-import', 'packs-import-btn', 'btn-import-folder'] as const;
  /** Number of questions opened when the running import started: a dialog opened after it belongs to that import. */
  private importDialogSerial = 0;

  /** One import at a time; the buttons that start one say so while it runs (the live region of "My packs" stays readable). */
  private readonly importGuard = createImportGuard((busy) => {
    if (busy) this.importDialogSerial = choiceDialogSerial();
    for (const id of EpoxyApplication.IMPORT_BUTTON_IDS) {
      if (busy) byId(id)?.setAttribute('aria-disabled', 'true');
      else byId(id)?.removeAttribute('aria-disabled');
    }
  });

  /** Entry point of every import; the flow itself lives in the pack import module. `folder`: the files come from a folder. */
  private handleImportedFiles(files: readonly ImportFileLike[], folder = false): Promise<void> {
    return this.guardedImport(() => this.runImport(files, folder));
  }

  /** Runs an import unless one is in progress; a refused one is told where the player looks, never started in parallel. */
  private async guardedImport(task: () => Promise<void>): Promise<void> {
    await this.importGuard.run(task, () => {
      const message = t('app.packs.import_in_progress.label');
      // An open dialog of the running import must stay: a second dialog would replace it. Its note line says the refusal.
      if (!noteInOpenChoice(message, this.importDialogSerial)) this.notifyFromPackManager(message);
    });
  }

  /** A drop: a dropped folder is walked for its files, then imported like a folder pick. */
  private handleDroppedData(dropped: Promise<{ files: ImportFileLike[]; folder: boolean }>): Promise<void> {
    return this.guardedImport(async () => {
      try {
        const { files, folder } = await dropped;
        if (files.length > 0) await this.runImport(files, folder);
        else if (folder) await this.showImportFailure(noRecognizedFilesMessage());
      } catch (err) {
        this.clearTransientStatus();
        await this.showImportFailure(
          err instanceof DroppedFolderTooLargeError
            ? t('app.packs.import_folder_too_many.label', { max: err.max })
            : this.importErrorMessage()
        );
      }
    });
  }

  private runImport(files: readonly ImportFileLike[], folder: boolean): Promise<void> {
    // The message of an earlier import must not outlive the start of this one.
    this.clearTransientStatus();
    this.updateHUD();
    this.packManager.clearMessage();
    return runPackImport(
      {
        showStatus: (message) => this.showImportFailure(message),
        finishPackImport: (packName, levels, skippedCount, skippedKey, metadata, ignoredFiles) =>
          this.finishPackImport(packName, levels, skippedCount, skippedKey, metadata, ignoredFiles),
        tryImportPackFile: (...args) => this.packFlows.tryImportPackFile(...args)
      },
      files,
      { folder }
    );
  }

  /** A failed import is told in a dialog the player closes: a toast is gone in seconds and hides behind the pack manager. */
  private showImportFailure(message: string): Promise<void> {
    return choiceDialog(importFailureRequest(message)).then(() => undefined);
  }

  /** A message raised from the pack manager shows in its window while it is open, else as a toast. */
  private notifyFromPackManager(message: string): void {
    if (importFeedbackChannel(this.packManager.isOpen()) === 'window') this.packManager.showMessage(message);
    else this.showTransientStatus(message);
  }

  /** Registers an imported pack, opens its first level and announces the result. */
  private async finishPackImport(
    packName: string,
    levels: CompiledLevel[],
    skippedCount: number,
    skippedKey: string,
    metadata?: PackMetadata,
    ignoredFiles = 0
  ): Promise<LevelPack> {
    const { pack, persisted } = await ConfigRegistry.registerImportedPack(packName, levels, metadata ? { metadata } : {});
    this.announceImportedPack(pack, persisted, skippedCount, skippedKey, ignoredFiles);
    return pack;
  }

  /** Opens the first level of a pack that was just registered and announces the result. */
  private announceImportedPack(pack: LevelPack, persisted: boolean, skippedCount: number, skippedKey: string, ignoredFiles = 0): void {
    this.refreshPackSelector();
    this.editorInstance?.refreshContext();
    this.switchMode('play');
    try {
      this.startLevelByIndex(0, false);
    } catch (error) {
      // The pack is registered: a first level that failed to open is not an unreadable file.
      this.reportUnexpectedError('start', error);
      const started = importStartOutcome(() => timedSourceOf(this.engine.getLevel()), ConfigRegistry.getLevels()[this.currentLevelIndex]) === 'started';
      try {
        this.updateHUD();
      } catch {
        // The HUD may be what failed.
      }
      if (!started) {
        this.notifyFromPackManager(t('app.packs.imported_start_failed.label', { name: pack.name }));
        this.packManager.refresh(pack.id);
        return;
      }
    }
    const importedKey = skippedCount > 0 ? skippedKey : 'app.packs.imported_toast.label';
    this.notifyFromPackManager(
      combineStatusMessages(
        persisted
          ? t(importedKey, { name: pack.name, count: pack.levels.length, skipped: skippedCount })
          : t('app.packs.imported_session_only_toast.label', { name: pack.name }),
        ignoredFiles > 0 ? t('app.packs.imported_ignored_files.label', { count: ignoredFiles }) : null,
        this.objectiveMessage()
      )
    );
    this.packManager.refresh(pack.id);
  }

  /** Import failure in player terms, followed by the accepted file types. */
  private importErrorMessage(): string {
    return packImportErrorMessage();
  }

  /** Objective of the level on screen, or null when it needs no announcement. */
  private objectiveMessage(): string | null {
    const key = objectiveMessageKey(this.engine.getLevel().winRule);
    return key && shouldAnnounceObjective(this.engine.getLevel().winRule) ? t(key) : null;
  }

  /**
   * The configs the page loaded, for the generator worker. The campaign
   * blueprints and chapters are left out (the generator never reads them); the merged piece
   * legend stands in for the levels legend.
   */
  private captureConfigBundle(): ConfigBundle {
    return captureConfigBundleFromRegistry();
  }

  /** True while the endless run is the pack being played. */
  private isEndlessActive(): boolean {
    return this.endlessFlow.isEndlessActive();
  }

  /** Cancels any pending endless level prefetch or waiting state. */
  private cancelEndlessPrefetch(): void {
    this.endlessFlow.cancelEndlessPrefetch();
  }

  /** Opens the endless dialog. */
  private openProceduralModal(): void {
    this.endlessFlow.openProceduralModal();
  }

  /** Requests the level after the last built one, once the player stands on that last level. */
  private prefetchNextEndlessLevel(): void {
    this.endlessFlow.prefetchNextEndlessLevel();
  }

  /** The player reached the end of what is built: wait for the prefetched level. */
  private waitForNextEndlessLevel(): void {
    this.endlessFlow.waitForNextEndlessLevel();
  }

  /** Keeps the resume point of the endless run. */
  private noteEndlessLevelReached(level: CompiledLevel): void {
    this.endlessFlow.noteEndlessLevelReached(level);
  }

  /** Shows the seed and its copy button only while the procedural pack is the active one. */
  private updateProceduralSeedBox(): void {
    this.endlessFlow.updateProceduralSeedBox();
  }

  private exportActivePack(): void {
    this.exportPackAsCcl(ConfigRegistry.getLevels(), ConfigRegistry.getActivePackId());
  }

  private exportPackAsCcl(levels: CompiledLevel[], fileBase: string): void {
    const encoded = DatCodec.encodeLevelsWithReport(levels);
    if (encoded.levelCount > 0) {
      downloadBytes(encoded.bytes, `${fileBase}.ccl`);
    }
    const refusedIds = new Set(encoded.refused.map((refusal) => refusal.levelId));
    const notices = [lossyExportNotice(encoded), encoded.levelCount > 0 ? packDatLinkCapNotice(levels, refusedIds) : null].filter(
      (notice): notice is string => notice !== null
    );
    if (notices.length > 0) this.showTransientStatus(notices.join(EXPORT_NOTICE_SEPARATOR));
  }

  private isRemovablePackId(packId: string): boolean {
    const pack = ConfigRegistry.getAllPacks().find((p) => p.id === packId);
    return pack !== undefined && isRemovablePack(pack);
  }

  private async deleteAllImportedPacks(): Promise<void> {
    const ids = removablePackIds(ConfigRegistry.getAllPacks());
    if (ids.length === 0) return;
    const confirmed = await confirmDialog({
      title: t('app.confirm.title.label'),
      message: t('app.packs.delete_all_confirm.label', { count: ids.length }),
      confirmLabel: t('app.confirm.delete.action'),
      cancelLabel: t('app.confirm.cancel.action')
    });
    if (!confirmed) return;

    // deleteImportedPack falls back to the campaign pack when it removes the active one.
    const activeRemoved = ids.includes(ConfigRegistry.getActivePackId());
    const results: PackOperationResult[] = [];
    for (const id of ids) {
      results.push(await ConfigRegistry.deleteImportedPack(id));
    }
    this.refreshPackSelector();
    this.editorInstance?.refreshContext();
    if (activeRemoved) this.startLevelByIndex(0);
    this.populateScoresTable();
    const toastKey = deletionToastKey(results, 'app.packs.delete_all_done.label');
    // Asked from "My packs": on a failure the window, not a toast behind it, has to say so.
    this.notifyFromPackManager(t(toastKey, { count: ids.length }));
  }

  private async deleteActivePack(): Promise<void> {
    const activeId = ConfigRegistry.getActivePackId();
    if (!this.isRemovablePackId(activeId)) return;
    const pack = ConfigRegistry.getAllPacks().find((p) => p.id === activeId);
    const name = pack ? this.getPackDisplayName(pack) : activeId;
    const confirmed = await confirmDialog({
      title: t('app.confirm.title.label'),
      message: t('app.packs.delete_confirm.label', { name }),
      confirmLabel: t('app.confirm.delete.action'),
      cancelLabel: t('app.confirm.cancel.action')
    });
    if (!confirmed) return;

    const result = await ConfigRegistry.deleteImportedPack(activeId);
    this.refreshPackSelector();
    this.editorInstance?.refreshContext();
    this.startLevelByIndex(0);
    this.populateScoresTable();
    // Silent on success, as before: only a deletion that failed or was not stored is reported.
    const toastKey = deletionToastKey([result], '');
    if (toastKey !== '') this.showTransientStatus(t(toastKey));
  }

  // ---------------------------------------------------------------------------
  // Status, haptics, input helpers
  // ---------------------------------------------------------------------------

  /** Drops the message on screen and its timer, so that it does not outlive what it was about. */
  private clearTransientStatus(): void {
    if (this.customStatusTimeout !== null) clearTimeout(this.customStatusTimeout);
    this.customStatusTimeout = null;
    this.customStatusMessage = null;
  }

  /** `reannounce`: a message that may equal the one on screen is read again by a screen reader (see emptyForReannounce). */
  private showTransientStatus(message: string, reannounce = false): void {
    presentStatus(
      byId('status-toast'),
      message,
      reannounce,
      {
        show: () => {
          this.customStatusMessage = message;
          if (this.customStatusTimeout !== null) clearTimeout(this.customStatusTimeout);
          this.customStatusTimeout = window.setTimeout(() => {
            this.customStatusMessage = null;
            this.updateHUD();
          }, TOAST_DURATION_MS);
          this.updateHUD();
        },
        // The message is out of the way for the gap, so that no update of the HUD puts it back before the toast was read as empty.
        hold: () => {
          this.customStatusMessage = null;
        }
      },
      (task, delayMs) => void window.setTimeout(task, delayMs)
    );
  }

  /** Records a failed save; the notice shows after the current tick so it merges with the toasts posted in it. */
  private noteStorageFailure(): void {
    this.storageNotice.noteFailure();
    queueMicrotask(() => this.flushStorageNotice());
  }

  private flushStorageNotice(): void {
    if (!this.storageNotice.take(isDialogOpen())) return;
    this.showTransientStatus(
      combineStatusMessages(this.customStatusMessage, t('hud.messages.storage_unavailable.label'))
    );
  }

  private triggerHaptic(): void {
    if (!this.hapticsEnabled) return;
    const pulseMs = ConfigRegistry.getGame().touch?.hapticPulseMs ?? TOUCH_DEFAULTS.hapticPulseMs;
    if (pulseMs > 0 && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pulseMs);
      } catch {
        // Ignore vibration permission restrictions
      }
    }
  }

  /** True when the level lets the player turn without stepping and the engine can do it. */
  private turnsInPlace(): boolean {
    return Boolean(this.engine.turnPlayer) && featuresFor(this.engine.getLevel()).turnInPlace;
  }

  /**
   * Tells the engine what is held for this tick. An engine that reads every held key gets the keyboard set (most recent first)
   * when the keyboard owns the hold, else the single held direction; any other engine gets the single direction as before.
   */
  private holdDirectionsForTick(): void {
    const replaying = this.replayActive();
    const single = replaying ? null : (this.heldDirection ?? this.gamepadDirection);
    if (this.engine.holdPlayerDirections) {
      this.engine.holdPlayerDirections(heldSetForTick(this.heldKeys.directions(), this.touchKeySteer.holdFor(this.heldDirection), this.gamepadKeys, replaying));
      return;
    }
    this.engine.holdPlayerDirection?.(single);
  }

  /** Starts a held move from any input source (keys, d-pad, swipe). */
  private beginHeldMove(dir: Direction, fromKeyboard = false): void {
    if (!this.admitPress()) return;
    this.touchKeySteer.forgetKeys();
    if (this.aimMode.isOn() && this.turnsInPlace()) {
      this.heldDirection = null;
      this.aimMode.noteAimed(dir);
      this.engine.turnPlayer?.(dir);
      return;
    }
    this.heldDirection = dir;
    this.sendHeldMove(dir, fromKeyboard);
  }

  /**
   * The front of every press that starts a held move, whatever the input (keys, d-pad, swipe, joystick, one key or two): any
   * press takes the game back from a Tile World solution (the banner says so; it is not a move), and any other press cancels
   * the tapped walk. False when the press ends here.
   */
  private admitPress(): boolean {
    // Any press, from the keys, the d-pad, the joystick or a swipe, takes the game back from a recorded game of any kind.
    const goesOn = admitPressOrStopReplay(
      () => this.replayActive(),
      () => {
        this.stopAutoMoveAndReplay();
        this.updateHUD();
      }
    );
    if (!goesOn) return false;
    this.clearAutoMove();
    return true;
  }

  /** Sends the move: the whole keyboard set when the engine takes it, otherwise the touch diagonal or the single direction as ever. */
  private sendHeldMove(dir: Direction, keyboardOwns: boolean): void {
    const dirs = this.heldKeys.directions();
    if (keyboardOwns && dirs.length > 0 && supportsHeldMove(this.engine)) {
      this.engine.attemptPlayerMoveHeld(dirs);
      return;
    }
    const touch = this.touchKeySteer.holdFor(this.heldDirection);
    if (Array.isArray(touch) && supportsHeldMove(this.engine)) {
      this.engine.attemptPlayerMoveHeld(touch);
      return;
    }
    this.engine.attemptPlayerMove(dir);
  }

  /** What stands between the joystick's keys and the engine right now (TouchKeySteer reads it at each change). */
  private touchGate(): TouchGate {
    return {
      pairs: this.touchReadsKeyPairs(),
      takeover: this.twsRun.player() !== null,
      replaying: this.replayActive(),
      aiming: this.aimMode.isOn() && this.turnsInPlace()
    };
  }

  /** True when the engine on screen reads two held keys (the joystick then reports keys, not one direction). */
  private touchReadsKeyPairs(): boolean {
    return this.engine.readsHeldKeyPairs?.() === true;
  }

  /** The joystick's keys changed on a gesture that reads pairs: TouchKeySteer decides, the page executes. */
  private steerWithTouchKeys(now: Direction[]): void {
    this.executeTouchAction(this.touchKeySteer.update(now, this.touchGate()));
  }

  private executeTouchAction(action: TouchAction): void {
    switch (action.kind) {
      case 'single':
        this.beginHeldMove(action.dir);
        return;
      case 'press':
        // Same front as the single press (admitPress), so a pair press never reaches the engine while a solution plays.
        if (!this.admitPress()) return;
        this.heldDirection = action.keys[0];
        if (supportsHeldMove(this.engine)) this.engine.attemptPlayerMoveHeld(action.keys);
        return;
      case 'hold':
        this.heldDirection = action.keys[0];
        return;
      case 'release':
        this.heldDirection = null;
        this.aimMode.release();
        return;
      case 'none':
        return;
    }
  }

  /** Forgets every held key; the held direction goes with them only when a key set it. */
  private clearHeldKeys(): void {
    if (this.heldKeys.current() === null) return;
    this.heldKeys.clear();
    this.heldDirection = null;
  }

  /** A move key went down: tracks it (auto-repeat of a held key is ignored) and starts the move. */
  private pressMoveKey(e: KeyboardEvent, dir: Direction): void {
    if (e.repeat && this.heldKeys.has(e.code)) return;
    // Aiming turns in place without walking: the key must not join the held set.
    const aiming = this.aimMode.isOn() && this.turnsInPlace();
    if (!aiming) this.heldKeys.press(e.code, dir, e.repeat);
    this.beginHeldMove(dir, true);
  }

  /** Click or tap on the board: stop a replay, or plan a path to the tile. */
  private handleBoardPointer(clientX: number, clientY: number, inspect: boolean): void {
    if (this.replayActive()) {
      this.stopAutoMoveAndReplay();
      this.updateHUD();
      return;
    }
    if (!this.engine.getPlayer().alive || this.engine.isLevelCompleted() || this.engine.isPaused()) {
      return;
    }
    const gridPt = this.renderer.screenToGrid(this.gameCanvas, clientX, clientY);
    if (!gridPt) return;
    if (inspect) this.touchInspect.inspect(gridPt);
    const engine = this.pathEngine();
    // A run that started from a Tile World solution has its own seed: the path search copies the game with the default one.
    if (!engine || !featuresFor(engine.getLevel()).tapToPath || !this.twsRun.walkAidsAllowed()) return;
    const result = Pathfinder.findPath(engine, gridPt.x, gridPt.y);
    // The one walk that may step aside: the player tapped its goal.
    this.walk.begin(result.moves, result.points, true);
    this.renderer.setPlannedPath(this.walk.points);
  }

  private bindTouchGestures(): void {
    const touchCfg = { ...TOUCH_DEFAULTS, ...ConfigRegistry.getGame().touch };
    const swipeDeadzone = touchCfg.swipeDeadzonePx;
    const tapMaxDist = touchCfg.tapMaxDistancePx;
    const tapMaxDuration = touchCfg.tapMaxDurationMs;
    const anchorTrail = swipeDeadzone * SWIPE_ANCHOR_FOLLOW_RATIO;

    let anchorX = 0;
    let anchorY = 0;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let maxDisplacement = 0;
    // Set by a second finger, cleared by the next single one: the finger left down after a pinch must not walk.
    let pinched = false;

    this.gameCanvas.addEventListener(
      'touchstart',
      (e) => {
        if (this.activeMode !== 'play' || this.floatingActive) return;
        if (e.touches.length >= 2) {
          e.preventDefault();
          pinched = true;
          this.heldDirection = null;
          maxDisplacement = MULTI_TOUCH_SUPPRESSES_TAP;
          return;
        }
        if (e.touches.length === 1) {
          pinched = false;
          const t0 = e.touches[0];
          anchorX = t0.clientX;
          anchorY = t0.clientY;
          startX = t0.clientX;
          startY = t0.clientY;
          startTime = Date.now();
          maxDisplacement = 0;
        }
      },
      { passive: false }
    );

    this.gameCanvas.addEventListener(
      'touchmove',
      (e) => {
        if (this.activeMode !== 'play' || this.floatingActive) return;
        e.preventDefault();

        if (pinched || e.touches.length >= 2) {
          this.heldDirection = null;
          return;
        }

        if (e.touches.length === 1) {
          const t0 = e.touches[0];
          const totalDist = Math.hypot(t0.clientX - startX, t0.clientY - startY);
          if (totalDist > maxDisplacement) {
            maxDisplacement = totalDist;
          }

          const dx = t0.clientX - anchorX;
          const dy = t0.clientY - anchorY;
          if (Math.hypot(dx, dy) >= swipeDeadzone) {
            const dir: Direction =
              Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'E' : 'W') : dy > 0 ? 'S' : 'N';
            this.clearAutoMove();
            if (this.aimMode.currentDirection(this.heldDirection) !== dir) {
              this.triggerHaptic();
              this.beginHeldMove(dir);
            }
            // Follow finger so turning 90 or 180 degrees mid-drag responds immediately
            anchorX = t0.clientX - Math.sign(dx) * anchorTrail;
            anchorY = t0.clientY - Math.sign(dy) * anchorTrail;
          }
        }
      },
      { passive: false }
    );

    const endTouch = (e: TouchEvent): void => {
      // The floating joystick owns the board touches (it also plans the path on a tap).
      if (this.activeMode !== 'play' || this.floatingActive) return;
      if (e.touches.length === 0) {
        this.heldDirection = null;
        this.aimMode.release();

        const duration = Date.now() - startTime;
        const changed = e.changedTouches[0];
        if (changed && maxDisplacement <= tapMaxDist && duration <= tapMaxDuration) {
          e.preventDefault();
          this.handleBoardPointer(changed.clientX, changed.clientY, true);
        }
      }
    };

    this.gameCanvas.addEventListener('touchend', endTouch, { passive: false });
    this.gameCanvas.addEventListener('touchcancel', endTouch, { passive: false });
  }

  private bindDragAndDrop(): void {
    const dropOverlay = byId('drop-overlay');

    window.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropOverlay?.classList.remove('hidden');
    });

    window.addEventListener('dragleave', (e) => {
      if (e.relatedTarget === null) {
        dropOverlay?.classList.add('hidden');
      }
    });

    window.addEventListener('drop', (e) => {
      e.preventDefault();
      dropOverlay?.classList.add('hidden');
      const data = e.dataTransfer;
      // A drag of text or a link holds no file: nothing to import, so no busy message either.
      if (!data || (data.files.length === 0 && !Array.from(data.items ?? []).some((item) => item.kind === 'file'))) return;
      // The entries are read before anything is awaited: the browser empties the drop data once this handler returns.
      const dropped = collectDroppedFiles(data, ConfigRegistry.getGame().import.zip.maxEntries);
      void this.handleDroppedData(dropped);
    });
  }

  /**
   * An engine that tells presses from holds gets a press when the pad turns
   * to a new direction and the hold through runGameTick; any other engine is
   * sent the direction every tick, as it always was.
   */
  private steerWithGamepad(direction: Direction | null): void {
    // A pad direction takes the move from a tapped CCLP path, as a key does; the other engines keep their behaviour.
    if (padCancelsWalk(this.engine, direction)) this.clearAutoMove();
    if (this.engine.holdPlayerDirection) {
      // Keys held on the keyboard own the cadence: the pad does not take the move from them.
      if (direction !== null && direction !== this.gamepadDirection && this.heldKeys.current() === null) this.engine.attemptPlayerMove(direction);
      this.gamepadDirection = direction;
    } else if (direction !== null) {
      this.engine.attemptPlayerMove(direction);
    }
    this.gamepadKeys = direction !== null ? [direction] : [];
  }

  /**
   * The pad on an engine that reads two held keys: its keys go to the engine exactly as the same keys held on the keyboard
   * would (padSteer decides what is sent and when). The keyboard, or a touch hold, wins: no second move in the same tick.
   */
  private steerWithGamepadKeys(keys: Direction[], added: boolean): void {
    if (padKeysCancelWalk(this.engine, keys)) this.clearAutoMove();
    const steer = padSteer({
      keys,
      added,
      keyboardDown: this.heldKeys.current() !== null || this.heldDirection !== null,
      engineKind: this.engine.holdPlayerDirection ? 'hold' : 'resend'
    });
    if (steer.press) this.sendPadKeys(steer.press);
    this.gamepadDirection = keys[0] ?? null;
    this.gamepadKeys = steer.hold;
  }

  /** A replay owns the engine: the pad forgets what it held, so nothing it held steers when the replay ends. */
  private forgetPadKeys(): void {
    this.gamepadDirection = null;
    this.gamepadKeys = [];
    this.stickKeys = [];
    this.padKeyOrder.clear();
  }

  private sendPadKeys(keys: readonly Direction[]): void {
    if (supportsHeldMove(this.engine)) this.engine.attemptPlayerMoveHeld(keys);
    else this.engine.attemptPlayerMove(keys[0]);
  }

  /** Records the held buttons without acting, so a hold across a dialog close is not a new press. */
  private refreshGamepadSnapshot(): void {
    if (typeof navigator.getGamepads !== 'function') return;
    const pad = navigator.getGamepads()[GAMEPAD_INDEX];
    if (pad) this.prevGamepadButtons = pad.buttons.map((b) => b.pressed);
  }

  private pollGamepad(): void {
    if (typeof navigator.getGamepads !== 'function') return;
    const pad = navigator.getGamepads()[GAMEPAD_INDEX];
    if (!pad) {
      this.forgetPadKeys();
      return;
    }

    const pressed = (idx: number): boolean => Boolean(pad.buttons[idx]?.pressed);
    const justPressed = (idx: number): boolean => pressed(idx) && !this.prevGamepadButtons[idx];

    // Any button shows the card that is waiting, and does nothing else.
    if (this.winReveal.pending && pad.buttons.some((_, idx) => justPressed(idx))) {
      this.winReveal.revealNow();
      this.prevGamepadButtons = pad.buttons.map((b) => b.pressed);
      return;
    }

    const config = gamepadConfigFrom(ConfigRegistry.getGame().gamepad);
    const replaying = this.replayActive();
    if (replaying) {
      // A replay owns the engine on every engine kind: the pad steers nothing (B and START below still work).
      this.forgetPadKeys();
    } else if (this.engine.readsHeldKeyPairs?.() === true) {
      const read = padKeys(pad, this.stickKeys, config);
      this.stickKeys = read.stick;
      const { keys, added } = this.padKeyOrder.update(read.keys);
      this.steerWithGamepadKeys(keys, added);
    } else {
      this.stickKeys = [];
      this.padKeyOrder.clear();
      this.steerWithGamepad(singlePadDirection(pad, config, replaying));
    }

    if (justPressed(GAMEPAD_BUTTONS.B)) {
      this.undoMove();
    }
    if (justPressed(GAMEPAD_BUTTONS.START)) {
      this.togglePauseIfPlaying();
    }

    this.prevGamepadButtons = pad.buttons.map((b) => b.pressed);
  }

  // ---------------------------------------------------------------------------
  // Level flow, replay, auto move
  // ---------------------------------------------------------------------------

  private clearAutoMove(): void {
    this.walk.clear();
    this.renderer.setPlannedPath([]);
    this.renderer.setObjectivePoint(null);
  }

  private stopAutoMoveAndReplay(): void {
    this.clearAutoMove();
    this.pendingSwap.cancel();
    this.replayRun.stop();
    this.twsRun.stopReplay();
  }

  /** Loads a level into the engine its ruleset asks for; the run it starts is an ordinary one. */
  private loadPlayLevel(level: CompiledLevel): void {
    this.pendingSwap.cancel();
    this.loadRun(level, null);
  }

  /**
   * The object of a level to load for play: the stored level, or its copy without time limit when the setting is off or the
   * replay to play was recorded that way. The endless run always keeps its limit, and a test play is loaded as it is.
   */
  private levelToPlay(level: CompiledLevel, untimedReplay = false): CompiledLevel {
    if (level === this.testPlayLevel) return level;
    const source = timedSourceOf(level);
    if (this.isEndlessActive() || this.playedPackId === BUILTIN_PACK_IDS.PROCEDURAL) return source;
    return !this.timeLimit.enabled || untimedReplay ? untimedCopyOf(source) : source;
  }

  /**
   * The load itself. With a Tile World `solution` the level loads with that record's stepping, seed and force floor start
   * and the replay starts; any other load makes the run an ordinary one again.
   */
  private loadRun(level: CompiledLevel, solution: TwsReplayPlayer | null): boolean {
    const engine = this.engineSelector.forLevel(level);
    const started = solution !== null && isTwsLoadTarget(engine);
    this.replayScore.beforeLoad(engine, level.id);
    if (solution !== null && isTwsLoadTarget(engine)) {
      solution.load(engine, level);
      // The total from before the replay: the load has just taken the points of a won level back.
      this.twsRun.begin(solution, this.replayScore.shownTotal());
    } else {
      engine.loadLevel(level);
      this.twsRun.clear();
    }
    this.replayScore.loaded(level.id);
    this.runTainted = false;
    this.guardedGameTick.reset();
    this.forgetWalkAids();
    this.touchInspect.flush();
    // The private copy of the monster watch is built at the load, where a level takes its time anyway.
    if (this.cclpEngine() && featuresFor(level).tapToPath && this.twsRun.walkAidsAllowed()) this.walkForecast.follow(this.engine);
    this.aimMode.set(false);
    this.clearHeldKeys();
    // A stick still held from the last level does not walk the first tick of this one.
    this.padKeyOrder.requireRelease();
    this.stickKeys = [];
    // Same for a joystick still under the thumb (the keys it reported belong to the last level).
    this.touchKeySteer.requireRelease();
    this.syncSokobanSkinControl(level.winRule);
    this.ensurePaintedArt();
    this.syncCc2Banner(level);
    return started;
  }

  /** Shows the banner of a level imported from CC2 that holds mechanics Epoxy does not play; hides it for any other. */
  private syncCc2Banner(level: CompiledLevel): void {
    const banner = byId('cc2-banner');
    if (!banner) return;
    const text = cc2PlayBannerText(level) ?? '';
    // Rewriting the same text would make the status region announce it again on a restart.
    if (banner.textContent !== text) banner.textContent = text;
    if (banner.title !== text) banner.title = text;
    banner.classList.remove('expanded');
    banner.setAttribute('aria-expanded', 'false');
    banner.classList.toggle('hidden', text === '');
  }

  /**
   * The skin only changes Sokoban levels: the toggle is hidden elsewhere (display none, so it
   * leaves the tab order). The stored preference is kept and shown again when it applies.
   */
  private syncSokobanSkinControl(winRule: WinRule | undefined): void {
    const skinBtn = byId<HTMLButtonElement>('btn-sokoban-skin-toggle');
    if (!skinBtn) return;
    // The painted art has crates of its own, so the image skin has no say there.
    const applicable = isSokobanSkinApplicable(winRule) && !this.renderer.isRasterArtActive();
    skinBtn.classList.toggle('hidden', !applicable);
    setToggleState(skinBtn, this.renderer.isSokobanSkinEnabled());
  }

  /**
   * The Epoxy engine while it plays the level on screen. The play aids that
   * search the level (paths, objectives, block puzzles) are built on it and
   * stay off under other rulesets.
   */
  private epoxyEngine(): GameEngine | null {
    return this.engine instanceof GameEngine ? this.engine : null;
  }

  private cclpEngine(): CclpEngine | null {
    return this.engine instanceof CclpEngine ? this.engine : null;
  }

  /** The running level as the path and objective searches read it: the Epoxy engine itself or the CCLP view; null otherwise. */
  private pathEngine(): PathEngine | null {
    return pathEngineOf(this.engine);
  }

  /**
   * Next goal to show, when the level's ruleset has the objective marker: the first goal a tapped path reaches now, else the
   * goal the search sees beyond what the path refuses (reachable false). The HUD asks every tick, so the answer is kept for
   * the level object (the editor's test play reuses a level id), Chip's cell, the chips left, his keys and boots, and the
   * second; load, restart, undo and replay forget it (forgetWalkAids).
   */
  private nextObjective(): MarkedObjective | null {
    const engine = this.pathEngine();
    if (!engine || !featuresFor(engine.getLevel()).objectiveMarker || !this.twsRun.walkAidsAllowed()) return null;
    return this.objectiveMarker.get(engine, this.engine.getTick(), ConfigRegistry.getGame().timing.ticksPerSecond);
  }

  /**
   * The game on screen was loaded again, undone or replayed: what the walk aids kept about it is no longer true. The
   * monster watch sets its private copy to the game again, and the objective marker is asked again.
   */
  private forgetWalkAids(): void {
    this.walkForecast.reset();
    this.walk.clear();
    this.objectiveMarker.forget();
  }

  /** Single entry point for every restart control. */
  private restartLevel(): void {
    this.playtest.restarted();
    this.stopAutoMoveAndReplay();
    this.heldDirection = null;
    this.lastWarnedSecond = NO_WARNED_SECOND;
    this.loadPlayLevel(this.levelToPlay(this.engine.getLevel()));
    // A won level played again is the level of the run again.
    if (!this.isTestPlaying()) this.noteEndlessLevelReached(this.engine.getLevel());
    // The restart took the points of a won level back, so the slot goes back to this level too.
    if (!this.isTestPlaying() && !this.isEndlessActive() && isActivePackLevel(this.levelOnScreen(this.engine.getLevel()))) {
      this.saveProgress();
    }
    this.updateHUD();
  }

  /** Single entry point for every undo control. */
  private undoMove(): void {
    this.stopAutoMoveAndReplay();
    if (this.engine.undo()) this.playtest.undone();
    this.forgetWalkAids();
    this.updateHUD();
  }

  /** `untimed`: the moves were recorded on the level without its time limit, so they play on it that way. */
  private startReplay(moves: TimedMove[], source: Exclude<WinSource, 'player'> = 'record', untimed = false): void {
    if (!moves || moves.length === 0) return;
    this.playtest.replayStarting();
    this.stopAutoMoveAndReplay();
    this.forgetWalkAids();
    this.replaySource = source;
    const level = this.levelToPlay(this.engine.getLevel(), untimed);
    this.replayScore.begin(this.engine, level.id, () => this.loadPlayLevel(level));
    this.replayRun.start(moves);
    this.updateHUD();
  }

  /** `keepLinks`: run only the hint part when the mechanism links already show (the pause card). */
  private triggerObjectiveAndLinks(): void {
    if (this.playBlockHint()) {
      this.playtest.hintUsed();
      return;
    }
    // Every press shows the hint: it is no switch, and it fades by itself (see HintLinks).
    this.hintLinks.press();
    this.playtest.hintUsed();
    const target = this.nextObjective();
    this.renderer.setObjectivePoint(target?.point ?? null);
    if (target) {
      const key = target.reachable ? 'hud.messages.objective_found.label' : 'hud.messages.objective_unreachable.label';
      this.showTransientStatus(t(key, { name: objectiveCellName(this.engine, target.point) }), true);
    } else if (featuresFor(this.engine.getLevel()).objectiveMarker) {
      // The level has goals to point at and none is left from here.
      this.showTransientStatus(t('hud.messages.objective_none.label'), true);
    }
  }

  /** The solution the level on screen can replay, or null: the one check every solution control shares. */
  private playableSolution(): TimedMove[] | null {
    const level = this.engine.getLevel();
    return featuresFor(level).solutionReplay ? timedSolution(level) : null;
  }

  /** True while a replay owns the engine: the stored solution playing, or a Tile World solution playing. */
  private replayActive(): boolean {
    return this.twsRun.replayActive(this.replayRun.isRunning);
  }

  /** The pack whose solution file the level on screen would play from, or null (a test play of an editor draft has none). */
  private twsPackId(): string | null {
    return this.isTestPlaying() ? null : this.playedPackId;
  }

  /** What the Solution button does on the level on screen. */
  private solutionControl(storedAvailable?: boolean): SolutionControl {
    const level = this.engine.getLevel();
    const packId = this.twsPackId();
    const tws = packId !== null && isTwsLevel(level);
    const file = tws ? TwsFiles.peek(packId) : undefined;
    const match = file?.kind === 'ready' ? matchTwsRecord(file.index, level) : null;
    return solutionControlState({ tws, storedAvailable: storedAvailable ?? hasStoredSolution(level), file, match, levelNumber: level.number });
  }

  /** Starts the read of the stored file of the pack the level on screen belongs to, the first time it is wanted. */
  private readTwsFileOnce(level: CompiledLevel): void {
    const packId = this.twsPackId();
    if (packId === null || !isTwsLevel(level) || TwsFiles.peek(packId) !== undefined) return;
    void TwsFiles.ensure(packId, ConfigRegistry.getGame().twsReplay);
  }

  /** After a tick: a Tile World replay ends on a death (no grace for a dead Chip) and on the end of its moves. */
  private checkTwsReplay(): void {
    const player = this.twsRun.player();
    if (player === null) return;
    const verdict = twsVerdict(player, {
      tick: this.engine.getTick(),
      alive: this.engine.getPlayer().alive,
      completed: this.engine.isLevelCompleted()
    });
    if (verdict === 'died') {
      this.twsRun.stopReplay();
      this.showTransientStatus(t('hud.messages.tws_died.label'));
    } else if (verdict === 'over') {
      this.twsRun.stopReplay();
      this.showTransientStatus(t('hud.messages.tws_not_reached.label'));
    }
  }

  /** The Solution button: what it does depends on the level (see solutionControlState). */
  private showSolution(): Promise<void> {
    return this.twsSolutionFlow.showSolution();
  }

  /** Reloads the level with the stepping, seed and force floor start of a Tile World record and plays its keys. */
  private startTwsReplay(player: TwsReplayPlayer): boolean {
    this.stopAutoMoveAndReplay();
    this.forgetWalkAids();
    let started = false;
    this.replayScore.begin(this.engine, this.engine.getLevel().id, () => {
      started = this.loadRun(this.levelToPlay(this.engine.getLevel()), player);
    });
    if (started) this.playtest.replayStarting();
    // No replay started: the load was an ordinary one.
    else this.replayScore.settle();
    this.updateHUD();
    return started;
  }

  /**
   * In a block puzzle, plays the next push of a solution from where the
   * player stands, walking there first. Returns false when no block puzzle
   * is open, so the usual objective help runs instead.
   */
  private playBlockHint(): boolean {
    const engine = this.epoxyEngine();
    if (!engine || !featuresFor(engine.getLevel()).blockHint) return false;
    if (this.replayActive() || !engine.getPlayer().alive) return false;
    if (BlockPuzzleSolver.isStuck(engine, requestedSearchBudget())) {
      this.showTransientStatus(t(stuckMessageKey(engine.getLevel().winRule)));
      return true;
    }
    const moves = BlockPuzzleSolver.hint(engine);
    if (!moves) return false;
    const player = engine.getPlayer();
    let x = player.x;
    let y = player.y;
    // The hint walk is not tapped: it never steps aside.
    this.walk.begin(
      moves,
      moves.map((dir) => {
        x += DIRECTION_VECTORS[dir].dx;
        y += DIRECTION_VECTORS[dir].dy;
        return { x, y };
      }),
      false
    );
    this.renderer.setPlannedPath(this.walk.points);
    this.showTransientStatus(t('hud.messages.block_hint.label'));
    return true;
  }

  private getMedalTierFor(timeRemaining: number, timeLimit: number): MedalTier | null {
    const timing = ConfigRegistry.getGame().timing;
    return getMedalTier(
      timeRemaining,
      timeLimit,
      timing.goldTimeRatio ?? TIMING_DEFAULTS.goldTimeRatio,
      timing.silverTimeRatio ?? TIMING_DEFAULTS.silverTimeRatio
    );
  }

  /**
   * Starts a level; `announce` is false when the level must not post its objective notice (a replay start, or a
   * silent recovery after a failed load that keeps the failure notice on screen).
   * `arrival` says how the player got here, which decides whether a chapter banner shows.
   */
  private startLevelByIndex(
    index: number,
    announce: boolean = true,
    arrival: ChapterArrival = 'other',
    direction: 1 | -1 = 1
  ): void {
    const levels = ConfigRegistry.getLevels();
    if (levels.length === 0) return;
    const previousIndex = this.currentLevelIndex;
    const previousPackId = this.playedPackId;
    this.playtest.levelLeaving(ConfigRegistry.getActivePackId());
    this.stopAutoMoveAndReplay();
    this.hintLinks.clear();
    // The message of the old level's goal goes with its hint; a silent start keeps the notice that is on screen.
    if (announce) this.clearTransientStatus();
    this.lastWarnedSecond = NO_WARNED_SECOND;
    this.testPlayLevel = null;
    this.playedPackId = ConfigRegistry.getActivePackId();
    if (this.isEndlessActive()) {
      this.endlessFlow.clearWaiting();
    } else {
      this.cancelEndlessPrefetch();
      this.endlessFlow.forgetSavedRun();
    }
    // An endless run has no wrap-around: it stops at its first built level and at its last.
    this.currentLevelIndex = this.isEndlessActive()
      ? Math.min(Math.max(index, 0), levels.length - 1)
      : ((index % levels.length) + levels.length) % levels.length;
    let announceLevel = announce;
    if (levels[this.currentLevelIndex].missingStart) {
      announceLevel = false; // the notice below must stay on screen
      // An imported level without a start is never entered: say why and go to the next one that can be played
      this.showTransientStatus(t('validator.issues.no_start.label'));
      const playable = nextPlayableLevelIndex(levels, this.currentLevelIndex, !this.isEndlessActive(), undefined, direction);
      if (playable === null) {
        this.currentLevelIndex = previousIndex;
        this.playedPackId = previousPackId;
        return;
      }
      this.currentLevelIndex = playable;
    }
    const requestedIndex = this.currentLevelIndex;
    const outcome = this.loadPlayableLevel(levels, !this.isEndlessActive(), direction);
    if (outcome !== 'loaded') {
      this.recoverFromFailedLoad(outcome === 'restored', previousIndex, previousPackId);
      return;
    }
    // The skip notice must stay on screen.
    if (this.currentLevelIndex !== requestedIndex) announceLevel = false;
    this.playtest.levelStarted(this.playedPackId);
    AudioManager.setEndlessTracks(this.isEndlessActive() ? ConfigRegistry.getGame().endlessUi.musicTrackIds ?? [] : null);
    AudioManager.onLevelLoaded(levels[this.currentLevelIndex].id);
    this.displaySelectors.showLevelTheme(levels[this.currentLevelIndex]);
    this.saveProgress();
    this.updateHUD();
    const objective = this.objectiveMessage();
    const chapterStart = this.chapterBannerFor(levels[this.currentLevelIndex], arrival);
    if (announceLevel && (objective || chapterStart)) this.showTransientStatus(combineStatusMessages(chapterStart, objective));
    this.noteEndlessLevelReached(levels[this.currentLevelIndex]);
    this.prefetchNextEndlessLevel();
  }

  /**
   * Loads the level at `currentLevelIndex`. A level that cannot load (malformed stored data) is logged, skipped with a
   * notice and left in storage; the next playable level that loads is entered instead. Returns false when no level of
   * the pack could be loaded: 'restored' when the level that was playing before is back in the engine, 'failed' when
   * there was none or it did not reload.
   */
  private loadPlayableLevel(levels: CompiledLevel[], wrap: boolean, direction: 1 | -1 = 1): 'loaded' | 'restored' | 'failed' {
    const failed = new Set<number>();
    let previous: CompiledLevel | null = null;
    try {
      previous = this.engine.getLevel();
    } catch {
      previous = null;
    }
    for (;;) {
      try {
        this.assertLevelCellsAreStrings(levels[this.currentLevelIndex]);
        this.loadPlayLevel(this.levelToPlay(levels[this.currentLevelIndex]));
        return 'loaded';
      } catch (error) {
        console.error(`Level ${levels[this.currentLevelIndex].id} could not be loaded`, error);
        failed.add(this.currentLevelIndex);
        this.showTransientStatus(t('hud.messages.level_load_failed.label'));
        const next = nextPlayableLevelIndex(levels, this.currentLevelIndex, wrap, failed, direction);
        if (next === null) {
          return this.restorePreviousLevel(previous) ? 'restored' : 'failed';
        }
        this.currentLevelIndex = next;
      }
    }
  }

  /** After every candidate failed, puts the level that was playing back so the active engine is consistent. */
  private restorePreviousLevel(previous: CompiledLevel | null | undefined): boolean {
    if (!previous) return false;
    try {
      this.loadPlayLevel(previous);
      return true;
    } catch (error) {
      console.error(`Level ${previous.id} could not be reloaded`, error);
      return false;
    }
  }

  /**
   * Stored levels keep a loose cell check, so a numeric cell loads without error and only breaks the renderer: it is
   * refused here, before the load, so the skip path runs.
   */
  private assertLevelCellsAreStrings(level: CompiledLevel): void {
    const height = level.terrain.length;
    const width = height > 0 ? level.terrain[0].length : 0;
    if (!isCellGrid(level.terrain, width, height, false) || !isCellGrid(level.items, width, height, true)) {
      throw new Error(`Level ${level.id} holds cells that are not strings`);
    }
  }

  /**
   * Every candidate level failed. When the level that was playing is back in the same pack, its position is restored;
   * otherwise the built-in campaign is entered at the saved campaign level (the first one without a save), so the
   * active engine, pack and level agree. The entry is silent: the "level could not load" notice stays on screen.
   */
  private recoverFromFailedLoad(restored: boolean, previousIndex: number, previousPackId: string): void {
    if (restored && previousPackId === ConfigRegistry.getActivePackId()) {
      this.currentLevelIndex = previousIndex;
      this.playedPackId = previousPackId;
      this.updateHUD();
      return;
    }
    if (ConfigRegistry.getActivePackId() === BUILTIN_PACK_IDS.CAMPAIGN) return;
    ConfigRegistry.setActivePackId(BUILTIN_PACK_IDS.CAMPAIGN);
    this.refreshPackSelector();
    this.startLevelByIndex(this.savedLevelIndex() ?? 0, false);
  }

  /** The chapter banner when the level opens a chapter of the pack being played, otherwise null. */
  private chapterBannerFor(level: CompiledLevel, arrival: ChapterArrival): string | null {
    if (this.isEndlessActive()) return null;
    const opened = chapterToAnnounce(ConfigRegistry.getActivePackChapters(), level.id, arrival);
    return opened ? chapterBannerText(opened.chapter, opened.position) : null;
  }

  private isPackFullyCompleted(levels: CompiledLevel[]): boolean {
    return levels.length > 0 && levels.every((lvl) => Boolean(this.highScores[lvl.id]));
  }

  private isOnLastLevel(): boolean {
    return this.currentLevelIndex >= ConfigRegistry.getLevels().length - 1;
  }

  /** Previous level; an endless run has no wrap-around before its first built level. */
  private goToPreviousLevel(): void {
    if (levelNavigationBlocked(this.isTestPlaying(), this.engine.isLevelCompleted())) return;
    const canGoPrev = this.isEndlessActive()
      ? this.currentLevelIndex > 0
      : ConfigRegistry.getLevels().length > 1;
    if (!canGoPrev) return;
    const levels = ConfigRegistry.getLevels();
    const target = nextPlayableLevelIndex(
      levels,
      this.currentLevelIndex - 1,
      !this.isEndlessActive(),
      undefined,
      PREVIOUS_LEVEL_DIRECTION
    );
    if (target === null || target === this.currentLevelIndex) {
      this.showTransientStatus(t('hud.level.no_other_playable.label'));
      return;
    }
    this.startLevelByIndex(this.currentLevelIndex - 1, true, 'other', PREVIOUS_LEVEL_DIRECTION);
  }

  /** Next level; past the last one the pack restarts at level 1 with a message (an endless run waits for its next level instead). */
  private advanceToNextLevel(): void {
    // A won test run has no next level: the draft goes back to the editor.
    if (nextLevelGoesToEditor(this.isTestPlaying(), this.engine.isLevelCompleted())) {
      this.returnToEditorFromTest();
      return;
    }
    if (levelNavigationBlocked(this.isTestPlaying(), this.engine.isLevelCompleted())) return;
    if (this.isEndlessActive() && this.isOnLastLevel()) {
      this.waitForNextEndlessLevel();
      return;
    }
    const levels = ConfigRegistry.getLevels();
    const wraps = this.isOnLastLevel();
    const wrapped = wraps && levels.length > 0;
    this.startLevelByIndex(this.currentLevelIndex + 1, !wrapped, 'finished-previous');
    if (wrapped) {
      this.showTransientStatus(
        combineStatusMessages(
          this.isPackFullyCompleted(levels)
            ? t('hud.messages.all_levels_won.label', { name: this.activePackName() })
            : t('hud.messages.pack_wrapped.label'),
          this.objectiveMessage()
        )
      );
    }
  }

  private switchMode(mode: 'play' | 'editor'): void {
    this.activeMode = mode;
    // A swap kept in play must not act on return from the editor.
    if (mode === 'editor') {
      this.pendingSwap.cancel();
      this.touchInspect.flush();
    }
    this.clearHeldKeys();
    const isPlay = mode === 'play';
    byId('play-view')?.classList.toggle('hidden', !isPlay);
    byId('editor-view')?.classList.toggle('hidden', isPlay);
    document.body.classList.toggle(EDITOR_BODY_CLASS, !isPlay);
    this.syncTouchOverlay();
    this.syncMenuSolutionButton(this.solutionControl().enabled);
    for (const id of PLAY_MODE_BUTTON_IDS) setToggleState(byId(id), isPlay);
    for (const id of EDITOR_MODE_BUTTON_IDS) setToggleState(byId(id), !isPlay);

    if (isPlay) {
      this.editorInstance?.onLeave();
    } else {
      this.ensureEditor().onEnter();
      // The draft a previous visit left is offered once, after the editor took the engine's level.
      void this.syncEditorWithEngineLevel()
        .then(() => this.ensureEditor().refreshContext())
        .then(() => this.ensureEditor().offerDraftOnce());
    }
  }

  /**
   * Loads the engine level into the editor only when it changed since the
   * editor last saw it, and asks before replacing unsaved editor work.
   */
  private async syncEditorWithEngineLevel(): Promise<void> {
    // The editor gets the stored level: a copy played without its time limit would save a limit of 0.
    const level = timedSourceOf(this.engine.getLevel());
    if (level === this.editorSourceLevel) return;
    this.editorSourceLevel = level;
    if (!isEditableRuleset(level.ruleset)) {
      // Refused before any question about unsaved work: the editor keeps its content and says why.
      this.ensureEditor().loadCompiledLevel(level);
      return;
    }
    if (
      this.ensureEditor().hasUnsavedChanges() &&
      !(await confirmDialog({
        title: t('app.confirm.title.label'),
        message: t('editor.toolbar.confirm_reload.label'),
        confirmLabel: t('app.confirm.replace.action'),
        cancelLabel: t('app.confirm.cancel.action')
      }))
    ) {
      return;
    }
    this.ensureEditor().loadCompiledLevel(level, {
      source: { packId: ConfigRegistry.getActivePackId(), levelId: level.id }
    });
  }

  // ---------------------------------------------------------------------------
  // UI event binding
  // ---------------------------------------------------------------------------

  private bindUIEvents(): void {
    this.bindPackControls();
    this.bindBoardPointer();
    this.bindModeSwitch();
    this.bindDrawer();
    this.bindScoresModal();
    this.bindHelpModal();
    this.bindOnboardingModal();
    this.bindPasswordModal();
    this.bindDisplayToggles();
    this.audioControls.bindAudioToggles();
    this.bindDpad();
    this.bindMobileControls();
    this.bindHudControls();
    this.bindOverlayControls();
  }

  private openPackFilePicker(): void {
    byId<HTMLInputElement>('pack-file-input')?.click();
  }

  private bindPackControls(): void {
    for (const select of this.packSelects()) {
      select.addEventListener('change', () => this.choosePack(select.value));
    }

    byId(SEED_COPY_BUTTON_ID)?.addEventListener('click', () => {
      void this.endlessFlow.copyProceduralSeed();
    });
    this.endlessFlow.bindProceduralModal();

    const packFileInput = byId<HTMLInputElement>('pack-file-input');
    packFileInput?.addEventListener('change', () => {
      const files = Array.from(packFileInput.files ?? []);
      if (files.length > 0) {
        void this.handleImportedFiles(files);
      }
      packFileInput.value = '';
    });

    // A folder pick lists every file under it: the import keeps the one group of level files it holds (CC2, CC3D, a dat set...).
    const packFolderInput = byId<HTMLInputElement>('pack-folder-input');
    // A browser that cannot pick a folder has no use for the button.
    byId('btn-import-folder')?.classList.toggle('hidden', !packFolderInput || !('webkitdirectory' in packFolderInput));
    const cc2Banner = byId('cc2-banner');
    const toggleCc2Banner = (): void => {
      if (!cc2Banner) return;
      const expanded = cc2Banner.classList.toggle('expanded');
      cc2Banner.setAttribute('aria-expanded', String(expanded));
    };
    cc2Banner?.addEventListener('click', toggleCc2Banner);
    cc2Banner?.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      toggleCc2Banner();
    });
    byId('btn-import-folder')?.addEventListener('click', () => packFolderInput?.click());
    packFolderInput?.addEventListener('change', () => {
      const picked = Array.from(packFolderInput.files ?? []);
      if (picked.length > 0) void this.handleImportedFiles(picked, true);
      packFolderInput.value = '';
    });

    byId('btn-export-pack-ccl')?.addEventListener('click', () => {
      this.exportActivePack();
    });

    byId('btn-delete-pack')?.addEventListener('click', () => {
      void this.deleteActivePack();
    });

    for (const id of ['btn-open-pack-manager', 'btn-drawer-packs']) {
      byId(id)?.addEventListener('click', (e) => {
        this.openPackManager(isPointerActivation(e.detail));
      });
    }
  }

  private bindBoardPointer(): void {
    this.gameCanvas.addEventListener('click', (e) => {
      if (this.activeMode !== 'play') return;
      this.handleBoardPointer(e.clientX, e.clientY, false);
    });

    bindBoardInspect(this.gameCanvas, this.touchInspect, {
      isActive: () => this.activeMode === 'play',
      cellAt: (x, y) => this.renderer.screenToGrid(this.gameCanvas, x, y),
      hover: (pt) => this.showInspect(pt)
    });
  }

  /** Link lines and pill of a cell; null takes both away. */
  private showInspect(pt: GridPoint | null): void {
    this.renderer.setHoveredGridPoint(pt);
    this.updateInspectBadge(pt);
  }

  private bindModeSwitch(): void {
    for (const id of PLAY_MODE_BUTTON_IDS) setToggleState(byId(id), this.activeMode === 'play');
    for (const id of EDITOR_MODE_BUTTON_IDS) setToggleState(byId(id), this.activeMode === 'editor');
    const bindMode = (ids: readonly string[], mode: 'play' | 'editor'): void => {
      for (const id of ids) {
        byId(id)?.addEventListener('click', () => {
          this.switchMode(mode);
          // The drawer copies live inside the open drawer: leave it to show the chosen mode.
          this.setDrawerOpen(false);
        });
      }
    };
    bindMode(PLAY_MODE_BUTTON_IDS, 'play');
    bindMode(EDITOR_MODE_BUTTON_IDS, 'editor');
  }

  // -- Options drawer --------------------------------------------------------

  private syncDrawerChrome(open: boolean): void {
    byId('drawer-backdrop')?.classList.toggle('hidden', !open);
    const optionsBtn = byId('btn-options-menu');
    optionsBtn?.classList.toggle('active', open);
    optionsBtn?.setAttribute('aria-expanded', String(open));
    const mobileMenuBtn = byId('btn-mobile-menu');
    mobileMenuBtn?.classList.toggle('active', open);
    mobileMenuBtn?.setAttribute('aria-expanded', String(open));
  }

  /** The only way the drawer opens or closes, so its chrome never desyncs. */
  private setDrawerOpen(open: boolean, opener?: HTMLElement | null): void {
    const drawer = byId('options-drawer');
    if (!drawer) return;
    if (!open) {
      closeDialog(drawer);
      this.syncDrawerChrome(false);
      return;
    }
    if (isDialogOpen(drawer)) return;
    this.syncDrawerChrome(true);
    openDialog(drawer, opener ?? (document.activeElement as HTMLElement | null), {
      onClose: () => {
        this.syncDrawerChrome(false);
        this.flushStorageNotice();
      }
    });
  }

  /** Restores and remembers whether the drawer's Advanced section is open; storage failures are ignored. */
  private bindAdvancedSection(): void {
    const details = byId<HTMLDetailsElement>('drawer-advanced');
    if (!details) return;
    const key = ConfigRegistry.getStorageKey(DRAWER_ADVANCED_STORAGE_SUFFIX);
    try {
      details.open = localStorage.getItem(key) === DRAWER_ADVANCED_OPEN_VALUE;
    } catch {
      // Storage blocked: stay folded.
    }
    details.addEventListener('toggle', () => {
      try {
        localStorage.setItem(key, details.open ? DRAWER_ADVANCED_OPEN_VALUE : DRAWER_ADVANCED_CLOSED_VALUE);
      } catch {
        // Storage blocked: the choice only lasts for this page.
      }
    });
  }

  private bindDrawer(): void {
    this.bindAdvancedSection();
    const optionsBtn = byId('btn-options-menu');
    optionsBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setDrawerOpen(!isDialogOpen(byId('options-drawer')), dialogOpener(optionsBtn, e.detail));
    });

    const hudOptionsBtn = byId('hud-btn-options-drawer');
    hudOptionsBtn?.addEventListener('click', (e) => {
      this.triggerHaptic();
      // The board buttons are blurred after their handlers: let go first, the drawer must not remember this one
      if (isPointerActivation(e.detail)) hudOptionsBtn.blur();
      this.setDrawerOpen(true, dialogOpener(hudOptionsBtn, e.detail));
    });

    byId('btn-close-drawer')?.addEventListener('click', () => {
      this.setDrawerOpen(false);
    });

    byId('drawer-backdrop')?.addEventListener('click', () => {
      this.setDrawerOpen(false);
    });

    byId('btn-drawer-levels')?.addEventListener('click', () => {
      this.setDrawerOpen(false);
      this.openScoresModal();
    });

    byId('btn-drawer-procedural')?.addEventListener('click', () => {
      this.setDrawerOpen(false);
      this.openProceduralModal();
    });

    byId('btn-drawer-import')?.addEventListener('click', () => {
      this.setDrawerOpen(false);
      this.openPackFilePicker();
    });

    byId('btn-help-modal')?.addEventListener('click', () => {
      this.setDrawerOpen(false);
      this.openHelpModal();
    });
  }

  /** The drawer entry and the pause card open the Appearance panel. */
  private bindAppearance(): void {
    this.appearancePanel.bind();
    const cardButton = byId('overlay-btn-appearance');
    cardButton?.addEventListener('click', (e) => {
      this.appearancePanel.open(pauseCardOpener(cardButton, byId('overlay-btn-resume'), e.detail));
    });
    byId('btn-drawer-appearance')?.addEventListener('click', () => {
      // Closing the drawer gives focus back to what opened it: the panel returns there too.
      this.setDrawerOpen(false);
      this.appearancePanel.open(document.activeElement as HTMLElement | null);
    });
  }

  // -- Modals ------------------------------------------------------------------

  private openModal(
    id: string,
    initialFocus?: HTMLElement | null,
    onClose?: () => void,
    opener: HTMLElement | null = document.activeElement as HTMLElement | null
  ): void {
    const modal = byId(id);
    if (!modal) return;
    openDialog(modal, opener, { initialFocus, onClose });
  }

  private closeModal(id: string): void {
    closeDialog(byId(id));
  }

  /** A click on the dimmed backdrop (outside the card) closes the modal. */
  private bindBackdropClose(id: string): void {
    const modal = byId(id);
    if (modal) bindBackdropDismiss(modal, () => closeDialog(modal));
  }

  private bindScoresModal(): void {
    this.scoresModal.bind();
  }

  private populateScoresTable(scrollToActive: boolean = false): void {
    this.scoresModal.populate(scrollToActive);
  }

  private openScoresModal(opener?: HTMLElement | null): void {
    this.populateScoresTable(true);
    // On a touch screen a focused search field opens the keyboard over the list.
    const initialFocus = isTouchInput(window) ? byId('scores-close-btn') : byId('scores-search-input');
    this.openModal(MODAL_IDS.SCORES, initialFocus, undefined, opener);
  }

  private openHelpModal(): void {
    this.openModal(MODAL_IDS.HELP);
  }

  /** The help modal opened on the editor shortcuts: the "More" section expanded, the editor heading focused. */
  private openEditorHelp(): void {
    const modal = byId(MODAL_IDS.HELP);
    if (!modal) return;
    // The section state is read before the reveal and given back when the modal closes.
    let restore: (() => void) | null = null;
    this.openModal(MODAL_IDS.HELP, undefined, () => restore?.());
    restore = revealEditorHelp(modal);
  }

  /**
   * Leaves a test run for the editor. The editor already holds the tested level, so the document is
   * unchanged; a run that ended leaves its outcome on the editor status line.
   */
  private returnToEditorFromTest(): void {
    const state = this.computeOverlayState();
    const reasonKey = this.engine.getPlayer().deathReasonKey;
    const outcome = testRunStatus(
      state,
      this.engine.getStepsCount(),
      reasonKey ? t(reasonKey) : null
    );
    this.switchMode('editor');
    this.ensureEditor().focusCanvas();
    if (outcome) this.ensureEditor().showTestRunResult(t(outcome.key, outcome.params));
  }

  private openPasswordModal(): void {
    const passInput = byId<HTMLInputElement>('password-input');
    byId('password-error')?.classList.add('hidden');
    if (passInput) passInput.value = '';
    this.openModal(MODAL_IDS.PASSWORD, passInput);
  }

  private bindHelpModal(): void {
    byId('help-close-btn')?.addEventListener('click', () => {
      this.closeModal(MODAL_IDS.HELP);
    });
    this.bindBackdropClose(MODAL_IDS.HELP);
    byId('btn-help-top')?.addEventListener('click', () => {
      this.openHelpModal();
    });
    byId('help-onboarding-btn')?.addEventListener('click', () => {
      this.closeModal(MODAL_IDS.HELP);
      this.openOnboardingModal();
    });
    byId('help-tutorial-btn')?.addEventListener('click', () => this.startTutorial());
  }

  private bindOnboardingModal(): void {
    byId('onboarding-close-btn')?.addEventListener('click', () => {
      this.closeModal(MODAL_IDS.ONBOARDING);
    });
    this.bindBackdropClose(MODAL_IDS.ONBOARDING);
    byId('onboarding-tutorial-btn')?.addEventListener('click', () => this.startTutorial());
    byId('tutorial-notice-start-btn')?.addEventListener('click', () => this.startTutorial());
    byId('tutorial-notice-later-btn')?.addEventListener('click', () => {
      this.closeModal(MODAL_IDS.TUTORIAL_NOTICE);
    });
    this.bindBackdropClose(MODAL_IDS.TUTORIAL_NOTICE);
    byId('overlay-btn-play-epoxy')?.addEventListener('click', () => this.playEpoxyFromTutorial());
  }

  /** Opens the "How to play" card; only the first-launch one pushes the tutorial. */
  private openOnboardingModal(offerTutorial = false, onClose?: () => void): void {
    const modal = byId(MODAL_IDS.ONBOARDING);
    if (modal) applyOnboardingTutorialMode(modal, offerTutorial, t);
    this.openModal(
      MODAL_IDS.ONBOARDING,
      offerTutorial ? byId('onboarding-tutorial-btn') : byId('onboarding-close-btn'),
      onClose
    );
  }

  /**
   * Tells the player, in one message, what the load-time migrations did: stored CC3D levels converted (and any that stayed on
   * the CC3D engine), stored .DAT packs moved to the community rules, and each .DAT pack that keeps its old rules, once.
   */
  private announceStoredPackChanges(): void {
    const suffix = ConfigRegistry.getGame().storage.cclpKeptNoticeSeenKey;
    const seenKey = suffix ? ConfigRegistry.getStorageKey(suffix) : null;
    let told: string[] = [];
    try {
      told = seenKey ? parseNoticedPackIds(localStorage.getItem(seenKey)) : [];
    } catch {
      // Storage unavailable: a kept pack may be told again next start
    }
    // The kept line waits for a free HUD: under a dialog, or just before one opens, it would be missed yet marked told.
    const busy = isDialogOpen() || this.parkedShareHash !== '' || this.onboardingShownThisSession || this.isTutorialNoticeDue();
    const notice = storedPackNotice(ConfigRegistry.takeCc3dMigrationReport(), ConfigRegistry.takeCclpMoveReport(), told, t, busy);
    if (notice.message === null) return;
    this.showTransientStatus(notice.message);
    if (notice.keptPackIdsTold.length === 0 || !seenKey) return;
    try {
      localStorage.setItem(seenKey, JSON.stringify([...told, ...notice.keptPackIdsTold]));
    } catch {
      // Storage unavailable: a kept pack may be told again next start
    }
  }

  private tutorialNoticeKey(): string {
    return ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.tutorialNoticeSeenKey);
  }

  /** Opens the one-time "New: Tutorial" notice, also for players who have saves. */
  private maybeShowTutorialNotice(): void {
    if (!this.isTutorialNoticeDue()) return;
    this.markTutorialNoticeSeen();
    this.openModal(MODAL_IDS.TUTORIAL_NOTICE, byId('tutorial-notice-start-btn'));
  }

  /** True when the one-time tutorial notice would open now. */
  private isTutorialNoticeDue(): boolean {
    return shouldShowTutorialNotice({
      tutorialVisible: this.isTutorialOffered(),
      noticeSeen: this.tutorialNoticeShownThisSession || readSeenFlag(this.tutorialNoticeKey(), ONBOARDING_STORES),
      onboardingShownThisSession: this.onboardingShownThisSession,
      endless: this.isEndlessActive(),
      mode: this.activeMode,
      dialogOpen: isDialogOpen()
    });
  }

  private markTutorialNoticeSeen(): void {
    this.tutorialNoticeShownThisSession = true;
    writeSeenFlag(this.tutorialNoticeKey(), ONBOARDING_STORES);
  }

  /** Opens the "How to play" dialog once, on a genuine first launch. */
  private maybeShowOnboarding(hadSavedProgress: boolean): void {
    const show = shouldShowOnboarding({
      flagSeen: this.onboardingShownThisSession || this.readOnboardingSeen(),
      hasSave: hadSavedProgress,
      hasScores: Object.keys(this.highScores).length > 0,
      endless: this.isEndlessActive(),
      mode: this.activeMode,
      dialogOpen: isDialogOpen()
    });
    if (!show) return;
    this.markOnboardingSeen();
    // The level notice waits for the card to close: behind it, it would time out unread.
    this.clearTransientStatus();
    this.updateHUD();
    // The first-launch card already offers the tutorial: the "New" notice would repeat it.
    const tutorialOffered = this.isTutorialOffered();
    if (tutorialOffered) this.markTutorialNoticeSeen();
    const level = this.engine.getLevel();
    this.openOnboardingModal(tutorialOffered, () => {
      // The tutorial button closes the card and loads another level right after: tell nothing then.
      queueMicrotask(() => {
        if (this.engine.getLevel() === level) this.announceFirstLevel(level);
      });
    });
  }

  /** The chapter banner and objective of the level the player starts on. */
  private announceFirstLevel(level: CompiledLevel): void {
    const chapterStart = this.chapterBannerFor(level, 'first-run');
    const objective = this.objectiveMessage();
    if (chapterStart || objective) this.showTransientStatus(combineStatusMessages(chapterStart, objective));
  }

  private bindPasswordModal(): void {
    const passInput = byId<HTMLInputElement>('password-input');

    byId('hud-password-badge')?.addEventListener('click', () => {
      this.openPasswordModal();
    });
    byId('password-cancel-btn')?.addEventListener('click', () => {
      this.closeModal(MODAL_IDS.PASSWORD);
    });
    this.bindBackdropClose(MODAL_IDS.PASSWORD);

    const submitPassword = (): void => {
      const code = (passInput?.value || '').trim().toUpperCase();
      const idx = ConfigRegistry.getLevels().findIndex((l) => l.password.toUpperCase() === code);
      if (idx >= 0) {
        this.closeModal(MODAL_IDS.PASSWORD);
        this.startLevelByIndex(idx);
      } else {
        byId('password-error')?.classList.remove('hidden');
      }
    };

    byId('password-submit-btn')?.addEventListener('click', submitPassword);
    passInput?.addEventListener('input', () => {
      byId('password-error')?.classList.add('hidden');
    });
    passInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitPassword();
      }
    });
  }

  // -- Toggles -----------------------------------------------------------------

  private bindDisplayToggles(): void {
    byId<HTMLSelectElement>('select-graphics-style')?.addEventListener('change', (e) => {
      const style = parseRenderStyleId((e.target as HTMLSelectElement).value);
      if (style) this.applyGraphicsStyle(style);
    });

    const lcdBtn = byId('btn-lcd-toggle');
    lcdBtn?.addEventListener('click', () => {
      if (!isLcdAvailable(this.renderer.getStyle())) return;
      this.renderer.setLcdEnabled(!this.renderer.isLcdEnabled());
      setToggleState(lcdBtn, this.renderer.isLcdEnabled());
      this.saveUserSettings();
    });

    const skinBtn = byId('btn-sokoban-skin-toggle');
    skinBtn?.addEventListener('click', () => {
      if (!isSokobanSkinApplicable(this.engine.getLevel().winRule)) return;
      this.renderer.setSokobanSkinEnabled(!this.renderer.isSokobanSkinEnabled());
      setToggleState(skinBtn, this.renderer.isSokobanSkinEnabled());
      this.saveUserSettings();
    });

    const toggleFullscreenHandler = (): void => {
      this.triggerHaptic();
      this.toggleFullscreen();
    };
    for (const id of ['btn-fullscreen-toggle', 'btn-mobile-fullscreen', 'btn-exit-fullscreen']) {
      byId(id)?.addEventListener('click', toggleFullscreenHandler);
    }

    document.addEventListener('fullscreenchange', () => {
      const isNativeFs = Boolean(document.fullscreenElement);
      document.body.classList.toggle('fullscreen-mode', isNativeFs);
      this.syncFullscreenButtons(isNativeFs);
      this.syncTouchOverlay();
    });
  }

  // -- Mobile touch controls -------------------------------------------

  private bindDpad(): void {
    document.querySelectorAll<HTMLButtonElement>('.dpad-btn').forEach((btn) => {
      const dir = btn.getAttribute('data-dir') as Direction | null;
      if (!dir) return;

      const startMove = (e: Event): void => {
        e.preventDefault();
        this.triggerHaptic();
        this.beginHeldMove(dir);
        this.markDpadPressed(btn);
      };
      const stopMove = (): void => {
        btn.classList.remove(DPAD_PRESSED_CLASS);
        this.aimMode.release();
        if (this.heldDirection === dir) {
          this.heldDirection = null;
        }
      };

      btn.addEventListener('mousedown', startMove);
      btn.addEventListener('touchstart', startMove, { passive: false });
      btn.addEventListener('mouseup', stopMove);
      btn.addEventListener('mouseleave', stopMove);
      btn.addEventListener('touchend', stopMove);
      btn.addEventListener('touchcancel', stopMove);
    });

    document.querySelectorAll<HTMLElement>('.dpad-container').forEach((container) => {
      container.addEventListener(
        'touchmove',
        (e) => {
          const touch = e.touches[0];
          if (!touch) return;
          e.preventDefault();
          const targetEl = document.elementFromPoint(touch.clientX, touch.clientY);
          const btn = targetEl?.closest('.dpad-btn') as HTMLElement | null;
          const dir = btn?.getAttribute('data-dir') as Direction | null;
          if (dir && dir !== this.aimMode.currentDirection(this.heldDirection)) {
            this.triggerHaptic();
            this.beginHeldMove(dir);
            this.markDpadPressed(btn);
          }
        },
        { passive: false }
      );
      const release = (): void => {
        this.heldDirection = null;
        this.aimMode.release();
        this.markDpadPressed(null);
      };
      container.addEventListener('touchend', release);
      container.addEventListener('touchcancel', release);
    });
  }

  /** Shows which pad cell is held (the overlay layout styles it); null clears every cell. */
  private markDpadPressed(pressed: HTMLElement | null): void {
    document.querySelectorAll<HTMLElement>('.dpad-btn').forEach((cell) => {
      cell.classList.toggle(DPAD_PRESSED_CLASS, cell === pressed);
    });
  }

  private bindMobileControls(): void {
    const mobileMenuBtn = byId('btn-mobile-menu');
    mobileMenuBtn?.addEventListener('click', (e) => {
      // Let go first, as for the board options button: the drawer must not remember this one
      if (isPointerActivation(e.detail)) mobileMenuBtn.blur();
      this.setDrawerOpen(true, dialogOpener(mobileMenuBtn, e.detail));
    });

    byId('mobile-btn-undo')?.addEventListener('click', () => {
      this.triggerHaptic();
      this.undoMove();
    });

    byId('mobile-btn-objective')?.addEventListener('click', () => {
      this.triggerHaptic();
      this.triggerObjectiveAndLinks();
    });

    byId('mobile-btn-restart')?.addEventListener('click', () => {
      this.triggerHaptic();
      this.restartLevel();
    });
  }

  private bindHudControls(): void {
    byId('hud-btn-undo')?.addEventListener('click', () => {
      this.undoMove();
    });
    byId('hud-btn-objective')?.addEventListener('click', () => {
      this.triggerObjectiveAndLinks();
    });
    byId('hud-btn-solution')?.addEventListener('click', () => {
      void this.showSolution();
    });
    byId('mobile-btn-solution')?.addEventListener('click', () => {
      this.triggerHaptic();
      this.setDrawerOpen(false);
      void this.showSolution();
    });
    byId('hud-btn-restart')?.addEventListener('click', () => {
      this.restartLevel();
    });
    byId('hud-btn-back-to-editor')?.addEventListener('click', () => {
      this.returnToEditorFromTest();
    });
    byId('editor-shortcuts-btn')?.addEventListener('click', () => {
      this.openEditorHelp();
    });
    byId('hud-btn-pause')?.addEventListener('click', () => {
      this.togglePauseIfPlaying();
      this.updateHUD();
    });
    byId('hud-btn-prev')?.addEventListener('click', () => {
      this.goToPreviousLevel();
    });
    byId('hud-btn-next')?.addEventListener('click', () => {
      this.advanceToNextLevel();
    });
  }

  private bindOverlayControls(): void {
    byId('overlay-btn-resume')?.addEventListener('click', () => {
      this.engine.setPaused(false);
      this.updateHUD();
    });

    byId('overlay-btn-next')?.addEventListener('click', () => {
      this.advanceToNextLevel();
    });

    byId('overlay-btn-try')?.addEventListener('click', () => {
      this.restartLevel();
    });

    byId('overlay-btn-continue')?.addEventListener('click', () => {
      this.continueAfterCampaign();
    });

    byId('overlay-btn-rate')?.addEventListener('click', () => {
      void this.playtest.rateWin().then(() => {
        this.updateOverlay();
        const overlay = byId('viewport-overlay');
        if (overlay && this.overlayState === 'complete') focusAfterRating(overlay);
      });
    });

    byId('overlay-btn-back-to-editor')?.addEventListener('click', () => {
      this.returnToEditorFromTest();
    });

    byId('overlay-btn-replay')?.addEventListener('click', () => {
      const level = this.engine.getLevel();
      const current = this.engine.getTimedMoveHistory();
      // The moves of the run on screen play on the level as it was played; stored ones as their record says.
      if (current.length > 0) this.startReplay(current, 'record', timedSourceOf(level) !== level);
      else this.startReplay(this.storedReplayFor(level) || [], 'record', this.highScores[level.id]?.replayUntimed === true);
    });

    byId('overlay-btn-undo')?.addEventListener('click', () => {
      this.undoMove();
    });

    byId('overlay-btn-retry')?.addEventListener('click', () => {
      this.restartLevel();
    });
  }

  // ---------------------------------------------------------------------------
  // Keyboard
  // ---------------------------------------------------------------------------

  private bindKeyboardEvents(): void {
    const kb = ConfigRegistry.getGame().keybindings;

    window.addEventListener('keydown', (e) => {
      // Save works wherever focus is, text fields included, and the browser's own save dialog never opens.
      if (this.activeMode === 'editor' && isSaveChord(e)) {
        e.preventDefault();
        if (!isDialogOpen()) void this.ensureEditor().save();
        return;
      }
      // Escape and Tab inside dialogs are handled by the dialog helper.
      const active = document.activeElement;
      const activeTag = active?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'SELECT' || activeTag === 'TEXTAREA') {
        return;
      }
      // Let a focused button handle its own activation keys (no double action).
      if (active instanceof HTMLButtonElement && (e.key === 'Enter' || e.key === ' ')) {
        return;
      }
      // The CC2 banner is a focusable disclosure: Enter and Space belong to it, not to the game.
      if (active !== null && active === byId('cc2-banner') && (e.key === 'Enter' || e.key === ' ')) {
        return;
      }
      if (isDialogOpen()) {
        return;
      }

      if (this.activeMode === 'editor') {
        this.handleEditorShortcut(e);
        return;
      }

      if (this.activeMode !== 'play') return;

      if (this.replayActive()) {
        // Tab keeps its default focus move and a lone modifier does not end the replay.
        if (keyInterruptsReplay(e)) {
          this.stopAutoMoveAndReplay();
          this.updateHUD();
        }
        return;
      }

      this.handlePlayShortcut(e, kb);
      this.updateHUD();
    });

    // A key released while the window had no focus never reaches keyup.
    window.addEventListener('blur', () => {
      this.clearHeldKeys();
      this.heldDirection = null;
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) return;
      this.clearHeldKeys();
      this.heldDirection = null;
      this.autoPauseOnHide();
    });

    window.addEventListener('keyup', (e) => {
      // A released key hands the move back to the key still down, on every level.
      if (this.heldKeys.release(e.code)) {
        this.heldDirection = this.heldKeys.current();
        return;
      }
      if (
        (this.heldDirection === 'N' && kb.moveUp.includes(e.code)) ||
        (this.heldDirection === 'S' && kb.moveDown.includes(e.code)) ||
        (this.heldDirection === 'W' && kb.moveLeft.includes(e.code)) ||
        (this.heldDirection === 'E' && kb.moveRight.includes(e.code))
      ) {
        this.heldDirection = null;
      }
    });
  }

  /** Gives keyboard focus back to the game after a mouse or touch interaction only. */
  private bindFocusHandoff(): void {
    const playView = byId('play-view');
    if (playView) bindButtonPointerBlur(playView);
    // Early, because header and editor buttons open dialogs whose close gives focus back.
    for (const container of [document.querySelector<HTMLElement>('.top-bar'), byId('editor-view')]) {
      if (container) bindButtonPointerBlur(container, true);
    }
    // The fov, theme and locale selects, and the drawer copy of the pack select, live in a
    // modal dialog: blurring them would send focus outside it. Only the header pack select
    // sits outside any dialog.
    bindSelectPointerBlur(byId<HTMLSelectElement>('pack-select'));
  }

  private handleEditorShortcut(e: KeyboardEvent): void {
    // '?' is a Shift chord on a key bound elsewhere on some layouts (AZERTY): the produced character decides.
    if (isEditorHelpKey(e)) {
      e.preventDefault();
      this.openEditorHelp();
      return;
    }
    if (isPaletteSearchKey(e)) {
      e.preventDefault();
      this.ensureEditor().focusPaletteSearch();
      return;
    }
    const action = getEditorChordAction(e);
    if (!action) {
      const selectionAction = getSelectionKeyAction(e);
      if (selectionAction) {
        const taken = this.ensureEditor().handleSelectionAction(selectionAction);
        // Alt+Arrow is the browser's history navigation: never let it through in the editor.
        if (taken || selectionAction.kind === 'move') e.preventDefault();
        // Shift+F with nothing to fill is still the fill tool: it falls through to the tool letters.
        if (taken || selectionAction.kind !== 'fill') return;
      }
      const keyAction = getEditorKeyAction(e);
      if (!keyAction) return;
      e.preventDefault();
      this.ensureEditor().handleKeyAction(keyAction);
      return;
    }
    e.preventDefault();
    if (action === 'redo') {
      this.ensureEditor().redo();
    } else {
      this.ensureEditor().undo();
    }
  }

  private handlePlayShortcut(e: KeyboardEvent, kb: KeybindingsConfig): void {
    const run = (action: () => void): void => {
      e.preventDefault();
      action();
    };

    if (isUndoChord(e)) {
      run(() => this.undoMove());
      return;
    }
    // Other Ctrl, Meta or Alt chords belong to the browser and the system.
    if (hasCommandModifier(e)) return;

    // A finished test run goes back to the editor with Escape.
    if (testRunKeyReturns(e.key, this.computeOverlayState(), this.isTestPlaying())) {
      run(() => this.returnToEditorFromTest());
      return;
    }

    // Escape pauses and resumes; open windows and a replay take it first.
    if (e.key === 'Escape') {
      run(() => {
        if (!e.repeat) this.togglePauseIfPlaying();
      });
      return;
    }

    // '?' is a Shift chord on a key whose code is bound elsewhere on some layouts (AZERTY).
    if (e.key === '?') {
      run(() => this.openHelpModal());
      return;
    }

    const turnDir = turnDirectionForChord(e, kb, this.turnsInPlace());
    if (turnDir) {
      // A held Shift + arrow turns once: auto-repeat must not spin the player.
      run(() => {
        if (e.repeat) return;
        this.clearAutoMove();
        this.clearHeldKeys();
        this.heldDirection = null;
        this.engine.turnPlayer?.(turnDir);
      });
      return;
    }

    if (kb.undo.includes(e.code)) {
      run(() => this.undoMove());
    } else if (kb.moveUp.includes(e.code)) {
      run(() => this.pressMoveKey(e, 'N'));
    } else if (kb.moveDown.includes(e.code)) {
      run(() => this.pressMoveKey(e, 'S'));
    } else if (kb.moveLeft.includes(e.code)) {
      run(() => this.pressMoveKey(e, 'W'));
    } else if (kb.moveRight.includes(e.code)) {
      run(() => this.pressMoveKey(e, 'E'));
    } else if (kb.dropItem?.includes(e.code)) {
      run(() => this.dropSelectedItem());
    } else if (kb.cycleItem?.includes(e.code)) {
      run(() => this.cycleSelectedItem());
    } else if (kb.swapPlayer?.includes(e.code)) {
      // A held key does not repeat: one press, one swap.
      run(() => {
        if (!e.repeat) this.swapActivePlayer();
      });
    } else if (kb.restart.includes(e.code)) {
      run(() => this.restartLevel());
    } else if (kb.pause.includes(e.code)) {
      run(() => this.togglePauseIfPlaying());
    } else if (kb.nextLevel.includes(e.code)) {
      run(() => this.advanceToNextLevel());
    } else if (kb.prevLevel.includes(e.code)) {
      run(() => this.goToPreviousLevel());
    } else if (kb.toggleFullscreen?.includes(e.code)) {
      run(() => this.toggleFullscreen());
    } else if (kb.toggleMute.includes(e.code)) {
      run(() => this.audioControls.toggleSfx());
    } else if (kb.toggleGraphics?.includes(e.code)) {
      run(() => {
        const style = this.renderer.toggleStyle();
        this.applyGraphicsStyle(style);
        this.showTransientStatus(t('app.appearance.message.style', { style: t(getRenderStyle(style).labelKey) }), true);
      });
    } else if (kb.cycleTheme?.includes(e.code)) {
      run(() => this.displaySelectors.applyTheme(this.renderer.cycleTheme()));
    } else if (kb.generateProcedural?.includes(e.code)) {
      run(() => this.openProceduralModal());
    } else if (kb.showObjective?.includes(e.code)) {
      run(() => this.triggerObjectiveAndLinks());
    } else if (kb.showSolution?.includes(e.code)) {
      run(() => void this.showSolution());
    } else if (kb.toggleHelp?.includes(e.code) || e.key === '?') {
      run(() => this.openHelpModal());
    } else if (e.code === 'Enter' && this.engine.isLevelCompleted()) {
      run(() => this.pressMainWinAction());
    }
  }

  /** Enter on a won level presses the main button of its card. */
  private pressMainWinAction(): void {
    const overlay = byId('viewport-overlay');
    if (overlay) firstVisibleOverlayAction(overlay, 'complete')?.click();
  }

  // ---------------------------------------------------------------------------
  // Phone full screen overlay layout
  // ---------------------------------------------------------------------------

  /** Binds the pad side setting, the floating buttons and the pause card extras, then applies the layout. */
  private setupTouchOverlay(savedSettings: UserSettings): void {
    this.dpadSide = parseDpadSide(savedSettings.dpadSide);
    this.touchControl = parseTouchControl(savedSettings.touchControl);
    this.hapticsEnabled = parseHapticsEnabled(savedSettings.hapticsEnabled);
    bindDpadSideSelect(byId<HTMLSelectElement>('dpad-side-select'), this.dpadSide, (side) => {
      this.dpadSide = side;
      this.saveUserSettings();
      this.syncTouchOverlay();
    });

    const controlSelect = byId<HTMLSelectElement>('touch-control-select');
    if (controlSelect) {
      controlSelect.value = this.touchControl;
      controlSelect.addEventListener('change', () => {
        this.touchControl = parseTouchControl(controlSelect.value);
        this.saveUserSettings();
        this.syncTouchOverlay();
      });
    }
    this.bindHapticsToggle();
    this.bindJoystick();
    this.bindSecondFinger();
    this.bindTouchMenuDrawer();

    const resync = (): void => this.syncTouchOverlay();
    syncInputClass(window, document.body);
    window.addEventListener('resize', resync);
    window.addEventListener('orientationchange', resync);
    if (typeof window.matchMedia === 'function') {
      for (const query of [COARSE_POINTER_QUERY, ...STANDALONE_QUERIES]) {
        window.matchMedia(query).addEventListener('change', resync);
      }
      for (const query of [COARSE_POINTER_QUERY, MOUSE_QUERY]) {
        window.matchMedia(query).addEventListener('change', () => syncInputClass(window, document.body));
      }
    }

    byId('touch-btn-pause')?.addEventListener('click', () => {
      this.triggerHaptic();
      this.togglePauseIfPlaying();
      this.updateHUD();
    });
    byId('touch-btn-undo')?.addEventListener('click', () => {
      this.triggerHaptic();
      this.undoMove();
    });
    for (const { buttonId, itemId } of DROP_BUTTONS) {
      byId(buttonId)?.addEventListener('click', () => {
        this.triggerHaptic();
        this.dropHudItem(itemId);
      });
    }
    byId('touch-btn-swap')?.addEventListener('click', () => {
      this.triggerHaptic();
      this.swapActivePlayer();
    });
    byId('hud-btn-swap')?.addEventListener('click', () => this.swapActivePlayer());
    byId('touch-btn-menu')?.addEventListener('click', (e) => {
      this.triggerHaptic();
      this.setDrawerOpen(true, e.currentTarget as HTMLElement);
    });

    // The queued moves of a hint are dropped by a paused engine: resume before asking for it.
    byId('overlay-btn-hint')?.addEventListener('click', () => {
      this.engine.setPaused(false);
      this.updateHUD();
      this.triggerObjectiveAndLinks();
    });
    byId('overlay-btn-solution')?.addEventListener('click', () => {
      void this.showSolution();
    });
    const levelsBtn = byId('overlay-btn-levels');
    levelsBtn?.addEventListener('click', (e) => {
      this.openScoresModal(pauseCardOpener(levelsBtn, byId('overlay-btn-resume'), e.detail));
    });
    const cardOptionsBtn = byId('overlay-btn-options');
    cardOptionsBtn?.addEventListener('click', (e) => {
      this.setDrawerOpen(true, pauseCardOpener(cardOptionsBtn, byId('overlay-btn-resume'), e.detail));
    });
    byId('overlay-btn-exit-fullscreen')?.addEventListener('click', () => {
      this.toggleFullscreen();
    });

    this.syncTouchOverlay();
  }

  /** The haptics toggle: hidden where the device cannot vibrate. */
  private bindHapticsToggle(): void {
    const button = byId('btn-haptics-toggle');
    if (!button) return;
    byId('haptics-setting-row')?.classList.toggle('hidden', typeof navigator.vibrate !== 'function');
    button.addEventListener('click', () => {
      this.hapticsEnabled = !this.hapticsEnabled;
      this.saveUserSettings();
      this.syncHapticsControl();
      if (this.hapticsEnabled) this.triggerHaptic();
    });
    this.syncHapticsControl();
  }

  private syncHapticsControl(): void {
    const button = byId('btn-haptics-toggle');
    if (!button) return;
    button.classList.toggle('active', this.hapticsEnabled);
    button.textContent = this.hapticsEnabled
      ? t('app.header.haptics_toggle.action_on')
      : t('app.header.haptics_toggle.action_off');
  }

  /** The floating joystick on its zone: held moves, board taps and the engage pulse. */
  private bindJoystick(): void {
    const zone = byId('joystick-zone');
    if (!zone) return;
    this.joystick = new FloatingJoystick(zone, joystickOptionsFromTouchConfig(ConfigRegistry.getGame().touch), {
      onDirection: (dir) => {
        if (dir) this.beginHeldMove(dir);
        else this.heldDirection = null;
      },
      onTap: (x, y) => this.handleBoardPointer(x, y, true),
      onEngage: () => this.triggerHaptic(),
      // A diagonal only where the engine reads two keys, never during a replay or an aim (a turn takes one direction).
      readsKeyPairs: () => this.touchReadsKeyPairs() && !this.replayActive() && !(this.aimMode.isOn() && this.turnsInPlace()),
      onKeys: (keys) => this.steerWithTouchKeys(keys)
    });
    this.joystick.setEnabled(false);
  }

  /** A second finger on the board (a pinch) lets go of the joystick and of a held move, and walks nowhere. */
  private bindSecondFinger(): void {
    const screen = byId('joystick-zone')?.parentElement;
    if (screen) {
      watchSecondFinger(screen, () => {
        this.heldDirection = null;
        this.joystick?.requireFreshPointerDown();
      });
    }
    byId(HELD_STRIP_ID)?.addEventListener('click', () => this.touchDrawers?.open('left'));
  }

  /** Actions of the right drawer. The ones that leave the drawer close it first; Undo stays open. */
  private bindTouchMenuDrawer(): void {
    const closeThen = (id: string, action: () => void): void => {
      byId(id)?.addEventListener('click', () => {
        this.triggerHaptic();
        this.touchDrawers?.closeAll();
        action();
      });
    };
    closeThen('touch-menu-resume', () => {
      this.engine.setPaused(false);
      this.updateHUD();
    });
    closeThen('touch-menu-restart', () => this.restartLevel());
    // The queued moves of a hint are dropped by a paused engine: resume before asking for it.
    closeThen('touch-menu-hint', () => {
      this.engine.setPaused(false);
      this.updateHUD();
      this.triggerObjectiveAndLinks();
    });
    closeThen('touch-menu-solution', () => {
      void this.showSolution();
    });
    closeThen('touch-menu-options', () => this.setDrawerOpen(true, byId('touch-tab-menu')));
    closeThen('touch-menu-levels', () => this.openScoresModal());
    closeThen('touch-menu-tutorial', () => this.startTutorial());
    closeThen('touch-menu-exit-fullscreen', () => this.toggleFullscreen());
    byId('touch-menu-undo')?.addEventListener('click', () => {
      this.triggerHaptic();
      this.undoMove();
    });
    for (const id of ['touch-menu-close', 'touch-level-close']) {
      byId(id)?.addEventListener('click', () => this.touchDrawers?.closeAll());
    }
    const styleSelect = byId<HTMLSelectElement>('touch-style-select');
    styleSelect?.addEventListener('change', () => {
      const target = byId<HTMLSelectElement>('select-graphics-style');
      if (!target) return;
      target.value = styleSelect.value;
      target.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  /** Sets the two drawers up while the drawer layout is on and tears them down when it turns off. */
  private syncTouchDrawers(on: boolean): void {
    if (!on) {
      this.touchDrawers?.destroy();
      this.touchDrawers = null;
      return;
    }
    if (this.touchDrawers) return;
    const hud = document.querySelector<HTMLElement>(OVERLAY_HUD_SELECTOR);
    const menu = byId('touch-menu-drawer');
    const levelTab = byId('touch-tab-level');
    const menuTab = byId('touch-tab-menu');
    const scrim = byId('touch-drawer-scrim');
    if (!hud || !menu || !levelTab || !menuTab || !scrim) return;
    this.touchDrawers = setupTouchDrawers({
      left: { side: 'left', drawer: hud, tab: levelTab, titleId: 'touch-level-title', hideWhenOff: false },
      right: { side: 'right', drawer: menu, tab: menuTab, titleId: 'touch-menu-title', hideWhenOff: true },
      scrim,
      onOpen: () => {
        // The open drawer freezes the game; the finger that is still down must not resume a move afterwards.
        this.heldDirection = null;
        this.markDpadPressed(null);
        this.joystick?.requireFreshPointerDown();
        this.triggerHaptic();
      }
    });
  }

  /** The joystick steers only while the floating layout is on and no card covers the board. */
  private syncJoystickEnabled(state: OverlayState): void {
    const enabled = this.floatingActive && state === 'none';
    if (enabled === this.joystickEnabledState) return;
    this.joystickEnabledState = enabled;
    this.joystick?.setEnabled(enabled);
    const zone = byId('joystick-zone');
    if (zone) {
      if (enabled) zone.removeAttribute('inert');
      else zone.setAttribute('inert', '');
    }
  }

  /** Writes the level, count and time into the status strip from the values the HUD shows. */
  private updateTouchStrip(count: TouchStripCount): void {
    const lvl = this.engine.getLevel();
    const targetsMode = showsTargetsCounter(lvl.winRule);
    const receiversMode = showsReceiversCounter(lvl.winRule);
    const mode = receiversMode ? 'receivers' : targetsMode ? 'targets' : 'chips';
    const translate = (key: string, params?: Record<string, number>): string => t(key, params);
    const countValue = byId('hud-chips-left')?.textContent ?? '';
    const timeEl = byId('hud-time-left');
    const lowTime = timeEl?.classList.contains('led-danger') ?? false;
    const seconds = lvl.timeLimitSeconds > 0 ? this.engine.getTimeRemainingSeconds() : -1;
    const countKey = count.mode === 'chips' ? count.left : count.mode === 'targets' ? `${count.covered}/${count.total}` : `${count.lit}/${count.total}`;
    const key = [lvl.id, lvl.number, mode, countValue, countKey, timeEl?.textContent ?? '', lowTime, seconds, i18n.getLocale()].join('|');
    if (key === this.touchStripKey) return;
    this.touchStripKey = key;
    setText(byId('touch-strip-level'), t('hud.touch_overlay.level.short', { number: lvl.number }));
    setText(byId('touch-strip-count-label'), t(`hud.touch_overlay.${mode}.short`));
    setText(byId('touch-strip-count-value'), countValue);
    byId('touch-strip-count')?.setAttribute('aria-label', touchStripCountLabel(count, translate));
    const timeValue = byId('touch-strip-time-value');
    setText(timeValue, timeEl?.textContent ?? '');
    timeValue?.classList.toggle('led-danger', lowTime);
    timeValue?.classList.toggle('led-amber', !lowTime);
    byId('touch-strip-time')?.setAttribute(
      'aria-label',
      touchStripTimeLabel(lvl.timeLimitSeconds > 0 ? seconds : null, translate)
    );
  }

  /** Decides whether the overlay layout applies and brings the classes, the camera and the card in line. */
  private syncTouchOverlay(): void {
    const active = resolveTouchOverlay(readTouchOverlayInput(window, document.body, this.activeMode));
    this.touchOverlayActive = active;
    const modes = resolveTouchLayoutModes(active, this.touchControl);
    this.drawersActive = modes.drawers;
    if (modes.floating !== this.floatingActive) {
      // Another input owner takes over: a swipe or a held move of the old one must not keep walking.
      this.heldDirection = null;
      this.markDpadPressed(null);
      this.joystick?.requireFreshPointerDown();
    }
    this.floatingActive = modes.floating;
    this.stopStripObserver?.();
    this.stopStripObserver = active
      ? observeOverlayStrip(
          document,
          () => this.syncCameraInsets(),
          modes.drawers ? getOverlayStripSelectors(true) : undefined
        )
      : null;
    applyTouchOverlayClasses(document.body, {
      active,
      side: this.dpadSide,
      landscape: window.innerWidth > window.innerHeight,
      drawers: modes.drawers,
      floating: modes.floating
    });
    // Leaving the drawer layout closes an open drawer and gives the HUD panel back its plain markup.
    this.syncTouchDrawers(modes.drawers);
    // The held items line opens the level drawer; in the page layout the panel below already shows them.
    const held = byId<HTMLButtonElement>(HELD_STRIP_ID);
    if (held) held.disabled = !modes.drawers;
    const hud = document.querySelector(OVERLAY_HUD_SELECTOR);
    syncHudGroup(hud, active, t('hud.touch_overlay.hud.label'), modes.drawers);
    syncInventoryInert(hud, active);
    this.syncOverlayExtras();
    // The layout settles after the classes changed: measure the pad now and again on the next frame.
    this.syncCameraInsets();
    this.redrawNow();
    requestAnimationFrame(() => {
      this.syncCameraInsets();
      this.redrawNow();
    });
  }

  /** Paints the space around a level with the darkened wall colour of the current style and theme. */
  private syncBoardBackdrop(): void {
    applyBoardBackdrop(document.documentElement, this.renderer.getBackdropColour());
  }

  /**
   * Tells the renderer which part of the board the pad hides; zeros outside the overlay layout.
   * The level fit reserve comes from the pad, button cluster and HUD rects alone, so it does not depend on the tile size.
   * The half tile of air beside the pad uses the tile of the last drawn frame, or the FOV tile
   * before the first frame.
   */
  private syncCameraInsets(): void {
    const canvasRect = this.gameCanvas.getBoundingClientRect();
    const rectsOf = (selectors: readonly string[]): DOMRect[] =>
      selectors.flatMap((selector) => {
        const rect = document.querySelector(selector)?.getBoundingClientRect();
        return rect ? [rect] : [];
      });
    // Drawer layout: the top strip is a top inset, the bottom cluster the side or bottom one; the drawers are never measured.
    const rects = this.drawersActive
      ? rectsOf([TOUCH_BOTTOM_CLUSTER_SELECTOR])
      : rectsOf(getOverlayStripSelectors(false));
    const topRects = this.drawersActive ? rectsOf(DRAWER_TOP_SELECTORS) : undefined;
    // The Appearance sheet covers the lower part of a full screen board as the pad does.
    const sheet = this.appearancePanel.lowerSheet();
    if (sheet) rects.push(sheet.getBoundingClientRect());
    const insetArgs = {
      active: this.touchOverlayActive && (rects.length > 0 || (topRects?.length ?? 0) > 0),
      landscape: window.innerWidth > window.innerHeight,
      side: this.dpadSide,
      canvas: canvasRect,
      rects,
      topRects
    };
    this.renderer.setFitReserve(computeCameraInsets({ ...insetArgs, tilePx: 0 }));
    const tiles = this.renderer.getViewportTiles();
    const frameTilePx = this.renderer.getFrameTileFraction() * canvasRect.width;
    const fovTilePx = tiles > 0 ? Math.min(canvasRect.width, canvasRect.height) / tiles : 0;
    this.renderer.setCameraInsets(
      computeCameraInsets({ ...insetArgs, tilePx: frameTilePx > 0 ? frameTilePx : fovTilePx })
    );
  }

  /** Pause card extras and the inert pad: only the overlay layout shows them, only while the game is paused. */
  private syncOverlayExtras(): void {
    const state = this.computeOverlayState();
    const showExtras = this.touchOverlayActive && state === 'paused';
    for (const id of ['overlay-btn-hint', 'overlay-btn-solution']) {
      byId(id)?.classList.toggle('hidden', !showExtras);
    }
    // A PC or tablet pause card also leads to the levels and the options.
    const menuPause =
      state === 'paused' &&
      pauseCardLeadsToMenus({
        overlayActive: this.touchOverlayActive,
        touchInput: isTouchInput(window),
        shortSide: Math.min(window.innerWidth, window.innerHeight)
      });
    byId('overlay-btn-options')?.classList.toggle('hidden', !showExtras && !menuPause);
    byId('overlay-btn-levels')?.classList.toggle('hidden', !menuPause);
    syncMenuExitFullscreen(document);
    byId('overlay-btn-appearance')?.classList.toggle('hidden', state !== 'paused');
    byId('overlay-btn-exit-fullscreen')?.classList.toggle(
      'hidden',
      !(showExtras && document.body.classList.contains('fullscreen-mode'))
    );
    // The pause card keeps its rule for levels the CCLP engine does not play: a stored solution that can replay.
    const solutionAvailable = this.solutionControl(this.playableSolution() !== null).enabled;
    const solutionBtn = byId<HTMLButtonElement>('overlay-btn-solution');
    if (solutionBtn) solutionBtn.disabled = !solutionAvailable;
    const menuSolution = byId<HTMLButtonElement>('touch-menu-solution');
    if (menuSolution) menuSolution.disabled = !solutionAvailable;
    this.syncJoystickEnabled(state);
    syncOverlayInert(document, this.touchOverlayActive, state !== 'none');
    // A finger left on an inert pad never sends its release: stop the held move with the card.
    if (this.touchOverlayActive && state !== 'none' && this.heldDirection) {
      this.heldDirection = null;
      this.markDpadPressed(null);
    }
  }

  // ---------------------------------------------------------------------------
  // Fullscreen and graphics
  // ---------------------------------------------------------------------------

  private toggleFullscreen(): void {
    const isCurrentlyFs =
      Boolean(document.fullscreenElement) || document.body.classList.contains('fullscreen-mode');

    if (isCurrentlyFs) {
      document.body.classList.remove('fullscreen-mode');
      this.syncFullscreenButtons(false);
      this.syncTouchOverlay();
      if (document.fullscreenElement && document.exitFullscreen) {
        void document.exitFullscreen().catch(() => {
          // Ignore browser exitFullscreen errors
        });
      }
    } else {
      document.body.classList.add('fullscreen-mode');
      this.syncFullscreenButtons(true);
      this.syncTouchOverlay();
      const docEl = document.documentElement;
      if (docEl.requestFullscreen) {
        void docEl.requestFullscreen().catch(() => {
          // Keep CSS fullscreen-mode active on iOS Safari where Fullscreen API is restricted
        });
      }
    }
  }

  private syncFullscreenButtons(active: boolean): void {
    byId('btn-fullscreen-toggle')?.classList.toggle('active', active);
    byId('btn-mobile-fullscreen')?.classList.toggle('active', active);
    byId('btn-exit-fullscreen')?.classList.toggle('hidden', !active);
  }

  private rebuildHudIcons(): void {
    this.inventoryHud.rebuildHudIcons();
  }

  /** Fills the render style selector from the registry; called again when the language changes. */
  private setupGraphicsStyleSelector(): void {
    const select = byId<HTMLSelectElement>('select-graphics-style');
    if (!select) return;
    select.innerHTML = '';
    for (const option of buildGraphicsStyleOptions()) {
      const opt = document.createElement('option');
      opt.value = option.value;
      opt.textContent = t(option.labelKey);
      select.appendChild(opt);
    }
    select.value = this.renderer.getStyle();
    // The phone game menu offers the same styles; its change is forwarded to the select above.
    const touchSelect = byId<HTMLSelectElement>('touch-style-select');
    if (touchSelect) {
      touchSelect.innerHTML = select.innerHTML;
      touchSelect.value = select.value;
    }
  }

  /** Brings the selector, the canvas class and the LCD toggle in line with `style`. */
  private syncGraphicsControls(style: GraphicsStyle): void {
    const descriptor = getRenderStyle(style);
    for (const cls of canvasClassesToRemove(style)) this.gameCanvas.classList.remove(cls);
    if (descriptor.canvasClass) this.gameCanvas.classList.add(descriptor.canvasClass);
    const select = byId<HTMLSelectElement>('select-graphics-style');
    if (select) select.value = style;
    const touchSelect = byId<HTMLSelectElement>('touch-style-select');
    if (touchSelect) touchSelect.value = style;
    this.ensurePaintedArt();
    const skin = interfaceSkinFor(style);
    if (skin) document.documentElement.dataset.skin = skin;
    else delete document.documentElement.dataset.skin;
    // The characters on offer depend on the style.
    this.displaySelectors.setupPlayerSkinSelector();
    // The LCD grid only renders where the style allows it: shown off and disabled elsewhere,
    // the stored preference is restored when the style allows it again.
    const lcdBtn = byId<HTMLButtonElement>('btn-lcd-toggle');
    if (lcdBtn) {
      lcdBtn.disabled = !descriptor.lcdAllowed;
      setToggleState(lcdBtn, descriptor.lcdAllowed && this.renderer.getLcdPreference());
    }
    // The reason is shown as text because the title tooltip never appears on touch.
    byId('lcd-toggle-reason')?.classList.toggle('hidden', descriptor.lcdAllowed);
  }

  /** Asks for the painted art the screen needs; a failed load is tried again, and told once per set of sheets. */
  private ensurePaintedArt(): void {
    // HD Neon draws the painted heroes too, so the sheet of the shown hero is asked for whatever the style.
    const heroAtlas = this.shownHeroAtlas();
    void this.renderer.ensureHeroArt().then((loaded) => {
      if (!loaded && heroAtlas) this.tellPaintedArtUnavailable(heroAtlas);
    });
    const styleAtlas = getRenderStyle(this.renderer.getStyle()).rasterAtlas;
    const atlas = styleAtlas ? this.paintedAtlases[styleAtlas] : undefined;
    if (!styleAtlas || !atlas) return;
    void atlas.load().then((loaded) => {
      // With a biome sheet alone missing the board is still painted, on the crypt, so there is nothing to tell.
      if (!loaded && !atlas.ready) this.tellPaintedArtUnavailable(styleAtlas);
    });
  }

  /** Sheets of the painted hero on screen, or null when none is shown. */
  private shownHeroAtlas(): RasterAtlasId | null {
    const family = this.renderer.characterFamily();
    if (family !== 'heroes') return null;
    const stockHero = this.renderer.stockHero();
    const skin = effectivePlayerSkin(this.renderer.getPlayerSkin(), family, stockHero);
    const hero = skin === DEFAULT_PLAYER_SKIN ? stockHero : heroSkinOf(skin);
    return hero ? heroAtlasOf(hero) : null;
  }

  private tellPaintedArtUnavailable(atlas: RasterAtlasId): void {
    if (this.paintedArtFailureTold.has(atlas)) return;
    this.paintedArtFailureTold.add(atlas);
    this.showTransientStatus(t('app.header.graphics_runeward_dungeon.unavailable'));
  }

  /** Painted art has arrived: everything drawn without it is redrawn, as after a change of style. */
  private onPaintedArtArrived(): void {
    this.renderer.onRasterArtChanged();
    this.syncSokobanSkinControl(this.engine.getLevel().winRule);
    this.refreshStyleVisuals();
  }

  /** Redraws what is painted in the look of the current style outside the board. */
  private refreshStyleVisuals(): void {
    this.syncBoardBackdrop();
    this.rebuildHudIcons();
    this.updateHUD();
    if (this.activeMode === 'editor') {
      this.editorInstance?.buildUI();
      this.editorInstance?.render();
    }
  }

  private applyGraphicsStyle(style: GraphicsStyle): void {
    if (this.renderer.getStyle() !== style) this.renderer.setStyle(style);
    this.syncGraphicsControls(style);
    this.saveUserSettings();
    // The image skin toggle is hidden where the painted art is in use.
    this.syncSokobanSkinControl(this.engine.getLevel().winRule);
    this.refreshStyleVisuals();
  }

  // ---------------------------------------------------------------------------
  // HUD
  // ---------------------------------------------------------------------------

  private resolveLevelTitle(lvl: CompiledLevel): string {
    return lvl.customTitle || (lvl.titleKey ? t(lvl.titleKey, { number: lvl.number }) : lvl.id);
  }

  private updateInspectBadge(pt: GridPoint | null): void {
    const inspectEl = byId('inspect-pill');
    if (!inspectEl) return;
    if (!pt || this.activeMode !== 'play') {
      inspectEl.classList.add('hidden');
      return;
    }

    const tileId = this.engine.getTerrain()[pt.y]?.[pt.x];
    if (!tileId) {
      inspectEl.classList.add('hidden');
      return;
    }

    const parts: string[] = [];
    const cellEntities = this.engine.getEntities().filter((e) => e.x === pt.x && e.y === pt.y);
    const ent = cellEntities.find((e) => e.kind === 'block') ?? cellEntities[0];
    if (ent) {
      const entDef = ConfigRegistry.getEntityDef(ent.type);
      if (entDef) parts.push(t(entDef.i18nKey));
      else if (isCc3dId(ent.type)) parts.push(t(ConfigRegistry.getTile(ent.type).i18nKey));
    }

    // A block hides the item and the terrain under it, so only its name is shown; a clone machine stays visible.
    if (ent?.kind === 'block' && !showsCloneMachine(this.engine.getLevel(), tileId)) {
      this.showInspectBadge(inspectEl, pt, parts);
      return;
    }

    const itemId = this.engine.getItems()[pt.y]?.[pt.x];
    if (itemId) {
      parts.push(t(ConfigRegistry.getTile(itemId).i18nKey));
    }

    // Mask secret illusions (blue_wall_fake or invisible/appearing walls) as standard appearance; the eye boots unmask the latter
    const displayTileId = inspectDisplayTileId(tileId, bootsRevealHiddenWalls(this.engine.getPlayer().boots));

    if (parts.length === 0 || displayTileId !== 'floor') {
      parts.push(t(ConfigRegistry.getTile(displayTileId).i18nKey));
    }

    this.showInspectBadge(inspectEl, pt, parts);
  }

  private showInspectBadge(inspectEl: HTMLElement, pt: GridPoint, parts: readonly string[]): void {
    setText(
      inspectEl,
      t('hud.messages.inspect_format.label', {
        x: pt.x,
        y: pt.y,
        details: parts.join(t('hud.messages.inspect_separator.label'))
      })
    );
    inspectEl.classList.remove('hidden');
  }

  private buildInventorySlots(): void {
    this.inventoryHud.buildInventorySlots();
  }

  /** Selects the next held item, in inventory order (keys, then boots). */
  private cycleSelectedItem(): void {
    this.inventoryHud.cycleSelectedItem();
  }

  /** Drops the selected item on the player's cell. */
  private dropSelectedItem(): void {
    this.inventoryHud.dropSelectedItem();
  }

  /**
   * The swap key and buttons: control passes to the next player of a level with several. The result is shown on the
   * status toast, which is a polite live region, so that it is announced. Nothing happens on a level with one player.
   */
  private swapActivePlayer(): void {
    if (this.activeMode !== 'play') return;
    if (this.replayActive()) {
      this.stopAutoMoveAndReplay();
      this.updateHUD();
      return;
    }
    const outcome = this.pendingSwap.press(this.engine);
    // A swap kept for the next decision shows nothing: the wait is one step at most.
    if (outcome.kind === 'waiting') return;
    this.clearAutoMove();
    this.reportSwap(outcome);
  }

  /** Says the result of a swap that acted or was refused; nothing for the other outcomes. */
  private reportSwap(outcome: SwapOutcome): void {
    if (outcome.kind === 'refused') {
      this.showTransientStatus(t(SWAP_REFUSED_KEY));
      return;
    }
    if (outcome.kind !== 'swapped') return;
    this.showTransientStatus(t(SWAP_DONE_KEY, { name: t(outcome.state.nameKey), remaining: outcome.state.remaining }));
  }

  /** Drops the item of a clicked inventory slot, which becomes the selected one. */
  private dropHudItem(itemId: string): void {
    this.inventoryHud.dropHudItem(itemId);
  }

  private updateInventory(): void {
    this.inventoryHud.updateInventory();
  }

  private updateHUD(): void {
    const lvl = this.engine.getLevel();
    const player = this.engine.getPlayer();

    byId('hud-btn-back-to-editor')?.classList.toggle('hidden', !this.isTestPlaying());
    for (const id of ['hud-btn-prev', 'hud-btn-next']) byId(id)?.classList.toggle('hidden', this.isTestPlaying());
    setText(byId('hud-level-num'), String(lvl.number));
    setText(byId('hud-level-pass'), lvl.password);
    this.updatePasswordControls();
    const prevBtn = byId<HTMLButtonElement>('hud-btn-prev');
    if (prevBtn) {
      prevBtn.disabled = this.isEndlessActive()
        ? this.currentLevelIndex <= 0
        : ConfigRegistry.getLevels().length <= 1;
    }
    const levelTitle = this.resolveLevelTitle(lvl);
    const levelAuthor = lvl.author?.trim() ?? '';
    const authorLabel = levelAuthor ? t('hud.level.author.label', { author: levelAuthor }) : '';
    setText(byId('hud-level-name'), levelTitle);
    setText(byId('hud-level-author'), authorLabel);
    byId('hud-level-author')?.classList.toggle('hidden', !levelAuthor);
    const titleBox = byId('hud-level-name')?.parentElement;
    const fullTitle = authorLabel ? `${levelTitle} ${authorLabel}` : levelTitle;
    if (titleBox && titleBox.title !== fullTitle) {
      titleBox.title = fullTitle;
    }
    // The rules of the stored level: its time limit counts in the verdict of a converted level, which is cached.
    const rulesText = rulesLineText(timedSourceOf(lvl));
    const rulesEl = byId('hud-rules');
    setText(rulesEl, rulesText);
    if (rulesEl && rulesEl.title !== rulesText) rulesEl.title = rulesText;
    const targetsMode = showsTargetsCounter(lvl.winRule);
    const receiversMode = showsReceiversCounter(lvl.winRule);
    const progressMode = targetsMode || receiversMode;
    byId('hud-chips-label')?.classList.toggle('hidden', progressMode);
    byId('hud-targets-label')?.classList.toggle('hidden', !targetsMode);
    byId('hud-receivers-label')?.classList.toggle('hidden', !receiversMode);
    const progress = this.engine.getTargetsProgress();
    const receivers = receiversMode
      ? receiversProgress(this.engine.getTerrain(), this.epoxyEngine()?.getLitReceivers() ?? [])
      : null;
    const counter = receivers ? receivers.lit : targetsMode ? progress.covered : this.engine.getChipsRemaining();
    const chipsEl = byId('hud-chips-left');
    setText(
      chipsEl,
      receivers
        ? t('hud.stats.receivers_value.label', { lit: receivers.lit, total: receivers.total })
        : targetsMode
          ? t('hud.stats.targets_value.label', { covered: progress.covered, total: progress.total })
          : String(counter).padStart(HUD_COUNTER_DIGITS, '0')
    );
    // Same level and a better count: a chip was picked up, a target covered or a receiver lit.
    const improved = progressMode ? counter > this.hudChipsLeft : counter < this.hudChipsLeft;
    if (chipsEl && lvl.id === this.hudChipsLevelId && improved) {
      replayAnimation(chipsEl, HUD_BUMP_CLASS);
    }
    this.hudChipsLevelId = lvl.id;
    this.hudChipsLeft = counter;
    this.updateSolutionControls(lvl);
    this.updateTimer();
    this.updateTouchStrip(
      receivers
        ? { mode: 'receivers', lit: receivers.lit, total: receivers.total }
        : targetsMode
          ? { mode: 'targets', covered: progress.covered, total: progress.total }
          : { mode: 'chips', left: this.engine.getChipsRemaining() }
    );
    setText(byId('hud-score'), String(this.engine.getTotalScore()));
    setText(byId('hud-steps'), String(this.engine.getStepsCount()));

    this.updateInventory();
    this.updateHintBanner();
    this.updateStatusToast();

    if (this.renderer.isShowingMechanismLinks() && player.alive && !this.engine.isLevelCompleted()) {
      this.renderer.setObjectivePoint(this.nextObjective()?.point ?? null);
    }
    this.updateOverlay();
  }

  /** Hides every way to see or enter a level code when the pack has no real codes. */
  private updatePasswordControls(): void {
    const hidden = !packUsesPasswords(ConfigRegistry.getLevels());
    for (const id of PASSWORD_CONTROL_IDS) {
      byId(id)?.classList.toggle('hidden', hidden);
    }
  }

  /**
   * Disables the solution button of a level with nothing to play (hidden on the touch bar). On a CCLP engine level it also
   * starts the one read of the pack's solution file, once; the state it holds is only looked at here, never parsed.
   */
  private updateSolutionControls(lvl: CompiledLevel): void {
    this.readTwsFileOnce(lvl);
    const control = this.solutionControl();
    const desktopBtn = byId<HTMLButtonElement>('hud-btn-solution');
    if (desktopBtn) {
      desktopBtn.disabled = !control.enabled;
      desktopBtn.title = t(control.titleKey, control.titleParams);
    }
    this.syncMenuSolutionButton(control.enabled);
  }

  /** The options drawer also opens from the editor, where the solution would replay in the hidden play view. */
  private syncMenuSolutionButton(enabled: boolean): void {
    byId('mobile-btn-solution')?.classList.toggle('hidden', !enabled || this.activeMode !== 'play');
  }

  private updateTimer(): void {
    const timeEl = byId('hud-time-left');
    if (!timeEl) return;
    const lvl = this.engine.getLevel();
    const remSec = this.engine.getTimeRemainingSeconds();
    // A level without a time limit shows a sign, not a counter stuck at zero.
    setText(
      timeEl,
      lvl.timeLimitSeconds > 0
        ? String(remSec).padStart(HUD_COUNTER_DIGITS, '0')
        : t('hud.stats.time_unlimited.label')
    );
    const warnThreshold =
      ConfigRegistry.getGame().timing.lowTimeWarningSeconds ?? TIMING_DEFAULTS.lowTimeWarningSeconds;
    const isLowTime =
      lvl.timeLimitSeconds > 0 &&
      remSec > 0 &&
      remSec <= warnThreshold &&
      this.engine.getPlayer().alive &&
      !this.engine.isLevelCompleted();
    timeEl.classList.toggle('led-danger', isLowTime);
    timeEl.classList.toggle('led-amber', !isLowTime);
    // A toggle clock that holds the timer is shown under the counter.
    byId('hud-time-paused')?.classList.toggle('hidden', this.engine.isTimerPaused?.() !== true);

    if (isLowTime && !this.engine.isPaused() && remSec !== this.lastWarnedSecond) {
      this.lastWarnedSecond = remSec;
      AudioManager.playSfx('timer_warn');
    }
  }

  private updateHintBanner(): void {
    const hintBanner = byId('hint-banner');
    const hintText = byId('hint-text');
    if (!hintBanner || !hintText) return;
    if (this.engine.isPlayerOnHint()) {
      const lvl = this.engine.getLevel();
      const player = this.engine.getPlayer();
      const text = hintTextAt(lvl, player.x, player.y, (key) => t(key));
      setText(hintText, text);
      hintBanner.classList.toggle('hidden', !hintBannerVisible(text));
    } else {
      hintBanner.classList.add('hidden');
    }
  }

  private updateStatusToast(): void {
    const statusToast = byId('status-toast');
    if (!statusToast) return;
    const bannerKey = this.engine.getStatusBannerKey();
    let message: string | null = null;
    const twsPlayer = this.twsRun.player();
    if (twsPlayer !== null) {
      message = t(
        isTouchInput(window) ? 'hud.messages.tws_replaying_banner_touch.label' : 'hud.messages.tws_replaying_banner.label',
        twsPlayer.progress(this.engine.getTick())
      );
    } else if (this.replayRun.isRunning) {
      message = t(isTouchInput(window) ? 'hud.messages.replaying_banner_touch.label' : 'hud.messages.replaying_banner.label', {
        step: this.replayRun.step,
        total: this.replayRun.total
      });
    } else if (this.customStatusMessage) {
      message = this.customStatusMessage;
    } else if (bannerKey) {
      message = t(bannerKey);
    }
    // A replay step counter changes at every step: only its first appearance and the message that replaces it are announced.
    const showsStepCounter = twsPlayer !== null || this.replayRun.isRunning;
    statusToast.setAttribute('aria-live', showsStepCounter && this.toastShowsStepCounter ? 'off' : 'polite');
    this.toastShowsStepCounter = showsStepCounter;
    if (message !== null) {
      setText(statusToast, message);
    }
    statusToast.classList.toggle('hidden', message === null);
  }

  /** Toggles pause only while playing or paused: a dead or finished level must not be left paused behind its overlay. */
  private togglePauseIfPlaying(): void {
    if (!canTogglePause(this.computeOverlayState())) return;
    this.engine.togglePause();
  }

  /** A hidden tab keeps ticking with slowed timers: pause a level in progress, the Paused card waits on return. */
  private autoPauseOnHide(): void {
    if (
      shouldAutoPauseOnHide({
        hidden: document.hidden,
        playMode: this.activeMode === 'play',
        dialogOpen: isDialogOpen(),
        overlay: this.computeOverlayState(),
        replaying: this.replayActive()
      })
    ) {
      this.engine.setPaused(true);
      this.updateHUD();
    }
  }

  private computeOverlayState(): OverlayState {
    if (this.engine.isLevelCompleted()) return 'complete';
    if (!this.engine.getPlayer().alive) return 'dead';
    if (this.engine.isPaused()) return 'paused';
    return 'none';
  }

  private updateOverlay(): void {
    const overlay = byId('viewport-overlay');
    const ovTitle = byId('overlay-title');
    const ovSub = byId('overlay-subtitle');
    const ovExtra = byId('overlay-extra');
    const ovResumeBtn = byId('overlay-btn-resume');
    const ovNextBtn = byId('overlay-btn-next');
    const ovReplayBtn = byId('overlay-btn-replay');
    const ovUndoBtn = byId('overlay-btn-undo');
    const ovRetryBtn = byId('overlay-btn-retry');
    if (!overlay || !ovTitle || !ovSub || !ovExtra || !ovNextBtn || !ovUndoBtn) return;

    const state = this.computeOverlayState();
    const lvl = this.engine.getLevel();
    if (state !== 'complete') this.winReveal.cancel();
    const waiting = this.winReveal.pending;
    const win = state === 'complete' ? this.lastWin : null;
    const solutionWatched = win?.source === 'solution';
    const ending = state === 'complete' && !solutionWatched ? this.campaignEndNow() : null;
    let details: CardLine[] = [];

    if (solutionWatched) {
      setText(ovTitle, t('hud.messages.solution_done.label'));
      setText(ovSub, t('hud.messages.solution_not_counted.label'));
      setText(ovExtra, '');
    } else if (state === 'complete') {
      const levels = ConfigRegistry.getLevels();
      const finalWin = !this.isTestPlaying() && !this.isEndlessActive() && this.isOnLastLevel() && this.isPackFullyCompleted(levels);
      setText(
        ovTitle,
        finalWin
          ? t('hud.messages.all_levels_won.label', { name: this.activePackName() })
          : t('hud.messages.level_complete.label')
      );
      // A replay of a record counts nothing: no bonus and no score.
      const counted = win?.source !== 'record';
      const subtitleParts = [
        counted && isTimedLevel(lvl.timeLimitSeconds)
          ? t('hud.messages.time_bonus.label', { bonus: this.engine.getLastTimeBonus() })
          : '',
        this.highScoreStore.isUnsaved ? t('hud.messages.high_scores_unsaved.label') : ''
      ];
      setText(ovSub, subtitleParts.filter((part) => part !== '').join(' '));
      const medalTier = this.getMedalTierFor(this.engine.getTimeRemainingSeconds(), lvl.timeLimitSeconds);
      const medal = medalTier ? t(medalLabelKey(medalTier)) : '';
      const score = this.engine.getLastLevelScore();
      if (!counted) setText(ovExtra, medal);
      else {
        setText(
          ovExtra,
          medal
            ? t('hud.messages.level_score.label', { score, medal })
            : t('hud.messages.level_score_untimed.label', { score })
        );
      }
      if (win) details = winLines(win, this.winProgressLine(lvl));
      if (ending && ending.kind !== 'remaining') {
        details.push({ key: 'hud.messages.campaign_summary.label', params: { levels: ending.levels, steps: ending.steps } });
      }
    } else if (state === 'dead') {
      const player = this.engine.getPlayer();
      setText(ovTitle, t('hud.messages.level_lost.label'));
      setText(ovSub, player.deathReasonKey ? t(player.deathReasonKey) : '');
      setText(ovExtra, '');
    } else if (state === 'paused') {
      setText(ovTitle, t('hud.messages.paused.label'));
      setText(ovSub, t(isTouchInput(window) ? 'hud.messages.press_resume_touch.label' : 'hud.messages.press_resume.label'));
      setText(ovExtra, '');
    }

    this.renderCardLines(details);
    overlay.classList.toggle('hidden', state === 'none' || waiting);
    overlay.classList.toggle('end-win', state === 'complete');
    overlay.classList.toggle('end-dead', state === 'dead');
    if (waiting) {
      this.syncOverlayExtras();
      return;
    }
    const buttons = overlayButtons(
      state,
      this.isTestPlaying(),
      this.engine.canUndo(),
      this.touchOverlayActive,
      this.playtest.canRateWin()
    );
    ovResumeBtn?.classList.toggle('hidden', !buttons.resume);
    // The last room of the tutorial hands over to the campaign: Next would wrap to room 1.
    const offerPlayEpoxy =
      state === 'complete' &&
      !solutionWatched &&
      shouldOfferPlayEpoxy({
        activePackId: ConfigRegistry.getActivePackId(),
        onLastRoom: this.isOnLastLevel(),
        testPlaying: this.isTestPlaying(),
        endless: this.isEndlessActive()
      });
    const actions = winActions(buttons, solutionWatched, ending !== null);
    ovNextBtn.classList.toggle('hidden', !actions.next || offerPlayEpoxy);
    ovNextBtn.classList.toggle('primary', actions.nextIsMain);
    byId('overlay-btn-try')?.classList.toggle('hidden', !actions.tryIt);
    this.syncContinueButton(actions.campaign ? ending : null);
    // On the last level of a pack the button goes round to level 1 and says so; data-i18n follows, so a language switch keeps it.
    const nextKeys = nextButtonKeys({
      onLastLevel: this.isOnLastLevel(),
      levelCount: ConfigRegistry.getLevels().length,
      testPlaying: this.isTestPlaying(),
      endless: this.isEndlessActive(),
      tutorialEnd: ConfigRegistry.getActivePackId() === BUILTIN_PACK_IDS.TUTORIAL
    });
    if (ovNextBtn.getAttribute('data-i18n') !== nextKeys.label) {
      ovNextBtn.setAttribute('data-i18n', nextKeys.label);
      ovNextBtn.setAttribute('data-i18n-title', nextKeys.hint);
      ovNextBtn.textContent = t(nextKeys.label);
      ovNextBtn.title = t(nextKeys.hint);
    }
    // The tooltip names Enter, which presses the main button only.
    ovNextBtn.title = actions.nextIsMain ? t(nextKeys.hint) : '';
    const replayAvailable =
      this.engine.getTimedMoveHistory().length > 0 || this.storedReplayFor(this.engine.getLevel()) !== null;
    ovReplayBtn?.classList.toggle('hidden', !actions.replay || !replayAvailable);
    ovUndoBtn.classList.toggle('hidden', !buttons.undo);
    ovRetryBtn?.classList.toggle('hidden', !actions.retry);
    const kb = ConfigRegistry.getGame().keybindings;
    const keyHints = state === 'dead' && !isTouchInput(window);
    ovUndoBtn.classList.toggle('primary', state === 'dead');
    this.setKeyHint(ovUndoBtn, keyHints ? kb.undo[0] : null);
    this.setKeyHint(ovRetryBtn, keyHints ? kb.restart[0] : null);
    byId('overlay-btn-back-to-editor')?.classList.toggle('hidden', !buttons.backToEditor);
    byId('overlay-btn-rate')?.classList.toggle('hidden', !actions.rate);
    byId('overlay-btn-play-epoxy')?.classList.toggle('hidden', !offerPlayEpoxy);

    if (state === 'dead') this.placeDeathCard(overlay);
    else if (this.deathCardPlace) this.resetCardPlace(overlay);
    if (state !== this.overlayState) {
      this.overlayState = state;
      if (state !== 'none' && this.activeMode === 'play' && !isDialogOpen()) {
        firstVisibleOverlayAction(overlay, state)?.focus();
      }
    }
    this.syncOverlayExtras();
  }

  /** The progress line of a win; none for a test play or an endless run. */
  private winProgressLine(level: CompiledLevel): CardLine | null {
    if (this.isTestPlaying() || this.isEndlessActive()) return null;
    return progressLine({
      levels: ConfigRegistry.getLevels(),
      chapters: ConfigRegistry.getActivePackChapters(),
      levelId: level.id,
      solved: this.highScores,
      packName: this.activePackName(),
      translate: (key) => t(key)
    });
  }

  private renderCardLines(lines: readonly CardLine[]): void {
    const list = byId('overlay-details');
    if (!list) return;
    const texts = lines.map((line) => t(line.key, line.params));
    const signature = texts.join('\n');
    list.classList.toggle('hidden', texts.length === 0);
    if (list.dataset.signature === signature) return;
    list.dataset.signature = signature;
    list.replaceChildren(
      ...texts.map((text, index) => {
        const item = document.createElement('li');
        item.textContent = text;
        item.classList.toggle('highlight', Boolean(lines[index].highlight));
        return item;
      })
    );
  }

  /** Where the card leads after the last level of an own campaign, null elsewhere. */
  private campaignEndNow(): CampaignEnd | null {
    if (this.isTestPlaying() || this.isEndlessActive() || !this.isOnLastLevel()) return null;
    const packId = ConfigRegistry.getActivePackId();
    return campaignEnd({
      order: endOrderFor(packId, CAMPAIGN_CHAPTER_PACK_IDS, campaignOrderOf(ConfigRegistry.getGame())),
      packId,
      levels: ConfigRegistry.getLevels(),
      records: this.highScores,
      isAvailable: (packId) => ConfigRegistry.getAllPacks().some((pack) => pack.id === packId && pack.levels.length > 0)
    });
  }

  private syncContinueButton(ending: CampaignEnd | null): void {
    const button = byId('overlay-btn-continue');
    if (!button) return;
    button.classList.toggle('hidden', ending === null);
    if (ending === null) return;
    if (ending.kind === 'remaining') {
      setText(button, t('hud.messages.finish_remaining.action', { count: ending.count }));
      return;
    }
    const pack = ending.kind === 'nextPack' ? ConfigRegistry.getAllPacks().find((p) => p.id === ending.packId) : null;
    const name = pack ? this.getPackDisplayName(pack) : t('hud.messages.endless_mode.label');
    setText(button, t('hud.messages.continue_campaign.action', { name }));
  }

  private continueAfterCampaign(): void {
    const ending = this.campaignEndNow();
    if (!ending) return;
    if (ending.kind === 'remaining') {
      this.startLevelByIndex(ending.index);
    } else if (ending.kind === 'endless') {
      this.openProceduralModal();
    } else {
      ConfigRegistry.setActivePackId(ending.packId);
      this.refreshPackSelector();
      this.editorInstance?.refreshContext();
      this.startLevelByIndex(firstUnsolvedIndex(ConfigRegistry.getLevels(), this.highScores));
    }
  }

  /** Shows the key of an action on its button (drawn by the stylesheet, so a language switch keeps it). */
  private setKeyHint(button: HTMLElement | null, code: string | null): void {
    if (!button) return;
    if (code === null) {
      delete button.dataset.key;
      button.removeAttribute('aria-keyshortcuts');
      return;
    }
    const key = code.startsWith(KEY_CODE_PREFIX) ? code.slice(KEY_CODE_PREFIX.length) : code;
    button.dataset.key = key;
    button.setAttribute('aria-keyshortcuts', key);
  }

  private resetCardPlace(overlay: HTMLElement): void {
    this.deathCardPlace = null;
    for (const side of DEATH_CARD_SIDES) overlay.classList.remove(`card-${side}`);
    overlay.querySelector<HTMLElement>('.overlay-card')?.removeAttribute('style');
  }

  /**
   * Puts the death card away from the fatal cell, so that what killed the player stays in view. This runs every tick, and
   * placing the card again sends its scroll back to the top: it is placed again only when something it depends on changed.
   */
  private placeDeathCard(overlay: HTMLElement): void {
    const card = overlay.querySelector<HTMLElement>('.overlay-card');
    if (!card) return;
    const canvasRect = this.gameCanvas.getBoundingClientRect();
    const canvas = { getBoundingClientRect: () => canvasRect } as HTMLCanvasElement;
    const player = this.engine.getPlayer();
    const toGrid = (x: number, y: number): { x: number; y: number } | null => this.renderer.screenToGrid(canvas, x, y);
    const room = overlay.getBoundingClientRect();
    const signature = [
      canvasRect.left, canvasRect.top, canvasRect.width, canvasRect.height,
      room.left, room.top, room.width, room.height,
      player.x, player.y, card.innerHTML
    ].join('|');
    const placed = this.deathCardPlace;
    // The camera may still be gliding to the player when the card is first placed.
    if (placed?.signature === signature && (!placed.cell || cellStillAt(placed.cell, player, toGrid))) return;
    const cell = cellBox(canvasRect, player, toGrid);
    this.resetCardPlace(overlay);
    this.deathCardPlace = { signature, cell };
    if (!cell) return;
    const { side, space } = placeCard(room, cell, card.offsetHeight, DEATH_CARD_GAP_PX);
    overlay.classList.add(`card-${side}`);
    if (side === 'left' || side === 'right') card.style.maxWidth = `${Math.floor(space)}px`;
    else card.style.maxHeight = `${Math.floor(space)}px`;
  }

  // ---------------------------------------------------------------------------
  // Persistence
  // ---------------------------------------------------------------------------

  /** True while the level on screen is the one the editor sent to test play. */
  private isTestPlaying(): boolean {
    return this.testPlayLevel !== null && this.engine.getLevel() === this.testPlayLevel;
  }

  /** The stored replay of a level when it was recorded on the engine and rules version the level has now. */
  private storedReplayFor(level: CompiledLevel): TimedMove[] | null {
    return this.highScoreStore.storedReplayFor(level);
  }

  /** Forgets the best record and replay of a level. */
  private clearHighScore(levelId: string): void {
    this.highScoreStore.clear(levelId);
  }

  private recordHighScore(
    levelId: string,
    timeRemaining: number,
    steps: number,
    score: number,
    timedMoves: TimedMove[],
    level: CompiledLevel
  ): void {
    // A level with a limit that was played as a copy without it.
    const untimed = timedSourceOf(level) !== level;
    this.highScoreStore.record(levelId, timeRemaining, steps, score, timedMoves, level, untimed);
  }

  private loadHighScores(): void {
    this.highScoreStore.load();
  }

  /** The live high score records by level id. */
  private get highScores(): Record<string, StoredHighScore> {
    return this.highScoreStore.records;
  }

  private levelOnScreen(level: CompiledLevel): LevelOnScreen {
    return {
      levels: ConfigRegistry.getLevels(),
      currentIndex: this.currentLevelIndex,
      levelId: level.id,
      playedPackId: this.playedPackId,
      activePackId: ConfigRegistry.getActivePackId()
    };
  }

  /** The slot gets the level the win card leads to (Next, or Continue at a campaign end with unsolved levels) and the new total. */
  private saveWonProgress(level: CompiledLevel): void {
    const ending = this.campaignEndNow();
    const index = levelIndexAfterWin(this.levelOnScreen(level), ending?.kind === 'remaining' ? ending.index : null);
    if (index !== null) this.saveProgress(index);
  }

  private saveProgress(levelIndex: number = this.currentLevelIndex): void {
    try {
      const key = ConfigRegistry.getSaveSlotKey(ConfigRegistry.getActivePackId());
      localStorage.setItem(
        key,
        JSON.stringify({
          packId: ConfigRegistry.getActivePackId(),
          levelIndex,
          levelId: ConfigRegistry.getLevels()[levelIndex]?.id,
          totalScore: this.engine.getTotalScore()
        })
      );
    } catch {
      // Storage unavailable
      this.noteStorageFailure();
    }
  }

  private saveUserSettings(): void {
    try {
      const key = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.settingsKey);
      const settings: UserSettings = {
        locale: i18n.getLocale(),
        fov: this.renderer.getViewportTiles(),
        themeId: this.displaySelectors.autoTheme ? AUTO_THEME_ID : this.renderer.getThemeId(),
        graphicsStyle: this.renderer.getStyle(),
        lcdEnabled: this.renderer.getLcdPreference(),
        sokobanSkinEnabled: this.renderer.isSokobanSkinEnabled(),
        playerSkin: this.renderer.getPlayerSkin(),
        graphicsQuality: this.renderer.getQuality(),
        sfxEnabled: AudioManager.isSfxEnabled(),
        musicEnabled: AudioManager.isMusicEnabled(),
        sfxVolumePercent: AudioManager.getSfxVolumePercent(),
        musicVolumePercent: AudioManager.getMusicVolumePercent(),
        musicMode: AudioManager.getMusicMode(),
        musicCustomTracks: customIdsForStorage(
          AudioManager.getCustomTrackIds(),
          AudioManager.getTrackOptions().map((track) => track.id)
        ),
        dpadSide: this.dpadSide,
        touchControl: this.touchControl,
        hapticsEnabled: this.hapticsEnabled,
        timeLimitEnabled: this.timeLimit.enabled
      };
      localStorage.setItem(key, JSON.stringify(settings));
    } catch {
      // Storage unavailable
      this.noteStorageFailure();
    }
  }

  private loadUserSettings(): UserSettings {
    try {
      const key = ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.settingsKey);
      const raw = localStorage.getItem(key);
      if (!raw) return {};
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
      const settings = parsed as UserSettings;
      return {
        ...settings,
        graphicsStyle: parseGraphicsStyle(settings.graphicsStyle),
        playerSkin: parsePlayerSkin(settings.playerSkin),
        dpadSide: parseDpadSide(settings.dpadSide),
        touchControl: parseTouchControl(settings.touchControl),
        hapticsEnabled: parseHapticsEnabled(settings.hapticsEnabled),
        timeLimitEnabled: parseTimeLimitEnabled(settings.timeLimitEnabled)
      };
    } catch {
      return {};
    }
  }

  private hasSavedProgress(): boolean {
    try {
      const packId = ConfigRegistry.getActivePackId();
      return this.readSavedRaw(packId) !== null;
    } catch {
      return false;
    }
  }

  /** True when the seen flag is in persistent storage, or in session storage when that refuses writes. */
  private readOnboardingSeen(): boolean {
    return readSeenFlag(ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.onboardingSeenKey), ONBOARDING_STORES);
  }

  /** Remembers the first showing; strict private modes fall back to session storage. */
  private markOnboardingSeen(): void {
    this.onboardingShownThisSession = true;
    writeSeenFlag(ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.onboardingSeenKey), ONBOARDING_STORES);
  }

  private restoreSavedProgress(): void {
    const index = this.savedLevelIndex();
    if (index !== null) this.currentLevelIndex = index;
  }

  /** Raw save of a pack: its own slot, else the legacy shared slot when that one names the pack. */
  private readSavedRaw(packId: string): string | null {
    return pickSavedRaw(...this.readSaveSlots(packId), packId);
  }

  /** Stored text of a pack's own slot and of the legacy shared slot. */
  private readSaveSlots(packId: string): [string | null, string | null] {
    return [
      localStorage.getItem(ConfigRegistry.getSaveSlotKey(packId)),
      localStorage.getItem(ConfigRegistry.getStorageKey(ConfigRegistry.getGame().storage.saveSlotKey))
    ];
  }

  /** Total score kept for the pack being played; null when there is none. */
  private savedTotalScore(): number | null {
    try {
      const packId = ConfigRegistry.getActivePackId();
      return resumeTotalScore(packId, ...this.readSaveSlots(packId));
    } catch {
      // Storage unavailable
      return null;
    }
  }

  /** Resume point of the pack being played, from that pack's own slot; null when there is none. */
  private savedLevelIndex(): number | null {
    try {
      const packId = ConfigRegistry.getActivePackId();
      // The level id survives a reorder; an old save has none and falls back to its index.
      // A pack can shrink between releases: a stale index restarts the pack.
      return resumeLevelIndex(packId, ConfigRegistry.getLevels(), ...this.readSaveSlots(packId));
    } catch {
      // Storage unavailable
      return null;
    }
  }
}

/** Runs the install support without ever letting a failure reach the fatal error screen: the game is already up. */
function startInstallableAppSafely(): void {
  try {
    startInstallableApp();
  } catch (error) {
    console.error('Install support could not start:', error);
  }
}

/** Offline support and install behaviour; runs once the game is up, and never blocks it. */
function startInstallableApp(): void {
  const reloadButton = byId('btn-update-reload');
  const laterButton = byId('btn-update-later');
  const banner = byId('update-banner');
  const bannerLabel = byId('update-banner-label');
  void registerServiceWorker({
    production: import.meta.env.PROD,
    secureContext: window.isSecureContext,
    container: 'serviceWorker' in navigator ? (navigator.serviceWorker as unknown as WorkerContainer) : null,
    banner: {
      show: () => {
        // The text is set on show so the status region announces it.
        setText(bannerLabel, t('app.update.banner.label'));
        banner?.classList.remove('hidden');
      },
      hide: () => banner?.classList.add('hidden'),
      onReload: (handler) => reloadButton?.addEventListener('click', handler),
      onLater: (handler) => laterButton?.addEventListener('click', handler)
    },
    reload: () => window.location.reload(),
    onVisible: (handler) =>
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') handler();
      })
  });
  requestPersistentStorage({
    matchMedia: (query) => window.matchMedia(query),
    storage: navigator.storage,
    onInstalled: (handler) => window.addEventListener('appinstalled', handler)
  });
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new EpoxyApplication();
  app.init().then(startInstallableAppSafely).catch((err: unknown) => {
    console.error('Initialization failed:', err);
    showFatalErrorScreen(err);
  });
});

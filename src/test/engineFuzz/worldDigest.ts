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
 * A digest of the live EpoxyWorld, read field by field and NOT through captureState. The digest of gameEngineAdapter.ts hashes what
 * captureState returns, so a field that captureState leaves out can never show a difference there. This one reads the world itself, so a
 * field the undo snapshot or the restart forgets shows up as a digest mismatch.
 *
 * Every field of EpoxyWorld is classified in WORLD_FIELDS; a new field breaks the typecheck until it is classified. Not digested, because
 * it lives outside the world: the module-level WeakMaps keyed by the world, which are the bomb-removal one of the engine
 * (restoreBombRemovals; bombRemovalsApplied in epoxyMonsters.ts), freedByPress (epoxyMonsters.ts) and trapEjectionRuns (epoxyPlayer.ts).
 */

import { createHash } from 'node:crypto';
import type { GameEngine } from '../../core/GameEngine';
import type { EpoxyWorld } from '../../core/epoxy/epoxyWorld';
import { refreshBeams } from '../../core/epoxy/epoxyLasers';
import { canonicalStringify } from './canonicalStringify';

/**
 * How a world field is treated:
 * - state: gameplay state that undo and restart must give back exactly.
 * - derived: rebuilt from the state (beam caches, lookups, edge masks); compared after a refresh, never saved.
 * - static: the level definition, fixed for a load.
 * - transient: lives inside one call or one tick, or is a debug counter.
 */
export type WorldFieldKind = 'state' | 'derived' | 'static' | 'transient';

export const WORLD_FIELDS = {
  level: 'static',
  terrain: 'state',
  items: 'state',
  entities: 'state',
  cellIndex: 'transient',
  trapLinks: 'state',
  cloneLinks: 'state',
  player: 'state',
  parked: 'state',
  exitedPlayers: 'state',
  swappedIn: 'transient',
  shots: 'state',
  edgeMask: 'derived',
  blastedEdgeMask: 'state',
  ghostBar: 'state',
  cc2PadNets: 'static',
  ghostBarLoadSize: 'static',
  mirrorMove: 'state',
  underlays: 'static',
  coveredToggleBits: 'static',
  revealedCells: 'state',
  blockSplashes: 'state',
  blockExplosions: 'state',
  turnSpent: 'transient',
  swivelEntry: 'state',
  railCells: 'state',
  toggleParity: 'state',
  forceCycleTurn: 'state',
  litCharges: 'state',
  hasDynamite: 'static',
  hasForceCycle: 'static',
  hasToggleClock: 'static',
  timerPaused: 'state',
  pausedTicks: 'state',
  timerTicksRun: 'state',
  chipsRemaining: 'state',
  extraTimeSeconds: 'state',
  extraTimeTicks: 'state',
  levelBonusPoints: 'state',
  levelScoreMultiplier: 'state',
  levelCompleted: 'state',
  hasTurrets: 'static',
  hasLaunchers: 'static',
  hasShots: 'static',
  ccRules: 'static',
  cc3dPace: 'static',
  trapLatch: 'derived',
  trapCells: 'static',
  entityPassSeen: 'transient',
  ccMonsterClock: 'state',
  cc2PlayerView: 'state',
  ccGenerators: 'state',
  cc2DeferredSinkEdges: 'state',
  ccSlots: 'state',
  ccPlans: 'transient',
  ccArrivals: 'state',
  ccArrivalsRunning: 'transient',
  ccPassOpen: 'transient',
  cc2BeforePass: 'transient',
  cc2ReleaseFrame: 'transient',
  cc2SettleFrame: 'transient',
  cc2TickSerial: 'transient',
  cc2TrapEject: 'transient',
  cc2BlockEject: 'transient',
  cc2EjectListedBeforePresser: 'transient',
  cc2TickEndSinkFire: 'transient',
  cc2PrePassDone: 'state',
  cc2PrePassFire: 'transient',
  cc2InPrePass: 'transient',
  cc2DeferredJump: 'transient',
  cc2TeleportBumpKill: 'transient',
  cc2PressOrdinal: 'transient',
  cc2PressingBlockUid: 'transient',
  cc2WireFrameNext: 'state',
  cc2HeldForce: 'state',
  cc2HoldScope: 'transient',
  cc2KeyRefused: 'state',
  cc2PrePassArrived: 'transient',
  cc2PrePassStepping: 'transient',
  cc2PrePassFrame: 'transient',
  cc2PrePassMonsterFrame: 'transient',
  cc2PrePassStepFrame: 'transient',
  cc2ReleaserOrdinal: 'transient',
  cc2ReleaserFrame: 'transient',
  cc2ActorOrder: 'static',
  cc2PrePassPlayer: 'transient',
  cc2RffPre: 'transient',
  cc2RffMain: 'transient',
  cc2MirrorCadence: 'static',
  cc2PendingDecision: 'state',
  cc2TurnSeen: 'transient',
  cc2MovingAtDecision: 'transient',
  cc2PushedLate: 'transient',
  cc2TurnAhead: 'transient',
  cc2JetAtTurn: 'transient',
  cc2SkipTurn: 'transient',
  cc2ForcedStep: 'transient',
  cc2TrapEjection: 'transient',
  cc2IceMelters: 'transient',
  cc2ProbeKills: 'transient',
  cc2BrownHeld: 'state',
  cc2ToggledButtonCells: 'state',
  cc2YellowPadsAreItems: 'static',
  shotStepTicks: 'static',
  launcherLinks: 'static',
  inTick: 'transient',
  cc2BallLaunchUid: 'transient',
  firedLaunchers: 'state',
  playStartTick: 'state',
  signals: 'state',
  statusBannerKey: 'transient',
  nextEntityUid: 'state',
  rng: 'state',
  trapLinksByTrap: 'derived',
  holdTrapButtons: 'derived',
  targetCells: 'derived',
  teleportersByGroup: 'derived',
  laserEmitters: 'derived',
  laserReceivers: 'derived',
  laserGates: 'derived',
  plates: 'derived',
  holdDoors: 'derived',
  beamCells: 'derived',
  turretBeamCells: 'derived',
  litReceiverCells: 'derived',
  beamHasSlidingMirror: 'derived',
  beamDirty: 'transient',
  removedUids: 'transient',
  gridMutatedByMove: 'transient',
  rejectedPushMovedBlocks: 'transient',
  mirrorsMovedByMove: 'transient',
  mirrorsHeldBack: 'transient',
  chainPushCount: 'transient'
} satisfies Record<keyof EpoxyWorld, WorldFieldKind>;

/** The kinds a digest covers; 'static' and 'transient' are listed for completeness but compared only on request. */
export type WorldDigestKinds = readonly WorldFieldKind[];

/** Default selection: the gameplay state alone. */
const DEFAULT_KINDS: WorldDigestKinds = ['state'];

/** The signal runtime parts that are gameplay state; the network, defs and cell sets are static and edgeCounts is a diagnostic. */
function signalState(signals: NonNullable<EpoxyWorld['signals']>): unknown {
  return { state: signals.state, pending: signals.pending, carry: signals.carry, areaPending: signals.areaPending, lit: signals.lit };
}

/** One field value, as the digest sees it. */
function project(name: string, value: unknown): unknown {
  if (name === 'rng') return (value as EpoxyWorld['rng']).getState();
  if (name === 'signals' && value !== undefined) return signalState(value as NonNullable<EpoxyWorld['signals']>);
  return value;
}

/** The world of an engine, read in place (it is private to GameEngine). */
export function worldOf(engine: GameEngine): EpoxyWorld {
  return (engine as unknown as { w: EpoxyWorld }).w;
}

/** The canonical text of the selected field kinds, one line per field, before hashing; useful to name the field that differs. */
export function worldFieldTexts(engine: GameEngine, kinds: WorldDigestKinds = DEFAULT_KINDS): Record<string, string> {
  const world = worldOf(engine);
  // The beam caches are derived from the grid and the entities and are rebuilt lazily by the engine; bring them up to date first, as the
  // engine itself does before it reads them, so a walked engine and a fresh one are compared on the same footing.
  if (kinds.includes('derived')) refreshBeams(world);
  const texts: Record<string, string> = {};
  for (const name of Object.keys(WORLD_FIELDS).sort()) {
    if (!kinds.includes(WORLD_FIELDS[name as keyof typeof WORLD_FIELDS])) continue;
    texts[name] = canonicalStringify(project(name, (world as unknown as Record<string, unknown>)[name]));
  }
  if (kinds.includes('state')) {
    // Counters the engine keeps beside the world; read through the public getters.
    texts['engine.tick'] = canonicalStringify(engine.getTick());
    texts['engine.steps'] = canonicalStringify(engine.getStepsCount());
    texts['engine.totalScore'] = canonicalStringify(engine.getTotalScore());
  }
  return texts;
}

/** The hash of the selected field kinds of the live world. */
export function worldDigest(engine: GameEngine, kinds: WorldDigestKinds = DEFAULT_KINDS): string {
  return createHash('sha1').update(canonicalStringify(worldFieldTexts(engine, kinds))).digest('hex');
}

/** The names of the fields whose text differs between two engines, for a failure message. */
export function differingFields(a: GameEngine, b: GameEngine, kinds: WorldDigestKinds = DEFAULT_KINDS): string[] {
  const left = worldFieldTexts(a, kinds);
  const right = worldFieldTexts(b, kinds);
  return Object.keys({ ...left, ...right }).filter((name) => left[name] !== right[name]);
}

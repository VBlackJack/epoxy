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
import { GameEngine } from '../core/GameEngine';
import { CompiledLevel, UndoSnapshot } from '../core/types';
import { applySearchAction, DEFAULT_SEARCH_STATE_CAP, SearchAction, searchActions, searchStateKey } from './pilotSearch';

/** What is sealed: a block in a closed cell it cannot leave, or a player in a closed trap. */
export type SealedKind = 'block_in_toggle_wall' | 'block_in_hold_door' | 'block_in_trap' | 'player_in_trap';

/** One sealed situation of one state. */
export interface SealedSituation {
  kind: SealedKind;
  x: number;
  y: number;
}

export interface SealedScanOptions {
  /** Most states to visit; exceeding it throws, so a runaway proof fails loudly. */
  stateCap?: number;
  /** Offer the drop of held items as a move; true by default. */
  allowDrops?: boolean;
}

/** A reachable state with at least one sealed situation. */
export interface SealedState {
  /** The sealed situations of the state (for `player_in_trap`, only when the release is out of reach: see `scanSealedStates`). */
  situations: SealedSituation[];
  /** Whether some sequence of actions still wins from this state. */
  canWin: boolean;
  /** Shortest action sequence from the start to this state. */
  path: SearchAction[];
}

export interface SealedScan {
  /** Distinct settled states reached, the start included. */
  states: number;
  /** Every reachable state with a sealed situation, in discovery order. */
  sealed: SealedState[];
  /** The sealed states from which no sequence of actions wins: the ones a level must not leave unannounced. */
  sealedDead: SealedState[];
}

/**
 * The sealed situations of the engine's current state, read from the engine's own cell rules:
 * a block standing in a toggle wall that is closed (it cannot be pushed until the next flip), in a hold
 * door that is closed, or in a closed trap; and a player standing in a closed trap (`player_in_trap`: the
 * trap is closed at this moment, whether it can open again is decided by `scanSealedStates`, which sees
 * the other states). The engine is not changed.
 */
export function findSealedSituations(engine: GameEngine): SealedSituation[] {
  const found: SealedSituation[] = [];
  const terrain = engine.getTerrain();
  for (const entity of engine.getEntities()) {
    if (entity.kind !== 'block') continue;
    const tile = ConfigRegistry.getTile(terrain[entity.y]?.[entity.x]);
    const closedWall = !tile.passableByBlock && (tile.togglesTo !== undefined || tile.channelTogglesTo !== undefined);
    if (closedWall) found.push({ kind: 'block_in_toggle_wall', x: entity.x, y: entity.y });
    else if (tile.holdDoorOpen === false) found.push({ kind: 'block_in_hold_door', x: entity.x, y: entity.y });
    else if (engine.isCellClosedTrap(entity.x, entity.y)) found.push({ kind: 'block_in_trap', x: entity.x, y: entity.y });
  }
  const player = engine.getPlayer();
  if (engine.isCellClosedTrap(player.x, player.y)) found.push({ kind: 'player_in_trap', x: player.x, y: player.y });
  return found;
}

/**
 * Explores every state reachable from the engine's current one (same action model and state key as
 * `pilotSearch`), finds the states with a sealed situation and tells whether each can still win.
 * A player in a closed trap counts as sealed only when its release is unreachable: no state reachable
 * from it has the player out of a closed trap, so a trap that the player's own block on the brown
 * button opens, or that a wire opens, is not reported. The winning step leads to no stored state, and
 * a death or a refused move is not an edge. The engine is left in an unspecified state.
 */
export function scanSealedStates(engine: GameEngine | CompiledLevel, options: SealedScanOptions = {}): SealedScan {
  const world = engine instanceof GameEngine ? engine : loadEngine(engine);
  const cap = options.stateCap ?? DEFAULT_SEARCH_STATE_CAP;
  const allowDrops = options.allowDrops ?? true;
  const index = new Map<string, number>();
  const snapshots: UndoSnapshot[] = [];
  const situations: SealedSituation[][] = [];
  const parents: number[] = [];
  const parentActions: Array<SearchAction | null> = [];
  const predecessors: number[][] = [];
  const winning: boolean[] = [];

  const discover = (parent: number, action: SearchAction | null): number => {
    const key = searchStateKey(world);
    const known = index.get(key);
    if (known !== undefined) return known;
    if (snapshots.length >= cap) throw new Error(`sealed scan exceeded ${cap} states`);
    const id = snapshots.length;
    index.set(key, id);
    snapshots.push(world.captureState());
    situations.push(findSealedSituations(world));
    parents.push(parent);
    parentActions.push(action);
    predecessors.push([]);
    winning.push(false);
    return id;
  };

  discover(-1, null);
  for (let head = 0; head < snapshots.length; head++) {
    const from = snapshots[head];
    world.restoreState(from);
    const actions = searchActions(world, allowDrops);
    for (const action of actions) {
      world.restoreState(from);
      if (!applySearchAction(world, action)) continue;
      if (world.isLevelCompleted()) {
        if (world.getChipsRemaining() === 0) winning[head] = true;
        continue;
      }
      predecessors[discover(head, action)].push(head);
    }
  }

  const canWin = reachBackwards(predecessors, winning);
  // A state is free of its trap when the player is not in a closed trap there; the player in a trap is sealed when no free state follows.
  const freeOfTrap = situations.map((list) => !list.some((s) => s.kind === 'player_in_trap'));
  const canLeaveTrap = reachBackwards(predecessors, freeOfTrap);

  const sealed: SealedState[] = [];
  situations.forEach((list, id) => {
    const kept = list.filter((s) => s.kind !== 'player_in_trap' || !canLeaveTrap[id]);
    if (kept.length === 0) return;
    const path: SearchAction[] = [];
    for (let n = id; parents[n] >= 0; n = parents[n]) path.unshift(parentActions[n] as SearchAction);
    sealed.push({ situations: kept, canWin: canWin[id], path });
  });
  return { states: snapshots.length, sealed, sealedDead: sealed.filter((s) => !s.canWin) };
}

/** The states from which some state flagged in `targets` is reachable, the flagged ones included, walking the predecessor lists backwards. */
function reachBackwards(predecessors: number[][], targets: boolean[]): boolean[] {
  const reached = new Array<boolean>(targets.length).fill(false);
  const pending: number[] = [];
  targets.forEach((flag, id) => {
    if (flag) {
      reached[id] = true;
      pending.push(id);
    }
  });
  for (let head = 0; head < pending.length; head++) {
    for (const before of predecessors[pending[head]]) {
      if (reached[before]) continue;
      reached[before] = true;
      pending.push(before);
    }
  }
  return reached;
}

function loadEngine(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

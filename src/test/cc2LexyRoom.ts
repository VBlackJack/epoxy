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

import { GameEngine } from '../core/GameEngine';
import type { CloneLink, Direction, EntityPlacement, TrapLink } from '../core/types';
import { room } from './cc2Room';

/** A room of the CC2 engine written out cell by cell, as it was run in Lexy's Labyrinth (steam-strict). */
export interface LexyRoom {
  /** Terrain overrides, keyed "x,y". */
  terrain: Record<string, string>;
  /** Item overrides, keyed "x,y". */
  items?: Record<string, string>;
  entities: EntityPlacement[];
  player: { x: number; y: number; dir: Direction };
  trapLinks?: TrapLink[];
  cloneLinks?: CloneLink[];
}

/** The keys held at each tic (one key, or a held pair, most recent first), or null for none. */
export type HeldKeys = ReadonlyArray<Direction | readonly Direction[] | null>;

/** Loads the room on the CC2 engine. */
export function loadLexyRoom(spec: LexyRoom): GameEngine {
  const engine = new GameEngine();
  const base = room({ mode: 'cc2', terrain: spec.terrain, ...(spec.items ? { items: spec.items } : {}), entities: spec.entities });
  engine.loadLevel({
    ...base,
    playerStart: spec.player,
    trapLinks: spec.trapLinks ?? [],
    cloneLinks: spec.cloneLinks ?? []
  });
  return engine;
}

/** The cell "x,y" of the first entity of `type`, or "-" when none is left. */
export function cellOfType(engine: GameEngine, type: string): string {
  const found = engine.getEntities().find((e) => e.type === type);
  return found === undefined ? '-' : `${found.x},${found.y}`;
}

/** The cell "x,y" of the player. */
export function cellOfPlayer(engine: GameEngine): string {
  const p = engine.getPlayer();
  return `${p.x},${p.y}`;
}

/**
 * Plays `tics` tics, holding the key of `keys` for each one as the replay player does, and returns what `watch` reads after each tic.
 * Past the end of `keys` nothing is held.
 */
export function playRoom(engine: GameEngine, keys: HeldKeys, tics: number, watch: (engine: GameEngine) => string): string[] {
  const seen: string[] = [];
  for (let tic = 0; tic < tics; tic++) {
    const key = keys[tic] ?? null;
    if (key !== null) engine.attemptPlayerMoveHeld(typeof key === 'string' ? [key] : key);
    engine.tick();
    seen.push(watch(engine));
  }
  return seen;
}

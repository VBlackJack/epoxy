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

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { loadTestConfigs } from '../test/loadTestConfigs';
import { GameEngine } from './GameEngine';
import type { EpoxyWorld } from './epoxy/epoxyWorld';
import type { CompiledLevel, EntityPlacement } from './types';

const SIZE = 11;
const ROW = 5;
const PLAYER_X = 2;
const EXIT_X = 6;
const TIME_LIMIT_SECONDS = 100;
const MAX_TICKS = 40;
const GHOST_Y = 7;
const WAIT_TICKS = 3;
const LAUNCHER_KEY = '4,4';

function room(terrain: Array<[number, number, string]>, entities: EntityPlacement[]): CompiledLevel {
  const grid: string[][] = Array.from({ length: SIZE }, (_, y) =>
    Array.from({ length: SIZE }, (_, x) => (x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1 ? 'wall' : 'floor'))
  );
  for (const [x, y, id] of terrain) grid[y][x] = id;
  return {
    id: 'level_end_room',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: TIME_LIMIT_SECONDS,
    chipsRequired: 0,
    playerStart: { x: PLAYER_X, y: ROW, dir: 'E' },
    terrain: grid,
    items: Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => null)),
    entities,
    trapLinks: [],
    cloneLinks: []
  };
}

function world(engine: GameEngine): EpoxyWorld {
  return (engine as unknown as { w: EpoxyWorld }).w;
}

beforeEach(() => {
  loadTestConfigs();
});

describe('the tick that wins the level', () => {
  it('lets no creature kill a player who slid onto the exit', () => {
    const engine = new GameEngine();
    engine.loadLevel(
      room(
        [
          [3, ROW, 'ice'],
          [4, ROW, 'ice'],
          [5, ROW, 'ice'],
          [EXIT_X, ROW, 'exit']
        ],
        [{ type: 'ghost', x: EXIT_X, y: GHOST_Y, dir: 'N' }]
      )
    );
    // The ghost steps toward the exit cell in the very tick of the last slide step (a phase found by measure).
    for (let i = 0; i < WAIT_TICKS; i++) engine.tick();
    const ghost = engine.getEntities().find((e) => e.type === 'ghost');
    // Pins the phase: a speed change moves the ghost off this cell and fails here instead of passing vacuously.
    expect({ x: ghost?.x, y: ghost?.y }).toEqual({ x: EXIT_X, y: GHOST_Y });
    expect(engine.attemptPlayerMove('E')).toBe(true);
    for (let i = 0; i < MAX_TICKS && !engine.isLevelCompleted() && engine.getPlayer().alive; i++) engine.tick();
    expect(engine.isLevelCompleted()).toBe(true);
    expect(engine.getPlayer().alive).toBe(true);
  });
});

describe('the chain push count', () => {
  it('is back to 0 after the level is loaded again', () => {
    const engine = new GameEngine();
    const level = room([], [
      { type: 'ice_block', x: 3, y: ROW, dir: 'E' },
      { type: 'ice_block', x: 4, y: ROW, dir: 'E' }
    ]);
    engine.loadLevel(level);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    expect(engine.getChainPushCount()).toBe(1);
    engine.loadLevel(level);
    expect(engine.getChainPushCount()).toBe(0);
  });
});

describe('the fired launchers of an undo snapshot', () => {
  it('are carried by captureState and put back by restoreState', () => {
    const engine = new GameEngine();
    engine.loadLevel(room([], []));
    expect(engine.captureState().firedLaunchers).toBeUndefined();
    world(engine).firedLaunchers.add(LAUNCHER_KEY);
    const snap = engine.captureState();
    expect(snap.firedLaunchers).toEqual([LAUNCHER_KEY]);
    world(engine).firedLaunchers.clear();
    engine.restoreState(snap);
    expect([...world(engine).firedLaunchers]).toEqual([LAUNCHER_KEY]);
    engine.restoreState({ ...snap, firedLaunchers: undefined });
    expect(world(engine).firedLaunchers.size).toBe(0);
  });
});

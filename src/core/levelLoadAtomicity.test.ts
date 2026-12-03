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
 * A level that fails to start must leave the engine on the level it was playing: world, undo history and score untouched.
 * The failure is forced through the signal runtime, which is the part of the start that can throw on a malformed level.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn(), playStep: vi.fn() }
}));

const failure = vi.hoisted(() => ({ armed: false }));

vi.mock('./epoxy/epoxySignals', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./epoxy/epoxySignals')>();
  return {
    ...actual,
    createSignalRuntime: (...args: Parameters<typeof actual.createSignalRuntime>) => {
      if (failure.armed) throw new Error('signal runtime refused');
      return actual.createSignalRuntime(...args);
    }
  };
});

import { GameEngine } from './GameEngine';
import { ConfigRegistry } from '../config/ConfigRegistry';
import type { CompiledLevel } from './types';
import { loadTestConfigs } from '../test/loadTestConfigs';

/** Tile of the gray area button: a level that holds one gets a signal runtime at start. */
const GRAY_AREA_BUTTON = 'button_gray_area';

function openLevel(id: string): CompiledLevel {
  const { mapWidth, mapHeight } = ConfigRegistry.getGame().grid;
  return {
    id,
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { x: 2, y: 2, dir: 'S' },
    terrain: Array.from({ length: mapHeight }, (_, y) =>
      Array.from({ length: mapWidth }, (_, x) => (x === 0 || y === 0 || x === mapWidth - 1 || y === mapHeight - 1 ? 'wall' : 'floor'))
    ),
    items: Array.from({ length: mapHeight }, () => Array.from({ length: mapWidth }, () => null)),
    entities: [],
    trapLinks: [],
    cloneLinks: []
  };
}

function wiredLevel(id: string): CompiledLevel {
  const level = openLevel(id);
  level.terrain[5][5] = GRAY_AREA_BUTTON;
  return level;
}

function stepEast(engine: GameEngine): void {
  let waited = 0;
  while (!engine.attemptPlayerMove('E')) {
    engine.tick();
    if (++waited > 20) throw new Error('move refused');
  }
}

describe('level load atomicity', () => {
  beforeEach(() => {
    loadTestConfigs();
    failure.armed = false;
  });

  it('a load that throws leaves the level, undo, score and ticking as they were', () => {
    const engine = new GameEngine();
    engine.loadLevel(openLevel('atomic_a'), 1);
    stepEast(engine);
    for (let i = 0; i < 6; i++) engine.tick();
    stepEast(engine);
    const before = { x: engine.getPlayer().x, y: engine.getPlayer().y, tick: engine.getTick(), score: engine.getTotalScore(), last: engine.getLastLevelScore() };
    expect(engine.canUndo()).toBe(true);

    failure.armed = true;
    expect(() => engine.loadLevel(wiredLevel('atomic_b'), 1)).toThrow('signal runtime refused');
    failure.armed = false;

    expect(engine.getLevel().id).toBe('atomic_a');
    expect(engine.getPlayer().x).toBe(before.x);
    expect(engine.getPlayer().y).toBe(before.y);
    expect(engine.getTick()).toBe(before.tick);
    expect(engine.getTotalScore()).toBe(before.score);
    expect(engine.getLastLevelScore()).toBe(before.last);
    expect(engine.canUndo()).toBe(true);
    engine.tick();
    expect(engine.getTick()).toBe(before.tick + 1);
    expect(engine.undo()).toBe(true);
    expect(engine.getPlayer().x).toBeLessThan(before.x);
  });

  it('the same level loads once the failure is gone', () => {
    const engine = new GameEngine();
    engine.loadLevel(openLevel('atomic_a'), 1);
    failure.armed = true;
    expect(() => engine.loadLevel(wiredLevel('atomic_b'), 1)).toThrow();
    failure.armed = false;
    engine.loadLevel(wiredLevel('atomic_b'), 1);
    expect(engine.getLevel().id).toBe('atomic_b');
  });
});

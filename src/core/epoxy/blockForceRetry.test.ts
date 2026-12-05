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

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction, EntityPlacement } from '../types';
import { removeEntity } from './epoxyWorld';
import type { EpoxyWorld } from './epoxyWorld';

const SIZE = 11;
const ROW = 5;
const PLAYER_X = 1;
const BLOCK_X = 2;
const FORCE_X = 3;
const AHEAD_X = 4;
const TIME_LIMIT_SECONDS = 100;
const MAX_WAIT_TICKS = 40;
const RETRY_TICKS = 6;

function room(entities: EntityPlacement[], terrain: Array<[number, number, string]>): CompiledLevel {
  const cells: string[][] = Array.from({ length: SIZE }, (_, y) =>
    Array.from({ length: SIZE }, (_, x) => (x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1 ? 'wall' : 'floor'))
  );
  for (const [x, y, id] of terrain) cells[y][x] = id;
  return {
    id: 'force_retry_room',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: TIME_LIMIT_SECONDS,
    chipsRequired: 0,
    playerStart: { x: PLAYER_X, y: ROW, dir: 'E' },
    terrain: cells,
    items: Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => null)),
    entities,
    trapLinks: [],
    cloneLinks: []
  };
}

function load(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

function world(engine: GameEngine): EpoxyWorld {
  return (engine as unknown as { w: EpoxyWorld }).w;
}

function step(engine: GameEngine, dir: Direction): boolean {
  for (let waited = 0; waited <= MAX_WAIT_TICKS; waited++) {
    if (engine.getPlayer().moveCooldown === 0) return engine.attemptPlayerMove(dir);
    engine.tick();
  }
  throw new Error('the player never became able to move');
}

function blockX(engine: GameEngine): number {
  const block = engine.getEntities().find((e) => e.kind === 'block');
  if (!block) throw new Error('no block');
  return block.x;
}

function tickMany(engine: GameEngine, count: number): void {
  for (let i = 0; i < count; i++) engine.tick();
}

/** A native level: dirt block at BLOCK_X, force floor east at FORCE_X, a stationary turret (a monster) at AHEAD_X. */
function jammedRoom(extraTerrain: Array<[number, number, string]> = []): GameEngine {
  const entities: EntityPlacement[] = [
    { type: 'dirt_block', x: BLOCK_X, y: ROW, dir: 'E' },
    { type: 'turret_fixed', x: AHEAD_X, y: ROW, dir: 'N' }
  ];
  return load(room(entities, [[FORCE_X, ROW, 'force_e'], ...extraTerrain]));
}

beforeEach(() => {
  loadTestConfigs();
});

describe('Epoxy rules: a block whose force-floor step is refused stops and stays', () => {
  it('stops while a monster is in the way and stays on the conveyor after it leaves', () => {
    const engine = jammedRoom();
    expect(world(engine).ccRules).toBe(false);
    expect(step(engine, 'E')).toBe(true);
    tickMany(engine, RETRY_TICKS);
    expect(blockX(engine)).toBe(FORCE_X);
    const monster = engine.getEntities().find((e) => e.type === 'turret_fixed');
    if (!monster) throw new Error('no monster');
    removeEntity(world(engine), monster.uid);
    tickMany(engine, RETRY_TICKS);
    expect(blockX(engine)).toBe(FORCE_X);
    expect(step(engine, 'E')).toBe(true);
    tickMany(engine, RETRY_TICKS);
    expect(blockX(engine)).toBeGreaterThan(FORCE_X);
  });

  it('stays on the conveyor after a toggle wall ahead opens, until pushed again', () => {
    const engine = load(
      room([{ type: 'dirt_block', x: BLOCK_X, y: ROW, dir: 'E' }], [[FORCE_X, ROW, 'force_e'], [AHEAD_X, ROW, 'toggle_wall_closed']])
    );
    expect(world(engine).ccRules).toBe(false);
    expect(step(engine, 'E')).toBe(true);
    tickMany(engine, RETRY_TICKS);
    expect(blockX(engine)).toBe(FORCE_X);
    world(engine).terrain[ROW][AHEAD_X] = 'toggle_wall_open';
    tickMany(engine, RETRY_TICKS);
    expect(blockX(engine)).toBe(FORCE_X);
    expect(step(engine, 'E')).toBe(true);
    tickMany(engine, RETRY_TICKS);
    expect(blockX(engine)).toBeGreaterThan(FORCE_X);
  });
});

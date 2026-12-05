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

import { ConfigRegistry } from '../../config/ConfigRegistry';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { CHARGE_ITEM_ID, DYNAMITE_ITEM_ID, FLOOR_TILE_ID } from '../coreConstants';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, EntityPlacement, SignalLink, TrapLink } from '../types';
import { releaseButtonUnder, type EpoxyContext } from './epoxyWorld';

const SIZE = 15;
const TIME_LIMIT_SECONDS = 200;
const CENTRE = { x: 7, y: 7 };
const FAR_CELL = { x: 13, y: 13 };
const BUTTON = { x: 7, y: 6 };
const TRAP = { x: 10, y: 10 };
const PLATE_RED = { x: 12, y: 13 };
const WIRE_SOURCE = { x: 3, y: 11 };
const WIRED_DOOR = { x: 8, y: 7 };
const FREE_DOOR = { x: 3, y: 3 };
const MAX_WAIT_TICKS = 40;
const FUSE_MARGIN_TICKS = 120;
const FROZEN_TICKS = 100000;

interface Setup {
  terrain?: Array<[{ x: number; y: number }, string]>;
  entities?: EntityPlacement[];
  trapLinks?: TrapLink[];
  signalLinks?: SignalLink[];
}

function room(setup: Setup): CompiledLevel {
  const terrain: string[][] = Array.from({ length: SIZE }, (_, y) =>
    Array.from({ length: SIZE }, (_, x) => (x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1 ? 'wall' : FLOOR_TILE_ID))
  );
  for (const [cell, id] of setup.terrain ?? []) terrain[cell.y][cell.x] = id;
  const items: Array<Array<string | null>> = Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => null));
  return {
    id: 'trap_button_removal_room',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: TIME_LIMIT_SECONDS,
    chipsRequired: 0,
    playerStart: { ...CENTRE, dir: 'E' },
    terrain,
    items,
    entities: setup.entities ?? [],
    trapLinks: setup.trapLinks ?? [],
    cloneLinks: [],
    ...(setup.signalLinks === undefined ? {} : { signalLinks: setup.signalLinks })
  };
}

function contextOf(engine: GameEngine): EpoxyContext {
  return (engine as unknown as { ctx: EpoxyContext }).ctx;
}

function load(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  contextOf(engine).world.entities.forEach((e) => (e.cooldownTicks = FROZEN_TICKS));
  return engine;
}

function tickN(engine: GameEngine, count: number): void {
  for (let i = 0; i < count; i++) engine.tick();
}

function step(engine: GameEngine, dir: 'N' | 'S' | 'E' | 'W'): void {
  for (let waited = 0; waited <= MAX_WAIT_TICKS; waited++) {
    if (engine.getPlayer().moveCooldown === 0) {
      engine.attemptPlayerMove(dir);
      return;
    }
    engine.tick();
  }
  throw new Error('the player never became able to move');
}

/** Drops one charge item on the start cell, walks the player far away and runs the fuse out. */
function blastFromCentre(engine: GameEngine, itemId: string): void {
  engine.getPlayer().keys[itemId] = 1;
  expect(engine.dropItem(itemId)).toBe(true);
  contextOf(engine).world.player.x = FAR_CELL.x;
  contextOf(engine).world.player.y = FAR_CELL.y;
  tickN(engine, FUSE_MARGIN_TICKS);
}

const terrainAt = (engine: GameEngine, cell: { x: number; y: number }): string => engine.getTerrain()[cell.y][cell.x];

beforeEach(() => {
  loadTestConfigs();
});

describe('a destroyed device does nothing on native rules', () => {
  it('a blasted brown button no longer opens the trap it was linked to', () => {
    const engine = load(
      room({
        terrain: [
          [BUTTON, 'button_brown'],
          [TRAP, 'trap']
        ],
        trapLinks: [{ buttonX: BUTTON.x, buttonY: BUTTON.y, trapX: TRAP.x, trapY: TRAP.y }]
      })
    );
    expect(engine.isCellClosedTrap(TRAP.x, TRAP.y)).toBe(true);
    blastFromCentre(engine, DYNAMITE_ITEM_ID);
    expect(terrainAt(engine, BUTTON)).toBe(FLOOR_TILE_ID);
    // Stand on the floor the button left behind.
    contextOf(engine).world.player.x = BUTTON.x;
    contextOf(engine).world.player.y = BUTTON.y;
    tickN(engine, 2);
    expect(engine.isCellClosedTrap(TRAP.x, TRAP.y)).toBe(true);
  });

  it('a block destroyed on a brown button closes the open trap it held open', () => {
    const engine = load(
      room({
        terrain: [
          [BUTTON, 'button_brown'],
          [TRAP, 'trap_open']
        ],
        entities: [{ type: 'dirt_block', x: BUTTON.x, y: BUTTON.y, dir: 'S' }],
        trapLinks: [{ buttonX: BUTTON.x, buttonY: BUTTON.y, trapX: TRAP.x, trapY: TRAP.y }]
      })
    );
    expect(terrainAt(engine, TRAP)).toBe('trap_open');
    blastFromCentre(engine, CHARGE_ITEM_ID);
    expect(engine.getEntities().some((e) => e.x === BUTTON.x && e.y === BUTTON.y)).toBe(false);
    expect(terrainAt(engine, TRAP)).toBe(ConfigRegistry.getTile('trap_open').closesTo);
  });

  it('a non-presser removed from a brown button leaves the trap open for another reason open', () => {
    const engine = load(
      room({
        terrain: [
          [BUTTON, 'button_brown'],
          [TRAP, 'trap_open']
        ],
        entities: [{ type: 'wisp', x: BUTTON.x, y: BUTTON.y, dir: 'S' }],
        trapLinks: [{ buttonX: BUTTON.x, buttonY: BUTTON.y, trapX: TRAP.x, trapY: TRAP.y }]
      })
    );
    const world = contextOf(engine).world;
    const wisp = world.entities.find((e) => e.x === BUTTON.x && e.y === BUTTON.y);
    expect(wisp).toBeDefined();
    expect(ConfigRegistry.getEntityDef(wisp!.type)?.pressesPlates).toBe(false);
    releaseButtonUnder(world, wisp!);
    expect(terrainAt(engine, TRAP)).toBe('trap_open');
  });

  it('a blasted wired red door no longer keeps an unwired red door shut under a pressed red plate', () => {
    const engine = load(
      room({
        terrain: [
          [WIRE_SOURCE, 'signal_plate'],
          [WIRED_DOOR, 'hold_door_red_closed'],
          [FREE_DOOR, 'hold_door_red_closed'],
          [PLATE_RED, 'pressure_plate_red']
        ],
        signalLinks: [{ fromX: WIRE_SOURCE.x, fromY: WIRE_SOURCE.y, toX: WIRED_DOOR.x, toY: WIRED_DOOR.y }]
      })
    );
    blastFromCentre(engine, DYNAMITE_ITEM_ID);
    expect(terrainAt(engine, WIRED_DOOR)).toBe(FLOOR_TILE_ID);
    step(engine, 'W');
    tickN(engine, 2);
    expect(terrainAt(engine, FREE_DOOR)).toBe('hold_door_red_open');
  });
});

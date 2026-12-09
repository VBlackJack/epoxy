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
 * CC2 rules 53: in the settle right after a player's move, only the mover is read as having just begun a step onto a pink button
 * (Lexy button_pink is_emitting). A parked player resting on a pink button keeps pressing it, so the button never blinks and a
 * clone machine it feeds fires once. The mover who leaves by an exit hands control on, and the player now in control keeps pressing.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Cc2LevelData, Direction, PlayerCharacter } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const CC2_RECORD = { v: 1, sha256: 'ab'.repeat(32), file: 'one.c2m', order: 1, gridHash: 'x' } as Cc2LevelData;
const ROOM_WIDTH = 12;
const ROOM_HEIGHT = 6;
const ROW = 2;
const MOVER_X = 1;
const PARKED_X = 4;
const OTHER_X = 6;
const CLONER_X = 8;
const PINK = 'signal_plate';
const CLONE_MACHINE = 'clone_machine';
const BLOCK = 'dirt_block';
const EXIT = 'exit';
const PARKED_CHARACTER: PlayerCharacter = 'melinda';
const MAX_WAIT_TICKS = 60;
const SETTLE_TICKS = 40;

/** A walled CC2 room: the mover at MOVER_X, a parked player on a pink button wired to a clone machine holding a block facing east. */
function room(terrain: Array<[number, number, string]>, sourceX = PARKED_X): CompiledLevel {
  const grid: string[][] = Array.from({ length: ROOM_HEIGHT }, (_, y) =>
    Array.from({ length: ROOM_WIDTH }, (_, x) => (x === 0 || y === 0 || x === ROOM_WIDTH - 1 || y === ROOM_HEIGHT - 1 ? 'wall' : 'floor'))
  );
  grid[ROW][PARKED_X] = PINK;
  grid[ROW][CLONER_X] = CLONE_MACHINE;
  for (const [x, y, id] of terrain) grid[y][x] = id;
  const items: Array<Array<string | null>> = Array.from({ length: ROOM_HEIGHT }, () => Array.from({ length: ROOM_WIDTH }, () => null));
  return {
    id: 'cc2_rules_53',
    number: 1,
    password: 'R053',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { x: MOVER_X, y: ROW, dir: 'E' },
    extraPlayers: [{ x: PARKED_X, y: ROW, dir: 'E' as Direction, character: PARKED_CHARACTER }],
    terrain: grid,
    items,
    entities: [{ type: BLOCK, x: CLONER_X, y: ROW, dir: 'E' }],
    trapLinks: [],
    cloneLinks: [],
    signalLinks: [{ fromX: sourceX, fromY: ROW, toX: CLONER_X, toY: ROW }],
    cc2: CC2_RECORD
  };
}

function load(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

const run = (engine: GameEngine, ticks: number): void => {
  for (let i = 0; i < ticks; i++) engine.tick();
};

/** Walks the controlled player one step east, waiting out the cooldown of the step before; returns once the input is played. */
function stepEast(engine: GameEngine): void {
  for (let waited = 0; waited <= MAX_WAIT_TICKS; waited++) {
    if (engine.getPlayer().moveCooldown === 0) {
      engine.attemptPlayerMove('E');
      engine.tick();
      return;
    }
    engine.tick();
  }
  throw new Error('the player never became able to move');
}

const clonesOut = (engine: GameEngine): number => engine.getEntities().filter((e) => e.type === BLOCK && e.x !== CLONER_X).length;
const edges = (engine: GameEngine) => engine.getSignalEdgeCounts() as { rising: number; falling: number };

describe('CC2 rules 53: a parked player on a pink button keeps pressing it while another player moves', () => {
  it('never reads the button off and fires the clone machine once', () => {
    const engine = load(room([]));
    run(engine, SETTLE_TICKS);
    const fallingBefore = edges(engine).falling;
    const clonesBefore = clonesOut(engine);
    expect(clonesBefore).toBe(1);
    stepEast(engine);
    stepEast(engine);
    run(engine, SETTLE_TICKS);
    expect(engine.getPlayer().x).toBeGreaterThan(MOVER_X);
    expect(edges(engine).falling).toBe(fallingBefore);
    expect(clonesOut(engine)).toBe(clonesBefore);
  });

  it('still leaves the mover who just stepped onto a pink button uncounted until he settles', () => {
    const level = room([[MOVER_X + 1, ROW, PINK], [PARKED_X, ROW, 'floor']], MOVER_X + 1);
    const engine = load(level);
    run(engine, SETTLE_TICKS);
    const risingBefore = edges(engine).rising;
    stepEast(engine);
    expect(engine.getPlayer().x).toBe(MOVER_X + 1);
    expect(engine.getPlayer().moveCooldown).toBeGreaterThan(0);
    expect(edges(engine).rising).toBe(risingBefore);
    run(engine, MAX_WAIT_TICKS);
    expect(engine.getPlayer().moveCooldown).toBe(0);
    expect(edges(engine).rising).toBe(risingBefore + 1);
  });

  // The next controller waits out the exit step (cooldown running), so he reads off the button himself: the player who keeps
  // pressing here is a second parked player, who is neither the mover nor the one who takes control.
  it('keeps pressing when the mover leaves by an exit and control passes to another parked player', () => {
    const level = room([[MOVER_X + 1, ROW, EXIT]]);
    level.extraPlayers = [
      { x: PARKED_X, y: ROW, dir: 'E', character: PARKED_CHARACTER },
      { x: OTHER_X, y: ROW + 1, dir: 'E', character: PARKED_CHARACTER }
    ];
    const engine = load(level);
    run(engine, SETTLE_TICKS);
    const fallingBefore = edges(engine).falling;
    expect(clonesOut(engine)).toBe(1);
    stepEast(engine);
    run(engine, SETTLE_TICKS);
    expect(engine.getPlayer().x).not.toBe(MOVER_X + 1);
    expect(edges(engine).falling).toBe(fallingBefore);
    expect(clonesOut(engine)).toBe(1);
  });
});

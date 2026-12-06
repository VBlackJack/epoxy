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
 * Classic CC1 imports (frozen Lynx engine, tileRules.ts): the hint admits Chip only; chips, boots and the yellow and green keys
 * admit Chip only; red and blue keys admit everyone, and a monster or block arriving on a blue key destroys it.
 * Native rules keep the permissive behaviour.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { BlockPuzzleSolver } from '../BlockPuzzleSolver';
import { GameEngine } from '../GameEngine';
import type { Direction } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const TARGET_X = 5;
const MONSTER_START_X = 9;
const BLOCK_X = 3;
const PLAYER_X = 2;
const WALK_TICKS = 40;
const MAX_WAIT_TICKS = 40;
const SETTLE_TICKS = 60;
const MONSTER = 'pink_ball';
const BLOCK = 'dirt_block';
const BOOTS = ['boots_fire', 'boots_water', 'boots_ice', 'boots_force'];
const CHIP_ONLY_ITEMS = ['chip', ...BOOTS, 'key_yellow', 'key_green'];

interface Cell {
  terrain?: string;
  item?: string;
}

const cellKey = `${TARGET_X},${ROOM_ROW}`;

/** A monster walks west toward the cell; returns the westmost x it reached and the item left on the cell. */
function walkMonster(mode: RoomMode, cell: Cell): { minX: number; item: string | null } {
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode,
      startX: 1,
      terrain: cell.terrain === undefined ? {} : { [cellKey]: cell.terrain },
      items: cell.item === undefined ? {} : { [cellKey]: cell.item },
      entities: [{ type: MONSTER, x: MONSTER_START_X, y: ROOM_ROW, dir: 'W' }]
    })
  );
  let minX = MONSTER_START_X;
  for (let t = 0; t < WALK_TICKS; t++) {
    engine.tick();
    const mover = engine.getEntities().find((e) => e.type === MONSTER);
    if (mover !== undefined) minX = Math.min(minX, mover.x);
  }
  const grid = (engine as unknown as { w: { items: (string | null)[][] } }).w.items;
  return { minX, item: grid[ROOM_ROW][TARGET_X] };
}

/** The player pushes a block east onto the cell (the block starts next to the player). */
function pushBlock(mode: RoomMode, cell: Cell): { moved: boolean; item: string | null } {
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode,
      startX: PLAYER_X,
      terrain: cell.terrain === undefined ? {} : { [`${BLOCK_X + 1},${ROOM_ROW}`]: cell.terrain },
      items: cell.item === undefined ? {} : { [`${BLOCK_X + 1},${ROOM_ROW}`]: cell.item },
      entities: [{ type: BLOCK, x: BLOCK_X, y: ROOM_ROW, dir: 'E' }]
    })
  );
  for (let waited = 0; engine.getPlayer().moveCooldown !== 0; waited++) {
    if (waited > MAX_WAIT_TICKS) throw new Error('the player never became able to move');
    engine.tick();
  }
  engine.attemptPlayerMove('E' as Direction);
  for (let i = 0; i < SETTLE_TICKS; i++) engine.tick();
  const block = engine.getEntities().find((e) => e.type === BLOCK);
  const grid = (engine as unknown as { w: { items: (string | null)[][] } }).w.items;
  return { moved: block?.x === BLOCK_X + 1, item: grid[ROOM_ROW][BLOCK_X + 1] };
}

describe('classic rules: the hint admits Chip only', () => {
  it('bars a monster from the hint', () => {
    expect(walkMonster('cc', { terrain: 'hint' }).minX).toBe(TARGET_X + 1);
  });

  it('bars a block from the hint', () => {
    expect(pushBlock('cc', { terrain: 'hint' }).moved).toBe(false);
  });

  it('native rules: a monster walks over the hint and a block enters it', () => {
    expect(walkMonster('native', { terrain: 'hint' }).minX).toBeLessThan(TARGET_X + 1);
    expect(pushBlock('native', { terrain: 'hint' }).moved).toBe(true);
  });
});

describe('classic rules: red and blue keys admit monsters', () => {
  it('a monster crosses a red key and leaves it', () => {
    const result = walkMonster('cc', { item: 'key_red' });
    expect(result.minX).toBeLessThan(TARGET_X);
    expect(result.item).toBe('key_red');
  });

  it('a monster crosses a blue key and destroys it', () => {
    const result = walkMonster('cc', { item: 'key_blue' });
    expect(result.minX).toBeLessThan(TARGET_X);
    expect(result.item).toBeNull();
  });

  it.each(CHIP_ONLY_ITEMS)('a monster is still refused by %s', (item) => {
    expect(walkMonster('cc', { item }).minX).toBe(TARGET_X + 1);
  });
});

describe('classic rules: blocks and items', () => {
  it('a block enters a blue key and destroys it', () => {
    const result = pushBlock('cc', { item: 'key_blue' });
    expect(result.moved).toBe(true);
    expect(result.item).toBeNull();
  });

  it('a block enters a red key and leaves it', () => {
    const result = pushBlock('cc', { item: 'key_red' });
    expect(result.moved).toBe(true);
    expect(result.item).toBe('key_red');
  });

  it.each(CHIP_ONLY_ITEMS)('a block is refused by %s', (item) => {
    expect(pushBlock('cc', { item }).moved).toBe(false);
  });

  it('native rules: a block enters a blue key without destroying it', () => {
    const result = pushBlock('native', { item: 'key_blue' });
    expect(result.moved).toBe(true);
    expect(result.item).toBe('key_blue');
  });
});

describe('the block puzzle hint follows the classic hint bar', () => {
  const SOLVER_HINT_X = BLOCK_X + 1;
  const SOLVER_BUTTON_X = BLOCK_X + 2;
  const SOLVER_TRAP_X = BLOCK_X + 4;
  /** The linked trap sits off the lane, out of the block's reach. */
  const SOLVER_TRAP_Y = ROOM_ROW + 3;

  /** A closed corridor where the block reaches its button only across a hint cell. */
  function lane(mode: RoomMode): GameEngine {
    const terrain: Record<string, string> = {
      [`${SOLVER_HINT_X},${ROOM_ROW}`]: 'hint',
      [`${SOLVER_BUTTON_X},${ROOM_ROW}`]: 'button_brown',
      [`${SOLVER_TRAP_X},${SOLVER_TRAP_Y}`]: 'trap'
    };
    for (let x = 1; x <= SOLVER_BUTTON_X + 1; x++) {
      terrain[`${x},${ROOM_ROW - 1}`] = 'wall';
      terrain[`${x},${ROOM_ROW + 1}`] = 'wall';
    }
    terrain[`${SOLVER_BUTTON_X + 1},${ROOM_ROW}`] = 'wall';
    const level = room({
      mode,
      startX: PLAYER_X,
      terrain,
      entities: [{ type: 'dirt_block', x: BLOCK_X, y: ROOM_ROW, dir: 'E' }]
    });
    level.trapLinks = [{ buttonX: SOLVER_BUTTON_X, buttonY: ROOM_ROW, trapX: SOLVER_TRAP_X, trapY: SOLVER_TRAP_Y }];
    const engine = new GameEngine();
    engine.loadLevel(level);
    return engine;
  }

  it('offers no push across the hint on a classic level', () => {
    expect(BlockPuzzleSolver.hint(lane('cc'))).toBeNull();
  });

  it('offers the push across it on a native level', () => {
    expect(BlockPuzzleSolver.hint(lane('native'))).not.toBeNull();
  });
});

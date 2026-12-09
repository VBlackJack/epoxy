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
 * CC2 rules 61: on the CC2 engine the hook pulls a block off a brown button (Lexy can_pull has no plate check), a player holding the
 * foil bumps the walls of the teleport exits the search checks, a monster takes a lone yellow teleporter, and a ghost holding the
 * hiking boots packs down the dirt it arrives on. The classic rules keep their behaviour.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { CC2_ENTITY_TOOL_CAPACITY, HIKING_BOOTS_ITEM_ID } from '../coreConstants';
import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { Direction } from '../types';
import type { EpoxyWorld } from './epoxyWorld';

const HOOK = 'boots_pull';
const FOIL = 'steel_foil';
const BUTTON = 'button_brown';
const WALL = 'wall';
const STEEL = 'steel_wall';
const PAD = 'teleport_forward';
const PAD_ITEM = 'teleport_yellow_item';
const DIRT = 'dirt';
const FLOOR = 'floor';
const BLOCK = 'dirt_block';
const MAX_WAIT_TICKS = 40;
const SETTLE_TICKS = 30;
const PLAYER_X = 4;
const PAD_A = { x: 3, y: ROOM_ROW };
const PAD_B = { x: 9, y: 3 };
const MONSTER_X = 9;
const MONSTER_TICKS = 24;
const FULL_BELT_FILLER = 'boots_fire';

beforeEach(() => {
  loadTestConfigs();
});

const worldOf = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

/** Waits until the player may move, then tries the step. */
function step(engine: GameEngine, dir: Direction): boolean {
  for (let waited = 0; waited <= MAX_WAIT_TICKS; waited++) {
    if (engine.getPlayer().moveCooldown === 0) return engine.attemptPlayerMove(dir);
    engine.tick();
  }
  throw new Error('the player never became able to move');
}

function settle(engine: GameEngine): void {
  for (let i = 0; i < SETTLE_TICKS; i++) engine.tick();
}

/** The column of the block after the hooked player steps east off a block resting on a brown button. */
function blockColumnAfterPull(mode: RoomMode): number {
  const engine = new GameEngine();
  engine.loadLevel({
    ...room({ mode, startX: PLAYER_X, dir: 'E', terrain: { [`${PLAYER_X - 1},${ROOM_ROW}`]: BUTTON } }),
    entities: [{ type: BLOCK, x: PLAYER_X - 1, y: ROOM_ROW, dir: 'S' }]
  });
  engine.getPlayer().boots.add(HOOK);
  step(engine, 'E');
  settle(engine);
  return engine.getEntities()[0].x;
}

describe('CC2 rules 61: the hook and a brown button', () => {
  it('pulls the block off the button on the CC2 engine', () => {
    expect(blockColumnAfterPull('cc2')).toBe(PLAYER_X);
  });

  it('keeps the block on the button under the Epoxy rules', () => {
    expect(blockColumnAfterPull('native')).toBe(PLAYER_X - 1);
  });
});

describe('CC2 rules 61: the foil at a teleport exit', () => {
  function exitWallAfterJump(mode: RoomMode, foil: boolean): string {
    const engine = new GameEngine();
    const exit = `${PAD_B.x + 1},${PAD_B.y}`;
    engine.loadLevel(room({ mode, startX: PAD_A.x - 1, dir: 'E', terrain: { [`${PAD_A.x},${PAD_A.y}`]: PAD, [`${PAD_B.x},${PAD_B.y}`]: PAD, [exit]: WALL } }));
    if (foil) engine.getPlayer().boots.add(FOIL);
    step(engine, 'E');
    settle(engine);
    return worldOf(engine).terrain[PAD_B.y][PAD_B.x + 1];
  }

  it('turns the wall at a tried exit to steel for a player holding the foil', () => {
    expect(exitWallAfterJump('cc2', true)).toBe(STEEL);
  });

  it('leaves the wall alone without the foil, and on the classic rules', () => {
    expect(exitWallAfterJump('cc2', false)).toBe(WALL);
    expect(exitWallAfterJump('cc', true)).toBe(WALL);
  });
});

describe('CC2 rules 61: a monster and a lone yellow teleporter', () => {
  /** Two pads at load (the latch), then the second one goes: the monster's pad is the only one left. */
  function loneYellowPad(held: string[]): { engine: GameEngine; padX: number } {
    const padX = MONSTER_X - 2;
    const engine = new GameEngine();
    engine.loadLevel({
      ...room({ mode: 'cc2', terrain: { [`${padX},${ROOM_ROW}`]: PAD, [`${PAD_B.x},${PAD_B.y}`]: PAD } }),
      entities: [{ type: 'pink_ball', x: MONSTER_X, y: ROOM_ROW, dir: 'W' }]
    });
    worldOf(engine).terrain[PAD_B.y][PAD_B.x] = FLOOR;
    engine.getEntities()[0].heldTools = held;
    for (let i = 0; i < MONSTER_TICKS; i++) engine.tick();
    return { engine, padX };
  }

  it('takes the pad onto its belt', () => {
    const { engine, padX } = loneYellowPad([]);
    expect(worldOf(engine).terrain[ROOM_ROW][padX]).toBe(FLOOR);
    expect(engine.getEntities()[0].heldTools).toContain(PAD_ITEM);
  });

  it('refuses the pad when its belt is full and the oldest tool is a pad, off plain floor', () => {
    const full = [PAD_ITEM, ...Array.from({ length: CC2_ENTITY_TOOL_CAPACITY - 1 }, () => FULL_BELT_FILLER)];
    const { engine, padX } = loneYellowPad(full);
    expect(worldOf(engine).terrain[ROOM_ROW][padX]).toBe(PAD);
    expect(engine.getEntities()[0].heldTools).toEqual(full);
  });
});

describe('CC2 rules 61: a ghost holding the hiking boots', () => {
  function dirtAfterGhost(held: string[] | undefined): string {
    const dirtX = MONSTER_X - 1;
    const engine = new GameEngine();
    engine.loadLevel({
      ...room({ mode: 'cc2', terrain: { [`${dirtX},${ROOM_ROW}`]: DIRT } }),
      entities: [{ type: 'ghost', x: MONSTER_X, y: ROOM_ROW, dir: 'W' }]
    });
    if (held !== undefined) engine.getEntities()[0].heldTools = held;
    for (let i = 0; i < MONSTER_TICKS; i++) engine.tick();
    return worldOf(engine).terrain[ROOM_ROW][dirtX];
  }

  it('packs the dirt down to floor', () => {
    expect(dirtAfterGhost([HIKING_BOOTS_ITEM_ID])).toBe(FLOOR);
  });

  it('leaves the dirt when it holds no hiking boots', () => {
    expect(dirtAfterGhost(undefined)).toBe(DIRT);
    expect(dirtAfterGhost([])).toBe(DIRT);
  });
});

describe('CC2 rules 61: a monster among several yellow teleporters', () => {
  it('takes the pad it stands on when every other exit fails', () => {
    const padX = MONSTER_X - 2;
    const walls: Record<string, string> = {};
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) walls[`${PAD_B.x + dx},${PAD_B.y + dy}`] = WALL;
    const engine = new GameEngine();
    engine.loadLevel({
      ...room({ mode: 'cc2', terrain: { [`${padX},${ROOM_ROW}`]: PAD, [`${PAD_B.x},${PAD_B.y}`]: PAD, ...walls } }),
      entities: [{ type: 'pink_ball', x: MONSTER_X, y: ROOM_ROW, dir: 'W' }]
    });
    for (let i = 0; i < MONSTER_TICKS; i++) engine.tick();
    expect(worldOf(engine).terrain[ROOM_ROW][padX]).toBe(FLOOR);
    expect(worldOf(engine).terrain[PAD_B.y][PAD_B.x]).toBe(PAD);
    expect(engine.getEntities()[0].heldTools).toContain(PAD_ITEM);
  });
});

describe('CC2 rules 61: a full belt whose oldest tool is a yellow pad', () => {
  const FULL = [PAD_ITEM, ...Array.from({ length: CC2_ENTITY_TOOL_CAPACITY - 1 }, () => FULL_BELT_FILLER)];
  const ITEM_X = MONSTER_X - 1;

  function rollOver(item: string, ground: string): { engine: GameEngine } {
    const engine = new GameEngine();
    engine.loadLevel({
      ...room({ mode: 'cc2', terrain: { [`${ITEM_X},${ROOM_ROW}`]: ground }, items: { [`${ITEM_X},${ROOM_ROW}`]: item } }),
      entities: [{ type: 'rolling_ball', x: MONSTER_X, y: ROOM_ROW, dir: 'W' }]
    });
    engine.getEntities()[0].heldTools = [...FULL];
    for (let i = 0; i < MONSTER_TICKS; i++) engine.tick();
    return { engine };
  }

  it('takes a new tool on floor and sets the pad down as terrain', () => {
    const { engine } = rollOver('boots_force', FLOOR);
    const tools = engine.getEntities()[0].heldTools ?? [];
    expect(tools).toContain('boots_force');
    expect(tools).not.toContain(PAD_ITEM);
    expect(worldOf(engine).terrain[ROOM_ROW][ITEM_X]).toBe(PAD);
  });

  it('refuses a new tool off plain floor', () => {
    const { engine } = rollOver('boots_force', 'gravel');
    expect(engine.getEntities()[0].heldTools).toEqual(FULL);
  });

  it('takes a key even off plain floor', () => {
    const { engine } = rollOver('key_blue', 'gravel');
    expect(engine.getEntities()[0].heldKeys).toContain('key_blue');
    expect(engine.getEntities()[0].heldTools).toEqual(FULL);
  });
});

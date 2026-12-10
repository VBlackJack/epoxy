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
 * CC2 rules 63: on the CC2 engine the hook pull of the player does not move the block at once. The block takes the pull as its own move at
 * its own turn of the pass (Lexy pull sets pending_push and the decision, game.js 2127-2146; taken at 1703-1710): the same pass when the
 * block is listed before the player (it acts after him in the reverse list order), the next pass when it is listed after him and its turn
 * already went. A refused pull leaves the block where it
 * was. Epoxy rules and the CC3D pace keep the immediate pull.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { CONVERTED_ID_SUFFIX } from '../cc3d/cc3dConstants';
import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction, EntityPlacement } from '../types';

const HOOK_BOOTS = 'boots_pull';
const DIRT_BLOCK = 'dirt_block';
const ARROW_BLOCK = 'arrow_block_one';
const BALL = 'pink_ball';
const CHIP = 'chip';
const PLAYER_X = 3;
const WEST_X = PLAYER_X - 1;
const EAST_X = PLAYER_X + 1;
/** The cell the player leaves, which the pulled block takes. */
const VACATED = { x: PLAYER_X, y: ROOM_ROW };
const PARKED_PLAYER = { x: 10, y: 2 };
const BALL_ROW = ROOM_ROW - 1;
/** Ticks the settled scenes run after the pull, long enough for a missed move to show. */
const FOLLOW_TICKS = 4;

beforeEach(() => {
  loadTestConfigs();
});

const blockOf = (engine: GameEngine, type = DIRT_BLOCK) => engine.getEntities().find((e) => e.type === type);
const cellOf = (e: { x: number; y: number } | undefined) => (e === undefined ? undefined : { x: e.x, y: e.y });

/** A room with the hook on the player at PLAYER_X and `entities`, loaded as `level` (a variant of the room when given). */
function hooked(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  engine.getPlayer().boots.add(HOOK_BOOTS);
  return engine;
}

const pullRoom = (mode: RoomMode, entities: EntityPlacement[]): CompiledLevel => room({ mode, startX: PLAYER_X, entities });
const blockAt = (x: number, type = DIRT_BLOCK, dir: Direction = 'S'): EntityPlacement => ({ type, x, y: ROOM_ROW, dir });

describe('CC2 engine: the hook pull moves the block at its own turn', () => {
  it('moves a block listed before the player (it acts after him) in the same pass', () => {
    const engine = hooked(pullRoom('cc2', [blockAt(WEST_X)]));
    expect(engine.attemptPlayerMove('E')).toBe(true);
    engine.tick();
    expect(engine.getPlayer().x).toBe(EAST_X);
    expect(cellOf(blockOf(engine))).toEqual(VACATED);
  });

  it('moves a block whose turn already went (listed after the player) in the next pass', () => {
    const engine = hooked(pullRoom('cc2', [blockAt(EAST_X)]));
    expect(engine.attemptPlayerMove('W')).toBe(true);
    engine.tick();
    expect(engine.getPlayer().x).toBe(WEST_X);
    expect(cellOf(blockOf(engine))).toEqual({ x: EAST_X, y: ROOM_ROW });
    engine.tick();
    expect(cellOf(blockOf(engine))).toEqual(VACATED);
  });

  it('leaves a block the pull refuses where it is, and no pull comes back later', () => {
    const engine = hooked(pullRoom('cc2', [blockAt(WEST_X, ARROW_BLOCK, 'N')]));
    expect(engine.attemptPlayerMove('E')).toBe(true);
    for (let t = 0; t < FOLLOW_TICKS; t++) {
      engine.tick();
      expect(cellOf(blockOf(engine, ARROW_BLOCK))).toEqual({ x: WEST_X, y: ROOM_ROW });
    }
  });

  it('holds a cell the pull is vacating against a ball that decides in the same pass, which then bounces', () => {
    // Two players: the entity pass runs without actor order, and the player's step is made before the decisions.
    const base = pullRoom('cc2', [blockAt(WEST_X), { type: BALL, x: WEST_X, y: BALL_ROW, dir: 'S' }]);
    const engine = hooked({ ...base, extraPlayers: [{ ...PARKED_PLAYER, dir: 'E', character: CHIP }] });
    expect(engine.attemptPlayerMove('E')).toBe(true);
    engine.tick();
    const ball = blockOf(engine, BALL);
    expect(cellOf(blockOf(engine))).toEqual(VACATED);
    expect(ball?.x).toBe(WEST_X);
    expect(ball?.y).toBeLessThan(BALL_ROW);
  });

  it('defers the pull of a block listed after the player to the next pass when the player moves ahead of the pass', () => {
    // Two players: no actor order, the player's step is made before the entity pass, and the block listed after him had its slot already.
    const base = pullRoom('cc2', [blockAt(EAST_X)]);
    const engine = hooked({ ...base, extraPlayers: [{ ...PARKED_PLAYER, dir: 'E', character: CHIP }] });
    expect(engine.attemptPlayerMove('W')).toBe(true);
    engine.tick();
    expect(engine.getPlayer().x).toBe(WEST_X);
    expect(cellOf(blockOf(engine))).toEqual({ x: EAST_X, y: ROOM_ROW });
    engine.tick();
    expect(cellOf(blockOf(engine))).toEqual(VACATED);
  });
});

describe('Epoxy rules and the CC3D pace keep the immediate pull', () => {
  it.each([
    ['the native rules', (): CompiledLevel => pullRoom('native', [blockAt(WEST_X)])],
    ['the classic rules', (): CompiledLevel => pullRoom('cc', [blockAt(WEST_X)])],
    ['a converted CC3D level', (): CompiledLevel => ({ ...pullRoom('native', [blockAt(WEST_X)]), id: `lane${CONVERTED_ID_SUFFIX}` })]
  ])('pulls at the step on %s', (_name, make) => {
    const engine = hooked(make());
    expect(engine.attemptPlayerMove('E')).toBe(true);
    expect(cellOf(blockOf(engine))).toEqual(VACATED);
  });
});

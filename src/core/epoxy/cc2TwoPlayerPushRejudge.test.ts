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
 * CC2 engine, rules 41: a step the player chose himself pushes the block at Lexy's decision time, and the move is judged again
 * afterwards (game.js:2020-2036 comment), so a pop-up wall the pushed block left bars him. A level with several players has no
 * separate decision push in Epoxy, so its step stands for it (CC2LP1 031, there with a dirt block). A step taken by a slide still
 * walks in (spring mining).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, room } from '../../test/cc2Room';
import { idleTicks, playMove } from '../../test/cc2Play';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel } from '../types';
import type { EpoxyWorld } from './epoxyWorld';

const START_X = 2;
const BLOCK_X = 3;
const OTHER_X = 9;
const OTHER_Y = ROOM_ROW + 3;
const POPUP_WALL = 'popup_wall_cc2';
const BLOCK = 'ice_block';
const SETTLE_TICKS = 12;
const SLIDE_BLOCK_X = 5;

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

beforeEach(() => {
  loadTestConfigs();
});

function level(twoPlayers: boolean, blockX = BLOCK_X): CompiledLevel {
  const terrain: Record<string, string> = { [`${blockX},${ROOM_ROW}`]: POPUP_WALL };
  // A block further away is reached over ice: the slide step pushes it.
  for (let x = START_X + 1; x < blockX; x++) terrain[`${x},${ROOM_ROW}`] = 'ice';
  const base = room({
    mode: 'cc2',
    startX: START_X,
    terrain,
    entities: [{ type: BLOCK, x: blockX, y: ROOM_ROW, dir: 'E' }]
  });
  return twoPlayers ? { ...base, extraPlayers: [{ x: OTHER_X, y: OTHER_Y, dir: 'W', character: 'chip' }] } : base;
}

function pushEast(twoPlayers: boolean, blockX = BLOCK_X): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level(twoPlayers, blockX));
  playMove(engine, 'E');
  idleTicks(engine, SETTLE_TICKS);
  return engine;
}

describe('CC2 engine: a chosen push off a pop-up wall is judged again', () => {
  it('on a level with two players, the player stays behind the wall the block left', () => {
    const engine = pushEast(true);
    expect(world(engine).cc2ActorOrder).toBeUndefined();
    expect(engine.getEntities().find((e) => e.type === BLOCK)?.x).toBe(BLOCK_X + 1);
    expect(engine.getTerrain()[ROOM_ROW][BLOCK_X]).toBe('wall');
    expect(engine.getPlayer().x).toBe(START_X);
    expect(engine.getPlayer().y).toBe(ROOM_ROW);
  });

  it('on a level with two players, a slide step still walks into the cell the block left', () => {
    const engine = pushEast(true, SLIDE_BLOCK_X);
    expect(engine.getTerrain()[ROOM_ROW][SLIDE_BLOCK_X]).toBe('wall');
    expect(engine.getPlayer().x).toBe(SLIDE_BLOCK_X);
  });

  it('on a level with one player, the decision push gives the same result', () => {
    const engine = pushEast(false);
    expect(world(engine).cc2ActorOrder).toBe(true);
    expect(engine.getEntities().find((e) => e.type === BLOCK)?.x).toBe(BLOCK_X + 1);
    expect(engine.getTerrain()[ROOM_ROW][BLOCK_X]).toBe('wall');
    expect(engine.getPlayer().x).toBe(START_X);
  });
});

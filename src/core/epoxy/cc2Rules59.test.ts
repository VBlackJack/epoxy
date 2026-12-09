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
 * CC2 rules 59: on the CC2 engine a monster holding the steel foil turns a wall to steel when it probes it, as the player does (Lexy
 * wall.on_bumped fires in the decision, move and teleport checks). The classic rules keep the wall as it was.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { Direction } from '../types';
import type { EpoxyWorld } from './epoxyWorld';

const FOIL = 'steel_foil';
const WALL = 'wall';
const STEEL = 'steel_wall';
const BALL_X = 9;
const WALL_X = BALL_X - 1;
const PLAYER_WALL_X = 4;
const PLAYER_STEPS = 4;
const PLAYER_START_X = 2;
const MONSTER_TICKS = 12;
const MAX_WAIT_TICKS = 40;

beforeEach(() => {
  loadTestConfigs();
});

/** Waits until the player may move, then tries the step. */
function step(engine: GameEngine, dir: Direction): boolean {
  for (let waited = 0; waited <= MAX_WAIT_TICKS; waited++) {
    if (engine.getPlayer().moveCooldown === 0) return engine.attemptPlayerMove(dir);
    engine.tick();
  }
  throw new Error('the player never became able to move');
}

const worldOf = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

/** A pink ball facing a wall cell on its west side, holding `held` when given; returns the wall cell and the ball's column after some ticks. */
function ballAgainstWall(mode: RoomMode, held: string[] | undefined): { wall: string; ballX: number } {
  const level = room({
    mode,
    startX: PLAYER_START_X,
    entities: [{ type: 'pink_ball', x: BALL_X, y: ROOM_ROW, dir: 'W' }],
    terrain: { [`${WALL_X},${ROOM_ROW}`]: WALL }
  });
  const engine = new GameEngine();
  engine.loadLevel(level);
  if (held !== undefined) engine.getEntities()[0].heldTools = held;
  for (let i = 0; i < MONSTER_TICKS; i++) engine.tick();
  return { wall: worldOf(engine).terrain[ROOM_ROW][WALL_X], ballX: engine.getEntities()[0].x };
}

describe('CC2 rules 59: a monster holding the steel foil', () => {
  it('turns the wall it probes to steel and does not enter it', () => {
    const result = ballAgainstWall('cc2', [FOIL]);
    expect(result.wall).toBe(STEEL);
    expect(result.ballX).toBeGreaterThan(WALL_X);
  });

  it('leaves the wall alone when it holds no foil', () => {
    expect(ballAgainstWall('cc2', undefined).wall).toBe(WALL);
    expect(ballAgainstWall('cc2', []).wall).toBe(WALL);
  });

  it('changes nothing on the classic rules', () => {
    expect(ballAgainstWall('cc', [FOIL]).wall).toBe(WALL);
  });
});

describe('CC2 rules 59: the player and the steel foil', () => {
  it('still turns a bumped wall to steel and stays put', () => {
    const engine = new GameEngine();
    engine.loadLevel(room({ mode: 'cc2', startX: PLAYER_START_X, dir: 'E', terrain: { [`${PLAYER_WALL_X},${ROOM_ROW}`]: WALL } }));
    engine.getPlayer().boots.add(FOIL);
    for (let i = 0; i < PLAYER_STEPS; i++) {
      step(engine, 'E');
      engine.tick();
    }
    expect(worldOf(engine).terrain[ROOM_ROW][PLAYER_WALL_X]).toBe(STEEL);
    expect(engine.getPlayer().x).toBe(PLAYER_WALL_X - 1);
    expect(engine.getPlayer().boots.has(FOIL)).toBe(true);
  });

  it('leaves the wall alone without the foil', () => {
    const engine = new GameEngine();
    engine.loadLevel(room({ mode: 'cc2', startX: PLAYER_START_X, dir: 'E', terrain: { [`${PLAYER_WALL_X},${ROOM_ROW}`]: WALL } }));
    for (let i = 0; i < PLAYER_STEPS; i++) {
      step(engine, 'E');
      engine.tick();
    }
    expect(worldOf(engine).terrain[ROOM_ROW][PLAYER_WALL_X]).toBe(WALL);
  });
});

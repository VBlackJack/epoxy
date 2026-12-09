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
 * CC2 rules 57: on the CC2 engine a force floor flipped under the player redirects him (Lexy force_floor.on_stand re-runs the slide every
 * tic), and a monster erases a block splash only when it can actually leave its cell (Lexy check_movement runs can_actor_leave_cell
 * before can_actor_enter_cell). The classic rules keep both as they were.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, ROOM_SIZE, room } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const FORCE_X = 6;
const FLIP_TICKS = 8;
const FAR_FUTURE_PASSES = 1000;
const BALL_X = 9;
const MONSTER_WAIT_TICKS = 12;

interface World {
  terrain: string[][];
  blockSplashes: Map<number, number>;
  ccMonsterClock: number;
}

const worldOf = (engine: GameEngine): World => (engine as unknown as { w: World }).w;

/** A column of north force floor from the player's row up, so a player who steps onto it slides north. */
function forceLevel(mode: 'cc2' | 'cc'): CompiledLevel {
  const terrain: Record<string, string> = {};
  for (let y = 1; y <= ROOM_ROW; y++) terrain[`${FORCE_X},${y}`] = 'force_n';
  return room({ mode, startX: FORCE_X - 1, terrain });
}

/** Steps onto the force column, lets him slide one cell, flips the column to south and returns his row change after it. */
function flipUnderPlayer(mode: 'cc2' | 'cc'): { rowsMoved: number; dir: string } {
  const engine = new GameEngine();
  engine.loadLevel(forceLevel(mode));
  engine.attemptPlayerMove('E');
  let guard = 0;
  while (engine.getPlayer().y === ROOM_ROW && guard++ < FLIP_TICKS * 2) engine.tick();
  while (engine.getPlayer().y > ROOM_ROW - 1 && guard++ < FLIP_TICKS * 4) engine.tick();
  const p = engine.getPlayer();
  const before = p.y;
  for (let y = 1; y <= ROOM_ROW; y++) worldOf(engine).terrain[y][p.x] = 'force_s';
  for (let i = 0; i < FLIP_TICKS; i++) {
    engine.tick();
    if (engine.getPlayer().y !== before) break;
  }
  return { rowsMoved: engine.getPlayer().y - before, dir: engine.getPlayer().dir };
}

describe('CC2 rules 57: a force floor flipped under the player', () => {
  it('redirects him south on the CC2 engine', () => {
    const result = flipUnderPlayer('cc2');
    expect(result.rowsMoved).toBeGreaterThan(0);
    expect(result.dir).toBe('S');
  });

  it('keeps the cached slide on the classic rules', () => {
    expect(flipUnderPlayer('cc').rowsMoved).toBeLessThanOrEqual(0);
  });
});

/** A pink ball facing a block splash, with a thin wall on its west side when `wall` is set. */
function splashLevel(wall: boolean): CompiledLevel {
  const level = room({ mode: 'cc2', startX: 1, entities: [{ type: 'pink_ball', x: BALL_X, y: ROOM_ROW, dir: 'W' }] });
  const edges = wall ? [{ x: BALL_X, y: ROOM_ROW, sides: ['W' as const] }] : [];
  return edges.length > 0 ? { ...level, cellEdges: edges } : level;
}

function splashSurvives(wall: boolean): boolean {
  const engine = new GameEngine();
  engine.loadLevel(splashLevel(wall));
  const w = worldOf(engine);
  const key = ROOM_ROW * ROOM_SIZE + BALL_X - 1;
  w.blockSplashes.set(key, w.ccMonsterClock + FAR_FUTURE_PASSES);
  for (let i = 0; i < MONSTER_WAIT_TICKS; i++) engine.tick();
  return w.blockSplashes.has(key);
}

describe('CC2 rules 57: a monster and a block splash', () => {
  it('leaves the splash in place when a thin wall stops the monster leaving its cell', () => {
    expect(splashSurvives(true)).toBe(true);
  });

  it('still erases the splash when nothing stops the monster', () => {
    expect(splashSurvives(false)).toBe(false);
  });
});

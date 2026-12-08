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
 * CC2 rules version 38, found on the CC2LP1 replays against the Lexy reference: a mirror player walks twice as fast with the
 * speed boots, copies a move only of the character that decided it, enters a socket once no chip is missing, is turned by a
 * transmogrifier; a yellow tank is barred by gravel; a sliding block does not push a block out of a cell whose terrain bars it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room } from '../../test/cc2Room';
import type { RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction, RuntimeEntity } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const MIRROR_CHIP = 'mirror_chip';
const MIRROR_MELINDA = 'mirror_melinda';
/** A mirror's walking step in ticks, and with the speed boots. */
const MIRROR_STEP_TICKS = 4;
const HASTED_STEP_TICKS = 2;
/** The player's start cell in the test rooms. */
const START_X = 2;
/** Enough ticks for any step of these tests to end. */
const SETTLE_TICKS = 12;

function load(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

function entityOf(engine: GameEngine, uidOrType: string): RuntimeEntity {
  const found = engine.getEntities().find((e) => e.type === uidOrType);
  if (found === undefined) throw new Error(`the room has a ${uidOrType}`);
  return found;
}

const cellOf = (e: RuntimeEntity): string => `${e.x},${e.y}`;

function run(engine: GameEngine, ticks: number): void {
  for (let i = 0; i < ticks; i++) engine.tick();
}

/** Every tick the player tries `dir` against a wall; returns the ticks in which the first mirror moved. */
function moveTicksWhileBlocked(engine: GameEngine, dir: Direction, ticks: number): number[] {
  const moved: number[] = [];
  let previous = cellOf(engine.getEntities()[0]);
  for (let t = 0; t < ticks; t++) {
    engine.attemptPlayerMove(dir);
    engine.tick();
    const now = cellOf(engine.getEntities()[0]);
    if (now !== previous) moved.push(t);
    previous = now;
  }
  return moved;
}

describe('CC2 rules 38: a mirror with the speed boots', () => {
  it('walks its next steps in half the time once it took the boots', () => {
    const engine = load(
      room({
        mode: 'cc2',
        startX: START_X,
        entities: [{ type: MIRROR_CHIP, x: 7, y: 9, dir: 'N' }],
        items: { '7,8': 'boots_speed' },
        terrain: { [`${START_X},${ROOM_ROW - 1}`]: 'wall' }
      })
    );
    const moved = moveTicksWhileBlocked(engine, 'N', MIRROR_STEP_TICKS * 4);
    expect(moved.length).toBeGreaterThanOrEqual(3);
    // The step onto the boots is a walking step; the boots speed the next ones.
    expect(moved[1] - moved[0]).toBe(MIRROR_STEP_TICKS);
    expect(moved[2] - moved[1]).toBe(HASTED_STEP_TICKS);
  });
});

describe('CC2 rules 38: the character that decided a move', () => {
  it('lets the mirror of the old character copy the step a transmogrifier turns the player on', () => {
    const engine = load(
      room({
        mode: 'cc2',
        startX: START_X,
        entities: [
          { type: MIRROR_CHIP, x: 7, y: 9, dir: 'N' },
          { type: MIRROR_MELINDA, x: 7, y: 7, dir: 'N' }
        ],
        terrain: { [`${START_X + 1},${ROOM_ROW}`]: 'transmogrifier_cc2' }
      })
    );
    engine.attemptPlayerMove('E');
    run(engine, SETTLE_TICKS);
    expect(engine.getPlayer().character).toBe('melinda');
    expect(cellOf(entityOf(engine, MIRROR_CHIP))).toBe('8,9');
    expect(cellOf(entityOf(engine, MIRROR_MELINDA))).toBe('7,7');
  });
});

describe('CC2 rules 38: a mirror and the tiles', () => {
  const socketRoom = (mode: RoomMode, chipsRequired: number): CompiledLevel =>
    room({ mode, startX: START_X, chipsRequired, entities: [{ type: MIRROR_CHIP, x: 7, y: 9, dir: 'N' }], terrain: { '8,9': 'socket' } });

  it('enters a socket once no chip is missing, and the socket opens', () => {
    const engine = load(socketRoom('cc2', 0));
    engine.attemptPlayerMove('E');
    run(engine, SETTLE_TICKS);
    expect(cellOf(entityOf(engine, MIRROR_CHIP))).toBe('8,9');
    expect(engine.getTerrain()[9][8]).not.toBe('socket');
  });

  it('is still barred by a socket while a chip is missing', () => {
    const engine = load(socketRoom('cc2', 1));
    engine.attemptPlayerMove('E');
    run(engine, SETTLE_TICKS);
    expect(cellOf(entityOf(engine, MIRROR_CHIP))).toBe('7,9');
  });

  it('is turned into the mirror of the other character by a transmogrifier', () => {
    const engine = load(
      room({ mode: 'cc2', startX: START_X, entities: [{ type: MIRROR_CHIP, x: 7, y: 9, dir: 'N' }], terrain: { '8,9': 'transmogrifier_cc2' } })
    );
    engine.attemptPlayerMove('E');
    run(engine, SETTLE_TICKS);
    const turned = engine.getEntities().find((e) => e.x === 8 && e.y === 9);
    expect(turned?.type).toBe(MIRROR_MELINDA);
  });
});

describe('CC2 rules 38: a yellow tank and gravel', () => {
  const tankRoom = (mode: RoomMode): CompiledLevel =>
    room({
      mode,
      startX: START_X,
      entities: [{ type: 'puppet', x: 7, y: 9, dir: 'N' }],
      terrain: { [`${START_X + 1},${ROOM_ROW}`]: 'puppet_control', '8,9': 'gravel' }
    });

  it('is barred by gravel on the CC2 engine', () => {
    const engine = load(tankRoom('cc2'));
    engine.attemptPlayerMove('E');
    run(engine, SETTLE_TICKS);
    expect(cellOf(entityOf(engine, 'puppet'))).toBe('7,9');
  });

  it('still crosses gravel on a native level', () => {
    const engine = load(tankRoom('native'));
    engine.attemptPlayerMove('E');
    run(engine, SETTLE_TICKS);
    expect(cellOf(entityOf(engine, 'puppet'))).toBe('8,9');
  });
});

describe('CC2 rules 38: a sliding block and a block on a wall', () => {
  it('does not push a block resting on a closed toggle wall', () => {
    const engine = load(
      room({
        mode: 'cc2',
        startX: START_X,
        entities: [
          { type: 'dirt_block', x: 7, y: 9, dir: 'N' },
          { type: 'dirt_block', x: 7, y: 10, dir: 'N' }
        ],
        terrain: { '7,9': 'toggle_wall_closed', '7,10': 'force_n' }
      })
    );
    run(engine, SETTLE_TICKS);
    const cells = engine.getEntities().filter((e) => e.type === 'dirt_block').map(cellOf).sort();
    expect(cells).toEqual(['7,10', '7,9']);
  });
});

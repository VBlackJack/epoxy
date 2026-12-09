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
 * CC2 rules 55: the step-end effects a step queues (a bomb removal) follow the length of the step, which comes from the destination
 * (Lexy game.js 1262-1264, 1346-1358, 2177-2194). A step onto ice or a force floor is a shorter one, so a monster stepping onto a bomb
 * lying there is removed exactly as many ticks earlier as the step got shorter for a classic monster.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, room } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';

beforeEach(() => {
  loadTestConfigs();
});

const BOMB = 'bomb';
const WALL = 'wall';
const ICE = 'ice';
const FORCE_FLOOR = 'force_e';
const WALKER = 'walker';
const TANK = 'puppet';
const TANK_X = 4;
const START_X = 4;
const TARGET_X = 6;
const RUN_TICKS = 80;

interface Outcome {
  /** The step cooldown the monster holds the tick it first stands on the target. */
  cooldown: number;
  /** The tick the monster is gone. */
  gone: number;
}

/** Runs a level and reports the first cooldown seen on the target cell and the tick the monster type disappears. */
function observe(engine: GameEngine, type: string, target: { x: number; y: number }): Outcome {
  let cooldown = -1;
  let gone = -1;
  for (let i = 0; i < RUN_TICKS && gone < 0; i++) {
    engine.tick();
    const monster = engine.getEntities().find((e) => e.type === type);
    if (monster === undefined) gone = engine.getTick();
    else if (cooldown < 0 && monster.x === target.x && monster.y === target.y) cooldown = monster.cooldownTicks;
  }
  return { cooldown, gone };
}

/** A walker walled in on three sides, so it can only walk east onto the bomb two cells away; `floor` is the terrain under the bomb. */
function walkerOnto(floor: string | undefined): Outcome {
  const level = room({
    mode: 'cc2',
    startX: 1,
    terrain: {
      [`${START_X},${ROOM_ROW - 1}`]: WALL,
      [`${START_X},${ROOM_ROW + 1}`]: WALL,
      [`${START_X - 1},${ROOM_ROW}`]: WALL,
      ...(floor === undefined ? {} : { [`${TARGET_X},${ROOM_ROW}`]: floor })
    },
    items: { [`${TARGET_X},${ROOM_ROW}`]: BOMB },
    entities: [{ type: WALKER, x: START_X, y: ROOM_ROW, dir: 'E' }]
  });
  const engine = new GameEngine();
  engine.loadLevel(level);
  return observe(engine, WALKER, { x: TARGET_X, y: ROOM_ROW });
}

/** A yellow tank (the puppet) steered east at once, onto a bomb lying on `floor`. */
function tankOnto(floor: string | undefined): Outcome {
  const level = room({
    mode: 'cc2',
    startX: 1,
    terrain: floor === undefined ? {} : { [`${TANK_X + 1},${ROOM_ROW}`]: floor },
    items: { [`${TANK_X + 1},${ROOM_ROW}`]: BOMB },
    entities: [{ type: TANK, x: TANK_X, y: ROOM_ROW, dir: 'E' }]
  });
  const engine = new GameEngine();
  engine.loadLevel(level);
  for (const loaded of engine.getEntities()) {
    delete loaded.atLoadCell;
    loaded.pendingSteer = 'E';
  }
  return observe(engine, TANK, { x: TANK_X + 1, y: ROOM_ROW });
}

describe('CC2 rules 55: a bomb removal follows the shortened step of a slide', () => {
  it.each([
    ['ice', ICE],
    ['a force floor', FORCE_FLOOR]
  ])('a walker is removed as many ticks earlier as its step onto %s is shorter', (_name, floor) => {
    const plain = walkerOnto(undefined);
    const slide = walkerOnto(floor);
    expect(plain.cooldown).toBeGreaterThan(slide.cooldown);
    expect(slide.gone).toBeGreaterThan(0);
    expect(plain.gone - slide.gone).toBe(plain.cooldown - slide.cooldown);
  });

  it.each([
    ['ice', ICE],
    ['a force floor', FORCE_FLOOR]
  ])('a yellow tank is removed as many ticks earlier as its step onto %s is shorter', (_name, floor) => {
    const plain = tankOnto(undefined);
    const slide = tankOnto(floor);
    expect(plain.cooldown).toBeGreaterThan(slide.cooldown);
    expect(slide.gone).toBeGreaterThan(0);
    expect(plain.gone - slide.gone).toBe(plain.cooldown - slide.cooldown);
  });
});

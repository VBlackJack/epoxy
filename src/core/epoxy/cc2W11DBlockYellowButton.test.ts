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
 * CC2 engine, wave 11 (YBB): a block that arrives on the yellow button turns the yellow tanks at the tick its step ends, as
 * any actor does (Lexy button_yellow on_arrive takes any actor, tiletypes.js:2241-2250). Outside the CC2 engine nothing happens.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { EpoxyWorld } from './epoxyWorld';

/** The yellow tank of a CC2 level, as the importer maps it (cc2Mapping.ts). */
const TANK = 'puppet';
/** The Epoxy-only yellow golem (interval 3, ignores sliding floors): not the CC2 tank, kept where a test is about the golem itself. */
const GOLEM = 'golem_yellow';
const BUTTON = 'puppet_control';
const BLOCK = 'dirt_block';
const BLOCK_X = 3;
const BUTTON_X = 4;
const TANK_CELL = { x: 6, y: 2 };
const WAIT_TICKS = 20;
const TANK_FACING = 'N';
/** The tick (counted from the push) at which Lexy lands the block and turns the tank: the step of four ends in tic 4 (map033 t12-t16). */
const LEXY_TURN_TIC = 4;

/**
 * The ticks (counted from the push) at which the block has landed and the tank has turned. The tank never holds a queued press: the
 * block's press lands at once when its step ends.
 */
interface Observation {
  landedAt: number | undefined;
  decidedAt: number | undefined;
  dueMargin: number | undefined;
  /** The recorded due of the queued press, and the monster clock when the tank turned to it. */
  pressDue: number | undefined;
  turnClock: number | undefined;
  turnedAt: number | undefined;
  turnedTo: string | undefined;
}

function observe(mode: RoomMode, type: string = TANK): Observation {
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode,
      terrain: { [`${BUTTON_X},${ROOM_ROW}`]: BUTTON },
      entities: [
        { type: BLOCK, x: BLOCK_X, y: ROOM_ROW, dir: 'E' },
        { type, x: TANK_CELL.x, y: TANK_CELL.y, dir: TANK_FACING }
      ]
    })
  );
  engine.attemptPlayerMove('E');
  let landedAt: number | undefined;
  let decidedAt: number | undefined;
  let dueMargin: number | undefined;
  let pressDue: number | undefined;
  let turnClock: number | undefined;
  let turnedAt: number | undefined;
  let turnedTo: string | undefined;
  for (let i = 0; i < WAIT_TICKS; i++) {
    engine.tick();
    const block = engine.getEntities().find((e) => e.type === BLOCK);
    const tank = engine.getEntities().find((e) => e.type === type);
    if (landedAt === undefined && block?.x === BUTTON_X && block.arrivalTicks === undefined) landedAt = i;
    const press = tank?.cc2SteerQueue?.[0];
    if (decidedAt === undefined && press !== undefined) {
      decidedAt = i;
      pressDue = press.due;
      dueMargin = press.due - (engine as unknown as { w: EpoxyWorld }).w.ccMonsterClock;
    }
    if (turnedAt === undefined && tank !== undefined && tank.dir !== TANK_FACING) {
      turnedAt = i;
      turnedTo = tank.dir;
      turnClock = (engine as unknown as { w: EpoxyWorld }).w.ccMonsterClock;
    }
  }
  return { landedAt, decidedAt, dueMargin, pressDue, turnClock, turnedAt, turnedTo };
}

beforeEach(() => {
  loadTestConfigs();
});

describe('CC2 engine: a block arriving on the yellow button', () => {
  it('turns the tank in the tick the block lands, as Lexy does', () => {
    const { landedAt, decidedAt, dueMargin, pressDue, turnedAt, turnedTo } = observe('cc2');
    expect(landedAt).toBe(LEXY_TURN_TIC);
    expect(turnedAt).toBe(LEXY_TURN_TIC);
    expect(turnedTo).toBe('E');
    expect(decidedAt).toBeUndefined();
    expect(dueMargin).toBeUndefined();
    expect(pressDue).toBeUndefined();
  });

  it.each(['cc', 'native'] as RoomMode[])('does nothing outside the CC2 engine (%s)', (mode) => {
    const seen = observe(mode);
    expect(seen.decidedAt).toBeUndefined();
    expect(seen.turnedTo).toBeUndefined();
  });

  it.each(['cc', 'native'] as RoomMode[])('does nothing to the Epoxy yellow golem (golem_yellow, not the CC2 tank) outside the CC2 engine (%s)', (mode) => {
    const seen = observe(mode, GOLEM);
    expect(seen.decidedAt).toBeUndefined();
    expect(seen.turnedTo).toBeUndefined();
  });
});
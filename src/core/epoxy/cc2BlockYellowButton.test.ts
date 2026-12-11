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

/** A block that arrives on the yellow button steers the yellow tanks of a CC2-engine level, like any other actor. */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room } from '../../test/cc2Room';
import type { RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import type { Direction, RuntimeEntity } from '../types';
import type { EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

/** The yellow tank of a CC2 level, as the importer maps it (cc2Mapping.ts). */
const TANK = 'puppet';
/** The Epoxy-only yellow golem (interval 3, ignores sliding floors): not the CC2 tank, kept where a test is about the golem itself. */
const GOLEM = 'golem_yellow';
const BUTTON = 'puppet_control';
const BLOCK = 'dirt_block';
const BLOCK_X = 3;
const BUTTON_X = 4;
const TANK_CELL = { x: 6, y: 2 };
const WAIT_TICKS = 40;
const TANK_FACING: Direction = 'N';
/** The tick call that plays Lexy tic 4: the block's step of four ends and the tank turns in that tic. */
const TURN_TICK = 5;

const tankOf = (engine: GameEngine, type: string = TANK): RuntimeEntity => {
  const tank = engine.getEntities().find((e) => e.type === type);
  if (tank === undefined) throw new Error('the room has a yellow tank');
  return tank;
};

/** What the tank of a push of a block onto the yellow button shows while waiting: the queued press, if any, then its decision. */
interface ButtonPush {
  /** The first queued press the tank held: none, the block's press lands at once when its step ends. */
  queued: { dir: Direction; due: number; margin: number } | undefined;
  /** The tank's facing and cell at the first tick it left its start facing: the decision taken at the due pass. */
  decided: { dir: Direction; x: number; y: number; tick: number } | undefined;
}

/** Pushes a block east onto the yellow button and returns what the tank shows while waiting. */
function pushOntoButton(mode: RoomMode, type: string = TANK): ButtonPush {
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
  expect(engine.attemptPlayerMove('E')).toBe(true);
  let queued: ButtonPush['queued'];
  let decided: ButtonPush['decided'];
  for (let i = 0; i < WAIT_TICKS && decided === undefined; i++) {
    engine.tick();
    const tank = tankOf(engine, type);
    const press = tank.cc2SteerQueue?.[0];
    if (queued === undefined && press !== undefined) queued = { ...press, margin: press.due - (engine as unknown as { w: EpoxyWorld }).w.ccMonsterClock };
    if (tank.dir !== TANK_FACING) decided = { dir: tank.dir, x: tank.x, y: tank.y, tick: i + 1 };
  }
  return { queued, decided };
}

describe('block on the yellow button', () => {
  it('turns a yellow tank on a CC2-engine level when the step of the block ends, in Lexy tic 4', () => {
    const { queued, decided } = pushOntoButton('cc2');
    expect(queued).toBeUndefined();
    expect(decided?.dir).toBe('E');
    expect(decided?.tick).toBe(TURN_TICK);
    expect([decided?.x, decided?.y]).toEqual([TANK_CELL.x + 1, TANK_CELL.y]);
  });

  it('does nothing to the tank on a classic-rules level', () => {
    expect(pushOntoButton('cc')).toEqual({ queued: undefined, decided: undefined });
  });

  it('does nothing to the Epoxy yellow golem (golem_yellow, not the CC2 tank) on a classic-rules level', () => {
    expect(pushOntoButton('cc', GOLEM)).toEqual({ queued: undefined, decided: undefined });
  });
});

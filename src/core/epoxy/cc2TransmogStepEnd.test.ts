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
 * CC2 rules version 39, found on the CC2LP1 replays against the Lexy reference: a CC2 transmogrifier turns a monster and the player when the
 * step onto it ends (Lexy transmogrifier.on_arrive), not when it starts, and turns the blue tank and the yellow tank into each other.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room } from '../../test/cc2Room';
import type { RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, RuntimeEntity } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const TRANSMOGRIFIER = 'transmogrifier_cc2';
/** The player's start cell in the test rooms. */
const START_X = 2;
/** Enough ticks for any step of these tests to end. */
const SETTLE_TICKS = 12;
/** The monster's start cell and the transmogrifier east of it. */
const MONSTER_X = 7;
const MONSTER_Y = 9;
const PAD_X = MONSTER_X + 1;

function load(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

/** The kinds the first entity showed in each tick it stood on the pad, then the kind it left the pad as, over `ticks` ticks. */
function kindsOnAndOffPad(engine: GameEngine, ticks: number): { onPad: string[]; leftAs: string | undefined } {
  const onPad: string[] = [];
  for (let t = 0; t < ticks; t++) {
    engine.tick();
    const e: RuntimeEntity = engine.getEntities()[0];
    if (e.x === PAD_X && e.y === MONSTER_Y) onPad.push(e.type);
    else if (onPad.length > 0) return { onPad, leftAs: e.type };
  }
  return { onPad, leftAs: undefined };
}

const padRoom = (type: string, mode: RoomMode = 'cc2'): CompiledLevel =>
  room({ mode, startX: START_X, entities: [{ type, x: MONSTER_X, y: MONSTER_Y, dir: 'E' }], terrain: { [`${PAD_X},${MONSTER_Y}`]: TRANSMOGRIFIER } });

describe('CC2 rules 39: a monster on a transmogrifier', () => {
  it('keeps its kind while its step onto the pad runs, and turns when the step ends', () => {
    const { onPad, leftAs } = kindsOnAndOffPad(load(padRoom('pink_ball')), SETTLE_TICKS);
    expect(onPad.length).toBeGreaterThan(1);
    expect(onPad.every((kind) => kind === 'pink_ball')).toBe(true);
    expect(leftAs).toBe('walker');
  });

  it('turns a blue tank into a yellow tank', () => {
    const engine = load(padRoom('tank'));
    const { onPad } = kindsOnAndOffPad(engine, SETTLE_TICKS);
    expect(onPad[0]).toBe('tank');
    // A yellow tank moves only when steered, so it stays on the pad once turned.
    expect(onPad[onPad.length - 1]).toBe('puppet');
  });

  it('keeps a blue tank as it is on a native level', () => {
    const { onPad } = kindsOnAndOffPad(load(padRoom('tank', 'native')), SETTLE_TICKS);
    expect(onPad.length).toBeGreaterThan(0);
    expect(onPad.every((kind) => kind === 'tank')).toBe(true);
  });
});

describe('CC2 rules 39: the player on a transmogrifier', () => {
  it('stays the same character while the step onto the pad runs, and turns when it ends', () => {
    const engine = load(room({ mode: 'cc2', startX: START_X, terrain: { [`${START_X + 1},${ROOM_ROW}`]: TRANSMOGRIFIER } }));
    engine.attemptPlayerMove('E');
    engine.tick();
    expect(engine.getPlayer().x).toBe(START_X + 1);
    expect(engine.getPlayer().character ?? 'chip').toBe('chip');
    for (let t = 0; t < SETTLE_TICKS; t++) engine.tick();
    expect(engine.getPlayer().character).toBe('melinda');
  });
});

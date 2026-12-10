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
 * CC2 engine (CC2LP1 level 124, parts A and B): the exit step off a teleporter pushes a line of blocks, and each member of the line is
 * judged on its own: one whose step ended before the landing is at rest for the push (Lexy _being_pushed refuses a member only while its
 * movement_cooldown is above zero, game.js 1959-1964 and 2439). A block whose own arrival press is running still refuses (rules 67).
 *
 * The line stands on the exit cells east of the far pad: a head block, then a member. A block "arrives" when it waits one more pass for
 * the settle of its held step (cc2ArrivalWait 1) in the frame given; frame 0 ends before the landing, frame 1 ends before it only for a
 * block listed after the player.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, room } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { RuntimeEntity } from '../types';
import type { EpoxyWorld } from './epoxyWorld';
import { teleportPlayer } from './epoxyTeleports';

const PAD = 'teleport_blue';
const BLOCK = 'ice_block';
const SOURCE_X = 3;
const FAR_PAD_X = 8;
const HEAD_X = FAR_PAD_X + 1;
const MEMBER_X = FAR_PAD_X + 2;
/** The player stands on row ROOM_ROW: a row above it lists its actors before him, a row below lists them after him. */
const ROW_LISTED_AFTER = ROOM_ROW + 2;
const ROW_LISTED_BEFORE = ROOM_ROW - 2;
const SCENE_TICKS = 30;

/** The source pad (its own exit walled, so a refused far pad leaves no other way out) and the far pad on the given row. */
const SOURCE_TERRAIN = (row: number): Record<string, string> => ({
  [`${SOURCE_X},${ROOM_ROW}`]: PAD,
  [`${SOURCE_X + 1},${ROOM_ROW}`]: 'wall',
  [`${FAR_PAD_X},${row}`]: PAD
});

type Arrival = 'rest' | { frame: 0 | 1 | 2; wait: number };

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

/** Whether the player's teleport from the source pad lands on the far pad, with the head and the member in the given states. */
function lands(row: number, head: Arrival, member: Arrival): boolean {
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode: 'cc2',
      terrain: SOURCE_TERRAIN(row),
      entities: [
        { type: BLOCK, x: HEAD_X, y: row, dir: 'E' },
        { type: BLOCK, x: MEMBER_X, y: row, dir: 'E' }
      ]
    })
  );
  const w = world(engine);
  const blocks = w.entities.filter((e) => e.type === BLOCK).sort((a, b) => a.x - b.x) as RuntimeEntity[];
  [head, member].forEach((state, i) => {
    if (state === 'rest') return;
    blocks[i].arrivalTicks = 1;
    blocks[i].cc2ArrivalWait = state.wait;
    blocks[i].cc2ArrivalFrame = state.frame;
  });
  w.player.x = SOURCE_X;
  w.player.y = ROOM_ROW;
  w.player.dir = 'E';
  return teleportPlayer(w, SOURCE_X, ROOM_ROW, 'E', true);
}

const ENDS_FIRST = (frame: 0 | 1): Arrival => ({ frame, wait: 1 });
const STILL_RUNNING: Arrival = { frame: 0, wait: 2 };

beforeEach(() => {
  loadTestConfigs();
});

describe('CC2 engine: the exit step off a teleporter pushes a line of blocks', () => {
  it('takes a line whose head is at rest and whose member ended its step before the landing', () => {
    expect(lands(ROW_LISTED_AFTER, 'rest', ENDS_FIRST(0))).toBe(true);
  });

  it('takes a line whose head ended its step before the landing and whose member is at rest', () => {
    expect(lands(ROW_LISTED_AFTER, ENDS_FIRST(0), 'rest')).toBe(true);
  });

  it('takes a line of two members that both ended their steps', () => {
    expect(lands(ROW_LISTED_AFTER, ENDS_FIRST(0), ENDS_FIRST(0))).toBe(true);
  });

  it('refuses a line whose member is still in its step', () => {
    expect(lands(ROW_LISTED_AFTER, 'rest', STILL_RUNNING)).toBe(false);
    expect(lands(ROW_LISTED_AFTER, ENDS_FIRST(0), STILL_RUNNING)).toBe(false);
  });

  it('judges a member that ends in frame 1 by its place in the actor list', () => {
    // Listed after the player: the step ended before the landing. Listed before him: it has not.
    expect(lands(ROW_LISTED_AFTER, 'rest', ENDS_FIRST(1))).toBe(true);
    expect(lands(ROW_LISTED_BEFORE, 'rest', ENDS_FIRST(1))).toBe(false);
    expect(lands(ROW_LISTED_AFTER, ENDS_FIRST(1), 'rest')).toBe(true);
    expect(lands(ROW_LISTED_BEFORE, ENDS_FIRST(1), 'rest')).toBe(false);
  });

  it('still refuses a member whose own arrival press is running', () => {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode: 'cc2',
        terrain: SOURCE_TERRAIN(ROW_LISTED_AFTER),
        entities: [
          { type: BLOCK, x: HEAD_X, y: ROW_LISTED_AFTER, dir: 'E' },
          { type: BLOCK, x: MEMBER_X, y: ROW_LISTED_AFTER, dir: 'E' }
        ]
      })
    );
    const w = world(engine);
    const blocks = w.entities.filter((e) => e.type === BLOCK).sort((a, b) => a.x - b.x) as RuntimeEntity[];
    blocks[1].arrivalTicks = 1;
    blocks[1].cc2ArrivalWait = 1;
    blocks[1].cc2ArrivalFrame = 0;
    w.cc2PressingBlockUid = blocks[1].uid;
    w.player.x = SOURCE_X;
    w.player.y = ROOM_ROW;
    expect(teleportPlayer(w, SOURCE_X, ROOM_ROW, 'E', true)).toBe(false);
  });

  it('plays the whole scene: the player jumps pad to pad, pushes the line on his exit step, and the line moves', () => {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode: 'cc2',
        terrain: { [`${SOURCE_X},${ROOM_ROW}`]: PAD, [`${FAR_PAD_X},${ROW_LISTED_AFTER}`]: PAD },
        entities: [
          { type: BLOCK, x: HEAD_X, y: ROW_LISTED_AFTER, dir: 'E' },
          { type: BLOCK, x: MEMBER_X, y: ROW_LISTED_AFTER, dir: 'E' }
        ]
      })
    );
    for (let tick = 0; tick < SCENE_TICKS; tick++) {
      if (engine.getPlayer().moveCooldown === 0) engine.attemptPlayerMove('E');
      engine.tick();
    }
    const xs = engine.getEntities().filter((e) => e.type === BLOCK).map((e) => e.x).sort((a, b) => a - b);
    expect(engine.getPlayer().y).toBe(ROW_LISTED_AFTER);
    expect(engine.getPlayer().x).toBeGreaterThanOrEqual(HEAD_X);
    expect(xs[0]).toBeGreaterThan(HEAD_X);
    expect(xs[1]).toBeGreaterThan(MEMBER_X);
  });
});

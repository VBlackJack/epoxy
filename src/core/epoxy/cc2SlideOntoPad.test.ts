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
 * A player who slides onto a teleporter pad of a CC2-engine level takes a walking step to reach it: the step time comes from
 * the cell entered (Lexy's Labyrinth game.js:2177-2194) and a pad is plain floor. The classic rules keep the shorter slide
 * wait before the forced exit.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { CC_TELEPORT_SLIDE_WAIT_TICKS } from '../coreConstants';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { room, ROOM_ROW, type RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import { playerWalkCooldown } from './epoxyPlayer';
import type { EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const START_X = 3;
const NEAR_PAD = 6;
const FAR_PAD = 10;
/** Ticks that outlast the slide onto the pad and the jump. */
const MAX_SLIDE_TICKS = 40;

/** The cooldown the player holds the tick he lands on the far pad after sliding onto the near one. */
function cooldownOnLanding(mode: RoomMode): { cooldown: number; walk: number } {
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode,
      startX: START_X,
      terrain: { [`4,${ROOM_ROW}`]: 'ice', [`5,${ROOM_ROW}`]: 'ice', [`${NEAR_PAD},${ROOM_ROW}`]: 'teleport', [`${FAR_PAD},${ROOM_ROW}`]: 'teleport' }
    })
  );
  const walk = playerWalkCooldown((engine as unknown as { w: EpoxyWorld }).w);
  engine.attemptPlayerMove('E');
  for (let t = 0; t < MAX_SLIDE_TICKS; t++) {
    engine.tick();
    const p = engine.getPlayer();
    if (p.x === FAR_PAD && p.teleportExit !== undefined) return { cooldown: p.moveCooldown, walk };
  }
  throw new Error('the player never landed on the far pad');
}

/**
 * On a CC2-engine level the jump is made at his slot of the frame after the step onto the pad ends (Lexy step_on_cell, game.js:2316-2327;
 * attempt_teleport from do_actor_idle, game.js:1371-1372): the ticks he stands on the near pad, from the one that put him there. Lexy
 * (steam-strict), the same room: the pad holds him at calls 5-8 and he is on the exit cell (11,5) at call 9.
 */
function ticksOnNearPad(): { ticks: number; walk: number } {
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode: 'cc2',
      startX: START_X,
      terrain: { [`4,${ROOM_ROW}`]: 'ice', [`5,${ROOM_ROW}`]: 'ice', [`${NEAR_PAD},${ROOM_ROW}`]: 'teleport', [`${FAR_PAD},${ROOM_ROW}`]: 'teleport' }
    })
  );
  const walk = playerWalkCooldown((engine as unknown as { w: EpoxyWorld }).w);
  engine.attemptPlayerMove('E');
  let ticks = 0;
  let onPad = false;
  for (let t = 0; t < MAX_SLIDE_TICKS; t++) {
    engine.tick();
    const p = engine.getPlayer();
    // The jump and the exit step come in the tic after the step onto the pad ended: he is on the exit cell then.
    if (p.x === FAR_PAD + 1) return { ticks, walk };
    if (p.x === NEAR_PAD) onPad = true;
    if (onPad) ticks++;
  }
  throw new Error('the player never landed on the far pad');
}

describe('a slide onto a teleporter pad', () => {
  it('lasts a walking step on a CC2-engine level', () => {
    const { ticks, walk } = ticksOnNearPad();
    expect(ticks).toBe(walk);
  });

  it('keeps the shorter slide wait on a classic-rules level', () => {
    const { cooldown, walk } = cooldownOnLanding('cc');
    expect(walk).toBeGreaterThan(CC_TELEPORT_SLIDE_WAIT_TICKS);
    expect(cooldown).toBeLessThanOrEqual(CC_TELEPORT_SLIDE_WAIT_TICKS);
  });

  it('takes the exit step in the tic of the jump and keeps a walking wait less that tick', () => {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode: 'cc2',
        startX: START_X,
        terrain: { [`4,${ROOM_ROW}`]: 'ice', [`5,${ROOM_ROW}`]: 'ice', [`${NEAR_PAD},${ROOM_ROW}`]: 'teleport', [`${FAR_PAD},${ROOM_ROW}`]: 'teleport' }
      })
    );
    const walk = playerWalkCooldown((engine as unknown as { w: EpoxyWorld }).w);
    engine.attemptPlayerMove('E');
    let left = false;
    for (let t = 1; t <= MAX_SLIDE_TICKS && !left; t++) {
      engine.tick();
      left = engine.getPlayer().x === FAR_PAD + 1;
    }
    // Lexy: he is on the exit cell at call 9, the tic that follows the four of the pad step (calls 5-8).
    expect(left).toBe(true);
    // Its wait is a walking step less the tick of the jump (CC2_TELEPORT_EXIT_COUNTED_TICKS).
    expect(engine.getPlayer().moveCooldown).toBe(walk - 1);
  });
});

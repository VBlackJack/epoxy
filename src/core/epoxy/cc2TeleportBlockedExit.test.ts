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

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { playMove } from '../../test/cc2Play';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';

beforeEach(() => {
  loadTestConfigs();
});

const START_X = 2;
const NEAR_PAD = 3;
const FAR_PAD = 8;
const EXIT_X = FAR_PAD + 1;
const BEYOND_X = FAR_PAD + 2;
/** Ticks run after the jump so the forced exit step and the push step both end. */
const SETTLE_TICKS = 40;

function jump(mode: RoomMode, opts: { blockType?: string; wallBehind?: boolean } = {}): GameEngine {
  const terrain: Record<string, string> = { [`${NEAR_PAD},${ROOM_ROW}`]: 'teleport', [`${FAR_PAD},${ROOM_ROW}`]: 'teleport' };
  if (opts.wallBehind) terrain[`${BEYOND_X},${ROOM_ROW}`] = 'wall';
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode,
      startX: START_X,
      terrain,
      entities: [{ type: opts.blockType ?? 'dirt_block', x: EXIT_X, y: ROOM_ROW, dir: 'E' }]
    })
  );
  playMove(engine, 'E');
  // A CC2-engine level jumps at his slot of the frame after the step onto the pad ends (Lexy step_on_cell, game.js:2316-2327;
  // attempt_teleport from do_actor_idle, game.js:1371-1372): this runs to call 4, the last tic of the pad step, and the jump is call 5.
  if (mode === 'cc2') for (let i = 0; i < SETTLE_TICKS && engine.getPlayer().moveCooldown > 0; i++) engine.tick();
  return engine;
}

const blockOf = (engine: GameEngine) => engine.getEntities().find((e) => e.kind === 'block');

describe('CC2 teleport exit held by a pushable block', () => {
  it('counts as open: the player lands and the exit step pushes the block', () => {
    const engine = jump('cc2');
    // Lexy (steam-strict), the same room: he is on the near pad (3,5) through call 4; at call 5 he is on the exit cell (9,5) and the
    // block is pushed to (10,5).
    expect(engine.getPlayer().x).toBe(NEAR_PAD);
    engine.tick();
    expect(engine.getPlayer().x).toBe(EXIT_X);
    expect(blockOf(engine)?.x).toBe(BEYOND_X);
  });

  it('stays closed when the block cannot be pushed', () => {
    const engine = jump('cc2', { wallBehind: true });
    // The far pad stays closed; the jump falls back on the pad he stepped on, and Lexy walks him on to (4,5) at call 5.
    expect(engine.getPlayer().x).toBe(NEAR_PAD);
    engine.tick();
    expect(engine.getPlayer().x).toBe(NEAR_PAD + 1);
  });

  // Classic CC1 imports follow the Lynx rule too (findLanding through canStep, rules/teleports.ts:34-46): see ccTeleportExitHeld.test.ts.
  it('counts as open on a classic-rules level', () => {
    const engine = jump('cc');
    expect(engine.getPlayer().x).toBe(FAR_PAD);
  });
});

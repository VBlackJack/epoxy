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
 * CC2 rules 51: (1) the thieves admit the ice and frame blocks and refuse the dirt block (Lexy thief_tools and thief_keys bar only
 * block_cc1 and monster_typical, tiletypes.js:1236-1261); (2) a block leaving a teleport pushes the block held on its exit cell by its
 * own pushes table, and never overlaps it; (3) a splash on a teleport exit bars the teleporting player.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room } from '../../test/cc2Room';
import { playMove } from '../../test/cc2Play';
import { GameEngine } from '../GameEngine';
import type { EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const worldOf = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

const ICE_BLOCK = 'ice_block';
const DIRT_BLOCK = 'dirt_block';
const FRAME_BLOCK = 'arrow_block_cross';
const START_X = 2;
const BLOCK_X = 3;
const SETTLE_TICKS = 60;
const SPLASH_LIFE = 1000;

describe('a block entering a thief (rules 51)', () => {
  const push = (thief: string, blockType: string): { moved: boolean; engine: GameEngine } => {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode: 'cc2',
        startX: START_X,
        terrain: { [`${BLOCK_X + 1},${ROOM_ROW}`]: thief },
        entities: [{ type: blockType, x: BLOCK_X, y: ROOM_ROW, dir: 'E' }]
      })
    );
    engine.getPlayer().boots.add('fire_boots');
    const moved = playMove(engine, 'E').moved;
    for (let i = 0; i < SETTLE_TICKS; i++) engine.tick();
    return { moved, engine };
  };
  const blockX = (engine: GameEngine): number | undefined => engine.getEntities().find((e) => e.kind === 'block')?.x;

  it.each(['thief', 'thief_keys'])('lets an ice block and a frame block into %s, taking nothing', (thief) => {
    for (const type of [ICE_BLOCK, FRAME_BLOCK]) {
      const { moved, engine } = push(thief, type);
      expect(moved, type).toBe(true);
      expect(blockX(engine), type).toBeGreaterThan(BLOCK_X);
      expect(engine.getPlayer().boots.has('fire_boots'), type).toBe(true);
    }
  });

  it.each(['thief', 'thief_keys'])('refuses a dirt block at %s', (thief) => {
    const { moved, engine } = push(thief, DIRT_BLOCK);
    expect(moved).toBe(false);
    expect(blockX(engine)).toBe(BLOCK_X);
  });
});

describe('a block leaving a teleport pushes the block on its exit (rules 51)', () => {
  const NEAR_PAD = BLOCK_X + 1;
  const FAR_PAD = 8;
  const EXIT_X = FAR_PAD + 1;
  const BEYOND_X = FAR_PAD + 2;

  const jump = (pad: string, blockType: string, heldType: string, wallBehind: boolean): GameEngine => {
    const terrain: Record<string, string> = { [`${NEAR_PAD},${ROOM_ROW}`]: pad, [`${FAR_PAD},${ROOM_ROW}`]: pad };
    if (wallBehind) terrain[`${BEYOND_X},${ROOM_ROW}`] = 'wall';
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode: 'cc2',
        startX: START_X,
        terrain,
        entities: [
          { type: blockType, x: BLOCK_X, y: ROOM_ROW, dir: 'E' },
          { type: heldType, x: EXIT_X, y: ROOM_ROW, dir: 'E' }
        ]
      })
    );
    playMove(engine, 'E');
    for (let i = 0; i < SETTLE_TICKS; i++) engine.tick();
    return engine;
  };
  const xs = (engine: GameEngine): number[] =>
    engine.getEntities().filter((e) => e.kind === 'block').map((e) => e.x).sort((a, b) => a - b);

  it.each(['teleport_yellow', 'teleport_red'])('an ice block leaving a %s pad pushes the ice block held on the exit', (pad) => {
    expect(xs(jump(pad, ICE_BLOCK, ICE_BLOCK, false))).toEqual([EXIT_X, BEYOND_X]);
  });

  it('a dirt block pushes nothing: it does not take the held cell', () => {
    const cells = xs(jump('teleport_yellow', DIRT_BLOCK, ICE_BLOCK, false));
    expect(new Set(cells).size).toBe(cells.length);
    expect(cells).not.toContain(BEYOND_X);
  });

  it('an exit block that cannot move is never overlapped', () => {
    const cells = xs(jump('teleport_yellow', ICE_BLOCK, ICE_BLOCK, true));
    expect(new Set(cells).size).toBe(cells.length);
    expect(cells).toContain(EXIT_X);
  });
});

describe('a splash on the teleport exit (rules 51)', () => {
  it('bars the teleporting player from that exit', () => {
    const NEAR_PAD = 3;
    const FAR_PAD = 8;
    const engine = new GameEngine();
    engine.loadLevel(
      room({ mode: 'cc2', startX: 2, terrain: { [`${NEAR_PAD},${ROOM_ROW}`]: 'teleport', [`${FAR_PAD},${ROOM_ROW}`]: 'teleport' } })
    );
    const w = worldOf(engine);
    w.blockSplashes.set(ROOM_ROW * w.terrain[0].length + FAR_PAD + 1, w.ccMonsterClock + SPLASH_LIFE);
    playMove(engine, 'E');
    for (let i = 0; i < SETTLE_TICKS && engine.getPlayer().moveCooldown > 0; i++) engine.tick();
    expect(engine.getPlayer().x).toBe(NEAR_PAD);
  });
});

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
 * Classic CC1 imports: a destination pad whose exit cell holds a monster, or a block that can be pushed, still takes the player
 * (Lynx findLanding checks the pad only; Chip's entry check looks at remains and blocks). A block that cannot be pushed skips the pad.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import type { EntityPlacement } from '../types';
import type { EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const worldOf = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

const PAD = 'teleport';
const PAD_X = 3;
const DEST_X = 8;
const EXIT_X = DEST_X + 1;
const BLOCK = 'dirt_block';
const MONSTER = 'pink_ball';
const SETTLE_TICKS = 40;

function load(mode: RoomMode, entities: EntityPlacement[], walls: string[] = []): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode,
      startX: 2,
      terrain: {
        [`${PAD_X},${ROOM_ROW}`]: PAD,
        [`${DEST_X},${ROOM_ROW}`]: PAD,
        ...Object.fromEntries(walls.map((key) => [key, 'wall']))
      },
      entities
    })
  );
  return engine;
}

const blockAtExit: EntityPlacement = { type: BLOCK, x: EXIT_X, y: ROOM_ROW, dir: 'E' };

function settle(engine: GameEngine): void {
  for (let i = 0; i < SETTLE_TICKS; i++) engine.tick();
}

const blocksOf = (w: EpoxyWorld) => w.entities.filter((e) => e.type === BLOCK);

describe('classic teleport landing with a held exit cell', () => {
  it('lands on the pad and pushes a pushable block with the forced exit step', () => {
    const engine = load('cc', [blockAtExit]);
    const w = worldOf(engine);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    expect(w.player.x).toBe(DEST_X);
    expect(w.player.teleportExit).toBe('E');
    settle(engine);
    expect(w.player.alive).toBe(true);
    expect(w.player.x).toBe(EXIT_X);
    expect(blocksOf(w)[0].x).toBe(EXIT_X + 1);
  });

  it('lands on the pad and dies when a monster holds the exit cell', () => {
    const engine = load('cc', [{ type: MONSTER, x: EXIT_X, y: ROOM_ROW, dir: 'E' }], [`${EXIT_X + 1},${ROOM_ROW}`, `${EXIT_X},${ROOM_ROW - 1}`, `${EXIT_X},${ROOM_ROW + 1}`]);
    const w = worldOf(engine);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    expect(w.player.x).toBe(DEST_X);
    settle(engine);
    expect(w.player.alive).toBe(false);
  });

  it('restores the player alive before the teleport on undo', () => {
    const engine = load('cc', [{ type: MONSTER, x: EXIT_X, y: ROOM_ROW, dir: 'E' }], [`${EXIT_X + 1},${ROOM_ROW}`, `${EXIT_X},${ROOM_ROW - 1}`, `${EXIT_X},${ROOM_ROW + 1}`]);
    const w = worldOf(engine);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    settle(engine);
    expect(w.player.alive).toBe(false);
    expect(engine.undo()).toBe(true);
    expect(w.player.alive).toBe(true);
    expect(w.player.x).toBe(2);
  });

  it('skips the pad when the block in the exit cell cannot be pushed', () => {
    const engine = load('cc', [blockAtExit], [`${EXIT_X + 1},${ROOM_ROW}`]);
    const w = worldOf(engine);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    expect(w.player.x).toBe(PAD_X);
    settle(engine);
    expect(w.player.x).toBe(PAD_X + 1);
    expect(w.player.alive).toBe(true);
    expect(blocksOf(w)[0].x).toBe(EXIT_X);
  });

  it('keeps the native rules unchanged: the held exit is neither pushed nor entered', () => {
    const engine = load('native', [blockAtExit]);
    const w = worldOf(engine);
    expect(engine.attemptPlayerMove('E')).toBe(true);
    expect(w.player.x).toBe(DEST_X);
    settle(engine);
    expect(w.player.x).toBe(DEST_X);
    expect(w.player.alive).toBe(true);
    expect(blocksOf(w)[0].x).toBe(EXIT_X);
  });
});

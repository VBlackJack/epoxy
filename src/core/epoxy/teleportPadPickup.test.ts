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
 * Native rules: a player who steps onto a teleporter pad holding an item takes the item before the jump, with the effects of a
 * plain floor cell (a key is kept, a chip is counted, a bomb kills him where he stands). Classic rules keep the item on the pad.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import type { EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const worldOf = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

const PAD = 'teleport';
const PAD_X = 3;
const DEST_X = 8;
const KEY = 'key_red';
const CHIP = 'chip';
const BOMB = 'bomb';

function padRoom(mode: RoomMode, item: string): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(
    room({
      mode,
      startX: 2,
      terrain: { [`${PAD_X},${ROOM_ROW}`]: PAD, [`${DEST_X},${ROOM_ROW}`]: PAD },
      items: { [`${PAD_X},${ROOM_ROW}`]: item },
      chipsRequired: 1
    })
  );
  return engine;
}

describe('an item lying on a teleporter pad (native rules)', () => {
  it('is taken before the jump: key kept, pad cell emptied, player teleported', () => {
    const engine = padRoom('native', KEY);
    const w = worldOf(engine);
    engine.attemptPlayerMove('E');
    expect(w.player.keys[KEY]).toBe(1);
    expect(w.items[ROOM_ROW][PAD_X]).toBeNull();
    expect(w.player.x).not.toBe(PAD_X);
    expect(w.player.alive).toBe(true);
  });

  it('counts a chip before the jump', () => {
    const engine = padRoom('native', CHIP);
    const w = worldOf(engine);
    const before = w.chipsRemaining;
    engine.attemptPlayerMove('E');
    expect(w.chipsRemaining).toBe(before - 1);
    expect(w.items[ROOM_ROW][PAD_X]).toBeNull();
    expect(w.player.x).not.toBe(PAD_X);
  });

  it('lets a bomb kill him on the pad, before the jump', () => {
    const engine = padRoom('native', BOMB);
    const w = worldOf(engine);
    engine.attemptPlayerMove('E');
    expect(w.player.alive).toBe(false);
    expect(w.player.x).toBe(PAD_X);
  });

  it('takes the item exactly once on a lone pad whose jump fails', () => {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode: 'native',
        startX: 2,
        terrain: { [`${PAD_X},${ROOM_ROW}`]: PAD },
        items: { [`${PAD_X},${ROOM_ROW}`]: KEY },
        chipsRequired: 1
      })
    );
    const w = worldOf(engine);
    engine.attemptPlayerMove('E');
    expect(w.player.keys[KEY]).toBe(1);
    expect(w.items[ROOM_ROW][PAD_X]).toBeNull();
    expect(w.player.alive).toBe(true);
  });

  it('puts the item back on the pad when the move is undone', () => {
    const engine = padRoom('native', KEY);
    engine.attemptPlayerMove('E');
    expect(engine.undo()).toBe(true);
    const after = worldOf(engine);
    expect(after.items[ROOM_ROW][PAD_X]).toBe(KEY);
    expect(after.player.keys[KEY] ?? 0).toBe(0);
    expect(after.player.x).toBe(2);
  });
});

describe('an item lying on a teleporter pad (classic rules)', () => {
  it('stays on the pad: the jump comes first', () => {
    const engine = padRoom('cc', KEY);
    const w = worldOf(engine);
    engine.attemptPlayerMove('E');
    expect(w.player.keys[KEY] ?? 0).toBe(0);
    expect(w.items[ROOM_ROW][PAD_X]).toBe(KEY);
  });
});

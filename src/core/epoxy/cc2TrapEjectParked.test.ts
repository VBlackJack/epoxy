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
 * CC2 engine: a block ejected from a trap squishes any real player at the cell it lands on, a parked one too (Lexy trap add_press,
 * tiletypes.js:1768-1777). Other rulesets keep the block in the trap.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { playMove } from '../../test/cc2Play';
import { GameEngine } from '../GameEngine';
import type { EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

const BUTTON_X = 3;
const TRAP_X = 5;
const PARKED_X = TRAP_X + 1;
const MAX_TICKS = 40;
const DEATH_BLOCK = 'hud.messages.death_block';

function load(mode: RoomMode, withParked = true): GameEngine {
  const level = room({
    mode,
    startX: BUTTON_X - 1,
    terrain: { [`${BUTTON_X},${ROOM_ROW}`]: 'button_brown', [`${TRAP_X},${ROOM_ROW}`]: 'trap' },
    entities: [{ type: 'dirt_block', x: TRAP_X, y: ROOM_ROW, dir: 'E' }]
  });
  level.trapLinks = [{ buttonX: BUTTON_X, buttonY: ROOM_ROW, trapX: TRAP_X, trapY: ROOM_ROW }];
  if (withParked) level.extraPlayers = [{ x: PARKED_X, y: ROOM_ROW, dir: 'E', character: 'chip' }];
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

/** The controlled player steps onto the button; the ticks that follow open the trap and eject the block. */
function pressButton(engine: GameEngine): void {
  playMove(engine, 'E');
  for (let i = 0; i < MAX_TICKS; i++) engine.tick();
}

const blockOf = (engine: GameEngine) => engine.getEntities().find((e) => e.kind === 'block');
const allAlive = (engine: GameEngine): boolean => engine.getPlayer().alive && world(engine).parked.every((p) => p.alive);

describe('a block ejected from a trap onto a parked player', () => {
  it('squishes him on the CC2 engine and loses the level', () => {
    const engine = load('cc2');
    pressButton(engine);
    const w = world(engine);
    expect(w.player.alive).toBe(false);
    expect(w.player.x).toBe(PARKED_X);
    expect(w.player.deathReasonKey).toBe(DEATH_BLOCK);
    expect(w.parked.length).toBe(1);
    expect(w.parked[0].alive).toBe(true);
    expect(w.parked[0].x).toBe(BUTTON_X);
    expect(engine.isLevelCompleted()).toBe(false);
    expect(blockOf(engine)?.x).toBe(PARKED_X);
  });

  it('is undone: block back in the trap, both players alive', () => {
    const engine = load('cc2');
    pressButton(engine);
    expect(engine.undo()).toBe(true);
    expect(blockOf(engine)?.x).toBe(TRAP_X);
    expect(allAlive(engine)).toBe(true);
    expect(world(engine).parked.length).toBe(1);
  });

  // These rulesets do not eject a trapped block on release, with or without a player in front: this only pins that nothing changes.
  it.each<RoomMode>(['cc', 'native'])('leaves the block in the trap and everyone alive (%s)', (mode) => {
    const engine = load(mode);
    pressButton(engine);
    expect(allAlive(engine)).toBe(true);
    expect(blockOf(engine)?.x).toBe(TRAP_X);
  });

  it('ejects the block on the CC2 engine when nobody stands in front of the trap', () => {
    const engine = load('cc2', false);
    pressButton(engine);
    expect(engine.getPlayer().alive).toBe(true);
    expect(blockOf(engine)?.x).not.toBe(TRAP_X);
  });
});

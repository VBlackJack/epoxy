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
 * Classic CC1 imports: a clone machine releases its clone even when a player stands on the exit cell, and the arrival kills him
 * (frozen Lynx engine, Simulation.ts:154 and :538-545). Native and CC2 rules keep refusing the release.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import type { EpoxyContext } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const CLONER_X = 5;
const EXIT_X = CLONER_X + 1;
const BUTTON_X = 8;
const BUTTON_Y = 8;
const DEATH_BLOCK = 'hud.messages.death_block';
const DEATH_MONSTER = 'hud.messages.death_monster';

function cloneOntoPlayer(mode: RoomMode, template: string, startX = EXIT_X): GameEngine {
  const level = room({
    mode,
    startX,
    dir: 'W',
    terrain: { [`${CLONER_X},${ROOM_ROW}`]: 'clone_machine', [`${BUTTON_X},${BUTTON_Y}`]: 'button_red' },
    entities: [{ type: template, x: CLONER_X, y: ROOM_ROW, dir: 'E' }]
  });
  level.cloneLinks = [
    { buttonX: BUTTON_X, buttonY: BUTTON_Y, clonerX: CLONER_X, clonerY: ROOM_ROW, templateType: template, templateDir: 'E' }
  ];
  const engine = new GameEngine();
  engine.loadLevel(level);
  if (startX === EXIT_X) (engine as unknown as { ctx: EpoxyContext }).ctx.triggerButton(BUTTON_X, BUTTON_Y, 'trigger_cloner');
  return engine;
}

const releasedCount = (engine: GameEngine): number => engine.getEntities().length;

describe.each([
  ['tank', 'monster', DEATH_MONSTER],
  ['dirt_block', 'block', DEATH_BLOCK]
])('classic rules: a %s clone released onto a player in the exit (%s)', (template, _kind, reason) => {
  it('kills the player on classic CC1 rules', () => {
    const engine = cloneOntoPlayer('cc', template);
    const player = engine.getPlayer();
    expect(player.alive).toBe(false);
    expect(player.deathReasonKey).toBe(reason);
    expect(engine.isLevelCompleted()).toBe(false);
    expect(releasedCount(engine)).toBe(2);
  });

  it('releases nothing and spares the player on native rules', () => {
    const engine = cloneOntoPlayer('native', template);
    expect(engine.getPlayer().alive).toBe(true);
    expect(releasedCount(engine)).toBe(1);
  });

  it('releases nothing and spares the player on CC2 rules', () => {
    const engine = cloneOntoPlayer('cc2', template);
    expect(engine.getPlayer().alive).toBe(true);
    expect(releasedCount(engine)).toBe(1);
  });

  it('restores the player alive on undo after the death (classic CC1)', () => {
    // The player walks into the exit (one undo snapshot), then the button fires.
    const engine = cloneOntoPlayer('cc', template, EXIT_X + 1);
    engine.attemptPlayerMove('W');
    expect(engine.getPlayer().x).toBe(EXIT_X);
    (engine as unknown as { ctx: EpoxyContext }).ctx.triggerButton(BUTTON_X, BUTTON_Y, 'trigger_cloner');
    expect(engine.getPlayer().alive).toBe(false);
    expect(engine.undo()).toBe(true);
    expect(engine.getPlayer().alive).toBe(true);
    expect(engine.getPlayer().x).toBe(EXIT_X + 1);
    expect(releasedCount(engine)).toBe(1);
  });
});

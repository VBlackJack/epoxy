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
 * CC2 rules 68 (CC2LP1 174): a directional block placed on a clone machine releases its clone in the block's own direction (Lexy
 * cloner.activate reads actor.direction), while its arrows keep naming the sides it can be pushed from. The converter keeps the arrows
 * as `dir` and records the own direction as `heading`; the level start gives the block that heading and keeps the arrows in `facing`.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ROOM_ROW, room } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ConfigRegistry } from '../../config/ConfigRegistry';
import { GameEngine } from '../GameEngine';
import type { Direction } from '../types';
import { allowedPushDirs } from './epoxyArrowBlocks';
import type { EpoxyContext } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const BUTTON_X = 3;
const CLONER_X = 7;
const CLONER_Y = 8;
const BLOCK = 'arrow_block_one';
const ARROWS: Direction = 'E';
const HEADING: Direction = 'N';

function load(heading: Direction | undefined): GameEngine {
  const level = room({
    mode: 'cc2',
    terrain: { [`${BUTTON_X},${ROOM_ROW}`]: 'button_red', [`${CLONER_X},${CLONER_Y}`]: 'clone_machine' },
    entities: [{ type: BLOCK, x: CLONER_X, y: CLONER_Y, dir: ARROWS, ...(heading !== undefined ? { heading } : {}) }]
  });
  level.cloneLinks = [{ buttonX: BUTTON_X, buttonY: ROOM_ROW, clonerX: CLONER_X, clonerY: CLONER_Y, templateType: BLOCK, templateDir: heading ?? ARROWS }];
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

const blocksOf = (engine: GameEngine) => engine.getEntities().filter((e) => e.type === BLOCK);

describe('a directional block on a clone machine', () => {
  it('starts in its own direction with its arrows kept in facing', () => {
    const [block] = blocksOf(load(HEADING));
    expect(block.dir).toBe(HEADING);
    expect(block.facing).toBe(ARROWS);
  });

  it('releases its clone in the heading direction while the arrows stay the pushable sides', () => {
    const engine = load(HEADING);
    (engine as unknown as { ctx: EpoxyContext }).ctx.triggerButton(BUTTON_X, ROOM_ROW, 'trigger_cloner');
    const clone = blocksOf(engine).find((e) => e.x !== CLONER_X || e.y !== CLONER_Y);
    expect(clone).toBeDefined();
    expect(clone?.x).toBe(CLONER_X);
    expect(clone?.y).toBe(CLONER_Y - 1);
    expect(clone?.facing).toBe(ARROWS);
    const def = ConfigRegistry.getEntityDef(BLOCK);
    expect(allowedPushDirs(clone as never, def)).toEqual([ARROWS]);
  });

  it('releases its clone along the arrows when no heading is set', () => {
    const engine = load(undefined);
    (engine as unknown as { ctx: EpoxyContext }).ctx.triggerButton(BUTTON_X, ROOM_ROW, 'trigger_cloner');
    const clone = blocksOf(engine).find((e) => e.x !== CLONER_X || e.y !== CLONER_Y);
    expect(clone?.x).toBe(CLONER_X + 1);
    expect(clone?.y).toBe(CLONER_Y);
  });
});

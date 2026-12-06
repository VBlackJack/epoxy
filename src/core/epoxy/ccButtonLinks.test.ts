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
 * Classic CC1 imports follow the frozen Lynx engine for button links (buttons.ts): an unlinked trap stays shut, an unlinked red
 * button fires nothing, and a button works only its first link whose target has the right tile at load. Native levels keep the
 * looser rules.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { playMove } from '../../test/cc2Play';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import type { EpoxyContext } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const MAX_TICKS = 40;
const BROWN_X = 3;
const TRAP_A = { x: 9, y: 9 };
const TRAP_B = { x: 11, y: 9 };
const RED = { x: 8, y: 8 };
const CLONER_A = { x: 5, y: ROOM_ROW };
const CLONER_B = { x: 5, y: ROOM_ROW + 2 };
const TEMPLATE = 'tank';

function loadTraps(mode: RoomMode, links: readonly { x: number; y: number }[], trapCells = [TRAP_A, TRAP_B]): GameEngine {
  const terrain: Record<string, string> = { [`${BROWN_X},${ROOM_ROW}`]: 'button_brown' };
  for (const t of trapCells) terrain[`${t.x},${t.y}`] = 'trap';
  const level = room({ mode, terrain });
  level.trapLinks = links.map((t) => ({ buttonX: BROWN_X, buttonY: ROOM_ROW, trapX: t.x, trapY: t.y }));
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

function standOnBrown(engine: GameEngine): void {
  expect(playMove(engine, 'E').moved).toBe(true);
  let guard = 0;
  while (engine.getPlayer().moveCooldown > 0 && guard++ < MAX_TICKS) engine.tick();
  engine.tick();
}

function loadCloners(mode: RoomMode, linkedCloners: readonly { x: number; y: number }[]): GameEngine {
  const cells = [CLONER_A, CLONER_B];
  const terrain: Record<string, string> = { [`${RED.x},${RED.y}`]: 'button_red' };
  for (const c of cells) terrain[`${c.x},${c.y}`] = 'clone_machine';
  const level = room({
    mode,
    terrain,
    entities: cells.map((c) => ({ type: TEMPLATE, x: c.x, y: c.y, dir: 'E' as const }))
  });
  level.cloneLinks = linkedCloners.map((c) => ({
    buttonX: RED.x,
    buttonY: RED.y,
    clonerX: c.x,
    clonerY: c.y,
    templateType: TEMPLATE,
    templateDir: 'E' as const
  }));
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

function pressRed(engine: GameEngine): number {
  const before = engine.getEntities().length;
  (engine as unknown as { ctx: EpoxyContext }).ctx.triggerButton(RED.x, RED.y, 'trigger_cloner');
  return engine.getEntities().length - before;
}

describe('classic CC1: an unlinked trap stays shut', () => {
  it('stays shut under a held brown button', () => {
    const engine = loadTraps('cc', []);
    standOnBrown(engine);
    expect(engine.isCellClosedTrap(TRAP_A.x, TRAP_A.y)).toBe(true);
  });

  it('is opened by its linked button', () => {
    const engine = loadTraps('cc', [TRAP_A]);
    standOnBrown(engine);
    expect(engine.isCellClosedTrap(TRAP_A.x, TRAP_A.y)).toBe(false);
  });

  it('still opens from any held brown button on native rules', () => {
    const engine = loadTraps('native', []);
    standOnBrown(engine);
    expect(engine.isCellClosedTrap(TRAP_A.x, TRAP_A.y)).toBe(false);
  });
});

describe('classic CC1: an unlinked red button clones nothing', () => {
  it('releases no clone', () => {
    expect(pressRed(loadCloners('cc', []))).toBe(0);
  });

  it('releases the linked cloner only', () => {
    expect(pressRed(loadCloners('cc', [CLONER_A]))).toBe(1);
  });

  it('still fires every occupied clone machine on native rules', () => {
    expect(pressRed(loadCloners('native', []))).toBe(2);
  });
});

describe('classic CC1: a button works only its first valid link', () => {
  it('a brown button opens the first linked trap only', () => {
    const engine = loadTraps('cc', [TRAP_A, TRAP_B]);
    standOnBrown(engine);
    expect(engine.isCellClosedTrap(TRAP_A.x, TRAP_A.y)).toBe(false);
    expect(engine.isCellClosedTrap(TRAP_B.x, TRAP_B.y)).toBe(true);
  });

  it('skips a first link whose target is not a trap at load', () => {
    const notATrap = { x: 13, y: 9 };
    const engine = loadTraps('cc', [notATrap, TRAP_B], [TRAP_A, TRAP_B]);
    standOnBrown(engine);
    expect(engine.isCellClosedTrap(TRAP_B.x, TRAP_B.y)).toBe(false);
  });

  it('a red button fires the first linked cloner only', () => {
    expect(pressRed(loadCloners('cc', [CLONER_A, CLONER_B]))).toBe(1);
  });

  it('native rules keep every link', () => {
    const traps = loadTraps('native', [TRAP_A, TRAP_B]);
    standOnBrown(traps);
    expect(traps.isCellClosedTrap(TRAP_A.x, TRAP_A.y)).toBe(false);
    expect(traps.isCellClosedTrap(TRAP_B.x, TRAP_B.y)).toBe(false);
    expect(pressRed(loadCloners('native', [CLONER_A, CLONER_B]))).toBe(2);
  });
});

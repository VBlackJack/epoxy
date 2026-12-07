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
 * CC2 engine, kill cell: a monster that so much as considers stepping into a real player's cell kills that player during its decision
 * (Lexy game.js 1840-1880, _check_for_player_death) and the player still blocks it, so it tries its next way or stays. The kill lands
 * when the monster pass ends, so the other monsters of the tick still move and none of them enters the dead player's cell.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { buildTestLevel } from '../../test/buildTestLevel';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import { ConfigRegistry } from '../../config/ConfigRegistry';
import type { Cc2LevelData, CompiledLevel, EntityPlacement } from '../types';
import { chooseMonsterDirection } from './epoxyMonsters';
import type { EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const CC2_RECORD = { v: 1, sha256: 'ab'.repeat(32), file: 'one.c2m', order: 1, gridHash: 'x' } as Cc2LevelData;
const ROOM = ['#######', '#.....#', '#.....#', '#.....#', '#######'];
const PLAYER_CELL = { x: 3, y: 2 };
const GLIDER = 'glider';
const HELMET = 'helmet';
const MAX_TICKS = 80;
const BLOB_SEEDS = 24;

type Mode = 'cc2' | 'cc' | 'native';

/** A 5x5 room with the player standing at (3,2) and the given monsters around him. */
function room(entities: EntityPlacement[], mode: Mode): CompiledLevel {
  const rows = ROOM.map((row, y) => (y === PLAYER_CELL.y ? `${row.slice(0, PLAYER_CELL.x)}@${row.slice(PLAYER_CELL.x + 1)}` : row));
  const built = buildTestLevel(rows, { entities });
  if (mode === 'cc2') return { ...built, cc2: CC2_RECORD };
  return mode === 'cc' ? { ...built, rulesFlavor: 'cc' } : built;
}

/** Plays until the player dies (or the tick budget ends) and returns the engine. */
function playUntilDeath(level: CompiledLevel, boots: string[] = []): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  for (const boot of boots) engine.getPlayer().boots.add(boot);
  for (let t = 0; t < MAX_TICKS && engine.getPlayer().alive; t++) engine.tick();
  return engine;
}

const onPlayerCell = (e: { x: number; y: number }): boolean => e.x === PLAYER_CELL.x && e.y === PLAYER_CELL.y;

describe('CC2 kill cell', () => {
  it('a glider facing a live player kills him and turns away instead of entering his cell', () => {
    const engine = playUntilDeath(room([{ type: GLIDER, x: 2, y: 2, dir: 'E' }], 'cc2'));
    expect(engine.getPlayer().alive).toBe(false);
    const glider = engine.getEntities().find((e) => e.type === GLIDER);
    expect(glider).toBeDefined();
    expect(onPlayerCell(glider!)).toBe(false);
    expect(glider!.x).toBeLessThanOrEqual(PLAYER_CELL.x);
  });

  it('a second monster does not enter the dead player cell later in the same tick', () => {
    const engine = playUntilDeath(
      room(
        [
          { type: GLIDER, x: 2, y: 2, dir: 'E' },
          { type: GLIDER, x: 4, y: 2, dir: 'W' }
        ],
        'cc2'
      )
    );
    expect(engine.getPlayer().alive).toBe(false);
    const gliders = engine.getEntities().filter((e) => e.type === GLIDER);
    expect(gliders).toHaveLength(2);
    expect(gliders.some(onPlayerCell)).toBe(false);
  });

  it('regression guard: a helmeted player is not killed and the glider stays out of his cell (the old path already blocks)', () => {
    const engine = playUntilDeath(room([{ type: GLIDER, x: 2, y: 2, dir: 'E' }], 'cc2'), [HELMET]);
    expect(engine.getPlayer().alive).toBe(true);
    const glider = engine.getEntities().find((e) => e.type === GLIDER);
    expect(glider).toBeDefined();
    expect(onPlayerCell(glider!)).toBe(false);
  });

  it.each<Mode>(['cc', 'native'])('a %s level keeps the step-in kill: the glider ends in the player cell', (mode) => {
    const engine = playUntilDeath(room([{ type: GLIDER, x: 2, y: 2, dir: 'E' }], mode));
    expect(engine.getPlayer().alive).toBe(false);
    const glider = engine.getEntities().find((e) => e.type === GLIDER);
    expect(glider).toBeDefined();
    expect(onPlayerCell(glider!)).toBe(true);
  });

  describe('the decision probe of a monster that slides', () => {
    /** The way the glider chooses at (2,2) facing the player, inside an open pass; returns it with the players doomed by the probe. */
    function decide(floor: string | null, type = GLIDER, seed = 0): { dir: string | null; doomed: number } {
      const level = room([{ type, x: 2, y: 2, dir: 'E' }], 'cc2');
      if (floor !== null) level.terrain[2][2] = floor;
      const engine = new GameEngine();
      engine.loadLevel(level, seed);
      const w = (engine as unknown as { w: EpoxyWorld }).w;
      w.ccPassOpen = true;
      const monster = engine.getEntities().find((e) => e.type === type)!;
      const dir = chooseMonsterDirection(w, monster, ConfigRegistry.getEntityDef(type));
      return { dir, doomed: w.cc2ProbeKills?.length ?? 0 };
    }

    it('dooms nobody on ice (Lexy decides a slide with no collision check)', () => {
      expect(decide('ice')).toEqual({ dir: 'E', doomed: 0 });
    });

    it('dooms nobody on a fixed force floor', () => {
      expect(decide('force_e')).toEqual({ dir: 'E', doomed: 0 });
    });

    it('a blob dooms nobody at its decision on the CC2 engine', () => {
      // The blob draws its way from the seed: over many seeds some draw the way into the player, and none may doom him.
      const doomed = Array.from({ length: BLOB_SEEDS }, (_, seed) => decide(null, 'blob', seed).doomed);
      expect(doomed.every((n) => n === 0)).toBe(true);
    });

    it('dooms the player on plain floor (control)', () => {
      expect(decide(null).doomed).toBe(1);
    });
  });
});

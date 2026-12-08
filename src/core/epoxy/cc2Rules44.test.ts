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
 * CC2 rules 44 (CC2LP1 140, Title Deferred): a mirror player listed before the player, on a lit flame jet the player turns off at his own
 * step end, survives, as the reference ends the player's step first (it walks its actors in reverse list order) [approx]; a monster
 * holding the speed boots steps twice as fast off a slide (Lexy attempt_step, hasty trait); the hook a monster held when it stepped decides the pull, whatever the pickup of that step does to its belt.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { ROOM_ROW, room } from '../../test/cc2Room';
import type { RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import type { RuntimeEntity } from '../types';

const SEED = 144;
const MIRROR_CHIP = 'mirror_chip';
const LIT_JET = 'flame_jet_cc2_on';
const GHOST = 'ghost';
const DIRT_BLOCK = 'dirt_block';
const HOOK = 'boots_pull';
const SPEED_BOOTS = 'boots_speed';
const FIRE_BOOTS = 'boots_fire';
const ICE_BOOTS = 'boots_ice';
const FLIPPERS = 'boots_water';
const UNLIT_JET = 'flame_jet_cc2_off';
const GREEN_BUTTON = 'button_green';
const CLOSED_TOGGLE_WALL = 'toggle_wall_closed';
/** A ghost's walking step in ticks on the CC2 engine. */
const WALK_TICKS = 4;
/** The jet goes out the tick after the one the mirror's step ended in, as the player's press did on CC2LP1 140. */
const JET_OUT_AFTER_TICKS = 1;
/** Steps the player keeps walking, so the mirror walks on off the jet. */
const WALK_ON_STEPS = 3;
/** The player's start cell, and the mirror's, on the row below. */
const START_X = 2;
const MIRROR_X = 6;
const MIRROR_ROW = ROOM_ROW + 2;
const GHOST_X = 6;
const BLOCK_X = GHOST_X + 1;
/** Enough ticks for any step of these tests to end. */
const PLAY_TICKS = 60;

beforeEach(() => {
  loadTestConfigs();
});

function load(mode: RoomMode, opts: Parameters<typeof room>[0]): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(room({ ...opts, mode }), SEED);
  return engine;
}

const find = (engine: GameEngine, type: string): RuntimeEntity | undefined => engine.getEntities().find((e) => e.type === type);

describe('CC2 rules 44: a mirror player stepping onto a lit flame jet', () => {
  /**
   * The player walks east (`steps` times); the mirror copies the first step onto a lit jet. With `playerFirst` the mirror is listed
   * before the player, so the player acts first in the reference. With `outAfter` the jet goes out that many ticks after the tick the
   * mirror's step ended in (the press of the player landing late). Returns whether the mirror is still there at the end.
   */
  function mirrorLives(playerFirst: boolean, steps: number, outAfter?: number): boolean {
    const engine = load('cc2', {
      mode: 'cc2',
      startX: START_X,
      entities: [{ type: MIRROR_CHIP, x: MIRROR_X, y: MIRROR_ROW, dir: 'E' }],
      terrain: { [`${MIRROR_X + 1},${MIRROR_ROW}`]: LIT_JET }
    });
    const mirror = find(engine, MIRROR_CHIP) as RuntimeEntity;
    const playerOrdinal = engine.getPlayer().listOrdinal ?? 0;
    mirror.listOrdinal = playerFirst ? playerOrdinal - 1 : playerOrdinal + 1;
    const terrain = (engine as unknown as { w: { terrain: string[][] } }).w.terrain;
    let ended: number | undefined;
    let walked = 0;
    for (let t = 0; t < PLAY_TICKS; t++) {
      if (walked < steps && engine.getPlayer().moveCooldown === 0) {
        engine.attemptPlayerMove('E');
        walked++;
      }
      engine.tick();
      const now = find(engine, MIRROR_CHIP);
      if (ended === undefined && now?.x === MIRROR_X + 1 && now.cooldownTicks === 0) ended = t;
      if (outAfter !== undefined && ended !== undefined && t === ended + outAfter) terrain[MIRROR_ROW][MIRROR_X + 1] = UNLIT_JET;
    }
    return find(engine, MIRROR_CHIP) !== undefined;
  }

  it('survives a jet the player turns off at his own step end when he acts first', () => {
    expect(mirrorLives(true, 1, JET_OUT_AFTER_TICKS)).toBe(true);
  });

  it('burns when its step ends when it acts before the player', () => {
    expect(mirrorLives(false, 1, JET_OUT_AFTER_TICKS)).toBe(false);
  });

  it('still burns on a jet that stays lit, even when it walks on before the held burn comes due', () => {
    expect(mirrorLives(true, 1)).toBe(false);
    expect(mirrorLives(true, WALK_ON_STEPS)).toBe(false);
  });
});

describe('CC2 rules 44: a monster holding the speed boots', () => {
  /** The ticks at which a ghost walking west along the row moved, with the speed boots lying on its first cell. */
  function moveTicks(mode: RoomMode): number[] {
    const engine = load(mode, {
      mode,
      startX: START_X,
      entities: [{ type: GHOST, x: 10, y: ROOM_ROW + 2, dir: 'W' }],
      items: { [`9,${ROOM_ROW + 2}`]: SPEED_BOOTS }
    });
    const moved: number[] = [];
    let x = (find(engine, GHOST) as RuntimeEntity).x;
    for (let t = 0; t < PLAY_TICKS && moved.length < 4; t++) {
      engine.tick();
      const now = (find(engine, GHOST) as RuntimeEntity).x;
      if (now !== x) moved.push(t);
      x = now;
    }
    return moved;
  }

  it('walks its steps after the pickup in half the time on the CC2 engine', () => {
    const moved = moveTicks('cc2');
    const walk = moved[1] - moved[0];
    expect(walk).toBeGreaterThan(1);
    // The first gap is the step onto the boots, taken at its start in Epoxy but hasting only from the next step.
    expect(moved[2] - moved[1]).toBe(Math.ceil(walk / 2));
    expect(moved[3] - moved[2]).toBe(Math.ceil(walk / 2));
  });

  it('presses a button when its shorter step ends', () => {
    /** Ticks from the ghost's step onto the green button to the toggle of the wall, holding `held`. */
    const pressDelay = (held: string[]): number => {
      const engine = load('cc2', {
        mode: 'cc2',
        startX: START_X,
        entities: [{ type: GHOST, x: 10, y: ROOM_ROW + 2, dir: 'W' }],
        terrain: { [`9,${ROOM_ROW + 2}`]: GREEN_BUTTON, [`9,${ROOM_ROW + 4}`]: CLOSED_TOGGLE_WALL }
      });
      (find(engine, GHOST) as RuntimeEntity).heldTools = held;
      let stepped: number | undefined;
      for (let t = 0; t < PLAY_TICKS; t++) {
        engine.tick();
        if (stepped === undefined && find(engine, GHOST)?.x === 9) stepped = t;
        if (engine.getTerrain()[ROOM_ROW + 4][9] !== CLOSED_TOGGLE_WALL) return t - (stepped ?? t);
      }
      throw new Error('the wall never toggled');
    };
    const plain = pressDelay([FIRE_BOOTS]);
    expect(pressDelay([SPEED_BOOTS])).toBe(plain - (WALK_TICKS - Math.ceil(WALK_TICKS / 2)));
  });

  it('keeps its pace off the CC2 engine', () => {
    const moved = moveTicks('cc');
    expect(moved[2] - moved[1]).toBe(moved[1] - moved[0]);
  });
});

describe('CC2 rules 44: the hook a monster held when it stepped', () => {
  /** A ghost going west with a dirt block east of it, holding `held`, with `item` lying on the cell it steps onto. */
  function blockColumn(held: string[], item: string): { block: number; tools: string[] } {
    const engine = load('cc2', {
      mode: 'cc2',
      startX: 11,
      entities: [
        { type: GHOST, x: GHOST_X, y: ROOM_ROW, dir: 'W' },
        { type: DIRT_BLOCK, x: BLOCK_X, y: ROOM_ROW, dir: 'N' }
      ],
      items: { [`${GHOST_X - 1},${ROOM_ROW}`]: item }
    });
    (find(engine, GHOST) as RuntimeEntity).heldTools = held;
    for (let t = 0; t < PLAY_TICKS && find(engine, GHOST)?.x === GHOST_X; t++) engine.tick();
    const ghost = find(engine, GHOST) as RuntimeEntity;
    expect(ghost.x).toBe(GHOST_X - 1);
    return { block: find(engine, DIRT_BLOCK)?.x ?? -1, tools: [...(ghost.heldTools ?? [])] };
  }

  it('still pulls when the pickup of the step pushes the hook off a full belt', () => {
    const { block, tools } = blockColumn([HOOK, ICE_BOOTS, FLIPPERS, SPEED_BOOTS], FIRE_BOOTS);
    expect(tools).not.toContain(HOOK);
    expect(block).toBe(GHOST_X);
  });

  it('does not pull yet in the step that picks the hook up', () => {
    const { block, tools } = blockColumn([FIRE_BOOTS], HOOK);
    expect(tools).toContain(HOOK);
    expect(block).toBe(BLOCK_X);
  });
});

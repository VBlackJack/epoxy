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
 * CC2 rules 65: on the CC2 engine a monster killed by a bomb becomes an explosion actor (Lexy tiletypes.js 1161-1180, 3553-3564) that
 * bars the real player for CC2_SPLASH_BLOCK_PASSES passes and that a monster entering erases, as the blast of a destroyed block does. The
 * same holds for a monster standing on a bomb when the level loads. Epoxy rules and the CC3D pace leave nothing.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { CONVERTED_ID_SUFFIX } from '../cc3d/cc3dConstants';
import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import { CC2_SPLASH_BLOCK_PASSES, splashBarsPlayer } from './epoxyBlocks';
import type { EpoxyWorld } from './epoxyWorld';

const BUG = 'bug';
const BOMB = 'bomb';
const FOLLOWER = 'glider';
const WALL = 'wall';
const BUG_X = 5;
const BOMB_X = BUG_X + 1;
const FOLLOWER_X = BUG_X - 1;
const FAR_PLAYER_X = 11;
const WATCH_TICKS = 40;
/** The tick at which a bug facing the bomb is spent, and the ticks the explosion then bars the player (the pass the bug died in is one of the splash passes). */
const DIED_TICK = 5;
const HELD_TICKS = 4;

beforeEach(() => {
  loadTestConfigs();
});

type Flavor = RoomMode | 'cc3d';

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;
const bugs = (engine: GameEngine) => engine.getEntities().filter((e) => e.type === BUG);
const barred = (engine: GameEngine): boolean => splashBarsPlayer(world(engine), BOMB_X, ROOM_ROW);

function build(flavor: Flavor, entities: Array<{ x: number; type?: string }>, bombX: number): GameEngine {
  const mode: RoomMode = flavor === 'cc3d' ? 'native' : flavor;
  const base = room({
    mode,
    startX: FAR_PLAYER_X,
    terrain: Object.fromEntries(entities.map((e) => [`${e.x},${ROOM_ROW - 1}`, WALL])),
    items: { [`${bombX},${ROOM_ROW}`]: BOMB },
    entities: entities.map((e) => ({ type: e.type ?? BUG, x: e.x, y: ROOM_ROW, dir: 'E' as const }))
  });
  const engine = new GameEngine();
  engine.loadLevel(flavor === 'cc3d' ? { ...base, id: `lane${CONVERTED_ID_SUFFIX}` } : base);
  return engine;
}

/** A bug facing east with a wall on its left, so its turn order chooses the cell ahead, which holds a bomb. */
const bugBeforeBomb = (flavor: Flavor): GameEngine => build(flavor, [{ x: BUG_X }], BOMB_X);

/** The first tick at which the bomb is spent; NaN when it never is. */
function spentTick(engine: GameEngine): number {
  for (let t = 1; t <= WATCH_TICKS; t++) {
    engine.tick();
    if (bugs(engine).length === 0) return t;
  }
  return Number.NaN;
}

describe('CC2 engine: a monster killed by a bomb leaves an explosion', () => {
  it('bars the player from the cell for exactly the splash passes', () => {
    const engine = bugBeforeBomb('cc2');
    expect(barred(engine)).toBe(false);
    const died = spentTick(engine);
    expect(died).toBe(DIED_TICK);
    expect(world(engine).items[ROOM_ROW][BOMB_X]).toBeNull();
    expect(barred(engine)).toBe(true);
    expect(world(engine).blockExplosions.has(ROOM_ROW * world(engine).level.terrain[0].length + BOMB_X)).toBe(true);
    let held = 0;
    while (barred(engine) && held < WATCH_TICKS) {
      engine.tick();
      held++;
    }
    expect(held).toBe(HELD_TICKS);
    expect(HELD_TICKS).toBe(CC2_SPLASH_BLOCK_PASSES - 1);
  });

  it('is erased by a monster that tries to enter the cell', () => {
    const engine = build('cc2', [{ x: FOLLOWER_X, type: FOLLOWER }, { x: BUG_X }], BOMB_X);
    for (let t = 0; t < DIED_TICK; t++) engine.tick();
    expect(barred(engine)).toBe(true);
    const follower = world(engine).entities.find((e) => e.type === FOLLOWER);
    expect(follower).toBeDefined();
    if (follower !== undefined) Object.assign(follower, { x: BUG_X, y: ROOM_ROW, dir: 'E', cooldownTicks: 0 });
    let ticks = 0;
    while (barred(engine) && ticks < WATCH_TICKS) {
      engine.tick();
      ticks++;
    }
    expect(ticks).toBe(1);
    expect(world(engine).blockSplashes.size).toBe(0);
    expect(world(engine).blockExplosions.size).toBe(0);
  });
});

describe('CC2 engine: a monster on a bomb at level load leaves the same explosion', () => {
  it('removes the monster and bars the player for the splash passes', () => {
    const engine = build('cc2', [{ x: BOMB_X }], BOMB_X);
    expect(bugs(engine)).toHaveLength(0);
    expect(world(engine).items[ROOM_ROW][BOMB_X]).toBeNull();
    expect(barred(engine)).toBe(true);
  });
});

describe('Epoxy rules and the CC3D pace leave no explosion', () => {
  it.each([['native'], ['cc3d']] as Array<[Flavor]>)('%s: a monster on a bomb at level load leaves no explosion', (flavor) => {
    const engine = build(flavor, [{ x: BOMB_X }], BOMB_X);
    expect(world(engine).blockSplashes.size).toBe(0);
    expect(world(engine).blockExplosions.size).toBe(0);
    expect(barred(engine)).toBe(false);
  });

  it.each([['native'], ['cc3d']] as Array<[Flavor]>)('%s: the bug that steps onto the bomb leaves nothing', (flavor) => {
    const engine = bugBeforeBomb(flavor);
    // Play is begun: on a converted CC3D level nothing acts before the first step.
    if (flavor === 'cc3d') engine.beginPlayForTests();
    for (let t = 0; t < WATCH_TICKS; t++) engine.tick();
    expect(world(engine).blockSplashes.size).toBe(0);
    expect(barred(engine)).toBe(false);
  });
});

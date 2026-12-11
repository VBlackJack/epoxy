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
 * CC2 engine, rules 81 (CC2LP1 158, 130 and 089): the push of a block that is moving or sliding on a slide cell is queued, not made
 * (Lexy can_actor_enter_cell must_pending_push, game.js:1980-1996), a block that holds a queued push refuses every other push (Lexy
 * can_push, game.js:113), and a queued push the block cannot make falls back to the floor's own way in the same step (Lexy
 * _possibly_bonk, game.js:1127-1160). Played on the Lexy lanes of src/core/epoxy/__fixtures__/cc2-lanes (prefix l158_), small scenes
 * built from an empty grid.
 *
 * tick() call k plays the Lexy tic k - 1, so the value read after call k is the end-of-tic value of Lexy tic k - 1. Every expected
 * value is read from a Lexy run of the same lane (steam-strict, the same inputs), never from the engine. A push queued in Lexy before the
 * lane starts is injected on both sides (Lexy: block.pending_push; engine: cc2PendingPush) before the tic named.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadCc2Lane } from '../../test/cc2LaneFixture';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { Direction, RuntimeEntity } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const PREFIX = 'l158_';
const SEED = 0;
const BLOCK_KIND = 'block';
type Cell = [number, number];

/** The held keys per Lexy tic, for the tics that have any. */
type Inputs = Readonly<Record<number, readonly Direction[]>>;

async function load(lane: string): Promise<GameEngine> {
  const engine = new GameEngine();
  engine.loadLevel(await loadCc2Lane(lane, PREFIX), SEED);
  return engine;
}

const blocks = (engine: GameEngine): RuntimeEntity[] => engine.getEntities().filter((e) => e.kind === BLOCK_KIND);
const blockCell = (engine: GameEngine): Cell => [blocks(engine)[0].x, blocks(engine)[0].y];

/**
 * Plays `tics` Lexy tics and returns, after each, what `read` gives. An input of Lexy tic t is given before call t + 1; a push
 * named in `queued` is put on the first block before its tic.
 */
function trace<T>(engine: GameEngine, tics: number, read: (engine: GameEngine) => T, inputs: Inputs = {}, queued: Readonly<Record<number, Direction>> = {}): T[] {
  const out: T[] = [];
  for (let tic = 0; tic < tics; tic++) {
    if (queued[tic] !== undefined) blocks(engine)[0].cc2PendingPush = queued[tic];
    const keys = inputs[tic];
    if (keys !== undefined) engine.attemptPlayerMoveHeld([...keys]);
    engine.tick();
    out.push(read(engine));
  }
  return out;
}

describe('a queued push the block cannot make falls back to the floor way (commit 1)', () => {
  it('goes on east in the same step when the south is a wall (Lexy lane l158_inj_fallback, push queued before tic 1)', async () => {
    // Lexy: the block on the east force floors is at (3,3) at tics 0 and 1, the queued south push meets the wall at (3,4), the bonk
    // sends it east: (4,3) at tic 2, (5,3) at tic 4.
    const engine = await load('inj_fallback');
    expect(trace(engine, 6, blockCell, {}, { 1: 'S' })).toEqual([[3, 3], [3, 3], [4, 3], [4, 3], [5, 3], [5, 3]]);
  });

  it('takes the queued way when it is open (Lexy lane l158_inj_fallback, push queued before tic 3)', async () => {
    // Lexy: at (4,3) at tic 2, the queue is taken at tic 4 and the block leaves south to (4,4).
    const engine = await load('inj_fallback');
    expect(trace(engine, 6, blockCell, {}, { 3: 'S' })).toEqual([[3, 3], [3, 3], [4, 3], [4, 3], [4, 4], [4, 4]]);
  });

  it('spends the queued push whatever way the block went', async () => {
    const engine = await load('inj_fallback');
    trace(engine, 6, blockCell, {}, { 1: 'S' });
    expect(blocks(engine)[0].cc2PendingPush).toBeUndefined();
  });
});

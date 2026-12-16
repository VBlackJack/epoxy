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
 * CC2 engine: a refused key makes the player step on the floor again, so he takes the way a flipped force floor has now (see
 * EpoxyWorld.cc2KeyRefused, Lexy lane l160_d_key_player). The refused mark is part of the hidden state a snapshot carries. A key that
 * acts at once (the input-time judgement of a level without actor order) no longer exists on the CC2 engine: every level stores the
 * input for the player's turn, so only the hidden-state part of the former scene is left.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadCc2Lane } from '../../test/cc2LaneFixture';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import { cc2HiddenStateKey, type EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const LANE = 'd_key_player';
const LANE_PREFIX = 'l160_';
const SEED = 0;

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

describe('a refused key in the hidden state', () => {
  it('the hidden state key tells a world with a refused key from one without', async () => {
    const engine = new GameEngine();
    engine.loadLevel(await loadCc2Lane(LANE, LANE_PREFIX), SEED);
    const without = cc2HiddenStateKey(world(engine));
    world(engine).cc2KeyRefused = true;
    expect(cc2HiddenStateKey(world(engine))).not.toBe(without);
  });
});

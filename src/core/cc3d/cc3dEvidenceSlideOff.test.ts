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

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import type { Direction } from '../types';
import { device, room, withMob } from './cc3dEvidenceRig';
import { cc3dLevel } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';
import { convertCc3dLevel } from './cc3dToEpoxy';
import { DifferentialPair } from './cc3dToEpoxyDifferential';

/**
 * A block that leaves ice or a force floor for a plain cell takes a fast step before the cell acts on it, and until then it
 * cannot be pushed, carried along by a chain or melted. The CC3D engine and the converted level are compared after every tick
 * (player, level state, terrain, items, blocks and monsters).
 */

beforeEach(() => {
  loadTestConfigs();
});

const SEED = 1;
type Press = readonly [tick: number, dir: Direction];

interface Run {
  /** The first tick the engines differed at, with what differed; null when they agreed on every tick. */
  mismatch: string | null;
  /** The CC3D blocks and monsters after each tick, as `type@x,y` sorted. */
  bodies: string[];
  /** The CC3D terrain after each tick. */
  terrain: string[];
}

function play(rows: string[], glyphs: Record<string, GlyphMeaning>, presses: readonly Press[], ticks: number): Run {
  const source = cc3dLevel(rows, { glyphs });
  const pair = new DifferentialPair(source, convertCc3dLevel(source).level, SEED);
  const run: Run = { mismatch: null, bodies: [], terrain: [] };
  for (let tick = 0; tick < ticks; tick++) {
    for (const [at, dir] of presses) {
      if (at !== tick) continue;
      pair.rig.press(dir);
      pair.epoxy.attemptPlayerMove(dir);
    }
    pair.rig.tick(1);
    pair.epoxy.tick();
    const found = pair.compare({ entities: true, items: true });
    if (found && run.mismatch === null) run.mismatch = `tick ${tick} ${found.field}: ${found.detail}`;
    run.bodies.push(pair.rig.entities.map((e) => `${e.type}@${e.x},${e.y}`).sort().join(' '));
    run.terrain.push(pair.rig.engine.getTerrain().join(';'));
  }
  return run;
}

/**
 * The player pushes a dirt block onto a loop of force floors that brings it back to the plain cell below him, where the fast
 * step that leaves the floor begins at tick 10.
 */
const LOOP = room('@K>v', '..<<', '....');
/** The same loop one row longer, with an ice block between the player and the cell the dirt block leaves the floor to. */
const CHAIN_LOOP = room('@K>v', '.Z.v', '..<<', '....');
/**
 * A press at each tick around the end of the fast step, with what stands in the room afterwards: the block blocked by the player on its
 * way, the push refused while it finishes its step, then the push accepted.
 */
const PUSHES: ReadonlyArray<readonly [tick: number, bodies: string]> = [
  [8, 'dirt_block@3,2'],
  [9, 'dirt_block@2,2'],
  [10, 'dirt_block@2,3'],
  [11, 'dirt_block@2,3'],
  [12, 'dirt_block@2,3']
];
/** The same for the push of the ice block into the dirt block: at tick 11 the chain is refused. */
const CHAINS: ReadonlyArray<readonly [tick: number, bodies: string]> = [
  [10, 'dirt_block@3,3 ice_block@2,3'],
  [11, 'dirt_block@2,3 ice_block@2,2'],
  [12, 'dirt_block@2,4 ice_block@2,3'],
  [13, 'dirt_block@2,4 ice_block@2,3'],
  [14, 'dirt_block@2,4 ice_block@2,3']
];

describe('a block leaving a force floor', () => {
  it.each(PUSHES)('pushed at tick %i: the engines agree, and the block ends as %s', (tick, bodies) => {
    const run = play(LOOP, {}, [[0, 'E'], [tick, 'S']], 24);
    expect(run.mismatch).toBeNull();
    expect(run.bodies[run.bodies.length - 1]).toBe(bodies);
  });

  it.each(CHAINS)('pushed into by an ice block at tick %i: the engines agree, and the blocks end as %s', (tick, bodies) => {
    const run = play(CHAIN_LOOP, {}, [[0, 'E'], [tick, 'S']], 28);
    expect(run.mismatch).toBeNull();
    expect(run.bodies[run.bodies.length - 1]).toBe(bodies);
  });
});

describe('an ice block leaving a force floor beside a held screamer', () => {
  it('is melted when its step has ended, not before', () => {
    const glyphs = { Z: { mob: { kind: 'block_ice' as const } }, T: withMob(device('trap'), { kind: 'screamer', dir: 'N' }), q: device('trap_control') };
    const run = play(room('@Z>>...', '....T.q'), glyphs, [[0, 'E']], 24);
    expect(run.mismatch).toBeNull();
    const melted = run.bodies.findIndex((bodies) => !bodies.includes('ice_block'));
    expect(melted, 'the block was never melted').toBeGreaterThan(0);
  });
});

describe('a block that crushes a monster as it leaves the floor', () => {
  it.each([
    ['ice', 'II'],
    ['force floors', '>>']
  ])('%s: the control under the monster acts at the end of the step', (_name, floor) => {
    const glyphs = {
      Y: withMob(device('toggle_control', { color: 'green' }), { kind: 'golem_yellow', dir: 'N' }),
      J: device('toggle_door', { color: 'green', open: false })
    };
    const run = play(room(`@K${floor}Y..`, '.....J.'), glyphs, [[0, 'E']], 24);
    expect(run.mismatch).toBeNull();
    expect(run.bodies[run.bodies.length - 1]).not.toContain('golem');
    expect(run.terrain[run.terrain.length - 1], 'the door never changed').not.toBe(run.terrain[0]);
  });
});

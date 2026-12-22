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
import type { Direction, RuntimeEntity } from '../types';
import { device, room, withMob } from './cc3dEvidenceRig';
import { cc3dLevel } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';
import { convertCc3dLevel } from './cc3dToEpoxy';
import { DifferentialPair } from './cc3dToEpoxyDifferential';
import type { Cc3dMobKind } from './model';

/**
 * The speed orb on a converted level against the CC3D engine, compared after every tick (player, level state, terrain,
 * items, blocks and monsters) and pinned to literal ticks. What the real game was observed to do is stated in
 * cc3dSpeedOrb.test.ts; presses are made while the player is at rest.
 */

beforeEach(() => {
  loadTestConfigs();
});

const SEED = 1;
type Press = readonly [tick: number, dir: Direction];

interface Run {
  /** The first tick the engines differed at, with what differed; null when they agreed on every tick. */
  mismatch: string | null;
  /** The converted level's entities after each tick. */
  entities: RuntimeEntity[][];
  pair: DifferentialPair;
}

function play(rows: string[], glyphs: Record<string, GlyphMeaning>, presses: readonly Press[], ticks: number): Run {
  const source = cc3dLevel(rows, { glyphs });
  const pair = new DifferentialPair(source, convertCc3dLevel(source).level, SEED);
  const run: Run = { mismatch: null, entities: [], pair };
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
    run.entities.push(pair.epoxy.getEntities().map((e) => ({ ...e })));
  }
  return run;
}

describe('a Snappy or Nibble refused on a force floor', () => {
  it.each(['snappy', 'nibble'] as const)('does not start its rest again: a %s decides as soon as it is off the floor', (kind: Cc3dMobKind) => {
    const glyphs = {
      m: { stack: [{ kind: 'force' as const, dir: 'E' as const }], mob: { kind } },
      J: device('toggle_door', { color: 'green', open: false }),
      Y: device('toggle_control', { color: 'green' })
    };
    const run = play(['########', '#mJ...##', '##.#####', '#@Y...##', '########'], glyphs, [[0, 'E']], 40);
    expect(run.mismatch).toBeNull();
  });
});

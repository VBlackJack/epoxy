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

import { beforeEach, describe, expect, it } from 'vitest';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { device, playTicks, room, withMob } from './cc3dEvidenceRig';
import type { TickRun } from './cc3dEvidenceRig';
import { convertCc3dLevel } from './cc3dToEpoxy';
import { DifferentialPair } from './cc3dToEpoxyDifferential';
import { cc3dLevel } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';

/**
 * A blue golem control: it acts as a step onto it starts, the step of a block too, and it turns a sliding golem round as
 * well. Each case compares both engines at every tick.
 */

beforeEach(() => {
  loadTestConfigs();
});

const GLYPHS: Record<string, GlyphMeaning> = {
  '*': device('golem_control_blue'),
  x: device('clone_switch'),
  g: withMob(device('floor'), { kind: 'golem_blue', dir: 'E' }),
  Z: { mob: { kind: 'block_ice' } },
  M: withMob(device('clone_machine', { dir: 'E' }), { kind: 'block_dirt', dir: 'E' })
};

const PUSH_ROOM = room('@Z*....', '#######', '.g.....');

function play(rows: string[], presses: string, ticks: number): TickRun {
  const run = playTicks({ rows, glyphs: GLYPHS, moves: '' }, presses, ticks);
  run.cc3d.forEach((frame, tick) => expect(run.epoxy[tick], `tick ${tick}`).toEqual(frame));
  return run;
}

describe('a blue golem control', () => {
  it('turns the golems as the pushed block starts onto it', () => {
    play(PUSH_ROOM, 'E0', 24);
  });

  it('turns the golems as a cloned block starts onto it', () => {
    play(room('@x.....', '##M*...', '#######', '.g.....'), 'E0', 24);
  });

  it('turns them once for each step onto it', () => {
    play(PUSH_ROOM, 'E0 E4 E8', 30);
  });

  it('turns a golem that is sliding on ice', () => {
    const run = play(['#########', '#@.*....#', '#########', '#gIIIIII#', '#########'], 'E0 E4', 20);
    expect(run.cc3d[4].bodies).not.toBe(run.cc3d[3].bodies);
  });

  it('leaves the way of a random force floor to the golem standing on it', () => {
    const rows = room('gf#.....', '########', '.@.*....');
    const glyphs = { ...GLYPHS, f: device('force_random') };
    const run = playTicks({ rows, glyphs, moves: '' }, 'W0 E8 E16 E24', 40);
    run.cc3d.forEach((frame, tick) => expect(run.epoxy[tick], `tick ${tick}`).toEqual(frame));
    // The golem is held on the floor by the wall, and the player has worked the control.
    expect(run.epoxy[39].bodies).toContain('golem_blue@2,1');
    expect(run.epoxy[39].player).toBe('4,3');
  });

  // A guard: it also passed before the control acted on a block's step.
  it('turns a golem that started the level on a random force floor', () => {
    const rows = room('...f...', '#######', '@*.....');
    const glyphs = { ...GLYPHS, f: withMob(device('force_random'), { kind: 'golem_blue', dir: 'E' }) };
    const run = playTicks({ rows, glyphs, moves: '' }, 'E0', 12);
    run.cc3d.forEach((frame, tick) => expect(run.epoxy[tick], `tick ${tick}`).toEqual(frame));
    expect(run.epoxy[0].bodies).toBe('golem_blue@3,1');
  });

  it('is taken back by an undo in the middle of the step', () => {
    const source = cc3dLevel(PUSH_ROOM, { glyphs: GLYPHS });
    const pair = new DifferentialPair(source, convertCc3dLevel(source).level, 1, false);
    const golem = (): string => pair.epoxy.getEntities().filter((e) => e.type === 'golem_blue').map((e) => `${e.x},${e.y} ${e.dir}`).join();
    const before = golem();
    const stepOnce = (): string[] => {
      expect(pair.epoxy.attemptPlayerMove('E')).toBe(true);
      return Array.from({ length: 2 }, () => {
        pair.epoxy.holdPlayerDirection?.(null);
        pair.epoxy.tick();
        return golem();
      });
    };
    const first = stepOnce();
    expect(pair.epoxy.undo()).toBe(true);
    expect(golem()).toBe(before);
    expect(stepOnce()).toEqual(first);
  });
});

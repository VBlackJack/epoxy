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
import { convertCc3dLevel } from './cc3dToEpoxy';
import { DifferentialPair } from './cc3dToEpoxyDifferential';
import { device, playTicks, room, withMob } from './cc3dEvidenceRig';
import type { TickRun } from './cc3dEvidenceRig';
import { cc3dLevel } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';

/**
 * The step of a yellow golem on a converted CC3D level: it starts when the player's step onto the control ends and takes
 * the time of a monster's step, as on the CC3D engine. Each case compares both engines at every tick.
 */

beforeEach(() => {
  loadTestConfigs();
});

const GLYPHS: Record<string, GlyphMeaning> = {
  '*': device('golem_control_yellow'),
  g: withMob(device('floor'), { kind: 'golem_yellow', dir: 'E' }),
  q: device('toggle_control', { color: 'green' })
};

function play(rows: string[], presses: string, ticks: number): TickRun {
  const run = playTicks({ rows: room(...rows), glyphs: GLYPHS, moves: '' }, presses, ticks);
  run.cc3d.forEach((frame, tick) => expect(run.epoxy[tick], `tick ${tick}`).toEqual(frame));
  return run;
}

describe('the step of a yellow golem', () => {
  it('starts when the player arrives on the control', () => {
    const run = play(['@*...', '#####', '#g...'], 'E0', 10);
    expect(run.cc3d[2].bodies).toBe('golem_yellow@2,3');
    expect(run.cc3d[3].bodies).toBe('golem_yellow@3,3');
  });

  it('is made once for each control, four ticks apart', () => {
    const run = play(['@**..', '#####', '#g...'], 'E0 E4', 14);
    expect(run.cc3d[7].bodies).toBe('golem_yellow@4,3');
  });

  it('acts on a control it enters when the step ends', () => {
    const run = play(['@*....', '######', '#gq...', '###J##'], 'E0', 12);
    expect(run.cc3d[6].terrain).not.toBe(run.cc3d[5].terrain);
  });

  it('pushes a line of two blocks, as the player does', () => {
    const run = play(['@*....', '######', '#gZK..'], 'E0', 12);
    expect(run.cc3d[3].bodies).toBe('dirt_block_3d@5,3 golem_yellow@3,3 ice_block_3d@4,3');
  });

  it('is lost in water when the step ends', () => {
    const run = play(['@*...', '#####', '#gW..'], 'E0', 12);
    expect(run.cc3d[5].bodies).toBe('golem_yellow@3,3');
    expect(run.cc3d[11].bodies).toBe('');
  });

  // A guard: it also passed before the step was timed as on CC3D.
  it('is taken back by an undo in the middle of it', () => {
    const source = cc3dLevel(room('@*...', '#####', '#g...'), { glyphs: GLYPHS });
    const pair = new DifferentialPair(source, convertCc3dLevel(source).level, 1, false);
    const golem = (): string => pair.epoxy.getEntities().filter((e) => e.type === 'golem_yellow').map((e) => `${e.x},${e.y}:${e.cooldownTicks}`).join(' ');
    const before = golem();
    const stepOnce = (): string[] => {
      expect(pair.epoxy.attemptPlayerMove('E')).toBe(true);
      return Array.from({ length: 8 }, () => {
        pair.epoxy.holdPlayerDirection?.(null);
        pair.epoxy.tick();
        return golem();
      });
    };
    const first = stepOnce();
    expect(first.at(-1)).not.toBe(before);
    expect(pair.epoxy.undo()).toBe(true);
    expect(golem()).toBe(before);
    expect(stepOnce()).toEqual(first);
  });

  it('is sent through a teleporter when the step ends', () => {
    const run = play(['@*.....', '#######', '#gt..t.'], 'E0', 16);
    expect(new Set(run.cc3d.map((frame) => frame.bodies)).size).toBeGreaterThan(2);
  });
});

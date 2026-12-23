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
import { playTicks, withMob } from './cc3dEvidenceRig';
import type { TickRun } from './cc3dEvidenceRig';
import { room } from './cc3dEvidenceRig';
import type { GlyphMeaning } from './cc3dTestMaps';

/**
 * A rotating bot of a converted CC3D level turns at the start of the tick, before anything moves, as on the CC3D engine.
 * Each case compares both engines at every tick: the bots and their facing, their beams and the player.
 */

beforeEach(() => {
  loadTestConfigs();
});

/** Ticks of two turns of a rotating bot and a little more. */
const TWO_TURNS = 130;

function expectSameTicks(run: TickRun): void {
  run.cc3d.forEach((frame, tick) => expect(run.epoxy[tick], `tick ${tick}`).toEqual(frame));
}

describe('the tick a rotating bot turns', () => {
  it.each(['bot_cw', 'bot_ccw'] as const)('%s: the beam moves on the same tick in both engines', (kind) => {
    const run = playTicks({ rows: room('@......', '.......', '...r...', '.......', '.......'), glyphs: { r: withMob({}, { kind, dir: 'N' }) }, moves: '' }, 'E0', TWO_TURNS);
    expectSameTicks(run);
    expect(run.cc3d[59].beam).not.toBe(run.cc3d[60].beam);
  });

  it.each([59, 60, 61, 120])('a push made before tick %i wins over the turn of that tick', (tick) => {
    const rows = room('........', '........', '........', '.@.r....', '........', '........', '........');
    const run = playTicks({ rows, glyphs: { r: withMob({}, { kind: 'bot_cw', dir: 'N' }) }, moves: '' }, `E0 E${tick}`, tick + 8);
    expectSameTicks(run);
    expect(run.epoxy[tick].bodies).toBe('turret_cw@5,4:E');
  });

  // Between the push and the next tick, a push made just before a turn tick shows the bot a quarter turn behind: the turn
  // still to come brings it to the way of the push. Nothing judges the beams before that turn.
  it.each([
    [59, 'turret_cw@5,4:E'],
    [60, 'turret_cw@5,4:N']
  ] as const)('shows the bot pushed just before tick %i, until that tick, as %s', (tick, shown) => {
    const rows = room('........', '........', '........', '.@.r....', '........', '........', '........');
    const { pair } = playTicks({ rows, glyphs: { r: withMob({}, { kind: 'bot_cw', dir: 'N' }) }, moves: '' }, 'E0', tick);
    const bot = (): string => pair.epoxy.getEntities().map((e) => `${e.type}@${e.x},${e.y}:${e.facing}`).join(' ');
    pair.rig.press('E');
    pair.epoxy.attemptPlayerMove('E');
    expect(bot()).toBe(shown);
    pair.rig.tick(1);
    pair.epoxy.tick();
    expect(bot()).toBe('turret_cw@5,4:E');
    expect(pair.epoxy.getPlayer().alive).toBe(true);
    expect(pair.rig.player.alive).toBe(true);
  });

  it('spares a player who leaves the beam on the tick it turns away from where he goes', () => {
    const rows = room('.......', '.......', '...r...', '.......', '...@...', '.......');
    const run = playTicks({ rows, glyphs: { r: withMob({}, { kind: 'bot_cw', dir: 'N' }) }, moves: '' }, 'W0 E4 W60', 70);
    expectSameTicks(run);
    expect(run.cc3d[69].player).toBe('3,5');
  });

  it('judges the beams once, at the end of the tick of a press: a monster that leaves one then lives', () => {
    const rows = room('@.......', '........', '........', '..sm....', '........');
    const glyphs: Record<string, GlyphMeaning> = {
      s: withMob({}, { kind: 'bot_static', dir: 'E' }),
      m: withMob({}, { kind: 'baby_blinky', dir: 'N' })
    };
    const run = playTicks({ rows, glyphs, moves: '' }, 'E0', 8);
    expectSameTicks(run);
    expect(run.cc3d[0].bodies).toContain('baby_blinky@4,3');
  });
});

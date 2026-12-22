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

import type { Direction } from '../types';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { device, playBots, room, withMob } from './cc3dEvidenceRig';
import { beamAtStart, expectSameDeath, playerAtPress } from './cc3dEvidenceAsserts';
import type { BotCompare, BotRun } from './cc3dEvidenceRig';
import type { GlyphMeaning } from './cc3dTestMaps';

/**
 * Coverage evidence for a security bot standing on a clone machine: the CC3D engine and the converted level are played tick
 * by tick and compared on the facing of every bot, the cells their beams cover and the player. At load CC3D gives such a
 * bot the direction of the machine (not the one of the file); a copy is a new bot that leaves in the direction of the machine.
 */

beforeEach(() => {
  loadTestConfigs();
});

/** Ticks between two presses. */
const SPACING = 16;
/** Ticks of a run that only needs the first moves. */
const SHORT_TICKS = 60;
/** Ticks a copy appears after the press that put the player on the switch. */
const COPY_DELAY_TICKS = 4;
/** Ticks after the press at which the first compared frame differs when the copy appears: the CC3D frame is one tick ahead. */
const COPY_MISMATCH_TICK = COPY_DELAY_TICKS - 1;
/** Ticks one full turn of the rotating bots takes: they turn every three seconds. */
const ROTATION_PERIOD_TICKS = 60;
/** First press spacing and step of the sweep over one rotation period, and the number of its steps. */
const SWEEP_FIRST_SPACING = SPACING;
const SWEEP_STEP = 4;
const SWEEP_STEPS = ROTATION_PERIOD_TICKS / SWEEP_STEP + 1;
/** Ticks after the second press the sweep runs for. */
const SWEEP_TAIL_TICKS = 150;
/** The direction of the machine in every scenario. */
const MACHINE_DIR: Direction = 'E';
/** The file directions of the bot that differ from the direction of the machine. */
const FILE_DIRECTIONS: readonly Direction[] = ['N', 'S', 'W'];

type BotKind = 'bot_static' | 'bot_cw' | 'bot_ccw' | 'bot_multi';
type FixedKind = 'bot_static' | 'bot_multi';
const FIXED_KINDS: readonly FixedKind[] = ['bot_static', 'bot_multi'];
const ROTATING_KINDS = ['bot_cw', 'bot_ccw'] as const;
/** How the rig names a kind in its frames. */
const SHORT_NAME: Record<BotKind, string> = { bot_static: 'fixed', bot_cw: 'cw', bot_ccw: 'ccw', bot_multi: 'multi' };

interface GlyphOptions {
  /** A clone switch is linked to the machine (the default); false leaves the machine alone. */
  linked?: boolean;
  /** The machine has no direction. */
  machineWithoutDir?: boolean;
}

/** A clone machine facing east with a bot on it, and a clone switch unless `linked` is false. */
function glyphs(kind: BotKind, dir: Direction, options: GlyphOptions = {}): Record<string, GlyphMeaning> {
  return {
    ...(options.linked === false ? {} : { x: device('clone_switch') }),
    M: withMob(device('clone_machine', options.machineWithoutDir === true ? {} : { dir: MACHINE_DIR }), { kind, dir })
  };
}

function play(rows: string[], map: Record<string, GlyphMeaning>, presses: string, ticks: number, mode: BotCompare = 'ticks', spacing = SPACING): BotRun {
  return playBots({ rows, glyphs: map, moves: '' }, presses, ticks, mode, spacing);
}

const last = (run: BotRun): BotRun['frames'][number] => run.frames[run.frames.length - 1];
/** The bots of every frame, per engine: the lists the two engines showed at the same absolute tick. */
const botLists = (run: BotRun): { cc3d: string[]; epoxy: string[] } => ({ cc3d: run.frames.map((f) => f.cc3d.bots), epoxy: run.frames.map((f) => f.epoxy.bots) });

describe('a bot on a clone machine, at load', () => {
  describe.each([...FIXED_KINDS, ...ROTATING_KINDS])('%s', (kind) => {
    it.each(FILE_DIRECTIONS)('faces the way of the machine, not the file way %s, before and after the first ticks', (dir) => {
      const run = play(room('@xM..', '.....'), glyphs(kind, dir), '', 3);
      const expected = `${SHORT_NAME[kind]}@3,1:${MACHINE_DIR}`;
      for (const frame of run.frames) {
        expect(frame.cc3d.bots).toBe(expected);
        expect(frame.epoxy.bots).toBe(expected);
      }
      expect(run.mismatch).toBeNull();
    });
  });

  it.each(FIXED_KINDS)('%s keeps the way of the machine through the first step', (kind) => {
    const run = play(room('@xM..', '.....'), glyphs(kind, 'N'), 'S', SHORT_TICKS);
    expect(run.mismatch).toBeNull();
    const expected = `${SHORT_NAME[kind]}@3,1:${MACHINE_DIR}`;
    for (const frame of run.frames) {
      expect(frame.cc3d.bots).toBe(expected);
      expect(frame.epoxy.bots).toBe(expected);
    }
  });

  it.each(FIXED_KINDS)('%s without a linked switch faces the way of the machine too (the converter alone)', (kind) => {
    const run = play(room('@.M..', '.....'), glyphs(kind, 'W', { linked: false }), 'S', SHORT_TICKS);
    expect(run.mismatch).toBeNull();
    expect(last(run).cc3d.bots).toBe(`${SHORT_NAME[kind]}@3,1:${MACHINE_DIR}`);
    expect(last(run).epoxy.bots).toBe(last(run).cc3d.bots);
  });

  it.each(FIXED_KINDS)('%s on a machine with no way keeps the way of the file', (kind) => {
    const run = play(room('@.M..', '.....'), glyphs(kind, 'W', { linked: false, machineWithoutDir: true }), 'S', SHORT_TICKS);
    expect(run.mismatch).toBeNull();
    expect(last(run).cc3d.bots).toBe(`${SHORT_NAME[kind]}@3,1:W`);
    expect(last(run).epoxy.bots).toBe(last(run).cc3d.bots);
  });
});

describe('the beam of a bot on a clone machine', () => {
  // The machine is at 3,2 and faces east: its beam covers 4,2 to 6,2. The player walks up the column 5 from 5,4 and meets it at 5,2, a cell
  // no beam of the file way (north 3,1; south 3,3 to 3,5; west 2,2 and 1,2) covers.
  const ROOM = room('.....', '..M..', '.....', '....@');
  const KILL_PRESSES = 'NN';
  /** The frames of the two presses, and the frame the second one's tick kills in. */
  const KILL_PRESS_FRAMES = [0, 16];
  const KILL_FRAME = 17;
  const SPARED_PRESSES = 'WW';

  it.each(FILE_DIRECTIONS)('kills the player who crosses the beam of the machine way, whatever the file way %s', (dir) => {
    const run = play(ROOM, glyphs('bot_static', dir, { linked: false }), KILL_PRESSES, SHORT_TICKS);
    expectSameDeath(run, KILL_FRAME, [playerAtPress(KILL_PRESS_FRAMES), beamAtStart]);
    expect(last(run).cc3d.player).toContain('x:');
    expect(last(run).epoxy.player).toBe(last(run).cc3d.player);
  });

  it.each(FILE_DIRECTIONS)('spares the player who stays out of every beam, file way %s', (dir) => {
    const run = play(ROOM, glyphs('bot_static', dir, { linked: false }), SPARED_PRESSES, SHORT_TICKS);
    expect(run.mismatch).toBeNull();
    expect(last(run).cc3d.player).not.toContain('x:');
    expect(last(run).epoxy.player).not.toContain('x:');
  });
});

describe('the copies of a bot on a clone machine', () => {
  // The machine sits between two walls, so that no beam of it or of its copy reaches the player's row. The player steps on the switch at
  // 3,3 and back off it, three times: one copy leaves at 5,1; the next two find its cell taken.
  const ROOM = room('..#M...', '..##...', '@.x....');
  const PRESSES = 'EEWWEEWWEEWW';
  const BOTS = new RegExp(`^(fixed|multi)@4,1:${MACHINE_DIR} (fixed|multi)@5,1:${MACHINE_DIR}$`);

  it.each(FIXED_KINDS)('%s: the same bots, cells and facings as CC3D after every press, after one copy and after three', (kind) => {
    for (const dir of FILE_DIRECTIONS) {
      const run = play(ROOM, glyphs(kind, dir), PRESSES, SPACING * PRESSES.length + SPACING, 'settled');
      expect(run.mismatch, `${kind} ${dir}`).toBeNull();
      expect(last(run).cc3d.bots).toMatch(BOTS);
      expect(last(run).epoxy.bots).toBe(last(run).cc3d.bots);
      expect(last(run).cc3d.player).not.toContain('x:');
    }
  });

  it.each(FIXED_KINDS)('%s: every tick shows the same bots, in the same cells and facings, in both engines', (kind) => {
    const run = play(ROOM, glyphs(kind, 'N'), PRESSES, SPACING * PRESSES.length);
    const lists = botLists(run);
    expect(lists.epoxy).toEqual(lists.cc3d);
    expect(new Set(lists.cc3d).size).toBe(2);
  });

  it.each(FIXED_KINDS)('%s: the lag-aligned compare still sees the copy one tick apart (the playBots lag, not an engine difference), pinned', (kind) => {
    // Both engines show the copy at the same absolute tick (cc3dEvidenceCloneTiming.test.ts compares them in absolute ticks), but the Epoxy
    // player arrives on the switch one tick before the CC3D one (BOT_FRAME_LAG), so the lag-aligned frames show the copy one tick apart.
    // Nothing else differs.
    const run = play(ROOM, glyphs(kind, 'N'), 'EE', SPACING + SHORT_TICKS);
    expect(run.mismatch).not.toBeNull();
    expect(run.mismatch?.tick).toBe(SPACING + COPY_MISMATCH_TICK);
    const m = run.mismatch!;
    expect(m.cc3d.bots).toMatch(BOTS);
    expect(m.epoxy.bots).toMatch(new RegExp(`^(fixed|multi)@4,1:${MACHINE_DIR}$`));
    expect(m.cc3d.player).toBe(m.epoxy.player);
  });
});

describe('a push on the bot that stands on a clone machine', () => {
  // The template stays on its machine in CC3D whatever the side the player pushes from; the conversion does too, so there is no difference to pin.
  it.each([
    ['from the west', room('@M..x', '.....'), 'E'],
    ['from the south', room('.....', '.M..x', '@....'), 'EN'],
    ['from the north', room('@....', '.M..x', '.....'), 'ES']
  ] as const)('is held on its machine %s, as in CC3D', (_name, rows, presses) => {
    const run = play([...rows], glyphs('bot_static', 'N'), presses, SHORT_TICKS);
    expect(run.mismatch).toBeNull();
    for (const frame of run.frames) {
      expect(frame.cc3d.bots).toMatch(/^fixed@\d,\d:E$/);
      expect(frame.epoxy.bots).toBe(frame.cc3d.bots);
    }
    expect(new Set(run.frames.map((f) => f.epoxy.bots)).size).toBe(1);
  });
});

describe('a rotating bot on a clone machine, after a copy', () => {
  // CC3D spawns the copy and puts a fresh template on the machine, back to the way of the machine; the conversion does the same
  // (spawnFromClonerOneWay). Whatever the moment of the press in the period of rotation, the templates and the copies agree at the end.
  // The player waits in a niche no beam reaches: the machine sits between two walls and its beams only meet the copy and the walls.
  const ROOM = room('..#M...', '..##...', '@.x....');
  const PRESSES = 'EE';
  const spacings = Array.from({ length: SWEEP_STEPS }, (_, i) => SWEEP_FIRST_SPACING + i * SWEEP_STEP);

  it.each(ROTATING_KINDS)('%s: the template goes back to the machine way and the copy agrees, whatever the moment of the press in one period', (kind) => {
    const copyFacing = /^[a-z]+@4,1:([NESW]) [a-z]+@5,1:([NESW])$/;
    for (const spacing of spacings) {
      const run = play(ROOM, glyphs(kind, 'N'), PRESSES, spacing + SWEEP_TAIL_TICKS, 'settled', spacing);
      expect(run.mismatch, `${kind} spacing ${spacing}`).toBeNull();
      expect(last(run).cc3d.player).not.toContain('x:');
      expect(last(run).epoxy.player).not.toContain('x:');
      const cc3d = copyFacing.exec(last(run).cc3d.bots);
      const epoxy = copyFacing.exec(last(run).epoxy.bots);
      expect(cc3d, `${kind} spacing ${spacing}`).not.toBeNull();
      expect(epoxy, `${kind} spacing ${spacing}`).not.toBeNull();
      // The copy (second group) and the template (first group) both agree.
      expect(epoxy?.[2], `${kind} spacing ${spacing}`).toBe(cc3d?.[2]);
      expect(epoxy?.[1], `${kind} spacing ${spacing}`).toBe(cc3d?.[1]);
    }
  });
});

describe('a rotating bot template on a machine with no direction (pinned difference)', () => {
  // CC3D lets the copy out in the direction the template faces just now (cc3dDevices activateMachine: the layer direction, else the
  // template direction), which a rotating bot has turned at its first step; Epoxy lets it out in the direction of the file.
  const ROOM = room('....', '..M.', '....', '@.x.');
  const COPY_TICKS = 40;

  it('a clockwise template facing north that has turned east at the first step: the copy leaves east in CC3D, north in Epoxy', () => {
    const run = play(ROOM, glyphs('bot_cw', 'N', { machineWithoutDir: true }), 'EE', COPY_TICKS);
    expect(run.mismatch).not.toBeNull();
    const copies = (bots: string): string[] => bots.split(' ').filter((bot) => bot.startsWith('cw@') && !bot.startsWith('cw@3,2:'));
    const final = last(run);
    expect(copies(final.cc3d.bots).join(' ')).toContain('cw@4,2:E');
    expect(copies(final.epoxy.bots).join(' ')).toContain('cw@3,1:N');
  });
});

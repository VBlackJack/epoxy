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
import type { BotCompare, BotRun } from './cc3dEvidenceRig';
import { beamAtStart, botsAtTurn, expectSameDeath, playerAtPress } from './cc3dEvidenceAsserts';
import type { GlyphMeaning } from './cc3dTestMaps';
import { cc3dModel } from './cc3dTestMaps';
import { classifyLevel, EPOXY_COVERAGE, KEY_BOT_ON_CLONE_MACHINE } from './epoxyCoverage';
import type { Cc3dMobKind } from './model';

/**
 * Coverage evidence for the security bots: the CC3D engine and the converted level (the bot played as a turret) are played
 * tick by tick, or press by press, and compared on the facing of every bot, the cells their beams cover, the blocks and
 * monsters and the player. A bot is a block that fires: it faces the way of its last step, turns once at the player's first
 * step and every three seconds after, and its beam stops where a dirt block could not go.
 */

beforeEach(() => {
  loadTestConfigs();
});

/** Ticks a scenario runs for: more than six turns of a rotating bot. */
const LONG_TICKS = 400;
/** Ticks of a scenario that only needs the first moves. */
const SHORT_TICKS = 160;
/** Ticks between two presses. */
const SPACING = 16;
/** Cells a bot beam covers when nothing stops it. */
const BEAM_LENGTH = 3;
const DIRECTIONS: readonly Direction[] = ['N', 'E', 'S', 'W'];
const ROTATING_KINDS = ['bot_cw', 'bot_ccw'] as const;
type BotKind = 'bot_static' | 'bot_cw' | 'bot_ccw' | 'bot_multi';

const bot = (kind: BotKind, dir: Direction): GlyphMeaning => withMob({}, { kind, dir });
const mob = (kind: Cc3dMobKind, dir: Direction = 'E'): GlyphMeaning => withMob({}, { kind, dir });

function play(rows: string[], glyphs: Record<string, GlyphMeaning>, presses: string, ticks: number, mode: BotCompare = 'ticks'): BotRun {
  return playBots({ rows, glyphs, moves: '' }, presses, ticks, mode, SPACING);
}

/** The facings the CC3D bots showed over a run (the letter after the colon of each bot). */
function facingsOf(run: BotRun): Set<string> {
  const found = new Set<string>();
  for (const frame of run.frames) for (const match of frame.cc3d.bots.matchAll(/:([NESW])/g)) found.add(match[1]);
  return found;
}

const last = (run: BotRun): BotRun['frames'][number] => run.frames[run.frames.length - 1];
const beamCells = (run: BotRun): number => (last(run).cc3d.beam === '' ? 0 : last(run).cc3d.beam.split(' ').length);

describe('the rotation of a bot', () => {
  describe.each(ROTATING_KINDS)('%s', (kind) => {
    it.each(DIRECTIONS)('turns at the first step and every three seconds after, as the CC3D bot does, from %s', (start) => {
      const run = play(room('@..B...', '.......', '.......'), { B: bot(kind, start) }, 'S', LONG_TICKS);
      expect(run.mismatch).toBeNull();
      expect(facingsOf(run).size).toBe(DIRECTIONS.length);
      expect(run.pair.rig.player.alive).toBe(true);
    });
  });

  it.each(['bot_static', 'bot_multi'] as const)('%s never turns', (kind) => {
    const run = play(room('@..B...', '.......', '.......'), { B: bot(kind, 'E') }, 'S', LONG_TICKS);
    expect(run.mismatch).toBeNull();
    expect(facingsOf(run).size).toBe(1);
  });

  it('does not turn, and fires nothing, until the player takes a step: a bump into a wall starts nothing', () => {
    const run = play(room('@..B...', '.......', '.......'), { B: bot('bot_cw', 'N') }, 'WWWWWWWWWWWWWWWW', LONG_TICKS);
    expect(run.mismatch).toBeNull();
    expect(facingsOf(run)).toEqual(new Set(['N']));
    expect(run.frames.every((frame) => frame.cc3d.beam === '' && frame.epoxy.beam === '')).toBe(true);
  });

  it('turns a bot round to the standing player, and kills the player alike', () => {
    const run = play(room('.....', '..B..', '@....'), { B: bot('bot_cw', 'N') }, 'N', LONG_TICKS);
    expectSameDeath(run, 121, [playerAtPress([0]), botsAtTurn([0, 60, 120])]);
    expect(run.pair.rig.player.alive).toBe(false);
    expect(run.pair.epoxy.getPlayer().alive).toBe(false);
    expect(run.pair.epoxy.getPlayer().deathReasonKey).toBe(run.pair.rig.player.deathReasonKey);
  });

  it('holds two bots turning at once, one each way, in the same phase', () => {
    const run = play(room('B...C', '.....', '.....', '@....'), { B: bot('bot_cw', 'N'), C: bot('bot_ccw', 'N') }, 'E', LONG_TICKS);
    expect(run.mismatch).toBeNull();
    expect(facingsOf(run).size).toBe(DIRECTIONS.length);
  });
});

describe('a pushed bot', () => {
  it.each(DIRECTIONS.filter((dir) => dir !== 'E'))('a static bot facing %s takes the way of the push, as in CC3D', (start) => {
    const run = play(room('.....', '.@B..', '.....'), { B: bot('bot_static', start) }, 'EEE', SHORT_TICKS, 'settled');
    expect(run.mismatch).toBeNull();
    expect(last(run).cc3d.bots).toContain(':E');
  });

  it.each(ROTATING_KINDS)('a %s pushed by the first step turns after the push, from the way of the push', (kind) => {
    const run = play(room('.....', '.@B..', '.....'), { B: bot(kind, 'N') }, 'E', SHORT_TICKS, 'settled');
    expect(run.mismatch).toBeNull();
    // After the push (east) and the turn of the first step: south for a clockwise bot, north for a counter-clockwise one.
    expect(run.frames[SPACING - 1].cc3d.bots).toContain(kind === 'bot_cw' ? ':S' : ':N');
    expect(run.frames[SPACING - 1].epoxy.bots).toBe(run.frames[SPACING - 1].cc3d.bots);
  });

  it.each(ROTATING_KINDS)('a %s pushed after play has started takes the way of the push, then goes on turning', (kind) => {
    const run = play(room('@....', '.....', '..B..', '.....'), { B: bot(kind, 'N') }, 'SESSS', LONG_TICKS, 'settled');
    expect(run.mismatch).toBeNull();
    const second = play(room('.....', '.@B..', '.....'), { B: bot(kind, 'N') }, 'WEEE', LONG_TICKS, 'settled');
    expect(second.mismatch).toBeNull();
    expect(facingsOf(second).size).toBeGreaterThan(1);
  });

  it('a multi bot is pushed as the others', () => {
    const run = play(room('.@B..', '.....', '.....'), { B: bot('bot_multi', 'N') }, 'EE', SHORT_TICKS, 'settled');
    expect(run.mismatch).toBeNull();
  });

  it('a bot a push cannot move, against a wall or another block or bot, keeps its way', () => {
    for (const rows of [room('@B#..', '.....'), room('@Bb..', '.....'), room('@KB..', '.....')]) {
      const run = play(rows, { B: bot('bot_cw', 'N'), b: bot('bot_static', 'S'), K: mob('block_dirt') }, 'EEE', SHORT_TICKS, 'settled');
      expect(run.mismatch).toBeNull();
      expect(last(run).cc3d.bots).toMatch(/cw@[23],1/);
    }
  });

  it('slides on ice and stops at the wall without bouncing back, at the cell and the way CC3D leaves it', () => {
    const run = play(room('@BIII', '.....'), { B: bot('bot_static', 'S') }, 'EEE', SHORT_TICKS, 'settled');
    expect(run.mismatch).toBeNull();
    expect(last(run).cc3d.bots).toBe('fixed@5,1:E');
  });

  it('takes the way of the force floor that carries it, and keeps it when the step is refused', () => {
    for (const [rows, way] of [
      [room('@B>>.', '.....', '.....'), 'E'],
      [room('@B^..', '.....', '.....'), 'N']
    ] as const) {
      const run = play(rows, { B: bot('bot_ccw', 'S') }, 'EEEE', LONG_TICKS, 'settled');
      expect(run.mismatch).toBeNull();
      expect(facingsOf(run).has(way)).toBe(true);
    }
  });

  it('is pushed on by a sliding ice block', () => {
    const run = play(room('@Z.B..', '......'), { Z: mob('block_ice'), B: bot('bot_cw', 'N') }, 'EEEE', LONG_TICKS, 'settled');
    expect(run.mismatch).toBeNull();
  });
});

describe('what a bot is pushed into', () => {
  /** The ground at the cell east of the bot, and whether the bot goes onto it (it does when it ends east of its start). */
  const GROUNDS: Array<[string, GlyphMeaning, boolean]> = [
    ['water', device('water'), false],
    ['fire', device('fire'), false],
    ['slime', device('slime'), false],
    ['the exit', device('exit'), false],
    ['an item', { item: { kind: 'fish' } }, false],
    ['dirt', device('dirt'), true],
    ['gravel', device('gravel'), true],
    ['sand', device('sand'), true],
    ['a pressure plate', device('plate', { color: 'green' }), true]
  ];

  it.each(GROUNDS)('%s: the bot is refused or let in as in CC3D', (_name, ground, enters) => {
    const run = play(room('@BG..', '.....'), { B: bot('bot_static', 'E'), G: ground }, 'EEEE', SHORT_TICKS, 'settled');
    expect(run.mismatch).toBeNull();
    expect(last(run).cc3d.bots.includes('fixed@2,1')).toBe(!enters);
  });

  it('a bomb: both go, a teleporter: the bot comes out of the other one', () => {
    const bomb = play(room('@BO..', '.....'), { B: bot('bot_static', 'E') }, 'EEEE', SHORT_TICKS, 'settled');
    expect(bomb.mismatch).toBeNull();
    expect(last(bomb).cc3d.bots).toBe('');
    const teleport = play(room('@Bt...', '.....t'), { B: bot('bot_static', 'E') }, 'EEEE', SHORT_TICKS, 'settled');
    expect(teleport.mismatch).toBeNull();
  });
});

describe('what stops the beam of a bot', () => {
  /** A bot facing east, the terrain under test next to it and a corridor for the player below a wall, out of the beam. */
  const beamAgainst = (ground: GlyphMeaning, extra: Record<string, GlyphMeaning> = {}): BotRun =>
    play(room('BT...', '#####', '@....', '.....'), { B: bot('bot_static', 'E'), T: ground, ...extra }, 'EEEE', SHORT_TICKS);

  const STOPS: Array<[string, GlyphMeaning]> = [
    ['a wall', device('wall')],
    ['fire', device('fire')],
    ['the exit', device('exit')],
    ['a red socket', device('socket_red')],
    ['a door', device('door', { color: 'red' })],
    ['a keys gate', device('gate_keys')],
    ['a tools gate', device('gate_tools')],
    ['a closed toggle door', device('toggle_door', { color: 'green', open: false })],
    ['a closed hold door', device('hold_door', { color: 'green', open: false })],
    ['an appearing wall', device('appearing_wall')],
    ['a false wall', device('false_wall')],
    ['a push-up wall', device('push_up_wall')],
    ['a clone machine', device('clone_machine', { dir: 'E' })],
    ['a fish', { item: { kind: 'fish' } }],
    ['a key', { item: { kind: 'key', color: 'red' } }],
    ['an orb', { item: { kind: 'orb_ice' } }],
    ['a thin wall on the far side', { stack: [{ kind: 'floor' }], panels: ['W'] }],
    ['a dirt block', mob('block_dirt')],
    ['an ice block', mob('block_ice')],
    ['a colour block', withMob({}, { kind: 'block_color', color: 'blue' })],
    ['a reflector', withMob({}, { kind: 'reflector', mirror: 'LU' })],
    ['a laser shooter', mob('laser_shooter')],
    ['another bot', bot('bot_static', 'N')]
  ];
  it.each(STOPS)('%s stops it, and the cell is not covered', (_name, ground) => {
    const run = beamAgainst(ground);
    expect(run.mismatch).toBeNull();
    expect(beamCells(run)).toBe(0);
  });

  const PASSES: Array<[string, GlyphMeaning]> = [
    ['water', device('water')],
    ['dirt', device('dirt')],
    ['gravel', device('gravel')],
    ['sand', device('sand')],
    ['ice', device('ice')],
    ['a force floor', device('force', { dir: 'E' })],
    ['slime', device('slime')],
    ['a turtle', device('turtle')],
    ['a blue teleporter', device('teleport_blue')],
    ['a red teleporter', device('teleport_red')],
    ['an open toggle door', device('toggle_door', { color: 'green', open: true })],
    ['a bomb', device('bomb')],
    ['a trap', device('trap')],
    ['a pressure plate', device('plate', { color: 'green' })],
    ['a clone switch', device('clone_switch')],
    ['a laser controller', device('laser_controller')],
    ['an open socket (no chip left)', device('socket')]
  ];
  it.each(PASSES)('%s lets it through: three cells are covered', (_name, ground) => {
    const run = beamAgainst(ground);
    expect(run.mismatch).toBeNull();
    expect(beamCells(run)).toBe(BEAM_LENGTH);
  });

  it('a socket that still wants a chip stops it', () => {
    const run = play(room('BT.i.', '#####', '@....'), { B: bot('bot_static', 'E'), T: device('socket') }, 'EEEE', SHORT_TICKS);
    expect(run.mismatch).toBeNull();
    expect(beamCells(run)).toBe(0);
  });

  it('a thin wall on the near side lets the first cell through and stops there', () => {
    const run = beamAgainst({ stack: [{ kind: 'floor' }], panels: ['E'] });
    expect(run.mismatch).toBeNull();
    expect(beamCells(run)).toBe(1);
  });

  it('a thin wall on the bot side of its own cell stops the beam at once', () => {
    const run = play(room('BT...', '#####', '@....'), { B: { ...bot('bot_static', 'E'), panels: ['E'] }, T: device('floor') }, 'EEEE', SHORT_TICKS);
    expect(run.mismatch).toBeNull();
    expect(beamCells(run)).toBe(0);
  });

  it('a multi bot casts a beam on each side, and every side is stopped alike', () => {
    const run = play(room('..B..', '..#..', '.....', '@....'), { B: bot('bot_multi', 'N') }, 'E', SHORT_TICKS);
    expect(run.mismatch).toBeNull();
    // East and west reach the walls of the room two cells off, north and south are walled at once.
    expect(beamCells(run)).toBe(2 * 2);
  });

  it('two beams cross in one cell, which shows both axes', () => {
    const run = play(room('..B..', '.....', 'C....', '.....', '@....'), { B: bot('bot_static', 'S'), C: bot('bot_static', 'E') }, 'EE', SHORT_TICKS);
    expect(run.mismatch).toBeNull();
    expect(last(run).cc3d.beam).toContain('hv');
  });

  it('a beam facing a beam: neither bot is hit and both beams stop at the other bot', () => {
    const run = play(room('B...C', '.....', '.....', '@....'), { B: bot('bot_static', 'E'), C: bot('bot_static', 'W') }, 'EEE', SHORT_TICKS);
    expect(run.mismatch).toBeNull();
    // Each beam covers the three cells between the bots and stops at the bot facing it; the cells are the same ones.
    expect(beamCells(run)).toBe(BEAM_LENGTH);
  });
});

describe('what a beam kills', () => {
  const column = (presses: string, rows = room('..B..', '.....', '.....', '.....', '@....')): BotRun => play(rows, { B: bot('bot_static', 'S') }, presses, SHORT_TICKS);

  it('kills the player who walks into it, and says so the same way', () => {
    const run = column('NEEEE');
    expectSameDeath(run, 33, [playerAtPress([0, SPACING, 2 * SPACING]), beamAtStart]);
    expect(run.pair.rig.player.alive).toBe(false);
    expect(run.pair.epoxy.getPlayer().alive).toBe(false);
    expect(run.pair.epoxy.getPlayer().deathReasonKey).toBe(run.pair.rig.player.deathReasonKey);
  });

  // The second press steps into the beam of the file way on the frame the bot turns away from it: CC3D has not turned yet when
  // it judges, and the turn does not come once he is dead, so the beam stays drawn on him.
  it.each([
    ['E', 59, 60, [0, 59], [0]],
    ['N', 119, 120, [0, 119], [0, 60]]
  ] as const)('kills the player who steps into the beam of a rotating bot on the tick it turns, file way %s', (dir, spacing, deathFrame, pressFrames, turnFrames) => {
    const rows = room('.....', '..B..', '.....', '@....');
    const run = playBots({ rows, glyphs: { B: bot('bot_cw', dir) }, moves: '' }, 'EE', SHORT_TICKS, 'ticks', spacing);
    expectSameDeath(run, deathFrame, [playerAtPress(pressFrames), botsAtTurn(turnFrames)]);
    expect(last(run).epoxy.beam.split(' ')).toContain('3,4:v');
  });

  it('spares the player beyond its length', () => {
    const run = column('EEEE');
    expect(run.mismatch).toBeNull();
    expect(run.pair.rig.player.alive).toBe(true);
    expect(run.pair.epoxy.getPlayer().alive).toBe(true);
  });

  it('spares the player behind a block, and the block is not harmed', () => {
    const run = play(room('..B..', '..K..', '.....', '@....'), { B: bot('bot_static', 'S'), K: mob('block_dirt') }, 'NEEE', SHORT_TICKS);
    expect(run.mismatch).toBeNull();
    expect(run.pair.rig.player.alive).toBe(true);
    expect(last(run).cc3d.others).toBe('dirt_block_3d@3,2');
  });

  it('the player standing on the exit of the cell is not covered: the exit stops the beam', () => {
    const run = play(room('..B..', '..X..', '.....', '@....'), { B: bot('bot_static', 'S') }, 'EEE', SHORT_TICKS);
    expect(run.mismatch).toBeNull();
  });

  it.each([
    ['a yellow golem', mob('golem_yellow', 'S')],
    ['a blue golem', mob('golem_blue', 'S')],
    ['a walker', mob('walker', 'S')]
  ])('kills %s standing in it', (_name, monster) => {
    const run = play(room('..B..', '..g..', '.....', '.....', '@....'), { B: bot('bot_static', 'S'), g: monster }, 'E', SHORT_TICKS, 'final');
    expect(run.mismatch).toBeNull();
    expect(last(run).cc3d.others).toBe('');
    expect(last(run).epoxy.others).toBe('');
  });

  it('kills a monster that walks into it, and spares one that walks outside it', () => {
    const run = play(room('.B...', '.....', '...p.', '.....', '@....'), { B: bot('bot_static', 'S'), p: mob('bouncer', 'W') }, 'N', SHORT_TICKS, 'final');
    expect(run.mismatch).toBeNull();
    expect(last(run).cc3d.others).toBe('');
    const outside = play(room('.B...', '.....', '.....', '.....', '..p.@'), { B: bot('bot_static', 'S'), p: mob('bouncer', 'W') }, 'N', SHORT_TICKS);
    expect(outside.pair.rig.entities.some((e) => e.type === 'pink_ball')).toBe(true);
    expect(outside.pair.epoxy.getEntities().some((e) => e.type === 'bouncer')).toBe(true);
  });
});

describe('a bot on a clone machine', () => {
  const GLYPHS = (kind: BotKind, dir: Direction): Record<string, GlyphMeaning> => ({
    x: device('clone_switch'),
    M: withMob(device('clone_machine', { dir: 'E' }), { kind, dir })
  });

  it('is copied the way CC3D copies it, the copy leaving in the way of the machine', () => {
    const run = play(room('@xM..', '.....'), GLYPHS('bot_static', 'N'), 'E', SHORT_TICKS);
    expect(last(run).cc3d.bots).toContain('fixed@4,1:E');
    expect(last(run).epoxy.bots).toContain('fixed@4,1:E');
  });

  it.each(['bot_static', 'bot_multi'] as const)('%s: the template that stays on the machine faces the way of the machine in both engines, and only the lag-aligned frame of the copy differs', (kind) => {
    const name = kind === 'bot_static' ? 'fixed' : 'multi';
    // The player waits out of every beam, in a niche: a multi bot fires on every side, and its beam would kill a player beside the switch.
    const run = play(room('..#M...', '..##...', '@.x....'), GLYPHS(kind, 'N'), 'EE', SHORT_TICKS);
    for (const frame of run.frames) {
      expect(frame.cc3d.bots).toContain(`${name}@4,1:E`);
      expect(frame.epoxy.bots).toContain(`${name}@4,1:E`);
    }
    // The copy appears at the same absolute tick in both (see cc3dEvidenceCloneTiming.test.ts); the one-tick gap here is the lag of playBots
    // (BOT_FRAME_LAG: Epoxy moves the logical cell of the player at the press, CC3D at the next tick), not an engine difference.
    expect(run.mismatch).not.toBeNull();
    expect(run.mismatch?.cc3d.bots).toBe(`${name}@4,1:E ${name}@5,1:E`);
    expect(run.mismatch?.epoxy.bots).toBe(`${name}@4,1:E`);
  });

  it('is the key of its own in the coverage, which a rotating or multi bot template on a clone machine raises and a fixed one does not', () => {
    const onMachine = cc3dModel(room('@xM..', '.....'), GLYPHS('bot_multi', 'N'));
    expect(classifyLevel(onMachine).approx).toContain(KEY_BOT_ON_CLONE_MACHINE);
    const fixedOnMachine = cc3dModel(room('@xM..', '.....'), GLYPHS('bot_static', 'N'));
    expect(classifyLevel(fixedOnMachine).approx).not.toContain(KEY_BOT_ON_CLONE_MACHINE);
    expect(EPOXY_COVERAGE[KEY_BOT_ON_CLONE_MACHINE].level).toBe('approx');
    expect(EPOXY_COVERAGE[KEY_BOT_ON_CLONE_MACHINE].reason).toContain('cc3dEvidenceBots.test.ts');
    const plain = cc3dModel(room('@..B.'), { B: bot('bot_cw', 'N') });
    expect(classifyLevel(plain).verdict).toBe('exact');
    for (const kind of ['bot_static', 'bot_cw', 'bot_ccw', 'bot_multi'] as const) {
      expect(EPOXY_COVERAGE[kind].level, kind).toBe('exact');
      expect(EPOXY_COVERAGE[kind].reason, kind).toContain('cc3dEvidenceBots.test.ts');
    }
  });
});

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
import { cc3dLevel } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';
import { Cc3dRig } from './cc3dTestRig';
import type { Cc3dMobKind, Cc3dTerrain } from './model';
import type { Direction } from '../types';

/**
 * The speed orb on the CC3D engine, in literal ticks: while the player holds it, every mob counts its step and its rest
 * at half speed, on every tick. [P] marks what was observed in the real game; the other cases follow the same rule and
 * were not observed. He takes the orb as his step onto it starts [P], and the mobs, which act after him, are slowed in that
 * tick. Not observed: whether the real game slows them in that tick or the next, a pickup while he already walks or slides,
 * losing the orb and the order on a tools gate, a device under the orb, a block pushed off the orb.
 */

beforeEach(() => {
  loadTestConfigs();
});

const mob = (kind: Cc3dMobKind, dir: Direction = 'E', mirror?: string): GlyphMeaning => ({ mob: { kind, dir, mirror } });
const device = (kind: 'laser_controller' | 'clone_switch'): GlyphMeaning => ({ stack: [{ kind: 'floor' }, { kind }] });
const rigOf = (rows: string[], glyphs: Record<string, GlyphMeaning> = {}, timeLimitSeconds = 0): Cc3dRig =>
  new Cc3dRig(cc3dLevel(rows, { glyphs, timeLimitSeconds }));
/** The orb cell of a map, or plain floor for the same map without it. */
const ORB = 's';
const NO_ORB = '.';
/** Entities of one display id. */
const only = (rig: Cc3dRig, type: string): { x: number; y: number; cooldownTicks: number } | undefined =>
  rig.entities.find((e) => e.type === type);
/** A walker with a long corridor, and the player one cell from the orb in a row of his own. */
const corridor = (orb: string): Cc3dRig => rigOf(['#M.......#', '##########', `#@${orb}#######`], { M: mob('bouncer') });

describe('the tick the orb starts to act', () => {
  // The walker's first step starts in tick 0, so a press before tick 1, 2 or 3 takes the orb inside that step.
  it.each([0, 1, 2, 3])('slows the step under way from the first tick of the step onto the orb, pressed before tick %i [P]', (p) => {
    const rig = corridor(ORB);
    if (p > 0) {
      rig.afterTick(p - 1);
      expect(rig.entities[0]).toMatchObject({ x: 2, cooldownTicks: 4 - p });
    }
    rig.press('E');
    rig.afterTick(p);
    expect(rig.engine.getToolKinds()).toContain('orb_speed');
    expect(rig.entities[0]).toMatchObject({ x: 2, cooldownTicks: 7 - 2 * p });
    rig.afterTick(7 - p);
    expect(rig.entities[0]).toMatchObject({ x: 2, cooldownTicks: 0 });
    rig.afterTick(8 - p);
    expect(rig.entities[0]).toMatchObject({ x: 3, cooldownTicks: 7 });
  });

  it('slows the step that starts in the tick of the pickup [P]', () => {
    const rig = corridor(ORB);
    rig.afterTick(3);
    expect(rig.entities[0]).toMatchObject({ x: 2, cooldownTicks: 0 });
    rig.press('E');
    rig.afterTick(4);
    expect(rig.entities[0]).toMatchObject({ x: 3, cooldownTicks: 7 });
  });

  it('keeps the player at his own pace while the monster beside him is slowed [P]', () => {
    const rig = rigOf(['#M.......#', '##########', '#@s....###'], { M: mob('bouncer') });
    rig.press('E');
    rig.afterTick(3);
    rig.press('E');
    rig.afterTick(4);
    expect(rig.player).toMatchObject({ x: 3, moveCooldown: 3 });
    rig.afterTick(7);
    expect(rig.player).toMatchObject({ x: 3, moveCooldown: 0 });
    expect(rig.entities[0]).toMatchObject({ x: 2, cooldownTicks: 0 });
    rig.afterTick(8);
    expect(rig.entities[0]).toMatchObject({ x: 3, cooldownTicks: 7 });
  });
});

describe('taking the orb on the way', () => {
  const orbUnder = (...stack: Cc3dTerrain[]): GlyphMeaning => ({ stack, item: { kind: 'orb_speed' } });

  it('takes it off the item view in the first tick of the step', () => {
    const rig = rigOf(['#@s..#']);
    expect(rig.engine.getItems()[0][2]).not.toBeNull();
    rig.press('E');
    rig.afterTick(0);
    expect(rig.engine.getItems()[0][2]).toBeNull();
    expect(rig.player.moveCooldown).toBeGreaterThan(0);
  });

  it('takes it as a forced step onto it starts (not observed)', () => {
    const rig = rigOf(['#M.......#', '##########', '#@Is..####'], { M: mob('bouncer') });
    rig.press('E');
    rig.afterTick(1);
    expect(rig.engine.getToolKinds()).not.toContain('orb_speed');
    rig.afterTick(2);
    expect(rig.engine.getToolKinds()).toContain('orb_speed');
    expect(rig.entities[0]).toMatchObject({ x: 2, cooldownTicks: 3 });
    rig.afterTick(5);
    expect(rig.entities[0]).toMatchObject({ x: 2, cooldownTicks: 0 });
    rig.afterTick(6);
    expect(rig.entities[0]).toMatchObject({ x: 3, cooldownTicks: 7 });
  });

  it('takes it on the teleport the player lands on, when his step ends', () => {
    const rig = rigOf(['#M.......#', '##########', '#@k.O..###'], { M: mob('bouncer'), O: orbUnder({ kind: 'teleport_blue' }) });
    rig.press('E');
    rig.afterTick(2);
    expect(rig.engine.getToolKinds()).not.toContain('orb_speed');
    rig.afterTick(3);
    expect(rig.player.x).toBe(4);
    expect(rig.engine.getToolKinds()).toContain('orb_speed');
    expect(rig.entities[0]).toMatchObject({ x: 2, cooldownTicks: 1 });
  });

  it('takes it from under a door as the step that opens it starts', () => {
    const rig = rigOf(['#M.......#', '##########', '#@rO..####'], {
      M: mob('bouncer'),
      O: orbUnder({ kind: 'floor' }, { kind: 'door', color: 'red' })
    });
    rig.walk('E');
    rig.press('E');
    rig.afterTick(4);
    expect(rig.engine.getToolKinds()).toContain('orb_speed');
    expect(rig.entities[0]).toMatchObject({ x: 3, cooldownTicks: 7 });
  });

  it('releases a clone slowed from a switch under the orb (a device under the orb: not observed)', () => {
    const machine: GlyphMeaning = { stack: [{ kind: 'floor' }, { kind: 'clone_machine', dir: 'E' }], mob: { kind: 'bouncer', dir: 'E' } };
    const rig = rigOf(['#@Om...#'], { O: orbUnder({ kind: 'floor' }, { kind: 'clone_switch' }), m: machine });
    rig.walk('E');
    expect(rig.entities.find((e) => e.x === 4)?.cooldownTicks).toBe(7);
  });

  it('is killed by a monster that walks into the cell in the tick of the pickup (not observed)', () => {
    const free = rigOf(['#@.m..#'], { m: mob('bouncer', 'W') });
    free.press('E');
    free.afterTick(0);
    expect(free.player.alive).toBe(false);
    const rig = rigOf(['#@sm..#'], { m: mob('bouncer', 'W') });
    rig.press('E');
    rig.afterTick(0);
    expect(rig.player.alive).toBe(false);
  });

  it('keeps the tool a full belt drops on the orb cell', () => {
    const rig = rigOf(['#@aofws.#']);
    rig.walk('E', 'E', 'E', 'E');
    rig.press('E');
    rig.afterTick(16);
    expect(rig.engine.getToolKinds()).toEqual(['orb_force', 'orb_fire', 'orb_water', 'orb_speed']);
    rig.afterTick(19);
    expect(rig.engine.getToolKinds()).toEqual(['orb_force', 'orb_fire', 'orb_water', 'orb_speed']);
    expect(rig.engine.getItems()[0][6]).not.toBeNull();
  });

  it('takes it again when the player steps back onto it after a full belt dropped it', () => {
    const rig = rigOf(['#@saofw..#']);
    rig.walk('E', 'E', 'E', 'E', 'E');
    expect(rig.engine.getToolKinds()).not.toContain('orb_speed');
    rig.walk('E');
    rig.press('W');
    rig.afterTick(24);
    expect(rig.engine.getToolKinds()).toEqual(['orb_force', 'orb_fire', 'orb_water', 'orb_speed']);
    rig.afterTick(27);
    expect(rig.engine.getToolKinds()).toEqual(['orb_force', 'orb_fire', 'orb_water', 'orb_speed']);
    expect(rig.engine.getItems()[0][6]).not.toBeNull();
  });

  it('plays the same ticks again after an undo in the middle of the step', () => {
    const trace = (rig: Cc3dRig): string[] => {
      const ticks: string[] = [];
      for (let tick = 2; tick < 14; tick++) {
        rig.afterTick(tick);
        ticks.push(JSON.stringify([rig.player, rig.entities, rig.engine.getToolKinds(), rig.engine.getItems()]));
      }
      return ticks;
    };
    const straight = corridor(ORB);
    straight.afterTick(1);
    straight.press('E');
    const rig = corridor(ORB);
    rig.afterTick(1);
    rig.press('E');
    rig.afterTick(2);
    expect(rig.engine.getToolKinds()).toContain('orb_speed');
    expect(rig.engine.undo()).toBe(true);
    expect(rig.engine.getTick()).toBe(2);
    expect(rig.engine.getToolKinds()).not.toContain('orb_speed');
    rig.press('E');
    expect(trace(rig)).toEqual(trace(straight));
  });
});

describe('losing the orb in the middle of a step (not observed)', () => {
  it('rounds an odd remainder up to a whole tick after a tools gate', () => {
    const rig = rigOf(['#M.......#', '##########', '#@sN######'], { M: mob('bouncer') });
    rig.press('E');
    rig.tick(8);
    rig.press('E');
    rig.afterTick(10);
    // Two ticks and a half of the step are left, slowed.
    expect(rig.entities[0]).toMatchObject({ x: 3, cooldownTicks: 5 });
    rig.afterTick(11);
    // The gate takes the orb in the tick the player arrives: one tick and a half left at full speed.
    expect(rig.entities[0]).toMatchObject({ x: 3, cooldownTicks: 2 });
    rig.afterTick(12);
    expect(rig.entities[0]).toMatchObject({ x: 3, cooldownTicks: 1 });
    rig.afterTick(13);
    expect(rig.entities[0]).toMatchObject({ x: 3, cooldownTicks: 0 });
    rig.afterTick(14);
    expect(rig.entities[0]).toMatchObject({ x: 4, cooldownTicks: 3 });
  });

  it('gets full speed back when a fifth tool drops the orb', () => {
    const rig = rigOf(['#M.............#', '################', '#@saofw.########'], { M: mob('bouncer') });
    for (let step = 0; step < 4; step++) {
      rig.press('E');
      rig.tick(4);
    }
    rig.afterTick(21);
    expect(rig.engine.getToolKinds()).toContain('orb_speed');
    expect(rig.entities[0]).toMatchObject({ x: 4, cooldownTicks: 2 });
    rig.press('E');
    rig.afterTick(22);
    // The fifth tool is taken as the step onto it starts.
    expect(rig.engine.getToolKinds()).not.toContain('orb_speed');
    expect(rig.entities[0]).toMatchObject({ x: 4, cooldownTicks: 0 });
    rig.afterTick(23);
    expect(rig.entities[0]).toMatchObject({ x: 5, cooldownTicks: 3 });
  });

  it('rounds up the odd half of a tick left when a fifth tool drops the orb', () => {
    const rig = rigOf(['#M.............#', '################', '#@saofw.########'], { M: mob('bouncer') });
    for (let step = 0; step < 4; step++) {
      rig.press('E');
      rig.tick(4);
    }
    rig.afterTick(18);
    expect(rig.engine.getToolKinds()).toContain('orb_speed');
    expect(rig.entities[0]).toMatchObject({ x: 4, cooldownTicks: 5 });
    rig.press('E');
    rig.afterTick(19);
    // The fifth tool is taken as the step onto it starts.
    expect(rig.engine.getToolKinds()).not.toContain('orb_speed');
    // Five halves of a tick were left: two at full speed per tick, and a last one for the odd half.
    expect(rig.entities[0]).toMatchObject({ x: 4, cooldownTicks: 2 });
    rig.afterTick(20);
    expect(rig.entities[0]).toMatchObject({ x: 4, cooldownTicks: 1 });
    rig.afterTick(21);
    expect(rig.entities[0]).toMatchObject({ x: 4, cooldownTicks: 0 });
    rig.afterTick(22);
    expect(rig.entities[0]).toMatchObject({ x: 5, cooldownTicks: 3 });
  });
});

describe('the block the player pushes', () => {
  /** The player takes the orb (or not) on the first step, pushes the block at tick 4 and keeps the key down. */
  const push = (orb: string): Cc3dRig => {
    const rig = rigOf([`#@${orb}K.....#`]);
    rig.press('E');
    rig.afterTick(3);
    rig.hold('E');
    return rig;
  };

  it('takes eight ticks for its step, and the next push waits for its end [P]', () => {
    // Without the orb the same player pushes again after four ticks.
    const free = push(NO_ORB);
    free.afterTick(7);
    expect(free.player.x).toBe(3);
    free.afterTick(8);
    expect(free.player.x).toBe(4);
    const rig = push(ORB);
    rig.afterTick(4);
    expect(rig.entities[0]).toMatchObject({ x: 4, cooldownTicks: 7 });
    rig.afterTick(11);
    expect(rig.player.x).toBe(3);
    expect(rig.entities[0]).toMatchObject({ x: 4, cooldownTicks: 0 });
    rig.afterTick(12);
    expect(rig.player.x).toBe(4);
    expect(rig.entities[0]).toMatchObject({ x: 5, cooldownTicks: 7 });
  });

  it.each([
    ['ice', 'I'],
    ['force floors', '>']
  ])('slides at half speed on %s [P]', (_name, floor) => {
    const rig = rigOf([`#@sK${floor.repeat(4)}..#`]);
    rig.press('E');
    rig.afterTick(3);
    rig.press('E');
    // A step onto the floor and each slide step are fast steps: four ticks each with the orb.
    rig.afterTick(7);
    expect(rig.entities[0]).toMatchObject({ x: 4, cooldownTicks: 0 });
    rig.afterTick(8);
    expect(rig.entities[0]).toMatchObject({ x: 5, cooldownTicks: 3 });
    rig.afterTick(11);
    expect(rig.entities[0]).toMatchObject({ x: 5, cooldownTicks: 0 });
    rig.afterTick(12);
    expect(rig.entities[0]).toMatchObject({ x: 6, cooldownTicks: 3 });
  });

  it.each([
    ['a dirt block', 'block_dirt'],
    ['an ice block', 'block_ice']
  ] as const)('slows %s pushed off the orb cell from its first tick (not observed)', (_name, kind) => {
    const rig = rigOf(['#@O..#'], { O: { item: { kind: 'orb_speed' }, mob: { kind } } });
    rig.press('E');
    rig.afterTick(0);
    expect(rig.entities[0]).toMatchObject({ x: 3, cooldownTicks: 7 });
    rig.afterTick(7);
    expect(rig.entities[0]).toMatchObject({ x: 3, cooldownTicks: 0 });
  });

  it('slows the slide of a block pushed before the orb is taken [P]', () => {
    const rig = rigOf(['#@KIIII..#', '##s#######']);
    rig.press('E');
    rig.afterTick(4);
    rig.press('S');
    rig.afterTick(5);
    expect(rig.entities[0]).toMatchObject({ x: 5, cooldownTicks: 1 });
    rig.afterTick(6);
    expect(rig.entities[0]).toMatchObject({ x: 5, cooldownTicks: 0 });
    rig.afterTick(7);
    expect(rig.entities[0]).toMatchObject({ x: 6, cooldownTicks: 3 });
  });

  it('slows every ice block of a chain (not observed)', () => {
    const rig = rigOf(['#@sZZ....#']);
    rig.press('E');
    rig.afterTick(3);
    rig.press('E');
    rig.afterTick(4);
    expect(rig.entities.map((e) => [e.x, e.cooldownTicks])).toEqual([
      [4, 7],
      [5, 7]
    ]);
  });
});

describe('rests of a Snappy', () => {
  it('counts a rest at half speed from the tick the orb is taken (not observed)', () => {
    const rig = rigOf(['#......M.#', '##########', '#@.s######'], { M: mob('snappy') });
    rig.press('E');
    rig.tick(4);
    rig.press('E');
    // Its step ended at tick 3 and the orb is taken at tick 4: the whole rest runs at half speed.
    rig.afterTick(11);
    expect(rig.entities[0]).toMatchObject({ x: 6, cooldownTicks: 0 });
    rig.afterTick(12);
    expect(rig.entities[0]).toMatchObject({ x: 5, cooldownTicks: 7 });
  });

  it('counts the tick of a blocked try as the first of a slowed rest (not observed)', () => {
    // The Snappy stands behind a closed hold door; the plate the player reaches at tick 7 opens it. Its tries are at
    // ticks 0 and 8.
    const rig = rigOf(['##########', '#@sP######', '##########', '###HM#####'], {
      P: { stack: [{ kind: 'floor' }, { kind: 'plate', color: 'green' }] },
      M: mob('snappy', 'W')
    });
    rig.press('E');
    rig.tick(4);
    rig.press('E');
    rig.afterTick(7);
    expect(rig.entities[0].x).toBe(4);
    rig.afterTick(8);
    expect(rig.entities[0].x).toBe(3);
  });
});

describe('the other mobs of the rule (not observed)', () => {
  it('slows a laser shot', () => {
    const rig = rigOf(['#L.......#', '##########', '#@sc######'], { L: mob('laser_shooter'), c: device('laser_controller') });
    rig.press('E');
    rig.tick(4);
    rig.press('E');
    rig.afterTick(7);
    expect(only(rig, 'cc3d_shot')).toMatchObject({ x: 2, cooldownTicks: 3 });
    rig.afterTick(10);
    expect(only(rig, 'cc3d_shot')).toMatchObject({ x: 2, cooldownTicks: 0 });
    rig.afterTick(11);
    expect(only(rig, 'cc3d_shot')).toMatchObject({ x: 3, cooldownTicks: 3 });
  });

  it.each([
    ['a security bot', 'bot_static', undefined],
    ['a reflector', 'reflector', 'LU']
  ] as const)('slows %s let out of a clone machine', (_name, kind, mirror) => {
    const template: GlyphMeaning = { stack: [{ kind: 'floor' }, { kind: 'clone_machine', dir: 'E' }], mob: { kind, dir: 'E', mirror } };
    const rig = rigOf(['#@sbm...#'], { b: device('clone_switch'), m: template });
    rig.walk('E', 'E');
    expect(rig.entities.find((e) => e.x === 5)?.cooldownTicks).toBe(7);
  });
});

describe('what the orb leaves alone', () => {
  it('turns a rotating bot at the same tick while the walker is slowed', () => {
    const rig = rigOf(['#M.......#', '##########', '#B########', '##########', '#@s#######'], { M: mob('bouncer'), B: mob('bot_cw', 'N') });
    const bot = (): Direction => rig.engine.getEntities().filter((e) => e.y === 2)[0].dir;
    // It turns once as play begins, then every sixty ticks.
    rig.press('E');
    rig.afterTick(3);
    expect(rig.entities.find((e) => e.y === 0)).toMatchObject({ x: 2, cooldownTicks: 4 });
    rig.afterTick(59);
    expect(bot()).toBe('E');
    // The walker, meanwhile, has walked at half speed.
    expect(rig.entities.find((e) => e.y === 0)).toMatchObject({ x: 7 });
    rig.afterTick(60);
    expect(bot()).toBe('S');
  });

  it('ends the time limit at the same tick while the walker is slowed', () => {
    const rig = rigOf(['#M.......#', '##########', '#@s#######'], { M: mob('bouncer') }, 2);
    rig.press('E');
    rig.afterTick(3);
    expect(rig.entities[0]).toMatchObject({ x: 2, cooldownTicks: 4 });
    rig.afterTick(39);
    expect(rig.player.alive).toBe(true);
    expect(rig.entities[0].x).toBe(6);
    rig.afterTick(40);
    expect(rig.player.alive).toBe(false);
  });
});

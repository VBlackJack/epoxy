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
import { GameEngine } from '../GameEngine';
import { device, playScenario, room, withMob } from './cc3dEvidenceRig';
import type { EvidenceOutcome, EvidenceScenario } from './cc3dEvidenceRig';
import { Cc3dRig } from './cc3dTestRig';
import { cc3dLevel, terrain } from './cc3dTestMaps';
import type { GlyphMeaning } from './cc3dTestMaps';
import { convertCc3dLevel } from './cc3dToEpoxy';

/**
 * A dirt, ice or colour block that cleans slime stays on the cleaned floor [U], on the CC3D engine and on its
 * conversion. Every map here is a small room of this project.
 */

beforeEach(() => {
  loadTestConfigs();
});

const GLYPHS: Record<string, GlyphMeaning> = {
  m: withMob(device('clone_machine', { dir: 'E' }), { kind: 'block_dirt' }),
  x: device('clone_switch')
};

/** Plays a scenario on both engines and asserts they agreed after every move. */
function agreed(scenario: EvidenceScenario): EvidenceOutcome['pair'] {
  const outcome = playScenario({ glyphs: GLYPHS, ...scenario });
  expect(outcome.mismatch).toBeNull();
  return outcome.pair;
}

/** The cells of the blocks of each engine, as "x,y", sorted. */
function blockCells(pair: EvidenceOutcome['pair']): { cc3d: string[]; epoxy: string[] } {
  const cells = (list: ReadonlyArray<{ x: number; y: number }>): string[] => list.map((e) => `${e.x},${e.y}`).sort();
  return { cc3d: cells(pair.rig.entities), epoxy: cells(pair.epoxy.getEntities()) };
}

function expectBlocksAt(pair: EvidenceOutcome['pair'], ...cells: string[]): void {
  expect(blockCells(pair)).toEqual({ cc3d: [...cells].sort(), epoxy: [...cells].sort() });
}

/** Asserts the cell is plain floor in both engines. */
function expectFloor(pair: EvidenceOutcome['pair'], x: number, y: number): void {
  expect(pair.rig.terrainAt(x, y)).toBe('floor');
  expect(pair.epoxy.getTerrain()[y][x]).toBe('floor');
}

describe('a block that cleans slime stays', () => {
  it('cleans two slime cells in a row', () => {
    for (const glyph of ['K', 'Z', 'C']) {
      const pair = agreed({ rows: room(`@${glyph}LL.`), moves: 'EE' });
      expectFloor(pair, 3, 1);
      expectFloor(pair, 4, 1);
      expectBlocksAt(pair, '4,1');
    }
  });

  it('is pushed by an ice block onto two slime cells', () => {
    const pair = agreed({ rows: room('@ZKLL.'), moves: 'EE' });
    expectFloor(pair, 4, 1);
    expectFloor(pair, 5, 1);
    expectBlocksAt(pair, '4,1', '5,1');
  });

  it('is met by an ice block sliding into it on the cleaned cell', () => {
    const pair = agreed({ rows: room('....', '..Z.', '..I.', '@KL.', '....'), moves: 'ENNNES' });
    expectFloor(pair, 3, 4);
    expectBlocksAt(pair, '3,4', '3,5');
  });

  it('cleans the slime a block reaches from a teleporter exit', () => {
    const pair = agreed({ rows: room('@Kt#tL.'), moves: 'E' });
    expectFloor(pair, 6, 1);
    expectBlocksAt(pair, '6,1');
  });

  it('cleans the slime a clone is released onto, and the clone stays', () => {
    const pair = agreed({ rows: room('@xmL.'), moves: 'E' });
    expectFloor(pair, 4, 1);
    // The template stays on its machine.
    expectBlocksAt(pair, '3,1', '4,1');
  });

  it('gives back the slime and the block on an undo, on both engines', () => {
    const source = cc3dLevel(room('@KL.'));
    const rig = new Cc3dRig(source);
    rig.walk('E');
    expect(rig.terrainAt(3, 1)).toBe('floor');
    expect(rig.entityAt(3, 1)).toBeDefined();
    expect(rig.engine.undo()).toBe(true);
    expect(rig.terrainAt(3, 1)).toBe('slime');
    expect(rig.entityAt(2, 1)).toBeDefined();
    expect(rig.entities).toHaveLength(1);

    const engine = new GameEngine();
    engine.loadLevel(convertCc3dLevel(source).level);
    engine.attemptPlayerMove('E');
    for (let i = 0; i < 60; i++) engine.tick();
    expect(engine.getTerrain()[1][3]).toBe('floor');
    expect(engine.getEntities().map((e) => e.x)).toEqual([3]);
    expect(engine.undo()).toBe(true);
    expect(engine.getTerrain()[1][3]).toBe('slime_3d');
    expect(engine.getEntities().map((e) => e.x)).toEqual([2]);
  });
});

describe('a map that is won only if the block survives its slime', () => {
  // The block cleans the slime and is pushed on to the control, which keeps the trap of the exit corridor open.
  const WIN: EvidenceScenario = { rows: room('@KLq#', '.####', '..pX#'), moves: 'EEWWSSEEE', glyphs: { q: device('trap_control'), p: device('trap') } };

  it('is won on both engines', () => {
    const pair = agreed(WIN);
    expect(pair.rig.wins).toHaveLength(1);
    expect(pair.epoxy.isLevelCompleted()).toBe(true);
    expectBlocksAt(pair, '4,1');
  });
});

/** Ticks the omni is given to wander before the block is pushed. */
const MAX_OMNI_TICKS = 2000;
/** The cell the block is pushed into: the omni must have left slime there and be elsewhere. */
const TRAIL_X = 3;

describe('a block pushed onto the slime an omni left', () => {
  const rows = room('@K.....');
  // The omni starts on slime at the far end of the corridor, so it trails slime from its first step.
  rows[1] = '#@K....n#';
  rows[0] = rows[2] = '#########';
  const source = (): ReturnType<typeof cc3dLevel> =>
    cc3dLevel(rows, { glyphs: { n: withMob(terrain('slime'), { kind: 'omni', dir: 'W' }) } });

  it('cleans it and stays on the CC3D engine', () => {
    const rig = new Cc3dRig(source(), 1);
    let waited = 0;
    while (!(rig.terrainAt(TRAIL_X, 1) === 'slime' && !rig.entityAt(TRAIL_X, 1)) && waited++ < MAX_OMNI_TICKS) rig.tick(1);
    expect(rig.terrainAt(TRAIL_X, 1)).toBe('slime');
    rig.walk('E');
    expect(rig.terrainAt(TRAIL_X, 1)).toBe('floor');
    expect(rig.entityAt(TRAIL_X, 1)?.type).toBe('dirt_block');
  });

  it('cleans it and stays on the conversion', () => {
    const engine = new GameEngine();
    engine.loadLevel(convertCc3dLevel(source()).level, 1);
    engine.beginPlayForTests();
    const at = (): string => engine.getTerrain()[1][TRAIL_X];
    const taken = (): boolean => engine.getEntities().some((e) => e.x === TRAIL_X);
    let waited = 0;
    while (!(at() === 'slime_3d' && !taken()) && waited++ < MAX_OMNI_TICKS) engine.tick();
    expect(at()).toBe('slime_3d');
    engine.attemptPlayerMove('E');
    for (let i = 0; i < 16; i++) engine.tick();
    expect(at()).toBe('floor');
    expect(engine.getEntities().some((e) => e.type === 'dirt_block_3d' && e.x === TRAIL_X)).toBe(true);
  });
});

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

import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('./silentAudio'));

import { GameEngine } from '../core/GameEngine';
import { CompiledLevel, EntityPlacement, TrapLink } from '../core/types';
import { loadTestConfigs } from './loadTestConfigs';
import { findSealedSituations, scanSealedStates } from './pilotSealedScan';

const STATE_CAP = 20000;
const BLOCK = 'dirt_block';
const TRAP = 'trap';
const BROWN_BUTTON = 'button_brown';
const GREEN_BUTTON = 'button_green';
const TOGGLE_OPEN = 'toggle_wall_open';
const TOGGLE_CLOSED = 'toggle_wall_closed';
const DOOR_CLOSED = 'hold_door_red_closed';

const TERRAIN_CODES: Record<string, string> = {
  '#': 'wall',
  '.': 'floor',
  P: 'floor',
  $: 'floor',
  E: 'exit',
  t: TRAP,
  b: BROWN_BUTTON,
  g: GREEN_BUTTON,
  w: TOGGLE_OPEN,
  W: TOGGLE_CLOSED,
  d: DOOR_CLOSED
};

interface RoomOptions {
  /** Cells (x,y) that hold a block although their glyph is a terrain: `$` places a block on floor only. */
  blocksAt?: Array<[number, number]>;
  trapLinks?: TrapLink[];
}

/** Rows: # wall, . floor, P player, $ block on floor, E exit, t trap, b brown button, g green button, w open toggle wall, W closed toggle wall, d closed red hold door. */
function room(rows: string[], options: RoomOptions = {}): CompiledLevel {
  let start = { x: 0, y: 0 };
  const entities: EntityPlacement[] = [];
  const terrain = rows.map((row, y) =>
    [...row].map((ch, x) => {
      if (ch === 'P') start = { x, y };
      if (ch === '$') entities.push({ type: BLOCK, x, y, dir: 'S' });
      return TERRAIN_CODES[ch];
    })
  );
  for (const [x, y] of options.blocksAt ?? []) entities.push({ type: BLOCK, x, y, dir: 'S' });
  return {
    id: 'sealed_room',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { ...start, dir: 'E' },
    terrain,
    items: rows.map((row) => [...row].map(() => null)),
    entities,
    trapLinks: options.trapLinks ?? [],
    cloneLinks: []
  };
}

function engineFor(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

describe('pilot sealed scan', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it('names a block standing in a closed toggle wall, a closed hold door or a closed trap, and nothing for an open cell', () => {
    const wall = findSealedSituations(engineFor(room(['#####', '#PW.#', '#####'], { blocksAt: [[2, 1]] })));
    expect(wall).toEqual([{ kind: 'block_in_toggle_wall', x: 2, y: 1 }]);
    const door = findSealedSituations(engineFor(room(['#####', '#Pd.#', '#####'], { blocksAt: [[2, 1]] })));
    expect(door).toEqual([{ kind: 'block_in_hold_door', x: 2, y: 1 }]);
    const trap = findSealedSituations(engineFor(room(['#####', '#Pt.#', '#####'], { blocksAt: [[2, 1]] })));
    expect(trap).toEqual([{ kind: 'block_in_trap', x: 2, y: 1 }]);
    const open = findSealedSituations(engineFor(room(['#####', '#Pw.#', '#####'], { blocksAt: [[2, 1]] })));
    expect(open).toEqual([]);
    const free = findSealedSituations(engineFor(room(['#####', '#P$.#', '#####'])));
    expect(free).toEqual([]);
  });

  it('finds a block pushed into a closed trap, and reports it winnable when another way leads to the exit', () => {
    // The block goes east into the trap; the exit is reachable by the row below, so no sealed state is dead.
    const scan = scanSealedStates(room(['######', '#P$t.#', '#...E#', '######']), { stateCap: STATE_CAP });
    const inTrap = scan.sealed.filter((s) => s.situations.some((n) => n.kind === 'block_in_trap' && n.x === 3 && n.y === 1));
    expect(inTrap.length).toBeGreaterThan(0);
    expect(inTrap[0].path).toEqual(['E']);
    expect(inTrap.every((s) => s.canWin)).toBe(true);
    // The player may also walk into the trap himself: that is the only dead sealed situation of this room.
    expect(scan.sealedDead.every((s) => s.situations.every((n) => n.kind === 'player_in_trap'))).toBe(true);
  });

  it('marks a sealed block non-winning when the only way on is the cell it fills', () => {
    const scan = scanSealedStates(room(['#######', '#P$t.E#', '#######']), { stateCap: STATE_CAP });
    const dead = scan.sealedDead.filter((s) => s.situations.some((n) => n.kind === 'block_in_trap'));
    expect(dead.length).toBeGreaterThan(0);
    expect(dead.every((s) => !s.canWin)).toBe(true);
  });

  it('finds a block caught by a toggle flip, and sees it freed again by the next flip', () => {
    const level = room(['#######', '#Pg.w.#', '#.....#', '#....E#', '#######'], { blocksAt: [[4, 1]] });
    const scan = scanSealedStates(level, { stateCap: STATE_CAP });
    const caught = scan.sealed.filter((s) => s.situations.some((n) => n.kind === 'block_in_toggle_wall' && n.x === 4 && n.y === 1));
    expect(caught.length).toBeGreaterThan(0);
    expect(caught[0].path.length).toBeGreaterThan(0);
    expect(scan.sealed.every((s) => s.canWin)).toBe(true);
    // The start state is not sealed: the wall is open when the level loads.
    expect(findSealedSituations(engineFor(level))).toEqual([]);
  });

  it('reports a player in a closed trap whose brown button sits behind a wall, and no win from there', () => {
    const level = room(['#######', '#Pt.E.#', '#######', '#.b...#', '#######'], {
      trapLinks: [{ buttonX: 2, buttonY: 3, trapX: 2, trapY: 1 }]
    });
    const scan = scanSealedStates(level, { stateCap: STATE_CAP });
    const trapped = scan.sealed.filter((s) => s.situations.some((n) => n.kind === 'player_in_trap' && n.x === 2 && n.y === 1));
    expect(trapped.length).toBeGreaterThan(0);
    expect(trapped.every((s) => !s.canWin)).toBe(true);
    expect(scan.sealedDead.length).toBe(trapped.length);
  });

  it('reports nothing for a trap held open by a block parked on its brown button', () => {
    // The block on the button never moves (walled in), so the trap stays open and the player walks through it.
    const level = room(['#######', '#PtE###', '#.#####', '#.#####', '#######'], {
      blocksAt: [[3, 1]],
      trapLinks: [{ buttonX: 3, buttonY: 1, trapX: 2, trapY: 1 }]
    });
    level.terrain[1][3] = BROWN_BUTTON;
    const scan = scanSealedStates(level, { stateCap: STATE_CAP });
    expect(scan.sealed.some((s) => s.situations.some((n) => n.kind === 'player_in_trap'))).toBe(false);
  });
});

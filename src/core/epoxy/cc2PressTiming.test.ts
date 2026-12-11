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

/**
 * CC2 engine: when the effect of a press lands, in the frame it comes in. Every room is written out cell by cell and every value was
 * read from a run in Lexy's Labyrinth (steam-strict), after each tic.
 * - A yellow press drops the queued ones whose step ended before it (button_yellow on_arrive at the step end, tiletypes.js:2241-2250).
 * - A monster ejected by a trap button pressed in frame 0 leaves with no extra tic (attempt_out_of_turn_step, game.js:2218-2242).
 * - A clone released onto a slide before the pass takes its next slide step in the frame after the one it started (game.js:2218-2242).
 * - A clone that presses a red button by its own step times the clone it releases from the frame of that press, not of the first release.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { cellOfType, loadLexyRoom, playRoom, type HeldKeys } from '../../test/cc2LexyRoom';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import type { Direction } from '../types';

beforeEach(() => {
  loadTestConfigs();
});

const BUG = 'bug';
const FIREBALL = 'fireball';
const BALL = 'pink_ball';
const YELLOW_TANK = 'puppet';
const YELLOW_BUTTON = 'puppet_control';
const ICE_BLOCK = 'ice_block';
const NO_CELL = '-';

/** `count` tics holding `key`. */
const hold = (key: Direction | null, count: number): HeldKeys => Array.from({ length: count }, () => key);

describe('CC2 engine: a yellow press drops the queued ones whose step ended before it', () => {
  // A ball and the player each step onto a yellow button; the step of the ball ends before the one of the player, so the tank keeps the
  // press of the player and turns west.
  const TANK_CELLS = ['4,7', '4,7', '4,7', '4,7', '4,7', '4,7', '4,7', '4,7', '3,7', '3,7'];
  const IDLE_TICS = 4;

  it('turns the yellow tank west in the tic Lexy does', () => {
    const engine = loadLexyRoom({
      terrain: { '9,1': YELLOW_BUTTON, '6,3': YELLOW_BUTTON },
      entities: [
        { type: BALL, x: 4, y: 3, dir: 'E' },
        { type: YELLOW_TANK, x: 4, y: 7, dir: 'S' }
      ],
      player: { x: 10, y: 1, dir: 'W' }
    });
    const keys: HeldKeys = [...hold(null, IDLE_TICS), ...hold('W', TANK_CELLS.length)];
    expect(playRoom(engine, keys, TANK_CELLS.length, (e) => cellOfType(e, YELLOW_TANK))).toEqual(TANK_CELLS);
  });
});

describe('CC2 engine: a monster ejected by a press of frame 0 leaves with no extra tic', () => {
  // An ice block slides onto the brown button and frees the bug of the trap, which steps a tic sooner than the engine used to let it.
  const BUG_CELLS = ['8,1', '8,1', '8,1', '8,1', '9,1', '9,1', '9,1', '10,1', '10,1', '10,1'];

  it('steps east in the tics Lexy does', () => {
    const engine = loadLexyRoom({
      terrain: { '8,1': 'trap', '2,5': 'force_e', '3,5': 'button_brown' },
      entities: [
        { type: BUG, x: 8, y: 1, dir: 'E' },
        { type: ICE_BLOCK, x: 2, y: 5, dir: 'E' }
      ],
      player: { x: 1, y: 8, dir: 'N' },
      trapLinks: [{ buttonX: 3, buttonY: 5, trapX: 8, trapY: 1 }]
    });
    expect(playRoom(engine, [], BUG_CELLS.length, (e) => cellOfType(e, BUG))).toEqual(BUG_CELLS);
  });
});

describe('CC2 engine: a clone released onto a force floor before the pass', () => {
  const CLONER_X = 7;
  // The player steps onto the red button in the third tic; the clone is out after the fifth and leaves its cell after the seventh.
  const CLONE_CELLS = [NO_CELL, NO_CELL, NO_CELL, NO_CELL, '8,5', '8,5', '9,5', '9,5', '9,5', '9,5'];
  const PRESS_TICS = 3;

  it('takes its next slide step in the tic Lexy does', () => {
    const engine = loadLexyRoom({
      terrain: { '3,5': 'button_red', [`${CLONER_X},5`]: 'clone_machine', '8,5': 'force_e' },
      entities: [{ type: FIREBALL, x: CLONER_X, y: 5, dir: 'E' }],
      player: { x: 2, y: 5, dir: 'E' },
      cloneLinks: [{ buttonX: 3, buttonY: 5, clonerX: CLONER_X, clonerY: 5, templateType: FIREBALL, templateDir: 'E' }]
    });
    const clone = (e: ReturnType<typeof loadLexyRoom>): string => {
      const out = e.getEntities().find((m) => m.type === FIREBALL && m.x !== CLONER_X);
      return out === undefined ? NO_CELL : `${out.x},${out.y}`;
    };
    expect(playRoom(engine, hold('E', PRESS_TICS), CLONE_CELLS.length, clone)).toEqual(CLONE_CELLS);
  });
});

describe('CC2 engine: a clone pressing a red button releases a clone timed from its own press', () => {
  const TEETH = 'teeth';
  const GLIDER = 'glider';
  const TEMPLATE_CELL = '3,7';
  // The player steps onto the first red button; the teeth it releases step onto the second one, whose cloner releases a glider onto a
  // force floor.
  const GLIDER_CELLS = [
    NO_CELL, NO_CELL, NO_CELL, NO_CELL, NO_CELL, NO_CELL, NO_CELL, NO_CELL, NO_CELL, NO_CELL, NO_CELL, NO_CELL, NO_CELL, '3,6', '3,6', '3,5',
    '3,5', '3,5', '3,5 3,6', '3,6 4,5', '3,5 4,5', '3,5 4,5', '3,5 4,5', '3,5 5,5'
  ];
  const KEYS: HeldKeys = [null, ...hold('E', 20), ...hold('S', 3)];

  it('moves the released gliders in the tics Lexy does', () => {
    // The room is 12 wide and 9 high in Lexy: a wall across row 3, and the east and south edges closed in.
    const walls = [
      ...Array.from({ length: 10 }, (_, i) => `${i + 1},3`),
      ...Array.from({ length: 9 }, (_, i) => `11,${i}`),
      ...Array.from({ length: 12 }, (_, i) => `${i},8`)
    ];
    const wall = Object.fromEntries(walls.map((cell) => [cell, 'wall']));
    const engine = loadLexyRoom({
      terrain: { ...wall, '4,1': 'button_red', '2,5': 'clone_machine', '3,5': 'button_red', '3,6': 'force_n', '3,7': 'clone_machine' },
      entities: [
        { type: TEETH, x: 2, y: 5, dir: 'E' },
        { type: GLIDER, x: 3, y: 7, dir: 'N' }
      ],
      player: { x: 2, y: 1, dir: 'E' },
      cloneLinks: [
        { buttonX: 4, buttonY: 1, clonerX: 2, clonerY: 5, templateType: TEETH, templateDir: 'E' },
        { buttonX: 3, buttonY: 5, clonerX: 3, clonerY: 7, templateType: GLIDER, templateDir: 'N' }
      ]
    });
    const gliders = (e: ReturnType<typeof loadLexyRoom>): string => {
      const cells = e
        .getEntities()
        .filter((m) => m.type === GLIDER && `${m.x},${m.y}` !== TEMPLATE_CELL)
        .map((m) => `${m.x},${m.y}`)
        .sort();
      return cells.length === 0 ? NO_CELL : cells.join(' ');
    };
    expect(playRoom(engine, KEYS, GLIDER_CELLS.length, gliders)).toEqual(GLIDER_CELLS);
  });
});

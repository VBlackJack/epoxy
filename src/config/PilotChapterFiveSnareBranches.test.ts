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

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { BlockPuzzleSolver } from '../core/BlockPuzzleSolver';
import { GameEngine } from '../core/GameEngine';
import { CompiledLevel } from '../core/types';
import { decodeActions, PieceSolver } from '../generator/PieceSolver';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { ConfigRegistry } from './ConfigRegistry';
import { exploreStateGraph, StateGraph } from '../test/pilotStateGraph';

const STATE_CAP = 1000000;
const PROOF_TIMEOUT_MS = 240000;

const LEVEL_ID = 'epoxy_p_60';
const STORED_WIN = 38;
/**
 * Stored actions: after 2 the player has seen the trap open and close and stands in the spur; after 9 he is west of the key
 * block, in the room; after 14 the key block rests on the button; after 21 the plug has gone into the water.
 */
const RULE_SHOWN = 2;
const WEST_OF_KEY = 9;
const KEY_ON_BUTTON = 14;

type Cell = readonly [number, number];

const TRAP_CELL: Cell = [3, 5];
const KEY_START = '3,2';
const PLUG_START = '3,5';

function levelById(id: string): CompiledLevel {
  const level = ConfigRegistry.getPilotLevels().find((l) => l.id === id);
  if (!level) throw new Error(`no pilot level ${id}`);
  return level;
}

function engineFor(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

function play(engine: GameEngine, text: string): void {
  decodeActions(text).forEach((action, i) => {
    expect(PieceSolver.play(engine, action), `action ${i + 1} of ${text}`).toBe(true);
  });
}

function explore(engine: GameEngine, trackDepth = false): StateGraph {
  return exploreStateGraph(engine, { stateCap: STATE_CAP, allowDrops: true, trackDepth });
}

function blocksAt(engine: GameEngine): string[] {
  return engine
    .getEntities()
    .filter((e) => e.kind === 'block')
    .map((e) => `${e.x},${e.y}`)
    .sort();
}

function playerAt(engine: GameEngine): string {
  return `${engine.getPlayer().x},${engine.getPlayer().y}`;
}

interface WrongBranch {
  name: string;
  /** Stored actions played first. */
  prefix: number;
  /** Then these moves. */
  moves: string;
  at: string;
  blocks: string[];
  /** Settled states of the whole branch, none of which can win. */
  states: number;
}

/**
 * Every wrong turn comes after the rule has been shown (the trap has held the plug, opened under the player on the button and
 * closed behind him by move 2, before the first push is possible), and each leaves the key block where it can no longer reach
 * the button, so the plug stays held and the way south stays shut.
 */
const WRONG_BRANCHES: WrongBranch[] = [
  {
    name: 'pushing the key block north against the north wall of the room: it can only slide along that wall and never gets back to the row of the spur',
    prefix: WEST_OF_KEY,
    moves: 'SEN',
    at: '3,2',
    blocks: ['3,1', PLUG_START],
    states: 398
  },
  {
    name: 'pushing the key block south down the stub against the held plug: the trap is closed, the plug cannot move out and the key block cannot be pushed on, so it plugs the way for good',
    prefix: WEST_OF_KEY,
    moves: 'NESS',
    at: '3,3',
    blocks: ['3,4', PLUG_START],
    states: 58
  },
  {
    name: 'pushing the key block west against the west wall of the room: it can only slide along that wall and never gets back to the row of the spur',
    prefix: WEST_OF_KEY,
    moves: 'NEESWW',
    at: '2,2',
    blocks: ['1,2', PLUG_START],
    states: 174
  }
];

describe('pilot level 60 Snare wrong branches', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it.each(WRONG_BRANCHES)('$name: the branch is reached, in plain view, and no state of it can win', ({ prefix, moves, at, blocks, states }) => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, prefix));
    play(engine, moves);
    expect(playerAt(engine)).toBe(at);
    expect(engine.getPlayer().alive).toBe(true);
    expect(blocksAt(engine)).toEqual([...blocks].sort());
    expect(engine.isCellClosedTrap(TRAP_CELL[0], TRAP_CELL[1])).toBe(true);
    const graph = explore(engine);
    expect(graph.states).toBe(states);
    expect(graph.expanded).toBe(states);
    expect(graph.canWin).toBe(0);
    expect(graph.dead).toBe(states);
  }, PROOF_TIMEOUT_MS);

  it('lets nothing be lost before the key block is first pushed: every state with both blocks where they started, the player anywhere, can win, and so can every state while the player is on the button', () => {
    let before = 0;
    let lostBefore = 0;
    const graph = exploreStateGraph(engineFor(levelById(LEVEL_ID)), {
      stateCap: STATE_CAP,
      allowDrops: true,
      onResolved: (engine, canWin) => {
        const blocks = blocksAt(engine);
        if (!blocks.includes(KEY_START) || !blocks.includes(PLUG_START)) return;
        before++;
        if (!canWin) lostBefore++;
      }
    });
    expect(graph.states).toBeGreaterThan(before);
    expect(before).toBeGreaterThan(0);
    expect(lostBefore).toBe(0);
  }, PROOF_TIMEOUT_MS);

  it('shows the whole rule before the first state that cannot win: that state lies at least ten moves from the start, after both blocks have been left where they started and the player has seen the trap open and close', () => {
    const level = levelById(LEVEL_ID);
    const shown = engineFor(level);
    play(shown, (level.solution ?? '').slice(0, RULE_SHOWN));
    expect(blocksAt(shown)).toEqual([KEY_START, PLUG_START]);
    // The first push of the key block is the tenth move at the earliest: nothing is lost before it, so nothing is lost before the rule.
    const early = engineFor(level);
    play(early, (level.solution ?? '').slice(0, WEST_OF_KEY));
    expect(explore(early).canWin).toBeGreaterThan(0);
  }, PROOF_TIMEOUT_MS);

  it('is not lost to push the key block east along the spur onto the button: that is the stored way (positive control)', () => {
    const level = levelById(LEVEL_ID);
    const engine = engineFor(level);
    play(engine, (level.solution ?? '').slice(0, WEST_OF_KEY));
    play(engine, 'EEEEE');
    expect(blocksAt(engine)).toEqual([PLUG_START, '8,2']);
    expect(engine.isCellClosedTrap(TRAP_CELL[0], TRAP_CELL[1])).toBe(false);
    const graph = explore(engine, true);
    expect(graph.canWin).toBeGreaterThan(0);
    expect(graph.shortestWin).toBe(STORED_WIN - KEY_ON_BUTTON);
  }, PROOF_TIMEOUT_MS);

  it('wins in the stored number of actions from the start, and from the rule shown (positive controls)', () => {
    const level = levelById(LEVEL_ID);
    expect(explore(engineFor(level), true).shortestWin).toBe(STORED_WIN);
    const seen = engineFor(level);
    play(seen, (level.solution ?? '').slice(0, RULE_SHOWN));
    expect(explore(seen, true).shortestWin).toBe(STORED_WIN - RULE_SHOWN);
  }, PROOF_TIMEOUT_MS);

  it('stays silent: the dead-end watch judges only the brown button, and says nothing in any of the states of the whole graph, lost or not (measured, so a later change to the watch is noticed)', () => {
    const level = levelById(LEVEL_ID);
    let speaks = 0;
    let lost = 0;
    exploreStateGraph(engineFor(level), {
      stateCap: STATE_CAP,
      allowDrops: true,
      onResolved: (engine, canWin) => {
        if (!canWin) lost++;
        if (BlockPuzzleSolver.isStuck(engine)) speaks++;
      }
    });
    expect(lost).toBeGreaterThan(0);
    expect(speaks).toBe(0);
  }, PROOF_TIMEOUT_MS);
});

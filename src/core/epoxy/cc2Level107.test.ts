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
 * CC2 engine, level 107 (Complex Complex): a blue button toggles one mark on each tank, whoever presses it, and the tank turns at its
 * next decision (Lexy pending_reverse, tiletypes.js button_blue and tank_blue). The tic of the turn follows the frame of the press: a
 * press in frame 0 or 1 of tic T turns the tank in T, a press in frame 2 in T + 1. Epoxy used the due clock measured on the classic
 * rules, which turned the tanks three passes late for a block press and early for a monster's.
 *
 * Played on the Lexy lanes of src/core/epoxy/__fixtures__/cc2-lanes (prefix l107_): the player at (2,5) holds east and pushes a block
 * from (3,5); a tank waits at rest facing west against the wall at (1,2). tick() call k plays the Lexy tic k - 1, so the tank cell
 * after call k is the end-of-tic value of tic k - 1. Each expected tic is the end-of-tic value of the lane named in the case, read from
 * the lane run on Lexy (steam-strict), not from the engine.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadCc2Lane } from '../../test/cc2LaneFixture';
import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { CC_TANK_TURN_DELAY_PASSES } from '../coreConstants';
import { GameEngine } from '../GameEngine';
import type { ButtonAction, Direction, RuntimeEntity } from '../types';
import { triggerButton } from './epoxyDevices';
import { cc2HiddenStateKey, type EpoxyContext, type EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const SEED = 0;
const START: Direction = 'N';
const PREFIX = 'l107_';
const E: Direction = 'E';
const TANK_PATTERN = /tank|puppet/;
const BLUE_ACTION: ButtonAction = 'reverse_tanks';
const CLONE_MACHINE = 'clone_machine';
const TANK = 'tank';
const ROOM_TANK_X = 6;
const CLONER_BLOCK_PRESS_DUE_PASSES = 4;

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;
const context = (engine: GameEngine): EpoxyContext => (engine as unknown as { ctx: EpoxyContext }).ctx;
const tankOf = (engine: GameEngine): RuntimeEntity => {
  const found = engine.getEntities().find((e) => TANK_PATTERN.test(e.type));
  if (found === undefined) throw new Error('no tank');
  return found;
};

/** What the first tank shows at the end of one Lexy tic. */
interface Seen {
  x: number;
  y: number;
  dir: Direction;
  marked: boolean;
}

async function loadLane(lane: string): Promise<GameEngine> {
  const engine = new GameEngine();
  engine.loadLevel(await loadCc2Lane(lane, PREFIX), SEED);
  engine.setReplayForceStart(START);
  return engine;
}

/** Plays `tics` Lexy tics (one tick() call each), the east key held while `hold`, and returns what the tank shows after each. */
function playTank(engine: GameEngine, tics: number, hold = true): Seen[] {
  const seen: Seen[] = [];
  for (let i = 0; i < tics; i++) {
    if (hold) engine.attemptPlayerMoveHeld([E]);
    engine.tick();
    const t = tankOf(engine);
    seen.push({ x: t.x, y: t.y, dir: t.dir, marked: t.tankTurn !== undefined });
  }
  return seen;
}

/** The first Lexy tic where the tank stands elsewhere than at tic 0, or undefined when it never moves. */
function firstMove(seen: readonly Seen[]): number | undefined {
  const i = seen.findIndex((s) => s.x !== seen[0].x || s.y !== seen[0].y);
  return i < 0 ? undefined : i;
}

/** The first Lexy tic where the tank takes a step east after having been seen facing west. */
function firstEastStep(seen: readonly Seen[]): number | undefined {
  const i = seen.findIndex((s, k) => k > 0 && s.x > seen[k - 1].x);
  return i < 0 ? undefined : i;
}

const TICS = 48;

describe('CC2 engine: the tank turns at its next decision after a blue press', () => {
  // Lexy: the block lands on the blue button at tic 8 (frame 0) and the tank leaves at once.
  it('a block pushed onto the button turns the tank at tic 8 (lane l107_blue)', async () => {
    const seen = playTank(await loadLane('blue'), TICS);
    expect(firstMove(seen)).toBe(8);
    expect(seen[8].dir).toBe('E');
  });

  // Lexy: a block on the red button releases a block from a cloner onto the blue button; the press falls in frame 2 of tic 7.
  it('a block cloned onto the button turns the tank at tic 8 (lane l107_clone_block)', async () => {
    expect(firstMove(playTank(await loadLane('clone_block'), TICS))).toBe(8);
  });

  // Lexy: a block on the brown button opens a trap; the block it ejects slides onto the blue button (frame 2 of tic 7).
  it('a block a trap ejects onto the button turns the tank at tic 8 (lane l107_trap_block)', async () => {
    const engine = await loadLane('trap_block');
    expect(firstMove(playTank(engine, TICS))).toBe(8);
  });

  it('a glider a trap ejects onto the button turns the tank at tic 8 (lane l107_trap_glider)', async () => {
    expect(firstMove(playTank(await loadLane('trap_glider'), TICS))).toBe(8);
  });

  // Lexy: the glider dies on the bomb that lies on the blue button, its press still counts (frame 1 of tic 4).
  it('a glider bombed on the button turns the tank at tic 4 (lane l107_glider_bomb)', async () => {
    expect(firstMove(playTank(await loadLane('glider_bomb'), TICS, false))).toBe(4);
  });

  // Lexy: a block press (frame 0 of tic 8) and a glider press (frame 1 of tic 8) fall before the tank decides: the second takes the mark off.
  it('two presses before the decision cancel each other (lane l107_cancel)', async () => {
    const seen = playTank(await loadLane('cancel'), TICS);
    expect(firstMove(seen)).toBeUndefined();
    expect(seen.every((s) => s.dir === 'W')).toBe(true);
    expect(seen[seen.length - 1].marked).toBe(false);
  });

  // Lexy: a yellow tank is steered by the pad, not by the blue button.
  it('a yellow tank is not turned (lane l107_yellow)', async () => {
    const engine = await loadLane('yellow');
    const seen = playTank(engine, TICS);
    expect(firstMove(seen)).toBeUndefined();
    expect(tankOf(engine).tankTurn).toBeUndefined();
  });
});

describe('CC2 engine: a tank the floor carries keeps its mark until it decides', () => {
  // Lexy: the press falls at tic 4 while the tank slides over x 27..20; it leaves the run at x 19 and turns at tic 20.
  describe.each(['ice', 'force'])('lane l107_%s', (floor) => {
    it('a tank on the floor keeps its mark and turns at tic 20', async () => {
      const engine = await loadLane(floor);
      const seen = playTank(engine, TICS);
      expect(seen[10].marked).toBe(true);
      expect(seen[10].dir).toBe('W');
      expect(firstEastStep(seen)).toBe(20);
      expect(seen[20].marked).toBe(false);
    });
  });
});

/** The tanks of the level at the end of a tic: each as x.y and its facing, in a fixed order. */
function tankCells(engine: GameEngine): string {
  return engine.getEntities().filter((e) => TANK_PATTERN.test(e.type)).map((e) => `${e.x}.${e.y}${e.dir}`).sort().join('|');
}

function playCells(engine: GameEngine, tics: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < tics; i++) {
    engine.attemptPlayerMoveHeld([E]);
    engine.tick();
    out.push(tankCells(engine));
  }
  return out;
}

describe('CC2 engine: a tank held in a clone machine keeps the mark and leaves with it', () => {
  // Lexy: the block presses the blue button at tic 4 (frame 1); a glider presses the red button and releases the template at tic 24:
  // the clone is the marked template and turns at its first decision (tic 28); the template that stays is a fresh one.
  it('the clone turns at tic 28 and the template left in the cloner is unmarked (lane l107_clone_one)', async () => {
    const engine = await loadLane('clone_one');
    const cells = playCells(engine, TICS);
    expect(cells[10]).toBe('10.10W');
    expect(cells[23]).toBe('10.10W');
    expect(cells[24]).toBe('10.10W|9.10W');
    expect(cells[27]).toBe('10.10W|9.10W');
    expect(cells[28]).toBe('10.10W|9.10E');
    expect(engine.getEntities().filter((e) => TANK_PATTERN.test(e.type) && e.x === 10).every((e) => e.tankTurn === undefined)).toBe(true);
  });

  // Lexy: a green wall closes the exit; the release at tic 8 is blocked and keeps the mark, the green press at tic 16 opens the exit,
  // the release at tic 24 lets the marked template out, and the clone turns at tic 28.
  it('a blocked release keeps the mark (lane l107_clone_blocked)', async () => {
    const engine = await loadLane('clone_blocked');
    const cells = playCells(engine, TICS);
    expect(cells[12]).toBe('10.10W');
    expect(cells[23]).toBe('10.10W');
    expect(cells[24]).toBe('10.10W|9.10W');
    expect(cells[28]).toBe('10.10W|9.10E');
  });

  it('keeps the mark while it waits in the cloner', async () => {
    const engine = await loadLane('clone_one');
    playCells(engine, 11);
    expect(tankOf(engine).tankTurn).toBeDefined();
  });

  // Lexy: a second press (a glider on another blue button) takes the mark off before the release: the clone goes straight on.
  it('a double press leaves the clone unmarked (lane l107_clone_double)', async () => {
    const cells = playCells(await loadLane('clone_double'), TICS);
    expect(cells[24]).toBe('10.10W|9.10W');
    expect(cells[28]).toBe('10.10W|8.10W');
    expect(cells[44]).toBe('10.10W|4.10W');
  });
});

describe('CC2 engine: a glider cloned onto a blue button', () => {
  // Lexy: the block on the red button releases a glider from the cloner onto the blue button; its press lands when its step ends.
  // A plain check: it gives the same tic without the blue entry of CC2_CLONE_STEP_END_ACTIONS.
  it('turns the tank at tic 8 after a block pressed the red button (lane l107_clone_glider)', async () => {
    expect(firstMove(playTank(await loadLane('clone_glider'), TICS))).toBe(8);
  });

  // Lexy: the player steps east once at tic 0 onto the red button, the cloner releases a glider onto the blue button, the tank turns at
  // tic 8. Without the blue entry of CC2_CLONE_STEP_END_ACTIONS the press lands at the clock arithmetic and the tank turns at tic 4.
  it('turns the tank at tic 8 when a player step released the clone (lane l107_clone_blue)', async () => {
    const engine = await loadLane('clone_blue');
    engine.attemptPlayerMoveHeld([E]);
    expect(firstMove(playTank(engine, TICS, false))).toBe(8);
  });
});

describe('CC2 engine: a block or a glider a trap ejects onto a bomb on the blue button', () => {
  // Lexy: the ejected piece is destroyed by the bomb and its press still counts; the tanks turn at tic 8, as for a button without a bomb.
  it.each(['bomb_block', 'bomb_glider'])('turns the tank at tic 8 (lane l107_%s)', async (lane) => {
    expect(firstMove(playTank(await loadLane(lane), TICS))).toBe(8);
  });

  // Lexy: the trap holds a glider; the player or a glider opens it; the ejected glider
  // dies on the bomb and its blue press still turns the tank, at the tic of the lane.
  // Lexy: a block opens the trap, the glider is listed before the block (the trap is on a row above it): the tank turns at tic 7, a tic
  // before the lane l107_bomb_glider, where the glider is listed after the block.
  it('a glider listed before the block that frees it turns the tank at tic 7 (lane l107_bomb_before)', async () => {
    expect(firstMove(playTank(await loadLane('bomb_before'), TICS))).toBe(7);
  });

  it('a trap the player opens turns the tank at tic 8 (lane l107_bomb_player)', async () => {
    expect(firstMove(playTank(await loadLane('bomb_player'), TICS))).toBe(8);
  });

  it('a trap a monster opens turns the tank at tic 20 (lane l107_bomb_monster)', async () => {
    expect(firstMove(playTank(await loadLane('bomb_monster'), TICS, false))).toBe(20);
  });
});

describe('CC2 engine: a tank held in a closed trap keeps its mark and its facing', () => {
  // Lexy: the press falls at tic 8; a glider opens the trap at tic 23, the tank is ejected west (its facing) and turns at tic 28.
  it('is ejected west, then turns at its next decision (lane l107_tank_trap)', async () => {
    const engine = await loadLane('tank_trap');
    const seen = playTank(engine, TICS);
    expect(seen[20].marked).toBe(true);
    expect(seen[20].dir).toBe('W');
    expect(seen[20].x).toBe(seen[0].x);
    expect(firstMove(seen)).toBe(24);
    expect(seen[24].dir).toBe('W');
    expect(firstEastStep(seen)).toBe(28);
    expect(seen[28].marked).toBe(false);
  });
});

describe('CC2 engine: the blue press in a room', () => {
  const roomEngine = (mode: RoomMode, terrain: Record<string, string> = {}): GameEngine => {
    const engine = new GameEngine();
    engine.loadLevel(room({ mode, terrain, entities: [{ type: TANK, x: ROOM_TANK_X, y: ROOM_ROW, dir: 'W' }] }), SEED);
    return engine;
  };
  const press = (engine: GameEngine): void => {
    triggerButton(context(engine), 0, 0, BLUE_ACTION);
  };

  it('a tank held in a clone machine is marked too, as a template that never decides', () => {
    const engine = roomEngine('cc2', { [`${ROOM_TANK_X},${ROOM_ROW}`]: CLONE_MACHINE });
    press(engine);
    expect(tankOf(engine).tankTurn).toBeDefined();
    engine.tick();
    expect(tankOf(engine).tankTurn).toBeDefined();
    expect(tankOf(engine).dir).toBe('W');
  });

  it('a press marks the tank and a second press takes the mark off', () => {
    const engine = roomEngine('cc2');
    press(engine);
    expect(tankOf(engine).tankTurn).toBeDefined();
    expect(tankOf(engine).dir).toBe('W');
    press(engine);
    expect(tankOf(engine).tankTurn).toBeUndefined();
  });

  it('the tank turns at its decision, not at the pass start', () => {
    const engine = roomEngine('cc2');
    press(engine);
    engine.tick();
    expect(tankOf(engine).tankTurn).toBeUndefined();
    expect(tankOf(engine).dir).toBe('E');
  });

  it('two worlds that differ only by the mark have different keys', () => {
    const marked = roomEngine('cc2');
    const plain = roomEngine('cc2');
    expect(cc2HiddenStateKey(world(marked))).toBe(cc2HiddenStateKey(world(plain)));
    press(marked);
    expect(cc2HiddenStateKey(world(marked))).not.toBe(cc2HiddenStateKey(world(plain)));
    press(marked);
    expect(cc2HiddenStateKey(world(marked))).toBe(cc2HiddenStateKey(world(plain)));
  });

  it('two worlds that differ only by the queued blue press of an ejected block have different keys', () => {
    const queued = roomEngine('cc2');
    const plain = roomEngine('cc2');
    const block = { uid: 99, x: 3, y: 3, action: BLUE_ACTION, due: world(queued).ccMonsterClock + CLONER_BLOCK_PRESS_DUE_PASSES };
    world(queued).ccArrivals.push(block);
    expect(cc2HiddenStateKey(world(queued))).not.toBe(cc2HiddenStateKey(world(plain)));
  });

  it('an undo to a state before the press replays the same turn at the same tic', async () => {
    const engine = await loadLane('blue');
    const before = playTank(engine, 7);
    expect(before[6].marked).toBe(false);
    const snap = engine.captureState();
    const after = playTank(engine, 3);
    expect(after[1].marked).toBe(false);
    expect(after[1].dir).toBe('E');
    engine.restoreState(snap);
    expect(tankOf(engine).dir).toBe('W');
    const replay = playTank(engine, 3);
    expect(replay.map((s) => `${s.x}.${s.y}${s.dir}`)).toEqual(after.map((s) => `${s.x}.${s.y}${s.dir}`));
  });

  it('an undo that lands after the press brings the mark back', async () => {
    const engine = new GameEngine();
    engine.loadLevel(room({ mode: 'cc2', entities: [{ type: TANK, x: ROOM_TANK_X, y: ROOM_ROW, dir: 'W' }, { type: TANK, x: 9, y: 2, dir: 'S' }] }), SEED);
    press(engine);
    const snap = engine.captureState();
    engine.tick();
    expect(engine.getEntities().every((e) => e.tankTurn === undefined)).toBe(true);
    engine.restoreState(snap);
    expect(engine.getEntities().filter((e) => e.type === TANK).every((e) => e.tankTurn !== undefined)).toBe(true);
  });
});

describe('other engines keep the due clock', () => {
  const roomWith = (mode: RoomMode): GameEngine => {
    const engine = new GameEngine();
    engine.loadLevel(room({ mode, entities: [{ type: TANK, x: ROOM_TANK_X, y: ROOM_ROW, dir: 'E' }] }), SEED);
    return engine;
  };
  const press = (engine: GameEngine): void => {
    triggerButton(context(engine), 0, 0, BLUE_ACTION);
  };

  it('a native level turns the tank at once', () => {
    const engine = roomWith('native');
    press(engine);
    expect(tankOf(engine).dir).toBe('W');
    expect(tankOf(engine).tankTurn).toBeUndefined();
  });

  it('a classic .DAT level marks the tank with the calibrated due pass', () => {
    const engine = roomWith('cc');
    press(engine);
    expect(tankOf(engine).tankTurn).toBe(CC_TANK_TURN_DELAY_PASSES);
    expect(tankOf(engine).dir).toBe('E');
  });

  it('the CC3D pace of a CC2 level marks the tank with the calibrated due pass', () => {
    const engine = roomWith('cc2');
    world(engine).cc3dPace = true;
    // Play is begun: on a converted CC3D level nothing acts before the first step.
    engine.beginPlayForTests();
    press(engine);
    expect(tankOf(engine).tankTurn).toBe(CC_TANK_TURN_DELAY_PASSES);
    for (let i = 0; i < CC_TANK_TURN_DELAY_PASSES + 1; i++) engine.tick();
    expect(tankOf(engine).dir).toBe('W');
  });
});

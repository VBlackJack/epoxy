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
 * The red and yellow pads of a CC2-engine level let the player decide the exit himself at his next decision (Lexy's Labyrinth
 * teleport-soft slide, game.js:1578-1620): a direction held then is a normal move from the destination pad (refused, he stays
 * and the forced exit is gone); with no direction the forced exit is taken at his next turn, as on a plain pad. The jump is made
 * at his turn when the step onto the pad ends (step_on_cell marks the pad, game.js:2316-2327; attempt_teleport runs from
 * do_actor_idle, game.js:1371-1372), and the decision opens in that very tick. The plain pads and the classic rules keep the
 * forced exit. Every pad jumps in his slot of the frame after the step ended (deferPlayerJump), so he lands and decides in one tic
 * (the tic after the step): rules 95 deferred the jump of the soft pads like the plain one.
 *
 * tick() call k plays the Lexy tic k - 1 of the lane (a blue, red or yellow pad pair at (3,5) and (8,5), the player starting at (2,5)
 * and walking east at call 1; Lexy steam-strict, read from the lane run): he is on the near pad through call 4 and the decision is
 * taken at call 5, so a key given at call 5 or later is read there; one given at call 4 or earlier is ignored.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { ConfigRegistry } from '../../config/ConfigRegistry';
import { idleTicks, playHeld, playMove } from '../../test/cc2Play';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { room, ROOM_ROW, type RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import { cc2HiddenStateKey } from './epoxyWorld';
import { playerWalkCooldown } from './epoxyPlayer';
import type { EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const RED_PAD = 'teleport_red_cc2';
const YELLOW_PAD = 'teleport_forward';
const PLAIN_PAD = 'teleport';
const NEAR_PAD = 3;
const FAR_PAD = 8;
const EXIT_X = FAR_PAD + 1;
const SETTLE_TICKS = 20;
/** On a CC2-engine level the pad step ends in the tic before the jump, which leaves by the exit in its own tic: the step tic, then the exit. */
const EXIT_AFTER_STEP_TICKS = 1;
/** The tick() call whose decision opens on the destination pad: the step onto the near pad is call 1, he waits through call 4. */
const DECISION_CALL = 5;

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;

/** A player who stepped onto the near pad, the step under way (a CC2-engine level jumps when it ends, a classic one at once). */
function stepped(mode: RoomMode, pad: string, extra: Record<string, string> = {}): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(
    room({ mode, startX: NEAR_PAD - 1, terrain: { [`${NEAR_PAD},${ROOM_ROW}`]: pad, [`${FAR_PAD},${ROOM_ROW}`]: pad, ...extra } })
  );
  expect(playMove(engine, 'E').moved).toBe(true);
  return engine;
}

/** A player who stepped onto the near pad and was sent to the far one; the engine stands at the landing tick. */
function landed(mode: RoomMode, pad: string, extra: Record<string, string> = {}): GameEngine {
  const engine = stepped(mode, pad, extra);
  for (let t = 0; t < SETTLE_TICKS && engine.getPlayer().x !== FAR_PAD; t++) engine.tick();
  expect(engine.getPlayer().x).toBe(FAR_PAD);
  expect(engine.getPlayer().teleportExit).toBe('E');
  return engine;
}

/** Ticks until the wait after the landing is over and the player may decide: the tick the cooldown reaches 0. */
function waitOutLanding(engine: GameEngine): void {
  for (let t = 0; t < SETTLE_TICKS && engine.getPlayer().moveCooldown > 0; t++) engine.tick();
  expect(engine.getPlayer().moveCooldown).toBe(0);
}

/** A player who stepped onto the near pad and waited through the call before the decision: the next tick() call is the decision call. */
function beforeDecision(pad: string, extra: Record<string, string> = {}): GameEngine {
  const engine = stepped('cc2', pad, extra);
  idleTicks(engine, DECISION_CALL - 2);
  expect(engine.getPlayer().x).toBe(NEAR_PAD);
  return engine;
}

const cell = (engine: GameEngine): [number, number] => [engine.getPlayer().x, engine.getPlayer().y];

/** The number of ticks from the one that played the step onto the near pad until the forced exit step is taken (that tick counted). */
function ticksToExit(mode: RoomMode, pad: string): number {
  const engine = stepped(mode, pad);
  for (let t = 1; t <= SETTLE_TICKS; t++) {
    if (engine.getPlayer().x === EXIT_X) return t;
    engine.tick();
  }
  throw new Error('the player never left the pad');
}

/** A player who stepped onto the near pad and left by its exit; the engine stands at the tick of the exit step. */
function exited(mode: RoomMode, pad: string): GameEngine {
  const engine = stepped(mode, pad);
  for (let t = 0; t < SETTLE_TICKS && engine.getPlayer().x !== EXIT_X; t++) engine.tick();
  expect(engine.getPlayer().x).toBe(EXIT_X);
  return engine;
}

describe('soft pads', () => {
  it('are the red and yellow pads of the CC2 engine, not the plain one', () => {
    expect(ConfigRegistry.getTile(RED_PAD).teleportSoftCc2).toBe(true);
    expect(ConfigRegistry.getTile(YELLOW_PAD).teleportSoftCc2).toBe(true);
    expect(ConfigRegistry.getTile(PLAIN_PAD).teleportSoftCc2).toBeUndefined();
  });
});

describe('the exit of a soft pad with no direction held', () => {
  // Lexy (steam-strict), a blue pad: he is on the near pad through call 4 and on the exit cell at call 5.
  it('is taken at his next turn after the jump, in the same tick as the exit of a plain pad', () => {
    const plain = ticksToExit('cc2', PLAIN_PAD);
    expect(plain).toBe(playerWalkCooldown(world(stepped('cc2', PLAIN_PAD))) + EXIT_AFTER_STEP_TICKS);
    expect(ticksToExit('cc2', RED_PAD)).toBe(plain);
    expect(ticksToExit('cc2', YELLOW_PAD)).toBe(plain);
  });

  it('jumps and leaves in the tick of the decision (Lexy: (3,5) at call 4, (9,5) at call 5)', () => {
    const engine = beforeDecision(RED_PAD);
    idleTicks(engine);
    expect(cell(engine)).toEqual([EXIT_X, ROOM_ROW]);
    expect(engine.getPlayer().teleportExit).toBeUndefined();
    expect(engine.getPlayer().softPadDue).toBeUndefined();
  });

  it('gives the exit step the wait of a plain pad: the jump tick counted one tick of it already', () => {
    const plain = exited('cc2', PLAIN_PAD);
    const soft = exited('cc2', RED_PAD);
    expect(soft.getPlayer().moveCooldown).toBe(plain.getPlayer().moveCooldown);
    expect(soft.getPlayer().moveCooldown).toBe(playerWalkCooldown(world(soft)) - 1);
  });

  it('is the forced exit of every pad on a classic-rules level', () => {
    expect(ticksToExit('cc', RED_PAD)).toBe(ticksToExit('cc', PLAIN_PAD));
  });
});

describe('a direction held at the decision on a soft pad', () => {
  // Lexy: north given at call 5 leaves the pad pair northward, to (8,4).
  it('is a normal move from the destination pad and the forced exit is gone', () => {
    const engine = beforeDecision(RED_PAD);
    expect(playMove(engine, 'N').moved).toBe(true);
    expect(cell(engine)).toEqual([FAR_PAD, ROOM_ROW - 1]);
    expect(engine.getPlayer().dir).toBe('N');
    expect(engine.getPlayer().teleportExit).toBeUndefined();
    expect(engine.getPlayer().softPadDue).toBeUndefined();
  });

  // Lexy: north refused at call 5 (a wall): he stays on the destination pad (8,5) facing north, and no exit follows.
  it('leaves him on the pad with the forced exit gone when the move is refused', () => {
    const engine = beforeDecision(RED_PAD, { [`${FAR_PAD},${ROOM_ROW - 1}`]: 'wall' });
    expect(playMove(engine, 'N').moved).toBe(false);
    expect(cell(engine)).toEqual([FAR_PAD, ROOM_ROW]);
    expect(engine.getPlayer().dir).toBe('N');
    expect(engine.getPlayer().teleportExit).toBeUndefined();
    for (let t = 0; t < SETTLE_TICKS; t++) engine.tick();
    expect(cell(engine)).toEqual([FAR_PAD, ROOM_ROW]);
  });

  // Lexy: north given at call 4 or earlier is ignored and he leaves by the exit (9,5) at call 5.
  it('is ignored before the decision opens, as a forced exit always was', () => {
    for (let call = 2; call < DECISION_CALL; call++) {
      const engine = stepped('cc2', RED_PAD);
      idleTicks(engine, call - 2);
      engine.attemptPlayerMove('N');
      engine.tick();
      expect(cell(engine)).toEqual([NEAR_PAD, ROOM_ROW]);
      idleTicks(engine, DECISION_CALL - call);
      expect(cell(engine)).toEqual([EXIT_X, ROOM_ROW]);
      expect(engine.getPlayer().dir).toBe('E');
    }
  });

  // Lexy (steam-strict), a blue pad with north held at call 5 (and at calls 5-7): he leaves by the exit (9,5) at call 5 and the key is ignored.
  it('is not offered on a plain pad: the forced exit is taken at his next turn after the jump', () => {
    const engine = stepped('cc2', PLAIN_PAD);
    const walk = playerWalkCooldown(world(engine));
    for (let t = 1; t < walk; t++) engine.tick();
    expect(engine.getPlayer().x).toBe(NEAR_PAD);
    playMove(engine, 'N');
    expect(engine.getPlayer().softPadDue).toBeUndefined();
    expect(engine.getPlayer().teleportExit).toBeUndefined();
    expect(engine.getPlayer().x).toBe(EXIT_X);
    expect(engine.getPlayer().y).toBe(ROOM_ROW);
  });

  it('is not offered on a classic-rules level: the forced exit is taken as the wait ends', () => {
    for (const [mode, pad] of [['cc', RED_PAD]] as const) {
      const engine = landed(mode, pad);
      expect(engine.attemptPlayerMove('N')).toBe(false);
      waitOutLanding(engine);
      expect(engine.getPlayer().softPadDue).toBeUndefined();
      expect(engine.getPlayer().teleportExit).toBeUndefined();
      expect(engine.getPlayer().x).toBe(EXIT_X);
    }
  });

  // Lexy: after the undo he is on the near pad (3,5) with the jump pending, and with no key the next call leaves by the exit (9,5).
  it('is undone with the jump it took away', () => {
    const engine = beforeDecision(YELLOW_PAD);
    const before = `${cc2HiddenStateKey(world(engine))}|${engine.getRuntimeKeyExtra()}`;
    expect(playMove(engine, 'N').moved).toBe(true);
    expect(engine.undo()).toBe(true);
    expect(cell(engine)).toEqual([NEAR_PAD, ROOM_ROW]);
    expect(`${cc2HiddenStateKey(world(engine))}|${engine.getRuntimeKeyExtra()}`).toBe(before);
    idleTicks(engine);
    expect(cell(engine)).toEqual([EXIT_X, ROOM_ROW]);
  });
});

describe('two keys held at the decision on a soft pad', () => {
  // Lexy: north and west at call 5: the horizontal key leads, so he steps west off the destination pad to (7,5).
  it('are resolved as a normal two-key move from the destination pad', () => {
    const engine = beforeDecision(RED_PAD);
    expect(playHeld(engine, ['N', 'W']).moved).toBe(true);
    expect(cell(engine)).toEqual([FAR_PAD - 1, ROOM_ROW]);
    expect(engine.getPlayer().teleportExit).toBeUndefined();
    expect(engine.getPlayer().softPadDue).toBeUndefined();
  });

  // Lexy: west walled: north is taken, (8,4).
  it('fall back on the other key when the first is blocked', () => {
    const engine = beforeDecision(RED_PAD, { [`${FAR_PAD - 1},${ROOM_ROW}`]: 'wall' });
    expect(playHeld(engine, ['N', 'W']).moved).toBe(true);
    expect(cell(engine)).toEqual([FAR_PAD, ROOM_ROW - 1]);
    expect(engine.getPlayer().teleportExit).toBeUndefined();
  });

  // Lexy: both walled: he stays on the destination pad (8,5) facing west and no exit follows.
  it('leave him on the pad with the forced exit gone when both are blocked', () => {
    const engine = beforeDecision(RED_PAD, { [`${FAR_PAD - 1},${ROOM_ROW}`]: 'wall', [`${FAR_PAD},${ROOM_ROW - 1}`]: 'wall' });
    playHeld(engine, ['N', 'W']);
    expect(cell(engine)).toEqual([FAR_PAD, ROOM_ROW]);
    expect(engine.getPlayer().dir).toBe('W');
    expect(engine.getPlayer().teleportExit).toBeUndefined();
    for (let t = 0; t < SETTLE_TICKS; t++) engine.tick();
    expect(cell(engine)).toEqual([FAR_PAD, ROOM_ROW]);
  });
});

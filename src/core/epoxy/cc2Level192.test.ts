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
 * CC2 engine (CC2LP1 level 192): a mover entering a blue pad skips a destination pad that already holds an actor, the player included
 * (Lexy attempt_teleport, game.js 2403-2417: a destination other than the entered pad that holds an actor is unusable; the entered pad
 * comes last). Epoxy skipped that check for blue pads, so a block could be sent onto the pad where the player stands.
 *
 * The room: the entered pad A on row 5, the first pad tried (the previous one in reading order) P1 on row 2 and the second P2 on row 8,
 * each leaving east. A block jumping to P1 ends on (9,2), to P2 on (9,8), and a block that finds no pad leaves A forward onto (4,5).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { idleTicks, playMove } from '../../test/cc2Play';
import { CC2_TEST_RECORD, ROOM_ROW, ROOM_SIZE, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { EntityPlacement, ExtraPlayerStart } from '../types';
import { teleportEntity } from './epoxyTeleports';
import { removeEntity, type EpoxyContext, type EpoxyWorld } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const PAD = 'teleport_blue';
const BLOCK = 'dirt_block';
const MONSTER = 'pink_ball';
const WALL = 'wall';
const DIR = 'E';
const ENTERED = { x: 3, y: ROOM_ROW };
const FIRST = { x: 8, y: 2 };
const SECOND = { x: 8, y: 8 };
const OTHER_NET = { x: 5, y: 1 };
const LANDED_FIRST = { x: FIRST.x + 1, y: FIRST.y };
const LANDED_SECOND = { x: SECOND.x + 1, y: SECOND.y };
const FORWARD = { x: ENTERED.x + 1, y: ENTERED.y };
const PUSHED_FROM = { x: 2, y: ROOM_ROW };
const PLAYER_FROM = { x: 1, y: ROOM_ROW };
const SETTLE_TICKS = 24;
const key = (c: { x: number; y: number }): string => `${c.x},${c.y}`;
const cellIndex = (c: { x: number; y: number }): number => c.y * ROOM_SIZE + c.x;
const at = (type: string, c: { x: number; y: number }): EntityPlacement => ({ type, x: c.x, y: c.y, dir: DIR });

const world = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;
const contextOf = (engine: GameEngine): EpoxyContext => (engine as unknown as { ctx: EpoxyContext }).ctx;

type Occupant = 'player' | 'parked' | 'monster' | 'block';

interface Options {
  mode?: RoomMode;
  pads: Array<{ x: number; y: number }>;
  occupants?: Array<{ at: { x: number; y: number }; kind: Occupant }>;
  terrain?: Record<string, string>;
  nets?: number[][];
  paced?: boolean;
  /** The mover is placed on the entered pad (a jump called directly) rather than pushed onto it. */
  onPad?: boolean;
}

function load(opts: Options): GameEngine {
  const terrain: Record<string, string> = { [key(ENTERED)]: PAD, ...opts.terrain };
  for (const pad of opts.pads) terrain[key(pad)] = PAD;
  const entities: EntityPlacement[] = [at(BLOCK, opts.onPad === true ? ENTERED : PUSHED_FROM)];
  const extraPlayers: ExtraPlayerStart[] = [];
  let playerStart: { x: number; y: number } | undefined;
  for (const occupant of opts.occupants ?? []) {
    if (occupant.kind === 'player') playerStart = occupant.at;
    else if (occupant.kind === 'parked') extraPlayers.push({ x: occupant.at.x, y: occupant.at.y, dir: 'W', character: 'chip' });
    else entities.push(at(occupant.kind === 'monster' ? MONSTER : BLOCK, occupant.at));
  }
  const base = room({ mode: opts.mode ?? 'cc2', startX: PLAYER_FROM.x, terrain, entities });
  const withNets = opts.nets === undefined ? base : { ...base, cc2: { ...(base.cc2 ?? CC2_TEST_RECORD), teleportNets: opts.nets } };
  const level = {
    ...withNets,
    playerStart: playerStart === undefined ? withNets.playerStart : { ...playerStart, dir: DIR as 'E' },
    ...(extraPlayers.length > 0 ? { extraPlayers } : {})
  };
  const engine = new GameEngine();
  engine.loadLevel(level);
  if (opts.paced === true) (world(engine) as { cc3dPace: boolean }).cc3dPace = true;
  return engine;
}

/** The block the level starts with: the first block of the list, which is the mover. */
function mover(engine: GameEngine): { x: number; y: number } {
  const block = world(engine).entities.find((e) => e.type === BLOCK);
  if (block === undefined) throw new Error('the mover is gone');
  return { x: block.x, y: block.y };
}

/** Sends the block standing on the entered pad through it, as its arrival does; returns whether a jump or exit was made. */
function jump(engine: GameEngine): boolean {
  const block = world(engine).entities.find((e) => e.type === BLOCK);
  if (block === undefined) throw new Error('the mover is gone');
  return teleportEntity(contextOf(engine), block, ENTERED.x, ENTERED.y, DIR);
}

const FIRST_AND_SECOND = [FIRST, SECOND];

describe('CC2 engine: a block jumping from a blue pad skips a destination pad that holds an actor', () => {
  it('uses the first pad when it is free', () => {
    const engine = load({ pads: FIRST_AND_SECOND, onPad: true });
    expect(jump(engine)).toBe(true);
    expect(mover(engine)).toEqual(LANDED_FIRST);
  });

  it.each<Occupant>(['player', 'parked', 'monster', 'block'])('skips the first pad when %s stands on it: the next pad is used', (kind) => {
    const engine = load({ pads: FIRST_AND_SECOND, occupants: [{ at: FIRST, kind }], onPad: true });
    expect(jump(engine)).toBe(true);
    expect(mover(engine)).toEqual(LANDED_SECOND);
  });

  it('skips the first pad when a player stands on it, for a block pushed onto the entered pad too', () => {
    const engine = load({ pads: FIRST_AND_SECOND, occupants: [{ at: FIRST, kind: 'parked' }] });
    expect(playMove(engine, DIR).moved).toBe(true);
    idleTicks(engine, SETTLE_TICKS);
    expect(mover(engine)).toEqual(LANDED_SECOND);
  });

  it('leaves the entered pad forward when every other pad is occupied', () => {
    const engine = load({
      pads: FIRST_AND_SECOND,
      occupants: [
        { at: FIRST, kind: 'monster' },
        { at: SECOND, kind: 'block' }
      ],
      onPad: true
    });
    expect(jump(engine)).toBe(true);
    expect(mover(engine)).toEqual(FORWARD);
  });

  it('stays on the entered pad when every other pad is occupied and the exit is blocked', () => {
    const engine = load({
      pads: FIRST_AND_SECOND,
      occupants: [
        { at: FIRST, kind: 'monster' },
        { at: SECOND, kind: 'player' }
      ],
      terrain: { [key(FORWARD)]: WALL },
      onPad: true
    });
    expect(jump(engine)).toBe(false);
    expect(mover(engine)).toEqual(ENTERED);
  });

  it('uses the pad again once its occupant is gone', () => {
    const engine = load({ pads: FIRST_AND_SECOND, occupants: [{ at: FIRST, kind: 'monster' }], onPad: true });
    const occupant = world(engine).entities.find((e) => e.type === MONSTER);
    if (occupant === undefined) throw new Error('the occupant is missing');
    removeEntity(world(engine), occupant.uid);
    expect(jump(engine)).toBe(true);
    expect(mover(engine)).toEqual(LANDED_FIRST);
  });
});

describe('CC2 engine: the occupied pad is skipped within the wire network of the entered pad only', () => {
  const nets = (): number[][] => [[FIRST, ENTERED, SECOND].map(cellIndex), [cellIndex(OTHER_NET)]];

  it('skips the occupied pad of its network for the next pad of that network', () => {
    const engine = load({ pads: [FIRST, SECOND, OTHER_NET], nets: nets(), occupants: [{ at: FIRST, kind: 'monster' }], onPad: true });
    expect(jump(engine)).toBe(true);
    expect(mover(engine)).toEqual(LANDED_SECOND);
  });

  it('never reaches a pad of another network, free or not: with the network occupied it leaves forward', () => {
    const engine = load({
      pads: [FIRST, SECOND, OTHER_NET],
      nets: nets(),
      occupants: [
        { at: FIRST, kind: 'monster' },
        { at: SECOND, kind: 'block' }
      ],
      onPad: true
    });
    expect(jump(engine)).toBe(true);
    expect(mover(engine)).toEqual(FORWARD);
  });

  it('is not held back by an occupant of another network', () => {
    const engine = load({ pads: [FIRST, SECOND, OTHER_NET], nets: nets(), occupants: [{ at: OTHER_NET, kind: 'monster' }], onPad: true });
    expect(jump(engine)).toBe(true);
    expect(mover(engine)).toEqual(LANDED_FIRST);
  });
});

describe('CC2 engine: where the check does not apply', () => {
  it.each<RoomMode>(['native', 'cc'])('leaves a native pad alone on a %s level: the occupied pad is still used', (mode) => {
    const engine = load({ mode, pads: FIRST_AND_SECOND, occupants: [{ at: FIRST, kind: 'monster' }], onPad: true });
    const before = mover(engine);
    jump(engine);
    expect(mover(engine)).not.toEqual(before);
    expect(mover(engine)).toEqual(LANDED_FIRST);
  });

  it('leaves a native pad alone at CC3D pace: the occupied pad is still used', () => {
    const engine = load({ pads: FIRST_AND_SECOND, occupants: [{ at: FIRST, kind: 'monster' }], onPad: true, paced: true });
    expect(jump(engine)).toBe(true);
    expect(mover(engine)).toEqual(LANDED_FIRST);
  });
});

describe('CC2 engine: undo across a push onto a blue pad', () => {
  // A plain check of the undo: it holds with or without the occupied-pad rule (the block ends on the entered pad either way).
  it('puts the block and the player back after a push that leaves the block on the entered pad', () => {
    const engine = load({
      pads: FIRST_AND_SECOND,
      occupants: [
        { at: FIRST, kind: 'monster' },
        { at: SECOND, kind: 'monster' }
      ],
      terrain: { [key(FORWARD)]: WALL }
    });
    expect(playMove(engine, DIR).moved).toBe(true);
    idleTicks(engine, SETTLE_TICKS);
    expect(mover(engine)).toEqual(ENTERED);
    expect(engine.undo()).toBe(true);
    expect(mover(engine)).toEqual(PUSHED_FROM);
    expect(engine.getPlayer().x).toBe(PLAYER_FROM.x);
    expect(engine.getPlayer().y).toBe(PLAYER_FROM.y);
  });
});

describe('CC2 engine: a player entering a blue pad whose other pads are all occupied (rules 73)', () => {
  it('walks off the pad forward', () => {
    const blocks = [at(BLOCK, { x: 9, y: 2 }), at(BLOCK, { x: 9, y: 8 })];
    const base = room({
      mode: 'cc2',
      startX: ENTERED.x - 1,
      terrain: { [key(ENTERED)]: PAD, '9,2': PAD, '9,8': PAD },
      entities: blocks
    });
    const engine = new GameEngine();
    engine.loadLevel(base);
    expect(playMove(engine, DIR).moved).toBe(true);
    idleTicks(engine, SETTLE_TICKS);
    expect({ x: engine.getPlayer().x, y: engine.getPlayer().y }).toEqual(FORWARD);
  });
});

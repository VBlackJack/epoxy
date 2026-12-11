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
 * The entity index by cell answers exactly as the linear scan does. The suites below run with the check mode on and the threshold at 0,
 * so every lookup is compared with the scan and throws on a difference; the engine tests also compare the whole index with the list.
 *
 * The three position writes that random play (the engine fuzz) never or hardly ever reaches are pinned here, each by a test that fails
 * when the write is made direct again: the pad exit of a block pushed out of a pad (Teleports: the entity placed on the candidate pad,
 * then the step out), and the template of a CC3D cloner stepping out (Devices).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

// Every placeEntity call is recorded (and still made), for the test that pins which writes go through it.
const placed = vi.hoisted(() => ({ calls: [] as { uid: number; x: number; y: number }[] }));
vi.mock('./epoxyEntityIndex', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./epoxyEntityIndex')>();
  return {
    ...actual,
    placeEntity: (...args: Parameters<typeof actual.placeEntity>) => {
      placed.calls.push({ uid: args[1].uid, x: args[2], y: args[3] });
      actual.placeEntity(...args);
    }
  };
});

import { ROOM_ROW, room } from '../../test/cc2Room';
import { idleTicks, playMove } from '../../test/cc2Play';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';
import type { RuntimeEntity } from '../types';
import { configureEntityIndex, entityByUid, firstEntityAt, isListed, placeEntity, verifyEntityIndex } from './epoxyEntityIndex';
import { teleportEntity } from './epoxyTeleports';
import { getEntityAt, type EpoxyContext, type EpoxyWorld } from './epoxyWorld';

let restoreIndex: () => void;
beforeEach(() => {
  loadTestConfigs();
  restoreIndex = configureEntityIndex({ minEntities: 0, check: true });
});
afterEach(() => restoreIndex());

const WIDTH = 6;
const HEIGHT = 4;

/** A bare entity of a block. */
function entity(uid: number, x: number, y: number): RuntimeEntity {
  return { uid, type: 'dirt_block', kind: 'block', x, y, dir: 'E', cooldownTicks: 0, isSliding: false };
}

/** The part of a world the index reads: the entity list and the size of the map. */
function bareWorld(entities: RuntimeEntity[]): EpoxyWorld {
  return { entities, terrain: Array.from({ length: HEIGHT }, () => Array.from({ length: WIDTH }, () => 'floor')) } as unknown as EpoxyWorld;
}

describe('entity index: lookups on a bare world', () => {
  it('finds the entity of a cell and nothing in an empty one', () => {
    const w = bareWorld([entity(1, 2, 1), entity(2, 4, 3)]);
    expect(firstEntityAt(w, 2, 1)?.uid).toBe(1);
    expect(firstEntityAt(w, 4, 3)?.uid).toBe(2);
    expect(firstEntityAt(w, 0, 0)).toBeUndefined();
    expect(w.cellIndex).toBeDefined();
  });

  it('keeps no index below the threshold', () => {
    configureEntityIndex({ minEntities: 3 });
    const w = bareWorld([entity(1, 2, 1), entity(2, 4, 3)]);
    expect(firstEntityAt(w, 2, 1)?.uid).toBe(1);
    expect(w.cellIndex).toBeUndefined();
    w.entities.push(entity(3, 0, 0));
    expect(firstEntityAt(w, 0, 0)?.uid).toBe(3);
    expect(w.cellIndex).toBeDefined();
  });

  it('answers a shared cell with the first entity of the list, whoever came there first', () => {
    const first = entity(1, 3, 2);
    const second = entity(2, 0, 0);
    const w = bareWorld([first, second]);
    expect(firstEntityAt(w, 3, 2)).toBe(first);
    placeEntity(w, second, 3, 2);
    expect(firstEntityAt(w, 3, 2)).toBe(first);
    // The first leaves and comes back: it is still the first of the list, though the second entered the cell before it.
    placeEntity(w, first, 0, 0);
    expect(firstEntityAt(w, 3, 2)).toBe(second);
    expect(firstEntityAt(w, 0, 0)).toBe(first);
    placeEntity(w, first, 3, 2);
    expect(firstEntityAt(w, 3, 2)).toBe(first);
    verifyEntityIndex(w);
  });

  it('applies the predicate to the entities of a shared cell in list order, and to a lone one', () => {
    const ball = entity(1, 2, 2);
    const other = entity(2, 2, 2);
    const lone = entity(3, 5, 3);
    const w = bareWorld([ball, other, lone]);
    expect(firstEntityAt(w, 2, 2, (e) => e.uid === 2)).toBe(other);
    expect(firstEntityAt(w, 2, 2, (e) => e.uid !== 1)).toBe(other);
    expect(firstEntityAt(w, 5, 3, (e) => e.uid === 3)).toBe(lone);
    expect(firstEntityAt(w, 5, 3, (e) => e.uid === 1)).toBeUndefined();
  });

  it('adds an entity pushed on the list, and gives it the position it holds when it is first looked up', () => {
    const w = bareWorld([entity(1, 1, 1)]);
    expect(firstEntityAt(w, 1, 1)?.uid).toBe(1);
    const pushed = entity(2, 4, 2);
    w.entities.push(pushed);
    // Moved before any lookup saw it: the index has not got it yet, and takes it where it stands.
    placeEntity(w, pushed, 5, 0);
    expect(firstEntityAt(w, 4, 2)).toBeUndefined();
    expect(firstEntityAt(w, 5, 0)).toBe(pushed);
    expect(isListed(w, pushed)).toBe(true);
    expect(entityByUid(w, 2)).toBe(pushed);
    verifyEntityIndex(w);
  });

  it('forgets a removed entity, which makes a new array', () => {
    const gone = entity(1, 2, 2);
    const kept = entity(2, 3, 2);
    const w = bareWorld([gone, kept]);
    expect(firstEntityAt(w, 2, 2)).toBe(gone);
    w.entities = w.entities.filter((e) => e !== gone);
    expect(firstEntityAt(w, 2, 2)).toBeUndefined();
    expect(isListed(w, gone)).toBe(false);
    expect(entityByUid(w, 1)).toBeUndefined();
    expect(isListed(w, kept)).toBe(true);
    verifyEntityIndex(w);
  });

  it('follows a reorder of the slots into a new array: the first of a shared cell is the first of the new order', () => {
    const a = entity(1, 2, 2);
    const b = entity(2, 2, 2);
    const w = bareWorld([a, b]);
    expect(firstEntityAt(w, 2, 2)).toBe(a);
    w.entities = [b, a];
    expect(firstEntityAt(w, 2, 2)).toBe(b);
  });

  it('answers a uid with the first entity of the list that has it', () => {
    const a = entity(7, 0, 0);
    const b = entity(7, 1, 0);
    const w = bareWorld([a, b]);
    expect(entityByUid(w, 7)).toBe(a);
    expect(entityByUid(w, 8)).toBeUndefined();
  });

  it('does not alias a cell outside the map to a cell of the row before', () => {
    const off = entity(1, -1, 1);
    const w = bareWorld([off, entity(2, WIDTH - 1, 0)]);
    // x = -1 on row 1 would be cell WIDTH - 1 of row 0 if the cell were computed without a range test.
    expect(firstEntityAt(w, -1, 1)).toBe(off);
    expect(firstEntityAt(w, WIDTH - 1, 0)?.uid).toBe(2);
    expect(firstEntityAt(w, -1, 0)).toBeUndefined();
    expect(firstEntityAt(w, WIDTH, 0)).toBeUndefined();
    expect(firstEntityAt(w, 0, HEIGHT)).toBeUndefined();
    placeEntity(w, off, WIDTH + 3, HEIGHT + 3);
    expect(firstEntityAt(w, WIDTH + 3, HEIGHT + 3)).toBe(off);
    expect(firstEntityAt(w, -1, 1)).toBeUndefined();
    placeEntity(w, off, 0, 0);
    expect(firstEntityAt(w, 0, 0)).toBe(off);
    verifyEntityIndex(w);
  });

  it('places an entity that is not in the list, and one the index has not got, without touching the index', () => {
    const listed = entity(1, 1, 1);
    const w = bareWorld([listed]);
    expect(firstEntityAt(w, 1, 1)).toBe(listed);
    const probe = entity(9, 4, 1);
    placeEntity(w, probe, 1, 1);
    expect(probe.x).toBe(1);
    expect(isListed(w, probe)).toBe(false);
    expect(entityByUid(w, 9)).toBeUndefined();
    expect(firstEntityAt(w, 1, 1)).toBe(listed);
    verifyEntityIndex(w);
  });

  it('throws in the check mode when a position is written behind the index', () => {
    const e = entity(1, 1, 1);
    const w = bareWorld([e]);
    expect(firstEntityAt(w, 1, 1)).toBe(e);
    (e as { x: number }).x = 3;
    expect(() => firstEntityAt(w, 3, 1)).toThrow(/entity index/);
    expect(() => verifyEntityIndex(w)).toThrow(/entity index/);
  });

  it('puts the settings back', () => {
    const restore = configureEntityIndex({ minEntities: 99, check: false });
    const w = bareWorld([entity(1, 1, 1)]);
    firstEntityAt(w, 1, 1);
    expect(w.cellIndex).toBeUndefined();
    restore();
    expect(firstEntityAt(w, 1, 1)?.uid).toBe(1);
    expect(w.cellIndex).toBeDefined();
  });
});

const worldOf = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;
const contextOf = (engine: GameEngine): EpoxyContext => (engine as unknown as { ctx: EpoxyContext }).ctx;

/** Every listed entity is found at its cell, the index agrees with the list, and a cell nobody stands on is empty. */
function expectIndexTrue(engine: GameEngine): void {
  const w = worldOf(engine);
  verifyEntityIndex(w);
  for (const e of w.entities) expect(getEntityAt(w, e.x, e.y)).toBe(w.entities.find((o) => o.x === e.x && o.y === e.y));
}

describe('entity index: an engine at play', () => {
  const FIRST_BLOCK_X = 4;
  const SECOND_BLOCK_X = 8;
  // Moves east: the first block is pushed up to the second, then both are pushed in a chain.
  const PUSHES = 5;
  // Ticks run after a move so the next one is accepted.
  const SETTLE_TICKS = 12;

  function pushRoom(mode: 'cc2' | 'native' | 'cc'): GameEngine {
    const engine = new GameEngine();
    engine.loadLevel(
      room({
        mode,
        startX: 2,
        entities: [
          { type: 'dirt_block', x: FIRST_BLOCK_X, y: ROOM_ROW, dir: 'E' },
          { type: 'dirt_block', x: SECOND_BLOCK_X, y: ROOM_ROW, dir: 'E' }
        ]
      })
    );
    return engine;
  }

  it.each(['cc2', 'native', 'cc'] as const)('follows a push, an undo and a restore (%s)', (mode) => {
    const engine = pushRoom(mode);
    const w = () => worldOf(engine);
    expectIndexTrue(engine);
    const saved = engine.captureState();
    for (let i = 0; i < PUSHES; i++) {
      playMove(engine, 'E');
      idleTicks(engine, SETTLE_TICKS);
      expectIndexTrue(engine);
    }
    expect(getEntityAt(w(), FIRST_BLOCK_X, ROOM_ROW)).toBeUndefined();
    expect(engine.undo()).toBe(true);
    expectIndexTrue(engine);
    engine.restoreState(saved);
    expectIndexTrue(engine);
    expect(getEntityAt(w(), FIRST_BLOCK_X, ROOM_ROW)?.type).toBe('dirt_block');
    expect(getEntityAt(w(), FIRST_BLOCK_X + 1, ROOM_ROW)).toBeUndefined();
  });

  it('is rebuilt for a level loaded over another', () => {
    const engine = pushRoom('native');
    expect(getEntityAt(worldOf(engine), FIRST_BLOCK_X, ROOM_ROW)).toBeDefined();
    engine.loadLevel(room({ mode: 'native', startX: 2, entities: [{ type: 'dirt_block', x: 6, y: 3, dir: 'E' }] }));
    expect(getEntityAt(worldOf(engine), FIRST_BLOCK_X, ROOM_ROW)).toBeUndefined();
    expect(getEntityAt(worldOf(engine), 6, 3)?.type).toBe('dirt_block');
    expectIndexTrue(engine);
  });
});

describe('entity index: the pad exit of a block pushed out of a pad', () => {
  const ENTERED = { x: 3, y: ROOM_ROW };
  const OTHER_PAD = { x: 8, y: ROOM_ROW };
  const PAD = 'teleport_blue';

  /** A block on the entered pad of a two-pad group, the index already built; a wall may stand north of the other pad. */
  function load(wallNorthOfOther: boolean): { engine: GameEngine; block: RuntimeEntity } {
    const terrain: Record<string, string> = { [`${ENTERED.x},${ENTERED.y}`]: PAD, [`${OTHER_PAD.x},${OTHER_PAD.y}`]: PAD };
    if (wallNorthOfOther) terrain[`${OTHER_PAD.x},${OTHER_PAD.y - 1}`] = 'wall';
    const engine = new GameEngine();
    engine.loadLevel(room({ mode: 'cc2', startX: 1, terrain, entities: [{ type: 'dirt_block', x: ENTERED.x, y: ENTERED.y, dir: 'E' }] }));
    const w = worldOf(engine);
    const block = w.entities[0];
    expect(getEntityAt(w, ENTERED.x, ENTERED.y)).toBe(block);
    return { engine, block };
  }

  it('refused: the block rests on the pad it jumped to, and the index has it there (Teleports, the jump)', () => {
    const { engine, block } = load(true);
    const w = worldOf(engine);
    expect(teleportEntity(contextOf(engine), block, ENTERED.x, ENTERED.y, 'E', false, 'N')).toBe(true);
    expect({ x: block.x, y: block.y }).toEqual(OTHER_PAD);
    expect(getEntityAt(w, OTHER_PAD.x, OTHER_PAD.y)).toBe(block);
    expect(getEntityAt(w, ENTERED.x, ENTERED.y)).toBeUndefined();
    verifyEntityIndex(w);
  });

  it('pushed out: the block ends on the cell of the push; mirrors the code, since the arrival repairs a direct write, so it pins the call (Teleports, the step out)', () => {
    const { engine, block } = load(false);
    const w = worldOf(engine);
    placed.calls.length = 0;
    expect(teleportEntity(contextOf(engine), block, ENTERED.x, ENTERED.y, 'E', false, 'S')).toBe(true);
    expect({ x: block.x, y: block.y }).toEqual({ x: OTHER_PAD.x, y: OTHER_PAD.y + 1 });
    expect(getEntityAt(w, OTHER_PAD.x, OTHER_PAD.y + 1)).toBe(block);
    expect(getEntityAt(w, OTHER_PAD.x, OTHER_PAD.y)).toBeUndefined();
    expect(getEntityAt(w, ENTERED.x, ENTERED.y)).toBeUndefined();
    verifyEntityIndex(w);
    // The jump onto the pad, the step out of it (Teleports), and the arrival that settles the block on the cell. A write made direct in
    // the step out is hidden from the index by the arrival that follows, so the call itself is pinned.
    const cells = placed.calls.filter((c) => c.uid === block.uid).map((c) => `${c.x},${c.y}`);
    const out = `${OTHER_PAD.x},${OTHER_PAD.y + 1}`;
    expect(cells).toEqual([`${OTHER_PAD.x},${OTHER_PAD.y}`, out, out]);
  });
});

describe('entity index: the template of a CC3D cloner', () => {
  const CLONER_X = 5;
  const SPAWN_X = CLONER_X + 1;
  const BUTTON = { x: 8, y: 8 };

  it('steps out of the machine and a new template takes its cell (Devices)', () => {
    // The id carries the suffix of a converted CC3D level, which is what makes the world play at CC3D pace.
    const base = room({
      mode: 'native',
      startX: 2,
      terrain: { [`${CLONER_X},${ROOM_ROW}`]: 'clone_machine', [`${BUTTON.x},${BUTTON.y}`]: 'button_red' },
      entities: [{ type: 'pink_ball', x: CLONER_X, y: ROOM_ROW, dir: 'E' }]
    });
    const level = { ...base, id: 'room_pack~epoxy' };
    level.cloneLinks = [{ buttonX: BUTTON.x, buttonY: BUTTON.y, clonerX: CLONER_X, clonerY: ROOM_ROW, templateType: 'pink_ball', templateDir: 'E' }];
    const engine = new GameEngine();
    engine.loadLevel(level);
    const w = worldOf(engine);
    expect(w.cc3dPace).toBe(true);
    const template = w.entities[0];
    expect(getEntityAt(w, CLONER_X, ROOM_ROW)).toBe(template);
    contextOf(engine).triggerButton(BUTTON.x, BUTTON.y, 'trigger_cloner');
    expect(w.entities.length).toBe(2);
    // The old template left the machine; the new one, last of the list, stands on it.
    expect(w.entities[0]).toBe(template);
    expect({ x: template.x, y: template.y }).toEqual({ x: SPAWN_X, y: ROOM_ROW });
    expect(getEntityAt(w, SPAWN_X, ROOM_ROW)).toBe(template);
    expect(getEntityAt(w, CLONER_X, ROOM_ROW)).toBe(w.entities[1]);
    verifyEntityIndex(w);
  });
});

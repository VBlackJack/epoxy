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
 * CC2 rules 54: the wire floor is plain floor with wires (Lexy), so the floor rules reach it on the CC2 engine: a fireball melts an
 * ice block standing on it, a yellow pad is set down on it, a blast sets it afire under an actor and leaves an empty one alone. A
 * bolt holder at rest powers a cell only while it is floor or wire floor, so a cell turned into ice powers nothing.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { playDrop } from '../../test/cc2Play';
import { CC2_TEST_RECORD } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { DYNAMITE_ITEM_ID, LIGHTNING_BOLT_ITEM_ID } from '../coreConstants';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction, EntityPlacement, SignalLink } from '../types';
import { mirrorTakesItem } from './epoxyMonsters';
import type { EpoxyContext } from './epoxyWorld';

beforeEach(() => {
  loadTestConfigs();
});

const SIZE = 15;
const WIRE_FLOOR = 'signal_wire_floor';
const FIRE = 'fire';
const WATER = 'water';
const ICE = 'ice';
const WALL = 'wall';
const SINK_CLOSED = 'purple_wall';
const SINK_OPEN = 'purple_floor';
const YELLOW_PAD_ITEM = 'teleport_yellow_item';
const YELLOW_PAD_TERRAIN = 'teleport_forward';
const CENTRE = { x: 7, y: 7 };
const FAR_CELL = { x: 13, y: 13 };
const FUSE_TICKS = 88;
const MELT_TICKS = 40;
const SETTLE_TICKS = 8;
const ROW = 3;

type Cell = { x: number; y: number };

/** A walled CC2 room of floor, the player at the centre, with some terrain, entities and wires set. */
function room(terrain: Array<[Cell, string]>, entities: EntityPlacement[] = [], signalLinks: SignalLink[] = [], start: Cell = CENTRE): CompiledLevel {
  const grid: string[][] = Array.from({ length: SIZE }, (_, y) =>
    Array.from({ length: SIZE }, (_, x) => (x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1 ? WALL : 'floor'))
  );
  for (const [cell, id] of terrain) grid[cell.y][cell.x] = id;
  return {
    id: 'cc2_rules_54',
    number: 1,
    password: 'R054',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { ...start, dir: 'E' as Direction },
    terrain: grid,
    items: Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => null)),
    entities,
    trapLinks: [],
    cloneLinks: [],
    signalLinks,
    cc2: CC2_TEST_RECORD
  };
}

function load(level: CompiledLevel): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return engine;
}

const run = (engine: GameEngine, ticks: number): void => {
  for (let i = 0; i < ticks; i++) engine.tick();
};

const ctxOf = (engine: GameEngine): EpoxyContext => (engine as unknown as { ctx: EpoxyContext }).ctx;
const terrainAt = (engine: GameEngine, cell: Cell): string => engine.getTerrain()[cell.y][cell.x];

describe('CC2 rules 54: the wire floor acts as floor', () => {
  it('a fireball melts an ice block standing on a wire floor', () => {
    const blockCell = { x: 5, y: ROW };
    const engine = load(
      room(
        [[blockCell, WIRE_FLOOR]],
        [
          { type: 'ice_block', x: blockCell.x, y: blockCell.y, dir: 'E' },
          { type: 'fireball', x: 8, y: ROW, dir: 'W' }
        ]
      )
    );
    run(engine, MELT_TICKS);
    expect(terrainAt(engine, blockCell)).toBe(WATER);
    expect(engine.getEntities().some((e) => e.type === 'ice_block')).toBe(false);
  });

  it('a bolt holder at rest powers nothing once its cell turned into ice', () => {
    const wire = { x: 5, y: ROW };
    const sink = { x: 9, y: ROW };
    const engine = load(
      room(
        [
          [wire, WIRE_FLOOR],
          [sink, SINK_CLOSED],
          [{ x: 5, y: ROW - 1 }, WALL],
          [{ x: 5, y: ROW + 1 }, WALL],
          [{ x: 4, y: ROW }, WALL],
          [{ x: 6, y: ROW }, WALL]
        ],
        [{ type: 'rover', x: wire.x, y: wire.y, dir: 'E' }],
        [{ fromX: wire.x, fromY: wire.y, toX: sink.x, toY: sink.y }],
        { x: 12, y: 12 }
      )
    );
    const holder = engine.getEntities().find((e) => e.type === 'rover');
    if (holder === undefined) throw new Error('the rover is missing');
    holder.heldTools = [LIGHTNING_BOLT_ITEM_ID];
    run(engine, SETTLE_TICKS);
    expect(terrainAt(engine, sink)).toBe(SINK_OPEN);
    ctxOf(engine).world.terrain[wire.y][wire.x] = ICE;
    run(engine, SETTLE_TICKS);
    expect(terrainAt(engine, sink)).toBe(SINK_CLOSED);
  });

  it('the player sets a yellow teleporter down on a wire floor', () => {
    const engine = load(room([[CENTRE, WIRE_FLOOR]]));
    engine.getPlayer().keys[YELLOW_PAD_ITEM] = 1;
    expect(playDrop(engine, YELLOW_PAD_ITEM)).toBe(true);
    expect(terrainAt(engine, CENTRE)).toBe(YELLOW_PAD_TERRAIN);
  });

  it('a monster with a full belt whose oldest tool is a yellow pad puts it down on a wire floor', () => {
    const cell = { x: 5, y: ROW };
    const engine = load(room([[cell, WIRE_FLOOR]], [{ type: 'rover', x: cell.x, y: cell.y, dir: 'E' }]));
    const monster = engine.getEntities().find((e) => e.type === 'rover');
    if (monster === undefined) throw new Error('the rover is missing');
    monster.heldTools = [YELLOW_PAD_ITEM, 'boots_ice', 'boots_force', 'boots_fire'];
    expect(mirrorTakesItem(ctxOf(engine).world, monster, cell.x, cell.y, 'boots_water')).toBe(true);
  });

  it('a monster with a full belt whose oldest tool is a yellow pad refuses a pickup on a cell that is not floor', () => {
    const cell = { x: 5, y: ROW };
    const engine = load(room([[cell, ICE]], [{ type: 'rover', x: cell.x, y: cell.y, dir: 'E' }]));
    const monster = engine.getEntities().find((e) => e.type === 'rover');
    if (monster === undefined) throw new Error('the rover is missing');
    monster.heldTools = [YELLOW_PAD_ITEM, 'boots_ice', 'boots_force', 'boots_fire'];
    expect(mirrorTakesItem(ctxOf(engine).world, monster, cell.x, cell.y, 'boots_water')).toBe(false);
  });

  it('on a native level a wire floor is no floor: a yellow teleporter cannot be set down on it', () => {
    const level = { ...room([[CENTRE, WIRE_FLOOR]]), cc2: undefined };
    const engine = load(level);
    engine.getPlayer().keys[YELLOW_PAD_ITEM] = 1;
    expect(playDrop(engine, YELLOW_PAD_ITEM)).toBe(false);
    expect(terrainAt(engine, CENTRE)).toBe(WIRE_FLOOR);
  });

  it('on a native level the same drop works on a plain floor', () => {
    const engine = load({ ...room([]), cc2: undefined });
    engine.getPlayer().keys[YELLOW_PAD_ITEM] = 1;
    expect(playDrop(engine, YELLOW_PAD_ITEM)).toBe(true);
    expect(terrainAt(engine, CENTRE)).toBe(YELLOW_PAD_TERRAIN);
  });

  describe('a blast', () => {
    const occupied = { x: 8, y: CENTRE.y };
    const empty = { x: 6, y: CENTRE.y };

    function blast(): GameEngine {
      const engine = load(
        room(
          [
            [occupied, WIRE_FLOOR],
            [empty, WIRE_FLOOR]
          ],
          [{ type: 'dirt_block', x: occupied.x, y: occupied.y, dir: 'E' }]
        )
      );
      engine.getPlayer().keys[DYNAMITE_ITEM_ID] = 1;
      expect(playDrop(engine, DYNAMITE_ITEM_ID)).toBe(true);
      ctxOf(engine).world.player.x = FAR_CELL.x;
      ctxOf(engine).world.player.y = FAR_CELL.y;
      run(engine, FUSE_TICKS);
      return engine;
    }

    it('turns a wire floor with an actor on it into fire', () => {
      expect(terrainAt(blast(), occupied)).toBe(FIRE);
    });

    it('leaves an empty wire floor as it is', () => {
      expect(terrainAt(blast(), empty)).toBe(WIRE_FLOOR);
    });
  });
});

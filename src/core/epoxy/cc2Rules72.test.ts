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
import { ROOM_ROW, room } from '../../test/cc2Room';
import type { RoomMode } from '../../test/cc2Room';
import { GameEngine } from '../GameEngine';
import type { RuntimeEntity } from '../types';
import { canMonsterEnter, resolveMonsterArrival } from './epoxyMonsters';
import type { EpoxyContext, EpoxyWorld } from './epoxyWorld';
import { moveEntity } from './entityTestKit';

/**
 * CC2 rules 72: a typical monster that walks onto a blue key keeps it on its keyring, so a blue-key no-sign bars it from then on
 * (Lexy game.js:2333-2340, 3261-3275; tiletypes.js:1283-1288). It still enters no door, even with the key (tiletypes.js:38-43).
 */

const KEY_X = 4;
const SIGN_X = 5;
const DOOR_X = 6;
const START_X = 11;
const SEED = 77;
const BLUE_KEY = 'key_blue';
const RED_SIGN = 'no_sign_key_red';
const BLUE_SIGN = 'no_sign_key_blue';
const BLUE_TERRAIN_SIGN = 'forbid_key_blue';
const BLUE_DOOR = 'door_blue';
const TRANSMOGRIFIER = 'transmogrifier_cc2';
const CLONE_MACHINE = 'clone_machine';
const BUTTON_X = 8;
const BUTTON_Y = 8;

const worldOf = (engine: GameEngine): EpoxyWorld => (engine as unknown as { w: EpoxyWorld }).w;
const contextOf = (engine: GameEngine): EpoxyContext => (engine as unknown as { ctx: EpoxyContext }).ctx;

beforeEach(() => {
  loadTestConfigs();
});

interface Setup {
  type?: string;
  mode?: RoomMode;
  sign?: string;
  terrainSign?: boolean;
  door?: boolean;
  key?: boolean;
}

/** A monster on the cell before a blue key, a no-sign at the next cell and a door after it. */
function setup(opts: Setup = {}): { engine: GameEngine; monster: RuntimeEntity } {
  const items: Record<string, string> = {};
  if (opts.key !== false) items[`${KEY_X},${ROOM_ROW}`] = BLUE_KEY;
  const terrain: Record<string, string> = {};
  if (opts.terrainSign === true) terrain[`${SIGN_X},${ROOM_ROW}`] = BLUE_TERRAIN_SIGN;
  else items[`${SIGN_X},${ROOM_ROW}`] = opts.sign ?? BLUE_SIGN;
  if (opts.door === true) terrain[`${DOOR_X},${ROOM_ROW}`] = BLUE_DOOR;
  const engine = new GameEngine();
  engine.loadLevel(
    room({ mode: opts.mode ?? 'cc2', startX: START_X, items, terrain, entities: [{ type: opts.type ?? 'glider', x: KEY_X - 1, y: ROOM_ROW, dir: 'E' }] }),
    SEED
  );
  return { engine, monster: engine.getEntities()[0] };
}

/** Moves the monster onto the cell and resolves the arrival, as a step does. */
function arriveAt(engine: GameEngine, monster: RuntimeEntity, x: number): void {
  moveEntity(engine, monster, { x });
  resolveMonsterArrival(contextOf(engine), monster, false);
}

describe('rules 72: a glider keeps the blue key it takes', () => {
  it('takes the key onto its keyring, off the map', () => {
    const { engine, monster } = setup();
    expect(monster.heldKeys).toBeUndefined();
    arriveAt(engine, monster, KEY_X);
    expect(monster.heldKeys).toEqual([BLUE_KEY]);
    expect(worldOf(engine).items[ROOM_ROW][KEY_X]).toBeNull();
  });

  it('is barred by a blue-key no-sign on the item layer once it holds the key', () => {
    const { engine, monster } = setup();
    moveEntity(engine, monster, { x: KEY_X });
    expect(canMonsterEnter(worldOf(engine), monster, 'E')).toBe(true);
    arriveAt(engine, monster, KEY_X);
    expect(canMonsterEnter(worldOf(engine), monster, 'E')).toBe(false);
  });

  it('is barred by a blue-key no-sign on the terrain layer once it holds the key', () => {
    const { engine, monster } = setup({ terrainSign: true });
    moveEntity(engine, monster, { x: KEY_X });
    expect(canMonsterEnter(worldOf(engine), monster, 'E')).toBe(true);
    arriveAt(engine, monster, KEY_X);
    expect(canMonsterEnter(worldOf(engine), monster, 'E')).toBe(false);
  });

  it('passes the sign without the key', () => {
    const { engine, monster } = setup({ key: false });
    moveEntity(engine, monster, { x: KEY_X });
    expect(monster.heldKeys).toBeUndefined();
    expect(canMonsterEnter(worldOf(engine), monster, 'E')).toBe(true);
  });

  it('is not barred by a red-key sign', () => {
    const { engine, monster } = setup({ sign: RED_SIGN });
    arriveAt(engine, monster, KEY_X);
    expect(monster.heldKeys).toEqual([BLUE_KEY]);
    expect(canMonsterEnter(worldOf(engine), monster, 'E')).toBe(true);
  });
});

describe('rules 72: the key opens no door for a typical monster', () => {
  it('refuses door_blue to a glider holding the key and leaves the door and the key intact', () => {
    const { engine, monster } = setup({ door: true, sign: RED_SIGN });
    arriveAt(engine, monster, KEY_X);
    moveEntity(engine, monster, { x: DOOR_X - 1 });
    expect(canMonsterEnter(worldOf(engine), monster, 'E')).toBe(false);
    arriveAt(engine, monster, DOOR_X);
    expect(worldOf(engine).terrain[ROOM_ROW][DOOR_X]).toBe(BLUE_DOOR);
    expect(monster.heldKeys).toEqual([BLUE_KEY]);
  });

  it.each(['rolling_ball', 'rover', 'mirror_chip', 'mirror_melinda'])('still lets %s open the door with the key', (type) => {
    const { engine, monster } = setup({ type, door: true, key: false, sign: RED_SIGN });
    monster.heldKeys = [BLUE_KEY];
    arriveAt(engine, monster, DOOR_X);
    expect(worldOf(engine).terrain[ROOM_ROW][DOOR_X]).not.toBe(BLUE_DOOR);
    expect(monster.heldKeys).toBeUndefined();
  });
});

describe('rules 72: where the key is not kept', () => {
  it.each(['cc', 'native'] as const)('records nothing on the %s engine', (mode) => {
    const { engine, monster } = setup({ mode });
    arriveAt(engine, monster, KEY_X);
    expect(monster.heldKeys).toBeUndefined();
  });

  it('records nothing on the CC3D pace', () => {
    const { engine, monster } = setup();
    worldOf(engine).cc3dPace = true;
    arriveAt(engine, monster, KEY_X);
    expect(monster.heldKeys).toBeUndefined();
  });
});

describe('rules 72: the key through the machines and undo', () => {
  it('survives a transmogrifier', () => {
    const { engine, monster } = setup({ sign: RED_SIGN });
    arriveAt(engine, monster, KEY_X);
    worldOf(engine).terrain[ROOM_ROW][SIGN_X] = TRANSMOGRIFIER;
    arriveAt(engine, monster, SIGN_X);
    expect(monster.type).toBe('paramecium');
    expect(monster.heldKeys).toEqual([BLUE_KEY]);
  });

  it('gives a fresh clone of the template no key', () => {
    const level = room({
      mode: 'cc2',
      startX: START_X,
      terrain: { [`${DOOR_X},${ROOM_ROW}`]: CLONE_MACHINE, [`${BUTTON_X},${BUTTON_Y}`]: 'button_red' },
      entities: [{ type: 'glider', x: DOOR_X, y: ROOM_ROW, dir: 'E' }]
    });
    level.cloneLinks = [{ buttonX: BUTTON_X, buttonY: BUTTON_Y, clonerX: DOOR_X, clonerY: ROOM_ROW, templateType: 'glider', templateDir: 'E' }];
    const engine = new GameEngine();
    engine.loadLevel(level, SEED);
    const template = engine.getEntities()[0];
    template.heldKeys = [BLUE_KEY];
    contextOf(engine).triggerButton(BUTTON_X, BUTTON_Y, 'trigger_cloner');
    const clones = engine.getEntities().filter((e) => e !== template && e.type === 'glider');
    expect(clones.length).toBeGreaterThan(0);
    for (const clone of clones) expect(clone.heldKeys).toBeUndefined();
  });

  it('is undone to the state before the pickup', () => {
    const { engine } = setup();
    engine.attemptPlayerMove('W');
    for (let i = 0; i < 60 && worldOf(engine).items[ROOM_ROW][KEY_X] !== null; i++) engine.tick();
    expect(worldOf(engine).items[ROOM_ROW][KEY_X]).toBeNull();
    expect(engine.getEntities()[0].heldKeys).toEqual([BLUE_KEY]);
    expect(engine.undo()).toBe(true);
    expect(worldOf(engine).items[ROOM_ROW][KEY_X]).toBe(BLUE_KEY);
    expect(engine.getEntities()[0].heldKeys).toBeUndefined();
  });
});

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
 * CC2 rules 64: on the CC2 engine only the fire tile blocks a bug (Lexy tiletypes.js 941-952); a lit flame jet has no blocks() and only
 * kills on stand (tiletypes.js 2155-2170), so a bug whose turn order chooses it steps onto it and burns at the step end. The fire tile,
 * the non-CC2 flame jet, the Epoxy rules and the CC3D pace keep refusing the bug.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { CONVERTED_ID_SUFFIX } from '../cc3d/cc3dConstants';
import { FLAME_JET_CC2_ON_TILE_ID } from '../coreConstants';
import { ROOM_ROW, room, type RoomMode } from '../../test/cc2Room';
import { loadTestConfigs } from '../../test/loadTestConfigs';
import { GameEngine } from '../GameEngine';

const BUG = 'bug';
const LIT_CC2_JET = FLAME_JET_CC2_ON_TILE_ID;
const LIT_JET = 'flame_jet_on';
const FIRE = 'fire';
const WALL = 'wall';
const BUG_X = 5;
const JET_X = BUG_X + 1;
const FAR_PLAYER_X = 11;
const WATCH_TICKS = 40;

beforeEach(() => {
  loadTestConfigs();
});

type Flavor = RoomMode | 'cc3d';

/** A bug facing east with a wall on its left (north), so its turn order LEFT, FORWARD, ... chooses the tile ahead of it. */
function bugBeforeTile(flavor: Flavor, tile: string): GameEngine {
  const mode: RoomMode = flavor === 'cc3d' ? 'native' : flavor;
  const base = room({
    mode,
    startX: FAR_PLAYER_X,
    terrain: { [`${JET_X},${ROOM_ROW}`]: tile, [`${BUG_X},${ROOM_ROW - 1}`]: WALL },
    entities: [{ type: BUG, x: BUG_X, y: ROOM_ROW, dir: 'E' }]
  });
  const engine = new GameEngine();
  engine.loadLevel(flavor === 'cc3d' ? { ...base, id: `lane${CONVERTED_ID_SUFFIX}` } : base);
  return engine;
}

const bugOf = (engine: GameEngine) => engine.getEntities().find((e) => e.type === BUG);

/** The first tick at which the bug stands on the tile ahead; NaN when it never does. */
function stepOntoTick(engine: GameEngine): number {
  for (let t = 1; t <= WATCH_TICKS; t++) {
    engine.tick();
    const bug = bugOf(engine);
    if (bug !== undefined && bug.x === JET_X && bug.y === ROOM_ROW) return t;
  }
  return Number.NaN;
}

/** The first tick at which the bug is gone; NaN when it lives through the ticks given. */
function burnTick(engine: GameEngine): number {
  for (let t = 1; t <= WATCH_TICKS; t++) {
    engine.tick();
    if (bugOf(engine) === undefined) return t;
  }
  return Number.NaN;
}

describe('CC2 engine: a bug may step onto a lit CC2 flame jet', () => {
  it('steps onto the jet and burns at the end of that step', () => {
    const stepped = stepOntoTick(bugBeforeTile('cc2', LIT_CC2_JET));
    expect(stepped).toBe(1);
    const burnt = burnTick(bugBeforeTile('cc2', LIT_CC2_JET));
    expect(burnt).toBe(4);
    expect(burnt).toBe(stepped + 3);
    const engine = bugBeforeTile('cc2', LIT_CC2_JET);
    for (let t = 0; t < burnt - 1; t++) engine.tick();
    const onJet = bugOf(engine);
    expect(onJet).toBeDefined();
    expect(onJet?.x).toBe(JET_X);
    expect(onJet?.y).toBe(ROOM_ROW);
    engine.tick();
    expect(bugOf(engine)).toBeUndefined();
  });
});

describe('CC2 engine: the fire tile and the non-CC2 flame jet still refuse a bug', () => {
  it.each([[FIRE], [LIT_JET]])('%s: the bug never stands on it and lives', (tile) => {
    const engine = bugBeforeTile('cc2', tile);
    expect(Number.isNaN(stepOntoTick(engine))).toBe(true);
    expect(bugOf(engine)).toBeDefined();
  });
});

describe('Epoxy rules and the CC3D pace still refuse a bug on the lit CC2 flame jet', () => {
  it.each([['native'], ['cc3d']] as Array<[Flavor]>)('%s: the bug never stands on it and lives', (flavor) => {
    const engine = bugBeforeTile(flavor, LIT_CC2_JET);
    // Play is begun: on a converted CC3D level nothing acts before the first step.
    if (flavor === 'cc3d') engine.beginPlayForTests();
    expect(Number.isNaN(stepOntoTick(engine))).toBe(true);
    expect(bugOf(engine)).toBeDefined();
  });
});

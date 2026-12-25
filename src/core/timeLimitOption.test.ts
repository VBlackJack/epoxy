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

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { ConfigRegistry } from '../config/ConfigRegistry';
import { applyTimedMove, collectDueMoves } from '../ui/replaySchedule';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { Cc3dEngine } from './cc3d/Cc3dEngine';
import { cc3dLevel } from './cc3d/cc3dTestMaps';
import { GameEngine } from './GameEngine';
import { LynxEngine } from './lynx/LynxEngine';
import { lynxLevel } from './lynx/lynxTestMaps';
import type { PlayEngine } from './PlayEngine';
import { timedSourceOf, untimedCopyOf } from './timeLimitOption';
import type { CompiledLevel, TimedMove } from './types';

const LIMIT_SECONDS = 2;
const EXTRA_TICKS = 40;
const WIN_TICKS = 200;
const ROWS = ['#####', '#@X.#', '#####'];

function epoxyLevel(): CompiledLevel {
  return {
    id: 'time_option',
    number: 1,
    password: 'TEST',
    seed: 7,
    timeLimitSeconds: LIMIT_SECONDS,
    chipsRequired: 0,
    playerStart: { x: 1, y: 1, dir: 'E' },
    terrain: [
      ['wall', 'wall', 'wall', 'wall', 'wall'],
      ['wall', 'floor', 'exit', 'floor', 'wall'],
      ['wall', 'wall', 'wall', 'wall', 'wall']
    ],
    items: Array.from({ length: 3 }, () => Array.from({ length: 5 }, () => null)),
    entities: [],
    trapLinks: [],
    cloneLinks: []
  };
}

const ENGINES: Array<[string, () => PlayEngine, () => CompiledLevel]> = [
  ['Epoxy', () => new GameEngine(), epoxyLevel],
  ['Lynx', () => new LynxEngine(), () => lynxLevel(ROWS, { timeLimitSeconds: LIMIT_SECONDS })],
  ['CC3D', () => new Cc3dEngine(), () => cc3dLevel(ROWS, { timeLimitSeconds: LIMIT_SECONDS })]
];

function limitTicks(): number {
  return LIMIT_SECONDS * ConfigRegistry.getGame().timing.ticksPerSecond;
}

/** Plays the moves at their ticks, then ticks on until the level ends or `until` is reached. */
function play(engine: PlayEngine, moves: readonly TimedMove[], until: number): PlayEngine {
  let index = 0;
  while (engine.getTick() < until && engine.getPlayer().alive && !engine.isLevelCompleted()) {
    const { due, nextIndex } = collectDueMoves(moves, index, engine.getTick());
    for (const move of due) applyTimedMove(engine, move);
    index = nextIndex;
    engine.tick();
  }
  return engine;
}

beforeEach(async () => {
  await loadTestConfigs();
});

describe('a level without its time limit', () => {
  it('is one stable copy that leads back to its source', () => {
    const level = epoxyLevel();
    const copy = untimedCopyOf(level);
    expect(copy).not.toBe(level);
    expect(copy.timeLimitSeconds).toBe(0);
    expect(level.timeLimitSeconds).toBe(LIMIT_SECONDS);
    expect([copy.id, copy.seed]).toEqual([level.id, level.seed]);
    expect(untimedCopyOf(level)).toBe(copy);
    expect(untimedCopyOf(copy)).toBe(copy);
    expect(timedSourceOf(copy)).toBe(level);
    expect(timedSourceOf(level)).toBe(level);
  });

  it('is the level itself when it has no limit', () => {
    const level = { ...epoxyLevel(), timeLimitSeconds: 0 };
    expect(untimedCopyOf(level)).toBe(level);
  });
});

describe.each(ENGINES)('%s engine and the time limit', (_name, makeEngine, makeLevel) => {
  it('kills the player of the timed level and lets the copy go on', () => {
    const until = limitTicks() + EXTRA_TICKS;
    const timed = makeEngine();
    timed.loadLevel(makeLevel());
    expect(play(timed, [], until).getPlayer().alive).toBe(false);
    const untimed = makeEngine();
    untimed.loadLevel(untimedCopyOf(makeLevel()));
    expect(play(untimed, [], until).getPlayer().alive).toBe(true);
    expect(untimed.getTick()).toBe(until);
  });

  it('gives a time bonus on the timed level only', () => {
    const bonus = (level: CompiledLevel): number => {
      const engine = makeEngine();
      engine.loadLevel(level);
      play(engine, [{ tick: 0, dir: 'E' }], WIN_TICKS);
      expect(engine.isLevelCompleted()).toBe(true);
      return engine.getLastTimeBonus();
    };
    expect(bonus(makeLevel())).toBeGreaterThan(0);
    expect(bonus(untimedCopyOf(makeLevel()))).toBe(0);
  });

  it('plays a replay longer than the limit to its win on the copy only', () => {
    const late: TimedMove[] = [{ tick: limitTicks() + EXTRA_TICKS, dir: 'E' }];
    const run = (level: CompiledLevel): boolean => {
      const engine = makeEngine();
      engine.loadLevel(level);
      return play(engine, late, limitTicks() + WIN_TICKS).isLevelCompleted();
    };
    expect(run(makeLevel())).toBe(false);
    expect(run(untimedCopyOf(makeLevel()))).toBe(true);
  });

  it('plays a replay recorded on the timed level the same on the copy', () => {
    const level = makeLevel();
    const source = makeEngine();
    source.loadLevel(level);
    play(source, [{ tick: 3, dir: 'E' }], WIN_TICKS);
    const moves = source.getTimedMoveHistory().slice();
    const copy = makeEngine();
    copy.loadLevel(untimedCopyOf(level));
    play(copy, moves, WIN_TICKS);
    expect(copy.isLevelCompleted()).toBe(true);
    expect([copy.getTick(), copy.getStepsCount()]).toEqual([source.getTick(), source.getStepsCount()]);
  });
});

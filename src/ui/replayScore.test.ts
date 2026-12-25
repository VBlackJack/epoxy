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

import { CclpEngine } from '../core/cclp/CclpEngine';
import { createTwsPlayer, TwsReplayPlayer } from '../core/cclp/twsReplay';
import { EngineSelector } from '../core/EngineSelector';
import { GameEngine } from '../core/GameEngine';
import { lynxLevel } from '../core/lynx/lynxTestMaps';
import type { PlayEngine } from '../core/PlayEngine';
import type { CompiledLevel } from '../core/types';
import { parseTwsIndex, TwsLimits } from '../formats/TwsCodec';
import { idleTicks, playMove } from '../test/cc2Play';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { room, ROOM_ROW } from '../test/cc2Room';
import { oneByteMove, twsFileBytes, twsSolutionRecord } from '../test/twsTestBytes';
import { ReplayScore } from './replayScore';
import { TwsRun } from './twsRun';

const SETTLE_TICKS = 12;
const BASE_TOTAL = 500;
const RESUMED_TOTAL = 9000;
const LIMITS: TwsLimits & { graceTicks: number } = { maxFileBytes: 4096, maxSolutionTicks: 100000, maxSetNameChars: 64, graceTicks: 20 };

describe('a replay and the total score', () => {
  let engine: GameEngine;
  let score: ReplayScore;
  let level: CompiledLevel;

  const load = (next: CompiledLevel): void => {
    score.beforeLoad(engine, next.id);
    engine.loadLevel(next);
  };
  const win = (): void => {
    for (const dir of ['E', 'E'] as const) {
      playMove(engine, dir);
      idleTicks(engine, SETTLE_TICKS);
    }
    expect(engine.isLevelCompleted()).toBe(true);
  };
  const replayToWin = (): void => {
    score.begin(engine, level.id, () => load(level));
    win();
    score.won(engine);
  };

  beforeEach(() => {
    loadTestConfigs();
    engine = new GameEngine();
    score = new ReplayScore();
    level = room({ mode: 'native', terrain: { [`4,${ROOM_ROW}`]: 'exit' } });
    load(level);
  });

  it('counts a level once through a win, replays, a restart and another win', () => {
    win();
    const once = engine.getTotalScore();
    expect(once).toBeGreaterThan(0);
    replayToWin();
    expect(engine.getTotalScore()).toBe(once);
    replayToWin();
    expect(engine.getTotalScore()).toBe(once);
    load(level);
    expect(engine.getTotalScore()).toBe(0);
    win();
    expect(engine.getTotalScore()).toBe(once);
  });

  it('keeps the score of the win on the level that follows the replay', () => {
    win();
    const once = engine.getTotalScore();
    replayToWin();
    const next = { ...level, id: `${level.id}_next` };
    load(next);
    expect(engine.getTotalScore()).toBe(once);
    win();
    load(next);
    expect(engine.getTotalScore()).toBe(once);
  });
});

describe('the total owed after a replay', () => {
  let selector: EngineSelector;
  let score: ReplayScore;
  let level: CompiledLevel;
  let next: CompiledLevel;

  const engine = (): PlayEngine => selector.current;
  const total = (): number => engine().getTotalScore();
  // The order of the calls of the page's load.
  const load = (wanted: CompiledLevel): void => {
    const target = selector.forLevel(wanted);
    score.beforeLoad(target, wanted.id);
    target.loadLevel(wanted);
    score.loaded(wanted.id);
  };
  const win = (): void => {
    const epoxy = engine() as GameEngine;
    for (const dir of ['E', 'E'] as const) {
      playMove(epoxy, dir);
      idleTicks(epoxy, SETTLE_TICKS);
    }
    expect(epoxy.isLevelCompleted()).toBe(true);
  };
  const replay = (): void => score.begin(engine(), level.id, () => load(level));
  /** A real win of the level; returns the points it gave. */
  const realWin = (): number => {
    win();
    score.settle();
    return total() - BASE_TOTAL;
  };

  beforeEach(() => {
    loadTestConfigs();
    selector = new EngineSelector();
    score = new ReplayScore();
    level = room({ mode: 'native', terrain: { [`4,${ROOM_ROW}`]: 'exit' } });
    next = { ...level, id: `${level.id}_next` };
    engine().carryTotalScore(BASE_TOTAL);
    load(level);
  });

  it('gives it to another level left in the middle of a replay, or after the player took the replay over', () => {
    const points = realWin();
    expect(points).toBeGreaterThan(0);
    replay();
    playMove(engine() as GameEngine, 'E');
    load(next);
    expect(total()).toBe(BASE_TOTAL + points);
    load(next);
    expect(total()).toBe(BASE_TOTAL + points);
    // Back on the level of the replay: its start was forgotten with the other level.
    load(level);
    expect(total()).toBe(BASE_TOTAL + points);
  });

  it('keeps the total shown before the first of two replays in a row', () => {
    const points = realWin();
    replay();
    replay();
    expect(total()).toBe(BASE_TOTAL);
    load(next);
    expect(total()).toBe(BASE_TOTAL + points);
  });

  it('gives the shown total back when the second of two replays wins', () => {
    const points = realWin();
    replay();
    replay();
    win();
    score.won(engine());
    expect(total()).toBe(BASE_TOTAL + points);
    load(level);
    expect(total()).toBe(BASE_TOTAL);
  });

  it('owes nothing once the player wins a replay taken over', () => {
    replay();
    const points = realWin();
    load(next);
    expect(total()).toBe(BASE_TOTAL + points);
  });

  it('owes nothing after a restart', () => {
    realWin();
    replay();
    load(level);
    load(next);
    expect(total()).toBe(BASE_TOTAL);
  });

  it('counts the points once when another level fails to load and the level of the replay loads again', () => {
    const points = realWin();
    replay();
    vi.spyOn(engine() as GameEngine, 'loadLevel').mockImplementationOnce(() => {
      throw new Error('broken level');
    });
    expect(() => load(next)).toThrow('broken level');
    load(level);
    expect(total()).toBe(BASE_TOTAL);
    win();
    expect(total()).toBe(BASE_TOTAL + points);
  });

  it('gives it to a level another engine plays', () => {
    const points = realWin();
    replay();
    load(lynxLevel(['######', '#@..X#', '######']));
    expect(total()).toBe(BASE_TOTAL + points);
  });

  it('leaves a total set from outside alone, on the level of the replay or another', () => {
    for (const wanted of [level, next]) {
      load(level);
      replay();
      score.forget();
      engine().carryTotalScore(RESUMED_TOTAL);
      load(wanted);
      expect(total()).toBe(RESUMED_TOTAL);
    }
  });

  it('gives a Tile World replay that wins after a real win the total shown before it', () => {
    const cclp: CompiledLevel = { ...lynxLevel(['######', '#@..X#', '######'], { number: 3 }), rulesProfile: 'cclp' };
    const moves = new Array<number>(16).fill(oneByteMove(3, 0));
    const index = parseTwsIndex(twsFileBytes(1, [twsSolutionRecord({ number: 3, password: 'TEST', moves })]), LIMITS);
    const entry = index.entries.get(3);
    if (!entry) throw new Error('entry');
    const play = (tws: TwsReplayPlayer): void => {
      const target = engine() as CclpEngine;
      while (!target.isLevelCompleted() && !tws.isOver(target.getTick())) {
        tws.beforeTick(target);
        target.tick();
      }
      expect(target.isLevelCompleted()).toBe(true);
    };
    load(cclp);
    play(createTwsPlayer(index, entry, LIMITS));
    score.settle();
    const shown = total();
    expect(shown).toBeGreaterThan(BASE_TOTAL);

    const run = new TwsRun();
    const tws = createTwsPlayer(index, entry, LIMITS);
    score.begin(engine(), cclp.id, () => {
      const target = selector.forLevel(cclp) as CclpEngine;
      score.beforeLoad(target, cclp.id);
      tws.load(target, cclp);
      run.begin(tws, score.shownTotal());
      score.loaded(cclp.id);
    });
    expect(total()).toBe(BASE_TOTAL);
    play(tws);
    const carried = run.totalScoreToCarry();
    if (carried !== null) engine().carryTotalScore(carried);
    expect(total()).toBe(shown);
  });
});

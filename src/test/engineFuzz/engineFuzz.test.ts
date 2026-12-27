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
 * CI tier of the GameEngine fuzz: a fixed, stratified sample of the epoxy levels, the showcase fixtures and the tracked CC2 lanes, one
 * `it` per level. Each level is walked with seeded inputs (moves, waits, held pairs, drops, undo bursts) and checked at every input for
 * throws, state rules, the undo oracle, the redo differential and determinism (see fuzzRunner.ts). The deep tier is
 * tools/engineFuzz.report.ts (`npm run report:fuzz`).
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../silentAudio'));

import { ConfigRegistry } from '../../config/ConfigRegistry';
import { getPilotLevels } from '../pilotCorpus';
import { ORDERED_DIRECTIONS } from '../../config/constants';
import { timedSolution } from '../../generator/SolutionReplay';
import { loadTestConfigs } from '../loadTestConfigs';
import { room } from '../cc2Room';
import type { CompiledLevel, EntityPlacement } from '../../core/types';
import { configureEntityIndex } from '../../core/epoxy/epoxyEntityIndex';
import { ciCorpus } from './corpora';
import type { FuzzCapabilities, FuzzOp } from './fuzzAdapter';
import { GameEngineFuzzAdapter } from './gameEngineAdapter';
import { executeOps, fuzzLevel, shrinkOps } from './fuzzRunner';
import { generateOps, levelSeed } from './fuzzInputs';

/** Seed of the CI walk; the walk of a level is drawn from it and the level id. */
const CI_SEED = 'ci-1';
/** Inputs of the walk of one level in the CI tier. */
const CI_STEPS = 700;
/** Seed and size of the walks that run with a lowered undo cap. */
const CAP_SEED = 'cap-1';
const CAP_STEPS = 700;
/** The lowered undo cap: small enough that a walk fills the stack and evicts. */
const LOW_UNDO_CAP = 3;
/** Levels walked with the lowered cap: plain levels, and CC2 levels that defer the input of a tick. */
const CAP_LEVEL_IDS: readonly string[] = ['epoxy_c_8', 'epoxy_p_12', 'epoxy_t_r_clone', 'w23_sw_rest_hold2_3', 'w27_clone_room_block', 'w38r2_held2_m_o0'];
/** Levels whose stored solution is plain moves, replayed to prove a won level is final. */
const WIN_LEVEL_IDS: readonly string[] = ['epoxy_c_1', 'epoxy_c_2', 'epoxy_p_1', 'epoxy_t_move'];
/** Most ticks a stored solution may take before the test gives up on it. */
const MAX_SOLUTION_TICKS = 5000;
/** The move the throwing adapter fails on. */
const THROW_ON_MOVE = 5;
/** Every this many moves, over all runs, the drifting adapter turns the move north, so two runs of the same inputs differ. */
const DRIFT_PERIOD = 37;
/** A shrunk undo failure must be shorter than this many inputs. */
const SHRUNK_AT_MOST = 80;
/** Time one level may take in the CI tier. */
const LEVEL_TIMEOUT_MS = 60_000;

loadTestConfigs();
const corpus = ciCorpus();

// Every lookup of the entity index is compared with the linear scan, on every level whatever its size (threshold 0): a missed write or a stale
// index throws at the lookup. Off by default, so the other suites play on the production setting.
let restoreEntityIndex: (() => void) | undefined;
beforeAll(() => {
  restoreEntityIndex = configureEntityIndex({ minEntities: 0, check: true });
});
afterAll(() => restoreEntityIndex?.());

describe('engine fuzz: GameEngine, CI sample', () => {
  for (const entry of corpus) {
    it(`${entry.group}/${entry.id}`, async () => {
      const level = await entry.load();
      const outcome = fuzzLevel(() => new GameEngineFuzzAdapter(level), entry.id, { seed: CI_SEED, steps: CI_STEPS });
      if (outcome.message !== undefined) throw new Error(outcome.message);
      expect(outcome.stats.ops).toBeGreaterThan(0);
    }, LEVEL_TIMEOUT_MS);
  }
});

/** The modes the corpus above hardly walks: a classic-rules room and a converted CC3D room (the id carries the suffix), each crowded. */
const MODE_ROOM_TYPES = ['dirt_block', 'bug', 'glider', 'walker', 'pink_ball', 'tank', 'teeth', 'blob', 'fireball'] as const;
const MODE_ROOM_TERRAIN: Record<string, string> = { '3,3': 'teleport', '9,3': 'teleport', '3,9': 'clone_machine', '9,9': 'button_red', '6,6': 'ice', '7,6': 'force_e' };
const MODE_ROOM_FIRST_CELL = 4;
const MODE_ROOM_LAST_CELL = 11;
const MODE_ROOM_STEPS = 400;

function modeRoom(mode: 'cc' | 'native', id: string): CompiledLevel {
  const entities: EntityPlacement[] = [{ type: 'bug', x: 3, y: 9, dir: 'E' }];
  let k = 0;
  for (let y = MODE_ROOM_FIRST_CELL; y <= MODE_ROOM_LAST_CELL; y++) {
    for (let x = MODE_ROOM_FIRST_CELL; x <= MODE_ROOM_LAST_CELL; x += 2) entities.push({ type: MODE_ROOM_TYPES[k++ % MODE_ROOM_TYPES.length], x, y, dir: ORDERED_DIRECTIONS[k % ORDERED_DIRECTIONS.length] });
  }
  const level = room({ mode, startX: 1, terrain: MODE_ROOM_TERRAIN, entities });
  level.cloneLinks = [{ buttonX: 9, buttonY: 9, clonerX: 3, clonerY: 9, templateType: 'bug', templateDir: 'E' }];
  return { ...level, id };
}

describe('engine fuzz: GameEngine, classic and converted CC3D rooms', () => {
  it.each([
    ['classic', 'room_classic', 'cc'],
    ['converted CC3D', 'room_pack~epoxy', 'native']
  ] as const)('walks a crowded %s room with the entity index checked', (_name, id, mode) => {
    const outcome = fuzzLevel(() => new GameEngineFuzzAdapter(modeRoom(mode, id)), id, { seed: CI_SEED, steps: MODE_ROOM_STEPS });
    if (outcome.message !== undefined) throw new Error(outcome.message);
    expect(outcome.stats.ops).toBeGreaterThan(0);
  }, LEVEL_TIMEOUT_MS);
});

describe('engine fuzz: GameEngine, lowered undo cap', () => {
  for (const id of CAP_LEVEL_IDS) {
    it(`cap ${LOW_UNDO_CAP} on ${id}`, async () => {
      const entry = corpus.find((candidate) => candidate.id === id);
      expect(entry, `${id} is in the CI sample`).toBeDefined();
      const level = await (entry as NonNullable<typeof entry>).load();
      const before = ConfigRegistry.getGame().timing.maxUndoSnapshots;
      const outcome = fuzzLevel(() => new GameEngineFuzzAdapter(level, { undoCap: LOW_UNDO_CAP }), id, { seed: CAP_SEED, steps: CAP_STEPS });
      if (outcome.message !== undefined) throw new Error(outcome.message);
      expect(ConfigRegistry.getGame().timing.maxUndoSnapshots, 'the undo cap is put back').toBe(before);
    }, LEVEL_TIMEOUT_MS);
  }
});

describe('engine fuzz: the harness itself', () => {
  it('walks a level to the same inputs and the same hashes twice', async () => {
    const level = await corpus[0].load();
    const adapter = (): GameEngineFuzzAdapter => new GameEngineFuzzAdapter(level);
    const ops = generateOps(CI_SEED, level.id, adapter().capabilities, CI_STEPS);
    expect(generateOps(CI_SEED, level.id, adapter().capabilities, CI_STEPS)).toEqual(ops);
    const first = executeOps(adapter(), ops, levelSeed(CI_SEED, level.id));
    const second = executeOps(adapter(), ops, levelSeed(CI_SEED, level.id));
    expect(first.failure).toBeUndefined();
    expect(second.hashes).toEqual(first.hashes);
    expect(first.stats.undos, 'the walk takes inputs back').toBeGreaterThan(0);
    expect(first.stats.replays, 'the redo differential ran').toBeGreaterThan(0);
  });

  it('draws another walk for another level and another seed', () => {
    const caps: FuzzCapabilities = { directions: ORDERED_DIRECTIONS, hold: true, drop: true, swap: true, cycle: true, undo: true };
    const base = generateOps('a', 'level_1', caps, CI_STEPS);
    expect(generateOps('a', 'level_2', caps, CI_STEPS)).not.toEqual(base);
    expect(generateOps('b', 'level_1', caps, CI_STEPS)).not.toEqual(base);
  });

  it('shrinks a failing list to the inputs that matter', () => {
    const ops: FuzzOp[] = Array.from({ length: 40 }, (_, i): FuzzOp => (i % 2 === 0 ? { kind: 'tick' } : { kind: 'move', dir: i % 4 === 1 ? 'N' : 'S' }));
    const needs = (list: readonly FuzzOp[]): boolean => list.some((op) => op.kind === 'move' && op.dir === 'S') && list.some((op) => op.kind === 'move' && op.dir === 'N');
    const shrunk = shrinkOps(ops, needs, 1000);
    expect(shrunk).toHaveLength(2);
    expect(needs(shrunk)).toBe(true);
  });

  it('catches an undo that does not restore the state, a throw and a run that is not repeatable', async () => {
    const level = await corpus[0].load();
    class BrokenUndo extends GameEngineFuzzAdapter {
      public undo(): boolean {
        const ok = super.undo();
        if (ok) this.tick();
        return ok;
      }
    }
    class Throwing extends GameEngineFuzzAdapter {
      private moves = 0;
      public move(dir: string): boolean {
        if (++this.moves === THROW_ON_MOVE) throw new Error('boom');
        return super.move(dir);
      }
    }
    let moves = 0;
    class Drifting extends GameEngineFuzzAdapter {
      public readonly capabilities: FuzzCapabilities = { directions: ORDERED_DIRECTIONS, hold: true, drop: true, swap: true, cycle: true, undo: false };
      public move(dir: string): boolean {
        return super.move(++moves % DRIFT_PERIOD === 0 ? ORDERED_DIRECTIONS[0] : dir);
      }
    }
    const undoOutcome = fuzzLevel(() => new BrokenUndo(level), level.id, { seed: CI_SEED, steps: CI_STEPS });
    expect(undoOutcome.failure?.kind).toBe('undo');
    expect(undoOutcome.message).toContain(`level=${level.id}`);
    expect(undoOutcome.message).toContain(`seed=${CI_SEED}`);
    expect(undoOutcome.message).toContain('engine=GameEngine');
    expect(undoOutcome.minimalOps?.length ?? Infinity).toBeLessThan(SHRUNK_AT_MOST);
    const thrown = fuzzLevel(() => new Throwing(level), level.id, { seed: CI_SEED, steps: CI_STEPS });
    expect(thrown.failure?.kind).toBe('throw');
    expect(thrown.failure?.detail).toContain('boom');
    const drifted = fuzzLevel(() => new Drifting(level), level.id, { seed: CI_SEED, steps: CI_STEPS });
    expect(drifted.failure?.kind).toBe('determinism');
  });

  it('keeps a won level final: undo, a tick and a move change nothing', () => {
    let won = 0;
    for (const id of WIN_LEVEL_IDS) {
      const level = [...ConfigRegistry.getLevels(), ...getPilotLevels(), ...ConfigRegistry.getTutorialLevels()].find((l) => l.id === id);
      if (level === undefined) throw new Error(`${id} is not a level`);
      const moves = timedSolution(level);
      if (moves === null || moves.some((m) => m.drop !== undefined || m.swap === true || m.turn === true || m.cycle === true)) continue;
      const ops: FuzzOp[] = [];
      let tick = 0;
      for (const move of moves) {
        for (; tick < move.tick && tick < MAX_SOLUTION_TICKS; tick++) ops.push({ kind: 'tick' });
        ops.push(move.alt !== undefined ? { kind: 'hold', dirs: [move.dir, move.alt] } : { kind: 'move', dir: move.dir });
      }
      const result = executeOps(new GameEngineFuzzAdapter(level), ops, levelSeed(CI_SEED, id));
      expect(result.failure, result.failure?.detail).toBeUndefined();
      if (result.stats.stoppedByWin) won++;
    }
    expect(won, 'at least one stored solution was replayed to a win').toBeGreaterThan(0);
  });
});

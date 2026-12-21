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
 * Undo ladder and restart property test on the native (non CC2) levels of the CI corpus. The digest is worldDigest (the live world read
 * field by field), not the hash of captureState, so a field that the undo snapshot omits is caught.
 *
 * - Ladder: walk 400 seeded inputs (no undo among them); before each input record the digest; every input that pushed an undo snapshot owns
 *   that digest. Then undo one step at a time: each undo must give back the digest recorded before the input that pushed it.
 * - Restart: loadLevel of the same level and seed on the walked engine must give the same state and derived digests as a fresh engine; so
 *   must loading a second, different level.
 *
 * The module-level bomb-removal WeakMap of the engine lives outside the world and is not digested.
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../silentAudio'));

import { ORDERED_DIRECTIONS } from '../../config/constants';
import { GameEngine } from '../../core/GameEngine';
import type { CompiledLevel, Direction } from '../../core/types';
import { loadTestConfigs } from '../loadTestConfigs';
import { ciCorpus } from './corpora';
import type { FuzzCapabilities, FuzzOp } from './fuzzAdapter';
import { describeOp, generateOps, levelSeed } from './fuzzInputs';
import { differingFields, worldDigest } from './worldDigest';

/** Seed of the ladder walks; the walk of a level is drawn from it and the level id. */
const LADDER_SEED = 'ladder-1';
/** Inputs of one walk (no undo among them), kept short enough that the undo cap never evicts. */
const LADDER_OPS = 400;
/** Time one level may take. */
const LEVEL_TIMEOUT_MS = 60_000;
/** Kinds compared, for the rungs and after a load. */
const LOAD_KINDS = ['state', 'derived'] as const;
/** Capabilities of the walk: the engine's inputs, but no undo (the test undoes by itself). */
const WALK_CAPABILITIES: FuzzCapabilities = { directions: ORDERED_DIRECTIONS, hold: true, drop: true, swap: true, cycle: true, undo: false };

/**
 * Levels (by id) whose ladder or restart check is known to fail on an engine defect, with the reason; empty means none. A level listed
 * here is reported, never silently skipped: its test still runs and is expected to fail.
 */
const KNOWN_DEFECTS: Readonly<Record<string, string>> = {};

loadTestConfigs();
const corpus = ciCorpus();

/** The native levels of the CI corpus: a CC2 level defers its input to the actor-order tick, has its own undo model and is covered by the main fuzz. */
const nativeLevels = (await Promise.all(corpus.map(async (entry) => ({ entry, level: await entry.load() })))).filter(({ level }) => level.cc2 === undefined);

/** The undo stack of the engine, read in place. */
function stackOf(engine: GameEngine): readonly unknown[] {
  return (engine as unknown as { undoStack: unknown[] }).undoStack;
}

function applyOp(engine: GameEngine, op: FuzzOp): void {
  switch (op.kind) {
    case 'tick':
      engine.tick();
      engine.flushPendingStepEnd();
      break;
    case 'move':
      engine.attemptPlayerMove(op.dir as Direction);
      break;
    case 'hold':
      engine.attemptPlayerMoveHeld(op.dirs as readonly Direction[]);
      break;
    case 'drop': {
      const held = engine.getHeldItems();
      if (held.length > 0) engine.dropItem(held[0]);
      break;
    }
    case 'swap':
      engine.swapPlayer();
      break;
    case 'cycle':
      engine.cycleInventory();
      break;
    default:
      break;
  }
}

function fresh(level: CompiledLevel, seed: number): GameEngine {
  const engine = new GameEngine();
  engine.loadLevel(level, seed);
  return engine;
}

function walk(level: CompiledLevel, seed: number, ops: readonly FuzzOp[]): GameEngine {
  const engine = fresh(level, seed);
  for (const op of ops) applyOp(engine, op);
  return engine;
}

/** Field of the digest that carries over by design when another level loads: the running total score of the engine. */
const CARRIED_FIELD = 'engine.totalScore';

function expectSameLoad(walked: GameEngine, reference: GameEngine, what: string, carriedFields: readonly string[] = []): void {
  const differing = differingFields(walked, reference, LOAD_KINDS).filter((name) => !carriedFields.includes(name));
  if (differing.length > 0) throw new Error(`${what}: digest differs in field(s) ${differing.join(', ')}`);
}

/** An input that pushed an undo snapshot owns the digest recorded just before it. */
interface Rung {
  digest: string;
  opIndex: number;
  op: string;
}

/** Plays the inputs on the engine and returns the rungs they pushed. */
function climb(engine: GameEngine, ops: readonly FuzzOp[]): Rung[] {
  const ladder: Rung[] = [];
  for (let i = 0; i < ops.length; i++) {
    const before = worldDigest(engine, LOAD_KINDS);
    const stack = stackOf(engine);
    const size = stack.length;
    const top = stack[size - 1];
    applyOp(engine, ops[i]);
    const after = stackOf(engine);
    if (after.length > size || (after.length === size && after[size - 1] !== top)) ladder.push({ digest: before, opIndex: i, op: describeOp(ops[i]) });
  }
  return ladder;
}

/** Fewest rungs the whole corpus must climb. */
const MIN_TOTAL_RUNGS = 1000;

describe('undo ladder and restart on the live world digest', () => {

  nativeLevels.forEach(({ entry, level }, index) => {
    const known = KNOWN_DEFECTS[entry.id];
    const run = known === undefined ? it : it.fails;
    run(`${entry.group}/${entry.id}${known === undefined ? '' : ` (known defect: ${known})`}`, () => {
      const seed = levelSeed(LADDER_SEED, level.id);
      const ops = generateOps(LADDER_SEED, level.id, WALK_CAPABILITIES, LADDER_OPS);
      const engine = fresh(level, seed);
      const loadDigest = worldDigest(engine, LOAD_KINDS);

      // An input that pushed an undo snapshot owns the digest recorded just before it.
      const ladder = climb(engine, ops);
      expect(stackOf(engine).length, 'the ladder follows the undo stack').toBe(ladder.length);

      if (engine.isLevelCompleted()) {
        // A won level refuses undo.
        expect(engine.canUndo()).toBe(false);
      } else {
        for (let step = ladder.length - 1; step >= 0; step--) {
          const rung = ladder[step];
          expect(engine.undo(), `undo of rung ${step} is accepted`).toBe(true);
          if (worldDigest(engine, LOAD_KINDS) !== rung.digest) {
            // Rebuild the state that stood before that input to name the field that differs.
            const expected = walk(level, seed, ops.slice(0, rung.opIndex));
            throw new Error(`undo of op ${rung.opIndex} (${rung.op}) differs in field(s) ${differingFields(engine, expected, LOAD_KINDS).join(', ')}`);
          }
        }
        if (ladder.length > 0 && ladder[0].opIndex === 0) expect(worldDigest(engine, LOAD_KINDS), 'ends at the load digest').toBe(loadDigest);
      }

      // Restart: the same level and seed on a walked engine must equal a fresh load.
      const walked = walk(level, seed, ops);
      walked.loadLevel(level, seed);
      expectSameLoad(walked, fresh(level, seed), 'restart of the same level');

      // Load of another level on a walked engine must equal a fresh load of it, but for the score a won level already banked.
      const otherLevel = nativeLevels[(index + 1) % nativeLevels.length].level;
      if (otherLevel.id !== level.id) {
        const otherSeed = levelSeed(LADDER_SEED, otherLevel.id);
        const walkedAgain = walk(level, seed, ops);
        walkedAgain.loadLevel(otherLevel, otherSeed);
        expectSameLoad(walkedAgain, fresh(otherLevel, otherSeed), `load of ${otherLevel.id} after ${entry.id}`, [CARRIED_FIELD]);
      }
    }, LEVEL_TIMEOUT_MS);
  });

  it('climbed many rungs over the corpus', () => {
    expect(nativeLevels.length).toBeGreaterThan(0);
    let totalRungs = 0;
    for (const { level } of nativeLevels) {
      totalRungs += climb(fresh(level, levelSeed(LADDER_SEED, level.id)), generateOps(LADDER_SEED, level.id, WALK_CAPABILITIES, LADDER_OPS)).length;
    }
    expect(totalRungs).toBeGreaterThan(MIN_TOTAL_RUNGS);
  }, LEVEL_TIMEOUT_MS);
});

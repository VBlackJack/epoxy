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

import { SeededRandom } from '../../core/Random';
import type { FuzzCapabilities, FuzzOp } from './fuzzAdapter';

/** Weights of the kinds of input group the walk draws. */
const WEIGHT_MOVE_AND_WAIT = 40;
const WEIGHT_RUN = 18;
const WEIGHT_WAIT = 14;
const WEIGHT_HOLD = 10;
const WEIGHT_DROP = 4;
const WEIGHT_SWAP = 4;
const WEIGHT_CYCLE = 4;
const WEIGHT_UNDO_BURST = 14;
/** Most ticks that follow a move (a step lasts four ticks, so the walk reaches every phase around that). */
const MAX_TICKS_AFTER_MOVE = 6;
/** Most ticks of a plain wait. */
const MAX_WAIT_TICKS = 12;
/** Longest straight run of a walk, in steps. */
const MAX_RUN_STEPS = 6;
/** Shortest straight run of a walk, in steps. */
const MIN_RUN_STEPS = 2;
/** Ticks between the steps of a run (one step of a normal walk). */
const RUN_STEP_TICKS = 4;
/** Longest undo burst. */
const MAX_UNDO_BURST = 4;

/** The seed of one level's walk: the fuzz seed and the level id together, so two levels never share a walk. */
export function levelSeed(seed: number | string, levelId: string): number {
  return SeededRandom.seedFromString(`${seed}:${levelId}`);
}

function ticks(count: number): FuzzOp[] {
  return Array.from({ length: count }, (): FuzzOp => ({ kind: 'tick' }));
}

/**
 * A walk of at least `steps` inputs, a pure function of the seed, the level id and the capabilities: moves followed by waits, runs in
 * one direction, plain waits, held pairs and drops where the engine has them, and bursts of undo.
 */
export function generateOps(seed: number | string, levelId: string, capabilities: FuzzCapabilities, steps: number): FuzzOp[] {
  const rng = new SeededRandom(levelSeed(seed, levelId));
  const dirs = capabilities.directions;
  const pickDir = (): string => dirs[rng.nextInt(0, dirs.length - 1)];
  const kinds: Array<[number, () => FuzzOp[]]> = [
    [WEIGHT_MOVE_AND_WAIT, () => [{ kind: 'move', dir: pickDir() }, ...ticks(rng.nextInt(0, MAX_TICKS_AFTER_MOVE))]],
    [
      WEIGHT_RUN,
      () => {
        const dir = pickDir();
        const out: FuzzOp[] = [];
        for (let i = rng.nextInt(MIN_RUN_STEPS, MAX_RUN_STEPS); i > 0; i--) out.push({ kind: 'move', dir }, ...ticks(RUN_STEP_TICKS));
        return out;
      }
    ],
    [WEIGHT_WAIT, () => ticks(rng.nextInt(1, MAX_WAIT_TICKS))]
  ];
  if (capabilities.hold) {
    kinds.push([
      WEIGHT_HOLD,
      () => {
        const first = pickDir();
        const second = pickDir();
        return [{ kind: 'hold', dirs: first === second ? [first] : [first, second] }, ...ticks(rng.nextInt(0, MAX_TICKS_AFTER_MOVE))];
      }
    ]);
  }
  if (capabilities.drop) kinds.push([WEIGHT_DROP, () => [{ kind: 'drop' }, ...ticks(rng.nextInt(0, MAX_TICKS_AFTER_MOVE))]]);
  if (capabilities.swap) kinds.push([WEIGHT_SWAP, () => [{ kind: 'swap' }, ...ticks(rng.nextInt(0, MAX_TICKS_AFTER_MOVE))]]);
  if (capabilities.cycle) kinds.push([WEIGHT_CYCLE, () => [{ kind: 'cycle' }, ...ticks(rng.nextInt(0, MAX_TICKS_AFTER_MOVE))]]);
  if (capabilities.undo) {
    kinds.push([WEIGHT_UNDO_BURST, () => Array.from({ length: rng.nextInt(1, MAX_UNDO_BURST) }, (): FuzzOp => ({ kind: 'undo' }))]);
  }
  const total = kinds.reduce((sum, [weight]) => sum + weight, 0);
  const ops: FuzzOp[] = [];
  while (ops.length < steps) {
    let roll = rng.nextInt(0, total - 1);
    for (const [weight, make] of kinds) {
      if (roll < weight) {
        ops.push(...make());
        break;
      }
      roll -= weight;
    }
  }
  return ops;
}

/** One op as short text, for failure messages and repro lists. */
export function describeOp(op: FuzzOp): string {
  switch (op.kind) {
    case 'move':
      return `move:${op.dir}`;
    case 'hold':
      return `hold:${op.dirs.join('+')}`;
    default:
      return op.kind;
  }
}

/** A list of ops as one line, runs of equal ops folded (`tick*4`). */
export function describeOps(ops: readonly FuzzOp[]): string {
  const parts: string[] = [];
  for (let i = 0; i < ops.length; ) {
    let j = i;
    while (j < ops.length && describeOp(ops[j]) === describeOp(ops[i])) j++;
    parts.push(j - i > 1 ? `${describeOp(ops[i])}*${j - i}` : describeOp(ops[i]));
    i = j;
  }
  return parts.join(' ');
}

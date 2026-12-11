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
 * The H part of the CC2 hidden state key (the sources a delayed sink reads) is read once per network. The cached read must give the
 * same part, byte for byte, as the scan it replaced.
 */

import { describe, expect, it } from 'vitest';

import { sourcesFeedingDelayedSinks } from './epoxyWorld';
import { buildSignalNetwork, DELAYED_GATE_KINDS, DELAYED_MEMORY_KINDS, type SignalNetwork, type SignalNodeKind } from './signalNetwork';

const NETWORK_COUNT = 40;
const STATES_PER_NETWORK = 8;
const MAX_SOURCES = 12;
const MAX_SINKS_PER_NETWORK = 8;
const MAX_OTHER_NODES = 14;
const SEED_MULTIPLIER = 1103515245;
const SEED_INCREMENT = 12345;
const SEED_MODULUS = 2147483648;
const FIRST_SEED = 7;
const NODE_KINDS: readonly SignalNodeKind[] = ['and', 'or', 'not', 'xor', 'nand', 'latch', 'dlatch', 'counter'];

/** A small deterministic generator, so a failure replays. */
function makeRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * SEED_MULTIPLIER + SEED_INCREMENT) % SEED_MODULUS;
    return state / SEED_MODULUS;
  };
}

/** The scan the cache replaced, kept here as the reference. */
function legacyFeedsDelayed(network: SignalNetwork, i: number): boolean {
  return network.nodes.some((node) => (DELAYED_GATE_KINDS.has(node.kind) || DELAYED_MEMORY_KINDS.has(node.kind)) && node.wires.some((wire) => wire.from === i));
}

/** A random acyclic network: sources first, then gates and sinks wired to nodes of a lower cell. */
function randomNetwork(random: () => number): SignalNetwork {
  const sourceCount = 1 + Math.floor(random() * MAX_SOURCES);
  const otherCount = 1 + Math.floor(random() * MAX_OTHER_NODES);
  const sinkCount = 1 + Math.floor(random() * MAX_SINKS_PER_NETWORK);
  const nodes: Array<{ cell: number; kind: SignalNodeKind }> = [];
  for (let cell = 0; cell < sourceCount; cell++) nodes.push({ cell, kind: 'source' });
  for (let k = 0; k < otherCount; k++) nodes.push({ cell: sourceCount + k, kind: NODE_KINDS[Math.floor(random() * NODE_KINDS.length)] });
  for (let k = 0; k < sinkCount; k++) nodes.push({ cell: sourceCount + otherCount + k, kind: 'sink' });
  const links: Array<{ from: number; to: number }> = [];
  for (let to = sourceCount; to < nodes.length; to++) {
    const wireCount = 1 + Math.floor(random() * 2);
    for (let w = 0; w < wireCount; w++) links.push({ from: Math.floor(random() * to), to });
  }
  return buildSignalNetwork(nodes, links, { gateDelay: true });
}

describe('cc2HiddenStateKey H part: sources feeding a delayed sink', () => {
  it('gives the part the per-source scan gave, over random networks and wired states', () => {
    const random = makeRandom(FIRST_SEED);
    for (let n = 0; n < NETWORK_COUNT; n++) {
      const network = randomNetwork(random);
      const feeding = sourcesFeedingDelayedSinks(network);
      for (let s = 0; s < STATES_PER_NETWORK; s++) {
        const levels = network.nodes.map(() => random() < 0.5);
        const bits = (keep: (i: number) => boolean): string => network.sourceIndexes.filter(keep).map((i) => (levels[i] ? '1' : '0')).join('');
        expect(bits((i) => feeding.has(i))).toBe(bits((i) => legacyFeedsDelayed(network, i)));
      }
    }
  });

  it('reads a network once: the second call returns the same set', () => {
    const network = randomNetwork(makeRandom(FIRST_SEED));
    expect(sourcesFeedingDelayedSinks(network)).toBe(sourcesFeedingDelayedSinks(network));
  });
});

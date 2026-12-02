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

import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));

import { GENERATOR_VERSION, GeneratedLevel, ProceduralGenerator } from '../core/ProceduralGenerator';
import { loadTestConfigs } from '../test/loadTestConfigs';

/**
 * Determinism fingerprint: players keep endless seeds and saved runs, so a
 * (seed, level) pair must keep producing the very same level. The hashes were
 * recorded from the generator as it stood before the endless performance and
 * resilience work; a change here means existing runs no longer replay.
 *
 * The hashes cover the level id, which embeds GENERATOR_VERSION. They were last
 * refreshed for RECORDED_GENERATOR_VERSION (1), when the version joined the id
 * (the level content apart from the id was verified unchanged at that point).
 */
const SUITE_TIMEOUT_MS = 120000;
const RECORDED_GENERATOR_VERSION = 1;
const BUMP_MESSAGE =
  'Generator output changed: bump GENERATOR_VERSION in ProceduralGenerator.ts, then refresh these hashes and RECORDED_GENERATOR_VERSION.';

interface Case {
  seed: number;
  level: number;
  hash: string;
}

const ENDLESS_CASES: Case[] = [
  { seed: 1, level: 1, hash: '1fdc007d32c2e3' },
  { seed: 1, level: 2, hash: '8f52d940809c6' },
  { seed: 1, level: 7, hash: '1905ffdb7695b9' },
  { seed: 1, level: 25, hash: '1e82f5b296c192' },
  { seed: 42, level: 1, hash: '1d3b6b561f4767' },
  { seed: 42, level: 2, hash: '1ad7172582462b' },
  { seed: 42, level: 7, hash: 'b2dc2cb10a45a' },
  { seed: 987654321, level: 1, hash: '115a0c02cdee67' },
  { seed: 987654321, level: 2, hash: '18222a341945d9' },
  { seed: 987654321, level: 7, hash: '91afac1296fc' }
];

const PACK_CASES: Case[] = [
  { seed: 5, level: 3, hash: '844f61f051f96' },
  { seed: 5, level: 12, hash: '1cf253fb4126cb' }
];

/** 53-bit string hash (cyrb53), enough to tell two serialized levels apart. */
function hashText(text: string): string {
  const SEED_A = 0xdeadbeef;
  const SEED_B = 0x41c6ce57;
  let h1 = SEED_A;
  let h2 = SEED_B;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

function fingerprint(generated: GeneratedLevel): string {
  const { level, solution, motifs, pieceMotifs, layout, hubShape, score, attempts } = generated;
  const payload = JSON.stringify({ level, solution, motifs, pieceMotifs, layout, hubShape, score, attempts });
  return hashText(payload);
}

describe('endless and pack determinism fingerprint', () => {
  beforeAll(() => {
    loadTestConfigs();
  });

  it(
    'endless levels keep their recorded fingerprint',
    () => {
      const actual = ENDLESS_CASES.map((c) => ({ ...c, hash: fingerprint(ProceduralGenerator.generateEndlessLevel(c.level, c.seed)) }));
      expect(actual, BUMP_MESSAGE).toEqual(ENDLESS_CASES);
    },
    SUITE_TIMEOUT_MS
  );

  it(
    'pack levels built the way the editor does keep their recorded fingerprint',
    () => {
      const actual = PACK_CASES.map((c) => ({ ...c, hash: fingerprint(ProceduralGenerator.generateDetailed(c.level, c.seed)) }));
      expect(actual, BUMP_MESSAGE).toEqual(PACK_CASES);
    },
    SUITE_TIMEOUT_MS
  );

  it('recorded hashes belong to the current GENERATOR_VERSION', () => {
    expect(
      GENERATOR_VERSION,
      'GENERATOR_VERSION was bumped: refresh the recorded hashes above and set RECORDED_GENERATOR_VERSION to match.'
    ).toBe(RECORDED_GENERATOR_VERSION);
  });
});

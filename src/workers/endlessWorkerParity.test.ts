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

import { describe, expect, it, vi } from 'vitest';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { captureConfigBundle } from '../config/configBundle';
import { ProceduralGenerator } from '../core/ProceduralGenerator';
import { loadTestConfigs } from '../test/loadTestConfigs';

/** Fixed (seed, level number) pairs; the level number drives the endless difficulty curve. */
const CASES: ReadonlyArray<{ seed: number; levelNumber: number }> = [
  { seed: 1, levelNumber: 1 },
  { seed: 987654, levelNumber: 8 },
  { seed: 31337, levelNumber: 25 },
  { seed: 2024, levelNumber: 40 }
];

describe('endless generation parity between the worker and the main thread', () => {
  it('generates the same levels from a structured-cloned bundle in a fresh module graph', async () => {
    // Main thread path: the full registry loaded as the page does.
    loadTestConfigs();
    const bundle = captureConfigBundle();
    const mainLevels = CASES.map(
      ({ seed, levelNumber }) => ProceduralGenerator.generateEndlessLevel(levelNumber, seed).level
    );

    // Worker path: the bundle crosses postMessage (structured clone) into a fresh module graph,
    // then is applied the way generator.worker.ts does (ConfigRegistry.applyConfigs).
    const cloned = structuredClone(bundle);
    vi.resetModules();
    const freshRegistry = await import('../config/ConfigRegistry');
    const freshGenerator = await import('../core/ProceduralGenerator');
    expect(freshRegistry.ConfigRegistry).not.toBe(ConfigRegistry);
    freshRegistry.ConfigRegistry.applyConfigs(cloned);
    const workerLevels = CASES.map(({ seed, levelNumber }) =>
      // The worker posts the level back, so compare the structured clone of it.
      structuredClone(freshGenerator.ProceduralGenerator.generateEndlessLevel(levelNumber, seed).level)
    );

    CASES.forEach((c, i) => {
      expect(workerLevels[i], `seed ${c.seed} level ${c.levelNumber}`).toEqual(mainLevels[i]);
    });
  }, 120000);
});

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

vi.mock('../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn(), playStep: vi.fn() }
}));

import { ConfigRegistry } from '../config/ConfigRegistry';
import { isCompiledLevelShape } from '../config/ConfigValidation';
import { SIGNAL_LINKS_PER_CELL_MAX } from '../core/coreConstants';
import type { CompiledLevel, SignalLink } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { makeLevel } from '../test/packFixtures';
import { parsePackJson, serializePack } from './packJson';

const SIDE = 32;
const SOURCE_TILE = 'laser_receiver_red';
const SINK_TILE = 'hold_door_red_closed';
/** Links of the densest known community CC2 level (CC2LP1 level 141) on a 32x32 grid. */
const DENSE_LINKS = 5748;

/**
 * A 32x32 level whose rows alternate between sources and sinks, wired with `count` distinct source to sink links, each one
 * pointing at a real tile so that normalizing keeps it.
 */
function wiredLevel(id: string, count: number): CompiledLevel {
  const base = makeLevel(id);
  const terrain = Array.from({ length: SIDE }, (_, y) =>
    Array.from({ length: SIDE }, () => (y === 0 ? 'floor' : y % 2 === 1 ? SOURCE_TILE : SINK_TILE))
  );
  const sources: Array<{ x: number; y: number }> = [];
  const sinks: Array<{ x: number; y: number }> = [];
  for (let y = 1; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) (y % 2 === 1 ? sources : sinks).push({ x, y });
  }
  const links: SignalLink[] = [];
  for (const from of sources) {
    for (const to of sinks) {
      if (links.length === count) break;
      links.push({ fromX: from.x, fromY: from.y, toX: to.x, toY: to.y });
    }
  }
  return { ...base, terrain, signalLinks: links };
}

function parse(level: CompiledLevel) {
  const text = serializePack('Wired', [level]);
  return parsePackJson(text, ConfigRegistry.getLevelSizeBounds(), new Set(), () => 7000, undefined, ConfigRegistry.getLevelTextLimits());
}

describe('signal link cap on import', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  const cells = SIDE * SIDE;
  const cap = cells * SIGNAL_LINKS_PER_CELL_MAX;

  it('keeps a level at exactly the per-cell cap through the strict shape check and the pack parser', () => {
    expect(cap).toBeGreaterThanOrEqual(DENSE_LINKS);
    const level = wiredLevel('at_cap', cap);
    expect(level.signalLinks).toHaveLength(cap);
    expect(isCompiledLevelShape(level, ConfigRegistry.getLevelSizeBounds(), true)).toBe(true);
    const result = parse(level);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.levels).toHaveLength(1);
      expect(result.levels[0].signalLinks).toHaveLength(cap);
    }
  });

  it('drops a level one link over the cap', () => {
    const level = wiredLevel('over_cap', cap + 1);
    expect(level.signalLinks).toHaveLength(cap + 1);
    expect(isCompiledLevelShape(level, ConfigRegistry.getLevelSizeBounds(), true)).toBe(false);
    expect(parse(level)).toEqual({ ok: false, error: 'no_levels' });
  });

  it('keeps a 32x32 level of 5748 links, the densest known community CC2 level', () => {
    const level = wiredLevel('dense', DENSE_LINKS);
    expect(level.signalLinks).toHaveLength(DENSE_LINKS);
    const result = parse(level);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.levels).toHaveLength(1);
      expect(result.levels[0].signalLinks).toHaveLength(DENSE_LINKS);
    }
  });
});

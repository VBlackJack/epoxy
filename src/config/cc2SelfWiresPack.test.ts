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
 * The counter self wires of a CC2 record (Cc2LevelData.selfWires, CC2 rules 77) through a pack file and the stored-level sanitizer. The
 * levels are built by hand with the same record shape the importer writes. The field never changes the pack format version: a level
 * whose counter is fed on its second input already names a port, which needs format 13, and an older build that drops the field only
 * loses the wire it did not play before.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { ConfigRegistry } from './ConfigRegistry';
import { sanitizeStoredLevels } from './ConfigValidation';
import { parsePackJson, serializePack } from '../packs/packJson';
import { ROOM_ROW, ROOM_SIZE, room } from '../test/cc2Room';
import { loadTestConfigs } from '../test/loadTestConfigs';
import type { Cc2LevelData, Cc2SelfWire, CompiledLevel } from '../core/types';

const PLATE_X = 3;
const COUNTER_X = 5;
const SELF_WIRES: Cc2SelfWire[] = [{ cell: ROOM_ROW * ROOM_SIZE + COUNTER_X, port: 'out0>in1' }];
const RECORD: Cc2LevelData = { v: 1, sha256: 'ab'.repeat(32), file: 'cnt.c2m', order: 1, gridHash: 'x', coverage: { verdict: 'exact', lost: [], approx: [] } };
/** The pack format a CC2 counter tile already needs (its id belongs to a later id set than the ports of format 13). */
const PACK_VERSION_COUNTER = 18;

/** A counter fed on its count-up input (no port) by a plate, wired to its own count-down input. */
function counterLevel(port?: string): CompiledLevel {
  const level = room({ mode: 'cc2', terrain: { [`${PLATE_X},${ROOM_ROW}`]: 'signal_plate', [`${COUNTER_X},${ROOM_ROW}`]: 'signal_counter_9_cc2' } });
  level.signalLinks = [{ fromX: PLATE_X, fromY: ROOM_ROW, toX: COUNTER_X, toY: ROOM_ROW, ...(port === undefined ? {} : { port }) }];
  level.cc2 = { ...RECORD, selfWires: SELF_WIRES.map((wire) => ({ ...wire })) };
  return level;
}

const versionOf = (level: CompiledLevel): number => (JSON.parse(serializePack('Counters', [level])) as { version: number }).version;

describe('cc2.selfWires through a pack file', () => {
  beforeEach(() => loadTestConfigs());

  it('survives an export and a re-import', () => {
    const written = serializePack('Counters', [counterLevel()]);
    const read = parsePackJson(written, ConfigRegistry.getLevelSizeBounds(), new Set<string>(), () => 0);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.levels).toHaveLength(1);
    expect(read.levels[0].cc2?.selfWires).toEqual(SELF_WIRES);
    expect(read.levels[0].signalLinks).toEqual(counterLevel().signalLinks);
  });

  it('drops a malformed list on import and keeps the record', () => {
    const level = counterLevel();
    const written = serializePack('Counters', [{ ...level, cc2: { ...level.cc2, selfWires: [{ cell: 2, port: 'in1' }] } } as CompiledLevel]);
    const read = parsePackJson(written, ConfigRegistry.getLevelSizeBounds(), new Set<string>(), () => 0);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.levels[0].cc2).toBeDefined();
    expect(read.levels[0].cc2?.selfWires).toBeUndefined();
    expect(read.levels[0].cc2?.sha256).toBe(RECORD.sha256);
  });

  it('survives the stored-level sanitizer, and drops a malformed list alone', () => {
    const bounds = ConfigRegistry.getLevelSizeBounds();
    const [kept] = sanitizeStoredLevels([counterLevel()], bounds);
    expect(kept.cc2?.selfWires).toEqual(SELF_WIRES);
    for (const bad of [[], [{ cell: 7, port: 'out0>in1' }, { cell: 7, port: 'out0>in1' }], [{ cell: -1, port: 'out0>in1' }], 'x']) {
      const broken = { ...counterLevel(), cc2: { ...counterLevel().cc2, selfLinks: [4], selfWires: bad } } as unknown as CompiledLevel;
      const [cleaned] = sanitizeStoredLevels([broken], bounds);
      expect(cleaned.cc2, JSON.stringify(bad)).toBeDefined();
      expect(cleaned.cc2?.selfWires, JSON.stringify(bad)).toBeUndefined();
      expect(cleaned.cc2?.selfLinks, JSON.stringify(bad)).toEqual([4]);
    }
  });

  it('does not change the pack format version: a level with a counter already needs the format of the counter tile', () => {
    const without = counterLevel('in1');
    delete (without.cc2 as Cc2LevelData).selfWires;
    expect(versionOf(counterLevel('in1'))).toBe(versionOf(without));
    expect(versionOf(counterLevel('in1'))).toBe(PACK_VERSION_COUNTER);
    const bare = counterLevel();
    delete (bare.cc2 as Cc2LevelData).selfWires;
    expect(versionOf(counterLevel())).toBe(versionOf(bare));
    expect(versionOf(counterLevel())).toBe(PACK_VERSION_COUNTER);
  });
});

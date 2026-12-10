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
 * A CC2 level with a counter wired to its own input, opened and saved through the editor document path. The editor holds no cc2 record:
 * the document carries the map layers (the signal links among them) and nothing else, so saving drops the whole record, the counter self
 * wires with it, and the level stays valid with every other link. This is the behaviour the editor already had for any imported level; the
 * new field changes nothing there.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { ROOM_ROW, ROOM_SIZE, room } from '../test/cc2Room';
import { loadTestConfigs } from '../test/loadTestConfigs';
import type { CompiledLevel, SignalLink } from '../core/types';
import { documentFromLevel, levelFromDocument } from './editorLevelIo';

const PLATE_X = 3;
const COUNTER_X = 5;
const SINK_X = 8;
const link = (fromX: number, toX: number, port?: string): SignalLink => ({ fromX, fromY: ROOM_ROW, toX, toY: ROOM_ROW, ...(port === undefined ? {} : { port }) });
const LINKS: SignalLink[] = [link(PLATE_X, COUNTER_X, 'in1'), link(COUNTER_X, SINK_X, 'out0')];
const CONTEXT = { id: 'saved', number: 1, password: 'TEST', fallbackTitle: 'Saved' };

function counterLevel(): CompiledLevel {
  const level = room({
    mode: 'cc2',
    terrain: { [`${PLATE_X},${ROOM_ROW}`]: 'signal_plate', [`${COUNTER_X},${ROOM_ROW}`]: 'signal_counter_9_cc2', [`${SINK_X},${ROOM_ROW}`]: 'hold_door_red_closed' }
  });
  level.signalLinks = LINKS.map((entry) => ({ ...entry }));
  level.cc2 = { ...(level.cc2 as NonNullable<CompiledLevel['cc2']>), selfWires: [{ cell: ROOM_ROW * ROOM_SIZE + COUNTER_X, port: 'out0>in1' }] };
  return level;
}

describe('a CC2 counter level with a self wire through the editor document', () => {
  beforeEach(() => loadTestConfigs());

  it('keeps every other signal link when it is opened and saved', () => {
    const saved = levelFromDocument(documentFromLevel(counterLevel(), { title: 'Counter', hint: '' }), CONTEXT);
    expect(saved.signalLinks).toEqual(LINKS);
  });

  it('drops the self wire with the cc2 record and leaves a valid level', () => {
    const doc = documentFromLevel(counterLevel(), { title: 'Counter', hint: '' });
    expect('cc2' in doc).toBe(false);
    const saved = levelFromDocument(doc, CONTEXT);
    expect(saved.cc2).toBeUndefined();
    expect(JSON.stringify(saved)).not.toContain('selfWires');
    expect(saved.terrain[ROOM_ROW][COUNTER_X]).toBe('signal_counter_9_cc2');
  });
});

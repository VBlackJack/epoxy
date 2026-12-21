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

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { device, room, withMob } from '../cc3d/cc3dEvidenceRig';
import { cc3dLevel } from '../cc3d/cc3dTestMaps';
import { convertCc3dLevel } from '../cc3d/cc3dToEpoxy';
import { GameEngine } from '../GameEngine';
import type { CompiledLevel, Direction } from '../types';

/**
 * A bot on a clone machine of a converted CC3D level faces the way of the machine at load. The converter writes that way into
 * a new conversion; a conversion stored in a pack before it did is never converted again, so the load repairs it from the clone link.
 */

beforeEach(() => {
  loadTestConfigs();
});

const MACHINE_DIR: Direction = 'E';
const FILE_DIR: Direction = 'N';
const TEMPLATE_CELL = { x: 3, y: 1 };
const BOT_KINDS = ['bot_static', 'bot_cw', 'bot_ccw', 'bot_multi'] as const;
const TURRET_TYPE_PREFIX = 'turret_';

function convert(kind: (typeof BOT_KINDS)[number]): CompiledLevel {
  const source = cc3dLevel(room('@xM..', '.....'), {
    glyphs: { x: device('clone_switch'), M: withMob(device('clone_machine', { dir: MACHINE_DIR }), { kind, dir: FILE_DIR }) }
  });
  return convertCc3dLevel(source).level;
}

function templateFacing(level: CompiledLevel): Direction | undefined {
  const engine = new GameEngine();
  engine.loadLevel(level);
  const template = engine.getEntities().find((e) => e.type.startsWith(TURRET_TYPE_PREFIX) && e.x === TEMPLATE_CELL.x && e.y === TEMPLATE_CELL.y);
  return template?.facing;
}

describe('the template of a clone machine at load', () => {
  it.each(BOT_KINDS)('%s: a new conversion faces the way of the machine', (kind) => {
    expect(templateFacing(convert(kind))).toBe(MACHINE_DIR);
  });

  it.each(BOT_KINDS)('%s: a conversion stored with the way of the file is repaired at load from the clone link', (kind) => {
    const level = convert(kind);
    expect(level.cloneLinks).toHaveLength(1);
    expect(level.cloneLinks[0].templateDir).toBe(MACHINE_DIR);
    // The way the old converter wrote: the file way, plus the quarter turn of a rotating bot.
    const at = (l: CompiledLevel): CompiledLevel['entities'][number] | undefined => l.entities.find((e) => e.x === TEMPLATE_CELL.x && e.y === TEMPLATE_CELL.y);
    const oldDir: Direction = kind === 'bot_cw' ? 'E' : kind === 'bot_ccw' ? 'W' : FILE_DIR;
    const stored: CompiledLevel = { ...level, entities: level.entities.map((e) => (e === at(level) ? { ...e, dir: oldDir } : e)) };
    expect(at(stored)?.dir).toBe(oldDir);
    expect(at(stored)?.dir).not.toBe(at(level)?.dir);
    expect(templateFacing(stored)).toBe(MACHINE_DIR);
  });
});

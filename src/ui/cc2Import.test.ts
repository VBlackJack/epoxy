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

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { PACK_JSON_VERSION_V12 } from '../config/constants';
import { c2mFileBytes, makeMap, modTile, player, put } from '../formats/cc2TestMaps';
import { parseC2gScript } from '../formats/C2gScript';
import { serializePack } from '../packs/packJson';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { classifyImportSelection } from './cc3dImport';
import {
  compareNaturalPaths,
  dropImportJunk,
  folderNameOf,
  importCc2Selection,
  importPathOf,
  isImportJunkPath,
  orderCc2Maps,
  summarizeCc2Import
} from './cc2Import';
import type { Cc2ImportFile } from './cc2Import';

const MAX_BYTES = 1 << 20;
/** A no-sign over a wall has no Epoxy equivalent, so a level that holds one keeps the cell and loses the key. */
/** A logic gate with a mode the importer does not know: it keeps a placeholder and loses the key. */
const UNKNOWN_GATE_CODE = 0x5c;
const UNKNOWN_GATE_MODE = 0x44;
const PURPLE_WALL = 0x73;
const FORMAT = (bytes: number): string => String(bytes);

/** A selected file backed by bytes, with the path a folder pick would give it. */
function fileOf(path: string, bytes: Uint8Array): Cc2ImportFile {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return {
    name,
    size: bytes.length,
    webkitRelativePath: path.includes('/') ? path : '',
    arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer
  };
}

function scriptFile(path: string, text: string): Cc2ImportFile {
  return fileOf(path, new TextEncoder().encode(text));
}

/** A level whose title tells which file it came from. */
function levelFile(path: string, title: string, broken = false): Cc2ImportFile {
  const map = makeMap(4, 3, [player(1, 1), ...(broken ? [put(2, 1, modTile(UNKNOWN_GATE_CODE, UNKNOWN_GATE_MODE))] : [])]);
  return fileOf(path, c2mFileBytes(map, title));
}

beforeAll(() => {
  loadTestConfigs();
});

describe('classifying a CC2 selection', () => {
  it('imports levels and game scripts together as one pack', () => {
    expect(classifyImportSelection(['a.c2m'])).toBe('cc2');
    expect(classifyImportSelection(['a.C2M', 'b.c2m', 'game.C2G'])).toBe('cc2');
  });

  it('refuses a mix with another format', () => {
    expect(classifyImportSelection(['a.c2m', 'b.dat'])).toBe('mixed');
    expect(classifyImportSelection(['a.c2m', 'b.xml'])).toBe('mixed');
  });

  it('leaves the other formats as they were', () => {
    expect(classifyImportSelection(['a.xml'])).toBe('cc3d');
    expect(classifyImportSelection(['a.dat'])).toBe('single');
  });
});

describe('macOS companion files', () => {
  it('recognises AppleDouble files and the __MACOSX folder', () => {
    expect(isImportJunkPath('pack/._lesson.c2m')).toBe(true);
    expect(isImportJunkPath('__MACOSX/pack/lesson.c2m')).toBe(true);
    expect(isImportJunkPath('pack\\__macosx\\lesson.c2m')).toBe(true);
    expect(isImportJunkPath('pack/lesson.c2m')).toBe(false);
    expect(isImportJunkPath('._x.c2m')).toBe(true);
  });

  it('drops them from a selection and keeps the real files', () => {
    const kept = dropImportJunk([levelFile('p/a.c2m', 'A'), levelFile('p/._a.c2m', 'junk'), levelFile('__MACOSX/p/a.c2m', 'junk')]);
    expect(kept.map(importPathOf)).toEqual(['p/a.c2m']);
  });
});

describe('ordering through the game script', () => {
  const script = (lines: string[]) => ({ path: 'game/g.c2g', script: parseC2gScript(lines.join('\r\n')) });

  it('follows the script, matching case-insensitively through backslashes and folders', () => {
    const order = orderCc2Maps(
      ['game/1-20/Lesson_2.c2m', 'game/1-20/lesson_1.c2m'],
      [script(['game "Mine"', 'map "1-20\\LESSON_1.C2M"', 'music "+Track02" map "1-20\\lesson_2.c2m"'])]
    );
    expect(order.ordered.map((m) => m.path)).toEqual(['game/1-20/lesson_1.c2m', 'game/1-20/Lesson_2.c2m']);
    expect(order.ordered[1].music).toBe('+Track02');
    expect(order.gameName).toBe('Mine');
    expect(order.appended).toBe(0);
  });

  it('falls back to a unique base name when the folders differ', () => {
    const order = orderCc2Maps(['x/one.c2m', 'x/two.c2m'], [script(['map "levels\\two.c2m"', 'map "levels\\one.c2m"'])]);
    expect(order.ordered.map((m) => m.path)).toEqual(['x/two.c2m', 'x/one.c2m']);
  });

  it('does not guess between two files with the same base name', () => {
    const order = orderCc2Maps(['a/one.c2m', 'b/one.c2m'], [script(['map "one.c2m"'])]);
    expect(order.scripted).toBe(false);
    expect(order.ordered.map((m) => m.path)).toEqual(['a/one.c2m', 'b/one.c2m']);
  });

  it('uses the script that places the most maps, and appends the maps it does not list', () => {
    const small = { path: 'game/a.c2g', script: parseC2gScript('game "Small"\nmap "one.c2m"') };
    const large = { path: 'game/b.c2g', script: parseC2gScript('game "Large"\nmap "three.c2m"\nmap "one.c2m"') };
    const order = orderCc2Maps(['game/one.c2m', 'game/three.c2m', 'game/two.c2m'], [small, large]);
    expect(order.gameName).toBe('Large');
    expect(order.ordered.map((m) => m.path)).toEqual(['game/three.c2m', 'game/one.c2m', 'game/two.c2m']);
    expect(order.appended).toBe(1);
  });

  it('puts the maps in natural path order without a script', () => {
    const order = orderCc2Maps(['p/level10.c2m', 'p/Level2.c2m', 'p/level1.c2m'], []);
    expect(order.ordered.map((m) => m.path)).toEqual(['p/level1.c2m', 'p/Level2.c2m', 'p/level10.c2m']);
    expect(order.gameName).toBeNull();
    expect(compareNaturalPaths('a2', 'a10')).toBeLessThan(0);
  });
});

describe('building the pack', () => {
  it('converts the levels in script order and names the pack after the game', async () => {
    const result = await importCc2Selection(
      [
        scriptFile('Game/main.c2g', 'game "My Steam Game"\nmap "b.c2m"\nmap "a.c2m"\n'),
        levelFile('Game/a.c2m', 'Alpha'),
        levelFile('Game/b.c2m', 'Bravo', true),
        levelFile('Game/._b.c2m', 'junk'),
        levelFile('Game/c.c2m', 'Charlie')
      ],
      MAX_BYTES,
      FORMAT
    );
    expect(result.packName).toBe('My Steam Game');
    expect(result.levels.map((l) => l.customTitle)).toEqual(['Bravo', 'Alpha', 'Charlie']);
    expect(result.levels.map((l) => l.number)).toEqual([1, 2, 3]);
    expect(result.levels.map((l) => l.cc2?.file)).toEqual(['b.c2m', 'a.c2m', 'c.c2m']);
    expect(result.summary).toMatchObject({ levelCount: 3, exact: 2, lost: 1, skipped: 0, appended: 1 });
    expect(result.summary.lostKeys).toEqual(['unknown']);
    expect(result.sources).toHaveLength(3);
  });

  it('plays a purple wall level as exact now that Epoxy has the tile', async () => {
    const map = makeMap(4, 3, [player(1, 1), put(2, 1, { code: PURPLE_WALL })]);
    const result = await importCc2Selection([fileOf('a.c2m', c2mFileBytes(map, 'Purple'))], MAX_BYTES, FORMAT);
    expect(result.summary).toMatchObject({ levelCount: 1, exact: 1, lost: 0 });
    expect(result.levels[0].terrain[1][2]).toBe('purple_wall');
  });

  it('writes the pack in format 12 when a reserved id is present, and carries no raw bytes by default', async () => {
    const result = await importCc2Selection([levelFile('a.c2m', 'Lost', true)], MAX_BYTES, FORMAT);
    // No decodable code keeps a reserved id any more but the placeholder of a cell past an undecodable code.
    result.levels[0].terrain[0][0] = 'cc2_unknown';
    const text = serializePack('Pack', result.levels);
    expect(JSON.parse(text).version).toBe(PACK_JSON_VERSION_V12);
    expect(text).not.toContain('cc2Sources');
  });

  it('skips files that cannot be read and reports the first failure', async () => {
    const result = await importCc2Selection(
      [levelFile('p/a.c2m', 'Alpha'), fileOf('p/b.c2m', new Uint8Array([1, 2, 3])), levelFile('p/c.c2m', 'Charlie')],
      MAX_BYTES,
      FORMAT
    );
    expect(result.levels).toHaveLength(2);
    expect(result.summary.skipped).toBe(1);
    expect(result.firstError?.key).toBe('cc2.import.error.unreadable');
  });

  it('refuses a file over the size limit before reading it', async () => {
    const big = { ...levelFile('p/a.c2m', 'Big'), size: MAX_BYTES + 1 };
    const result = await importCc2Selection([big], MAX_BYTES, FORMAT);
    expect(result.levels).toHaveLength(0);
    expect(result.summary).toMatchObject({ skipped: 0, tooLarge: 1 });
    expect(result.firstError).toEqual({ key: 'app.packs.import_too_large.label', params: { max: String(MAX_BYTES) } });
  });

  it('names a pack made without a script from its folder', () => {
    expect(folderNameOf([levelFile('My Levels/a.c2m', 'A')])).toBe('My Levels');
    expect(folderNameOf([fileOf('a.c2m', new Uint8Array(0))])).toBeNull();
  });

  it('summarises counts, warnings and lost mechanics', () => {
    const summary = summarizeCc2Import(
      [
        { file: 'a', title: 'a', verdict: 'exact', exact: [], approx: [], lost: [], warnings: ['w'] },
        { file: 'b', title: 'b', verdict: 'lost', exact: [], approx: [], lost: [{ key: 'rover', reason: '' }], warnings: [] }
      ],
      2,
      1
    );
    expect(summary).toEqual({
      levelCount: 2,
      exact: 1,
      approx: 0,
      lost: 1,
      skipped: 2,
      tooLarge: 0,
      appended: 1,
      warningCount: 1,
      lostKeys: ['rover']
    });
  });
});

const LANE_DIR = new URL('../core/epoxy/__fixtures__/cc2-lanes/', import.meta.url);
const LANE_WITH_SIZE = 'w28_lbo_dirt_block.c2m';
const VALID_LANE = 'w20_cnt_mid.c2m';
/** Offsets of the width and the height in the packed map section of the w28 lane (a literal run, so patchable in place). */
const LANE_WIDTH_BYTE = 90;
const LANE_HEIGHT_BYTE = 91;
/** The size the lane with a known map size is expected to import at. */
const LANE_WIDTH = 14;
const LANE_HEIGHT = 10;
const BOUNDS = { minSize: 1, maxSize: 128 };
const OVERSIZE_SIDE = 200;

function laneFile(name: string, patch: Record<number, number> = {}): Cc2ImportFile {
  const bytes = new Uint8Array(readFileSync(fileURLToPath(new URL(name, LANE_DIR))));
  for (const [at, value] of Object.entries(patch)) bytes[Number(at)] = value;
  return fileOf(name, bytes);
}

describe('the source game of an import', () => {
  it('marks the levels of the CC1 Steam game script', async () => {
    const result = await importCc2Selection(
      [scriptFile('Game/main.c2g', 'game "Chips Challenge"\nmap "a.c2m"\n'), levelFile('Game/a.c2m', 'Alpha')],
      MAX_BYTES,
      FORMAT
    );
    expect(result.levels.map((l) => l.cc2?.sourceGame)).toEqual(['cc1']);
  });

  it('leaves the CC2 game and a folder without a script unmarked', async () => {
    const cc2Game = await importCc2Selection(
      [scriptFile('Game/main.c2g', 'game "Chips Challenge 2"\nmap "a.c2m"\n'), levelFile('Game/a.c2m', 'Alpha')],
      MAX_BYTES,
      FORMAT
    );
    expect(cc2Game.levels[0].cc2).toBeDefined();
    expect(cc2Game.levels[0].cc2?.sourceGame).toBeUndefined();
    const noScript = await importCc2Selection([levelFile('Game/a.c2m', 'Alpha')], MAX_BYTES, FORMAT);
    expect(noScript.levels[0].cc2?.sourceGame).toBeUndefined();
  });
});

describe('a map with an empty or out-of-bounds side', () => {
  it('reads the width and height of the lane at the patched bytes', async () => {
    const level = (await importCc2Selection([laneFile(LANE_WITH_SIZE)], MAX_BYTES, FORMAT)).levels[0];
    expect(level.terrain[0].length).toBe(LANE_WIDTH);
    expect(level.terrain.length).toBe(LANE_HEIGHT);
  });

  it('skips a map of height 0 and imports the valid one', async () => {
    const result = await importCc2Selection([laneFile(LANE_WITH_SIZE, { [LANE_HEIGHT_BYTE]: 0 }), laneFile(VALID_LANE)], MAX_BYTES, FORMAT);
    expect(result.summary.levelCount).toBe(1);
    expect(result.summary.skipped).toBe(1);
    expect(result.firstError?.key).toBe('cc2.import.error.unreadable');
  });

  it('skips a map of width 0', async () => {
    const result = await importCc2Selection([laneFile(LANE_WITH_SIZE, { [LANE_WIDTH_BYTE]: 0 }), laneFile(VALID_LANE)], MAX_BYTES, FORMAT);
    expect(result.summary.levelCount).toBe(1);
    expect(result.summary.skipped).toBe(1);
    expect(result.firstError?.key).toBe('cc2.import.error.unreadable');
  });

  it('skips a map with a side over the bounds when bounds are passed, and keeps it without bounds', async () => {
    const wide = fileOf('wide.c2m', c2mFileBytes(makeMap(OVERSIZE_SIDE, 3, [player(0, 0)]), 'wide'));
    const bounded = await importCc2Selection([wide, laneFile(VALID_LANE)], MAX_BYTES, FORMAT, BOUNDS);
    expect(bounded.summary.levelCount).toBe(1);
    expect(bounded.summary.skipped).toBe(1);
    expect(bounded.firstError?.key).toBe('cc2.import.error.unreadable');
    const free = await importCc2Selection([wide], MAX_BYTES, FORMAT);
    expect(free.summary.levelCount).toBe(1);
  });
});

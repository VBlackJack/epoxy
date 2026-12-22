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
 * The undamaged inputs: a seeded sample of the free packs, plus the formats the free folder does not hold, built from
 * them or from synthetic data.
 */

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { decodeXsbCollection } from '../../src/formats/XsbCodec';
import { isImportJunkPath } from '../../src/ui/cc2Import';
import { serializePack } from '../../src/packs/packJson';
import { buildZip, type FixtureEntry } from '../../src/test/zipFixtures';
import { oneByteMove, twsFileBytes, twsSolutionRecord } from '../../src/test/twsTestBytes';
import { EXTRA_SAMPLES, SEED, type Format } from './config';

export interface InputFile {
  name: string;
  bytes: Uint8Array;
  /** Path inside a picked folder. */
  path?: string;
}

export interface Base {
  readonly id: string;
  readonly files: InputFile[];
  /** Position of the file the mutations damage. */
  readonly target: number;
}

const ENCODER = new TextEncoder();
export const textBytes = (text: string): Uint8Array => ENCODER.encode(text);

/** A small seeded generator (mulberry32), so two runs damage the same bytes. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = state;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export function listFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...listFiles(full));
    else found.push(full);
  }
  return found.sort();
}

export function readInput(path: string, root?: string): InputFile {
  const bytes = new Uint8Array(readFileSync(path));
  const name = path.split(/[\\/]/).pop() as string;
  return { name, bytes, ...(root ? { path: relative(root, path).replace(/\\/g, '/') } : {}) };
}

/** Smallest, median, largest and a few seeded others among the distinct files of an extension. */
function sample(levelsDir: string, extension: string): InputFile[] {
  const seen = new Set<string>();
  const files = listFiles(levelsDir)
    .filter((path) => path.toLowerCase().endsWith(extension) && !isImportJunkPath(path))
    .filter((path) => {
      const hash = createHash('sha256').update(readFileSync(path)).digest('hex');
      if (seen.has(hash)) return false;
      seen.add(hash);
      return true;
    })
    .sort((a, b) => statSync(a).size - statSync(b).size || a.localeCompare(b));
  if (files.length === 0) return [];
  const picked = new Set([files[0], files[files.length >> 1], files[files.length - 1]]);
  const random = seeded(SEED);
  const want = Math.min(files.length, picked.size + EXTRA_SAMPLES);
  while (picked.size < want) picked.add(files[Math.floor(random() * files.length)]);
  return [...picked].map((path) => readInput(path));
}

const DAT_HEADER_BYTES = 6;
const DAT_COUNT_AT = 4;
const SMALL_DAT_LEVELS = 3;

/** The first records of a .dat as a pack of their own. */
export function smallDat(full: Uint8Array): Uint8Array {
  const view = new DataView(full.buffer, full.byteOffset, full.byteLength);
  let end = DAT_HEADER_BYTES;
  for (let i = 0; i < SMALL_DAT_LEVELS; i++) end += 2 + view.getUint16(end, true);
  const out = full.slice(0, end);
  new DataView(out.buffer).setUint16(DAT_COUNT_AT, SMALL_DAT_LEVELS, true);
  return out;
}

const TWS_LYNX = 1;
const TWS_MS = 2;
const TWS_EAST = 3;

function twsBytes(ruleset: number): Uint8Array {
  const moves = [oneByteMove(TWS_EAST, 0), oneByteMove(TWS_EAST, 3)];
  return twsFileBytes(ruleset, [
    { setName: 'small' },
    twsSolutionRecord({ number: 1, moves }),
    twsSolutionRecord({ number: 2, moves }),
    twsSolutionRecord({ number: 3, moves })
  ]);
}

const DIGGY_FLOOR = {
  floor_id: 303,
  name: 'Runtime Mine',
  rows: 5,
  columns: 5,
  bg_id: 1,
  tiles: [0, 4].flatMap((row) => [0, 1, 2, 3, 4].map((column) => ({ row, column, type: 'wall' })))
};

function diggyFile(name: string, id: number): InputFile {
  return { name, bytes: textBytes(JSON.stringify({ floor: { ...DIGGY_FLOOR, floor_id: id, name: `Floor ${id}` } }, null, 1)) };
}

function harFile(name: string): InputFile {
  const text = JSON.stringify({ floor: [DIGGY_FLOOR, { ...DIGGY_FLOOR, floor_id: 304 }] });
  return { name, bytes: textBytes(JSON.stringify({ log: { entries: [{ response: { content: { mimeType: 'application/json', text } } }] } })) };
}

const XSB_BOARDS = ['#####\n#@$.#\n#####', '######\n#@ $.#\n#    #\n######', '#####\n#.$@#\n#   #\n#####'];
export const syntheticXsb = XSB_BOARDS.map((board, i) => `; Room ${i + 1}\n${board}\n`).join('\n');

const zipOf = (name: string, entries: readonly FixtureEntry[]): InputFile => ({ name, bytes: buildZip(entries) });
const entryOf = (file: InputFile, folder = ''): FixtureEntry => ({ name: `${folder}${file.name}`, data: file.bytes });

/** The .c2m files a .c2g folder holds, a few of them, with the script. */
function cc2Set(levelsDir: string): InputFile[] {
  const script = listFiles(levelsDir).find((path) => path.toLowerCase().endsWith('.c2g') && path.toLowerCase().includes('lexys'));
  if (!script) return [];
  const folder = script.replace(/[\\/][^\\/]+$/, '');
  const maps = listFiles(folder).filter((path) => path.toLowerCase().endsWith('.c2m'));
  return [readInput(script, folder), ...maps.slice(0, 6).map((path) => readInput(path, folder))];
}

const stemName = (file: InputFile, extension: string): InputFile => ({ ...file, name: file.name.replace(/\.[^.]+$/, extension) });

export function basesFor(format: Format, levelsDir: string): Base[] {
  const single = (id: string, file: InputFile): Base => ({ id, files: [file], target: 0 });
  const datFiles = listFiles(levelsDir).filter((path) => path.toLowerCase().endsWith('.dat'));
  const full = datFiles.length > 0 ? readInput(datFiles[0]) : null;
  const small: InputFile | null = full ? { name: 'small.dat', bytes: smallDat(full.bytes) } : null;
  switch (format) {
    case 'dat':
      if (!full || !small) return [];
      // Two level files make the importer ask which one to import, so a cancelled import is exercised.
      return [single('small', small), single('full', full), { id: 'two', files: [small, stemName(small, '.other.dat')], target: 0 }];
    case 'ccl':
      return full && small ? [single('small', stemName(small, '.ccl')), single('full', stemName(full, '.ccl'))] : [];
    case 'dac': {
      if (!small) return [];
      const dac: InputFile = { name: 'small.dac', bytes: textBytes('file=small.dat\nruleset=lynx\nlastlevel=3\n') };
      return [{ id: 'set', files: [dac, small], target: 0 }];
    }
    case 'ccx': {
      if (!small) return [];
      const xml = '<?xml version="1.0"?>\n<levelset author="Ann" description="Three rooms">\n <level number="1" author="Bo"/>\n</levelset>\n';
      return [{ id: 'set', files: [{ name: 'small.ccx', bytes: textBytes(xml) }, small], target: 0 }];
    }
    case 'tws':
      if (!small) return [];
      return [
        { id: 'lynx', files: [{ name: 'small.tws', bytes: twsBytes(TWS_LYNX) }, small], target: 0 },
        { id: 'ms', files: [{ name: 'small.tws', bytes: twsBytes(TWS_MS) }, small], target: 0 }
      ];
    case 'c2m': {
      const picked = sample(levelsDir, '.c2m');
      if (picked.length < 2) return picked.map((file) => single('m0', file));
      return [...picked.map((file, i) => single(`m${i}`, file)), { id: 'several', files: picked.slice(0, 3), target: 1 }];
    }
    case 'c2g': {
      const set = cc2Set(levelsDir);
      return set.length > 0 ? [{ id: 'set', files: set, target: 0 }] : [];
    }
    case 'xml': {
      const picked = sample(levelsDir, '.xml');
      if (picked.length < 2) return picked.map((file) => single('x0', file));
      return [...picked.map((file, i) => single(`x${i}`, file)), { id: 'several', files: picked.slice(0, 3), target: 1 }];
    }
    case 'zip': {
      const real = sample(levelsDir, '.zip')[0];
      const maps = sample(levelsDir, '.c2m').slice(0, 3);
      const bases: Base[] = [];
      if (real) bases.push(single('real', real));
      if (maps.length > 1) bases.push(single('cc2', zipOf('cc2.zip', maps.map((file) => entryOf(file, 'maps/')))));
      if (small) {
        const dac: InputFile = { name: 'small.dac', bytes: textBytes('file=small.dat\nruleset=lynx\n') };
        bases.push(single('datset', zipOf('datset.zip', [entryOf(small), entryOf(dac), entryOf({ name: 'small.tws', bytes: twsBytes(TWS_LYNX) })])));
      }
      bases.push(single('xsb', zipOf('xsb.zip', [{ name: 'rooms.xsb', data: textBytes(syntheticXsb) }])));
      return bases;
    }
    case 'json': {
      const levels = decodeXsbCollection(syntheticXsb, 'rooms').levels;
      const blueprints = levels.map((level) => ({
        id: level.id,
        number: level.number,
        playerStart: level.playerStart,
        terrain: level.terrain,
        entities: level.entities
      }));
      return [
        single('pack', { name: 'pack.json', bytes: textBytes(serializePack('Rooms', levels)) }),
        single('blueprints', { name: 'levels.json', bytes: textBytes(JSON.stringify(blueprints, null, 1)) }),
        single('diggy', diggyFile('mine.json', 303)),
        { id: 'floors', files: [diggyFile('floors_1.json', 303), diggyFile('floors_2.json', 304)], target: 1 }
      ];
    }
    case 'har':
      return [single('capture', harFile('capture.har'))];
    case 'xsb':
    case 'sok': {
      const picked = sample(levelsDir, '.xsb').slice(0, 3);
      const all = [...picked, { name: 'rooms.xsb', bytes: textBytes(syntheticXsb) }];
      return all.map((file, i) => single(`s${i}`, stemName(file, `.${format}`)));
    }
  }
}

const HAND_WRITTEN_ROWS = ['#####', '#   #', '#####', '#####', '#####'];

/** A native export and hand-written levels, for a folder that holds no .json of its own. */
function builtJsonSelections(): Array<{ name: string; files: InputFile[] }> {
  const levels = decodeXsbCollection(syntheticXsb, 'rooms').levels;
  const written = [1, 2].map((number) => ({ id: `hand-${number}`, number, playerStart: { x: number, y: 1 }, rows: HAND_WRITTEN_ROWS }));
  const select = (name: string, text: string) => ({ name: `built/${name}`, files: [{ name, bytes: textBytes(text) }] });
  return [select('export.json', serializePack('Rooms', levels)), select('levels.json', JSON.stringify(written))];
}

/** Every free pack, grouped as a player would pick it: one folder of maps, one archive, one collection. */
export function undamagedSelections(levelsDir: string): Array<{ name: string; files: InputFile[] }> {
  const paths = listFiles(levelsDir);
  const out: Array<{ name: string; files: InputFile[] }> = [];
  const folders = new Map<string, string[]>();
  for (const path of paths) {
    const lower = path.toLowerCase();
    const name = relative(levelsDir, path).replace(/\\/g, '/');
    if (['.zip', '.xsb', '.dat', '.json'].some((extension) => lower.endsWith(extension))) out.push({ name, files: [readInput(path)] });
    else if (lower.endsWith('.xml') || lower.endsWith('.c2m') || lower.endsWith('.c2g')) {
      const folder = name.split('/').slice(0, -1).join('/');
      folders.set(folder, [...(folders.get(folder) ?? []), path]);
    }
  }
  for (const [folder, members] of folders) out.push({ name: `${folder}/*`, files: members.map((path) => readInput(path, levelsDir)) });
  if (!paths.some((path) => path.toLowerCase().endsWith('.json'))) out.push(...builtJsonSelections());
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

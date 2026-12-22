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

/** The damage done to an input: cuts, flipped bytes, size and count fields, encodings, names and structure. */

import { buildZip, type FixtureEntry } from '../../src/test/zipFixtures';
import { FORMATS, SEED, type Format } from './config';
import { seeded, textBytes, type Base, type InputFile } from './inputs';

export interface Case {
  readonly name: string;
  readonly mutation: string;
  readonly files: InputFile[];
  /** Levels the undamaged input gives; null to take the count of the base. */
  readonly expected?: number;
  readonly answer?: 'cancel';
  readonly folder?: boolean;
  readonly rejectRead?: boolean;
  readonly saveFails?: boolean;
  /**
   * Set where the format has nothing that could show a loss: the boards the damaged collection still shows. Imported and
   * told levels must reach this count; only what is beyond it is excused.
   */
  readonly boardsLeft?: number;
  /** The mutation left the bytes as they were: there is no case to run. */
  readonly unchanged?: boolean;
}

const TEXT_FORMATS: readonly Format[] = ['dac', 'ccx', 'c2g', 'xml', 'json', 'har', 'xsb', 'sok'];
/**
 * Collections with no count and no end mark: damage between two boards reads as a shorter file. A game script is not one
 * of them: the maps it no longer lists are still imported.
 */
const OPEN_ENDED: readonly Format[] = ['xsb', 'sok'];
/** A line of a board: nothing but the symbols of a collection, at least one of them a wall or a piece. */
const BOARD_LINE = /^[ \-_0-9()|]*[#*$.@+][ \-_0-9()|#*$.@+]*$/;
const CUT_PERCENTS = [0, 1, 25, 50, 90];
const FLIP_COUNTS = [1, 8, 64];
const TRAILING_BYTES = 64;
const LONG_NAME = 300;
const UINT8_MAX = 0xff;
const UINT16_MAX = 0xffff;
const UINT32_MAX = 0xffffffff;

// .dat: the pack header, then records that each start with their length and number.
const DAT_HEADER_BYTES = 6;
const DAT_LEVEL_COUNT_AT = 4;
const DAT_LENGTH_BYTES = 2;
const DAT_FIRST_NUMBER_AT = DAT_HEADER_BYTES + DAT_LENGTH_BYTES;
const DAT_FIRST_LAYER_AT = 16;
/** Offset of the first field length inside the optional part, past its own two byte length and the field type. */
const DAT_FIRST_FIELD_LENGTH_AT = 3;
const DAT_RLE_MARKER = 0xff;
const DAT_BAD_MAGIC = 0x12345678;
// .c2m: sections of a four byte tag and a four byte length; the map size follows a two byte unpacked size when packed.
const C2M_SECTION_HEADER_BYTES = 8;
const C2M_TAG_BYTES = 4;
const C2M_PACKED_WIDTH_AT = 11;
const C2M_WIDTH_AT = 8;
// .tws: an eight byte header whose last byte counts extra header bytes, then the first record.
const TWS_EXTRA_LENGTH_AT = 7;
const TWS_HEADER_BYTES = 8;
// .zip: offsets inside the end record (no comment) and inside a central directory header.
const EOCD_BYTES = 22;
const EOCD_ENTRIES_ON_DISK = 8;
const EOCD_ENTRIES_TOTAL = 10;
const EOCD_DIRECTORY_SIZE = 12;
const EOCD_DIRECTORY_OFFSET = 16;
const CENTRAL_FLAGS = 8;
const CENTRAL_CRC = 16;
const CENTRAL_COMPRESSED = 20;
const CENTRAL_UNCOMPRESSED = 24;
const CENTRAL_NAME_LENGTH = 28;
const CENTRAL_LOCAL_OFFSET = 42;

const extensionOf = (name: string): string => name.slice(name.lastIndexOf('.'));
const decode = (bytes: Uint8Array): string => new TextDecoder('utf-8').decode(bytes);

function patched(bytes: Uint8Array, at: number, value: number, width: 1 | 2 | 4): Uint8Array {
  const out = bytes.slice();
  if (at < 0 || at + width > out.length) return out;
  const view = new DataView(out.buffer);
  if (width === 1) view.setUint8(at, value);
  else if (width === 2) view.setUint16(at, value, true);
  else view.setUint32(at, value >>> 0, true);
  return out;
}

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

function utf16(text: string, bom: boolean): Uint8Array {
  const out = new Uint8Array(text.length * 2 + (bom ? 2 : 0));
  const view = new DataView(out.buffer);
  if (bom) view.setUint16(0, 0xfeff, true);
  for (let i = 0; i < text.length; i++) view.setUint16((bom ? 2 : 0) + i * 2, text.charCodeAt(i), true);
  return out;
}

const latin1 = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff);

/** Positions and widths of the count, size and length fields of a binary format. */
function fields(format: Format, bytes: Uint8Array): Array<[string, number, 1 | 2 | 4]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: Array<[string, number, 1 | 2 | 4]> = [];
  if (format === 'dat' || format === 'ccl') {
    // Pack header, then the first record: its length, number, two layer lengths and the optional field length.
    out.push(['level count', DAT_LEVEL_COUNT_AT, 2], ['record length', DAT_HEADER_BYTES, 2], ['level number', DAT_FIRST_NUMBER_AT, 2]);
    const layer1 = DAT_FIRST_LAYER_AT;
    out.push(['layer length', layer1, 2]);
    const layer2 = layer1 + DAT_LENGTH_BYTES + view.getUint16(layer1, true);
    if (layer2 + DAT_LENGTH_BYTES <= bytes.length) {
      out.push(['layer 2 length', layer2, 2]);
      const optional = layer2 + DAT_LENGTH_BYTES + view.getUint16(layer2, true);
      if (optional + DAT_FIRST_FIELD_LENGTH_AT < bytes.length) out.push(['optional length', optional, 2], ['field length', optional + DAT_FIRST_FIELD_LENGTH_AT, 1]);
    }
  } else if (format === 'c2m') {
    for (let at = 0; at + C2M_SECTION_HEADER_BYTES <= bytes.length; at += C2M_SECTION_HEADER_BYTES + view.getUint32(at + C2M_TAG_BYTES, true)) {
      const tag = String.fromCharCode(...bytes.subarray(at, at + C2M_TAG_BYTES));
      out.push([`section ${tag.trim()} length`, at + C2M_TAG_BYTES, 4]);
      if (tag === 'PACK' && at + C2M_SECTION_HEADER_BYTES + 2 <= bytes.length) out.push(['unpacked size', at + C2M_SECTION_HEADER_BYTES, 2]);
      const width = at + (tag === 'PACK' ? C2M_PACKED_WIDTH_AT : C2M_WIDTH_AT);
      if ((tag === 'PACK' || tag === 'MAP ') && width < bytes.length) out.push(['map width', width, 1]);
      if (tag === 'END ') break;
    }
  } else if (format === 'tws') {
    out.push(['extra header length', TWS_EXTRA_LENGTH_AT, 1], ['record length', TWS_HEADER_BYTES + bytes[TWS_EXTRA_LENGTH_AT], 4]);
  } else if (format === 'zip') {
    const end = bytes.length - EOCD_BYTES;
    const directory = view.getUint32(end + EOCD_DIRECTORY_OFFSET, true);
    out.push(['entries on disk', end + EOCD_ENTRIES_ON_DISK, 2], ['entry total', end + EOCD_ENTRIES_TOTAL, 2]);
    out.push(['directory size', end + EOCD_DIRECTORY_SIZE, 4], ['directory offset', end + EOCD_DIRECTORY_OFFSET, 4]);
    out.push(['compressed size', directory + CENTRAL_COMPRESSED, 4], ['uncompressed size', directory + CENTRAL_UNCOMPRESSED, 4]);
    out.push(['name length', directory + CENTRAL_NAME_LENGTH, 2], ['local offset', directory + CENTRAL_LOCAL_OFFSET, 4]);
  }
  return out;
}

/** Damage that depends on what the format holds. */
function structural(format: Format, file: InputFile): Array<[string, Uint8Array]> {
  const out: Array<[string, Uint8Array]> = [];
  const { bytes } = file;
  for (const [name, at, width] of fields(format, bytes)) {
    const max = width === 1 ? UINT8_MAX : width === 2 ? UINT16_MAX : UINT32_MAX;
    for (const value of [0, 1, max]) out.push([`field ${name} ${value === max ? 'max' : value}`, patched(bytes, at, value, width)]);
  }
  if (format === 'dat' || format === 'ccl') {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const second = DAT_HEADER_BYTES + DAT_LENGTH_BYTES + view.getUint16(DAT_HEADER_BYTES, true);
    if (second + DAT_LENGTH_BYTES * 2 <= bytes.length) {
      out.push(['duplicate level numbers', patched(bytes, second + DAT_LENGTH_BYTES, view.getUint16(DAT_FIRST_NUMBER_AT, true), 2)]);
    }
    const marker = bytes.indexOf(DAT_RLE_MARKER, DAT_FIRST_LAYER_AT + DAT_LENGTH_BYTES);
    if (marker > 0) out.push(['RLE count 255', patched(bytes, marker + 1, UINT8_MAX, 1)]);
    out.push(['RLE count 0', patched(bytes, marker + 1, 0, 1)]);
    out.push(['wrong magic', patched(bytes, 0, DAT_BAD_MAGIC, 4)]);
  }
  if (format === 'zip') {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const end = bytes.length - EOCD_BYTES;
    const directory = view.getUint32(end + EOCD_DIRECTORY_OFFSET, true);
    out.push(['wrong CRC', patched(bytes, directory + CENTRAL_CRC, 1, 4)]);
    out.push(['encrypted entry', patched(bytes, directory + CENTRAL_FLAGS, 1, 2)]);
    out.push(['both entry counts 1', patched(patched(bytes, end + EOCD_ENTRIES_ON_DISK, 1, 2), end + EOCD_ENTRIES_TOTAL, 1, 2)]);
    out.push(['zip64 marker', patched(bytes, directory + CENTRAL_UNCOMPRESSED, UINT32_MAX, 4)]);
    out.push(['central directory cut', concat(bytes.subarray(0, directory + CENTRAL_COMPRESSED), bytes.subarray(end))]);
  }
  if (TEXT_FORMATS.includes(format)) {
    const text = decode(bytes);
    out.push(['BOM', concat(Uint8Array.of(0xef, 0xbb, 0xbf), bytes)]);
    out.push(['UTF-16 with BOM', utf16(text, true)]);
    out.push(['UTF-16 without BOM', utf16(text, false)]);
    out.push(['Latin-1', latin1(`${text.slice(0, text.length >> 1)}\u00e9${text.slice(text.length >> 1)}`)]);
    out.push(['CRLF', textBytes(text.replace(/\r?\n/g, '\r\n'))]);
    out.push(['lone CR', textBytes(text.replace(/\r?\n/g, '\r'))]);
  }
  const textCase = (name: string, value: string): number => out.push([name, textBytes(value)]);
  if (format === 'json' || format === 'har') {
    textCase('JSON null', 'null');
    textCase('JSON empty object', '{}');
    textCase('JSON empty array', '[]');
    textCase('JSON number', '12');
    textCase('JSON deep nesting', `${'['.repeat(100000)}${']'.repeat(100000)}`);
    textCase('JSON null levels', '[null,null]');
    textCase('JSON levels not a list', '{"levels":{"a":1}}');
    textCase('JSON null floor', '{"floors":[null]}');
    textCase('JSON huge floor', '{"floor":{"floor_id":1,"rows":1000000000,"columns":1000000000,"blocked":"0_0"}}');
    textCase('JSON wrong version', decode(bytes).replace(/"version":\s*\d+/, '"version": 999'));
    textCase('JSON wrong types', decode(bytes).replace(/"terrain":\s*\[/, '"terrain": 5, "x": ['));
    textCase('JSON null entity', decode(bytes).replace(/"entities":\s*\[/, '"entities": [null,'));
    textCase('JSON number null', decode(bytes).replace(/"number":\s*\d+/, '"number": null'));
  }
  if (format === 'xml' || format === 'ccx') {
    const text = decode(bytes);
    textCase('XML DOCTYPE', text.replace(/^(<\?xml[^>]*\?>)?/, '$1<!DOCTYPE x [<!ENTITY a "aaaaaaaaaa">]>'));
    textCase('XML depth 100000', `${'<a>'.repeat(100000)}${'</a>'.repeat(100000)}`);
    textCase('XML huge map', text.replace(/width="\d+"/i, 'width="1000000000"'));
    textCase('XML huge number', text.replace(/number="\d+"/, 'number="99999999999999999999"'));
    textCase('XML missing end', text.replace(/<\/[^>]+>\s*$/, ''));
  }
  if (format === 'xsb' || format === 'sok') {
    const text = decode(bytes);
    textCase('RLE huge count', `${text}\n999999999#\n`);
    textCase('RLE nested groups', `${text}\n999(999(999(999(#))))\n`);
    textCase('huge line', `${text}\n${'#'.repeat(1000000)}\n`);
    textCase('many boards', '#####\n#@$.#\n#####\n\n'.repeat(5000));
  }
  if (format === 'dac') {
    textCase('line too long', `file=${'a'.repeat(100000)}\n`);
    textCase('too many lines', `${'x=1\n'.repeat(100000)}`);
    textCase('no file line', 'ruleset=lynx\n');
    textCase('names another dat', 'file=other.dat\n');
  }
  if (format === 'c2g') {
    const text = decode(bytes);
    textCase('maps missing', text.replace(/\.c2m/gi, '.none'));
    textCase('every map line doubled', `${text}\n${text}`);
    textCase('unclosed quote', `${text}\nmap "`);
  }
  return out;
}

/** An archive holding the file, and the odd archives. */
function zipCases(base: Base, file: InputFile): Array<Omit<Case, 'name'>> {
  const entry = (name: string, data: Uint8Array): FixtureEntry => ({ name, data });
  const wrap = (mutation: string, entries: FixtureEntry[], expected?: number): Omit<Case, 'name'> => ({
    mutation,
    files: [{ name: 'wrap.zip', bytes: buildZip(entries) }],
    ...(expected !== undefined ? { expected } : {})
  });
  const inner = entry(file.name, file.bytes);
  return [
    wrap('zip in zip', [entry('inner.zip', buildZip([inner]))], 1),
    wrap('zip of unusable entries', [entry('readme.txt', textBytes('hello')), entry('a/b.png', textBytes('png'))], 1),
    wrap('zip duplicate names', [inner, inner], 1),
    wrap('zip path traversal', [entry(`../${file.name}`, file.bytes)], base.files.length),
    wrap('zip empty', [], 1)
  ];
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((byte, i) => byte === b[i]);

/** True where a position of a collection lies outside every board: in a title, a comment or a blank line, or at their ends. */
function betweenBoards(bytes: Uint8Array): (at: number) => boolean {
  const inBoard = new Uint8Array(bytes.length);
  let start = 0;
  for (const line of new TextDecoder('latin1').decode(bytes).split('\n')) {
    // The CR of a CR LF ending is part of the line break, not of the board.
    const content = line.replace(/\r$/, '');
    if (BOARD_LINE.test(content)) inBoard.fill(1, start, start + content.length);
    start += line.length + 1;
  }
  // Two lines of one board have only their line break between them: that is inside the board, not between two.
  for (let at = 0; at < bytes.length; at++) {
    if (inBoard[at] || (bytes[at] !== 0x0a && bytes[at] !== 0x0d)) continue;
    let before = at;
    while (before > 0 && (bytes[before] === 0x0a || bytes[before] === 0x0d)) before--;
    let after = at;
    while (after < bytes.length && (bytes[after] === 0x0a || bytes[after] === 0x0d)) after++;
    const lineBreaks = bytes.subarray(before + 1, after).filter((byte) => byte === 0x0a).length;
    if (lineBreaks === 1 && inBoard[before] && inBoard[after]) inBoard[at] = 1;
  }
  return (at) => !inBoard[at];
}

/** The boards of a collection by the tool's own reading of its lines, one cut in the middle included. */
function boardCount(bytes: Uint8Array): number {
  let count = 0;
  let inside = false;
  for (const line of new TextDecoder('latin1').decode(bytes).split(/\r\n|\r|\n/)) {
    const board = BOARD_LINE.test(line);
    if (board && !inside) count++;
    inside = board;
  }
  return count;
}

/** Every case of one format over its bases. The first case of a base is the undamaged one. */
export function casesFor(format: Format, bases: readonly Base[]): Array<Case & { base: string }> {
  const out: Array<Case & { base: string }> = [];
  const random = seeded(SEED);
  for (const base of bases) {
    const target = base.files[base.target];
    const add = (entry: Omit<Case, 'name'>): void => {
      out.push({ ...entry, base: base.id, name: `${format}/${base.id}/${entry.mutation}` });
    };
    const replaced = (bytes: Uint8Array, name = target.name): InputFile[] =>
      base.files.map((file, i) => (i === base.target ? { ...file, bytes, name } : file));
    add({ mutation: 'none', files: base.files });

    const { bytes } = target;
    const open = OPEN_ENDED.includes(format);
    const between = open ? betweenBoards(bytes) : () => false;
    const boardsLeft = (damaged: Uint8Array): Pick<Case, 'boardsLeft'> => (open ? { boardsLeft: boardCount(damaged) } : {});
    const damage = (mutation: string, damaged: Uint8Array, rule: Pick<Case, 'boardsLeft'> = {}): void =>
      add({ mutation, files: replaced(damaged), ...(sameBytes(damaged, bytes) ? { unchanged: true } : rule) });
    for (const percent of CUT_PERCENTS) {
      const length = Math.floor((bytes.length * percent) / 100);
      damage(`cut ${percent}%`, bytes.slice(0, length), boardsLeft(bytes.slice(0, length)));
    }
    damage('cut last byte', bytes.slice(0, -1), boardsLeft(bytes.slice(0, -1)));
    for (const count of FLIP_COUNTS) {
      const flipped = bytes.slice();
      let allBetween = flipped.length > 0;
      for (let i = 0; i < count && flipped.length > 0; i++) {
        const at = Math.floor(random() * flipped.length);
        flipped[at] ^= 1 + Math.floor(random() * UINT8_MAX);
        allBetween = allBetween && between(at);
      }
      damage(`flip ${count}`, flipped, allBetween ? boardsLeft(flipped) : {});
    }
    damage('trailing bytes', concat(bytes, Uint8Array.from({ length: TRAILING_BYTES }, () => Math.floor(random() * (UINT8_MAX + 1)))));
    for (const other of FORMATS) {
      if (`.${other}` === extensionOf(target.name)) continue;
      add({ mutation: `wrong extension .${other}`, files: replaced(bytes, target.name.replace(/\.[^.]+$/, `.${other}`)) });
    }
    for (const [mutation, damaged] of structural(format, target)) damage(mutation, damaged);
    const extension = extensionOf(target.name);
    const names: Array<[string, string]> = [
      ['name without base', extension],
      ['name 300 characters', `${'n'.repeat(LONG_NAME)}${extension}`],
      ['name with control characters', `a\u0001\u0007\nb${extension}`],
      ['name right to left', `\u202eabc\u200f${extension}`],
      ['name only spaces', `   ${extension}`]
    ];
    for (const [mutation, name] of names) add({ mutation, files: replaced(bytes, name) });
    // Beside other files a companion is junk by design; alone it is all the player picked.
    if (base.files.length === 1) add({ mutation: 'name of a macOS companion', files: replaced(bytes, `._level${extension}`) });
    add({ mutation: 'read rejects', files: base.files, rejectRead: true });
    add({ mutation: 'cancel choice', files: base.files, answer: 'cancel' });
    add({ mutation: 'save fails', files: base.files, saveFails: true });
    add({ mutation: 'folder mode', files: base.files.map((file) => ({ ...file, path: `pack/${file.path ?? file.name}` })), folder: true });
    add({
      mutation: 'folder mode with a damaged one',
      files: replaced(bytes.slice(0, bytes.length >> 1)).map((file) => ({ ...file, path: `pack/${file.path ?? file.name}` })),
      folder: true,
      ...boardsLeft(bytes.slice(0, bytes.length >> 1))
    });
    if (base.id === 'several') {
      const damaged = { name: `zz_${target.name}`, bytes: bytes.slice(0, bytes.length >> 1) };
      add({ mutation: 'good beside damaged', files: [...base.files, damaged], expected: base.files.length + 1 });
      add({ mutation: 'good beside empty', files: [...base.files, { name: `zz_${target.name}`, bytes: new Uint8Array(0) }], expected: base.files.length + 1 });
    }
    if (format !== 'zip') for (const entry of zipCases(base, target)) add(entry);
  }
  return out;
}

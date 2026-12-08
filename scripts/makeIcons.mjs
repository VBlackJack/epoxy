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

// Writes the placeholder app icons of public/icons/. Run: node scripts/makeIcons.mjs
// A 16x16 glyph is scaled with nearest-neighbor into plain PNG files (zlib only, no dependency).

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'icons');

/** Background and glyph colors (RGB), matching the theme color of the page. */
const BACKGROUND_RGB = [0x12, 0x15, 0x1c];
const FRAME_RGB = [0xff, 0xb3, 0x00];
const BODY_RGB = [0x4f, 0xc3, 0xf7];
const CORE_RGB = [0xff, 0xe0, 0x82];

/** The glyph: a chip in a frame. Characters index the palette below; space is the background. */
const GLYPH_SIZE = 16;
const GLYPH = [
  '                ',
  ' FFFFFFFFFFFFFF ',
  ' F            F ',
  ' F  BBBBBBBB  F ',
  ' F  BBBBBBBB  F ',
  ' F  BB        F ',
  ' F  BB        F ',
  ' F  BBBBBB    F ',
  ' F  BBBBBB    F ',
  ' F  BB        F ',
  ' F  BB        F ',
  ' F  BBBBBBBB CF ',
  ' F  BBBBBBBB  F ',
  ' F            F ',
  ' FFFFFFFFFFFFFF ',
  '                '
];
const PALETTE = { F: FRAME_RGB, B: BODY_RGB, C: CORE_RGB };

/** Share of the icon side the glyph covers: the maskable one keeps to the safe zone, which is the inner 80 percent. */
const ANY_GLYPH_RATIO = 0.8;
const MASKABLE_GLYPH_RATIO = 0.6;

/** Icons to write: file name, side in pixels, glyph ratio. */
const ICONS = [
  { name: 'icon-192.png', size: 192, ratio: ANY_GLYPH_RATIO },
  { name: 'icon-512.png', size: 512, ratio: ANY_GLYPH_RATIO },
  { name: 'icon-maskable-512.png', size: 512, ratio: MASKABLE_GLYPH_RATIO }
];

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const COLOR_TYPE_RGB = 2;
const BIT_DEPTH = 8;
const BYTES_PER_PIXEL = 3;
const FILTER_NONE = 0;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, crc]);
}

/** Color of one icon pixel: the glyph cell under it, or the background. */
function pixelAt(x, y, size, ratio) {
  const glyphSide = Math.round(size * ratio);
  const margin = Math.floor((size - glyphSide) / 2);
  const gx = x - margin;
  const gy = y - margin;
  if (gx < 0 || gy < 0 || gx >= glyphSide || gy >= glyphSide) return BACKGROUND_RGB;
  const cell = GLYPH[Math.floor((gy * GLYPH_SIZE) / glyphSide)][Math.floor((gx * GLYPH_SIZE) / glyphSide)];
  return PALETTE[cell] ?? BACKGROUND_RGB;
}

function encodePng(size, ratio) {
  const stride = size * BYTES_PER_PIXEL + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    raw[y * stride] = FILTER_NONE;
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixelAt(x, y, size, ratio);
      const at = y * stride + 1 + x * BYTES_PER_PIXEL;
      raw[at] = r;
      raw[at + 1] = g;
      raw[at + 2] = b;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = BIT_DEPTH;
  header[9] = COLOR_TYPE_RGB;
  return Buffer.concat([PNG_SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

mkdirSync(outDir, { recursive: true });
for (const icon of ICONS) {
  writeFileSync(join(outDir, icon.name), encodePng(icon.size, icon.ratio));
  console.log(`wrote public/icons/${icon.name}`);
}

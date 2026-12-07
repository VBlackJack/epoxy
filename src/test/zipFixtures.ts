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

import { deflateRawSync } from 'node:zlib';
import { crc32 } from '../formats/ZipReader';
import type { ZipInflaterFactory } from '../formats/ZipReader';
import type { ByteTransform } from '../packs/shareLink';

/** Builds zip archives by hand, so a test can write headers the real tools never would. */

const SIGNATURE_LOCAL = 0x04034b50;
const SIGNATURE_CENTRAL = 0x02014b50;
const SIGNATURE_EOCD = 0x06054b50;
const SIGNATURE_DESCRIPTOR = 0x08074b50;
const LOCAL_BYTES = 30;
const CENTRAL_BYTES = 46;
const EOCD_BYTES = 22;
const DESCRIPTOR_BYTES = 16;
const VERSION_NEEDED = 20;
const FLAG_DESCRIPTOR = 0x0008;
const FLAG_UTF8 = 0x0800;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;

export interface FixtureEntry {
  name: string;
  data?: Uint8Array;
  /** Defaults to deflate; 0 is stored. */
  method?: number;
  /** Replaces the flags (the UTF-8 flag is added when `utf8` is set). */
  flags?: number;
  utf8?: boolean;
  /** Writes sizes and CRC after the data and zeroes them in the local header. */
  descriptor?: boolean;
  /** Overrides what the central directory says. */
  declaredSize?: number;
  declaredCompressed?: number;
  declaredCrc?: number;
  /** Name written in the local header when it should differ from the central one. */
  localName?: string;
  /** Reuses the local record of an earlier entry (by index) instead of writing one. */
  shareLocalOf?: number;
  /** Raw bytes to store as the data (already compressed), instead of compressing `data`. */
  rawData?: Uint8Array;
  /** Central name bytes, when the name must not go through UTF-8 (Latin-1 tests). */
  rawName?: Uint8Array;
}

export interface FixtureOptions {
  comment?: Uint8Array;
  /** Replaces the entry count written in the end record. */
  declaredCount?: number;
  /** Bytes written between the last entry and the central directory. */
  gap?: Uint8Array;
}

const encoder = new TextEncoder();

export function bytesOf(text: string): Uint8Array {
  return encoder.encode(text);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function record(size: number, write: (view: DataView) => void): Uint8Array {
  const out = new Uint8Array(size);
  write(new DataView(out.buffer));
  return out;
}

/** The zip archive of these entries. */
export function buildZip(entries: readonly FixtureEntry[], options: FixtureOptions = {}): Uint8Array {
  const parts: Uint8Array[] = [];
  const localOffsets: number[] = [];
  const stored: Array<{ compressed: Uint8Array; size: number; crc: number; method: number; flags: number; name: Uint8Array }> = [];
  let offset = 0;
  entries.forEach((entry) => {
    const data = entry.data ?? new Uint8Array(0);
    const method = entry.method ?? METHOD_DEFLATE;
    const compressed = entry.rawData ?? (method === METHOD_STORED ? data : new Uint8Array(deflateRawSync(data)));
    const crc = crc32(data);
    const flags = (entry.flags ?? 0) | (entry.utf8 ? FLAG_UTF8 : 0) | (entry.descriptor ? FLAG_DESCRIPTOR : 0);
    const centralName = entry.rawName ?? bytesOf(entry.name);
    const localName = entry.localName !== undefined ? bytesOf(entry.localName) : centralName;
    stored.push({ compressed, size: data.length, crc, method, flags, name: centralName });
    if (entry.shareLocalOf !== undefined) {
      localOffsets.push(localOffsets[entry.shareLocalOf]);
      return;
    }
    localOffsets.push(offset);
    const header = record(LOCAL_BYTES, (view) => {
      view.setUint32(0, SIGNATURE_LOCAL, true);
      view.setUint16(4, VERSION_NEEDED, true);
      view.setUint16(6, flags, true);
      view.setUint16(8, method, true);
      if (!entry.descriptor) {
        view.setUint32(14, crc, true);
        view.setUint32(18, compressed.length, true);
        view.setUint32(22, data.length, true);
      }
      view.setUint16(26, localName.length, true);
    });
    const piece = [header, localName, compressed];
    if (entry.descriptor) {
      piece.push(
        record(DESCRIPTOR_BYTES, (view) => {
          view.setUint32(0, SIGNATURE_DESCRIPTOR, true);
          view.setUint32(4, crc, true);
          view.setUint32(8, compressed.length, true);
          view.setUint32(12, data.length, true);
        })
      );
    }
    for (const p of piece) {
      parts.push(p);
      offset += p.length;
    }
  });
  if (options.gap) {
    parts.push(options.gap);
    offset += options.gap.length;
  }
  const centralStart = offset;
  entries.forEach((entry, index) => {
    const s = stored[index];
    const header = record(CENTRAL_BYTES, (view) => {
      view.setUint32(0, SIGNATURE_CENTRAL, true);
      view.setUint16(4, VERSION_NEEDED, true);
      view.setUint16(6, VERSION_NEEDED, true);
      view.setUint16(8, s.flags, true);
      view.setUint16(10, s.method, true);
      view.setUint32(16, entry.declaredCrc ?? s.crc, true);
      view.setUint32(20, entry.declaredCompressed ?? s.compressed.length, true);
      view.setUint32(24, entry.declaredSize ?? s.size, true);
      view.setUint16(28, s.name.length, true);
      view.setUint32(42, localOffsets[index], true);
    });
    parts.push(header, s.name);
    offset += header.length + s.name.length;
  });
  const centralSize = offset - centralStart;
  const comment = options.comment ?? new Uint8Array(0);
  const count = options.declaredCount ?? entries.length;
  parts.push(
    record(EOCD_BYTES, (view) => {
      view.setUint32(0, SIGNATURE_EOCD, true);
      view.setUint16(8, count, true);
      view.setUint16(10, count, true);
      view.setUint32(12, centralSize, true);
      view.setUint32(16, centralStart, true);
      view.setUint16(20, comment.length, true);
    }),
    comment
  );
  return concat(parts);
}

/** Node's DecompressionStream as the inflater the reader asks for. */
export const nodeInflater: ZipInflaterFactory = () => new DecompressionStream('deflate-raw') as unknown as ByteTransform;

/** An ArrayBuffer-backed file as the zip expansion reads it. */
export function zipSource(name: string, bytes: Uint8Array): { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> } {
  return { name, size: bytes.length, arrayBuffer: () => Promise.resolve(bytes.slice().buffer) };
}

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

import type { ByteTransform } from '../packs/shareLink';

/**
 * Reader of zip archives, pure and free of the DOM. The central directory is read first (names, methods, sizes, CRCs);
 * an entry is inflated only when asked for, with every size limit enforced on the bytes actually produced: the sizes
 * the archive declares are never trusted. Only the plain format is read: no zip64, no multi-disk archive, no
 * encryption, and only the stored and deflate methods.
 */

const SIGNATURE_EOCD = 0x06054b50;
const SIGNATURE_ZIP64_LOCATOR = 0x07064b50;
const SIGNATURE_CENTRAL = 0x02014b50;
const SIGNATURE_LOCAL = 0x04034b50;

const EOCD_FIXED_BYTES = 22;
const ZIP64_LOCATOR_BYTES = 20;
const MAX_COMMENT_BYTES = 0xffff;
const CENTRAL_HEADER_BYTES = 46;
const LOCAL_HEADER_BYTES = 30;
const ZIP64_COUNT = 0xffff;
const ZIP64_SIZE = 0xffffffff;

/** Offsets in the end of central directory record. */
const EOCD_DISK = 4;
const EOCD_CD_DISK = 6;
const EOCD_ENTRIES_ON_DISK = 8;
const EOCD_ENTRIES_TOTAL = 10;
const EOCD_CD_SIZE = 12;
const EOCD_CD_OFFSET = 16;
const EOCD_COMMENT_LENGTH = 20;

/** Offsets in a central directory header. */
const CENTRAL_FLAGS = 8;
const CENTRAL_METHOD = 10;
const CENTRAL_CRC = 16;
const CENTRAL_COMPRESSED = 20;
const CENTRAL_UNCOMPRESSED = 24;
const CENTRAL_NAME_LENGTH = 28;
const CENTRAL_EXTRA_LENGTH = 30;
const CENTRAL_COMMENT_LENGTH = 32;
const CENTRAL_LOCAL_OFFSET = 42;

/** Offsets in a local file header. */
const LOCAL_FLAGS = 6;
const LOCAL_NAME_LENGTH = 26;
const LOCAL_EXTRA_LENGTH = 28;

const FLAG_ENCRYPTED = 0x0001;
const FLAG_STRONG_ENCRYPTION = 0x0040;
const FLAG_UTF8_NAMES = 0x0800;

/** Compression methods the reader inflates. */
export const ZIP_METHOD_STORED = 0;
export const ZIP_METHOD_DEFLATE = 8;

const PATH_SEPARATOR = '/';
const BACKSLASH = '\\';
/** Bytes handed to the inflater at a time, so the output can be counted and stopped between two slices. */
const INFLATE_SLICE_BYTES = 8192;

const CRC_TABLE_SIZE = 256;
const CRC_POLYNOMIAL = 0xedb88320;
const CRC_INITIAL = 0xffffffff;
const BITS_PER_BYTE = 8;
const BYTE_MASK = 0xff;

/** Why an archive as a whole cannot be read. */
export type ZipFormatErrorCode = 'not_zip' | 'corrupt' | 'zip64' | 'multi_disk' | 'too_many_entries';

/** Why one entry cannot be extracted. */
export type ZipEntryErrorCode = 'too_large' | 'ratio' | 'method' | 'encrypted' | 'crc' | 'total' | 'corrupt';

export class ZipFormatError extends Error {
  constructor(readonly code: ZipFormatErrorCode) {
    super(`zip: ${code}`);
    this.name = 'ZipFormatError';
  }
}

export class ZipEntryError extends Error {
  constructor(readonly code: ZipEntryErrorCode) {
    super(`zip entry: ${code}`);
    this.name = 'ZipEntryError';
  }
}

/** A file entry of the central directory. */
export interface ZipEntry {
  /** Name as stored, with its folders; not normalised. */
  path: string;
  method: number;
  flags: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
}

/** Creates a raw deflate inflater (a DecompressionStream of the deflate-raw format). */
export type ZipInflaterFactory = () => ByteTransform;

/** Bytes inflated so far across the entries of one archive, and the most they may reach. */
export interface ZipInflateBudget {
  used: number;
  readonly max: number;
}

/** Limits of one extraction. */
export interface ZipExtractLimits {
  /** Most bytes one entry may inflate to. */
  maxEntryBytes: number;
  /** Largest ratio of inflated to compressed bytes. */
  maxCompressionRatio: number;
  /** Shared by every extraction of the archive; the bytes of a refused entry count too. */
  budget: ZipInflateBudget;
}

let crcTable: Uint32Array | null = null;

function buildCrcTable(): Uint32Array {
  const table = new Uint32Array(CRC_TABLE_SIZE);
  for (let n = 0; n < CRC_TABLE_SIZE; n++) {
    let c = n;
    for (let bit = 0; bit < BITS_PER_BYTE; bit++) c = c & 1 ? CRC_POLYNOMIAL ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
}

/** CRC-32 (IEEE) of some bytes, as an unsigned integer. */
export function crc32(bytes: Uint8Array): number {
  crcTable ??= buildCrcTable();
  let c = CRC_INITIAL;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & BYTE_MASK] ^ (c >>> BITS_PER_BYTE);
  return (c ^ CRC_INITIAL) >>> 0;
}

function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/**
 * A name as the archive spells it: UTF-8 when the flag says so, else one byte per character (Latin-1, not CP437, which
 * the zip specification names as the default): a name with accented letters may then display differently, nothing else.
 */
function decodeName(raw: Uint8Array, flags: number): string {
  if (flags & FLAG_UTF8_NAMES) return new TextDecoder('utf-8').decode(raw);
  let text = '';
  for (let i = 0; i < raw.length; i++) text += String.fromCharCode(raw[i]);
  return text;
}

/**
 * Finds the end of central directory record: the last signature whose comment length reaches exactly the end of the
 * file, so a comment that holds the signature cannot pass for the record.
 */
function findEndOfCentralDirectory(bytes: Uint8Array): number {
  const view = viewOf(bytes);
  const last = bytes.length - EOCD_FIXED_BYTES;
  const first = Math.max(0, last - MAX_COMMENT_BYTES);
  for (let at = last; at >= first; at--) {
    if (view.getUint32(at, true) !== SIGNATURE_EOCD) continue;
    if (at + EOCD_FIXED_BYTES + view.getUint16(at + EOCD_COMMENT_LENGTH, true) === bytes.length) return at;
  }
  throw new ZipFormatError('not_zip');
}

/**
 * The file entries of an archive, in directory order (folder entries are left out). Throws a ZipFormatError when the
 * archive cannot be read as a whole. `maxEntries` bounds the number of directory records, folders included.
 */
export function readZipDirectory(bytes: Uint8Array, maxEntries: number): ZipEntry[] {
  if (bytes.length < EOCD_FIXED_BYTES) throw new ZipFormatError('not_zip');
  const view = viewOf(bytes);
  const eocd = findEndOfCentralDirectory(bytes);
  const entriesOnDisk = view.getUint16(eocd + EOCD_ENTRIES_ON_DISK, true);
  const total = view.getUint16(eocd + EOCD_ENTRIES_TOTAL, true);
  const cdSize = view.getUint32(eocd + EOCD_CD_SIZE, true);
  const cdOffset = view.getUint32(eocd + EOCD_CD_OFFSET, true);
  const locatorAt = eocd - ZIP64_LOCATOR_BYTES;
  if (
    entriesOnDisk === ZIP64_COUNT ||
    total === ZIP64_COUNT ||
    cdSize === ZIP64_SIZE ||
    cdOffset === ZIP64_SIZE ||
    (locatorAt >= 0 && view.getUint32(locatorAt, true) === SIGNATURE_ZIP64_LOCATOR)
  ) {
    throw new ZipFormatError('zip64');
  }
  if (view.getUint16(eocd + EOCD_DISK, true) !== 0 || view.getUint16(eocd + EOCD_CD_DISK, true) !== 0 || entriesOnDisk !== total) {
    throw new ZipFormatError('multi_disk');
  }
  if (cdOffset + cdSize > eocd) throw new ZipFormatError('corrupt');
  if (total > maxEntries) throw new ZipFormatError('too_many_entries');

  const entries: ZipEntry[] = [];
  const end = cdOffset + cdSize;
  let at = cdOffset;
  for (let index = 0; index < total; index++) {
    if (at + CENTRAL_HEADER_BYTES > end || view.getUint32(at, true) !== SIGNATURE_CENTRAL) throw new ZipFormatError('corrupt');
    const flags = view.getUint16(at + CENTRAL_FLAGS, true);
    const compressedSize = view.getUint32(at + CENTRAL_COMPRESSED, true);
    const uncompressedSize = view.getUint32(at + CENTRAL_UNCOMPRESSED, true);
    const localOffset = view.getUint32(at + CENTRAL_LOCAL_OFFSET, true);
    if (compressedSize === ZIP64_SIZE || uncompressedSize === ZIP64_SIZE || localOffset === ZIP64_SIZE) {
      throw new ZipFormatError('zip64');
    }
    const nameLength = view.getUint16(at + CENTRAL_NAME_LENGTH, true);
    const extraLength = view.getUint16(at + CENTRAL_EXTRA_LENGTH, true);
    const commentLength = view.getUint16(at + CENTRAL_COMMENT_LENGTH, true);
    const nameStart = at + CENTRAL_HEADER_BYTES;
    const next = nameStart + nameLength + extraLength + commentLength;
    if (next > end) throw new ZipFormatError('corrupt');
    const path = decodeName(bytes.subarray(nameStart, nameStart + nameLength), flags);
    if (!path.endsWith(PATH_SEPARATOR) && !path.endsWith(BACKSLASH)) {
      entries.push({
        path,
        method: view.getUint16(at + CENTRAL_METHOD, true),
        flags,
        crc32: view.getUint32(at + CENTRAL_CRC, true),
        compressedSize,
        uncompressedSize,
        localOffset
      });
    }
    at = next;
  }
  // A directory that goes on past the listed entries would lose them unsaid. The declared size can be as short as the
  // count, so the look goes up to the end record.
  if (at + CENTRAL_HEADER_BYTES <= eocd && view.getUint32(at, true) === SIGNATURE_CENTRAL) throw new ZipFormatError('corrupt');
  return entries;
}

/** The effective byte limit of an entry and the refusal code that applies when the output passes it. */
function outputLimitOf(entry: ZipEntry, limits: ZipExtractLimits): { limit: number; code: ZipEntryErrorCode } {
  if (entry.method === ZIP_METHOD_STORED) return { limit: limits.maxEntryBytes, code: 'too_large' };
  const ratioLimit = limits.maxCompressionRatio * entry.compressedSize;
  return ratioLimit < limits.maxEntryBytes ? { limit: ratioLimit, code: 'ratio' } : { limit: limits.maxEntryBytes, code: 'too_large' };
}

/** Where the data of an entry starts, after checking that its local header agrees with the directory. */
function locateEntryData(bytes: Uint8Array, entry: ZipEntry): number {
  const view = viewOf(bytes);
  if (entry.localOffset + LOCAL_HEADER_BYTES > bytes.length || view.getUint32(entry.localOffset, true) !== SIGNATURE_LOCAL) {
    throw new ZipEntryError('corrupt');
  }
  const flags = view.getUint16(entry.localOffset + LOCAL_FLAGS, true);
  if (flags & (FLAG_ENCRYPTED | FLAG_STRONG_ENCRYPTION)) throw new ZipEntryError('encrypted');
  const nameLength = view.getUint16(entry.localOffset + LOCAL_NAME_LENGTH, true);
  const extraLength = view.getUint16(entry.localOffset + LOCAL_EXTRA_LENGTH, true);
  const nameStart = entry.localOffset + LOCAL_HEADER_BYTES;
  const dataStart = nameStart + nameLength + extraLength;
  if (dataStart + entry.compressedSize > bytes.length) throw new ZipEntryError('corrupt');
  if (decodeName(bytes.subarray(nameStart, nameStart + nameLength), flags) !== entry.path) throw new ZipEntryError('corrupt');
  return dataStart;
}

/**
 * Inflates exactly `input` through a fresh inflater and returns the output. Every output byte is added to the shared
 * budget as it arrives; the stream is stopped as soon as the entry passes its limit or the budget is spent.
 */
async function inflate(input: Uint8Array, createInflater: ZipInflaterFactory, limit: number, limitCode: ZipEntryErrorCode, budget: ZipInflateBudget): Promise<Uint8Array> {
  const pair = createInflater();
  const writer = pair.writable.getWriter();
  let stopped = false;
  void (async () => {
    for (let at = 0; at < input.length && !stopped; at += INFLATE_SLICE_BYTES) {
      await writer.ready;
      if (stopped) return;
      await writer.write(input.subarray(at, at + INFLATE_SLICE_BYTES));
    }
    if (!stopped) await writer.close();
  })().catch(() => undefined);

  const reader = pair.readable.getReader();
  const chunks: Uint8Array[] = [];
  let produced = 0;
  const stop = async (code: ZipEntryErrorCode): Promise<never> => {
    stopped = true;
    await reader.cancel().catch(() => undefined);
    void writer.abort().catch(() => undefined);
    throw new ZipEntryError(code);
  };
  for (;;) {
    let step: ReadableStreamReadResult<Uint8Array>;
    try {
      step = await reader.read();
    } catch {
      stopped = true;
      throw new ZipEntryError('corrupt');
    }
    if (step.done) break;
    produced += step.value.length;
    budget.used += step.value.length;
    if (budget.used > budget.max) return stop('total');
    if (produced > limit) return stop(limitCode);
    chunks.push(step.value);
  }
  const out = new Uint8Array(produced);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * The bytes of one entry. Refuses an encrypted entry, a method other than stored or deflate, an entry whose declared
 * or actual size passes its limits (size, compression ratio, archive total), data that does not match the declared
 * size or CRC-32, and a local header that disagrees with the directory.
 */
export async function extractZipEntry(
  bytes: Uint8Array,
  entry: ZipEntry,
  limits: ZipExtractLimits,
  createInflater: ZipInflaterFactory
): Promise<Uint8Array> {
  if (entry.flags & (FLAG_ENCRYPTED | FLAG_STRONG_ENCRYPTION)) throw new ZipEntryError('encrypted');
  if (entry.method !== ZIP_METHOD_STORED && entry.method !== ZIP_METHOD_DEFLATE) throw new ZipEntryError('method');
  const { limit, code } = outputLimitOf(entry, limits);
  if (entry.uncompressedSize > limit) throw new ZipEntryError(code);
  if (limits.budget.used + entry.uncompressedSize > limits.budget.max) throw new ZipEntryError('total');
  const dataStart = locateEntryData(bytes, entry);
  const data = bytes.subarray(dataStart, dataStart + entry.compressedSize);

  let out: Uint8Array;
  if (entry.method === ZIP_METHOD_STORED) {
    if (entry.compressedSize !== entry.uncompressedSize) throw new ZipEntryError('corrupt');
    limits.budget.used += data.length;
    out = data.slice();
  } else {
    if (entry.compressedSize === 0) throw new ZipEntryError('corrupt');
    out = await inflate(data, createInflater, limit, code, limits.budget);
  }
  if (out.length !== entry.uncompressedSize) throw new ZipEntryError('corrupt');
  if (crc32(out) !== entry.crc32) throw new ZipEntryError('crc');
  return out;
}

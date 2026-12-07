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

import { describe, expect, it } from 'vitest';
import { buildZip, bytesOf, nodeInflater, type FixtureEntry } from '../test/zipFixtures';
import {
  crc32,
  extractZipEntry,
  readZipDirectory,
  ZipEntryError,
  ZipFormatError,
  type ZipExtractLimits
} from './ZipReader';

const MAX_ENTRIES = 100;
const METHOD_STORED = 0;
const TRUNCATED_BYTES = 5;
const UNDER_LIMIT_BYTES = 500;
const ENTRY_COUNT_BELOW = 1;
const ENTRY_COUNT_EXACT = 2;
const KIB = 1024;
const MIB = KIB * KIB;
const CRC_CHECK_INPUT = '123456789';
const CRC_CHECK_VALUE = 0xcbf43926;
const WIDE_LIMIT = 100 * MIB;
const GENEROUS_RATIO = 1_000_000;
const BOMB_BYTES = 10 * MIB;
const SMALL_ENTRY_BYTES = 1000;
const LYING_ACTUAL_BYTES = 100_000;
const SHARED_ENTRY_BYTES = 50_000;
const SHARED_TOTAL_BYTES = 60_000;
const PLAIN_RATIO = 200;
const EOCD_BYTES = 22;
const EOCD_DISK_OFFSET = 4;
const EOCD_TOTAL_OFFSET = 10;
const EOCD_CD_SIZE_OFFSET = 12;
const EOCD_CD_OFFSET_OFFSET = 16;
const EOCD_FIXED_AFTER_SIGNATURE_BYTES = EOCD_BYTES - 4;
const ZIP64_LOCATOR_BYTES = 20;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const ZIP64_COUNT_MARKER = 0xffff;
const ZIP64_SIZE_MARKER = 0xffffffff;
const OVERSIZED_DIRECTORY_BYTES = 1000;
const FLAG_ENCRYPTED = 1;
const METHOD_UNSUPPORTED = 14;
const WRONG_CRC = 1;
const WRONG_DECLARED_SIZE = 10;
const HONEST_STREAM_RATIO = 2;
const STREAMED_ENTRY_BYTES = 20_000;
const LOCAL_FLAGS_OFFSET = 6;
const MULTI_DISK_NUMBER = 1;
const TINY_TOTAL_BYTES = 5;
const EOCD_SIGNATURE_BYTES = [0x50, 0x4b, 0x05, 0x06];
const LOCAL_SIGNATURE_BYTE_OFFSET = 0;
const LATIN1_E_ACUTE = 0xe9;

function limitsOf(overrides: Partial<ZipExtractLimits> & { total?: number } = {}): ZipExtractLimits {
  return {
    maxEntryBytes: overrides.maxEntryBytes ?? WIDE_LIMIT,
    maxCompressionRatio: overrides.maxCompressionRatio ?? PLAIN_RATIO,
    budget: overrides.budget ?? { used: 0, max: overrides.total ?? WIDE_LIMIT }
  };
}

async function extractFirst(entries: FixtureEntry[], limits = limitsOf()): Promise<Uint8Array> {
  const zip = buildZip(entries);
  const [entry] = readZipDirectory(zip, MAX_ENTRIES);
  return extractZipEntry(zip, entry, limits, nodeInflater);
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof ZipEntryError || err instanceof ZipFormatError) return err.code;
    throw err;
  }
  return 'no error';
}

function formatCodeOf(zip: Uint8Array, maxEntries = MAX_ENTRIES): string {
  try {
    readZipDirectory(zip, maxEntries);
  } catch (err) {
    if (err instanceof ZipFormatError) return err.code;
    throw err;
  }
  return 'no error';
}

describe('crc32', () => {
  it('matches the standard check value', () => {
    expect(crc32(bytesOf(CRC_CHECK_INPUT))).toBe(CRC_CHECK_VALUE);
  });
});

describe('readZipDirectory and extractZipEntry', () => {
  it('round-trips a stored and a deflated entry', async () => {
    const stored = bytesOf('stored content');
    const deflated = bytesOf('deflated content '.repeat(50));
    const zip = buildZip([
      { name: 'a/stored.txt', data: stored, method: METHOD_STORED },
      { name: 'b.txt', data: deflated }
    ]);
    const entries = readZipDirectory(zip, MAX_ENTRIES);
    expect(entries.map((e) => e.path)).toEqual(['a/stored.txt', 'b.txt']);
    const limits = limitsOf();
    expect(await extractZipEntry(zip, entries[0], limits, nodeInflater)).toEqual(stored);
    expect(await extractZipEntry(zip, entries[1], limits, nodeInflater)).toEqual(deflated);
    expect(limits.budget.used).toBe(stored.length + deflated.length);
  });

  it('reads an empty file of either method', async () => {
    expect(await extractFirst([{ name: 'e.txt', method: METHOD_STORED }])).toEqual(new Uint8Array(0));
    expect(await extractFirst([{ name: 'e.txt' }])).toEqual(new Uint8Array(0));
  });

  it('reads an archive with no entry', () => {
    expect(readZipDirectory(buildZip([]), MAX_ENTRIES)).toEqual([]);
  });

  it('skips folder entries', () => {
    const zip = buildZip([{ name: 'folder/', method: METHOD_STORED }, { name: 'folder/x.txt', data: bytesOf('x') }]);
    expect(readZipDirectory(zip, MAX_ENTRIES).map((e) => e.path)).toEqual(['folder/x.txt']);
  });

  it('decodes names as UTF-8 when the flag is set and as Latin-1 otherwise', () => {
    const utf8 = buildZip([{ name: 'café.txt', data: bytesOf('x'), utf8: true }]);
    expect(readZipDirectory(utf8, MAX_ENTRIES)[0].path).toBe('café.txt');
    const latin1 = buildZip([{ name: 'cafe.txt', rawName: Uint8Array.from([0x63, 0x61, 0x66, LATIN1_E_ACUTE, 0x2e, 0x74, 0x78, 0x74]), data: bytesOf('x') }]);
    expect(readZipDirectory(latin1, MAX_ENTRIES)[0].path).toBe('café.txt');
  });

  it('takes the sizes from the central directory when a data descriptor follows the data', async () => {
    const data = bytesOf('described '.repeat(20));
    expect(await extractFirst([{ name: 'd.txt', data, descriptor: true }])).toEqual(data);
  });

  it('finds the end record past a comment that holds the signature', () => {
    const comment = Uint8Array.from([...EOCD_SIGNATURE_BYTES, ...new Array(EOCD_FIXED_AFTER_SIGNATURE_BYTES).fill(0), ...bytesOf('tail')]);
    const zip = buildZip([{ name: 'x.txt', data: bytesOf('x') }], { comment });
    expect(readZipDirectory(zip, MAX_ENTRIES).map((e) => e.path)).toEqual(['x.txt']);
  });

  it('refuses a file that is not an archive, or is cut short', () => {
    expect(formatCodeOf(bytesOf('not a zip at all, just text'))).toBe('not_zip');
    expect(formatCodeOf(new Uint8Array(0))).toBe('not_zip');
    const zip = buildZip([{ name: 'x.txt', data: bytesOf('x'.repeat(100)) }]);
    expect(formatCodeOf(zip.subarray(0, zip.length - TRUNCATED_BYTES))).toBe('not_zip');
  });

  it('refuses a central directory that does not start with its signature', () => {
    const zip = buildZip([{ name: 'x.txt', data: bytesOf('x') }]);
    const view = new DataView(zip.buffer);
    const eocd = zip.length - EOCD_BYTES;
    view.setUint32(view.getUint32(eocd + EOCD_CD_OFFSET_OFFSET, true), 0, true);
    expect(formatCodeOf(zip)).toBe('corrupt');
  });

  it('refuses a directory that reaches into the end record', () => {
    const zip = buildZip([{ name: 'x.txt', data: bytesOf('x') }]);
    const view = new DataView(zip.buffer);
    view.setUint32(zip.length - EOCD_BYTES + EOCD_CD_SIZE_OFFSET, OVERSIZED_DIRECTORY_BYTES, true);
    expect(formatCodeOf(zip)).toBe('corrupt');
  });

  it('refuses zip64 markers and a zip64 locator', () => {
    const counted = buildZip([{ name: 'x.txt', data: bytesOf('x') }]);
    new DataView(counted.buffer).setUint16(counted.length - EOCD_BYTES + EOCD_TOTAL_OFFSET, ZIP64_COUNT_MARKER, true);
    expect(formatCodeOf(counted)).toBe('zip64');

    const sized = buildZip([{ name: 'x.txt', data: bytesOf('x'), declaredSize: ZIP64_SIZE_MARKER }]);
    expect(formatCodeOf(sized)).toBe('zip64');

    const base = buildZip([{ name: 'x.txt', data: bytesOf('x') }]);
    const locator = new Uint8Array(ZIP64_LOCATOR_BYTES);
    new DataView(locator.buffer).setUint32(0, ZIP64_LOCATOR_SIGNATURE, true);
    const eocd = base.subarray(base.length - EOCD_BYTES);
    const withLocator = new Uint8Array(base.length + ZIP64_LOCATOR_BYTES);
    withLocator.set(base.subarray(0, base.length - EOCD_BYTES));
    withLocator.set(locator, base.length - EOCD_BYTES);
    withLocator.set(eocd, base.length - EOCD_BYTES + ZIP64_LOCATOR_BYTES);
    expect(formatCodeOf(withLocator)).toBe('zip64');
  });

  it('refuses an archive split over several disks', () => {
    const zip = buildZip([{ name: 'x.txt', data: bytesOf('x') }]);
    new DataView(zip.buffer).setUint16(zip.length - EOCD_BYTES + EOCD_DISK_OFFSET, MULTI_DISK_NUMBER, true);
    expect(formatCodeOf(zip)).toBe('multi_disk');
  });

  it('refuses more entries than the limit', () => {
    const zip = buildZip([{ name: 'a', data: bytesOf('a') }, { name: 'b', data: bytesOf('b') }]);
    expect(formatCodeOf(zip, ENTRY_COUNT_BELOW)).toBe('too_many_entries');
    expect(formatCodeOf(zip, ENTRY_COUNT_EXACT)).toBe('no error');
  });

  it('refuses an encrypted entry and an unsupported method', async () => {
    expect(await codeOf(extractFirst([{ name: 'x', data: bytesOf('x'), flags: FLAG_ENCRYPTED }]))).toBe('encrypted');
    expect(await codeOf(extractFirst([{ name: 'x', data: bytesOf('x'), method: METHOD_UNSUPPORTED, rawData: bytesOf('x') }]))).toBe('method');
  });

  it('refuses a local header that disagrees with the directory', async () => {
    expect(await codeOf(extractFirst([{ name: 'real.txt', data: bytesOf('x'), localName: 'other.txt' }]))).toBe('corrupt');
    const zip = buildZip([{ name: 'x.txt', data: bytesOf('x') }]);
    const [entry] = readZipDirectory(zip, MAX_ENTRIES);
    zip[entry.localOffset + LOCAL_SIGNATURE_BYTE_OFFSET] = 0;
    expect(await codeOf(extractZipEntry(zip, entry, limitsOf(), nodeInflater))).toBe('corrupt');
  });

  it('refuses a bad CRC', async () => {
    expect(await codeOf(extractFirst([{ name: 'x.txt', data: bytesOf('hello'), declaredCrc: WRONG_CRC }]))).toBe('crc');
    expect(await codeOf(extractFirst([{ name: 'x.txt', data: bytesOf('hello'), method: METHOD_STORED, declaredCrc: WRONG_CRC }]))).toBe('crc');
  });

  it('refuses a compression bomb by its ratio before inflating', async () => {
    const bomb = new Uint8Array(BOMB_BYTES);
    expect(await codeOf(extractFirst([{ name: 'bomb.bin', data: bomb }]))).toBe('ratio');
  });

  it('refuses an entry over the size limit', async () => {
    const data = bytesOf('y'.repeat(SMALL_ENTRY_BYTES * 2));
    const limits = limitsOf({ maxEntryBytes: SMALL_ENTRY_BYTES, maxCompressionRatio: GENEROUS_RATIO });
    expect(await codeOf(extractFirst([{ name: 'big', data }], limits))).toBe('too_large');
    expect(await codeOf(extractFirst([{ name: 'big', data, method: METHOD_STORED }], limits))).toBe('too_large');
  });

  it('stops an entry that inflates past what the directory declares', async () => {
    const actual = new Uint8Array(LYING_ACTUAL_BYTES);
    const limits = limitsOf({ maxEntryBytes: SMALL_ENTRY_BYTES, maxCompressionRatio: GENEROUS_RATIO });
    const lying = [{ name: 'liar.bin', data: actual, declaredSize: WRONG_DECLARED_SIZE }];
    expect(await codeOf(extractFirst(lying, limits))).toBe('too_large');
    // Under the limit, the surplus is still a mismatch with the declared size.
    const mismatch = [{ name: 'liar.bin', data: new Uint8Array(UNDER_LIMIT_BYTES), declaredSize: WRONG_DECLARED_SIZE }];
    expect(await codeOf(extractFirst(mismatch, limits))).toBe('corrupt');
  });

  it('counts overlapping entries against one shared total', async () => {
    const data = new Uint8Array(SHARED_ENTRY_BYTES);
    const zip = buildZip([
      { name: 'one.bin', data },
      { name: 'one.bin', data, shareLocalOf: 0, declaredSize: 1 }
    ]);
    const entries = readZipDirectory(zip, MAX_ENTRIES);
    const limits = limitsOf({ maxCompressionRatio: GENEROUS_RATIO, total: SHARED_TOTAL_BYTES });
    expect((await extractZipEntry(zip, entries[0], limits, nodeInflater)).length).toBe(SHARED_ENTRY_BYTES);
    expect(await codeOf(extractZipEntry(zip, entries[1], limits, nodeInflater))).toBe('total');
    expect(limits.budget.used).toBeGreaterThan(SHARED_TOTAL_BYTES);
  });

  it('refuses a declared size that cannot fit the remaining total', async () => {
    const limits = limitsOf({ total: TINY_TOTAL_BYTES });
    expect(await codeOf(extractFirst([{ name: 'x', data: bytesOf('0123456789'), method: METHOD_STORED }], limits))).toBe('total');
  });

  it('refuses corrupt deflate data and data cut short', async () => {
    const garbage = Uint8Array.from([0xff, 0xff, 0xff, 0xff]);
    expect(await codeOf(extractFirst([{ name: 'x', data: bytesOf('abcd'), rawData: garbage }]))).toBe('corrupt');
    const zip = buildZip([{ name: 'x.txt', data: bytesOf('x'.repeat(5000)) }]);
    const [entry] = readZipDirectory(zip, MAX_ENTRIES);
    const cut = { ...entry, compressedSize: entry.compressedSize - 1 };
    expect(await codeOf(extractZipEntry(zip, cut, limitsOf({ maxCompressionRatio: GENEROUS_RATIO }), nodeInflater))).toBe('corrupt');
  });

  it('stops the stream at the ratio when the declared size looks honest', async () => {
    const data = new Uint8Array(STREAMED_ENTRY_BYTES);
    const limits = limitsOf({ maxCompressionRatio: HONEST_STREAM_RATIO });
    // The declared size lies low, so the check made before inflating passes and only the running count can stop it.
    expect(await codeOf(extractFirst([{ name: 'z.bin', data, declaredSize: WRONG_DECLARED_SIZE }], limits))).toBe('ratio');
  });

  it('refuses an entry whose local header carries the encryption flag', async () => {
    const zip = buildZip([{ name: 'x.txt', data: bytesOf('x') }]);
    const [entry] = readZipDirectory(zip, MAX_ENTRIES);
    new DataView(zip.buffer).setUint16(entry.localOffset + LOCAL_FLAGS_OFFSET, FLAG_ENCRYPTED, true);
    expect(await codeOf(extractZipEntry(zip, entry, limitsOf(), nodeInflater))).toBe('encrypted');
  });
});

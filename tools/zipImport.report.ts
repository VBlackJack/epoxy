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
 * Zip import measurement: every .zip under a folder is expanded with the real limits of game.json, then the
 * importers of the chosen group read the expanded files the way the game does (without the UI). Local only: the report
 * holds counts and file names, never maps.
 *
 *   ZIP_DIR      root of the archives, read recursively (default: local/levels)
 *   ZIP_OUT_DIR  where the report goes (default: local/reports)
 *
 * Writes zip-import.md and zip-import.json. Run with:
 *   npm run report:zip
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';

vi.mock('../src/audio/AudioManager', () => import('../src/test/silentAudio'));

import { ConfigRegistry } from '../src/config/ConfigRegistry';
import { readZipDirectory } from '../src/formats/ZipReader';
import { decodeXsbCollection } from '../src/formats/XsbCodec';
import { decodeImportedDat } from '../src/packs/datProfiles';
import { browserStreams } from '../src/packs/shareLink';
import { loadTestConfigs } from '../src/test/loadTestConfigs';
import { importCc3dSelection, importDiggySelection } from '../src/ui/cc3dImport';
import { formatMegabytes } from '../src/ui/importLimits';
import { importCc2Selection } from '../src/ui/cc2Import';
import { expandZipFile, type ZipExpansion, type ZipOutcome } from '../src/ui/zipImport';
import { datSetLimitsFrom } from '../src/ui/datSetImport';
import { table } from './reportUtil';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NEWLINE = String.fromCharCode(10);
const ZIP_EXTENSION = '.zip';
const RATIO_DIGITS = 1;
const OUTCOMES: readonly ZipOutcome[] = ['routed', 'ignored', 'junk', 'refused'];
const NOT_APPLICABLE = '-';
const IGNORED_SAMPLE_MAX = 6;

interface ArchiveRow {
  archive: string;
  archiveBytes: number;
  entries: number;
  uncompressedBytes: number;
  largestRatio: number;
  outcomes: Record<ZipOutcome, number>;
  refusals: Record<string, number>;
  ignoredExtensions: Record<string, number>;
  group: string;
  levelsImported: number;
  note: string;
}

function listZips(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.toLowerCase().endsWith(ZIP_EXTENSION)) found.push(full);
    }
  };
  walk(root);
  return found.sort();
}

function tallyBy<T>(items: readonly T[], key: (item: T) => string | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items) {
    const k = key(item);
    if (k !== undefined) out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

/** Runs the importers of the chosen group on the expanded files; returns the number of levels and a note. */
async function importGroup(result: Extract<ZipExpansion, { ok: true }>): Promise<{ levels: number; note: string }> {
  const maxBytes = ConfigRegistry.getGame().import.maxFileBytes;
  switch (result.group) {
    case 'cc2': {
      const imported = await importCc2Selection(result.files, maxBytes, formatMegabytes, ConfigRegistry.getLevelSizeBounds());
      const s = imported.summary;
      return { levels: imported.levels.length, note: `exact ${s.exact}, approx ${s.approx}, lost ${s.lost}, unreadable ${s.skipped}, too large ${s.tooLarge}` };
    }
    case 'cc3d': {
      const imported = await importCc3dSelection(result.files, maxBytes, result.packName);
      return { levels: imported.levels.length, note: `unreadable files ${imported.skipped}` };
    }
    case 'diggy': {
      const imported = await importDiggySelection(result.files, maxBytes, result.packName);
      return { levels: imported.levels.length, note: `skipped ${imported.skipped}` };
    }
    case 'single': {
      const file = result.files[0];
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.dat') || lower.endsWith('.ccl')) {
        const levels = await decodeImportedDat(await file.arrayBuffer(), result.packName);
        return { levels: levels.length, note: file.name };
      }
      if (lower.endsWith('.xsb') || lower.endsWith('.sok')) {
        const decoded = decodeXsbCollection(await file.text(), result.packName);
        return { levels: decoded.levels.length, note: `${file.name}, skipped ${decoded.skipped.length}` };
      }
      return { levels: 0, note: `${file.name}: routed, not decoded by this tool` };
    }
  }
}

function describeRecord(record: Record<string, number>, limit = Number.POSITIVE_INFINITY): string {
  const parts = Object.entries(record)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k} ${v}`);
  if (parts.length === 0) return NOT_APPLICABLE;
  return parts.length > limit ? `${parts.slice(0, limit).join(', ')}, ...` : parts.join(', ');
}

it('expands every local zip with the real limits and imports its chosen group', async () => {
  const dir = resolve(process.env.ZIP_DIR ?? join(ROOT, 'local', 'levels'));
  if (!existsSync(dir)) {
    console.warn(`No archive folder at ${dir}; set ZIP_DIR to measure zip imports.`);
    return;
  }
  const outDir = resolve(process.env.ZIP_OUT_DIR ?? join(ROOT, 'local', 'reports'));
  const zips = listZips(dir);
  if (zips.length === 0) {
    console.warn(`No .zip under ${dir}.`);
    return;
  }

  loadTestConfigs();
  const config = ConfigRegistry.getGame().import;
  const limits = { ...config.zip, maxFileBytes: config.maxFileBytes, datSet: datSetLimitsFrom(config) };
  const rows: ArchiveRow[] = [];
  for (const path of zips) {
    const bytes = new Uint8Array(readFileSync(path));
    const name = relative(dir, path).split('\\').join('/');
    const row: ArchiveRow = {
      archive: name,
      archiveBytes: bytes.length,
      entries: 0,
      uncompressedBytes: 0,
      largestRatio: 0,
      outcomes: { routed: 0, ignored: 0, junk: 0, refused: 0 },
      refusals: {},
      ignoredExtensions: {},
      group: NOT_APPLICABLE,
      levelsImported: 0,
      note: ''
    };
    try {
      const directory = readZipDirectory(bytes, limits.maxEntries);
      row.entries = directory.length;
      row.uncompressedBytes = directory.reduce((sum, e) => sum + e.uncompressedSize, 0);
      row.largestRatio = directory.reduce((max, e) => Math.max(max, e.compressedSize === 0 ? 0 : e.uncompressedSize / e.compressedSize), 0);
    } catch (err) {
      row.note = `directory: ${(err as Error).message}`;
    }
    const result = await expandZipFile(
      { name: path.split(/[\\/]/).pop() ?? path, size: bytes.length, arrayBuffer: () => Promise.resolve(bytes.slice().buffer) },
      limits,
      browserStreams().createDecompressor
    );
    if (result.report) {
      row.outcomes = result.report.counts;
      row.refusals = tallyBy(result.report.entries, (e) => e.reason);
      row.ignoredExtensions = tallyBy(result.report.entries.filter((e) => e.outcome === 'ignored'), (e) => e.extension || '(none)');
    }
    if (result.ok) {
      const imported = await importGroup(result);
      row.group = result.group;
      row.levelsImported = imported.levels;
      row.note = [row.note, imported.note].filter(Boolean).join('; ');
    } else {
      row.note = [row.note, `not imported: ${result.error}${'count' in result && result.count ? ` (${result.count} level files)` : ''}`].filter(Boolean).join('; ');
    }
    rows.push(row);
  }

  const lines = [
    '# Zip import report',
    '',
    `Archives read from ${dir.split('\\').join('/')}. Limits: ${JSON.stringify(limits)}.`,
    '',
    ...table(
      ['archive', 'entries', 'packed', 'unpacked', 'largest ratio', 'group', 'levels', ...OUTCOMES],
      rows.map((r) => [
        r.archive,
        r.entries,
        r.archiveBytes,
        r.uncompressedBytes,
        r.largestRatio.toFixed(RATIO_DIGITS),
        r.group,
        r.levelsImported,
        ...OUTCOMES.map((o) => r.outcomes[o])
      ])
    ),
    '',
    '## Details',
    '',
    ...rows.flatMap((r) => [
      `### ${r.archive}`,
      '',
      `- ignored by type: ${describeRecord(r.ignoredExtensions, IGNORED_SAMPLE_MAX)}`,
      `- refusals: ${describeRecord(r.refusals)}`,
      `- import: ${r.note || NOT_APPLICABLE}`,
      ''
    ])
  ];
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'zip-import.md'), lines.join(NEWLINE), 'utf8');
  writeFileSync(join(outDir, 'zip-import.json'), JSON.stringify({ limits, rows }, null, 2), 'utf8');
  console.log(`zip import report: ${rows.length} archives, written to ${outDir}`);
  expect(rows.length).toBeGreaterThan(0);
});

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
 * Pack sweep: every pack found on this machine goes through the player's own import entry point (handleImportedFiles,
 * the code behind the "Import a pack" button, archives included), then every level it gives is walked by the engine
 * fuzz of the engine that plays it. Per pack it lists what fails to import, what crashes, what draws as a placeholder
 * tile and what breaks an engine invariant. Local only: the report holds counts, file names and level numbers, never maps.
 *
 *   SWEEP_LEVELS_DIR  root of the local corpora (default: local/levels); entries two folders down are the packs
 *   SWEEP_PACKS_DIR   folder of ready-to-import pack files (default: local/packs); entries one folder down are the packs
 *   SWEEP_OUT_DIR     where the report goes (default: local/reports)
 *   SWEEP_FILTER      optional substring: only packs whose path contains it
 *   SWEEP_EXCLUDE     comma list of substrings: packs whose path contains one are left out (default: sokoban, Sokoban)
 *   SWEEP_STEPS       fuzz inputs per level (default 200); 0 imports only
 *   SWEEP_SEED        fuzz seed (default "sweep")
 *   SWEEP_RESUME      "1" keeps the rows of pack-sweep.json and sweeps only the packs it lacks (the JSON is written after every pack)
 *
 * Writes pack-sweep.json and pack-sweep.md. Run with:
 *   npm run report:sweep
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';

const dialogs: string[] = [];
vi.mock('../src/audio/AudioManager', () => import('../src/test/silentAudio'));
vi.mock('../src/ui/choiceDialog', () => ({
  choiceDialog: (options: { message?: string }) => {
    dialogs.push(options.message ?? '');
    return Promise.resolve(null);
  }
}));
vi.mock('../src/storage/Cc2SourceStorage', () => ({ Cc2SourceStorage: { putAll: () => Promise.resolve(true) } }));

import { ConfigRegistry } from '../src/config/ConfigRegistry';
import type { CompiledLevel } from '../src/core/types';
import { isCc2Id } from '../src/render/cc2Placeholder';
import { loadTestConfigs } from '../src/test/loadTestConfigs';
import { Cc3dFuzzAdapter } from '../src/test/engineFuzz/cc3dEngineAdapter';
import type { FuzzEngineAdapter } from '../src/test/engineFuzz/fuzzAdapter';
import { fuzzLevel } from '../src/test/engineFuzz/fuzzRunner';
import { GameEngineFuzzAdapter } from '../src/test/engineFuzz/gameEngineAdapter';
import { LynxFuzzAdapter } from '../src/test/engineFuzz/lynxEngineAdapter';
import { isCc2FileName } from '../src/ui/cc2Import';
import { handleImportedFiles } from '../src/ui/packImport';
import { table } from './reportUtil';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NEWLINE = String.fromCharCode(10);
const DEFAULT_STEPS = 200;
const DEFAULT_EXCLUDE = 'sokoban,Sokoban';
/** A full sweep of every local pack takes hours. */
const SWEEP_TIMEOUT_MS = 6 * 3600000;
const FAILURES_LISTED_PER_PACK = 8;
/** Level files a folder unit is made of; any other file in the folder stays out, as the folder picker keeps it out. */
const FOLDER_LEVEL_EXTENSIONS = ['.c2m', '.c2g', '.xml'];
/** Files at pack depth that are not packs. */
const NOT_A_PACK = [/\.md$/i, /\.txt$/i, /^_/];

interface FileUnit {
  name: string;
  size: number;
  webkitRelativePath?: string;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
}

interface PackRow {
  pack: string;
  files: number;
  imported: boolean;
  status: string[];
  dialogs: string[];
  levels: number;
  skipped: number;
  engines: Record<string, number>;
  crashes: string[];
  invariants: string[];
  placeholderLevels: string[];
  unknownIdLevels: string[];
  ms: number;
}

const envDir = (name: string, fallback: string): string => resolve(process.env[name] ?? fallback);

function fileUnit(path: string, relativePath?: string): FileUnit {
  return {
    name: basename(path),
    size: statSync(path).size,
    ...(relativePath ? { webkitRelativePath: relativePath } : {}),
    arrayBuffer: () => {
      const bytes = readFileSync(path);
      return Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    },
    text: () => Promise.resolve(readFileSync(path, 'utf8'))
  };
}

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/** A folder holds level files of its own, or only folders that each do (a set of packs, expanded). */
function folderUnits(dir: string): string[] {
  const direct = readdirSync(dir, { withFileTypes: true });
  if (direct.some((e) => e.isFile() && FOLDER_LEVEL_EXTENSIONS.some((ext) => e.name.toLowerCase().endsWith(ext)))) return [dir];
  const subDirs = direct.filter((e) => e.isDirectory()).map((e) => join(dir, e.name));
  if (subDirs.length > 0 && direct.every((e) => e.isDirectory())) {
    // A CC2 game folder keeps its levels in numbered subfolders under one script: it stays one pack.
    if (walkFiles(dir).some((f) => f.toLowerCase().endsWith('.c2g'))) return [dir];
    return subDirs.flatMap(folderUnits);
  }
  return [dir];
}

/** The packs under the corpus roots: each entry at pack depth is one, a folder of packs gives each of its folders. */
function packUnits(levelsDir: string, packsDir: string): string[] {
  const units: string[] = [];
  const atDepth = (dir: string, depth: number): void => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (NOT_A_PACK.some((pattern) => pattern.test(entry.name))) continue;
      const full = join(dir, entry.name);
      if (depth > 0) {
        if (entry.isDirectory()) atDepth(full, depth - 1);
        continue;
      }
      if (entry.isDirectory()) units.push(...folderUnits(full));
      else units.push(full);
    }
  };
  atDepth(levelsDir, 2);
  atDepth(packsDir, 1);
  return units.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/** The files a player hands the import for this pack: one file, or the level files of a folder with their paths. */
function selectionOf(unit: string): FileUnit[] {
  if (!statSync(unit).isDirectory()) return [fileUnit(unit)];
  const parent = dirname(unit);
  const files = walkFiles(unit).filter((f) => FOLDER_LEVEL_EXTENSIONS.some((ext) => f.toLowerCase().endsWith(ext)));
  // CC2 goes through the folder picker (paths kept); CC3D XML files are picked together, without paths.
  const cc2 = files.some((f) => isCc2FileName(basename(f)));
  return files
    .filter((f) => !cc2 || isCc2FileName(basename(f)))
    .map((f) => fileUnit(f, cc2 ? relative(parent, f).split('\\').join('/') : undefined));
}

function engineOf(level: CompiledLevel): { name: string; create: () => FuzzEngineAdapter } {
  if (level.ruleset === 'lynx') {
    const flavor = level.rulesProfile === 'cclp' ? 'cclp' : 'lynx';
    return { name: flavor === 'cclp' ? 'CclpEngine' : 'LynxEngine', create: () => new LynxFuzzAdapter(flavor, level) };
  }
  if (level.ruleset === 'cc3d') return { name: 'Cc3dEngine', create: () => new Cc3dFuzzAdapter(level) };
  return { name: 'GameEngine', create: () => new GameEngineFuzzAdapter(level) };
}

/** Every id the renderer draws for a level: terrain, items and entities. */
function idsOf(level: CompiledLevel): Set<string> {
  const ids = new Set<string>();
  for (const row of level.terrain) for (const id of row) ids.add(id);
  for (const row of level.items) for (const id of row) if (id) ids.add(id);
  for (const entity of level.entities) ids.add(entity.type);
  return ids;
}

/** Ids with a tile definition (Epoxy, CC3D or reserved CC2) or a monster definition; any other id draws as floor. */
function knownIds(): Set<string> {
  const known = new Set<string>([
    ...Object.keys(ConfigRegistry.getTiles().tiles),
    ...Object.keys(ConfigRegistry.getCc3dTiles().tiles),
    ...Object.keys(ConfigRegistry.getCc2Tiles().tiles)
  ]);
  for (const id of Object.keys(ConfigRegistry.getMonsters().entities)) known.add(id);
  return known;
}

const levelLabel = (level: CompiledLevel, index: number): string => `${index + 1} ${level.customTitle ?? level.id}`.slice(0, 48);

it('sweeps every local pack through the player import and the engines', async () => {
  loadTestConfigs();
  const levelsDir = envDir('SWEEP_LEVELS_DIR', join(ROOT, 'local', 'levels'));
  const packsDir = envDir('SWEEP_PACKS_DIR', join(ROOT, 'local', 'packs'));
  const outDir = envDir('SWEEP_OUT_DIR', join(ROOT, 'local', 'reports'));
  const filter = process.env.SWEEP_FILTER ?? '';
  const exclude = (process.env.SWEEP_EXCLUDE ?? DEFAULT_EXCLUDE).split(',').filter((part) => part.length > 0);
  const steps = Number(process.env.SWEEP_STEPS ?? DEFAULT_STEPS);
  const seed = process.env.SWEEP_SEED ?? 'sweep';
  mkdirSync(outDir, { recursive: true });
  const progress = join(outDir, 'pack-sweep-progress.log');
  if (process.env.SWEEP_RESUME !== '1') writeFileSync(progress, '');
  const known = knownIds();

  const jsonPath = join(outDir, 'pack-sweep.json');
  const rows: PackRow[] = process.env.SWEEP_RESUME === '1' && existsSync(jsonPath) ? (JSON.parse(readFileSync(jsonPath, 'utf8')) as PackRow[]) : [];
  const done = new Set(rows.map((r) => r.pack));
  const units = packUnits(levelsDir, packsDir).filter((u) => u.includes(filter) && !exclude.some((part) => u.includes(part)));
  for (const unit of units) {
    const started = Date.now();
    const label = relative(dirname(levelsDir), unit);
    if (done.has(label)) continue;
    const status: string[] = [];
    dialogs.length = 0;
    const captured: { levels: CompiledLevel[]; skipped: number } = { levels: [], skipped: 0 };
    const selection = selectionOf(unit);
    const errors: string[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      errors.push(args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : String(a))).join(' '));
    });
    try {
      await handleImportedFiles(
        {
          showStatus: (message) => { status.push(message); },
          finishPackImport: (_name, levels, skipped) => {
            captured.levels = levels;
            captured.skipped = skipped;
            return Promise.resolve();
          },
          tryImportPackFile: async (text) => {
            const result = await ConfigRegistry.importPackJson(text);
            if (result.ok) {
              captured.levels = result.pack.levels as CompiledLevel[];
              captured.skipped = result.dropped ?? 0;
              return true;
            }
            if (result.error === 'format' || result.error === 'malformed') return false;
            status.push(`pack json refused: ${result.error}`);
            return true;
          }
        },
        selection as unknown as File[]
      );
    } catch (error) {
      status.push(`THROW ${(error as Error).message}`);
    } finally {
      spy.mockRestore();
    }
    const row: PackRow = {
      pack: label,
      files: selection.length,
      imported: captured.levels.length > 0,
      status: [...status, ...errors],
      dialogs: [...dialogs],
      levels: captured.levels.length,
      skipped: captured.skipped,
      engines: {},
      crashes: [],
      invariants: [],
      placeholderLevels: [],
      unknownIdLevels: [],
      ms: 0
    };
    captured.levels.forEach((level, index) => {
      const engine = engineOf(level);
      row.engines[engine.name] = (row.engines[engine.name] ?? 0) + 1;
      const ids = idsOf(level);
      if ([...ids].some(isCc2Id)) row.placeholderLevels.push(`${levelLabel(level, index)} [${[...ids].filter(isCc2Id).join(' ')}]`);
      if (known.size > 0) {
        const unknown = [...ids].filter((id) => !known.has(id) && !isCc2Id(id));
        if (unknown.length > 0) row.unknownIdLevels.push(`${levelLabel(level, index)} [${unknown.join(' ')}]`);
      }
      if (steps <= 0) return;
      try {
        const outcome = fuzzLevel(engine.create, level.id, { seed, steps, maxShrinkRuns: 60 });
        if (outcome.failure) {
          const line = `${levelLabel(level, index)}: ${outcome.failure.kind} ${outcome.failure.detail ?? ''}`.slice(0, 300);
          (outcome.failure.kind === 'throw' ? row.crashes : row.invariants).push(line);
        }
      } catch (error) {
        row.crashes.push(`${levelLabel(level, index)}: load ${(error as Error).message}`.slice(0, 300));
      }
    });
    row.ms = Date.now() - started;
    rows.push(row);
    writeFileSync(jsonPath, JSON.stringify(rows, null, 2));
    writeFileSync(progress, `${label}: ${row.levels} levels, ${row.crashes.length} crash, ${row.invariants.length} inv, ${row.ms} ms${NEWLINE}`, {
      flag: 'a'
    });
  }

  const lines: string[] = ['# Pack sweep', '', `Generated by \`npm run report:sweep\` (${steps} fuzz inputs per level, seed ${seed}). Counts only, no level data.`, ''];
  lines.push(
    ...table(
      ['pack', 'files', 'imported', 'levels', 'skipped', 'engines', 'crash', 'invariant', 'placeholder tiles', 'unknown ids', 's'],
      rows.map((r) => [
        r.pack,
        String(r.files),
        r.imported ? 'yes' : 'NO',
        String(r.levels),
        String(r.skipped),
        Object.entries(r.engines)
          .map(([k, v]) => `${k} ${v}`)
          .join(', '),
        String(r.crashes.length),
        String(r.invariants.length),
        String(r.placeholderLevels.length),
        String(r.unknownIdLevels.length),
        (r.ms / 1000).toFixed(0)
      ])
    )
  );
  lines.push('', '## Details', '');
  for (const r of rows) {
    const detail = [
      ...r.status.map((s) => `status: ${s}`),
      ...r.dialogs.map((s) => `report: ${s.slice(0, 400)}`),
      ...r.crashes.slice(0, FAILURES_LISTED_PER_PACK).map((s) => `crash: ${s}`),
      ...r.invariants.slice(0, FAILURES_LISTED_PER_PACK).map((s) => `invariant: ${s}`),
      ...r.placeholderLevels.slice(0, FAILURES_LISTED_PER_PACK).map((s) => `placeholder: ${s}`),
      ...r.unknownIdLevels.slice(0, FAILURES_LISTED_PER_PACK).map((s) => `unknown: ${s}`)
    ];
    if (detail.length === 0) continue;
    lines.push(`### ${r.pack}`, '', ...detail.map((d) => `- ${d}`), '');
  }
  writeFileSync(join(outDir, 'pack-sweep.md'), lines.join(NEWLINE));
  expect(rows.length).toBeGreaterThan(0);
}, SWEEP_TIMEOUT_MS);

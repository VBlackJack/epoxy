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
 * Compatibility matrix: one row per level pack found on this machine, read through the same import paths as the game
 * (decodeImportedDat for .DAT/.CCL, convertC2mBytes for CC2 folders, decodeCc3dFiles + convertImportedLevels for CC3D
 * XML folders; the bundled .DAT files, which the game loads from the game.json ultimatePacks descriptors, are decoded the
 * import way, which gives the same ruleset and profile today), with the engine each level gets, the aids it keeps, and the replays that win. Local only: the report
 * holds counts and file names, never maps. Licensed packs that are absent are skipped with a note.
 *
 *   COMPAT_LEVELS_DIR  root of the local corpora (default: local/levels); its free/ and licensed/ folders are walked
 *   COMPAT_TWS_DIR     extra folder of Tile World solution files (default: local/tws); .tws under the levels root count too
 *   COMPAT_OUT_DIR     where the report goes (default: local/reports)
 *   COMPAT_FILTER      optional substring: only packs whose name contains it
 *   COMPAT_REPLAYS     "0" skips every replay (fast inventory)
 *
 * Writes compat-matrix.json and compat-matrix.md. Run with:
 *   npm run report:compat
 */

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';

vi.mock('../src/audio/AudioManager', () => import('../src/test/silentAudio'));

import { ConfigRegistry } from '../src/config/ConfigRegistry';
import { EngineSelector } from '../src/core/EngineSelector';
import { featuresFor, type RulesetFeatures } from '../src/core/RulesetFeatures';
import { isConvertedCc3dLevel } from '../src/core/cc3d/cc3dConstants';
import { LevelValidator, UNGATED_CHIPS_ISSUE_KEY } from '../src/core/LevelValidator';
import { createTwsPlayer, isTwsLoadTarget, matchTwsRecord, twsVerdict } from '../src/core/cclp/twsReplay';
import { isClassicCc1Level, usesCc2Engine } from '../src/core/epoxy/ccRules';
import type { CompiledLevel } from '../src/core/types';
import { decodeC2m } from '../src/formats/C2mCodec';
import { decodeCc3dFiles } from '../src/formats/Cc3dXmlCodec';
import { cc2ReplaySections } from '../src/formats/cc2Model';
import { decodeCc2Replay } from '../src/formats/cc2Replay';
import { checkCc2ReplayBest } from '../src/formats/cc2ReplayCheck';
import { parseTwsIndex, type TwsIndex } from '../src/formats/TwsCodec';
import { isOfficialCc1 } from '../src/packs/datProfiles';
import { decodeImportedDat } from '../src/packs/datProfiles';
import { loadTestConfigs } from '../src/test/loadTestConfigs';
import { convertC2mBytes, isImportJunkPath } from '../src/ui/cc2Import';
import { convertImportedLevels } from '../src/ui/cc3dImport';
import { pct, table } from './reportUtil';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NEWLINE = String.fromCharCode(10);
const CORPUS_FOLDERS = ['free', 'licensed'] as const;
const BUNDLED_DIR = join(ROOT, 'public', 'packs');
const LICENSED_FOLDER = 'licensed';
const DAT_EXTENSIONS = ['.dat', '.ccl'];
const C2M_EXTENSION = '.c2m';
const C2G_EXTENSION = '.c2g';
const XML_EXTENSION = '.xml';
const TWS_EXTENSION = '.tws';
/** Extensions the pack import accepts (index.html pack-file-input). A .tws picked there is ignored with a note; solutions load through the separate tws-file-input. */
const ACCEPTED_EXTENSIONS = ['.dat', '.ccl', '.dac', '.ccx', '.tws', '.json', '.har', '.xsb', '.sok', '.xml', '.c2m', '.c2g', '.zip'];
const TWS_INPUT_EXTENSIONS = ['.tws'];
/** Level-file formats of the CC family that the import refuses today, with why; checked against ACCEPTED_EXTENSIONS. */
const REFUSED_FORMATS: ReadonlyArray<readonly [string, string]> = [
  ['.dat of CC2 levels', 'no CC2 reading of a .dat: a CC1-format .dat of CC2 levels plays as a CC1 set'],
  ['.dat with header 0x0003AAAC', 'pgchip ice block pack: refused with its own message (the Lynx engines do not play code 0x38); any other unknown header is refused with the unknown header message'],
  ['.tws picked with a pack', 'ignored with a note in the import report: solutions load with the solutions button of the pack'],
  ['.dac ruleset=ms', 'the .dac is read (file and ruleset); the engine is not changed, and the report says the set plays with Lynx rules'],
  ['.tws (MS ruleset)', 'parsed, but refused for replay on a level (matchTwsRecord: ms_ruleset)'],
  ['.tws (mouse moves)', 'parsed, record refused (MS mouse moves cannot be played)'],
  ['.xml (other than CC3D)', 'only the CC3D XML schema is decoded']
];
const DAT_MAGIC_LYNX = 0x0102aaac;
const DAT_COUNT_OFFSET = 4;
const MAX_REPLAY_TICKS = 400000;
/** Files of a refused format the corpus scan looks for. */
const REFUSED_SCAN_EXTENSIONS: readonly string[] = [];
const AID_KEYS = ['tapToPath', 'objectiveMarker', 'blockHint', 'solutionReplay', 'itemDrop'] as const satisfies ReadonlyArray<keyof RulesetFeatures>;

type Format = 'dat' | 'c2m' | 'cc3d-xml';

interface ReplayTally {
  kind: string;
  available: number;
  won: number;
  /** False when the replays were counted but not played (COMPAT_REPLAYS=0): left out of the headline. */
  played?: boolean;
  note?: string;
}

interface Row {
  pack: string;
  source: 'bundled' | 'free' | 'licensed';
  path: string;
  format: Format;
  headerRuleset: string;
  readAs: string;
  engines: Record<string, number>;
  levelsInFile: number;
  levelsImported: number;
  levelsDropped: number;
  dropReasons: string[];
  coverage?: { exact: number; approx: number; lost: number; invalid: number };
  /** Converted CC3D levels with chips out of reach that are not invalid, their exit being reached. */
  chipsShort?: number;
  replays: ReplayTally[];
  aids: Record<(typeof AID_KEYS)[number], number>;
  notes: string[];
}

const envDir = (name: string, fallback: string): string => resolve(process.env[name] ?? fallback);
const lower = (p: string): string => p.toLowerCase();
const hasExt = (name: string, exts: readonly string[]): boolean => exts.some((e) => lower(name).endsWith(e));

function walk(dir: string, visit: (full: string, isDir: boolean) => boolean | void): void {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (visit(full, true) !== false) walk(full, visit);
    } else visit(full, false);
  }
}

function filesIn(dir: string, ext: string, recursive: boolean): string[] {
  const out: string[] = [];
  if (recursive) walk(dir, (full, isDir) => void (!isDir && lower(full).endsWith(ext) && out.push(full)));
  else for (const name of readdirSync(dir)) if (lower(name).endsWith(ext) && statSync(join(dir, name)).isFile()) out.push(join(dir, name));
  return out.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/** Name of the engine that plays a level, as EngineSelector and the Epoxy rule switches choose it. */
function engineLabel(level: CompiledLevel): string {
  if (level.ruleset === 'lynx') return level.rulesProfile === 'cclp' ? 'CclpEngine (Lynx + CCLP modules)' : 'SeededLynxEngine';
  if (level.ruleset === 'cc3d') return 'Cc3dEngine';
  if (isConvertedCc3dLevel(level)) return 'GameEngine (converted CC3D)';
  if (usesCc2Engine(level)) return 'GameEngine (CC2 rules)';
  if (isClassicCc1Level(level)) return 'GameEngine (classic CC1 rules)';
  return 'GameEngine (Epoxy)';
}

function engineCounts(levels: readonly CompiledLevel[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const level of levels) counts[engineLabel(level)] = (counts[engineLabel(level)] ?? 0) + 1;
  return counts;
}

function aidCounts(levels: readonly CompiledLevel[]): Row['aids'] {
  const aids = Object.fromEntries(AID_KEYS.map((k) => [k, 0])) as Row['aids'];
  for (const level of levels) {
    const f = featuresFor(level);
    for (const key of AID_KEYS) if (f[key]) aids[key]++;
  }
  return aids;
}

interface TwsFile {
  path: string;
  index: TwsIndex;
}

function loadTwsFiles(dirs: readonly string[]): { files: TwsFile[]; refused: string[] } {
  const limits = ConfigRegistry.getGame().twsReplay;
  const files: TwsFile[] = [];
  const refused: string[] = [];
  const seen = new Set<string>();
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const path of filesIn(dir, TWS_EXTENSION, true)) {
      if (seen.has(path)) continue;
      seen.add(path);
      try {
        files.push({ path, index: parseTwsIndex(new Uint8Array(readFileSync(path)), limits) });
      } catch (error) {
        refused.push(`${basename(path)}: ${(error as Error).message}`);
      }
    }
  }
  return { files, refused };
}

const stemOf = (p: string): string => lower(basename(p, extname(p)));

/** Prefixes and suffixes around a set name in solution file names (public_CCLP1-lynx.dac.tws). */
const TWS_NAME_NOISE = [/^public_/, /\.tws$/, /\.dac$/, /\.dat$/, /-(lynx|ms)$/];

/** A set name reduced to what a .DAT file stem holds: "public_CCLP1-lynx.dac.tws" and "CCLP1.dac" both give "cclp1". */
function setKey(name: string): string {
  let key = lower(basename(name));
  for (const noise of TWS_NAME_NOISE) key = key.replace(noise, '');
  return key;
}

/** The solution files of a .DAT pack: those whose set name, or else file name, reduces to the pack's file stem. */
function twsFor(datPath: string, files: readonly TwsFile[]): TwsFile[] {
  const stem = stemOf(datPath);
  return files.filter((f) => setKey(f.index.setName ?? f.path) === stem || setKey(f.path) === stem);
}

/**
 * Plays the solution records of a file on the engine the game picks. Records the game itself offers (matchTwsRecord
 * 'playable') make the main tally; records it refuses only because the file is MS (ms_ruleset) are played into a
 * second tally, out of game, as the measure of how far MS-designed sets are from the rules they get.
 */
function playTws(levels: readonly CompiledLevel[], tws: TwsFile): ReplayTally[] {
  const limits = ConfigRegistry.getGame().twsReplay;
  const selector = new EngineSelector();
  const inGame: ReplayTally = { kind: `in-game ${tws.index.ruleset.toUpperCase()} .tws (${basename(tws.path)})`, available: 0, won: 0 };
  const outOfGame: ReplayTally = { kind: `out-of-game MS .tws (${basename(tws.path)})`, available: 0, won: 0 };
  const refused = new Map<string, number>();
  const asLynx = { ...tws.index, ruleset: 'lynx' as const };
  for (const level of levels) {
    let match = matchTwsRecord(tws.index, level);
    let tally = inGame;
    if (match.kind === 'ms_ruleset') {
      match = matchTwsRecord(asLynx, level);
      tally = outOfGame;
    }
    if (match.kind !== 'playable') {
      if (match.kind !== 'no_record') refused.set(match.kind, (refused.get(match.kind) ?? 0) + 1);
      continue;
    }
    const engine = selector.forLevel(level);
    if (!isTwsLoadTarget(engine)) {
      refused.set('engine_not_tws_target', (refused.get('engine_not_tws_target') ?? 0) + 1);
      continue;
    }
    tally.available++;
    const player = createTwsPlayer(tws.index, match.entry, limits);
    player.load(engine, level);
    for (let guard = 0; guard < MAX_REPLAY_TICKS; guard++) {
      player.beforeTick(engine);
      engine.tick();
      const verdict = twsVerdict(player, { tick: engine.getTick(), alive: engine.getPlayer().alive, completed: engine.isLevelCompleted() });
      if (verdict === 'won') tally.won++;
      if (verdict !== 'running') break;
    }
  }
  const note = [...refused.entries()].map(([k, n]) => `${k} ${n}`).join(', ');
  const target = tws.index.ruleset === 'ms' ? outOfGame : inGame;
  if (note !== '') target.note = `not played: ${note}`;
  return [target];
}

async function datRow(path: string, source: Row['source'], tws: readonly TwsFile[], replays: boolean): Promise<Row> {
  const bytes = readFileSync(path);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const maxBytes = ConfigRegistry.getGame().import.maxFileBytes;
  let levels: CompiledLevel[] = [];
  let failure: string | null = bytes.byteLength > maxBytes ? `over the import size limit (${maxBytes} bytes)` : null;
  let magic = 0;
  let inFile = 0;
  if (failure === null) {
    try {
      const view = new DataView(buffer);
      magic = view.getUint32(0, true);
      inFile = view.getUint16(DAT_COUNT_OFFSET, true);
      levels = await decodeImportedDat(buffer, stemOf(path));
      if (levels.length === 0) failure = 'no level decoded (the game refuses an empty pack)';
    } catch (error) {
      failure = `refused: ${(error as Error).message}`;
    }
  }
  const official = levels.length > 0 && (await isOfficialCc1(levels));
  const matching = twsFor(path, tws);
  const notes: string[] = [];
  if (failure !== null) notes.push(failure);
  if (matching.length === 0) notes.push('no .tws solution file found locally');
  const tallies = replays ? matching.flatMap((f) => playTws(levels, f)) : [];
  return {
    pack: basename(path),
    source,
    path,
    format: 'dat',
    headerRuleset: failure !== null ? 'invalid or unread' : magic === DAT_MAGIC_LYNX ? 'Lynx (0x0102AAAC)' : 'MS (0x0002AAAC, also used by Lynx-designed sets)',
    readAs: official ? 'official CC1 (password signature): classic rules' : 'non-official CC1: Lynx reading (CCLP)',
    engines: engineCounts(levels),
    // A refused file has no trustworthy level count: the header word may be garbage.
    levelsInFile: failure !== null ? 0 : inFile,
    levelsImported: levels.length,
    levelsDropped: failure !== null ? 0 : Math.max(0, inFile - levels.length),
    dropReasons: failure !== null ? [failure] : inFile > levels.length ? ['record truncated, unreadable or over maxLevelCount'] : [],
    replays: tallies,
    aids: aidCounts(levels),
    notes
  };
}

/** A CC2 pack folder: the folder holding a .c2g, else a folder holding .c2m files with no pack folder above it. */
function cc2PackDirs(root: string): string[] {
  const packs: string[] = [];
  walk(root, (full, isDir) => {
    if (!isDir) return;
    const names = readdirSync(full);
    const hasScript = names.some((n) => lower(n).endsWith(C2G_EXTENSION));
    const hasMap = names.some((n) => lower(n).endsWith(C2M_EXTENSION));
    if (hasScript || hasMap) {
      packs.push(full);
      return false;
    }
    return true;
  });
  return packs;
}

async function c2mRow(dir: string, source: Row['source'], replays: boolean): Promise<Row> {
  // The import leaves out the macOS companion files of a zip (._*, __MACOSX); so does the matrix.
  const files = filesIn(dir, C2M_EXTENSION, true).filter((full) => !isImportJunkPath(relative(dir, full)));
  const levels: CompiledLevel[] = [];
  const coverage = { exact: 0, approx: 0, lost: 0, invalid: 0 };
  const dropReasons: string[] = [];
  const tally: ReplayTally = { kind: 'c2m REPL section', available: 0, won: 0 };
  const replayErrors: string[] = [];
  let order = 0;
  for (const full of files) {
    order++;
    const bytes = new Uint8Array(readFileSync(full));
    if (bytes.byteLength > ConfigRegistry.getGame().import.maxFileBytes) {
      dropReasons.push(`${relative(dir, full)}: over the import size limit`);
      continue;
    }
    let converted: Awaited<ReturnType<typeof convertC2mBytes>>;
    try {
      converted = await convertC2mBytes(bytes, { file: basename(full), order, bounds: ConfigRegistry.getLevelSizeBounds() });
      levels.push(converted.level);
      coverage[converted.report.verdict]++;
    } catch (error) {
      dropReasons.push(`${relative(dir, full)}: ${(error as Error).message}`);
      continue;
    }
    try {
      const sections = cc2ReplaySections(decodeC2m(bytes));
      if (sections.length > 0) {
        const replay = decodeCc2Replay(sections[0]);
        tally.available++;
        if (replays && checkCc2ReplayBest(converted.level, replay, 'epoxy').won) tally.won++;
      }
    } catch (error) {
      replayErrors.push(`${relative(dir, full)}: ${(error as Error).message}`);
    }
  }
  return {
    pack: basename(dir),
    source,
    path: dir,
    format: 'c2m',
    headerRuleset: 'CC2 (.c2m)',
    readAs: 'CC2 conversion with the cc2 record',
    engines: engineCounts(levels),
    levelsInFile: files.length,
    levelsImported: levels.length,
    levelsDropped: files.length - levels.length,
    dropReasons,
    coverage,
    replays: replays ? [tally] : [{ ...tally, won: 0, played: false, note: 'not played (COMPAT_REPLAYS=0)' }],
    aids: aidCounts(levels),
    notes: replayErrors.length > 0 ? [`replay errors: ${replayErrors.slice(0, 5).join('; ')}`] : []
  };
}

function cc3dPackDirs(root: string, claimed: readonly string[]): string[] {
  const packs: string[] = [];
  walk(root, (full, isDir) => {
    if (!isDir || claimed.some((c) => full === c || full.startsWith(c + '\\') || full.startsWith(c + '/'))) return false;
    if (readdirSync(full).some((n) => lower(n).endsWith(XML_EXTENSION))) {
      packs.push(full);
      return false;
    }
    return true;
  });
  return packs;
}

/**
 * The chip miss is only a warning on a converted level, so the invalid count would hide a conversion whose fish are placed
 * and not reached. A level asking for no chips cannot miss any and is not validated again.
 */
function chipsShortCount(levels: readonly CompiledLevel[]): number {
  return levels.filter(
    (level) =>
      level.cc3dSource !== undefined &&
      level.chipsRequired > 0 &&
      LevelValidator.validate(level).issues.some((i) => i.i18nKey === UNGATED_CHIPS_ISSUE_KEY)
  ).length;
}

function cc3dRow(dir: string, source: Row['source']): Row {
  const paths = filesIn(dir, XML_EXTENSION, false);
  const decoded = decodeCc3dFiles(
    paths.map((p) => {
      const b = readFileSync(p);
      return { name: basename(p), bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
    }),
    basename(dir)
  );
  const { levels, summary } = convertImportedLevels(decoded.levels);
  const dropReasons = [
    ...decoded.failures.map((f) => `${f.name}: ${f.error.message}`),
    ...summary.failedLevels.map((l) => `${l}: conversion threw`)
  ];
  return {
    pack: basename(dir),
    source,
    path: dir,
    format: 'cc3d-xml',
    headerRuleset: 'CC3D (XML)',
    readAs: 'CC3D converted to native Epoxy (cc3dSource kept)',
    engines: engineCounts(levels),
    levelsInFile: paths.length,
    levelsImported: levels.length,
    levelsDropped: paths.length - levels.length,
    dropReasons,
    coverage: { exact: summary.exact, approx: summary.approx, lost: summary.lostLevels.length, invalid: summary.invalidLevels.length },
    chipsShort: chipsShortCount(levels),
    replays: [{ kind: 'none', available: 0, won: 0, note: 'CC3D files carry no replay' }],
    aids: aidCounts(levels),
    notes: []
  };
}

const sum = (rows: readonly Row[], pick: (r: Row) => number): number => rows.reduce((n, r) => n + pick(r), 0);

function markdown(rows: readonly Row[], skipped: readonly string[], refusedSeen: readonly string[], twsRefused: readonly string[]): string {
  const lines: string[] = ['# Epoxy compatibility matrix', ''];
  lines.push('Generated by `npm run report:compat`. Counts only, no level data.', '');
  lines.push('## Headline by format', '');
  const formats: Format[] = ['dat', 'c2m', 'cc3d-xml'];
  lines.push(
    ...table(
      ['format', 'packs', 'levels in files', 'imported', 'dropped', 'exact / approx / lost', 'replays won / available'],
      formats.map((f) => {
        const list = rows.filter((r) => r.format === f);
        const cov = list.some((r) => r.coverage)
          ? `${sum(list, (r) => r.coverage?.exact ?? 0)} / ${sum(list, (r) => r.coverage?.approx ?? 0)} / ${sum(list, (r) => r.coverage?.lost ?? 0)}`
          : '-';
        // Headline: replays the game itself plays; out-of-game MS measures and unplayed tallies are left out.
        const counted = (t: ReplayTally): boolean => t.played !== false && !t.kind.startsWith('out-of-game');
        const avail = sum(list, (r) => r.replays.filter(counted).reduce((n, t) => n + t.available, 0));
        const won = sum(list, (r) => r.replays.filter(counted).reduce((n, t) => n + t.won, 0));
        return [f, list.length, sum(list, (r) => r.levelsInFile), sum(list, (r) => r.levelsImported), sum(list, (r) => r.levelsDropped), cov, `${won} / ${avail} (${pct(won, avail)})`];
      })
    ),
    ''
  );
  lines.push('## Packs', '');
  lines.push(
    ...table(
      ['pack', 'src', 'format', 'header', 'read as', 'engine(s)', 'in file', 'imported', 'dropped', 'exact/approx/lost/invalid', 'chips short (warning)', 'replays (won/avail)', 'aids: tap / marker / block hint / solution / drop'],
      rows.map((r) => [
        r.pack,
        r.source,
        r.format,
        r.headerRuleset,
        r.readAs,
        Object.entries(r.engines).map(([e, n]) => `${e} ${n}`).join('; '),
        r.levelsInFile,
        r.levelsImported,
        r.levelsDropped,
        r.coverage ? `${r.coverage.exact}/${r.coverage.approx}/${r.coverage.lost}/${r.coverage.invalid}` : '-',
        r.chipsShort ?? '-',
        r.replays.length === 0 ? 'none local' : r.replays.map((t) => `${t.kind}: ${t.won}/${t.available}${t.note ? ` (${t.note})` : ''}`).join('<br>'),
        AID_KEYS.map((k) => r.aids[k]).join(' / ')
      ])
    ),
    ''
  );
  const drops = rows.filter((r) => r.dropReasons.length > 0);
  if (drops.length > 0) {
    lines.push('## Dropped levels', '');
    for (const r of drops) lines.push(`- ${r.pack}: ${r.dropReasons.slice(0, 10).join('; ')}${r.dropReasons.length > 10 ? ` (+${r.dropReasons.length - 10} more)` : ''}`);
    lines.push('');
  }
  const noted = rows.filter((r) => r.notes.length > 0);
  if (noted.length > 0) {
    lines.push('## Notes', '');
    for (const r of noted) lines.push(`- ${r.pack}: ${r.notes.join('; ')}`);
    lines.push('');
  }
  lines.push('## Formats the import does not accept today', '');
  lines.push(`Accepted by the pack import: ${ACCEPTED_EXTENSIONS.join(', ')}; by the solution file input: ${TWS_INPUT_EXTENSIONS.join(', ')}.`, '');
  lines.push(...table(['format', 'why'], REFUSED_FORMATS.map(([f, why]) => [f, why])), '');
  if (refusedSeen.length > 0) lines.push(`Files of a refused format found in the corpus: ${refusedSeen.join(', ')}.`, '');
  if (twsRefused.length > 0) lines.push(`.tws files the reader refused: ${twsRefused.join('; ')}.`, '');
  if (skipped.length > 0) lines.push('## Skipped', '', ...skipped.map((s) => `- ${s}`), '');
  return lines.join(NEWLINE);
}

it('builds the compatibility matrix of the local level packs', async () => {
  loadTestConfigs();
  const levelsRoot = envDir('COMPAT_LEVELS_DIR', join(ROOT, 'local', 'levels'));
  const twsDir = envDir('COMPAT_TWS_DIR', join(ROOT, 'local', 'tws'));
  const outDir = envDir('COMPAT_OUT_DIR', join(ROOT, 'local', 'reports'));
  const filter = lower(process.env.COMPAT_FILTER ?? '');
  const replays = process.env.COMPAT_REPLAYS !== '0';
  const wanted = (name: string): boolean => filter === '' || lower(name).includes(filter);
  mkdirSync(outDir, { recursive: true });

  const skipped: string[] = [];
  const refusedSeen: string[] = [];
  const { files: tws, refused: twsRefused } = loadTwsFiles([twsDir, levelsRoot]);
  if (tws.length === 0) skipped.push(`no .tws solution file under ${relative(ROOT, twsDir) || twsDir} or the levels root: Tile World replays not measured`);

  const rows: Row[] = [];
  // Vitest hides the console of a passing test: progress goes to a file beside the report.
  const progress = join(outDir, 'compat-progress.log');
  writeFileSync(progress, '', 'utf8');
  const push = (row: Row): void => {
    rows.push(row);
    appendFileSync(progress, `${new Date().toISOString()} ${row.pack}${NEWLINE}`, 'utf8');
  };
  for (const path of filesIn(BUNDLED_DIR, '.dat', false)) if (wanted(basename(path))) push(await datRow(path, 'bundled', tws, replays));

  for (const folder of CORPUS_FOLDERS) {
    const root = join(levelsRoot, folder);
    if (!existsSync(root)) {
      skipped.push(`${folder}/ not found under ${levelsRoot}${folder === LICENSED_FOLDER ? ' (licensed packs absent: their rows are left out)' : ''}`);
      continue;
    }
    walk(root, (full, isDir) => {
      if (!isDir && hasExt(full, REFUSED_SCAN_EXTENSIONS)) refusedSeen.push(relative(levelsRoot, full));
    });
    for (const path of filesIn(root, '', true).filter((p) => hasExt(p, DAT_EXTENSIONS))) {
      if (wanted(basename(path))) push(await datRow(path, folder, tws, replays));
    }
    const cc2Dirs = cc2PackDirs(root);
    for (const dir of cc2Dirs) if (wanted(basename(dir))) push(await c2mRow(dir, folder, replays));
    for (const dir of cc3dPackDirs(root, cc2Dirs)) if (wanted(basename(dir))) push(cc3dRow(dir, folder));
  }

  expect(rows.length, 'no pack found').toBeGreaterThan(0);
  writeFileSync(join(outDir, 'compat-matrix.json'), JSON.stringify({ generatedAt: new Date().toISOString(), rows, skipped, refusedSeen, twsRefused, refusedFormats: REFUSED_FORMATS }, null, 2), 'utf8');
  writeFileSync(join(outDir, 'compat-matrix.md'), markdown(rows, skipped, refusedSeen, twsRefused), 'utf8');
  console.log(`compat matrix: ${rows.length} packs -> ${relative(ROOT, outDir) || outDir}`);
});

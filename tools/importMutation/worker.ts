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
 * Runs the cases of one format inside a worker thread the parent can stop. The entry point of every import is driven
 * with a host that records what the player is told; IndexedDB and localStorage live in memory.
 */

import { createHash } from 'node:crypto';
import { parentPort, workerData } from 'node:worker_threads';
import { ConfigRegistry } from '../../src/config/ConfigRegistry';
import { sanitizeStoredLevels } from '../../src/config/ConfigValidation';
import { GameEngine } from '../../src/core/GameEngine';
import type { CompiledLevel, LevelPack } from '../../src/core/types';
import { i18n } from '../../src/i18n/I18nManager';
import { TwsFiles } from '../../src/storage/TwsFiles';
import { loadTestConfigs } from '../../src/test/loadTestConfigs';
import { handleImportedFiles, type PackImportHost } from '../../src/ui/packImport';
import type { ImportFileLike } from '../../src/ui/cc3dImport';
import { PLAYED_LEVELS_MAX, PLAY_TICKS, type CaseResult, type Verdict, type WorkerMessage, type WorkerRequest } from './config';
import { basesFor, undamagedSelections, type InputFile } from './inputs';
import { casesFor, type Case } from './mutations';
import { choiceState } from './stubs/choiceDialog';
import { installMemoryStorage, memory } from './stubs/memoryStorage';

interface Caught {
  error: unknown;
  site: string;
}

/** Errors the code raises on purpose for a bad file; anything else that is caught is a crash, wherever it is caught. */
const KNOWN_ERRORS: ReadonlySet<string> = new Set([
  'DatHeaderError',
  'InvalidLevelError',
  'ImportLimitError',
  'Cc3dImportError',
  'C2mFormatError',
  'ZipFormatError',
  'ZipEntryError',
  'TwsParseError',
  'SyntaxError',
  // The platform's own refusal to read a file that moved or lost its permission.
  'NotReadableError'
]);
const KNOWN_MESSAGES: readonly RegExp[] = [/^Empty pack$/, /^Buffer too small/, /^CC2 converter: /, /^TWS /];
/** Sites that turn a platform error into a known one, or try one reading after another. */
const EXPECTED_SITES: readonly RegExp[] = [
  /Cc3dXmlCodec\.ts:decodeStrict/,
  /datSetImport\.ts:decodeCompanionText/,
  // The platform inflater refuses damaged data with its own TypeError.
  /ZipReader\.ts:inflate/,
  /storage[\\/]/
];

const caught: Caught[] = [];
(globalThis as unknown as { __caught: (error: unknown, site: string) => void }).__caught = (error, site) => {
  caught.push({ error, site });
};
const unhandled: unknown[] = [];
process.on('unhandledRejection', (reason) => unhandled.push(reason));
console.error = () => undefined;
console.warn = () => undefined;

const request = workerData as WorkerRequest;
const post = (message: WorkerMessage): void => parentPort?.postMessage(message);

installMemoryStorage();
loadTestConfigs();

/** Keys and parameters translated during a case. */
const translated: Array<{ key: string; params?: Record<string, unknown> }> = [];
const translate = i18n.t.bind(i18n);
i18n.t = (key, params) => {
  translated.push({ key, params });
  return translate(key, params);
};

const REFUSED_SUMMARY_KEY = 'app.packs.zip.report.summary.label';
/** The warnings of a .dat import shown in a dialog: one says how many records are missing, the other cannot say. */
const MISSING_RECORDS_KEY = 'app.packs.dat_set.report.records_missing.label';
const EXTRA_DATA_KEY = 'app.packs.dat_set.report.extra_data.label';
const RAW_PLACEHOLDER = /\{[A-Za-z_]+\}/;
const RAW_KEY = /^[a-z0-9_]+(\.[a-z0-9_]+){2,}$/;

function fileOf(input: InputFile, rejectRead: boolean): ImportFileLike {
  const read = (): Promise<ArrayBuffer> =>
    rejectRead ? Promise.reject(new DOMException('gone', 'NotReadableError')) : Promise.resolve(input.bytes.slice().buffer);
  return {
    name: input.name,
    size: input.bytes.length,
    ...(input.path ? { webkitRelativePath: input.path } : {}),
    arrayBuffer: read,
    text: async () => new TextDecoder('utf-8').decode(await read())
  };
}

interface Outcome {
  levels: CompiledLevel[];
  skipped: number;
  messages: string[];
  keys: string[];
  refused: number;
  /** The player was warned of a loss that has no number. */
  uncounted: boolean;
  threw: string | null;
  caught: Caught[];
}

async function runImport(entry: Case): Promise<Outcome> {
  memory.clear();
  memory.failWrites = false;
  const registry = ConfigRegistry as unknown as { storedPacks: LevelPack[] };
  registry.storedPacks = [];
  TwsFiles.resetForTests();
  caught.length = 0;
  unhandled.length = 0;
  translated.length = 0;
  choiceState.messages.length = 0;
  choiceState.cancel = entry.answer === 'cancel';
  memory.failWrites = entry.saveFails === true;

  const levels: CompiledLevel[] = [];
  const messages: string[] = [];
  let skipped = 0;
  const host: PackImportHost = {
    showStatus: (message) => {
      messages.push(message);
    },
    finishPackImport: async (packName, imported, skippedCount, _key, metadata, ignoredFiles = 0) => {
      const { pack, persisted } = await ConfigRegistry.registerImportedPack(packName, imported, metadata ? { metadata } : {});
      levels.push(...imported);
      // Files left out as not level files are told on the same line.
      skipped += skippedCount + ignoredFiles;
      if (!persisted) messages.push(i18n.t('app.packs.imported_session_only_toast.label', { name: pack.name }));
      if (pack.name.trim() === '') messages.push('{empty_name}');
      return pack;
    },
    tryImportPackFile: async (text, ignoredFiles = 0) => {
      const result = await ConfigRegistry.importPackJson(text);
      if (result.ok) {
        levels.push(...result.pack.levels);
        skipped += (result.dropped ?? 0) + ignoredFiles;
        if (!result.persisted) messages.push(i18n.t('app.packs.imported_session_only_toast.label', { name: result.pack.name }));
        return true;
      }
      if (result.error === 'format' || result.error === 'malformed') return false;
      messages.push(i18n.t('app.packs.import_error.label'));
      return true;
    }
  };

  let threw: string | null = null;
  try {
    await handleImportedFiles(
      host,
      entry.files.map((file) => fileOf(file, entry.rejectRead === true)),
      { folder: entry.folder === true }
    );
  } catch (error) {
    threw = describe(error);
  }
  await new Promise((resolve) => setImmediate(resolve));
  if (unhandled.length > 0) threw = `unhandled ${describe(unhandled[0])}`;
  messages.push(...choiceState.messages);
  const summary = translated.find((item) => item.key === REFUSED_SUMMARY_KEY);
  // A warning counts only when its text reached the player.
  const shown = (key: string) =>
    translated.filter((item) => item.key === key && messages.some((message) => message.includes(translate(item.key, item.params as Parameters<typeof translate>[1]))));
  const missing = shown(MISSING_RECORDS_KEY).map((item) => Number(item.params?.announced) - Number(item.params?.read));
  return {
    levels,
    skipped: skipped + Math.max(0, ...missing),
    uncounted: shown(EXTRA_DATA_KEY).length > 0,
    messages,
    keys: [...new Set(translated.map((item) => item.key))],
    refused: Number(summary?.params?.refused ?? 0),
    threw,
    caught: [...caught]
  };
}

function describe(error: unknown): string {
  const e = error as { name?: string; message?: string };
  return `${e?.name ?? typeof error}: ${String(e?.message ?? error).slice(0, 120)}`;
}

const isCrash = ({ error, site }: Caught): boolean => {
  const e = error as { name?: string; message?: string };
  if (KNOWN_ERRORS.has(e?.name ?? '')) return false;
  if (KNOWN_MESSAGES.some((pattern) => pattern.test(e?.message ?? ''))) return false;
  return !EXPECTED_SITES.some((pattern) => pattern.test(site));
};

/** A level without what names it: its content. */
function hashOf(level: CompiledLevel): string {
  const { id: _id, number: _number, ...content } = level;
  return createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0, 16);
}

/** Why a level that came in would not survive a reload or a game, or null. */
function broken(levels: readonly CompiledLevel[]): string | null {
  const bounds = ConfigRegistry.getLevelSizeBounds();
  const stored = JSON.parse(JSON.stringify(levels)) as unknown[];
  const kept = sanitizeStoredLevels(stored, bounds).length;
  if (kept !== levels.length) return `${levels.length - kept} level(s) lost by a reload`;
  const played = levels.length <= PLAYED_LEVELS_MAX ? levels : [...levels.slice(0, PLAYED_LEVELS_MAX - 1), levels[levels.length - 1]];
  for (const level of played) {
    const height = level.terrain.length;
    const width = level.terrain[0]?.length ?? 0;
    if ([width, height].some((side) => side < bounds.minSize || side > bounds.maxSize)) return `size ${width}x${height}`;
    try {
      const engine = new GameEngine();
      engine.loadLevel(structuredClone(level));
      for (let i = 0; i < PLAY_TICKS; i++) engine.tick();
    } catch (error) {
      return describe(error);
    }
  }
  return null;
}

/** What the undamaged input of a base gives. */
const references = new Map<string, { count: number; hashes: Set<string> }>();

async function runCase(entry: Case & { base: string }, undamaged: Case): Promise<CaseResult> {
  if (entry.unchanged) {
    return { name: entry.name, mutation: entry.mutation, verdict: 'no change', changed: false, expected: 0, imported: 0, told: 0, keys: [], detail: '' };
  }
  let reference = references.get(entry.base);
  if (!reference) {
    const first = await runImport(undamaged);
    reference = { count: first.levels.length, hashes: new Set(first.levels.map(hashOf)) };
    references.set(entry.base, reference);
  }
  const outcome = await runImport(entry);
  const expected = entry.expected ?? reference.count;
  const imported = outcome.levels.length;
  const told = outcome.skipped + outcome.refused;
  const differing = outcome.levels.filter((level) => !reference.hashes.has(hashOf(level)));
  const crash = outcome.caught.find(isCrash);
  const badMessage = outcome.messages.find((message) => RAW_PLACEHOLDER.test(message) || RAW_KEY.test(message));
  const breakage = differing.length > 0 ? broken(differing) : null;

  let verdict: Verdict;
  let detail = '';
  if (outcome.threw !== null || crash) {
    verdict = 'CRASH';
    detail = outcome.threw ?? `${describe(crash?.error)} at ${crash?.site}`;
  } else if (breakage !== null) {
    verdict = 'BROKEN PACK';
    detail = breakage;
  } else if (badMessage !== undefined) {
    verdict = 'BAD MESSAGE';
    detail = badMessage;
  } else if (outcome.uncounted && imported + told < expected) {
    verdict = 'told without a count';
  } else if (imported === 0) {
    if (entry.answer === 'cancel' && outcome.messages.length <= 1) verdict = 'cancelled';
    else verdict = outcome.messages.length > 0 ? 'clear' : 'SILENT LOSS';
  } else if (imported >= expected) verdict = 'whole';
  else if (imported + told >= expected) verdict = 'partial told';
  else verdict = entry.boardsLeft !== undefined && imported + told >= entry.boardsLeft ? 'undetectable loss' : 'SILENT LOSS';
  if (!detail && (verdict === 'SILENT LOSS' || verdict === 'undetectable loss')) detail = `${imported}+${told}/${expected}`;
  if (!detail && verdict === 'clear') detail = outcome.messages[0].slice(0, 160);

  return {
    name: entry.name,
    mutation: entry.mutation,
    verdict,
    changed: differing.length > 0 && entry.mutation !== 'none',
    expected,
    imported,
    told,
    keys: outcome.keys,
    detail
  };
}

async function main(): Promise<void> {
  if (request.mode === 'undamaged') {
    const selections = undamagedSelections(request.levelsDir);
    post({ type: 'plan', total: selections.length });
    for (let i = request.start; i < selections.length; i++) {
      const selection = selections[i];
      post({ type: 'start', index: i, name: selection.name });
      const outcome = await runImport({ name: selection.name, mutation: 'none', files: selection.files });
      post({ type: 'undamaged', name: selection.name, levels: outcome.levels.map(hashOf) });
    }
  } else {
    const bases = basesFor(request.format, request.levelsDir);
    const cases = casesFor(request.format, bases);
    post({ type: 'plan', total: cases.length });
    for (let i = request.start; i < cases.length; i++) {
      post({ type: 'start', index: i, name: cases[i].name });
      const undamaged = cases.find((entry) => entry.base === cases[i].base) as Case;
      post({ type: 'result', index: i, result: await runCase(cases[i], undamaged) });
    }
  }
  post({ type: 'done' });
}

void main();

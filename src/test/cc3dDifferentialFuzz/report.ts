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

import { END_TICK_KIND, type FuzzMismatch, type FuzzMode, type MapRecord } from './runner';

/** The JSON and Markdown forms of a differential fuzz run, and the comparison of two runs. No time, no duration: two runs of the same code are identical. */

/** Raised when what the tool records or how it plays changes: reports of two formats are not compared. */
export const REPORT_FORMAT = 3;

export interface FuzzReport {
  format: number;
  seedStart: number;
  seedCount: number;
  moves: number;
  modes: FuzzMode[];
  maps: MapRecord[];
}

const NEWLINE = '\n';
/** Modes a comparison lists without blocking on them. */
const NON_BLOCKING_MODES: ReadonlySet<FuzzMode> = new Set<FuzzMode>(['midstep']);

/** How a report names a map: its seed, with its family when it has one. */
export type MapId = number | string;

function idOf(map: MapRecord): MapId {
  return map.family === undefined ? map.seed : `${map.family}:${map.seed}`;
}
const LISTED_SEEDS_PER_LINE = 20;

/** One map per line, so that a diff of two files shows the maps that changed. */
export function toJson(report: FuzzReport): string {
  const { maps, ...head } = report;
  const lines = maps.map((map) => JSON.stringify(map));
  return `${JSON.stringify(head).slice(0, -1)},"maps":[${NEWLINE}${lines.join(`,${NEWLINE}`)}${NEWLINE}]}${NEWLINE}`;
}

function table(header: readonly string[], rows: ReadonlyArray<ReadonlyArray<string | number>>): string[] {
  return [`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`, ...rows.map((row) => `| ${row.join(' | ')} |`)];
}

function seedLines(seeds: readonly MapId[]): string[] {
  if (seeds.length === 0) return ['none'];
  const lines: string[] = [];
  for (let i = 0; i < seeds.length; i += LISTED_SEEDS_PER_LINE) lines.push(seeds.slice(i, i + LISTED_SEEDS_PER_LINE).join(' '));
  return lines;
}

/** A disagreement: a mismatch that is neither an engine exception nor the known earlier end of a level (`end_tick`). */
function disagrees(map: MapRecord, mode: FuzzMode): boolean {
  const mismatch = map.results[mode]?.mismatch;
  return mismatch !== undefined && mismatch !== null && mismatch.kind !== 'exception' && mismatch.kind !== END_TICK_KIND;
}

function endsEarly(map: MapRecord, mode: FuzzMode): boolean {
  return map.results[mode]?.mismatch?.kind === END_TICK_KIND;
}

function threw(map: MapRecord, mode: FuzzMode): boolean {
  return map.results[mode]?.mismatch?.kind === 'exception';
}

/** The first quartile, the median and the third quartile (nearest rank). */
function quartiles(values: readonly number[]): [number, number, number] {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (share: number): number => sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] ?? 0;
  return [at(0.25), at(0.5), at(0.75)];
}

function countBy<T>(list: readonly T[], keyOf: (item: T) => string): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const item of list) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

/** One line per family: how much of it can block at all, and where it disagrees. */
function familyLines(maps: readonly MapRecord[], modes: readonly FuzzMode[]): string[] {
  const families = [...new Set(maps.flatMap((map) => map.family ?? []))];
  if (families.length === 0) return [];
  const of = (family: string): MapRecord[] => maps.filter((map) => map.family === family);
  const exactOf = (family: string): MapRecord[] => of(family).filter((map) => map.verdict === 'exact');
  const without = families.filter((family) => exactOf(family).length === 0);
  return [
    '',
    '## Families (mismatches on exact maps / on approximate maps)',
    '',
    ...table(
      ['family', 'maps', 'exact', ...modes],
      families.map((family) => [
        family,
        of(family).length,
        exactOf(family).length,
        ...modes.map((mode) => `${exactOf(family).filter((map) => disagrees(map, mode)).length} / ${of(family).filter((map) => map.verdict === 'approx' && disagrees(map, mode)).length}`)
      ])
    ),
    ...(without.length === 0 ? [] : ['', `No exact map, so nothing of these blocks unless CC3D_FUZZ_WATCH names them: ${without.join(', ')}.`])
  ];
}

export function toMarkdown(report: FuzzReport): string {
  const { maps, modes } = report;
  const exact = maps.filter((map) => map.verdict === 'exact');
  const approx = maps.filter((map) => map.verdict === 'approx');
  const failed = maps.filter((map) => map.verdict === 'failed');
  const lines = [
    '# CC3D differential fuzz',
    '',
    `Seeds ${report.seedStart} to ${report.seedStart + report.seedCount - 1}${maps.some((map) => map.family) ? ' of each family' : ''}, ${report.moves} moves per map.`,
    ...(modes.some((mode) => NON_BLOCKING_MODES.has(mode)) ? [`A comparison lists ${[...NON_BLOCKING_MODES].join(', ')} without blocking on it.`] : []),
    ...(modes.includes('midstep')
      ? ['In midstep Epoxy is handed a press made during a step when the CC3D engine uses it: its own keeping of a press is not exercised here (cc3dEvidenceKeptPress.test.ts does).']
      : []),
    'Mismatches leave out `end_tick` (Epoxy ends the level at the start of the last step, same end), counted apart.',
    '',
    ...table(
      ['mode', 'maps', 'exact', 'approx', 'mismatches', 'on exact', 'on approx', 'end_tick only', 'early pickup seen', 'mismatches after clock drift', 'conversion failures', 'exceptions', 'monster timing stops', 'looping stops'],
      modes.map((mode) => [
        mode,
        maps.length,
        exact.length,
        approx.length,
        maps.filter((map) => disagrees(map, mode)).length,
        exact.filter((map) => disagrees(map, mode)).length,
        approx.filter((map) => disagrees(map, mode)).length,
        maps.filter((map) => endsEarly(map, mode)).length,
        maps.filter((map) => map.results[mode]?.earlyPickup === true).length,
        maps.filter((map) => disagrees(map, mode) && map.results[mode]?.clockDrift !== undefined).length,
        failed.length,
        maps.filter((map) => threw(map, mode)).length,
        maps.filter((map) => map.results[mode]?.stop === 'monster_timing').length,
        maps.filter((map) => map.results[mode]?.stop === 'looping').length
      ])
    )
  ];
  lines.push(
    '',
    '## Presses played per map, and bot facing',
    '',
    ...table(
      ['mode', 'presses q1', 'median', 'q3', 'facing differs on exact', 'on approx'],
      modes.map((mode) => [
        mode,
        ...quartiles(maps.flatMap((map) => map.results[mode]?.presses ?? [])),
        exact.filter((map) => map.results[mode]?.facingDrift !== undefined).length,
        approx.filter((map) => map.results[mode]?.facingDrift !== undefined).length
      ])
    )
  );
  lines.push(...familyLines(maps, modes));
  const early = maps.filter((map) => map.earlyStart !== undefined);
  lines.push(
    '',
    `## Something differs before the player's first step (${early.filter((map) => map.verdict === 'exact').length} exact, ${early.filter((map) => map.verdict === 'approx').length} approx)`,
    '',
    ...seedLines(early.map(idOf))
  );
  const late = maps.filter((map) => map.lateStart !== undefined);
  lines.push(
    '',
    `## Something differs on a late start (${late.filter((map) => map.verdict === 'exact').length} exact, ${late.filter((map) => map.verdict === 'approx').length} approx)`,
    '',
    ...seedLines(late.map(idOf))
  );
  if (failed.length > 0) lines.push('', '## Conversion failures', '', ...failed.map((map) => `- ${idOf(map)}: ${map.failure ?? ''}`));
  const features = [...new Set(maps.flatMap((map) => map.features))].sort();
  lines.push(
    '',
    '## Mismatches on exact maps by feature (a map counts once for each of its features)',
    '',
    ...table(
      ['feature', 'exact maps', ...modes],
      features.map((feature) => {
        const holding = exact.filter((map) => map.features.includes(feature));
        return [feature, holding.length, ...modes.map((mode) => holding.filter((map) => disagrees(map, mode)).length)];
      })
    )
  );
  for (const mode of modes) {
    const bad = exact.filter((map) => disagrees(map, mode) || threw(map, mode));
    lines.push('', `## ${mode}: exact maps that disagree`, '');
    lines.push(countBy(bad, (map) => map.results[mode]?.mismatch?.kind ?? '').map(([kind, count]) => `${kind} ${count}`).join(', ') || 'none');
    lines.push('', ...seedLines(bad.map(idOf)));
    const exceptions = maps.filter((map) => threw(map, mode));
    if (exceptions.length > 0) lines.push('', `Exceptions (${mode}):`, ...exceptions.map((map) => `- ${idOf(map)}: ${map.results[mode]?.mismatch?.detail ?? ''}`));
  }
  return `${lines.join(NEWLINE)}${NEWLINE}`;
}

export interface ModeComparison {
  mode: FuzzMode;
  /**
   * Maps exact now with a mismatch, that before were not exact, or had none, or had it later, or had another kind at
   * the same place: these block a change.
   */
  newOnExact: MapId[];
  /** Maps where an engine throws now and did not before, whatever their verdict: these block a change. */
  newExceptions: MapId[];
  /** Maps approximate now with a mismatch that before was none, came later, or was another at the same place. */
  newOnApprox: MapId[];
  /**
   * Exact maps whose run has no mismatch and now stops before its last press (`looping`, `monster_timing`), which it
   * did not before: what it no longer plays is not compared, so these block a change.
   */
  newPartialStop: MapId[];
  /** Maps whose run now plays fewer presses, whatever the reason. */
  fewerPresses: MapId[];
  /** Maps whose mismatch is gone because the run now stops before the end: nothing shows it is fixed. */
  stopChanged: MapId[];
  /** Maps with a mismatch in the baseline and none now. */
  fixed: MapId[];
  /** Maps mismatching in both, at another place or in another way. */
  moved: MapId[];
  /** Maps where the known earlier end (`end_tick`) appeared, went or moved. */
  endTickChanged: MapId[];
  /** Exact maps where a facing differs now and did not before, or sooner. */
  newFacing: MapId[];
  /** Maps where the facing difference is gone or comes later. */
  goneFacing: MapId[];
  /** Maps of `newOnExact` and `newOnApprox` whose mismatch follows a clock drift, which may be its only cause. */
  afterDrift: MapId[];
}

export interface ReportComparison {
  compared: number;
  verdictChanged: Array<{ seed: MapId; from: string; to: string }>;
  /** Maps exact before and not now: these block a change unless they are expected. */
  leftExact: MapId[];
  /** Exact maps where something differs before the first step or on a late start now, new or not. */
  startDiffers: MapId[];
  /** Maps that do not convert now and did before: these block a change. */
  newFailures: MapId[];
  /** Exact maps where something differs before the first step now and did not before: these block a change. */
  newEarlyStart: MapId[];
  /**
   * Exact maps where something differs on a late start now, that did not before, or later, or in another way at the
   * same tick: these block a change.
   */
  newLateStart: MapId[];
  /** Maps where the difference before the first step is gone. */
  goneEarlyStart: MapId[];
  /** Maps where the difference on a late start is gone or comes later. */
  goneLateStart: MapId[];
  modes: ModeComparison[];
}

/** Throws unless the two reports played the same maps the same way. */
function requireSameRun(baseline: FuzzReport, current: FuzzReport): void {
  for (const key of ['format', 'seedStart', 'seedCount', 'moves', 'modes'] as const) {
    const [then, now] = [JSON.stringify(baseline[key]), JSON.stringify(current[key])];
    if (then !== now) throw new Error(`The baseline is another run: ${key} ${then} there, ${now} here`);
  }
  const hashes = new Map(baseline.maps.map((map) => [idOf(map), map.hash]));
  const other = current.maps.filter((map) => hashes.get(idOf(map)) !== map.hash).map(idOf);
  if (other.length > 0) throw new Error(`The baseline played other maps for ${other.length} seeds, the first is ${other[0]}`);
}

/** True when `now` is a difference and `then` was none, came later, or was of another kind at the same place. */
function sooner(then: FuzzMismatch | undefined, now: FuzzMismatch): boolean {
  return then === undefined || then.at > now.at || (then.at === now.at && then.kind !== now.kind);
}

const PARTIAL_STOPS: ReadonlySet<string> = new Set(['looping', 'monster_timing']);

export function compareReports(baseline: FuzzReport, current: FuzzReport): ReportComparison {
  requireSameRun(baseline, current);
  const before = new Map(baseline.maps.map((map) => [idOf(map), map]));
  const pairs = current.maps.flatMap((now) => {
    const then = before.get(idOf(now));
    return then ? [{ then, now }] : [];
  });
  const seeds = (keep: (then: MapRecord, now: MapRecord) => boolean): MapId[] => pairs.filter(({ then, now }) => keep(then, now)).map(({ now }) => idOf(now));
  return {
    compared: pairs.length,
    verdictChanged: pairs.filter(({ then, now }) => then.verdict !== now.verdict).map(({ then, now }) => ({ seed: idOf(now), from: then.verdict, to: now.verdict })),
    leftExact: seeds((then, now) => then.verdict === 'exact' && now.verdict !== 'exact'),
    startDiffers: seeds((_then, now) => now.verdict === 'exact' && (now.earlyStart !== undefined || now.lateStart !== undefined)),
    newFailures: seeds((then, now) => now.verdict === 'failed' && then.verdict !== 'failed'),
    newEarlyStart: seeds((then, now) => now.verdict === 'exact' && now.earlyStart !== undefined && (then.verdict !== 'exact' || then.earlyStart === undefined)),
    newLateStart: seeds((then, now) => now.verdict === 'exact' && now.lateStart !== undefined && (then.verdict !== 'exact' || sooner(then.lateStart, now.lateStart))),
    goneEarlyStart: seeds((then, now) => then.earlyStart !== undefined && now.earlyStart === undefined),
    goneLateStart: seeds((then, now) => then.lateStart !== undefined && (now.lateStart === undefined || now.lateStart.at > then.lateStart.at)),
    modes: current.modes.map((mode) => {
      const had = (map: MapRecord): boolean => disagrees(map, mode) || threw(map, mode);
      const endOf = (map: MapRecord): string => (endsEarly(map, mode) ? JSON.stringify(map.results[mode]?.mismatch) : '');
      /** True when `now` disagrees where `then` did not, or sooner, or in another way at the same place. */
      const worse = (then: MapRecord, now: MapRecord): boolean => {
        const [a, b] = [then.results[mode]?.mismatch, now.results[mode]?.mismatch];
        if (!disagrees(now, mode) || !b) return false;
        return !disagrees(then, mode) || !a || a.at > b.at || (a.at === b.at && (a.kind !== b.kind || a.detail !== b.detail));
      };
      const stopped = (then: MapRecord, now: MapRecord): boolean =>
        disagrees(then, mode) && !had(now) && (PARTIAL_STOPS.has(now.results[mode]?.stop ?? '') || endsEarly(now, mode));
      const newOnExact = seeds((then, now) => now.verdict === 'exact' && disagrees(now, mode) && (then.verdict !== 'exact' || worse(then, now)));
      const newOnApprox = seeds((then, now) => now.verdict === 'approx' && worse(then, now));
      const facing = (map: MapRecord): number => map.results[mode]?.facingDrift ?? Number.POSITIVE_INFINITY;
      const listed = new Set([...newOnExact, ...newOnApprox]);
      return {
        mode,
        newOnExact,
        newExceptions: seeds((then, now) => threw(now, mode) && (!threw(then, mode) || (now.verdict === 'exact' && then.verdict !== 'exact'))),
        newOnApprox,
        newPartialStop: seeds((then, now) => {
          const stop = now.results[mode]?.stop ?? '';
          return now.verdict === 'exact' && !had(now) && PARTIAL_STOPS.has(stop) && stop !== then.results[mode]?.stop;
        }),
        fewerPresses: seeds((then, now) => (now.results[mode]?.presses ?? 0) < (then.results[mode]?.presses ?? 0)),
        stopChanged: seeds(stopped),
        fixed: seeds((then, now) => had(then) && !had(now) && now.verdict !== 'failed' && !stopped(then, now)),
        moved: seeds((then, now) => had(then) && had(now) && JSON.stringify(then.results[mode]?.mismatch) !== JSON.stringify(now.results[mode]?.mismatch)),
        endTickChanged: seeds((then, now) => endOf(then) !== endOf(now)),
        newFacing: seeds((then, now) => now.verdict === 'exact' && facing(now) < facing(then)),
        goneFacing: seeds((then, now) => facing(now) > facing(then)),
        afterDrift: seeds((_then, now) => {
          const result = now.results[mode];
          return listed.has(idOf(now)) && result?.clockDrift !== undefined && result.mismatch !== null && result.clockDrift <= (result.mismatch?.at ?? 0);
        })
      };
    })
  };
}

/** What the person running the comparison adds to or takes from the blocking list. */
export interface GateSettings {
  /** Maps expected to leave exact. */
  expectedLeft: ReadonlySet<string>;
  /** Families whose new or worse mismatches block on approximate maps too. */
  watch: ReadonlySet<string>;
  /** Block on every exact map where something still differs before the first step or on a late start. */
  requireStart: boolean;
}

export const DEFAULT_GATE: GateSettings = { expectedLeft: new Set(), watch: new Set(), requireStart: false };

/** What blocks a change, one `reason seed` per entry; an empty list is a passing run. */
export function blockingOf(comparison: ReportComparison, gate: GateSettings = DEFAULT_GATE): string[] {
  const watched = (id: MapId): boolean => typeof id === 'string' && gate.watch.has(id.slice(0, id.indexOf(':')));
  return [
    ...comparison.newFailures.map((seed) => `convert ${seed}`),
    ...comparison.leftExact.filter((seed) => !gate.expectedLeft.has(String(seed))).map((seed) => `left-exact ${seed}`),
    ...comparison.newEarlyStart.map((seed) => `early-start ${seed}`),
    ...comparison.newLateStart.map((seed) => `late-start ${seed}`),
    ...(gate.requireStart ? comparison.startDiffers.map((seed) => `start ${seed}`) : []),
    ...comparison.modes
      .filter((mode) => !NON_BLOCKING_MODES.has(mode.mode))
      .flatMap((mode) =>
        [...new Set([...mode.newOnExact, ...mode.newExceptions, ...mode.newPartialStop, ...mode.newOnApprox.filter(watched)])].map((seed) => `${mode.mode} ${seed}`)
      )
  ];
}

export function comparisonMarkdown(comparison: ReportComparison, gate: GateSettings = DEFAULT_GATE, notes: readonly string[] = []): string {
  const blocking = blockingOf(comparison, gate);
  const lines = [
    '# Against the baseline',
    '',
    `Maps compared: ${comparison.compared}. Blocking: ${blocking.length}. Maps that left exact: ${comparison.leftExact.length}.`,
    ...notes,
    ...(blocking.length === 0 ? [] : ['', 'Blocking:', ...blocking.map((entry) => `- ${entry}`)])
  ];
  for (const mode of comparison.modes) {
    const drifted = new Set(mode.afterDrift);
    const section = (title: string, seeds: readonly MapId[]): void => {
      lines.push('', `${title} (${seeds.length}):`, ...(seeds.length === 0 ? ['none'] : [seeds.map((seed) => (drifted.has(seed) ? `${seed}(drift)` : `${seed}`)).join(' ')]));
    };
    lines.push('', `## ${mode.mode}${NON_BLOCKING_MODES.has(mode.mode) ? ' (listed, never blocking)' : ''}`);
    section('New mismatches on exact maps, blocking', mode.newOnExact);
    section('New exceptions, blocking', mode.newExceptions);
    section('Exact maps that now stop early without a mismatch, blocking', mode.newPartialStop);
    section('Fewer presses played', mode.fewerPresses);
    section('New mismatches on approximate maps', mode.newOnApprox);
    section('Mismatch gone, but the run now stops early', mode.stopChanged);
    section('Fixed', mode.fixed);
    section('Still mismatching, differently', mode.moved);
    section('Earlier end appeared, went or moved', mode.endTickChanged);
    section('Facing differs now or sooner on exact maps', mode.newFacing);
    section('Facing no longer differs, or later', mode.goneFacing);
  }
  lines.push('', `## New conversion failures, blocking (${comparison.newFailures.length})`, '', ...seedLines(comparison.newFailures));
  lines.push('', `## Something differs before the first step now, blocking (${comparison.newEarlyStart.length})`, '', ...seedLines(comparison.newEarlyStart));
  lines.push('', `## A late start differs now or sooner, blocking (${comparison.newLateStart.length})`, '', ...seedLines(comparison.newLateStart));
  lines.push('', `## Nothing differs before the first step any more (${comparison.goneEarlyStart.length})`, '', ...seedLines(comparison.goneEarlyStart));
  lines.push('', `## A late start no longer differs, or later (${comparison.goneLateStart.length})`, '', ...seedLines(comparison.goneLateStart));
  lines.push('', `## Left exact, blocking unless expected (${comparison.leftExact.length})`, '', ...seedLines(comparison.leftExact));
  lines.push('', `## Verdict changed (${comparison.verdictChanged.length})`, '');
  lines.push(...(comparison.verdictChanged.length === 0 ? ['none'] : comparison.verdictChanged.map((change) => `- ${change.seed}: ${change.from} -> ${change.to}`)));
  return `${lines.join(NEWLINE)}${NEWLINE}`;
}
